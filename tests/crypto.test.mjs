import test from 'node:test';
import assert from 'node:assert/strict';
import nodeCrypto from 'node:crypto';
import { scrypt } from '../js/scrypt.js';
import {
  deriveMaster, seal, open, totp, base32Decode, normalizeAnswer, buildIkm, hex, unhex, b64, unb64, randomBytes,
} from '../js/crypto.js';

const te = new TextEncoder();

test('scrypt matches RFC 7914 vector (password/NaCl, N=1024 r=8 p=16)', async () => {
  const out = await scrypt(te.encode('password'), te.encode('NaCl'), 1024, 8, 16, 64);
  assert.equal(hex(out),
    'fdbabe1c9d3472007856e7190d01e9fe7c6ad7cbc8237830e77376634b3731622eaf30d92e22a3886ff109279d9830dac727afb94a83ee6d8360cbdfa2cc0640');
});

test('scrypt agrees with node:crypto across parameters', async () => {
  for (const [N, r, p] of [[16, 1, 1], [64, 8, 1], [256, 4, 2], [2048, 8, 1]]) {
    const pw = randomBytes(20), salt = randomBytes(16);
    const mine = await scrypt(pw, salt, N, r, p, 64);
    const ref = nodeCrypto.scryptSync(pw, salt, 64, { N, r, p, maxmem: 256 * 1024 * 1024 });
    assert.equal(hex(mine), ref.toString('hex'), `N=${N} r=${r} p=${p}`);
  }
});

test('scrypt reports progress up to 1', async () => {
  const seen = [];
  await scrypt(te.encode('x'), te.encode('y'), 256, 8, 1, 32, (f) => seen.push(f));
  assert.ok(seen.length > 2 && seen.at(-1) === 1);
});

const layers = [
  { type: 'secret', label: 'pass' }, { type: 'date', label: 'dob' },
  { type: 'choice', label: 'colour' }, { type: 'answer', label: 'pet' },
];
const kdf = { N: 64, r: 8, p: 1 };
const salt = b64(randomBytes(16));

test('derivation is deterministic and forgiving where intended', async () => {
  const a = await deriveMaster(layers, ['Correct Horse!', '1990-1-5', 'Teal', 'Mr. Whiskers'], kdf, salt);
  const b = await deriveMaster(layers, ['Correct Horse!', '1990-01-05', ' teal ', 'mr  whiskers'], kdf, salt);
  assert.equal(a.id, b.id);
  assert.match(a.id, /^[0-9a-f]{64}$/);
});

test('secret layer is exact; any wrong answer or reordering changes id', async () => {
  const base = await deriveMaster(layers, ['Correct Horse!', '1990-01-05', 'teal', 'pet'], kdf, salt);
  const variants = [
    ['correct horse!', '1990-01-05', 'teal', 'pet'],
    ['Correct Horse!', '1990-01-06', 'teal', 'pet'],
    ['Correct Horse!', '1990-01-05', 'red', 'pet'],
    ['Correct Horse!', '1990-01-05', 'pet', 'teal'],
  ];
  for (const v of variants) assert.notEqual((await deriveMaster(layers, v, kdf, salt)).id, base.id, JSON.stringify(v));
  const other = await deriveMaster(layers, ['Correct Horse!', '1990-01-05', 'teal', 'pet'], kdf, b64(randomBytes(16)));
  assert.notEqual(other.id, base.id, 'different salt must change id');
});

test('layer labels are not part of the key (prompts can be reworded)', () => {
  const a = buildIkm([{ type: 'secret', label: 'one' }], ['x']);
  const b = buildIkm([{ type: 'secret', label: 'two' }], ['x']);
  assert.deepEqual(a, b);
});

test('length-prefixing prevents answer-boundary ambiguity', () => {
  const l2 = [{ type: 'secret' }, { type: 'secret' }];
  assert.notDeepEqual(buildIkm(l2, ['ab', 'c']), buildIkm(l2, ['a', 'bc']));
});

test('seal/open round trip, padding and compression', async () => {
  const { key } = await deriveMaster(layers, ['a', '2000-01-01', 'x', 'y'], kdf, salt);
  const vault = { entries: Array.from({ length: 200 }, (_, i) => ({ id: i, title: 'Entry ' + i, pw: 'hunter' + i })) };
  const env = await seal(vault, key, 7);
  assert.equal(env.rev, 7);
  assert.equal(env.z, 1, 'repetitive JSON should compress');
  assert.equal((unb64(env.ct).length - 16) % 4096, 0, 'ciphertext padded to 4 KiB blocks');
  assert.deepEqual(await open(env, key), vault);
  const small = await seal({ a: 1 }, key, 1);
  assert.equal(unb64(small.ct).length, 4096 + 16);
});

test('wrong key, tampered ciphertext, and rev/flag tampering are all rejected', async () => {
  const k1 = (await deriveMaster(layers, ['a', '2000-01-01', 'x', 'y'], kdf, salt)).key;
  const k2 = (await deriveMaster(layers, ['b', '2000-01-01', 'x', 'y'], kdf, salt)).key;
  const env = await seal({ secret: 'value' }, k1, 3);
  await assert.rejects(open(env, k2));
  const ct = unb64(env.ct); ct[100] ^= 1;
  await assert.rejects(open({ ...env, ct: b64(ct) }, k1));
  await assert.rejects(open({ ...env, rev: 2 }, k1), 'rev is authenticated (no rollback relabelling)');
  await assert.rejects(open({ ...env, z: env.z ? 0 : 1 }, k1), 'compression flag is authenticated');
  await assert.rejects(open({ ...env, iv: b64(randomBytes(12)) }, k1));
});

test('two seals of the same data differ (fresh IV each time)', async () => {
  const { key } = await deriveMaster(layers, ['a', '2000-01-01', 'x', 'y'], kdf, salt);
  const a = await seal({ x: 1 }, key, 1), b = await seal({ x: 1 }, key, 1);
  assert.notEqual(a.iv, b.iv);
  assert.notEqual(a.ct, b.ct);
});

test('normalizeAnswer: dates, numbers, answers', () => {
  assert.equal(new TextDecoder().decode(normalizeAnswer('date', '1990-1-5')), '1990-01-05');
  assert.equal(new TextDecoder().decode(normalizeAnswer('number', ' 12-34 56')), '123456');
  assert.equal(new TextDecoder().decode(normalizeAnswer('answer', '  Hello,   World! ')), 'hello world');
  assert.equal(new TextDecoder().decode(normalizeAnswer('secret', ' Pa ss ')), ' Pa ss ');
});

test('hex/base64 helpers round-trip', () => {
  const x = randomBytes(1000);
  assert.deepEqual(unhex(hex(x)), x);
  assert.deepEqual(unb64(b64(x)), x);
});

test('TOTP matches RFC 6238 SHA-1 vectors', async () => {
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'; // "12345678901234567890"
  assert.equal(new TextDecoder().decode(base32Decode(secret)), '12345678901234567890');
  const vectors = [[59, '94287082'], [1111111109, '07081804'], [1111111111, '14050471'], [1234567890, '89005924'], [2000000000, '69279037'], [20000000000, '65353130']];
  for (const [t, code] of vectors) assert.equal((await totp(secret, t * 1000, { digits: 8 })).code, code, 't=' + t);
  const r = await totp(secret, 59_000);
  assert.equal(r.remaining, 1);
});

test('TOTP parses otpauth URIs', async () => {
  const uri = 'otpauth://totp/Example:me@x.com?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Example&digits=8&period=30';
  assert.equal((await totp(uri, 59_000)).code, '94287082');
  assert.equal(await totp('', 0), null);
});
