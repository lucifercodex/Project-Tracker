const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const appJsPath = path.join(__dirname, '..', 'public', 'app.js');
const indexHtmlPath = path.join(__dirname, '..', 'public', 'index.html');

test('dust login/logout transitions and FiberOps Quick Links wiring exist', () => {
  const appJs = fs.readFileSync(appJsPath, 'utf8');
  const html = fs.readFileSync(indexHtmlPath, 'utf8');

  for (const token of [
    'function closeFiberQuickLinks()',
    'function renderFiberQuickLinksMarkup()',
    'function toggleFiberQuickLinks(forceState)',
    'function createDustParticles(phase, originRect, originPoint, width, height)',
    'function playDustCanvas(canvas, phase, originRect, originPoint, durationMs)',
    'function resolveDustOrigin(options, rect, width, height)',
    'function getEventPointer(event, fallbackEl)',
    'lastPointerPosition',
    '--dust-origin-x',
    '--dust-origin-y',
    'function getRandomLoginMessage(user)',
    'function getRandomLogoutMessage(user)',
    'function buildDashboardEngagementMessages(user, metrics = {})',
    'function renderDashboardGreetingPanel(user, metrics = {})',
    'function bindDashboardGreetingPanel()',
    'function stopDashboardGreetingCycle()',
    'id="dashboard-greeting-panel"',
    'async function triggerDustSwitch(renderNextFn, options = {})',
    'id="fiber-brand-quicklinks-btn"',
    'id="fiber-quicklinks-menu"',
    'class="fiber-brand-orbit"',
    "key.toLowerCase() === 'q'",
    'lucide.createIcons({ nodes: [menu] })'
  ]) {
    assert.ok(appJs.includes(token), `Missing expected JS token: ${token}`);
  }

  // Ensure zero unscoped lucide.createIcons() calls
  assert.equal(/lucide\.createIcons\s*\(\s*\)/.test(appJs), false, 'Found unscoped lucide.createIcons() call');

  // Ensure definition + 5 login/logout call sites (password, MS Auth QR bind, QR login, logout, forced logout)
  const triggerCalls = appJs.match(/triggerDustSwitch\s*\(/g) || [];
  assert.ok(triggerCalls.length >= 6, `Expected >= 6 triggerDustSwitch occurrences, found ${triggerCalls.length}`);

  for (const token of [
    '#app button.fiber-brand-mark',
    '#app .fiber-brand-orbit',
    '#app .fiber-quicklinks-popover',
    'html[data-theme="dark"] #app .fiber-quicklinks-popover',
    '.fiber-dust-overlay',
    'html[data-theme="dark"] .fiber-dust-overlay',
    '.fiber-dust-canvas',
    '.fiber-dust-ripple',
    '--dust-origin-x',
    '--dust-origin-y',
    '.fiber-dust-disintegrate',
    '.fiber-dust-reform',
    '.fiber-greeting-panel',
    'html[data-theme="dark"] #app .fiber-greeting-panel',
    'prefers-reduced-motion: reduce',
    '/app.js?v=2.4.6.36',
    'crossorigin="anonymous"'
  ]) {
    assert.ok(html.includes(token), `Missing expected HTML/CSS token: ${token}`);
  }

  for (const removed of [
    'dash-greeting-prev',
    'dash-greeting-toggle',
    'dash-greeting-next',
    'dash-greeting-progress-bar'
  ]) {
    assert.equal(appJs.includes(removed), false, `Expected removed greeting control to be absent: ${removed}`);
  }
  assert.equal(html.includes('fiber-greeting-progress'), false, 'Expected progress bar CSS to be removed');
  assert.equal(html.includes('fiber-greeting-ctrl'), false, 'Expected control button CSS to be removed');

  assert.equal(/(?:^|[;{\s])shrink\s*:/m.test(html), false, 'Found invalid CSS property shrink:');
});
