'use strict';

const crypto = require('node:crypto');

// Prevent a crafted browser subscription from turning the push worker into an
// arbitrary HTTPS request relay. These are public browser Web Push services.
const ALLOWED_PUSH_HOSTS = new Set([
  'fcm.googleapis.com',
  'updates.push.services.mozilla.com',
  'push.services.mozilla.com',
  'web.push.apple.com'
]);

function isAllowedPushHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/\.$/, '');
  return ALLOWED_PUSH_HOSTS.has(host) || host.endsWith('.notify.windows.com');
}

function ensurePushSubscriptions(db) {
  if (!Array.isArray(db.pushSubscriptions)) db.pushSubscriptions = [];
  return db.pushSubscriptions;
}

function normalizeBrowserSubscription(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('A browser push subscription is required.');
  }
  const endpoint = typeof input.endpoint === 'string' ? input.endpoint.trim() : '';
  let parsed;
  try { parsed = new URL(endpoint); } catch (_) { throw new Error('The push service endpoint is invalid.'); }
  if (parsed.protocol !== 'https:' || endpoint.length > 2048 || parsed.username || parsed.password
      || parsed.port && parsed.port !== '443' || !isAllowedPushHost(parsed.hostname)) {
    throw new Error('The push service endpoint must use a supported browser push service over HTTPS.');
  }
  const keys = input.keys && typeof input.keys === 'object' ? input.keys : {};
  const p256dh = typeof keys.p256dh === 'string' ? keys.p256dh : '';
  const auth = typeof keys.auth === 'string' ? keys.auth : '';
  if (!/^[A-Za-z0-9_-]{40,120}$/.test(p256dh) || !/^[A-Za-z0-9_-]{16,80}$/.test(auth)) {
    throw new Error('The browser push encryption keys are invalid.');
  }
  return { endpoint, keys: { p256dh, auth } };
}

function endpointHash(endpoint) {
  return crypto.createHash('sha256').update(endpoint).digest('hex');
}

function safeDeviceName(value) {
  const name = String(value || 'Browser device').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  return (name || 'Browser device').slice(0, 80);
}

function publicDevice(subscription, currentSessionTokenHash = '') {
  return {
    id: subscription.id,
    deviceName: subscription.deviceName || 'Browser device',
    createdAt: subscription.createdAt,
    boundAt: subscription.boundAt || subscription.createdAt,
    lastSeenAt: subscription.lastSeenAt || subscription.boundAt || subscription.createdAt,
    currentSession: Boolean(currentSessionTokenHash && subscription.sessionTokenHash === currentSessionTokenHash)
  };
}

function upsertPushSubscription(db, options = {}) {
  const subscriptions = ensurePushSubscriptions(db);
  const { userId, sessionTokenHash } = options;
  if (typeof userId !== 'string' || !userId || typeof sessionTokenHash !== 'string' || !/^[a-f0-9]{64}$/i.test(sessionTokenHash)) {
    throw new Error('A valid authenticated session is required to bind this device.');
  }
  const normalized = normalizeBrowserSubscription(options.subscription);
  const hash = endpointHash(normalized.endpoint);
  const now = options.now || new Date().toISOString();
  let record = subscriptions.find(item => item.endpointHash === hash);
  if (!record) {
    record = {
      id: `psh-${crypto.randomUUID()}`,
      endpointHash: hash,
      endpoint: normalized.endpoint,
      keys: normalized.keys,
      createdAt: now
    };
    subscriptions.push(record);
  }
  // An endpoint can belong to only one account and one currently authenticated
  // browser session. Rebinding transfers ownership to the newly signed-in user.
  Object.assign(record, {
    userId,
    sessionTokenHash,
    deviceName: safeDeviceName(options.deviceName),
    endpoint: normalized.endpoint,
    keys: normalized.keys,
    boundAt: now,
    lastSeenAt: now
  });
  return publicDevice(record, sessionTokenHash);
}

function listUserPushDevices(db, userId, currentSessionTokenHash = '') {
  return ensurePushSubscriptions(db)
    .filter(item => item && item.userId === userId)
    .sort((a, b) => String(b.lastSeenAt || b.boundAt || '').localeCompare(String(a.lastSeenAt || a.boundAt || '')))
    .map(item => publicDevice(item, currentSessionTokenHash));
}

function removePushDevice(db, userId, deviceId) {
  const subscriptions = ensurePushSubscriptions(db);
  const before = subscriptions.length;
  db.pushSubscriptions = subscriptions.filter(item => !(item && item.userId === userId && item.id === deviceId));
  return before - db.pushSubscriptions.length;
}

function unbindPushSession(db, sessionTokenHash) {
  if (!sessionTokenHash) return 0;
  const subscriptions = ensurePushSubscriptions(db);
  const before = subscriptions.length;
  db.pushSubscriptions = subscriptions.filter(item => item && item.sessionTokenHash !== sessionTokenHash);
  return before - db.pushSubscriptions.length;
}

function unbindPushUser(db, userId) {
  if (!userId) return 0;
  const subscriptions = ensurePushSubscriptions(db);
  const before = subscriptions.length;
  db.pushSubscriptions = subscriptions.filter(item => item && item.userId !== userId);
  return before - db.pushSubscriptions.length;
}

function prunePushSubscriptions(db, now = Date.now()) {
  const activeSessions = new Set((Array.isArray(db.sessions) ? db.sessions : [])
    .filter(session => Date.parse(session.expiresAt) > now)
    .map(session => session.tokenHash));
  const activeUsers = new Set((Array.isArray(db.users) ? db.users : [])
    .filter(user => user.enabled !== false)
    .map(user => user.id));
  const subscriptions = ensurePushSubscriptions(db);
  const before = subscriptions.length;
  db.pushSubscriptions = subscriptions.filter(item => item && activeUsers.has(item.userId) && activeSessions.has(item.sessionTokenHash));
  return before - db.pushSubscriptions.length;
}

function activePushSubscriptionsForNotification(db, userId, notificationCreatedAt, now = Date.now()) {
  const activeSessions = new Set((Array.isArray(db.sessions) ? db.sessions : [])
    .filter(session => Date.parse(session.expiresAt) > now && session.userId === userId)
    .map(session => session.tokenHash));
  const activeUser = (Array.isArray(db.users) ? db.users : []).some(user => user.id === userId && user.enabled !== false);
  if (!activeUser) return [];
  const createdAt = Date.parse(notificationCreatedAt || '');
  if (!Number.isFinite(createdAt)) return [];
  return ensurePushSubscriptions(db).filter(item => item && item.userId === userId
    && activeSessions.has(item.sessionTokenHash)
    && Date.parse(item.boundAt || item.createdAt) <= createdAt);
}

function buildPushPayload(notification) {
  const id = String(notification && notification.id || '').slice(0, 100);
  const isPriority = Boolean(notification && (notification.severity === 'critical' || notification.priority === 'high'));
  return {
    title: String(notification && notification.title || 'FiberOps notification').slice(0, 100),
    body: String(notification && notification.message || 'Open FiberOps to review this update.').slice(0, 240),
    icon: '/assets/pwa-192.png',
    badge: '/assets/pwa-192.png',
    tag: `fiberops-${id}`,
    renotify: isPriority,
    ...(isPriority ? { requireInteraction: true } : {}),
    data: {
      url: `/?notificationId=${encodeURIComponent(id)}`,
      notificationId: id,
      ...(notification && notification.chatChannelId ? { chatChannelId: String(notification.chatChannelId).slice(0, 120) } : {})
    }
  };
}

module.exports = {
  isAllowedPushHost,
  normalizeBrowserSubscription,
  upsertPushSubscription,
  listUserPushDevices,
  removePushDevice,
  unbindPushSession,
  unbindPushUser,
  prunePushSubscriptions,
  activePushSubscriptionsForNotification,
  buildPushPayload,
  endpointHash
};
