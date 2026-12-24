// Keeps the app itself available offline. It never stores your figures.
const CACHE = 'evenday-4', SDK = 'evenday-sdk', SDK_URL = 'https://www.gstatic.com/firebasejs/';
const FILES = ['./', 'index.html', 'styles.css', 'config.js', 'core.js', 'csv.js', 'pdfread.js', 'sync.js', 'cloud.js', 'app.js', 'icon.svg', 'icon-192.png', 'manifest.webmanifest'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('evenday-') && x !== CACHE && x !== SDK).map(x => caches.delete(x)))).then(() => self.clients.claim())));
const keep = (name, req, res) => { if (res.ok) { const copy = res.clone(); caches.open(name).then(c => c.put(req, copy)); } return res; };
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  // Firebase files carry their version in the address, so a saved copy never goes stale.
  if (e.request.url.startsWith(SDK_URL)) return e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request).then(r => keep(SDK, e.request, r))));
  if (new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => keep(CACHE, e.request, r)).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
