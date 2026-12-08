'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

test('2.2.0 uses the premium workspace header and two-row desktop layout', () => {
  assert.equal(pkg.version, '2.2.0');
  assert.match(app, /fiber-app-header/);
  assert.match(app, /fiber-header-actions/);
  assert.match(html, /grid-template-areas: "brand nav" "actions actions"/);
  assert.match(html, /fiber-mobile-nav-toggle/);
  assert.match(html, /FiberOps 2\.2\.0 — premium enterprise visual system/);
});

test('2.2.0 removes the global Quick Actions button and modal without removing task creation', () => {
  assert.doesNotMatch(app, /quick-actions-btn|openQuickActions|data-quick-action/);
  assert.match(app, /id="add-custom-task-btn"/);
  assert.match(app, /function openCreateTaskModal\(\)/);
  assert.match(app, /closest\('#add-custom-task-btn'\)/);
});

test('2.2.0 updates static asset cache keys and defines explicit light/dark tokens', () => {
  assert.match(html, /app\.js\?v=2\.2\.0\.2/);
  assert.match(html, /calendar-utils\.js\?v=2\.2\.0/);
  assert.match(html, /--fiber-page:/);
  assert.match(html, /html\[data-theme="dark"\] \{/);
  assert.match(html, /prefers-reduced-motion: reduce/);
});
