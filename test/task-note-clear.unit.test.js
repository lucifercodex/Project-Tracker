'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { requiredTaskAuditActions } = require('../task-audit');
const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');

const base = { status: 'Not Started', assignedTo: 'employee-1', filePath: '', note: 'Please verify the basemap' };

test('clearing an existing note requires its own audit action', () => {
  assert.deepEqual(requiredTaskAuditActions(base, { ...base, note: '' }, 'employee-1'), ['Task Note Cleared']);
});

test('adding or replacing a note keeps the existing status audit convention', () => {
  assert.deepEqual(requiredTaskAuditActions({ ...base, note: '' }, base, 'employee-1'), ['Task Status Updated']);
  assert.deepEqual(requiredTaskAuditActions(base, { ...base, note: 'Updated note' }, 'employee-1'), ['Task Status Updated']);
});

test('task status changes retain their normal audit action even when note content is present', () => {
  assert.deepEqual(requiredTaskAuditActions(base, { ...base, status: 'In Progress' }, 'employee-1'), ['Task Status Updated']);
});

test('server accepts Task Note Cleared only when a previous note is actually removed', () => {
  assert.match(server, /'Task Note Cleared'/);
  assert.match(server, /Boolean\(String\(previousTask\.note \|\| ''\)\.trim\(\)\) && !String\(nextTask\.note \|\| ''\)\.trim\(\)/);
  assert.match(server, /Clearing a task note requires preserving the previous note in Activity Log/);
});

test('task detail renders a permission-aware Clear Note action with a confirmation step', () => {
  assert.match(app, /data-clear-task-note=/);
  assert.match(app, /canRevert \|\| \(t\.assignedTo === u\.id && !t\.locked\)/);
  assert.match(app, /function clearTaskNote\(jobId, taskId\)/);
  assert.match(app, /Clear task note\?/);
  assert.match(app, /Its previous text will remain in the append-only Activity Log/);
  assert.match(app, /logActivity\('Task Note Cleared'/);
  assert.match(app, /button\.onclick = \(\) => clearTaskNote/);
  assert.match(html, /app\.js\?v=2\.4\.3\.0/);
});
