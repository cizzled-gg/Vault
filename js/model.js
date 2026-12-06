// Vault data model: entries, folders, merge (multi-device), search, audit, CSV.
import { randomBytes, hex } from './crypto.js';
import { typeOf, fieldsFor, valueOf, HIDDEN_KINDS, TYPES, slug } from './types.js';
import { estimateBits } from './gen.js';

export const uid = () => hex(randomBytes(8));
const now = () => Date.now();

export const DEFAULT_SETTINGS = {
  theme: 'aurora', hue: null, radius: 16, density: 'cozy', font: 'system', fx: true,
  autoLockMin: 5, lockOnHideSec: 60, clipClearSec: 20, revealSec: 15, sort: 'title', view: 'comfortable',
};

export function defaultFolders() {
  const mk = (name, icon, color) => ({ id: uid(), name, icon, color, updated: now() });
  return [mk('Personal', '🙂', '#7c5cff'), mk('Finance', '💰', '#19c37d'), mk('Work', '💼', '#18b6e8'),
    mk('Devices', '📡', '#f5b83d'), mk('Crypto', '₿', '#ff7a59'), mk('Documents', '🪪', '#ff4d8d')];
}

export function newVault(name = 'My Vault') {
  return { v: 1, name, created: now(), updated: now(), folders: defaultFolders(), entries: [], customTypes: [], tomb: {}, settings: { ...DEFAULT_SETTINGS }, settingsUpdated: now() };
}
export function touchSettings(vault) { vault.settingsUpdated = now(); vault.updated = now(); }

// ---------- entries ----------
export function makeEntry(typeId, folder = '', title = '') {
  const t = now();
  return { id: uid(), type: typeId, folder, title, fields: {}, extra: [], tags: [], notes: '', fav: false, icon: '', color: '', expires: '', files: [], hist: [], created: t, updated: t, trashed: 0 };
}

export function saveEntry(vault, entry) {
  // Insert or replace; records previous values of hidden fields in the entry's history.
  const i = vault.entries.findIndex((e) => e.id === entry.id);
  entry.updated = now();
  if (i >= 0) {
    const old = vault.entries[i];
    const defs = fieldsFor(vault, entry);
    const hist = old.hist ? old.hist.slice() : [];
    for (const f of defs) {
      if (!HIDDEN_KINDS.has(f.t)) continue;
      const a = valueOf(old, f), b = valueOf(entry, f);
      if (a && a !== b) hist.push({ ts: now(), k: f.l, old: a });
    }
    entry.hist = hist.slice(-25);
    vault.entries[i] = entry;
  } else vault.entries.push(entry);
  vault.updated = now();
  return entry;
}
export function trashEntry(vault, id) { const e = vault.entries.find((x) => x.id === id); if (e) { e.trashed = now(); e.updated = now(); vault.updated = now(); } }
export function restoreEntry(vault, id) { const e = vault.entries.find((x) => x.id === id); if (e) { e.trashed = 0; e.updated = now(); vault.updated = now(); } }
export function purgeEntry(vault, id) {
  vault.entries = vault.entries.filter((e) => e.id !== id);
  vault.tomb[id] = now(); vault.updated = now();
}
export function emptyTrash(vault) { for (const e of vault.entries.filter((x) => x.trashed)) purgeEntry(vault, e.id); }

export function saveFolder(vault, f) {
  const i = vault.folders.findIndex((x) => x.id === f.id);
  f.updated = now();
  if (i >= 0) vault.folders[i] = f; else vault.folders.push(f);
  vault.updated = now();
}
export function deleteFolder(vault, id) {
  vault.folders = vault.folders.filter((f) => f.id !== id);
  vault.tomb['f:' + id] = now();
  for (const e of vault.entries) if (e.folder === id) { e.folder = ''; e.updated = now(); }
  vault.updated = now();
}
export function saveType(vault, t) {
  vault.customTypes = vault.customTypes || [];
  const i = vault.customTypes.findIndex((x) => x.id === t.id);
  t.updated = now();
  if (i >= 0) vault.customTypes[i] = t; else vault.customTypes.push(t);
  vault.updated = now();
}
export function deleteType(vault, id) {
  vault.customTypes = (vault.customTypes || []).filter((t) => t.id !== id);
  vault.tomb['t:' + id] = now(); vault.updated = now();
}

// ---------- merge (multi-device sync) ----------
export function mergeVaults(a, b) {
  if (!b) return a;
  const tomb = { ...(b.tomb || {}) };
  for (const [k, v] of Object.entries(a.tomb || {})) tomb[k] = Math.max(tomb[k] || 0, v);
  const mergeList = (la, lb, prefix) => {
    const m = new Map();
    for (const x of [...(lb || []), ...(la || [])]) {            // local last => wins ties
      const cur = m.get(x.id);
      if (!cur || (x.updated || 0) >= (cur.updated || 0)) m.set(x.id, x);
    }
    return [...m.values()].filter((x) => !(tomb[prefix + x.id] && tomb[prefix + x.id] >= (x.updated || 0)));
  };
  const useB = (b.settingsUpdated || 0) > (a.settingsUpdated || 0);
  return {
    ...a,
    name: useB ? b.name : a.name,
    entries: mergeList(a.entries, b.entries, ''),
    folders: mergeList(a.folders, b.folders, 'f:'),
    customTypes: mergeList(a.customTypes, b.customTypes, 't:'),
    tomb,
    settings: useB ? b.settings : a.settings,
    settingsUpdated: Math.max(a.settingsUpdated || 0, b.settingsUpdated || 0),
    updated: Math.max(a.updated || 0, b.updated || 0),
  };
}

/** Cheap fingerprint of "what's in the vault" to detect whether a merge changed anything. */
export function vaultSig(v) {
  const part = (l, p) => (l || []).map((x) => `${p}${x.id}:${x.updated || 0}:${x.trashed || 0}`).sort().join('|');
  return [part(v.entries, ''), part(v.folders, 'f'), part(v.customTypes, 't'), Object.keys(v.tomb || {}).sort().join(','), v.settingsUpdated || 0].join('#');
}

// ---------- display helpers ----------
const SUB_KINDS = new Set(['text', 'email', 'phone', 'number', 'select']);
export function subtitleOf(vault, e) {
  for (const f of fieldsFor(vault, e)) {
    if (!SUB_KINDS.has(f.t)) continue;
    const v = valueOf(e, f);
    if (v && !(f.t === 'select')) return String(v).split('\n')[0].slice(0, 80);
  }
  return '';
}
export function urlOf(vault, e) {
  for (const f of fieldsFor(vault, e)) if (f.t === 'url') { const v = valueOf(e, f); if (v) return v; }
  return '';
}
export function firstSecret(vault, e) {
  for (const f of fieldsFor(vault, e)) if (f.t === 'secret') { const v = valueOf(e, f); if (v) return v; }
  return '';
}

// ---------- search ----------
export function matchEntry(vault, e, query) {
  const q = (query || '').trim().toLowerCase();
  if (!q) return true;
  const defs = fieldsFor(vault, e);
  const hay = [e.title, e.notes, (e.tags || []).join(' '), typeOf(vault, e.type)?.name || ''];
  for (const f of defs) if (!HIDDEN_KINDS.has(f.t) && f.t !== 'totp') hay.push(valueOf(e, f), f.l);
  const text = hay.join('\n').toLowerCase();
  return q.split(/\s+/).every((tok) => {
    if (tok.startsWith('tag:')) return (e.tags || []).some((t) => t.toLowerCase() === tok.slice(4));
    if (tok.startsWith('type:')) return e.type === tok.slice(5) || (typeOf(vault, e.type)?.name || '').toLowerCase().includes(tok.slice(5));
    if (tok === 'is:fav') return !!e.fav;
    return text.includes(tok);
  });
}

// ---------- audit ----------
export function daysUntil(dateStr, ref = now()) {
  const m = String(dateStr || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const target = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  const t = new Date(ref);                                   // compare calendar days in the user's local time
  const today = Date.UTC(t.getFullYear(), t.getMonth(), t.getDate());
  return Math.round((target - today) / 86400000);
}
const EXPIRY_LABEL = /expir|renew|valid until|due|end|next bill|until|insurance expiry/i;
export function expiryDates(vault, e) {
  const out = [];
  for (const f of fieldsFor(vault, e)) if (f.t === 'date' && EXPIRY_LABEL.test(f.l)) { const v = valueOf(e, f); if (v) out.push({ label: f.l, date: v }); }
  if (e.expires) out.push({ label: 'Expires', date: e.expires });
  return out;
}

export function audit(vault, ref = now(), horizonDays = 45) {
  const live = vault.entries.filter((e) => !e.trashed);
  const weak = [], expiring = [], old = [];
  const byPw = new Map();
  for (const e of live) {
    for (const f of fieldsFor(vault, e)) {
      if (f.t !== 'secret') continue;
      const v = valueOf(e, f);
      if (!v) continue;
      const bits = estimateBits(v);
      if (bits < 60 && /pass|pin|secret|token|key/i.test(f.l)) weak.push({ entry: e, field: f.l, bits });
      if (/pass/i.test(f.l)) { if (!byPw.has(v)) byPw.set(v, []); byPw.get(v).push(e); }
      if (/pass/i.test(f.l) && ref - (e.updated || 0) > 365 * 86400000) old.push({ entry: e, field: f.l, days: Math.floor((ref - e.updated) / 86400000) });
    }
    for (const x of expiryDates(vault, e)) {
      const d = daysUntil(x.date, ref);
      if (d != null && d <= horizonDays) expiring.push({ entry: e, label: x.label, date: x.date, days: d });
    }
  }
  const reused = [...byPw.values()].filter((l) => new Set(l.map((e) => e.id)).size > 1).map((l) => [...new Map(l.map((e) => [e.id, e])).values()]);
  expiring.sort((a, b) => a.days - b.days);
  return { weak, reused, old, expiring };
}

// ---------- CSV ----------
export function toCsv(rows) {
  return rows.map((r) => r.map((c) => {
    const s = String(c ?? '');
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }).join(',')).join('\r\n');
}

export function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  const s = String(text).replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); if (row.length > 1 || row[0] !== '') rows.push(row); }
  return rows;
}

export function exportCsv(vault) {
  const folderName = (id) => (vault.folders.find((f) => f.id === id) || {}).name || '';
  const rows = [['Group', 'Title', 'Username', 'Password', 'URL', 'Notes', 'TOTP', 'Type', 'Tags', 'Fields (JSON)']];
  for (const e of vault.entries.filter((x) => !x.trashed)) {
    const defs = fieldsFor(vault, e);
    const get = (pred) => { for (const f of defs) if (pred(f)) { const v = valueOf(e, f); if (v) return v; } return ''; };
    const all = {};
    for (const f of defs) { const v = valueOf(e, f); if (v) all[f.l] = v; }
    rows.push([folderName(e.folder), e.title, get((f) => /^(username|user|login|handle)/i.test(f.l)) || get((f) => f.t === 'email'),
      get((f) => f.t === 'secret'), get((f) => f.t === 'url'), e.notes, get((f) => f.t === 'totp'), typeOf(vault, e.type)?.name || e.type,
      (e.tags || []).join(';'), JSON.stringify(all)]);
  }
  return toCsv(rows);
}

const HDR = {
  title: ['title', 'name', 'account', 'login_name'],
  username: ['username', 'login_username', 'user', 'login', 'user name', 'email'],
  password: ['password', 'login_password', 'pass'],
  url: ['url', 'login_uri', 'website', 'web site', 'address', 'uri'],
  notes: ['notes', 'note', 'extra', 'comments'],
  totp: ['totp', 'login_totp', 'otpauth', 'one-time password', 'otp'],
  group: ['group', 'folder', 'grouping', 'category'],
};

/** Import generic / KeePassXC / Bitwarden / Chrome / 1Password CSV as Website Login entries. */
export function importCsv(vault, text) {
  const rows = parseCsv(text);
  if (rows.length < 2) return 0;
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const col = {};
  for (const [k, names] of Object.entries(HDR)) { const i = head.findIndex((h) => names.includes(h)); if (i >= 0) col[k] = i; }
  if (col.title == null && col.url == null) throw new Error('Unrecognised CSV: need at least a title/name or url column');
  const used = new Set(Object.values(col));
  let n = 0;
  for (const r of rows.slice(1)) {
    const g = (k) => (col[k] != null ? (r[col[k]] || '').trim() : '');
    let folder = '';
    const gname = g('group');
    if (gname) {
      let f = vault.folders.find((x) => x.name.toLowerCase() === gname.toLowerCase());
      if (!f) { f = { id: uid(), name: gname, icon: '📁', color: '#7c5cff', updated: now() }; vault.folders.push(f); }
      folder = f.id;
    }
    const url = g('url');
    const e = makeEntry('login', folder, g('title') || url.replace(/^https?:\/\//, '').split('/')[0] || 'Imported');
    e.fields = { username: g('username'), password: g('password'), website: url, '2fa_code': g('totp') };
    e.notes = g('notes');
    head.forEach((h, i) => { if (!used.has(i) && r[i] && r[i].trim()) e.extra.push({ id: uid(), label: rows[0][i].trim(), kind: 'text', value: r[i].trim() }); });
    vault.entries.push(e); n++;
  }
  vault.updated = now();
  return n;
}

export { slug, TYPES };
