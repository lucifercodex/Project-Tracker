'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

test('2.4.0 FiberOps Horizon uses a collapsible sidebar workspace shell', () => {
  assert.equal(pkg.version, '2.4.2');
  assert.match(app, /fiber-app-header/);
  assert.match(app, /fiber-header-actions/);
  assert.match(app, /class=\"fiber-sidebar\"/);
  assert.match(app, /id=\"sidebar-collapse-toggle\"/);
  assert.match(app, /data-tab=\"\$\{item\.id\}\"/);
  assert.match(app, /id: 'dashboard', label: 'Dashboard'/);
  assert.match(app, /id: 'jobs', label: 'Jobs & Tasks'/);
  assert.match(app, /id=\"fiber-sidebar-backdrop\"/);
  assert.match(app, /id=\"mobile-nav-toggle\"/);
  assert.match(app, /id=\"theme-toggle-btn\"/);
  assert.match(app, /id=\"self-password-btn\"/);
  assert.match(app, /id=\"signout-btn\"/);
  assert.match(app, /fiber-sidebar-footer-actions/);
  assert.match(app, /fiber-sidebar-collapsed/);
  assert.match(app, /localStorage\.setItem\('fiberops-sidebar-collapsed'/);
  assert.match(app, /classList\.remove\('fiber-mobile-open'\)/);
  assert.match(html, /FiberOps Horizon — workspace shell/);
  assert.match(html, /@media \(max-width: 900px\)/);
});

test('2.4.2.0 removes the global Quick Actions button and modal without removing task creation', () => {
  assert.doesNotMatch(app, /quick-actions-btn|openQuickActions|data-quick-action/);
  assert.match(app, /id="add-custom-task-btn"/);
  assert.match(app, /function openCreateTaskModal\(\)/);
  assert.match(app, /closest\('#add-custom-task-btn'\)/);
});

test('2.4.0 updates static asset cache keys and defines explicit light/dark tokens', () => {
  assert.match(html, /app\.js\?v=2\.4\.2\.0/);
  assert.match(html, /calendar-utils\.js\?v=2\.4\.2\.0/);
  assert.match(html, /--fiber-page:/);
  assert.match(html, /html\[data-theme="dark"\] \{/);
  assert.match(html, /prefers-reduced-motion: reduce/);
});
