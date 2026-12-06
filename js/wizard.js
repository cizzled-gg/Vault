// First-run setup: choose the identification layers, set the answers, connect storage, create the vault.
import { h, mount, toast, modal, confirmBox, copyText, download, strengthBar, field, switchEl } from './ui.js';
import { S, createVault, saveProfile, configFileText, profileJson } from './state.js';
import { randomBytes, b64, deriveMaster, LAYER_TYPES } from './crypto.js';
import { newVault } from './model.js';
import { layerWidget, layerBits, isEmptyValue, sameValue, OPTION_PRESETS, DEFAULT_LABELS, TYPE_ICON } from './layers.js';
import { probeBackend, makeBackend } from './storage.js';
import { generatePassphrase, strengthLabel } from './gen.js';
import { browserFingerprint } from './integrity.js';
import { recallLook, applyTheme } from './themes.js';
import { okBackendUrl } from './beform.js';
import { layersEditor, answersForm, presetLayers } from './layersui.js';

const KDF_LEVELS = [
  { n: 2 ** 15, name: 'Fast', mem: '32 MiB', note: 'Older phones' },
  { n: 2 ** 16, name: 'Balanced', mem: '64 MiB', note: 'Recommended' },
  { n: 2 ** 17, name: 'Fortress', mem: '128 MiB', note: 'PC / strong phone' },
];
const STEPS = ['Welcome', 'Layers', 'Answers', 'Storage', 'Create'];

export function renderWizard(root, { onDone, onCancel }) {
  applyTheme({ ...recallLook() });
  const W = { step: 0, name: 'My Vault', ack: false, stealth: false, layers: presetLayers('Recommended'), answers: [], kdfN: 2 ** 16, backends: [] };
  const card = h('div', { class: 'gate-card wide wizard' });
  mount(root, h('div', { class: 'gate' }, h('div', { class: 'orbs', 'aria-hidden': 'true' }), card));
  render();

  function frame(title, sub, content, { back, next, nextText = 'Continue', nextDisabled = false, extra } = {}) {
    mount(card,
      h('div', { class: 'wiz-steps' }, STEPS.map((s, i) => h('div', { class: 'wiz-step' + (i === W.step ? ' on' : i < W.step ? ' done' : '') }, h('b', null, i < W.step ? '✓' : i + 1), h('span', null, s)))),
      h('h2', { class: 'wiz-title' }, title), sub ? h('p', { class: 'lead' }, sub) : null, content,
      h('div', { class: 'row-actions' },
        h('button', { class: 'btn ghost', onclick: back || (() => onCancel()) }, back ? '← Back' : 'Cancel'),
        extra || null,
        next ? h('button', { class: 'btn primary grow', disabled: nextDisabled, onclick: next }, nextText) : null));
  }

  function render() { [step0, step1, step2, step3, step4][W.step](); card.scrollIntoView({ block: 'start' }); }
  const go = (n) => { W.step = n; render(); };

  // ---------- 0: welcome ----------
  function step0() {
    const name = h('input', { class: 'input', value: W.name, maxlength: 40, oninput: (e) => { W.name = e.target.value; } });
    const cb = h('input', { type: 'checkbox', checked: W.ack, onchange: (e) => { W.ack = e.target.checked; btn.disabled = !W.ack; } });
    const content = h('div', null,
      field('Name your vault', name),
      h('div', { class: 'callout warn' }, h('b', null, 'Read this once.'),
        h('ul', null,
          h('li', null, 'Your answers ', h('b', null, 'are'), ' the key. There is no reset, no email recovery, and nobody (including me) can open your vault without them.'),
          h('li', null, 'Everything is encrypted in this browser before it leaves. Databases only ever see random-looking bytes.'),
          h('li', null, 'The website itself is public and holds no secrets. Anyone may inspect it; that’s by design.'))),
      h('label', { class: 'check' }, cb, h('span', null, 'I understand: forgetting my answers means losing my vault for good.')));
    frame('Let’s build your vault', 'A few minutes, once. After this you only ever unlock.', content, { next: () => go(1) });
    const btn = card.querySelector('.row-actions .btn.primary'); btn.disabled = !W.ack;
  }

  // ---------- 1: layers ----------
  function step1() {
    const ed = layersEditor(W);
    frame('Choose your layers', 'Each layer is asked in order at unlock. Add as many as you like.', ed.el, {
      back: () => go(0), next: () => { const err = ed.validate(); if (err) return toast(err, 'bad'); go(2); },
    });
  }

  // ---------- 2: answers ----------
  function step2() {
    let nextBtn;
    const af = answersForm(W.layers, (st) => { W._ok = st.ok; W._bits = st.bits; if (nextBtn) nextBtn.disabled = !st.ok; });
    frame('Set your answers', 'Enter each one twice. They are never stored anywhere.', af.el, {
      back: () => go(1), next: async () => {
        if (!af.ok) return;
        if (af.bits < 60 && !(await confirmBox('Your combined strength is low. If a database ever leaks, these answers could be guessed. Continue anyway?', { okText: 'Continue anyway', danger: true, title: 'Weak combination' }))) return;
        W.answers = af.answers(); go(3);
      },
    });
    nextBtn = card.querySelector('.row-actions .btn.primary'); nextBtn.disabled = !af.ok;
  }

  // ---------- 3: storage ----------
  function step3() {
    const list = h('div', { class: 'be-list' });
    const paint = () => mount(list, W.backends.length ? W.backends.map((b, i) => {
      const st = h('span', { class: 'st' });
      return h('div', { class: 'be-row' }, h('div', { class: 'be-info' }, h('b', null, b.name), h('small', null, b.kind === 'firestore' ? `Firestore · ${b.projectId}` : `${b.kind === 'rtdb' ? 'Realtime DB' : 'HTTP'} · ${b.url}`)), st,
        h('button', { class: 'btn ghost sm', onclick: async () => { st.textContent = '…'; const r = await probeBackend(makeBackend(b)); st.textContent = r.ok ? `✓ ${r.ms} ms` : '✗ ' + r.error; st.className = 'st ' + (r.ok ? 'ok' : 'bad'); } }, 'Test'),
        h('button', { class: 'icon-btn', 'aria-label': 'Remove', onclick: () => { W.backends.splice(i, 1); paint(); } }, '✕'));
    }) : h('p', { class: 'hint' }, 'None yet. Your vault would exist only on this device.'));
    paint();

    const kind = h('select', { class: 'input', onchange: drawForm }, h('option', { value: 'rtdb' }, '🔥 Firebase Realtime Database'), h('option', { value: 'firestore' }, '🔥 Cloud Firestore'), h('option', { value: 'http' }, '☁️ Cloudflare Worker / HTTP'));
    const f1 = h('input', { class: 'input', placeholder: '', spellcheck: false, autocapitalize: 'none' }), f2 = h('input', { class: 'input', spellcheck: false, autocapitalize: 'none' }), nm = h('input', { class: 'input', placeholder: 'Name (optional)' });
    const form = h('div', { class: 'be-form' });
    function drawForm() {
      const k = kind.value; f1.value = ''; f2.value = '';
      f1.placeholder = k === 'firestore' ? 'Project ID  e.g. my-vault-1234' : k === 'rtdb' ? 'https://my-vault-default-rtdb.firebaseio.com' : 'https://vault-store.yourname.workers.dev';
      f2.placeholder = 'Web API key (AIza…)';
      mount(form, kind, f1, k === 'firestore' ? f2 : null, nm);
    }
    drawForm();
    const add = h('button', { class: 'btn secondary', onclick: async () => {
      const k = kind.value; let cfg;
      if (k === 'firestore') { if (!f1.value.trim() || !f2.value.trim()) return toast('Project ID and API key needed', 'bad'); cfg = { kind: k, name: nm.value.trim() || 'Firestore', projectId: f1.value.trim(), apiKey: f2.value.trim() }; }
      else { let u = f1.value.trim(); if (!okBackendUrl(u)) return toast('URL must start with https://', 'bad'); u = u.replace(/\/+$/, ''); cfg = { kind: k, name: nm.value.trim() || (k === 'rtdb' ? 'Firebase RTDB' : 'Worker'), url: u }; }
      const r = await probeBackend(makeBackend(cfg));
      if (!r.ok && !(await confirmBox(`Couldn’t verify that backend (${r.error}). Add it anyway? It may be blocked by the page’s security policy, or its rules may not be deployed yet.`, { okText: 'Add anyway' }))) return;
      W.backends.push(cfg); paint(); drawForm(); toast('Added', 'ok');
    } }, '＋ Add storage');

    const speed = h('span', { class: 'hint' });
    const levels = h('div', { class: 'kdf-levels' }, KDF_LEVELS.map((k) => h('label', { class: 'kdf-opt' }, h('input', { type: 'radio', name: 'kdf', checked: W.kdfN === k.n, onchange: () => { W.kdfN = k.n; speed.textContent = ''; } }), h('div', null, h('b', null, k.name), h('small', null, `${k.mem} · ${k.note}`)))));
    const test = h('button', { class: 'btn ghost sm', onclick: async () => {
      speed.textContent = 'measuring…'; const t0 = performance.now();
      await deriveMaster([{ type: 'secret' }], ['bench'], { N: W.kdfN, r: 8, p: 1 }, b64(randomBytes(16)));
      speed.textContent = `${((performance.now() - t0) / 1000).toFixed(1)} s on this device`;
    } }, '⏱ Test speed');

    const help = h('details', { class: 'help' }, h('summary', null, 'How do I set up Firebase? (5 minutes)'), h('ol', null,
      h('li', null, 'Open console.firebase.google.com → Add project (turn Analytics off).'),
      h('li', null, 'Build → Realtime Database → Create database. Then open the ', h('b', null, 'Rules'), ' tab and paste the rules below → Publish.'),
      h('li', null, 'Copy the database URL shown at the top (ends in firebaseio.com or firebasedatabase.app) and add it above.'),
      h('li', null, 'Optional second copy: create a different Firebase project (or use Firestore / the Cloudflare Worker) so every save lands in two independent places.')),
      h('div', { class: 'rule-btns' }, h('button', { class: 'btn ghost sm', onclick: () => copyRules('firebase/database.rules.json') }, '📋 Copy Realtime DB rules'), h('button', { class: 'btn ghost sm', onclick: () => copyRules('firebase/firestore.rules') }, '📋 Copy Firestore rules')),
      h('p', { class: 'hint' }, 'You do not need a service-account key for any of this. The page talks to the database through locked-down public rules, and all data is ciphertext.'));

    const content = h('div', null,
      h('h3', { class: 'sec' }, 'Where the encrypted copies go'),
      h('p', { class: 'hint' }, '“This device” is always included. Every save is written to every storage you add, so each holds an identical backup.'), list,
      h('div', { class: 'be-add' }, form, add), help,
      h('h3', { class: 'sec' }, 'Key-stretching strength'), levels, h('div', { class: 'speed' }, test, speed),
      h('p', { class: 'hint' }, 'Higher is harder for an attacker and slower for you at every unlock (the same on every device). Balanced is a good start.'));
    frame('Connect storage', 'Optional but strongly recommended: without it, clearing this browser would lose your vault.', content, {
      back: () => go(2), next: async () => {
        if (!W.backends.length && !(await confirmBox('With no online storage, your vault lives only in this browser. If you clear site data or lose the phone, it’s gone. Continue?', { okText: 'Continue with this device only', danger: true, title: 'No backup storage' }))) return;
        go(4);
      },
    });
  }

  async function copyRules(path) {
    try { const r = await fetch(path, { cache: 'no-store' }); if (!r.ok) throw new Error('HTTP ' + r.status); await copyText(await r.text(), 0, 'Rules copied'); } catch (e) { toast('Could not load ' + path + ' (' + e.message + '). It is in the firebase/ folder of the project.', 'bad', 5000); }
  }

  // ---------- 4: create ----------
  function step4() {
    const level = KDF_LEVELS.find((k) => k.n === W.kdfN) || KDF_LEVELS[1];
    const msg = h('p', { class: 'gate-msg' });
    const bar = h('div', { class: 'kdf-bar' }, h('i'));
    const content = h('div', null,
      h('div', { class: 'summary' },
        h('div', null, h('small', null, 'Vault'), h('b', null, W.name || 'My Vault')),
        h('div', null, h('small', null, 'Layers'), h('b', null, W.layers.map((l) => TYPE_ICON[l.type]).join(' '))),
        h('div', null, h('small', null, 'Strength'), h('b', null, `≈ ${Math.min(128, Math.round(W._bits || 0))} bits`)),
        h('div', null, h('small', null, 'Storage'), h('b', null, `${W.backends.length + 1} copies`)),
        h('div', null, h('small', null, 'Key stretching'), h('b', null, `${level.name} (${level.mem})`))),
      msg, bar);
    frame('Ready to create', 'Creating derives your key, encrypts an empty vault and writes it to every storage.', content, { back: () => go(3), next: create, nextText: '🔐 Create vault' });

    async function create(ev) {
      const btn = ev.currentTarget; btn.disabled = true;
      msg.textContent = 'Deriving your key… (a few seconds)'; bar.classList.add('on');
      const profile = {
        v: 1, name: W.name.trim() || 'My Vault', salt: b64(randomBytes(16)), kdf: { N: W.kdfN, r: 8, p: 1 }, stealth: W.stealth, created: Date.now(),
        layers: W.layers.map((l) => ({ type: l.type, label: W.stealth ? '' : l.label.trim(), ...(l.type === 'choice' ? { options: l.options } : {}) })),
        backends: W.backends.map((b) => ({ ...b })),
      };
      const vault = newVault(profile.name);
      if (W.stealth) vault.settings.layerLabels = W.layers.map((l) => l.label);
      let r;
      try { r = await createVault(profile, W.answers, vault, (x) => bar.style.setProperty('--p', String(x))); } catch (e) { r = { status: 'error', error: e.message }; }
      bar.classList.remove('on');
      if (r.status === 'created') { saveProfile(profile); W.answers = []; return done(profile, r); }
      btn.disabled = false;
      msg.className = 'gate-msg bad';
      msg.textContent = r.status === 'exists' ? 'A vault already exists for these answers. Cancel and unlock it instead.' : 'Failed: ' + (r.error || r.status);
    }
  }

  function done(profile, r) {
    const text = profileJson(profile);
    const fp = h('code', null, '…');
    browserFingerprint().then((f) => { fp.textContent = f.short; }).catch(() => { fp.textContent = 'unavailable'; });
    const failed = (r.failed || []).map((f) => f.name);
    const ta = h('textarea', { class: 'input mono', rows: 6, readOnly: true, value: text, spellcheck: false });
    mount(card, h('div', { class: 'success-head' }, h('div', { class: 'big-ok' }, '✓'), h('h2', null, 'Your vault is live')),
      failed.length ? h('div', { class: 'callout warn' }, `Couldn’t reach: ${failed.join(', ')}. The vault is safe on this device and will keep retrying.`) : h('div', { class: 'callout ok' }, `Saved to ${profile.backends.length + 1} places.`),
      h('h3', { class: 'sec' }, '1 · Save your profile as a secret'),
      h('p', { class: 'hint' }, 'Your profile is the shape of your lock (salt, layer types, database URLs). Store it as a secret named ', h('code', null, 'VAULT_PROFILE'), ' so it never lives in the repository, and the deploy workflow injects it into your site. That makes every other device go straight to unlock, and keeps the repo a clean template.'),
      ta,
      h('div', { class: 'row-actions wrap' }, h('button', { class: 'btn secondary', onclick: () => copyText(text, 0, 'Profile copied') }, '📋 Copy profile'), h('button', { class: 'btn secondary', onclick: () => download('profile.json', text) }, '⬇ profile.json')),
      h('ol', { class: 'hint steps' },
        h('li', null, 'GitHub repo → Settings → Secrets and variables → Actions → ', h('b', null, 'New repository secret'), ' → name ', h('code', null, 'VAULT_PROFILE'), ', paste, save.'),
        h('li', null, 'Actions tab → “Deploy vault” → Run workflow. (Cloudflare Pages: add ', h('code', null, 'VAULT_PROFILE'), ' under Settings → Variables and secrets, then redeploy.)')),
      h('details', { class: 'help' }, h('summary', null, 'Not using GitHub Actions?'), h('p', { class: 'hint' }, 'Download a ready-made js/config.js and replace the one in your project instead:'),
        h('button', { class: 'btn ghost sm', onclick: () => download('config.js', configFileText(profile), 'text/javascript') }, '⬇ Download config.js')),
      h('h3', { class: 'sec' }, '2 · Emergency kit'),
      h('p', { class: 'hint' }, 'A sealed (encrypted) backup file. Useless without your answers, so it’s safe to keep in cloud drive or email. Restore it from the unlock screen → More.'),
      h('button', { class: 'btn secondary', onclick: () => download(`vault-${profile.name.replace(/\W+/g, '-').toLowerCase()}.sealed.json`, JSON.stringify(S.store.exportRecord(), null, 1)) }, '⬇ Download sealed backup'),
      h('h3', { class: 'sec' }, '3 · Note your code fingerprint'), h('p', { class: 'hint' }, 'Write down: ', fp, '. The deploy workflow prints the same value in its summary. If the unlock screen ever shows a different one without you redeploying, the code was tampered with.'),
      h('button', { class: 'btn primary block', onclick: onDone }, 'Open my vault →'));
  }
}
