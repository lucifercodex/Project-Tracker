'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
const excel = fs.readFileSync(path.join(root, 'excel-export.js'), 'utf8');
const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

test('Employee source state and all employee lists use case-insensitive alphabetical order', () => {
  assert.match(app, /users:\s*usersSortedByName\(Array\.isArray\(serverState\.users\)/);
  assert.match(app, /function usersSortedByName/);
  assert.match(app, /sensitivity: 'base'/);
  assert.match(app, /usersSortedByName\(\)\.map\(usr/);
});

test('Guidelines display individually by default and offer explicit None, City, County and State grouping', () => {
  assert.match(app, /guidelineGroupBy:\s*'none'/);
  assert.match(app, /\['none', 'None'\], \['city', 'City'\], \['county', 'County'\], \['state', 'State'\]/);
  assert.match(app, /function guidelinesSortedByName/);
  assert.match(app, /if \(groupBy === 'none'\)\s*\{\s*cards = items\.map\(guidelineCard\)/);
  assert.match(app, /data-guideline-group/);
});

test('Guideline edit and save actions are placed in the modal header', () => {
  assert.match(app, /data-guideline-edit=\"\$\{esc\(g\.id\)\}\"/);
  assert.match(app, /id=\"guideline-save-top\" type=\"submit\" form=\"guideline-form\"/);
  assert.doesNotMatch(app, /fiber-guideline-form__footer/);
});

test('Current Work sidebar tab groups active work by employee and opens related job details', () => {
  assert.match(app, /id: 'current-work', label: 'Current Work'/);
  assert.match(app, /state\.activeTab === 'current-work' \? renderCurrentWorkTab\(\)/);
  assert.match(app, /function renderCurrentWorkTab\(\)/);
  assert.match(app, /managerView = \['Admin', 'Moderator'\]/);
  assert.match(app, /data-current-work-open-job/);
  assert.match(app, /active assigned tasks/i);
});

test('Full Excel workspace export includes every guideline field and metadata', () => {
  assert.match(excel, /name: 'Guidelines'/);
  assert.match(excel, /guidelineKnownFields/);
  assert.match(excel, /guidelineExtraFields/);
  assert.match(excel, /requirements/);
  assert.match(excel, /createdBy/);
  assert.match(server, /guidelineBackupEnvelope\(db\.guidelines, 'fiberops-guidelines-export'\)/);
});

test('release asset versions and package metadata are 2.4.5', () => {
  assert.equal(pkg.version, '2.4.5');
  assert.match(html, /app\.js\?v=2\.4\.5\.0/);
});
