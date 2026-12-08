'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createAssignmentNotifications,
  backfillExistingAssignments,
  pendingAssignmentNotifications,
  acknowledgeAssignmentNotifications
} = require('../assignment-notifications');

function job(taskOverrides = {}) {
  return {
    id: 'job-1', projectNumber: 'PRJ-001', dueDate: '2026-12-20', createdAt: '2026-12-01T00:00:00.000Z',
    tasks: [{ id: 'task-1', name: 'EOP Line', status: 'In Progress', assignedTo: '', ...taskOverrides }]
  };
}

const admin = { id: 'admin-1', name: 'Admin', role: 'Admin' };
const employee = { id: 'user-1', name: 'Employee One', role: 'User' };

 test('a manager assignment creates a notification for the assigned employee', () => {
  const notifications = createAssignmentNotifications([job()], [job({ assignedTo: employee.id })], admin, {
    now: '2026-12-05T10:00:00.000Z', createId: () => 'asn-1'
  });
  assert.equal(notifications.length, 1);
  assert.deepEqual(notifications[0], {
    id: 'asn-1', userId: employee.id, jobId: 'job-1', taskId: 'task-1',
    projectNumber: 'PRJ-001', taskName: 'EOP Line', taskStatus: 'In Progress',
    dueDate: '2026-12-20', assignedById: admin.id, assignedByName: admin.name,
    assignedAt: '2026-12-05T10:00:00.000Z', acknowledgedAt: null, source: 'assignment'
  });
});

test('self-claims and completed tasks do not create popups for the acting employee', () => {
  const selfClaim = createAssignmentNotifications([job()], [job({ assignedTo: employee.id })], employee, { createId: () => 'asn-self' });
  const completed = createAssignmentNotifications([job()], [job({ assignedTo: 'user-2', status: 'Completed' })], admin, { createId: () => 'asn-done' });
  assert.equal(selfClaim.length, 0);
  assert.equal(completed.length, 0);
});

test('reassignment to a different employee creates a fresh notification', () => {
  const notifications = createAssignmentNotifications(
    [job({ assignedTo: 'user-old' })],
    [job({ assignedTo: 'user-new' })],
    admin,
    { createId: () => 'asn-reassigned' }
  );
  assert.equal(notifications[0].userId, 'user-new');
});

test('first online backfill adds existing open assigned tasks once, but skips completed tasks', () => {
  const db = {
    jobs: [{ ...job({ assignedTo: employee.id }), tasks: [
      { id: 'a', name: 'EOP', status: 'In Progress', assignedTo: employee.id },
      { id: 'b', name: 'Centerline', status: 'Completed', assignedTo: employee.id },
      { id: 'c', name: 'BOC', status: 'Not Started', assignedTo: 'someone-else' },
      { id: 'd', name: 'Fence Line', status: 'In Progress', assignedTo: employee.id }
    ] }],
    activityLogs: [{ action: 'Task Auto-Assigned', projectNumber: 'PRJ-001', taskName: 'Fence Line' }],
    assignmentNotifications: []
  };
  const created = backfillExistingAssignments(db, employee.id, { createId: () => 'asn-existing' });
  assert.equal(created.length, 1);
  assert.equal(created[0].taskId, 'a');
  assert.ok(!created.some(item => item.taskId === 'd'), 'a task that the employee self-claimed should not produce a historical assignment popup');
  assert.equal(created[0].source, 'existing');
  assert.equal(backfillExistingAssignments(db, employee.id).length, 0, 'backfill must not re-notify after acknowledgement or reload');
});

test('pending notifications are private to the employee and can be acknowledged', () => {
  const db = { assignmentNotifications: [
    { id: 'asn-1', userId: employee.id, acknowledgedAt: null },
    { id: 'asn-2', userId: employee.id, acknowledgedAt: null },
    { id: 'asn-other', userId: 'other-user', acknowledgedAt: null }
  ] };
  assert.equal(pendingAssignmentNotifications(db, employee.id).length, 2);
  assert.equal(acknowledgeAssignmentNotifications(db, employee.id, ['asn-1'], '2026-12-05T11:00:00.000Z'), 1);
  assert.equal(pendingAssignmentNotifications(db, employee.id).length, 1);
  assert.equal(pendingAssignmentNotifications(db, 'other-user').length, 1);
});


test('an assigned custom task appended to an existing job creates an assignment notification', () => {
  const before = job();
  const after = structuredClone(before);
  after.tasks.push({ id: 'custom-1', name: 'Additional QC Review', status: 'Not Started', assignedTo: employee.id });
  const notifications = createAssignmentNotifications([before], [after], admin, { createId: () => 'asn-custom' });
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].taskId, 'custom-1');
  assert.equal(notifications[0].taskName, 'Additional QC Review');
});
