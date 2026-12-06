// Create / edit entries, plus the reusable password-generator panel.
import { h, mount, toast, modal, confirmBox, copyText, strengthBar, field, switchEl, avatar, pickFile } from './ui.js';
import { S, commit } from './state.js';
import { makeEntry, saveEntry, uid } from './model.js';
import { CATS, FIELD_KINDS, allTypes, typeOf, catOf, fieldsFor, HIDDEN_KINDS } from './types.js';
import { generatePassword, generatePassphrase, generatePin, estimateBits } from './gen.js';
import { totp, b64 } from './crypto.js';

const MAX_FILE = 300 * 1024;
const genPrefs = { mode: 'password', length: 20, lower: true, upper: true, digits: true, symbols: true, noAmbiguous: false, words: 6, sep: '-', capitalize: false, addNumber: false, pin: 6 };

/** Password / passphrase / PIN generator. `onUse(value)` adds a "Use this" button. */
export function generatorPanel({ onUse } = {}) {
  const out = h('div', { class: 'gen-out mono' }), meter = h('div'), opts = h('div', { class: 'gen-opts' });
  let value = '';
  const roll = () => {
    try {
      const r = genPrefs.mode === 'password' ? generatePassword(genPrefs) : genPrefs.mode === 'passphrase' ? generatePassphrase(genPrefs) : generatePin(genPrefs.pin);
      value = r.value; out.textContent = value; mount(meter, strengthBar(Math.round(r.bits)));
    } catch (e) { value = ''; out.textContent = e.message; mount(meter); }
  };
  const num = (label, key, min, max) => h('label', { class: 'slider' }, h('span', null, label, ' ', h('b', null, genPrefs[key])), h('input', { type: 'range', min, max, value: genPrefs[key], oninput: (e) => { genPrefs[key] = +e.target.value; e.target.previousSibling.lastChild.textContent = genPrefs[key]; roll(); } }));
  const tog = (label, key) => switchEl(genPrefs[key], (v) => { genPrefs[key] = v; roll(); }, label);
  const paintOpts = () => {
    mount(opts, genPrefs.mode === 'password' ? [num('Length', 'length', 8, 64), h('div', { class: 'toggles' }, tog('a–z', 'lower'), tog('A–Z', 'upper'), tog('0–9', 'digits'), tog('!@#', 'symbols'), tog('No look-alikes', 'noAmbiguous'))]
      : genPrefs.mode === 'passphrase' ? [num('Words', 'words', 3, 12), h('div', { class: 'toggles' }, tog('Capitalise', 'capitalize'), tog('Add a number', 'addNumber'),
        h('label', { class: 'sep' }, 'Separator ', h('select', { class: 'mini-select', onchange: (e) => { genPrefs.sep = e.target.value; roll(); } }, [['-', 'hyphen'], [' ', 'space'], ['.', 'dot'], ['_', 'underscore'], ['', 'none']].map(([v, l]) => h('option', { value: v, selected: genPrefs.sep === v }, l)))))]
        : [num('Digits', 'pin', 4, 20)]);
  };
  const tabs = h('div', { class: 'seg' }, [['password', 'Password'], ['passphrase', 'Passphrase'], ['pin', 'PIN']].map(([k, l]) => h('button', { class: genPrefs.mode === k ? 'on' : '', onclick: (e) => { genPrefs.mode = k; [...tabs.children].forEach((b) => b.classList.remove('on')); e.target.classList.add('on'); paintOpts(); roll(); } }, l)));
  paintOpts(); roll();
  return h('div', { class: 'gen' }, tabs, h('div', { class: 'gen-box' }, out, h('button', { class: 'icon-btn', 'aria-label': 'Regenerate', onclick: roll }, '🎲')), meter, opts,
    h('div', { class: 'row-actions' }, h('button', { class: 'btn secondary', onclick: () => value && copyText(value, S.vault ? S.vault.settings.clipClearSec : 20, 'Copied') }, '📋 Copy'), onUse ? h('button', { class: 'btn primary grow', onclick: () => value && onUse(value) }, 'Use this') : null));
}

function typePicker(onPick) {
  const v = S.vault;
  let cat = 'all', q = '';
  const grid = h('div', { class: 'type-grid' });
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Search 80+ types…', autocomplete: 'off', oninput: (e) => { q = e.target.value.toLowerCase(); paint(); } });
  const chips = h('div', { class: 'chips scroll' });
  const paint = () => {
    mount(chips, h('button', { class: 'chip' + (cat === 'all' ? ' on' : ''), onclick: () => { cat = 'all'; paint(); } }, 'All'),
      [...CATS, ...(v.customTypes || []).length ? [{ id: 'custom', name: 'Custom', icon: '✨' }] : []].map((c) => h('button', { class: 'chip' + (cat === c.id ? ' on' : ''), onclick: () => { cat = c.id; paint(); } }, `${c.icon} ${c.name}`)));
    const all = allTypes(v).filter((t) => (cat === 'all' || t.cat === cat || (cat === 'custom' && t.custom)) && (!q || t.name.toLowerCase().includes(q) || t.fields.some((f) => f.l.toLowerCase().includes(q))));
    mount(grid, all.length ? all.map((t) => h('button', { class: 'type-card', style: { '--c': catOf(t.cat).color }, onclick: () => { m.close(); onPick(t.id); } }, h('span', { class: 'ti' }, t.icon), h('b', null, t.name), h('small', null, `${t.fields.length} fields`))) : h('p', { class: 'hint' }, 'No type matches. Use “Secure Note” or make a custom type in Settings.'));
  };
  const m = modal({ title: 'What do you want to store?', wide: true, className: 'picker', body: [search, chips, grid] });
  paint();
}

export function openEditor({ id, typeId, folder } = {}) {
  const v = S.vault;
  if (!id && !typeId) return typePicker((t) => openEditor({ typeId: t, folder }));
  const existing = id ? v.entries.find((e) => e.id === id) : null;
  const draft = existing ? structuredClone(existing) : makeEntry(typeId, folder || '', '');
  const t = typeOf(v, draft.type);
  const base = t ? t.fields : [];
  let dirty = false;
  const mark = () => { dirty = true; };
  const inputs = [];

  const wrapInput = (f, store, getVal) => {
    const set = (val) => { store(val); mark(); };
    const val = getVal() || '';
    const kind = f.t;
    let el, setter;
    const attrs = { class: 'input', autocomplete: 'off', autocapitalize: 'none', spellcheck: false, 'data-lpignore': 'true' };
    if (kind === 'multiline' || kind === 'secretml') {
      const ta = h('textarea', { ...attrs, class: 'input' + (kind === 'secretml' ? ' mono masked' : ''), rows: kind === 'secretml' ? 4 : 3, value: val, oninput: (e) => set(e.target.value) });
      if (kind === 'secretml') { ta.addEventListener('focus', () => ta.classList.remove('masked')); ta.addEventListener('blur', () => ta.classList.add('masked')); }
      el = ta; setter = (x) => { ta.value = x; };
    } else if (kind === 'select') {
      const sel = h('select', { class: 'input', onchange: (e) => set(e.target.value) }, h('option', { value: '' }, '—'), (f.opts || []).map((o) => h('option', { value: o, selected: o === val }, o)));
      el = sel; setter = (x) => { sel.value = x; };
    } else if (kind === 'secret' || kind === 'pin') {
      const inp = h('input', { ...attrs, type: 'password', class: 'input mono', inputmode: kind === 'pin' ? 'numeric' : 'text', value: val, oninput: (e) => { set(e.target.value); meter(); } });
      const eye = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Show', tabindex: -1, onclick: () => { const s = inp.type === 'password'; inp.type = s ? 'text' : 'password'; eye.textContent = s ? '🙈' : '👁'; } }, '👁');
      const bar = h('div', { class: 'meter' });
      const meter = () => mount(bar, inp.value && kind === 'secret' ? strengthBar(estimateBits(inp.value)) : null);
      const gen = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Generate', onclick: () => {
        const m = modal({ title: 'Generate', className: 'small', body: generatorPanel({ onUse: (x) => { inp.value = x; set(x); meter(); inp.type = 'text'; eye.textContent = '🙈'; m.close(); } }) });
      } }, '🎲');
      meter();
      el = h('div', null, h('div', { class: 'with-eye multi' }, inp, eye, gen), bar); setter = (x) => { inp.value = x; meter(); };
    } else if (kind === 'totp') {
      const prev = h('div', { class: 'totp-prev mono' });
      const inp = h('input', { ...attrs, type: 'text', class: 'input mono', placeholder: 'Base32 secret or otpauth:// link', value: val, oninput: (e) => { set(e.target.value.trim()); show(); } });
      const show = async () => { const r = inp.value ? await totp(inp.value) : null; prev.textContent = r ? `Current code: ${r.code}  (${r.remaining}s)` : inp.value ? 'Not a valid secret' : ''; };
      show(); el = h('div', null, inp, prev); setter = (x) => { inp.value = x; show(); };
    } else {
      const type = { email: 'email', url: 'url', phone: 'tel', date: 'date', number: 'text' }[kind] || 'text';
      const inp = h('input', { ...attrs, type, inputmode: kind === 'number' ? 'numeric' : undefined, class: 'input', value: val, oninput: (e) => set(e.target.value) });
      el = inp; setter = (x) => { inp.value = x; };
    }
    return { el, setter };
  };

  const title = h('input', { class: 'input big', value: draft.title, placeholder: 'Title', maxlength: 120, oninput: (e) => { draft.title = e.target.value; mark(); }, autocomplete: 'off' });
  const folderSel = h('select', { class: 'input', onchange: (e) => { draft.folder = e.target.value; mark(); } }, h('option', { value: '' }, '📭 No folder'), v.folders.map((f) => h('option', { value: f.id, selected: f.id === draft.folder }, `${f.icon || '📁'} ${f.name}`)));
  const fieldsBox = h('div', { class: 'ed-fields' });
  for (const f of base) {
    const { el } = wrapInput(f, (x) => { draft.fields[f.k] = x; }, () => draft.fields[f.k]);
    fieldsBox.append(h('label', { class: 'field' }, h('span', { class: 'lbl' }, f.l, HIDDEN_KINDS.has(f.t) ? h('i', { class: 'lock' }, ' 🔒') : null), el));
  }
  if (!t) fieldsBox.append(h('p', { class: 'hint' }, 'This entry’s type no longer exists; its fields are kept as custom fields below.'));

  // extra (custom) fields
  const extraBox = h('div', { class: 'extras' });
  const paintExtras = () => mount(extraBox, draft.extra.map((x, i) => {
    const kindSel = h('select', { class: 'input kind', onchange: (e) => { x.kind = e.target.value; mark(); paintExtras(); } }, FIELD_KINDS.filter((k) => k !== 'select').map((k) => h('option', { value: k, selected: k === (x.kind || 'text') }, k === 'secret' ? 'hidden' : k === 'secretml' ? 'hidden multi-line' : k)));
    const { el } = wrapInput({ t: x.kind || 'text' }, (val) => { x.value = val; }, () => x.value);
    return h('div', { class: 'extra' }, h('div', { class: 'extra-head' }, h('input', { class: 'input', value: x.label, placeholder: 'Field name', oninput: (e) => { x.label = e.target.value; mark(); } }), kindSel, h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Remove field', onclick: () => { draft.extra.splice(i, 1); mark(); paintExtras(); } }, '✕')), el);
  }));
  paintExtras();

  // tags
  const tagIn = h('input', { class: 'input', value: (draft.tags || []).join(', '), placeholder: 'work, family, urgent', oninput: (e) => { draft.tags = e.target.value.split(',').map((s) => s.trim().replace(/^#/, '').toLowerCase()).filter(Boolean); mark(); } });
  const notes = h('textarea', { class: 'input', rows: 4, placeholder: 'Anything else worth remembering…', value: draft.notes || '', oninput: (e) => { draft.notes = e.target.value; mark(); } });
  const expires = h('input', { class: 'input', type: 'date', value: draft.expires || '', oninput: (e) => { draft.expires = e.target.value; mark(); } });

  // look
  const icons = ['🔑', '🌐', '💳', '🏦', '📱', '💻', '🎮', '📺', '🛒', '✈️', '🏠', '🚗', '💊', '🎓', '📈', '🔒', '📝', '⭐', '🔥', '🌍'];
  const colors = ['#7c5cff', '#19c37d', '#ff7a59', '#18b6e8', '#f5b83d', '#ff4d8d', '#9be15d', '#c77dff', '#ff5252', '#8e8ea0'];
  const lookBox = h('div', { class: 'look' });
  const paintLook = () => mount(lookBox, h('div', { class: 'swatches' }, h('button', { class: 'sw-btn' + (!draft.icon ? ' on' : ''), title: 'Default icon', onclick: () => { draft.icon = ''; mark(); paintLook(); } }, '↺'), icons.map((i) => h('button', { class: 'sw-btn' + (draft.icon === i ? ' on' : ''), onclick: () => { draft.icon = i; mark(); paintLook(); } }, i))),
    h('div', { class: 'swatches' }, h('button', { class: 'sw-btn' + (!draft.color ? ' on' : ''), title: 'Default colour', onclick: () => { draft.color = ''; mark(); paintLook(); } }, '↺'), colors.map((c) => h('button', { class: 'sw-btn colour' + (draft.color === c ? ' on' : ''), style: { background: c }, 'aria-label': c, onclick: () => { draft.color = c; mark(); paintLook(); } }))));
  paintLook();

  // attachments
  const filesBox = h('div', { class: 'files' });
  const paintFiles = () => mount(filesBox, (draft.files || []).map((f, i) => h('div', { class: 'file-row' }, h('span', null, `📎 ${f.name}`), h('small', null, `${(f.size / 1024).toFixed(1)} KB`), h('button', { type: 'button', class: 'icon-btn sm', onclick: () => { draft.files.splice(i, 1); mark(); paintFiles(); } }, '✕'))),
    h('button', { type: 'button', class: 'btn ghost sm', onclick: async () => {
      const f = await pickFile(); if (!f) return;
      if (f.size > MAX_FILE) return toast(`Max ${MAX_FILE / 1024} KB per file: attachments live inside the encrypted vault`, 'bad', 4500);
      draft.files.push({ id: uid(), name: f.name.slice(0, 120), size: f.size, type: f.type, data: b64(new Uint8Array(await f.arrayBuffer())) }); mark(); paintFiles();
    } }, '＋ Attach small file'));
  paintFiles();

  const save = () => {
    if (!draft.title.trim()) {
      const first = base.find((f) => !HIDDEN_KINDS.has(f.t) && ['text', 'email'].includes(f.t) && draft.fields[f.k]);
      draft.title = first ? draft.fields[first.k] : (t ? t.name : 'Untitled');
    }
    draft.title = draft.title.trim();
    draft.extra = draft.extra.filter((x) => x.label.trim() || x.value);
    draft.extra.forEach((x) => { x.label = x.label.trim() || 'Field'; });
    for (const k of Object.keys(draft.fields)) if (draft.fields[k] === '' || draft.fields[k] == null) delete draft.fields[k];
    saveEntry(v, draft);
    S.entryId = draft.id;
    commit();
    m.close(true);
    toast(existing ? 'Saved' : 'Added', 'ok');
  };

  const cat = catOf((t || {}).cat);
  const m = modal({
    title: existing ? 'Edit item' : `New ${t ? t.name : 'item'}`, wide: true, className: 'editor',
    body: h('div', { class: 'ed' },
      h('div', { class: 'ed-top' }, avatar(draft.icon || (t || {}).icon, draft.color || cat.color, 'lg'), h('div', { class: 'grow' }, title, h('small', { class: 'hint' }, t ? `${t.icon} ${t.name}` : 'Unknown type'))),
      fieldsBox,
      h('div', { class: 'two' }, field('Folder', folderSel), field('Tags', tagIn)),
      field('Notes', notes),
      h('details', { class: 'ed-more' }, h('summary', null, 'Custom fields, attachments & look'),
        h('h4', null, 'Custom fields'), extraBox, h('button', { type: 'button', class: 'btn ghost sm', onclick: () => { draft.extra.push({ id: uid(), label: '', kind: 'text', value: '' }); mark(); paintExtras(); const last = extraBox.lastChild; last && last.querySelector('input').focus(); } }, '＋ Add field'),
        h('h4', null, 'Attachments'), filesBox,
        field('Expiry / renewal date', expires, 'Shows in the Expiring list'),
        h('h4', null, 'Icon & colour'), lookBox)),
    actions: [h('button', { class: 'btn ghost', onclick: () => m.close() }, 'Cancel'), h('button', { class: 'btn primary', onclick: save }, existing ? 'Save changes' : 'Add to vault')],
  });
  // guard accidental close with unsaved edits
  const origClose = m.close;
  m.close = (result) => {
    if (result === true || !dirty) return origClose(result);
    confirmBox('Discard your unsaved changes?', { okText: 'Discard', danger: true, title: 'Unsaved changes' }).then((ok) => { if (ok) origClose(); });
  };
  m.el.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') save(); });
  return m;
}
