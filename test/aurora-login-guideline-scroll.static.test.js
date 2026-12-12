const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

test('2.4.5.0 uses Aurora login appearance with real FiberOps authentication', () => {
  assert.match(app, /fiber-aurora-login/);
  assert.match(app, /fiber-login-employee/);
  assert.match(app, /fiber-login-password/);
  assert.match(app, /apiRequest\('\/api\/auth\/login'/);
  assert.match(app, /fiber-login-password-toggle/);
  assert.match(app, /Contact your Administrator for a temporary password/);
  assert.doesNotMatch(app, /try: aurora|password !== 'aurora'|alex@aurora\.dev/);
  assert.match(html, /\.fiber-aurora-login/);
  assert.match(html, /fiber-aurora-ribbon/);
});

test('Guideline forms and details have independent scroll regions with sticky controls', () => {
  assert.match(app, /fiber-guideline-form__body/);
  assert.match(app, /id="guideline-save-top" type="submit" form="guideline-form"/);
  assert.match(app, /id="close-form"/);
  assert.match(app, /fiber-guideline-modal__body/);
  assert.match(html, /\.fiber-guideline-form__body[^}]*overflow-y:auto/s);
  assert.match(html, /#modal-root\s*\{\s*z-index:120 !important;/);
});

test('Jobs & Tasks no longer renders Saved Views or Save View controls', () => {
  assert.doesNotMatch(app, /id="job-list-saved-view"|id="save-job-list-view"|id="task-saved-view"|id="save-task-view"/);
  assert.doesNotMatch(app, /Saved views…|>Save View</);
  assert.match(app, /id="manage-job-columns"/);
  assert.match(app, /id="job-list-priority-filter"/);
});

test('release version and cache-busting are consistent at 2.4.5.0', () => {
  assert.equal(pkg.version, '2.4.5');
  assert.match(html, /app\.js\?v=2\.4\.5\.0/);
});
