// The unlock screen. Layers are asked one at a time, but NOTHING is verified until the last one:
// the answers together derive the key, and a wrong answer anywhere simply finds no vault.
// That way the screen can never tell an onlooker which layer was right.
import { h, mount, toast, modal, confirmBox, pickFile, field } from './ui.js';
import { S, openVault, loadProfile, saveProfile, forgetProfile } from './state.js';
import { layerWidget, isEmptyValue, DEFAULT_LABELS, TYPE_ICON, extractProfile } from './layers.js';
import { LAYER_TYPES } from './crypto.js';
import { browserFingerprint } from './integrity.js';
import { THEMES, applyTheme, recallLook } from './themes.js';

const FAILS = 'vault.fails';
const readFails = () => { try { return JSON.parse(localStorage.getItem(FAILS) || '{}'); } catch (_) { return {}; } };
const writeFails = (o) => { try { localStorage.setItem(FAILS, JSON.stringify(o)); } catch (_) { /* ignore */ } };

export function renderGate(root, { onUnlocked, onSetup }) {
  applyTheme({ ...recallLook() });
  S.profile = loadProfile();
  const card = h('div', { class: 'gate-card' });
  const fpEl = h('button', { class: 'fp', title: 'Code fingerprint: compare with the one you noted down' }, 'verifying code…');
  mount(root, h('div', { class: 'gate' }, h('div', { class: 'orbs', 'aria-hidden': 'true' }), card, h('div', { class: 'gate-foot' }, fpEl,
    h('span', null, 'Encrypted in your browser · this page holds no secrets'))));

  browserFingerprint().then((fp) => {
    fpEl.textContent = '🔎 ' + fp.short;
    fpEl.onclick = () => modal({ title: 'Code fingerprint', className: 'small', body: [
      h('p', null, 'This is a hash of every file this page loaded. Write it down after you deploy. If it ever differs from your note (or from ', h('code', null, 'node tools/fingerprint.mjs'), '), someone changed the code.'),
      h('code', { class: 'block' }, fp.full)] });
  }).catch(() => { fpEl.textContent = ''; });

  if (!S.profile) return welcome();
  return steps();

  // ------------------------------------------------------------------
  function brand(sub) {
    return h('div', { class: 'brand' }, h('div', { class: 'logo' }, '🔐'), h('div', null, h('h1', null, S.profile ? S.profile.name || 'Vault' : 'Vault'), sub ? h('p', { class: 'sub' }, sub) : null));
  }

  function welcome() {
    mount(card, brand('Your private vault'),
      h('p', { class: 'lead' }, 'Nothing is set up on this device yet.'),
      h('button', { class: 'btn primary block', onclick: onSetup }, '✨ Create my vault'),
      h('button', { class: 'btn secondary block', onclick: importProfile }, '📥 I already have one — import profile'),
      h('p', { class: 'fine' }, 'On a new phone or PC? If your site was deployed with the VAULT_PROFILE secret you will not see this screen. Otherwise import your profile JSON here.'));
  }

  function importProfile() {
    const ta = h('textarea', { class: 'input mono', rows: 9, placeholder: 'Paste the profile JSON (your VAULT_PROFILE) or the contents of config.js', spellcheck: false });
    const m = modal({ title: 'Import profile', body: [ta, h('p', { class: 'hint' }, 'A profile holds your salt, the layer types and your database URLs. It contains no answers and no data.')],
      actions: [h('button', { class: 'btn ghost', onclick: () => m.close() }, 'Cancel'), h('button', { class: 'btn primary', onclick: () => {
        try { const p = extractProfile(ta.value); saveProfile(p); m.close(); toast('Profile imported', 'ok'); renderGate(root, { onUnlocked, onSetup }); } catch (e) { toast(e.message, 'bad'); }
      } }, 'Import')] });
  }

  async function restoreBackup() {
    const f = await pickFile('.json,application/json');
    if (!f) return;
    try {
      const j = JSON.parse(await f.text());
      if (j.app !== 'vault' || !/^[0-9a-f]{64}$/.test(j.id) || !j.rec || !j.rec.cur) throw new Error('That is not a sealed vault backup');
      await S.local.put(j.id, j.rec);
      toast('Backup placed on this device. Unlock as usual; it will sync to your databases.', 'ok', 5000);
    } catch (e) { toast(e.message, 'bad'); }
  }

  function steps() {
    const p = S.profile, layers = p.layers;
    let i = 0;
    const answers = new Array(layers.length).fill('');
    let widget = null;
    const msg = h('div', { class: 'gate-msg', role: 'status' });
    const bar = h('div', { class: 'kdf-bar' }, h('i'));
    const body = h('div', { class: 'step-body' });
    const dots = h('div', { class: 'pips' }, layers.map(() => h('i')));
    const back = h('button', { class: 'btn ghost', onclick: () => go(i - 1) }, '← Back');
    const next = h('button', { class: 'btn primary grow', onclick: advance }, 'Continue');
    const more = h('details', { class: 'more' }, h('summary', null, 'More'), h('div', { class: 'more-body' },
      h('button', { class: 'link', onclick: restoreBackup }, '📂 Restore from backup file'),
      h('button', { class: 'link', onclick: themeMenu }, '🎨 Change look'),
      h('button', { class: 'link', onclick: async () => { if (await confirmBox('This forgets the profile saved on this device (not your vault). You can import it again later.', { okText: 'Forget profile' })) { forgetProfile(); renderGate(root, { onUnlocked, onSetup }); } } }, '🗑 Forget profile on this device'),
      h('button', { class: 'link', onclick: onSetup }, '✨ Set up a different vault')));

    mount(card, brand(`${layers.length} ${layers.length === 1 ? 'layer' : 'layers'} of identification`), dots, body, msg, bar, h('div', { class: 'row-actions' }, back, next), more);
    go(0);

    function go(n) {
      if (n < 0) return;
      i = n;
      const L = layers[i];
      widget = layerWidget(L, { onEnter: advance });
      const prompt = p.stealth || !L.label ? `Layer ${i + 1}` : L.label;
      mount(body, h('div', { class: 'step-title' }, h('span', { class: 'ico' }, TYPE_ICON[L.type] || '🔑'), h('div', null, h('h2', null, prompt), h('p', { class: 'hint' }, p.stealth ? LAYER_TYPES[L.type].label : LAYER_TYPES[L.type].hint))), widget.el);
      [...dots.children].forEach((d, k) => { d.classList.toggle('on', k === i); d.classList.toggle('done', k < i); });
      back.style.setProperty('visibility', i === 0 ? 'hidden' : 'visible');
      next.textContent = i === layers.length - 1 ? '🔓 Unlock' : 'Continue';
      next.disabled = false;
      msg.textContent = ''; msg.className = 'gate-msg';
      setTimeout(() => widget.focus(), 40);
    }

    async function advance() {
      const v = widget.get();
      if (isEmptyValue(v)) { msg.textContent = 'Please fill this in to continue.'; msg.className = 'gate-msg warn'; return; }
      answers[i] = v;
      if (i < layers.length - 1) return go(i + 1);
      await attempt();
    }

    async function attempt() {
      const f = readFails();
      if (f.until && f.until > Date.now()) {
        const s = Math.ceil((f.until - Date.now()) / 1000);
        msg.textContent = `Too many tries. Wait ${s}s.`; msg.className = 'gate-msg bad'; return;
      }
      next.disabled = true; back.disabled = true;
      msg.textContent = 'Deriving your key… this is deliberately slow.'; msg.className = 'gate-msg';
      bar.classList.add('on');
      let r;
      try {
        r = await openVault(p, answers, (x) => bar.style.setProperty('--p', String(x)));
      } catch (e) { r = { status: 'error', error: e.message }; }
      bar.classList.remove('on');
      back.disabled = false;
      if (r.status === 'ok') {
        for (let k = 0; k < answers.length; k++) answers[k] = '';
        writeFails({});
        return onUnlocked();
      }
      for (let k = 0; k < answers.length; k++) answers[k] = '';
      let text;
      if (r.status === 'none') {
        const n = (readFails().n || 0) + 1;
        writeFails({ n, until: n >= 3 ? Date.now() + Math.min(300, 2 ** (n - 2)) * 1000 : 0 });
        text = 'These answers don’t open any vault. Nothing here says which one was off.';
        if (r.down && r.down.length) text += ` (Couldn’t reach: ${r.down.join(', ')}.)`;
      } else if (r.status === 'offline') text = 'Couldn’t reach any storage. Check your connection and try again.';
      else if (r.status === 'corrupt') text = 'Something was found, but it can’t be opened with these answers.';
      else text = 'Unlock failed: ' + (r.error || 'unknown error');
      go(0);
      msg.textContent = text; msg.className = 'gate-msg bad';
    }

    function themeMenu() {
      const cur = recallLook();
      const grid = h('div', { class: 'theme-grid' }, Object.entries(THEMES).map(([id, t]) => h('button', { class: 'theme-card' + (cur.theme === id ? ' on' : ''), style: { '--a': t.accent, '--b': t.accent2, '--bg': t.bg, '--t': t.text }, onclick: () => {
        const look = { ...recallLook(), theme: id }; applyTheme(look); try { localStorage.setItem('vault.look', JSON.stringify(look)); } catch (_) { /* ignore */ }
      } }, h('i'), t.name)));
      modal({ title: 'Look', body: [grid, h('p', { class: 'hint' }, 'Your saved theme is applied again after you unlock.')], className: 'small' });
    }
  }
}

export { field, DEFAULT_LABELS };
