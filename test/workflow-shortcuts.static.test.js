'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');

test('Notification Centre provides segmented filter tabs and safe empty-state handling', () => {
  assert.match(appJs, /let activeNotificationFilter = 'all'/);
  assert.match(appJs, /\['all', 'All', allNotifications\.length\]/);
  assert.match(appJs, /\['unread', 'Unread', unreadNotifications\.length\]/);
  assert.match(appJs, /\['reminders', 'Reminders & Escalations', reminderNotifications\.length\]/);
  assert.match(appJs, /\['mentions', 'Mentions', mentionNotifications\.length\]/);
  assert.match(appJs, /data-notification-filter="\$\{id\}"/);
  assert.match(appJs, /id="notifications-mark-all" \$\{unreadNotifications\.length === 0 \? 'disabled' : ''\}/);
  assert.match(appJs, /openNotificationCenter\(activeNotificationFilter\)/);
});

test('Jobs & Tasks includes cross-job QC & Doubt queue triage modal', () => {
  assert.match(appJs, /function getActiveJobBlockers\(\)/);
  assert.match(appJs, /function openBlockerQueueModal\(filter = activeBlockerFilter\)/);
  assert.match(appJs, /id="open-qc-doubt-queue"/);
  assert.match(appJs, /data-blocker-filter="\$\{id\}"/);
  assert.match(appJs, /data-blocker-open-task="\$\{esc\(task\.id\)\}"/);
  assert.match(appJs, /document\.getElementById\('open-qc-doubt-queue'\)\?\.addEventListener\('click', \(\) => openBlockerQueueModal\(\)\)/);
});

test('Job detail supports My Tasks focus toggle, category collapse/expand, and quick @mention picker', () => {
  assert.match(appJs, /collapsedTaskCategories:\s*\{\}/);
  assert.match(appJs, /id="toggle-my-tasks-only"/);
  assert.match(appJs, /id="toggle-all-task-categories"/);
  assert.match(appJs, /data-toggle-task-category="\$\{esc\(cat\)\}"/);
  assert.match(appJs, /data-task-category-body="\$\{esc\(cat\)\}"/);
  assert.match(appJs, /id="mention-picker-list"/);
  assert.match(appJs, /data-insert-mention="\$\{esc\(emp\.name\)\}"/);
  assert.match(appJs, /id="mention-picker-filter"/);
});

test('Shifts & Overtime shows role-aware live Shift Presence panel with tabular-nums', () => {
  assert.match(appJs, /function formatShiftElapsed\(startIso\)/);
  assert.match(appJs, /function renderShiftPresencePanel\(u, canViewAll\)/);
  assert.match(appJs, /Clocked In Now/);
  assert.match(appJs, /tabular-nums/);
  assert.match(appJs, /id="attendance-quick-punch"/);
  assert.match(appJs, /\$\{renderShiftPresencePanel\(u, canViewAll\)\}/);
  assert.match(indexHtml, /\/app\.js\?v=2\.4\.6\.(28|29|30|31|32|33|34|35|36|37|38|39|40|41|42|43|44|45|46|47|48|49|50|51)/);
});
