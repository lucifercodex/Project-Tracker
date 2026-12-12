'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');
const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');

 test('all signed-in roles can save a shared job output path', () => {
  assert.match(app, /Shared Job Output Path/);
  assert.match(app, /All employees with access to this job can save and open this path/);
  assert.match(app, /async function updateJobFilePath\(/);
  assert.match(app, /Shared job output path saved for all users/);
  assert.doesNotMatch(server, /old\.outputFilePath !== job\.outputFilePath && !manager/);
  const managerActions = server.match(/const managerActions = new Set\(\[([\s\S]*?)\]\);/);
  assert.ok(managerActions, 'server manager action policy must be defined');
  assert.doesNotMatch(managerActions[1], /Job Output Path Updated/, 'output-path updates must not be manager-only');
});

test('output path can be opened as a web URL or a Windows shared path with a safe fallback', () => {
  assert.match(app, /FiberOpsOutputPath\.toOpenUrl\(raw\)/);
  assert.match(html, /output-path\.js\?v=2\.4\.4\.0/);
  assert.match(app, /function openSharedOutputPath\(/);
  assert.match(app, /data-open-output-path=/);
  assert.match(app, /data-open-output-path/);
  assert.match(app, /Copy Path or ask IT for a shared web link/);
});

test('browser loads the updated shared-output-path UI asset', () => {
  assert.match(html, /app\.js\?v=2\.4\.4\.0/);
});
