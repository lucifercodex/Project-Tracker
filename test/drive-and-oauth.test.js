'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const {
  OAUTH_PROVIDERS,
  getOAuthRedirectUri,
  getOAuthRedirectUriForRequest,
  createOAuthState,
  consumeOAuthState,
  normalizeOAuthProfile,
  publicOAuthIdentity,
  renderOAuthCallbackHtml
} = require('../drive-and-oauth');
const { emptyDB, normalizeDB } = require('../storage');

test('storage schema initializes and normalizes oauthIdentities without userFiles', () => {
  const fresh = emptyDB();
  assert.deepEqual(fresh.oauthIdentities, []);
  assert.equal('userFiles' in fresh, false);

  const repaired = normalizeDB({ oauthIdentities: 'bad' });
  assert.deepEqual(repaired.oauthIdentities, []);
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

    process.env.APP_URL = 'https://fiberops-631344084164.asia-southeast1.run.app';
    assert.equal(
      getOAuthRedirectUriForRequest('linkedin', { headers: { origin: 'https://fiberops.ai.studio' } }),
      'https://fiberops.ai.studio/auth/callback/linkedin'
    );
    assert.equal(
      getOAuthRedirectUriForRequest('linkedin', { headers: { referer: 'https://fiberops.ai.studio/login' } }),
      'https://fiberops.ai.studio/auth/callback/linkedin'
    );
    assert.equal(
      getOAuthRedirectUriForRequest('linkedin', { headers: { 'x-forwarded-host': 'fiberops.ai.studio' } }),
      'https://fiberops.ai.studio/auth/callback/linkedin'
    );
    assert.equal(
      getOAuthRedirectUriForRequest('linkedin', { headers: { origin: 'https://evil.example.com', host: 'evil.example.com' } }),
      'https://fiberops-631344084164.asia-southeast1.run.app/auth/callback/linkedin'
    );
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

test('OAuth UI and LinkedIn profile wiring remain intact after Drive removal', () => {
  const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const driveJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'drive.js'), 'utf8');
  const serverJs = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

  assert.ok(appJs.includes('FiberOpsOAuth'));
  assert.ok(appJs.includes('profile-oauth-card'));
  assert.ok(appJs.includes('function suggestInitialsFromName'));
  assert.ok(appJs.includes('function bindInitialsSuggestion'));
  assert.ok(appJs.includes('u.linkedinId'));
  assert.ok(serverJs.includes('linkedinId: profile.providerUserId'));
  assert.ok(driveJs.includes('event.origin !== window.location.origin'));
  assert.ok(driveJs.includes('ident.providerUserId'));

  assert.equal(appJs.includes('FiberOpsDrive'), false);
  assert.equal(appJs.includes('profile-drive-card'), false);
  assert.equal(driveJs.includes('FiberOpsDrive'), false);
  assert.equal(serverJs.includes('/api/drive/files'), false);
  assert.equal(serverJs.includes('DRIVE_DIR'), false);
});
