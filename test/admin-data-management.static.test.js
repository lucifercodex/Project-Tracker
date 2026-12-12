const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const app = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
const backupValidation = fs.readFileSync(path.join(root, 'backup-validation.js'), 'utf8');

test('full-workspace compatibility backup and restore APIs remain Admin-only', () => {
  assert.match(server, /api\/admin\/backup', requireAuth, requireRole\('Admin'\)/);
  assert.match(server, /api\/admin\/restore', requireAuth, requireRole\('Admin'\)/);
  assert.match(server, /api\/admin\/cleanup', requireAuth, requireRole\('Admin'\)/);
});

test('typed Project and User backup endpoints are Admin-only', () => {
  assert.match(server, /api\/admin\/data\/:type\/download', requireAuth, requireRole\('Admin'\)/);
  assert.match(server, /api\/admin\/data\/:type\/restore', requireAuth, requireRole\('Admin'\)/);
  assert.match(server, /validateTypedDataBackup\(req\.body, type\)/);
});

test('restore validates enabled Admin and never restores old sessions', () => {
  assert.match(backupValidation, /at least one enabled Admin account/);
  assert.match(backupValidation, /currently signed-in Admin account/);
  assert.match(server, /restored\.sessions = \[req\.auth\.session\]/);
});

test('Project and User cleanup retain their respective safeguards and create pre-cleanup backups', () => {
  assert.match(server, /DELETE PROJECT DATA/);
  assert.match(server, /DELETE USER DATA/);
  assert.match(server, /Activity history is intentionally retained/);
  assert.match(server, /db\.users = db\.users\.filter\(user => user\.id === admin\.id\)/);
  assert.match(server, /createSafetyBackup\(db, `pre-\$\{type\}-cleanup`\)/);
});

test('Admin panel offers exactly three typed actions for Project Data and User Data', () => {
  for (const id of ['download-project-data', 'restore-project-data', 'cleanup-project-data', 'download-user-data', 'restore-user-data', 'cleanup-user-data']) {
    assert.ok(app.includes(`id="${id}"`), `missing ${id}`);
  }
  assert.match(app, /restore-project-data-file/);
  assert.match(app, /restore-user-data-file/);
  assert.match(app, /downloadTypedAdminData/);
  assert.match(app, /bindTypedRestore\('projects'/);
  assert.match(app, /bindTypedRestore\('users'/);
});

test('all authenticated users have Profile while typed backup and cleanup tools are rendered only for Admin', () => {
  assert.match(app, /function renderProfileTab\(\)/);
  assert.match(app, /id: 'profile', label: 'My Profile'/);
  assert.match(app, /activeTab: 'profile'/);
  assert.match(app, /\$\{canManageUsers \? `[\s\S]*Admin Data Management/);
});

test('theme stylesheet covers cross-tab status palette and uses release cache-busting', () => {
  assert.match(html, /data-theme="dark".*bg-emerald-50/s);
  assert.match(html, /data-theme="dark".*bg-amber-50/s);
  assert.match(html, /app\.js\?v=2\.4\.4\.0/);
  assert.match(html, /output-path\.js\?v=2\.4\.4\.0/);
});

test('web-only release excludes Android project and build workflow', () => {
  assert.equal(fs.existsSync(path.join(root, 'android-app')), false);
  assert.equal(fs.existsSync(path.join(root, '.github/workflows/android-apk.yml')), false);
});
