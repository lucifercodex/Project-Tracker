'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');
const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const backup = fs.readFileSync(path.join(root, 'backup-validation.js'), 'utf8');

test('Job creation and edit forms expose independent job priority controls', () => {
  assert.match(app, /name=\"priority\" required/);
  assert.match(app, /Job Priority/);
  assert.match(app, /priority: String\(fd\.get\('priority'\) \|\| 'Normal'\)/);
  assert.match(app, /job\.priority = nextPriority/);
});

test('Job details supports a manager-only priority selector and audited update', () => {
  assert.match(app, /id=\"job-priority-select\"/);
  assert.match(app, /updateJobPriority\(e\.target\.dataset\.jobId, e\.target\.value\)/);
  assert.match(app, /logActivity\('Job Priority Updated'/);
});

test('Job priority filter now filters job-level priority, not task priority', () => {
  assert.match(app, /state\.jobPriorityFilter === 'All' \|\| \(j\.priority \|\| 'Normal'\) === state\.jobPriorityFilter/);
  assert.match(app, /JOB_PRIORITIES = \['Critical', 'High', 'Medium', 'Low', 'Normal'\]/);
  assert.match(app, /All Job Priorities/);
  assert.match(app, /jobPriorityBadgeClass\(j\.priority\)/);
});

test('Server validates job priority values and requires manager authorization plus audit', () => {
  assert.match(server, /const JOB_PRIORITIES = new Set\(\['Normal', 'Low', 'Medium', 'High', 'Critical'\]\)/);
  assert.match(server, /'priority'.*'createdBy'/);
  assert.match(server, /Only Admin or Moderator can change job priority/);
  assert.match(server, /Job Priority Updated/);
});

test('Legacy jobs and older backups remain compatible with Normal default priority', () => {
  assert.match(server, /job && job\.priority === undefined\) job\.priority = 'Normal'/);
  assert.match(backup, /job\.priority === undefined \? 'Normal' : job\.priority/);
});
