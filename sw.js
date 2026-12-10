// Cache only public Nask assets, never account responses or private data.
const CACHE = 'nask-shell-v2';
const ASSETS = [
  "./",
  "./account-cache.js?v=20261210",
  "./account.js?v=20261210",
  "./app.js?v=20261210",
  "./catalog.js?v=20261210",
  "./device-cover.js?v=20261210",
  "./icon.svg?v=4",
  "./icons/apple-touch-icon.png",
  "./icons/apple-touch-icon.png?v=4",
  "./icons/icon-192.png",
  "./icons/icon-192.png?v=4",
  "./icons/icon-512.png",
  "./icons/icon-512.png?v=4",
  "./icons/icon-maskable-512.png",
  "./icons/icon-maskable-512.png?v=4",
  "./index.html",
  "./inventory-model.js?v=20261210",
  "./inventory.css?v=7",
  "./inventory.js?v=20261210",
  "./library-storage.js?v=20261210",
  "./manifest.webmanifest?v=4",
  "./model.js?v=20261210",
  "./owned-csv.js?v=20261210",
  "./reading-csv.js?v=20261210",
  "./scanner.js?v=20261210",
  "./shelf.css",
  "./shelf.js?v=20261210",
  "./style.css?v=20261210",
  "./sync.js?v=20261210",
  "./user-menu.js?v=20261210",
  "./vendor/ean13.js?v=20261210"
];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('nask-shell-') && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
const allowed = new Set(ASSETS.map(path => new URL(path, self.registration.scope).href));
self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  if (request.mode === 'navigate' && request.url.startsWith(self.registration.scope)) {
    event.respondWith(caches.open(CACHE).then(async cache => {
      try {
        const response = await fetch(request);
        return response.ok ? response : (await cache.match('./index.html')) || response;
      } catch { return cache.match('./index.html'); }
    }));
  } else if (allowed.has(request.url)) {
    event.respondWith(caches.open(CACHE).then(async cache => {
      const cached = await cache.match(request);
      return cached || fetch(request);
    }));
  }
});
