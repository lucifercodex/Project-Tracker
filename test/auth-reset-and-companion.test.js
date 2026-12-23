'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const { validateBackupData } = require('../backup-validation');

const root = path.join(__dirname, '..');
const appJs = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');
const indexHtml = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
const companionJs = fs.readFileSync(path.join(root, 'public', 'companion-3d.js'), 'utf8');
const swJs = fs.readFileSync(path.join(root, 'public', 'sw.js'), 'utf8');
const serverJs = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const stateSecurityJs = fs.readFileSync(path.join(root, 'state-security.js'), 'utf8');

const ACCENT_THEME_IDS = [
  'ocean-blue', 'indigo-royal', 'violet-pulse', 'plum-berry', 'rose-crimson',
  'coral-sunset', 'amber-gold', 'emerald-jade', 'teal-lagoon', 'cyan-sky',
  'slate-steel', 'midnight-cobalt', 'mint-fresh', 'lime-spark', 'copper-bronze',
  'graphite-mono', 'orchid-bloom', 'ruby-velvet', 'sapphire-ice', 'forest-pine'
];

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Decode(str) {
  const clean = String(str || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function totpForStep(base32Secret, step) {
  const key = base32Decode(base32Secret);
  const counter = Buffer.alloc(8);
  counter.writeUInt32BE(Math.floor(step / 0x100000000), 0);
  counter.writeUInt32BE(step >>> 0, 4);
  const hmac = crypto.createHmac('sha1', key).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code = ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(code % 1_000_000).padStart(6, '0');
}

function encryptTotpSecret(base32Secret, envSeed) {
  const key = crypto.createHash('sha256').update(`fiberops-totp-key:${envSeed}`).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(String(base32Secret), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
}

function makeScryptHash(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { passwordHash: hash, passwordSalt: salt };
}

function makeBaseDb(extra = {}) {
  const creds = makeScryptHash('StrongPass!9');
  return {
    version: 1,
    revision: 1,
    users: [
      {
        id: 'u_admin',
        employeeId: 'ADM100',
        name: 'Test Admin',
        role: 'Admin',
        shift: 'General',
        enabled: true,
        ...creds
      }
    ],
    userPreferences: {},
    jobs: [],
    activityLogs: [],
    attendanceLogs: [],
    notifications: [],
    persistentNotifications: [],
    ...extra
  };
}

test('backup-validation accepts 20 accent themes and companion prefs including followCursor, rejects invalid values', () => {
  for (const themeId of ACCENT_THEME_IDS) {
    const db = makeBaseDb({
      userPreferences: {
        u_admin: {
          accentTheme: themeId,
          companion: { enabled: true, type: 'pin', name: 'Clippy', followCursor: true, xp: 40, level: 2, tasksCompleted: 2 }
        }
      }
    });
    assert.equal(validateBackupData(db, 'u_admin'), null, `Expected theme ${themeId} to validate`);
  }

  const badTheme = makeBaseDb({
    userPreferences: { u_admin: { accentTheme: 'not-a-theme' } }
  });
  assert.ok(validateBackupData(badTheme, 'u_admin'), 'Expected invalid accentTheme to fail');

  const badFollowCursor = makeBaseDb({
    userPreferences: {
      u_admin: { companion: { enabled: true, type: 'dog', name: 'Puppy', followCursor: 'yes', xp: 0, level: 1 } }
    }
  });
  assert.match(String(validateBackupData(badFollowCursor, 'u_admin')), /companion/i);

  const badType = makeBaseDb({
    userPreferences: {
      u_admin: { companion: { enabled: true, type: 'dragon', name: 'Flame', followCursor: false, xp: 0, level: 1 } }
    }
  });
  assert.match(String(validateBackupData(badType, 'u_admin')), /companion/i);
});

test('Service Worker, IndexedDB cache, delta sync, 20 themes, search bar fix, and Companion wiring are intact', () => {
  // Service worker caching (must guard JS MIME types and precache three.core.js)
  assert.match(swJs, /fiberops-shell-v2\.4\.6\.51/);
  assert.match(swJs, /fiberops-assets-v2\.4\.6\.51/);
  assert.match(swJs, /\/vendor\/three\/three\.core\.js/);
  assert.match(swJs, /isValidAssetResponse/);
  assert.match(swJs, /\/companion-3d\.js\?v=2\.4\.6\.51/);
  assert.match(swJs, /\/app\.js\?v=2\.4\.6\.51/);

  // 3D Companion models: Win98 Clippy + realistic quadruped legs/tails + procedural iris/tabby textures + expressions + spring poses
  assert.match(companionJs, /function createRuledNoteTexture\(/);
  assert.match(companionJs, /function createIrisTexture\(/);
  assert.match(companionJs, /function createTabbyTexture\(/);
  assert.match(companionJs, /function buildOfficePin\(/);
  assert.match(companionJs, /function buildArticulatedLeg\(/);
  assert.match(companionJs, /spineArch/);
  assert.match(companionJs, /setKinematics\(/);
  assert.match(companionJs, /currentExpression/);
  assert.match(companionJs, /blushMat/);
  assert.match(companionJs, /tailSegs/);
  assert.match(companionJs, /groom/);
  assert.match(companionJs, /head_tilt/);
  assert.match(companionJs, /prowl/);
  assert.match(companionJs, /zoomies/);
  assert.match(companionJs, /think/);
  assert.match(companionJs, /look_around/);
  assert.match(companionJs, /yawn/);
  assert.match(companionJs, /lookX/);
  assert.match(companionJs, /setType\(/);
  assert.match(companionJs, /doghouse|Doghouse/i);
  assert.match(companionJs, /cathouse|Cathouse/i);

  // Desktop expanding search bar fix & 20 themes & Win98 memo CSS & compact full-body stage
  assert.match(indexHtml, /\.fiber-header-search-slot\.is-search-expanded > \.fiber-search-control/);
  assert.match(indexHtml, /#global-search-btn\.hidden/);
  assert.match(indexHtml, /\.fiber-win98-note/);
  assert.match(indexHtml, /#companion-toggle-btn\.is-active/);
  assert.match(indexHtml, /\.fiber-companion-fx-pop/);
  assert.match(indexHtml, /width:\s*124px;\s*height:\s*104px;/);
  assert.equal(/\.fiber-companion-stage\s*\{[^}]*transition:\s*transform/s.test(indexHtml), false, 'Companion stage must use rAF steering rather than rigid CSS transform transitions');
  assert.match(indexHtml, /\/companion-3d\.js\?v=2\.4\.6\.51/);
  for (const themeId of ACCENT_THEME_IDS) {
    assert.ok(indexHtml.includes(`html[data-accent="${themeId}"]`), `Missing CSS theme block for ${themeId}`);
  }

  // App JS autonomous steering & distinct species AI & ambient gaze & zero emoji head-only fallback & clean exit on Turn OFF
  assert.match(appJs, /function stepCompanionAi\(/);
  assert.match(appJs, /const isExiting = companionRuntime\.behavior === 'exit';/);
  assert.match(appJs, /scheduleSeqTimer\(finishExit, estMs\);/);
  assert.match(appJs, /function pickOrganicCompanionBehavior\(/);
  assert.match(appJs, /function notifyCompanionUserAction\(/);
  assert.match(appJs, /function spawnCompanionFx\(/);
  assert.match(appJs, /'prowl'/);
  assert.match(appJs, /'groom'/);
  assert.match(appJs, /'zoomies'/);
  assert.match(appJs, /'head_tilt'/);
  assert.match(appJs, /'yawn'/);
  assert.match(appJs, /function getCompanionFloorY\(/);
  assert.equal(appJs.includes("? '🐶' :"), false, 'Must not fall back to head-only dog/cat emojis');

  // App JS wiring
  for (const token of [
    'const DEFAULT_COMPANION_NAMES',
    "pin: 'Clippy'",
    "dog: 'Puppy'",
    "cat: 'Kitty'",
    'const ACCENT_THEMES',
    'function getAccentTheme()',
    'function applyAccentTheme(',
    'applyAccentTheme(getAccentTheme(), false);',
    'fiberops-cache-v1',
    'function writeBrowserStateCache(',
    'function readBrowserStateCache(',
    'function syncWorkspaceDelta(',
    'const SHIFT_BREAK_SCHEDULES',
    'const SHIFT_BREAK_MESSAGES',
    'function maybeTriggerShiftBreakReminder(',
    'function notifyCompanionAfterPunchIn(',
    'function openForgotPasswordModal(',
    'function renderPersonalizationCard(',
    'followCursor',
    'leave-calendar',
    'function renderLeaveCalendarTab(',
    'function buildMonthlyAttendanceLeaveSheet('
  ]) {
    assert.ok(appJs.includes(token), `Missing expected app.js token: ${token}`);
  }

  // Guard against TDZ crash: createInitialState() must not call currentMonthKey() before state & formatters init
  const initStateMatch = appJs.match(/function createInitialState\(\)\s*\{[\s\S]*?\n    \}/);
  assert.ok(initStateMatch, 'Expected createInitialState() function');
  assert.equal(initStateMatch[0].includes('currentMonthKey('), false, 'createInitialState() must not call currentMonthKey() before state/caches initialize');

  // Guard against unstringified JSON body error in /api/leaves
  assert.equal(/apiRequest\('\/api\/leaves',\s*\{\s*method:\s*'POST',\s*body:\s*\{/s.test(appJs), false, 'POST /api/leaves must stringify JSON body');
  assert.match(appJs, /Paid Leave/);
  assert.match(appJs, /Comp Off/);
  assert.match(appJs, /getWeeklyOffLabel/);
  assert.match(appJs, /skipOffDays/);

  // Leave Calendar backend wiring & privacy
  assert.ok(serverJs.includes("app.post('/api/leaves'"), 'Missing POST /api/leaves route');
  assert.ok(serverJs.includes("app.delete('/api/leaves/:id'"), 'Missing DELETE /api/leaves/:id route');
  assert.ok(serverJs.includes('function isWeeklyOffDateKey('), 'Missing isWeeklyOffDateKey helper');
  assert.ok(serverJs.includes('const SELF_SERVICE_LEAVE_TYPES = new Set('), 'Missing SELF_SERVICE_LEAVE_TYPES guard');
  assert.match(appJs, /Mark My Leave/);
  assert.match(appJs, /fiber-leave-kpi-strip/);
  assert.match(appJs, /fiber-leave-dot/);
  assert.ok(stateSecurityJs.includes('function leavesForViewer('), 'Missing leavesForViewer helper');
});

test('backup-validation accepts PL, CO, P, WFH leaveRecords and rejects legacy or invalid types/dates', () => {
  const validDb = makeBaseDb({
    leaveRecords: [
      { id: 'lv_pl', userId: 'u_admin', userName: 'Test Admin', date: '2026-12-15', type: 'PL', note: 'Paid leave', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
      { id: 'lv_co', userId: 'u_admin', userName: 'Test Admin', date: '2026-12-16', type: 'CO', note: 'Comp off' },
      { id: 'lv_p', userId: 'u_admin', userName: 'Test Admin', date: '2026-12-05', type: 'P', note: 'Worked 1st Sat' },
      { id: 'lv_wfh', userId: 'u_admin', userName: 'Test Admin', date: '2026-12-17', type: 'WFH', note: 'Remote' }
    ]
  });
  assert.equal(validateBackupData(validDb, 'u_admin'), null);

  for (const invalidType of ['CL', 'SL', 'HD', 'LOP', 'INVALID']) {
    const badTypeDb = makeBaseDb({
      leaveRecords: [{ id: 'lv_bad_type', userId: 'u_admin', userName: 'Test Admin', date: '2026-12-15', type: invalidType, note: '' }]
    });
    assert.match(String(validateBackupData(badTypeDb, 'u_admin')), /leave/i, `Expected ${invalidType} to be rejected`);
  }

  const badDateDb = makeBaseDb({
    leaveRecords: [{ id: 'lv_bad_date', userId: 'u_admin', userName: 'Test Admin', date: '2026-02-30', type: 'PL', note: '' }]
  });
  assert.match(String(validateBackupData(badDateDb, 'u_admin')), /leave/i);
});

test('Live server endpoints: forgot-password via Authenticator, workspace prefs, and delta state sync', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fiberops-test-'));
  const port = 45000 + Math.floor(Math.random() * 1000);
  const envSeed = 'test-totp-secret-seed-987654';
  const totpSecret = 'JBSWY3DPEHPK3PXP';
  const baseUrl = `http://127.0.0.1:${port}`;
  const adminCreds = makeScryptHash('AdminPass!9');
  const empCreds = makeScryptHash('OldEmpPass!9');
  const oldSessionToken = crypto.randomBytes(32).toString('base64url');
  const oldSessionHash = crypto.createHash('sha256').update(oldSessionToken).digest('hex');

  const seedDb = {
    version: 1,
    revision: 3,
    settings: { maintenanceMode: false },
    users: [
      {
        id: 'u_admin',
        employeeId: 'ADM100',
        name: 'Admin Tester',
        role: 'Admin',
        shift: 'General',
        enabled: true,
        totpSecretEnc: encryptTotpSecret(totpSecret, envSeed),
        totpLastStep: -1,
        ...adminCreds
      },
      {
        id: 'u_unbound',
        employeeId: 'EMP200',
        name: 'Unbound Employee',
        role: 'User',
        shift: 'Morning',
        enabled: true,
        ...empCreds
      }
    ],
    sessions: [
      {
        tokenHash: oldSessionHash,
        userId: 'u_admin',
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 3600_000).toISOString()
      }
    ],
    userPreferences: {},
    jobs: [],
    activityLogs: [],
    attendanceLogs: [],
    forecastPlans: [],
    personalTasks: [],
    guidelines: [],
    notifications: [],
    persistentNotifications: [],
    adminAuditLogs: [],
    helpPosts: []
  };
  fs.writeFileSync(path.join(tmpDir, 'db.json'), JSON.stringify(seedDb, null, 2));

  const child = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(port),
      DATA_DIR: tmpDir,
      TOTP_ENC_KEY: envSeed,
      SESSION_SECRET: 'test-session-secret-123'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  try {
    // Wait for server ready
    let ready = false;
    for (let i = 0; i < 40; i++) {
      try {
        const res = await fetch(`${baseUrl}/healthz`);
        if (res.ok) { ready = true; break; }
      } catch (_) {}
      await new Promise(r => setTimeout(r, 150));
    }
    assert.equal(ready, true, 'Isolated server failed to become ready');

    // 1. Check unbound user -> Administrator prompt
    const checkUnbound = await fetch(`${baseUrl}/api/auth/forgot-password/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ employeeId: 'EMP200' })
    }).then(r => r.json());
    assert.equal(checkUnbound.ok, true);
    assert.equal(checkUnbound.authenticatorBound, false);
    assert.match(checkUnbound.message, /Administrator/i);

    // 2. Check bound user -> authenticatorBound: true
    const checkBound = await fetch(`${baseUrl}/api/auth/forgot-password/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ employeeId: 'ADM100' })
    }).then(r => r.json());
    assert.equal(checkBound.ok, true);
    assert.equal(checkBound.authenticatorBound, true);

    // 3. Reject invalid TOTP code
    const badCodeRes = await fetch(`${baseUrl}/api/auth/forgot-password/reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ employeeId: 'ADM100', code: '000000', newPassword: 'NewStrong!9' })
    });
    assert.equal(badCodeRes.status, 401);

    // 4. Reject consecutive numeric password
    const currentStep = Math.floor(Date.now() / 1000 / 30);
    const validCode = totpForStep(totpSecret, currentStep);
    const weakPwRes = await fetch(`${baseUrl}/api/auth/forgot-password/reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ employeeId: 'ADM100', code: validCode, newPassword: '123456' })
    });
    assert.equal(weakPwRes.status, 400);

    // 5. Reset succeeds with valid TOTP + strong password, sets new cookie
    const resetRes = await fetch(`${baseUrl}/api/auth/forgot-password/reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ employeeId: 'ADM100', code: validCode, newPassword: 'NewStrong!9' })
    });
    assert.equal(resetRes.status, 200);
    const setCookie = resetRes.headers.get('set-cookie') || '';
    const sessionCookie = setCookie.split(';')[0];
    assert.ok(sessionCookie.includes('fiberops_session='), 'Expected new session cookie after reset');
    const resetJson = await resetRes.json();
    assert.equal(resetJson.ok, true);

    // 6. Replay same TOTP code is blocked
    const replayRes = await fetch(`${baseUrl}/api/auth/forgot-password/reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ employeeId: 'ADM100', code: validCode, newPassword: 'AnotherStrong!9' })
    });
    assert.equal(replayRes.status, 401);

    // 7. Old session token was revoked
    const oldSessionRes = await fetch(`${baseUrl}/api/state/sync`, {
      headers: { Cookie: `fiberops_session=${oldSessionToken}` }
    });
    assert.equal(oldSessionRes.status, 401);

    // 8. Reject invalid accent theme preference
    const badThemeRes = await fetch(`${baseUrl}/api/me/preferences/workspace`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: sessionCookie },
      body: JSON.stringify({ accentTheme: 'invalid-color' })
    });
    assert.equal(badThemeRes.status, 400);

    // 9. Persist valid accent theme + companion with followCursor
    const prefRes = await fetch(`${baseUrl}/api/me/preferences/workspace`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: sessionCookie },
      body: JSON.stringify({
        accentTheme: 'emerald-jade',
        companion: { enabled: true, type: 'cat', name: 'Mittens', followCursor: true, xp: 50, level: 2, tasksCompleted: 2 }
      })
    }).then(r => r.json());
    assert.equal(prefRes.ok, true);
    assert.equal(prefRes.preferences.accentTheme, 'emerald-jade');
    assert.equal(prefRes.preferences.companion.type, 'cat');
    assert.equal(prefRes.preferences.companion.name, 'Mittens');
    assert.equal(prefRes.preferences.companion.followCursor, true);

    // 10. Delta sync: unchanged revision returns unchanged: true
    const rev = prefRes.revision;
    const unchangedSync = await fetch(`${baseUrl}/api/state/sync?sinceRevision=${rev}`, {
      headers: { Cookie: sessionCookie }
    }).then(r => r.json());
    assert.equal(unchangedSync.ok, true);
    assert.equal(unchangedSync.unchanged, true);
    assert.equal(unchangedSync.revision, rev);

    // 11. Delta sync: stale revision with matching section hashes returns empty changedKeys
    const initialDelta = await fetch(`${baseUrl}/api/state/sync?sinceRevision=0`, {
      headers: { Cookie: sessionCookie }
    }).then(r => r.json());
    assert.equal(initialDelta.ok, true);
    assert.equal(initialDelta.unchanged, false);
    assert.ok(initialDelta.sectionHashes && initialDelta.sectionHashes.viewPreferences);

    const encodedHashes = encodeURIComponent(JSON.stringify(initialDelta.sectionHashes));
    const filteredDelta = await fetch(`${baseUrl}/api/state/sync?sinceRevision=0&hashes=${encodedHashes}`, {
      headers: { Cookie: sessionCookie }
    }).then(r => r.json());
    assert.equal(filteredDelta.ok, true);
    assert.equal(filteredDelta.unchanged, false);
    assert.deepEqual(filteredDelta.changedKeys, []);
    assert.deepEqual(filteredDelta.sections, {});

    // 12. Leave Calendar API & RBAC: types (PL, CO, P, WFH), 1st/3rd Sat + Sun weekly offs, and next month
    const empLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ employeeId: 'EMP200', password: 'OldEmpPass!9' })
    });
    assert.equal(empLogin.status, 200);
    const empCookie = (empLogin.headers.get('set-cookie') || '').split(';')[0];
    assert.ok(empCookie.includes('fiberops_session='), 'Expected employee session cookie');

    // Regular user CAN mark their own PL/CO leave
    const selfLeaveRes = await fetch(`${baseUrl}/api/leaves`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: empCookie },
      body: JSON.stringify({ userId: 'u_unbound', startDate: '2026-12-22', type: 'PL', note: 'Self mark' })
    });
    assert.equal(selfLeaveRes.status, 201);
    const selfLeaveJson = await selfLeaveRes.json();
    const selfLeave = selfLeaveJson.state.leaveRecords.find(r => r.userId === 'u_unbound' && r.date === '2026-12-22');
    assert.ok(selfLeave);

    // Regular user CAN delete their own PL/CO leave
    const selfDelRes = await fetch(`${baseUrl}/api/leaves/${encodeURIComponent(selfLeave.id)}`, {
      method: 'DELETE',
      headers: { Cookie: empCookie }
    });
    assert.equal(selfDelRes.status, 200);

    // Regular user gets 403 when trying to mark leave for ANOTHER user
    const otherUserRes = await fetch(`${baseUrl}/api/leaves`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: empCookie },
      body: JSON.stringify({ userId: 'u_admin', startDate: '2026-12-22', type: 'PL', note: 'For admin' })
    });
    assert.equal(otherUserRes.status, 403);

    // Regular user gets 403 when trying to mark Present (P) or WFH attendance
    const selfPresentRes = await fetch(`${baseUrl}/api/leaves`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: empCookie },
      body: JSON.stringify({ userId: 'u_unbound', startDate: '2026-12-22', type: 'P', note: 'Self present' })
    });
    assert.equal(selfPresentRes.status, 403);

    // Reject removed legacy leave type CL
    const legacyRes = await fetch(`${baseUrl}/api/leaves`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: sessionCookie },
      body: JSON.stringify({ userId: 'u_unbound', startDate: '2026-12-04', type: 'CL', note: 'Old type' })
    });
    assert.equal(legacyRes.status, 400);

    // Admin marks Fri 2026-12-04 to Mon 2026-12-07 skipping weekly offs (1st Sat Dec 5 + Sun Dec 6) -> 2 days
    const markEmpRes = await fetch(`${baseUrl}/api/leaves`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: sessionCookie },
      body: JSON.stringify({
        userId: 'u_unbound',
        startDate: '2026-12-04',
        endDate: '2026-12-07',
        type: 'PL',
        note: 'Paid leave range',
        skipOffDays: true
      })
    });
    assert.equal(markEmpRes.status, 201);
    const markEmpJson = await markEmpRes.json();
    assert.equal(markEmpJson.ok, true);
    assert.equal(markEmpJson.count, 2);

    // Admin marks 2nd Sat range Fri 2026-12-11 to Mon 2026-12-14 skipping weekly offs -> 3 days (2nd Sat kept!)
    const mark2ndSatRes = await fetch(`${baseUrl}/api/leaves`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: sessionCookie },
      body: JSON.stringify({
        userId: 'u_unbound',
        startDate: '2026-12-11',
        endDate: '2026-12-14',
        type: 'CO',
        note: 'Comp off range',
        skipOffDays: true
      })
    });
    assert.equal(mark2ndSatRes.status, 201);
    const mark2ndSatJson = await mark2ndSatRes.json();
    assert.equal(mark2ndSatJson.count, 3);

    // Admin explicitly marks Present (P) on 1st Saturday (2026-12-05) — allowed because employee can be present!
    const markOffPresentRes = await fetch(`${baseUrl}/api/leaves`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: sessionCookie },
      body: JSON.stringify({
        userId: 'u_admin',
        startDate: '2026-12-05',
        type: 'P',
        note: 'Worked on 1st Saturday'
      })
    });
    assert.equal(markOffPresentRes.status, 201);
    const markOffPresentJson = await markOffPresentRes.json();
    const adminPresent = markOffPresentJson.state.leaveRecords.find(r => r.userId === 'u_admin' && r.date === '2026-12-05');
    assert.ok(adminPresent && adminPresent.type === 'P');

    // Admin marks WFH in next month (Jan 2027)
    const markNextMonthRes = await fetch(`${baseUrl}/api/leaves`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: sessionCookie },
      body: JSON.stringify({
        userId: 'u_admin',
        startDate: '2027-01-04',
        type: 'WFH',
        note: 'Remote Monday'
      })
    });
    assert.equal(markNextMonthRes.status, 201);

    // Admin marks own Paid Leave with private note so team can plan around it without seeing note
    const markAdminLeaveRes = await fetch(`${baseUrl}/api/leaves`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: sessionCookie },
      body: JSON.stringify({
        userId: 'u_admin',
        startDate: '2026-12-18',
        type: 'PL',
        note: 'Private medical appointment'
      })
    });
    assert.equal(markAdminLeaveRes.status, 201);
    const markAdminLeaveJson = await markAdminLeaveRes.json();
    const adminLeave = markAdminLeaveJson.state.leaveRecords.find(r => r.userId === 'u_admin' && r.date === '2026-12-18');
    assert.ok(adminLeave);

    // Regular user sees own records (5) + teammate PL/CO leave markings (1) = 6, with teammate private note stripped and P/WFH attendance hidden
    const empState = await fetch(`${baseUrl}/api/state/sync?sinceRevision=0`, {
      headers: { Cookie: empCookie }
    }).then(r => r.json());
    assert.equal(empState.sections.leaveRecords.length, 6);
    const seenAdminLeave = empState.sections.leaveRecords.find(r => r.id === adminLeave.id);
    assert.ok(seenAdminLeave && seenAdminLeave.userName === 'Admin Tester' && seenAdminLeave.type === 'PL');
    assert.equal(seenAdminLeave.note, '');
    assert.equal(empState.sections.leaveRecords.some(r => r.userId === 'u_admin' && ['P', 'WFH'].includes(r.type)), false);

    // Regular user cannot delete teammate's leave
    const empDelAdminRes = await fetch(`${baseUrl}/api/leaves/${encodeURIComponent(adminLeave.id)}`, {
      method: 'DELETE',
      headers: { Cookie: empCookie }
    });
    assert.equal(empDelAdminRes.status, 403);

    // Admin sees all 8 records and can delete one
    const adminState = await fetch(`${baseUrl}/api/state/sync?sinceRevision=0`, {
      headers: { Cookie: sessionCookie }
    }).then(r => r.json());
    assert.equal(adminState.sections.leaveRecords.length, 8);

    const delRes = await fetch(`${baseUrl}/api/leaves/${encodeURIComponent(adminPresent.id)}`, {
      method: 'DELETE',
      headers: { Cookie: sessionCookie }
    });
    assert.equal(delRes.status, 200);
    const delJson = await delRes.json();
    assert.equal(delJson.ok, true);
    assert.equal(delJson.state.leaveRecords.length, 7);
  } finally {
    child.kill('SIGTERM');
    await new Promise(resolve => child.once('exit', resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
