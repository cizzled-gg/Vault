import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { deriveMaster, b64, randomBytes, seal } from '../js/crypto.js';
import { MemoryBackend, RtdbBackend, FirestoreBackend, HttpBackend, VaultStore, makeBackend, probeBackend } from '../js/storage.js';
import { newVault, makeEntry, saveEntry, trashEntry } from '../js/model.js';

// ---- mock servers shaped like the real REST APIs ----
function mockServer() {
  const rtdb = new Map(), fs = new Map(), wk = new Map();
  let down = false;
  const log = [];
  const srv = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks).toString();
    const url = new URL(req.url, 'http://x');
    log.push(`${req.method} ${url.pathname}`);
    const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(obj === undefined ? '' : JSON.stringify(obj)); };
    if (down) return send(503, { error: 'down' });
    let m;
    if ((m = url.pathname.match(/^\/vault\/([0-9a-f]{64})\.json$/))) {
      if (req.method === 'GET') return send(200, rtdb.get(m[1]) ?? null);          // RTDB returns literal null for missing
      if (req.method === 'PUT') { rtdb.set(m[1], JSON.parse(body)); return send(200, JSON.parse(body)); }
    }
    if ((m = url.pathname.match(/^\/v1\/projects\/([^/]+)\/databases\/\(default\)\/documents\/vault\/([0-9a-f]{64})$/))) {
      if (url.searchParams.get('key') !== 'API-KEY') return send(403, {});
      if (req.method === 'GET') return fs.has(m[2]) ? send(200, { name: 'x', fields: fs.get(m[2]) }) : send(404, { error: { status: 'NOT_FOUND' } });
      if (req.method === 'PATCH') { fs.set(m[2], JSON.parse(body).fields); return send(200, {}); }
    }
    if ((m = url.pathname.match(/^\/v\/([0-9a-f]{64})$/))) {
      if (req.method === 'GET') return wk.has(m[1]) ? send(200, wk.get(m[1])) : send(404, {});
      if (req.method === 'PUT') { wk.set(m[1], JSON.parse(body)); return send(200, {}); }
    }
    send(404, {});
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({
    srv, base: `http://127.0.0.1:${srv.address().port}`, rtdb, fs, wk, log, setDown: (v) => { down = v; },
    close: () => srv.close(),
  })));
}

const layers = [{ type: 'secret' }, { type: 'answer' }];
const kdf = { N: 16, r: 8, p: 1 };
const salt = b64(randomBytes(16));
const creds = (a, b) => deriveMaster(layers, [a, b], kdf, salt);

test('every adapter stores and returns an identical record; missing => null', async () => {
  const s = await mockServer();
  const { id } = await creds('x', 'y');
  const backends = [
    new MemoryBackend(), new RtdbBackend({ url: s.base + '/' }),
    new FirestoreBackend({ projectId: 'p', apiKey: 'API-KEY' }), new HttpBackend({ url: s.base }),
  ];
  // point the Firestore adapter at the mock
  const realFetch = globalThis.fetch;
  globalThis.fetch = (u, i) => realFetch(String(u).replace('https://firestore.googleapis.com', s.base), i);
  try {
    const rec = { cur: { v: 1, rev: 3, z: 0, ts: 1, iv: 'AAAA', ct: 'BBBB' }, prev: { v: 1, rev: 2, z: 0, ts: 0, iv: 'CCCC', ct: 'DDDD' } };
    for (const b of backends) {
      assert.equal(await b.get(id), null, b.kind + ' missing');
      await b.put(id, rec);
      assert.deepEqual(await b.get(id), rec, b.kind + ' round trip');
    }
    await assert.rejects(backends[1].get('../../etc/passwd'), /bad id/);
    assert.equal((await probeBackend(backends[1])).ok, true, 'reachable backend probes ok');
    assert.equal((await probeBackend(new RtdbBackend({ url: 'http://127.0.0.1:1' }))).ok, false, 'unreachable host reported');
    assert.equal(makeBackend({ kind: 'http', url: s.base }).kind, 'http');
    assert.throws(() => makeBackend({ kind: 'nope' }));
  } finally { globalThis.fetch = realFetch; s.close(); }
});

function mkStore(c, backends, onStatus) { return new VaultStore({ id: c.id, key: c.key, backends, onStatus, retryMs: 20 }); }
const add = (v, title, pw) => { const e = makeEntry('login', '', title); e.fields = { password: pw }; return saveEntry(v, e); };

test('create -> load on a fresh store (new device); wrong credentials find nothing', async () => {
  const a = new MemoryBackend('A'), b = new MemoryBackend('B');
  const c = await creds('right', 'ans');
  const v = newVault('Mine'); add(v, 'Bank', 'pw1');
  const s1 = mkStore(c, [a, b]);
  const created = await s1.create(v);
  assert.equal(created.failed.length, 0);
  assert.deepEqual(a.map.get(c.id), b.map.get(c.id), 'both backends hold identical records');

  const s2 = mkStore(c, [new MemoryBackend('empty-local'), a, b]);
  const loaded = await s2.load();
  assert.equal(loaded.status, 'ok');
  assert.equal(loaded.vault.entries[0].fields.password, 'pw1');

  const wrong = await creds('wrong', 'ans');
  assert.equal((await mkStore(wrong, [a, b]).load()).status, 'none', 'wrong answers => no vault found (no oracle)');
});

test('heals an empty or stale backend after load', async () => {
  const a = new MemoryBackend('A'), b = new MemoryBackend('B');
  const c = await creds('r', 'a');
  const s1 = mkStore(c, [a]); await s1.create(newVault());
  const s2 = mkStore(c, [a, b]); await s2.load();
  await new Promise((r) => setTimeout(r, 80));
  assert.deepEqual(b.map.get(c.id).cur, a.map.get(c.id).cur, 'B was back-filled from A');
});

test('two devices edit independently and converge (no lost edits)', async () => {
  const cloud1 = new MemoryBackend('C1'), cloud2 = new MemoryBackend('C2');
  const c = await creds('r', 'a');
  const phone = mkStore(c, [new MemoryBackend('phone-local'), cloud1, cloud2]);
  let pv = newVault(); add(pv, 'Shared', 'v1');
  await phone.create(pv);

  const pc = mkStore(c, [new MemoryBackend('pc-local'), cloud1, cloud2]);
  let cv = (await pc.load()).vault;

  add(pv, 'Phone-only', 'p');                      // offline-ish edits on both
  await new Promise((r) => setTimeout(r, 3));
  add(cv, 'PC-only', 'c');

  const r1 = await phone.save(pv);                 // phone saves first
  assert.equal(r1.vault.entries.length, 2);
  const r2 = await pc.save(cv);                    // pc saves second: must merge phone's work
  assert.equal(r2.vault.entries.length, 3);
  assert.equal(r2.changed, true);
  const r3 = await phone.sync(r1.vault);           // phone pulls
  assert.equal(r3.vault.entries.length, 3);
  assert.equal(r3.changed, true);
  assert.deepEqual(r3.vault.entries.map((e) => e.title).sort(), ['PC-only', 'Phone-only', 'Shared']);

  const idle = await phone.sync(r3.vault);         // nothing new -> no write
  assert.equal(idle.wrote, false); assert.equal(idle.changed, false);
});

test('deletes propagate between devices', async () => {
  const cloud = new MemoryBackend('C'); const c = await creds('r', 'a');
  const s1 = mkStore(c, [cloud]); let v1 = newVault(); const e = add(v1, 'Temp', 'x'); await s1.create(v1);
  const s2 = mkStore(c, [cloud]); let v2 = (await s2.load()).vault;
  trashEntry(v1, e.id); const trashed = (await s1.save(v1)).vault;
  assert.ok(trashed.entries[0].trashed);
  const pulled = (await s2.sync(v2)).vault;
  assert.ok(pulled.entries[0].trashed, 'trash state reached device 2');
});

test('a backend outage is reported, other backends still get the data, and it retries', async () => {
  const good = new MemoryBackend('good'), flaky = new MemoryBackend('flaky');
  const c = await creds('r', 'a');
  const statuses = [];
  const s = mkStore(c, [good, flaky], (st) => statuses.push(st));
  flaky.down = true;
  const v = newVault(); add(v, 'A', '1');
  const out = await s.create(v);
  assert.equal(out.failed.length, 1); assert.equal(out.failed[0].name, 'flaky');
  assert.equal(statuses.at(-1).state, 'partial');
  assert.ok(good.map.has(c.id));
  flaky.down = false;
  await new Promise((r) => setTimeout(r, 120));
  assert.ok(flaky.map.has(c.id), 'retry delivered the record');
  assert.equal(statuses.at(-1).state, 'saved');
  s.close();
});

test('junk written to the record (attacker without the key) is ignored; intact copy wins', async () => {
  const a = new MemoryBackend('A'), b = new MemoryBackend('B');
  const c = await creds('r', 'a');
  const s1 = mkStore(c, [a, b]);
  const v = newVault(); add(v, 'Precious', 'pw'); await s1.create(v);
  v.name = 'v2'; await s1.save(v);                              // now cur=rev2, prev=rev1
  const other = await creds('attacker', 'guess');
  const junkEnv = await seal({ evil: true }, other.key, 99);   // valid-looking envelope, wrong key, huge rev
  a.map.set(c.id, { cur: junkEnv });                            // A fully overwritten with junk
  const s2 = mkStore(c, [a, b]);
  const r = await s2.load();
  assert.equal(r.status, 'ok');
  assert.equal(r.vault.name, 'v2', 'recovered the real data from B');
  await new Promise((res) => setTimeout(res, 80));
  assert.notEqual(a.map.get(c.id).cur.rev, 99, 'A was healed over the junk');
});

test('a record that exists but cannot be decrypted is reported as corrupt, not silently replaced', async () => {
  const a = new MemoryBackend('A'); const c = await creds('r', 'a'); const o = await creds('o', 'o');
  a.map.set(c.id, { cur: await seal({ x: 1 }, o.key, 5) });
  assert.equal((await mkStore(c, [a]).load()).status, 'corrupt');
});

test('all backends unreachable => offline (distinct from not-found)', async () => {
  const a = new MemoryBackend('A'); a.down = true; const c = await creds('r', 'a');
  assert.equal((await mkStore(c, [a]).load()).status, 'offline');
});

test('exportRecord yields a sealed, restorable file', async () => {
  const a = new MemoryBackend('A'); const c = await creds('r', 'a');
  const s = mkStore(c, [a]); const v = newVault(); add(v, 'X', 'y'); await s.create(v);
  const file = JSON.parse(JSON.stringify(s.exportRecord()));
  assert.equal(file.id, c.id);
  const fresh = new MemoryBackend('fresh'); await fresh.put(file.id, file.rec);
  assert.equal((await mkStore(c, [fresh]).load()).vault.entries[0].title, 'X');
  assert.ok(!JSON.stringify(file).includes('"y"'), 'no plaintext in export');
});
