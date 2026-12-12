'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');
const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');

test('twenty 3D avatar assets and presets are wired into the picker', () => {
  const assets = path.join(root, 'public', 'assets', 'avatars');
  assert.equal(fs.readdirSync(assets).filter(name => name.endsWith('.webp')).length, 20);
  assert.match(app, /Array\.from\(\{ length: 10 \}.*male-/s);
  assert.match(app, /Array\.from\(\{ length: 10 \}.*female-/s);
  assert.match(app, /Choose Your 3D Avatar/);
  assert.match(app, /20 custom 3D avatars/);
  assert.match(server, /length: 10.*male-/s);
  assert.match(server, /length: 10.*female-/s);
});

test('assigned avatars appear beside tasks with assignee-name hover and focus tooltip', () => {
  assert.match(app, /function taskAssigneeMarkup/);
  assert.match(app, /data-task-assignee=/);
  assert.match(app, /role="tooltip"/);
  assert.match(app, /group-hover:opacity-100/);
  assert.match(app, /title="\$\{esc\(name\)\}"/);
  assert.match(app, /taskAssigneeMarkup\(t, 'w-8 h-8'\)/);
  assert.match(app, /taskAssigneeMarkup\(task, 'w-8 h-8'\)/);
});

test('job cards show assigned team avatars and release cache key is updated', () => {
  assert.match(app, /function jobAssigneeAvatarsMarkup/);
  assert.match(app, /jobAssigneeAvatarsMarkup\(j\)/);
  assert.match(html, /app\.js\?v=2\.4\.2\.0/);
});
