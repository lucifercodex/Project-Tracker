'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');

test('Jobs page has List and Card view toggles immediately before View Archived', () => {
  const index = app.indexOf('data-job-list-layout="list"');
  const archive = app.indexOf('id="toggle-archived-jobs"');
  assert.ok(index >= 0 && archive > index);
  assert.match(app, /data-job-list-layout="card"/);
  assert.match(app, /querySelectorAll\('\[data-job-list-layout\]'\)\.forEach/);
});

test('List and Card preference is persisted per employee without touching business records', () => {
  assert.match(app, /jobListDisplayMode: viewSource\.jobListDisplayMode \|\| 'list'/);
  assert.match(app, /jobListDisplayMode: state\.jobListDisplayMode \|\| 'list'/);
  assert.match(app, /saved\.jobListDisplayMode/);
  assert.match(app, /state\.jobListDisplayMode = nextMode/);
});

test('Card view preserves job open and Admin-only delete actions', () => {
  assert.match(app, /fiber-job-card-grid/);
  assert.match(app, /data-open-job="\$\{esc\(j\.id\)\}"/);
  assert.match(app, /canDeleteJobs \? `.*?data-delete-job=/s);
});

test('both themes style the job view toggle and cards', () => {
  assert.match(html, /#app \.fiber-job-card\s*\{/);
  assert.match(html, /html\[data-theme="dark"\] #app \.fiber-job-card/);
  assert.match(html, /fiber-job-view-button\.is-active/);
});
