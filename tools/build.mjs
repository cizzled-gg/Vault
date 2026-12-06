#!/usr/bin/env node
// Build the deployable site into ./dist, injecting YOUR profile from a secret so the repository itself stays generic.
//
//   VAULT_PROFILE='{"v":1,...}'  node tools/build.mjs        # GitHub Actions secret / Cloudflare Pages env var
//   VAULT_PROFILE_B64=...        node tools/build.mjs        # same, base64-encoded (if your host mangles JSON)
//   node tools/build.mjs                                      # reads ./profile.json if present (gitignored), else no profile
//
// With no profile the site builds in "setup mode": opening it shows the setup wizard, which then hands you the profile
// to store as the VAULT_PROFILE secret. After injecting, the Content-Security-Policy is pinned to your exact database hosts.
//
// Options: --out DIR (default dist)   --root DIR (default repo root)   --no-pin
//
// IMPORTANT: the profile is not confidential. It contains a random salt, layer types and database URLs, and the deployed
// page serves it to every visitor. Keeping it in a secret keeps it OUT OF THE REPOSITORY so the repo can be a template.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { extractProfile } from '../js/profile.js';
import { fingerprintOf } from '../js/integrity.js';

const args = process.argv.slice(2);
const flag = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(flag('--root') || path.join(here, '..'));
const out = path.resolve(flag('--out') || path.join(root, 'dist'));
const fail = (m) => { console.error('build: ' + m); process.exit(1); };

if (out === root || root.startsWith(out + path.sep) || path.dirname(out) === path.parse(out).root) fail('refusing to use that output directory: ' + out);

// ---- 1. find the profile (never printed) ----
let raw = null, source = 'none';
const env = process.env;
if (env.VAULT_PROFILE && env.VAULT_PROFILE.trim()) { raw = env.VAULT_PROFILE; source = 'VAULT_PROFILE'; }
else if (env.VAULT_PROFILE_B64 && env.VAULT_PROFILE_B64.trim()) { raw = Buffer.from(env.VAULT_PROFILE_B64.trim(), 'base64').toString('utf8'); source = 'VAULT_PROFILE_B64'; }
else {
  const f = env.VAULT_PROFILE_FILE || path.join(root, 'profile.json');
  if (fs.existsSync(f)) { raw = fs.readFileSync(f, 'utf8'); source = path.basename(f); }
}
let profile = null;
if (raw) {
  try { profile = extractProfile(raw); } catch (e) { fail(`${source} is not a valid profile: ${e.message}`); }
}

// ---- 2. copy the site ----
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
for (const item of ['index.html', 'sw.js', 'manifest.webmanifest', '_headers', '.nojekyll', 'css', 'js', 'icons', 'firebase']) {
  const from = path.join(root, item);
  if (fs.existsSync(from)) fs.cpSync(from, path.join(out, item), { recursive: true });
}

// ---- 3. inject ----
const cfgPath = path.join(out, 'js', 'config.js');
if (profile) {
  fs.writeFileSync(cfgPath, `// Injected at build time from the ${source} secret. Not stored in the repository.\nexport default {\n  profile: ${JSON.stringify(profile)},\n};\n`);
} else if (/profile:\s*\{/.test(fs.readFileSync(cfgPath, 'utf8'))) {
  console.warn('build: no VAULT_PROFILE provided; using the profile committed in js/config.js (consider moving it to a secret).');
}

// ---- 4. pin the CSP to your hosts ----
const hasProfile = profile || /profile:\s*\{/.test(fs.readFileSync(cfgPath, 'utf8'));
if (hasProfile && !args.includes('--no-pin')) {
  const r = spawnSync(process.execPath, [path.join(here, 'pin-csp.mjs'), '--root', out], { encoding: 'utf8' });
  if (r.status !== 0) fail('could not pin the CSP: ' + (r.stderr || r.stdout).trim());
}

// ---- 5. fingerprint of exactly what is deployed ----
const fp = await fingerprintOf(async (f) => new Uint8Array(fs.readFileSync(path.join(out, f))));
const kinds = profile ? profile.backends.reduce((a, b) => { a[b.kind] = (a[b.kind] || 0) + 1; return a; }, {}) : {};
const lines = [
  `Built into ${path.relative(process.cwd(), out) || '.'}`,
  profile ? `Profile: injected from ${source} (${profile.layers.length} layers, ${profile.backends.length} storages ${JSON.stringify(kinds)})` : 'Profile: none, so the site starts in SETUP MODE (open it to run the wizard)',
  `Code fingerprint: ${fp.short}`,
];
console.log(lines.join('\n'));
if (env.GITHUB_STEP_SUMMARY) {
  fs.appendFileSync(env.GITHUB_STEP_SUMMARY, `### Vault build\n\n${profile ? `Profile injected from \`${source}\`.` : '**Setup mode**: no \`VAULT_PROFILE\` secret yet. Open the site and run the wizard, then store the profile as the secret and re-run this workflow.'}\n\nCode fingerprint: \`${fp.short}\` (note it; the unlock screen shows the same)\n`);
}
