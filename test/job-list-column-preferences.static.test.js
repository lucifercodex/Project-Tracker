'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');
const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const storage = fs.readFileSync(path.join(root, 'storage.js'), 'utf8');
const backup = fs.readFileSync(path.join(root, 'backup-validation.js'), 'utf8');

test('Jobs List View exposes separate Project, Location, HUB, INFINIUM and CLLI columns', () => {
  for (const id of ['project', 'location', 'hub', 'infinium', 'clli']) assert.match(app, new RegExp(`id: '${id}'`));
  assert.match(app, /JOB_LIST_COLUMN_DEFAULT_VISIBLE = \['project','location','hub','infinium','clli'/);
  assert.match(app, /data-job-column="\$\{id\}"/);
  assert.match(app, /renderJobListCell\(id, job, metrics, canDeleteJobs\)/);
});

test('Column manager supports visibility, drag-and-drop reorder and keyboard/touch move controls', () => {
  assert.match(app, /id="manage-job-columns"/);
  assert.match(app, /Customize Job Columns/);
  assert.match(app, /draggable="true" data-job-column-item/);
  assert.match(app, /addEventListener\('dragstart'/);
  assert.match(app, /addEventListener\('dragover'/);
  assert.match(app, /addEventListener\('drop'/);
  assert.match(app, /data-job-column-move="up"/);
  assert.match(app, /data-job-column-move="down"/);
  assert.match(app, /data-job-column-visible/);
});

test('Column preferences are saved to the signed-in account on the server, not only local storage', () => {
  assert.match(app, /apiRequest\('\/api\/me\/preferences\/jobs-list-columns'/);
  assert.match(app, /serverState\.viewPreferences\.jobsListColumns/);
  assert.match(app, /saved to your account/);
  assert.match(server, /app\.put\('\/api\/me\/preferences\/jobs-list-columns', requireAuth/);
  assert.match(server, /db\.userPreferences\[actor\.id\] =/);
  assert.match(server, /viewPreferences: viewer && db\.userPreferences/);
});

test('Server validates column identifiers and always keeps Project and Actions visible', () => {
  assert.match(server, /const JOB_LIST_COLUMN_IDS = \['project',\s*'location',\s*'hub',\s*'infinium',\s*'clli',\s*'dueDate',\s*'priority',\s*'status',\s*'progress',\s*'team',\s*'actions'\]/);
  assert.match(server, /!visible\.includes\('project'\) \|\| !visible\.includes\('actions'\)/);
  assert.match(server, /new Set\(order\)\.size !== JOB_LIST_COLUMN_IDS\.length/);
});

test('Per-user preferences survive storage normalization and full-workspace backup validation', () => {
  assert.match(storage, /userPreferences: \{\}/);
  assert.match(storage, /if \(!db\.userPreferences \|\| typeof db\.userPreferences !== 'object'/);
  assert.match(backup, /Backup contains invalid Jobs & Tasks column preferences/);
  assert.match(backup, /view preferences for an unavailable employee account/);
});


test("removing a user also removes only that user's saved Jobs & Tasks column preferences", () => {
  const deletion = server.slice(server.indexOf("app.delete('/api/users/:id'"), server.indexOf("app.delete('/api/jobs/:id'"));
  assert.match(deletion, /delete db\.userPreferences\[target\.id\]/);
  assert.match(deletion, /db\.notifications = \(db\.notifications \|\| \[\]\)\.filter\(item => item\.userId !== target\.id\)/);
});
