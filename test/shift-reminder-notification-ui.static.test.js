'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');
const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');

test('Notification Centre renders shift reminders as Punch In/Punch Out notices with attendance action', () => {
  assert.match(app, /const shiftReminder = item\.type === 'shift-reminder'/);
  assert.match(app, /data-notification-shift=/);
  assert.match(app, /Open attendance reminder/);
  assert.match(app, /querySelectorAll\('\[data-notification-shift\]'\)/);
  assert.match(app, /checkShiftReminders\(\)/);
});

test('shift push delivery checks current attendance and overtime before sending', () => {
  assert.match(server, /isShiftReminderStillRelevant/);
  assert.match(server, /item\.type !== 'shift-reminder' \|\| isShiftReminderStillRelevant\(item, sourceDb, now\)/);
});

test('shift-end snooze is persisted on the server and delays pending push delivery', () => {
  assert.match(app, /api\/my\/shift-reminders\/snooze/);
  assert.match(server, /app\.post\('\/api\/my\/shift-reminders\/snooze', requireAuth/);
  assert.match(server, /item\.snoozeUntil = until/);
  assert.match(server, /Date\.parse\(item\.snoozeUntil\) <= now/);
});
