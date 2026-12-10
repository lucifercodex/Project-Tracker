'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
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
} = require('../push-notifications');

const subscription = (suffix = 'one') => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/${suffix}`, 
  keys: { p256dh: 'A'.repeat(65), auth: 'b'.repeat(22) }
});
const sessionHash = 'a'.repeat(64);
const sessionHash2 = 'b'.repeat(64);

function dbSeed() {
  return {
    users: [{ id: 'user-1', enabled: true }, { id: 'user-2', enabled: true }],
    sessions: [
      { tokenHash: sessionHash, userId: 'user-1', expiresAt: '2027-01-01T00:00:00.000Z' },
      { tokenHash: sessionHash2, userId: 'user-2', expiresAt: '2027-01-01T00:00:00.000Z' }
    ],
    pushSubscriptions: []
  };
}

test('normalizes only HTTPS push endpoints and valid browser encryption keys', () => {
  const normalized = normalizeBrowserSubscription(subscription());
  assert.equal(normalized.endpoint, subscription().endpoint);
  assert.throws(() => normalizeBrowserSubscription({ ...subscription(), endpoint: 'http://fcm.googleapis.com/fcm/send/a' }), /supported browser push service/);
  assert.throws(() => normalizeBrowserSubscription({ ...subscription(), endpoint: 'https://attacker.example/a' }), /supported browser push service/);
  assert.throws(() => normalizeBrowserSubscription({ ...subscription(), endpoint: 'https://127.0.0.1:443/admin' }), /supported browser push service/);
  assert.throws(() => normalizeBrowserSubscription({ endpoint: subscription().endpoint, keys: { p256dh: 'bad', auth: 'bad' } }), /encryption keys/);
});

test('binds a push endpoint to the authenticated account and session without exposing secrets', () => {
  const db = dbSeed();
  const result = upsertPushSubscription(db, {
    userId: 'user-1', sessionTokenHash: sessionHash, subscription: subscription(),
    deviceName: 'Android  Chrome', now: '2026-12-10T10:00:00.000Z'
  });
  assert.equal(db.pushSubscriptions.length, 1);
  assert.equal(result.deviceName, 'Android Chrome');
  assert.equal(result.currentSession, true);
  assert.equal(Object.hasOwn(result, 'endpoint'), false);
  assert.equal(Object.hasOwn(result, 'keys'), false);
  assert.equal(db.pushSubscriptions[0].userId, 'user-1');
  assert.equal(db.pushSubscriptions[0].sessionTokenHash, sessionHash);
});

test('rebind transfers one browser endpoint rather than creating a duplicate subscription', () => {
  const db = dbSeed();
  upsertPushSubscription(db, { userId: 'user-1', sessionTokenHash: sessionHash, subscription: subscription(), now: '2026-12-10T10:00:00.000Z' });
  upsertPushSubscription(db, { userId: 'user-2', sessionTokenHash: sessionHash2, subscription: subscription(), now: '2026-12-10T10:10:00.000Z' });
  assert.equal(db.pushSubscriptions.length, 1);
  assert.equal(db.pushSubscriptions[0].userId, 'user-2');
  assert.equal(db.pushSubscriptions[0].sessionTokenHash, sessionHash2);
});

test('device listing is user-scoped and redacts endpoint and encryption keys', () => {
  const db = dbSeed();
  upsertPushSubscription(db, { userId: 'user-1', sessionTokenHash: sessionHash, subscription: subscription(), now: '2026-12-10T10:00:00.000Z' });
  const devices = listUserPushDevices(db, 'user-1', sessionHash);
  assert.equal(devices.length, 1);
  assert.equal(devices[0].currentSession, true);
  assert.equal(listUserPushDevices(db, 'user-2', sessionHash2).length, 0);
  assert.equal(JSON.stringify(devices).includes('fcm.googleapis.com'), false);
  assert.equal(JSON.stringify(devices).includes('p256dh'), false);
});

test('logout unbinds only the session that logged out', () => {
  const db = dbSeed();
  upsertPushSubscription(db, { userId: 'user-1', sessionTokenHash: sessionHash, subscription: subscription('one') });
  upsertPushSubscription(db, { userId: 'user-2', sessionTokenHash: sessionHash2, subscription: subscription('two') });
  assert.equal(unbindPushSession(db, sessionHash), 1);
  assert.equal(db.pushSubscriptions.length, 1);
  assert.equal(db.pushSubscriptions[0].userId, 'user-2');
});

test('account removal unbinds all of that user’s registered devices only', () => {
  const db = dbSeed();
  upsertPushSubscription(db, { userId: 'user-1', sessionTokenHash: sessionHash, subscription: subscription('one') });
  upsertPushSubscription(db, { userId: 'user-2', sessionTokenHash: sessionHash2, subscription: subscription('two') });
  assert.equal(unbindPushUser(db, 'user-1'), 1);
  assert.deepEqual(db.pushSubscriptions.map(item => item.userId), ['user-2']);
});

test('expired sessions and disabled users are pruned', () => {
  const db = dbSeed();
  upsertPushSubscription(db, { userId: 'user-1', sessionTokenHash: sessionHash, subscription: subscription('one') });
  db.sessions[0].expiresAt = '2020-01-01T00:00:00.000Z';
  db.users[1].enabled = false;
  upsertPushSubscription(db, { userId: 'user-2', sessionTokenHash: sessionHash2, subscription: subscription('two') });
  assert.equal(prunePushSubscriptions(db, Date.parse('2026-12-10T12:00:00.000Z')), 2);
  assert.equal(db.pushSubscriptions.length, 0);
});

test('push eligibility requires active same-user session and binding before the event', () => {
  const db = dbSeed();
  upsertPushSubscription(db, { userId: 'user-1', sessionTokenHash: sessionHash, subscription: subscription(), now: '2026-12-10T10:00:00.000Z' });
  assert.equal(activePushSubscriptionsForNotification(db, 'user-1', '2026-12-10T10:05:00.000Z', Date.parse('2026-12-10T10:06:00.000Z')).length, 1);
  assert.equal(activePushSubscriptionsForNotification(db, 'user-1', '2026-12-10T09:59:00.000Z', Date.parse('2026-12-10T10:06:00.000Z')).length, 0);
  assert.equal(activePushSubscriptionsForNotification(db, 'user-2', '2026-12-10T10:05:00.000Z', Date.parse('2026-12-10T10:06:00.000Z')).length, 0);
  db.sessions[0].expiresAt = '2020-01-01T00:00:00.000Z';
  assert.equal(activePushSubscriptionsForNotification(db, 'user-1', '2026-12-10T10:05:00.000Z', Date.parse('2026-12-10T10:06:00.000Z')).length, 0);
});

test('payload uses a same-origin FiberOps deep link and stable notification id', () => {
  const payload = buildPushPayload({ id: 'ntf-123', title: 'Task assigned', message: 'Review job P-123.' });
  assert.equal(payload.title, 'Task assigned');
  assert.equal(payload.data.url, '/?notificationId=ntf-123');
  assert.equal(payload.data.notificationId, 'ntf-123');
  assert.match(payload.tag, /ntf-123/);
});

test('endpoint hashes are stable and do not expose the original endpoint', () => {
  const hash = endpointHash(subscription().endpoint);
  assert.equal(hash, endpointHash(subscription().endpoint));
  assert.equal(hash.includes('fcm.googleapis.com'), false);
  assert.match(hash, /^[a-f0-9]{64}$/);
});
