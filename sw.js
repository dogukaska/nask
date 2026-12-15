// Cache only public Nask assets, never account responses or private data.
const CACHE = 'nask-shell-v34';
const ASSETS = [
  "./",
  "./media.html",
  "./annual-insights.js?v=2",
  "./performance.js?v=1",
  "./header-search.js?v=2",
  "./rating.js?v=1",
  "./media.css?v=10",
  "./media.js?v=13",
  "./media-model.js?v=5",
  "./media-insights.js?v=3",
  "./media-insights-model.js?v=2",
  "./story-card.js?v=2",
  "./account-cache.js?v=20261236",
  "./account.js?v=20261211",
  "./app.js?v=20261237",
  "./book-details.js?v=20261211",
  "./insights.js?v=20261237",
  "./catalog.js?v=20261217",
  "./device-cover.js?v=20261211",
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
  "./inventory-model.js?v=20261217",
  "./inventory.css?v=24",
  "./inventory.js?v=20261226",
  "./library-storage.js?v=20261212",
  "./library-tools.js?v=20261219",
  "./quote-tools.js?v=20261220",
  "./workspace-tools.js?v=20261222",
  "./manifest.webmanifest?v=4",
  "./model.js?v=20261237",
  "./owned-csv.js?v=20261223",
  "./reading-csv.js?v=20261224",
  "./scanner.js?v=20261211",
  "./shelf.css",
  "./shelf.js?v=20261211",
  "./style.css?v=20261235",
  "./sync.js?v=20261236",
  "./user-menu.js?v=20261211",
  "./vendor/ean13.js?v=20261211"
];
// Public shared scripts only; never cache authentication or other API responses.
const SHARED = ['/hesap/session.js?v=1', '/hesap/config.js?v=1',
  '/hesap/cloud.js?v=3', '/hesap/vendor/supabase.js?v=2.120.0', '/hesap/portrait.js?v=1',
  '/footer-links.css?v=1'];
const sharedUrls = new Set(SHARED.map(path => new URL(path, self.registration.scope).href));
async function cacheShared(cache, request) {
  const response = await fetch(request);
  if (response.ok && /javascript|ecmascript|text\/css/i.test(response.headers.get('content-type') || '')) {
    await cache.put(request, response.clone());
  }
  return response;
}
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(async cache => {
    await cache.addAll(ASSETS);
    await Promise.allSettled(SHARED.map(path => cacheShared(cache, path)));
  }));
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
        return response.ok ? response : (await cache.match(new URL(request.url).pathname.endsWith('/media.html') ? './media.html' : './index.html')) || response;
      } catch { return cache.match(new URL(request.url).pathname.endsWith('/media.html') ? './media.html' : './index.html'); }
    }));
  } else if (sharedUrls.has(request.url)) {
    event.respondWith(caches.open(CACHE).then(async cache => {
      try { return await cacheShared(cache, request); }
      catch { return (await cache.match(request)) || Response.error(); }
    }));
  } else if (allowed.has(request.url)) {
    event.respondWith(caches.open(CACHE).then(async cache => {
      const cached = await cache.match(request);
      return cached || fetch(request);
    }));
  }
});
