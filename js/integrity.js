// Code fingerprint. The page hashes its own source files and shows a short fingerprint on the unlock screen.
// Note it somewhere (or memorise it) and compare on each visit; recompute independently with
//   node tools/fingerprint.mjs
// If the hosting account were ever compromised and the code swapped, the fingerprint would change.
// (A fingerprint computed by the page itself is only as trustworthy as the page: compare against the CLI too.)

export const FILES = [
  'index.html',
  'css/app.css',
  'js/scrypt.js',
  'js/kdf.worker.js',
  'js/crypto.js',
  'js/gen.js',
  'js/types.js',
  'js/model.js',
  'js/storage.js',
  'js/integrity.js',
  'js/themes.js',
  'js/ui.js',
  'js/state.js',
  'js/layers.js',
  'js/layersui.js',
  'js/gate.js',
  'js/wizard.js',
  'js/browser.js',
  'js/editor.js',
  'js/beform.js',
  'js/rekey.js',
  'js/settings.js',
  'js/profile.js',
  'js/config.js',
  'js/app.js',
  'sw.js',
  'manifest.webmanifest',
];

export async function fingerprintOf(readFile) {
  const parts = [];
  const enc = new TextEncoder();
  for (const f of FILES) {
    const bytes = await readFile(f);
    parts.push(enc.encode(f + '\0'), bytes, new Uint8Array([0]));
  }
  const total = parts.reduce((a, p) => a + p.length, 0);
  const all = new Uint8Array(total);
  let o = 0;
  for (const p of parts) { all.set(p, o); o += p.length; }
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', all));
  const hx = [...h].map((b) => b.toString(16).padStart(2, '0')).join('');
  return { full: hx, short: hx.slice(0, 16).match(/.{4}/g).join('-') };
}

export async function browserFingerprint() {
  return fingerprintOf(async (f) => {
    const r = await fetch(f, { cache: 'no-store', credentials: 'omit' });
    if (!r.ok) throw new Error('missing ' + f);
    return new Uint8Array(await r.arrayBuffer());
  });
}
