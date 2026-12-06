import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const run = (script, ...a) => spawnSync(process.execPath, [path.join(root, 'tools', script), ...a], { encoding: 'utf8' });

function sandbox(profile) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'vault-csp-'));
  fs.mkdirSync(path.join(d, 'js'));
  fs.copyFileSync(path.join(root, 'index.html'), path.join(d, 'index.html'));
  fs.copyFileSync(path.join(root, '_headers'), path.join(d, '_headers'));
  fs.writeFileSync(path.join(d, 'js', 'config.js'), `export default { profile: ${JSON.stringify(profile)} };\n`);
  return d;
}

test('pin-csp replaces wildcards with exactly the configured origins', () => {
  const d = sandbox({ backends: [{ kind: 'rtdb', url: 'https://my-vault-default-rtdb.firebaseio.com/' }, { kind: 'firestore', projectId: 'p', apiKey: 'k' }, { kind: 'http', url: 'https://store.me.workers.dev' }] });
  const r = run('pin-csp.mjs', '--root', d);
  assert.equal(r.status, 0, r.stderr);
  for (const f of ['index.html', '_headers']) {
    const t = fs.readFileSync(path.join(d, f), 'utf8');
    assert.match(t, /connect-src 'self' https:\/\/my-vault-default-rtdb\.firebaseio\.com https:\/\/firestore\.googleapis\.com https:\/\/store\.me\.workers\.dev(;|")/);
    assert.ok(!t.includes('*.firebaseio.com'), f + ' still has a wildcard');
  }
  assert.match(run('pin-csp.mjs', '--root', d).stdout, /already pinned/, 'idempotent');
});

test('pin-csp --dry changes nothing; refuses http backends and a missing profile', () => {
  const d = sandbox({ backends: [{ kind: 'http', url: 'https://a.example' }] });
  const before = fs.readFileSync(path.join(d, 'index.html'), 'utf8');
  assert.equal(run('pin-csp.mjs', '--root', d, '--dry').status, 0);
  assert.equal(fs.readFileSync(path.join(d, 'index.html'), 'utf8'), before);
  assert.notEqual(run('pin-csp.mjs', '--root', sandbox({ backends: [{ kind: 'http', url: 'http://evil.example' }] })).status, 0);
  assert.notEqual(run('pin-csp.mjs', '--root', sandbox(null)).status, 0);
});

test('shipped index.html CSP is strict: no inline script/style, no eval, no third-party script hosts', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const csp = html.match(/Content-Security-Policy" content="([^"]+)"/)[1];
  assert.match(csp, /default-src 'none'/); assert.match(csp, /script-src 'self'(;|$)/); assert.match(csp, /style-src 'self'(;|$)/);
  assert.ok(!/unsafe-inline|unsafe-eval|\*(?!\.)/.test(csp.replace(/https:\/\/\*\.[a-z.]+/g, '')), 'unexpected wildcard/unsafe token');
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/.test(html), 'no inline <script>');
  assert.ok(!/\sstyle=|\son[a-z]+=/i.test(html), 'no inline style/handlers');
});

test('no source file uses innerHTML / eval / document.write (XSS & injection hygiene)', () => {
  const bad = [];
  for (const f of fs.readdirSync(path.join(root, 'js'))) {
    const t = fs.readFileSync(path.join(root, 'js', f), 'utf8').replace(/\/\/.*$/gm, '');
    for (const re of [/\.innerHTML\s*=/, /\.outerHTML\s*=/, /insertAdjacentHTML/, /\beval\s*\(/, /new Function\s*\(/, /document\.write\s*\(/]) if (re.test(t)) bad.push(`${f}: ${re}`);
  }
  assert.deepEqual(bad, []);
});

test('every file listed in the fingerprint and service worker exists', async () => {
  const { FILES } = await import('../js/integrity.js');
  for (const f of FILES) assert.ok(fs.existsSync(path.join(root, f)), 'missing ' + f);
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  for (const f of fs.readdirSync(path.join(root, 'js'))) assert.ok(sw.includes(`'js/${f}'`), `sw.js does not precache js/${f}`);
});
