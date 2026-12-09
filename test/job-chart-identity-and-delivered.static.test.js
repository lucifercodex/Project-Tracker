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

test('Completed job status is presented as Delivered without changing the persisted value', () => {
  assert.match(app, /function jobStatusDisplayLabel\(status\)[\s\S]*?status === 'Completed' \? 'Delivered'/);
  assert.match(app, /const jobStatusLabels = JOB_STATUSES\.map\(jobStatusDisplayLabel\)/);
  assert.match(app, /JOB_STATUSES\.map\(st => `<option value="\$\{st\}"[\s\S]*?jobStatusDisplayLabel\(st\)/);
  assert.match(app, /const status = JOB_STATUSES\[active\.index\]; const label = jobStatusDisplayLabel\(status\)/);
});

test('Job status display uses Delivered in list, cards, dashboard and filtered market output', () => {
  assert.match(app, /case 'status':[\s\S]*?jobStatusDisplayLabel\(job\.status\)/);
  assert.match(app, /fiber-job-card-status[\s\S]*?jobStatusDisplayLabel\(j\.status\)/);
  assert.match(app, /statusBadgeClass\(job\.status\)\}\">\$\{esc\(jobStatusDisplayLabel\(job\.status\)\)\}/);
  assert.match(app, /job\.status === 'Completed' \? 'Delivered' : 'Active'/);
  assert.match(app, /jobStatusDisplayLabel\(job\.status\), overdue \? 'Overdue'/);
});

test('Excel Job Status export labels legacy Completed records as Delivered', () => {
  assert.match(exporter, /job\.status === 'Completed' \? 'Delivered' : job\.status/);
});

test('Chart identity and Delivered regression tests run in validation scripts', () => {
  assert.match(packageJson.scripts.check, /job-chart-identity-and-delivered\.static\.test\.js/);
  assert.match(packageJson.scripts['test:unit'], /job-chart-identity-and-delivered\.static\.test\.js/);
});
