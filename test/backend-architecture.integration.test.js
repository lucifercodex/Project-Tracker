'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { promisify } = require('node:util');
const { spawn } = require('node:child_process');
const { once } = require('node:events');

const sharp = require('sharp');
const {
  hashPasswordArgon2id,
  verifyPasswordWithUpgrade,
  formatCookieHeader,
  createDistributedRateLimiter,
  assertSafeSqlIdentifier
} = require('../security-core');
const { HybridCache } = require('../cache');
const { CircuitBreaker, LatencyMonitor, createApiTimeoutMiddleware } = require('../resilience');
const { convertDataUrlToWebp } = require('../image-webp');
const { BackgroundJobQueue } = require('../job-queue');
const { AutoRollbackManager } = require('../rollback');
const { paginateArray } = require('../pagination');
const { buildAdminProjectSummary } = require('../project-summary');
const { buildMarketplaceFeedPayload } = require('../marketplace');

const scrypt = promisify(crypto.scrypt);
const SETUP_KEY = 'fiberops-arch-test-setup-key-2026-private';

async function freePort() {
  const listener = net.createServer();
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const { port } = listener.address();
  await new Promise(resolve => listener.close(resolve));
  return port;
}

function rawHttpRequest(urlString, { method = 'GET', headers = {}, body = null } = {}) {
  const target = new URL(urlString);
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: target.hostname,
      port: target.port,
      path: `${target.pathname}${target.search}`,
      method,
      headers: {
        ...headers,
        ...(body ? { 'Content-Length': Buffer.byteLength(body) } : {})
      }
    }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        resolve({
          statusCode: res.statusCode,
          headers: res.headers,
          rawBody: Buffer.concat(chunks)
        });
      });
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

function extractCookie(response) {
  const header = response.headers.get('set-cookie') || '';
  const match = header.match(/fiberops_session=[^;]+/);
  return match ? match[0] : '';
}

async function createSamplePngDataUrl(width = 64, height = 64) {
  const pngBuffer = await sharp({
    create: {
      width,
      height,
      channels: 4,
      background: { r: 22, g: 119, b: 255, alpha: 1 }
    }
  }).png().toBuffer();
  return `data:image/png;base64,${pngBuffer.toString('base64')}`;
}

test('security-core: Argon2id hashing, legacy scrypt upgrade, cookies, rate limiting, and SQL guards', async () => {
  const hashed = await hashPasswordArgon2id('FiberOps#2026');
  assert.equal(hashed.passwordAlg, 'argon2id');
  assert.match(hashed.passwordHash, /^\$argon2id\$/);

  const okCheck = await verifyPasswordWithUpgrade('FiberOps#2026', hashed);
  assert.equal(okCheck.valid, true);
  assert.equal(okCheck.needsRehash, false);

  const badCheck = await verifyPasswordWithUpgrade('WrongPassword!', hashed);
  assert.equal(badCheck.valid, false);

  // Legacy scrypt account seamlessly verifies and requests Argon2id upgrade
  const legacySalt = crypto.randomBytes(16).toString('hex');
  const legacyKey = await scrypt('LegacyPass#99', legacySalt, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  const legacyUser = { passwordHash: legacyKey.toString('hex'), passwordSalt: legacySalt };
  const legacyCheck = await verifyPasswordWithUpgrade('LegacyPass#99', legacyUser);
  assert.equal(legacyCheck.valid, true);
  assert.equal(legacyCheck.needsRehash, true);

  // Cookie security flags
  const httpsCookie = formatCookieHeader('fiberops_session', 'tok-123', { maxAgeSeconds: 3600, secure: true });
  assert.match(httpsCookie, /HttpOnly/);
  assert.match(httpsCookie, /SameSite=None/);
  assert.match(httpsCookie, /Secure/);
  assert.match(httpsCookie, /Partitioned/);

  const localCookie = formatCookieHeader('fiberops_session', 'tok-123', { maxAgeSeconds: 3600, secure: false });
  assert.match(localCookie, /HttpOnly/);
  assert.match(localCookie, /SameSite=Lax/);
  assert.doesNotMatch(localCookie, /Partitioned/);

  // Distributed rate limiter headers & 429 enforcement
  const limiter = createDistributedRateLimiter({ prefix: 'unit', max: 2, windowMs: 10000, keyFn: () => 'client-a' });
  const makeRes = () => {
    const out = { statusCode: 200, headers: {}, body: null };
    out.setHeader = (k, v) => { out.headers[k] = v; };
    out.status = code => { out.statusCode = code; return out; };
    out.json = payload => { out.body = payload; return out; };
    return out;
  };
  let nextCount = 0;
  await limiter({ path: '/test' }, makeRes(), () => { nextCount += 1; });
  await limiter({ path: '/test' }, makeRes(), () => { nextCount += 1; });
  const limitedRes = makeRes();
  await limiter({ path: '/test' }, limitedRes, () => { nextCount += 1; });
  assert.equal(nextCount, 2);
  assert.equal(limitedRes.statusCode, 429);
  assert.equal(limitedRes.headers['X-RateLimit-Limit'], '2');
  assert.equal(limitedRes.headers['X-RateLimit-Remaining'], '0');
  assert.ok(Number(limitedRes.headers['Retry-After']) >= 1);

  // SQL identifier sanitization
  assert.equal(assertSafeSqlIdentifier('fiberops_state'), 'fiberops_state');
  assert.throws(() => assertSafeSqlIdentifier('users; DROP TABLE users;--'), /Unsafe SQL identifier/);
  assert.throws(() => assertSafeSqlIdentifier('1invalid'), /Unsafe SQL identifier/);
});

test('cache, circuit breaker, timeout middleware, latency monitor, queue, WebP, pagination, rollback, and analytics scaling', async () => {
  // HybridCache hit/miss/prefix invalidation
  const cache = new HybridCache();
  assert.equal(cache.status().backend, 'memory-lru');
  let loads = 0;
  const first = await cache.getOrSet('jobs:rev1:p1', 10000, async () => { loads += 1; return { count: 42 }; });
  const second = await cache.getOrSet('jobs:rev1:p1', 10000, async () => { loads += 1; return { count: 99 }; });
  assert.equal(first.cached, false);
  assert.equal(second.cached, true);
  assert.equal(second.value.count, 42);
  assert.equal(loads, 1);
  cache.invalidatePrefix('jobs:');
  assert.equal(await cache.get('jobs:rev1:p1'), undefined);
  await cache.close();

  // CircuitBreaker CLOSED -> OPEN -> HALF_OPEN -> CLOSED
  const breaker = new CircuitBreaker('ext-test', { failureThreshold: 2, resetTimeoutMs: 1000, halfOpenMaxCalls: 1, timeoutMs: 300 });
  await assert.rejects(() => breaker.exec(async () => { throw new Error('upstream down'); }));
  await assert.rejects(() => breaker.exec(async () => { throw new Error('upstream down 2'); }));
  assert.equal(breaker.snapshot().state, 'OPEN');
  const fallbackVal = await breaker.exec(async () => 'never', () => 'fallback-ok');
  assert.equal(fallbackVal, 'fallback-ok');
  breaker.openedAt = Date.now() - 1500;
  const recovered = await breaker.exec(async () => 'live-again');
  assert.equal(recovered, 'live-again');
  assert.equal(breaker.snapshot().state, 'CLOSED');

  // LatencyMonitor percentiles & P95
  const monitor = new LatencyMonitor();
  for (let i = 1; i <= 100; i++) monitor.record('GET /api/jobs', i, i === 100 ? 500 : 200);
  const summary = monitor.summary();
  assert.equal(summary.global.p50Ms, 50);
  assert.equal(summary.global.p95Ms, 95);
  assert.equal(summary.global.p99Ms, 99);
  assert.equal(summary.total5xx, 1);

  // API timeout middleware -> 504 API_TIMEOUT
  await new Promise(resolve => {
    const keepAlive = setTimeout(() => {}, 1500);
    const mw = createApiTimeoutMiddleware({ timeoutMs: 500 });
    let capturedStatus = 200;
    let capturedBody = null;
    const listeners = {};
    const fakeRes = {
      headersSent: false,
      writableEnded: false,
      on: (ev, fn) => { listeners[ev] = fn; },
      status: code => { capturedStatus = code; return fakeRes; },
      json: body => {
        clearTimeout(keepAlive);
        capturedBody = body;
        fakeRes.headersSent = true;
        fakeRes.writableEnded = true;
        assert.equal(capturedStatus, 504);
        assert.equal(capturedBody.code, 'API_TIMEOUT');
        resolve();
        return fakeRes;
      },
      send: () => fakeRes
    };
    mw({ path: '/api/slow' }, fakeRes, () => { /* intentionally never completes */ });
  });

  // BackgroundJobQueue retry & completion
  const queue = new BackgroundJobQueue({ concurrency: 2 });
  let attempts = 0;
  queue.register('flaky-task', async payload => {
    attempts += 1;
    if (attempts === 1) throw new Error('transient');
    return { processed: payload.name };
  });
  const enqueued = queue.enqueue('flaky-task', { name: 'report' }, { maxAttempts: 2 });
  let finished = null;
  for (let i = 0; i < 40; i++) {
    finished = queue.getJobWithResult(enqueued.id);
    if (finished && finished.status === 'completed') break;
    await new Promise(r => setTimeout(r, 40));
  }
  assert.equal(finished.status, 'completed');
  assert.equal(finished.attempts, 2);
  assert.deepEqual(finished.result, { processed: 'report' });

  // WebP conversion shrinks uploaded PNG
  const pngDataUrl = await createSamplePngDataUrl(120, 120);
  const webpDataUrl = await convertDataUrlToWebp(pngDataUrl);
  assert.match(webpDataUrl, /^data:image\/webp;base64,/);

  // Pagination slice
  const paged = paginateArray([1, 2, 3, 4, 5], { page: '2', limit: '2' });
  assert.deepEqual(paged.items, [3, 4]);
  assert.deepEqual(paged.pagination, { page: 2, limit: 2, total: 5, totalPages: 3, hasMore: true, nextPage: 3 });

  // AutoRollbackManager evaluates SLO breaches
  const rb = new AutoRollbackManager({ errorRateThresholdPct: 30, minSampleCount: 10, p95ThresholdMs: 2000, consecutiveFailureLimit: 3 });
  assert.equal(rb.evaluateHealth({ totalRequests: 20, errorRatePct: 50, global: { p95Ms: 2500 } }).healthy, false);
  rb.recordOperationFailure();
  rb.recordOperationFailure();
  rb.recordOperationFailure();
  assert.equal(rb.evaluateHealth({ totalRequests: 2, errorRatePct: 0, global: { p95Ms: 10 } }).healthy, false);

  // N+1 / O(N^2) removal: buildAdminProjectSummary & buildMarketplaceFeedPayload return consistent aggregated payloads
  const syntheticDb = {
    users: [
      { id: 'u1', name: 'A', employeeId: 'E1', role: 'Admin', initials: 'A', shift: 'General' },
      { id: 's1', name: 'Store One', employeeId: 'STR-1', storeId: 'STR-1', role: 'Store', initials: 'SO', shift: 'General', enabled: true }
    ],
    projects: [{ id: 'default-project', name: 'Main', status: 'active' }],
    jobs: Array.from({ length: 20 }, (_, i) => ({
      id: `job-${i}`,
      projectId: 'default-project',
      projectNumber: `PRJ-${i}`,
      status: i % 2 === 0 ? 'Delivered' : 'Production In Progress',
      dueDate: '2026-12-20',
      tasks: [{ id: `t-${i}`, status: 'Completed', category: 'Design', name: 'Draft' }]
    })),
    activityLogs: Array.from({ length: 20 }, (_, i) => ({
      id: `act-${i}`,
      action: 'Job Status Updated',
      projectNumber: `PRJ-${i}`,
      newStatus: 'Delivered',
      timestamp: '2026-12-19T10:00:00.000Z'
    })),
    marketplace: {
      stores: { s1: { storeUserId: 's1', storeName: 'Store One' } },
      products: [{ id: 'prd-1', storeUserId: 's1', title: 'Splice Box', price: 50, stockQty: 4, comments: [{ id: 'c1', text: 'hi' }], likes: ['u1'] }],
      quotations: [],
      requests: []
    }
  };
  const psSummary = buildAdminProjectSummary(syntheticDb);
  assert.equal(psSummary.portfolio.totalJobs, 20);
  const feed = buildMarketplaceFeedPayload(syntheticDb, { id: 'u1', role: 'Admin' });
  assert.equal(feed.products.length, 1);
  assert.equal(feed.products[0].comments.length, 1);
});

test('HTTP end-to-end: Brotli, metrics/readiness, pagination, Argon2id upgrade, WebP upload, async XLSX queue, and rollback', async t => {
  const port = await freePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fiberops-arch-'));
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    cwd: path.join(__dirname, '..'),
    env: {
      ...process.env,
      PORT: String(port),
      DATA_DIR: dataDir,
      SETUP_KEY,
      DATABASE_URL: '',
      NODE_ENV: 'test',
      TRUST_PROXY: '1',
      API_TIMEOUT_MS: '25000'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let output = '';
  child.stdout.on('data', d => { output += d.toString(); });
  child.stderr.on('data', d => { output += d.toString(); });
  t.after(() => {
    child.kill('SIGTERM');
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  let ready = false;
  for (let i = 0; i < 80; i++) {
    if (child.exitCode !== null) break;
    try {
      const r = await fetch(`${base}/healthz`);
      if (r.ok) { ready = true; break; }
    } catch (_) {}
    await new Promise(r => setTimeout(r, 120));
  }
  assert.ok(ready, `Server did not become ready: ${output}`);

  // 1. Brotli compression on large JS bundle + gzip fallback
  const brResp = await rawHttpRequest(`${base}/app.js?v=2.4.7.53`, {
    headers: { 'Accept-Encoding': 'br, gzip, deflate' }
  });
  assert.equal(brResp.statusCode, 200);
  assert.equal(brResp.headers['content-encoding'], 'br');
  const decompressedBr = zlib.brotliDecompressSync(brResp.rawBody).toString('utf8');
  assert.match(decompressedBr, /initializeApp\(\)/);

  const gzipResp = await rawHttpRequest(`${base}/app.js?v=2.4.7.53`, {
    headers: { 'Accept-Encoding': 'gzip' }
  });
  assert.equal(gzipResp.statusCode, 200);
  assert.equal(gzipResp.headers['content-encoding'], 'gzip');

  // 2. Setup initial Admin (Argon2id + secure cookie attributes under x-forwarded-proto: https)
  const setupRes = await fetch(`${base}/api/setup`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-Proto': 'https'
    },
    body: JSON.stringify({
      setupKey: SETUP_KEY,
      employeeId: 'ADM-ARCH-1',
      name: 'Arch Admin',
      password: 'ArchPassword!2026',
      initialState: {
        jobs: [
          {
            id: 'job-p1', state: 'Texas', cityName: 'Austin', projectNumber: 'PRJ-A1',
            hubId: 'H1', infiniumId: 'I1', clliCode: 'C1', receivedDate: '2026-12-01',
            dueDate: '2026-12-10', inputDataPath: '/in/1', outputFilePath: '', status: 'Not Started',
            createdBy: 'Arch Admin', createdAt: new Date().toISOString(), tasks: []
          },
          {
            id: 'job-p2', state: 'Texas', cityName: 'Dallas', projectNumber: 'PRJ-A2',
            hubId: 'H2', infiniumId: 'I2', clliCode: 'C2', receivedDate: '2026-12-01',
            dueDate: '2026-12-11', inputDataPath: '/in/2', outputFilePath: '', status: 'Delivered',
            createdBy: 'Arch Admin', createdAt: new Date().toISOString(), tasks: []
          }
        ],
        activityLogs: [],
        attendanceLogs: []
      }
    })
  });
  assert.equal(setupRes.status, 200);
  const setCookieHeader = setupRes.headers.get('set-cookie') || '';
  assert.match(setCookieHeader, /HttpOnly/);
  assert.match(setCookieHeader, /SameSite=None/);
  assert.match(setCookieHeader, /Secure/);
  assert.match(setCookieHeader, /Partitioned/);
  const adminCookie = extractCookie(setupRes);
  assert.ok(adminCookie);

  // Confirm db.json stores Argon2id hash (never plaintext/legacy for newly created accounts)
  const dbPath = path.join(dataDir, 'db.json');
  const dbAfterSetup = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
  assert.match(dbAfterSetup.users[0].passwordHash, /^\$argon2id\$/);

  // Seed two guidelines via API
  for (const g of [
    { state: 'Texas', market: 'Austin', county: 'Travis', template: 'Basemap', link: 'https://example.com/1', note: 'Rule 1' },
    { state: 'Texas', market: 'Dallas', county: 'Dallas', template: 'Basemap', link: 'https://example.com/2', note: 'Rule 2' }
  ]) {
    const gRes = await fetch(`${base}/api/guidelines`, {
      method: 'POST',
      headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(g)
    });
    assert.equal(gRes.status, 200);
  }

  // 3. Health, Readiness, and Admin Metrics (Server-Timing + P95 latency + breakers + queue)
  const readyRes = await fetch(`${base}/readyz`);
  assert.equal(readyRes.status, 200);
  const readyData = await readyRes.json();
  assert.equal(readyData.ready, true);
  assert.ok(readyData.breakers && readyData.breakers.weather && readyData.breakers.oauth);
  assert.ok(readyRes.headers.get('server-timing'));

  const metricsRes = await fetch(`${base}/api/admin/metrics`, { headers: { Cookie: adminCookie } });
  assert.equal(metricsRes.status, 200);
  const metricsData = await metricsRes.json();
  assert.equal(typeof metricsData.latency.global.p95Ms, 'number');
  assert.ok(metricsData.queue && Array.isArray(metricsData.queue.registeredTypes));

  // 4. Paginated endpoints + X-* headers
  const pagedJobsRes = await fetch(`${base}/api/jobs?page=1&limit=1`, { headers: { Cookie: adminCookie } });
  assert.equal(pagedJobsRes.status, 200);
  const pagedJobs = await pagedJobsRes.json();
  assert.equal(pagedJobs.jobs.length, 1);
  assert.equal(pagedJobs.pagination.total, 2);
  assert.equal(pagedJobs.pagination.totalPages, 2);
  assert.equal(pagedJobs.pagination.hasMore, true);
  assert.equal(pagedJobsRes.headers.get('x-total-count'), '2');
  assert.equal(pagedJobsRes.headers.get('x-has-more'), 'true');

  const pagedGuidelinesRes = await fetch(`${base}/api/guidelines?page=2&limit=1`, { headers: { Cookie: adminCookie } });
  assert.equal(pagedGuidelinesRes.status, 200);
  const pagedGuidelines = await pagedGuidelinesRes.json();
  assert.equal(pagedGuidelines.guidelines.length, 1);
  assert.equal(pagedGuidelines.pagination.page, 2);

  // 5. Server-side WebP conversion on newly uploaded PNG banner
  const pngBanner = await createSamplePngDataUrl(200, 100);
  const bannerRes = await fetch(`${base}/api/me/preferences/workspace`, {
    method: 'PUT',
    headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ profileBanner: { mode: 'image', imageData: pngBanner } })
  });
  assert.equal(bannerRes.status, 200);
  const bannerJson = await bannerRes.json();
  assert.match(bannerJson.preferences.profileBanner.imageData, /^data:image\/webp;base64,/);

  // 6. Background Job Queue async XLSX export + download
  const exportStart = await fetch(`${base}/api/admin/export-async`, {
    method: 'POST',
    headers: { Cookie: adminCookie, 'Content-Type': 'application/json' }
  });
  assert.equal(exportStart.status, 202);
  const exportStartJson = await exportStart.json();
  let jobStatus = null;
  for (let i = 0; i < 40; i++) {
    const poll = await fetch(`${base}/api/admin/jobs/${exportStartJson.job.id}`, { headers: { Cookie: adminCookie } });
    const pollJson = await poll.json();
    if (pollJson.job && pollJson.job.status === 'completed') {
      jobStatus = pollJson.job;
      break;
    }
    await new Promise(r => setTimeout(r, 50));
  }
  assert.equal(jobStatus.status, 'completed');
  const dlRes = await fetch(`${base}/api/admin/jobs/${exportStartJson.job.id}?download=1`, { headers: { Cookie: adminCookie } });
  assert.equal(dlRes.status, 200);
  const xlsxBuf = Buffer.from(await dlRes.arrayBuffer());
  assert.equal(xlsxBuf.subarray(0, 2).toString('hex'), '504b');

  // 7. Create a project data checkpoint and trigger state rollback
  const postRes = await fetch(`${base}/api/help/posts`, {
    method: 'POST',
    headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Splicing checklist question', body: 'Need clearance detail for junction box.', category: 'Production' })
  });
  assert.equal(postRes.status, 201);

  const pagedHelpRes = await fetch(`${base}/api/help/posts?page=1&limit=1`, { headers: { Cookie: adminCookie } });
  assert.equal(pagedHelpRes.status, 200);
  const pagedHelp = await pagedHelpRes.json();
  assert.equal(pagedHelp.posts.length, 1);

  // Create a backup snapshot via /api/admin/data/projects/restore (which creates a safety backup checkpoint)
  const projBackupRes = await fetch(`${base}/api/admin/data/projects/download`, { headers: { Cookie: adminCookie } });
  const projBackup = await projBackupRes.json();
  const restoreRes = await fetch(`${base}/api/admin/data/projects/restore`, {
    method: 'POST',
    headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify(projBackup)
  });
  assert.equal(restoreRes.status, 200);

  const rollbackRes = await fetch(`${base}/api/admin/rollback`, {
    method: 'POST',
    headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: 'integration-test-rollback' })
  });
  assert.equal(rollbackRes.status, 200);
  const rollbackData = await rollbackRes.json();
  assert.equal(rollbackData.event.reason, 'integration-test-rollback');
  assert.ok(rollbackData.event.restoredBackupId);
});

test('HTTP end-to-end: legacy scrypt account transparently upgrades to Argon2id on login', async t => {
  const port = await freePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fiberops-scrypt-upgrade-'));
  const base = `http://127.0.0.1:${port}`;
  const salt = crypto.randomBytes(16).toString('hex');
  const key = await scrypt('LegacyLogin#2026', salt, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });

  // Pre-seed a legacy FileStorage db.json containing an admin with an old scrypt hash
  fs.writeFileSync(path.join(dataDir, 'db.json'), JSON.stringify({
    schemaVersion: 2,
    revision: 1,
    users: [{
      id: 'usr-legacy-admin',
      employeeId: 'LEGACY-1',
      name: 'Legacy Admin',
      initials: 'LA',
      role: 'Admin',
      shift: 'General',
      enabled: true,
      mustChangePassword: false,
      passwordHash: key.toString('hex'),
      passwordSalt: salt,
      createdAt: new Date().toISOString()
    }],
    projects: [{ id: 'default-project', name: 'Main', status: 'active' }]
  }, null, 2));

  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, SETUP_KEY, DATABASE_URL: '', NODE_ENV: 'test', TRUST_PROXY: '0' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  t.after(() => {
    child.kill('SIGTERM');
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  let ready = false;
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(`${base}/healthz`);
      if (r.ok) { ready = true; break; }
    } catch (_) {}
    await new Promise(r => setTimeout(r, 120));
  }
  assert.ok(ready);

  const loginRes = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ employeeId: 'LEGACY-1', password: 'LegacyLogin#2026' })
  });
  assert.equal(loginRes.status, 200);

  const upgradedDb = JSON.parse(fs.readFileSync(path.join(dataDir, 'db.json'), 'utf8'));
  const upgradedUser = upgradedDb.users.find(u => u.id === 'usr-legacy-admin');
  assert.equal(upgradedUser.passwordAlg, 'argon2id');
  assert.match(upgradedUser.passwordHash, /^\$argon2id\$/);

  // Verify persistent 30-day session TTL and automatic sliding renewal when aging
  const loginCookie = extractCookie(loginRes);
  assert.ok(loginCookie);
  const loginSetCookie = loginRes.headers.get('set-cookie') || '';
  assert.match(loginSetCookie, /Max-Age=2592000/);

  const sessionRecord = upgradedDb.sessions[0];
  assert.ok(sessionRecord);
  const ttlRemainingMs = Date.parse(sessionRecord.expiresAt) - Date.now();
  assert.ok(ttlRemainingMs > 29 * 24 * 60 * 60 * 1000, 'New session should default to ~30 days');

  // Simulate session older than SESSION_RENEW_INTERVAL_MS (6h): restart server with near-expiry (20 days left) and verify /api/auth/session slides expiresAt forward
  child.kill('SIGTERM');
  await once(child, 'exit');
  const agedExpiresAt = new Date(Date.now() + 20 * 24 * 60 * 60 * 1000).toISOString();
  upgradedDb.sessions[0].expiresAt = agedExpiresAt;
  fs.writeFileSync(path.join(dataDir, 'db.json'), JSON.stringify(upgradedDb, null, 2));

  const child2 = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, SETUP_KEY, DATABASE_URL: '', NODE_ENV: 'test', TRUST_PROXY: '0' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  t.after(() => { child2.kill('SIGTERM'); });
  let ready2 = false;
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(`${base}/healthz`);
      if (r.ok) { ready2 = true; break; }
    } catch (_) {}
    await new Promise(r => setTimeout(r, 120));
  }
  assert.ok(ready2);

  const sessionRes = await fetch(`${base}/api/auth/session`, { headers: { Cookie: loginCookie } });
  assert.equal(sessionRes.status, 200);
  const sessionJson = await sessionRes.json();
  assert.equal(sessionJson.authenticated, true);
  assert.match(sessionRes.headers.get('set-cookie') || '', /fiberops_session=.*Max-Age=2592000/);

  await new Promise(r => setTimeout(r, 120));
  const renewedDb = JSON.parse(fs.readFileSync(path.join(dataDir, 'db.json'), 'utf8'));
  assert.ok(Date.parse(renewedDb.sessions[0].expiresAt) > Date.parse(agedExpiresAt) + 5 * 24 * 60 * 60 * 1000);
});
