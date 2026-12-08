const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');

 test('Admin user directory and shift assignment controls display shift names only', () => {
  assert.equal((app.match(/\$\{SHIFTS\[st\]\.name\}/g) || []).length, 3,
    'create-user, user-directory, and edit-user shift selectors should all show names only');
  assert.equal((app.match(/\$\{SHIFTS\[st\]\.label\}/g) || []).length, 0,
    'Admin Panel shift selectors must not render time-range labels');
  assert.match(app, /data-assign-shift=/);
  assert.ok(app.includes('<option value="${st}">${SHIFTS[st].name}</option>'));
});

test('shift schedules retain their underlying start, end, and hours values', () => {
  for (const value of ["start: '06:30'", "end: '14:30'", "start: '09:30'", "end: '19:00'", "start: '14:20'", "end: '22:30'", "start: '22:30'", "end: '06:30'"]) {
    assert.ok(app.includes(value), `missing schedule value ${value}`);
  }
  assert.match(app, /shiftInfo\.label/);
});
