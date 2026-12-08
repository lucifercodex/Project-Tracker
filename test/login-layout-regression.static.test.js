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

test('login layout has full-width root reset and explicit responsive columns', () => {
  assert.match(html, /#app\.fiber-public-page\s*\{[^}]*display:\s*block\s*!important;[^}]*grid-template-columns:\s*none\s*!important;[^}]*grid-template-rows:\s*none\s*!important;/s);
  assert.match(html, /#app\.fiber-public-page\s*>\s*\.fiber-login-shell\s*>\s*\.fiber-login-layout\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1\.15fr\)\s+minmax\(340px,\s*\.85fr\)/s);
  assert.match(html, /@media\s*\(max-width:\s*1023px\)[\s\S]*?#app\.fiber-public-page\s*>\s*\.fiber-login-shell\s*>\s*\.fiber-login-layout[\s\S]*?minmax\(0,\s*460px\)/);
  assert.match(html, /@media\s*\(max-width:\s*520px\)[\s\S]*?padding:\s*68px 14px 20px/);
});

test('mobile login branding and input fields remain visible and fluid', () => {
  assert.match(app, /fiber-login-mobile-brand flex items-center gap-3 mb-8 lg:hidden/);
  assert.match(html, /#app\.fiber-public-page \.fiber-login-mobile-brand\s*\{\s*display:\s*none\s*!important;\s*\}/);
  assert.match(html, /#app\.fiber-public-page \.fiber-login-input-wrap input\s*\{[^}]*width:\s*100%[^}]*min-width:\s*0/s);
  assert.match(html, /#app\.fiber-public-page \.fiber-login-mobile-brand\s*\{\s*display:\s*flex\s*!important;\s*\}/);
});
