'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
test('day/night mode persists and animates theme changes', () => {
  assert.match(app, /function applyTheme\(/);
  assert.match(app, /fiberops-theme/);
  assert.match(app, /theme-toggle-btn/);
  assert.match(html, /data-theme="dark"/);
  assert.match(html, /fiber-theme-transition/);
  const tailwindConfig = fs.readFileSync(path.join(root, 'public', 'tailwind-config.js'), 'utf8');
  assert.match(tailwindConfig, /darkMode:\s*\['selector',\s*'\[data-theme="dark"\]'\]/);
  const tailwindAt = html.indexOf('https://cdn.tailwindcss.com/3.4.17');
  const configAt = html.indexOf('/tailwind-config.js');
  assert.ok(tailwindAt >= 0 && configAt > tailwindAt, 'tailwind-config.js must run after cdn.tailwindcss.com so the CDN does not overwrite window.tailwind.config');
});
test('employees can change their own password using the authenticated password API', () => {
  assert.match(app, /function openSelfPasswordModal\(/);
  assert.match(app, /\/api\/auth\/password/);
  assert.match(app, /currentPassword/);
  assert.match(app, /confirmPassword/);
  assert.match(server, /app\.post\('\/api\/auth\/password'/);
  assert.match(server, /passwordValidationError\(newPassword\)/);
});
