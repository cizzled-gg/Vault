// Crypto core. No secrets are ever stored in this repo or the page:
//   answers -> normalise -> length-prefixed IKM -> scrypt -> HKDF -> { vault id, AES-256-GCM key }
// The vault id (where the ciphertext lives) and the key are BOTH derived from your answers, so
// without them an observer cannot even locate the ciphertext, let alone read it.
import { scrypt } from './scrypt.js';

const subtle = globalThis.crypto.subtle;
export const enc = new TextEncoder();
export const dec = new TextDecoder();

// ---------- encoding helpers ----------
export const hex = (u8) => [...u8].map((b) => b.toString(16).padStart(2, '0')).join('');
export const unhex = (s) => Uint8Array.from(s.match(/../g) || [], (h) => parseInt(h, 16));
export function b64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}
export function unb64(s) {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export const randomBytes = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));
export async function sha256(data) {
  return new Uint8Array(await subtle.digest('SHA-256', typeof data === 'string' ? enc.encode(data) : data));
}
export function wipe(u8) { if (u8 && u8.fill) u8.fill(0); }

// ---------- layer types & normalisation ----------
// Each identification layer has a type. Normalisation makes answers forgiving of case/spacing
// where that is safe, while 'secret' layers stay exact.
export const LAYER_TYPES = {
  secret:  { label: 'Master passphrase', hint: 'Exact match, case-sensitive', bits: null },
  answer:  { label: 'Text answer',       hint: 'Not case/space sensitive',    bits: null },
  date:    { label: 'Date (e.g. DOB)',   hint: 'Pick a date',                 bits: 14.5 },
  choice:  { label: 'Pick from a list',  hint: 'e.g. favourite colour',       bits: null },
  number:  { label: 'Number / PIN',      hint: 'Digits only',                 bits: null },
  pattern: { label: 'Tap pattern',       hint: 'Tap the grid in order',       bits: null },
  file:    { label: 'Key file',          hint: 'Any file you keep (photo, pdf)', bits: 128 },
};

export function normalizeAnswer(type, raw) {
  if (raw instanceof Uint8Array) return raw;      // file hash
  let s = String(raw ?? '').normalize('NFKC');
  switch (type) {
    case 'secret': return enc.encode(s);
    case 'answer': return enc.encode(s.trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.,;:!?'"`]/g, ''));
    case 'choice': return enc.encode(s.trim().toLowerCase());
    case 'number': return enc.encode(s.replace(/\D+/g, ''));
    case 'date': {
      const t = s.trim();
      const m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
      return enc.encode(m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : t);
    }
    case 'pattern': return enc.encode(s.trim());
    default: return enc.encode(s.trim());
  }
}

const u32 = (n) => new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
function concat(...parts) {
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

// Order and type of layers are bound into the key; labels are NOT (so you can reword prompts freely).
export function buildIkm(layers, answers) {
  if (layers.length !== answers.length) throw new Error('answer count mismatch');
  const parts = [enc.encode('vault-ikm-v1')];
  layers.forEach((layer, i) => {
    const tag = enc.encode(`L${i}:${layer.type}`);
    const val = normalizeAnswer(layer.type, answers[i]);
    parts.push(u32(tag.length), tag, u32(val.length), val);
  });
  return concat(...parts);
}

export const DEFAULT_KDF = { N: 65536, r: 8, p: 1 };   // 64 MiB; "fast" = 2^15, "fortress" = 2^17 (128 MiB, desktops)

// Runs scrypt in a Worker where available, inline otherwise (Node tests).
async function runKdf(ikm, salt, kdf, onProgress) {
  const { N, r, p } = kdf;
  if (typeof Worker !== 'undefined' && typeof document !== 'undefined') {
    try {
      return await new Promise((resolve, reject) => {
        const w = new Worker(new URL('./kdf.worker.js', import.meta.url), { type: 'module' });
        w.onmessage = (e) => {
          if (e.data.progress != null) onProgress && onProgress(e.data.progress);
          else if (e.data.done) { w.terminate(); resolve(e.data.done); }
          else if (e.data.error) { w.terminate(); reject(new Error(e.data.error)); }
        };
        w.onerror = (e) => { w.terminate(); reject(new Error(e.message || 'worker failed')); };
        w.postMessage({ pass: ikm, salt, N, r, p, dkLen: 64 });
      });
    } catch (_) { /* fall through to inline */ }
  }
  return scrypt(ikm, salt, N, r, p, 64, onProgress);
}

async function hkdf(okm, info, bits) {
  const k = await subtle.importKey('raw', okm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: enc.encode(info) }, k, bits));
}

/**
 * Derive everything from the answers.
 * @returns {{ id: string, key: CryptoKey }}  id = 64 hex chars (database location), key = AES-GCM (non-extractable)
 */
export async function deriveMaster(layers, answers, kdf, saltB64, onProgress) {
  const ikm = buildIkm(layers, answers);
  const salt = concat(unb64(saltB64), enc.encode('vault/v1'));
  const okm = await runKdf(ikm, salt, kdf, onProgress);
  try {
    const idBytes = await hkdf(okm, 'vault/id/v1', 256);
    const keyBytes = await hkdf(okm, 'vault/enc/v1', 256);
    const key = await subtle.importKey('raw', keyBytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
    wipe(keyBytes);
    return { id: hex(idBytes), key };
  } finally { wipe(ikm); wipe(okm); }
}

// ---------- sealing ----------
const PAD = 4096;
async function deflate(u8) {
  if (typeof CompressionStream === 'undefined') return null;
  const cs = new CompressionStream('deflate-raw');
  const w = cs.writable.getWriter(); w.write(u8); w.close();
  return new Uint8Array(await new Response(cs.readable).arrayBuffer());
}
async function inflate(u8) {
  const ds = new DecompressionStream('deflate-raw');
  const w = ds.writable.getWriter(); w.write(u8); w.close();
  return new Uint8Array(await new Response(ds.readable).arrayBuffer());
}
const aad = (rev, z) => enc.encode(`vault|1|${rev}|${z}`);

/** Encrypt a vault object. Padding hides the exact size; AAD binds revision + compression flag. */
export async function seal(vaultObj, key, rev) {
  let body = enc.encode(JSON.stringify(vaultObj));
  let z = 0;
  const packed = await deflate(body);
  if (packed && packed.length < body.length) { body = packed; z = 1; }
  const total = Math.max(PAD, Math.ceil((body.length + 4) / PAD) * PAD);
  const plain = new Uint8Array(total);
  plain.set(u32(body.length), 0);
  plain.set(body, 4);
  plain.set(randomBytes(total - 4 - body.length), 4 + body.length);
  const iv = randomBytes(12);
  const ct = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(rev, z), tagLength: 128 }, key, plain));
  wipe(plain);
  return { v: 1, rev, z, ts: Date.now(), iv: b64(iv), ct: b64(ct) };
}

/** Decrypt an envelope. Throws if the key is wrong or the data was tampered with. */
export async function open(env, key) {
  if (!env || env.v !== 1) throw new Error('unsupported envelope');
  const plain = new Uint8Array(await subtle.decrypt(
    { name: 'AES-GCM', iv: unb64(env.iv), additionalData: aad(env.rev, env.z || 0), tagLength: 128 }, key, unb64(env.ct)));
  const len = (plain[0] << 24 | plain[1] << 16 | plain[2] << 8 | plain[3]) >>> 0;
  let body = plain.subarray(4, 4 + len);
  if (env.z) body = await inflate(body);
  return JSON.parse(dec.decode(body));
}

// ---------- TOTP (RFC 6238 / RFC 4226) ----------
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32Decode(s) {
  const clean = s.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = '';
  for (const c of clean) bits += B32.indexOf(c).toString(2).padStart(5, '0');
  const out = new Uint8Array(Math.floor(bits.length / 8));
  for (let i = 0; i < out.length; i++) out[i] = parseInt(bits.slice(i * 8, i * 8 + 8), 2);
  return out;
}

export function parseOtpAuth(input) {
  const t = String(input || '').trim();
  if (!t.startsWith('otpauth://')) return { secret: t, digits: 6, period: 30, algo: 'SHA-1' };
  try {
    const u = new URL(t);
    const q = u.searchParams;
    return {
      secret: q.get('secret') || '',
      digits: +(q.get('digits') || 6),
      period: +(q.get('period') || 30),
      algo: { SHA1: 'SHA-1', SHA256: 'SHA-256', SHA512: 'SHA-512' }[(q.get('algorithm') || 'SHA1').toUpperCase()] || 'SHA-1',
      issuer: q.get('issuer') || '',
      label: decodeURIComponent(u.pathname.replace(/^\//, '')),
    };
  } catch (_) { return { secret: '', digits: 6, period: 30, algo: 'SHA-1' }; }
}

export async function totp(secretOrUri, nowMs = Date.now(), over = {}) {
  const cfg = { ...parseOtpAuth(secretOrUri), ...over };
  const keyBytes = base32Decode(cfg.secret);
  if (!keyBytes.length) return null;
  const counter = Math.floor(nowMs / 1000 / cfg.period);
  const msg = new Uint8Array(8);
  let c = counter;
  for (let i = 7; i >= 0; i--) { msg[i] = c & 255; c = Math.floor(c / 256); }
  const k = await subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: cfg.algo }, false, ['sign']);
  const mac = new Uint8Array(await subtle.sign('HMAC', k, msg));
  const off = mac[mac.length - 1] & 15;
  const bin = ((mac[off] & 0x7f) << 24) | (mac[off + 1] << 16) | (mac[off + 2] << 8) | mac[off + 3];
  const code = String(bin % 10 ** cfg.digits).padStart(cfg.digits, '0');
  return { code, remaining: cfg.period - (Math.floor(nowMs / 1000) % cfg.period), period: cfg.period };
}
