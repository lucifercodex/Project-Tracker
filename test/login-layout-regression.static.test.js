'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');

test('boot, setup, login and set-password screens opt out of the Horizon workspace grid', () => {
  assert.match(app, /function preparePublicAppLayout\(\)[\s\S]*?classList\.add\('fiber-public-page'\)/);
  for (const name of ['renderBootSplash', 'renderSetupPage', 'renderLoginPage', 'renderSetPasswordPage']) {
    const start = app.indexOf(`function ${name}(`);
    assert.ok(start >= 0, `${name} should exist`);
    const body = app.slice(start, app.indexOf('\n    function ', start + 10) > -1 ? app.indexOf('\n    function ', start + 10) : start + 5000);
    assert.match(body, /preparePublicAppLayout\(\)/, `${name} should activate full-width public layout`);
  }
  assert.match(app, /app\.classList\.remove\('fiber-public-page'\);[\s\S]{0,180}fiber-sidebar-collapsed/,
    'authenticated workspace rendering must restore the Horizon shell');
});

test('Aurora login uses a full-width public root and responsive centered card', () => {
  assert.match(html, /#app\.fiber-public-page\s*\{[^}]*display:\s*block\s*!important;[^}]*grid-template-columns:\s*none\s*!important;[^}]*grid-template-rows:\s*none\s*!important;/s);
  assert.match(app, /class=\"fiber-aurora-login\"/);
  assert.match(app, /class=\"fiber-orbis-card\"/);
  assert.match(html, /\.fiber-orbis-card\s*\{[^}]*width:\s*min\(100%,\s*880px\)/s);
  assert.match(html, /@media\s*\(max-width:\s*820px\)[\s\S]*?\.fiber-orbis-card/);
});

test('Aurora login keeps Employee ID, password, show/hide and fluid input behavior on mobile', () => {
  assert.match(app, /name=\"employeeId\" required autocomplete=\"username\"/);
  assert.match(app, /name=\"password\" type=\"password\" required autocomplete=\"current-password\"/);
  assert.match(app, /fiber-login-password-toggle/);
  assert.match(app, /fiber-aurora-input-wrap/);
  assert.match(html, /\.fiber-aurora-input-wrap input\s*\{[^}]*width:\s*100%[^}]*min-width:\s*0/s);
});
