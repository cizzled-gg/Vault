// Shared editors for identification layers: used by the setup wizard and by "Change identification" (re-key).
import { h, mount, toast, modal, strengthBar, switchEl } from './ui.js';
import { LAYER_TYPES } from './crypto.js';
import { layerWidget, layerBits, isEmptyValue, sameValue, OPTION_PRESETS, DEFAULT_LABELS, TYPE_ICON } from './layers.js';
import { generatePassphrase, strengthLabel } from './gen.js';

export const PRESETS = {
  Recommended: [{ type: 'secret', label: 'Master passphrase' }, { type: 'date', label: 'Date of birth' }, { type: 'choice', label: 'Favourite colour', preset: 'colours' }, { type: 'pattern', label: 'Tap pattern' }],
  Minimal: [{ type: 'secret', label: 'Master passphrase' }],
  Paranoid: [{ type: 'secret', label: 'Master passphrase' }, { type: 'answer', label: 'A secret only you know' }, { type: 'date', label: 'Date of birth' }, { type: 'choice', label: 'Favourite colour', preset: 'colours' }, { type: 'pattern', label: 'Tap pattern' }, { type: 'file', label: 'Key file' }],
};

export function fixOptions(l) {
  if (l.type === 'choice') { l.preset ||= 'colours'; l.options = l.preset === 'custom' ? (l.options || []) : OPTION_PRESETS[l.preset].slice(); }
  else { delete l.options; delete l.preset; }
}
export const presetLayers = (name) => { const ls = structuredClone(PRESETS[name]); ls.forEach(fixOptions); return ls; };

/** Edit state.layers / state.stealth in place. Returns { el, validate() -> error string | null }. */
export function layersEditor(state) {
  const list = h('div', { class: 'layer-list' });
  const typeSel = (val, on) => h('select', { class: 'input', onchange: (e) => on(e.target.value) }, Object.entries(LAYER_TYPES).map(([k, t]) => h('option', { value: k, selected: k === val }, `${TYPE_ICON[k]} ${t.label}`)));
  const paint = () => mount(list, state.layers.map((l, i) => h('div', { class: 'layer-row' },
    h('div', { class: 'num' }, i + 1),
    h('div', { class: 'layer-fields' },
      typeSel(l.type, (t) => { const wasDefault = !l.label || l.label === DEFAULT_LABELS[l.type]; l.type = t; if (wasDefault) l.label = DEFAULT_LABELS[t]; fixOptions(l); paint(); }),
      h('input', { class: 'input', value: l.label, maxlength: 60, placeholder: 'Prompt shown at unlock', oninput: (e) => { l.label = e.target.value; } }),
      l.type === 'choice' ? h('div', { class: 'opt-row' },
        h('select', { class: 'input', onchange: (e) => { l.preset = e.target.value; fixOptions(l); paint(); } }, [...Object.keys(OPTION_PRESETS), 'custom'].map((k) => h('option', { value: k, selected: k === l.preset }, k === 'custom' ? 'Custom list…' : `${k[0].toUpperCase() + k.slice(1)} (${OPTION_PRESETS[k].length})`))),
        l.preset === 'custom' ? h('input', { class: 'input', value: (l.options || []).join(', '), placeholder: 'comma, separated, options', oninput: (e) => { l.options = e.target.value.split(',').map((s) => s.trim()).filter(Boolean); } }) : null) : null),
    h('div', { class: 'layer-btns' },
      h('button', { class: 'icon-btn', disabled: i === 0, 'aria-label': 'Move up', onclick: () => { [state.layers[i - 1], state.layers[i]] = [state.layers[i], state.layers[i - 1]]; paint(); } }, '↑'),
      h('button', { class: 'icon-btn', disabled: i === state.layers.length - 1, 'aria-label': 'Move down', onclick: () => { [state.layers[i + 1], state.layers[i]] = [state.layers[i], state.layers[i + 1]]; paint(); } }, '↓'),
      h('button', { class: 'icon-btn', disabled: state.layers.length === 1, 'aria-label': 'Remove', onclick: () => { state.layers.splice(i, 1); paint(); } }, '✕')))));
  paint();
  const addType = h('select', { class: 'input' }, Object.entries(LAYER_TYPES).map(([k, t]) => h('option', { value: k }, `${TYPE_ICON[k]} ${t.label}`)));
  const el = h('div', null,
    h('div', { class: 'preset-row' }, h('span', { class: 'hint' }, 'Start from:'), Object.keys(PRESETS).map((k) => h('button', { class: 'chip', onclick: () => { state.layers = presetLayers(k); paint(); } }, k))),
    list,
    h('div', { class: 'add-row' }, addType, h('button', { class: 'btn secondary', onclick: () => { if (state.layers.length >= 10) return toast('Ten layers is plenty', 'warn'); const t = addType.value; const l = { type: t, label: DEFAULT_LABELS[t] }; fixOptions(l); state.layers.push(l); paint(); } }, '＋ Add layer')),
    h('div', { class: 'switch-row' }, switchEl(state.stealth, (v) => { state.stealth = v; }, 'Stealth prompts: the unlock screen says only “Layer 1, Layer 2…” (your prompt texts are kept inside the encrypted vault, not in the public profile)')),
    h('div', { class: 'callout' }, h('b', null, 'Good to know. '), 'Order and type of layers become part of your key. Dates, colours and PINs add only a few bits each: they stop casual guessing, but your master passphrase is what really protects you if a database ever leaks.'));
  return {
    el,
    validate() {
      if (!state.layers.length) return 'Add at least one layer';
      for (const l of state.layers) {
        if (!l.label.trim() && !state.stealth) l.label = DEFAULT_LABELS[l.type];
        if (l.type === 'choice' && (l.options || []).length < 2) return 'A choice layer needs at least 2 options';
      }
      return null;
    },
  };
}

/** Enter + confirm every layer. onUpdate({ok, bits}) fires on every change. */
export function answersForm(layers, onUpdate) {
  const rows = layers.map((l) => ({ l, a: null, b: null, status: h('span', { class: 'st' }), bits: h('span', { class: 'bits' }) }));
  const total = h('div', { class: 'total' });
  const result = { ok: false, bits: 0 };
  const update = () => {
    let sum = 0, ok = true;
    for (const r of rows) {
      const va = r.a.get(), vb = r.b.get();
      const empty = isEmptyValue(va);
      const same = !empty && sameValue(va, vb);
      r.status.textContent = empty ? '' : isEmptyValue(vb) ? 'confirm below' : same ? '✓ matches' : '✗ differs';
      r.status.className = 'st ' + (same ? 'ok' : isEmptyValue(vb) || empty ? '' : 'bad');
      const bits = same ? layerBits(r.l, va) : 0;
      r.bits.textContent = same ? `≈ ${Math.round(bits)} bits` : '';
      sum += bits; if (!same) ok = false;
    }
    const shown = Math.min(128, Math.round(sum));
    const s = strengthLabel(sum);
    mount(total, h('div', { class: 'total-head' }, h('b', null, 'Combined strength'), h('span', null, ok ? `≈ ${shown}${sum > 128 ? '+' : ''} bits` : '—')),
      ok ? strengthBar(shown) : h('p', { class: 'hint' }, 'Fill in and confirm every layer.'),
      ok && s.level < 3 ? h('p', { class: 'hint warn' }, 'Tip: a longer passphrase (5+ random words) matters most. Use “Suggest” on the passphrase layer.') : null);
    result.ok = ok; result.bits = sum;
    onUpdate && onUpdate(result);
  };
  const cards = rows.map((r, i) => {
    r.a = layerWidget(r.l, { onInput: update }); r.b = layerWidget(r.l, { onInput: update });
    const suggest = r.l.type === 'secret' && r.a.set ? h('button', { class: 'btn secondary sm', onclick: () => {
      const p = generatePassphrase({ words: 7, sep: '-' }).value;
      const m = modal({ title: 'Suggested passphrase', className: 'small', body: [h('p', null, 'Seven random words ≈ 64 bits. Write it on paper and keep it somewhere safe.'), h('code', { class: 'block big' }, p)],
        actions: [h('button', { class: 'btn ghost', onclick: () => m.close() }, 'Cancel'), h('button', { class: 'btn primary', onclick: () => { r.a.set(p); r.b.set(p); m.close(); } }, 'Use this')] });
    } }, '🎲 Suggest') : null;
    return h('div', { class: 'answer-card' },
      h('div', { class: 'ac-head' }, h('span', { class: 'ico' }, TYPE_ICON[r.l.type]), h('b', null, `${i + 1}. ${r.l.label || LAYER_TYPES[r.l.type].label}`), r.status, r.bits, suggest),
      h('div', { class: 'ac-lbl' }, 'Enter'), r.a.el, h('div', { class: 'ac-lbl' }, 'Confirm'), r.b.el);
  });
  update();
  return {
    el: h('div', null, cards, total, h('div', { class: 'callout' }, 'Passphrases are case-sensitive and exact. Other layers forgive spacing and capitalisation.')),
    get ok() { return result.ok; }, get bits() { return result.bits; },
    answers: () => rows.map((r) => r.a.get()),
  };
}
