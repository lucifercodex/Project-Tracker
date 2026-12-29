'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const app = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');

test('backend defines role-guarded force punch-out and overdue logout routes', () => {
  assert.match(server, /app\.post\('\/api\/attendance\/force-punch-out-overdue', requireAuth, requireRole\('Admin', 'Moderator'\)/);
  assert.match(server, /app\.post\('\/api\/attendance\/:id\/force-punch-out', requireAuth, requireRole\('Admin', 'Moderator'\)/);
  assert.match(server, /force-punch-out.*method === 'POST'/);
  assert.match(server, /pathOnly === '\/api\/attendance\/force-punch-out-overdue' && method === 'POST'/);
  assert.match(server, /if \(logoutSessions && req\.auth\.user\.role !== 'Admin'\)/);
  assert.match(server, /if \(logoutSession && req\.auth\.user\.role !== 'Admin'\)/);
  assert.match(server, /if \(logoutSession && record\.userId === actor\.id\)/);
  assert.match(server, /emitEvent: 'auth:force-logout'/);
});

test('frontend Live Shift Presence panel provides over-shift filter, force punch-out/logout, and quick actions', () => {
  assert.match(app, /function getOpenAttendanceMeta\(/);
  assert.match(app, /function getClockedInEntries\(/);
  assert.match(app, /function openForcePunchOutModal\(/);
  assert.match(app, /function openForcePunchOutOverdueModal\(/);
  assert.match(app, /id="force-punchout-overdue-btn"/);
  assert.match(app, /id="presence-more-actions-btn"/);
  assert.match(app, /id="presence-more-actions-menu"/);
  assert.match(app, /data-presence-filter="overdue"/);
  assert.match(app, /data-member-actions-toggle="\$\{esc\(entry\.id\)\}"/);
  assert.match(app, /data-force-punchout="\$\{esc\(entry\.id\)\}"/);
  assert.match(app, /data-force-logout="\$\{esc\(entry\.id\)\}"/);
const indexHtml = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
  assert.match(app, /socket\.on\('auth:force-logout'/);
  assert.match(app, /class="fiber-presence-panel /);
  assert.match(app, /data-member-presence-card="/);
  assert.match(app, /class="fiber-presence-menu /);
  assert.match(app, /classList\.add\('is-menu-open'\)/);
  assert.match(indexHtml, /\.fiber-presence-panel\.is-menu-open/);
  assert.match(indexHtml, /\[data-member-presence-card\]\.is-menu-open/);
  assert.match(indexHtml, /#app \.fiber-presence-menu/);
  assert.equal(/lucide\.createIcons\(\s*\)/.test(app), false, 'All lucide.createIcons calls must remain scoped');
});
