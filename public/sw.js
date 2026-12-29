'use strict';

const CACHE_VERSION = 'fiberops-shell-v2.4.7.51';
const ASSET_CACHE_NAME = 'fiberops-assets-v2.4.7.51';
const MEDIA_CACHE_NAME = 'fiberops-media-v4';
const IMMUTABLE_MEDIA_URLS = [
  '/assets/fiberops-logo.png',
  '/assets/pwa-192.png',
  '/assets/glass-theme/autumn-bg-v2.webp',
  '/assets/glass-theme/girl-bike.webp',
  '/assets/glass-theme/leaf.webp',
  '/assets/glass-theme/scene-camping.webp',
  '/assets/glass-theme/scene-campfire.webp',
  '/assets/glass-theme/scene-reading.webp',
  '/assets/glass-theme/scene-picnic.webp',
  '/assets/glass-theme/scene-umbrella.webp'
];
const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/site.webmanifest',
  '/tailwind-config.js?v=2.4.7.32',
  '/output-path.js?v=2.4.6.0',
  '/calendar-utils.js?v=2.4.7.33',
  '/attendance-utils.js?v=2.4.7.45',
  '/processing-indicator.js?v=2.4.6.1',
  '/engagement.js?v=2.4.7.33',
  '/projects.js?v=2.4.7.47',
  '/project-summary.js?v=2.4.7.45',
  '/marketplace.js?v=2.4.7.41',
  '/drive.js?v=2.4.7.50',
  '/weather-theme.js?v=2.4.7.32',
  '/app.js?v=2.4.7.51'
];

function isPersistentMediaAsset(url) {
  return (
    url.pathname.startsWith('/assets/glass-theme/') ||
    url.pathname.startsWith('/assets/avatars/') ||
    url.pathname === '/assets/fiberops-logo.png' ||
    url.pathname === '/assets/pwa-192.png'
  );
}

function isCacheableStaticAsset(url) {
  if (url.origin !== self.location.origin) return false;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/socket.io/')) return false;
  return (
    url.pathname.startsWith('/assets/') ||
    url.pathname.startsWith('/vendor/') ||
    /\.(?:js|mjs|css|png|jpg|jpeg|webp|svg|gif|ico|woff2?|json|webmanifest)$/i.test(url.pathname)
  );
}

function isValidAssetResponse(url, res) {
  if (!res || !res.ok || res.type !== 'basic') return false;
  const ct = String(res.headers.get('content-type') || '').toLowerCase();
  if (url.pathname.startsWith('/vendor/') || /\.(?:js|mjs)$/i.test(url.pathname)) {
    return ct.includes('javascript') || ct.includes('ecmascript');
  }
  return true;
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(ASSET_CACHE_NAME);
      await Promise.allSettled(PRECACHE_URLS.map(async u => {
        const res = await fetch(u, { credentials: 'same-origin' });
        const parsed = new URL(u, self.location.origin);
        if (isValidAssetResponse(parsed, res)) await cache.put(u, res);
      }));
      const mediaCache = await caches.open(MEDIA_CACHE_NAME);
      await Promise.allSettled(IMMUTABLE_MEDIA_URLS.map(async u => {
        const existing = await mediaCache.match(u);
        if (existing) return;
        const res = await fetch(u, { credentials: 'same-origin' });
        const parsed = new URL(u, self.location.origin);
        if (isValidAssetResponse(parsed, res)) await mediaCache.put(u, res);
      }));
    } catch (_) {}
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter(key =>
          (key.startsWith('fiberops-shell-') && key !== CACHE_VERSION) ||
          (key.startsWith('fiberops-assets-') && key !== ASSET_CACHE_NAME) ||
          (key.startsWith('fiberops-media-') && key !== MEDIA_CACHE_NAME)
        )
        .map(key => caches.delete(key))
    );
    await self.clients.claim();
  })());
});

// Persistent static asset caching in browser CacheStorage.
// Media assets (forest backdrop, bike sprite, leaves, avatars) use Cache-First in a durable cache so they never re-download across updates.
// API calls remain live network requests so delta sync stays authoritative.
self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (_) { return; }
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/socket.io/') || url.pathname === '/healthz') return;

  if (isPersistentMediaAsset(url)) {
    event.respondWith((async () => {
      const mediaCache = await caches.open(MEDIA_CACHE_NAME);
      const cached = await mediaCache.match(req);
      if (cached && isValidAssetResponse(url, cached)) return cached;
      try {
        const res = await fetch(req);
        if (isValidAssetResponse(url, res)) {
          mediaCache.put(req, res.clone()).catch(() => {});
        }
        return res;
      } catch (_) {
        if (cached) return cached;
        return new Response('', { status: 504 });
      }
    })());
    return;
  }

  if (isCacheableStaticAsset(url)) {
    event.respondWith((async () => {
      const cache = await caches.open(ASSET_CACHE_NAME);
      const cached = await cache.match(req);
      const validCached = cached && isValidAssetResponse(url, cached) ? cached : null;
      if (cached && !validCached) {
        cache.delete(req).catch(() => {});
      }
      const networkFetch = fetch(req).then(res => {
        if (isValidAssetResponse(url, res)) {
          cache.put(req, res.clone()).catch(() => {});
        }
        return res;
      }).catch(() => null);
      if (validCached) {
        event.waitUntil(networkFetch);
        return validCached;
      }
      const fresh = await networkFetch;
      if (fresh) return fresh;
      return new Response('', { status: 504, statusText: 'Offline' });
    })());
    return;
  }

  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(req);
        if (fresh && fresh.ok) {
          const cache = await caches.open(ASSET_CACHE_NAME);
          cache.put('/', fresh.clone()).catch(() => {});
        }
        return fresh;
      } catch (_) {
        const cache = await caches.open(ASSET_CACHE_NAME);
        return (await cache.match('/')) || (await cache.match('/index.html')) || new Response('Offline', { status: 503 });
      }
    })());
  }
});

self.addEventListener('push', event => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; }
  catch (_) { payload = { body: event.data ? event.data.text() : 'Open FiberOps to review this update.' }; }
  const title = String(payload.title || 'FiberOps').slice(0, 100);
  const options = {
    body: String(payload.body || 'You have a new FiberOps update.').slice(0, 240),
    icon: payload.icon || '/assets/pwa-192.png',
    badge: payload.badge || '/assets/pwa-192.png',
    tag: String(payload.tag || `fiberops-${Date.now()}`).slice(0, 120),
    renotify: Boolean(payload.renotify),
    timestamp: Date.now(),
    data: payload.data && typeof payload.data === 'object' ? payload.data : { url: '/' },
    actions: [{ action: 'open', title: 'Open FiberOps' }]
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const requested = event.notification && event.notification.data && event.notification.data.url;
  let target = new URL('/', self.location.origin);
  try {
    const candidate = new URL(requested || '/', self.location.origin);
    if (candidate.origin === self.location.origin) target = candidate;
  } catch (_) {}
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if (client.url.startsWith(self.location.origin) && 'focus' in client) {
        if ('navigate' in client && client.url !== target.href) await client.navigate(target.href);
        return client.focus();
      }
    }
    return self.clients.openWindow(target.href);
  })());
});

self.addEventListener('notificationclose', () => {});
