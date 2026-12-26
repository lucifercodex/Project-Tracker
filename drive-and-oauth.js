'use strict';

const crypto = require('crypto');

const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 1000;
const OAUTH_STATE_COOKIE = 'oauth_state_nonce';

const OAUTH_PROVIDERS = {
  linkedin: {
    id: 'linkedin',
    label: 'LinkedIn',
    clientIdEnv: 'LINKEDIN_CLIENT_ID',
    clientSecretEnv: 'LINKEDIN_CLIENT_SECRET',
    authorizeUrl: 'https://www.linkedin.com/oauth/v2/authorization',
    tokenUrl: 'https://www.linkedin.com/oauth/v2/accessToken',
    userInfoUrl: 'https://api.linkedin.com/v2/userinfo',
    scope: 'openid profile email'
  },
  google: {
    id: 'google',
    label: 'Google',
    clientIdEnv: 'GOOGLE_CLIENT_ID',
    clientSecretEnv: 'GOOGLE_CLIENT_SECRET',
    authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    userInfoUrl: 'https://openidconnect.googleapis.com/v1/userinfo',
    scope: 'openid email profile'
  }
};

const globalStore = globalThis;
if (!(globalStore.__fiberOpsOAuthStates instanceof Map)) {
  globalStore.__fiberOpsOAuthStates = new Map();
}
const pendingStates = globalStore.__fiberOpsOAuthStates;

function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value || ''), 'utf8').digest('hex');
}

function getAppUrl() {
  let raw = String(process.env.APP_URL || process.env.PUBLIC_APP_URL || 'http://localhost:3000').trim();
  try {
    const parsed = new URL(raw);
    if ((parsed.hostname === 'www.google.com' || parsed.hostname === 'google.com') && parsed.pathname === '/url') {
      const target = parsed.searchParams.get('q') || parsed.searchParams.get('url') || '';
      const unwrapped = new URL(target);
      if (unwrapped.protocol === 'https:' || unwrapped.protocol === 'http:') {
        raw = unwrapped.origin;
      }
    }
  } catch (_) {}
  return raw.replace(/\/+$/, '');
}

function getExpectedOrigin() {
  try {
    return new URL(getAppUrl()).origin;
  } catch (_) {
    return 'http://localhost:3000';
  }
}

const DEFAULT_TRUSTED_CUSTOM_ORIGINS = ['https://fiberops.ai.studio'];

function getAllowedOAuthOrigins() {
  const allowed = new Set();
  const addOrigin = raw => {
    const val = String(raw || '').trim();
    if (!val) return;
    try {
      const parsed = new URL(val);
      if (parsed.protocol === 'https:' || (parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'))) {
        allowed.add(parsed.origin.toLowerCase());
      }
    } catch (_) {}
  };
  addOrigin(getAppUrl());
  addOrigin(process.env.PUBLIC_APP_URL);
  for (const extra of String(process.env.OAUTH_ALLOWED_ORIGINS || '').split(',')) {
    addOrigin(extra);
  }
  for (const origin of DEFAULT_TRUSTED_CUSTOM_ORIGINS) {
    addOrigin(origin);
  }
  return allowed;
}

function getOAuthRedirectUri(providerId) {
  const id = String(providerId || '').trim().toLowerCase();
  if (!OAUTH_PROVIDERS[id]) return '';
  return `${getAppUrl()}/auth/callback/${id}`;
}

function getOAuthRedirectUriForRequest(providerId, req) {
  const id = String(providerId || '').trim().toLowerCase();
  if (!OAUTH_PROVIDERS[id]) return '';
  const fallback = `${getAppUrl()}/auth/callback/${id}`;
  if (!req || !req.headers) return fallback;

  const allowed = getAllowedOAuthOrigins();
  const candidates = [];
  if (req.headers.origin) candidates.push(String(req.headers.origin).trim());
  if (req.headers.referer) {
    try { candidates.push(new URL(String(req.headers.referer).trim()).origin); } catch (_) {}
  }
  const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
  if (forwardedHost) candidates.push(`https://${forwardedHost}`);
  const host = String(req.headers.host || '').split(',')[0].trim();
  if (host) candidates.push(`https://${host}`);

  for (const raw of candidates) {
    try {
      const parsed = new URL(raw);
      const origin = parsed.origin.toLowerCase();
      if (allowed.has(origin)) {
        return `${parsed.origin}/auth/callback/${id}`;
      }
    } catch (_) {}
  }
  return fallback;
}

function getConfiguredOAuthProviders() {
  const out = {};
  for (const [id, cfg] of Object.entries(OAUTH_PROVIDERS)) {
    const clientId = String(process.env[cfg.clientIdEnv] || '').trim();
    const clientSecret = String(process.env[cfg.clientSecretEnv] || '').trim();
    out[id] = {
      id,
      label: cfg.label,
      configured: Boolean(clientId && clientSecret)
    };
  }
  return out;
}

function createOAuthState(meta = {}) {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (!entry || entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    provider: String(meta.provider || '').toLowerCase(),
    mode: meta.mode === 'link' ? 'link' : meta.mode === 'signup' ? 'signup' : 'login',
    linkUserId: meta.linkUserId ? String(meta.linkUserId) : '',
    projectId: meta.projectId ? String(meta.projectId) : '',
    redirectUri: typeof meta.redirectUri === 'string' ? meta.redirectUri.trim() : '',
    expiresAt: now + STATE_TTL_MS
  });
  return { state, nonce };
}

function consumeOAuthState(incomingState, cookieNonce, expectedProvider) {
  if (!incomingState || !cookieNonce) return null;
  const entry = pendingStates.get(incomingState);
  if (!entry) return null;
  pendingStates.delete(incomingState); // Single-use
  if (entry.expiresAt <= Date.now()) return null;
  if (expectedProvider && entry.provider !== String(expectedProvider).toLowerCase()) return null;
  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
    return null;
  }
  return entry;
}

function deriveInitials(name, fallbackEmail = '') {
  const cleanName = String(name || '').trim();
  if (cleanName) {
    const parts = cleanName.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      const a = parts[0].replace(/[^A-Za-z0-9]/g, '')[0] || '';
      const b = parts[parts.length - 1].replace(/[^A-Za-z0-9]/g, '')[0] || '';
      if (a && b) return `${a}.${b}`.toUpperCase();
    }
    const single = cleanName.replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase();
    if (single) return single;
  }
  const local = String(fallbackEmail || '').split('@')[0].replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase();
  return local || 'U';
}

function normalizeOAuthProfile(providerId, raw) {
  const data = raw && typeof raw === 'object' ? raw : {};
  let providerUserId = '';
  let email = '';
  let name = '';
  let avatarUrl = '';

  if (providerId === 'linkedin' || providerId === 'google') {
    providerUserId = String(data.sub || data.id || '').trim();
    email = String(data.email || '').trim().toLowerCase();
    name = String(data.name || [data.given_name, data.family_name].filter(Boolean).join(' ') || '').trim();
    avatarUrl = typeof data.picture === 'string' && /^https:\/\//i.test(data.picture) ? data.picture.slice(0, 500) : '';
  }

  if (!name && email) name = email.split('@')[0].replace(/[._-]+/g, ' ').trim();
  name = name.replace(/[\r\n<>]/g, '').trim().slice(0, 100) || 'FiberOps User';
  const initials = deriveInitials(name, email);

  return {
    provider: providerId,
    providerUserId: providerUserId.slice(0, 160),
    email: email.slice(0, 180),
    name,
    initials,
    avatarUrl
  };
}

function publicOAuthIdentity(identity) {
  if (!identity || typeof identity !== 'object') return null;
  const provider = String(identity.provider || '').toLowerCase();
  if (!OAUTH_PROVIDERS[provider]) return null;
  return {
    id: String(identity.id || ''),
    userId: String(identity.userId || ''),
    provider,
    providerLabel: OAUTH_PROVIDERS[provider].label,
    providerUserId: String(identity.providerUserId || ''),
    email: String(identity.email || ''),
    displayName: String(identity.displayName || ''),
    avatarUrl: typeof identity.avatarUrl === 'string' && /^https:\/\//i.test(identity.avatarUrl) ? identity.avatarUrl : '',
    linkedAt: String(identity.linkedAt || '')
  };
}

function renderOAuthCallbackHtml(success, detail = {}) {
  const payload = success
    ? {
        type: 'OAUTH_AUTH_SUCCESS',
        status: detail.status || 'signed_in',
        provider: detail.provider || '',
        email: detail.email || '',
        employeeId: detail.employeeId || '',
        message: detail.message || ''
      }
    : {
        type: 'OAUTH_AUTH_ERROR',
        provider: detail.provider || '',
        error: detail.error || 'Authentication failed'
      };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
  const escapeHtml = value => String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
  const statusText = success
    ? (detail.status === 'pending_approval'
      ? 'Application submitted! You can close this window.'
      : 'Authentication complete. This window will close automatically.')
    : escapeHtml(detail.error || 'Authentication failed. You can close this window and try again.');
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>FiberOps Sign-In</title>
    <style>
      body{font-family:system-ui,-apple-system,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;background:#0f172a;color:#e2e8f0;padding:24px;text-align:center}
      .card{max-width:360px;background:#1e293b;border:1px solid #334155;border-radius:16px;padding:24px}
      h1{font-size:18px;margin:0 0 8px}
      p{font-size:13px;color:#94a3b8;margin:0;line-height:1.5}
    </style>
  </head>
  <body>
    <div class="card">
      <h1>${success ? 'Connected' : 'Unable to Connect'}</h1>
      <p>${statusText}</p>
    </div>
    <script>
      (function () {
        var msg = ${safeJson};
        try {
          if (window.opener && !window.opener.closed) {
            window.opener.postMessage(msg, window.location.origin);
            window.close();
            return;
          }
        } catch (e) {}
        setTimeout(function () { window.location.href = '/'; }, 1400);
      })();
    </script>
  </body>
</html>`;
}

module.exports = {
  OAUTH_STATE_COOKIE,
  OAUTH_PROVIDERS,
  getAppUrl,
  getExpectedOrigin,
  getAllowedOAuthOrigins,
  getOAuthRedirectUri,
  getOAuthRedirectUriForRequest,
  getConfiguredOAuthProviders,
  createOAuthState,
  consumeOAuthState,
  deriveInitials,
  normalizeOAuthProfile,
  publicOAuthIdentity,
  renderOAuthCallbackHtml
};
