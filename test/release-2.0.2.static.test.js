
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
const backup = fs.readFileSync(path.join(root, 'backup-validation.js'), 'utf8');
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
  assert.match(html, /FiberOps 2\.3\.0 — Horizon premium enterprise visual system/);
  assert.match(html, /prefers-reduced-motion/);
  assert.match(html, /data-theme="dark"/);
  assert.match(html, /@media\s*\(max-width:/);
  assert.match(html, /app\.js\?v=2\.3\.0/);
  assert.equal(pkg.version, '2.3.0');
});


test('2.0.2 task planning, filters and saved views are wired to server validation', () => {
  assert.match(app, /job-list-saved-view/);
  assert.match(app, /save-job-list-view/);
  assert.match(app, /task-saved-view/);
  assert.match(app, /openTaskPlanningModal/);
  assert.match(app, /data-edit-task-plan/);
  assert.match(server, /Task Planning Updated/);
  assert.match(server, /Task dependencies must reference other tasks in the same job/);
  assert.match(server, /contain a cycle/);
  assert.match(server, /Complete prerequisite task\(s\) before completing/);
  assert.match(backup, /circular task dependency/);
});

test('2.0.2 personal notifications are private, persistent, read-aware and backed up', () => {
  assert.match(server, /notifications:\s*viewer\s*\?/);
  assert.match(server, /api\/my\/notifications\/read/);
  assert.match(server, /You were mentioned in a task note/);
  assert.match(server, /Task assigned to you/);
  assert.match(storage, /notifications:\s*\[\]/);
  assert.match(backup, /personal notification record/);
  assert.match(server, /restored\.notifications\s*=\s*mergeNewEntries/);
});

test('2.0.2 Monitoring, delivery risk and attendance reminders include the approved actions', () => {
  assert.match(app, /Performance Comparisons & Custom Reports/);
  assert.match(app, /apply-monitoring-date-range/);
  assert.match(app, /export-selected-monitoring-report/);
  assert.match(app, /This week vs last week/);
  assert.match(app, /This month vs last month/);
  assert.match(app, /Overdue & Delivery Risk/);
  assert.match(app, /Snooze 5 min/);
  assert.match(app, /Extend Shift \(OT\)/);
  assert.match(app, /Punch In/);
  assert.match(app, /Shift Extended for Overtime/);
});

test('2.0.2 Guidelines and usability improvements include search, bookmarks, duplicate warnings and mobile UX', () => {
  assert.match(app, /Search all fields, including Special Requirements/);
  assert.match(app, /Important Guidelines/);
  assert.match(app, /api\/my\/guidelines\/favorite/);
  assert.match(app, /similar Guideline already exists/);
  assert.match(app, /global-search-btn/);
  assert.match(app, /mobile-nav-toggle/);
  assert.doesNotMatch(app, /quick-actions-btn|openQuickActions|data-quick-action/);
  assert.match(app, /closeModal\('confirm'\)/);
  assert.match(html, /fiber-skeleton/);
  assert.match(html, /fiber-empty-state/);
  assert.match(html, /:focus-visible/);
});


test('2.0.2 validates task due dates as real calendar dates and Escape snoozes shift-end reminder', () => {
  assert.match(server, /task\.dueDate !== undefined && task\.dueDate !== '' && !validIsoDateOnly\(task\.dueDate\)/);
  assert.match(server, /function validIsoDateOnly\(value\)/);
  assert.match(app, /activeShiftReminderType === 'punch-out'/);
  assert.match(app, /reminder\.snoozeUntil = Date\.now\(\) \+ 5 \* 60 \* 1000/);
});


test('2.2.2 removes global Quick Actions but keeps contextual custom task creation', () => {
  assert.doesNotMatch(app, /quick-actions-btn|openQuickActions|data-quick-action/);
  assert.match(app, /id=\"add-custom-task-btn\"/);
  assert.match(app, /closest\('#add-custom-task-btn'\)/);
  assert.match(app, /function openCreateTaskModal\(\)/);
  assert.match(app, /Custom task added under/);
  assert.match(server, /Only Admin or Moderator can add tasks to an existing job/);
  assert.match(server, /Adding a task requires a Task Created activity log/);
  assert.match(server, /job\.tasks\.length > 200/);
  assert.match(server, /!Array\.isArray\(job\.tasks\) \|\| job\.tasks\.length > 200/);
  assert.match(server, /newTasks\.size !== job\.tasks\.length/);
  assert.match(backup, /job\.tasks\.length > 200/);
});
