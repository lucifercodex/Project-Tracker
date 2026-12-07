'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { splitWeeklyTargetByDay, calendarHolidayLabel, validDateKey, ongoingJobsDueInMonth } = require('../public/calendar-utils');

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


test('Delivery Calendar includes every open job due in the selected month and excludes completed or other-month jobs', () => {
  const jobs = [
    { id: 'a', projectNumber: 'P-2', status: 'In Progress', dueDate: '2026-12-09' },
    { id: 'b', projectNumber: 'P-1', status: 'Production In Progress', dueDate: '2026-12-08' },
    { id: 'c', projectNumber: 'P-3', status: 'Completed', dueDate: '2026-12-08' },
    { id: 'd', projectNumber: 'P-4', status: 'In Progress', dueDate: '2027-01-03' },
    { id: 'e', projectNumber: 'P-5', status: 'In Progress', dueDate: 'invalid' }
  ];
  assert.deepEqual(ongoingJobsDueInMonth(jobs, '2026-12').map(job => job.id), ['b', 'a']);
  assert.deepEqual(ongoingJobsDueInMonth(jobs, '2027-01').map(job => job.id), ['d']);
  assert.deepEqual(ongoingJobsDueInMonth(jobs, 'bad'), []);
});
