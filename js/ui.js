// Tiny DOM toolkit. Never uses innerHTML: every string goes in as a text node, so stored data can't inject markup.
import { strengthLabel } from './gen.js';

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

function append(el, kids) {
  for (const k of kids) {
    if (k == null || k === false || k === true) continue;
    if (Array.isArray(k)) append(el, k);
    else el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}

export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) { kids.unshift(attrs); attrs = null; }
  let value;
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') { for (const [p, val] of Object.entries(v)) el.style.setProperty(p, val); }
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'value') value = v;
    else if (k === 'for') el.htmlFor = v;
    else if (k in el && !k.includes('-')) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, kids);
  if (value !== undefined) el.value = value;
  return el;
}

export function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }
export function mount(el, ...kids) { clear(el); append(el, kids); return el; }
export const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

// ---------- toast ----------
let toastBox;
export function toast(msg, kind = 'info', ms = 2800) {
  if (!toastBox) { toastBox = h('div', { class: 'toasts', 'aria-live': 'polite' }); document.body.append(toastBox); }
  const t = h('div', { class: 'toast ' + kind }, msg);
  toastBox.append(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, ms);
}

// ---------- modal ----------
const modals = [];
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && modals.length) { e.stopPropagation(); modals[modals.length - 1].close(); } }, true);

export function modal({ title, body, actions = [], wide = false, className = '', onClose, hideHead = false }) {
  const back = h('div', { class: 'modal-back' });
  let closed = false;
  const api = {
    el: null,
    close(result) {
      if (closed) return; closed = true;
      const i = modals.indexOf(api); if (i >= 0) modals.splice(i, 1);
      back.classList.add('out'); setTimeout(() => back.remove(), 160);
      onClose && onClose(result);
    },
    setBody(...n) { mount(bodyEl, ...n); },
  };
  const bodyEl = h('div', { class: 'modal-body' }, body);
  const box = h('div', { class: `modal ${wide ? 'wide' : ''} ${className}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title || 'Dialog' },
    hideHead ? null : h('div', { class: 'modal-head' }, h('h3', null, title), h('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: () => api.close() }, '✕')),
    bodyEl,
    actions.length ? h('div', { class: 'modal-actions' }, actions) : null);
  api.el = box;
  back.append(box);
  back.addEventListener('mousedown', (e) => { if (e.target === back) api.close(); });
  document.body.append(back);
  modals.push(api);
  const first = box.querySelector('input:not([type=hidden]),textarea,select');
  if (first && !('ontouchstart' in window)) first.focus({ preventScroll: true });   // synchronous: a delayed focus could steal it from a field you already moved to
  return api;
}

export function confirmBox(message, { okText = 'Confirm', danger = false, title = 'Are you sure?' } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } m.close(); };
    const m = modal({
      title, body: h('p', { class: 'confirm-text' }, message), className: 'small',
      actions: [h('button', { class: 'btn ghost', onclick: () => finish(false) }, 'Cancel'), h('button', { class: 'btn ' + (danger ? 'danger' : 'primary'), onclick: () => finish(true) }, okText)],
      onClose: () => { if (!done) { done = true; resolve(false); } },
    });
  });
}

export function promptBox(title, { label = '', value = '', okText = 'OK', type = 'text', placeholder = '' } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const input = h('input', { class: 'input', type, value, placeholder, autocomplete: 'off', spellcheck: false });
    const finish = (v) => { if (!done) { done = true; resolve(v); } m.close(); };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') finish(input.value); });
    const m = modal({
      title, className: 'small', body: h('label', { class: 'field' }, label ? h('span', { class: 'lbl' }, label) : null, input),
      actions: [h('button', { class: 'btn ghost', onclick: () => finish(null) }, 'Cancel'), h('button', { class: 'btn primary', onclick: () => finish(input.value) }, okText)],
      onClose: () => { if (!done) { done = true; resolve(null); } },
    });
  });
}

// ---------- clipboard (auto-clears) ----------
let clipTimer = null;
export async function copyText(text, sec = 20, what = 'Copied') {
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch (_) {
    const ta = h('textarea', { value: text, style: { position: 'fixed', opacity: '0', top: '0' } });
    document.body.append(ta); ta.select();
    try { ok = document.execCommand('copy'); } catch (_) { /* ignore */ }
    ta.remove();
  }
  if (!ok) { toast('Clipboard blocked by the browser', 'bad'); return false; }
  toast(sec ? `${what} · clears in ${sec}s` : what, 'ok');
  clearTimeout(clipTimer);
  if (sec) {
    clipTimer = setTimeout(async () => {
      try {
        const cur = await navigator.clipboard.readText().catch(() => null);
        if (cur === null || cur === text) await navigator.clipboard.writeText('');
      } catch (_) { /* ignore */ }
    }, sec * 1000);
  }
  return true;
}

// ---------- ticking (TOTP rings, countdowns) ----------
const tickers = new Map();
setInterval(() => { for (const set of tickers.values()) for (const fn of [...set]) { try { fn(); } catch (_) { /* ignore */ } } }, 1000);
export function onTick(fn, group = 'default') { if (!tickers.has(group)) tickers.set(group, new Set()); tickers.get(group).add(fn); fn(); }
export function clearTickers(group = 'default') { tickers.delete(group); }

// ---------- small components ----------
export function colorize(s) {
  const frag = document.createDocumentFragment();
  const kind = (c) => (/[0-9]/.test(c) ? 'd' : /[A-Za-z]/.test(c) ? 'l' : 's');
  let run = '', k = '';
  const flush = () => { if (run) frag.append(h('span', { class: 'c-' + k }, run)); run = ''; };
  for (const ch of s) { const kk = kind(ch); if (kk !== k) { flush(); k = kk; } run += ch; }
  flush();
  return frag;
}

export function strengthBar(bits) {
  const s = strengthLabel(bits);
  return h('div', { class: 'strength lv' + s.level, title: 'Rough offline-guessing estimate' },
    h('div', { class: 'bars' }, [0, 1, 2, 3, 4].map((i) => h('i', { class: i <= s.level ? 'on' : '' }))),
    h('span', null, `${s.name} · ${bits} bits`));
}

export function avatar(icon, color, size = '') {
  return h('div', { class: 'avatar ' + size, style: { '--c': color || '#7c5cff' } }, icon || '🔑');
}

export function switchEl(checked, onChange, label) {
  const input = h('input', { type: 'checkbox', checked: !!checked, onchange: (e) => onChange(e.target.checked) });
  return h('label', { class: 'switch' }, input, h('span', { class: 'track' }, h('span', { class: 'knob' })), label ? h('span', { class: 'switch-label' }, label) : null);
}

export function field(label, control, hint) {
  return h('label', { class: 'field' }, h('span', { class: 'lbl' }, label), control, hint ? h('span', { class: 'hint' }, hint) : null);
}

export function download(name, text, mime = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = h('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
export function downloadBytes(name, bytes, mime = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const a = h('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
export function pickFile(accept = '') {
  return new Promise((resolve) => {
    const inp = h('input', { type: 'file', accept, style: { display: 'none' } });
    inp.addEventListener('change', () => { resolve(inp.files[0] || null); inp.remove(); });
    inp.addEventListener('cancel', () => { resolve(null); inp.remove(); });
    document.body.append(inp); inp.click();
  });
}

export const fmtDate = (ts) => (ts ? new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '');
export const fmtDateTime = (ts) => (ts ? new Date(ts).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
export function fmtDay(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : iso;
}
export const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
export function daysLabel(d) {
  if (d == null) return '';
  if (d < 0) return `expired ${plural(-d, 'day')} ago`;
  if (d === 0) return 'expires today';
  return `in ${plural(d, 'day')}`;
}
