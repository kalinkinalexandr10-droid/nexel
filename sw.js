/* Сначала сеть, при её отсутствии кэш: обновления сайта видны сразу, без интернета он тоже открывается. */
const CACHE = 'nexel-v4';
const FILES = ['./', 'style.css', 'engine.js', 'app.js', 'layers.js', 'tools.js', 'project.js', 'panels.js', 'main.js', 'icon.svg', 'manifest.webmanifest'];

self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const { request } = e;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin || new URL(request.url).pathname.startsWith('/api/')) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(request);
      if (res.ok) e.waitUntil(cache.put(request, res.clone()));
      return res;
    } catch {
      return (await cache.match(request, { ignoreSearch: true })) || (await cache.match('./')) || Response.error();
    }
  })());
});
