'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');

test('search rerender helper restores focus, caret, selection direction and scroll', () => {
  assert.match(app, /function renderKeepingInputFocus\(inputId, sourceInput\)/);
  assert.match(app, /const wasFocused = Boolean\(sourceInput && document\.activeElement === sourceInput\)/);
  assert.match(app, /replacement\.focus\(\{ preventScroll: true \}\)/);
  assert.match(app, /replacement\.setSelectionRange\(/);
  assert.match(app, /window\.scrollTo\(scrollX, scrollY\)/);
});

test('task search filters in place while job and personal todo search retain focus on rerender', () => {
  assert.match(app, /todoSearch\.oninput = event => \{ state\.todoSearchQuery = event\.target\.value; renderKeepingInputFocus\('todo-search-input', event\.currentTarget\); \}/);
  assert.match(app, /jobSearchInp\.oninput = \(e\) => \{ state\.jobSearchQuery = e\.target\.value; renderKeepingInputFocus\('job-search-input', e\.currentTarget\); \}/);
  const taskHandler = app.match(/const searchInp = document\.getElementById\('task-search-input'\);([\s\S]*?)const catSel/);
  assert.ok(taskHandler);
  assert.match(taskHandler[1], /state\.searchQuery = e\.currentTarget\.value/);
  assert.match(taskHandler[1], /applyTaskSearchFilter\(state\.searchQuery\)/);
  assert.doesNotMatch(taskHandler[1], /render\(/);
});

test('search fields disable browser autocomplete and remain searchable inputs', () => {
  for (const id of ['task-search-input', 'job-search-input', 'todo-search-input']) {
    const match = app.match(new RegExp('id="' + id + '"[^>]*'));
    assert.ok(match, `${id} exists`);
    assert.match(match[0], /type="search"/);
    assert.match(match[0], /autocomplete="off"/);
  }
});
