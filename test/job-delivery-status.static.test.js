'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const backup = fs.readFileSync(path.join(root, 'backup-validation.js'), 'utf8');
const exporter = fs.readFileSync(path.join(root, 'excel-export.js'), 'utf8');
const forecast = fs.readFileSync(path.join(root, 'forecast-planning.js'), 'utf8');
const app = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');

test('Server and backup validator accept Delivered as a distinct job status', () => {
  assert.match(server, /const JOB_STATUSES = new Set\(\[[^;]*'Completed', 'Delivered'\]\);/);
  assert.match(backup, /const JOB_STATUSES = new Set\(\[[^;]*'Completed', 'Delivered'\]\);/);
});

test('New jobs cannot be created directly as Completed or Delivered', () => {
  assert.match(server, /\['Completed', 'Delivered'\]\.includes\(job\.status\)/);
});

test('Delivery date snapshots are recorded only when job status changes to Delivered', () => {
  assert.match(server, /if \(log\.action === 'Job Status Updated'\) \{[\s\S]*?log\.oldStatus !== previousJob\.status \|\| log\.newStatus !== updatedJob\.status/);
  assert.match(server, /if \(log\.newStatus === 'Delivered'\)/);
  assert.doesNotMatch(server, /log\.action === 'Job Status Updated' && log\.newStatus === 'Completed'/);
  assert.match(forecast, /currentDeliveredJobLogs\(logs, currentJobs\)/);
  assert.doesNotMatch(forecast, /log\.newStatus === 'Completed'/);
});

test('Excel export keeps the literal job-level status value', () => {
  assert.match(exporter, /job\.clliCode, job\.status, job\.receivedDate/);
  assert.doesNotMatch(exporter, /job\.status === 'Completed' \? 'Delivered'/);
});

test('All visible status lists include both Completed and Delivered independently', () => {
  assert.match(app, /'Completed',[\s\S]*?'Delivered'/);
  assert.match(app, /function jobStatusDisplayLabel\(status\)[\s\S]*?return status \|\| 'Not Started'/);
  assert.match(app, /statusBadgeClass[\s\S]*?'Completed':?[^\n]*'Delivered'/);
});


test('Job details explain that task completion and job Completed do not constitute delivery', () => {
  assert.match(app, /Delivery is recorded only when Job Status is explicitly set to Delivered/);
  assert.match(app, /Completing every task or setting the job to Completed does not mark it as delivered/);
  assert.match(app, /Only jobs currently marked Delivered appear here/);
  assert.match(app, /currentDeliveredJobLogs\(state\.activityLogs \|\| \[\], state\.jobs \|\| \[\]\)/);
  assert.match(app, /event\.job\?\.status === 'Delivered'/);
});
