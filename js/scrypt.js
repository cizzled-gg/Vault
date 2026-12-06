// scrypt (RFC 7914) in dependency-free JavaScript.
// Memory-hard KDF: makes GPU/ASIC guessing of your identification answers far more expensive.
// Outer PBKDF2 steps use the browser's native WebCrypto; only the Salsa20/8 mixing is JS.
// Verified against the RFC 7914 test vectors (see tests/crypto.test.mjs).

const subtle = globalThis.crypto.subtle;

async function pbkdf2(pass, salt, iterations, dkLen) {
  const key = await subtle.importKey('raw', pass, 'PBKDF2', false, ['deriveBits']);
  const bits = await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, dkLen * 8);
  return new Uint8Array(bits);
}

const R = (a, b) => (a << b) | (a >>> (32 - b));

function salsa8(B) {
  let x0 = B[0], x1 = B[1], x2 = B[2], x3 = B[3], x4 = B[4], x5 = B[5], x6 = B[6], x7 = B[7],
    x8 = B[8], x9 = B[9], x10 = B[10], x11 = B[11], x12 = B[12], x13 = B[13], x14 = B[14], x15 = B[15];
  for (let i = 0; i < 8; i += 2) {
    x4 ^= R((x0 + x12) | 0, 7); x8 ^= R((x4 + x0) | 0, 9); x12 ^= R((x8 + x4) | 0, 13); x0 ^= R((x12 + x8) | 0, 18);
    x9 ^= R((x5 + x1) | 0, 7); x13 ^= R((x9 + x5) | 0, 9); x1 ^= R((x13 + x9) | 0, 13); x5 ^= R((x1 + x13) | 0, 18);
    x14 ^= R((x10 + x6) | 0, 7); x2 ^= R((x14 + x10) | 0, 9); x6 ^= R((x2 + x14) | 0, 13); x10 ^= R((x6 + x2) | 0, 18);
    x3 ^= R((x15 + x11) | 0, 7); x7 ^= R((x3 + x15) | 0, 9); x11 ^= R((x7 + x3) | 0, 13); x15 ^= R((x11 + x7) | 0, 18);
    x1 ^= R((x0 + x3) | 0, 7); x2 ^= R((x1 + x0) | 0, 9); x3 ^= R((x2 + x1) | 0, 13); x0 ^= R((x3 + x2) | 0, 18);
    x6 ^= R((x5 + x4) | 0, 7); x7 ^= R((x6 + x5) | 0, 9); x4 ^= R((x7 + x6) | 0, 13); x5 ^= R((x4 + x7) | 0, 18);
    x11 ^= R((x10 + x9) | 0, 7); x8 ^= R((x11 + x10) | 0, 9); x9 ^= R((x8 + x11) | 0, 13); x10 ^= R((x9 + x8) | 0, 18);
    x12 ^= R((x15 + x14) | 0, 7); x13 ^= R((x12 + x15) | 0, 9); x14 ^= R((x13 + x12) | 0, 13); x15 ^= R((x14 + x13) | 0, 18);
  }
  B[0] += x0; B[1] += x1; B[2] += x2; B[3] += x3; B[4] += x4; B[5] += x5; B[6] += x6; B[7] += x7;
  B[8] += x8; B[9] += x9; B[10] += x10; B[11] += x11; B[12] += x12; B[13] += x13; B[14] += x14; B[15] += x15;
}

// B: Uint32Array(32*r) mixed in place; Y: scratch of the same size; X: scratch Uint32Array(16)
function blockMix(B, Y, X, r) {
  X.set(B.subarray((2 * r - 1) * 16, 2 * r * 16));
  for (let i = 0; i < 2 * r; i++) {
    const o = i * 16;
    for (let k = 0; k < 16; k++) X[k] ^= B[o + k];
    salsa8(X);
    Y.set(X, (i & 1) ? (r + (i >> 1)) * 16 : (i >> 1) * 16);
  }
  B.set(Y);
}

const tick = () => new Promise((res) => setTimeout(res, 0));

/**
 * @param {Uint8Array} password
 * @param {Uint8Array} salt
 * @param {number} N  CPU/memory cost (power of two). Memory used = 128 * N * r bytes.
 * @param {number} r  block size (8)
 * @param {number} p  parallelism (1)
 * @param {number} dkLen output bytes
 * @param {(fraction:number)=>void} [onProgress]
 */
export async function scrypt(password, salt, N, r, p, dkLen, onProgress) {
  if (N < 2 || (N & (N - 1)) !== 0) throw new Error('scrypt: N must be a power of two');
  if (new Uint8Array(new Uint32Array([1]).buffer)[0] !== 1) throw new Error('scrypt: big-endian platform unsupported');
  const words = 32 * r;
  const B = await pbkdf2(password, salt, 1, p * 128 * r);
  const Bw = new Uint32Array(B.buffer, B.byteOffset, B.byteLength / 4);
  const V = new Uint32Array(N * words);
  const Y = new Uint32Array(words);
  const X = new Uint32Array(16);
  const totalSteps = 2 * N * p;
  const slice = Math.max(1, Math.floor(N / 32));
  let done = 0;

  for (let pi = 0; pi < p; pi++) {
    const blk = Bw.subarray(pi * words, (pi + 1) * words);
    for (let i = 0; i < N; i++) {
      V.set(blk, i * words);
      blockMix(blk, Y, X, r);
      if (++done % slice === 0) { onProgress && onProgress(done / totalSteps); await tick(); }
    }
    for (let i = 0; i < N; i++) {
      const j = blk[(2 * r - 1) * 16] & (N - 1);
      const vo = j * words;
      for (let k = 0; k < words; k++) blk[k] ^= V[vo + k];
      blockMix(blk, Y, X, r);
      if (++done % slice === 0) { onProgress && onProgress(done / totalSteps); await tick(); }
    }
  }
  const out = await pbkdf2(password, new Uint8Array(B.buffer, B.byteOffset, B.byteLength), 1, dkLen);
  V.fill(0); B.fill(0);
  onProgress && onProgress(1);
  return out;
}
