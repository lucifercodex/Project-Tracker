'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { validateForecastPlans, deliveryEventsFromLogs, validDateOnly, isMonday } = require('../forecast-planning');

const sample = {
  month: '2027-01',
  monthlyTarget: 20,
  weeklyTargets: [
    { weekStart: '2026-12-28', targetCount: 4 },
    { weekStart: '2027-01-04', targetCount: 5 },
    { weekStart: '2027-01-11', targetCount: 5 },
    { weekStart: '2027-01-18', targetCount: 3 },
    { weekStart: '2027-01-25', targetCount: 3 }
  ],
  plannedJobs: [
    { id: 'plan-1', title: 'North Region Fiber Build', projectNumber: 'P-101', plannedDate: '2027-01-08', notes: 'Awaiting input package' }
  ]
};

test('forecast accepts both monthly and weekly numeric targets plus individually named jobs', () => {
  assert.equal(validateForecastPlans([sample], [], 'Admin'), null);
});

test('forecast is read-only for regular employees', () => {
  assert.match(validateForecastPlans([{ ...sample, monthlyTarget: 21 }], [sample], 'User'), /Only Admin or Moderator/);
  assert.equal(validateForecastPlans([sample], [sample], 'User'), null);
});

test('forecast rejects duplicate months, invalid week starts, and plans outside their month', () => {
  assert.match(validateForecastPlans([sample, sample], [], 'Admin'), /unique/);
  assert.match(validateForecastPlans([{ ...sample, weeklyTargets: [{ weekStart: '2027-01-01', targetCount: 2 }] }], [], 'Admin'), /Monday/);
  assert.match(validateForecastPlans([{ ...sample, plannedJobs: [{ ...sample.plannedJobs[0], plannedDate: '2027-02-01' }] }], [], 'Admin'), /inside 2027-01/);
});

test('calendar date and week validators use real Gregorian dates and Monday week starts', () => {
  assert.equal(validDateOnly('2027-02-29'), false);
  assert.equal(validDateOnly('2028-02-29'), true);
  assert.equal(isMonday('2027-01-04'), true);
  assert.equal(isMonday('2027-01-03'), false);
});

test('only explicit Delivered job status transitions create delivery events', () => {
  const logs = [
    { id: 'a1', action: 'Job Status Updated', taskName: 'Job Level', newStatus: 'Completed', timestamp: '2026-12-29T10:00:00.000Z', projectNumber: 'P-1', userName: 'Adarsh', note: 'Due date at delivery: 2026-12-28' },
    { id: 'a2', action: 'Job Status Updated', taskName: 'Job Level', newStatus: 'Production In Progress', timestamp: '2026-12-30T10:00:00.000Z', projectNumber: 'P-1', userName: 'Adarsh', note: '' },
    { id: 'a3', action: 'Job Status Updated', taskName: 'Job Level', newStatus: 'Delivered', timestamp: '2027-01-02T10:00:00.000Z', projectNumber: 'P-1', userName: 'Adarsh', note: 'Due date at delivery: 2027-01-05' },
    { id: 'a4', action: 'Task Completed', taskName: 'EOP Line', newStatus: 'Completed', timestamp: '2027-01-02T10:00:00.000Z', projectNumber: 'P-1' },
    { id: 'a5', action: 'Job Status Updated', taskName: 'Job Level', newStatus: 'Completed', timestamp: '2027-01-03T10:00:00.000Z', projectNumber: 'P-2', userName: 'Adarsh' }
  ];
  const events = deliveryEventsFromLogs(logs, [{ id: 'job-1', projectNumber: 'P-1', status: 'Delivered' }, { id: 'job-2', projectNumber: 'P-2', status: 'Completed' }]);
  assert.equal(events.length, 1);
  assert.equal(events[0].id, 'a3');
  assert.equal(events[0].newStatus, 'Delivered');
  assert.equal(events[0].dueDateAtDelivery, '2027-01-05');
  assert.deepEqual(deliveryEventsFromLogs(logs, [{ id: 'job-1', projectNumber: 'P-1', status: 'Delivery Today' }]), [], 'a previously delivered job must not count after its current status changes');
});
