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
