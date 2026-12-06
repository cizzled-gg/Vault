// Template mode: the profile comes from a secret at build time; the repo itself stays generic.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { validateProfile, extractProfile } from '../js/profile.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'vault-build-'));
const build = (env, ...a) => spawnSync(process.execPath, [path.join(root, 'tools', 'build.mjs'), ...a], {
  encoding: 'utf8', cwd: tmp(), env: { PATH: process.env.PATH, ...env },
});
const good = () => ({
  v: 1, name: 'Test vault', salt: 'AAAAAAAAAAAAAAAAAAAAAA==', kdf: { N: 65536, r: 8, p: 1 },
  layers: [{ type: 'secret', label: 'Passphrase' }, { type: 'date', label: 'DOB' }],
  backends: [{ kind: 'rtdb', name: 'Main', url: 'https://abc-default-rtdb.firebaseio.com' }, { kind: 'http', name: 'Worker', url: 'https://v.me.workers.dev' }],
});
const SECRET_SALT = 'ZmFrZS1zYWx0LXZhbHVlLTEyMw==';

test('profile validation accepts a good profile and rejects malformed ones', () => {
  assert.doesNotThrow(() => validateProfile(good()));
  const bad = [
    (p) => { p.v = 2; }, (p) => { p.salt = 'x'; }, (p) => { p.kdf.N = 1000; }, (p) => { p.kdf.r = 4; },
    (p) => { p.layers = []; }, (p) => { p.layers[0].type = 'bogus'; }, (p) => { p.layers = Array(13).fill({ type: 'secret' }); },
    (p) => { p.backends[0].url = 'http://evil.example'; }, (p) => { p.backends = Array(9).fill(p.backends[0]); },
    (p) => { p.backends = [{ kind: 'firestore', projectId: 'p' }]; }, (p) => { p.layers[0].label = 'x'.repeat(81); },
  ];
  for (const mutate of bad) { const p = good(); mutate(p); assert.throws(() => validateProfile(p)); }
});

test('extractProfile accepts raw JSON or a whole config.js', () => {
  const p = good();
  assert.equal(extractProfile(JSON.stringify(p)).name, 'Test vault');
  assert.equal(extractProfile(`// hi\nexport default {\n  profile: ${JSON.stringify(p, null, 2)},\n};\n`).name, 'Test vault');
  assert.throws(() => extractProfile('not json'));
  assert.throws(() => extractProfile(''));
});

test('build without a profile makes a clean SETUP-MODE site', () => {
  const out = path.join(tmp(), 'dist');
  const r = build({}, '--out', out);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /SETUP MODE/);
  assert.match(fs.readFileSync(path.join(out, 'js', 'config.js'), 'utf8'), /profile:\s*null/);
  assert.match(fs.readFileSync(path.join(out, 'index.html'), 'utf8'), /\*\.firebaseio\.com/, 'CSP is left broad so first-time setup can reach any database');
});

test('build injects the secret, pins the CSP, keeps dev files out, and never prints the profile', () => {
  const out = path.join(tmp(), 'dist');
  const p = good(); p.salt = SECRET_SALT;
  const r = build({ VAULT_PROFILE: JSON.stringify(p) }, '--out', out);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!(r.stdout + r.stderr).includes(SECRET_SALT), 'profile content leaked into build output');
  const cfg = fs.readFileSync(path.join(out, 'js', 'config.js'), 'utf8');
  assert.ok(cfg.includes(SECRET_SALT));
  const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  assert.match(html, /connect-src 'self' https:\/\/abc-default-rtdb\.firebaseio\.com https:\/\/v\.me\.workers\.dev/);
  assert.ok(!html.includes('*.firebaseio.com'));
  for (const x of ['tests', 'tools', '.github', 'README.md', 'profile.json', 'cloudflare']) assert.ok(!fs.existsSync(path.join(out, x)), x + ' must not be deployed');
  for (const x of ['index.html', 'sw.js', 'js/profile.js', 'js/rekey.js', 'manifest.webmanifest']) assert.ok(fs.existsSync(path.join(out, x)), x + ' missing');
  // the repo's own config.js is untouched
  assert.match(fs.readFileSync(path.join(root, 'js', 'config.js'), 'utf8'), /profile:\s*null/);
});

test('build accepts base64 and profile.json forms; fingerprints differ with and without a profile', () => {
  const p = good();
  const a = path.join(tmp(), 'a'), b = path.join(tmp(), 'b'), c = path.join(tmp(), 'c');
  assert.equal(build({ VAULT_PROFILE_B64: Buffer.from(JSON.stringify(p)).toString('base64') }, '--out', a).status, 0);
  const file = path.join(tmp(), 'p.json'); fs.writeFileSync(file, JSON.stringify(p));
  assert.equal(build({ VAULT_PROFILE_FILE: file }, '--out', b).status, 0);
  assert.ok(fs.readFileSync(path.join(a, 'js', 'config.js'), 'utf8').includes(p.salt), 'base64 secret not injected')
  assert.ok(fs.readFileSync(path.join(b, 'js', 'config.js'), 'utf8').includes(p.salt));
  const fp = (r) => r.stdout.match(/fingerprint: (\S+)/)[1];
  assert.notEqual(fp(build({}, '--out', c)), fp(build({ VAULT_PROFILE: JSON.stringify(p) }, '--out', a)));
});

test('build fails loudly on an invalid secret and on unsafe output directories', () => {
  const r = build({ VAULT_PROFILE: '{"v":1,"salt":"x"}' }, '--out', path.join(tmp(), 'd'));
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /not a valid profile/);
  assert.notEqual(build({}, '--out', root).status, 0);
  assert.notEqual(build({}, '--out', '/').status, 0);
  assert.equal(fs.existsSync(path.join(root, 'js', 'profile.js')), true);
});

test('workflows exist and reference the right secrets without ever echoing them', () => {
  const dir = path.join(root, '.github', 'workflows');
  const deploy = fs.readFileSync(path.join(dir, 'deploy.yml'), 'utf8');
  assert.match(deploy, /VAULT_PROFILE:\s*\$\{\{\s*secrets\.VAULT_PROFILE\s*\}\}/);
  assert.match(deploy, /node tools\/build\.mjs/);
  assert.match(deploy, /deploy-pages@v4/);
  for (const f of fs.readdirSync(dir)) {
    const t = fs.readFileSync(path.join(dir, f), 'utf8');
    assert.ok(!/echo[^\n]*\$\{\{\s*secrets\./.test(t), f + ' echoes a secret');
    assert.ok(!/pull_request_target/.test(t), f + ' must not use pull_request_target');
  }
  assert.ok(fs.existsSync(path.join(root, '.gitignore')) && /profile\.json/.test(fs.readFileSync(path.join(root, '.gitignore'), 'utf8')));
});
