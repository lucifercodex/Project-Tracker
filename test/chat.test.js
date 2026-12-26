const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  CHAT_RETENTION_DAYS,
  CHAT_RETENTION_MS,
  BOARDROOM_CHANNEL_ID,
  dmChannelId,
  canUserAccessChannel,
  canUserAccessMessage,
  pruneExpiredChatMessages,
  validateChatImageData,
  hasEveryoneMention,
  extractChatMentions,
  extractJobMentions,
  extractTaskMentions,
  computeUnreadSummary,
  collectPeerReceiptMaps,
  computeMessageDeliveryStatus
} = require('../chat');

test('15-day auto-disposal prunes expired messages and keeps recent ones', () => {
  assert.equal(CHAT_RETENTION_DAYS, 15);
  const now = Date.parse('2026-12-22T12:00:00.000Z');
  const db = {
    chatMessages: [
      { id: 'old', channelId: BOARDROOM_CHANNEL_ID, createdAt: new Date(now - CHAT_RETENTION_MS - 1000).toISOString() },
      { id: 'bad', channelId: BOARDROOM_CHANNEL_ID, createdAt: 'not-a-date' },
      { id: 'edge', channelId: BOARDROOM_CHANNEL_ID, createdAt: new Date(now - CHAT_RETENTION_MS + 60000).toISOString() },
      { id: 'fresh', channelId: BOARDROOM_CHANNEL_ID, createdAt: new Date(now - 5000).toISOString() }
    ]
  };
  const result = pruneExpiredChatMessages(db, now);
  assert.equal(result.changed, true);
  assert.equal(result.removedCount, 2);
  assert.deepEqual(db.chatMessages.map(m => m.id), ['edge', 'fresh']);
});

test('DM channels are strictly isolated while BoardRoom is shared', () => {
  const alice = { id: 'u_alice', name: 'Alice' };
  const bob = { id: 'u_bob', name: 'Bob' };
  const eve = { id: 'u_eve', name: 'Eve' };
  const cid = dmChannelId(alice.id, bob.id);
  assert.equal(cid, dmChannelId(bob.id, alice.id));
  assert.equal(canUserAccessChannel(alice, cid), true);
  assert.equal(canUserAccessChannel(bob, cid), true);
  assert.equal(canUserAccessChannel(eve, cid), false);
  assert.equal(canUserAccessChannel(eve, BOARDROOM_CHANNEL_ID), true);

  const dmMsg = { id: 'm1', channelId: cid, channelType: 'dm', senderId: alice.id, recipientId: bob.id };
  assert.equal(canUserAccessMessage(alice, dmMsg), true);
  assert.equal(canUserAccessMessage(bob, dmMsg), true);
  assert.equal(canUserAccessMessage(eve, dmMsg), false);
});

test('image validation allows safe raster images and rejects SVG/script payloads', () => {
  assert.equal(validateChatImageData('').ok, true);
  assert.equal(validateChatImageData('data:image/png;base64,iVBORw0KGgo=').ok, true);
  assert.equal(validateChatImageData('data:image/webp;base64,UklGRg==').ok, true);
  assert.equal(validateChatImageData('data:image/svg+xml;base64,PHN2Zz4=').ok, false);
  assert.equal(validateChatImageData('javascript:alert(1)').ok, false);
  assert.equal(validateChatImageData('data:image/png;base64,' + 'A'.repeat(1800000)).ok, false);
});

test('extracts @user, #job, and !task mentions accurately', () => {
  const users = [
    { id: 'u1', name: 'Alice Smith', employeeId: 'EMP-1', enabled: true },
    { id: 'u2', name: 'Bob Jones', employeeId: 'EMP-2', enabled: true },
    { id: 'u3', name: 'Disabled User', employeeId: 'EMP-3', enabled: false }
  ];
  const jobs = [
    {
      id: 'j1',
      projectNumber: 'PRJ-1001',
      cityName: 'Austin',
      state: 'TX',
      tasks: [
        { id: 't1', name: 'Permit Review', status: 'In Progress' },
        { id: 't2', name: 'Fiber Splicing', status: 'Not Started' }
      ]
    }
  ];
  const text = 'Hey @Bob please check #PRJ-1001 for !Permit Review asap!';
  const userHits = extractChatMentions(text, users, [], 'u1');
  assert.deepEqual(userHits.map(u => u.id), ['u2']);

  const jobHits = extractJobMentions(text, jobs, []);
  assert.deepEqual(jobHits.map(j => j.id), ['j1']);

  const taskHits = extractTaskMentions(text, jobs, []);
  assert.deepEqual(taskHits.map(t => `${t.jobId}:${t.taskId}`), ['j1:t1']);
});

test('@Everyone expands to all enabled teammates only in BoardRoom and respects word boundaries', () => {
  const users = [
    { id: 'u1', name: 'Sender', enabled: true },
    { id: 'u2', name: 'Bob', enabled: true },
    { id: 'u3', name: 'Carol', enabled: true },
    { id: 'u4', name: 'Disabled', enabled: false }
  ];
  assert.equal(hasEveryoneMention('Heads up @Everyone!'), true);
  assert.equal(hasEveryoneMention('Hey @everyoneelse'), false);
  const boardHits = extractChatMentions('Heads up @Everyone!', users, [], 'u1', { allowEveryone: true });
  assert.deepEqual(boardHits.map(u => u.id), ['u2', 'u3']);
  const dmHits = extractChatMentions('Heads up @Everyone!', users, [], 'u1', { allowEveryone: false });
  assert.deepEqual(dmHits, []);
});

test('computeUnreadSummary ignores self messages and counts unread per channel', () => {
  const messages = [
    { id: '1', channelId: 'boardroom', senderId: 'u2', createdAt: '2026-12-22T10:00:00.000Z' },
    { id: '2', channelId: 'boardroom', senderId: 'u1', createdAt: '2026-12-22T10:05:00.000Z' },
    { id: '3', channelId: 'boardroom', senderId: 'u3', createdAt: '2026-12-22T10:10:00.000Z' }
  ];
  const summary = computeUnreadSummary(messages, { boardroom: '2026-12-22T10:02:00.000Z' }, 'u1');
  assert.equal(summary.unreadTotal, 1);
  assert.equal(summary.unreadByChannel.boardroom, 1);
});

test('UI wires floating ChatBox, Messages tab, @/# /! click-to-open, emojis, images, and 15-day notice', () => {
  const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');

  for (const token of [
    "id: 'messages'",
    "fab.id = 'fiber-chat-fab'",
    "widget.id = 'fiber-chat-widget'",
    'data-chat-jump-job',
    'data-chat-jump-task',
    'openMonitoringJob(jobId)',
    'openMonitoringTask(jobId, taskId)',
    'CHAT_EMOJI_LIST',
    'compressImageFile',
    'openChatLightbox',
    'Auto-Disposal Active',
    'Auto-disposed after',
    "socket.on('chat:message'",
    "socket.on('chat:message:deleted'",
    "socket.on('chat:pruned'",
    'id="chat-widget-boardroom-btn"',
    'id="chat-widget-user-search"',
    'id="chat-widget-user-results"',
    'id="messages-dm-list"',
    'function captureScrollPositions(root)',
    'function restoreScrollPositions(root, snapshot',
    'extractImageFromClipboard',
    'chat-popover-peek',
    'fiber-chat-everyone-token',
    'fiber-chat-incoming-peek',
    'function showIncomingChatPeek(msg, { preserveDraft = false } = {})'
  ]) {
    assert.ok(appJs.includes(token), `Missing expected JS token: ${token}`);
  }
  assert.equal(/lucide\.createIcons\s*\(\s*\)/.test(appJs), false, 'Found unscoped lucide.createIcons() call');
  assert.equal(appJs.includes('fiber-chat-channel-strip'), false, 'Old horizontal chat chip strip should be replaced');
  assert.equal(appJs.includes('data-chat-tool="everyone"'), false, 'Extra @Everyone toolbar button should not exist');
  assert.equal(appJs.includes('data-chat-tool="@"'), false, 'Extra @ toolbar button should not exist');
  assert.equal(appJs.includes('data-chat-tool="#"'), false, 'Extra # toolbar button should not exist');
  assert.equal(appJs.includes('data-chat-tool="!"'), false, 'Extra ! toolbar button should not exist');

  for (const token of [
    '.fiber-chat-fab',
    '.fiber-chat-widget',
    '.fiber-chat-nav-bar',
    '.fiber-chat-boardroom-btn',
    '.fiber-chat-search-input',
    '.fiber-chat-user-dropdown',
    '.fiber-chat-user-option',
    '.fiber-chat-everyone-token',
    '.fiber-chat-peek',
    '.fiber-messages-shell',
    '.fiber-chat-disposal-banner',
    '.fiber-chat-job-token',
    '.fiber-chat-task-token',
    '.fiber-chat-lightbox',
    'html[data-theme="dark"] .fiber-chat-widget',
    'html[data-theme="dark"] .fiber-messages-shell',
    'html[data-theme="dark"] .fiber-chat-user-dropdown',
    'html[data-theme="dark"] .fiber-chat-peek'
  ]) {
    assert.ok(html.includes(token), `Missing expected CSS token: ${token}`);
  }
});

test('Delivered and Seen receipts isolate DMs and aggregate BoardRoom states', () => {
  const alice = { id: 'u_alice' };
  const bob = { id: 'u_bob' };
  const carol = { id: 'u_carol' };
  const dmAb = dmChannelId(alice.id, bob.id);
  const dmBc = dmChannelId(bob.id, carol.id);
  const db = {
    chatReads: {
      u_alice: { [dmAb]: '2026-12-25T10:00:00.000Z' },
      u_bob: { [dmAb]: '2026-12-25T10:05:00.000Z', [dmBc]: '2026-12-25T10:09:00.000Z', boardroom: '2026-12-25T10:08:00.000Z' }
    },
    chatDelivered: {
      u_bob: { [dmAb]: '2026-12-25T10:03:00.000Z', boardroom: '2026-12-25T10:08:00.000Z' },
      u_carol: { [dmBc]: '2026-12-25T10:12:00.000Z', boardroom: '2026-12-25T10:06:00.000Z' }
    }
  };
  const { peerReads, peerDelivered } = collectPeerReceiptMaps(db, alice);
  assert.equal(peerReads[dmBc], undefined, 'Must not leak unrelated DM read receipts');
  assert.equal(peerDelivered[dmBc], undefined, 'Must not leak unrelated DM delivered receipts');
  assert.equal(peerReads[dmAb].u_alice, undefined, 'Must exclude viewer self receipts');

  const dmSent = { id: 'm1', channelId: dmAb, channelType: 'dm', senderId: alice.id, recipientId: bob.id, createdAt: '2026-12-25T10:06:00.000Z' };
  const dmDeliv = { id: 'm2', channelId: dmAb, channelType: 'dm', senderId: alice.id, recipientId: bob.id, createdAt: '2026-12-25T10:03:00.000Z' };
  const dmSeen = { id: 'm3', channelId: dmAb, channelType: 'dm', senderId: alice.id, recipientId: bob.id, createdAt: '2026-12-25T10:04:00.000Z' };
  assert.equal(computeMessageDeliveryStatus(dmSent, peerReads, { [dmAb]: { u_bob: '2026-12-25T10:03:00.000Z' } }).status, 'sent');
  assert.equal(computeMessageDeliveryStatus(dmDeliv, {}, peerDelivered).status, 'delivered');
  assert.equal(computeMessageDeliveryStatus(dmSeen, peerReads, peerDelivered).status, 'seen');

  const brMsg = { id: 'b1', channelId: BOARDROOM_CHANNEL_ID, channelType: 'boardroom', senderId: alice.id, createdAt: '2026-12-25T10:05:00.000Z' };
  const brStatus = computeMessageDeliveryStatus(brMsg, peerReads, peerDelivered, ['u_alice', 'u_bob', 'u_carol']);
  assert.equal(brStatus.status, 'seen');
  assert.equal(brStatus.seenCount, 1);
  assert.equal(brStatus.deliveredCount, 2);

  const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  for (const token of [
    "socket.on('chat:presence'",
    "socket.on('chat:typing'",
    "socket.on('chat:receipt'",
    'chat:presence:visibility',
    'fiber-chat-heads',
    'upsertIncomingChatHead',
    'renderChatReceiptMarkup',
    'renderChatTypingBarHtml',
    'avatarWithPresenceMarkup'
  ]) {
    assert.ok(appJs.includes(token), `Missing expected JS token: ${token}`);
  }
  for (const cssToken of [
    '.fiber-presence-dot.is-active',
    '.fiber-chat-receipt.is-seen',
    '.fiber-chat-typing-bar',
    '.fiber-chat-heads',
    '.fiber-chat-head-btn'
  ]) {
    assert.ok(html.includes(cssToken), `Missing expected CSS token: ${cssToken}`);
  }
});
