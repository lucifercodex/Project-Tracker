'use strict';

const crypto = require('crypto');

const OAUTH_STATE_COOKIE = 'fiberops_oauth_state';
const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 1000;

const globalStore = globalThis;
if (!globalStore.__fiberopsOAuthPendingStates) {
  globalStore.__fiberopsOAuthPendingStates = new Map();
}
const pendingStates = globalStore.__fiberopsOAuthPendingStates;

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
  }
};

function unwrapRedirectWrapperUrl(raw) {
  const value = String(raw || '').trim();
  if (!value) return '';
  try {
    const parsed = new URL(value);
    if (/^(www\.)?google\.com$/i.test(parsed.hostname) && parsed.pathname === '/url') {
      const inner = parsed.searchParams.get('q') || parsed.searchParams.get('url');
      if (inner) return inner.trim();
    }
  } catch (_) {
    return value;
  }
  return value;
}

function normalizeOriginCandidate(raw) {
  const value = unwrapRedirectWrapperUrl(raw);
  if (!value) return '';
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return parsed.origin.replace(/\/+$/, '');
  } catch (_) {
    return '';
  }
}

function getAppUrl() {
  return normalizeOriginCandidate(process.env.APP_URL || process.env.PUBLIC_APP_URL || '');
}

const DEFAULT_ALLOWED_OAUTH_ORIGINS = [
  'https://fiberops.ai.studio'
];

function getAllowedOAuthOrigins() {
  const origins = new Set(DEFAULT_ALLOWED_OAUTH_ORIGINS);
  const candidates = [process.env.APP_URL, process.env.PUBLIC_APP_URL];
  if (process.env.OAUTH_ALLOWED_ORIGINS) {
    candidates.push(...String(process.env.OAUTH_ALLOWED_ORIGINS).split(','));
  }
  for (const raw of candidates) {
    const origin = normalizeOriginCandidate(raw);
    if (origin) origins.add(origin);
  }
  return origins;
}

function getExpectedOrigin() {
  return getAppUrl();
}

function isAllowedRequestOrigin(originHeader) {
  const allowed = getAllowedOAuthOrigins();
  if (!allowed.size || !originHeader) return false;
  const candidate = normalizeOriginCandidate(originHeader);
  return Boolean(candidate && allowed.has(candidate));
}

function getOAuthRedirectUri(providerId) {
  const id = String(providerId || '').trim().toLowerCase();
  if (!OAUTH_PROVIDERS[id]) return '';
  const base = getAppUrl();
  if (!base) return '';
  return `${base}/auth/callback/${id}`;
}

function getOAuthRedirectUriForRequest(providerId, req) {
  const id = String(providerId || '').trim().toLowerCase();
  if (!OAUTH_PROVIDERS[id]) return '';
  const allowed = getAllowedOAuthOrigins();
  const fallback = getOAuthRedirectUri(id);
  if (!req || !req.headers) return fallback;

  const tryMatchOrigin = rawUrl => {
    const origin = normalizeOriginCandidate(rawUrl);
    if (!origin) return '';
    if (allowed.has(origin)) return `${origin}/auth/callback/${id}`;
    return '';
  };

  if (req.query && typeof req.query.clientOrigin === 'string') {
    const matched = tryMatchOrigin(req.query.clientOrigin);
    if (matched) return matched;
  }
  if (req.headers.origin) {
    const matched = tryMatchOrigin(req.headers.origin);
    if (matched) return matched;
  }
  if (req.headers.referer) {
    const matched = tryMatchOrigin(req.headers.referer);
    if (matched) return matched;
  }
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  const protocol = forwardedProto === 'https' || forwardedProto === 'http'
    ? forwardedProto
    : (req.protocol === 'https' || req.secure ? 'https' : 'https');
  const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
  if (forwardedHost) {
    const matched = tryMatchOrigin(`${protocol}://${forwardedHost}`);
    if (matched) return matched;
  }
  if (req.headers.host) {
    const matched = tryMatchOrigin(`${protocol}://${String(req.headers.host).trim()}`);
    if (matched) return matched;
  }
  return fallback;
}

function formatOAuthErrorMessage(errCode, errDesc, providerLabel = 'LinkedIn', redirectUri = '') {
  const code = String(errCode || '').trim().toLowerCase();
  const desc = String(errDesc || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 220);
  if (code === 'invalid_redirect_uri' || /redirect_uri/i.test(desc)) {
    return redirectUri
      ? `${providerLabel} rejected the Redirect URL. Register this exact URL in your ${providerLabel} Developer App: ${redirectUri}`
      : `${providerLabel} rejected the Redirect URL. Check your Authorized Redirect URLs in the ${providerLabel} Developer Portal.`;
  }
  if (code === 'invalid_client' || /client_id|client_secret|invalid client/i.test(desc)) {
    return `${providerLabel} credentials were rejected. Verify LINKEDIN_CLIENT_ID and LINKEDIN_CLIENT_SECRET in your server environment settings.`;
  }
  if (code === 'unauthorized_scope_error' || /scope/i.test(desc)) {
    return `${providerLabel} denied the requested scope (openid profile email). Enable "Sign In with LinkedIn using OpenID Connect" in your LinkedIn Developer App Products tab.`;
  }
  if (code === 'access_denied' || code === 'user_cancelled_login' || code === 'user_cancelled_authorize') {
    return `${providerLabel} sign-in was cancelled.`;
  }
  if (code === 'invalid_grant' || /authorization code/i.test(desc)) {
    return `${providerLabel} authorization code expired or was already used. Please click Continue with ${providerLabel} again.`;
  }
  if (desc) return `${providerLabel} sign-in failed: ${desc}`;
  return `${providerLabel} sign-in failed. Please try again or verify the Redirect URL and credentials in LinkedIn Developer Portal.`;
}

function getConfiguredOAuthProviders(req = null) {
  return Object.values(OAUTH_PROVIDERS).map(provider => {
    const configured = Boolean(
      String(process.env[provider.clientIdEnv] || '').trim() &&
      String(process.env[provider.clientSecretEnv] || '').trim()
    );
    return {
      id: provider.id,
      label: provider.label,
      configured,
      redirectUri: req ? getOAuthRedirectUriForRequest(provider.id, req) : getOAuthRedirectUri(provider.id)
    };
  });
}

function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value || ''), 'utf8').digest('hex');
}

function createOAuthState({ provider, mode = 'login', linkUserId = '', projectId = '', redirectUri = '' }) {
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
    provider: String(provider || '').trim().toLowerCase(),
    mode: mode === 'link' ? 'link' : mode === 'signup' ? 'signup' : 'login',
    linkUserId: String(linkUserId || '').trim(),
    projectId: String(projectId || '').trim().slice(0, 120),
    redirectUri: String(redirectUri || '').trim(),
    nonceHash: sha256Hex(nonce),
    expiresAt: now + STATE_TTL_MS
  });
  return { state, nonce };
}

function consumeOAuthState(incomingState, cookieNonce, expectedProvider) {
  if (!incomingState || !cookieNonce) return null;
  const key = String(incomingState);
  const entry = pendingStates.get(key);
  if (!entry) return null;
  pendingStates.delete(key); // Single-use
  if (entry.expiresAt <= Date.now()) return null;
  if (expectedProvider && entry.provider !== String(expectedProvider).trim().toLowerCase()) {
    return null;
  }
  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
    return null;
  }
  return entry;
}

function initialsFromName(rawName) {
  const cleaned = String(rawName || '')
    .trim()
    .replace(/[^A-Za-z0-9\s.'-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return 'U';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  const first = parts[0].charAt(0).toUpperCase();
  const last = parts[parts.length - 1].charAt(0).toUpperCase();
  return `${first}.${last}`.slice(0, 4);
}

function safeAvatarUrl(raw) {
  const value = String(raw || '').trim();
  if (!value || value.length > 512) return '';
  try {
    const parsed = new URL(value);
    if (parsed.protocol === 'https:') return parsed.toString();
  } catch (_) {
    return '';
  }
  return '';
}

function normalizeOAuthProfile(providerId, rawProfile = {}) {
  const id = String(providerId || '').trim().toLowerCase();
  if (!OAUTH_PROVIDERS[id] || !rawProfile || typeof rawProfile !== 'object') {
    return { provider: id, providerUserId: '', email: '', name: '', initials: 'U', avatarUrl: '' };
  }
  const providerUserId = String(rawProfile.sub || rawProfile.id || '').trim().slice(0, 128);
  const email = String(rawProfile.email || '').trim().toLowerCase().slice(0, 200);
  const emailVerified = rawProfile.email_verified !== false && String(rawProfile.email_verified ?? 'true').toLowerCase() !== 'false';
  const fullName = String(
    rawProfile.name ||
    [rawProfile.given_name, rawProfile.family_name].filter(Boolean).join(' ') ||
    (email ? email.split('@')[0] : '') ||
    'LinkedIn User'
  ).trim().slice(0, 100);
  return {
    provider: id,
    providerUserId,
    email,
    emailVerified,
    name: fullName,
    initials: initialsFromName(fullName),
    avatarUrl: safeAvatarUrl(rawProfile.picture || '')
  };
}

function publicOAuthIdentity(identity) {
  if (!identity || typeof identity !== 'object') return null;
  const providerId = String(identity.provider || '').trim().toLowerCase();
  const provider = OAUTH_PROVIDERS[providerId];
  if (!provider) return null;
  return {
    id: String(identity.id || ''),
    provider: providerId,
    providerLabel: provider.label,
    providerUserId: String(identity.providerUserId || ''),
    email: String(identity.email || ''),
    displayName: String(identity.displayName || ''),
    avatarUrl: safeAvatarUrl(identity.avatarUrl || ''),
    linkedAt: String(identity.linkedAt || '')
  };
}

function renderOAuthCallbackHtml(success, details = {}) {
  const payload = success
    ? {
        type: 'OAUTH_AUTH_SUCCESS',
        status: details.status || 'signed_in',
        provider: details.provider || 'linkedin',
        email: details.email || '',
        employeeId: details.employeeId || '',
        message: details.message || ''
      }
    : {
        type: 'OAUTH_AUTH_ERROR',
        provider: details.provider || 'linkedin',
        error: details.error || 'LinkedIn authentication failed.'
      };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const headline = success
    ? (details.status === 'linked'
        ? 'LinkedIn Connected'
        : details.status === 'pending_approval'
          ? 'Application Submitted'
          : 'Sign-In Complete')
    : 'Sign-In Not Completed';
  const bodyText = success
    ? (details.message || 'Authentication successful. This window will close automatically.')
    : (details.error || 'Authentication failed. You can close this window and try again.');
  const escHtml = text => String(text || '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));

  const cspNonce = typeof details.cspNonce === 'string' && /^[A-Za-z0-9+/=_-]{8,128}$/.test(details.cspNonce)
    ? details.cspNonce
    : '';
  const nonceAttr = cspNonce ? ` nonce="${escHtml(cspNonce)}"` : '';

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escHtml(headline)} · FiberOps</title>
    <style>
      body { font-family: Inter, system-ui, -apple-system, sans-serif; margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; background: #0f172a; color: #f8fafc; padding: 24px; text-align: center; }
      .card { max-width: 400px; background: #1e293b; border: 1px solid #334155; border-radius: 16px; padding: 24px; box-shadow: 0 20px 50px rgba(2,6,23,.45); }
      h1 { font-size: 18px; margin: 0 0 8px; }
      p { font-size: 13px; color: #cbd5e1; line-height: 1.5; margin: 0; }
      .actions { margin-top: 16px; display: flex; gap: 8px; justify-content: center; }
      button, a { display: inline-flex; align-items: center; justify-content: center; padding: 8px 14px; border-radius: 8px; font-size: 12px; font-weight: 600; text-decoration: none; cursor: pointer; border: 1px solid #475569; background: #334155; color: #f8fafc; }
      a.primary { background: #2563eb; border-color: #2563eb; }
    </style>
  </head>
  <body>
    <div class="card">
      <h1>${escHtml(headline)}</h1>
      <p>${escHtml(bodyText)}</p>
      <div class="actions">
        <button type="button" id="oauth-close-btn">Close window</button>
        ${!success ? '<a href="/" class="primary">Return to FiberOps</a>' : ''}
      </div>
    </div>
    <script${nonceAttr}>
      (function () {
        var msg = ${safeJson};
        var closeBtn = document.getElementById('oauth-close-btn');
        if (closeBtn) {
          closeBtn.addEventListener('click', function () {
            try { window.close(); } catch (_) {}
          });
        }
        if (window.opener && !window.opener.closed) {
          try {
            window.opener.postMessage(msg, window.location.origin);
          } catch (_) {}
          try { window.close(); } catch (_) {}
        } else if (msg && msg.type === 'OAUTH_AUTH_SUCCESS') {
          window.location.href = '/';
        }
      })();
    </script>
  </body>
</html>`;
}

module.exports = {
  OAUTH_STATE_COOKIE,
  OAUTH_PROVIDERS,
  getAppUrl,
  getAllowedOAuthOrigins,
  getExpectedOrigin,
  isAllowedRequestOrigin,
  getOAuthRedirectUri,
  getOAuthRedirectUriForRequest,
  getConfiguredOAuthProviders,
  formatOAuthErrorMessage,
  createOAuthState,
  consumeOAuthState,
  normalizeOAuthProfile,
  publicOAuthIdentity,
  renderOAuthCallbackHtml
};
