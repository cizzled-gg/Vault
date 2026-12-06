// The PROFILE is the public "shape of your lock": salt, KDF cost, layer types (+ optional prompts), database URLs.
// It holds no answers, keys or data. No DOM here, so tools/build.mjs can validate it in Node.
import { LAYER_TYPES } from './crypto.js';

const httpsOrLocal = (u) => /^https:\/\/[^\s/]+/.test(u) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(u);
const str = (v, max) => typeof v === 'string' && v.length <= max;

export function validateProfile(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) throw new Error('Not a profile');
  if (p.v !== 1) throw new Error('Unsupported profile version');
  if (!str(p.salt, 64) || p.salt.length < 16) throw new Error('Missing or invalid salt');
  const k = p.kdf || {};
  if (!Number.isInteger(k.N) || k.N < 4096 || k.N > 2 ** 21 || (k.N & (k.N - 1)) !== 0 || k.r !== 8 || k.p !== 1) throw new Error('Invalid KDF settings');
  if (!Array.isArray(p.layers) || !p.layers.length || p.layers.length > 12) throw new Error('Needs 1–12 layers');
  for (const l of p.layers) {
    if (!l || !LAYER_TYPES[l.type]) throw new Error('Unknown layer type: ' + (l && l.type));
    if (l.label != null && !str(l.label, 80)) throw new Error('Layer prompt too long');
    if (l.options != null && (!Array.isArray(l.options) || l.options.length > 64 || l.options.some((o) => !str(o, 60)))) throw new Error('Invalid choice options');
  }
  p.backends = Array.isArray(p.backends) ? p.backends : [];
  if (p.backends.length > 8) throw new Error('At most 8 storage backends');
  for (const b of p.backends) {
    if (!b || !['rtdb', 'firestore', 'http'].includes(b.kind)) throw new Error('Unknown backend kind: ' + (b && b.kind));
    if (b.kind === 'firestore') { if (!str(b.projectId, 120) || !b.projectId || !str(b.apiKey, 200) || !b.apiKey) throw new Error('Firestore backend needs projectId and apiKey'); }
    else if (!str(b.url, 300) || !httpsOrLocal(b.url)) throw new Error(`Backend URL must be https:// (${b.name || b.kind})`);
  }
  if (p.name != null && !str(p.name, 80)) throw new Error('Vault name too long');
  return p;
}

/** Accepts raw profile JSON, or the whole text of a config.js file. */
export function extractProfile(text) {
  const t = String(text).trim();
  try { return validateProfile(JSON.parse(t)); } catch (e) { if (t.startsWith('{') && !/^\{[\s\S]*profile\s*:/.test(t)) throw e; }
  const at = t.indexOf('profile:');
  const start = at >= 0 ? t.indexOf('{', at) : t.indexOf('{');
  if (start < 0) throw new Error('No profile found in that text');
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < t.length; i++) {
    const c = t[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return validateProfile(JSON.parse(t.slice(start, i + 1)));
  }
  throw new Error('Could not read the profile JSON');
}
