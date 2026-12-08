'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');

test('Horizon header uses one desktop row with brand, centered search and right-side controls', () => {
  const searchSlot = app.indexOf('class="fiber-header-search-slot"');
  const searchButton = app.indexOf('id="global-search-btn"');
  const actionGroup = app.indexOf('class="fiber-header-actions flex items-center gap-2 min-w-0"');
  const bellButton = app.indexOf('id="notification-center-btn"');
  const exportButton = app.indexOf('id="export-workspace-excel"');
  const punchButton = app.indexOf('id="punch-btn"');
  const profileButton = app.indexOf('id="switch-user-btn"');
  assert.ok(searchSlot >= 0 && searchButton > searchSlot, 'center search slot and button should exist');
  assert.ok(actionGroup > searchButton, 'right action group should follow the centered search slot');
  assert.ok(bellButton > actionGroup && exportButton > bellButton && punchButton > exportButton && profileButton > punchButton,
    'bell, export, punch and avatar controls should remain grouped in the right header section');
  assert.match(html, /grid-template-areas:\s*"brand search actions"\s*!important/);
  assert.match(html, /grid-template-columns:\s*minmax\(190px,\s*1fr\)\s+minmax\(220px,\s*300px\)\s+minmax\(330px,\s*1fr\)\s*!important/);
  assert.match(html, /\.fiber-header-search-slot\s*\{[^}]*position:\s*relative\s*!important/s);
  assert.match(html, /grid-area:\s*actions\s*!important/);
  assert.ok(html.includes('grid-template-areas: "brand actions" "search search" !important;'));
});

test('My To-Do hero heading remains white in Light and Dark themes', () => {
  assert.match(app, /<h2 class="text-2xl sm:text-3xl font-bold mt-1">My To-Do List<\/h2>/);
  assert.match(html, /#app \.fiber-app-main \.fiber-todo-hero h2\s*\{\s*color:\s*#ffffff\s*!important;\s*\}/);
});
