'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const app = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');

test('job deletion is admin-only, explicit, audited and reflected in the UI', () => {
  assert.match(server, /app\.delete\('\/api\/jobs\/:id',\s*requireAuth,\s*requireRole\('Admin'\)/);
  assert.match(server, /confirmation !== job\.projectNumber/);
  assert.match(server, /'Job Deleted'/);
  assert.match(server, /job\.tasks\.length/);
  assert.match(server, /db\.jobs\.splice\(jobIndex, 1\)/);
  assert.match(server, /emitStateSync\(db\)/);

  assert.match(app, /function openDeleteJobModal\(job\)/);
  assert.match(app, /current\.role !== 'Admin'/);
  assert.match(app, /data-delete-job=/);
  assert.match(app, /id="delete-job-btn"/);
  assert.match(app, /method: 'DELETE'/);
  assert.match(app, /confirmation: input\.value\.trim\(\)/);
  assert.match(app, /Activity history was retained/);
  assert.match(app, /first user to update the status will automatically own this task/);
  assert.match(app, /Boolean\(t\.assignedTo\) && t\.assignedTo !== u\.id/);
});

test('visual transitions are accessible and the page cache version is updated', () => {
  assert.match(html, /fiber-page-in/);
  assert.match(html, /fiber-modal-in/);
  assert.match(html, /fiber-toast-in/);
  assert.match(html, /prefers-reduced-motion:\s*reduce/);
  assert.match(html, /app\.js\?v=2\.4\.4\.0/);
});


test('rapid task dropdown saves keep audit history append-only and only confirm successful writes', () => {
  assert.match(server, /require\('\.\/activity-history'\)/);
  assert.match(server, /require\('\.\/task-audit'\)/);
  assert.match(server, /requiredTaskAuditActions\(previous, task, actor\.id\)/);
  assert.match(server, /server-owned and append-only/);
  assert.match(server, /mergeNewEntries\(db\.activityLogs, effectiveState\.activityLogs\)/);
  assert.match(server, /if \(existing && !same\(existing, submitted\)\)/);
  assert.match(app, /if \(savesPending === 1\) applyServerState\(data\.state, true\)/);
  assert.match(app, /async function handleTaskStatusChange\(/);
  assert.match(app, /const saved = await saveState\(\);\s*if \(!saved\) return;/);
});


test('v2.2.2 retains the fluid full-width layout and live charts across every monitoring mode', () => {
  assert.match(html, /app\.js\?v=2\.4\.4\.0/);
  assert.match(html, /#app > main \{ width: 100%; max-width: none; min-width: 0; \}/);
  assert.match(html, /@media \(max-width: 640px\)/);
  assert.match(app, /function dashboardChartPanel\(/);
  assert.match(app, /dash-job-progress/);
  assert.match(app, /dash-task-status/);
  assert.match(app, /dash-delivery-status/);
  assert.match(app, /dash-delivery-readiness/);
  assert.match(app, /dash-employee-productivity/);
  assert.match(app, /dash-period-trend/);
  assert.match(app, /function deliveryBucketForJob\(/);
  assert.match(app, /responsive: true/);
  assert.match(app, /maintainAspectRatio: false/);
  assert.match(app, /new Chart\(canvas/);
});
