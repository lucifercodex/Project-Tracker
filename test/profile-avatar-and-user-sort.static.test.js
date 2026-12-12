'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');
const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');

test('initials validation accepts dotted initials and keeps the four-character limit', () => {
  assert.ok(server.includes("/^(?=.{1,4}$)[A-Z0-9]+(?:\\.[A-Z0-9]+)*$/"));
  assert.ok(app.includes('maxlength="4" pattern="[A-Za-z0-9]+(\\\\.[A-Za-z0-9]+)*"'));
  assert.ok(server.includes('A.M'));
});

test('profile offers twenty selectable 3D avatars and a reset to initials', () => {
  assert.match(app, /length: 10.*male-/s);
  assert.match(app, /length: 10.*female-/s);
  assert.match(app, /Choose Your 3D Avatar/);
  assert.match(app, /Use Initials/);
  assert.match(app, /profile-avatar-action/);
  assert.match(server, /allowedAvatars/);
  assert.match(server, /You can only change your own avatar/);
});

test('user directory and shift assignments use case-insensitive alphabetical sorting', () => {
  assert.match(app, /function usersSortedByName/);
  assert.match(app, /usersSortedByName\(\)\.map\(usr/);
  assert.match(app, /sensitivity: \'base\'/);
});

test('web asset cache keys identify the v2.4.4 release', () => {
  assert.match(html, /app\.js\?v=2\.4\.4\.0/);
});
