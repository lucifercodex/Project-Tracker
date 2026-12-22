'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');

test('backend requireAuth enforces role permissions before password-rotation 428 gate', () => {
  assert.match(server, /function requiredRolesForRequest\(req\)/);
  const roleCheckIdx = server.indexOf('const allowedRoles = requiredRolesForRequest(req);');
  const passwordGateIdx = server.indexOf("auth.user.mustChangePassword && !['/api/auth/password', '/api/auth/logout'].includes(req.path)");
  assert.ok(roleCheckIdx > 0 && passwordGateIdx > roleCheckIdx, '403 role authorization must execute before 428 password rotation enforcement');
});

test('theming & CSS keep Tailwind script order, scoped row animation, degraded sync indicator, and dark opacity overrides', () => {
  const tailwindAt = html.indexOf('https://cdn.tailwindcss.com/3.4.17');
  const configAt = html.indexOf('/tailwind-config.js');
  assert.ok(tailwindAt >= 0 && configAt > tailwindAt, 'tailwind-config.js must stay after cdn.tailwindcss.com');

  assert.match(html, /#app table:not\(\[data-no-row-anim="true"\]\) tbody tr:nth-child\(-n\+6\)/);
  assert.match(html, /#app \.fiber-sync-dot\.is-degraded/);
  assert.match(html, /\[data-theme="dark"\] #app \.bg-blue-50\\\/40/);
  assert.match(html, /\[data-theme="dark"\] #app \.hover\\:bg-blue-50\\\/40:hover/);
  assert.match(html, /\[data-theme="dark"\] #app \.bg-slate-900/);
  assert.match(html, /\[data-theme="dark"\] #app \.from-slate-100/);
});

test('frontend uses memoized lookups, fast deep-equality sync checks, scoped Lucide icons, and windowed activity log', () => {
  assert.match(app, /const AVATAR_PRESET_MAP = new Map\(/);
  assert.match(app, /function getUserById\(userId\)/);
  assert.match(app, /function fastDeepEqual\(a, b\)/);
  assert.match(app, /const DEFAULT_ACTIVITY_LOG_WINDOW = 150;/);
  assert.match(app, /function updateSyncIndicator\(\)/);
  assert.match(app, /function updateShellChrome\(/);
  assert.equal(/lucide\.createIcons\(\s*\)/.test(app), false, 'All lucide.createIcons calls should be scoped to target nodes');

  const syncHandlerStart = app.indexOf("socket.on('state:sync'");
  const syncHandler = app.slice(syncHandlerStart, syncHandlerStart + 2000);
  const taskOnlyIdx = syncHandler.indexOf('collectTaskOnlyChanges(previousState, serverState)');
  const changedSlicesIdx = syncHandler.indexOf('getChangedStateSlices(previousState, serverState)');
  assert.ok(taskOnlyIdx >= 0 && changedSlicesIdx > taskOnlyIdx, 'task-only delta detection must run before full state slice comparison');
});
