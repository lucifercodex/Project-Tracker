'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');

test('Phone bottom tab bar, More slide-up drawer, and quick theme/password/signout controls are wired', () => {
  for (const token of [
    'id="fiber-mobile-tabbar"',
    'id="fiber-mobile-more-btn"',
    'id="fiber-mobile-more-backdrop"',
    'id="fiber-mobile-more-sheet"',
    'id="mobile-theme-toggle-btn"',
    'id="mobile-self-password-btn"',
    'id="mobile-signout-btn"',
    'function setMobileMoreOpen(',
    'const handleUserSignout = async',
    '[data-header-todo-count]'
  ]) {
    assert.ok(appJs.includes(token), `Missing mobile nav JS token: ${token}`);
  }

  for (const cssToken of [
    'viewport-fit=cover',
    '.fiber-mobile-tabbar',
    '.fiber-mobile-more-sheet',
    '.fiber-mobile-more-grid',
    '.fiber-mobile-more-actions',
    'env(safe-area-inset-bottom'
  ]) {
    assert.ok(html.includes(cssToken), `Missing mobile nav CSS token: ${cssToken}`);
  }
});

test('Wide tables use mobile card labels while Delivery Calendar and Forecast grids stay scrollable', () => {
  assert.ok(appJs.includes('fiber-calendar-scroll custom-scroll'), 'Calendar grids should stay horizontally scrollable');
  assert.ok(appJs.includes('fiber-mobile-cards'), 'Wide tables should opt into fiber-mobile-cards');
  assert.ok(appJs.includes('fiber-mobile-table-wrap'), 'Table wrappers should unwrap height constraints on phones');
  assert.ok(appJs.includes('data-mobile-span="full"'), 'Key cells should span full width in mobile table cards');

  for (const label of ['Project #', 'Employee', 'Date', 'Details', 'Punch In', 'Punch Out', 'Delivered', 'Action']) {
    assert.ok(appJs.includes(`data-label="${label}"`), `Missing mobile table data-label="${label}"`);
  }

  assert.match(html, /#app table\.fiber-mobile-cards tbody td\[data-label\]::before/);
  assert.match(html, /\.fiber-calendar-scroll \.fiber-calendar-grid[\s\S]*min-width:\s*700px/);
});

test('Phone chat uses full-screen mobile sheet, compact quick-reply peek, and 2-pane Messages messenger', () => {
  assert.ok(appJs.includes('mobileThreadOpen'), 'chatState should track mobileThreadOpen');
  assert.ok(appJs.includes('id="chat-mobile-back-btn"'), 'Messages thread header should include mobile back button');
  assert.ok(appJs.includes('fiber-messages-page-head'), 'Messages page header wrapper should be present');

  assert.match(html, /@media \(max-width:\s*760px\)[\s\S]*\.fiber-chat-widget[\s\S]*100vw[\s\S]*100dvh/);
  assert.match(html, /\.fiber-messages-shell\.is-thread-open \.fiber-messages-sidebar[\s\S]*display:\s*none/);
  assert.match(html, /\.fiber-messages-shell\.is-thread-open \.fiber-messages-thread[\s\S]*display:\s*flex/);
  assert.match(html, /#app > \.fiber-app-main textarea\.fiber-chat-input[\s\S]*min-height:\s*38px\s*!important/);
});

test('Welcome back toasts and loading processing indicator never overlap the bottom-right ChatBox', () => {
  assert.ok(appJs.includes("document.getElementById('fiber-chat-fab')?.classList.add('hidden')"), 'Boot splash should hide chat FAB');
  assert.match(html, /#toast-container[\s\S]*top:\s*calc\(var\(--horizon-header-height,\s*68px\)\s*\+\s*12px\)\s*!important[\s\S]*bottom:\s*auto\s*!important/);
  assert.match(html, /\.fiber-processing-indicator[\s\S]*top:\s*calc\(var\(--horizon-header-height,\s*68px\)\s*\+\s*10px\)[\s\S]*bottom:\s*auto/);
  assert.ok(html.includes('<div id="toast-container" class="fixed top-4 right-4 z-[1200]'), 'Toast container default class should anchor top-right above chat');
});
