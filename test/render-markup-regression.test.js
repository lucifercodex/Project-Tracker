'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

test('boot splash writes its markup into the app root', () => {
  const match = app.match(/function renderBootSplash\(\)\s*\{([\s\S]*?)\n    \}/);
  assert.ok(match, 'renderBootSplash function exists');
  assert.match(match[1], /app\.innerHTML\s*=\s*`/);
  assert.doesNotMatch(match[1], /const pageMarkup\s*=/);
});

test('main render defines pageMarkup before using it in both render paths', () => {
  const match = app.match(/function render\(options = \{\}\)\s*\{([\s\S]*?)\n    \}\n\n    function renderJobsTab/);
  assert.ok(match, 'render function exists');
  const body = match[1];
  assert.match(body, /const pageMarkup\s*=\s*`/);
  assert.match(body, /nextTree\.innerHTML\s*=\s*pageMarkup/);
  assert.match(body, /app\.innerHTML\s*=\s*pageMarkup/);
  assert.doesNotMatch(body, /app\.innerHTML\s*=\s*`/);
});

test('render markup regression check catches the v1.3.4 undefined pageMarkup bug', () => {
  const renderStart = app.indexOf('function render(options = {})');
  const renderEnd = app.indexOf('function renderJobsTab', renderStart);
  const body = app.slice(renderStart, renderEnd);
  assert.ok(body.includes('const pageMarkup = `'));
  assert.ok(!body.includes('app.innerHTML = `'));
  assert.ok(body.includes('nextTree.innerHTML = pageMarkup'));
});
