'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { validateBackupEnvelope, validateBackupData } = require('../backup-validation');

function goodBackup() {
  return {
    schemaVersion: 2, revision: 9,
    users: [{ id: 'usr-admin', employeeId: 'ADM-001', name: 'Admin User', initials: 'AU', role: 'Admin', shift: 'General', enabled: true, mustChangePassword: false, passwordHash: 'a'.repeat(128), passwordSalt: 'b'.repeat(32) }],
    jobs: [{ id: 'job-1', projectNumber: 'PRJ-001', status: 'Not Started', archivedAt: null, tasks: [{ id: 'task-1', name: 'EOP Line', category: 'Network', subgroup: 'Road', status: 'Not Started', locked: false, filePath: '', note: '', assignedTo: '' }] }],
    activityLogs: [], attendanceLogs: [], assignmentNotifications: [], notifications: [], sessions: []
  };
}

test('valid backup envelope and current workspace schema are accepted', () => {
  const envelope = { format: 'fiberops-backup', version: 1, exportedAt: new Date().toISOString(), data: goodBackup() };
  const parsed = validateBackupEnvelope(envelope);
  assert.equal(parsed.error, undefined);
  assert.equal(validateBackupData(parsed.data, 'usr-admin'), null);
});

test('unknown backup format and unsupported version are rejected', () => {
  assert.match(validateBackupEnvelope({ format: 'other', version: 1, data: {} }).error, /Unrecognized/);
  assert.match(validateBackupEnvelope({ format: 'fiberops-backup', version: 99, data: {} }).error, /Unsupported/);
});

test('restore requires current enabled Admin and unique account/project identifiers', () => {
  const db = goodBackup();
  assert.match(validateBackupData(db, 'missing-admin'), /currently signed-in Admin/);
  db.users.push({ ...db.users[0], id: 'usr-admin-2', employeeId: 'ADM-001' });
  assert.match(validateBackupData(db, 'usr-admin'), /duplicate|invalid employee/i);
});

test('restore rejects invalid task status, completion locks and unknown assignees', () => {
  const db = goodBackup();
  db.jobs[0].tasks[0].status = 'Injected Status';
  assert.match(validateBackupData(db, 'usr-admin'), /invalid task/i);
  const db2 = goodBackup();
  db2.jobs[0].tasks[0].assignedTo = 'usr-unknown';
  assert.match(validateBackupData(db2, 'usr-admin'), /unavailable user/i);
});

test('restore rejects malformed activity and attendance records', () => {
  const db = goodBackup();
  db.activityLogs.push({ id: 'act-1', timestamp: 'not-a-date', userName: 'Test', action: 'Task Updated' });
  assert.match(validateBackupData(db, 'usr-admin'), /activity history/i);
  const db2 = goodBackup();
  db2.attendanceLogs.push({ id: 'att-1', userId: 'usr-admin', userName: 'Admin User', shift: 'General', date: '2026-99-99', punchIn: 'bad-date', punchOut: null });
  assert.match(validateBackupData(db2, 'usr-admin'), /attendance record/i);
  const db3 = goodBackup();
  db3.attendanceLogs.push({ id: 'att-2', userId: 'usr-admin', userName: 'Admin User', shift: 'General', date: '2026-02-31', punchIn: '2026-03-03T08:00:00.000Z', punchOut: null });
  assert.match(validateBackupData(db3, 'usr-admin'), /attendance record/i, 'impossible Gregorian dates must be rejected');
  const db4 = goodBackup();
  db4.attendanceLogs.push({ id: 'att-3', userId: 'usr-admin', userName: 'Admin User', shift: 'General', date: '2028-02-29', punchIn: '2028-02-29T08:00:00.000Z', punchOut: null });
  assert.equal(validateBackupData(db4, 'usr-admin'), null, 'valid leap days must remain restorable');
});

test('pre-restore safety backups can be validated and restored with the normal restore workflow', () => {
  const envelope = { format: 'fiberops-safety-backup', version: 1, createdAt: new Date().toISOString(), data: goodBackup() };
  const parsed = validateBackupEnvelope(envelope);
  assert.equal(parsed.error, undefined);
  assert.equal(validateBackupData(parsed.data, 'usr-admin'), null);
});


test('full workspace backup preserves task due dates, dependencies and personal notifications', () => {
  const db = goodBackup();
  db.jobs[0].tasks.push({ id: 'task-2', name: 'Cable QA', category: 'Network', subgroup: 'Road', status: 'Not Started', locked: false, filePath: '', note: '', assignedTo: '' });
  db.jobs[0].tasks[0].dueDate = '2026-12-12';
  db.jobs[0].tasks[0].dependsOn = ['task-2'];
  db.notifications.push({ id: 'ntf-1', userId: 'usr-admin', type: 'mention', title: 'You were mentioned', message: 'A colleague mentioned you.', jobId: 'job-1', taskId: 'task-1', createdAt: new Date().toISOString(), readAt: null });
  assert.equal(validateBackupData(db, 'usr-admin'), null);
  const invalid = structuredClone(db);
  invalid.jobs[0].tasks[1].dependsOn = ['task-1'];
  assert.match(validateBackupData(invalid, 'usr-admin'), /circular task dependency/i);
});


test('task deadline validation rejects impossible calendar dates', () => {
  const db = goodBackup();
  db.jobs[0].tasks[0].dueDate = '2026-02-31';
  assert.match(validateBackupData(db, 'usr-admin'), /invalid task due date/i);
  const valid = goodBackup();
  valid.jobs[0].tasks[0].dueDate = '2028-02-29';
  assert.equal(validateBackupData(valid, 'usr-admin'), null);
});


test('backup validation enforces the supported per-job task limit', () => {
  const db = goodBackup();
  const template = db.jobs[0].tasks[0];
  db.jobs[0].tasks = Array.from({ length: 201 }, (_, index) => ({ ...template, id: `task-${index + 1}`, name: `Task ${index + 1}` }));
  assert.match(validateBackupData(db, 'usr-admin'), /invalid job record/i);
});

test('full workspace backup accepts smart reminders with acknowledgements and escalation history', () => {
  const db = goodBackup();
  db.jobs[0].tasks[0].assignedTo = 'usr-admin';
  db.notifications.push({
    id: 'smart-1', userId: 'usr-admin', type: 'smart-reminder', category: 'approaching', severity: 'warning',
    title: 'Task deadline is approaching', message: 'PRJ-001 · EOP Line is due tomorrow.', jobId: 'job-1', taskId: 'task-1',
    projectNumber: 'PRJ-001', taskName: 'EOP Line', dueDate: '2026-12-09', taskStatus: 'In Progress',
    createdAt: '2026-12-08T12:00:00.000Z', readAt: '2026-12-08T12:10:00.000Z', acknowledgedAt: '2026-12-08T12:10:00.000Z',
    eventKey: 'approaching:job-1:task-1:2026-12-09', targetRole: 'employee', escalationLevel: 1,
    escalatedAt: '2026-12-08T16:00:00.000Z', escalationHistory: [{ at: '2026-12-08T16:00:00.000Z', level: 1, target: 'Admin / Moderator' }],
    history: [
      { action: 'created', at: '2026-12-08T12:00:00.000Z', actor: 'System', note: 'Automatic FiberOps reminder generated.' },
      { action: 'escalated', at: '2026-12-08T16:00:00.000Z', actor: 'System', note: 'Escalated to managers.' },
      { action: 'acknowledged', at: '2026-12-08T16:10:00.000Z', actor: 'Admin User', note: 'Reminder acknowledged by its recipient.' }
    ]
  });
  assert.equal(validateBackupData(db, 'usr-admin'), null);
  const invalid = structuredClone(db);
  invalid.notifications[0].history[2].at = 'not-a-date';
  assert.match(validateBackupData(invalid, 'usr-admin'), /smart reminder acknowledgement or escalation history/i);
});

test('full workspace backup accepts a job-level smart reminder without a task ID', () => {
  const db = goodBackup();
  db.notifications.push({
    id: 'smart-job-1', userId: 'usr-admin', type: 'smart-reminder', category: 'overdue', severity: 'critical',
    title: 'Job delivery is overdue', message: 'PRJ-001 is past its due date.', jobId: 'job-1', taskId: null,
    projectNumber: 'PRJ-001', taskName: '', dueDate: '2026-12-01', taskStatus: 'Production In Progress',
    createdAt: '2026-12-08T12:00:00.000Z', readAt: null, acknowledgedAt: null,
    eventKey: 'job-overdue:job-1:2026-12-01:2026-12-08:usr-admin', targetRole: 'manager', escalationLevel: 0,
    history: [{ action: 'created', at: '2026-12-08T12:00:00.000Z', actor: 'System', note: 'Automatic FiberOps reminder generated.' }]
  });
  assert.equal(validateBackupData(db, 'usr-admin'), null);
});

test('full workspace backup preserves smart reminder history after its related job was deleted', () => {
  const db = goodBackup();
  db.notifications.push({
    id: 'smart-historical', userId: 'usr-admin', type: 'smart-reminder', category: 'overdue', severity: 'critical',
    title: 'Task is overdue', message: 'PRJ-001 is overdue.', jobId: 'job-deleted', taskId: 'task-deleted',
    projectNumber: 'PRJ-001', taskName: 'Legacy task', dueDate: '2026-12-01', taskStatus: 'In Progress',
    createdAt: '2026-12-08T12:00:00.000Z', readAt: '2026-12-08T12:05:00.000Z', acknowledgedAt: null,
    eventKey: 'overdue:job-deleted:task-deleted:2026-12-01:2026-12-08', targetRole: 'manager', escalationLevel: 0,
    history: [{ action: 'created', at: '2026-12-08T12:00:00.000Z', actor: 'System', note: 'Automatic FiberOps reminder generated.' }]
  });
  assert.equal(validateBackupData(db, 'usr-admin'), null);
});


test('job priority is accepted in backups and invalid job priority is rejected', () => {
  const db = goodBackup();
  db.jobs[0].priority = 'Critical';
  assert.equal(validateBackupData(db, 'usr-admin'), null);
  const invalid = goodBackup();
  invalid.jobs[0].priority = 'Urgent';
  assert.match(validateBackupData(invalid, 'usr-admin'), /invalid job record/i);
  const nullPriority = goodBackup();
  nullPriority.jobs[0].priority = null;
  assert.match(validateBackupData(nullPriority, 'usr-admin'), /invalid job record/i);
});

test('legacy backups without job priority remain compatible and default to Normal', () => {
  const db = goodBackup();
  delete db.jobs[0].priority;
  assert.equal(validateBackupData(db, 'usr-admin'), null);
});


test('full workspace backups preserve valid per-user Jobs & Tasks column preferences and reject malformed or orphaned preferences', () => {
  const db = goodBackup();
  const preferences = { jobsListColumns: { version: 1, order: ['project','location','hub','infinium','clli','dueDate','priority','status','progress','team','actions'], visible: ['project','location','hub','infinium','clli','actions'] } };
  db.userPreferences = { 'usr-admin': preferences };
  assert.equal(validateBackupData(db, 'usr-admin'), null);
  const invalidColumn = structuredClone(db);
  invalidColumn.userPreferences['usr-admin'].jobsListColumns.visible.push('not-a-column');
  assert.match(validateBackupData(invalidColumn, 'usr-admin'), /invalid Jobs & Tasks column preferences/i);
  const orphaned = structuredClone(db);
  orphaned.userPreferences['usr-removed'] = preferences;
  assert.match(validateBackupData(orphaned, 'usr-admin'), /view preferences for an unavailable employee account/i);
});

test('full workspace backup preserves Punch In and Punch Out reminder records', () => {
  const db = goodBackup();
  db.notifications.push({
    id: 'shift-punch-in-1', userId: 'usr-admin', type: 'shift-reminder', category: 'punch-in',
    title: 'Punch In reminder', message: 'Your General shift has started. Please Punch In.',
    shift: 'General', shiftDate: '2026-12-10', attendanceId: null,
    shiftStartAt: '2026-12-10T04:00:00.000Z', shiftEndAt: '2026-12-10T13:30:00.000Z',
    createdAt: '2026-12-10T04:01:00.000Z', readAt: null, acknowledgedAt: null,
    eventKey: 'shift-punch-in:usr-admin:2026-12-10:General',
    history: [{ action: 'created', at: '2026-12-10T04:01:00.000Z', actor: 'System', note: 'Automatic punch-in reminder generated.' }]
  });
  db.notifications.push({
    id: 'shift-punch-out-1', userId: 'usr-admin', type: 'shift-reminder', category: 'punch-out',
    title: 'Punch Out reminder', message: 'Your General shift has ended. Please Punch Out.',
    shift: 'General', shiftDate: '2026-12-10', attendanceId: 'att-1',
    shiftStartAt: '2026-12-10T04:00:00.000Z', shiftEndAt: '2026-12-10T13:30:00.000Z',
    createdAt: '2026-12-10T13:31:00.000Z', readAt: '2026-12-10T13:32:00.000Z', acknowledgedAt: null,
    eventKey: 'shift-punch-out:att-1:2026-12-10T13:30:00.000Z',
    history: [{ action: 'created', at: '2026-12-10T13:31:00.000Z', actor: 'System', note: 'Automatic punch-out reminder generated.' }]
  });
  assert.equal(validateBackupData(db, 'usr-admin'), null);
  const invalidShift = structuredClone(db);
  invalidShift.notifications[0].shift = 'Overnight';
  assert.match(validateBackupData(invalidShift, 'usr-admin'), /invalid shift reminder record/i);
  const invalidHistory = structuredClone(db);
  invalidHistory.notifications[1].history[0].at = 'not-a-date';
  assert.match(validateBackupData(invalidHistory, 'usr-admin'), /invalid shift reminder history/i);
});


test('full workspace backup preserves a valid Punch Out snooze marker', () => {
  const db = goodBackup();
  db.shiftReminderSnoozes = [{
    userId: 'usr-admin', attendanceId: 'att-1', category: 'punch-out', shift: 'General',
    shiftDate: '2026-12-10', eventKey: 'shift-punch-out:att-1:2026-12-10T13:30:00.000Z',
    snoozeUntil: '2026-12-10T13:36:00.000Z', createdAt: '2026-12-10T13:31:00.000Z'
  }];
  assert.equal(validateBackupData(db, 'usr-admin'), null);
  const invalid = structuredClone(db);
  invalid.shiftReminderSnoozes[0].userId = 'usr-missing';
  assert.match(validateBackupData(invalid, 'usr-admin'), /invalid shift reminder snooze records/i);
});
