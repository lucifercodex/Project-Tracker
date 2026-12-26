'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const {
  OAUTH_PROVIDERS,
  getOAuthRedirectUri,
  createOAuthState,
  consumeOAuthState,
  normalizeOAuthProfile,
  publicOAuthIdentity,
  renderOAuthCallbackHtml,
  sanitizeFileName,
  safeResolveUserFilePath,
  validateDriveUpload,
  validateExternalDriveUrl,
  computeUserStorageUsage,
  canUserAccessDriveFile,
  publicDriveFile,
  buildChatFileAttachment
} = require('../drive-and-oauth');
const { emptyDB, normalizeDB } = require('../storage');

test('storage schema initializes and normalizes oauthIdentities and userFiles arrays', () => {
  const fresh = emptyDB();
  assert.deepEqual(fresh.oauthIdentities, []);
  assert.deepEqual(fresh.userFiles, []);

  const repaired = normalizeDB({ oauthIdentities: 'bad', userFiles: {} });
  assert.deepEqual(repaired.oauthIdentities, []);
  assert.deepEqual(repaired.userFiles, []);
});

test('OAuth state is single-use, provider-scoped, and browser-nonce bound', () => {
  const { state, nonce } = createOAuthState({ provider: 'linkedin', mode: 'login' });
  assert.equal(consumeOAuthState(state, 'wrong-nonce', 'linkedin'), null);

  const second = createOAuthState({ provider: 'google', mode: 'signup' });
  assert.equal(consumeOAuthState(second.state, second.nonce, 'linkedin'), null);

  const third = createOAuthState({ provider: 'google', mode: 'link', linkUserId: 'usr-1' });
  const consumed = consumeOAuthState(third.state, third.nonce, 'google');
  assert.ok(consumed);
  assert.equal(consumed.mode, 'link');
  assert.equal(consumed.linkUserId, 'usr-1');
  assert.equal(consumeOAuthState(third.state, third.nonce, 'google'), null, 'state must be single-use');
});

test('OAuth redirect URI uses APP_URL and strips trailing slash', () => {
  const prev = process.env.APP_URL;
  process.env.APP_URL = 'https://fiberops.example.com///';
  try {
    assert.equal(getOAuthRedirectUri('linkedin'), 'https://fiberops.example.com/auth/callback/linkedin');
    assert.equal(getOAuthRedirectUri('google'), 'https://fiberops.example.com/auth/callback/google');
    assert.equal(getOAuthRedirectUri('microsoft'), '');
    assert.equal(getOAuthRedirectUri('unknown'), '');
    process.env.APP_URL = 'https://www.google.com/url?sa=E&q=https%3A%2F%2Fais-dev-example.run.app';
    assert.equal(getOAuthRedirectUri('linkedin'), 'https://ais-dev-example.run.app/auth/callback/linkedin');
  } finally {
    if (prev === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = prev;
  }
  assert.deepEqual(Object.keys(OAUTH_PROVIDERS).sort(), ['google', 'linkedin']);
});

test('OAuth profile normalization and public identity strip unsafe fields', () => {
  const li = normalizeOAuthProfile('linkedin', { sub: 'li_123', email: 'Alice@Example.COM', name: 'Alice Smith', picture: 'https://cdn.example.com/a.jpg' });
  assert.equal(li.email, 'alice@example.com');
  assert.equal(li.initials, 'A.S');
  assert.equal(li.avatarUrl, 'https://cdn.example.com/a.jpg');

  const gg = normalizeOAuthProfile('google', { sub: 'gg_9', email: 'Bob@Gmail.com', name: 'Bob Jones' });
  assert.equal(gg.email, 'bob@gmail.com');
  assert.equal(gg.initials, 'B.J');

  const safe = publicOAuthIdentity({ id: 'oid_1', userId: 'u1', provider: 'google', providerUserId: 'g1', email: 'a@gmail.com', accessToken: 'SECRET', refreshToken: 'SECRET2' });
  assert.equal(safe.providerLabel, 'Google');
  assert.equal('accessToken' in safe, false);
  assert.equal('refreshToken' in safe, false);

  const html = renderOAuthCallbackHtml(true, { status: 'signed_in', provider: 'google' });
  assert.ok(html.includes('window.location.origin'));
  assert.equal(html.includes("postMessage(msg, '*')"), false);
});

test('Drive upload validation allows safe documents and blocks HTML/SVG/JS/executables', () => {
  const b64 = Buffer.from('hello fiberops pdf').toString('base64');
  assert.equal(validateDriveUpload({ fileName: 'permit_pack.pdf', dataBase64: b64 }).ok, true);
  assert.equal(validateDriveUpload({ fileName: 'sheet.xlsx', dataBase64: b64 }).ok, true);
  assert.equal(validateDriveUpload({ fileName: 'route.kmz', dataBase64: b64 }).ok, true);
  assert.equal(validateDriveUpload({ fileName: 'xss.html', dataBase64: b64 }).ok, false);
  assert.equal(validateDriveUpload({ fileName: 'xss.svg', dataBase64: b64 }).ok, false);
  assert.equal(validateDriveUpload({ fileName: 'bad.js', dataBase64: b64 }).ok, false);
  assert.equal(validateDriveUpload({ fileName: 'payload.exe', dataBase64: b64 }).ok, false);
  assert.equal(validateDriveUpload({ fileName: 'noext', dataBase64: b64 }).ok, false);
});

test('Drive path resolution prevents path traversal and sanitizes filenames', () => {
  assert.equal(sanitizeFileName('../../etc/passwd'), 'passwd');
  const root = path.resolve('/tmp/fiberops-drive-test');
  const ok = safeResolveUserFilePath(root, 'usr-123', 'drv_abc.pdf');
  assert.ok(ok.fullPath.startsWith(root + path.sep));
  assert.throws(() => safeResolveUserFilePath(root, 'usr-123', '../other/secret.pdf'));
  assert.throws(() => safeResolveUserFilePath(root, 'usr-123', '..'));
});

test('External Drive URL validation enforces HTTPS and detects providers', () => {
  const gd = validateExternalDriveUrl('https://drive.google.com/file/d/abc/view');
  assert.equal(gd.ok, true);
  assert.equal(gd.provider, 'Google Drive');

  const od = validateExternalDriveUrl('https://1drv.ms/b/s!example');
  assert.equal(od.ok, true);
  assert.equal(od.provider, 'OneDrive');

  assert.equal(validateExternalDriveUrl('javascript:alert(1)').ok, false);
  assert.equal(validateExternalDriveUrl('http://drive.google.com/file').ok, false);
  assert.equal(validateExternalDriveUrl('https://localhost:3000/secret').ok, false);
  assert.equal(validateExternalDriveUrl('https://user:pass@drive.google.com/file').ok, false);
});

test('Drive ACL, storage quota, and chat attachment builder work securely', () => {
  const alice = { id: 'u_alice', name: 'Alice', role: 'User' };
  const bob = { id: 'u_bob', name: 'Bob', role: 'User' };
  const eve = { id: 'u_eve', name: 'Eve', role: 'User' };
  const admin = { id: 'u_admin', name: 'Admin', role: 'Admin' };

  const files = [
    { id: 'f1', ownerId: 'u_alice', name: 'plan.pdf', ext: '.pdf', size: 1024, source: 'drive', storedName: 'f1.pdf', sharedWithUserIds: ['u_bob'], sharedWithBoardroom: false },
    { id: 'f2', ownerId: 'u_alice', name: 'GDrive Map', size: 0, source: 'external_link', externalUrl: 'https://drive.google.com/x', linkProvider: 'Google Drive', sharedWithUserIds: [], sharedWithBoardroom: true }
  ];

  assert.equal(canUserAccessDriveFile(alice, files[0]), true);
  assert.equal(canUserAccessDriveFile(bob, files[0]), true);
  assert.equal(canUserAccessDriveFile(eve, files[0]), false);
  assert.equal(canUserAccessDriveFile(admin, files[0]), true);
  assert.equal(canUserAccessDriveFile(eve, files[1]), true, 'BoardRoom-shared Drive link accessible');

  const usage = computeUserStorageUsage(files, 'u_alice', 4096);
  assert.equal(usage.usedBytes, 1024);
  assert.equal(usage.fileCount, 2);
  assert.equal(usage.percent, 25);

  const pub = publicDriveFile(files[0], new Map([[alice.id, alice], [bob.id, bob]]));
  assert.equal('storedName' in pub, false, 'must not leak internal storedName');
  assert.equal(pub.downloadUrl, '/api/drive/files/f1/download');

  const att = buildChatFileAttachment(files[0]);
  assert.equal(att.fileId, 'f1');
  assert.equal(att.url, '/api/drive/files/f1/download');

  const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const driveJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'drive.js'), 'utf8');
  const serverJs = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.ok(appJs.includes('FiberOpsOAuth'));
  assert.ok(appJs.includes('FiberOpsDrive'));
  assert.ok(appJs.includes('profile-drive-card'));
  assert.ok(appJs.includes('profile-oauth-card'));
  assert.ok(appJs.includes('function suggestInitialsFromName'));
  assert.ok(appJs.includes('function bindInitialsSuggestion'));
  assert.ok(appJs.includes('u.linkedinId'));
  assert.ok(serverJs.includes('linkedinId: profile.providerUserId'));
  assert.ok(driveJs.includes('event.origin !== window.location.origin'));
  assert.ok(driveJs.includes('ident.providerUserId'));
});
