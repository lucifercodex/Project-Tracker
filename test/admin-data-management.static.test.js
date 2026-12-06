const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const app = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
const backupValidation = fs.readFileSync(path.join(root, 'backup-validation.js'), 'utf8');

test('backup, restore and typed cleanup endpoints are Admin-only', () => {
  for (const route of ["/api/admin/backup", "'/api/admin/restore'", "'/api/admin/cleanup'"]) {
    assert.ok(server.includes(route), `missing ${route}`);
  }
  assert.match(server, /api\/admin\/backup', requireAuth, requireRole\('Admin'\)/);
  assert.match(server, /api\/admin\/restore', requireAuth, requireRole\('Admin'\)/);
  assert.match(server, /api\/admin\/cleanup', requireAuth, requireRole\('Admin'\)/);
  assert.match(server, /backupData = \{ \.\.\.db, sessions: \[\] \}/);
});

test('restore validates enabled Admin and never restores old sessions', () => {
  assert.match(backupValidation, /at least one enabled Admin account/);
  assert.match(backupValidation, /currently signed-in Admin account/);
  assert.match(server, /restored\.sessions = \[req\.auth\.session\]/);
});

test('typed cleanup keeps project audit history and protects current Admin', () => {
  assert.match(server, /DELETE PROJECT DATA/);
  assert.match(server, /DELETE USER DATA/);
  assert.match(server, /Activity history is intentionally retained/);
  assert.match(server, /db\.users = db\.users\.filter\(user => user\.id === admin\.id\)/);
});

test('all authenticated users receive a profile tab and admin panel contains data tools', () => {
  assert.match(app, /function renderProfileTab\(\)/);
  assert.match(app, /id: 'profile', label: 'My Profile'/);
  assert.match(app, /activeTab: 'profile'/);
  assert.match(app, /admin-download-backup/);
  assert.match(app, /admin-restore-file/);
  assert.match(app, /cleanup-project-data/);
  assert.match(app, /cleanup-user-data/);
});

test('theme stylesheet includes cross-tab status and utility palette overrides', () => {
  assert.match(html, /data-theme="dark".*bg-emerald-50/s);
  assert.match(html, /data-theme="dark".*bg-amber-50/s);
  assert.match(html, /app\.js\?v=1\.3\.6/);
});

test('web-only release excludes Android project and build workflow', () => {
  assert.equal(fs.existsSync(path.join(root, 'android-app')), false);
  assert.equal(fs.existsSync(path.join(root, '.github/workflows/android-apk.yml')), false);
});
