'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');

test('task search filters mounted rows without a full application render', () => {
  const handler = app.match(/const searchInp = document\.getElementById\('task-search-input'\);([\s\S]*?)const catSel/);
  assert.ok(handler, 'task search handler is present');
  assert.match(handler[1], /applyTaskSearchFilter\(state\.searchQuery\)/);
  assert.doesNotMatch(handler[1], /render\(/);
  assert.match(app, /function applyTaskSearchFilter\(query\)/);
  assert.match(app, /row\.classList\.toggle\('hidden', !visible\)/);
});

test('task rows expose searchable task text and categories update visible counts', () => {
  assert.match(app, /data-task-search="\$\{esc\(\[t\.name, t\.subgroup, t\.category, t\.status, t\.filePath, t\.note, t\.priority/);
  assert.match(app, /data-task-category-card/);
  assert.match(app, /data-task-category-count/);
  assert.match(app, /task-search-empty-state/);
});

test('task search and filters use stable equal-height responsive control geometry', () => {
  assert.match(app, /fiber-task-filters/);
  assert.match(app, /fiber-task-search-input/);
  assert.match(app, /fiber-task-filter-select/);
  assert.match(html, /grid-template-columns: minmax\(0, 1fr\) minmax\(150px, 190px\) minmax\(150px, 190px\)/);
  assert.match(html, /height: 40px/);
  assert.match(html, /@media \(max-width: 520px\)/);
  assert.match(html, /grid-template-columns: minmax\(0, 1fr\)/);
});

test('task row controls switch to aligned grid on narrower windows', () => {
  assert.match(html, /\.fiber-task-row-controls\s*\{[\s\S]*?grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
  assert.match(html, /\.fiber-task-path-input\s*\{[\s\S]*?min-width: 0/);
});

test('asset cache bust uses the current release version', () => {
  assert.match(html, /app\.js\?v=2\.4\.0\.1/);
  assert.match(html, /output-path\.js\?v=2\.4\.0\.1/);
});
