'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { processShiftPushReminders, shiftWindow } = require('../shift-reminders');

const user = (id, shift) => ({ id, name: id, shift, role: 'User', enabled: true });
const seed = (users, attendanceLogs = []) => ({ users, attendanceLogs, notifications: [] });

 test('creates one Punch In reminder when a day shift starts and the employee has not punched in', () => {
  const db = seed([user('u1', 'General')]);
  const result = processShiftPushReminders(db, { now: new Date('2026-12-10T04:31:00.000Z'), timeZone: 'Asia/Kolkata', createId: () => 'shf-1' });
  assert.equal(result.created, 1);
  assert.equal(db.notifications[0].type, 'shift-reminder');
  assert.equal(db.notifications[0].category, 'punch-in');
  assert.match(db.notifications[0].message, /General shift has started/);
});

test('does not create duplicate Punch In reminders on subsequent scheduler cycles', () => {
  const db = seed([user('u1', 'General')]);
  const options = { now: new Date('2026-12-10T04:31:00.000Z'), timeZone: 'Asia/Kolkata', createId: () => 'shf-1' };
  assert.equal(processShiftPushReminders(db, options).created, 1);
  assert.equal(processShiftPushReminders(db, { ...options, now: new Date('2026-12-10T04:35:00.000Z') }).created, 0);
  assert.equal(db.notifications.length, 1);
});

test('does not remind employees who already punched in during the scheduled shift date', () => {
  const db = seed([user('u1', 'General')], [{ id: 'a1', userId: 'u1', shift: 'General', date: '2026-12-10', punchIn: '2026-12-10T04:31:00.000Z', punchOut: null }]);
  assert.equal(processShiftPushReminders(db, { now: new Date('2026-12-10T04:40:00.000Z'), timeZone: 'Asia/Kolkata' }).created, 0);
});

test('creates a Punch Out reminder after the scheduled end while attendance remains open', () => {
  const db = seed([user('u1', 'General')], [{ id: 'att-1', userId: 'u1', shift: 'General', date: '2026-12-10', punchIn: '2026-12-10T04:30:00.000Z', punchOut: null }]);
  const result = processShiftPushReminders(db, { now: new Date('2026-12-10T13:31:00.000Z'), timeZone: 'Asia/Kolkata', createId: () => 'shf-out' });
  assert.equal(result.created, 1);
  assert.equal(db.notifications[0].category, 'punch-out');
  assert.equal(db.notifications[0].attendanceId, 'att-1');
});

test('does not send Punch Out reminder after employee explicitly extended shift for overtime', () => {
  const db = seed([user('u1', 'General')], [{ id: 'att-1', userId: 'u1', shift: 'General', date: '2026-12-10', punchIn: '2026-12-10T04:30:00.000Z', punchOut: null, overtimeStartedAt: '2026-12-10T13:30:00.000Z' }]);
  assert.equal(processShiftPushReminders(db, { now: new Date('2026-12-10T13:45:00.000Z'), timeZone: 'Asia/Kolkata' }).created, 0);
});

test('handles the Night shift crossing midnight and uses the previous shift start date', () => {
  const db = seed([user('u1', 'Night')]);
  const result = processShiftPushReminders(db, { now: new Date('2026-12-10T00:00:00.000Z'), timeZone: 'Asia/Kolkata', createId: () => 'night-1' });
  assert.equal(result.created, 1);
  assert.equal(db.notifications[0].shiftDate, '2026-12-09');
  assert.equal(db.notifications[0].category, 'punch-in');
});

test('calculates General and Night shift boundaries in the configured timezone', () => {
  const general = shiftWindow('2026-12-10', 'General', 'Asia/Kolkata');
  assert.equal(general.start.toISOString(), '2026-12-10T04:00:00.000Z');
  assert.equal(general.end.toISOString(), '2026-12-10T13:30:00.000Z');
  const night = shiftWindow('2026-12-09', 'Night', 'Asia/Kolkata');
  assert.equal(night.start.toISOString(), '2026-12-09T17:00:00.000Z');
  assert.equal(night.end.toISOString(), '2026-12-10T01:00:00.000Z');
});

test('resolves a pending Punch In notification once attendance is recorded', () => {
  const db = seed([user('u1', 'General')]);
  const now = new Date('2026-12-10T04:31:00.000Z');
  processShiftPushReminders(db, { now, timeZone: 'Asia/Kolkata', createId: () => 'punch-in-resolve' });
  db.attendanceLogs.push({ id: 'att-new', userId: 'u1', shift: 'General', date: '2026-12-10', punchIn: '2026-12-10T04:32:00.000Z', punchOut: null });
  const result = processShiftPushReminders(db, { now: new Date('2026-12-10T04:33:00.000Z'), timeZone: 'Asia/Kolkata' });
  assert.equal(result.resolved, 1);
  assert.ok(db.notifications[0].resolvedAt);
  assert.ok(db.notifications[0].readAt);
  assert.equal(db.notifications[0].history.at(-1).action, 'resolved');
});

test('resolves a pending Punch Out notification after Punch Out or an overtime extension', () => {
  for (const change of [
    { punchOut: '2026-12-10T13:35:00.000Z' },
    { overtimeStartedAt: '2026-12-10T13:35:00.000Z' }
  ]) {
    const db = seed([user('u1', 'General')], [{ id: 'att-1', userId: 'u1', shift: 'General', date: '2026-12-10', punchIn: '2026-12-10T04:30:00.000Z', punchOut: null }]);
    processShiftPushReminders(db, { now: new Date('2026-12-10T13:31:00.000Z'), timeZone: 'Asia/Kolkata', createId: () => 'punch-out-resolve' });
    Object.assign(db.attendanceLogs[0], change);
    const result = processShiftPushReminders(db, { now: new Date('2026-12-10T13:36:00.000Z'), timeZone: 'Asia/Kolkata' });
    assert.equal(result.resolved, 1);
    assert.ok(db.notifications[0].resolvedAt);
  }
});

test('does not treat a stale shift reminder as eligible for push delivery', () => {
  const { isShiftReminderStillRelevant } = require('../shift-reminders');
  const db = seed([user('u1', 'General')]);
  const now = new Date('2026-12-10T04:31:00.000Z');
  processShiftPushReminders(db, { now, timeZone: 'Asia/Kolkata', createId: () => 'punch-in-stale' });
  const reminder = db.notifications[0];
  assert.equal(isShiftReminderStillRelevant(reminder, db, new Date('2026-12-10T04:32:00.000Z')), true);
  db.attendanceLogs.push({ id: 'att-new', userId: 'u1', shift: 'General', date: '2026-12-10', punchIn: '2026-12-10T04:32:00.000Z', punchOut: null });
  assert.equal(isShiftReminderStillRelevant(reminder, db, new Date('2026-12-10T04:33:00.000Z')), false);
});


test('applies a previously saved server-side snooze to a Punch Out reminder generated later', () => {
  const db = seed([user('u1', 'General')], [{ id: 'att-1', userId: 'u1', shift: 'General', date: '2026-12-10', punchIn: '2026-12-10T04:30:00.000Z', punchOut: null }]);
  db.shiftReminderSnoozes = [{ userId: 'u1', attendanceId: 'att-1', category: 'punch-out', shift: 'General', shiftDate: '2026-12-10', eventKey: 'shift-punch-out:att-1:2026-12-10T13:30:00.000Z', snoozeUntil: '2026-12-10T13:36:00.000Z', createdAt: '2026-12-10T13:31:00.000Z' }];
  processShiftPushReminders(db, { now: new Date('2026-12-10T13:32:00.000Z'), timeZone: 'Asia/Kolkata', createId: () => 'snoozed-out' });
  assert.equal(db.notifications[0].snoozeUntil, '2026-12-10T13:36:00.000Z');
});
