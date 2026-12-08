// App shell: cache-first. Catalogue: network-first with cached fallback.
// Posters: cache-first (they're already edge-cached and immutable).
const SHELL = 'shell-v2';
const POSTERS = 'posters-v1';
const DATA = 'data-v1';
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(['/', '/manifest.webmanifest', '/icon.svg'])));
  self.skipWaiting();
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => ![SHELL, POSTERS, DATA].includes(k)).map((k) => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Video needs byte-range requests; let the browser fetch it directly.
  if (url.pathname.endsWith('.mp4')) return;
  if (url.pathname.startsWith('/api/thumb/')) {
    e.respondWith(
      caches.open(POSTERS).then(async (c) => {
        const hit = await c.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) c.put(req, res.clone());
        return res;
      }),
    );
    return;
  }
  if (url.pathname.startsWith('/api/')) {
    if (url.pathname === '/api/catalog' || url.pathname === '/api/config') {
      e.respondWith(
        fetch(req)
          .then((res) => {
            if (res.ok) caches.open(DATA).then((c) => c.put(req, res.clone()));
            return res;
          })
          .catch(() => caches.match(req)),
      );
    }
    return;
  }
  if (url.origin === location.origin) {
    if (req.mode === 'navigate') {
      e.respondWith(fetch(req).then((res) => { caches.open(SHELL).then((c) => c.put('/', res.clone())); return res; }).catch(() => caches.match('/')));
      return;
    }
    e.respondWith(
      caches.match(req).then(
        (hit) => hit || fetch(req).then((res) => { if (res.ok && url.pathname.startsWith('/assets/')) caches.open(SHELL).then((c) => c.put(req, res.clone())); return res; }),
      ),
    );
  }
});
