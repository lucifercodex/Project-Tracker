'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const app = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');

test('job deletion is admin-only, explicit, audited and reflected in the UI', () => {
  assert.match(server, /app\.delete\('\/api\/jobs\/:id',\s*requireAuth,\s*requireRole\('Admin'\)/);
  assert.match(server, /confirmation !== job\.projectNumber/);
  assert.match(server, /'Job Deleted'/);
  assert.match(server, /job\.tasks\.length/);
  assert.match(server, /db\.jobs\.splice\(jobIndex, 1\)/);
  assert.match(server, /io\.emit\('state:sync', next\)/);

  assert.match(app, /function openDeleteJobModal\(job\)/);
  assert.match(app, /current\.role !== 'Admin'/);
  assert.match(app, /data-delete-job=/);
  assert.match(app, /id="delete-job-btn"/);
  assert.match(app, /method: 'DELETE'/);
  assert.match(app, /confirmation: input\.value\.trim\(\)/);
  assert.match(app, /Activity history was retained/);
});

test('visual transitions are accessible and the page cache version is updated', () => {
  assert.match(html, /fiber-page-in/);
  assert.match(html, /fiber-modal-in/);
  assert.match(html, /fiber-toast-in/);
  assert.match(html, /prefers-reduced-motion:\s*reduce/);
  assert.match(html, /app\.js\?v=1\.2\.2/);
});
