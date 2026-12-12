'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');
const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');

test('Admin user directory exposes edit details without removing the account', () => {
  assert.match(app, /data-edit-user=/);
  assert.match(app, /Edit Employee Details/);
  assert.match(app, /The account ID stays unchanged\. Existing task assignments, attendance, passwords and historical activity remain linked/);
  assert.match(server, /User Details Updated/);
  assert.match(server, /Only Admin can edit employee name, employee ID or initials/);
  assert.match(server, /Employee ID already exists/);
});

test('Admin has a full-workspace Excel export action and the server protects the workbook endpoint', () => {
  assert.match(app, /id="export-workspace-excel"/);
  assert.match(app, /fetch\('\/api\/export\.xlsx'/);
  assert.match(server, /app\.get\('\/api\/export\.xlsx', requireAuth, requireRole\('Admin'\)/);
  assert.match(server, /createXlsxWorkbook\(db\)/);
  assert.match(html, /app\.js\?v=2\.4\.2\.0/);
});
