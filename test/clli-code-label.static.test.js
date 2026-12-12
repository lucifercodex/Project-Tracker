'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');
const guidelines = fs.readFileSync(path.join(root, 'guidelines.js'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'public/sw.js'), 'utf8');

test('Guidelines use CLLI Code label in edit form and detail view', () => {
  assert.match(app, /\['CLLI Code', g\.coArea\]/);
  assert.match(app, /\['coArea', 'CLLI Code'\]/);
  assert.doesNotMatch(app, /CO Area/);
});

test('CLLI Code label preserves existing Neon field compatibility', () => {
  assert.match(guidelines, /'coArea'/);
  assert.equal(pkg.version, '2.4.5');
  assert.match(html, /app\.js\?v=2\.4\.5\.0/);
  assert.match(sw, /fiberops-shell-v2\.4\.5\.0/);
});
