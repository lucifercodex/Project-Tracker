'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const server = read('server.js');
const storage = read('storage.js');
const app = read('public/app.js');
const html = read('public/index.html');
const sw = read('public/sw.js');
const dockerfile = read('Dockerfile');
const pkg = JSON.parse(read('package.json'));

test('HTTP responses are compressed and static release assets use safe cache policies', () => {
  assert.equal(pkg.dependencies.compression, '1.8.1');
  assert.match(server, /app\.use\(compression\(/);
  assert.match(server, /threshold: 1024/);
  assert.match(server, /max-age=31536000, immutable/);
  assert.match(server, /alwaysRevalidate/);
  assert.match(server, /Service-Worker-Allowed/);
  assert.match(server, /res\.sendFile\(path\.join\(__dirname, 'public', 'index\.html'\), \{ cacheControl: false \}\)/);
});

test('Neon writes use one atomic revision compare-and-swap and bounded pool timeouts', () => {
  assert.match(storage, /UPDATE fiberops_state[\s\S]*?WHERE id = 1 AND revision = \$3[\s\S]*?RETURNING revision/);
  assert.doesNotMatch(storage.match(/async write\(db\) \{[\s\S]*?async createSafetyBackup/)?.[0] || '', /SELECT revision FROM fiberops_state WHERE id = 1 FOR UPDATE/);
  assert.match(storage, /postgresPoolOptions\(\)/);
  assert.match(server, /databaseLatencyMs/);
  assert.match(dockerfile, /COPY \*\.js \.\//);
  assert.match(dockerfile, /COPY scripts \.\/scripts/);
});

test('Live sync prefers WebSocket and safely falls back to polling with reconnection', () => {
  assert.match(app, /transports: \['websocket', 'polling'\]/);
  assert.match(app, /tryAllTransports: true/);
  assert.match(app, /reconnectionAttempts: Infinity/);
  assert.match(server, /pingInterval: 25000/);
  assert.match(server, /httpCompression: \{ threshold: 1024 \}/);
});

test('API requests have bounded timeouts and retry only safe reads', () => {
  assert.match(app, /const safeToRetry = method === 'GET' \|\| method === 'HEAD'/);
  assert.match(app, /AbortController\(\)/);
  assert.match(app, /timeoutMs.*20000/);
  assert.match(app, /\[502, 503, 504\]/);
});

test('release assets and service worker use the 2.4.4 bundle key without blocking HTML parsing', () => {
  assert.match(html, /app\.js\?v=2\.4\.4\.0/);
  assert.match(html, /calendar-utils\.js\?v=2\.4\.4\.0/);
  assert.match(html, /tailwindcss\.com\/3\.4\.17" defer/);
  assert.match(html, /chart\.umd\.min\.js" defer/);
  assert.match(html, /lucide\.min\.js" defer/);
  assert.match(sw, /fiberops-shell-v2\.4\.4\.0/);
});
