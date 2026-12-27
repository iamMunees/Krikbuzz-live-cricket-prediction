const CACHE_VERSION = 'v2';
const SHELL_CACHE = `livecricket-shell-${CACHE_VERSION}`;
const ASSET_CACHE = `livecricket-assets-${CACHE_VERSION}`;
const API_CACHE = `livecricket-api-${CACHE_VERSION}`;
const ACTIVE_CACHES = new Set([SHELL_CACHE, ASSET_CACHE, API_CACHE]);

const APP_SHELL = [
  '/',
  '/predictions',
  '/leaderboard',
  '/analytics',
  '/chat',
  '/login',
  '/signup',
  '/manifest.webmanifest',
  '/icons/icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
];

function isCacheableScorecardApi(url) {
  const path = url.pathname;
  if (!path.includes('/api/')) return false;
  if (path.includes('/auth/') || path.includes('/admin/')) return false;
  return (
    path.includes('/matches') ||
    path.includes('/leaderboard') ||
    path.includes('/predictions/distribution')
  );
}

function isStaticAsset(url) {
  return (
    url.pathname.startsWith('/_next/static/') ||
    url.pathname.startsWith('/icons/') ||
    /\.(?:js|css|png|jpg|jpeg|svg|webp|woff2|ico)$/i.test(url.pathname)
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(APP_SHELL))
      .catch(() => undefined),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => !ACTIVE_CACHES.has(k)).map((k) => caches.delete(k))),
      ),
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);
  if (url.pathname.startsWith('/ws')) return;

  // Read-only scorecard/leaderboard GET API requests: network-first with Cache Storage fallback offline
  if (isCacheableScorecardApi(url)) {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response && response.ok) {
            const cloned = response.clone();
            caches.open(API_CACHE).then((cache) => cache.put(event.request, cloned)).catch(() => undefined);
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(event.request);
          if (cached) return cached;
          return new Response(
            JSON.stringify({
              success: false,
              offline: true,
              message: 'Offline mode active and no cached response for this endpoint.',
            }),
            {
              status: 503,
              headers: { 'Content-Type': 'application/json' },
            },
          );
        }),
    );
    return;
  }

  // Only handle same-origin pages and assets beyond read-only scorecard APIs
  if (url.origin !== self.location.origin) return;

  // Navigation requests (HTML shell): network-first with cached route or '/' fallback
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response && response.ok) {
            const cloned = response.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put(event.request, cloned)).catch(() => undefined);
          }
          return response;
        })
        .catch(async () => {
          const exact = await caches.match(event.request);
          if (exact) return exact;
          const home = await caches.match('/');
          return home || Response.error();
        }),
    );
    return;
  }

  // Static Next.js bundles & icons: cache-first + background refresh
  if (isStaticAsset(url)) {
    event.respondWith(
      caches.open(ASSET_CACHE).then(async (cache) => {
        const cached = await cache.match(event.request);
        const networkPromise = fetch(event.request)
          .then((response) => {
            if (response && response.ok) {
              cache.put(event.request, response.clone()).catch(() => undefined);
            }
            return response;
          })
          .catch(() => cached);

        return cached || networkPromise;
      }),
    );
    return;
  }

  // Remaining same-origin GETs: network-first with shell fallback
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response && response.ok) {
          const cloned = response.clone();
          caches.open(SHELL_CACHE).then((cache) => cache.put(event.request, cloned)).catch(() => undefined);
        }
        return response;
      })
      .catch(() => caches.match(event.request).then((cached) => cached || caches.match('/'))),
  );
});

// Web Push Notifications for Wickets (also receives simulated DevTools Push payloads)
self.addEventListener('push', (event) => {
  let title = 'WICKET!';
  let body = 'A wicket has fallen in the live match!';
  let url = '/';
  let tag = 'livecricket-wicket';

  if (event.data) {
    try {
      const payload = event.data.json();
      title = payload.title || title;
      body = payload.body || body;
      url = payload.url || url;
      tag = payload.tag || tag;
    } catch {
      const text = event.data.text();
      if (text) body = text;
    }
  }

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag,
      renotify: true,
      vibrate: [150, 60, 150],
      data: { url },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetPath = (event.notification.data && event.notification.data.url) || '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ('focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetPath);
      }
      return undefined;
    }),
  );
});
