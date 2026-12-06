import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import worker from '../cloudflare/worker.js';

const kv = () => { const m = new Map(); return { m, get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); } }; };
const env = () => ({ VAULT: kv(), ALLOWED_ORIGINS: 'https://me.github.io, https://v.pages.dev' });
const ID = 'ab'.repeat(32);
const env1 = { v: 1, rev: 1, z: 0, ts: Date.now(), iv: 'AAAAAAAAAAAAAAAA', ct: 'QUJD' };
const req = (method, path, { origin, body } = {}) => new Request('https://w.example' + path, { method, headers: origin ? { Origin: origin } : {}, body });

test('worker: store and fetch a sealed record, with CORS pinned to allowed origins', async () => {
  const e = env();
  const rec = { cur: env1 };
  let r = await worker.fetch(req('PUT', '/v/' + ID, { origin: 'https://me.github.io', body: JSON.stringify(rec) }), e);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('access-control-allow-origin'), 'https://me.github.io');
  r = await worker.fetch(req('GET', '/v/' + ID, { origin: 'https://me.github.io' }), e);
  assert.deepEqual(await r.json(), rec);
  r = await worker.fetch(req('GET', '/v/' + 'cd'.repeat(32)), e);
  assert.equal(r.status, 404);
});

test('worker: rejects foreign origins, bad ids, bad shapes, listing and deletes', async () => {
  const e = env();
  assert.equal((await worker.fetch(req('GET', '/v/' + ID, { origin: 'https://evil.example' }), e)).status, 403);
  assert.equal((await worker.fetch(req('GET', '/v/nothex'), e)).status, 404);
  assert.equal((await worker.fetch(req('GET', '/'), e)).status, 404, 'no index/listing');
  assert.equal((await worker.fetch(req('GET', '/v/'), e)).status, 404);
  assert.equal((await worker.fetch(req('DELETE', '/v/' + ID), e)).status, 405);
  for (const bad of ['not json', '{}', JSON.stringify({ cur: { ...env1, iv: 'short' } }), JSON.stringify({ cur: env1, extra: 1 }),
    JSON.stringify({ cur: { ...env1, ct: '<script>' } }), JSON.stringify({ cur: { ...env1, v: 2 } })]) {
    assert.equal((await worker.fetch(req('PUT', '/v/' + ID, { body: bad }), e)).status, 400, bad);
  }
  assert.equal(e.VAULT.m.size, 0, 'nothing invalid was stored');
  const pre = await worker.fetch(req('OPTIONS', '/v/' + ID, { origin: 'https://v.pages.dev' }), e);
  assert.equal(pre.status, 204);
});

test('firebase rules files are well-formed and lock the important things down', () => {
  const rtdb = JSON.parse(fs.readFileSync(new URL('../firebase/database.rules.json', import.meta.url), 'utf8')).rules;
  assert.equal(rtdb['.read'], false); assert.equal(rtdb['.write'], false);
  assert.equal(rtdb.vault['.read'], undefined, 'collection must not be listable');
  const id = rtdb.vault.$id;
  assert.match(id['.read'], /0-9a-f\]\{64\}/);
  assert.match(id['.write'], /newData\.exists\(\)/, 'deleting is blocked');
  assert.equal(id.cur.$other['.validate'], false);
  const fsr = fs.readFileSync(new URL('../firebase/firestore.rules', import.meta.url), 'utf8');
  assert.match(fsr, /allow list: if false/); assert.match(fsr, /allow delete: if false/); assert.match(fsr, /hasOnly\(\['cur', 'prev'\]\)/);
});
