// Wisconsin Outdoors service worker: fast repeat visits and a friendly offline page.
// Never caches account, message, admin or API answers (private or always-fresh data).
const V = 'wo28-v1';
const SHELL = ['/app/app.css?v=28.0.0', '/app/app.js', '/app/icons.js', '/app/ui.js', '/img/logo-white.png', '/img/icon-192.png', '/offline'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL)).catch(() => {})); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== V).map((x) => caches.delete(x)))).then(() => self.clients.claim())); });
self.addEventListener('message', (e) => { if (e.data === 'skip') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return;
  if (/^\/(api|admin|media|__preview)/.test(u.pathname)) return;
  if (r.mode === 'navigate') {
    if (/^\/(account|messages|notifications|guardian|login|join|reset|forgot)/.test(u.pathname)) return;
    e.respondWith(fetch(r).then((res) => { const c = res.clone(); if (res.ok) caches.open(V).then((x) => x.put(r, c)); return res; })
      .catch(() => caches.match(r).then((m) => m || caches.match('/offline'))));
    return;
  }
  if (/^\/app\//.test(u.pathname)) {   // app code: always try the newest first so versions never mix
    e.respondWith(fetch(r).then((res) => { if (res.ok) { const c = res.clone(); caches.open(V).then((x) => x.put(r, c)); } return res; }).catch(() => caches.match(r)));
    return;
  }
  if (/^\/(img|vendor|games)\//.test(u.pathname) || /\.(png|jpg|webmanifest)$/.test(u.pathname)) {
    e.respondWith(caches.match(r).then((m) => { const f = fetch(r).then((res) => { if (res.ok) { const c = res.clone(); caches.open(V).then((x) => x.put(r, c)); } return res; }).catch(() => m); return m || f; }));
  }
});
