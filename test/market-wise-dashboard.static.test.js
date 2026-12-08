const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');

test('Dashboard exposes a Market Wise view and groups jobs by City/Market plus State', () => {
  assert.match(app, /id: 'market', label: 'Market Wise'/);
  assert.match(app, /const dashboardModes = new Set\(\[[^\]]*'market'/);
  assert.match(app, /job\.cityName/);
  assert.match(app, /job\.state/);
  assert.match(app, /Market-wise Job Overview/);
  assert.match(app, /data-monitor-open-job=/);
  assert.match(app, /market\.jobs\.length === 1 \? 'job' : 'jobs'/);
});

test('Header uses a bell-only notification control and avatar-only profile control', () => {
  assert.match(app, /id="notification-center-btn"[^>]*aria-label="Notification Centre"[^>]*><i data-lucide="bell"/);
  assert.match(app, /id="switch-user-btn"[^>]*fiber-account-avatar-only/);
  assert.match(app, /avatarMarkup\(u, 'w-9 h-9'\)/);
  assert.doesNotMatch(app, /fiber-header-control-label">Inbox/);
});

test('Header actions remain in a single non-wrapping header row', () => {
  assert.match(html, /fiber-header-actions \{[^}]*flex-wrap: nowrap !important/s);
  assert.match(html, /fiber-header-search-slot/);
});
