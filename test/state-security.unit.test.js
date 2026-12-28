'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { attendanceForViewer, activityLogsForViewer, mergeAttendanceForEmployee, filterActivityLogsForProject } = require('../state-security');

const team = [
  { id: 'a1', userId: 'u1', userName: 'One' },
  { id: 'a2', userId: 'u2', userName: 'Two' }
];

test('ordinary employees receive only their own attendance records', () => {
  assert.deepEqual(attendanceForViewer(team, { id: 'u1', role: 'User' }), [team[0]]);
  assert.deepEqual(attendanceForViewer(team, null), []);
});

test('Admin and Moderator keep authorized team attendance visibility', () => {
  assert.deepEqual(attendanceForViewer(team, { id: 'admin', role: 'Admin' }), team);
  assert.deepEqual(attendanceForViewer(team, { id: 'mod', role: 'Moderator' }), team);
});

test('employee state submissions preserve other employee attendance on server', () => {
  const result = mergeAttendanceForEmployee(team, [team[0]], { id: 'u1', role: 'User' });
  assert.equal(result.error, null);
  assert.equal(result.logs.length, 2);
  assert.ok(result.logs.some(entry => entry.id === 'a1'));
  assert.ok(result.logs.some(entry => entry.id === 'a2'));
});

test('employee cannot submit another employee attendance record', () => {
  const result = mergeAttendanceForEmployee(team, team, { id: 'u1', role: 'User' });
  assert.match(result.error, /only their own attendance/);
});

test('manager can submit authorized full attendance state', () => {
  const result = mergeAttendanceForEmployee(team, team, { id: 'admin', role: 'Admin' });
  assert.equal(result.error, null);
  assert.deepEqual(result.logs, team);
});

test('regular employees do not receive attendance events through the activity feed', () => {
  const logs = [{ id: 'a', action: 'Task Status Updated' }, { id: 'b', action: 'Punch In' }, { id: 'c', action: 'Punch Out' }, { id: 'd', action: 'Attendance Corrected' }];
  assert.deepEqual(activityLogsForViewer(logs, { id: 'user-1', role: 'User' }).map(item => item.id), ['a']);
  assert.equal(activityLogsForViewer(logs, { id: 'admin-1', role: 'Admin' }).length, 4);
  assert.equal(activityLogsForViewer(logs, null).length, 0);
});

test('filterActivityLogsForProject separates job and task trends strictly by project', () => {
  const jobs = [
    { id: 'j1', projectId: 'proj-ziply-permit', projectNumber: 'PRJ-100' },
    { id: 'j2', projectId: 'proj-lld', projectNumber: 'PRJ-200' },
    { id: 'j3', projectId: 'proj-ziply-permit', projectNumber: 'SHARED-1' },
    { id: 'j4', projectId: 'proj-lld', projectNumber: 'SHARED-1' }
  ];
  const logs = [
    { id: 'z-explicit', projectId: 'proj-ziply-permit', action: 'Task Completed', projectNumber: 'SHARED-1' },
    { id: 'l-explicit', projectId: 'proj-lld', action: 'Task Completed', projectNumber: 'SHARED-1' },
    { id: 'z-legacy', action: 'Task Completed', projectNumber: 'PRJ-100' },
    { id: 'l-legacy', action: 'Task Completed', projectNumber: 'PRJ-200' },
    { id: 'dup-legacy', action: 'Task Completed', projectNumber: 'SHARED-1' },
    { id: 'deleted-legacy', action: 'Job Deleted', projectNumber: 'OLD-999' },
    { id: 'global-punch', action: 'Punch In', projectNumber: 'Attendance' }
  ];

  assert.deepEqual(
    filterActivityLogsForProject(logs, jobs, 'proj-ziply-permit').map(item => item.id),
    ['z-explicit', 'z-legacy', 'dup-legacy', 'deleted-legacy', 'global-punch']
  );
  assert.deepEqual(
    filterActivityLogsForProject(logs, jobs, 'proj-lld').map(item => item.id),
    ['l-explicit', 'l-legacy', 'global-punch']
  );
  assert.deepEqual(
    filterActivityLogsForProject(logs, jobs, 'proj-lld', 'proj-ziply-permit', { includeGlobal: false }).map(item => item.id),
    ['l-explicit', 'l-legacy']
  );
});
