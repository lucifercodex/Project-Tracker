'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const app = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');
const worker = fs.readFileSync(path.join(root, 'smart-notifications.js'), 'utf8');

test('Smart notification engine covers unassigned, approaching, overdue and unresolved query work', () => {
  for (const category of ['unassigned', 'approaching', 'overdue', 'unresolved-query']) assert.ok(worker.includes(`'${category}'`), `missing ${category}`);
  assert.match(worker, /DEFAULT_ESCALATION_MS = 4 \* 60 \* 60 \* 1000/);
  assert.match(worker, /escalationHistory/);
  assert.match(worker, /acknowledgedAt/);
});

test('Server runs a persisted smart notification sweep and restricts acknowledgements to the signed-in recipient', () => {
  assert.match(server, /processSmartNotifications/);
  assert.match(server, /setInterval\(\(\) => \{ runSmartNotificationCycle\(\); \}, 60000\)/);
  assert.match(server, /app\.post\('\/api\/my\/notifications\/ack', requireAuth/);
  assert.match(server, /acknowledgeSmartNotifications\(db, req\.auth\.user\.id, ids, new Date\(\)\.toISOString\(\), req\.auth\.user\.name\)/);
  assert.match(server, /emitStateSync\(db\)/);
});

test('Notification Centre renders acknowledgement actions and escalation history', () => {
  assert.match(app, /data-notification-ack/);
  assert.match(app, /Acknowledgement & escalation history/);
  assert.match(app, /Acknowledged/);
  assert.match(app, /api\/my\/notifications\/ack/);
});
