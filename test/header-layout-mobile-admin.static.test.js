'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');

test('Admin user directory exposes labeled cells for the phone card layout', () => {
  assert.match(app, /class="fiber-admin-user-directory/);
  assert.match(app, /class="fiber-admin-user-table/);
  for (const label of ['User Name', 'Employee ID', 'Initials', 'Account Role', 'Shift', 'Login Access', 'Actions']) {
    assert.ok(app.includes(`data-label="${label}"`), `missing mobile data label ${label}`);
  }
  assert.match(html, /@media \(max-width:\s*760px\)[\s\S]*fiber-admin-user-table tbody tr[\s\S]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(html, /fiber-admin-user-table tbody td::before[\s\S]*content:\s*attr\(data-label\)/);
  assert.match(html, /#create-user-form > \.grid\.grid-cols-2\s*\{\s*grid-template-columns:\s*minmax\(0,\s*1fr\)\s*!important/);
});

test('phone header has a dedicated row for search and a separate top row for non-overlapping controls', () => {
  assert.match(html, /:root\s*\{\s*--horizon-header-height:\s*100px;\s*\}[\s\S]*grid-template-rows:\s*48px 36px\s*!important/);
  assert.match(html, /grid-template-areas:\s*"brand actions"\s+"search search"\s*!important/);
  assert.match(html, /@media \(max-width:\s*560px\)[\s\S]*--horizon-header-height:\s*96px/);
  assert.match(html, /@media \(max-width:\s*360px\)/);
  assert.match(html, /#app \.fiber-header-actions > button\s*\{\s*flex:\s*0 0 auto\s*!important/);
});


test('mobile sidebar keeps navigation groups vertical and personal controls below navigation', () => {
  assert.match(html, /@media \(max-width:\s*900px\)[\s\S]*fiber-sidebar > \.fiber-app-nav[\s\S]*order:\s*1\s*!important/);
  assert.match(html, /fiber-sidebar > \.fiber-app-nav[\s\S]*flex-direction:\s*column\s*!important/);
  assert.match(html, /fiber-sidebar > \.fiber-app-nav[\s\S]*flex-wrap:\s*nowrap\s*!important/);
  assert.match(html, /fiber-sidebar > \.fiber-app-nav > \.fiber-nav-group[\s\S]*width:\s*100%\s*!important/);
  assert.match(html, /fiber-sidebar > \.fiber-sidebar-footer[\s\S]*order:\s*2\s*!important/);
  assert.match(html, /fiber-sidebar-footer-actions[\s\S]*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)\s*!important/);
});
