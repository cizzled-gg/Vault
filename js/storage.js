// Storage: the page talks to databases with plain fetch() against their REST APIs.
// No SDKs, no third-party scripts => nothing to compromise in your supply chain, and the
// Content-Security-Policy can pin connect-src to just your database hosts.
//
// A "record" is { cur: envelope, prev?: envelope }. Everything in it is AES-GCM ciphertext.
// Every save goes to ALL configured backends (+ this device), so each holds an identical copy.
import { open, seal } from './crypto.js';
import { mergeVaults, vaultSig } from './model.js';

const TIMEOUT_MS = 12000;

async function http(url, init = {}, ms = TIMEOUT_MS) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(url, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', ...init, signal: ctl.signal });
  } finally { clearTimeout(timer); }
}
const trimSlash = (s) => String(s).replace(/\/+$/, '');
const validId = (id) => /^[0-9a-f]{64}$/.test(id);

// ---------- adapters ----------
export class MemoryBackend {
  constructor(name = 'Memory') { this.name = name; this.kind = 'memory'; this.map = new Map(); this.down = false; }
  async get(id) { if (this.down) throw new Error('offline'); const r = this.map.get(id); return r ? structuredClone(r) : null; }
  async put(id, rec) { if (this.down) throw new Error('offline'); this.map.set(id, structuredClone(rec)); }
}

export class IdbBackend {
  constructor(name = 'This device') { this.name = name; this.kind = 'local'; }
  #db() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('vault-local', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('records');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  async get(id) {
    const db = await this.#db();
    return new Promise((res, rej) => { const q = db.transaction('records').objectStore('records').get(id); q.onsuccess = () => res(q.result || null); q.onerror = () => rej(q.error); });
  }
  async put(id, rec) {
    const db = await this.#db();
    return new Promise((res, rej) => { const t = db.transaction('records', 'readwrite'); t.objectStore('records').put(rec, id); t.oncomplete = () => res(); t.onerror = () => rej(t.error); });
  }
  async wipe() {
    const db = await this.#db();
    return new Promise((res) => { const t = db.transaction('records', 'readwrite'); t.objectStore('records').clear(); t.oncomplete = () => res(); });
  }
}

/** Firebase Realtime Database via REST. Rules: see firebase/database.rules.json */
export class RtdbBackend {
  constructor({ name, url }) { this.name = name || 'Firebase RTDB'; this.kind = 'rtdb'; this.base = trimSlash(url); }
  async get(id) {
    if (!validId(id)) throw new Error('bad id');
    const r = await http(`${this.base}/vault/${id}.json`);
    if (!r.ok) throw new Error(`${this.name}: HTTP ${r.status}`);
    return (await r.json()) || null;
  }
  async put(id, rec) {
    if (!validId(id)) throw new Error('bad id');
    const r = await http(`${this.base}/vault/${id}.json`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(rec) });
    if (!r.ok) throw new Error(`${this.name}: HTTP ${r.status}`);
  }
}

/** Cloud Firestore via REST. Rules: see firebase/firestore.rules. Documents max out at ~1 MiB. */
export class FirestoreBackend {
  constructor({ name, projectId, apiKey, database = '(default)' }) {
    this.name = name || 'Firestore'; this.kind = 'firestore';
    this.doc = (id) => `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(database)}/documents/vault/${id}?key=${encodeURIComponent(apiKey)}`;
  }
  async get(id) {
    if (!validId(id)) throw new Error('bad id');
    const r = await http(this.doc(id));
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`${this.name}: HTTP ${r.status}`);
    const f = (await r.json()).fields || {};
    const out = {};
    for (const k of ['cur', 'prev']) if (f[k]?.stringValue) out[k] = JSON.parse(f[k].stringValue);
    return out.cur ? out : null;
  }
  async put(id, rec) {
    if (!validId(id)) throw new Error('bad id');
    const fields = {};
    for (const k of ['cur', 'prev']) if (rec[k]) fields[k] = { stringValue: JSON.stringify(rec[k]) };
    const r = await http(this.doc(id), { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fields }) });
    if (!r.ok) throw new Error(`${this.name}: HTTP ${r.status}`);
  }
}

/** Any HTTPS endpoint with GET/PUT /v/:id  (e.g. the included Cloudflare Worker + KV). */
export class HttpBackend {
  constructor({ name, url }) { this.name = name || 'Cloudflare Worker'; this.kind = 'http'; this.base = trimSlash(url); }
  async get(id) {
    if (!validId(id)) throw new Error('bad id');
    const r = await http(`${this.base}/v/${id}`);
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`${this.name}: HTTP ${r.status}`);
    return r.json();
  }
  async put(id, rec) {
    if (!validId(id)) throw new Error('bad id');
    const r = await http(`${this.base}/v/${id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(rec) });
    if (!r.ok) throw new Error(`${this.name}: HTTP ${r.status}`);
  }
}

export function makeBackend(cfg) {
  switch (cfg.kind) {
    case 'rtdb': return new RtdbBackend(cfg);
    case 'firestore': return new FirestoreBackend(cfg);
    case 'http': return new HttpBackend(cfg);
    default: throw new Error('Unknown backend kind: ' + cfg.kind);
  }
}

// ---------- the store ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class VaultStore {
  /**
   * @param {{id:string,key:CryptoKey,backends:object[],onStatus?:(s:object)=>void,retryMs?:number}} o
   * backends[0] is conventionally the local device store; the rest are remote.
   */
  constructor({ id, key, backends, onStatus, retryMs = 4000 }) {
    this.id = id; this.key = key; this.backends = backends; this.onStatus = onStatus || (() => {});
    this.rev = 0; this.cur = null; this.prev = null; this.seen = new Set();
    this.queue = Promise.resolve(); this.failed = new Set(); this.retryMs = retryMs; this.retryTimer = null; this.closed = false;
  }

  async #readAll() {
    return Promise.all(this.backends.map(async (b) => {
      try { return { b, rec: await b.get(this.id), ok: true }; } catch (err) { return { b, rec: null, ok: false, err }; }
    }));
  }

  #candidates(results) {
    const m = new Map();
    for (const r of results) for (const k of ['cur', 'prev']) {
      const env = r.rec && r.rec[k];
      if (env && env.v === 1 && env.iv && !m.has(env.iv)) m.set(env.iv, { env, from: r.b.name, rec: r.rec, isCur: k === 'cur' });
    }
    return [...m.values()].sort((a, b) => b.env.rev - a.env.rev || b.env.ts - a.env.ts);
  }

  #status(extra) { this.onStatus({ rev: this.rev, ...extra }); }

  /** Find and decrypt the newest intact copy across all backends. */
  async load() {
    const res = await this.#readAll();
    const cands = this.#candidates(res);
    const down = res.filter((r) => !r.ok).map((r) => r.b.name);
    const remoteUp = res.some((r) => r.ok && r.b.kind !== 'local' && r.b.kind !== 'memory');
    if (!cands.length) return { status: res.some((r) => r.ok) ? 'none' : 'offline', down, remoteUp };
    const junk = new Set();
    for (const c of cands) {
      try {
        const vault = await open(c.env, this.key);
        this.rev = c.env.rev; this.cur = c.env; this.prev = c.isCur ? (c.rec.prev || null) : null;
        this.seen.add(c.env.iv);
        this.#heal(res, junk);
        return { status: 'ok', vault, from: c.from, rev: c.env.rev };
      } catch (_) { junk.add(c.env.iv); /* junk or foreign record: try the next candidate */ }
    }
    return { status: 'corrupt' };
  }

  // Bring any backend that is behind, empty, or holding a copy we proved undecryptable up to date.
  #heal(res, junk = new Set()) {
    for (const r of res) {
      if (!r.ok) { this.failed.add(r.b); continue; }
      const cur = r.rec && r.rec.cur;
      const behind = !cur || cur.rev < this.rev || (cur.rev === this.rev && cur.iv !== this.cur.iv) || junk.has(cur.iv);
      if (behind) this.failed.add(r.b);
    }
    if (this.failed.size) this.#scheduleRetry(0);
  }

  async create(vault) {
    this.rev = 0; this.cur = null; this.prev = null;
    return this.#write(vault, 1);
  }

  async #write(vault, rev) {
    const env = await seal(vault, this.key, rev);
    const rec = { cur: env, prev: this.cur || null };
    if (!rec.prev) delete rec.prev;
    const results = await Promise.all(this.backends.map(async (b) => {
      try { await b.put(this.id, rec); this.failed.delete(b); return { name: b.name, ok: true }; } catch (err) { this.failed.add(b); return { name: b.name, ok: false, error: String(err.message || err) }; }
    }));
    this.prev = this.cur; this.cur = env; this.rev = rev; this.seen.add(env.iv);
    const failed = results.filter((r) => !r.ok);
    this.#status({ state: failed.length ? (failed.length === results.length ? 'offline' : 'partial') : 'saved', ok: results.length - failed.length, total: results.length, failed });
    if (failed.length) this.#scheduleRetry(this.retryMs);
    return { results, failed };
  }

  #scheduleRetry(ms) {
    if (this.closed || this.retryTimer) return;
    this.retryTimer = setTimeout(async () => {
      this.retryTimer = null;
      if (this.closed || !this.cur) return;
      const rec = { cur: this.cur, ...(this.prev ? { prev: this.prev } : {}) };
      const targets = [...this.failed];
      let anyFail = false;
      await Promise.all(targets.map(async (b) => { try { await b.put(this.id, rec); this.failed.delete(b); } catch (_) { anyFail = true; } }));
      const total = this.backends.length;
      this.#status({ state: anyFail ? (this.failed.size === total ? 'offline' : 'partial') : 'saved', ok: total - this.failed.size, total, failed: [...this.failed].map((b) => ({ name: b.name, ok: false })) });
      if (anyFail) this.#scheduleRetry(Math.min(60000, this.retryMs * 2));
    }, ms);
  }

  /** Retry any failed backend right now (e.g. when the browser comes back online). */
  retryNow() { if (this.retryTimer) { clearTimeout(this.retryTimer); this.retryTimer = null; } if (this.failed.size) this.#scheduleRetry(0); }

  /**
   * Merge anything newer found remotely into `vault`, then write.
   * @returns {{vault:object, changed:boolean, wrote:boolean}}
   */
  save(vault, { onlyIfNew = false } = {}) {
    const run = this.queue.then(() => this.#saveInner(vault, onlyIfNew));
    this.queue = run.catch(() => {});
    return run;
  }
  sync(vault) { return this.save(vault, { onlyIfNew: true }); }

  async #saveInner(vault, onlyIfNew) {
    this.#status({ state: 'saving' });
    const res = await this.#readAll();
    let merged = vault, newestRemote = null, maxRev = this.rev;
    const junk = new Set();
    const fresh = this.#candidates(res).filter((c) => !this.seen.has(c.env.iv) && c.env.rev >= this.rev).reverse();   // oldest first
    for (const c of fresh) {
      try {
        const remote = await open(c.env, this.key);
        merged = mergeVaults(merged, remote);
        newestRemote = { vault: remote, env: c.env, rec: c.rec, isCur: c.isCur };
        maxRev = Math.max(maxRev, c.env.rev);
      } catch (_) { junk.add(c.env.iv); /* written by someone without the key: ignore, then overwrite */ }
      this.seen.add(c.env.iv);
    }
    const changed = vaultSig(merged) !== vaultSig(vault);
    const needWrite = !onlyIfNew || !newestRemote || vaultSig(merged) !== vaultSig(newestRemote.vault);
    if (onlyIfNew && !needWrite) {
      this.rev = maxRev; this.cur = newestRemote.env; this.prev = newestRemote.isCur ? (newestRemote.rec.prev || null) : null;
      this.#heal(res, junk);
      this.#status({ state: this.failed.size ? 'partial' : 'saved', ok: this.backends.length - this.failed.size, total: this.backends.length, failed: [] });
      return { vault: merged, changed, wrote: false };
    }
    if (onlyIfNew && !newestRemote) { this.#heal(res, junk); return { vault, changed: false, wrote: false }; }
    await this.#write(merged, maxRev + 1);
    return { vault: merged, changed, wrote: true };
  }

  /** The sealed record for download. Ciphertext only; useless without your answers. */
  exportRecord() { return { app: 'vault', format: 1, id: this.id, exported: Date.now(), rec: { cur: this.cur, ...(this.prev ? { prev: this.prev } : {}) } }; }

  close() { this.closed = true; clearTimeout(this.retryTimer); this.retryTimer = null; this.key = null; }
}

/** Probe a backend without touching real data: reads a random id and expects "not found". */
export async function probeBackend(b) {
  const t0 = Date.now();
  const id = [...crypto.getRandomValues(new Uint8Array(32))].map((x) => x.toString(16).padStart(2, '0')).join('');
  try { const rec = await b.get(id); return { ok: rec === null, ms: Date.now() - t0, error: rec === null ? '' : 'unexpected data' }; }
  catch (err) { return { ok: false, ms: Date.now() - t0, error: String(err.message || err) }; }
}
export { sleep };
