importScripts('version.js');
const CACHE = 'strelice-' + self.APP_VERSION;
const ASSETS = [
  './', 'index.html', 'version.js', 'manifest.webmanifest', 'css/style.css',
  'js/main.js', 'js/audio.js', 'js/core/topology.js', 'js/core/generator.js', 'js/core/engine.js',
  'js/renderers/common.js', 'js/renderers/render2d.js', 'js/renderers/render3d.js', 'js/renderers/renderSphere.js', 'js/renderers/renderTwin.js',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' })))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('message', (e) => { if (e.data === 'SKIP_WAITING') self.skipWaiting(); });

// Cache first: the game works offline. Updates arrive through a new sw / version.js.
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const hit = await caches.match(req, { ignoreSearch: true });
    if (hit) return hit;
    const res = await fetch(req);
    if (res.ok) (await caches.open(CACHE)).put(req, res.clone());
    return res;
  })());
});
