'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const storage = fs.readFileSync(path.join(root, 'storage.js'), 'utf8');
const app = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');

 test('FiberOps includes the new branded splash and animated login progress experience', () => {
  assert.ok(fs.existsSync(path.join(root, 'public', 'assets', 'fiberops-logo.png')));
  assert.match(html, /fiberops-logo\.png/);
  assert.match(html, /fiber-boot-progress/);
  assert.match(html, /fiber-login-progress/);
  assert.match(html, /fiber-login-submit/);
  assert.match(html, /prefers-reduced-motion:\s*reduce/);
  assert.match(app, /function renderBootSplash\(/);
  assert.match(app, /function renderLoginPage\(/);
  assert.match(app, /login-progress-fill/);
});

test('authenticated employees have a personal To-Do page derived only from their assigned tasks', () => {
  assert.match(app, /\{ id: 'todo', label: 'My To-Do'/);
  assert.match(app, /function getMyTodoTasks\(/);
  assert.match(app, /task\.assignedTo === user\.id/);
  assert.match(app, /function renderTodoTab\(/);
  assert.match(app, /data-open-todo-task/);
  assert.match(app, /Personal completion/);
});

test('assignment notifications are persisted and delivered only to the assigned employee', () => {
  assert.match(storage, /assignmentNotifications: \[\]/);
  assert.match(server, /app\.get\('\/api\/my\/assignment-notifications'/);
  assert.match(server, /app\.post\('\/api\/my\/assignment-notifications\/ack'/);
  assert.match(server, /pendingAssignmentNotifications\(db, socket\.data\.user\.id\)/);
  assert.match(server, /socket\.data\.user\.id === notification\.userId/);
  assert.match(server, /emitAssignmentNotifications\(newAssignmentNotifications\)/);
  assert.match(app, /socket\.on\('assignment:notifications'/);
  assert.match(app, /Open My To-Do/);
  assert.match(app, /api\/my\/assignment-notifications\/ack/);
});

test('new asset cache version is 2.4.0 and the generated logo is served from same origin', () => {
  assert.match(html, /app\.js\?v=2\.4\.0\.1/);
  assert.match(html, /output-path\.js\?v=2\.4\.0\.1/);
  assert.match(app, /src="\/assets\/fiberops-logo\.png"/);
});
