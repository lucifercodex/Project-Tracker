
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const app = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
const storage = fs.readFileSync(path.join(root, 'storage.js'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

test('Guidelines export is available to signed-in roles while backup, restore and cleanup are Admin-only', () => {
  assert.match(server, /app\.get\('\/api\/guidelines\/export', requireAuth/);
  assert.match(server, /app\.get\('\/api\/admin\/guidelines\/backup', requireAuth, requireRole\('Admin'\)/);
  assert.match(server, /app\.post\('\/api\/admin\/guidelines\/restore', requireAuth, requireRole\('Admin'\)/);
  assert.match(server, /app\.post\('\/api\/admin\/guidelines\/cleanup', requireAuth, requireRole\('Admin'\)/);
  assert.match(server, /pre-guidelines-restore/);
  assert.match(server, /pre-guidelines-cleanup/);
  assert.match(server, /data: \{ guidelines:/);
  assert.match(app, /guidelines-export/);
  assert.match(app, /guidelines-backup/);
  assert.match(app, /guidelines-restore/);
  assert.match(app, /guidelines-clean/);
  assert.match(app, /only Guidelines records/);
});

test('Activity Log cleanup supports Admin-only all and date-cutoff modes with independent protected audit', () => {
  assert.match(server, /app\.post\('\/api\/admin\/activity-logs\/clear', requireAuth, requireRole\('Admin'\)/);
  assert.match(server, /CLEAR ALL ACTIVITY LOGS/);
  assert.match(server, /CLEAR LOGS BEFORE/);
  assert.match(server, /appendAdminAudit\(db, req\.auth\.user/);
  assert.match(server, /pre-activity-log-clear/);
  assert.match(storage, /adminAuditLogs: \[\]/);
  assert.match(app, /admin-clear-all-activity/);
  assert.match(app, /admin-clear-old-activity/);
  assert.match(app, /Protected Admin Audit Trail/);
});

test('Bulk task operations include reassign, status, priority, archive and restore with activity actions', () => {
  for (const action of ['Bulk Reassign', 'Bulk Status Update', 'Bulk Priority Update', 'Bulk Archive', 'Restore Archived Tasks']) assert.ok(app.includes(action), action);
  for (const action of ['Task Priority Updated', 'Task Archived', 'Task Restored']) assert.ok(server.includes(`'${action}'`), action);
  assert.match(app, /data-select-bulk-task/);
  assert.match(app, /bulk-select-visible/);
  assert.match(app, /bulk-open-actions/);
  assert.match(app, /!row\.classList\.contains\('hidden'\)/);
  assert.match(app, /state\.selectedTaskIds = \[\]/);
  assert.match(app, /task\.assignedTo === user\.id && !task\.archivedAt/);
});

test('Modern SaaS visual refresh covers the app shell, modules, themes and responsive motion', () => {
  assert.match(html, /fiber-app-header/);
  assert.match(html, /fiber-app-nav/);
  assert.match(html, /fiber-app-main/);
  assert.match(html, /2\.0\.1 Modern SaaS visual system/);
  assert.match(html, /prefers-reduced-motion/);
  assert.match(html, /data-theme="dark"/);
  assert.match(html, /@media\s*\(max-width:/);
  assert.match(html, /app\.js\?v=2\.0\.1/);
  assert.equal(pkg.version, '2.0.1');
});
