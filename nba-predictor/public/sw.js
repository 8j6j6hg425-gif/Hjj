// Offline shell: cache the app files; /api/state is network-first with the last copy as fallback.
const CACHE = 'gtbot-v2';
const SHELL = ['/', '/css/app.css', '/js/app.js', '/js/fmt.js', '/js/svg.js', '/js/views/today.js', '/js/views/pick.js', '/js/views/charts.js', '/js/views/teams.js', '/js/views/season.js', '/js/views/method.js', '/js/views/watch.js', '/js/views/game.js', '/js/prefs.js', '/manifest.webmanifest', '/icons/icon-192.png'];

self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/live')) return;
  if (url.pathname === '/api/state') {
    e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); if (r.ok) caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request)));
    return;
  }
  e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); if (r.ok) caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request).then((m) => m || caches.match('/'))));
});
