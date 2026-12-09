'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { splitWeeklyTargetByDay, calendarHolidayLabel, validDateKey, currentDeliveredJobLogs } = require('../public/calendar-utils');

test('weekly target is split into seven daily integer allocations with exact total', () => {
  const daily = splitWeeklyTargetByDay('2026-12', [{ weekStart: '2026-12-07', targetCount: 15 }]);
  assert.deepEqual(['2026-12-07','2026-12-08','2026-12-09','2026-12-10','2026-12-11','2026-12-12','2026-12-13'].map(key => daily[key]), [3,2,2,2,2,2,2]);
  assert.equal(Object.values(daily).reduce((sum, value) => sum + value, 0), 15);
});

test('weekly target for a partial month week is distributed across only the visible in-month dates', () => {
  const daily = splitWeeklyTargetByDay('2027-01', [{ weekStart: '2026-12-28', targetCount: 8 }]);
  assert.equal(daily['2027-01-01'], 3);
  assert.equal(daily['2027-01-02'], 3);
  assert.equal(daily['2027-01-03'], 2);
  assert.equal(daily['2026-12-28'], undefined);
  assert.equal(Object.keys(daily).length, 3);
  assert.equal(Object.values(daily).reduce((sum, value) => sum + value, 0), 8);
});

test('holidays are every Sunday and the first and third Saturdays', () => {
  assert.equal(calendarHolidayLabel('2026-12-06'), 'Sunday');
  assert.equal(calendarHolidayLabel('2026-12-05'), '1st Saturday');
  assert.equal(calendarHolidayLabel('2026-12-19'), '3rd Saturday');
  assert.equal(calendarHolidayLabel('2026-12-12'), null);
  assert.equal(calendarHolidayLabel('2026-12-26'), null);
});

test('invalid calendar dates are not marked as holidays or allocated', () => {
  assert.equal(validDateKey('2026-02-29'), false);
  assert.equal(calendarHolidayLabel('2026-02-29'), null);
  assert.deepEqual(Object.keys(splitWeeklyTargetByDay('2026-12', [{ weekStart: '2026-12-08', targetCount: 5 }])), []);
});


test('live delivery records require the current job-level status to be Delivered', () => {
  const logs = [
    { id: 'old-delivery', action: 'Job Status Updated', taskName: 'Job Level', projectNumber: 'P-120348', oldStatus: 'Delivery Today', newStatus: 'Delivered', timestamp: '2026-12-09T08:00:00.000Z' },
    { id: 'reopened', action: 'Job Status Updated', taskName: 'Job Level', projectNumber: 'P-120348', oldStatus: 'Delivered', newStatus: 'Delivery Today', timestamp: '2026-12-09T09:00:00.000Z' },
    { id: 'tasks-done', action: 'Task Completed', taskName: 'Final QC', projectNumber: 'P-120348', newStatus: 'Completed', timestamp: '2026-12-09T09:10:00.000Z' }
  ];
  const currentJobs = [{ id: 'job-120348', projectNumber: 'P-120348', status: 'Delivery Today', tasks: [{ status: 'Completed' }] }];
  assert.deepEqual(currentDeliveredJobLogs(logs, currentJobs), []);
});

test('only the latest explicit Delivered transition is counted once for a currently Delivered job', () => {
  const logs = [
    { id: 'delivery-1', action: 'Job Status Updated', taskName: 'Job Level', projectNumber: 'P-1', newStatus: 'Delivered', timestamp: '2026-12-01T10:00:00.000Z' },
    { id: 'reopened', action: 'Job Status Updated', taskName: 'Job Level', projectNumber: 'P-1', newStatus: 'Production In Progress', timestamp: '2026-12-02T10:00:00.000Z' },
    { id: 'delivery-2', action: 'Job Status Updated', taskName: 'Job Level', projectNumber: 'P-1', newStatus: 'Delivered', timestamp: '2026-12-03T10:00:00.000Z' },
    { id: 'task-delivered', action: 'Task Status Updated', taskName: 'Final QC', projectNumber: 'P-1', newStatus: 'Delivered', timestamp: '2026-12-04T10:00:00.000Z' }
  ];
  const result = currentDeliveredJobLogs(logs, [{ id: 'job-1', projectNumber: 'P-1', status: 'Delivered' }]);
  assert.equal(result.length, 1);
  assert.equal(result[0].id, 'delivery-2');
});

test('a historical delivery log without a current job record is not counted as a live delivery', () => {
  const logs = [{ id: 'deleted-job-delivery', action: 'Job Status Updated', taskName: 'Job Level', projectNumber: 'P-404', newStatus: 'Delivered', timestamp: '2026-12-03T10:00:00.000Z' }];
  assert.deepEqual(currentDeliveredJobLogs(logs, []), []);
});
