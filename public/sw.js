'use strict';

const CACHE_VERSION = 'fiberops-shell-v2.4.4.0';

self.addEventListener('install', event => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith('fiberops-shell-') && key !== CACHE_VERSION).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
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
