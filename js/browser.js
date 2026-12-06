// The main vault UI: folders/filters | entry list | entry detail (KeePassXC layout, but vivid and responsive).
import { h, mount, toast, copyText, confirmBox, modal, onTick, clearTickers, colorize, strengthBar, avatar, fmtDate, fmtDateTime, fmtDay, daysLabel, plural, debounce, downloadBytes, field } from './ui.js';
import { S, commit, subscribe, lock } from './state.js';
import { matchEntry, subtitleOf, audit, expiryDates, daysUntil, trashEntry, restoreEntry, purgeEntry, emptyTrash, uid, vaultSig, touchSettings } from './model.js';
import { CATS, typeOf, catOf, fieldsFor, valueOf, HIDDEN_KINDS } from './types.js';
import { totp, unb64 } from './crypto.js';
import { estimateBits } from './gen.js';
import { openEditor } from './editor.js';
import { openSettings } from './settings.js';
import { applyTheme, rememberLook } from './themes.js';

const QUICK = ['login', 'card', 'bank', 'note', 'wifi', 'api', 'seed', 'passport', 'email', 'otp', 'server', 'contact'];

export function popMenu(anchor, items) {
  const away = (e) => { if (!m.contains(e.target)) close(); };
  const close = () => { m.remove(); document.removeEventListener('pointerdown', away, true); };
  const m = h('div', { class: 'pop', role: 'menu' }, items.map((it) => (it === '-' ? h('hr') : h('button', { class: 'pop-item' + (it.danger ? ' danger' : ''), role: 'menuitem', onclick: () => { close(); it.run(); } }, it.label))));
  document.body.append(m);
  const r = anchor.getBoundingClientRect();
  m.style.setProperty('top', Math.min(r.bottom + 6, innerHeight - m.offsetHeight - 8) + 'px');
  m.style.setProperty('right', Math.max(8, innerWidth - r.right) + 'px');
  setTimeout(() => document.addEventListener('pointerdown', away, true));
}

export function renderApp(root) {
  let auditCache = { sig: '', a: null };
  const getAudit = () => {
    const sig = vaultSig(S.vault);
    if (auditCache.sig !== sig) auditCache = { sig, a: audit(S.vault) };
    return auditCache.a;
  };
  const V = () => S.vault;
  const sets = () => S.vault.settings;
  const setPane = (p) => { S.pane = p; app.dataset.pane = p; };

  // ---------- skeleton ----------
  const search = h('input', { class: 'search-input', type: 'search', placeholder: 'Search…  ( / )', autocomplete: 'off', spellcheck: false, 'aria-label': 'Search',
    oninput: debounce(() => { S.sel.q = search.value; paintList(); }, 120) });
  const statusChip = h('button', { class: 'status', onclick: () => openSettings('storage') });
  const nav = h('nav', { class: 'pane nav', 'aria-label': 'Folders' });
  const list = h('section', { class: 'pane list', 'aria-label': 'Entries' });
  const detail = h('section', { class: 'pane detail', 'aria-label': 'Entry' });
  const app = h('div', { class: 'app', 'data-pane': S.pane || 'list' },
    h('header', { class: 'top' },
      h('button', { class: 'icon-btn menu', 'aria-label': 'Folders', onclick: () => setPane('nav') }, '☰'),
      h('div', { class: 'brand-mini' }, h('span', { class: 'logo sm' }, '🔐'), h('b', null, S.vault.name || 'Vault')),
      h('div', { class: 'search' }, h('span', null, '🔍'), search),
      h('button', { class: 'btn primary sm new', onclick: () => openEditor({ folder: S.sel.kind === 'folder' ? S.sel.value : '' }) }, '＋ ', h('span', { class: 'hide-sm' }, 'New')),
      statusChip,
      h('button', { class: 'icon-btn', 'aria-label': 'Settings', onclick: () => openSettings() }, '⚙'),
      h('button', { class: 'icon-btn lockbtn', 'aria-label': 'Lock', onclick: () => lock('manual') }, '🔒')),
    h('div', { class: 'scrim', onclick: () => setPane('list') }), nav, list, detail);
  mount(root, h('div', { class: 'app-shell' }, h('div', { class: 'orbs fx', 'aria-hidden': 'true' }), app));
  applyTheme(sets()); rememberLook(sets());

  // ---------- filtering ----------
  function visible() {
    const v = V(), { kind, value, q } = S.sel, a = getAudit();
    let items = v.entries.filter((e) => (kind === 'trash' ? e.trashed : !e.trashed));
    const badges = new Map();
    const addBadge = (id, t, cls) => { (badges.get(id) || badges.set(id, []).get(id)).push({ t, cls }); };
    if (kind === 'fav') items = items.filter((e) => e.fav);
    else if (kind === 'folder') items = items.filter((e) => e.folder === value);
    else if (kind === 'cat') items = items.filter((e) => (typeOf(v, e.type) || {}).cat === value);
    else if (kind === 'tag') items = items.filter((e) => (e.tags || []).includes(value));
    else if (kind === 'expiring') {
      const ids = new Set(a.expiring.map((x) => x.entry.id));
      a.expiring.forEach((x) => addBadge(x.entry.id, `${x.label}: ${daysLabel(x.days)}`, x.days < 0 ? 'bad' : x.days < 15 ? 'warn' : ''));
      items = items.filter((e) => ids.has(e.id));
    } else if (kind === 'health') {
      a.weak.forEach((x) => addBadge(x.entry.id, `Weak ${x.field.toLowerCase()}`, 'bad'));
      a.reused.forEach((g) => g.forEach((e) => addBadge(e.id, 'Reused password', 'warn')));
      a.old.forEach((x) => addBadge(x.entry.id, `Not changed in ${Math.floor(x.days / 365)}y+`, ''));
      items = items.filter((e) => badges.has(e.id));
    }
    if (q) items = items.filter((e) => matchEntry(v, e, q));
    const s = sets().sort || 'title';
    const typeName = (e) => (typeOf(v, e.type) || {}).name || '';
    const cmp = { title: (x, y) => x.title.localeCompare(y.title, undefined, { sensitivity: 'base', numeric: true }), updated: (x, y) => y.updated - x.updated, created: (x, y) => y.created - x.created, type: (x, y) => typeName(x).localeCompare(typeName(y)) || x.title.localeCompare(y.title) }[s];
    items.sort((x, y) => (kind !== 'fav' && kind !== 'trash' ? (y.fav ? 1 : 0) - (x.fav ? 1 : 0) : 0) || cmp(x, y));
    return { items, badges };
  }

  const entryColor = (e) => e.color || catOf((typeOf(V(), e.type) || {}).cat).color;
  const entryIcon = (e) => e.icon || (typeOf(V(), e.type) || {}).icon || '🔑';

  // ---------- nav ----------
  function navItem(icon, label, count, kind, value = '', color) {
    const on = S.sel.kind === kind && S.sel.value === value;
    return h('button', { class: 'nav-item' + (on ? ' on' : ''), style: color ? { '--c': color } : null, onclick: () => { S.sel = { kind, value, q: S.sel.q }; S.entryId = null; setPane('list'); paintAll(); } },
      h('span', { class: 'ni' }, icon), h('span', { class: 'nl' }, label), count != null && count !== '' ? h('span', { class: 'cnt' }, count) : null);
  }

  function paintNav() {
    const v = V(), a = getAudit();
    const live = v.entries.filter((e) => !e.trashed), trash = v.entries.filter((e) => e.trashed);
    const issues = new Set([...a.weak.map((x) => x.entry.id), ...a.reused.flat().map((e) => e.id), ...a.old.map((x) => x.entry.id)]).size;
    const cats = CATS.map((c) => ({ c, n: live.filter((e) => (typeOf(v, e.type) || {}).cat === c.id).length })).filter((x) => x.n);
    const customN = live.filter((e) => !CATS.some((c) => c.id === (typeOf(v, e.type) || {}).cat)).length;
    const tags = {}; live.forEach((e) => (e.tags || []).forEach((t) => { tags[t] = (tags[t] || 0) + 1; }));
    mount(nav,
      h('div', { class: 'nav-group' },
        navItem('🗂', 'All items', live.length, 'all'), navItem('⭐', 'Favourites', live.filter((e) => e.fav).length || '', 'fav'),
        navItem('⏰', 'Expiring', a.expiring.length || '', 'expiring'), navItem('🩺', 'Health', issues || '', 'health'), navItem('🗑', 'Trash', trash.length || '', 'trash')),
      h('div', { class: 'nav-title' }, 'Folders', h('button', { class: 'icon-btn sm', 'aria-label': 'Manage folders', onclick: () => openSettings('folders') }, '＋')),
      h('div', { class: 'nav-group' }, v.folders.slice().sort((x, y) => x.name.localeCompare(y.name)).map((f) => navItem(f.icon || '📁', f.name, live.filter((e) => e.folder === f.id).length || '', 'folder', f.id, f.color)),
        live.some((e) => !e.folder) ? navItem('📭', 'Unfiled', live.filter((e) => !e.folder).length, 'folder', '') : null),
      cats.length ? h('div', { class: 'nav-title' }, 'By type') : null,
      h('div', { class: 'nav-group' }, cats.map(({ c, n }) => navItem(c.icon, c.name, n, 'cat', c.id, c.color)), customN ? navItem('✨', 'Custom', customN, 'cat', 'custom') : null),
      Object.keys(tags).length ? h('div', { class: 'nav-title' }, 'Tags') : null,
      h('div', { class: 'tag-cloud' }, Object.entries(tags).sort().map(([t, n]) => h('button', { class: 'chip sm' + (S.sel.kind === 'tag' && S.sel.value === t ? ' on' : ''), onclick: () => { S.sel = { kind: 'tag', value: t, q: S.sel.q }; S.entryId = null; setPane('list'); paintAll(); } }, `#${t} `, h('small', null, n)))),
      h('div', { class: 'nav-foot' }, h('small', null, `${live.length} ${live.length === 1 ? 'item' : 'items'} · ${v.folders.length} folders`)));
  }

  // ---------- list ----------
  function titleOfSel() {
    const { kind, value } = S.sel;
    if (kind === 'all') return 'All items';
    if (kind === 'fav') return '⭐ Favourites';
    if (kind === 'expiring') return '⏰ Expiring soon';
    if (kind === 'health') return '🩺 Password health';
    if (kind === 'trash') return '🗑 Trash';
    if (kind === 'tag') return '#' + value;
    if (kind === 'folder') { const f = V().folders.find((x) => x.id === value); return f ? `${f.icon || ''} ${f.name}` : '📭 Unfiled'; }
    if (kind === 'cat') { const c = CATS.find((x) => x.id === value); return c ? `${c.icon} ${c.name}` : '✨ Custom types'; }
    return '';
  }

  function paintList() {
    const { items, badges } = visible();
    const keepScroll = list.scrollTop;
    const sortSel = h('select', { class: 'mini-select', 'aria-label': 'Sort', onchange: (e) => { sets().sort = e.target.value; touch(); paintList(); } },
      [['title', 'A → Z'], ['updated', 'Recent'], ['created', 'Newest'], ['type', 'Type']].map(([k, l]) => h('option', { value: k, selected: (sets().sort || 'title') === k }, l)));
    const head = h('div', { class: 'list-head' }, h('div', null, h('h2', null, titleOfSel()), h('small', null, plural(items.length, 'item'), S.sel.q ? ` matching “${S.sel.q}”` : '')), sortSel,
      S.sel.kind === 'trash' && items.length ? h('button', { class: 'btn ghost sm danger-text', onclick: async () => { if (await confirmBox('Permanently delete everything in the trash? This cannot be undone.', { okText: 'Empty trash', danger: true })) { emptyTrash(V()); S.entryId = null; commit(); } } }, 'Empty') : null);
    const body = items.length ? items.map((e) => h('button', { class: 'item' + (S.entryId === e.id ? ' on' : '') + (sets().view === 'compact' ? ' compact' : ''), onclick: () => select(e.id) },
      avatar(entryIcon(e), entryColor(e)),
      h('div', { class: 'item-main' }, h('div', { class: 'item-title' }, e.title || 'Untitled', e.fav ? h('span', { class: 'star' }, '★') : null), h('div', { class: 'item-sub' }, subtitleOf(V(), e) || (typeOf(V(), e.type) || {}).name || '')),
      badges.has(e.id) ? h('div', { class: 'badges' }, badges.get(e.id).slice(0, 2).map((b) => h('span', { class: 'badge ' + b.cls }, b.t))) : null))
      : h('div', { class: 'empty' }, h('div', { class: 'big' }, S.sel.q ? '🔍' : S.sel.kind === 'trash' ? '🗑' : S.sel.kind === 'health' ? '🎉' : '🗝️'),
        h('p', null, S.sel.q ? 'Nothing matches that search.' : S.sel.kind === 'trash' ? 'The trash is empty.' : S.sel.kind === 'health' ? 'No weak, reused or stale passwords. Nice.' : S.sel.kind === 'expiring' ? 'Nothing is expiring in the next 45 days.' : 'Nothing here yet.'),
        !S.sel.q && ['all', 'folder', 'cat', 'fav', 'tag'].includes(S.sel.kind) ? h('button', { class: 'btn primary', onclick: () => openEditor({ folder: S.sel.kind === 'folder' ? S.sel.value : '' }) }, '＋ Add an item') : null);
    mount(list, head, h('div', { class: 'items' }, body));
    list.scrollTop = keepScroll;
  }

  function touch() { touchSettings(V()); commit(); rememberLook(sets()); }

  function select(id) { S.entryId = id; setPane('detail'); paintList(); paintDetail(); }

  // ---------- detail ----------
  function paintDetail() {
    clearTickers('detail');
    const e = S.entryId && V().entries.find((x) => x.id === S.entryId);
    if (!e) return mount(detail, dashboard());
    mount(detail, entryView(e));
    detail.scrollTop = 0;
  }

  function dashboard() {
    const v = V(), a = getAudit(), live = v.entries.filter((e) => !e.trashed);
    const issues = new Set([...a.weak.map((x) => x.entry.id), ...a.reused.flat().map((e) => e.id)]).size;
    const tile = (n, label, icon, kind, tone) => h('button', { class: 'tile ' + (tone || ''), onclick: () => { S.sel = { kind, value: '', q: '' }; search.value = ''; setPane('list'); paintAll(); } }, h('span', { class: 'tile-ico' }, icon), h('b', null, n), h('small', null, label));
    return h('div', { class: 'dash' },
      h('div', { class: 'dash-hero' }, h('h2', null, `Welcome back`), h('p', null, live.length ? `${plural(live.length, 'secret')} safely sealed in ${v.name}.` : 'Your vault is empty. Add your first secret below.')),
      h('div', { class: 'tiles' }, tile(live.length, 'Items', '🗂', 'all'), tile(live.filter((e) => e.fav).length, 'Favourites', '⭐', 'fav'), tile(a.expiring.length, 'Expiring', '⏰', 'expiring', a.expiring.length ? 'warn' : ''), tile(issues, 'Need attention', '🩺', 'health', issues ? 'bad' : 'good')),
      a.expiring.length ? h('div', { class: 'card' }, h('h3', null, 'Coming up'), a.expiring.slice(0, 5).map((x) => h('button', { class: 'row-link', onclick: () => select(x.entry.id) }, h('span', null, `${x.entry.title} · ${x.label}`), h('span', { class: 'badge ' + (x.days < 0 ? 'bad' : x.days < 15 ? 'warn' : '') }, daysLabel(x.days))))) : null,
      h('div', { class: 'card' }, h('h3', null, 'Add something'), h('div', { class: 'quick' }, QUICK.map((id) => { const t = typeOf(v, id); return t ? h('button', { class: 'quick-btn', style: { '--c': catOf(t.cat).color }, onclick: () => openEditor({ typeId: id, folder: S.sel.kind === 'folder' ? S.sel.value : '' }) }, h('span', null, t.icon), t.name) : null; }),
        h('button', { class: 'quick-btn more', onclick: () => openEditor({ folder: S.sel.kind === 'folder' ? S.sel.value : '' }) }, h('span', null, '➕'), 'All types…'))),
      h('p', { class: 'fine center' }, 'Shortcuts: ', h('kbd', null, '/'), ' search · ', h('kbd', null, 'n'), ' new · ', h('kbd', null, 'Esc'), ' back'));
  }

  function entryView(e) {
    const v = V(), t = typeOf(v, e.type), defs = fieldsFor(v, e);
    const folder = v.folders.find((f) => f.id === e.folder);
    const trashed = !!e.trashed;
    let shownStrength = false;
    const rows = [];
    for (const f of defs) {
      const val = valueOf(e, f);
      if (!val) continue;
      const row = fieldRow(f, val);
      rows.push(row);
      if (f.t === 'secret' && !shownStrength && /pass/i.test(f.l)) { shownStrength = true; rows.push(h('div', { class: 'strength-row' }, strengthBar(estimateBits(val)))); }
    }
    const moreBtn = h('button', { class: 'icon-btn', 'aria-label': 'More', onclick: () => popMenu(moreBtn, trashed ? [
      { label: '↩ Restore', run: () => { restoreEntry(v, e.id); commit(); toast('Restored', 'ok'); } }, '-',
      { label: '🗑 Delete forever', danger: true, run: async () => { if (await confirmBox(`Delete “${e.title}” forever?`, { okText: 'Delete', danger: true })) { purgeEntry(v, e.id); S.entryId = null; setPane('list'); commit(); } } },
    ] : [
      { label: '📄 Duplicate', run: () => { const c = structuredClone(e); c.id = uid(); c.title = (e.title || '') + ' (copy)'; c.created = c.updated = Date.now(); c.hist = []; c.fav = false; v.entries.push(c); S.entryId = c.id; commit(); toast('Duplicated', 'ok'); } },
      { label: '📁 Move to folder…', run: () => moveTo(e) }, '-',
      { label: '🗑 Move to trash', danger: true, run: () => { trashEntry(v, e.id); S.entryId = null; setPane('list'); commit(); toast('Moved to trash', 'ok'); } },
    ]) }, '⋯');
    const exp = expiryDates(v, e).map((x) => ({ ...x, d: daysUntil(x.date) })).filter((x) => x.d != null && x.d <= 45);
    return h('div', { class: 'entry' },
      h('div', { class: 'entry-bar' }, h('button', { class: 'icon-btn back', 'aria-label': 'Back', onclick: () => { setPane('list'); } }, '←'), h('div', { class: 'grow' }),
        trashed ? null : h('button', { class: 'icon-btn' + (e.fav ? ' fav-on' : ''), 'aria-label': 'Favourite', onclick: () => { e.fav = !e.fav; e.updated = Date.now(); commit(); } }, e.fav ? '★' : '☆'),
        trashed ? null : h('button', { class: 'btn secondary sm', onclick: () => openEditor({ id: e.id }) }, '✏️ Edit'), moreBtn),
      h('div', { class: 'entry-hero', style: { '--c': entryColor(e) } }, avatar(entryIcon(e), entryColor(e), 'lg'),
        h('div', null, h('h1', null, e.title || 'Untitled'), h('div', { class: 'meta-line' }, h('span', null, t ? t.name : e.type), folder ? h('span', null, `${folder.icon || '📁'} ${folder.name}`) : null, trashed ? h('span', { class: 'badge bad' }, 'In trash') : null),
          (e.tags || []).length ? h('div', { class: 'tags' }, e.tags.map((x) => h('button', { class: 'chip sm', onclick: () => { S.sel = { kind: 'tag', value: x, q: '' }; S.entryId = null; paintAll(); setPane('list'); } }, '#' + x))) : null)),
      exp.length ? h('div', { class: 'callout ' + (exp.some((x) => x.d < 0) ? 'bad' : 'warn') }, exp.map((x) => h('div', null, `⏰ ${x.label}: ${fmtDay(x.date)} (${daysLabel(x.d)})`))) : null,
      rows.length ? h('div', { class: 'fields' }, rows) : h('div', { class: 'card fine' }, 'No details filled in yet.'),
      e.notes ? h('div', { class: 'card notes' }, h('h4', null, 'Notes'), h('div', { class: 'pre' }, e.notes)) : null,
      (e.files || []).length ? h('div', { class: 'card' }, h('h4', null, 'Attachments'), e.files.map((f) => h('div', { class: 'file-row' }, h('span', null, `📎 ${f.name}`), h('small', null, `${(f.size / 1024).toFixed(1)} KB`),
        h('button', { class: 'btn ghost sm', onclick: () => downloadBytes(f.name, unb64(f.data), f.type || 'application/octet-stream') }, '⬇ Save')))) : null,
      (e.hist || []).length ? history(e) : null,
      h('div', { class: 'meta-foot' }, h('span', null, `Created ${fmtDate(e.created)}`), h('span', null, `Modified ${fmtDateTime(e.updated)}`)));
  }

  function moveTo(e) {
    const sel = h('select', { class: 'input' }, h('option', { value: '' }, '📭 No folder'), V().folders.map((f) => h('option', { value: f.id, selected: f.id === e.folder }, `${f.icon || '📁'} ${f.name}`)));
    const m = modal({ title: 'Move to folder', className: 'small', body: field('Folder', sel), actions: [h('button', { class: 'btn ghost', onclick: () => m.close() }, 'Cancel'), h('button', { class: 'btn primary', onclick: () => { e.folder = sel.value; e.updated = Date.now(); commit(); m.close(); } }, 'Move')] });
  }

  function history(e) {
    return h('details', { class: 'card hist' }, h('summary', null, `🕘 History (${e.hist.length})`),
      e.hist.slice().reverse().map((x) => { const s = h('span', { class: 'mono' }, '••••••••'); let on = false;
        return h('div', { class: 'hist-row' }, h('div', null, h('b', null, x.k), h('small', null, fmtDateTime(x.ts))), s,
          h('button', { class: 'icon-btn sm', onclick: () => { on = !on; s.replaceChildren(on ? colorize(x.old) : '••••••••'); } }, '👁'),
          h('button', { class: 'icon-btn sm', onclick: () => copyText(x.old, sets().clipClearSec, 'Old value copied') }, '📋')); }));
  }

  function fieldRow(f, val) {
    const hidden = HIDDEN_KINDS.has(f.t);
    let valEl, extra = [];
    const copy = () => copyText(val, sets().clipClearSec, `${f.l} copied`);
    if (f.t === 'totp') return totpRow(f, val);
    if (hidden) {
      const multi = f.t === 'secretml';
      valEl = h('div', { class: 'val mono' + (multi ? ' pre' : '') }, multi ? '•••••••• (hidden)' : '••••••••••');
      let on = false, timer;
      const eye = h('button', { class: 'icon-btn', 'aria-label': 'Reveal', onclick: () => {
        on = !on; clearTimeout(timer);
        valEl.replaceChildren(on ? colorize(val) : (multi ? '•••••••• (hidden)' : '••••••••••'));
        eye.textContent = on ? '🙈' : '👁';
        if (on) timer = setTimeout(() => { on = false; valEl.replaceChildren(multi ? '•••••••• (hidden)' : '••••••••••'); eye.textContent = '👁'; }, (sets().revealSec || 15) * 1000);
      } }, '👁');
      extra = [eye];
    } else if (f.t === 'url') {
      const href = /^https?:\/\//i.test(val) ? val : /^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(val) ? 'https://' + val : '';
      valEl = href ? h('a', { class: 'val link', href, target: '_blank', rel: 'noopener noreferrer' }, val) : h('div', { class: 'val' }, val);
      if (href) extra = [h('a', { class: 'icon-btn', href, target: '_blank', rel: 'noopener noreferrer', 'aria-label': 'Open' }, '↗')];
    } else if (f.t === 'email') valEl = h('a', { class: 'val link', href: 'mailto:' + encodeURIComponent(val).replace(/%40/g, '@') }, val);
    else if (f.t === 'phone') valEl = /^[+\d\s()-]{5,}$/.test(val) ? h('a', { class: 'val link', href: 'tel:' + val.replace(/[^\d+]/g, '') }, val) : h('div', { class: 'val' }, val);
    else if (f.t === 'date') {
      const d = daysUntil(val), expiry = /expir|renew|valid until|due|end|next bill|until/i.test(f.l);
      valEl = h('div', { class: 'val' }, fmtDay(val), expiry && d != null ? h('span', { class: 'badge ' + (d < 0 ? 'bad' : d < 45 ? 'warn' : '') }, daysLabel(d)) : null);
    } else if (f.t === 'multiline') valEl = h('div', { class: 'val pre' }, val);
    else valEl = h('div', { class: 'val' }, val);
    return h('div', { class: 'frow' + (hidden ? ' hidden-kind' : '') }, h('div', { class: 'flabel' }, f.l), h('div', { class: 'fbody' }, valEl, h('div', { class: 'fact' }, extra, h('button', { class: 'icon-btn', 'aria-label': 'Copy ' + f.l, onclick: copy }, '📋'))));
  }

  function totpRow(f, val) {
    const code = h('div', { class: 'val totp-code mono' }, '······'), ring = h('div', { class: 'ring' }, h('span'));
    let cur = '';
    onTick(async () => {
      const r = await totp(val);
      if (!r) { code.textContent = 'invalid secret'; return; }
      cur = r.code;
      code.textContent = r.code.length === 6 ? `${r.code.slice(0, 3)} ${r.code.slice(3)}` : r.code;
      ring.style.setProperty('--p', String(r.remaining / r.period));
      ring.firstChild.textContent = r.remaining;
      ring.classList.toggle('low', r.remaining <= 5);
    }, 'detail');
    return h('div', { class: 'frow totp' }, h('div', { class: 'flabel' }, f.l), h('div', { class: 'fbody' }, code, ring, h('div', { class: 'fact' }, h('button', { class: 'icon-btn', 'aria-label': 'Copy code', onclick: () => cur && copyText(cur, 15, 'Code copied') }, '📋'))));
  }

  // ---------- status ----------
  function paintStatus() {
    const st = S.status || {};
    const map = {
      saved: ['good', `● ${st.ok}/${st.total} copies`], partial: ['warn', `● ${st.ok}/${st.total} copies`], offline: ['bad', '● offline · kept on device'],
      saving: ['info', '● saving…'], dirty: ['info', '● saving…'],
    };
    const [cls, text] = map[st.state] || ['', ''];
    statusChip.className = 'status ' + cls; statusChip.textContent = text; statusChip.style.setProperty('display', text ? '' : 'none');
    statusChip.title = (st.failed || []).length ? 'Not reached: ' + st.failed.map((f) => f.name).join(', ') : 'Every save is written to all of these';
  }

  function paintAll() { app.dataset.pane = S.pane || 'list'; paintNav(); paintList(); paintDetail(); paintStatus(); }
  paintAll();

  // ---------- reactions & keys ----------
  const unsub = subscribe((what) => {
    if (!S.vault) return;
    if (what === 'status') return paintStatus();
    if (what === 'data') {
      if (S.entryId && !V().entries.some((x) => x.id === S.entryId)) S.entryId = null;
      applyTheme(sets()); rememberLook(sets());
      paintAll();
    }
  });
  const keys = (ev) => {
    if (!S.vault || document.querySelector('.modal-back')) return;
    const tag = (ev.target.tagName || '').toLowerCase();
    const typing = ['input', 'textarea', 'select'].includes(tag);
    if (ev.key === 'Escape') { if (search.value) { search.value = ''; S.sel.q = ''; paintList(); } else if (typing) ev.target.blur(); else setPane('list'); return; }
    if (typing || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (ev.key === '/') { ev.preventDefault(); search.focus(); } else if (ev.key === 'n') { ev.preventDefault(); openEditor({ folder: S.sel.kind === 'folder' ? S.sel.value : '' }); }
  };
  document.addEventListener('keydown', keys);

  return () => { unsub(); document.removeEventListener('keydown', keys); clearTickers('detail'); };
}
