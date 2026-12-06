const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');

test('task status/path/assignment updates use targeted row refresh instead of full application render', () => {
  assert.match(app, /function refreshAfterTaskMutation\(jobId, taskId\)/);
  assert.match(app, /refreshAfterTaskMutation\(jobId, taskId\)/);
  assert.match(app, /function syncTaskRowUI\(jobId, taskId\)/);
  assert.match(app, /function updateJobListProgress\(job\)/);
  assert.match(app, /function refreshTodoTaskCards\(changes\)/);
  assert.match(app, /previous\.update\('none'\)/);
});

test('Socket.IO applies task-only snapshots without rendering the whole app', () => {
  const socketHandler = app.match(/socket\.on\('state:sync',[\s\S]*?\n      \}\);/);
  assert.ok(socketHandler);
  assert.match(socketHandler[0], /collectTaskOnlyChanges/);
  assert.match(socketHandler[0], /syncTaskRowUI/);
  assert.doesNotMatch(socketHandler[0].slice(socketHandler[0].indexOf('if (taskChanges)'), socketHandler[0].indexOf("socket.on('connect_error'")), /render\(\);/);
});

test('task-only comparison protects non-task state and append-only activity history', () => {
  assert.match(app, /stableViewCompare/);
  assert.match(app, /oldLogs\.some\(\(log, index\) => stable\(log\) !== stable\(newLogs\[index\]\)\)/);
  assert.match(app, /attendanceLogs \|\| \[\]/);
});

test('authenticated refresh restores the last employee-specific page and permitted view preferences', () => {
  assert.match(app, /VIEW_STATE_STORAGE_PREFIX = 'fiberops-view-state:v1:'/);
  assert.match(app, /function persistViewState\(\)/);
  assert.match(app, /function restoreViewState\(\)/);
  assert.match(app, /setAuthenticated\(session, \{ restoreView: true \}\)/);
  assert.match(app, /pendingViewScrollRestore/);
  assert.match(app, /localStorage\.setItem\(viewStateStorageKey\(currentSessionUser\.id\)/);
});

test('view state stores navigation and filters only, not job/user business records or credentials', () => {
  const block = app.match(/function persistViewState\(\) \{([\s\S]*?)\n    \}/);
  assert.ok(block);
  assert.match(block[1], /activeTab/);
  assert.match(block[1], /selectedJobId/);
  assert.doesNotMatch(block[1], /password|activityLogs|attendanceLogs|jobs:\s*state\.jobs|users:\s*state\.users/);
});

test('task-only updates refresh Monitoring KPIs and existing charts without rebuilding the dashboard', () => {
  assert.match(app, /function updateDashboardKpis\(\)/);
  assert.match(app, /data-monitor-completion-value/);
  assert.match(app, /data-monitor-doubts-value/);
  assert.match(app, /updateDashboardKpis\(\);\s*initDashboardCharts\(\{ animate: false \}\)/);
});

test('refresh preserves the stored scroll position and persists it on pagehide', () => {
  assert.match(app, /scrollY: pendingViewScrollRestore !== null\s*\? pendingViewScrollRestore/);
  assert.match(app, /window\.addEventListener\('pagehide', persistViewState\)/);
});
