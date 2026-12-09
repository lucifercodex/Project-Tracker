'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { processSmartNotifications, acknowledgeSmartNotifications } = require('../smart-notifications');

const now = '2026-12-08T12:00:00.000Z';
const admin = { id: 'admin', name: 'Admin', role: 'Admin', enabled: true };
const mod = { id: 'mod', name: 'Moderator', role: 'Moderator', enabled: true };
const employee = { id: 'emp', name: 'Employee', role: 'User', enabled: true };
function buildDB(task = {}, job = {}) {
  return {
    users: [admin, mod, employee], notifications: [],
    jobs: [{ id: 'job-1', projectNumber: 'P-100', cityName: 'Lockport', state: 'IL', status: 'Production In Progress', dueDate: '2026-12-10', tasks: [{ id: 'task-1', name: 'Fiber QA', status: 'In Progress', assignedTo: 'emp', ...task }], ...job }]
  };
}
let id = 0;
const createId = () => `smart-${++id}`;

test('approaching deadline alerts the responsible employee and creates a persisted history entry', () => {
  id = 0; const db = buildDB({ dueDate: '2026-12-09' });
  const result = processSmartNotifications(db, { now, createId });
  assert.equal(result.created, 1);
  assert.equal(db.notifications[0].userId, 'emp');
  assert.equal(db.notifications[0].category, 'approaching');
  assert.equal(db.notifications[0].history[0].action, 'created');
});

test('overdue work alerts the employee and both enabled manager roles', () => {
  id = 0; const db = buildDB({ dueDate: '2026-12-07' });
  processSmartNotifications(db, { now, createId });
  const alerts = db.notifications.filter(item => item.category === 'overdue');
  assert.deepEqual(new Set(alerts.map(item => item.userId)), new Set(['emp', 'admin', 'mod']));
});

test('unassigned active tasks notify Admin and Moderator, not ordinary users', () => {
  id = 0; const db = buildDB({ assignedTo: '', dueDate: '' });
  processSmartNotifications(db, { now, createId });
  assert.deepEqual(new Set(db.notifications.map(item => item.userId)), new Set(['admin', 'mod']));
  assert.ok(db.notifications.every(item => item.category === 'unassigned'));
});

test('unresolved doubt/query alerts its assignee', () => {
  id = 0; const db = buildDB({ status: 'Have Doubt', updatedAt: '2026-12-08T08:00:00.000Z', dueDate: '' });
  processSmartNotifications(db, { now, createId });
  assert.equal(db.notifications.length, 1);
  assert.equal(db.notifications[0].category, 'unresolved-query');
  assert.equal(db.notifications[0].userId, 'emp');
});

test('unacknowledged approaching and query reminders escalate to managers after four hours', () => {
  id = 0; const db = buildDB({ dueDate: '2026-12-09' });
  processSmartNotifications(db, { now: '2026-12-08T06:00:00.000Z', createId });
  const result = processSmartNotifications(db, { now, createId });
  const escalations = db.notifications.filter(item => item.category === 'escalation');
  assert.equal(result.updated, 1);
  assert.deepEqual(new Set(escalations.map(item => item.userId)), new Set(['admin', 'mod']));
  assert.ok(db.notifications.find(item => item.userId === 'emp').history.some(entry => entry.action === 'escalated'));
});

test('scheduler is idempotent within the same due/unassigned reminder window', () => {
  id = 0; const db = buildDB({ dueDate: '2026-12-09' });
  processSmartNotifications(db, { now, createId });
  const firstLength = db.notifications.length;
  const repeated = processSmartNotifications(db, { now: '2026-12-08T12:01:00.000Z', createId });
  assert.equal(repeated.created, 0);
  assert.equal(db.notifications.length, firstLength);
});

test('only the addressed recipient can acknowledge a smart notification and history is retained', () => {
  id = 0; const db = buildDB({ dueDate: '2026-12-09' });
  processSmartNotifications(db, { now, createId });
  const notification = db.notifications[0];
  assert.equal(acknowledgeSmartNotifications(db, 'admin', [notification.id], now), 0);
  assert.equal(acknowledgeSmartNotifications(db, 'emp', [notification.id], now, 'Employee One'), 1);
  assert.equal(notification.acknowledgedAt, now);
  assert.equal(notification.history.at(-1).action, 'acknowledged');
  assert.equal(notification.history.at(-1).actor, 'Employee One');
});

test('a completed or reassigned task resolves its old reminder and prevents stale escalation', () => {
  id = 0;
  const db = buildDB({ dueDate: '2026-12-09' });
  processSmartNotifications(db, { now: '2026-12-08T06:00:00.000Z', createId });
  const reminder = db.notifications.find(item => item.userId === 'emp');
  assert.ok(reminder);
  db.jobs[0].tasks[0].status = 'Completed';
  processSmartNotifications(db, { now, createId });
  assert.ok(reminder.resolvedAt);
  assert.equal(reminder.history.at(-1).action, 'resolved');
  assert.equal(db.notifications.filter(item => item.category === 'escalation').length, 0);
});


test('a job marked Completed is not treated as delivered for overdue notifications', () => {
  id = 0;
  const db = buildDB({ status: 'Completed', dueDate: '' }, { status: 'Completed', dueDate: '2026-12-07' });
  db.jobs[0].tasks[0].status = 'Completed';
  const result = processSmartNotifications(db, { now, createId });
  assert.ok(result.created >= 1);
  assert.ok(db.notifications.some(item => item.category === 'overdue' && item.title === 'Job delivery is overdue'));
});

test('a job explicitly marked Delivered is excluded from job and task smart reminders', () => {
  id = 0;
  const db = buildDB({ status: 'In Progress', dueDate: '2026-12-07' }, { status: 'Delivered', dueDate: '2026-12-07' });
  const result = processSmartNotifications(db, { now, createId });
  assert.equal(result.created, 0);
  assert.equal(db.notifications.length, 0);
});
