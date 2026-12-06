'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const app = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');

test('typed Project and User data APIs are Admin-only', () => {
  assert.match(server, /api\/admin\/data\/:type\/download', requireAuth, requireRole\('Admin'\)/);
  assert.match(server, /api\/admin\/data\/:type\/restore', requireAuth, requireRole\('Admin'\)/);
  assert.match(server, /validateTypedDataBackup\(req\.body, type\)/);
});

test('Project restore merges append-only history and validates the entire merged workspace', () => {
  assert.match(server, /restored\.activityLogs = mergeNewEntries\(current\.activityLogs \|\| \[\], data\.activityLogs \|\| \[\]\)/);
  assert.match(server, /validateBackupData\(restored, req\.auth\.user\.id\)/);
  assert.match(server, /pre-\$\{type\}-data-restore/);
});

test('User restore never imports sessions and clears orphan task assignments', () => {
  assert.match(server, /restored\.sessions = \[req\.auth\.session\]/);
  assert.match(server, /task\.assignedTo = ''/);
  assert.match(server, /socket\.disconnect\(true\)/);
});

test('Admin panel renders exactly Download, Restore and Clean actions per data type', () => {
  for (const id of ['download-project-data', 'restore-project-data', 'cleanup-project-data', 'download-user-data', 'restore-user-data', 'cleanup-user-data']) {
    assert.ok(app.includes(`id="${id}"`), `missing ${id}`);
  }
  assert.match(app, /restore-project-data-file/);
  assert.match(app, /restore-user-data-file/);
  assert.match(app, /downloadTypedAdminData/);
});
