'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const html = read('public/index.html');
const script = read('public/processing-indicator.js');
const sw = read('public/sw.js');
const pkg = JSON.parse(read('package.json'));

test('FiberOps 2.4.4 loads a shared processing indicator before the application on every page', () => {
  assert.equal(pkg.version, '2.4.4');
  assert.ok(html.indexOf('processing-indicator.js?v=2.4.4.0') < html.indexOf('app.js?v=2.4.4.0'));
  assert.match(script, /indicator\.id = 'fiber-processing-indicator'/);
  assert.match(html, /\.fiber-processing-indicator\.is-visible/);
  assert.match(html, /html\[data-theme="dark"\] \.fiber-processing-indicator/);
  assert.match(html, /z-index:\s*140/);
  assert.match(sw, /fiberops-shell-v2\.4\.4\.0/);
});

test('The indicator acknowledges pointer, keyboard and form actions without blocking the UI', () => {
  assert.match(script, /document\.addEventListener\('click'/);
  assert.match(script, /document\.addEventListener\('keydown'/);
  assert.match(script, /isGlobalSearchShortcut/);
  assert.match(script, /th\.fiber-sortable-header/);
  assert.match(script, /document\.addEventListener\('submit'/);
  assert.match(script, /document\.addEventListener\('change'/);
  assert.match(html, /pointer-events:\s*none/);
  assert.match(html, /prefers-reduced-motion:\s*reduce/);
});

test('User-initiated API activity keeps the indicator active and releases it on completion', () => {
  assert.match(script, /USER_ACTION_WINDOW_MS = 10000/);
  assert.match(script, /const isApiRequest = .*test\(requestUrl\)/);
  assert.match(script, /Promise\.resolve\(request\)\.finally\(finish\)/);
  assert.match(script, /activeRequests = Math\.max\(0, activeRequests - 1\)/);
  assert.match(script, /window\.FiberProcessing = Object\.freeze/);
});
