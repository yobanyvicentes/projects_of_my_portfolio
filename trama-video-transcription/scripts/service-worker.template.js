// Generated at build time. Only known static application files enter Cache Storage.
const CACHE_PREFIX = 'trama-shell-';
const CACHE_NAME = CACHE_PREFIX + __TRAMA_BUILD_VERSION__;
const PRECACHE = __TRAMA_PRECACHE__;
const STATIC_PATHS = new Set(PRECACHE);

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(PRECACHE.map(path => new Request(new URL(path, self.location.origin), {
      cache: 'reload', credentials: 'omit', mode: 'same-origin', redirect: 'error',
    })));
  })());
  // The default lifecycle waits for active sessions to close before updating.
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('authorization') ||
      request.headers.has('x-trama-api-key') || request.headers.has('range')) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.search || url.hash) return;

  // Never intercept API, authentication, cloud storage, uploads, downloads,
  // or arbitrary assets. No response is dynamically written to the cache.
  if (request.mode === 'navigate' && (url.pathname === '/' || url.pathname === '/index.html')) {
    event.respondWith(fetch(request).catch(async () => {
      const cache = await caches.open(CACHE_NAME);
      return (await cache.match('/index.html')) || Response.error();
    }));
  } else if (STATIC_PATHS.has(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      return (await cache.match(url.pathname)) || fetch(request);
    })());
  }
});
