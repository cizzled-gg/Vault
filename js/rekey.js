// "Change identification": verify it's you, pick new layers + answers, move the vault under the new key.
import { h, mount, toast, modal, confirmBox, copyText, download } from './ui.js';
import { S, verifyCurrent, rekeyVault, retireOldRecord, configFileText, profileJson } from './state.js';
import { randomBytes, b64 } from './crypto.js';
import { touchSettings } from './model.js';
import { layerWidget, isEmptyValue, TYPE_ICON } from './layers.js';
import { layersEditor, answersForm } from './layersui.js';

const KDF = [{ n: 2 ** 15, name: 'Fast (32 MiB)' }, { n: 2 ** 16, name: 'Balanced (64 MiB)' }, { n: 2 ** 17, name: 'Fortress (128 MiB)' }];

export function openRekey() {
  const v = S.vault, p = S.profile;
  const labels = p.stealth && v.settings.layerLabels ? v.settings.layerLabels : p.layers.map((l) => l.label);
  const W = { layers: p.layers.map((l, i) => ({ type: l.type, label: labels[i] || '', ...(l.type === 'choice' ? { options: l.options, preset: 'custom' } : {}) })), stealth: !!p.stealth, kdfN: p.kdf.N };
  for (const l of W.layers) if (l.type === 'choice') { l.preset = 'custom'; }
  const m = modal({ title: 'Change identification', wide: true, body: h('div') });
  const body = (...kids) => m.setBody(...kids);
  const actions = (...kids) => { let bar = m.el.querySelector('.modal-actions'); if (!bar) { bar = h('div', { class: 'modal-actions' }); m.el.append(bar); } mount(bar, ...kids); };
  const cancel = h('button', { class: 'btn ghost', onclick: () => m.close() }, 'Cancel');

  step1();

  // 1 — prove it's you (an unlocked, unattended device shouldn't be enough to change the keys)
  function step1() {
    const ws = p.layers.map((l, i) => layerWidget(l, { onEnter: go }));
    const msg = h('p', { class: 'gate-msg' }), bar = h('div', { class: 'kdf-bar' }, h('i'));
    const btn = h('button', { class: 'btn primary', onclick: go }, 'Verify');
    body(h('p', { class: 'lead' }, 'First, enter your CURRENT answers to confirm it’s you.'),
      ws.map((w, i) => h('div', { class: 'answer-card' }, h('div', { class: 'ac-head' }, h('span', { class: 'ico' }, TYPE_ICON[p.layers[i].type]), h('b', null, `${i + 1}. ${labels[i] || 'Layer ' + (i + 1)}`)), w.el)), msg, bar);
    actions(cancel, btn);
    async function go() {
      const answers = ws.map((w) => w.get());
      if (answers.some(isEmptyValue)) { msg.textContent = 'Fill in every layer.'; msg.className = 'gate-msg warn'; return; }
      btn.disabled = true; msg.textContent = 'Checking…'; msg.className = 'gate-msg'; bar.classList.add('on');
      let ok = false;
      try { ok = await verifyCurrent(answers, (x) => bar.style.setProperty('--p', String(x))); } catch (_) { ok = false; }
      bar.classList.remove('on'); btn.disabled = false;
      if (ok) step2(); else { msg.textContent = 'Those answers don’t match this vault.'; msg.className = 'gate-msg bad'; }
    }
  }

  // 2 — choose the new layers
  function step2() {
    const ed = layersEditor(W);
    body(h('p', { class: 'lead' }, 'Choose the new set of layers. You can keep, reorder, add or remove any of them.'), ed.el);
    actions(cancel, h('button', { class: 'btn primary', onclick: () => { const err = ed.validate(); if (err) return toast(err, 'bad'); step3(); } }, 'Continue'));
  }

  // 3 — new answers
  function step3() {
    let next;
    const af = answersForm(W.layers, (st) => { if (next) next.disabled = !st.ok; });
    const kdf = h('select', { class: 'input', onchange: (e) => { W.kdfN = +e.target.value; } }, KDF.map((k) => h('option', { value: k.n, selected: k.n === W.kdfN }, k.name)));
    body(h('p', { class: 'lead' }, 'Set the new answers. Enter each twice.'), af.el, h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Key-stretching strength'), kdf));
    next = h('button', { class: 'btn primary', disabled: !af.ok, onclick: async () => {
      if (!af.ok) return;
      if (af.bits < 60 && !(await confirmBox('Combined strength is low. Continue anyway?', { okText: 'Continue anyway', danger: true }))) return;
      step4(af.answers());
    } }, 'Continue');
    actions(h('button', { class: 'btn ghost', onclick: step2 }, '← Back'), next);
  }

  // 4 — do it
  function step4(answers) {
    const msg = h('p', { class: 'gate-msg' }), bar = h('div', { class: 'kdf-bar' }, h('i'));
    const go = h('button', { class: 'btn primary', onclick: run }, '🔐 Re-key now');
    body(h('div', { class: 'callout warn' }, h('b', null, 'What happens: '), 'your whole vault is re-encrypted under the new key and saved to every storage. Your old answers keep working until you retire the old copy in the next step. Your other devices must then be updated to the new profile.'), msg, bar);
    actions(h('button', { class: 'btn ghost', onclick: step3 }, '← Back'), go);
    async function run() {
      go.disabled = true; msg.textContent = 'Deriving the new key…'; bar.classList.add('on');
      try {
        const profile = {
          ...p, salt: b64(randomBytes(16)), kdf: { N: W.kdfN, r: 8, p: 1 }, stealth: W.stealth,
          layers: W.layers.map((l) => ({ type: l.type, label: W.stealth ? '' : l.label.trim(), ...(l.type === 'choice' ? { options: l.options } : {}) })),
        };
        if (W.stealth) v.settings.layerLabels = W.layers.map((l) => l.label); else delete v.settings.layerLabels;
        touchSettings(v);
        const r = await rekeyVault(profile, answers, (x) => bar.style.setProperty('--p', String(x)));
        for (let i = 0; i < answers.length; i++) answers[i] = '';
        done(profile, r);
      } catch (e) { bar.classList.remove('on'); go.disabled = false; msg.textContent = 'Failed: ' + e.message; msg.className = 'gate-msg bad'; }
    }
  }

  // 5 — hand over the new profile; optionally retire the old record
  function done(profile, r) {
    const text = profileJson(profile);
    const retire = h('button', { class: 'btn danger', onclick: async () => {
      if (!(await confirmBox('The old answers will stop opening anything on your databases. Only do this after your other devices have the new profile.', { okText: 'Retire old copy', danger: true, title: 'Retire the old vault copy?' }))) return;
      const res = await retireOldRecord(r.oldId, r.oldBackends);
      toast(`Old copy retired on ${res.ok}/${res.total} storages`, res.ok === res.total ? 'ok' : 'warn');
      retire.disabled = true;
    } }, '🧨 Retire the old copy');
    body(h('div', { class: 'success-head' }, h('div', { class: 'big-ok' }, '✓'), h('h3', null, 'Re-keyed')),
      r.failed.length ? h('div', { class: 'callout warn' }, `Couldn’t reach: ${r.failed.map((f) => f.name).join(', ')}. It will keep retrying.`) : h('div', { class: 'callout ok' }, 'Saved under the new key to every storage.'),
      h('h4', { class: 'sec' }, '1 · Update your other devices'),
      h('p', { class: 'hint' }, 'Update your ', h('code', null, 'VAULT_PROFILE'), ' secret with this (GitHub: Settings → Secrets and variables → Actions; Cloudflare Pages: Variables and secrets) and re-run the deploy. On each other device, use unlock → More → Forget profile on this device (and Settings → Data → Wipe this device’s copy) so it loads the new profile.'),
      h('textarea', { class: 'input mono', rows: 5, readOnly: true, value: text, spellcheck: false }),
      h('div', { class: 'row-actions wrap' }, h('button', { class: 'btn secondary', onclick: () => copyText(text, 0, 'Profile copied') }, '📋 Copy profile'), h('button', { class: 'btn secondary', onclick: () => download('config.js', configFileText(profile), 'text/javascript') }, '⬇ config.js (no Actions)'),
        h('button', { class: 'btn secondary', onclick: () => download(`vault-${new Date().toISOString().slice(0, 10)}.sealed.json`, JSON.stringify(S.store.exportRecord(), null, 1)) }, '⬇ New sealed backup')),
      h('h4', { class: 'sec' }, '2 · When every device is updated'), h('p', { class: 'hint' }, 'Retiring overwrites the old record so the old answers (and any old backup copies elsewhere online) can no longer open anything. Old downloaded backup files remain openable with the old answers; delete them.'), retire);
    actions(h('button', { class: 'btn primary', onclick: () => m.close() }, 'Done'));
  }
}
