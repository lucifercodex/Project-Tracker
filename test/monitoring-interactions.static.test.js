'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

test('Open Doubts KPI is a real interactive control bound to the active doubt and query tasks', () => {
  assert.match(app, /id="monitor-open-doubts"/);
  assert.match(app, /openDoubtsButton\.onclick = \(\) => openMonitoringTaskDrilldown\('Open Doubts & Queries'/);
  assert.match(app, /monitoringTaskRefs\(task => \['Have Doubt', 'Need Query Raise'\]\.includes\(task\.status\)\)/);
});

test('Drill-down task action opens the selected job, filters to the selected task and scrolls it into view', () => {
  assert.match(app, /function openMonitoringTask\(jobId, taskId\)/);
  assert.match(app, /state\.selectedJobId = job\.id/);
  assert.match(app, /state\.jobViewMode = 'detail'/);
  assert.match(app, /state\.searchQuery = task\.name/);
  assert.match(app, /data-task-row="\$\{esc\(t\.id\)\}"/);
  assert.match(app, /row\.scrollIntoView\(\{ behavior: 'smooth', block: 'center' \}\)/);
});

test('Interactive chart click handlers are supported and provide pointer feedback', () => {
  assert.match(app, /function monitoringChartClickOptions\(handler\)/);
  assert.match(app, /onClick: \(event, activeElements, chart\)/);
  assert.match(app, /canvas\.style\.cursor = activeElements && activeElements\.length \? 'pointer' : 'default'/);
});

test('Job and task status charts drill into matching records', () => {
  assert.match(app, /const status = JOB_STATUSES\[active\.index\]; const label = jobStatusDisplayLabel\(status\); openMonitoringJobDrilldown\(`Jobs · \$\{label\}`,[\s\S]*?state\.jobs\.filter\(job => job\.status === status\)/);
  assert.match(app, /Tasks · \$\{status\}.*monitoringTaskRefs\(task => task\.status === status\)/);
  assert.match(app, /Doubt \/ Query': \['Have Doubt', 'Need Query Raise'\]/);
});

test('Category, delivery and employee charts provide record-level drill-downs', () => {
  assert.match(app, /openMonitoringTaskDrilldown\(`\$\{category\} · \$\{datasetLabel\}`/);
  assert.match(app, /openMonitoringJobDrilldown\(`Delivery · \$\{bucket\}`/);
  assert.match(app, /openMonitoringActivityDrilldown\(`\$\{name\} · Doubts & Queries`/);
});

test('Delivery summary cards, tables and monitoring KPIs are interactive', () => {
  assert.match(app, /id="monitor-total-jobs"/);
  assert.match(app, /id="monitor-delivered-jobs"/);
  assert.match(app, /id="monitor-completed-tasks"/);
  assert.match(app, /data-monitor-delivery-bucket=/);
  assert.match(app, /data-monitor-open-job=/);
  assert.match(app, /data-monitor-job-doubts=/);
  assert.match(app, /data-monitor-task-name=/);
  assert.match(app, /data-monitor-employee-name=/);
});

test('Weekly and monthly views omit Activity Detail and provide calendar-based job delivery drill-downs', () => {
  assert.match(app, /dash-delivery-trend/);
  assert.match(app, /openMonitoringJobDrilldown/); // keep the rendered period drill-down wired to jobs
  const periodMarkup = app.match(/const label = state\.dashboardMode === 'weekly'[\s\S]*?const selectedMode = modes/);
  assert.ok(periodMarkup);
  assert.doesNotMatch(periodMarkup[0], /Activity Detail/);
});

test('Modal drill-down event bindings are scoped to the modal to avoid duplicate background handlers', () => {
  assert.match(app, /getElementById\('modal-root'\)\?\.querySelectorAll\('\[data-monitor-open-task\]'\)/);
  assert.match(app, /getElementById\('modal-root'\)\?\.querySelectorAll\('\[data-monitor-open-job\]'\)/);
  assert.match(app, /getElementById\('modal-root'\)\?\.querySelectorAll\('\[data-monitor-open-activity-job\]'\)/);
});

test('Interactive Monitoring regression tests are included in validation scripts', () => {
  assert.match(pkg.scripts.check, /monitoring-interactions\.static\.test\.js/);
  assert.match(pkg.scripts['test:unit'], /monitoring-interactions\.static\.test\.js/);
});
