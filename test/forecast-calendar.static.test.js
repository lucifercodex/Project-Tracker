'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const storage = fs.readFileSync(path.join(__dirname, '..', 'storage.js'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));

test('Calendar and Forecast pages are part of the authenticated app and remembered view state', () => {
  assert.match(app, /id: 'calendar', label: 'Delivery Calendar'/);
  assert.match(app, /id: 'forecast', label: 'Forecast & Planning'/);
  assert.match(app, /VALID_VIEW_TABS = new Set\(\[[^\]]*'calendar', 'forecast'/);
  assert.match(app, /state\.activeTab === 'calendar' \? renderCalendarTab\(\)/);
  assert.match(app, /state\.activeTab === 'forecast' \? renderForecastTab\(\)/);
});

test('Forecast shows numeric monthly and weekly job totals without rendering job names', () => {
  assert.match(app, /data-forecast-monthly-target/);
  assert.match(app, /data-forecast-week-target/);
  assert.match(app, /Jobs with due commitments/);
  assert.match(app, /Monthly totals only/);
  assert.match(app, /Daily cells show counts only; no job names are displayed/);
  const forecast = app.match(/function renderForecastTab\(\) \{[\s\S]*?\n    function renderProfileTab/);
  assert.ok(forecast);
  assert.doesNotMatch(forecast[0], /job\.title|job\.projectNumber|data-edit-planned-job|data-add-planned-job/);
});

test('Delivery Calendar is Monday-first and includes due commitments plus delivered work', () => {
  assert.match(app, /const headings = \['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'\]/);
  assert.match(app, /data-calendar-day=/);
  assert.match(app, /function getMonthDueJobs\(monthKey\)/);
  assert.match(app, /Due commitment/);
  assert.match(app, /Previous month · historical/);
  assert.match(app, /This month · live workload/);
  assert.match(app, /Upcoming month · forecast/);
});

test('Weekly and monthly Monitoring no longer show the Activity Detail table and include a Job Delivery Trend chart', () => {
  const weeklyMarkup = app.match(/const label = state\.dashboardMode === 'weekly'[\s\S]*?const selectedMode = modes/);
  assert.ok(weeklyMarkup);
  assert.doesNotMatch(weeklyMarkup[0], /Activity Detail/);
  assert.match(weeklyMarkup[0], /dash-delivery-trend/);
  assert.match(app, /Permanent calendar weeks: last 12 Monday–Sunday periods/);
});

test('Job delivery completion activity snapshots the job due date on the server', () => {
  assert.match(server, /Due date at delivery: \$\{previousJob\.dueDate \|\| 'Unscheduled'\}/);
});

test('Forecast plans remain in the existing workspace JSONB model and are authorized server-side', () => {
  assert.match(storage, /forecastPlans: \[\]/);
  assert.match(server, /forecastPlans: Array\.isArray\(db\.forecastPlans\)/);
  assert.match(server, /validateForecastPlans\(/);
  assert.match(server, /db\.forecastPlans = clone\(/);
  assert.match(pkg.scripts.check, /forecast-planning\.unit\.test\.js/);
  assert.match(pkg.scripts['test:unit'], /forecast-planning\.unit\.test\.js/);
});


test('calendar utility is loaded before the app and provides holiday and daily target logic', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  assert.match(html, /calendar-utils\.js\?v=2\.4\.5\.0/);
  assert.ok(html.indexOf('calendar-utils.js?v=2.4.5.0') < html.indexOf('app.js?v=2.4.5.0'));
  assert.match(app, /FiberOpsCalendarUtils\.splitWeeklyTargetByDay/);
  assert.match(app, /FiberOpsCalendarUtils\?\.calendarHolidayLabel/);
  assert.match(app, /Daily allocation from weekly target/);
});

test('Delivery Calendar and all three Forecast sections display explicit month and year headings', () => {
  assert.match(app, /<p class="text-sm font-semibold text-blue-700 dark:text-blue-300">\$\{esc\(formatMonthLabel\(monthKey\)\)\}<\/p>/);
  assert.match(app, /Previous month · historical[\s\S]*?formatMonthLabel\(previous\)/);
  assert.match(app, /This month · live workload[\s\S]*?formatMonthLabel\(current\)/);
  assert.match(app, /Upcoming month · forecast[\s\S]*?formatMonthLabel\(upcoming\)/);
});

test('Forecast calendars are compact and holiday dates remain interactive', () => {
  assert.match(app, /min-h-\[42px\] sm:min-h-\[50px\]/);
  assert.match(app, /data-calendar-day="\$\{day\.key\}"/);
  assert.match(app, /work permitted/);
  assert.match(app, /renderCalendarLegend\(\)/);
});
