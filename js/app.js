// Entry point: decides which screen to show and wires locking.
import { $ } from './ui.js';
import { S, subscribe, loadProfile } from './state.js';
import { renderGate } from './gate.js';
import { renderWizard } from './wizard.js';
import { renderApp } from './browser.js';
import { applyTheme, recallLook } from './themes.js';

// Clickjacking: a static host can't send frame-ancestors, so refuse to run inside someone else's frame.
if (window.top !== window.self) {
  document.documentElement.textContent = '';
  try { window.top.location = window.self.location; } catch (_) { /* cross-origin: stay blank */ }
  throw new Error('framed');
}

const root = $('#app');
let dispose = null;

function leave() { if (dispose) { dispose(); dispose = null; } }
function gate() {
  leave();
  renderGate(root, { onUnlocked: showApp, onSetup: wizard });
}
function wizard() {
  leave();
  renderWizard(root, { onDone: showApp, onCancel: gate });
}
function showApp() {
  leave();
  dispose = renderApp(root);
}

applyTheme(recallLook());
S.profile = loadProfile();
subscribe((what) => { if (typeof what === 'string' && what.startsWith('lock:')) gate(); });
gate();

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  navigator.serviceWorker.register('sw.js').catch(() => { /* offline shell is optional */ });
}
