#!/usr/bin/env node
// Tighten the page's Content-Security-Policy so it can ONLY talk to your own database hosts.
// The shipped policy allows the usual Firebase / Workers wildcards so that setup just works; once your
// profile is in js/config.js, run this to replace the wildcards with your exact origins.
//
//   node tools/pin-csp.mjs            # rewrite index.html and _headers
//   node tools/pin-csp.mjs --dry      # show what would change
//   node tools/pin-csp.mjs --root DIR --config DIR/js/config.js   (used by the tests)
//
// Re-run it (and redeploy) whenever you add or change a storage backend.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const flag = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(flag('--root') || path.join(here, '..'));
const cfgPath = path.resolve(flag('--config') || path.join(root, 'js', 'config.js'));
const dry = args.includes('--dry');

const { default: config } = await import(pathToFileURL(cfgPath).href);
const profile = config && config.profile;
if (!profile) { console.error('js/config.js has no profile yet. Create your vault, paste the profile, then run this again.'); process.exit(1); }

const hosts = ["'self'"];
for (const b of profile.backends || []) {
  let origin;
  if (b.kind === 'firestore') origin = 'https://firestore.googleapis.com';
  else { const u = new URL(b.url); if (u.protocol !== 'https:' && !/^(localhost|127\.0\.0\.1)$/.test(u.hostname)) { console.error('Refusing non-https backend: ' + b.url); process.exit(1); } origin = u.origin; }
  if (!hosts.includes(origin)) hosts.push(origin);
}
const directive = `connect-src ${hosts.join(' ')}`;
let changed = 0;
for (const f of ['index.html', '_headers']) {
  const p = path.join(root, f);
  if (!fs.existsSync(p)) continue;
  const before = fs.readFileSync(p, 'utf8');
  if (!/connect-src [^;"\n]*/.test(before)) { console.error(`No connect-src found in ${f}`); process.exit(1); }
  const after = before.replace(/connect-src [^;"\n]*/g, directive);
  if (after !== before) { changed++; if (!dry) fs.writeFileSync(p, after); }
  console.log(`${f}: ${after === before ? 'already pinned' : dry ? 'would update' : 'updated'}`);
}
console.log(directive);
if (changed && !dry) console.log('Now redeploy, then re-note your code fingerprint (node tools/fingerprint.mjs).');
