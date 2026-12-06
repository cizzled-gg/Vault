// Settings sheet. Look-and-feel and security preferences live INSIDE the encrypted vault and sync across devices.
import { h, mount, toast, modal, confirmBox, promptBox, copyText, download, field, switchEl, pickFile, avatar, daysLabel, fmtDay, plural } from './ui.js';
import { S, commit, flush, syncNow, saveProfile, profileJson, buildBackends, lock, emit } from './state.js';
import { touchSettings, saveFolder, deleteFolder, uid, exportCsv, importCsv, audit, emptyTrash, saveType, deleteType } from './model.js';
import { TYPES, CATS, FIELD_KINDS, catOf, slug } from './types.js';
import { openRekey } from './rekey.js';
import { THEMES, FONTS, applyTheme, rememberLook } from './themes.js';
import { generatorPanel } from './editor.js';
import { probeBackend } from './storage.js';
import { backendForm, describeBackend } from './beform.js';
import { browserFingerprint } from './integrity.js';

export const VERSION = '1.2';
const TABS = [['look', '🎨', 'Appearance'], ['security', '🛡', 'Security'], ['storage', '☁️', 'Storage'], ['data', '📦', 'Data'], ['folders', '📁', 'Folders'], ['types', '🧩', 'Types'], ['health', '🩺', 'Health'], ['gen', '🎲', 'Generator'], ['about', 'ℹ️', 'About']];
const FOLDER_ICONS = ['📁', '🙂', '💰', '💼', '📡', '₿', '🪪', '🏠', '🎓', '🎮', '🛒', '✈️', '🩺', '🚗', '🔥', '⭐'];
const FOLDER_COLORS = ['#7c5cff', '#19c37d', '#18b6e8', '#f5b83d', '#ff7a59', '#ff4d8d', '#c77dff', '#9be15d', '#ff5252', '#8e8ea0'];

export function openSettings(tab = 'look') {
  const v = S.vault;
  const s = v.settings;
  const body = h('div', { class: 'settings-body' });
  const tabs = h('div', { class: 'settings-tabs', role: 'tablist' });
  let cur = tab;
  const m = modal({ title: 'Settings', wide: true, className: 'settings', body: h('div', { class: 'settings-wrap' }, tabs, body) });

  const apply = (live = true) => { applyTheme(s); rememberLook(s); if (!live) { touchSettings(v); commit(); } };
  const save = () => { touchSettings(v); commit(); rememberLook(s); };
  const sel = (key, options, cast = (x) => x) => h('select', { class: 'input', onchange: (e) => { s[key] = cast(e.target.value); save(); } }, options.map(([val, label]) => h('option', { value: val, selected: String(s[key]) === String(val) }, label)));
  const sub = (title, ...kids) => h('section', { class: 'sset' }, h('h3', null, title), ...kids);

  const panes = {
    look() {
      const grid = h('div', { class: 'theme-grid' }, Object.entries(THEMES).map(([id, t]) => h('button', { class: 'theme-card' + (s.theme === id ? ' on' : ''), style: { '--a': t.accent, '--b': t.accent2, '--bg': t.bg, '--t': t.text }, onclick: () => { s.theme = id; save(); apply(); paint(); } }, h('i'), t.name)));
      const hue = h('input', { type: 'range', min: 0, max: 360, value: s.hue ?? 260, oninput: (e) => { s.hue = +e.target.value; apply(); }, onchange: save });
      const radius = h('input', { type: 'range', min: 4, max: 28, value: s.radius, oninput: (e) => { s.radius = +e.target.value; apply(); }, onchange: save });
      return [sub('Theme', grid),
        sub('Make it yours',
          h('label', { class: 'slider' }, h('span', null, 'Accent hue ', h('button', { class: 'link', onclick: () => { s.hue = null; save(); apply(); paint(); } }, 'reset to theme')), hue),
          h('label', { class: 'slider' }, h('span', null, 'Roundness'), radius),
          field('Density', sel('density', [['cozy', 'Cozy'], ['compact', 'Compact'], ['roomy', 'Roomy']])),
          field('Font', h('select', { class: 'input', onchange: (e) => { s.font = e.target.value; save(); apply(); } }, Object.entries(FONTS).map(([k, f]) => h('option', { value: k, selected: s.font === k }, f.name)))),
          field('List style', sel('view', [['comfortable', 'Comfortable'], ['compact', 'Compact']])),
          h('div', { class: 'switch-row' }, switchEl(s.fx !== false, (x) => { s.fx = x; save(); apply(); }, 'Animated glow background')))];
    },
    security() {
      return [sub('Auto-lock',
        field('Lock after being idle', sel('autoLockMin', [[0, 'Never'], [1, '1 minute'], [2, '2 minutes'], [5, '5 minutes'], [10, '10 minutes'], [30, '30 minutes']], Number)),
        field('Lock after the tab is hidden', sel('lockOnHideSec', [[0, 'Immediately'], [15, '15 seconds'], [60, '1 minute'], [300, '5 minutes'], [-1, 'Never']], Number), 'Switching apps on your phone counts as hiding.')),
      sub('Clipboard & reveal',
        field('Clear copied secrets after', sel('clipClearSec', [[0, 'Never'], [10, '10 seconds'], [20, '20 seconds'], [45, '45 seconds'], [90, '90 seconds']], Number)),
        field('Hide revealed secrets after', sel('revealSec', [[5, '5 seconds'], [15, '15 seconds'], [30, '30 seconds'], [60, '1 minute']], Number))),
      sub('Identification', h('p', { class: 'hint' }, 'Change your passphrase, answers or layers. Your data is re-encrypted under the new key; you’ll be asked for your current answers first.'),
        h('button', { class: 'btn secondary', onclick: () => { m.close(); openRekey(); } }, '🔑 Change answers / layers…')),
      sub('Right now', h('button', { class: 'btn secondary', onclick: () => { m.close(); lock('manual'); } }, '🔒 Lock now')),
      h('div', { class: 'callout' }, 'These preferences are stored inside your encrypted vault, so they follow you to every device.')];
    },
    storage() {
      const st = S.status || {}, failed = new Set((st.failed || []).map((f) => f.name));
      const rows = [h('div', { class: 'be-row' }, h('div', { class: 'be-info' }, h('b', null, '📱 This device'), h('small', null, 'Browser storage · works offline')), h('span', { class: 'st ok' }, '✓'))];
      (S.profile.backends || []).forEach((b, i) => {
        const stEl = h('span', { class: 'st ' + (failed.has(b.name) ? 'bad' : st.state ? 'ok' : '') }, failed.has(b.name) ? '✗ unreachable' : st.state ? '✓' : '');
        rows.push(h('div', { class: 'be-row' }, h('div', { class: 'be-info' }, h('b', null, b.name), h('small', null, describeBackend(b))), stEl,
          h('button', { class: 'btn ghost sm', onclick: async () => { stEl.textContent = '…'; const r = await probeBackend(S.store.backends[i + 1]); stEl.textContent = r.ok ? `✓ ${r.ms} ms` : '✗ ' + r.error; stEl.className = 'st ' + (r.ok ? 'ok' : 'bad'); } }, 'Test'),
          h('button', { class: 'icon-btn', 'aria-label': 'Remove', onclick: async () => {
            if (!(await confirmBox(`Stop saving to “${b.name}”? Existing data there stays (it’s encrypted).`, { okText: 'Remove', danger: true }))) return;
            S.profile.backends.splice(i, 1); saveProfile(S.profile); S.store.backends = buildBackends(S.profile); paint();
          } }, '✕')));
      });
      const copyCfg = h('button', { class: 'btn secondary', onclick: () => copyText(profileJson(S.profile), 0, 'Profile copied') }, '📋 Copy updated profile');
      return [sub('Where your encrypted copies live', h('p', { class: 'hint' }, st.state ? `Last save: ${st.ok}/${st.total} copies written.` : 'Every save is written to all of these.'), h('div', { class: 'be-list' }, rows),
        h('div', { class: 'row-actions wrap' }, h('button', { class: 'btn primary', onclick: async () => { toast('Syncing…'); await syncNow(); await flush(); toast('Synced', 'ok'); paint(); } }, '🔄 Sync now'),
          h('button', { class: 'btn secondary', onclick: () => { S.store.backends.forEach((b) => S.store.failed.add(b)); S.store.retryNow(); toast('Re-sending to every storage…', 'ok'); } }, '⤴ Re-send to all'))),
      sub('Add another storage', backendForm((cfg) => { S.profile.backends.push(cfg); saveProfile(S.profile); S.store.backends = buildBackends(S.profile); S.store.failed.add(S.store.backends[S.store.backends.length - 1]); S.store.retryNow(); toast('Added: sending a copy now', 'ok'); paint(); })),
      h('div', { class: 'callout' }, h('b', null, 'Other devices. '), 'Storage changes are saved on this device. To apply them to your other devices, update your ', h('code', null, 'VAULT_PROFILE'), ' secret with this and re-run the deploy: ', copyCfg)];
    },
    data() {
      return [sub('Backups',
        h('p', { class: 'hint' }, 'A sealed backup is encrypted. It’s safe to store anywhere and restores from the unlock screen.'),
        h('button', { class: 'btn secondary', onclick: () => copyText(profileJson(S.profile), 0, 'Profile copied') }, '📋 Copy profile (for VAULT_PROFILE)'),
        h('button', { class: 'btn secondary', onclick: () => { download(`vault-${new Date().toISOString().slice(0, 10)}.sealed.json`, JSON.stringify(S.store.exportRecord(), null, 1)); } }, '⬇ Download sealed backup'),
        field('Vault location id', h('div', { class: 'with-eye' }, h('input', { class: 'input mono', readOnly: true, value: S.store.id }), h('button', { class: 'icon-btn', onclick: () => copyText(S.store.id, 0, 'Copied') }, '📋')), 'Where your encrypted record lives. Used by tools/vaultctl.mjs. Treat it as private.')),
      sub('Import / export (plain text!)',
        h('div', { class: 'row-actions wrap' },
          h('button', { class: 'btn secondary', onclick: async () => {
            const f = await pickFile('.csv,text/csv'); if (!f) return;
            try { const n = importCsv(v, await f.text()); commit(); toast(`Imported ${plural(n, 'item')}`, 'ok'); } catch (e) { toast(e.message, 'bad', 5000); }
          } }, '⬆ Import CSV'),
          h('button', { class: 'btn secondary', onclick: async () => { if (await confirmBox('The CSV file is NOT encrypted: every password is readable. Delete it after use.', { okText: 'Export anyway', danger: true, title: 'Plain-text export' })) download('vault-export.csv', exportCsv(v), 'text/csv'); } }, '⬇ Export CSV')),
        h('p', { class: 'hint' }, 'Imports KeePassXC, Bitwarden and Chrome CSV files as Website Login entries.')),
      sub('Cleanup',
        h('button', { class: 'btn ghost', onclick: async () => { const n = v.entries.filter((e) => e.trashed).length; if (!n) return toast('Trash is empty'); if (await confirmBox(`Permanently delete ${plural(n, 'item')} in the trash?`, { okText: 'Delete', danger: true })) { emptyTrash(v); commit(); toast('Trash emptied', 'ok'); } } }, '🗑 Empty trash'),
        h('button', { class: 'btn ghost danger-text', onclick: async () => { if (await confirmBox('This removes the copy cached on this device only. Your online copies stay, and you can unlock again at any time. You’ll be locked out now.', { okText: 'Wipe and lock', danger: true, title: 'Wipe this device’s copy' })) { await flush(); await S.local.wipe(); m.close(); lock('wipe'); } } }, '🧹 Wipe this device’s copy'))];
    },
    folders() {
      const rows = v.folders.slice().sort((a, b) => a.name.localeCompare(b.name)).map((f) => h('div', { class: 'folder-row' }, avatar(f.icon || '📁', f.color), h('b', null, f.name), h('small', null, plural(v.entries.filter((e) => e.folder === f.id && !e.trashed).length, 'item')),
        h('button', { class: 'btn ghost sm', onclick: () => editFolder(f) }, 'Edit'),
        h('button', { class: 'icon-btn', 'aria-label': 'Delete', onclick: async () => { if (await confirmBox(`Delete folder “${f.name}”? Its items move to Unfiled.`, { okText: 'Delete', danger: true })) { deleteFolder(v, f.id); commit(); paint(); } } }, '🗑')));
      return [sub('Folders', rows.length ? rows : h('p', { class: 'hint' }, 'No folders yet.'), h('button', { class: 'btn secondary', onclick: () => editFolder(null) }, '＋ New folder'))];
    },
    types() {
      const custom = v.customTypes || [];
      const rows = custom.map((t) => { const used = v.entries.filter((e) => e.type === t.id).length;
        return h('div', { class: 'folder-row' }, avatar(t.icon, catOf(t.cat).color), h('b', null, t.name), h('small', null, `${plural(t.fields.length, 'field')} · ${plural(used, 'item')}`),
          h('button', { class: 'btn ghost sm', onclick: () => editType(t) }, 'Edit'),
          h('button', { class: 'icon-btn', 'aria-label': 'Delete', onclick: async () => { if (await confirmBox(`Delete the type “${t.name}”? Items keep their data and show it as plain fields.`, { okText: 'Delete', danger: true })) { deleteType(v, t.id); commit(); paint(); } } }, '🗑')); });
      return [sub('Your custom types', rows.length ? rows : h('p', { class: 'hint' }, 'None yet. Built-in types cover 78 kinds of secrets; create your own for anything else, or start from a built-in and tweak it.'), h('button', { class: 'btn secondary', onclick: () => editType(null) }, '＋ New type')),
        h('p', { class: 'hint' }, 'Field kinds: text, hidden (masked), email, link, phone, date, number, multi-line, hidden multi-line, PIN, 2FA/TOTP code, and pick-from-list.')];
    },
    health() {
      const a = audit(v);
      const open = (e) => { m.close(); S.sel = { kind: 'all', value: '', q: '' }; S.entryId = e.id; S.pane = 'detail'; emit('data'); };
      const list = (title, items, render) => sub(`${title} (${items.length})`, items.length ? items.map(render) : h('p', { class: 'hint' }, 'All clear ✓'));
      const link = (e, extra) => h('button', { class: 'row-link', onclick: () => open(e) }, h('span', null, e.title), h('small', null, extra));
      return [list('Weak passwords', a.weak, (x) => link(x.entry, `${x.field} · ~${x.bits} bits`)),
        list('Reused passwords', a.reused.flat(), (e) => link(e, 'same password used elsewhere')),
        list('Expiring within 45 days', a.expiring, (x) => link(x.entry, `${x.label}: ${fmtDay(x.date)} (${daysLabel(x.days)})`)),
        list('Not changed in a year', a.old, (x) => link(x.entry, `${Math.floor(x.days / 30)} months`)),
        h('p', { class: 'hint' }, 'Strength is a rough, conservative estimate, not a guarantee. Everything is checked locally; nothing leaves your device.')];
    },
    gen() { return [sub('Generator', generatorPanel())]; },
    about() {
      const fp = h('code', null, '…');
      browserFingerprint().then((f) => { fp.textContent = f.short; }).catch(() => { fp.textContent = 'unavailable'; });
      return [sub(`Vault ${VERSION}`, h('p', null, 'Static, zero-dependency, zero-trust page. No third-party scripts, no analytics, no cookies.'),
        h('ul', { class: 'about' }, h('li', null, 'Key = scrypt(all your answers) → AES-256-GCM, entirely in this browser.'), h('li', null, 'Databases only ever receive padded ciphertext, stored under an id only your answers can derive.'),
          h('li', null, 'Edits from several devices are merged, never overwritten.'), h('li', null, 'The code fingerprint below changes if any file is modified.')),
        h('p', null, 'Code fingerprint: ', fp)),
      sub('Keyboard', h('p', null, h('kbd', null, '/'), ' search   ', h('kbd', null, 'n'), ' new item   ', h('kbd', null, 'Esc'), ' back / clear   ', h('kbd', null, 'Ctrl'), '+', h('kbd', null, 'Enter'), ' save in editor'))];
    },
  };

  function editType(t) {
    const d = t ? structuredClone(t) : { id: 'c_' + uid(), name: '', icon: '🧩', cat: 'notes', fields: [{ l: '', t: 'text' }] };
    const name = h('input', { class: 'input', value: d.name, placeholder: 'e.g. Gym locker', oninput: (e) => { d.name = e.target.value; } });
    const icon = h('input', { class: 'input', value: d.icon, maxlength: 4, style: { width: '5em', 'text-align': 'center' }, oninput: (e) => { d.icon = e.target.value; } });
    const cat = h('select', { class: 'input', onchange: (e) => { d.cat = e.target.value; } }, CATS.map((c) => h('option', { value: c.id, selected: c.id === d.cat }, `${c.icon} ${c.name}`)));
    const list = h('div', { class: 'extras' });
    const kindLabel = (k) => ({ secret: 'hidden', secretml: 'hidden multi-line', url: 'link', multiline: 'multi-line', totp: '2FA code', select: 'pick from list' }[k] || k);
    const paintFields = () => mount(list, d.fields.map((f, i) => h('div', { class: 'extra' },
      h('div', { class: 'extra-head' }, h('input', { class: 'input', value: f.l, placeholder: 'Field name', oninput: (e) => { f.l = e.target.value; } }),
        h('select', { class: 'input kind', onchange: (e) => { f.t = e.target.value; if (f.t === 'select' && !f.opts) f.opts = ['Option 1', 'Option 2']; paintFields(); } }, FIELD_KINDS.map((k) => h('option', { value: k, selected: k === f.t }, kindLabel(k)))),
        h('button', { class: 'icon-btn', disabled: i === 0, 'aria-label': 'Up', onclick: () => { [d.fields[i - 1], d.fields[i]] = [d.fields[i], d.fields[i - 1]]; paintFields(); } }, '↑'),
        h('button', { class: 'icon-btn', 'aria-label': 'Remove', onclick: () => { d.fields.splice(i, 1); paintFields(); } }, '✕')),
      f.t === 'select' ? h('input', { class: 'input', value: (f.opts || []).join(', '), placeholder: 'comma, separated, options', oninput: (e) => { f.opts = e.target.value.split(',').map((x) => x.trim()).filter(Boolean); } }) : null)));
    paintFields();
    const clone = !t ? h('select', { class: 'input', onchange: (e) => { const b = TYPES.find((x) => x.id === e.target.value); if (!b) return; d.name = b.name + ' (mine)'; name.value = d.name; d.icon = b.icon; icon.value = b.icon; d.cat = b.cat; cat.value = b.cat; d.fields = structuredClone(b.fields).map((f) => ({ l: f.l, t: f.t, ...(f.opts ? { opts: f.opts } : {}) })); paintFields(); } },
      h('option', { value: '' }, 'Start from a built-in type…'), TYPES.map((b) => h('option', { value: b.id }, `${b.icon} ${b.name}`))) : null;
    const mm = modal({ title: t ? 'Edit type' : 'New type', wide: true, body: [clone, field('Name', name), h('div', { class: 'two' }, field('Icon (an emoji)', icon), field('Category', cat)), h('h4', { class: 'sec' }, 'Fields'), list,
      h('button', { class: 'btn ghost sm', onclick: () => { d.fields.push({ l: '', t: 'text' }); paintFields(); } }, '＋ Add field')],
      actions: [h('button', { class: 'btn ghost', onclick: () => mm.close() }, 'Cancel'), h('button', { class: 'btn primary', onclick: () => {
        if (!d.name.trim()) return toast('Give the type a name', 'bad');
        const fs = d.fields.filter((f) => f.l.trim());
        if (!fs.length) return toast('Add at least one field', 'bad');
        const used = new Set();
        const out = fs.map((f) => { let k = f.k || slug(f.l) || 'field'; const base = k; let n = 2; while (used.has(k)) k = `${base}_${n++}`; used.add(k);
          const o = { k, l: f.l.trim(), t: f.t }; if (f.t === 'select') { if ((f.opts || []).length < 2) { toast(`“${f.l}” needs at least 2 options`, 'bad'); o.bad = true; } o.opts = f.opts; } return o; });
        if (out.some((o) => o.bad)) return;
        saveType(v, { id: d.id, name: d.name.trim(), icon: d.icon.trim() || '🧩', cat: d.cat, fields: out }); commit(); mm.close(); paint(); toast('Type saved', 'ok');
      } }, 'Save type')] });
  }

  function editFolder(f) {
    const d = f ? { ...f } : { id: uid(), name: '', icon: '📁', color: FOLDER_COLORS[0] };
    const name = h('input', { class: 'input', value: d.name, placeholder: 'Folder name', oninput: (e) => { d.name = e.target.value; } });
    const ic = h('div', { class: 'swatches' }), co = h('div', { class: 'swatches' });
    const paint2 = () => { mount(ic, FOLDER_ICONS.map((i) => h('button', { class: 'sw-btn' + (d.icon === i ? ' on' : ''), onclick: () => { d.icon = i; paint2(); } }, i))); mount(co, FOLDER_COLORS.map((c) => h('button', { class: 'sw-btn colour' + (d.color === c ? ' on' : ''), style: { background: c }, 'aria-label': c, onclick: () => { d.color = c; paint2(); } }))); };
    paint2();
    const mm = modal({ title: f ? 'Edit folder' : 'New folder', className: 'small', body: [field('Name', name), h('h4', null, 'Icon'), ic, h('h4', null, 'Colour'), co],
      actions: [h('button', { class: 'btn ghost', onclick: () => mm.close() }, 'Cancel'), h('button', { class: 'btn primary', onclick: () => { if (!d.name.trim()) return toast('Give it a name', 'bad'); d.name = d.name.trim(); saveFolder(v, d); commit(); mm.close(); paint(); } }, 'Save')] });
  }

  function paint() {
    mount(tabs, TABS.map(([id, ico, label]) => h('button', { class: 'stab' + (cur === id ? ' on' : ''), role: 'tab', onclick: () => { cur = id; paint(); } }, h('span', null, ico), h('b', null, label))));
    mount(body, panes[cur]());
  }
  paint();
  return m;
}
