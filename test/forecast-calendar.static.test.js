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

test('Forecast supports monthly target counts, weekly target counts, and individually named planned jobs', () => {
  assert.match(app, /data-forecast-monthly-target/);
  assert.match(app, /data-forecast-week-target/);
  assert.match(app, /data-add-planned-job/);
  assert.match(app, /data-edit-planned-job/);
  assert.match(app, /data-delete-planned-job/);
  assert.match(app, /Planned jobs/);
});

test('Calendar is Monday-first and includes interactive day cells for delivered, due and planned work', () => {
  assert.match(app, /const headings = \['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'\]/);
  assert.match(app, /data-calendar-day=/);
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
  assert.match(html, /calendar-utils\.js\?v=1\.4\.6/);
  assert.ok(html.indexOf('calendar-utils.js?v=1.4.6') < html.indexOf('app.js?v=1.4.6'));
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


test('Delivery Calendar reflects open due dates using the same job filter as Forecast current-month calendar', () => {
  assert.match(app, /const dueJobs = getMonthOngoingDueJobs\(monthKey\);/);
  assert.match(app, /renderCalendarMonthGrid\(monthKey, 'ongoing'\)/);
  assert.match(app, /Open jobs and due dates/);
  assert.match(app, /data-calendar-open-job="\$\{esc\(job\.id\)\}"/);
  assert.match(app, /No open jobs have due dates in this month/);
  assert.match(app, /Open job due date/);
});

test('Evening shift is 2:30 PM–10:30 PM and scheduled as exactly eight hours in UI and server calculations', () => {
  assert.match(app, /Evening \(2:30 PM – 10:30 PM\).*start: '14:30', end: '22:30', hours: 8\.0/);
  assert.match(server, /shiftHours = \{ Morning: 8, General: 9\.5, Evening: 8, Night: 8 \}/);
  assert.match(server, /Evening: 8/);
  assert.doesNotMatch(app, /2:20 PM|start: '14:20'/);
  assert.doesNotMatch(server, /Evening: 8 \+ 10 \/ 60/);
});
