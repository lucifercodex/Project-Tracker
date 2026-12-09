'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createTypedDataBackup, validateTypedDataBackup } = require('../admin-data-backups');

const sample = {
  jobs: [{ id: 'job-1' }], forecastPlans: [{ month: '2027-01' }],
  assignmentNotifications: [{ id: 'n-1' }], notifications: [{ id: 'ntf-1', userId: 'user-1', type: 'mention', title: 'Mention', message: 'Hello', jobId: 'job-1', taskId: 'task-1', createdAt: '2026-12-08T00:00:00.000Z', readAt: null }], activityLogs: [{ id: 'a-1' }],
  users: [{ id: 'user-1', passwordHash: 'hash', passwordSalt: 'salt' }],
  attendanceLogs: [{ id: 'att-1' }], userPreferences: { 'user-1': { jobsListColumns: { version: 1, order: ['project','location','hub','infinium','clli','dueDate','priority','status','progress','team','actions'], visible: ['project','location','hub','infinium','clli','actions'] } } }, sessions: [{ tokenHash: 'never-export' }]
};

test('Project Data export contains only project collections and excludes sessions/users', () => {
  const backup = createTypedDataBackup('projects', sample, '2026-12-06T00:00:00.000Z');
  assert.equal(backup.format, 'fiberops-project-data-backup');
  assert.deepEqual(Object.keys(backup.data).sort(), ['activityLogs', 'assignmentNotifications', 'forecastPlans', 'jobs', 'notifications']);
  assert.equal(validateTypedDataBackup(backup, 'projects').error, undefined);
});

test('User Data export includes current accounts and attendance but excludes sessions/projects', () => {
  const backup = createTypedDataBackup('users', sample, '2026-12-06T00:00:00.000Z');
  assert.equal(backup.format, 'fiberops-user-data-backup');
  assert.deepEqual(Object.keys(backup.data).sort(), ['attendanceLogs', 'userPreferences', 'users']);
  assert.equal(validateTypedDataBackup(backup, 'users').error, undefined);
  assert.deepEqual(validateTypedDataBackup(backup, 'users').data.userPreferences, sample.userPreferences);
});

test('typed backup restore rejects the wrong type, missing collections and injected collections', () => {
  const projectBackup = createTypedDataBackup('projects', sample);
  assert.match(validateTypedDataBackup(projectBackup, 'users').error, /not a supported User Data backup/);
  const missing = structuredClone(projectBackup); delete missing.data.jobs;
  assert.match(validateTypedDataBackup(missing, 'projects').error, /missing the jobs collection/);
  const injected = structuredClone(projectBackup); injected.data.users = [];
  assert.match(validateTypedDataBackup(injected, 'projects').error, /not allowed/);
});

test('typed backup limits and invalid type are enforced', () => {
  assert.match(validateTypedDataBackup({}, 'unknown').error, /Unknown/);
  const huge = createTypedDataBackup('projects', sample); huge.data.jobs = Array(10001).fill({});
  assert.match(validateTypedDataBackup(huge, 'projects').error, /exceeds supported limits/);
});


test('full workspace and pre-operation safety backups can be restored through the matching typed section', () => {
  const full = { format: 'fiberops-backup', version: 1, data: sample };
  const safety = { format: 'fiberops-safety-backup', version: 1, data: sample };
  assert.equal(validateTypedDataBackup(full, 'projects').data.jobs.length, 1);
  assert.equal(validateTypedDataBackup(full, 'users').data.users.length, 1);
  assert.deepEqual(validateTypedDataBackup(full, 'users').data.userPreferences, sample.userPreferences); 
  assert.equal(validateTypedDataBackup(safety, 'projects').data.forecastPlans.length, 1);
  assert.equal(validateTypedDataBackup(safety, 'users').data.attendanceLogs.length, 1);
});
