// Input widgets for each identification-layer type, shared by the unlock screen and the setup wizard.
import { h } from './ui.js';
import { estimateBits } from './gen.js';
import { sha256, LAYER_TYPES } from './crypto.js';

export const OPTION_PRESETS = {
  colours: ['Red', 'Orange', 'Yellow', 'Green', 'Teal', 'Blue', 'Indigo', 'Violet', 'Pink', 'Brown', 'Black', 'White', 'Grey', 'Gold', 'Silver', 'Maroon'],
  months: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  weekdays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
  planets: ['Mercury', 'Venus', 'Earth', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune'],
  animals: ['Cat', 'Dog', 'Horse', 'Tiger', 'Lion', 'Eagle', 'Wolf', 'Fox', 'Bear', 'Dolphin', 'Panda', 'Owl'],
};
export const DEFAULT_LABELS = {
  secret: 'Master passphrase', answer: 'A secret answer', date: 'Date of birth', choice: 'Favourite colour',
  number: 'PIN', pattern: 'Tap pattern', file: 'Key file',
};
export const TYPE_ICON = { secret: '🔑', answer: '💬', date: '🎂', choice: '🎨', number: '🔢', pattern: '🔷', file: '📎' };

const CSS_COLOURS = new Set(['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'indigo', 'violet', 'pink', 'brown', 'black', 'white', 'grey', 'gray', 'gold', 'silver', 'maroon', 'purple', 'cyan', 'magenta', 'navy', 'olive', 'lime', 'coral', 'crimson', 'turquoise', 'beige', 'khaki', 'salmon', 'orchid', 'plum', 'tan', 'aqua']);

function reveal(input) {
  const btn = h('button', { type: 'button', class: 'icon-btn eye', 'aria-label': 'Show / hide', tabindex: -1, onclick: () => {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    btn.textContent = show ? '🙈' : '👁';
  } }, '👁');
  return btn;
}

/**
 * @param {{type:string, options?:string[], label?:string}} layer
 * @param {{onEnter?:()=>void, onInput?:()=>void}} cbs
 * @returns {{el:HTMLElement, get:()=>(string|Uint8Array), focus:()=>void, reset:()=>void}}
 */
export function layerWidget(layer, { onEnter, onInput } = {}) {
  const fire = () => onInput && onInput();
  const enter = (e) => { if (e.key === 'Enter') { e.preventDefault(); onEnter && onEnter(); } };
  const attrs = { autocomplete: 'off', autocapitalize: 'none', autocorrect: 'off', spellcheck: false, 'data-lpignore': 'true', 'data-1p-ignore': 'true' };

  switch (layer.type) {
    case 'secret':
    case 'number': {
      const input = h('input', { class: 'input big', type: 'password', ...attrs, inputmode: layer.type === 'number' ? 'numeric' : 'text', placeholder: layer.type === 'number' ? '••••' : '••••••••••', oninput: fire, onkeydown: enter, name: 'x' + Math.random().toString(36).slice(2) });
      return { el: h('div', { class: 'with-eye' }, input, reveal(input)), get: () => input.value, set: (v) => { input.value = v; fire(); }, focus: () => input.focus(), reset: () => { input.value = ''; fire(); } };
    }
    case 'answer': {
      const input = h('input', { class: 'input big', type: 'text', ...attrs, placeholder: 'Type your answer', oninput: fire, onkeydown: enter, name: 'x' + Math.random().toString(36).slice(2) });
      return { el: input, get: () => input.value, set: (v) => { input.value = v; fire(); }, focus: () => input.focus(), reset: () => { input.value = ''; fire(); } };
    }
    case 'date': {
      const mk = (ph, max, w) => h('input', { class: 'input big date-part', style: { width: w }, type: 'text', inputmode: 'numeric', maxlength: max, placeholder: ph, ...attrs, 'aria-label': ph, name: 'x' + Math.random().toString(36).slice(2) });
      const dd = mk('DD', 2, '4.2em'), mm = mk('MM', 2, '4.2em'), yy = mk('YYYY', 4, '6.4em');
      const wire = (a, b, n) => a.addEventListener('input', () => { a.value = a.value.replace(/\D/g, ''); if (a.value.length >= n && b) b.focus(); fire(); });
      wire(dd, mm, 2); wire(mm, yy, 2); wire(yy, null, 4);
      for (const i of [dd, mm, yy]) i.addEventListener('keydown', enter);
      const get = () => {
        const d = +dd.value, m = +mm.value, y = +yy.value;
        if (!d || !m || yy.value.length !== 4 || m > 12 || d > 31) return '';
        return `${yy.value}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      };
      return { el: h('div', { class: 'date-row' }, dd, h('span', null, '/'), mm, h('span', null, '/'), yy), get, focus: () => dd.focus(), reset: () => { dd.value = mm.value = yy.value = ''; fire(); } };
    }
    case 'choice': {
      const opts = layer.options && layer.options.length ? layer.options : OPTION_PRESETS.colours;
      let sel = '';
      const chips = opts.map((o) => {
        const sw = CSS_COLOURS.has(o.toLowerCase()) ? h('i', { class: 'sw', style: { background: o.toLowerCase() } }) : null;
        const b = h('button', { type: 'button', class: 'chip', onclick: () => { sel = o; chips.forEach((c) => c.classList.toggle('on', c === b)); fire(); } }, sw, o);
        return b;
      });
      return { el: h('div', { class: 'chips' }, chips), get: () => sel, focus: () => chips[0] && chips[0].focus(), reset: () => { sel = ''; chips.forEach((c) => c.classList.remove('on')); fire(); } };
    }
    case 'pattern': {
      const seq = [];
      const count = h('div', { class: 'pat-count' }, '0 taps');
      const dots = Array.from({ length: 16 }, (_, i) => h('button', { type: 'button', class: 'dot', 'aria-label': 'Dot ' + (i + 1), onclick: () => {
        if (seq.includes(i)) return;
        seq.push(i); dots[i].classList.add('on'); count.textContent = `${seq.length} tap${seq.length === 1 ? '' : 's'}`; fire();
      } }));
      const reset = () => { seq.length = 0; dots.forEach((d) => d.classList.remove('on')); count.textContent = '0 taps'; fire(); };
      return {
        el: h('div', { class: 'pattern' }, h('div', { class: 'dots' }, dots), h('div', { class: 'pat-row' }, count, h('button', { type: 'button', class: 'btn ghost sm', onclick: reset }, 'Clear'))),
        get: () => (seq.length >= 4 ? seq.join('-') : ''), focus: () => dots[0].focus(), reset,
      };
    }
    case 'file': {
      let digest = null;
      const label = h('div', { class: 'file-state' }, 'No file chosen');
      const input = h('input', { type: 'file', style: { display: 'none' }, onchange: async () => {
        const f = input.files[0];
        if (!f) return;
        digest = await sha256(new Uint8Array(await f.arrayBuffer()));
        label.textContent = `✓ Key file loaded (${(f.size / 1024).toFixed(1)} KB)`; label.classList.add('ok'); fire();
      } });
      const btn = h('button', { type: 'button', class: 'btn secondary', onclick: () => input.click() }, '📎 Choose key file');
      return { el: h('div', { class: 'file-pick' }, btn, label, input), get: () => digest || '', focus: () => btn.focus(), reset: () => { digest = null; input.value = ''; label.textContent = 'No file chosen'; label.classList.remove('ok'); fire(); } };
    }
    default: throw new Error('unknown layer type ' + layer.type);
  }
}

export const isEmptyValue = (v) => (v instanceof Uint8Array ? v.length === 0 : !String(v ?? '').trim());
export const sameValue = (a, b) => (a instanceof Uint8Array && b instanceof Uint8Array ? a.length === b.length && a.every((x, i) => x === b[i]) : a === b);

/** Conservative guess of how many bits of guessing-resistance an answer adds. */
export function layerBits(layer, value) {
  if (isEmptyValue(value)) return 0;
  switch (layer.type) {
    case 'secret': return Math.min(estimateBits(String(value)), 90);        // humans rarely exceed ~90 real bits; never over-promise
    case 'answer': return Math.min(40, Math.round(estimateBits(String(value).toLowerCase()) * 0.6));
    case 'date': return 14.5;
    case 'choice': return Math.log2((layer.options && layer.options.length) || OPTION_PRESETS.colours.length);
    case 'number': return String(value).replace(/\D/g, '').length * 3.32;
    case 'pattern': { const n = String(value).split('-').length; let b = 0; for (let i = 0; i < n; i++) b += Math.log2(16 - i); return b; }
    case 'file': return 40;
    default: return 0;
  }
}

// Profile validation lives in a DOM-free module so the build script can use it in Node too.
export { validateProfile, extractProfile } from './profile.js';
