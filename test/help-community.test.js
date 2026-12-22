'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  HELP_CATEGORIES,
  normalizeHelpCategory,
  canModerateHelpPost,
  canDeleteHelpReply,
  validateHelpImageData,
  normalizeHelpPost,
  togglePostUpvote
} = require('../help-community');
const { validateBackupData } = require('../backup-validation');

const root = path.join(__dirname, '..');
const appJs = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');
const indexHtml = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
const serverJs = fs.readFileSync(path.join(root, 'server.js'), 'utf8');

test('help-community normalizes categories and enforces User/Moderator/Admin/Author permissions', () => {
  assert.ok(HELP_CATEGORIES.includes('Jobs & Tasks'));
  assert.equal(normalizeHelpCategory('bug report'), 'Bug Report');
  assert.equal(normalizeHelpCategory('UnknownCategory'), 'General');

  const author = { id: 'u_author', role: 'User' };
  const otherUser = { id: 'u_other', role: 'User' };
  const moderator = { id: 'u_mod', role: 'Moderator' };
  const admin = { id: 'u_admin', role: 'Admin' };
  const post = { id: 'hp_1', authorId: 'u_author', title: 'Test', status: 'open' };
  const replyByOther = { id: 'hr_1', authorId: 'u_other', body: 'Try refreshing' };

  assert.equal(canModerateHelpPost(author, post), true);
  assert.equal(canModerateHelpPost(moderator, post), true);
  assert.equal(canModerateHelpPost(admin, post), true);
  assert.equal(canModerateHelpPost(otherUser, post), false);

  assert.equal(canDeleteHelpReply(otherUser, post, replyByOther), true);
  assert.equal(canDeleteHelpReply(author, post, replyByOther), true);
  assert.equal(canDeleteHelpReply(moderator, post, replyByOther), true);
  assert.equal(canDeleteHelpReply(admin, post, replyByOther), true);
  assert.equal(canDeleteHelpReply({ id: 'u_third', role: 'User' }, post, replyByOther), false);
});

test('help-community validates screenshots, normalizes posts, and toggles upvotes idempotently', () => {
  assert.equal(validateHelpImageData('').ok, true);
  assert.equal(validateHelpImageData('data:image/png;base64,iVBORw0KGgo=').ok, true);
  assert.equal(validateHelpImageData('data:image/svg+xml;base64,PHN2Zz4=').ok, false);
  assert.equal(validateHelpImageData('javascript:alert(1)').ok, false);

  const normalized = normalizeHelpPost({
    id: 'hp_100',
    title: 'Cannot punch out on phone',
    body: 'Button stays disabled',
    category: 'Shifts & Punch',
    status: 'solved',
    acceptedReplyId: 'hr_missing',
    upvoterIds: ['u1', 'u1', 'u2'],
    replies: [{ id: 'hr_1', authorId: 'u2', body: 'Check shift tab' }]
  });
  assert.equal(normalized.acceptedReplyId, '');
  assert.deepEqual(normalized.upvoterIds, ['u1', 'u2']);

  assert.equal(togglePostUpvote(normalized, 'u3'), true);
  assert.deepEqual(normalized.upvoterIds, ['u1', 'u2', 'u3']);
  assert.equal(togglePostUpvote(normalized, 'u1'), false);
  assert.deepEqual(normalized.upvoterIds, ['u2', 'u3']);
});

test('UI mounts Header Help shortcut, Role-Based Guide (User/Moderator/Admin), Community Q&A, and cleans up sidebar profile', () => {
  assert.match(appJs, /id="help-drawer-btn"/);
  assert.match(appJs, /drawer\.id = 'fiber-help-drawer'/);
  assert.match(appJs, /HELP_ROLE_GUIDES\s*=\s*\{/);
  for (const role of ['User:', 'Moderator:', 'Admin:']) {
    assert.ok(appJs.includes(role), `Missing role guide for ${role}`);
  }
  assert.match(appJs, /helpState\.selectedRole = HELP_ROLE_GUIDES\[u\.role\] \? u\.role : 'User'/);
  assert.match(appJs, /help:post:created/);
  assert.match(appJs, /help:post:updated/);
  assert.match(appJs, /help:post:deleted/);
  assert.equal(appJs.includes('fiber-sidebar-profile'), false, 'Redundant sidebar My Profile button should be removed');
  assert.match(appJs, /id="switch-user-btn"/);
  assert.match(indexHtml, /\.fiber-help-drawer/);
});

test('Server exposes authenticated Help Community endpoints with moderation checks', () => {
  for (const route of [
    "app.get('/api/help/posts', requireAuth",
    "app.post('/api/help/posts', requireAuth",
    "app.post('/api/help/posts/:id/replies', requireAuth",
    "app.post('/api/help/posts/:id/upvote', requireAuth",
    "app.patch('/api/help/posts/:id/solve', requireAuth",
    "app.delete('/api/help/posts/:id', requireAuth",
    "app.delete('/api/help/posts/:id/replies/:replyId', requireAuth"
  ]) {
    assert.ok(serverJs.includes(route), `Missing server route: ${route}`);
  }
});

test('Desktop header search expands inline cleanly while Ctrl+K and mobile remain popup modal', () => {
  assert.match(appJs, /function openInlineHeaderSearch\(\)/);
  assert.match(appJs, /function closeInlineHeaderSearch\(/);
  assert.match(appJs, /function handleHeaderSearchTrigger\(\)/);
  assert.match(appJs, /id="header-inline-search-box"/);
  assert.match(appJs, /id="header-inline-search-input"/);
  assert.match(appJs, /id="header-inline-search-results"/);
  assert.match(appJs, /if \(\(event\.ctrlKey \|\| event\.metaKey\) && event\.key\.toLowerCase\(\) === 'k' && currentSessionUser\) \{ event\.preventDefault\(\); closeFiberQuickLinks\(\); closeInlineHeaderSearch\(\); openGlobalSearch\(\); return; \}/);
  assert.match(indexHtml, /\.fiber-topbar-inner\.is-search-expanded/);
  assert.match(indexHtml, /\.fiber-header-inline-search/);
  assert.match(indexHtml, /\.fiber-header-search-dropdown/);
});

test('Backup validation accepts helpPosts and help/chat personal notifications', () => {
  const err = validateBackupData({
    users: [{
      id: 'u1', employeeId: 'EMP001', name: 'Admin User', role: 'Admin', shift: 'General',
      enabled: true, passwordHash: 'a'.repeat(128), passwordSalt: 'b'.repeat(32)
    }],
    jobs: [],
    activityLogs: [],
    attendanceLogs: [],
    helpPosts: [{ id: 'hp_1', title: 'Sample issue', body: 'Details', status: 'open' }],
    notifications: [{
      id: 'ntf_1', userId: 'u1', type: 'help', category: 'help-reply', severity: 'info',
      title: 'Reply received', message: 'Check reply', helpPostId: 'hp_1', createdAt: '2026-12-22T10:00:00.000Z'
    }]
  }, 'u1');
  assert.equal(err, null);
});

test('Quick Links popover elevates brand group stacking context and clears mobile search row', () => {
  assert.match(appJs, /classList\.add\('is-quicklinks-open'\)/);
  assert.match(indexHtml, /\.fiber-brand-group\.is-quicklinks-open\s*\{[^}]*z-index:\s*120\s*!important/s);
  assert.match(indexHtml, /@media \(max-width:\s*900px\)[\s\S]*?#app \.fiber-quicklinks-popover\s*\{[\s\S]*?top:\s*calc\(var\(--horizon-header-height\)\s*\+\s*6px\)\s*!important/);
});
