import test from 'node:test';
import assert from 'node:assert/strict';
import {
  newVault, makeEntry, saveEntry, trashEntry, restoreEntry, purgeEntry, deleteFolder, mergeVaults, vaultSig,
  matchEntry, audit, daysUntil, toCsv, parseCsv, exportCsv, importCsv, subtitleOf, urlOf, saveType,
} from '../js/model.js';
import { TYPES, CATS, TYPE_BY_ID, allTypes, fieldsFor } from '../js/types.js';
import { WORDS, generatePassword, generatePassphrase, generatePin, estimateBits, strengthLabel, randInt, SETS } from '../js/gen.js';

const mk = (v, type, title, fields = {}) => { const e = makeEntry(type, '', title); e.fields = fields; return saveEntry(v, e); };

test('catalogue has 50+ unique, well-formed types in known categories', () => {
  assert.ok(TYPES.length >= 50, `only ${TYPES.length}`);
  assert.equal(new Set(TYPES.map((t) => t.id)).size, TYPES.length, 'duplicate type ids');
  const cats = new Set(CATS.map((c) => c.id));
  for (const t of TYPES) {
    assert.ok(cats.has(t.cat), t.id + ' bad category');
    assert.ok(t.fields.length >= 1, t.id + ' has no fields');
    assert.equal(new Set(t.fields.map((f) => f.k)).size, t.fields.length, t.id + ' duplicate field keys');
    for (const f of t.fields) if (f.t === 'select') assert.ok(f.opts?.length > 1, `${t.id}.${f.k} select needs options`);
  }
  assert.equal(TYPE_BY_ID.login.fields[2].t, 'secret');
});

test('word list is large, unique, lowercase', () => {
  assert.ok(WORDS.length >= 480, 'only ' + WORDS.length);
  assert.equal(new Set(WORDS).size, WORDS.length);
  assert.ok(WORDS.every((w) => /^[a-z]{3,}$/.test(w)));
});

test('password generator honours sets, length, ambiguity and excludes', () => {
  for (let i = 0; i < 200; i++) {
    const { value, bits } = generatePassword({ length: 16, noAmbiguous: true, exclude: 'abc' });
    assert.equal(value.length, 16);
    assert.ok(/[a-z]/.test(value) && /[A-Z]/.test(value) && /\d/.test(value) && /[^A-Za-z0-9]/.test(value));
    assert.ok(!/[Il1O0o|`'"abc]/.test(value));
    assert.ok(bits > 90);
  }
  assert.throws(() => generatePassword({ lower: false, upper: false, digits: false, symbols: false }));
  assert.match(generatePassword({ length: 10, upper: false, symbols: false, digits: false }).value, /^[a-z]{10}$/);
});

test('randInt is uniform enough (chi-square) and in range', () => {
  const n = 7, counts = Array(n).fill(0), trials = 70000;
  for (let i = 0; i < trials; i++) counts[randInt(n)]++;
  const exp = trials / n;
  const chi = counts.reduce((a, c) => a + (c - exp) ** 2 / exp, 0);
  assert.ok(chi < 22.5, 'chi-square ' + chi);                   // df=6, p~0.001
});

test('passphrase and pin generators', () => {
  const p = generatePassphrase({ words: 6, sep: ' ', capitalize: true, addNumber: true });
  assert.equal(p.value.split(' ').length, 6);
  assert.ok(p.bits > 6 * 8.5);
  assert.match(generatePin(8).value, /^\d{8}$/);
});

test('strength estimator ranks sensibly', () => {
  const weak = ['password', 'Password1', '123456', 'qwerty123', 'aaaaaaaaaaaa', 'abcdefgh'];
  for (const w of weak) assert.ok(estimateBits(w) < 40, `${w} = ${estimateBits(w)}`);
  assert.ok(estimateBits('sunsetbeach') < 25, 'dictionary words are weak');
  assert.ok(estimateBits(generatePassword({ length: 20 }).value) >= 100);
  assert.ok(estimateBits(generatePassphrase({ words: 8 }).value) >= 60);
  assert.equal(strengthLabel(10).level, 0);
  assert.equal(strengthLabel(120).level, 4);
});

test('entries: history of hidden fields, soft delete, purge tombstones', () => {
  const v = newVault();
  const e = mk(v, 'login', 'Example', { username: 'me', password: 'one' });
  const copy = structuredClone(e); copy.fields.password = 'two';
  saveEntry(v, copy);
  assert.equal(v.entries.length, 1);
  assert.deepEqual(v.entries[0].hist.map((h) => h.old), ['one']);
  trashEntry(v, e.id); assert.ok(v.entries[0].trashed);
  restoreEntry(v, e.id); assert.equal(v.entries[0].trashed, 0);
  purgeEntry(v, e.id);
  assert.equal(v.entries.length, 0);
  assert.ok(v.tomb[e.id]);
});

test('merge: union, last-writer-wins per entry, delete wins over stale copy, resurrection by newer edit', async () => {
  const base = newVault();
  const a1 = mk(base, 'login', 'Shared', { password: 'v1' });
  const phone = structuredClone(base), pc = structuredClone(base);
  await new Promise((r) => setTimeout(r, 5));
  const pe = phone.entries[0]; pe.fields.password = 'phone-edit'; saveEntry(phone, pe);
  mk(phone, 'note', 'Only on phone');
  await new Promise((r) => setTimeout(r, 5));
  const ce = pc.entries[0]; ce.fields.password = 'pc-edit-later'; saveEntry(pc, ce);
  mk(pc, 'note', 'Only on pc');
  const m1 = mergeVaults(phone, pc), m2 = mergeVaults(pc, phone);
  for (const m of [m1, m2]) {
    assert.equal(m.entries.length, 3);
    assert.equal(m.entries.find((e) => e.id === a1.id).fields.password, 'pc-edit-later');
  }
  assert.equal(vaultSig(m1), vaultSig(m2), 'merge is commutative');
  assert.equal(vaultSig(mergeVaults(m1, m1)), vaultSig(m1), 'merge is idempotent');
  // delete on one device, stale copy on the other
  const gone = structuredClone(m1); purgeEntry(gone, a1.id);
  const merged = mergeVaults(m1, gone);
  assert.ok(!merged.entries.some((e) => e.id === a1.id), 'tombstone removes stale copy');
  // newer edit after the delete resurrects it
  await new Promise((r) => setTimeout(r, 5));
  const back = structuredClone(m1); const be = back.entries.find((e) => e.id === a1.id); be.fields.password = 'revived'; saveEntry(back, be);
  assert.ok(mergeVaults(gone, back).entries.some((e) => e.id === a1.id));
});

test('merge: folders and settings', async () => {
  const a = newVault(); const b = structuredClone(a);
  await new Promise((r) => setTimeout(r, 5));
  deleteFolder(b, b.folders[0].id);
  b.settings.theme = 'neon'; b.settingsUpdated = Date.now();
  const m = mergeVaults(a, b);
  assert.equal(m.folders.length, a.folders.length - 1);
  assert.equal(m.settings.theme, 'neon');
});

test('search: text, tags, type, favourites; hidden fields are never matched', () => {
  const v = newVault();
  const e = mk(v, 'bank', 'HDFC Savings', { bank: 'HDFC', account_number: '9988776655', online_password: 'sekret-xyz' });
  e.tags = ['money']; e.fav = true; saveEntry(v, e);
  mk(v, 'note', 'Grocery list', { note: 'milk eggs' });
  const hit = (q) => v.entries.filter((x) => matchEntry(v, x, q)).map((x) => x.title);
  assert.deepEqual(hit('hdfc'), ['HDFC Savings']);
  assert.deepEqual(hit('tag:money'), ['HDFC Savings']);
  assert.deepEqual(hit('is:fav'), ['HDFC Savings']);
  assert.deepEqual(hit('type:note'), ['Grocery list']);
  assert.deepEqual(hit('milk'), ['Grocery list']);
  assert.deepEqual(hit('sekret'), [], 'password must not be searchable');
  assert.deepEqual(hit('9988'), [], 'secret account number must not be searchable');
  assert.equal(hit('').length, 2);
});

test('custom types and extra fields render through fieldsFor', () => {
  const v = newVault();
  saveType(v, { id: 'c1', name: 'Locker', icon: '🧳', cat: 'home', fields: [{ k: 'code', l: 'Code', t: 'pin' }] });
  assert.equal(allTypes(v).length, TYPES.length + 1);
  const e = mk(v, 'c1', 'Gym locker', { code: '1234' });
  e.extra.push({ id: 'z', label: 'Spare', kind: 'secret', value: 'abc' });
  assert.deepEqual(fieldsFor(v, e).map((f) => f.l), ['Code', 'Spare']);
});

test('audit: weak, reused, expiring', () => {
  const v = newVault();
  mk(v, 'login', 'A', { password: 'password1' });
  mk(v, 'login', 'B', { password: 'Zk3$vT9!qLw0#mNx2pQa' });
  mk(v, 'login', 'C', { password: 'Zk3$vT9!qLw0#mNx2pQa' });
  const soon = new Date(Date.now() + 10 * 86400000); const iso = `${soon.getFullYear()}-${String(soon.getMonth() + 1).padStart(2, '0')}-${String(soon.getDate()).padStart(2, '0')}`;
  mk(v, 'passport', 'My passport', { expiry_date: iso });
  const a = audit(v);
  assert.deepEqual(a.weak.map((w) => w.entry.title), ['A']);
  assert.equal(a.reused.length, 1);
  assert.deepEqual(a.reused[0].map((e) => e.title).sort(), ['B', 'C']);
  assert.equal(a.expiring.length, 1);
  assert.equal(a.expiring[0].days, 10);
  assert.equal(daysUntil('2000-01-01'), daysUntil('2000-01-01'));
  assert.equal(daysUntil('garbage'), null);
});

test('CSV: round trip with quotes/newlines, KeePassXC + Chrome + Bitwarden import', () => {
  const rows = [['a', 'b,c', 'd"e', 'line1\nline2'], ['', 'x', '', 'y']];
  assert.deepEqual(parseCsv(toCsv(rows)), rows);
  assert.deepEqual(parseCsv('﻿a,b\r\n1,2\r\n'), [['a', 'b'], ['1', '2']]);

  const v = newVault();
  const kp = 'Group,Title,Username,Password,URL,Notes,TOTP\nWork,Git,alice,pw1,https://git.example,"multi\nline",otpauth://x\n';
  assert.equal(importCsv(v, kp), 1);
  const e = v.entries[0];
  assert.equal(e.title, 'Git'); assert.equal(e.fields.password, 'pw1'); assert.equal(e.notes, 'multi\nline');
  assert.equal(v.folders.find((f) => f.id === e.folder).name, 'Work');
  assert.equal(urlOf(v, e), 'https://git.example');
  assert.equal(subtitleOf(v, e), 'alice');

  assert.equal(importCsv(v, 'name,url,username,password,note\nSite,https://s.io,bob,pw2,hello\n'), 1);
  assert.equal(importCsv(v, 'folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\nF,0,login,BW,n,,0,https://b.io,carol,pw3,\n'), 1);
  assert.equal(v.entries.length, 3);
  assert.throws(() => importCsv(v, 'foo,bar\n1,2\n'));

  const out = exportCsv(v);
  const back = parseCsv(out);
  assert.equal(back.length, 4);
  assert.deepEqual(back[0].slice(0, 5), ['Group', 'Title', 'Username', 'Password', 'URL']);
  assert.ok(out.includes('pw1') && out.includes('pw3'));
});
