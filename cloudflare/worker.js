// Optional second/third backend: a tiny Cloudflare Worker + KV store (free tier is plenty).
//   GET /v/<64-hex id>  -> the sealed record, or 404
//   PUT /v/<64-hex id>  -> store the sealed record
// There is no listing endpoint, no delete endpoint, and the body is shape- and size-checked.
// Only ciphertext ever reaches this Worker. It cannot read your data.
//
// Deploy:  npx wrangler kv namespace create VAULT   (paste the id into wrangler.toml)
//          npx wrangler deploy
// Then set ALLOWED_ORIGINS in wrangler.toml to the exact origin(s) your vault page is served from.

const MAX_BODY = 3_000_000;
const b64re = /^[A-Za-z0-9+/]+={0,2}$/;

function validEnvelope(e) {
  return e && e.v === 1 && Number.isInteger(e.rev) && e.rev >= 0 && typeof e.ts === 'number'
    && typeof e.iv === 'string' && e.iv.length === 16 && b64re.test(e.iv)
    && typeof e.ct === 'string' && e.ct.length < MAX_BODY && b64re.test(e.ct)
    && (e.z === undefined || e.z === 0 || e.z === 1);
}

export default {
  async fetch(req, env) {
    const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
    const origin = req.headers.get('Origin');
    const originOk = !origin || allowed.includes(origin);        // non-browser callers (Termux, curl) send no Origin
    const base = {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json',
      'X-Content-Type-Options': 'nosniff',
      'Access-Control-Allow-Origin': origin && originOk ? origin : 'null',
      'Access-Control-Allow-Methods': 'GET,PUT,OPTIONS',
      'Access-Control-Allow-Headers': 'content-type',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    };
    const reply = (code, obj) => new Response(obj === undefined ? null : JSON.stringify(obj), { status: code, headers: base });

    if (!originOk) return reply(403, { error: 'origin not allowed' });
    if (req.method === 'OPTIONS') return reply(204);

    const m = new URL(req.url).pathname.match(/^\/v\/([0-9a-f]{64})$/);
    if (!m) return reply(404, { error: 'not found' });
    const key = 'v:' + m[1];

    if (req.method === 'GET') {
      const v = await env.VAULT.get(key);
      return v ? new Response(v, { status: 200, headers: base }) : reply(404, { error: 'not found' });
    }
    if (req.method === 'PUT') {
      const text = await req.text();
      if (text.length > MAX_BODY * 2) return reply(413, { error: 'too large' });
      let rec;
      try { rec = JSON.parse(text); } catch { return reply(400, { error: 'bad json' }); }
      const keys = Object.keys(rec || {});
      if (!rec || !validEnvelope(rec.cur) || keys.some((k) => k !== 'cur' && k !== 'prev') || (rec.prev && !validEnvelope(rec.prev))) {
        return reply(400, { error: 'bad record' });
      }
      await env.VAULT.put(key, JSON.stringify({ cur: rec.cur, ...(rec.prev ? { prev: rec.prev } : {}) }));
      return reply(200, { ok: true });
    }
    return reply(405, { error: 'method not allowed' });
  },
};
