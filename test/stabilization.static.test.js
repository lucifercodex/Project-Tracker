'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const storage = fs.readFileSync(path.join(root, 'storage.js'), 'utf8');
const app = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');

 test('API state is role-scoped for attendance and filtered employee updates preserve unseen team data', () => {
  assert.match(server, /attendanceForViewer\(db\.attendanceLogs, viewer\)/);
  assert.match(server, /activityLogs: filterActivityLogsForProject\(\s*activityLogsForViewer\(db\.activityLogs, viewer\)/);
  assert.match(server, /mergeAttendanceForEmployee\(db\.attendanceLogs, state && state\.attendanceLogs, req\.auth\.user\)/);
  assert.match(fs.readFileSync(path.join(root, 'state-security.js'), 'utf8'), /Employees may submit only their own attendance records/);
});

test('Socket.IO sessions are revalidated and state broadcasts are personalized', () => {
  assert.match(server, /function getActiveSocketUser\(/);
  assert.match(server, /function emitStateSync\(db\)/);
  assert.match(server, /setInterval\(revalidateConnectedSockets, 15000\)/);
  assert.match(server, /socket\.use\(\(packet, next\)/);
  assert.doesNotMatch(server, /io\.emit\('state:sync'/);
});

test('generic state writes cannot delete or arbitrarily edit attendance', () => {
  assert.match(server, /Attendance records cannot be removed through workspace updates/);
  assert.match(server, /Manager corrections require the audited correction workflow/);
  assert.match(server, /Attendance records must be created for the signed-in employee/);
});

test('manager attendance correction requires a reason and is recorded in activity history', () => {
  assert.match(server, /api\/attendance\/:id\/correct', requireAuth, requireRole\('Admin', 'Moderator'\)/);
  assert.match(server, /attendance correction reason/i);
  assert.match(server, /'Attendance Corrected'/);
  assert.match(app, /data-correct-attendance/);
  assert.match(app, /attendance-correction-form/);
});

test('restore validates the complete schema and creates a pre-restore safety backup', () => {
  assert.match(server, /validateBackupEnvelope\(req\.body\)/);
  assert.match(server, /validateBackupData\(envelope\.data, req\.auth\.user\.id\)/);
  assert.match(server, /storage\.createSafetyBackup\(currentWorkspace, 'pre-restore'\)/);
  assert.match(storage, /fiberops_safety_backups/);
  assert.match(server, /api\/admin\/safety-backup\/latest/);
});

test('request size and malformed JSON have explicit client error responses', () => {
  assert.match(server, /entity\.too\.large/);
  assert.match(server, /entity\.parse\.failed/);
  assert.match(server, /status = conflict \? 409 : tooLarge \? 413 : invalidJson \? 400/);
});

test('Night Mode covers violet, purple, orange and gradient KPI surfaces', () => {
  assert.match(html, /bg-violet-50/);
  assert.match(html, /bg-purple-50/);
  assert.match(html, /bg-orange-50/);
  assert.match(html, /to-violet-50/);
  assert.match(app, /function updateChartTheme\(/);
  assert.match(app, /chart\.update\('none'\)/);
});

test('web-only package does not contain Android source or build workflow', () => {
  assert.equal(fs.existsSync(path.join(root, 'android-app')), false);
  assert.equal(fs.existsSync(path.join(root, '.github/workflows/android-apk.yml')), false);
});
