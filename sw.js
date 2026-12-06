// Offline shell. Network-first so you always get the newest code when online (and a code swap is visible in the
// fingerprint); the cache is only a fallback when you're offline. Database calls are never cached.
const CACHE = 'vault-shell-v1';
const SHELL = ['./', 'index.html', 'css/app.css', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png',
  'js/app.js', 'js/config.js', 'js/scrypt.js', 'js/kdf.worker.js', 'js/crypto.js', 'js/gen.js', 'js/types.js', 'js/model.js', 'js/storage.js',
  'js/integrity.js', 'js/themes.js', 'js/ui.js', 'js/state.js', 'js/layers.js', 'js/profile.js', 'js/layersui.js', 'js/gate.js', 'js/wizard.js', 'js/browser.js', 'js/editor.js', 'js/beform.js', 'js/rekey.js', 'js/settings.js'];

self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;           // never touch cross-origin (databases)
  e.respondWith(fetch(req, { cache: 'no-store' }).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
    return res;
  }).catch(() => caches.match(req, { ignoreSearch: true })));
});
