'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('PWA manifest, icons and root-scoped service worker are shipped', () => {
  const index = read('public/index.html');
  const manifest = JSON.parse(read('public/site.webmanifest'));
  const sw = read('public/sw.js');
  assert.match(index, /rel=["']manifest["']\s+href=["']\/site\.webmanifest["']/);
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.scope, '/');
  assert.ok(manifest.icons.some(icon => icon.sizes === '192x192'));
  assert.ok(manifest.icons.some(icon => icon.sizes === '512x512' && icon.purpose === 'maskable'));
  for (const icon of ['public/assets/pwa-192.png', 'public/assets/pwa-512.png', 'public/assets/pwa-maskable-512.png']) assert.ok(fs.existsSync(path.join(root, icon)));
  assert.match(sw, /addEventListener\(['"]push['"]/);
  assert.match(sw, /showNotification/);
  assert.match(sw, /addEventListener\(['"]notificationclick['"]/);
  assert.match(sw, /self\.clients\.openWindow/);
});

test('login, header and profile expose the FiberOps install/device centre', () => {
  const app = read('public/app.js');
  assert.match(app, /fiber-login-install-btn/);
  assert.match(app, /fiber-install-center-btn/);
  assert.match(app, /profile-push-manage/);
  assert.match(app, /\/install\/qr\.svg/);
  assert.match(app, /Install & Device Notifications/);
  assert.match(app, /Bind this device & enable notifications/);
});

test('push binding requires PWA installation, notification permission and authenticated session', () => {
  const app = read('public/app.js');
  assert.match(app, /function isPwaInstalled\(/);
  assert.match(app, /if \(!currentSessionUser\) throw new Error/);
  assert.match(app, /if \(!isPwaInstalled\(\)\) throw new Error/);
  assert.match(app, /Notification\.requestPermission\(\)/);
  assert.match(app, /navigator\.serviceWorker/);
  assert.match(app, /registration\.pushManager\.subscribe/);
  assert.match(app, /\/api\/my\/push\/subscribe/);
  assert.match(app, /promptInstallOrRebindOnPhone/);
  assert.match(app, /currentDeviceBound/);
  assert.doesNotMatch(app, /placeholder=["']aurora/);
});

test('login, logout, password change and admin account lifecycle invalidate old device bindings', () => {
  const server = read('server.js');
  assert.match(server, /if \(oldSession\) unbindPushSession\(db, oldSession\.session\.tokenHash\)/);
  assert.match(server, /app\.post\('\/api\/auth\/logout'[\s\S]*?unbindPushSession\(db, req\.auth\.session\.tokenHash\)/);
  assert.match(server, /db\.pushSubscriptions = \(db\.pushSubscriptions \|\| \[\]\)\.filter\(subscription => retainedPushSessions\.has\(subscription\.sessionTokenHash\)\)/);
  assert.match(server, /unbindPushUser\(db, target\.id\)/);
  assert.match(server, /restored\.pushSubscriptions = \[\]/);
  assert.match(server, /backupData = \{ \.\.\.db, sessions: \[\], pushSubscriptions: \[\] \}/);
});

test('server exposes only public VAPID key and authenticated user-scoped device routes', () => {
  const server = read('server.js');
  assert.match(server, /app\.get\('\/api\/push\/config'/);
  assert.match(server, /publicKey: config \? config\.publicKey/);
  assert.doesNotMatch(server.match(/app\.get\('\/api\/push\/config'[\s\S]*?\n\}\);/)?.[0] || '', /privateKey/);
  assert.match(server, /app\.get\('\/api\/my\/push\/devices', requireAuth/);
  assert.match(server, /app\.post\('\/api\/my\/push\/subscribe', requireAuth/);
  assert.match(server, /app\.delete\('\/api\/my\/push\/devices\/:id', requireAuth/);
  assert.match(server, /app\.post\('\/api\/my\/push\/test', requireAuth/);
  assert.match(server, /function publicState\([\s\S]*?notifications:[\s\S]*?pushDelivery/);
});

test('VAPID generator and secret-safe deployment configuration are documented', () => {
  const pkg = JSON.parse(read('package.json'));
  const render = read('render.yaml');
  const readme = read('README.md');
  const checklist = read('DEPLOYMENT_CHECKLIST.md');
  assert.equal(pkg.version, '2.4.5');
  assert.equal(pkg.scripts['generate:vapid'], 'node scripts/generate-vapid-keys.js');
  assert.match(render, /key: VAPID_PRIVATE_KEY\s+sync: false/);
  assert.match(render, /key: VAPID_PUBLIC_KEY\s+sync: false/);
  assert.match(render, /key: PUSH_SCHEDULER_TOKEN\s+generateValue: true/);
  assert.match(readme, /npm run generate:vapid/);
  assert.match(checklist, /Send a test notification/);
});

test('external scheduled sweep is protected by the configured bearer secret', () => {
  const server = read('server.js');
  assert.match(server, /app\.post\('\/api\/internal\/push-sweep', rateLimit/);
  assert.match(server, /PUSH_SCHEDULER_TOKEN/);
  assert.match(server, /crypto\.timingSafeEqual\(expectedHash, suppliedHash\)/);
  assert.match(server, /await runSmartNotificationCycle\(\);\s*await runPushDeliveryCycle\(\);/);
  assert.match(server, /processShiftPushReminders\(db, \{ now, timeZone \}\)/);
});

test('push delivery retries are bounded and expired endpoints are removed', () => {
  const server = read('server.js');
  assert.match(server, /\['assignment', 'mention', 'smart-reminder', 'shift-reminder'\]/);
  assert.match(server, /count >= 3/);
  assert.match(server, /statusCode === 404 \|\| statusCode === 410/);
  assert.match(server, /activePushSubscriptionsForNotification/);
});
