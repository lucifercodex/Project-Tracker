'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');

test('Horizon header places search in a centered slot and other controls in the right action group', () => {
  const searchSlot = app.indexOf('class="fiber-header-search-slot"');
  const searchButton = app.indexOf('id="global-search-btn"');
  const actionGroup = app.indexOf('class="fiber-header-actions flex items-center gap-2 min-w-0"');
  const inboxButton = app.indexOf('id="notification-center-btn"');
  assert.ok(searchSlot >= 0 && searchButton > searchSlot, 'center search slot and button should exist');
  assert.ok(actionGroup > searchButton, 'right action group should follow the centered search slot');
  assert.ok(inboxButton > actionGroup, 'Inbox should remain in the right action group');
  assert.match(html, /\.fiber-header-search-slot\s*\{[^}]*position:\s*absolute;[^}]*left:\s*50%/s);
  assert.match(html, /#app \.fiber-header-actions\s*\{[^}]*justify-content:\s*flex-end/s);
  assert.match(html, /@media \(max-width: 900px\)/);
  assert.match(html, /@media \(max-width: 420px\)/);
});

test('My To-Do hero heading remains white in Light and Dark themes', () => {
  assert.match(app, /<h2 class="text-2xl sm:text-3xl font-bold mt-1">My To-Do List<\/h2>/);
  assert.match(html, /#app \.fiber-app-main \.fiber-todo-hero h2\s*\{\s*color:\s*#ffffff\s*!important;\s*\}/);
});
