'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');
const exporter = fs.readFileSync(path.join(root, 'excel-export.js'), 'utf8');
const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

test('Horizontal dashboard bar charts use exact-point hit testing', () => {
  assert.match(app, /options\.indexAxis === 'y'[\s\S]*?mode: 'nearest', intersect: true, axis: 'xy'/);
  assert.match(app, /index\/x interaction can select a neighboring project/);
});

test('Job Progress chart stores stable job IDs on every dataset', () => {
  const block = app.match(/mount\('dash-job-progress'[\s\S]*?mount\('dash-job-status'/);
  assert.ok(block, 'Job Progress chart block should exist');
  assert.equal((block[0].match(/jobIds: jobs\.map\(job => job\.id\)/g) || []).length, 5);
  assert.match(block[0], /dataset\?\.jobIds\?\.\[active\.index\]/);
  assert.match(block[0], /state\.jobs\.find\(item => item\.id === jobId\)/);
});

test('Job Progress tooltip resolves the hovered project by stable job ID', () => {
  assert.match(app, /const id = item\?\.dataset\?\.jobIds\?\.\[item\.dataIndex\]; const job = state\.jobs\.find\(entry => entry\.id === id\); return job \? job\.projectNumber/);
});

test('Delivery readiness chart uses stable job IDs for tooltip and drill-down', () => {
  const block = app.match(/mount\('dash-delivery-readiness'[\s\S]*?\}\);\s*\} else if \(state\.dashboardMode === 'market'\)/);
  assert.ok(block, 'Delivery readiness chart block should exist');
  assert.match(block[0], /jobIds: jobs\.map\(job => job\.id\)/);
  assert.match(block[0], /const jobId = chart\.data\.datasets\[active\.datasetIndex\]\?\.jobIds\?\.\[active\.index\]/);
  assert.match(block[0], /state\.jobs\.find\(item => item\.id === jobId\)/);
});

test('Job Completed and Job Delivered are distinct statuses in the UI', () => {
  assert.match(app, /'Completed',[\s\S]*?'Delivered'/);
  assert.match(app, /function jobStatusDisplayLabel\(status\)[\s\S]*?return status \|\| 'Not Started'/);
  assert.match(app, /statusBadgeClass[\s\S]*?'Completed':?[^\n]*'Delivered'/);
  assert.match(app, /const jobStatusLabels = JOB_STATUSES\.map\(jobStatusDisplayLabel\)/);
  assert.match(app, /JOB_STATUSES\.map\(st => `<option value=\"\$\{st\}\"[\s\S]*?jobStatusDisplayLabel\(st\)/);
  assert.match(app, /const status = JOB_STATUSES\[active\.index\]; const label = jobStatusDisplayLabel\(status\)/);
});

test('Only explicit Delivered job status contributes to delivery counts and drill-down', () => {
  assert.match(app, /jobs\.filter\(job => job\.status === 'Delivered'\)\.length/);
  assert.match(app, /market\.jobs\.filter\(job => job\.status === 'Delivered'\)\.length/);
  assert.match(app, /state\.jobs\.filter\(job => job\.status === 'Delivered'\)/);
  assert.match(app, /currentDeliveredJobLogs\(state\.activityLogs \|\| \[], state\.jobs \|\| \[]\)/);
  assert.doesNotMatch(app, /job\.status === 'Completed' \? 'Delivered'/);
});

test('Job Completed does not suppress overdue status; only Delivered does', () => {
  assert.ok((app.match(/job\.status !== 'Delivered'/g) || []).length >= 4);
  assert.doesNotMatch(app, /job\.status !== 'Completed' && \/\^\d\{4\}/);
});

test('Excel Job Status export preserves distinct Completed and Delivered values', () => {
  assert.match(exporter, /job\.clliCode, job\.status, job\.receivedDate/);
  assert.doesNotMatch(exporter, /job\.status === 'Completed' \? 'Delivered'/);
});

test('Chart identity and Delivered regression tests run in validation scripts', () => {
  assert.match(packageJson.scripts.check, /job-chart-identity-and-delivered\.static\.test\.js/);
  assert.match(packageJson.scripts['test:unit'], /job-chart-identity-and-delivered\.static\.test\.js/);
});
