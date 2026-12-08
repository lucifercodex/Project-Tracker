'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');

test('Card view opens job details from the entire card without an Open Details button', () => {
  assert.match(app, /<article class=\"fiber-job-card[^`]*data-job-card=\"\$\{esc\(j\.id\)\}\" data-open-job=\"\$\{esc\(j\.id\)\}\" role=\"button\" tabindex=\"0\"/);
  const cardTemplateStart = app.indexOf('<article class=\"fiber-job-card');
  const cardTemplateEnd = app.indexOf('</div>`;', cardTemplateStart);
  assert.ok(cardTemplateStart >= 0 && cardTemplateEnd > cardTemplateStart);
  const cardTemplate = app.slice(cardTemplateStart, cardTemplateEnd);
  assert.doesNotMatch(cardTemplate, />Open Details</);
  assert.doesNotMatch(cardTemplate, /data-open-job=\"[^\"]+\"[^>]*>Open Details/);
  const articleEnd = cardTemplate.indexOf('</article>');
  const deleteControl = cardTemplate.indexOf('data-delete-job=');
  assert.ok(articleEnd >= 0 && deleteControl > articleEnd, 'Delete remains outside the clickable article surface');
});

test('Card delete control does not bubble into the card open action', () => {
  assert.match(app, /button\.onclick = event => \{\s*\/\/ The delete control is a separate action inside a clickable job card\.\s*event\.stopPropagation\(\);/);
  assert.match(app, /event\.target\.closest\('button, a, input, select, textarea, \[data-no-card-open\]'\)/);
});

test('Clickable job cards support Enter and Space keyboard activation', () => {
  assert.match(app, /if \(event\.target !== b \|\| \(event\.key !== 'Enter' && event\.key !== ' '\)\) return;/);
  assert.match(app, /role=\"button\" tabindex=\"0\"/);
});

test('Card hover, focus and reduced-motion styles are available in both themes', () => {
  assert.match(html, /\.fiber-job-card:hover\s*\{[\s\S]*?translateY\(-4px\)/);
  assert.match(html, /\.fiber-job-card:focus-visible/);
  assert.match(html, /html\[data-theme=\"dark\"\] #app \.fiber-job-card:hover/);
  assert.match(html, /prefers-reduced-motion: reduce[\s\S]*?\.fiber-job-card/);
});


test('Card view keeps job cards at a consistent height with a reserved team row', () => {
  assert.match(app, /fiber-job-card-team-slot/);
  assert.match(app, /fiber-job-card-team-placeholder/);
  assert.match(html, /\.fiber-job-card-grid\s*\{[\s\S]*?grid-auto-rows:\s*1fr/);
  assert.match(html, /\.fiber-job-card-shell\s*\{[\s\S]*?height:\s*100%[\s\S]*?min-height:\s*286px/);
  assert.match(html, /\.fiber-job-card\s*\{[\s\S]*?height:\s*100%[\s\S]*?min-height:\s*286px/);
});

test('Card delete button is anchored at the lower-right corner', () => {
  assert.match(app, /fiber-job-card-delete absolute right-4 bottom-4/);
  assert.match(html, /\.fiber-job-card-delete\s*\{[\s\S]*?right:\s*1rem[\s\S]*?bottom:\s*1rem/);
});
