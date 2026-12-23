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
  assert.match(swJs, /fiberops-shell-v2\.4\.6\.46/);
  assert.match(swJs, /fiberops-assets-v2\.4\.6\.46/);
  assert.match(swJs, /\/vendor\/three\/three\.core\.js/);
  assert.match(swJs, /isValidAssetResponse/);
  assert.match(swJs, /\/companion-3d\.js\?v=2\.4\.6\.46/);
  assert.match(swJs, /\/app\.js\?v=2\.4\.6\.46/);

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
  assert.match(indexHtml, /\/companion-3d\.js\?v=2\.4\.6\.46/);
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
    'followCursor'
  ]) {
    assert.ok(appJs.includes(token), `Missing expected app.js token: ${token}`);
  }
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
  } finally {
    child.kill('SIGTERM');
    await new Promise(resolve => child.once('exit', resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
