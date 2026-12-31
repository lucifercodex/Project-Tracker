'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const appJs = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');
const projectsJs = fs.readFileSync(path.join(root, 'public', 'projects.js'), 'utf8');
const indexHtml = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
const swJs = fs.readFileSync(path.join(root, 'public', 'sw.js'), 'utf8');

test('Top header and profile dropdown omit redundant Help buttons while sidebar keeps proper Administration label', () => {
  assert.doesNotMatch(appJs, /id="header-help-btn"/);
  assert.doesNotMatch(appJs, /id="header-help-open-badge"/);
  assert.doesNotMatch(appJs, /bindShellOnce\('header-help-btn'/);
  assert.match(appJs, /label:\s*\(canManageUsers \|\| canManageShifts\)\s*\?\s*'Administration'\s*:\s*'Activity'/);
  assert.match(appJs, /id="profile-menu-personalization"/);
  assert.doesNotMatch(appJs, /id="profile-menu-help"/);
});

test('Help Guide covers User, Moderator, Admin, and Store roles with How FiberOps Is Organized overview and safe jump navigation', () => {
  for (const role of ['User:', 'Moderator:', 'Admin:', 'Store:']) {
    assert.ok(appJs.includes(role), `Missing Help Guide chapter set for ${role}`);
  }
  assert.match(appJs, /\['User', 'Moderator', 'Admin', 'Store'\]\.map/);
  assert.match(appJs, /class="fiber-help-map-card"/);
  assert.match(appJs, /How FiberOps Is Organized/);
  assert.doesNotMatch(appJs, /persistViewPreferences\(/, 'Broken persistViewPreferences() call should be replaced with persistViewState()');
  assert.match(appJs, /const isStoreTarget = targetTab\.startsWith\('store-'\)/);
});

test('Jobs & Tasks, Dashboard, and Shifts & Overtime use unified page-head framing, filter resets, and analytics mode hints', () => {
  assert.match(appJs, /id="jobs-reset-filters"/);
  assert.match(appJs, /const hasActiveJobFilters =/);
  assert.match(appJs, /class="fiber-page-head flex flex-wrap items-center justify-between gap-3"/);
  assert.match(appJs, /class="fiber-page-head bg-white rounded-xl border border-slate-200 p-5/);
  assert.match(appJs, /desc: 'Track completion progress, status spread, and due dates per project\.'/);
  assert.match(appJs, /role="tablist" aria-label="Analytics modes"/);
});

test('Mobile More sheet includes Project workspace context/switcher, Personalize, and App Guide actions cleanly', () => {
  assert.match(projectsJs, /function renderMobileProjectRow\(user\)/);
  assert.match(projectsJs, /function bindMobileProjectSwitcher\(\)/);
  assert.match(projectsJs, /id="mobile-project-switcher"/);
  assert.match(appJs, /renderMobileProjectRow\(u\)/);
  assert.match(appJs, /id="mobile-personalization-btn"/);
  assert.match(appJs, /id="mobile-help-btn"/);
  assert.match(indexHtml, /\.fiber-mobile-project-row/);
  assert.match(indexHtml, /\.fiber-help-map-card/);
});

test('Quick Links popover covers all active modules and asset cache versions are synchronized', () => {
  for (const tab of ['current-work', 'leave-calendar', 'forecast', 'marketplace', 'project-summary', 'activity']) {
    assert.ok(appJs.includes(`tab: '${tab}'`), `Quick Links should include tab '${tab}'`);
  }
  assert.ok(indexHtml.includes('/projects.js?v=2.4.7.47'));
  assert.ok(indexHtml.includes('/drive.js?v=2.4.7.53'));
  assert.ok(indexHtml.includes('/app.js?v=2.4.7.59'));
  assert.ok(swJs.includes('fiberops-shell-v2.4.7.59'));
  assert.ok(swJs.includes('/drive.js?v=2.4.7.53'));
  assert.ok(swJs.includes('/app.js?v=2.4.7.59'));
  assert.equal(/lucide\.createIcons\s*\(\s*\)/.test(appJs), false, 'All lucide.createIcons calls must remain scoped');
  assert.ok(appJs.includes('function startSessionKeepalive()'));
  assert.ok(appJs.includes('document.startViewTransition'));
  assert.ok(indexHtml.includes('@keyframes fiber-morph-reveal'));
  assert.ok(indexHtml.includes('view-transition-name: fiber-auth-card;'));
  assert.ok(indexHtml.includes('@keyframes fiber-auth-card-morph-shell'));
  assert.ok(indexHtml.includes('contain: strict;'));
  assert.ok(appJs.includes('--vt-card-radius-to'));
  assert.ok(appJs.includes('function applyWxPaletteVars('));
  assert.ok(appJs.includes('function hitTestBgTree(u, v)'));
  assert.ok(appJs.includes('reactFirefliesAround'));
  assert.doesNotMatch(indexHtml, /animation-play-state:\s*paused/);
});

test('Manual weather location picker and Store socket guard are wired', () => {
  const serverJs = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  assert.ok(serverJs.includes("app.get('/api/weather/search'"));
  assert.ok(appJs.includes("const WEATHER_LOCATION_STORAGE_KEY = 'fiberops-weather-location'"));
  assert.ok(appJs.includes('id="wx-location-input"'));
  assert.ok(appJs.includes('id="personalization-wx-location-btn"'));
  assert.ok(appJs.includes("if (currentSessionUser.role !== 'Store')"));
  assert.ok(serverJs.includes("p === '/api/profile/email'"));
  assert.ok(serverJs.includes("p.startsWith('/api/help/posts')"));
});

test('Teammate profile and custom banner viewer is wired safely across backend and UI', () => {
  const serverJs = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  assert.ok(serverJs.includes("function sanitizeProfileBanner(rawBanner)"));
  assert.ok(serverJs.includes("app.get('/api/users/:id/profile', requireAuth"));
  assert.ok(serverJs.includes("if (target.role === 'Store' && !isAdmin && !isSelf)"));
  assert.ok(serverJs.includes("...(isSelf || isAdmin ? { email: target.email || '' } : {})"));
  assert.ok(appJs.includes('async function openUserProfileModal(userId)'));
  assert.ok(appJs.includes('if (userId) invalidateUserProfileCache(userId);'));
  assert.ok(appJs.includes("data-view-profile="));
  assert.ok(indexHtml.includes('.fiber-teammate-profile-modal'));
  assert.ok(indexHtml.includes('.fiber-clickable-profile'));
  assert.ok(appJs.includes("if (tabId === 'profile') return `${base}:${u ? u.email || '' : ''}:${u ? u.linkedinId || '' : ''}:${u && u.msAuthBound ? 1 : 0}`;"));
  assert.ok(appJs.includes('function openProfileEmailModal()'));
  assert.ok(appJs.includes('function openDelinkEmailModal()'));
  assert.ok(appJs.includes("event.target?.closest?.('#profile-email-update')"));
  assert.ok(appJs.includes("event.target?.closest?.('#profile-email-delink')"));
  assert.ok(appJs.includes('applyServerState(nextState, true);'));
  assert.doesNotMatch(appJs, /applyServerState\(refreshed,\s*true\)/);
});
