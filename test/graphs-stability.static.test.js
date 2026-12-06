'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

test('Monitoring charts use fixed responsive canvas containers', () => {
  assert.match(app, /fiber-chart-canvas-wrap/);
  assert.match(html, /\.fiber-chart-canvas-wrap[\s\S]*height:\s*clamp\(/);
  assert.match(html, /\.fiber-chart-canvas-wrap canvas[\s\S]*height:\s*100%\s*!important/);
});

test('Charts animate on deliberate dashboard entry but respect reduced-motion settings', () => {
  assert.match(app, /function initDashboardCharts\(\{ animate = true \} = \{\}\)/);
  assert.match(app, /const animateCharts = Boolean\(animate && !reduceMotion\)/);
  assert.match(app, /duration:\s*1050/);
  assert.match(app, /easing:\s*'easeOutQuart'/);
  assert.match(app, /prefers-reduced-motion:\s*reduce/);
  assert.match(app, /animateRotate:\s*true/);
  assert.match(app, /animateScale:\s*true/);
});

test('Live refresh and theme updates remain non-animated to prevent jitter', () => {
  assert.match(app, /chart\.update\('none'\)/);
  assert.match(app, /previous\.update\('none'\)/);
  assert.match(app, /resize:\s*\{\s*animation:\s*\{\s*duration:\s*0\s*\}\s*\}/);
  assert.match(app, /initDashboardCharts\(\{ animate: !preserveDashboardCharts \}\)/);
});

test('High-DPI chart rendering is capped and doughnut hover does not shift layout', () => {
  assert.match(app, /devicePixelRatio:\s*Math\.min\(2,/);
  assert.match(app, /hoverOffset:\s*0/);
  assert.match(app, /radius:\s*'94%'/);
});

test('Graph stability test is included in validation scripts', () => {
  assert.match(pkg.scripts.check, /graphs-stability\.static\.test\.js/);
  assert.match(pkg.scripts['test:unit'], /graphs-stability\.static\.test\.js/);
});

test('Live dashboard sync preserves existing chart panels and updates datasets in place', () => {
  assert.match(app, /render\(\{ preserveCharts: state\.activeTab === 'dashboard' \}\)/);
  assert.match(app, /function render\(options = \{\}\)/);
  assert.match(app, /const preserveDashboardCharts = Boolean\(options\.preserveCharts/);
  assert.match(app, /nextPanel\.replaceWith\(currentPanel\)/);
  assert.match(app, /previous\.data = data/);
  assert.match(app, /previous\.update\('none'\)/);
});
