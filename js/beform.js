// "Add a storage backend" form, used in Settings (the wizard has its own copy of the same idea).
import { h, mount, toast, confirmBox } from './ui.js';
import { probeBackend, makeBackend } from './storage.js';

export const okBackendUrl = (u) => /^https:\/\//.test(u) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(u);
export const describeBackend = (b) => (b.kind === 'firestore' ? `Firestore · ${b.projectId}` : `${b.kind === 'rtdb' ? 'Realtime DB' : 'HTTP'} · ${b.url}`);

export function backendForm(onAdd) {
  const kind = h('select', { class: 'input', onchange: draw }, h('option', { value: 'rtdb' }, '🔥 Firebase Realtime Database'), h('option', { value: 'firestore' }, '🔥 Cloud Firestore'), h('option', { value: 'http' }, '☁️ Cloudflare Worker / HTTP'));
  const f1 = h('input', { class: 'input', spellcheck: false, autocapitalize: 'none' }), f2 = h('input', { class: 'input', spellcheck: false, autocapitalize: 'none', placeholder: 'Web API key (AIza…)' }), nm = h('input', { class: 'input', placeholder: 'Name (optional)' });
  const box = h('div', { class: 'be-form' });
  function draw() {
    const k = kind.value; f1.value = f2.value = '';
    f1.placeholder = k === 'firestore' ? 'Project ID' : k === 'rtdb' ? 'https://my-project-default-rtdb.firebaseio.com' : 'https://vault-store.yourname.workers.dev';
    mount(box, kind, f1, k === 'firestore' ? f2 : null, nm);
  }
  draw();
  const add = h('button', { class: 'btn secondary', onclick: async () => {
    const k = kind.value; let cfg;
    if (k === 'firestore') { if (!f1.value.trim() || !f2.value.trim()) return toast('Project ID and API key needed', 'bad'); cfg = { kind: k, name: nm.value.trim() || 'Firestore', projectId: f1.value.trim(), apiKey: f2.value.trim() }; }
    else { const u = f1.value.trim().replace(/\/+$/, ''); if (!okBackendUrl(u)) return toast('URL must start with https://', 'bad'); cfg = { kind: k, name: nm.value.trim() || (k === 'rtdb' ? 'Firebase RTDB' : 'Worker'), url: u }; }
    const r = await probeBackend(makeBackend(cfg));
    if (!r.ok && !(await confirmBox(`Couldn’t verify it (${r.error}). Add anyway?`, { okText: 'Add anyway' }))) return;
    onAdd(cfg); draw();
  } }, '＋ Add storage');
  return h('div', { class: 'be-add' }, box, add);
}
