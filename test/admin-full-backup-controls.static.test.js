const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');

test('Admin panel retains full workspace backup and restore controls', () => {
  for (const id of ['admin-download-backup','admin-download-safety-backup','admin-restore-trigger','admin-restore-file']) assert.match(app, new RegExp(`id=\"${id}\"`));
  assert.match(app, /admin-restore-trigger[\s\S]*?restoreInput\.click\(\)/);
  assert.match(app, /fetch\('\/api\/admin\/backup'/);
  assert.match(app, /fetch\('\/api\/admin\/safety-backup\/latest'/);
});

test('Full workspace backup and restore remain server-side Admin-only', () => {
  assert.match(server, /app\.get\('\/api\/admin\/backup', requireAuth, requireRole\('Admin'\)/);
  assert.match(server, /app\.post\('\/api\/admin\/restore', requireAuth, requireRole\('Admin'\)/);
});

test('Admin data management has dedicated light and dark theme styling', () => {
  assert.match(html, /#app \.fiber-admin-data-panel\s*\{[\s\S]*?background:\s*#ffffff/);
  assert.match(html, /html\[data-theme=\"dark\"\] #app \.fiber-admin-data-panel/);
  assert.match(html, /fiber-full-backup-toolbar/);
  assert.match(html, /fiber-admin-typed-card/);
});
