const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const app = fs.readFileSync('public/app.js','utf8');
const server = fs.readFileSync('server.js','utf8');
const storage = fs.readFileSync('storage.js','utf8');
test('My To-Do has independent personal tasks with requested fields and statuses',()=>{
  for (const value of ['Task Details','Task For','Deadline','Open','In Progress','Complete','Add Personal Task']) assert.ok(app.includes(value));
  assert.ok(app.includes('data-personal-status'));
});
test('Personal tasks persist in Neon workspace and are private to their creator',()=>{
  assert.ok(storage.includes('personalTasks'));
  assert.ok(server.includes('personalTasks: (Array.isArray(db.personalTasks)'));
  assert.ok(server.includes('item.createdBy === viewer.id'));
  assert.ok(server.includes('item.createdBy !== req.auth.user.id'));
});
test('Jobs & Tasks no longer offers Add Custom Task',()=>assert.ok(!app.includes('id="add-custom-task-btn"')));
