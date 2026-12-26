'use strict';

const crypto = require('crypto');
const path = require('path');

const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 1000;
const OAUTH_STATE_COOKIE = 'oauth_state_nonce';

const MAX_DRIVE_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_CHAT_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5 MB
const DEFAULT_DRIVE_QUOTA_MB = 100;

const ALLOWED_DRIVE_EXTENSIONS = new Set([
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
  '.csv', '.txt', '.md', '.json',
  '.png', '.jpg', '.jpeg', '.webp', '.gif',
  '.zip', '.kmz', '.kml', '.dwg', '.dxf'
]);

const BLOCKED_DRIVE_EXTENSIONS = new Set([
  '.html', '.htm', '.xhtml', '.svg', '.js', '.mjs', '.cjs', '.ts',
  '.php', '.py', '.rb', '.sh', '.bash', '.bat', '.cmd', '.ps1',
  '.exe', '.dll', '.msi', '.app', '.dmg', '.vbs', '.jar', '.scr'
]);

const SAFE_MIME_BY_EXT = {
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.csv': 'text/csv',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.zip': 'application/zip',
  '.kmz': 'application/vnd.google-earth.kmz',
  '.kml': 'application/vnd.google-earth.kml+xml',
  '.dwg': 'application/acad',
  '.dxf': 'application/dxf'
};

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

function getOAuthRedirectUri(providerId) {
  const id = String(providerId || '').trim().toLowerCase();
  if (!OAUTH_PROVIDERS[id]) return '';
  return `${getAppUrl()}/auth/callback/${id}`;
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
  const statusText = success
    ? (detail.status === 'pending_approval'
      ? 'Application submitted! You can close this window.'
      : 'Authentication complete. This window will close automatically.')
    : 'Authentication failed. You can close this window and try again.';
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

// =========================================================================
// PER-PROFILE DRIVE STORAGE & FILE ATTACHMENT HELPERS
// =========================================================================

function getUserDriveQuotaBytes() {
  const raw = Number.parseInt(process.env.USER_DRIVE_QUOTA_MB || '', 10);
  const mb = Number.isFinite(raw) && raw >= 5 && raw <= 10240 ? raw : DEFAULT_DRIVE_QUOTA_MB;
  return mb * 1024 * 1024;
}

function sanitizeFileName(raw) {
  const base = String(raw || 'file')
    .replace(/\\/g, '/')
    .split('/')
    .pop() || 'file';
  const cleaned = base
    .replace(/[\x00-\x1f\x7f<>:"/\\|?*]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  const safe = cleaned.replace(/^\.+/, '') || 'file';
  return safe.slice(0, 140);
}

function safeOwnerSegment(ownerId) {
  return String(ownerId || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80) || 'unknown';
}

function safeResolveUserFilePath(driveRoot, ownerId, storedName) {
  const root = path.resolve(driveRoot);
  const ownerDir = path.resolve(root, safeOwnerSegment(ownerId));
  if (!ownerDir.startsWith(root + path.sep)) {
    throw new Error('Invalid storage owner path.');
  }
  const rawStored = String(storedName || '');
  if (!rawStored || rawStored.includes('/') || rawStored.includes('\\') || rawStored.includes('..') || !/^[a-zA-Z0-9._-]+$/.test(rawStored)) {
    throw new Error('Invalid stored file name.');
  }
  const cleanStored = rawStored;
  const fullPath = path.resolve(ownerDir, cleanStored);
  if (!fullPath.startsWith(ownerDir + path.sep)) {
    throw new Error('Path traversal rejected.');
  }
  return { ownerDir, fullPath };
}

function validateDriveUpload({ fileName, mimeType, dataBase64, maxBytes = MAX_DRIVE_FILE_BYTES } = {}) {
  const cleanName = sanitizeFileName(fileName);
  const ext = path.extname(cleanName).toLowerCase();
  if (!ext) {
    return { ok: false, error: 'File must have a supported extension (PDF, Office, CSV, TXT, PNG, JPG, ZIP, KMZ, etc.).' };
  }
  if (BLOCKED_DRIVE_EXTENSIONS.has(ext) || !ALLOWED_DRIVE_EXTENSIONS.has(ext)) {
    return { ok: false, error: `File type "${ext}" is not allowed for security reasons.` };
  }
  if (typeof dataBase64 !== 'string' || !dataBase64.trim()) {
    return { ok: false, error: 'File content is empty.' };
  }
  let rawB64 = dataBase64.trim();
  const dataUrlIdx = rawB64.indexOf(';base64,');
  if (rawB64.startsWith('data:') && dataUrlIdx !== -1) {
    rawB64 = rawB64.slice(dataUrlIdx + 8);
  }
  rawB64 = rawB64.replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/=]+$/.test(rawB64)) {
    return { ok: false, error: 'Invalid base64 file encoding.' };
  }
  const buffer = Buffer.from(rawB64, 'base64');
  if (!buffer.length) {
    return { ok: false, error: 'Uploaded file is empty.' };
  }
  if (buffer.length > maxBytes) {
    const maxMb = Math.round((maxBytes / (1024 * 1024)) * 10) / 10;
    return { ok: false, error: `File exceeds the ${maxMb} MB upload limit.` };
  }
  const canonicalMime = SAFE_MIME_BY_EXT[ext] || 'application/octet-stream';
  return {
    ok: true,
    fileName: cleanName,
    ext,
    mimeType: canonicalMime,
    size: buffer.length,
    buffer,
    declaredMime: typeof mimeType === 'string' ? mimeType.slice(0, 100) : ''
  };
}

function detectExternalLinkProvider(hostname) {
  const host = String(hostname || '').toLowerCase();
  if (host === 'drive.google.com' || host === 'docs.google.com' || host.endsWith('.google.com')) return 'Google Drive';
  if (host === 'onedrive.live.com' || host === '1drv.ms' || host.endsWith('.sharepoint.com')) return 'OneDrive';
  if (host === 'www.dropbox.com' || host === 'dropbox.com' || host.endsWith('.dropboxusercontent.com')) return 'Dropbox';
  if (host === 'app.box.com' || host.endsWith('.box.com')) return 'Box';
  return 'External Link';
}

function validateExternalDriveUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || trimmed.length > 1500) {
    return { ok: false, error: 'Enter a valid HTTPS share link.' };
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch (_) {
    return { ok: false, error: 'Invalid URL format.' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only secure https:// links are allowed.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Links with embedded credentials are not allowed.' };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host.endsWith('.local') ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  ) {
    return { ok: false, error: 'Local or private network links are not allowed.' };
  }
  return {
    ok: true,
    url: parsed.toString(),
    provider: detectExternalLinkProvider(host)
  };
}

function computeUserStorageUsage(userFiles, userId, quotaBytes = getUserDriveQuotaBytes()) {
  const list = Array.isArray(userFiles) ? userFiles : [];
  let usedBytes = 0;
  let fileCount = 0;
  for (const file of list) {
    if (!file || file.ownerId !== userId) continue;
    fileCount += 1;
    if (file.source !== 'external_link') {
      const sz = Number(file.size || 0);
      if (Number.isFinite(sz) && sz > 0) usedBytes += sz;
    }
  }
  const percent = quotaBytes > 0 ? Math.min(100, Math.round((usedBytes / quotaBytes) * 1000) / 10) : 0;
  return { usedBytes, quotaBytes, fileCount, percent };
}

function canUserAccessDriveFile(user, file) {
  if (!user || !user.id || !file || !file.id) return false;
  if (file.ownerId === user.id) return true;
  if (user.role === 'Admin') return true;
  if (file.sharedWithBoardroom === true) return true;
  const sharedIds = Array.isArray(file.sharedWithUserIds) ? file.sharedWithUserIds : [];
  return sharedIds.includes(user.id);
}

function publicDriveFile(file, usersById = new Map()) {
  if (!file || typeof file !== 'object') return null;
  const owner = usersById.get(file.ownerId) || null;
  const sharedIds = Array.isArray(file.sharedWithUserIds) ? file.sharedWithUserIds : [];
  const sharedUsers = sharedIds
    .map(id => usersById.get(id))
    .filter(Boolean)
    .map(u => ({ id: u.id, name: u.name, employeeId: u.employeeId || '' }));
  const isExternal = file.source === 'external_link';
  return {
    id: String(file.id || ''),
    ownerId: String(file.ownerId || ''),
    ownerName: owner ? owner.name : String(file.ownerName || 'User'),
    name: String(file.name || 'Untitled'),
    mimeType: String(file.mimeType || 'application/octet-stream'),
    ext: String(file.ext || ''),
    size: isExternal ? 0 : Number(file.size || 0),
    source: isExternal ? 'external_link' : (file.source === 'chat_upload' ? 'chat_upload' : 'drive'),
    externalUrl: isExternal ? String(file.externalUrl || '') : '',
    linkProvider: isExternal ? String(file.linkProvider || 'External Link') : '',
    downloadUrl: isExternal ? '' : `/api/drive/files/${encodeURIComponent(file.id)}/download`,
    sharedWithUserIds: sharedIds,
    sharedUsers,
    sharedWithBoardroom: Boolean(file.sharedWithBoardroom),
    createdAt: String(file.createdAt || '')
  };
}

function buildChatFileAttachment(file) {
  if (!file || !file.id) return null;
  const isExternal = file.source === 'external_link';
  return {
    fileId: String(file.id),
    name: sanitizeFileName(file.name || 'file'),
    mimeType: String(file.mimeType || 'application/octet-stream'),
    ext: String(file.ext || path.extname(file.name || '').toLowerCase() || ''),
    size: isExternal ? 0 : Number(file.size || 0),
    source: isExternal ? 'external_link' : 'drive',
    url: isExternal ? String(file.externalUrl || '') : `/api/drive/files/${encodeURIComponent(file.id)}/download`,
    linkProvider: isExternal ? String(file.linkProvider || 'External Link') : ''
  };
}

function formatBytes(bytes) {
  const n = Number(bytes || 0);
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

module.exports = {
  OAUTH_STATE_COOKIE,
  OAUTH_PROVIDERS,
  MAX_DRIVE_FILE_BYTES,
  MAX_CHAT_ATTACHMENT_BYTES,
  ALLOWED_DRIVE_EXTENSIONS,
  BLOCKED_DRIVE_EXTENSIONS,
  getAppUrl,
  getExpectedOrigin,
  getOAuthRedirectUri,
  getConfiguredOAuthProviders,
  createOAuthState,
  consumeOAuthState,
  deriveInitials,
  normalizeOAuthProfile,
  publicOAuthIdentity,
  renderOAuthCallbackHtml,
  getUserDriveQuotaBytes,
  sanitizeFileName,
  safeOwnerSegment,
  safeResolveUserFilePath,
  validateDriveUpload,
  detectExternalLinkProvider,
  validateExternalDriveUrl,
  computeUserStorageUsage,
  canUserAccessDriveFile,
  publicDriveFile,
  buildChatFileAttachment,
  formatBytes
};
