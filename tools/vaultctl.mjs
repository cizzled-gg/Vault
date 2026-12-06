#!/usr/bin/env node
// Backup / restore the SEALED record directly from a backend. Works in Termux or on Windows with Node 18+.
// Needs no service-account key: reads and writes go through the same public rules the web app uses.
// The file contains ciphertext only; it is useless without your identification answers.
//
//   node tools/vaultctl.mjs pull <rtdb|http> <base-url> <vault-id> [out.json]
//   node tools/vaultctl.mjs push <rtdb|http> <base-url> <file.json>
//
// Find your vault id in the app: Settings -> Data -> "Vault location id".
import fs from 'node:fs/promises';

const [cmd, kind, base, a3, a4] = process.argv.slice(2);
const url = (id) => (kind === 'rtdb' ? `${base.replace(/\/+$/, '')}/vault/${id}.json` : `${base.replace(/\/+$/, '')}/v/${id}`);
const bail = (m) => { console.error(m); process.exit(1); };
if (!['pull', 'push'].includes(cmd) || !['rtdb', 'http'].includes(kind) || !base) {
  bail('usage:\n  vaultctl pull <rtdb|http> <base-url> <vault-id> [out.json]\n  vaultctl push <rtdb|http> <base-url> <file.json>');
}

if (cmd === 'pull') {
  if (!/^[0-9a-f]{64}$/.test(a3 || '')) bail('vault id must be 64 hex characters');
  const r = await fetch(url(a3), { cache: 'no-store' });
  if (!r.ok) bail(`HTTP ${r.status}`);
  const rec = await r.json();
  if (!rec || !rec.cur) bail('no record at that id');
  const out = a4 || `vault-${a3.slice(0, 8)}.sealed.json`;
  await fs.writeFile(out, JSON.stringify({ app: 'vault', format: 1, id: a3, exported: Date.now(), rec }, null, 1));
  console.log(`saved ${out}  (rev ${rec.cur.rev}, ${new Date(rec.cur.ts).toISOString()})`);
} else {
  const f = JSON.parse(await fs.readFile(a3, 'utf8'));
  if (f.app !== 'vault' || !/^[0-9a-f]{64}$/.test(f.id) || !f.rec?.cur) bail('not a sealed vault file');
  const r = await fetch(url(f.id), { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(f.rec) });
  if (!r.ok) bail(`HTTP ${r.status}`);
  console.log(`restored rev ${f.rec.cur.rev} to ${base}`);
}
