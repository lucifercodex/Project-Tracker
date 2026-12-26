'use strict';

const express = require('express');
const compression = require('compression');
const http = require('http');
const { Server } = require('socket.io');
const { createStorage, emptyDB, normalizeDB, FileStorage } = require('./storage');
const { same, mergeNewEntries } = require('./activity-history');
const { passwordValidationError } = require('./password-policy');
const { requiredTaskAuditActions } = require('./task-audit');
const { validateBackupEnvelope, validateBackupData } = require('./backup-validation');
const { attendanceForViewer, leavesForViewer, activityLogsForViewer, mergeAttendanceForEmployee } = require('./state-security');
const { createAssignmentNotifications, backfillExistingAssignments, pendingAssignmentNotifications, acknowledgeAssignmentNotifications } = require('./assignment-notifications');
const { processSmartNotifications, acknowledgeSmartNotifications } = require('./smart-notifications');
const { processShiftPushReminders, isShiftReminderStillRelevant } = require('./shift-reminders');
const { upsertPushSubscription, listUserPushDevices, removePushDevice, unbindPushSession, unbindPushUser, prunePushSubscriptions, activePushSubscriptionsForNotification, buildPushPayload } = require('./push-notifications');
const QRCode = require('qrcode');
const { createXlsxWorkbook, MIME_XLSX } = require('./excel-export');
const { validateForecastPlans } = require('./forecast-planning');
const { cleanGuideline } = require('./guidelines');
const {
  CHAT_RETENTION_DAYS,
  BOARDROOM_CHANNEL_ID,
  MAX_CHAT_TEXT_LENGTH,
  dmChannelId,
  canUserAccessChannel,
  canUserAccessMessage,
  expiresAtFor,
  pruneExpiredChatMessages,
  validateChatImageData,
  validateChatImageName,
  hasEveryoneMention,
  extractChatMentions,
  extractJobMentions,
  extractTaskMentions,
  computeUnreadSummary,
  collectPeerReceiptMaps
} = require('./chat');
const {
  HELP_CATEGORIES,
  MAX_HELP_POSTS,
  MAX_HELP_REPLIES_PER_POST,
  MAX_HELP_TITLE_LENGTH,
  MAX_HELP_BODY_LENGTH,
  MAX_HELP_REPLY_LENGTH,
  normalizeHelpCategory,
  canModerateHelpPost,
  canDeleteHelpReply,
  validateHelpImageData,
  validateHelpImageName,
  normalizeHelpPost,
  togglePostUpvote
} = require('./help-community');
const {
  KUDOS_TAGS,
  WORKLOAD_STATUSES,
  IDEA_STATUSES,
  MAX_KUDOS,
  MAX_CHECKINS,
  MAX_HANDOFFS,
  MAX_POLLS,
  MAX_IDEAS,
  dateKeyInZone,
  cleanText,
  cleanSingleLine,
  normalizeTeamEngagement,
  canManageEngagementItem,
  buildEngagementSummary,
  awardCompanionXp
} = require('./engagement');
const {
  DEFAULT_PROJECT_ID,
  DEFAULT_TASK_CATEGORIES,
  DEFAULT_JOB_FIELDS,
  createBlankJobFields,
  slugifyProjectId,
  normalizeTaskCategories,
  normalizeJobFields,
  ensureProjectsState,
  userCanAccessProject,
  resolveSessionProject,
  publicProjectSummary,
  loginProjectOptions,
  validateCustomFields,
  syncTemplateTasksToOpenJobs
} = require('./projects');
const { createTypedDataBackup, validateTypedDataBackup } = require('./admin-data-backups');
const { currentDeliveredJobLogs } = require('./public/calendar-utils');
const {
  OAUTH_STATE_COOKIE,
  OAUTH_PROVIDERS,
  MAX_DRIVE_FILE_BYTES,
  MAX_CHAT_ATTACHMENT_BYTES,
  ALLOWED_DRIVE_EXTENSIONS,
  getOAuthRedirectUri,
  getConfiguredOAuthProviders,
  createOAuthState,
  consumeOAuthState,
  normalizeOAuthProfile,
  publicOAuthIdentity,
  renderOAuthCallbackHtml,
  getUserDriveQuotaBytes,
  sanitizeFileName,
  safeResolveUserFilePath,
  validateDriveUpload,
  validateExternalDriveUrl,
  computeUserStorageUsage,
  canUserAccessDriveFile,
  publicDriveFile,
  buildChatFileAttachment,
  formatBytes
} = require('./drive-and-oauth');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { promisify } = require('util');

const scrypt = promisify(crypto.scrypt);
const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  maxHttpBufferSize: 2e6,
  serveClient: true,
  pingInterval: 25000,
  pingTimeout: 20000,
  httpCompression: { threshold: 1024 },
  perMessageDeflate: {
    threshold: 2048,
    zlibDeflateOptions: { level: 3, memLevel: 7 }
  }
});
// Keep Render's reverse-proxy connections reusable while retaining enough
// headroom for the platform's request-header timeout.
server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;
server.requestTimeout = 60000;

const PORT = Number.parseInt(process.env.PORT || '', 10) || 3000;
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const DRIVE_DIR = path.join(DATA_DIR, 'user-files');
let storage = null;
const SESSION_COOKIE = 'fiberops_session';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const TASK_STATUSES = new Set(['Not Started', 'In Progress', 'Completed', 'QC Required', 'Have Doubt', 'Need Query Raise']);
const TASK_PRIORITIES = new Set(['Normal', 'Low', 'Medium', 'High', 'Critical']);
const JOB_PRIORITIES = new Set(['Normal', 'Low', 'Medium', 'High', 'Critical']);
const JOB_STATUSES = new Set(['Not Started', 'Production In Progress', 'QC In Progress', 'Delivery Today', 'In Query', 'Hold By Client', 'Completed', 'Delivered']);
const ROLES = new Set(['Admin', 'Moderator', 'User']);
const SHIFTS = new Set(['Morning', 'General', 'Evening', 'Night']);
const SHIFT_SCHEDULED_HOURS = { Morning: 8, General: 9.5, Evening: 8 + 10 / 60, Night: 8 };
const USER_LOCATIONS = new Set(['Berhampur', 'Bhubaneshwar', 'Balasore', 'Delhi']);


let dbMutationQueue = Promise.resolve();

function readDB() {
  if (!storage) throw new Error('Storage is not ready.');
  return storage.read();
}

async function syncDBIfStale() {
  if (!storage || typeof storage.syncIfStale !== 'function') return false;
  return storage.syncIfStale();
}

async function writeDB(db) {
  if (!storage) throw new Error('Storage is not ready.');
  return storage.write(db);
}

async function writeDBKeys(db, keys) {
  if (!storage) throw new Error('Storage is not ready.');
  if (typeof storage.patchKeys === 'function') return storage.patchKeys(db, keys);
  return storage.write(db);
}

function runSerializedDB(task) {
  const pending = dbMutationQueue.then(task, task);
  dbMutationQueue = pending.catch(() => {});
  return pending;
}

async function mutateDB(mutator, { keys = null, maxAttempts = 4 } = {}) {
  return runSerializedDB(async () => {
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      await syncDBIfStale();
      const db = readDB();
      const outcome = await mutator(db);
      if (outcome && outcome.skipWrite) return { db, outcome, written: false };
      const previousRevision = Number(db.revision || 0);
      db.revision = previousRevision + 1;
      try {
        if (Array.isArray(keys) && keys.length) await writeDBKeys(db, keys);
        else await writeDB(db);
        return { db, outcome, written: true };
      } catch (error) {
        if (error && error.code === 'REVISION_CONFLICT' && attempt < maxAttempts - 1) {
          await new Promise(resolve => setTimeout(resolve, 20 + Math.floor(Math.random() * 45)));
          continue;
        }
        throw error;
      }
    }
  });
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function getVapidConfig() {
  const publicKey = String(process.env.VAPID_PUBLIC_KEY || '').trim();
  const privateKey = String(process.env.VAPID_PRIVATE_KEY || '').trim();
  const subject = String(process.env.VAPID_SUBJECT || '').trim();
  if (!/^[A-Za-z0-9_-]{80,100}$/.test(publicKey) || !/^[A-Za-z0-9_-]{40,60}$/.test(privateKey) || !/^(mailto:.+|https:\/\/.+)$/.test(subject)) return null;
  return { publicKey, privateKey, subject };
}

function getWebPushClient() {
  const config = getVapidConfig();
  if (!config) return null;
  const webpush = require('web-push');
  webpush.setVapidDetails(config.subject, config.publicKey, config.privateKey);
  return webpush;
}

function installBaseUrl(req) {
  const configured = String(process.env.PUBLIC_APP_URL || '').trim();
  const forwardedProto = String(req.get('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase();
  const forwardedHost = String(req.get('x-forwarded-host') || '').split(',')[0].trim();
  const rawHost = forwardedHost || String(req.get('host') || '').trim();
  const localHosts = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

  // Always derive the URL from the active request host first so domain changes
  // automatically regenerate the QR code and install URL instead of sticking to an old URL.
  if (rawHost && !/[\s/@\\?#]/.test(rawHost)) {
    const rawHostname = rawHost.replace(/^\[(.*)\](?::\d+)?$/, '$1').replace(/:\d+$/, '').toLowerCase();
    const isLocal = localHosts.has(rawHostname);
    const proto = forwardedProto === 'https' || forwardedProto === 'http'
      ? forwardedProto
      : (isLocal ? (req.protocol || 'http') : 'https');
    try {
      const dynamicParsed = new URL(`${proto}://${rawHost}`);
      if (dynamicParsed.protocol === 'https:' || (dynamicParsed.protocol === 'http:' && (isLocal || process.env.NODE_ENV !== 'production'))) {
        return dynamicParsed.origin;
      }
    } catch (_) { /* fall back to configured URL below */ }
  }

  if (configured) {
    const parsed = new URL(configured);
    if (parsed.protocol !== 'https:' && !(process.env.NODE_ENV !== 'production' && localHosts.has(parsed.hostname))) {
      throw new Error('PUBLIC_APP_URL must use HTTPS in production.');
    }
    return parsed.origin;
  }

  throw new Error('Unable to determine application URL.');
}

function parseCookies(header = '') {
  return Object.fromEntries(header.split(';').map(v => v.trim()).filter(Boolean).map(v => {
    const idx = v.indexOf('=');
    if (idx < 0) return [v, ''];
    try { return [v.slice(0, idx), decodeURIComponent(v.slice(idx + 1))]; }
    catch (_) { return [v.slice(0, idx), '']; }
  }));
}

function appDateFor(instant = new Date()) {
  const timeZone = process.env.APP_TIME_ZONE || 'Asia/Kolkata';
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(instant);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function getSession(req, db = readDB()) {
  const token = parseCookies(req.headers.cookie || '')[SESSION_COOKIE];
  if (!token) return null;
  const tokenHash = hashToken(token);
  const session = db.sessions.find(s => s.tokenHash === tokenHash && Date.parse(s.expiresAt) > Date.now());
  if (!session) return null;
  const user = db.users.find(u => u.id === session.userId && u.enabled !== false);
  if (!user) return null;
  return { session, user, db };
}

const DEVICE_COOKIE = 'fiberops_device_id';
const DEVICE_COOKIE_TTL_SEC = 365 * 24 * 60 * 60;
const MAINTENANCE_ERROR = '409 - Server maintenance is in the way.';
const QR_LOGIN_TTL_MS = 2 * 60 * 1000;
const QR_MAX_CHALLENGES = 500;
const qrLoginChallenges = new Map();

function isMaintenanceMode(db = readDB()) {
  return Boolean(db && db.settings && db.settings.maintenanceMode);
}

function maintenanceMeta(db = readDB()) {
  const settings = db && db.settings && typeof db.settings === 'object' ? db.settings : {};
  return {
    maintenanceMode: Boolean(settings.maintenanceMode),
    maintenanceUpdatedAt: settings.maintenanceUpdatedAt ? String(settings.maintenanceUpdatedAt) : '',
    maintenanceUpdatedBy: settings.maintenanceUpdatedBy ? String(settings.maintenanceUpdatedBy) : ''
  };
}

function deviceLabelFromHash(hash) {
  return hash ? `DEV-${String(hash).slice(0, 6).toUpperCase()}` : '';
}

function readDeviceCookie(req) {
  const raw = parseCookies(req.headers.cookie || '')[DEVICE_COOKIE] || '';
  return /^[A-Za-z0-9_-]{24,128}$/.test(raw) ? raw : '';
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const TOTP_PERIOD_SEC = 30;
let cachedTotpKey = null;

function getTotpEncryptionKey() {
  if (cachedTotpKey) return cachedTotpKey;
  const envSeed = process.env.TOTP_ENC_KEY || process.env.SESSION_SECRET || process.env.DATABASE_URL || '';
  if (envSeed) {
    cachedTotpKey = crypto.createHash('sha256').update(`fiberops-totp-key:${envSeed}`).digest();
    return cachedTotpKey;
  }
  const keyPath = path.join(DATA_DIR, '.totp-key');
  try {
    if (fs.existsSync(keyPath)) {
      const existing = Buffer.from(fs.readFileSync(keyPath, 'utf8').trim(), 'hex');
      if (existing.length === 32) {
        cachedTotpKey = existing;
        return cachedTotpKey;
      }
    }
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const generated = crypto.randomBytes(32);
    fs.writeFileSync(keyPath, generated.toString('hex'), { mode: 0o600 });
    cachedTotpKey = generated;
    return cachedTotpKey;
  } catch (_) {
    cachedTotpKey = crypto.createHash('sha256').update(`fiberops-totp-fallback:${DATA_DIR}`).digest();
    return cachedTotpKey;
  }
}

function encryptTotpSecret(base32Secret) {
  const key = getTotpEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(String(base32Secret), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
}

function decryptTotpSecret(payload) {
  if (typeof payload !== 'string' || !payload) return '';
  const parts = payload.split(':');
  if (parts.length !== 3) return '';
  try {
    const key = getTotpEncryptionKey();
    const iv = Buffer.from(parts[0], 'hex');
    const tag = Buffer.from(parts[1], 'hex');
    const enc = Buffer.from(parts[2], 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
  } catch (_) {
    return '';
  }
}

function base32Encode(buffer) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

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

function totpCodeForStep(base32Secret, step) {
  const key = base32Decode(base32Secret);
  if (!key.length) return '';
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hmac = crypto.createHmac('sha1', key).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}

function verifyTotpCode(base32Secret, submittedCode, lastAcceptedStep = -1, nowMs = Date.now()) {
  const clean = String(submittedCode || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(clean) || !base32Secret) return { valid: false, step: -1 };
  const currentStep = Math.floor(nowMs / 1000 / TOTP_PERIOD_SEC);
  const candidateBuf = Buffer.from(clean, 'utf8');
  for (const offset of [0, -1, 1]) {
    const step = currentStep + offset;
    if (step < 0 || step <= Number(lastAcceptedStep ?? -1)) continue;
    const expected = totpCodeForStep(base32Secret, step);
    if (!expected) continue;
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (expectedBuf.length === candidateBuf.length && crypto.timingSafeEqual(expectedBuf, candidateBuf)) {
      return { valid: true, step };
    }
  }
  return { valid: false, step: -1 };
}

function msAuthLabelFromSecret(base32Secret) {
  return `MS-${hashToken(String(base32Secret || '')).slice(0, 6).toUpperCase()}`;
}

function findUserByMsAuthCode(users, code) {
  const matches = [];
  for (const user of users || []) {
    if (!user || !user.totpSecretEnc) continue;
    const secret = decryptTotpSecret(user.totpSecretEnc);
    if (!secret) continue;
    const result = verifyTotpCode(secret, code, user.totpLastStep ?? -1);
    if (result.valid) matches.push({ user, step: result.step });
  }
  return matches;
}

function publicUser(user) {
  const { passwordHash, passwordSalt, boundDeviceIdHash, totpSecret, totpSecretEnc, totpPendingSecretEnc, totpLastStep, ...safe } = user;
  const msAuthEnabled = Boolean(totpSecretEnc);
  return {
    ...safe,
    msAuthEnabled,
    msAuthBoundAt: msAuthEnabled ? (user.msAuthBoundAt || '') : '',
    deviceBound: Boolean(boundDeviceIdHash || msAuthEnabled),
    boundDeviceLabel: (boundDeviceIdHash || msAuthEnabled)
      ? (user.boundDeviceLabel || (msAuthEnabled ? 'MS-AUTH' : deviceLabelFromHash(boundDeviceIdHash)))
      : ''
  };
}

function publicState(db, viewer = null, requestedProjectId = null) {
  ensureProjectsState(db);
  const isAdmin = Boolean(viewer && viewer.role === 'Admin');
  const activeProject = viewer
    ? resolveSessionProject(db, requestedProjectId ? { activeProjectId: requestedProjectId } : null, viewer)
    : (db.projects[0] || null);
  const activeProjectId = activeProject ? activeProject.id : DEFAULT_PROJECT_ID;
  const scopedJobs = Array.isArray(db.jobs)
    ? (viewer ? db.jobs.filter(j => j && (j.projectId || DEFAULT_PROJECT_ID) === activeProjectId) : [])
    : [];
  const jobCountByProject = new Map();
  for (const job of Array.isArray(db.jobs) ? db.jobs : []) {
    const pid = (job && job.projectId) || DEFAULT_PROJECT_ID;
    jobCountByProject.set(pid, (jobCountByProject.get(pid) || 0) + 1);
  }
  const projectsPayload = isAdmin
    ? db.projects.map(p => publicProjectSummary(p, jobCountByProject.get(p.id) || 0, true))
    : (activeProject ? [{ id: activeProject.id, name: activeProject.name, code: activeProject.code, status: activeProject.status }] : []);
  const linkedByUser = new Map();
  for (const ident of Array.isArray(db.oauthIdentities) ? db.oauthIdentities : []) {
    if (!ident || !ident.userId || !ident.provider) continue;
    if (!linkedByUser.has(ident.userId)) linkedByUser.set(ident.userId, new Set());
    linkedByUser.get(ident.userId).add(String(ident.provider).toLowerCase());
  }
  return {
    revision: db.revision,
    activeProjectId,
    activeProject: activeProject ? publicProjectSummary(activeProject, jobCountByProject.get(activeProject.id) || 0, isAdmin) : null,
    projects: projectsPayload,
    users: db.users.map(u => ({
      ...publicUser(u),
      linkedProviders: Array.from(linkedByUser.get(u.id) || [])
    })),
    viewPreferences: viewer && db.userPreferences && db.userPreferences[viewer.id] ? db.userPreferences[viewer.id] : {},
    jobs: scopedJobs,
    activityLogs: activityLogsForViewer(db.activityLogs, viewer),
    ...(isAdmin ? { adminAuditLogs: Array.isArray(db.adminAuditLogs) ? db.adminAuditLogs.slice(0, 500) : [] } : {}),
    // Attendance is private by default. Only managers receive the full team view.
    attendanceLogs: attendanceForViewer(db.attendanceLogs, viewer),
    leaveRecords: leavesForViewer(db.leaveRecords, viewer),
    forecastPlans: Array.isArray(db.forecastPlans) ? db.forecastPlans : [],
    personalTasks: (Array.isArray(db.personalTasks) ? db.personalTasks : []).filter(item => viewer && item.createdBy === viewer.id),
    guidelines: Array.isArray(db.guidelines) ? db.guidelines : [],
    notifications: viewer ? (Array.isArray(db.notifications) ? db.notifications.filter(item => item.userId === viewer.id).slice(0, 300).map(item => { const { pushDelivery, ...safe } = item; return safe; }) : []) : [],
    maintenanceMode: isMaintenanceMode(db),
    maintenanceUpdatedAt: db.settings && db.settings.maintenanceUpdatedAt ? db.settings.maintenanceUpdatedAt : '',
    maintenanceUpdatedBy: db.settings && db.settings.maintenanceUpdatedBy ? db.settings.maintenanceUpdatedBy : '',
    appTimeZone: process.env.APP_TIME_ZONE || 'Asia/Kolkata'
  };
}

function sessionProjectIdFor(db, tokenHash, user) {
  const session = Array.isArray(db && db.sessions)
    ? db.sessions.find(s => s && s.tokenHash === tokenHash && Date.parse(s.expiresAt) > Date.now())
    : null;
  const resolved = resolveSessionProject(db, session, user);
  return resolved ? resolved.id : DEFAULT_PROJECT_ID;
}

function isSecureRequest(res) {
  const req = res && res.req;
  const forwardedProto = req && req.headers ? String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() : '';
  return process.env.NODE_ENV === 'production' || Boolean(req && req.secure) || forwardedProto === 'https';
}

function appendAuthCookie(res, name, value, maxAgeSeconds) {
  const secure = isSecureRequest(res);
  const sameSite = secure ? 'None' : 'Lax';
  const cookie = `${name}=${encodeURIComponent(value)}; HttpOnly; SameSite=${sameSite}; Path=/; Max-Age=${Math.floor(maxAgeSeconds)}${secure ? '; Secure' : ''}`;
  if (typeof res.append === 'function') res.append('Set-Cookie', cookie);
  else res.setHeader('Set-Cookie', cookie);
}

function setSessionCookie(res, token) {
  appendAuthCookie(res, SESSION_COOKIE, token, Math.floor(SESSION_TTL_MS / 1000));
}

function setDeviceCookie(res, deviceToken) {
  appendAuthCookie(res, DEVICE_COOKIE, deviceToken, DEVICE_COOKIE_TTL_SEC);
}

function clearSessionCookie(res) {
  appendAuthCookie(res, SESSION_COOKIE, '', 0);
}

function pruneQrChallenges(now = Date.now()) {
  for (const [id, entry] of qrLoginChallenges.entries()) {
    if (!entry || entry.expiresAt <= now || entry.consumed) qrLoginChallenges.delete(id);
  }
  while (qrLoginChallenges.size >= QR_MAX_CHALLENGES) {
    const oldestKey = qrLoginChallenges.keys().next().value;
    if (!oldestKey) break;
    qrLoginChallenges.delete(oldestKey);
  }
}

function safeHashEqual(aHex, bHex) {
  if (typeof aHex !== 'string' || typeof bHex !== 'string') return false;
  const a = Buffer.from(aHex, 'hex');
  const b = Buffer.from(bHex, 'hex');
  return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function makePasswordHash(password, salt = crypto.randomBytes(16).toString('hex')) {
  const key = await scrypt(password, salt, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return { passwordSalt: salt, passwordHash: key.toString('hex') };
}

async function verifyPassword(password, user) {
  if (!user.passwordHash || !user.passwordSalt) return false;
  const candidate = await makePasswordHash(password, user.passwordSalt);
  const a = Buffer.from(candidate.passwordHash, 'hex');
  const b = Buffer.from(user.passwordHash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function requiredRolesForRequest(req) {
  const pathOnly = String(req.path || '');
  const method = String(req.method || 'GET').toUpperCase();
  if (pathOnly.startsWith('/api/admin/')) return ['Admin'];
  if (pathOnly === '/api/export.xlsx' && method === 'GET') return ['Admin'];
  if (pathOnly === '/api/users' && method === 'POST') return ['Admin'];
  if (/^\/api\/users\/[^/]+\/reset-password$/.test(pathOnly) && method === 'POST') return ['Admin'];
  if (/^\/api\/users\/[^/]+$/.test(pathOnly) && method === 'DELETE') return ['Admin'];
  if (/^\/api\/jobs\/[^/]+$/.test(pathOnly) && method === 'DELETE') return ['Admin'];
  if (pathOnly === '/api/guidelines' && method === 'POST') return ['Admin', 'Moderator'];
  if (/^\/api\/guidelines\/[^/]+$/.test(pathOnly) && (method === 'PATCH' || method === 'DELETE')) return ['Admin', 'Moderator'];
  if (/^\/api\/jobs\/[^/]+\/(archive|otp-remark)$/.test(pathOnly) && method === 'PATCH') return ['Admin', 'Moderator'];
  if (/^\/api\/attendance\/[^/]+\/correct$/.test(pathOnly) && method === 'PATCH') return ['Admin', 'Moderator'];
  if (/^\/api\/attendance\/[^/]+\/force-punch-out$/.test(pathOnly) && method === 'POST') return ['Admin', 'Moderator'];
  if (pathOnly === '/api/attendance/force-punch-out-overdue' && method === 'POST') return ['Admin', 'Moderator'];
  return null;
}

function requireAuth(req, res, next) {
  try {
    const auth = getSession(req);
    if (!auth) return res.status(401).json({ ok: false, error: 'Please sign in again.' });
    if (isMaintenanceMode(auth.db) && auth.user.role !== 'Admin' && req.path !== '/api/auth/logout') {
      clearSessionCookie(res);
      return res.status(409).json({
        ok: false,
        code: 409,
        maintenance: true,
        error: MAINTENANCE_ERROR,
        ...maintenanceMeta(auth.db)
      });
    }
    const allowedRoles = requiredRolesForRequest(req);
    if (allowedRoles && !allowedRoles.includes(auth.user.role)) {
      return res.status(403).json({ ok: false, error: 'You do not have permission to perform this action.' });
    }
    if (auth.user.mustChangePassword && !['/api/auth/password', '/api/auth/logout'].includes(req.path)) {
      return res.status(428).json({ ok: false, error: 'Change your temporary password before using FiberOps.' });
    }
    req.auth = auth;
    next();
  } catch (error) {
    return res.status(503).json({ ok: false, error: error.message });
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.auth || !roles.includes(req.auth.user.role)) {
      return res.status(403).json({ ok: false, error: 'You do not have permission to perform this action.' });
    }
    next();
  };
}

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

function checkSameOrigin(req, res, next) {
  const origin = req.headers.origin;
  if (origin) {
    try {
      const parsed = new URL(origin);
      const allowedHosts = new Set();
      if (req.headers.host) allowedHosts.add(String(req.headers.host).trim().toLowerCase());
      const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim().toLowerCase();
      if (forwardedHost) allowedHosts.add(forwardedHost);
      for (const envUrl of [process.env.PUBLIC_APP_URL, process.env.APP_URL]) {
        if (!envUrl) continue;
        try { allowedHosts.add(new URL(String(envUrl).trim()).host.toLowerCase()); } catch (_) {}
      }
      const sameOriginHeader = String(req.headers['sec-fetch-site'] || '').trim().toLowerCase() === 'same-origin';
      if (!allowedHosts.has(parsed.host.toLowerCase()) && !sameOriginHeader) {
        return res.status(403).json({ ok: false, error: 'Cross-origin request rejected.' });
      }
    } catch (_) {
      return res.status(403).json({ ok: false, error: 'Invalid request origin.' });
    }
  }
  next();
}

function rateLimit(max, windowMs) {
  const hits = new Map();
  return (req, res, next) => {
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const item = hits.get(key);
    if (!item || now - item.start >= windowMs) hits.set(key, { start: now, count: 1 });
    else item.count += 1;
    const current = hits.get(key);
    if (current.count > max) return res.status(429).json({ ok: false, error: 'Too many attempts. Please try again later.' });
    next();
  };
}

function safeString(value, max = 2000) {
  return typeof value === 'string' && value.length <= max;
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function appendActivity(db, actor, action, projectNumber, taskName, oldStatus, newStatus, filePath = '', note = '') {
  db.activityLogs.unshift({
    id: 'act-' + crypto.randomUUID(), timestamp: new Date().toISOString(),
    userName: actor.name, userRole: actor.role, action, projectNumber, taskName,
    oldStatus, newStatus, filePath, note
  });
}

function appendAdminAudit(db, actor, action, details = '') {
  db.adminAuditLogs = Array.isArray(db.adminAuditLogs) ? db.adminAuditLogs : [];
  db.adminAuditLogs.unshift({
    id: 'adm-' + crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    adminId: actor.id,
    adminName: actor.name,
    action: String(action).slice(0, 120),
    details: String(details).slice(0, 2000)
  });
  if (db.adminAuditLogs.length > 2000) db.adminAuditLogs.length = 2000;
}

function findUserById(db, id) {
  return db.users.find(u => u.id === id);
}

function activeSessionUser(db, tokenHash) {
  const session = db.sessions.find(s => s.tokenHash === tokenHash && Date.parse(s.expiresAt) > Date.now());
  return session ? db.users.find(u => u.id === session.userId && u.enabled !== false) || null : null;
}

function disconnectUserSockets(userId, exceptTokenHash = null, options = null) {
  for (const socket of io.sockets.sockets.values()) {
    if (socket.data.user && socket.data.user.id === userId && socket.data.sessionTokenHash !== exceptTokenHash) {
      if (options && options.emitEvent) {
        try { socket.emit(options.emitEvent, options.payload || {}); } catch (_) {}
      }
      socket.disconnect(true);
    }
  }
}

function disconnectNonAdminSocketsForMaintenance(db) {
  const payload = {
    code: 409,
    maintenance: true,
    error: MAINTENANCE_ERROR,
    ...maintenanceMeta(db)
  };
  for (const socket of io.sockets.sockets.values()) {
    const role = socket.data && socket.data.user ? socket.data.user.role : '';
    if (role !== 'Admin') {
      try { socket.emit('maintenance:logout', payload); } catch (_) {}
      setTimeout(() => {
        try { socket.disconnect(true); } catch (_) {}
      }, 60);
    }
  }
}

function getActiveSocketUser(socket, db = readDB()) {
  const tokenHash = socket.data.sessionTokenHash;
  const session = db.sessions.find(item => item.tokenHash === tokenHash && Date.parse(item.expiresAt) > Date.now());
  const user = session && db.users.find(item => item.id === session.userId && item.enabled !== false);
  if (!session || !user || user.mustChangePassword) {
    socket.disconnect(true);
    return null;
  }
  if (isMaintenanceMode(db) && user.role !== 'Admin') {
    try {
      socket.emit('maintenance:logout', {
        code: 409,
        maintenance: true,
        error: MAINTENANCE_ERROR,
        ...maintenanceMeta(db)
      });
    } catch (_) {}
    setTimeout(() => {
      try { socket.disconnect(true); } catch (_) {}
    }, 60);
    return null;
  }
  socket.data.user = publicUser(user);
  return user;
}

function emitStateSync(db) {
  for (const socket of io.sockets.sockets.values()) {
    const user = getActiveSocketUser(socket, db);
    if (user) {
      const pid = sessionProjectIdFor(db, socket.data.sessionTokenHash, user);
      socket.emit('state:sync', publicState(db, user, pid));
    }
  }
}

function emitNotificationsSync(db) {
  for (const socket of io.sockets.sockets.values()) {
    const user = getActiveSocketUser(socket, db);
    if (!user) continue;
    const notifications = Array.isArray(db.notifications)
      ? db.notifications.filter(item => item.userId === user.id).slice(0, 300).map(item => { const { pushDelivery, ...safe } = item; return safe; })
      : [];
    socket.emit('notifications:sync', { revision: db.revision, notifications });
  }
}

function emitToUserSockets(userId, eventName, payload, db = readDB()) {
  for (const socket of io.sockets.sockets.values()) {
    const user = getActiveSocketUser(socket, db);
    if (user && user.id === userId) socket.emit(eventName, payload);
  }
}

function emitChatEvent(eventName, payload, message, db = readDB()) {
  for (const socket of io.sockets.sockets.values()) {
    const user = getActiveSocketUser(socket, db);
    if (user && canUserAccessMessage(user, message)) {
      socket.emit(eventName, payload);
    }
  }
}

function emitChatPruned(db = readDB()) {
  const cutoffIso = new Date(Date.now() - CHAT_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  for (const socket of io.sockets.sockets.values()) {
    const user = getActiveSocketUser(socket, db);
    if (user) socket.emit('chat:pruned', { cutoffIso, retentionDays: CHAT_RETENTION_DAYS });
  }
}

// =========================================================================
// LIVE PRESENCE (ACTIVE / AWAY / OFFLINE), TYPING STATUS & DELIVERY RECEIPTS
// =========================================================================
const socketPresence = new Map(); // socketId -> { userId, visible }
const userPresenceState = new Map(); // userId -> 'active' | 'away'
const activeTypers = new Map(); // channelId -> Map<userId, { userName, socketIds: Set<string>, timer }>

function computeUserPresenceStatus(userId) {
  let hasAny = false;
  for (const entry of socketPresence.values()) {
    if (!entry || entry.userId !== userId) continue;
    hasAny = true;
    if (entry.visible !== false) return 'active';
  }
  return hasAny ? 'away' : 'offline';
}

function getPresenceSnapshot() {
  const activeSet = new Set();
  const awaySet = new Set();
  for (const entry of socketPresence.values()) {
    if (!entry || !entry.userId) continue;
    if (entry.visible !== false) {
      activeSet.add(entry.userId);
      awaySet.delete(entry.userId);
    } else if (!activeSet.has(entry.userId)) {
      awaySet.add(entry.userId);
    }
  }
  return {
    activeIds: [...activeSet],
    awayIds: [...awaySet],
    updatedAt: new Date().toISOString()
  };
}

function emitChatPresenceSnapshot(targetSocket = null, db = readDB()) {
  const snapshot = getPresenceSnapshot();
  if (targetSocket) {
    targetSocket.emit('chat:presence', snapshot);
    return;
  }
  for (const socket of io.sockets.sockets.values()) {
    const user = getActiveSocketUser(socket, db);
    if (user) socket.emit('chat:presence', snapshot);
  }
}

function syncPresenceForUser(userId, db = readDB()) {
  if (!userId) return;
  const next = computeUserPresenceStatus(userId);
  const prev = userPresenceState.get(userId) || 'offline';
  if (next === 'offline') userPresenceState.delete(userId);
  else userPresenceState.set(userId, next);
  if (prev !== next) {
    emitChatPresenceSnapshot(null, db);
  }
}

function emitChatReceipt(channelId, payload, db = readDB()) {
  if (!channelId) return;
  for (const socket of io.sockets.sockets.values()) {
    const user = getActiveSocketUser(socket, db);
    if (user && canUserAccessChannel(user, channelId)) {
      socket.emit('chat:receipt', payload);
    }
  }
}

function emitChatTypingEvent(channelId, payload, excludeSocketId = '', db = readDB()) {
  if (!channelId) return;
  for (const socket of io.sockets.sockets.values()) {
    if (excludeSocketId && socket.id === excludeSocketId) continue;
    const user = getActiveSocketUser(socket, db);
    if (user && user.id !== payload.userId && canUserAccessChannel(user, channelId)) {
      socket.emit('chat:typing', payload);
    }
  }
}

function setUserTyping(socket, activeUser, channelId, isTyping) {
  if (!socket || !activeUser || !channelId || !canUserAccessChannel(activeUser, channelId)) return;
  let chMap = activeTypers.get(channelId);
  if (!isTyping) {
    if (!chMap) return;
    const rec = chMap.get(activeUser.id);
    if (!rec) return;
    rec.socketIds.delete(socket.id);
    if (rec.socketIds.size === 0) {
      if (rec.timer) clearTimeout(rec.timer);
      chMap.delete(activeUser.id);
      if (chMap.size === 0) activeTypers.delete(channelId);
      emitChatTypingEvent(channelId, { channelId, userId: activeUser.id, userName: activeUser.name, typing: false }, socket.id);
    }
    return;
  }
  if (!chMap) {
    chMap = new Map();
    activeTypers.set(channelId, chMap);
  }
  let rec = chMap.get(activeUser.id);
  const wasTyping = Boolean(rec);
  if (!rec) {
    rec = { userName: activeUser.name, socketIds: new Set(), timer: null };
    chMap.set(activeUser.id, rec);
  }
  rec.userName = activeUser.name;
  rec.socketIds.add(socket.id);
  if (rec.timer) clearTimeout(rec.timer);
  rec.timer = setTimeout(() => {
    const map = activeTypers.get(channelId);
    const current = map && map.get(activeUser.id);
    if (!current) return;
    map.delete(activeUser.id);
    if (map.size === 0) activeTypers.delete(channelId);
    emitChatTypingEvent(channelId, { channelId, userId: activeUser.id, userName: activeUser.name, typing: false });
  }, 5500);
  if (!wasTyping || rec.socketIds.size > 0) {
    emitChatTypingEvent(channelId, { channelId, userId: activeUser.id, userName: activeUser.name, typing: true }, socket.id);
  }
}

function clearSocketTyping(socketId) {
  if (!socketId) return;
  for (const [channelId, chMap] of activeTypers.entries()) {
    for (const [userId, rec] of chMap.entries()) {
      if (!rec.socketIds.has(socketId)) continue;
      rec.socketIds.delete(socketId);
      if (rec.socketIds.size === 0) {
        if (rec.timer) clearTimeout(rec.timer);
        chMap.delete(userId);
        emitChatTypingEvent(channelId, { channelId, userId, userName: rec.userName, typing: false }, socketId);
      }
    }
    if (chMap.size === 0) activeTypers.delete(channelId);
  }
}

function getTypingSnapshotForUser(user) {
  const result = {};
  if (!user) return result;
  for (const [channelId, chMap] of activeTypers.entries()) {
    if (!canUserAccessChannel(user, channelId)) continue;
    const list = [];
    for (const [userId, rec] of chMap.entries()) {
      if (userId !== user.id) list.push({ userId, userName: rec.userName });
    }
    if (list.length) result[channelId] = list;
  }
  return result;
}

function computeUndeliveredChannels(latest, viewer) {
  if (!latest || !viewer || !viewer.id) return [];
  const delivMap = (latest.chatDelivered && latest.chatDelivered[viewer.id]) || {};
  const newestByChannel = new Map();
  for (const msg of Array.isArray(latest.chatMessages) ? latest.chatMessages : []) {
    if (!msg || !msg.channelId || msg.senderId === viewer.id) continue;
    if (!canUserAccessMessage(viewer, msg)) continue;
    const ms = Date.parse(msg.createdAt || '');
    if (!Number.isFinite(ms)) continue;
    const prev = newestByChannel.get(msg.channelId) || 0;
    if (ms > prev) newestByChannel.set(msg.channelId, ms);
  }
  const updates = [];
  for (const [channelId, maxMsgMs] of newestByChannel.entries()) {
    const existingMs = Date.parse(delivMap[channelId] || '');
    if (!Number.isFinite(existingMs) || maxMsgMs > existingMs) {
      updates.push(channelId);
    }
  }
  return updates;
}

function emitHelpEvent(eventName, payload, db = readDB()) {
  for (const socket of io.sockets.sockets.values()) {
    const user = getActiveSocketUser(socket, db);
    if (user) socket.emit(eventName, payload);
  }
}

function emitEngagementEvent(db = readDB()) {
  for (const socket of io.sockets.sockets.values()) {
    const user = getActiveSocketUser(socket, db);
    if (user) socket.emit('engagement:updated', { revision: db.revision, updatedAt: new Date().toISOString() });
  }
}

function revalidateConnectedSockets() {
  if (!storage) return;
  try {
    const db = readDB();
    for (const socket of io.sockets.sockets.values()) getActiveSocketUser(socket, db);
  } catch (error) {
    console.error('Socket session revalidation failed:', error.message);
  }
}

function emitAssignmentNotifications(notifications) {
  const db = readDB();
  for (const notification of notifications || []) {
    emitToUserSockets(notification.userId, 'assignment:notifications', [notification], db);
  }
}

function validateIncomingState(db, incoming, actor) {
  if (!incoming || !Array.isArray(incoming.jobs) || !Array.isArray(incoming.activityLogs) || !Array.isArray(incoming.attendanceLogs)) {
    return 'Invalid state payload.';
  }
  if (incoming.jobs.length > 10000 || incoming.activityLogs.length > 50000 || incoming.attendanceLogs.length > 50000) return 'The submitted data exceeds the permitted size.';
  if (incoming.forecastPlans !== undefined && !Array.isArray(incoming.forecastPlans)) return 'Forecast plans must be supplied as an array.';
  if (incoming.personalTasks !== undefined && !Array.isArray(incoming.personalTasks)) return 'Personal tasks must be supplied as an array.';
  if ((incoming.personalTasks || []).length > 5000) return 'Too many personal tasks.';
  for (const item of incoming.personalTasks || []) {
    if (!item || !safeString(item.id,100) || !/^[A-Za-z0-9_-]+$/.test(item.id) || (item.createdBy !== actor.id && !(db.personalTasks || []).some(old => old.id === item.id && old.createdBy === item.createdBy && same(old, item))) || !safeString(item.task,200) || !item.task.trim() || !safeString(item.details || '',4000) || !safeString(item.taskFor || '',200) || (item.deadline && !validIsoDateOnly(item.deadline)) || !['Open','In Progress','Complete'].includes(item.status)) return 'Invalid personal task record.';
  }
  const oldPersonal = (db.personalTasks || []).filter(item => item.createdBy === actor.id);
  const newPersonal = (incoming.personalTasks || []).filter(item => item.createdBy === actor.id);
  if ((incoming.personalTasks || []).some(item => item.createdBy !== actor.id && !(db.personalTasks || []).some(old => old.id === item.id && old.createdBy === item.createdBy && same(old, item)))) return 'You can only manage your own personal tasks.';
  if (newPersonal.some(item => !oldPersonal.some(old => old.id === item.id)) && new Set(newPersonal.map(item=>item.id)).size !== newPersonal.length) return 'Duplicate personal task IDs are not allowed.';
  const forecastError = validateForecastPlans(Array.isArray(incoming.forecastPlans) ? incoming.forecastPlans : (db.forecastPlans || []), db.forecastPlans || [], actor.role);
  if (forecastError) return forecastError;

  const admin = actor.role === 'Admin';
  const manager = admin || actor.role === 'Moderator';
  const jobFields = new Set(['id', 'projectId', 'customFields', 'state', 'cityName', 'projectNumber', 'hubId', 'infiniumId', 'clliCode', 'receivedDate', 'dueDate', 'inputDataPath', 'outputFilePath', 'status', 'priority', 'createdBy', 'createdAt', 'archivedAt', 'otpMissRemark', 'otpMissRemarkBy', 'otpMissRemarkAt', 'tasks']);
  const taskFields = new Set(['id', 'category', 'subgroup', 'name', 'status', 'filePath', 'note', 'updatedBy', 'updatedAt', 'locked', 'assignedTo', 'priority', 'archivedAt', 'dueDate', 'dependsOn']);
  const attendanceFields = new Set(['id', 'userId', 'userName', 'shift', 'date', 'punchIn', 'punchOut', 'workedHours', 'scheduledHours', 'overtimeHours', 'overtimeStartedAt', 'overtimeExtensionAcknowledgedAt']);
  const oldJobs = new Map(db.jobs.map(j => [j.id, j]));
  const newJobs = new Map(incoming.jobs.map(j => [j.id, j]));
  if (newJobs.size !== incoming.jobs.length) return 'Duplicate job IDs are not allowed.';
  if (!manager && newJobs.size !== oldJobs.size) return 'Only Admin or Moderator can create or remove jobs.';
  for (const oldJob of db.jobs) if (!newJobs.has(oldJob.id)) return 'Jobs cannot be deleted through this action.';

  for (const job of incoming.jobs) {
    if (job && job.priority === undefined) job.priority = 'Normal';
    if (!job || !safeString(job.id, 100) || !/^[A-Za-z0-9_-]+$/.test(job.id) || Object.keys(job).some(k => !jobFields.has(k)) || !safeString(job.projectNumber, 100) || !job.projectNumber.trim() || !Array.isArray(job.tasks) || job.tasks.length > 200) return 'A job contains invalid or unsupported fields.';
    if (job.projectId !== undefined && (!safeString(job.projectId, 100) || !/^[A-Za-z0-9_-]+$/.test(job.projectId))) return 'Invalid project ID on job.';
    const cfCheck = validateCustomFields(job.customFields);
    if (!cfCheck.ok) return cfCheck.error;
    for (const field of ['state', 'cityName', 'hubId', 'infiniumId', 'clliCode', 'receivedDate', 'dueDate', 'inputDataPath', 'outputFilePath', 'createdBy', 'createdAt']) {
      if (!safeString(job[field] || '', field === 'inputDataPath' || field === 'outputFilePath' ? 4000 : 200)) return `Invalid job field: ${field}.`;
    }
    if (!safeString(job.otpMissRemark || '', 1000)) return 'OTP miss remark must be 1000 characters or fewer.';
    if (!safeString(job.otpMissRemarkBy || '', 200)) return 'Invalid OTP miss remark author.';
    if (job.otpMissRemarkAt !== undefined && job.otpMissRemarkAt !== null && job.otpMissRemarkAt !== '' && !Number.isFinite(Date.parse(job.otpMissRemarkAt))) return 'Invalid OTP miss remark timestamp.';
    const old = oldJobs.get(job.id);
    const jobProjectScope = (job.projectId || (old && old.projectId) || DEFAULT_PROJECT_ID);
    if (!old) {
      if (!manager) return 'Only Admin or Moderator can create jobs.';
      if (!JOB_STATUSES.has(job.status) || ['Completed', 'Delivered'].includes(job.status)) return 'A new job cannot be created directly as Completed or Delivered. Create the job first, then update its job status as work progresses and mark it Delivered only after formal delivery.';
      if (!JOB_PRIORITIES.has(job.priority)) return 'Job priority must be Normal, Low, Medium, High or Critical.';
      if (db.jobs.some(j => (j.projectId || DEFAULT_PROJECT_ID) === jobProjectScope && j.projectNumber.toLowerCase() === String(job.projectNumber).toLowerCase())) return `Project number ${job.projectNumber} already exists in this project.`;
      if (!incoming.activityLogs.some(log => log && log.action === 'Job Created' && log.projectNumber === job.projectNumber && log.userName === actor.name && log.userRole === actor.role)) return 'Creating a job requires a Job Created activity log.';
    } else {
      const protectedJobKeys = ['state', 'cityName', 'projectNumber', 'hubId', 'infiniumId', 'clliCode', 'receivedDate', 'dueDate', 'inputDataPath', 'createdBy', 'createdAt', 'archivedAt'];
      const metadataChanged = protectedJobKeys.some(k => !same(old[k], job[k])) || !same(old.customFields || {}, job.customFields || {});
      if (metadataChanged && !manager) return 'Only Admin or Moderator can edit job details.';
      const otpRemarkChanged = ['otpMissRemark', 'otpMissRemarkBy', 'otpMissRemarkAt'].some(k => (old[k] || '') !== (job[k] || ''));
      if (otpRemarkChanged && !manager) return 'Only Admin or Moderator can add or edit OTP miss remarks.';
      if (old.projectNumber.toLowerCase() !== job.projectNumber.toLowerCase() && db.jobs.some(j => j.id !== job.id && (j.projectId || DEFAULT_PROJECT_ID) === (old.projectId || DEFAULT_PROJECT_ID) && j.projectNumber.toLowerCase() === job.projectNumber.toLowerCase())) return `Project number ${job.projectNumber} already exists in this project.`;
      if (old.status !== job.status && (!manager || !JOB_STATUSES.has(job.status))) return 'Only Admin or Moderator can change job status.';
      const previousJobPriority = old.priority || 'Normal';
      const incomingJobPriority = job.priority;
      if (!JOB_PRIORITIES.has(incomingJobPriority)) return 'Job priority must be Normal, Low, Medium, High or Critical.';
      if (previousJobPriority !== incomingJobPriority && !manager) return 'Only Admin or Moderator can change job priority.';
      if (previousJobPriority !== incomingJobPriority && !incoming.activityLogs.some(log => log && log.action === 'Job Priority Updated' && log.projectNumber === job.projectNumber && log.userName === actor.name && log.userRole === actor.role)) return 'Changing job priority requires a Job Priority Updated activity log.';
      if (old.outputFilePath !== job.outputFilePath && !safeString(job.outputFilePath || '', 4000)) return 'Invalid job output path.';
      if (old.status !== job.status && !incoming.activityLogs.some(log => log && log.action === 'Job Status Updated' && log.projectNumber === old.projectNumber && log.userName === actor.name && log.userRole === actor.role)) return 'Changing job status requires a Job Status Updated activity log.';
      if (old.outputFilePath !== job.outputFilePath && !incoming.activityLogs.some(log => log && log.action === 'Job Output Path Updated' && log.projectNumber === old.projectNumber && log.userName === actor.name && log.userRole === actor.role)) return 'Changing the output path requires an activity log.';
      if (protectedJobKeys.some(k => !same(old[k], job[k])) && !incoming.activityLogs.some(log => log && log.action === 'Job Details Updated' && log.projectNumber === job.projectNumber && log.userName === actor.name && log.userRole === actor.role)) return 'Editing job details requires a Job Details Updated activity log.';
      if (job.archivedAt !== null && job.archivedAt !== undefined && !Number.isFinite(Date.parse(job.archivedAt))) return 'Invalid archive date.';
      if (job.tasks.length < old.tasks.length || job.tasks.length > 200) return 'Tasks cannot be removed and each job is limited to 200 task records.';
      const oldTasks = new Map(old.tasks.map(t => [t.id, t]));
      const newTasks = new Map(job.tasks.map(t => [t.id, t]));
      if (newTasks.size !== job.tasks.length || old.tasks.some(t => !newTasks.has(t.id))) return 'Existing task records cannot be removed or duplicated.';
      const addedTasks = job.tasks.filter(task => !oldTasks.has(task.id));
      if (addedTasks.length && !manager) return 'Only Admin or Moderator can add tasks to an existing job.';
      for (const task of addedTasks) {
        const jobProject = (db.projects || []).find(p => p && p.id === jobProjectScope);
        const tplCategoryMatch = Boolean(jobProject && Array.isArray(jobProject.taskCategories) && jobProject.taskCategories.some(c => c && c.category === task.category));
        const categoryAllowed = old.tasks.some(item => item.category === task.category) || tplCategoryMatch || (old.tasks.length === 0 && task.category === 'General');
        if (!task || Object.keys(task).some(k => !taskFields.has(k)) || !safeString(task.id, 100) || !/^custom-[A-Za-z0-9_-]+$/.test(task.id) || !safeString(task.category, 120, true) || !categoryAllowed || !safeString(task.subgroup, 160) || !task.subgroup.trim() || !safeString(task.name, 200) || !task.name.trim() || !TASK_STATUSES.has(task.status) || task.status !== 'Not Started' || task.locked !== false || !TASK_PRIORITIES.has(task.priority || 'Normal') || (task.priority || 'Normal') !== 'Normal' || !safeString(task.filePath || '', 4000) || !safeString(task.note || '', 4000) || !safeString(task.assignedTo || '', 100) || (task.dueDate !== undefined && task.dueDate !== '' && !validIsoDateOnly(task.dueDate)) || (task.dependsOn !== undefined && (!Array.isArray(task.dependsOn) || task.dependsOn.length)) || (task.archivedAt !== null && task.archivedAt !== undefined)) return 'A new task must use an existing category, a valid name and subgroup, and a clean initial state.';
        if (old.tasks.some(item => String(item.name || '').trim().toLowerCase() === task.name.trim().toLowerCase()) || addedTasks.some(item => item !== task && String(item.name || '').trim().toLowerCase() === task.name.trim().toLowerCase())) return 'A task with this name already exists in this job.';
        if (task.assignedTo && !db.users.some(user => user.id === task.assignedTo && user.enabled !== false)) return 'New task assignment must reference an active employee account.';
        if (!incoming.activityLogs.some(log => log && log.action === 'Task Created' && log.projectNumber === old.projectNumber && log.taskName === task.name && log.userName === actor.name && log.userRole === actor.role)) return 'Adding a task requires a Task Created activity log.';
        task.updatedBy = actor.name;
        task.updatedAt = new Date().toISOString();
      }
      for (const task of job.tasks) {
        if (!task || Object.keys(task).some(k => !taskFields.has(k)) || !safeString(task.id, 100) || !/^[A-Za-z0-9_-]+$/.test(task.id)) return 'A task contains invalid or unsupported fields.';
        const previous = oldTasks.get(task.id);
        if (!previous) continue;
        const immutableKeys = ['category', 'subgroup', 'name'];
        if (immutableKeys.some(k => !same(previous[k], task[k]))) return 'Task names and hierarchy are locked after job creation.';
        const previousAssignee = previous.assignedTo || '';
        const statusChanged = previous.status !== task.status;
        if (!manager && previous.archivedAt) return 'Archived tasks can only be changed by an Admin or Moderator until restored.';
        // First status update claims an unassigned task for the signed-in user.
        // This is server-enforced so older clients cannot bypass or omit the claim.
        if (!previousAssignee && statusChanged && !task.assignedTo) task.assignedTo = actor.id;
        const mutableKeys = ['status', 'filePath', 'note', 'locked', 'assignedTo'];
        const planningChanged = (previous.dueDate || '') !== (task.dueDate || '') || !same(previous.dependsOn || [], task.dependsOn || []);
        const changed = mutableKeys.some(k => !same(previous[k], task[k])) || planningChanged ||
          (previous.priority || 'Normal') !== (task.priority || 'Normal') ||
          (previous.archivedAt || null) !== (task.archivedAt || null);
        if (!changed) {
          task.updatedBy = previous.updatedBy || '';
          task.updatedAt = previous.updatedAt || '';
          continue;
        }
        if (!TASK_STATUSES.has(task.status) || !safeString(task.filePath || '', 4000) || !safeString(task.note || '', 4000) || !safeString(task.assignedTo || '', 100)) return 'A task contains invalid status, path, assignment or note data.';
        if (!TASK_PRIORITIES.has(task.priority || 'Normal')) return 'Task priority must be Normal, Low, Medium, High or Critical.';
        if (task.archivedAt && !Number.isFinite(Date.parse(task.archivedAt))) return 'Task archive date is invalid.';
        const priorityChanged = (previous.priority || 'Normal') !== (task.priority || 'Normal');
        if (task.dueDate !== undefined && task.dueDate !== '' && !validIsoDateOnly(task.dueDate)) return 'Task due date must be a valid calendar date.';
        if (task.dependsOn !== undefined && (!Array.isArray(task.dependsOn) || task.dependsOn.length > 48 || new Set(task.dependsOn).size !== task.dependsOn.length || task.dependsOn.some(id => typeof id !== 'string' || id === task.id || !old.tasks.some(candidate => candidate.id === id)))) return 'Task dependencies must reference other tasks in the same job.';
        if (planningChanged && !manager) return 'Only Admin or Moderator can change task deadlines or dependencies.';
        if (statusChanged && task.status === 'Completed') {
          const dependencyIds = Array.isArray(task.dependsOn) ? task.dependsOn : (previous.dependsOn || []);
          const incomplete = dependencyIds.filter(id => { const dependency = job.tasks.find(candidate => candidate.id === id); return dependency && dependency.status !== 'Completed'; });
          if (incomplete.length) return `Complete prerequisite task(s) before completing ${task.name}.`;
        }
        const taskArchiveChanged = (previous.archivedAt || null) !== (task.archivedAt || null);
        if ((priorityChanged || taskArchiveChanged) && !manager) return 'Only Admin or Moderator can change task priority or archive tasks.';
        if (task.locked !== (task.status === 'Completed')) return 'Task lock must match its completion status.';
        const automaticSelfClaim = !previousAssignee && statusChanged && task.assignedTo === actor.id;
        if (!manager && task.assignedTo !== previousAssignee && !automaticSelfClaim) return 'Only Admin or Moderator can manually assign tasks.';
        if (task.assignedTo && !db.users.some(u => u.id === task.assignedTo && u.enabled !== false)) return 'Task assignment must reference an active employee account.';
        if (!manager && task.assignedTo !== actor.id) return 'This task is assigned to another employee. Ask a manager if it needs reassignment.';
        if (!manager && (previous.status === 'Completed' || previous.locked)) return 'Completed tasks must be reopened by an Admin or Moderator.';
        if (['Have Doubt', 'Need Query Raise'].includes(previous.status) && !['Have Doubt', 'Need Query Raise'].includes(task.status)) {
          const hasResolution = incoming.activityLogs.some(log => log.action === 'Query Resolved' && log.projectNumber === old.projectNumber && log.taskName === task.name && safeString(log.note, 4000) && log.note.trim().length >= 5);
          if (!hasResolution) return 'Resolving a doubt/query requires a resolution note.';
        }
        if (previous.status === 'Completed' && task.status !== 'Completed') {
          const hasReason = incoming.activityLogs.some(log => log.action === 'Task Reverted' && log.projectNumber === old.projectNumber && log.taskName === task.name && safeString(log.note, 4000) && log.note.trim().length >= 5);
          if (!manager || !hasReason) return 'Reopening a completed task requires Admin/Moderator permission and a reason.';
        }
        const requiredActions = requiredTaskAuditActions(previous, task, actor.id);
        for (const requiredAction of requiredActions) {
          const hasAuditLog = incoming.activityLogs.some(log => log && log.action === requiredAction && log.projectNumber === old.projectNumber && log.taskName === task.name && log.userName === actor.name && log.userRole === actor.role);
          if (!hasAuditLog) return `This task change requires an activity log: ${requiredAction}.`;
        }
        // Do not trust client-provided attribution or timestamps.
        task.updatedBy = actor.name;
        task.updatedAt = new Date().toISOString();
      }
    }
    for (const task of job.tasks) {
      if (!task || !Object.keys(task).every(k => taskFields.has(k)) || !safeString(task.id, 100) || !/^[A-Za-z0-9_-]+$/.test(task.id) ||
          !safeString(task.category || '', 120) || !safeString(task.subgroup || '', 160) || !safeString(task.name || '', 200) ||
          !TASK_STATUSES.has(task.status) || !safeString(task.filePath || '', 4000) || !safeString(task.note || '', 4000) ||
          !TASK_PRIORITIES.has(task.priority || 'Normal') || (task.archivedAt && !Number.isFinite(Date.parse(task.archivedAt))) ||
          (task.dueDate !== undefined && task.dueDate !== '' && !validIsoDateOnly(task.dueDate)) ||
          (task.dependsOn !== undefined && (!Array.isArray(task.dependsOn) || task.dependsOn.length > 48 || new Set(task.dependsOn).size !== task.dependsOn.length || task.dependsOn.some(id => !job.tasks.some(candidate => candidate.id === id && candidate.id !== task.id)))) ||
          !safeString(task.updatedBy || '', 100) || !safeString(task.updatedAt || '', 60) ||
          task.locked !== (task.status === 'Completed') || !safeString(task.assignedTo || '', 100) ||
          (task.assignedTo && !db.users.some(u => u.id === task.assignedTo && u.enabled !== false))) {
        return 'The job contains an invalid task record or an assignment to an unavailable account.';
      }
    }
    const dependencyGraph = new Map(job.tasks.map(task => [task.id, Array.isArray(task.dependsOn) ? task.dependsOn : []]));
    const visitingDependencies = new Set(); const visitedDependencies = new Set();
    const dependencyCycle = taskId => {
      if (visitingDependencies.has(taskId)) return true;
      if (visitedDependencies.has(taskId)) return false;
      visitingDependencies.add(taskId);
      for (const dependencyId of dependencyGraph.get(taskId) || []) if (dependencyCycle(dependencyId)) return true;
      visitingDependencies.delete(taskId); visitedDependencies.add(taskId); return false;
    };
    if ([...dependencyGraph.keys()].some(dependencyCycle)) return `Task dependencies for ${job.projectNumber} contain a cycle.`;
  }

  const oldAttendanceIdExists = (id) => db.attendanceLogs.some(entry => entry.id === id);
  const submittedLogIds = new Set(incoming.activityLogs.map(a => a && a.id));
  if (submittedLogIds.size !== incoming.activityLogs.length) return 'Duplicate activity record IDs are not allowed.';
  const existingLogs = new Map(db.activityLogs.map(a => [a.id, a]));
  // A browser may have missed a realtime update while another request was being
  // saved. Missing old entries must never delete server history: the server keeps
  // its existing records and only accepts genuinely new audit entries. If a
  // client resubmits an existing ID, its contents must remain unchanged.
  for (const submitted of incoming.activityLogs) {
    const existing = existingLogs.get(submitted && submitted.id);
    if (existing && !same(existing, submitted)) return 'An existing activity record was changed. Activity history is append-only.';
  }
  const additions = incoming.activityLogs.filter(a => !existingLogs.has(a.id));
  if (additions.length > 200) return 'Too many activity records in one request.';
  const clientActions = new Set([
    'Job Created', 'Job Details Updated', 'Job Output Path Updated', 'Job Status Updated', 'Job Priority Updated',
    'Task Assigned', 'Task Completed', 'Task Status Updated', 'Task File Path Updated',
    'Task Note Cleared', 'Task Reverted', 'Query Resolved', 'Task Priority Updated', 'Task Planning Updated',
    'Task Archived', 'Task Restored', 'Punch In', 'Punch Out', 'Shift Extended for Overtime'
  ]);
  const managerActions = new Set([
    'Job Created', 'Job Details Updated', 'Job Status Updated', 'Job Priority Updated',
    'Task Assigned', 'Task Reverted', 'Task Priority Updated', 'Task Planning Updated', 'Task Archived', 'Task Restored'
  ]);
  for (const log of additions) {
    if (!log || !safeString(log.id, 100) || !/^[A-Za-z0-9_-]+$/.test(log.id) || log.userName !== actor.name || log.userRole !== actor.role || !safeString(log.action, 120) || !clientActions.has(log.action) || !safeString(log.projectNumber || '', 120) || !safeString(log.taskName || '', 200) || !safeString(log.note || '', 4000)) return 'Activity records must identify the signed-in user and use a supported action.';
    if (managerActions.has(log.action) && !manager) return 'Only Admin or Moderator can record this management action.';
    if (log.action === 'Task Note Cleared' && !String(log.note || '').trim()) return 'Clearing a task note requires preserving the previous note in Activity Log.';
    if (log.action === 'Punch In') {
      const hasPunch = incoming.attendanceLogs.some(entry => !oldAttendanceIdExists(entry.id) && entry.userId === actor.id && !entry.punchOut);
      if (!hasPunch) return 'Punch In activity must correspond to a new open attendance record.';
    }
    if (log.action === 'Shift Extended for Overtime') {
      const hasExtension = incoming.attendanceLogs.some(entry => entry.userId === actor.id && !entry.punchOut && Boolean(entry.overtimeStartedAt));
      if (!hasExtension) return 'Overtime extension activity must correspond to an open attendance record.';
    }
    if (log.action === 'Punch Out') {
      const hasPunch = incoming.attendanceLogs.some(entry => {
        const previous = db.attendanceLogs.find(item => item.id === entry.id);
        return previous && previous.userId === actor.id && !previous.punchOut && Boolean(entry.punchOut);
      });
      if (!hasPunch) return 'Punch Out activity must correspond to closing your open attendance record.';
    }
    if (log.action === 'Job Created' && !incoming.jobs.some(job => !oldJobs.has(job.id) && job.projectNumber === log.projectNumber)) return 'Job Created activity must correspond to a new job.';
    if (['Job Details Updated', 'Job Output Path Updated', 'Job Status Updated'].includes(log.action)) {
      const matchedEntry = [...oldJobs.entries()].find(([id, previous]) => {
        const next = newJobs.get(id);
        if (!next || (next.projectNumber !== log.projectNumber && previous.projectNumber !== log.projectNumber)) return false;
        if (log.action === 'Job Details Updated') return ['state', 'cityName', 'projectNumber', 'hubId', 'infiniumId', 'clliCode', 'receivedDate', 'dueDate', 'inputDataPath'].some(key => !same(previous[key], next[key]));
        if (log.action === 'Job Output Path Updated') return previous.outputFilePath !== next.outputFilePath;
        return previous.status !== next.status;
      });
      if (!matchedEntry) return `${log.action} activity must correspond to a job change.`;
      if (log.action === 'Job Status Updated') {
        const [jobId, previousJob] = matchedEntry;
        const updatedJob = newJobs.get(jobId);
        if (log.oldStatus !== previousJob.status || log.newStatus !== updatedJob.status) return 'Job Status Updated activity must match the exact previous and new job statuses.';
        if (log.taskName && log.taskName !== 'Job Level') return 'Job status history must use the Job Level activity scope.';
        if (log.newStatus === 'Delivered') {
          // Snapshot the due date on the server at the exact explicit Delivered transition.
          // Later edits to the job due date must not rewrite historical delivery performance.
          log.note = `Due date at delivery: ${previousJob.dueDate || 'Unscheduled'}`;
        }
      }
    }
    if (['Task Assigned', 'Task Completed', 'Task Status Updated', 'Task File Path Updated', 'Task Note Cleared', 'Task Reverted', 'Query Resolved', 'Task Priority Updated', 'Task Planning Updated', 'Task Archived', 'Task Restored'].includes(log.action)) {
      const matched = [...oldJobs.entries()].some(([id, previousJob]) => {
        const nextJob = newJobs.get(id);
        if (!nextJob || (nextJob.projectNumber !== log.projectNumber && previousJob.projectNumber !== log.projectNumber)) return false;
        return previousJob.tasks.some(previousTask => {
          const nextTask = nextJob.tasks.find(task => task.id === previousTask.id);
          if (!nextTask || nextTask.name !== log.taskName) return false;
          if (log.action === 'Task Assigned') return previousTask.assignedTo !== nextTask.assignedTo;
          if (log.action === 'Task Priority Updated') return (previousTask.priority || 'Normal') !== (nextTask.priority || 'Normal');
          if (log.action === 'Task Planning Updated') return (previousTask.dueDate || '') !== (nextTask.dueDate || '') || !same(previousTask.dependsOn || [], nextTask.dependsOn || []);
          if (log.action === 'Task Archived') return !(previousTask.archivedAt || null) && Boolean(nextTask.archivedAt);
          if (log.action === 'Task Restored') return Boolean(previousTask.archivedAt) && !(nextTask.archivedAt || null);
          if (log.action === 'Task Completed') return previousTask.status !== 'Completed' && nextTask.status === 'Completed';
          if (log.action === 'Task Reverted') return previousTask.status === 'Completed' && nextTask.status !== 'Completed';
          if (log.action === 'Query Resolved') return ['Have Doubt', 'Need Query Raise'].includes(previousTask.status) && !['Have Doubt', 'Need Query Raise'].includes(nextTask.status);
          if (log.action === 'Task File Path Updated') return previousTask.filePath !== nextTask.filePath;
          if (log.action === 'Task Note Cleared') return Boolean(String(previousTask.note || '').trim()) && !String(nextTask.note || '').trim();
          return previousTask.status !== nextTask.status || previousTask.note !== nextTask.note || previousTask.filePath !== nextTask.filePath || previousTask.assignedTo !== nextTask.assignedTo;
        });
      });
      if (!matched) return `${log.action} activity must correspond to a task change.`;
    }
    log.timestamp = new Date().toISOString();
  }

  const oldAttendance = new Map(db.attendanceLogs.map(a => [a.id, a]));
  const newAttendance = new Map(incoming.attendanceLogs.map(a => [a.id, a]));
  if (newAttendance.size !== incoming.attendanceLogs.length) return 'Duplicate attendance record IDs are not allowed.';
  const shiftHours = { Morning: 8, General: 9.5, Evening: 8 + 10 / 60, Night: 8 };
  for (const oldEntry of db.attendanceLogs) {
    const next = newAttendance.get(oldEntry.id);
    if (!next) return 'Attendance records cannot be removed through workspace updates. Use the audited Admin attendance correction workflow.';
    if (Object.keys(next).some(k => !attendanceFields.has(k))) return 'Attendance contains unsupported fields.';
    if (!same(oldEntry, next)) {
      if (oldEntry.userId !== actor.id) return 'You can only punch out your own attendance record. Manager corrections require the audited correction workflow.';
      if (oldEntry.punchOut) return 'Closed attendance records cannot be changed through workspace updates.';
      if (next.userId !== oldEntry.userId || next.punchIn !== oldEntry.punchIn || next.date !== oldEntry.date || next.shift !== oldEntry.shift) return 'Punch-in details are immutable. Managers must use the audited correction workflow.';
      const extensionChanged = (oldEntry.overtimeStartedAt || '') !== (next.overtimeStartedAt || '') || (oldEntry.overtimeExtensionAcknowledgedAt || '') !== (next.overtimeExtensionAcknowledgedAt || '');
      if (!next.punchOut && extensionChanged) {
        const extensionStartMs = Date.parse(next.overtimeStartedAt || ''); const acknowledgedMs = Date.parse(next.overtimeExtensionAcknowledgedAt || '');
        if (oldEntry.overtimeStartedAt || !Number.isFinite(extensionStartMs) || !Number.isFinite(acknowledgedMs) || extensionStartMs < Date.parse(oldEntry.punchIn) || extensionStartMs > acknowledgedMs + 60000 || Math.abs(Date.now() - acknowledgedMs) > 5 * 60 * 1000) return 'A valid overtime extension acknowledgement is required.';
        if (!incoming.activityLogs.some(log => log.action === 'Shift Extended for Overtime' && log.userName === actor.name && log.userRole === actor.role)) return 'Overtime extension requires an Activity Log record.';
        next.userName = actor.name;
        continue;
      }
      const punchOutMs = Date.parse(next.punchOut || '');
      if (!Number.isFinite(punchOutMs) || Math.abs(Date.now() - punchOutMs) > 5 * 60 * 1000) return 'Punch-out must be recorded at the current time.';
      if (!incoming.activityLogs.some(log => log.action === 'Punch Out' && log.userName === actor.name && log.userRole === actor.role)) return 'Punch-out requires a Punch Out activity record.';
      const worked = Math.max(0, (punchOutMs - Date.parse(oldEntry.punchIn)) / 3600000);
      next.workedHours = Number(worked.toFixed(2));
      next.scheduledHours = shiftHours[oldEntry.shift] || shiftHours.General;
      const overtimeStartMs = next.overtimeStartedAt ? Date.parse(next.overtimeStartedAt) : NaN;
      const calculatedOvertime = Number.isFinite(overtimeStartMs) ? Math.max(0, (punchOutMs - overtimeStartMs) / 3600000) : Math.max(0, worked - next.scheduledHours);
      next.overtimeHours = Number(calculatedOvertime.toFixed(2));
      next.userName = actor.name;
    }
  }
  for (const entry of incoming.attendanceLogs) {
    if (!oldAttendance.has(entry.id)) {
      if (entry.userId !== actor.id) return 'Attendance records must be created for the signed-in employee.';
      const punchInMs = Date.parse(entry.punchIn || '');
      if (!Number.isFinite(punchInMs) || Math.abs(Date.now() - punchInMs) > 5 * 60 * 1000 || entry.punchOut) return 'Punch-in must be recorded at the current time.';
      if (!incoming.activityLogs.some(log => log.action === 'Punch In' && log.userName === actor.name && log.userRole === actor.role)) return 'Punch-in requires a Punch In activity record.';
      if (entry.shift !== actor.shift || !shiftHours[entry.shift]) return 'Attendance shift does not match your assigned shift.';
      entry.userName = actor.name;
      entry.date = appDateFor(new Date(punchInMs));
      entry.scheduledHours = shiftHours[entry.shift];
      if (db.attendanceLogs.some(a => a.userId === actor.id && !a.punchOut)) return 'You already have an open attendance session.';
      entry.workedHours = 0;
      entry.overtimeHours = 0;
    }
    const punchInMs = Date.parse(entry.punchIn || '');
    const punchOutMs = entry.punchOut ? Date.parse(entry.punchOut) : null;
    // Historical attendance remains valid after an account is removed. New records must
    // always belong to an active account, and existing records cannot be reassigned to
    // a different deleted account.
    const previousAttendance = oldAttendance.get(entry.id);
    const userReferenceValid = db.users.some(u => u.id === entry.userId && u.enabled !== false) ||
      Boolean(previousAttendance && previousAttendance.userId === entry.userId);
    if (!safeString(entry.id, 100) || !/^[A-Za-z0-9_-]+$/.test(entry.id) || !userReferenceValid || !safeString(entry.userName, 100) || !SHIFTS.has(entry.shift) || !/^\d{4}-\d{2}-\d{2}$/.test(entry.date || '') || !Number.isFinite(punchInMs) || (entry.punchOut && (!Number.isFinite(punchOutMs) || punchOutMs < punchInMs)) || (entry.overtimeStartedAt && !Number.isFinite(Date.parse(entry.overtimeStartedAt))) || (entry.overtimeExtensionAcknowledgedAt && !Number.isFinite(Date.parse(entry.overtimeExtensionAcknowledgedAt)))) return 'Attendance record contains invalid dates or employee details.';
  }
  return null;
}

app.disable('x-powered-by');
app.set('trust proxy', process.env.TRUST_PROXY === '0' ? false : 1);
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (process.env.NODE_ENV === 'production') res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' https://cdn.tailwindcss.com https://cdn.jsdelivr.net https://unpkg.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self' wss:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self' https://aistudio.google.com https://*.google.com https://*.run.app");
  res.setHeader('Cache-Control', req.path.startsWith('/api/') ? 'no-store' : 'no-cache');
  next();
});
// Compress JSON, HTML, JavaScript and other text responses. This materially
// reduces transfer size for the large workspace payload and app bundle.
app.use(compression({
  threshold: 1024,
  level: 5,
  filter(req, res) {
    if (req.headers['x-no-compression']) return false;
    return compression.filter(req, res);
  }
}));
app.use(express.json({ limit: '25mb' }));
app.use('/api', checkSameOrigin);
app.use('/api', (req, res, next) => {
  if (storage || req.path === '/push/config') return next();
  res.setHeader('Retry-After', '5');
  return res.status(503).json({
    ok: false,
    code: 'STORAGE_UNAVAILABLE',
    error: 'Database is temporarily unavailable. Reconnecting — please try again shortly.'
  });
});

app.get('/healthz', asyncRoute(async (req, res) => {
  if (!storage) {
    return res.status(503).json({ ok: false, service: 'fiberops', error: 'Storage is initializing.' });
  }
  try {
    const storageStatus = await storage.health();
    res.json({ ok: true, service: 'fiberops', storage: storageStatus.backend, databaseLatencyMs: storageStatus.latencyMs ?? null, time: new Date().toISOString() });
  } catch (error) {
    res.status(503).json({ ok: false, service: 'fiberops', error: 'Database is temporarily unavailable.' });
  }
}));

app.get('/api/setup/status', (req, res) => {
  const db = readDB();
  res.json({ setupRequired: db.users.length === 0, setupKeyConfigured: Boolean(process.env.SETUP_KEY) });
});

app.get('/api/push/config', (req, res) => {
  const config = getVapidConfig();
  res.setHeader('Cache-Control', 'no-store');
  res.json({ enabled: Boolean(config), publicKey: config ? config.publicKey : '', installUrl: `${installBaseUrl(req)}/` });
});

app.get('/install/qr.svg', asyncRoute(async (req, res) => {
  const installUrl = `${installBaseUrl(req)}/?source=qr`;
  const svg = await QRCode.toString(installUrl, {
    type: 'svg', errorCorrectionLevel: 'Q', margin: 2, width: 360,
    color: { dark: '#0f1c30', light: '#ffffff' }
  });
  res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Vary', 'Host, X-Forwarded-Host, X-Forwarded-Proto');
  res.send(svg);
}));

app.get('/api/my/push/devices', requireAuth, (req, res) => {
  const db = req.auth.db;
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    enabled: Boolean(getVapidConfig()),
    devices: listUserPushDevices(db, req.auth.user.id, req.auth.session.tokenHash),
    currentDeviceBound: listUserPushDevices(db, req.auth.user.id, req.auth.session.tokenHash).some(device => device.currentSession)
  });
});

app.post('/api/my/push/subscribe', requireAuth, asyncRoute(async (req, res) => {
  if (!getVapidConfig()) return res.status(503).json({ ok: false, error: 'Push notifications are not configured yet. Ask your Administrator to complete the FiberOps push setup.' });
  const { db, outcome } = await mutateDB(latest => {
    const session = latest.sessions.find(item => item.tokenHash === req.auth.session.tokenHash && item.userId === req.auth.user.id && Date.parse(item.expiresAt) > Date.now());
    if (!session) return { skipWrite: true, status: 401, error: 'Please sign in again on this device before binding notifications.' };
    try {
      const device = upsertPushSubscription(latest, {
        userId: req.auth.user.id,
        sessionTokenHash: session.tokenHash,
        subscription: req.body && req.body.subscription,
        deviceName: req.body && req.body.deviceName,
        now: new Date().toISOString()
      });
      return { device };
    } catch (error) {
      return { skipWrite: true, status: 400, error: error.message };
    }
  }, { keys: ['pushSubscriptions'] });
  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
  res.json({ ok: true, device: outcome.device, state: publicState(db, req.auth.user), message: 'This device is now bound to your FiberOps account.' });
}));

app.delete('/api/my/push/devices/:id', requireAuth, asyncRoute(async (req, res) => {
  const { db, outcome } = await mutateDB(latest => {
    const removed = removePushDevice(latest, req.auth.user.id, req.params.id);
    if (!removed) return { skipWrite: true };
    return { removed };
  }, { keys: ['pushSubscriptions'] });
  if (outcome.skipWrite) return res.status(404).json({ ok: false, error: 'That device binding was not found on your account.' });
  res.json({ ok: true, devices: listUserPushDevices(db, req.auth.user.id, req.auth.session.tokenHash) });
}));

app.post('/api/my/push/test', requireAuth, asyncRoute(async (req, res) => {
  const client = getWebPushClient();
  if (!client) return res.status(503).json({ ok: false, error: 'Push notifications are not configured yet.' });
  await syncDBIfStale();
  const db = readDB();
  const records = (db.pushSubscriptions || []).filter(item => item.userId === req.auth.user.id && item.sessionTokenHash === req.auth.session.tokenHash);
  if (!records.length) return res.status(409).json({ ok: false, error: 'Bind this device before sending a test notification.' });
  const payload = JSON.stringify({ title: 'FiberOps test notification', body: 'This phone or computer is successfully connected to your FiberOps account.', icon: '/assets/pwa-192.png', badge: '/assets/pwa-192.png', tag: `fiberops-test-${crypto.randomUUID()}`, data: { url: '/' } });
  const results = await Promise.allSettled(records.map(item => client.sendNotification({ endpoint: item.endpoint, keys: item.keys }, payload, { TTL: 60, urgency: 'normal', timeout: 8000 })));
  const successCount = results.filter(item => item.status === 'fulfilled').length;
  const expiredIds = records.filter((record, index) => results[index].status === 'rejected' && [404, 410].includes(Number(results[index].reason && results[index].reason.statusCode))).map(record => record.id);
  if (expiredIds.length) {
    const expiredSet = new Set(expiredIds);
    await mutateDB(latest => {
      const before = (latest.pushSubscriptions || []).length;
      latest.pushSubscriptions = (latest.pushSubscriptions || []).filter(item => !expiredSet.has(item.id));
      return latest.pushSubscriptions.length === before ? { skipWrite: true } : {};
    }, { keys: ['pushSubscriptions'] }).catch(() => {});
  }
  if (!successCount) return res.status(502).json({ ok: false, error: 'The push service did not accept the test notification. Check the device permission and binding.' });
  res.json({ ok: true, sent: successCount, message: 'Test notification sent.' });
}));


// External scheduler hook: on Render Free the web service may sleep after 15 minutes
// without inbound traffic. A trusted scheduler can POST this endpoint periodically
// to run due reminders and dispatch push messages while keeping the service active.
app.post('/api/internal/push-sweep', rateLimit(6, 60 * 1000), asyncRoute(async (req, res) => {
  const configured = String(process.env.PUSH_SCHEDULER_TOKEN || '').trim();
  const authorization = String(req.get('authorization') || '');
  const supplied = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
  if (!configured || !supplied) return res.status(404).json({ ok: false, error: 'Not found.' });
  const expectedHash = crypto.createHash('sha256').update(configured).digest();
  const suppliedHash = crypto.createHash('sha256').update(supplied).digest();
  if (!crypto.timingSafeEqual(expectedHash, suppliedHash)) return res.status(404).json({ ok: false, error: 'Not found.' });
  await runSmartNotificationCycle();
  await runPushDeliveryCycle();
  res.json({ ok: true, sweptAt: new Date().toISOString() });
}));

app.post('/api/setup', rateLimit(8, 15 * 60 * 1000), asyncRoute(async (req, res) => {
  try {
    let db = readDB();
    if (db.users.length) return res.status(409).json({ ok: false, error: 'Initial setup has already been completed.' });
    if (!process.env.SETUP_KEY || process.env.SETUP_KEY.length < 24) return res.status(503).json({ ok: false, error: 'Configure a SETUP_KEY of at least 24 characters before first-time setup.' });
    const { setupKey, employeeId, name, password, initials, initialState } = req.body || {};
    const suppliedKeyHash = crypto.createHash('sha256').update(String(setupKey || '')).digest();
    const configuredKeyHash = crypto.createHash('sha256').update(String(process.env.SETUP_KEY)).digest();
    if (!crypto.timingSafeEqual(suppliedKeyHash, configuredKeyHash)) return res.status(403).json({ ok: false, error: 'Invalid setup key.' });
    if (!safeString(employeeId, 40) || !/^[A-Za-z0-9_-]{3,40}$/.test(employeeId.trim())) return res.status(400).json({ ok: false, error: 'Employee ID must be 3–40 letters, numbers, _ or -.' });
    if (!safeString(name, 100) || name.trim().length < 2) return res.status(400).json({ ok: false, error: 'Please enter the administrator name.' });
    const passwordError = passwordValidationError(password);
    if (passwordError) return res.status(400).json({ ok: false, error: passwordError });
    if (!initialState || !Array.isArray(initialState.jobs) || !Array.isArray(initialState.activityLogs) || !Array.isArray(initialState.attendanceLogs) || initialState.jobs.length > 1000 || initialState.activityLogs.length > 5000) return res.status(400).json({ ok: false, error: 'Initial application data is invalid or too large.' });
    const id = 'usr-' + crypto.randomUUID();
    const hashes = await makePasswordHash(password);
    db = readDB();
    if (db.users.length) return res.status(409).json({ ok: false, error: 'Initial setup has already been completed.' });
    db = {
      ...emptyDB(),
      users: [{ id, employeeId: employeeId.trim().toUpperCase(), name: name.trim(), initials: (initials || name.trim().split(/\s+/).map(s => s[0]).join('').slice(0, 3)).toUpperCase(), role: 'Admin', shift: 'General', enabled: true, mustChangePassword: false, createdAt: new Date().toISOString(), ...hashes }],
      jobs: initialState.jobs.slice(0, 1000),
      activityLogs: initialState.activityLogs.slice(0, 5000),
      attendanceLogs: [],
      sessions: []
    };
    const token = crypto.randomBytes(32).toString('base64url');
    db.sessions.push({ tokenHash: hashToken(token), userId: id, createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString() });
    db.revision = 1;
    await writeDB(db);
    setSessionCookie(res, token);
    return res.json({ ok: true, user: publicUser(db.users[0]), state: publicState(db, db.users[0]) });
  } catch (error) {
    console.error('Setup error:', error);
    return res.status(500).json({ ok: false, error: 'Unable to complete initial setup.' });
  }
}));

app.post('/api/auth/signup', rateLimit(10, 15 * 60 * 1000), asyncRoute(async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const initials = typeof body.initials === 'string' ? body.initials.trim().toUpperCase() : '';
    const emp = typeof body.employeeId === 'string' ? body.employeeId.trim().toUpperCase() : '';
    const location = typeof body.location === 'string' ? body.location.trim() : '';

    if (name.length < 2 || name.length > 100) {
      return res.status(400).json({ ok: false, error: 'Full Name must contain 2–100 characters.' });
    }
    if (!/^(?=.{1,4}$)[A-Z0-9]+(?:\.[A-Z0-9]+)*$/.test(initials)) {
      return res.status(400).json({ ok: false, error: 'Initials must contain 1–4 letters or numbers, with optional dots (for example A.M).' });
    }
    if (!/^[A-Z0-9_-]{3,40}$/.test(emp)) {
      return res.status(400).json({ ok: false, error: 'Employee ID must be 3–40 letters, numbers, _ or -.' });
    }
    if (!USER_LOCATIONS.has(location)) {
      return res.status(400).json({ ok: false, error: 'Please select a valid office location.' });
    }

    const otp = crypto.randomBytes(12).toString('base64url');
    const hashes = await makePasswordHash(otp);
    const { db: latestDb, outcome } = await mutateDB(latest => {
      if (isMaintenanceMode(latest)) {
        return { skipWrite: true, status: 409, error: MAINTENANCE_ERROR };
      }
      if (!latest.users.length) {
        return { skipWrite: true, status: 409, error: 'Initial administrator setup has not been completed yet.' };
      }
      if (latest.users.some(u => u.employeeId.toLowerCase() === emp.toLowerCase())) {
        return { skipWrite: true, status: 409, error: 'An account with this Employee ID already exists.' };
      }
      const user = {
        id: 'usr-' + crypto.randomUUID(),
        employeeId: emp,
        name,
        initials,
        location,
        role: 'User',
        shift: 'General',
        enabled: false,
        pendingApproval: true,
        mustChangePassword: true,
        createdAt: new Date().toISOString(),
        ...hashes
      };
      latest.users.push(user);
      appendActivity(
        latest,
        { name: user.name, role: 'User' },
        'User Signup Requested',
        'Admin',
        `${user.name} (${user.employeeId})`,
        'New Application',
        'Revoked (Pending Approval)',
        '',
        `Location: ${user.location}. Account created as User with login access revoked until an Admin restores access.`
      );
      return { user };
    });
    if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
    emitStateSync(latestDb);
    return res.status(201).json({
      ok: true,
      user: publicUser(outcome.user),
      otp,
      message: 'Application submitted. Save your one-time password (OTP). Your account is created with login access revoked until an Admin approves and restores access.'
    });
  } catch (error) {
    console.error('Signup error:', error);
    return res.status(500).json({ ok: false, error: 'Unable to submit signup application.' });
  }
}));

app.post('/api/auth/login', rateLimit(10, 15 * 60 * 1000), asyncRoute(async (req, res) => {
  try {
    await syncDBIfStale();
    let db = readDB();
    const { employeeId, password, projectId: requestedProjectId } = req.body || {};
    ensureProjectsState(db);
    const user = db.users.find(u => u.employeeId.toLowerCase() === String(employeeId || '').trim().toLowerCase());
    if (!user) {
      if (isMaintenanceMode(db)) return res.status(409).json({ ok: false, error: MAINTENANCE_ERROR });
      return res.status(401).json({ ok: false, error: 'Invalid employee ID or password.' });
    }
    const valid = await verifyPassword(String(password || ''), user);
    if (!valid) {
      if (isMaintenanceMode(db)) return res.status(409).json({ ok: false, error: MAINTENANCE_ERROR });
      return res.status(401).json({ ok: false, error: 'Invalid employee ID or password.' });
    }
    if (isMaintenanceMode(db) && user.role !== 'Admin') {
      return res.status(409).json({ ok: false, error: MAINTENANCE_ERROR });
    }
    if (user.enabled === false) {
      return res.status(403).json({
        ok: false,
        error: user.pendingApproval
          ? 'Your account is pending administrator approval. Please wait for an Admin to restore your login access.'
          : 'Your login access has been revoked. Please contact an administrator.'
      });
    }
    const cleanedProjectId = typeof requestedProjectId === 'string' ? requestedProjectId.trim() : '';
    let selectedProject = null;
    if (cleanedProjectId) {
      selectedProject = db.projects.find(p => p && p.id === cleanedProjectId && p.status === 'active') || null;
      if (!selectedProject) {
        return res.status(400).json({ ok: false, error: 'Selected project was not found or is archived.' });
      }
      if (!userCanAccessProject(user, selectedProject)) {
        return res.status(403).json({ ok: false, error: `You do not have access to ${selectedProject.name}. Please choose your assigned project or contact an Admin.` });
      }
    } else {
      selectedProject = resolveSessionProject(db, null, user);
      if (!selectedProject) {
        return res.status(403).json({ ok: false, error: 'Your account is not assigned to any active project yet. Please contact an Admin.' });
      }
    }
    const oldSession = getSession(req, db);
    const token = crypto.randomBytes(32).toString('base64url');
    const tokenHash = hashToken(token);
    const { db: latestDb, outcome } = await mutateDB(async latest => {
      ensureProjectsState(latest);
      const currentUser = latest.users.find(u => u.id === user.id);
      if (!currentUser) return { skipWrite: true, status: 401, error: 'Invalid employee ID or password.' };
      if (currentUser.passwordHash !== user.passwordHash && !await verifyPassword(String(password || ''), currentUser)) {
        return { skipWrite: true, status: 401, error: 'Invalid employee ID or password.' };
      }
      if (isMaintenanceMode(latest) && currentUser.role !== 'Admin') {
        return { skipWrite: true, status: 409, error: MAINTENANCE_ERROR };
      }
      if (currentUser.enabled === false) {
        return {
          skipWrite: true,
          status: 403,
          error: currentUser.pendingApproval
            ? 'Your account is pending administrator approval. Please wait for an Admin to restore your login access.'
            : 'Your login access has been revoked. Please contact an administrator.'
        };
      }
      const targetProj = latest.projects.find(p => p && p.id === selectedProject.id);
      if (!targetProj || !userCanAccessProject(currentUser, targetProj)) {
        return { skipWrite: true, status: 403, error: 'You do not have access to the selected project.' };
      }
      if (oldSession) unbindPushSession(latest, oldSession.session.tokenHash);
      latest.sessions = latest.sessions.filter(s => Date.parse(s.expiresAt) > Date.now() && (!oldSession || s.tokenHash !== oldSession.session.tokenHash));
      prunePushSubscriptions(latest, Date.now());
      latest.sessions.push({
        tokenHash,
        userId: currentUser.id,
        activeProjectId: targetProj.id,
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString()
      });
      return { currentUser, activeProjectId: targetProj.id };
    }, { keys: ['sessions', 'pushSubscriptions'] });
    if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
    setSessionCookie(res, token);
    return res.json({ ok: true, user: publicUser(outcome.currentUser), state: publicState(latestDb, outcome.currentUser, outcome.activeProjectId) });
  } catch (error) {
    if (error && /Storage is not ready/i.test(String(error.message || ''))) {
      res.setHeader('Retry-After', '5');
      return res.status(503).json({
        ok: false,
        code: 'STORAGE_UNAVAILABLE',
        error: 'Database is temporarily unavailable. Reconnecting — please try again shortly.'
      });
    }
    console.error('Login error:', error);
    return res.status(500).json({ ok: false, error: 'Unable to sign in.' });
  }
}));

// =========================================================================
// OAUTH 2.0 JOIN / SIGN-IN / ACCOUNT LINKING (LinkedIn, Gmail, Outlook)
// =========================================================================
function setOAuthStateCookie(res, nonce) {
  const secure = isSecureRequest(res);
  const sameSite = secure ? 'None' : 'Lax';
  const cookie = `${OAUTH_STATE_COOKIE}=${encodeURIComponent(nonce)}; HttpOnly; SameSite=${sameSite}; Path=/auth/callback; Max-Age=600${secure ? '; Secure' : ''}`;
  if (typeof res.append === 'function') res.append('Set-Cookie', cookie);
  else res.setHeader('Set-Cookie', cookie);
}

function clearOAuthStateCookie(res) {
  const secure = isSecureRequest(res);
  const sameSite = secure ? 'None' : 'Lax';
  const cookie = `${OAUTH_STATE_COOKIE}=; HttpOnly; SameSite=${sameSite}; Path=/auth/callback; Max-Age=0${secure ? '; Secure' : ''}`;
  if (typeof res.append === 'function') res.append('Set-Cookie', cookie);
  else res.setHeader('Set-Cookie', cookie);
}

function uniqueEmployeeIdFromOAuth(users, provider, email, seed) {
  const prefix = provider === 'linkedin' ? 'LN' : 'GG';
  const local = String(email || '').split('@')[0].replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 8) || 'USER';
  const existing = new Set((Array.isArray(users) ? users : []).map(u => String(u && u.employeeId || '').toUpperCase()));
  for (let i = 0; i < 20; i += 1) {
    const suffix = i === 0 ? crypto.randomBytes(2).toString('hex').toUpperCase() : crypto.randomBytes(3).toString('hex').toUpperCase();
    const candidate = `${prefix}-${local}-${suffix}`.slice(0, 32);
    if (!existing.has(candidate)) return candidate;
  }
  return `${prefix}-${String(seed || crypto.randomBytes(4).toString('hex')).replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 12)}`;
}

app.get('/api/auth/oauth/providers', (_req, res) => {
  res.json({ ok: true, providers: getConfiguredOAuthProviders() });
});

app.get('/api/auth/oauth/:provider/url', (req, res) => {
  const providerId = String(req.params.provider || '').trim().toLowerCase();
  const provider = OAUTH_PROVIDERS[providerId];
  if (!provider) {
    return res.status(404).json({ ok: false, error: 'Unsupported sign-in provider.' });
  }
  const clientId = String(process.env[provider.clientIdEnv] || '').trim();
  const clientSecret = String(process.env[provider.clientSecretEnv] || '').trim();
  if (!clientId || !clientSecret) {
    return res.status(400).json({
      ok: false,
      error: `${provider.label} sign-in is not configured yet. Add ${provider.clientIdEnv} and ${provider.clientSecretEnv} in environment secrets.`
    });
  }
  const mode = req.query.mode === 'link' ? 'link' : req.query.mode === 'signup' ? 'signup' : 'login';
  let linkUserId = '';
  if (mode === 'link') {
    const db = readDB();
    const auth = getSession(req, db);
    if (!auth) {
      return res.status(401).json({ ok: false, error: 'Sign in first to link a connected account.' });
    }
    linkUserId = auth.user.id;
  }
  const projectId = typeof req.query.projectId === 'string' ? req.query.projectId.trim().slice(0, 120) : '';
  const { state, nonce } = createOAuthState({ provider: providerId, mode, linkUserId, projectId });
  setOAuthStateCookie(res, nonce);

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: getOAuthRedirectUri(providerId),
    scope: provider.scope,
    state
  });
  if (providerId === 'google') {
    params.set('prompt', 'select_account');
  }
  return res.json({ ok: true, provider: providerId, url: `${provider.authorizeUrl}?${params.toString()}` });
});

app.get(['/auth/callback/:provider', '/auth/callback/:provider/'], asyncRoute(async (req, res) => {
  const providerId = String(req.params.provider || '').trim().toLowerCase();
  const provider = OAUTH_PROVIDERS[providerId];
  const cookies = parseCookies(req.headers.cookie || '');
  const stateNonce = cookies[OAUTH_STATE_COOKIE] || '';
  clearOAuthStateCookie(res);

  if (!provider) {
    return res.status(400).type('html').send(renderOAuthCallbackHtml(false, { error: 'Unsupported OAuth provider.' }));
  }
  const oauthError = typeof req.query.error === 'string' ? req.query.error : '';
  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const stateParam = typeof req.query.state === 'string' ? req.query.state : '';

  const stateEntry = oauthError || !code ? null : consumeOAuthState(stateParam, stateNonce, providerId);
  if (!stateEntry) {
    return res.status(400).type('html').send(renderOAuthCallbackHtml(false, {
      provider: providerId,
      error: oauthError || 'Invalid or expired sign-in state. Please try again.'
    }));
  }

  const clientId = String(process.env[provider.clientIdEnv] || '').trim();
  const clientSecret = String(process.env[provider.clientSecretEnv] || '').trim();
  if (!clientId || !clientSecret) {
    return res.status(500).type('html').send(renderOAuthCallbackHtml(false, {
      provider: providerId,
      error: `${provider.label} credentials are not configured on the server.`
    }));
  }

  try {
    const tokenResp = await fetch(provider.tokenUrl, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: getOAuthRedirectUri(providerId),
        client_id: clientId,
        client_secret: clientSecret
      })
    });
    const tokenData = await tokenResp.json().catch(() => ({}));
    if (!tokenResp.ok || !tokenData.access_token) {
      throw new Error(tokenData.error_description || tokenData.error || 'Token exchange failed');
    }

    const userInfoResp = await fetch(provider.userInfoUrl, {
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
        Accept: 'application/json'
      }
    });
    const rawProfile = await userInfoResp.json().catch(() => ({}));
    if (!userInfoResp.ok) {
      throw new Error(`Could not load ${provider.label} profile`);
    }
    const profile = normalizeOAuthProfile(providerId, rawProfile);
    if (!profile.providerUserId) {
      throw new Error(`Missing user identifier from ${provider.label}`);
    }

    const oldSession = getSession(req, readDB());
    const sessionToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = hashToken(sessionToken);
    const now = new Date().toISOString();
    const randomOtp = crypto.randomBytes(16).toString('base64url');
    const hashes = await makePasswordHash(randomOtp);

    const { db: latestDb, outcome } = await mutateDB(latest => {
      ensureProjectsState(latest);
      if (!Array.isArray(latest.oauthIdentities)) latest.oauthIdentities = [];
      const existingIdent = latest.oauthIdentities.find(
        i => i && i.provider === providerId && i.providerUserId === profile.providerUserId
      );

      // Mode 1: Link account from Profile tab
      if (stateEntry.mode === 'link' && stateEntry.linkUserId) {
        const targetUser = (latest.users || []).find(u => u && u.id === stateEntry.linkUserId);
        if (!targetUser) return { skipWrite: true, status: 404, error: 'Account not found.' };
        if (existingIdent && existingIdent.userId !== targetUser.id) {
          return { skipWrite: true, status: 409, error: `This ${provider.label} account is already linked to another user.` };
        }
        if (existingIdent) {
          existingIdent.email = profile.email || existingIdent.email;
          existingIdent.displayName = profile.name || existingIdent.displayName;
          existingIdent.avatarUrl = profile.avatarUrl || existingIdent.avatarUrl;
          existingIdent.linkedAt = now;
        } else {
          // Replace any previous identity for same provider on this user
          latest.oauthIdentities = latest.oauthIdentities.filter(
            i => !(i && i.userId === targetUser.id && i.provider === providerId)
          );
          latest.oauthIdentities.push({
            id: `oid_${crypto.randomUUID()}`,
            userId: targetUser.id,
            provider: providerId,
            providerUserId: profile.providerUserId,
            email: profile.email,
            displayName: profile.name,
            avatarUrl: profile.avatarUrl,
            linkedAt: now
          });
        }
        if (profile.email && !targetUser.email) targetUser.email = profile.email;
        if (providerId === 'linkedin') {
          targetUser.linkedinId = profile.providerUserId;
          targetUser.linkedinName = profile.name;
          if (!targetUser.name && profile.name) targetUser.name = profile.name;
          if (!targetUser.initials && profile.initials) targetUser.initials = profile.initials;
        }
        return { mode: 'linked', email: profile.email };
      }

      // Mode 2: Sign in / Join via OAuth
      let matchedUser = null;
      if (existingIdent) {
        matchedUser = (latest.users || []).find(u => u && u.id === existingIdent.userId) || null;
      }
      if (!matchedUser && profile.email) {
        matchedUser = (latest.users || []).find(
          u => u && typeof u.email === 'string' && u.email.trim().toLowerCase() === profile.email
        ) || null;
      }

      if (matchedUser) {
        if (!existingIdent) {
          latest.oauthIdentities.push({
            id: `oid_${crypto.randomUUID()}`,
            userId: matchedUser.id,
            provider: providerId,
            providerUserId: profile.providerUserId,
            email: profile.email,
            displayName: profile.name,
            avatarUrl: profile.avatarUrl,
            linkedAt: now
          });
        } else {
          existingIdent.email = profile.email || existingIdent.email;
          existingIdent.displayName = profile.name || existingIdent.displayName;
          existingIdent.avatarUrl = profile.avatarUrl || existingIdent.avatarUrl;
        }
        if (providerId === 'linkedin') {
          matchedUser.linkedinId = profile.providerUserId;
          matchedUser.linkedinName = profile.name;
        }
        if (isMaintenanceMode(latest) && matchedUser.role !== 'Admin') {
          return { skipWrite: true, status: 409, error: MAINTENANCE_ERROR };
        }
        if (matchedUser.enabled === false) {
          return {
            mode: 'pending_approval',
            email: profile.email,
            employeeId: matchedUser.employeeId,
            message: matchedUser.pendingApproval
              ? 'Your account is pending administrator approval. Please wait for an Admin to restore access.'
              : 'Your login access has been revoked. Please contact an administrator.'
          };
        }
        let targetProj = null;
        if (stateEntry.projectId) {
          const cand = latest.projects.find(p => p && p.id === stateEntry.projectId && p.status === 'active');
          if (cand && userCanAccessProject(matchedUser, cand)) targetProj = cand;
        }
        if (!targetProj) targetProj = resolveSessionProject(latest, null, matchedUser);
        if (!targetProj) {
          return { skipWrite: true, status: 403, error: 'Your account is not assigned to any active project yet.' };
        }
        if (oldSession) unbindPushSession(latest, oldSession.session.tokenHash);
        latest.sessions = latest.sessions.filter(s => Date.parse(s.expiresAt) > Date.now() && (!oldSession || s.tokenHash !== oldSession.session.tokenHash));
        latest.sessions.push({
          tokenHash,
          userId: matchedUser.id,
          activeProjectId: targetProj.id,
          createdAt: now,
          expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString()
        });
        return { mode: 'signed_in', user: matchedUser, activeProjectId: targetProj.id };
      }

      // Create new pending application with linked OAuth identity
      if (!latest.users.length) {
        return { skipWrite: true, status: 409, error: 'Initial administrator setup has not been completed yet.' };
      }
      if (isMaintenanceMode(latest)) {
        return { skipWrite: true, status: 409, error: MAINTENANCE_ERROR };
      }
      const empId = uniqueEmployeeIdFromOAuth(latest.users, providerId, profile.email, profile.providerUserId);
      const newUser = {
        id: 'usr-' + crypto.randomUUID(),
        employeeId: empId,
        name: profile.name,
        initials: profile.initials,
        email: profile.email,
        location: 'Berhampur',
        role: 'User',
        shift: 'General',
        enabled: false,
        pendingApproval: true,
        mustChangePassword: false,
        signupProvider: providerId,
        ...(providerId === 'linkedin' ? { linkedinId: profile.providerUserId, linkedinName: profile.name } : {}),
        createdAt: now,
        ...hashes
      };
      latest.users.push(newUser);
      latest.oauthIdentities.push({
        id: `oid_${crypto.randomUUID()}`,
        userId: newUser.id,
        provider: providerId,
        providerUserId: profile.providerUserId,
        email: profile.email,
        displayName: profile.name,
        avatarUrl: profile.avatarUrl,
        linkedAt: now
      });
      appendActivity(
        latest,
        { name: newUser.name, role: 'User' },
        'User Signup Requested',
        'Admin',
        `${newUser.name} (${newUser.employeeId})`,
        'New OAuth Application',
        'Revoked (Pending Approval)',
        '',
        `Joined via ${provider.label}${profile.email ? ` (${profile.email})` : ''}${providerId === 'linkedin' ? ` · LinkedIn ID: ${profile.providerUserId}` : ''}. Pending Admin approval.`
      );
      return {
        mode: 'pending_approval',
        email: profile.email,
        employeeId: newUser.employeeId,
        message: `Application created via ${provider.label} (${newUser.employeeId}). An Admin must approve your account before signing in.`
      };
    });

    if (outcome.skipWrite) {
      return res.status(outcome.status || 400).type('html').send(renderOAuthCallbackHtml(false, {
        provider: providerId,
        error: outcome.error
      }));
    }
    if (outcome.mode === 'signed_in') {
      setSessionCookie(res, sessionToken);
      emitStateSync(latestDb);
      return res.type('html').send(renderOAuthCallbackHtml(true, {
        status: 'signed_in',
        provider: providerId
      }));
    }
    emitStateSync(latestDb);
    return res.type('html').send(renderOAuthCallbackHtml(true, {
      status: outcome.mode,
      provider: providerId,
      email: outcome.email || '',
      employeeId: outcome.employeeId || '',
      message: outcome.message || ''
    }));
  } catch (err) {
    console.error(`OAuth ${providerId} callback error:`, err);
    return res.status(500).type('html').send(renderOAuthCallbackHtml(false, {
      provider: providerId,
      error: `${provider.label} sign-in failed. Please try again.`
    }));
  }
}));

app.get('/api/profile/oauth-identities', requireAuth, (req, res) => {
  const db = readDB();
  const list = (Array.isArray(db.oauthIdentities) ? db.oauthIdentities : [])
    .filter(item => item && item.userId === req.auth.user.id)
    .map(publicOAuthIdentity)
    .filter(Boolean);
  res.json({ ok: true, identities: list, providers: getConfiguredOAuthProviders() });
});

app.delete('/api/profile/oauth-identities/:provider', requireAuth, asyncRoute(async (req, res) => {
  const providerId = String(req.params.provider || '').trim().toLowerCase();
  if (!OAUTH_PROVIDERS[providerId]) {
    return res.status(400).json({ ok: false, error: 'Unsupported provider.' });
  }
  const { db, outcome } = await mutateDB(latest => {
    const before = Array.isArray(latest.oauthIdentities) ? latest.oauthIdentities.length : 0;
    latest.oauthIdentities = (Array.isArray(latest.oauthIdentities) ? latest.oauthIdentities : []).filter(
      item => !(item && item.userId === req.auth.user.id && item.provider === providerId)
    );
    if (providerId === 'linkedin') {
      const targetUser = (latest.users || []).find(u => u && u.id === req.auth.user.id);
      if (targetUser) {
        delete targetUser.linkedinId;
        delete targetUser.linkedinName;
      }
    }
    return { removed: latest.oauthIdentities.length < before };
  }, { keys: ['oauthIdentities'] });
  emitStateSync(db);
  res.json({ ok: true, removed: Boolean(outcome.removed) });
}));

// Microsoft Authenticator (RFC 6238 TOTP) enrollment & passwordless login.
const MS_AUTH_ACCOUNT_NAME = 'FiberOPS';
const MS_SETUP_TTL_MS = 10 * 60 * 1000;
const MS_SETUP_MAX_TOKENS = 200;
const msAuthSetupTokens = new Map();

function pruneMsAuthSetupTokens(now = Date.now()) {
  for (const [key, entry] of msAuthSetupTokens.entries()) {
    if (!entry || entry.expiresAt <= now || entry.consumed) msAuthSetupTokens.delete(key);
  }
  while (msAuthSetupTokens.size >= MS_SETUP_MAX_TOKENS) {
    const oldestKey = msAuthSetupTokens.keys().next().value;
    if (!oldestKey) break;
    msAuthSetupTokens.delete(oldestKey);
  }
}

async function buildMsAuthSetupResponse(target, secret) {
  const otpauthUrl = `otpauth://totp/${encodeURIComponent(MS_AUTH_ACCOUNT_NAME)}?secret=${secret}&issuer=${encodeURIComponent(MS_AUTH_ACCOUNT_NAME)}&algorithm=SHA1&digits=6&period=${TOTP_PERIOD_SEC}`;
  const qrSvg = await QRCode.toString(otpauthUrl, { type: 'svg', margin: 1, width: 220, errorCorrectionLevel: 'M' });
  return {
    accountName: MS_AUTH_ACCOUNT_NAME,
    issuer: MS_AUTH_ACCOUNT_NAME,
    employeeId: target.employeeId,
    userName: target.name,
    secretKey: secret,
    manualKey: secret,
    otpauthUrl,
    qrSvg
  };
}

app.post('/api/auth/ms-auth/setup', requireAuth, asyncRoute(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const requestedUserId = req.body && typeof req.body.userId === 'string' ? req.body.userId.trim() : '';
  const targetId = requestedUserId || req.auth.user.id;
  if (targetId !== req.auth.user.id && req.auth.user.role !== 'Admin') {
    return res.status(403).json({ ok: false, error: 'Only Admin can configure Microsoft Authenticator for another user.' });
  }
  const secret = base32Encode(crypto.randomBytes(20));
  const encrypted = encryptTotpSecret(secret);
  const { db, outcome } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Please sign in again.' };
    const target = latest.users.find(u => u.id === targetId);
    if (!target) return { skipWrite: true, status: 404, error: 'User not found.' };
    target.totpPendingSecretEnc = encrypted;
    return { target, actor };
  });
  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
  const setupPayload = await buildMsAuthSetupResponse(outcome.target, secret);
  return res.json({ ok: true, user: publicUser(outcome.target), ...setupPayload });
}));

// One-time Setup flow reachable directly from the Sign-In modal (verifies account ownership once,
// creates Account Name "FiberOPS" + generates Secret Key + QR, then binds on 6-digit confirmation).
app.post('/api/auth/ms-auth/setup-with-credentials', rateLimit(12, 15 * 60 * 1000), asyncRoute(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  pruneMsAuthSetupTokens();
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  let userIdToSetup = '';
  let existingSetupToken = typeof body.setupToken === 'string' ? body.setupToken.trim() : '';

  await syncDBIfStale();
  const dbSnapshot = readDB();

  if (existingSetupToken) {
    const tokenHash = hashToken(existingSetupToken);
    const live = msAuthSetupTokens.get(tokenHash);
    if (!live || live.consumed || live.expiresAt <= Date.now()) {
      return res.status(410).json({ ok: false, error: 'Setup session expired. Please verify your Employee ID and Password again.' });
    }
    userIdToSetup = live.userId;
  } else {
    const employeeId = typeof body.employeeId === 'string' ? body.employeeId.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!employeeId || !password) {
      return res.status(400).json({ ok: false, error: 'Enter your Employee ID and Password once to set up Microsoft Authenticator.' });
    }
    const candidate = dbSnapshot.users.find(u => u.employeeId.toLowerCase() === employeeId.toLowerCase());
    if (!candidate) {
      if (isMaintenanceMode(dbSnapshot)) return res.status(409).json({ ok: false, error: MAINTENANCE_ERROR });
      return res.status(401).json({ ok: false, error: 'Invalid employee ID or password.' });
    }
    const valid = await verifyPassword(password, candidate);
    if (!valid) {
      if (isMaintenanceMode(dbSnapshot)) return res.status(409).json({ ok: false, error: MAINTENANCE_ERROR });
      return res.status(401).json({ ok: false, error: 'Invalid employee ID or password.' });
    }
    if (isMaintenanceMode(dbSnapshot) && candidate.role !== 'Admin') {
      return res.status(409).json({ ok: false, error: MAINTENANCE_ERROR });
    }
    if (candidate.enabled === false) {
      return res.status(403).json({
        ok: false,
        error: candidate.pendingApproval
          ? 'Your account is pending administrator approval. Please wait for an Admin to restore your login access.'
          : 'Your login access has been revoked. Please contact an administrator.'
      });
    }
    userIdToSetup = candidate.id;
  }

  const secret = base32Encode(crypto.randomBytes(20));
  const encrypted = encryptTotpSecret(secret);
  const { outcome } = await mutateDB(latest => {
    const target = latest.users.find(u => u.id === userIdToSetup);
    if (!target || target.enabled === false) {
      return { skipWrite: true, status: 403, error: 'This account is not enabled for setup.' };
    }
    if (isMaintenanceMode(latest) && target.role !== 'Admin') {
      return { skipWrite: true, status: 409, error: MAINTENANCE_ERROR };
    }
    target.totpPendingSecretEnc = encrypted;
    return { target };
  });
  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });

  let setupToken = existingSetupToken;
  if (!setupToken) {
    setupToken = crypto.randomBytes(24).toString('base64url');
    msAuthSetupTokens.set(hashToken(setupToken), {
      userId: outcome.target.id,
      expiresAt: Date.now() + MS_SETUP_TTL_MS,
      consumed: false
    });
  } else {
    const live = msAuthSetupTokens.get(hashToken(setupToken));
    if (live) live.expiresAt = Date.now() + MS_SETUP_TTL_MS;
  }

  const setupPayload = await buildMsAuthSetupResponse(outcome.target, secret);
  return res.json({
    ok: true,
    setupToken,
    expiresAt: new Date(Date.now() + MS_SETUP_TTL_MS).toISOString(),
    ...setupPayload
  });
}));

app.post('/api/auth/ms-auth/verify-with-credentials', rateLimit(15, 15 * 60 * 1000), asyncRoute(async (req, res) => {
  pruneMsAuthSetupTokens();
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const setupToken = typeof body.setupToken === 'string' ? body.setupToken.trim() : '';
  const code = typeof body.code === 'string' ? body.code.replace(/\s+/g, '') : '';
  if (!setupToken) return res.status(400).json({ ok: false, error: 'Missing setup session token. Start Setup again.' });
  if (!/^\d{6}$/.test(code)) return res.status(400).json({ ok: false, error: 'Enter the 6-digit code shown under FiberOPS in Microsoft Authenticator.' });

  const tokenHash = hashToken(setupToken);
  const live = msAuthSetupTokens.get(tokenHash);
  if (!live || live.consumed || live.expiresAt <= Date.now()) {
    return res.status(410).json({ ok: false, error: 'Setup session expired. Start Setup again.' });
  }

  const sessionToken = crypto.randomBytes(32).toString('base64url');
  const sessionTokenHash = hashToken(sessionToken);
  const { db, outcome } = await mutateDB(latest => {
    const target = latest.users.find(u => u.id === live.userId);
    if (!target || target.enabled === false) {
      return { skipWrite: true, status: 403, error: 'This account is not enabled for sign-in.' };
    }
    if (isMaintenanceMode(latest) && target.role !== 'Admin') {
      return { skipWrite: true, status: 409, error: MAINTENANCE_ERROR };
    }
    const pendingSecret = decryptTotpSecret(target.totpPendingSecretEnc || '');
    if (!pendingSecret) {
      return { skipWrite: true, status: 400, error: 'No pending setup key found. Generate a new Secret Key first.' };
    }
    const verified = verifyTotpCode(pendingSecret, code, -1);
    if (!verified.valid) {
      return { skipWrite: true, status: 400, error: 'That 6-digit code did not match. Check the time on your phone and try again.' };
    }
    const label = msAuthLabelFromSecret(pendingSecret);
    target.totpSecretEnc = target.totpPendingSecretEnc;
    delete target.totpPendingSecretEnc;
    target.totpLastStep = verified.step;
    target.msAuthBoundAt = new Date().toISOString();
    target.boundDeviceLabel = label;
    latest.sessions = latest.sessions.filter(s => Date.parse(s.expiresAt) > Date.now());
    prunePushSubscriptions(latest, Date.now());
    latest.sessions.push({
      tokenHash: sessionTokenHash,
      userId: target.id,
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString()
    });
    appendActivity(
      latest,
      target,
      'Microsoft Authenticator Connected',
      'Security',
      `${target.name} (${target.employeeId})`,
      'Not connected',
      label,
      '',
      'Account Name "FiberOPS" linked to Microsoft Authenticator from Setup flow.'
    );
    live.consumed = true;
    msAuthSetupTokens.delete(tokenHash);
    return { target, label };
  });
  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
  setSessionCookie(res, sessionToken);
  emitStateSync(db);
  return res.json({
    ok: true,
    user: publicUser(outcome.target),
    state: publicState(db, outcome.target),
    deviceLabel: outcome.label,
    message: `FiberOPS connected to Microsoft Authenticator (${outcome.label})!`
  });
}));

app.post('/api/auth/ms-auth/verify', requireAuth, asyncRoute(async (req, res) => {
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const code = typeof body.code === 'string' ? body.code.replace(/\s+/g, '') : '';
  const requestedUserId = typeof body.userId === 'string' ? body.userId.trim() : '';
  const targetId = requestedUserId || req.auth.user.id;
  if (targetId !== req.auth.user.id && req.auth.user.role !== 'Admin') {
    return res.status(403).json({ ok: false, error: 'Only Admin can verify Microsoft Authenticator for another user.' });
  }
  if (!/^\d{6}$/.test(code)) {
    return res.status(400).json({ ok: false, error: 'Enter the 6-digit code shown in Microsoft Authenticator.' });
  }
  const { db, outcome } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Please sign in again.' };
    const target = latest.users.find(u => u.id === targetId);
    if (!target) return { skipWrite: true, status: 404, error: 'User not found.' };
    const pendingSecret = decryptTotpSecret(target.totpPendingSecretEnc || '');
    if (!pendingSecret) {
      return { skipWrite: true, status: 400, error: 'No pending Microsoft Authenticator setup found. Generate a new QR code first.' };
    }
    const verified = verifyTotpCode(pendingSecret, code, -1);
    if (!verified.valid) {
      return { skipWrite: true, status: 400, error: 'That 6-digit code did not match. Check the time on your phone and try again.' };
    }
    const label = msAuthLabelFromSecret(pendingSecret);
    target.totpSecretEnc = target.totpPendingSecretEnc;
    delete target.totpPendingSecretEnc;
    target.totpLastStep = verified.step;
    target.msAuthBoundAt = new Date().toISOString();
    target.boundDeviceLabel = label;
    appendActivity(
      latest,
      actor,
      'Microsoft Authenticator Connected',
      'Security',
      `${target.name} (${target.employeeId})`,
      'Not connected',
      label,
      '',
      'Account linked to Microsoft Authenticator for passwordless QR/code sign-in.'
    );
    return { target, actor, label };
  });
  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
  emitStateSync(db);
  return res.json({
    ok: true,
    user: publicUser(outcome.target),
    state: publicState(db, outcome.actor),
    deviceLabel: outcome.label,
    message: `Microsoft Authenticator connected (${outcome.label})!`
  });
}));

app.post('/api/auth/ms-auth/disconnect', requireAuth, asyncRoute(async (req, res) => {
  const { db, outcome } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Please sign in again.' };
    const prevLabel = actor.boundDeviceLabel || 'MS-AUTH';
    delete actor.totpSecretEnc;
    delete actor.totpPendingSecretEnc;
    delete actor.totpLastStep;
    delete actor.msAuthBoundAt;
    if (!actor.boundDeviceIdHash) delete actor.boundDeviceLabel;
    appendActivity(latest, actor, 'Microsoft Authenticator Disconnected', 'Security', `${actor.name} (${actor.employeeId})`, prevLabel, 'Unbound', '', 'User disconnected Microsoft Authenticator from profile.');
    return { actor };
  });
  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
  emitStateSync(db);
  return res.json({ ok: true, user: publicUser(outcome.actor), state: publicState(db, outcome.actor), message: 'Microsoft Authenticator disconnected.' });
}));

app.post('/api/auth/ms-auth/login', rateLimit(12, 15 * 60 * 1000), asyncRoute(async (req, res) => {
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const code = typeof body.code === 'string' ? body.code.replace(/\s+/g, '') : '';
  if (!/^\d{6}$/.test(code)) {
    return res.status(400).json({ ok: false, error: 'Enter the 6-digit code from Microsoft Authenticator.' });
  }
  await syncDBIfStale();
  const dbSnapshot = readDB();
  const matches = findUserByMsAuthCode(dbSnapshot.users, code);
  if (matches.length === 0) {
    if (isMaintenanceMode(dbSnapshot)) return res.status(409).json({ ok: false, error: MAINTENANCE_ERROR });
    return res.status(401).json({ ok: false, error: 'Invalid or already-used Microsoft Authenticator code.' });
  }
  if (matches.length > 1) {
    return res.status(409).json({ ok: false, error: 'Two accounts matched that 6-digit code. Please wait a few seconds for the next code.' });
  }
  const matched = matches[0];
  if (isMaintenanceMode(dbSnapshot) && matched.user.role !== 'Admin') {
    return res.status(409).json({ ok: false, error: MAINTENANCE_ERROR });
  }
  if (matched.user.enabled === false) {
    return res.status(403).json({
      ok: false,
      error: matched.user.pendingApproval
        ? 'Your account is pending administrator approval. Please wait for an Admin to restore your login access.'
        : 'Your login access has been revoked. Please contact an administrator.'
    });
  }
  const sessionToken = crypto.randomBytes(32).toString('base64url');
  const sessionTokenHash = hashToken(sessionToken);
  const { db: latestDb, outcome } = await mutateDB(latest => {
    const currentUser = latest.users.find(u => u.id === matched.user.id);
    if (!currentUser || currentUser.enabled === false || !currentUser.totpSecretEnc) {
      return { skipWrite: true, status: 403, error: 'This account is not enabled for Microsoft Authenticator login.' };
    }
    if (isMaintenanceMode(latest) && currentUser.role !== 'Admin') {
      return { skipWrite: true, status: 409, error: MAINTENANCE_ERROR };
    }
    if (matched.step <= Number(currentUser.totpLastStep ?? -1)) {
      return { skipWrite: true, status: 401, error: 'That 6-digit code was already used. Wait for the next code in Microsoft Authenticator.' };
    }
    currentUser.totpLastStep = matched.step;
    latest.sessions = latest.sessions.filter(s => Date.parse(s.expiresAt) > Date.now());
    prunePushSubscriptions(latest, Date.now());
    latest.sessions.push({
      tokenHash: sessionTokenHash,
      userId: currentUser.id,
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString()
    });
    return { currentUser };
  });
  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
  setSessionCookie(res, sessionToken);
  emitStateSync(latestDb);
  return res.json({ ok: true, user: publicUser(outcome.currentUser), state: publicState(latestDb, outcome.currentUser) });
}));

// Self-service password reset using bound Microsoft Authenticator (TOTP).
app.post('/api/auth/forgot-password/check', rateLimit(15, 15 * 60 * 1000), asyncRoute(async (req, res) => {
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const employeeId = typeof body.employeeId === 'string' ? body.employeeId.trim() : '';
  if (!employeeId) {
    return res.status(400).json({ ok: false, error: 'Enter your Employee ID first.' });
  }
  await syncDBIfStale();
  const dbSnapshot = readDB();
  const target = (dbSnapshot.users || []).find(u => u && String(u.employeeId || '').trim().toLowerCase() === employeeId.toLowerCase());
  if (!target || target.enabled === false || !target.totpSecretEnc) {
    const message = target && target.enabled === false
      ? (target.pendingApproval
        ? 'Your account is pending administrator approval. Please contact your FiberOps Administrator.'
        : 'Login access for this account is disabled. Please contact your FiberOps Administrator.')
      : 'Authenticator is not bound to this Employee ID. Please contact your FiberOps Administrator to reset your password.';
    return res.json({ ok: true, authenticatorBound: false, message });
  }
  return res.json({ ok: true, authenticatorBound: true, employeeId: target.employeeId });
}));

app.post('/api/auth/forgot-password/reset', rateLimit(8, 15 * 60 * 1000), asyncRoute(async (req, res) => {
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const employeeId = typeof body.employeeId === 'string' ? body.employeeId.trim() : '';
  const code = typeof body.code === 'string' ? body.code.replace(/\s+/g, '') : '';
  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
  if (!employeeId) {
    return res.status(400).json({ ok: false, error: 'Enter your Employee ID.' });
  }
  if (!/^\d{6}$/.test(code)) {
    return res.status(400).json({ ok: false, error: 'Enter the 6-digit code from your Authenticator app.' });
  }
  const passwordError = passwordValidationError(newPassword);
  if (passwordError) {
    return res.status(400).json({ ok: false, error: `New ${passwordError[0].toLowerCase()}${passwordError.slice(1)}` });
  }

  const sessionToken = crypto.randomBytes(32).toString('base64url');
  const sessionTokenHash = hashToken(sessionToken);
  const { db, outcome } = await mutateDB(async latest => {
    const user = (latest.users || []).find(u => u && String(u.employeeId || '').trim().toLowerCase() === employeeId.toLowerCase());
    if (!user || !user.totpSecretEnc) {
      return { skipWrite: true, status: 400, error: 'Authenticator is not bound to this Employee ID. Please contact your FiberOps Administrator to reset your password.' };
    }
    if (user.enabled === false) {
      return {
        skipWrite: true,
        status: 403,
        error: user.pendingApproval
          ? 'Your account is pending administrator approval. Please contact your FiberOps Administrator.'
          : 'Your login access has been revoked. Please contact your FiberOps Administrator.'
      };
    }
    if (isMaintenanceMode(latest) && user.role !== 'Admin') {
      return { skipWrite: true, status: 409, error: MAINTENANCE_ERROR };
    }
    const secret = decryptTotpSecret(user.totpSecretEnc);
    if (!secret) {
      return { skipWrite: true, status: 400, error: 'Authenticator secret is unavailable. Please contact your FiberOps Administrator.' };
    }
    const verified = verifyTotpCode(secret, code, user.totpLastStep ?? -1);
    if (!verified.valid) {
      return { skipWrite: true, status: 401, error: 'Invalid or already-used 6-digit Authenticator code. Wait for the next code and try again.' };
    }
    const hashes = await makePasswordHash(newPassword);
    user.totpLastStep = verified.step;
    Object.assign(user, hashes);
    user.mustChangePassword = false;
    latest.sessions = (latest.sessions || []).filter(s => s.userId !== user.id && Date.parse(s.expiresAt) > Date.now());
    prunePushSubscriptions(latest, Date.now());
    latest.sessions.push({
      tokenHash: sessionTokenHash,
      userId: user.id,
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString()
    });
    const retainedPushSessions = new Set(latest.sessions.map(session => session.tokenHash));
    latest.pushSubscriptions = (latest.pushSubscriptions || []).filter(subscription => retainedPushSessions.has(subscription.sessionTokenHash));
    appendActivity(latest, user, 'Password Reset via Authenticator', 'Security', `${user.name} (${user.employeeId})`, 'Authenticator Verified', 'Password Updated', '', 'User reset password using bound Authenticator code.');
    return { user };
  });
  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
  disconnectUserSockets(outcome.user.id, sessionTokenHash);
  setSessionCookie(res, sessionToken);
  emitStateSync(db);
  return res.json({ ok: true, user: publicUser(outcome.user), state: publicState(db, outcome.user), message: 'Password reset via Authenticator. You are now signed in.' });
}));

// QR Scan-to-Login powered by Microsoft Authenticator (no ID or password required).
app.post('/api/auth/qr/create', rateLimit(20, 15 * 60 * 1000), asyncRoute(async (req, res) => {
  pruneQrChallenges();
  const qrToken = crypto.randomBytes(24).toString('base64url');
  const pollSecret = crypto.randomBytes(24).toString('base64url');
  const qrTokenHash = hashToken(qrToken);
  const pollSecretHash = hashToken(pollSecret);
  const expiresAt = Date.now() + QR_LOGIN_TTL_MS;
  qrLoginChallenges.set(qrTokenHash, {
    qrTokenHash,
    pollSecretHash,
    status: 'pending',
    expiresAt,
    consumed: false,
    sessionToken: '',
    userId: ''
  });
  const baseUrl = installBaseUrl(req);
  const qrUrl = `${baseUrl}/qr-login?token=${encodeURIComponent(qrToken)}`;
  const qrSvg = await QRCode.toString(qrUrl, { type: 'svg', margin: 1, width: 220, errorCorrectionLevel: 'M' });
  const dbSnapshot = readDB();
  const enrolledCount = (dbSnapshot.users || []).filter(u => u && u.totpSecretEnc && u.enabled !== false).length;
  res.setHeader('Cache-Control', 'no-store');
  return res.json({
    ok: true,
    qrToken,
    pollSecret,
    qrUrl,
    qrSvg,
    enrolledCount,
    expiresAt: new Date(expiresAt).toISOString(),
    maintenanceMode: isMaintenanceMode(dbSnapshot)
  });
}));

app.get('/api/auth/qr/status', rateLimit(300, 5 * 60 * 1000), asyncRoute(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  pruneQrChallenges();
  const qrToken = String(req.query && req.query.token || '').trim();
  const pollSecret = String(req.get('x-qr-poll-secret') || '').trim();
  if (!qrToken || !pollSecret) return res.status(400).json({ ok: false, error: 'Missing QR challenge credentials.' });
  const entry = qrLoginChallenges.get(hashToken(qrToken));
  if (!entry || entry.expiresAt <= Date.now()) {
    return res.json({ ok: true, status: 'expired' });
  }
  if (!safeHashEqual(hashToken(pollSecret), entry.pollSecretHash)) {
    return res.status(403).json({ ok: false, error: 'Invalid QR polling secret.' });
  }
  if (entry.status !== 'approved' || !entry.sessionToken || !entry.userId) {
    return res.json({ ok: true, status: 'pending', expiresAt: new Date(entry.expiresAt).toISOString() });
  }
  await syncDBIfStale();
  const db = readDB();
  const user = db.users.find(u => u.id === entry.userId && u.enabled !== false);
  const sessionToken = entry.sessionToken;
  entry.consumed = true;
  qrLoginChallenges.delete(entry.qrTokenHash);
  if (!user) return res.status(403).json({ ok: false, error: 'This account is no longer active.' });
  if (isMaintenanceMode(db) && user.role !== 'Admin') {
    return res.status(409).json({ ok: false, error: MAINTENANCE_ERROR });
  }
  setSessionCookie(res, sessionToken);
  return res.json({ ok: true, status: 'approved', user: publicUser(user), state: publicState(db, user) });
}));

// Instant passwordless QR scan-to-login: if the phone scanning the QR already carries a valid
// bound HttpOnly fiberops_device_id cookie, approve the desktop login immediately with zero typing.
app.post('/api/auth/qr/auto-approve', rateLimit(30, 15 * 60 * 1000), asyncRoute(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  pruneQrChallenges();
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const qrToken = typeof body.token === 'string' ? body.token.trim() : '';
  if (!qrToken) return res.status(400).json({ ok: false, error: 'Missing QR login token.' });
  const entry = qrLoginChallenges.get(hashToken(qrToken));
  if (!entry || entry.consumed || entry.expiresAt <= Date.now()) {
    return res.status(410).json({ ok: false, error: 'This QR code has expired or was already used. Refresh the QR code on the login screen.' });
  }
  if (entry.status === 'approved') {
    return res.status(409).json({ ok: false, error: 'This QR code has already been approved.' });
  }
  const deviceToken = readDeviceCookie(req);
  if (!deviceToken) {
    return res.json({ ok: true, approved: false, reason: 'device_not_recognized' });
  }
  const deviceHash = hashToken(deviceToken);
  await syncDBIfStale();
  const db = readDB();
  const matches = db.users.filter(u => u && u.boundDeviceIdHash && safeHashEqual(deviceHash, u.boundDeviceIdHash));
  if (matches.length !== 1) {
    return res.json({ ok: true, approved: false, reason: 'device_not_recognized' });
  }
  const candidate = matches[0];
  if (isMaintenanceMode(db) && candidate.role !== 'Admin') {
    return res.status(409).json({ ok: false, error: MAINTENANCE_ERROR });
  }
  if (candidate.enabled === false) {
    return res.status(403).json({
      ok: false,
      error: candidate.pendingApproval
        ? 'Your account is pending administrator approval. Please wait for an Admin to restore your login access.'
        : 'Your login access has been revoked. Please contact an administrator.'
    });
  }
  const sessionToken = crypto.randomBytes(32).toString('base64url');
  const sessionTokenHash = hashToken(sessionToken);
  const { db: latestDb, outcome } = await mutateDB(latest => {
    const liveEntry = qrLoginChallenges.get(hashToken(qrToken));
    if (!liveEntry || liveEntry.consumed || liveEntry.expiresAt <= Date.now() || liveEntry.status === 'approved') {
      return { skipWrite: true, status: 410, error: 'This QR code has expired or was already used.' };
    }
    const currentUser = latest.users.find(u => u.id === candidate.id);
    if (!currentUser || currentUser.enabled === false || !currentUser.boundDeviceIdHash || !safeHashEqual(deviceHash, currentUser.boundDeviceIdHash)) {
      return { skipWrite: true, status: 403, error: 'This device is no longer bound to an active account.' };
    }
    if (isMaintenanceMode(latest) && currentUser.role !== 'Admin') {
      return { skipWrite: true, status: 409, error: MAINTENANCE_ERROR };
    }
    latest.sessions = latest.sessions.filter(s => Date.parse(s.expiresAt) > Date.now());
    prunePushSubscriptions(latest, Date.now());
    latest.sessions.push({
      tokenHash: sessionTokenHash,
      userId: currentUser.id,
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString()
    });
    liveEntry.status = 'approved';
    liveEntry.userId = currentUser.id;
    liveEntry.sessionToken = sessionToken;
    return { currentUser };
  });
  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
  emitStateSync(latestDb);
  return res.json({
    ok: true,
    approved: true,
    user: publicUser(outcome.currentUser),
    deviceLabel: outcome.currentUser.boundDeviceLabel || deviceLabelFromHash(deviceHash),
    message: `Signed in as ${outcome.currentUser.name} just by scanning the QR!`
  });
}));

app.post('/api/auth/qr/approve', rateLimit(15, 15 * 60 * 1000), asyncRoute(async (req, res) => {
  pruneQrChallenges();
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const qrToken = typeof body.token === 'string' ? body.token.trim() : '';
  const code = typeof body.code === 'string' ? body.code.replace(/\s+/g, '') : '';
  if (!qrToken) return res.status(400).json({ ok: false, error: 'Missing QR login token.' });
  const entry = qrLoginChallenges.get(hashToken(qrToken));
  if (!entry || entry.consumed || entry.expiresAt <= Date.now()) {
    return res.status(410).json({ ok: false, error: 'This QR code has expired or was already used. Refresh the QR code on the login screen.' });
  }
  if (entry.status === 'approved') {
    return res.status(409).json({ ok: false, error: 'This QR code has already been approved.' });
  }
  if (!/^\d{6}$/.test(code)) {
    return res.status(400).json({ ok: false, error: 'Enter the 6-digit code from Microsoft Authenticator (no ID or password required).' });
  }

  await syncDBIfStale();
  const db = readDB();
  const matches = findUserByMsAuthCode(db.users, code);
  if (matches.length === 0) {
    if (isMaintenanceMode(db)) return res.status(409).json({ ok: false, error: MAINTENANCE_ERROR });
    return res.status(401).json({ ok: false, error: 'Invalid or already-used Microsoft Authenticator code.' });
  }
  if (matches.length > 1) {
    return res.status(409).json({ ok: false, error: 'Two accounts matched that 6-digit code. Please wait a few seconds for the next code.' });
  }
  const matched = matches[0];
  if (isMaintenanceMode(db) && matched.user.role !== 'Admin') {
    return res.status(409).json({ ok: false, error: MAINTENANCE_ERROR });
  }
  if (matched.user.enabled === false) {
    return res.status(403).json({
      ok: false,
      error: matched.user.pendingApproval
        ? 'Your account is pending administrator approval. Please wait for an Admin to restore your login access.'
        : 'Your login access has been revoked. Please contact an administrator.'
    });
  }

  let deviceToken = readDeviceCookie(req);
  let issuedNewDeviceCookie = false;
  if (!deviceToken) {
    deviceToken = crypto.randomBytes(24).toString('base64url');
    issuedNewDeviceCookie = true;
  }
  const deviceHash = hashToken(deviceToken);
  const deviceLabel = matched.user.boundDeviceLabel || deviceLabelFromHash(deviceHash);
  const sessionToken = crypto.randomBytes(32).toString('base64url');
  const sessionTokenHash = hashToken(sessionToken);

  const { db: latestDb, outcome } = await mutateDB(async latest => {
    const liveEntry = qrLoginChallenges.get(hashToken(qrToken));
    if (!liveEntry || liveEntry.consumed || liveEntry.expiresAt <= Date.now() || liveEntry.status === 'approved') {
      return { skipWrite: true, status: 410, error: 'This QR code has expired or was already used.' };
    }
    const currentUser = latest.users.find(u => u.id === matched.user.id);
    if (!currentUser || currentUser.enabled === false || !currentUser.totpSecretEnc) {
      return { skipWrite: true, status: 403, error: 'This account is not enabled for Microsoft Authenticator sign-in.' };
    }
    if (isMaintenanceMode(latest) && currentUser.role !== 'Admin') {
      return { skipWrite: true, status: 409, error: MAINTENANCE_ERROR };
    }
    if (matched.step <= Number(currentUser.totpLastStep ?? -1)) {
      return { skipWrite: true, status: 401, error: 'That 6-digit code was already used. Wait for the next code in Microsoft Authenticator.' };
    }
    currentUser.totpLastStep = matched.step;
    if (!currentUser.boundDeviceIdHash) {
      currentUser.boundDeviceIdHash = deviceHash;
      currentUser.boundDeviceAt = new Date().toISOString();
    }
    latest.sessions = latest.sessions.filter(s => Date.parse(s.expiresAt) > Date.now());
    prunePushSubscriptions(latest, Date.now());
    latest.sessions.push({
      tokenHash: sessionTokenHash,
      userId: currentUser.id,
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString()
    });
    liveEntry.status = 'approved';
    liveEntry.userId = currentUser.id;
    liveEntry.sessionToken = sessionToken;
    return { currentUser };
  });

  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
  if (issuedNewDeviceCookie) setDeviceCookie(res, deviceToken);
  emitStateSync(latestDb);
  return res.json({
    ok: true,
    user: publicUser(outcome.currentUser),
    deviceBound: true,
    deviceLabel: outcome.currentUser.boundDeviceLabel || deviceLabel,
    message: `Approved via Microsoft Authenticator for ${outcome.currentUser.name}! Your desktop is signing in.`
  });
}));

app.patch('/api/admin/maintenance', requireAuth, requireRole('Admin'), asyncRoute(async (req, res) => {
  const enabled = req.body && req.body.enabled;
  if (typeof enabled !== 'boolean') {
    return res.status(400).json({ ok: false, error: 'Maintenance mode enabled flag must be true or false.' });
  }
  const { db, outcome } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor || actor.role !== 'Admin') return { skipWrite: true, status: 403, error: 'Administrator access is required.' };
    const previous = isMaintenanceMode(latest);
    if (!latest.settings || typeof latest.settings !== 'object' || Array.isArray(latest.settings)) latest.settings = {};
    latest.settings.maintenanceMode = enabled;
    latest.settings.maintenanceUpdatedAt = new Date().toISOString();
    latest.settings.maintenanceUpdatedBy = actor.name;
    let loggedOutCount = 0;
    if (enabled && Array.isArray(latest.sessions)) {
      const adminIds = new Set(latest.users.filter(u => u && u.role === 'Admin').map(u => u.id));
      const keptSessions = [];
      for (const sess of latest.sessions) {
        if (sess && adminIds.has(sess.userId)) {
          keptSessions.push(sess);
        } else if (sess) {
          loggedOutCount += 1;
          unbindPushSession(latest, sess.tokenHash);
        }
      }
      latest.sessions = keptSessions;
    }
    if (previous !== enabled) {
      appendActivity(
        latest,
        actor,
        enabled ? 'Maintenance Mode Enabled' : 'Maintenance Mode Disabled',
        'System',
        'Workspace Login',
        previous ? 'Maintenance ON' : 'Online',
        enabled ? 'Maintenance ON' : 'Online',
        '',
        enabled
          ? `Non-Admin logins return: 409 - Server maintenance is in the way. Signed out ${loggedOutCount} active non-Admin session${loggedOutCount === 1 ? '' : 's'}.`
          : 'Normal login access restored for all active users.'
      );
      appendAdminAudit(
        latest,
        actor,
        enabled ? 'Maintenance Mode Enabled' : 'Maintenance Mode Disabled',
        enabled
          ? `Blocked non-Admin access with HTTP 409 and signed out ${loggedOutCount} non-Admin session${loggedOutCount === 1 ? '' : 's'}.`
          : 'Restored normal login access.'
      );
    }
    return { actor, enabled, loggedOutCount };
  });
  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
  if (outcome.enabled) disconnectNonAdminSocketsForMaintenance(db);
  emitStateSync(db);
  return res.json({
    ok: true,
    maintenanceMode: outcome.enabled,
    loggedOutCount: outcome.loggedOutCount || 0,
    state: publicState(db, outcome.actor),
    message: outcome.enabled
      ? `Maintenance Mode enabled. ${outcome.loggedOutCount ? `Signed out ${outcome.loggedOutCount} non-Admin session${outcome.loggedOutCount === 1 ? '' : 's'}. ` : ''}Non-Admin users now see: 409 - Server maintenance is in the way.`
      : 'Maintenance Mode disabled. All active users can sign in again.'
  });
}));

app.get('/api/auth/session', (req, res) => {
  const db = readDB();
  const meta = maintenanceMeta(db);
  if (!db.users.length) return res.json({ authenticated: false, setupRequired: true, ...meta });
  const auth = getSession(req, db);
  if (!auth) return res.json({ authenticated: false, setupRequired: false, ...meta });
  if (meta.maintenanceMode && auth.user.role !== 'Admin') {
    clearSessionCookie(res);
    return res.json({
      authenticated: false,
      setupRequired: false,
      maintenanceBlocked: true,
      code: 409,
      error: MAINTENANCE_ERROR,
      ...meta
    });
  }
  const activeProjectId = sessionProjectIdFor(db, auth.session.tokenHash, auth.user);
  res.json({ authenticated: true, user: publicUser(auth.user), state: publicState(db, auth.user, activeProjectId), ...meta });
});

app.post('/api/auth/logout', requireAuth, asyncRoute(async (req, res) => {
  for (const socket of io.sockets.sockets.values()) if (socket.data.sessionTokenHash === req.auth.session.tokenHash) socket.disconnect(true);
  await mutateDB(latest => {
    latest.sessions = latest.sessions.filter(s => s.tokenHash !== req.auth.session.tokenHash);
    unbindPushSession(latest, req.auth.session.tokenHash);
    return {};
  }, { keys: ['sessions', 'pushSubscriptions'] });
  clearSessionCookie(res);
  res.json({ ok: true });
}));

app.post('/api/auth/password', requireAuth, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    const passwordError = passwordValidationError(newPassword);
    if (passwordError) return res.status(400).json({ ok: false, error: `New ${passwordError[0].toLowerCase()}${passwordError.slice(1)}` });
    const initialDb = req.auth.db;
    const initialUser = findUserById(initialDb, req.auth.user.id);
    if (!initialUser.mustChangePassword && !await verifyPassword(String(currentPassword || ''), initialUser)) return res.status(400).json({ ok: false, error: 'Current password is incorrect.' });
    const hashes = await makePasswordHash(newPassword);
    const { db, outcome } = await mutateDB(async latest => {
      const user = activeSessionUser(latest, req.auth.session.tokenHash);
      if (!user) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
      if (!user.mustChangePassword && !await verifyPassword(String(currentPassword || ''), user)) return { skipWrite: true, status: 400, error: 'Current password is incorrect.' };
      Object.assign(user, hashes);
      user.mustChangePassword = false;
      latest.sessions = latest.sessions.filter(s => s.userId !== user.id || s.tokenHash === req.auth.session.tokenHash);
      const retainedPushSessions = new Set(latest.sessions.map(session => session.tokenHash));
      latest.pushSubscriptions = (latest.pushSubscriptions || []).filter(subscription => retainedPushSessions.has(subscription.sessionTokenHash));
      return { user };
    }, { keys: ['users', 'sessions', 'pushSubscriptions'] });
    if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
    disconnectUserSockets(outcome.user.id, req.auth.session.tokenHash);
    emitStateSync(db);
    res.json({ ok: true, user: publicUser(outcome.user), state: publicState(db, outcome.user) });
  } catch (error) {
    console.error('Password update error:', error);
    res.status(500).json({ ok: false, error: 'Unable to update password.' });
  }
});

// Guidelines are stored in the same durable workspace as jobs and users.
app.post('/api/my/guidelines/favorite', requireAuth, asyncRoute(async (req, res) => {
  const id = String(req.body && req.body.id || '').trim();
  const { db, outcome } = await mutateDB(latest => {
    if (!id || !Array.isArray(latest.guidelines) || !latest.guidelines.some(item => item.id === id)) {
      return { skipWrite: true, status: 404, error: 'Guideline not found.' };
    }
    const user = latest.users.find(item => item.id === req.auth.user.id);
    if (!user) return { skipWrite: true, status: 401, error: 'User account not found.' };
    const favorites = new Set(Array.isArray(user.favoriteGuidelineIds) ? user.favoriteGuidelineIds : []);
    const added = !favorites.has(id);
    if (added) favorites.add(id); else favorites.delete(id);
    user.favoriteGuidelineIds = [...favorites].slice(0, 1000);
    return { added, user };
  }, { keys: ['users'] });
  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
  emitStateSync(db);
  res.json({ ok: true, added: outcome.added, state: publicState(db, outcome.user) });
}));

// Each employee's Jobs & Tasks list layout is stored server-side so it follows them across browsers and devices.
const JOB_LIST_COLUMN_IDS = ['project', 'location', 'hub', 'infinium', 'clli', 'dueDate', 'priority', 'status', 'progress', 'team', 'actions'];
app.put('/api/me/preferences/jobs-list-columns', requireAuth, asyncRoute(async (req, res) => {
  const body = req.body || {};
  const order = body.order;
  const visible = body.visible;
  const allowed = new Set(JOB_LIST_COLUMN_IDS);
  if (!Array.isArray(order) || order.length !== JOB_LIST_COLUMN_IDS.length || new Set(order).size !== JOB_LIST_COLUMN_IDS.length || order.some(id => !allowed.has(id))) {
    return res.status(400).json({ ok: false, error: 'The column order is invalid. Refresh the page and try again.' });
  }
  if (!Array.isArray(visible) || visible.length < 2 || new Set(visible).size !== visible.length || visible.some(id => !allowed.has(id)) || !visible.includes('project') || !visible.includes('actions')) {
    return res.status(400).json({ ok: false, error: 'Project and Actions must remain visible; choose at least those two columns.' });
  }
  const { db, outcome } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
    if (!latest.userPreferences || typeof latest.userPreferences !== 'object' || Array.isArray(latest.userPreferences)) latest.userPreferences = {};
    const previous = latest.userPreferences[actor.id] && typeof latest.userPreferences[actor.id] === 'object' ? latest.userPreferences[actor.id] : {};
    const jobsListColumns = { version: 1, order: [...order], visible: [...visible], updatedAt: new Date().toISOString() };
    latest.userPreferences[actor.id] = { ...previous, jobsListColumns };
    return { actor };
  }, { keys: ['userPreferences'] });
  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
  emitStateSync(db);
  res.json({ ok: true, preferences: db.userPreferences[outcome.actor.id], revision: db.revision });
}));

app.put('/api/me/preferences/workspace', requireAuth, asyncRoute(async (req, res) => {
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const patch = {};
  if ('sidebarCollapsed' in body) {
    if (typeof body.sidebarCollapsed !== 'boolean') {
      return res.status(400).json({ ok: false, error: 'sidebarCollapsed must be true or false.' });
    }
    patch.sidebarCollapsed = body.sidebarCollapsed;
  }
  if ('jobListDisplayMode' in body) {
    if (body.jobListDisplayMode !== 'list' && body.jobListDisplayMode !== 'card') {
      return res.status(400).json({ ok: false, error: 'jobListDisplayMode must be list or card.' });
    }
    patch.jobListDisplayMode = body.jobListDisplayMode;
  }
  if ('tableDensity' in body) {
    if (body.tableDensity !== 'comfortable' && body.tableDensity !== 'compact') {
      return res.status(400).json({ ok: false, error: 'tableDensity must be comfortable or compact.' });
    }
    patch.tableDensity = body.tableDensity;
  }
  if ('todoFilter' in body) {
    if (!['active', 'completed', 'all'].includes(body.todoFilter)) {
      return res.status(400).json({ ok: false, error: 'todoFilter must be active, completed, or all.' });
    }
    patch.todoFilter = body.todoFilter;
  }
  if ('accentTheme' in body) {
    const allowedThemes = new Set([
      'ocean-blue','indigo-royal','violet-pulse','plum-berry','rose-crimson',
      'coral-sunset','amber-gold','emerald-jade','teal-lagoon','cyan-sky',
      'slate-steel','midnight-cobalt','mint-fresh','lime-spark','copper-bronze',
      'graphite-mono','orchid-bloom','ruby-velvet','sapphire-ice','forest-pine'
    ]);
    if (typeof body.accentTheme !== 'string' || !allowedThemes.has(body.accentTheme)) {
      return res.status(400).json({ ok: false, error: 'Invalid accent theme selection.' });
    }
    patch.accentTheme = body.accentTheme;
  }
  if ('companion' in body) {
    const rawComp = body.companion;
    if (!rawComp || typeof rawComp !== 'object' || Array.isArray(rawComp)) {
      return res.status(400).json({ ok: false, error: 'companion preference must be an object.' });
    }
    const cleanType = ['pin', 'dog', 'cat'].includes(rawComp.type) ? rawComp.type : 'pin';
    const cleanName = typeof rawComp.name === 'string' && rawComp.name.trim()
      ? rawComp.name.trim().replace(/[\r\n<>]/g, '').slice(0, 24)
      : (cleanType === 'dog' ? 'Puppy' : cleanType === 'cat' ? 'Kitty' : 'Clippy');
    const cleanXp = Number.isFinite(Number(rawComp.xp)) ? Math.max(0, Math.min(1000000, Math.trunc(Number(rawComp.xp)))) : 0;
    const cleanLevel = Number.isFinite(Number(rawComp.level)) ? Math.max(1, Math.min(999, Math.trunc(Number(rawComp.level)))) : 1;
    const cleanTasks = Number.isFinite(Number(rawComp.tasksCompleted)) ? Math.max(0, Math.min(1000000, Math.trunc(Number(rawComp.tasksCompleted)))) : 0;
    patch.companion = {
      enabled: rawComp.enabled !== false,
      type: cleanType,
      name: cleanName,
      followCursor: Boolean(rawComp.followCursor),
      xp: cleanXp,
      level: cleanLevel,
      tasksCompleted: cleanTasks
    };
  }
  if ('profileBanner' in body) {
    const rawBanner = body.profileBanner;
    const allowedBannerPresets = new Set([
      'aurora-midnight',
      'sunset-horizon',
      'emerald-matrix',
      'obsidian-mesh',
      'electric-violet',
      'golden-dusk',
      'cyber-grid',
      'ocean-wave'
    ]);
    if (rawBanner === null) {
      patch.profileBanner = { mode: 'accent' };
    } else if (!rawBanner || typeof rawBanner !== 'object' || Array.isArray(rawBanner)) {
      return res.status(400).json({ ok: false, error: 'profileBanner preference must be an object or null.' });
    } else if (rawBanner.mode === 'accent') {
      patch.profileBanner = { mode: 'accent' };
    } else if (rawBanner.mode === 'preset') {
      if (typeof rawBanner.presetId !== 'string' || !allowedBannerPresets.has(rawBanner.presetId)) {
        return res.status(400).json({ ok: false, error: 'Invalid profile banner preset.' });
      }
      patch.profileBanner = { mode: 'preset', presetId: rawBanner.presetId };
    } else if (rawBanner.mode === 'image') {
      const imageData = typeof rawBanner.imageData === 'string' ? rawBanner.imageData.trim() : '';
      if (!/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(imageData) || imageData.length > 950000) {
        return res.status(400).json({ ok: false, error: 'Custom banner image must be a valid PNG, JPG, WebP, or GIF image under 700 KB.' });
      }
      patch.profileBanner = { mode: 'image', imageData };
    } else {
      return res.status(400).json({ ok: false, error: 'Invalid profile banner mode.' });
    }
  }
  if (!Object.keys(patch).length) {
    return res.status(400).json({ ok: false, error: 'No valid workspace preferences provided.' });
  }
  const { db, outcome } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
    if (!latest.userPreferences || typeof latest.userPreferences !== 'object' || Array.isArray(latest.userPreferences)) latest.userPreferences = {};
    const previous = latest.userPreferences[actor.id] && typeof latest.userPreferences[actor.id] === 'object' ? latest.userPreferences[actor.id] : {};
    latest.userPreferences[actor.id] = { ...previous, ...patch, updatedAt: new Date().toISOString() };
    return { actor };
  }, { keys: ['userPreferences'] });
  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
  for (const sock of io.sockets.sockets.values()) {
    const sockUser = getActiveSocketUser(sock, db);
    if (sockUser && sockUser.id === outcome.actor.id) {
      sock.emit('state:sync', publicState(db, outcome.actor));
    }
  }
  res.json({ ok: true, preferences: db.userPreferences[outcome.actor.id], revision: db.revision });
}));

app.get('/api/guidelines', requireAuth, (req, res) => {
  const db = req.auth.db;
  res.json({ ok: true, guidelines: Array.isArray(db.guidelines) ? db.guidelines : [] });
});
app.post('/api/guidelines', requireAuth, requireRole('Admin','Moderator'), asyncRoute(async (req, res) => {
  let fields; try { fields = cleanGuideline(req.body || {}); } catch (error) { return res.status(400).json({ok:false,error:error.message}); }
  const { db, outcome } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor || !['Admin','Moderator'].includes(actor.role)) return { skipWrite: true, status: 403, error: 'Only Admin or Moderator can manage Guidelines.' };
    const now = new Date().toISOString(); const item = { id:'gdl-'+crypto.randomUUID(), ...fields, createdAt:now, createdBy:actor.id };
    latest.guidelines = Array.isArray(latest.guidelines) ? latest.guidelines : []; latest.guidelines.push(item);
    appendActivity(latest, actor, 'Guideline Added', item.market || item.county, item.template, '', 'Added');
    return { actor, item };
  });
  if (outcome.skipWrite) return res.status(outcome.status).json({ok:false,error:outcome.error});
  emitStateSync(db);
  res.json({ok:true,guideline:outcome.item,state:publicState(db,outcome.actor)});
}));
app.patch('/api/guidelines/:id', requireAuth, requireRole('Admin','Moderator'), asyncRoute(async (req,res) => {
  let fields; try { fields = cleanGuideline(req.body || {}, true); } catch(error) { return res.status(400).json({ok:false,error:error.message}); }
  const { db, outcome } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if(!actor || !['Admin','Moderator'].includes(actor.role)) return { skipWrite: true, status: 403, error: 'Only Admin or Moderator can manage Guidelines.' };
    const item=(latest.guidelines||[]).find(x=>x.id===req.params.id); if(!item) return { skipWrite: true, status: 404, error: 'Guideline not found.' };
    Object.assign(item,fields); item.updatedAt=new Date().toISOString(); item.updatedBy=actor.id;
    appendActivity(latest,actor,'Guideline Updated',item.market||item.county,item.template,'','Updated');
    return { actor, item };
  });
  if (outcome.skipWrite) return res.status(outcome.status).json({ok:false,error:outcome.error});
  emitStateSync(db);
  res.json({ok:true,guideline:outcome.item,state:publicState(db,outcome.actor)});
}));
app.delete('/api/guidelines/:id', requireAuth, requireRole('Admin','Moderator'), asyncRoute(async(req,res)=>{
  const { db, outcome } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if(!actor || !['Admin','Moderator'].includes(actor.role)) return { skipWrite: true, status: 403, error: 'Only Admin or Moderator can manage Guidelines.' };
    const item=(latest.guidelines||[]).find(x=>x.id===req.params.id); if(!item) return { skipWrite: true, status: 404, error: 'Guideline not found.' };
    latest.guidelines=latest.guidelines.filter(x=>x.id!==item.id);
    appendActivity(latest,actor,'Guideline Deleted',item.market||item.county,item.template,'Present','Deleted');
    return { actor };
  });
  if (outcome.skipWrite) return res.status(outcome.status).json({ok:false,error:outcome.error});
  emitStateSync(db);
  res.json({ok:true,state:publicState(db,outcome.actor)});
}));

// Guidelines data tools are isolated from all other workspace collections.
function guidelineBackupEnvelope(guidelines, format = 'fiberops-guidelines-backup') {
  return { format, version: 1, exportedAt: new Date().toISOString(), data: { guidelines: Array.isArray(guidelines) ? guidelines : [] } };
}

function validateGuidelineBackup(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || !['fiberops-guidelines-backup', 'fiberops-guidelines-export'].includes(input.format) || input.version !== 1 || !input.data || !Array.isArray(input.data.guidelines)) return { error: 'Choose a valid FiberOps Guidelines backup or export file.' };
  if (Object.keys(input.data).some(key => key !== 'guidelines') || input.data.guidelines.length > 5000) return { error: 'The backup contains unsupported data or too many Guidelines records.' };
  const { cleanGuideline } = require('./guidelines');
  const seen = new Set(); const guidelines = [];
  for (const source of input.data.guidelines) {
    if (!source || typeof source !== 'object' || Array.isArray(source) || typeof source.id !== 'string' || !/^gdl-[A-Za-z0-9-]{8,120}$/.test(source.id) || seen.has(source.id)) return { error: 'A Guidelines record has an invalid or duplicate ID.' };
    let fields; try { fields = cleanGuideline(source); } catch (error) { return { error: `Guidelines backup rejected: ${error.message}` }; }
    if (!source.createdAt || !Number.isFinite(Date.parse(source.createdAt)) || !safeString(source.createdBy || '', 100) || (source.updatedAt && !Number.isFinite(Date.parse(source.updatedAt))) || !safeString(source.updatedBy || '', 100)) return { error: 'A Guidelines record has invalid creation or update metadata.' };
    seen.add(source.id);
    guidelines.push({ id: source.id, ...fields, createdAt: source.createdAt, createdBy: source.createdBy, ...(source.updatedAt ? { updatedAt: source.updatedAt } : {}), ...(source.updatedBy ? { updatedBy: source.updatedBy } : {}) });
  }
  return { guidelines };
}

app.get('/api/guidelines/export', requireAuth, (req, res) => {
  const db = readDB();
  const backup = guidelineBackupEnvelope(db.guidelines, 'fiberops-guidelines-export');
  const body = Buffer.from(JSON.stringify(backup, null, 2), 'utf8');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="fiberops-guidelines-export-${stamp}.json"`);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Length', String(body.length));
  res.send(body);
});

app.get('/api/admin/guidelines/backup', requireAuth, requireRole('Admin'), (req, res) => {
  const db = readDB();
  const backup = guidelineBackupEnvelope(db.guidelines);
  const body = Buffer.from(JSON.stringify(backup, null, 2), 'utf8');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="fiberops-guidelines-backup-${stamp}.json"`);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Length', String(body.length));
  res.send(body);
});

app.post('/api/admin/guidelines/restore', requireAuth, requireRole('Admin'), asyncRoute(async (req, res) => {
  const checked = validateGuidelineBackup(req.body);
  if (checked.error) return res.status(400).json({ ok: false, error: checked.error });
  const current = readDB();
  const safetyBackup = await storage.createSafetyBackup(current, 'pre-guidelines-restore');
  const restored = { ...current, guidelines: checked.guidelines, revision: Number(current.revision || 0) + 1 };
  appendActivity(restored, req.auth.user, 'Guidelines Restored', '', '', '', '', '', `${checked.guidelines.length} Guidelines records restored.`);
  appendAdminAudit(restored, req.auth.user, 'Guidelines Restored', `${checked.guidelines.length} records; pre-restore safety copy created.`);
  await writeDB(restored);
  emitStateSync(restored);
  res.json({ ok: true, state: publicState(restored, req.auth.user), message: `Restored ${checked.guidelines.length} Guidelines records. A full pre-restore safety copy was created.`, safetyBackupId: safetyBackup.id });
}));

app.post('/api/admin/guidelines/cleanup', requireAuth, requireRole('Admin'), asyncRoute(async (req, res) => {
  if (String(req.body && req.body.confirmation || '') !== 'DELETE GUIDELINES') return res.status(400).json({ ok: false, error: 'Type DELETE GUIDELINES exactly to confirm.' });
  const db = readDB(); const count = (db.guidelines || []).length;
  const safetyBackup = await storage.createSafetyBackup(db, 'pre-guidelines-cleanup');
  db.guidelines = []; db.revision += 1;
  appendActivity(db, req.auth.user, 'Guidelines Database Cleaned', '', '', '', '', '', `${count} Guidelines records removed; all other workspace collections retained.`);
  appendAdminAudit(db, req.auth.user, 'Guidelines Database Cleaned', `${count} Guidelines records removed; pre-cleanup safety copy created.`);
  await writeDB(db); emitStateSync(db);
  res.json({ ok: true, state: publicState(db, req.auth.user), message: `${count} Guidelines records deleted. Jobs, Tasks, Users and other FiberOps data were not changed. A full safety copy was created.`, removedCount: count, safetyBackupId: safetyBackup.id });
}));

app.post('/api/users', requireAuth, requireRole('Admin'), async (req, res) => {
  try {
    const db = req.auth.db;
    const { name, employeeId, initials, role, shift, location } = req.body || {};
    const emp = String(employeeId || '').trim().toUpperCase();
    const cleanedLocation = location === undefined || location === null ? '' : String(location).trim();
    if (!safeString(name, 100) || name.trim().length < 2 || !/^[A-Z0-9_-]{3,40}$/.test(emp)) return res.status(400).json({ ok: false, error: 'Please provide a valid name and employee ID.' });
    if (!ROLES.has(role) || !SHIFTS.has(shift)) return res.status(400).json({ ok: false, error: 'Invalid role or shift.' });
    if (cleanedLocation && !USER_LOCATIONS.has(cleanedLocation)) return res.status(400).json({ ok: false, error: 'Please select a valid office location.' });
    if (db.users.some(u => u.employeeId.toLowerCase() === emp.toLowerCase())) return res.status(409).json({ ok: false, error: 'Employee ID already exists.' });
    const temporaryPassword = crypto.randomBytes(12).toString('base64url');
    const hashes = await makePasswordHash(temporaryPassword);
    const { db: latestDB, outcome } = await mutateDB(latest => {
      const actor = activeSessionUser(latest, req.auth.session.tokenHash);
      if (!actor || actor.role !== 'Admin') return { skipWrite: true, status: 403, error: 'Administrator access is required.' };
      if (latest.users.some(u => u.employeeId.toLowerCase() === emp.toLowerCase())) return { skipWrite: true, status: 409, error: 'Employee ID already exists.' };
      const user = {
        id: 'usr-' + crypto.randomUUID(), employeeId: emp, name: name.trim(), initials: String(initials || name.trim().split(/\s+/).map(v => v[0]).join('').slice(0, 3)).toUpperCase(),
        ...(cleanedLocation ? { location: cleanedLocation } : {}),
        role, shift, enabled: true, mustChangePassword: true, createdAt: new Date().toISOString(),
        ...hashes
      };
      latest.users.push(user);
      appendActivity(latest, actor, 'User Created', 'Admin', `${user.name} (${user.employeeId})`, '—', `${user.role} (${user.shift})`, '', `${cleanedLocation ? `Location: ${cleanedLocation}. ` : ''}Temporary password issued; change required at first sign-in.`);
      return { actor, user };
    });
    if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
    emitStateSync(latestDB);
    res.status(201).json({ ok: true, user: publicUser(outcome.user), temporaryPassword, state: publicState(latestDB, outcome.actor) });
  } catch (error) {
    console.error('Create user error:', error);
    res.status(500).json({ ok: false, error: 'Unable to create user.' });
  }
});

app.patch('/api/users/bulk', requireAuth, asyncRoute(async (req, res) => {
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const allowedKeys = new Set(['userIds', 'shift', 'location']);
  if (Object.keys(body).some(key => !allowedKeys.has(key))) {
    return res.status(400).json({ ok: false, error: 'Only userIds, shift, and location are supported for bulk assignment.' });
  }
  const hasShift = Object.hasOwn(body, 'shift');
  const hasLocation = Object.hasOwn(body, 'location');
  if (!hasShift && !hasLocation) {
    return res.status(400).json({ ok: false, error: 'Select a shift or location to apply.' });
  }
  const uniqueIds = Array.isArray(body.userIds)
    ? [...new Set(body.userIds.map(id => String(id || '').trim()).filter(Boolean))]
    : [];
  if (!uniqueIds.length || uniqueIds.length > 500) {
    return res.status(400).json({ ok: false, error: 'Select between 1 and 500 users to update.' });
  }
  if (hasShift && (typeof body.shift !== 'string' || !SHIFTS.has(body.shift))) {
    return res.status(400).json({ ok: false, error: 'Invalid shift selected.' });
  }
  let cleanedLocation = '';
  if (hasLocation) {
    if (typeof body.location !== 'string') {
      return res.status(400).json({ ok: false, error: 'Location must be text.' });
    }
    cleanedLocation = body.location.trim();
    if (cleanedLocation && !USER_LOCATIONS.has(cleanedLocation)) {
      return res.status(400).json({ ok: false, error: 'Please select a valid office location.' });
    }
  }

  const { db, outcome } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
    if (hasLocation && actor.role !== 'Admin') {
      return { skipWrite: true, status: 403, error: 'Only Admin can assign employee locations.' };
    }
    if (hasShift && !['Admin', 'Moderator'].includes(actor.role)) {
      return { skipWrite: true, status: 403, error: 'Only Admin or Moderator can assign shifts.' };
    }

    const targets = uniqueIds.map(id => findUserById(latest, id)).filter(Boolean);
    if (targets.length !== uniqueIds.length) {
      return { skipWrite: true, status: 404, error: 'One or more selected users were not found.' };
    }

    const updatedUsers = [];
    for (const target of targets) {
      let rowChanged = false;
      if (hasShift && target.shift !== body.shift) {
        target.shift = body.shift;
        rowChanged = true;
      }
      if (hasLocation && (target.location || '') !== cleanedLocation) {
        target.location = cleanedLocation;
        rowChanged = true;
      }
      if (rowChanged) updatedUsers.push(target);
    }

    if (!updatedUsers.length) {
      return { skipWrite: true, status: 200, updatedCount: 0, actor };
    }

    const previewNames = updatedUsers.slice(0, 4).map(u => u.name).join(', ')
      + (updatedUsers.length > 4 ? ` +${updatedUsers.length - 4} more` : '');
    const summaryParts = [];
    if (hasShift) summaryParts.push(`Shift: ${body.shift}`);
    if (hasLocation) summaryParts.push(`Location: ${cleanedLocation || 'Unset'}`);
    const actionTitle = hasShift && hasLocation
      ? 'Bulk Shift & Location Assigned'
      : hasShift
        ? 'Bulk Shift Assigned'
        : 'Bulk Location Assigned';

    appendActivity(
      latest,
      actor,
      actionTitle,
      hasShift && !hasLocation ? 'Shifts' : 'Admin',
      `${updatedUsers.length} user${updatedUsers.length === 1 ? '' : 's'}`,
      previewNames,
      summaryParts.join(' · '),
      '',
      `Bulk update applied to: ${updatedUsers.map(u => `${u.name} (${u.employeeId})`).join(', ')}`
    );
    if (actor.role === 'Admin') {
      appendAdminAudit(
        latest,
        actor,
        actionTitle,
        `${updatedUsers.length} account(s) updated (${summaryParts.join(', ')}): ${previewNames}.`
      );
    }
    return { actor, updatedCount: updatedUsers.length };
  });

  if (outcome.skipWrite) {
    if (outcome.error) return res.status(outcome.status).json({ ok: false, error: outcome.error });
    return res.json({
      ok: true,
      updatedCount: 0,
      state: publicState(db, outcome.actor),
      message: 'Selected users already match those assignments.'
    });
  }

  emitStateSync(db);
  return res.json({
    ok: true,
    updatedCount: outcome.updatedCount,
    state: publicState(db, outcome.actor),
    message: `Updated ${outcome.updatedCount} user${outcome.updatedCount === 1 ? '' : 's'}.`
  });
}));

app.patch('/api/users/:id', requireAuth, asyncRoute(async (req, res) => {
  const changes = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const allowedFields = new Set(['name', 'employeeId', 'initials', 'location', 'role', 'shift', 'avatar', 'enabled', 'resetDevice']);
  if (Object.keys(changes).length === 0 || Object.keys(changes).some(key => !allowedFields.has(key))) {
    return res.status(400).json({ ok: false, error: 'Provide supported user details to update.' });
  }

  const { db, outcome } = await mutateDB(latest => {
    const target = findUserById(latest, req.params.id);
    if (!target) return { skipWrite: true, status: 404, error: 'User not found.' };

    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
    const profileFields = ['name', 'employeeId', 'initials', 'location'];
    if (profileFields.some(field => Object.hasOwn(changes, field)) && actor.role !== 'Admin') {
      return { skipWrite: true, status: 403, error: 'Only Admin can edit employee name, employee ID, initials or location.' };
    }
    if (Object.hasOwn(changes, 'resetDevice') && actor.role !== 'Admin') {
      return { skipWrite: true, status: 403, error: 'Only Admin can reset a bound device.' };
    }
    if (Object.hasOwn(changes, 'avatar') && target.id !== actor.id && actor.role !== 'Admin') {
      return { skipWrite: true, status: 403, error: 'You can only change your own avatar.' };
    }
    if (Object.hasOwn(changes, 'role') && actor.role !== 'Admin') {
      return { skipWrite: true, status: 403, error: 'Only Admin can change roles.' };
    }
    if (Object.hasOwn(changes, 'enabled') && actor.role !== 'Admin') return { skipWrite: true, status: 403, error: 'Only Admin can revoke or restore login access.' };
    if (Object.hasOwn(changes, 'enabled') && target.id === actor.id) return { skipWrite: true, status: 400, error: 'You cannot revoke your own login access.' };
    if (Object.hasOwn(changes, 'shift') && !['Admin', 'Moderator'].includes(actor.role)) {
      return { skipWrite: true, status: 403, error: 'Only Admin or Moderator can assign shifts.' };
    }

    const before = {
      name: target.name,
      employeeId: target.employeeId,
      initials: target.initials,
      location: target.location || '',
      avatar: target.avatar || '',
      role: target.role,
      shift: target.shift,
      enabled: target.enabled !== false
    };
    const next = { ...before };

    if (Object.hasOwn(changes, 'name')) {
      if (typeof changes.name !== 'string' || changes.name.trim().length < 2 || changes.name.trim().length > 100) {
        return { skipWrite: true, status: 400, error: 'User name must contain 2–100 characters.' };
      }
      next.name = changes.name.trim();
    }
    if (Object.hasOwn(changes, 'employeeId')) {
      if (typeof changes.employeeId !== 'string') return { skipWrite: true, status: 400, error: 'Employee ID must be text.' };
      next.employeeId = changes.employeeId.trim().toUpperCase();
      if (!/^[A-Z0-9_-]{3,40}$/.test(next.employeeId)) return { skipWrite: true, status: 400, error: 'Employee ID must be 3–40 letters, numbers, _ or -.' };
      if (latest.users.some(user => user.id !== target.id && user.employeeId.toLowerCase() === next.employeeId.toLowerCase())) {
        return { skipWrite: true, status: 409, error: 'Employee ID already exists.' };
      }
    }
    if (Object.hasOwn(changes, 'initials')) {
      if (typeof changes.initials !== 'string') return { skipWrite: true, status: 400, error: 'Initials must be text.' };
      next.initials = changes.initials.trim().toUpperCase();
      if (!/^(?=.{1,4}$)[A-Z0-9]+(?:\.[A-Z0-9]+)*$/.test(next.initials)) return { skipWrite: true, status: 400, error: 'Initials must contain 1–4 letters or numbers, with optional dots (for example A.M).' };
    }
    if (Object.hasOwn(changes, 'location')) {
      if (typeof changes.location !== 'string') return { skipWrite: true, status: 400, error: 'Location must be text.' };
      const cleanedLocation = changes.location.trim();
      if (cleanedLocation && !USER_LOCATIONS.has(cleanedLocation)) return { skipWrite: true, status: 400, error: 'Please select a valid office location.' };
      next.location = cleanedLocation;
    }
    if (Object.hasOwn(changes, 'avatar')) {
      const allowedAvatars = new Set([...Array.from({ length: 10 }, (_, index) => `male-${index + 1}`), ...Array.from({ length: 10 }, (_, index) => `female-${index + 1}`), '']);
      if (typeof changes.avatar !== 'string' || !allowedAvatars.has(changes.avatar)) return { skipWrite: true, status: 400, error: 'Choose one of the available profile avatars.' };
      next.avatar = changes.avatar;
    }
    if (Object.hasOwn(changes, 'role')) {
      if (!ROLES.has(changes.role)) return { skipWrite: true, status: 400, error: 'Invalid account role.' };
      if (target.id === actor.id && changes.role !== target.role) return { skipWrite: true, status: 400, error: 'You cannot change your own role.' };
      if (target.role === 'Admin' && changes.role !== 'Admin' && latest.users.filter(user => user.role === 'Admin' && user.enabled !== false).length <= 1) {
        return { skipWrite: true, status: 400, error: 'At least one active Admin account must remain.' };
      }
      next.role = changes.role;
    }
    if (Object.hasOwn(changes, 'enabled')) {
      if (typeof changes.enabled !== 'boolean') return { skipWrite: true, status: 400, error: 'Login access state must be true or false.' };
      if (target.role === 'Admin' && changes.enabled === false && latest.users.filter(user => user.role === 'Admin' && user.enabled !== false).length <= 1) return { skipWrite: true, status: 400, error: 'At least one active Admin account must remain.' };
      next.enabled = changes.enabled;
    }
    if (Object.hasOwn(changes, 'shift')) {
      if (!SHIFTS.has(changes.shift)) return { skipWrite: true, status: 400, error: 'Invalid shift.' };
      next.shift = changes.shift;
    }

    const deviceReset = changes.resetDevice === true && Boolean(target.boundDeviceIdHash || target.totpSecretEnc || target.totpPendingSecretEnc);
    const profileChanged = profileFields.filter(field => before[field] !== next[field]);
    const avatarChanged = before.avatar !== next.avatar;
    const roleChanged = before.role !== next.role;
    const shiftChanged = before.shift !== next.shift;
    const enabledChanged = before.enabled !== next.enabled;
    const changed = profileChanged.length > 0 || avatarChanged || roleChanged || shiftChanged || enabledChanged || deviceReset;
    if (!changed) return { skipWrite: true, status: 200, target, actor };

    const wasPendingApproval = Boolean(target.pendingApproval);
    const previousDeviceLabel = target.boundDeviceLabel || deviceLabelFromHash(target.boundDeviceIdHash);
    Object.assign(target, next);
    if (enabledChanged && next.enabled && target.pendingApproval) {
      delete target.pendingApproval;
    }
    if (deviceReset) {
      delete target.boundDeviceIdHash;
      delete target.boundDeviceLabel;
      delete target.boundDeviceAt;
      delete target.totpSecretEnc;
      delete target.totpPendingSecretEnc;
      delete target.totpLastStep;
      delete target.msAuthBoundAt;
      appendActivity(latest, actor, 'Bound Device Reset', 'Security', `${target.name} (${target.employeeId})`, previousDeviceLabel || 'Bound', 'Unbound', '', 'Employee device and Microsoft Authenticator binding cleared. They can reconnect a new device.');
    }
    if (profileChanged.length) {
      const labels = { name: 'Name', employeeId: 'Employee ID', initials: 'Initials', location: 'Location' };
      appendActivity(
        latest, actor, 'User Details Updated', 'Admin', `${target.name} (${target.employeeId})`,
        profileChanged.map(field => `${labels[field]}: ${before[field] || 'Unset'}`).join('; '),
        profileChanged.map(field => `${labels[field]}: ${next[field] || 'Unset'}`).join('; '),
        '', 'Employee profile updated without removing or recreating the account. Historical attendance and task ownership remain linked to the same user ID.'
      );
    }
    if (avatarChanged) appendActivity(latest, actor, 'Profile Avatar Updated', 'Users', target.name, before.avatar || 'Initials', next.avatar || 'Initials');
    if (roleChanged) appendActivity(latest, actor, 'User Role Updated', 'Admin', target.name, before.role, target.role);
    if (shiftChanged) appendActivity(latest, actor, 'Shift Assigned', 'Shifts', target.name, before.shift, target.shift);
    if (enabledChanged) {
      if (!next.enabled) { latest.sessions = latest.sessions.filter(session => session.userId !== target.id); unbindPushUser(latest, target.id); }
      appendActivity(
        latest,
        actor,
        next.enabled ? (wasPendingApproval ? 'Signup Approved & Login Restored' : 'Login Access Restored') : 'Login Access Revoked',
        'Admin',
        target.name,
        before.enabled ? 'Enabled' : (wasPendingApproval ? 'Pending Approval' : 'Revoked'),
        next.enabled ? 'Enabled' : 'Revoked',
        '',
        next.enabled ? 'User may sign in now.' : 'All active sessions were revoked and connected sockets disconnected.'
      );
    }
    return { target, actor, next, roleChanged, enabledChanged };
  });
  if (outcome.skipWrite) {
    if (outcome.status === 200) return res.json({ ok: true, user: publicUser(outcome.target), state: publicState(db, outcome.actor) });
    return res.status(outcome.status).json({ ok: false, error: outcome.error });
  }
  if (outcome.roleChanged || (outcome.enabledChanged && !outcome.next.enabled)) disconnectUserSockets(outcome.target.id);
  emitStateSync(db);
  res.json({ ok: true, user: publicUser(outcome.target), state: publicState(db, outcome.actor) });
}));

app.post('/api/users/:id/reset-password', requireAuth, requireRole('Admin'), async (req, res) => {
  try {
    let target = findUserById(req.auth.db, req.params.id);
    if (!target) return res.status(404).json({ ok: false, error: 'User not found.' });
    if (target.id === req.auth.user.id) return res.status(400).json({ ok: false, error: 'Use Change Password to update your own password.' });
    const temporaryPassword = crypto.randomBytes(12).toString('base64url');
    const hashes = await makePasswordHash(temporaryPassword);
    const { db, outcome } = await mutateDB(latest => {
      const actor = activeSessionUser(latest, req.auth.session.tokenHash);
      if (!actor || actor.role !== 'Admin') return { skipWrite: true, status: 403, error: 'Administrator access is required.' };
      const currentTarget = findUserById(latest, req.params.id);
      if (!currentTarget) return { skipWrite: true, status: 404, error: 'User not found.' };
      if (currentTarget.id === actor.id) return { skipWrite: true, status: 400, error: 'Use Change Password to update your own password.' };
      Object.assign(currentTarget, hashes);
      currentTarget.mustChangePassword = true;
      appendActivity(latest, actor, 'Password Reset', 'Admin', `${currentTarget.name} (${currentTarget.employeeId})`, 'Existing Password', 'Temporary Password Issued', '', 'Must be changed at next sign-in.');
      latest.sessions = latest.sessions.filter(s => s.userId !== currentTarget.id);
      unbindPushUser(latest, currentTarget.id);
      return { actor, target: currentTarget };
    });
    if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
    disconnectUserSockets(outcome.target.id);
    emitStateSync(db);
    res.json({ ok: true, temporaryPassword, user: publicUser(outcome.target), state: publicState(db, outcome.actor) });
  } catch (error) {
    console.error('Reset password error:', error);
    res.status(500).json({ ok: false, error: 'Unable to reset password.' });
  }
});

app.delete('/api/users/:id', requireAuth, requireRole('Admin'), asyncRoute(async (req, res) => {
  const { db, outcome } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor || actor.role !== 'Admin') return { skipWrite: true, status: 403, error: 'Administrator access is required.' };
    const target = findUserById(latest, req.params.id);
    if (!target) return { skipWrite: true, status: 404, error: 'User not found.' };
    if (target.id === actor.id) return { skipWrite: true, status: 400, error: 'You cannot delete your own account.' };
    if (target.role === 'Admin' && latest.users.filter(u => u.role === 'Admin' && u.enabled !== false).length <= 1) return { skipWrite: true, status: 400, error: 'At least one active Admin account must remain.' };
    if (latest.attendanceLogs.some(a => a.userId === target.id && !a.punchOut)) return { skipWrite: true, status: 409, error: 'This user has an open attendance session. Punch out first.' };
    for (const job of latest.jobs) {
      for (const task of job.tasks) {
        if (task.assignedTo === target.id) {
          latest.activityLogs.unshift({
            id: 'act-' + crypto.randomUUID(), timestamp: new Date().toISOString(),
            userName: actor.name, userRole: actor.role, action: 'Task Unassigned',
            projectNumber: job.projectNumber, taskName: task.name, oldStatus: target.name,
            newStatus: 'Unassigned', filePath: task.filePath || '', note: 'Account removed; task returned to the unassigned queue.'
          });
          task.assignedTo = '';
          task.updatedBy = actor.name;
          task.updatedAt = new Date().toISOString();
        }
      }
    }
    appendActivity(latest, actor, 'User Removed', 'Admin', `${target.name} (${target.employeeId})`, target.role, 'Removed', '', 'Account removed; historical activity retained.');
    latest.users = latest.users.filter(u => u.id !== target.id);
    if (latest.userPreferences && typeof latest.userPreferences === 'object' && !Array.isArray(latest.userPreferences)) delete latest.userPreferences[target.id];
    latest.assignmentNotifications = (latest.assignmentNotifications || []).filter(item => item.userId !== target.id);
    latest.notifications = (latest.notifications || []).filter(item => item.userId !== target.id);
    latest.sessions = latest.sessions.filter(s => s.userId !== target.id);
    unbindPushUser(latest, target.id);
    return { target, actor };
  });
  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
  disconnectUserSockets(outcome.target.id);
  emitStateSync(db);
  res.json({ ok: true, state: publicState(db, outcome.actor) });
}));

app.delete('/api/jobs/:id', requireAuth, requireRole('Admin'), asyncRoute(async (req, res) => {
  const confirmation = typeof req.body?.confirmation === 'string' ? req.body.confirmation.trim() : '';
  let result;
  try {
    result = await mutateDB(latest => {
      const actor = activeSessionUser(latest, req.auth.session.tokenHash);
      if (!actor || actor.role !== 'Admin') return { skipWrite: true, status: 403, error: 'Administrator access is required.' };
      const jobIndex = latest.jobs.findIndex(job => job.id === req.params.id);
      if (jobIndex < 0) return { skipWrite: true, status: 404, error: 'Job not found.' };
      const job = latest.jobs[jobIndex];
      if (confirmation !== job.projectNumber) {
        return { skipWrite: true, status: 400, error: 'Type the exact project number to confirm permanent deletion.' };
      }
      const removedPendingNotifications = (latest.assignmentNotifications || []).filter(item => item.jobId === job.id && !item.acknowledgedAt);
      appendActivity(
        latest,
        actor,
        'Job Deleted',
        job.projectNumber,
        'All Job Tasks',
        job.status,
        'Permanently Deleted',
        job.outputFilePath || job.inputDataPath || '',
        `Permanently deleted by ${actor.name}; ${Array.isArray(job.tasks) ? job.tasks.length : 0} task records removed. Historical activity retained.`
      );
      latest.jobs.splice(jobIndex, 1);
      latest.assignmentNotifications = (latest.assignmentNotifications || []).filter(item => item.jobId !== job.id);
      return { job, actor, removedPendingNotifications };
    });
  } catch (error) {
    const conflict = error.code === 'REVISION_CONFLICT';
    return res.status(conflict ? 409 : 503).json({
      ok: false,
      error: conflict ? error.message : 'Unable to delete this job because storage is temporarily unavailable.',
      ...(conflict ? (() => { const latest = readDB(); return { state: publicState(latest, req.auth.user, sessionProjectIdFor(latest, req.auth.session.tokenHash, req.auth.user)) }; })() : {})
    });
  }
  const { db, outcome } = result;
  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
  const next = publicState(db, outcome.actor);
  emitStateSync(db);
  for (const notification of outcome.removedPendingNotifications) {
    for (const socket of io.sockets.sockets.values()) {
      if (socket.data.user && socket.data.user.id === notification.userId) socket.emit('assignment:notifications:acknowledged', [notification.id]);
    }
  }
  res.json({ ok: true, deletedJobId: outcome.job.id, deletedProjectNumber: outcome.job.projectNumber, state: next });
}));

app.patch('/api/jobs/:id/archive', requireAuth, requireRole('Admin', 'Moderator'), asyncRoute(async (req, res) => {
  if (typeof req.body.archived !== 'boolean') return res.status(400).json({ ok: false, error: 'Archived must be true or false.' });
  const willArchive = req.body.archived;
  const { db, outcome } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor || !['Admin', 'Moderator'].includes(actor.role)) return { skipWrite: true, status: 403, error: 'Only Admin or Moderator can archive jobs.' };
    const job = latest.jobs.find(j => j.id === req.params.id);
    if (!job) return { skipWrite: true, status: 404, error: 'Job not found.' };
    const wasArchived = Boolean(job.archivedAt);
    if (wasArchived === willArchive) return { skipWrite: true, status: 200, actor };
    job.archivedAt = willArchive ? new Date().toISOString() : null;
    appendActivity(latest, actor, willArchive ? 'Job Archived' : 'Job Restored', job.projectNumber, 'Job', wasArchived ? 'Archived' : 'Active', willArchive ? 'Archived' : 'Active');
    return { actor };
  });
  if (outcome.skipWrite) {
    if (outcome.status === 200) return res.json({ ok: true, state: publicState(db, outcome.actor) });
    return res.status(outcome.status).json({ ok: false, error: outcome.error });
  }
  const next = publicState(db, outcome.actor);
  emitStateSync(db);
  res.json({ ok: true, state: next });
}));

function hasJobMissedOtp(db, job) {
  if (!job) return false;
  const isoDateRe = /^\d{4}-\d{2}-\d{2}$/;
  if (job.status === 'Delivered') {
    const deliveredLogs = currentDeliveredJobLogs(db.activityLogs || [], [job]);
    const log = deliveredLogs[0];
    if (!log) return false;
    const dueMatch = String(log.note || '').match(/Due date at delivery:\s*(\d{4}-\d{2}-\d{2}|Unscheduled)/i);
    const dueDate = dueMatch ? (dueMatch[1] === 'Unscheduled' ? '' : dueMatch[1]) : (job.dueDate || '');
    if (!isoDateRe.test(dueDate)) return false;
    const deliveryDate = appDateFor(new Date(log.timestamp));
    return Boolean(deliveryDate && deliveryDate > dueDate);
  }
  const today = appDateFor(new Date());
  return Boolean(isoDateRe.test(job.dueDate || '') && job.dueDate < today);
}

app.patch('/api/jobs/:id/otp-remark', requireAuth, requireRole('Admin', 'Moderator'), asyncRoute(async (req, res) => {
  const rawRemark = req.body && req.body.remark !== undefined ? req.body.remark : '';
  if (typeof rawRemark !== 'string' || !safeString(rawRemark, 1000)) {
    return res.status(400).json({ ok: false, error: 'OTP miss remark must be text of 1000 characters or fewer.' });
  }
  const remark = rawRemark.trim();
  let result;
  try {
    result = await mutateDB(latest => {
      const actor = activeSessionUser(latest, req.auth.session.tokenHash);
      if (!actor || !['Admin', 'Moderator'].includes(actor.role)) return { skipWrite: true, status: 403, error: 'Only Admin or Moderator can update OTP miss remarks.' };
      const job = latest.jobs.find(j => j.id === req.params.id);
      if (!job) return { skipWrite: true, status: 404, error: 'Job not found.' };
      const previousRemark = String(job.otpMissRemark || '').trim();
      if (remark && !hasJobMissedOtp(latest, job) && !previousRemark) {
        return { skipWrite: true, status: 400, error: 'This job has not missed its commitment (OTP) date.' };
      }
      if (remark === previousRemark) return { skipWrite: true, status: 200, actor };
      job.otpMissRemark = remark;
      job.otpMissRemarkBy = remark ? actor.name : '';
      job.otpMissRemarkAt = remark ? new Date().toISOString() : '';
      appendActivity(
        latest,
        actor,
        'OTP Miss Remark Updated',
        job.projectNumber,
        'Job Level',
        previousRemark ? 'Remark set' : 'No remark',
        remark ? 'Remark saved' : 'Remark cleared',
        '',
        remark || 'OTP miss remark cleared.'
      );
      return { actor };
    });
  } catch (error) {
    const conflict = error.code === 'REVISION_CONFLICT';
    return res.status(conflict ? 409 : 503).json({
      ok: false,
      error: conflict ? error.message : 'Unable to save OTP miss remark because storage is temporarily unavailable.',
      ...(conflict ? (() => { const latest = readDB(); return { state: publicState(latest, req.auth.user, sessionProjectIdFor(latest, req.auth.session.tokenHash, req.auth.user)) }; })() : {})
    });
  }
  const { db, outcome } = result;
  if (outcome.skipWrite) {
    if (outcome.status === 200) return res.json({ ok: true, state: publicState(db, outcome.actor) });
    return res.status(outcome.status).json({ ok: false, error: outcome.error });
  }
  const next = publicState(db, outcome.actor);
  emitStateSync(db);
  res.json({ ok: true, state: next });
}));

// Admin-only, separate Project Data and User Data backup/restore workflows.
// These exports intentionally keep the existing Neon JSONB workspace schema.
app.get('/api/admin/data/:type/download', requireAuth, requireRole('Admin'), asyncRoute(async (req, res) => {
  const type = String(req.params.type || '');
  if (!['projects', 'users'].includes(type)) return res.status(404).json({ ok: false, error: 'Unknown data backup type.' });
  const db = readDB();
  const backup = createTypedDataBackup(type, db);
  const body = Buffer.from(JSON.stringify(backup, null, 2), 'utf8');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const label = type === 'projects' ? 'project-data' : 'user-data';
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="fiberops-${label}-${stamp}.json"`);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Length', String(body.length));
  res.send(body);
}));

app.post('/api/admin/data/:type/restore', requireAuth, requireRole('Admin'), asyncRoute(async (req, res) => {
  const type = String(req.params.type || '');
  if (!['projects', 'users'].includes(type)) return res.status(404).json({ ok: false, error: 'Unknown data restore type.' });
  const envelope = validateTypedDataBackup(req.body, type);
  if (envelope.error) return res.status(400).json({ ok: false, error: envelope.error });

  const current = clone(readDB());
  const data = envelope.data;
  let restored = clone(current);
  let note = '';

  if (type === 'projects') {
    restored.jobs = clone(data.jobs);
    restored.forecastPlans = clone(data.forecastPlans);
    restored.assignmentNotifications = clone(data.assignmentNotifications);
    restored.notifications = mergeNewEntries(current.notifications || [], data.notifications || []);
    // Activity history is append-only: merge missing events without changing or removing current entries.
    restored.activityLogs = mergeNewEntries(current.activityLogs || [], data.activityLogs || []);
    const validationError = validateBackupData(restored, req.auth.user.id);
    if (validationError) return res.status(400).json({ ok: false, error: `Project restore rejected: ${validationError}` });
    note = `${restored.jobs.length} jobs restored; historical activity merged without editing existing entries.`;
  } else {
    restored.users = clone(data.users);
    restored.attendanceLogs = clone(data.attendanceLogs);
    const restoredUsers = new Map(restored.users.map(user => [user.id, user]));
    const retainedPreferences = Object.fromEntries(Object.entries(current.userPreferences || {}).filter(([userId]) => restoredUsers.has(userId)));
    restored.userPreferences = { ...retainedPreferences, ...clone(data.userPreferences || {}) };
    let unassignedCount = 0;
    for (const job of restored.jobs) {
      for (const task of job.tasks || []) {
        if (task.assignedTo && (!restoredUsers.has(task.assignedTo) || restoredUsers.get(task.assignedTo).enabled === false)) {
          task.assignedTo = '';
          unassignedCount += 1;
        }
      }
    }
    restored.notifications = (restored.notifications || []).filter(item => restoredUsers.has(item.userId));
    restored.assignmentNotifications = (restored.assignmentNotifications || []).filter(item => {
      const job = restored.jobs.find(candidate => candidate.id === item.jobId);
      const task = job && (job.tasks || []).find(candidate => candidate.id === item.taskId);
      return restoredUsers.has(item.userId) && restoredUsers.get(item.userId).enabled !== false && task && task.assignedTo === item.userId;
    });
    const validationError = validateBackupData(restored, req.auth.user.id);
    if (validationError) return res.status(400).json({ ok: false, error: `User restore rejected: ${validationError}` });
    // Do not revive sessions from the imported user file. Keep only this Admin session.
    restored.sessions = [req.auth.session];
    note = `${restored.users.length} user accounts restored; ${restored.attendanceLogs.length} attendance records restored; ${unassignedCount} task assignments cleared because their users were absent from this backup.`;
  }

  const safetyBackup = await storage.createSafetyBackup(current, `pre-${type}-data-restore`);
  appendActivity(restored, req.auth.user, type === 'projects' ? 'Project Data Restored' : 'User Data Restored', '', '', '', '', '', note);
  restored.revision = Math.max(Number(current.revision) || 0, Number(restored.revision) || 0) + 1;
  restored.updatedAt = new Date().toISOString();
  await writeDB(restored);
  if (type === 'users') {
    for (const socket of io.sockets.sockets.values()) {
      if (socket.data.sessionTokenHash !== req.auth.session.tokenHash) socket.disconnect(true);
    }
  }
  emitStateSync(restored);
  res.json({ ok: true, type, state: publicState(restored, req.auth.user), safetyBackupId: safetyBackup.id, message: `${type === 'projects' ? 'Project' : 'User'} data restored successfully. An automatic pre-restore safety copy was created. ${note}` });
}));

// Admin-only Activity Log retention controls. A separate protected Admin audit
// collection records who performed a clear operation, even when all activity rows
// are removed. The pre-operation snapshot remains independently restorable.
function validIsoDateOnly(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const test = new Date(Date.UTC(y, m - 1, d));
  return test.getUTCFullYear() === y && test.getUTCMonth() === m - 1 && test.getUTCDate() === d;
}

app.post('/api/admin/activity-logs/clear', requireAuth, requireRole('Admin'), asyncRoute(async (req, res) => {
  const mode = String(req.body && req.body.mode || '');
  const beforeDate = String(req.body && req.body.beforeDate || '');
  const confirmation = String(req.body && req.body.confirmation || '');
  if (mode === 'all') {
    if (confirmation !== 'CLEAR ALL ACTIVITY LOGS') return res.status(400).json({ ok: false, error: 'Type CLEAR ALL ACTIVITY LOGS exactly to confirm.' });
  } else if (mode === 'before') {
    if (!validIsoDateOnly(beforeDate)) return res.status(400).json({ ok: false, error: 'Choose a valid date.' });
    if (confirmation !== `CLEAR LOGS BEFORE ${beforeDate}`) return res.status(400).json({ ok: false, error: `Type CLEAR LOGS BEFORE ${beforeDate} exactly to confirm.` });
  } else return res.status(400).json({ ok: false, error: 'Choose Clear All or Clear Older Than a Date.' });

  const db = readDB();
  const currentLogs = Array.isArray(db.activityLogs) ? db.activityLogs : [];
  const safetyBackup = await storage.createSafetyBackup(db, `pre-activity-log-clear-${mode}`);
  const keep = mode === 'all' ? [] : currentLogs.filter(log => {
    const timestamp = Date.parse(log.timestamp || '');
    return !Number.isFinite(timestamp) || appDateFor(new Date(timestamp)) >= beforeDate;
  });
  const removedCount = currentLogs.length - keep.length;
  db.activityLogs = keep;
  appendAdminAudit(db, req.auth.user, mode === 'all' ? 'All Activity Logs Cleared' : 'Older Activity Logs Cleared', `${removedCount} records removed${mode === 'before' ? ` before ${beforeDate}` : ''}; pre-clear safety copy created.`);
  db.revision += 1;
  await writeDB(db);
  emitStateSync(db);
  res.json({ ok: true, state: publicState(db, req.auth.user), removedCount, remainingCount: keep.length, safetyBackupId: safetyBackup.id, message: mode === 'all' ? `Cleared all ${removedCount} Activity Log records. A protected Admin audit record and safety copy were retained.` : `Cleared ${removedCount} Activity Log records dated before ${beforeDate}. ${keep.length} newer records were retained.` });
}));

// Admin-only full workspace backup, restore and typed cleanup.
app.get('/api/admin/backup', requireAuth, requireRole('Admin'), asyncRoute(async (req, res) => {
  const db = readDB();
  const backupData = { ...db, sessions: [], pushSubscriptions: [] }; // Sessions and device push credentials are never exported; phones rebind after restore.
  const backup = { format: 'fiberops-backup', version: 1, exportedAt: new Date().toISOString(), data: backupData };
  const body = Buffer.from(JSON.stringify(backup, null, 2), 'utf8');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="fiberops-backup-${stamp}.json"`);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Length', String(body.length));
  res.send(body);
}));

app.post('/api/admin/restore', requireAuth, requireRole('Admin'), asyncRoute(async (req, res) => {
  const envelope = validateBackupEnvelope(req.body);
  if (envelope.error) return res.status(400).json({ ok: false, error: envelope.error });
  const validationError = validateBackupData(envelope.data, req.auth.user.id);
  if (validationError) return res.status(400).json({ ok: false, error: `Restore rejected: ${validationError}` });
  const restored = normalizeDB(envelope.data);
  // Never import sessions from a backup. Keep only the current Admin session so
  // restoring a backup does not accidentally revive old login tokens.
  const currentWorkspace = readDB();
  // Create a server-side safety snapshot before the destructive replacement.
  // It stores no session tokens and is retained independently of the restored workspace.
  const safetyBackup = await storage.createSafetyBackup(currentWorkspace, 'pre-restore');
  restored.sessions = [req.auth.session];
  restored.pushSubscriptions = []; // Restored workspaces require each device to sign in and rebind.
  restored.revision = Math.max(Number(currentWorkspace.revision) || 0, Number(restored.revision) || 0) + 1;
  restored.updatedAt = new Date().toISOString();
  await writeDB(restored);
  emitStateSync(restored);
  res.json({ ok: true, state: publicState(restored, req.auth.user), safetyBackupId: safetyBackup.id, message: 'Workspace restored. A pre-restore safety backup was created; all other sessions were invalidated.' });
}));

app.get('/api/admin/safety-backup/latest', requireAuth, requireRole('Admin'), asyncRoute(async (req, res) => {
  const backup = await storage.latestSafetyBackup();
  if (!backup) return res.status(404).json({ ok: false, error: 'No pre-restore safety backup is available.' });
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="FiberOps-pre-restore-safety-backup.json"');
  res.setHeader('Cache-Control', 'no-store');
  res.send(backup.body);
}));

app.post('/api/admin/cleanup', requireAuth, requireRole('Admin'), asyncRoute(async (req, res) => {
  const type = String(req.body && req.body.type || '');
  const confirmation = String(req.body && req.body.confirmation || '');
  const expected = type === 'projects' ? 'DELETE PROJECT DATA' : type === 'users' ? 'DELETE USER DATA' : '';
  if (!expected || confirmation !== expected) return res.status(400).json({ ok: false, error: `Type ${expected || 'a valid cleanup category'} exactly to confirm.` });
  const db = readDB();
  const cleanupSafetyBackup = await storage.createSafetyBackup(db, `pre-${type}-cleanup`);
  if (type === 'projects') {
    const count = db.jobs.length;
    db.jobs = [];
    db.forecastPlans = [];
    db.assignmentNotifications = [];
    // Activity history is intentionally retained as an append-only audit trail.
    appendActivity(db, req.auth.user, 'Project Data Cleanup', '', '', '', '', '', `${count} jobs removed`);
  } else {
    const admin = db.users.find(user => user.id === req.auth.user.id && user.role === 'Admin');
    if (!admin) return res.status(403).json({ ok: false, error: 'Current Admin account is required.' });
    const removedIds = new Set(db.users.filter(user => user.id !== admin.id).map(user => user.id));
    const removedCount = removedIds.size;
    db.users = db.users.filter(user => user.id === admin.id);
    db.userPreferences = Object.fromEntries(Object.entries(db.userPreferences || {}).filter(([userId]) => userId === admin.id));
    db.attendanceLogs = db.attendanceLogs.filter(log => log.userId === admin.id);
    db.leaveRecords = (Array.isArray(db.leaveRecords) ? db.leaveRecords : []).filter(item => item.userId === admin.id);
    db.assignmentNotifications = db.assignmentNotifications.filter(item => item.userId === admin.id);
    db.notifications = (db.notifications || []).filter(item => item.userId === admin.id);
    db.sessions = db.sessions.filter(session => session.tokenHash === req.auth.session.tokenHash);
    for (const job of db.jobs) for (const task of job.tasks || []) if (removedIds.has(task.assignedTo)) task.assignedTo = '';
    appendActivity(db, admin, 'User Data Cleanup', '', '', '', '', '', `${removedCount} user accounts removed; project records retained`);
  }
  db.revision += 1;
  await writeDB(db);
  if (type === 'users') {
    for (const socket of io.sockets.sockets.values()) {
      if (socket.data.sessionTokenHash !== req.auth.session.tokenHash) socket.disconnect(true);
    }
  }
  emitStateSync(db);
  res.json({ ok: true, type, safetyBackupId: cleanupSafetyBackup.id, state: publicState(db, req.auth.user), message: type === 'projects' ? 'Project data removed. Activity history retained. A pre-cleanup safety backup was created.' : 'User data removed. Current Admin account and project records retained. A pre-cleanup safety backup was created.' });
}));

app.patch('/api/attendance/:id/correct', requireAuth, requireRole('Admin', 'Moderator'), asyncRoute(async (req, res) => {
  const body = req.body || {};
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (reason.length < 8 || reason.length > 1000) return res.status(400).json({ ok: false, error: 'Enter an attendance correction reason (8–1000 characters).' });
  const date = typeof body.date === 'string' ? body.date : '';
  const shift = body.shift;
  const punchIn = body.punchIn;
  const punchOut = body.punchOut || null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(`${date}T00:00:00Z`)) || !SHIFTS.has(shift) || typeof punchIn !== 'string' || !Number.isFinite(Date.parse(punchIn)) || (punchOut && (typeof punchOut !== 'string' || !Number.isFinite(Date.parse(punchOut)) || Date.parse(punchOut) < Date.parse(punchIn)))) {
    return res.status(400).json({ ok: false, error: 'Provide a valid date, shift and punch-in/punch-out time range.' });
  }
  const { db, outcome } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor || !['Admin', 'Moderator'].includes(actor.role)) return { skipWrite: true, status: 403, error: 'Only Admin or Moderator can correct attendance.' };
    const record = latest.attendanceLogs.find(item => item.id === req.params.id);
    if (!record) return { skipWrite: true, status: 404, error: 'Attendance record not found.' };
    const previous = { date: record.date, shift: record.shift, punchIn: record.punchIn, punchOut: record.punchOut || null };
    const worked = punchOut ? Math.max(0, (Date.parse(punchOut) - Date.parse(punchIn)) / 3600000) : 0;
    const scheduled = ({ Morning: 8, General: 9.5, Evening: 8 + 10 / 60, Night: 8 })[shift];
    Object.assign(record, {
      date, shift, punchIn, punchOut,
      workedHours: Number(worked.toFixed(2)),
      scheduledHours: scheduled,
      overtimeHours: Number(Math.max(0, worked - scheduled).toFixed(2))
    });
    appendActivity(latest, actor, 'Attendance Corrected', 'Attendance', `${record.userName} (${record.date})`, JSON.stringify(previous), JSON.stringify({ date, shift, punchIn, punchOut }), '', reason);
    return { actor };
  });
  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
  emitStateSync(db);
  res.json({ ok: true, state: publicState(db, outcome.actor), message: 'Attendance correction saved and recorded in Activity Log.' });
}));

const VALID_LEAVE_TYPES = new Set(['PL', 'CO', 'P', 'WFH']);
const LEAVE_TYPE_LABELS = { PL: 'Paid Leave', CO: 'Comp Off', P: 'Present', WFH: 'Work From Home' };

function isRealDateKey(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const dt = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(dt.getTime()) && dt.toISOString().slice(0, 10) === value;
}

function isWeeklyOffDateKey(dateKey) {
  const dt = new Date(`${dateKey}T00:00:00.000Z`);
  const dow = dt.getUTCDay();
  if (dow === 0) return true;
  if (dow === 6) {
    const occ = Math.floor((dt.getUTCDate() - 1) / 7) + 1;
    if (occ === 1 || occ === 3) return true;
  }
  return false;
}

function expandLeaveDateRange(startKey, endKey, skipOffDays = false) {
  const startMs = Date.parse(`${startKey}T00:00:00.000Z`);
  const endMs = Date.parse(`${endKey}T00:00:00.000Z`);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) return { error: 'End date must be on or after start date.' };
  const days = [];
  for (let ms = startMs; ms <= endMs; ms += 86400000) {
    if (days.length >= 62) return { error: 'You can mark up to 62 days at once.' };
    const dt = new Date(ms);
    const key = dt.toISOString().slice(0, 10);
    if (skipOffDays && isWeeklyOffDateKey(key)) continue;
    days.push(key);
  }
  if (!days.length) return { error: 'Selected range contains no eligible dates (weekly off days skipped).' };
  return { days };
}

const SELF_SERVICE_LEAVE_TYPES = new Set(['PL', 'CO']);

app.post('/api/leaves', requireAuth, asyncRoute(async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const requestedUserId = typeof body.userId === 'string' ? body.userId.trim() : '';
  const startDate = typeof body.startDate === 'string' ? body.startDate.trim() : (typeof body.date === 'string' ? body.date.trim() : '');
  const endDate = typeof body.endDate === 'string' && body.endDate.trim() ? body.endDate.trim() : startDate;
  const type = typeof body.type === 'string' ? body.type.trim().toUpperCase() : '';
  const note = typeof body.note === 'string' ? body.note.replace(/\r\n/g, ' ').trim().slice(0, 300) : '';
  const skipOffDays = body.skipOffDays !== undefined ? Boolean(body.skipOffDays) : Boolean(body.skipSundays);

  if (!VALID_LEAVE_TYPES.has(type)) return res.status(400).json({ ok: false, error: 'Please select a valid leave or attendance type.' });
  if (!isRealDateKey(startDate) || !isRealDateKey(endDate)) return res.status(400).json({ ok: false, error: 'Provide valid start and end dates (YYYY-MM-DD).' });

  const range = expandLeaveDateRange(startDate, endDate, skipOffDays);
  if (range.error) return res.status(400).json({ ok: false, error: range.error });

  const { db, outcome } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Authentication required.' };
    const isManager = ['Admin', 'Moderator'].includes(actor.role);
    const targetUserId = isManager ? requestedUserId : (requestedUserId || actor.id);

    if (!targetUserId) return { skipWrite: true, status: 400, error: 'Please select an employee.' };
    if (!isManager && targetUserId !== actor.id) {
      return { skipWrite: true, status: 403, error: 'You can only mark leave for your own account.' };
    }
    if (!isManager && !SELF_SERVICE_LEAVE_TYPES.has(type)) {
      return { skipWrite: true, status: 403, error: 'Only Admin or Moderator can mark Present or Work From Home attendance.' };
    }

    const targetUser = (latest.users || []).find(u => u && u.id === targetUserId);
    if (!targetUser) return { skipWrite: true, status: 404, error: 'Employee account not found.' };

    if (!Array.isArray(latest.leaveRecords)) latest.leaveRecords = [];
    if (!isManager) {
      const blocked = range.days.find(dateKey => {
        const existing = latest.leaveRecords.find(r => r && r.userId === targetUser.id && r.date === dateKey);
        return existing && !SELF_SERVICE_LEAVE_TYPES.has(existing.type);
      });
      if (blocked) {
        return { skipWrite: true, status: 403, error: `Only Admin or Moderator can change attendance marked on ${blocked}.` };
      }
    }

    const now = new Date().toISOString();
    let added = 0;
    let updated = 0;
    for (const dateKey of range.days) {
      const existing = latest.leaveRecords.find(r => r && r.userId === targetUser.id && r.date === dateKey);
      if (existing) {
        existing.type = type;
        existing.note = note;
        existing.userName = targetUser.name;
        existing.markedBy = actor.id;
        existing.markedByName = actor.name;
        existing.updatedAt = now;
        updated += 1;
      } else {
        latest.leaveRecords.push({
          id: `lv_${crypto.randomUUID()}`,
          userId: targetUser.id,
          userName: targetUser.name,
          date: dateKey,
          type,
          note,
          markedBy: actor.id,
          markedByName: actor.name,
          createdAt: now,
          updatedAt: now
        });
        added += 1;
      }
    }
    const label = LEAVE_TYPE_LABELS[type] || type;
    const spanText = range.days.length === 1 ? range.days[0] : `${range.days[0]} to ${range.days[range.days.length - 1]} (${range.days.length} days)`;
    appendActivity(latest, actor, 'Leave Marked', 'Attendance', `${targetUser.name} (${spanText})`, '', label, '', note || `${label} marked`);
    return { actor, targetName: targetUser.name, count: range.days.length, added, updated };
  }, { keys: ['leaveRecords', 'activityLogs'] });

  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
  emitStateSync(db);
  res.status(201).json({
    ok: true,
    count: outcome.count,
    added: outcome.added,
    updated: outcome.updated,
    state: publicState(db, outcome.actor),
    message: `Marked ${LEAVE_TYPE_LABELS[type] || type} for ${outcome.targetName} (${outcome.count} day${outcome.count === 1 ? '' : 's'}).`
  });
}));

app.delete('/api/leaves/:id', requireAuth, asyncRoute(async (req, res) => {
  const leaveId = String(req.params.id || '').trim();
  if (!leaveId) return res.status(400).json({ ok: false, error: 'Leave record ID is required.' });

  const { db, outcome } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Authentication required.' };
    const isManager = ['Admin', 'Moderator'].includes(actor.role);
    const list = Array.isArray(latest.leaveRecords) ? latest.leaveRecords : [];
    const idx = list.findIndex(item => item && item.id === leaveId);
    if (idx === -1) return { skipWrite: true, status: 404, error: 'Leave record not found.' };
    const target = list[idx];
    if (!isManager && target.userId !== actor.id) {
      return { skipWrite: true, status: 403, error: 'You can only remove your own leave entries.' };
    }
    if (!isManager && !SELF_SERVICE_LEAVE_TYPES.has(target.type)) {
      return { skipWrite: true, status: 403, error: 'Only Admin or Moderator can remove attendance entries.' };
    }
    const [removed] = list.splice(idx, 1);
    latest.leaveRecords = list;
    appendActivity(latest, actor, 'Leave Removed', 'Attendance', `${removed.userName} (${removed.date})`, LEAVE_TYPE_LABELS[removed.type] || removed.type, '', '', 'Leave entry removed');
    return { actor, removed };
  }, { keys: ['leaveRecords', 'activityLogs'] });

  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
  emitStateSync(db);
  res.json({
    ok: true,
    state: publicState(db, outcome.actor),
    message: `Removed ${outcome.removed.type} for ${outcome.removed.userName} on ${outcome.removed.date}.`
  });
}));

function computeClosedAttendanceFields(record, punchOutIso) {
  const punchInMs = Date.parse(record.punchIn);
  const punchOutMs = Date.parse(punchOutIso);
  const scheduled = Number.isFinite(Number(record.scheduledHours)) && Number(record.scheduledHours) > 0
    ? Number(record.scheduledHours)
    : (SHIFT_SCHEDULED_HOURS[record.shift] || SHIFT_SCHEDULED_HOURS.General);
  const worked = Math.max(0, (punchOutMs - punchInMs) / 3600000);
  const overtimeStartMs = record.overtimeStartedAt ? Date.parse(record.overtimeStartedAt) : NaN;
  const overtime = Number.isFinite(overtimeStartMs)
    ? Math.max(0, (punchOutMs - overtimeStartMs) / 3600000)
    : Math.max(0, worked - scheduled);
  return {
    punchOut: punchOutIso,
    workedHours: Number(worked.toFixed(2)),
    scheduledHours: scheduled,
    overtimeHours: Number(overtime.toFixed(2))
  };
}

app.post('/api/attendance/force-punch-out-overdue', requireAuth, requireRole('Admin', 'Moderator'), asyncRoute(async (req, res) => {
  const body = req.body || {};
  const rawReason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (rawReason.length > 1000) return res.status(400).json({ ok: false, error: 'Reason must be 1000 characters or fewer.' });
  const reason = rawReason || 'Force punched out overdue shift session from Live Shift Presence.';
  const logoutSessions = body.logoutSessions === true;
  if (logoutSessions && req.auth.user.role !== 'Admin') {
    return res.status(403).json({ ok: false, error: 'Only Admin can force logout active login sessions.' });
  }
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const { db, outcome } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor || !['Admin', 'Moderator'].includes(actor.role)) {
      return { skipWrite: true, status: 403, error: 'Only Admin or Moderator can force punch out active shifts.' };
    }
    if (logoutSessions && actor.role !== 'Admin') {
      return { skipWrite: true, status: 403, error: 'Only Admin can force logout active login sessions.' };
    }
    const overdueRecords = (latest.attendanceLogs || []).filter(entry => {
      if (!entry || entry.punchOut || !entry.userId) return false;
      const punchInMs = Date.parse(entry.punchIn || '');
      if (!Number.isFinite(punchInMs)) return false;
      const scheduled = Number.isFinite(Number(entry.scheduledHours)) && Number(entry.scheduledHours) > 0
        ? Number(entry.scheduledHours)
        : (SHIFT_SCHEDULED_HOURS[entry.shift] || SHIFT_SCHEDULED_HOURS.General);
      return ((nowMs - punchInMs) / 3600000) > scheduled;
    });
    if (!overdueRecords.length) {
      return { skipWrite: true, status: 409, error: 'No over-punched-in members are currently active.' };
    }
    const disconnectUserIds = new Set();
    let skippedSelf = false;
    for (const record of overdueRecords) {
      const previous = { punchIn: record.punchIn, punchOut: null, shift: record.shift };
      const closed = computeClosedAttendanceFields(record, nowIso);
      Object.assign(record, closed);
      let didLogout = false;
      if (logoutSessions) {
        if (record.userId === actor.id) {
          skippedSelf = true;
        } else {
          latest.sessions = latest.sessions.filter(session => session.userId !== record.userId);
          unbindPushUser(latest, record.userId);
          disconnectUserIds.add(record.userId);
          didLogout = true;
        }
      }
      appendActivity(
        latest,
        actor,
        didLogout ? 'Force Punch Out & Logout' : 'Force Punch Out',
        'Attendance',
        `${record.userName} (${record.date})`,
        JSON.stringify(previous),
        JSON.stringify({ punchOut: closed.punchOut, workedHours: closed.workedHours, overtimeHours: closed.overtimeHours, loggedOut: didLogout }),
        '',
        reason
      );
    }
    return { actor, closedCount: overdueRecords.length, disconnectUserIds: [...disconnectUserIds], skippedSelf };
  });
  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
  for (const targetUserId of outcome.disconnectUserIds) {
    disconnectUserSockets(targetUserId, null, {
      emitEvent: 'auth:force-logout',
      payload: { message: 'Your overdue shift was force-closed and you were signed out by an administrator.' }
    });
  }
  emitStateSync(db);
  const parts = [`Force punched out ${outcome.closedCount} over-punched-in member${outcome.closedCount === 1 ? '' : 's'}.`];
  if (outcome.disconnectUserIds.length) parts.push(`Signed out ${outcome.disconnectUserIds.length} active session${outcome.disconnectUserIds.length === 1 ? '' : 's'}.`);
  if (outcome.skippedSelf) parts.push('Your own Admin login session was kept active.');
  res.json({
    ok: true,
    count: outcome.closedCount,
    loggedOutCount: outcome.disconnectUserIds.length,
    skippedSelf: outcome.skippedSelf,
    state: publicState(db, outcome.actor),
    message: parts.join(' ')
  });
}));

app.post('/api/attendance/:id/force-punch-out', requireAuth, requireRole('Admin', 'Moderator'), asyncRoute(async (req, res) => {
  const body = req.body || {};
  const rawReason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (rawReason.length > 1000) return res.status(400).json({ ok: false, error: 'Reason must be 1000 characters or fewer.' });
  const reason = rawReason || 'Force punched out from Live Shift Presence.';
  const logoutSession = body.logoutSession === true;
  if (logoutSession && req.auth.user.role !== 'Admin') {
    return res.status(403).json({ ok: false, error: 'Only Admin can force logout an active login session.' });
  }
  const nowMs = Date.now();
  const punchOutIso = typeof body.punchOut === 'string' && body.punchOut.trim() ? body.punchOut.trim() : new Date(nowMs).toISOString();
  const punchOutMs = Date.parse(punchOutIso);
  if (!Number.isFinite(punchOutMs) || punchOutMs > nowMs + 5 * 60 * 1000) {
    return res.status(400).json({ ok: false, error: 'Provide a valid punch-out time up to the current time.' });
  }
  const { db, outcome } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor || !['Admin', 'Moderator'].includes(actor.role)) {
      return { skipWrite: true, status: 403, error: 'Only Admin or Moderator can force punch out active shifts.' };
    }
    if (logoutSession && actor.role !== 'Admin') {
      return { skipWrite: true, status: 403, error: 'Only Admin can force logout an active login session.' };
    }
    const record = (latest.attendanceLogs || []).find(item => item && item.id === req.params.id);
    if (!record) return { skipWrite: true, status: 404, error: 'Attendance record not found.' };
    if (record.punchOut) return { skipWrite: true, status: 409, error: 'This shift session is already punched out.' };
    if (punchOutMs < Date.parse(record.punchIn)) {
      return { skipWrite: true, status: 400, error: 'Punch-out time cannot be earlier than punch-in.' };
    }
    if (logoutSession && record.userId === actor.id) {
      return { skipWrite: true, status: 400, error: 'You cannot force logout your own active Admin session here. Use Sign Out instead.' };
    }
    const previous = { punchIn: record.punchIn, punchOut: null, shift: record.shift };
    const closed = computeClosedAttendanceFields(record, new Date(punchOutMs).toISOString());
    Object.assign(record, closed);
    if (logoutSession) {
      latest.sessions = latest.sessions.filter(session => session.userId !== record.userId);
      unbindPushUser(latest, record.userId);
    }
    appendActivity(
      latest,
      actor,
      logoutSession ? 'Force Punch Out & Logout' : 'Force Punch Out',
      'Attendance',
      `${record.userName} (${record.date})`,
      JSON.stringify(previous),
      JSON.stringify({ punchOut: closed.punchOut, workedHours: closed.workedHours, overtimeHours: closed.overtimeHours, loggedOut: logoutSession }),
      '',
      reason
    );
    return { actor, recordName: record.userName, disconnectUserId: logoutSession ? record.userId : null };
  });
  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
  if (outcome.disconnectUserId) {
    disconnectUserSockets(outcome.disconnectUserId, null, {
      emitEvent: 'auth:force-logout',
      payload: { message: 'Your shift was force-closed and you were signed out by an administrator.' }
    });
  }
  emitStateSync(db);
  res.json({
    ok: true,
    loggedOut: Boolean(outcome.disconnectUserId),
    state: publicState(db, outcome.actor),
    message: outcome.disconnectUserId
      ? `${outcome.recordName} was force punched out and signed out.`
      : `${outcome.recordName} was force punched out.`
  });
}));

app.get('/api/export.xlsx', requireAuth, requireRole('Admin'), asyncRoute(async (req, res) => {
  const db = readDB();
  const workbook = createXlsxWorkbook(db);
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  res.setHeader('Content-Type', MIME_XLSX);
  res.setHeader('Content-Disposition', `attachment; filename="FiberOps-Workspace-${stamp}.xlsx"`);
  res.setHeader('Content-Length', String(workbook.length));
  res.setHeader('Cache-Control', 'no-store');
  res.send(workbook);
}));

app.get('/api/my/assignment-notifications', requireAuth, asyncRoute(async (req, res) => {
  const { db, written } = await mutateDB(latest => {
    const created = backfillExistingAssignments(latest, req.auth.user.id);
    if (!created.length) return { skipWrite: true };
    return { created };
  }, { keys: ['assignmentNotifications'] });
  if (written) emitStateSync(db);
  res.json({ ok: true, notifications: pendingAssignmentNotifications(db, req.auth.user.id) });
}));

app.post('/api/my/assignment-notifications/ack', requireAuth, asyncRoute(async (req, res) => {
  const ids = req.body && Array.isArray(req.body.ids) ? req.body.ids : [];
  if (ids.length > 500) return res.status(400).json({ ok: false, error: 'Too many notification IDs were submitted.' });
  const { db, outcome, written } = await mutateDB(latest => {
    const pendingBefore = pendingAssignmentNotifications(latest, req.auth.user.id);
    const acknowledgedIds = ids.length ? pendingBefore.filter(item => ids.includes(item.id)).map(item => item.id) : pendingBefore.map(item => item.id);
    const acknowledged = acknowledgeAssignmentNotifications(latest, req.auth.user.id, ids);
    if (!acknowledged) return { skipWrite: true, acknowledged: 0, acknowledgedIds: [] };
    return { acknowledged, acknowledgedIds };
  }, { keys: ['assignmentNotifications'] });
  if (written) {
    emitStateSync(db);
    emitToUserSockets(req.auth.user.id, 'assignment:notifications:acknowledged', outcome.acknowledgedIds, db);
  }
  res.json({ ok: true, acknowledged: outcome.acknowledged, revision: db.revision, notifications: pendingAssignmentNotifications(db, req.auth.user.id) });
}));

app.post('/api/my/notifications/ack', requireAuth, asyncRoute(async (req, res) => {
  const ids = Array.isArray(req.body && req.body.ids) ? req.body.ids.filter(id => typeof id === 'string').slice(0, 500) : [];
  if (!ids.length) return res.status(400).json({ ok: false, error: 'Select at least one smart reminder to acknowledge.' });
  const { db, outcome, written } = await mutateDB(latest => {
    const acknowledged = acknowledgeSmartNotifications(latest, req.auth.user.id, ids, new Date().toISOString(), req.auth.user.name);
    if (!acknowledged) return { skipWrite: true, acknowledged: 0 };
    return { acknowledged };
  }, { keys: ['notifications'] });
  if (written) emitStateSync(db);
  res.json({ ok: true, acknowledged: outcome.acknowledged, state: publicState(db, req.auth.user) });
}));

app.post('/api/my/shift-reminders/snooze', requireAuth, asyncRoute(async (req, res) => {
  const attendanceId = String(req.body && req.body.attendanceId || '').slice(0, 100);
  if (!attendanceId) return res.status(400).json({ ok: false, error: 'An attendance record is required to snooze this shift reminder.' });
  const { db, outcome } = await mutateDB(latest => {
    const openAttendance = (latest.attendanceLogs || []).find(item => item && item.id === attendanceId && item.userId === req.auth.user.id && !item.punchOut);
    if (!openAttendance || openAttendance.overtimeStartedAt) return { skipWrite: true, status: 409, error: 'This shift reminder is no longer active.' };
    const now = new Date();
    const timeZone = process.env.APP_TIME_ZONE || 'Asia/Kolkata';
    const window = require('./shift-reminders').shiftWindow(openAttendance.date, openAttendance.shift || req.auth.user.shift, timeZone);
    if (!window || now < window.end) return { skipWrite: true, status: 409, error: 'The scheduled shift-end reminder is not active yet.' };
    const eventKey = `shift-punch-out:${openAttendance.id}:${window.end.toISOString()}`;
    const until = new Date(now.getTime() + 5 * 60 * 1000).toISOString();
    if (!Array.isArray(latest.shiftReminderSnoozes)) latest.shiftReminderSnoozes = [];
    let marker = latest.shiftReminderSnoozes.find(entry => entry && entry.userId === req.auth.user.id && entry.eventKey === eventKey);
    if (!marker) {
      marker = { userId: req.auth.user.id, attendanceId, eventKey, category: 'punch-out', shift: openAttendance.shift || req.auth.user.shift, shiftDate: openAttendance.date, createdAt: now.toISOString() };
      latest.shiftReminderSnoozes.push(marker);
    }
    marker.snoozeUntil = until;
    marker.updatedAt = now.toISOString();
    const item = (latest.notifications || []).find(entry => entry && entry.type === 'shift-reminder' && entry.userId === req.auth.user.id && entry.eventKey === eventKey && !entry.resolvedAt);
    if (item) {
      item.snoozeUntil = until;
      if (!Array.isArray(item.history)) item.history = [];
      item.history.push({ action: 'snoozed', at: now.toISOString(), actor: req.auth.user.name, note: 'Employee snoozed the Punch Out reminder for five minutes.' });
      if (item.history.length > 50) item.history = item.history.slice(-50);
    }
    return { until };
  }, { keys: ['shiftReminderSnoozes', 'notifications'] });
  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
  emitStateSync(db);
  res.json({ ok: true, snoozed: true, snoozeUntil: outcome.until, state: publicState(db, req.auth.user) });
}));

app.post('/api/my/notifications/read', requireAuth, asyncRoute(async (req, res) => {
  const ids = Array.isArray(req.body && req.body.ids) ? req.body.ids.slice(0, 500) : [];
  const markAll = req.body && req.body.all === true;
  const requested = new Set(ids);
  const { db, outcome, written } = await mutateDB(latest => {
    const now = new Date().toISOString();
    let changed = 0;
    for (const item of latest.notifications || []) {
      if (item.userId === req.auth.user.id && !item.readAt && (markAll || requested.has(item.id))) {
        item.readAt = now;
        changed += 1;
      }
    }
    if (!changed) return { skipWrite: true, changed: 0 };
    return { changed };
  }, { keys: ['notifications'] });
  if (written) emitStateSync(db);
  res.json({ ok: true, changed: outcome.changed, state: publicState(db, req.auth.user) });
}));

// =========================================================================
// INTERNAL CHAT & BOARDROOM (15-DAY AUTO-DISPOSAL, MENTIONS, IMAGES, EMOJIS)
// =========================================================================
app.get('/api/chat/messages', requireAuth, asyncRoute(async (req, res) => {
  await syncDBIfStale();
  const viewer = req.auth.user;
  const now = new Date().toISOString();
  const { db, outcome, written } = await mutateDB(latest => {
    const pruned = pruneExpiredChatMessages(latest);
    const undelivered = computeUndeliveredChannels(latest, viewer);
    if (undelivered.length) {
      if (!latest.chatDelivered || typeof latest.chatDelivered !== 'object') latest.chatDelivered = {};
      if (!latest.chatDelivered[viewer.id] || typeof latest.chatDelivered[viewer.id] !== 'object') {
        latest.chatDelivered[viewer.id] = {};
      }
      for (const chId of undelivered) {
        latest.chatDelivered[viewer.id][chId] = now;
      }
    }
    if (!pruned.changed && !undelivered.length) return { skipWrite: true, undelivered: [], pruned };
    return { pruned, undelivered };
  }, { keys: ['chatMessages', 'chatDelivered'] });
  if (written) {
    if (outcome.pruned && outcome.pruned.changed) emitChatPruned(db);
    if (outcome.undelivered && outcome.undelivered.length) {
      for (const chId of outcome.undelivered) {
        emitChatReceipt(chId, { type: 'delivered', userId: viewer.id, channelId: chId, at: now }, db);
      }
    }
  }
  const visible = (Array.isArray(db.chatMessages) ? db.chatMessages : [])
    .filter(msg => canUserAccessMessage(viewer, msg));
  const reads = db.chatReads && db.chatReads[viewer.id] && typeof db.chatReads[viewer.id] === 'object'
    ? db.chatReads[viewer.id]
    : {};
  const unread = computeUnreadSummary(visible, reads, viewer.id);
  const { peerReads, peerDelivered } = collectPeerReceiptMaps(db, viewer);
  res.json({
    ok: true,
    retentionDays: CHAT_RETENTION_DAYS,
    messages: visible,
    reads,
    peerReads,
    peerDelivered,
    presence: getPresenceSnapshot(),
    ...unread
  });
}));

app.post('/api/chat/messages', requireAuth, rateLimit(45, 60 * 1000), asyncRoute(async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const channelType = body.channelType === 'dm' ? 'dm' : 'boardroom';
  const rawText = typeof body.text === 'string' ? body.text.replace(/\r\n/g, '\n').trim() : '';
  if (rawText.length > MAX_CHAT_TEXT_LENGTH) {
    return res.status(400).json({ ok: false, error: `Message cannot exceed ${MAX_CHAT_TEXT_LENGTH} characters.` });
  }
  const imgCheck = validateChatImageData(body.imageData);
  if (!imgCheck.ok) {
    return res.status(400).json({ ok: false, error: imgCheck.error });
  }
  const imageName = imgCheck.imageData ? validateChatImageName(body.imageName) : '';
  const rawAttachment = body.fileAttachment && typeof body.fileAttachment === 'object' ? body.fileAttachment : null;
  let pendingUpload = null;
  let pendingExternalLink = null;
  const referencedFileId = rawAttachment && typeof rawAttachment.fileId === 'string' ? rawAttachment.fileId.trim() : '';

  if (rawAttachment && !referencedFileId) {
    if (rawAttachment.source === 'external_link' || rawAttachment.externalUrl) {
      const linkCheck = validateExternalDriveUrl(rawAttachment.externalUrl || rawAttachment.url);
      if (!linkCheck.ok) return res.status(400).json({ ok: false, error: linkCheck.error });
      pendingExternalLink = {
        name: sanitizeFileName(rawAttachment.name || `${linkCheck.provider} link`),
        externalUrl: linkCheck.url,
        linkProvider: linkCheck.provider
      };
    } else if (rawAttachment.dataBase64) {
      const upCheck = validateDriveUpload({
        fileName: rawAttachment.name,
        mimeType: rawAttachment.mimeType,
        dataBase64: rawAttachment.dataBase64,
        maxBytes: MAX_CHAT_ATTACHMENT_BYTES
      });
      if (!upCheck.ok) return res.status(400).json({ ok: false, error: upCheck.error });
      pendingUpload = upCheck;
    }
  }

  if (!rawText && !imgCheck.imageData && !referencedFileId && !pendingUpload && !pendingExternalLink) {
    return res.status(400).json({ ok: false, error: 'Type a message or attach a file or image to send.' });
  }
  const requestedRecipientId = channelType === 'dm' ? String(body.recipientId || '').trim() : '';
  const requestedMentionEveryone = channelType === 'boardroom' && body.mentionEveryone === true;
  const declaredMentions = Array.isArray(body.mentionIds) ? body.mentionIds.slice(0, 30).map(String) : [];
  const declaredJobIds = Array.isArray(body.jobMentionIds) ? body.jobMentionIds.slice(0, 20).map(String) : [];
  const declaredTaskRefs = Array.isArray(body.taskMentions) ? body.taskMentions.slice(0, 20) : [];

  let writtenDiskPath = '';
  const { db, outcome, written } = await mutateDB(latest => {
    pruneExpiredChatMessages(latest);
    const sender = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!sender) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };

    let channelId = BOARDROOM_CHANNEL_ID;
    let recipient = null;
    if (channelType === 'dm') {
      if (!requestedRecipientId || requestedRecipientId === sender.id) {
        return { skipWrite: true, status: 400, error: 'Choose another team member to start a direct chat.' };
      }
      recipient = (latest.users || []).find(u => u.id === requestedRecipientId && u.enabled !== false);
      if (!recipient) {
        return { skipWrite: true, status: 404, error: 'Recipient not found or inactive.' };
      }
      channelId = dmChannelId(sender.id, recipient.id);
    }

    if (!Array.isArray(latest.userFiles)) latest.userFiles = [];
    let attachedMeta = null;
    let driveChanged = false;

    if (referencedFileId) {
      const targetFile = latest.userFiles.find(f => f && f.id === referencedFileId);
      if (!targetFile || !canUserAccessDriveFile(sender, targetFile)) {
        return { skipWrite: true, status: 403, error: 'Attached Drive file was not found or you do not have access.' };
      }
      if (channelType === 'boardroom') {
        targetFile.sharedWithBoardroom = true;
        driveChanged = true;
      } else if (recipient) {
        if (!Array.isArray(targetFile.sharedWithUserIds)) targetFile.sharedWithUserIds = [];
        if (targetFile.ownerId !== recipient.id && !targetFile.sharedWithUserIds.includes(recipient.id)) {
          targetFile.sharedWithUserIds.push(recipient.id);
          driveChanged = true;
        }
      }
      attachedMeta = buildChatFileAttachment(targetFile);
    } else if (pendingUpload) {
      const usage = computeUserStorageUsage(latest.userFiles, sender.id);
      if (usage.usedBytes + pendingUpload.size > usage.quotaBytes) {
        return { skipWrite: true, status: 413, error: `Storage quota reached (${formatBytes(usage.usedBytes)} / ${formatBytes(usage.quotaBytes)}). Free up space in My Drive.` };
      }
      const fileId = `drv_${crypto.randomUUID()}`;
      const storedName = `${fileId}${pendingUpload.ext}`;
      const { ownerDir, fullPath } = safeResolveUserFilePath(DRIVE_DIR, sender.id, storedName);
      fs.mkdirSync(ownerDir, { recursive: true });
      fs.writeFileSync(fullPath, pendingUpload.buffer, { mode: 0o600 });
      writtenDiskPath = fullPath;
      const newFile = {
        id: fileId,
        ownerId: sender.id,
        ownerName: sender.name,
        name: pendingUpload.fileName,
        mimeType: pendingUpload.mimeType,
        ext: pendingUpload.ext,
        size: pendingUpload.size,
        storedName,
        source: 'chat_upload',
        sharedWithUserIds: recipient ? [recipient.id] : [],
        sharedWithBoardroom: channelType === 'boardroom',
        createdAt: new Date().toISOString()
      };
      latest.userFiles.unshift(newFile);
      driveChanged = true;
      attachedMeta = buildChatFileAttachment(newFile);
    } else if (pendingExternalLink) {
      const fileId = `drv_${crypto.randomUUID()}`;
      const newFile = {
        id: fileId,
        ownerId: sender.id,
        ownerName: sender.name,
        name: pendingExternalLink.name,
        mimeType: 'text/uri-list',
        ext: '',
        size: 0,
        storedName: '',
        source: 'external_link',
        externalUrl: pendingExternalLink.externalUrl,
        linkProvider: pendingExternalLink.linkProvider,
        sharedWithUserIds: recipient ? [recipient.id] : [],
        sharedWithBoardroom: channelType === 'boardroom',
        createdAt: new Date().toISOString()
      };
      latest.userFiles.unshift(newFile);
      driveChanged = true;
      attachedMeta = buildChatFileAttachment(newFile);
    }

    const now = new Date().toISOString();
    const mentionEveryone = channelType === 'boardroom' && hasEveryoneMention(rawText, requestedMentionEveryone);
    const mentionedUsers = extractChatMentions(rawText, latest.users, declaredMentions, sender.id, {
      allowEveryone: channelType === 'boardroom',
      mentionEveryone
    }).filter(u => channelType === 'boardroom' || (recipient && u.id === recipient.id));
    const jobMentions = extractJobMentions(rawText, latest.jobs, declaredJobIds);
    const taskMentions = extractTaskMentions(rawText, latest.jobs, declaredTaskRefs);

    const message = {
      id: `msg_${crypto.randomUUID()}`,
      channelId,
      channelType,
      senderId: sender.id,
      senderName: sender.name,
      senderInitials: sender.initials || '',
      senderRole: sender.role,
      recipientId: recipient ? recipient.id : '',
      recipientName: recipient ? recipient.name : '',
      text: rawText,
      imageData: imgCheck.imageData,
      imageName,
      ...(attachedMeta ? { fileAttachment: attachedMeta } : {}),
      mentionEveryone: Boolean(mentionEveryone),
      mentions: mentionedUsers.map(u => ({ id: u.id, name: u.name })),
      jobMentions,
      taskMentions,
      createdAt: now,
      expiresAt: expiresAtFor(now)
    };

    if (!Array.isArray(latest.chatMessages)) latest.chatMessages = [];
    latest.chatMessages.push(message);
    if (latest.chatMessages.length > 1000) {
      latest.chatMessages = latest.chatMessages.slice(latest.chatMessages.length - 1000);
    }

    // Mark sender's own read pointer up to this message so it doesn't count as unread for sender
    if (!latest.chatReads || typeof latest.chatReads !== 'object') latest.chatReads = {};
    if (!latest.chatReads[sender.id] || typeof latest.chatReads[sender.id] !== 'object') latest.chatReads[sender.id] = {};
    latest.chatReads[sender.id][channelId] = now;

    // Immediately mark delivered for any connected recipients (live tab/session open)
    const deliveredUserIds = [];
    const seenConnected = new Set();
    for (const entry of socketPresence.values()) {
      if (!entry || !entry.userId || entry.userId === sender.id || seenConnected.has(entry.userId)) continue;
      if (channelType === 'boardroom' || (recipient && entry.userId === recipient.id)) {
        seenConnected.add(entry.userId);
        deliveredUserIds.push(entry.userId);
      }
    }
    if (deliveredUserIds.length) {
      if (!latest.chatDelivered || typeof latest.chatDelivered !== 'object') latest.chatDelivered = {};
      for (const uid of deliveredUserIds) {
        if (!latest.chatDelivered[uid] || typeof latest.chatDelivered[uid] !== 'object') latest.chatDelivered[uid] = {};
        latest.chatDelivered[uid][channelId] = now;
      }
    }

    // Create mention notifications (for BoardRoom @Everyone/@mentions or DM direct alerts)
    const notifyTargets = new Map();
    for (const u of mentionedUsers) notifyTargets.set(u.id, { user: u, isMention: true });
    if (recipient && !notifyTargets.has(recipient.id)) {
      notifyTargets.set(recipient.id, { user: recipient, isMention: false });
    }
    let notificationsCreated = false;
    let shouldPushNow = false;
    if (notifyTargets.size > 0) {
      if (!Array.isArray(latest.notifications)) latest.notifications = [];
      const snippet = rawText
        ? (rawText.length > 120 ? `${rawText.slice(0, 117)}...` : rawText)
        : attachedMeta
          ? `Shared file: ${attachedMeta.name}`
          : `Sent an image${imageName ? `: ${imageName}` : ''}`;
      for (const { user: target, isMention } of notifyTargets.values()) {
        const isPriorityMention = Boolean(isMention && channelType === 'boardroom');
        const severity = isMention ? (mentionEveryone ? 'critical' : 'high') : 'info';
        latest.notifications.unshift({
          id: `ntf_${crypto.randomUUID()}`,
          userId: target.id,
          type: isMention ? 'mention' : 'chat',
          category: mentionEveryone && isMention ? 'everyone-mention' : (isMention ? 'chat-mention' : 'chat-dm'),
          severity,
          ...(isPriorityMention || isMention ? { priority: 'high' } : {}),
          title: channelType === 'boardroom'
            ? (mentionEveryone
              ? `${sender.name} mentioned @Everyone in BoardRoom`
              : `${sender.name} mentioned you in BoardRoom`)
            : `New message from ${sender.name}`,
          message: snippet,
          createdAt: now,
          chatChannelId: channelId,
          chatMessageId: message.id
        });
        notificationsCreated = true;
        if (isMention) shouldPushNow = true;
      }
      if (latest.notifications.length > 1500) {
        latest.notifications = latest.notifications.slice(0, 1500);
      }
    }

    return { message, deliveredUserIds, notificationsCreated, shouldPushNow, driveChanged };
  }, { keys: ['chatMessages', 'chatReads', 'chatDelivered', 'notifications', 'userFiles'] });

  if (outcome.skipWrite && writtenDiskPath) {
    try { fs.unlinkSync(writtenDiskPath); } catch (_) {}
  }

  if (outcome.skipWrite) {
    return res.status(outcome.status || 400).json({ ok: false, error: outcome.error || 'Could not send message.' });
  }
  if (written) {
    emitChatEvent('chat:message', { message: outcome.message, retentionDays: CHAT_RETENTION_DAYS }, outcome.message, db);
    if (Array.isArray(outcome.deliveredUserIds) && outcome.deliveredUserIds.length) {
      for (const uid of outcome.deliveredUserIds) {
        emitChatReceipt(outcome.message.channelId, {
          type: 'delivered',
          userId: uid,
          channelId: outcome.message.channelId,
          at: outcome.message.createdAt
        }, db);
      }
    }
    if (outcome.notificationsCreated) emitNotificationsSync(db);
    if (outcome.shouldPushNow) {
      setImmediate(() => { void runPushDeliveryCycle(); });
    }
  }
  res.json({
    ok: true,
    message: outcome.message,
    deliveredUserIds: outcome.deliveredUserIds || [],
    retentionDays: CHAT_RETENTION_DAYS
  });
}));

app.post('/api/chat/read', requireAuth, asyncRoute(async (req, res) => {
  const channelId = String(req.body && req.body.channelId || '').trim();
  if (!canUserAccessChannel(req.auth.user, channelId)) {
    return res.status(403).json({ ok: false, error: 'You do not have access to this conversation.' });
  }
  const now = new Date().toISOString();
  const { db, written } = await mutateDB(latest => {
    if (!latest.chatReads || typeof latest.chatReads !== 'object') latest.chatReads = {};
    if (!latest.chatReads[req.auth.user.id] || typeof latest.chatReads[req.auth.user.id] !== 'object') {
      latest.chatReads[req.auth.user.id] = {};
    }
    latest.chatReads[req.auth.user.id][channelId] = now;
    if (!latest.chatDelivered || typeof latest.chatDelivered !== 'object') latest.chatDelivered = {};
    if (!latest.chatDelivered[req.auth.user.id] || typeof latest.chatDelivered[req.auth.user.id] !== 'object') {
      latest.chatDelivered[req.auth.user.id] = {};
    }
    const prevDelivMs = Date.parse(latest.chatDelivered[req.auth.user.id][channelId] || '');
    if (!Number.isFinite(prevDelivMs) || Date.parse(now) > prevDelivMs) {
      latest.chatDelivered[req.auth.user.id][channelId] = now;
    }
    return { channelId, readAt: now };
  }, { keys: ['chatReads', 'chatDelivered'] });

  if (written) {
    emitChatReceipt(channelId, {
      type: 'seen',
      userId: req.auth.user.id,
      channelId,
      at: now
    }, db);
  }
  const visible = (Array.isArray(db.chatMessages) ? db.chatMessages : [])
    .filter(msg => canUserAccessMessage(req.auth.user, msg));
  const reads = db.chatReads && db.chatReads[req.auth.user.id] ? db.chatReads[req.auth.user.id] : {};
  res.json({ ok: true, channelId, readAt: now, reads, ...computeUnreadSummary(visible, reads, req.auth.user.id) });
}));

app.delete('/api/chat/messages/:id', requireAuth, asyncRoute(async (req, res) => {
  const messageId = String(req.params.id || '').trim();
  if (!messageId) return res.status(400).json({ ok: false, error: 'Message ID is required.' });
  const { db, outcome, written } = await mutateDB(latest => {
    const list = Array.isArray(latest.chatMessages) ? latest.chatMessages : [];
    const target = list.find(item => item && item.id === messageId);
    if (!target) return { skipWrite: true, status: 404, error: 'Message not found or already disposed.' };
    if (target.senderId !== req.auth.user.id && req.auth.user.role !== 'Admin') {
      return { skipWrite: true, status: 403, error: 'You can only delete your own messages.' };
    }
    latest.chatMessages = list.filter(item => item.id !== messageId);
    return { deleted: target };
  }, { keys: ['chatMessages'] });
  if (outcome.skipWrite) {
    return res.status(outcome.status || 400).json({ ok: false, error: outcome.error });
  }
  if (written) {
    emitChatEvent('chat:message:deleted', { id: outcome.deleted.id, channelId: outcome.deleted.channelId }, outcome.deleted, db);
  }
  res.json({ ok: true, id: outcome.deleted.id, channelId: outcome.deleted.channelId });
}));

// =========================================================================
// PER-PROFILE PERSONAL DRIVE STORAGE & SHARING
// =========================================================================
function buildUsersMap(db) {
  const map = new Map();
  for (const u of Array.isArray(db && db.users) ? db.users : []) {
    if (u && u.id) map.set(u.id, u);
  }
  return map;
}

app.get('/api/drive/files', requireAuth, asyncRoute(async (req, res) => {
  await syncDBIfStale();
  const db = readDB();
  const viewer = req.auth.user;
  const usersById = buildUsersMap(db);
  const all = Array.isArray(db.userFiles) ? db.userFiles : [];
  const mine = all
    .filter(f => f && f.ownerId === viewer.id)
    .sort((a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''))
    .map(f => publicDriveFile(f, usersById))
    .filter(Boolean);
  const sharedWithMe = all
    .filter(f => f && f.ownerId !== viewer.id && (f.sharedWithBoardroom === true || (Array.isArray(f.sharedWithUserIds) && f.sharedWithUserIds.includes(viewer.id))))
    .sort((a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''))
    .map(f => publicDriveFile(f, usersById))
    .filter(Boolean);
  const storageUsage = computeUserStorageUsage(all, viewer.id);
  res.json({
    ok: true,
    files: mine,
    sharedWithMe,
    storage: storageUsage,
    maxFileBytes: MAX_DRIVE_FILE_BYTES,
    maxChatAttachmentBytes: MAX_CHAT_ATTACHMENT_BYTES,
    allowedExtensions: Array.from(ALLOWED_DRIVE_EXTENSIONS)
  });
}));

app.post('/api/drive/files', requireAuth, rateLimit(30, 60 * 1000), asyncRoute(async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const check = validateDriveUpload({
    fileName: body.name || body.fileName,
    mimeType: body.mimeType,
    dataBase64: body.dataBase64
  });
  if (!check.ok) {
    return res.status(400).json({ ok: false, error: check.error });
  }
  const owner = req.auth.user;
  let writtenPath = '';
  const { db, outcome } = await mutateDB(latest => {
    if (!Array.isArray(latest.userFiles)) latest.userFiles = [];
    const usage = computeUserStorageUsage(latest.userFiles, owner.id);
    if (usage.usedBytes + check.size > usage.quotaBytes) {
      return { skipWrite: true, status: 413, error: `Not enough storage space (${formatBytes(usage.usedBytes)} / ${formatBytes(usage.quotaBytes)} used).` };
    }
    const fileId = `drv_${crypto.randomUUID()}`;
    const storedName = `${fileId}${check.ext}`;
    const { ownerDir, fullPath } = safeResolveUserFilePath(DRIVE_DIR, owner.id, storedName);
    fs.mkdirSync(ownerDir, { recursive: true });
    fs.writeFileSync(fullPath, check.buffer, { mode: 0o600 });
    writtenPath = fullPath;
    const record = {
      id: fileId,
      ownerId: owner.id,
      ownerName: owner.name,
      name: check.fileName,
      mimeType: check.mimeType,
      ext: check.ext,
      size: check.size,
      storedName,
      source: 'drive',
      sharedWithUserIds: [],
      sharedWithBoardroom: false,
      createdAt: new Date().toISOString()
    };
    latest.userFiles.unshift(record);
    return { record, usage: computeUserStorageUsage(latest.userFiles, owner.id) };
  }, { keys: ['userFiles'] });

  if (outcome.skipWrite) {
    if (writtenPath) { try { fs.unlinkSync(writtenPath); } catch (_) {} }
    return res.status(outcome.status || 400).json({ ok: false, error: outcome.error });
  }
  res.status(201).json({
    ok: true,
    file: publicDriveFile(outcome.record, buildUsersMap(db)),
    storage: outcome.usage
  });
}));

app.post('/api/drive/files/link', requireAuth, rateLimit(40, 60 * 1000), asyncRoute(async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const linkCheck = validateExternalDriveUrl(body.url || body.externalUrl);
  if (!linkCheck.ok) {
    return res.status(400).json({ ok: false, error: linkCheck.error });
  }
  const cleanName = sanitizeFileName(body.name || `${linkCheck.provider} link`);
  const owner = req.auth.user;
  const { db, outcome } = await mutateDB(latest => {
    if (!Array.isArray(latest.userFiles)) latest.userFiles = [];
    const record = {
      id: `drv_${crypto.randomUUID()}`,
      ownerId: owner.id,
      ownerName: owner.name,
      name: cleanName,
      mimeType: 'text/uri-list',
      ext: '',
      size: 0,
      storedName: '',
      source: 'external_link',
      externalUrl: linkCheck.url,
      linkProvider: linkCheck.provider,
      sharedWithUserIds: [],
      sharedWithBoardroom: false,
      createdAt: new Date().toISOString()
    };
    latest.userFiles.unshift(record);
    return { record, usage: computeUserStorageUsage(latest.userFiles, owner.id) };
  }, { keys: ['userFiles'] });

  res.status(201).json({
    ok: true,
    file: publicDriveFile(outcome.record, buildUsersMap(db)),
    storage: outcome.usage
  });
}));

app.get('/api/drive/files/:id/download', requireAuth, asyncRoute(async (req, res) => {
  await syncDBIfStale();
  const db = readDB();
  const fileId = String(req.params.id || '').trim();
  const file = (Array.isArray(db.userFiles) ? db.userFiles : []).find(f => f && f.id === fileId);
  if (!file) {
    return res.status(404).json({ ok: false, error: 'File not found.' });
  }
  if (!canUserAccessDriveFile(req.auth.user, file)) {
    return res.status(403).json({ ok: false, error: 'You do not have permission to access this file.' });
  }
  if (file.source === 'external_link') {
    const check = validateExternalDriveUrl(file.externalUrl);
    if (!check.ok) return res.status(400).json({ ok: false, error: 'Invalid external link.' });
    return res.json({ ok: true, externalUrl: check.url, name: file.name, linkProvider: file.linkProvider || 'External Link' });
  }
  try {
    const { fullPath } = safeResolveUserFilePath(DRIVE_DIR, file.ownerId, file.storedName);
    if (!fs.existsSync(fullPath)) {
      return res.status(404).json({ ok: false, error: 'Stored file is no longer available on disk.' });
    }
    const safeDownloadName = sanitizeFileName(file.name).replace(/"/g, '');
    res.setHeader('Content-Type', file.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    fs.createReadStream(fullPath).pipe(res);
  } catch (_) {
    return res.status(400).json({ ok: false, error: 'Invalid file reference.' });
  }
}));

app.post('/api/drive/files/:id/share', requireAuth, rateLimit(40, 60 * 1000), asyncRoute(async (req, res) => {
  const fileId = String(req.params.id || '').trim();
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const recipientIds = Array.isArray(body.recipientIds)
    ? Array.from(new Set(body.recipientIds.map(id => String(id || '').trim()).filter(Boolean))).slice(0, 25)
    : [];
  const note = typeof body.note === 'string' ? body.note.replace(/\r\n/g, '\n').trim().slice(0, 1000) : '';
  const sendToChat = body.sendToChat !== false;
  const sender = req.auth.user;

  if (!recipientIds.length) {
    return res.status(400).json({ ok: false, error: 'Choose at least one user to share with.' });
  }

  const { db, outcome, written } = await mutateDB(latest => {
    const file = (Array.isArray(latest.userFiles) ? latest.userFiles : []).find(f => f && f.id === fileId);
    if (!file) return { skipWrite: true, status: 404, error: 'File not found.' };
    if (file.ownerId !== sender.id && sender.role !== 'Admin') {
      return { skipWrite: true, status: 403, error: 'Only the file owner or an Admin can share this file.' };
    }
    if (!Array.isArray(file.sharedWithUserIds)) file.sharedWithUserIds = [];
    const sentMessages = [];
    const now = new Date().toISOString();
    const attachment = buildChatFileAttachment(file);
    let notificationsCreated = false;

    for (const rid of recipientIds) {
      if (rid === sender.id) continue;
      const target = (latest.users || []).find(u => u && u.id === rid && u.enabled !== false);
      if (!target) continue;
      if (file.ownerId !== target.id && !file.sharedWithUserIds.includes(target.id)) {
        file.sharedWithUserIds.push(target.id);
      }
      if (sendToChat && attachment) {
        const channelId = dmChannelId(sender.id, target.id);
        const msg = {
          id: `msg_${crypto.randomUUID()}`,
          channelId,
          channelType: 'dm',
          senderId: sender.id,
          senderName: sender.name,
          senderInitials: sender.initials || '',
          senderRole: sender.role,
          recipientId: target.id,
          recipientName: target.name,
          text: note || `Shared ${file.source === 'external_link' ? (file.linkProvider || 'Drive link') : 'a file'}: ${file.name}`,
          imageData: '',
          imageName: '',
          fileAttachment: attachment,
          mentionEveryone: false,
          mentions: [],
          jobMentions: [],
          taskMentions: [],
          createdAt: now,
          expiresAt: expiresAtFor(now)
        };
        if (!Array.isArray(latest.chatMessages)) latest.chatMessages = [];
        latest.chatMessages.push(msg);
        sentMessages.push(msg);
        if (!latest.chatReads || typeof latest.chatReads !== 'object') latest.chatReads = {};
        if (!latest.chatReads[sender.id]) latest.chatReads[sender.id] = {};
        latest.chatReads[sender.id][channelId] = now;
        if (!Array.isArray(latest.notifications)) latest.notifications = [];
        latest.notifications.unshift({
          id: `ntf_${crypto.randomUUID()}`,
          userId: target.id,
          type: 'chat',
          category: 'chat-dm',
          severity: 'info',
          title: `${sender.name} shared a file with you`,
          message: file.name,
          createdAt: now,
          chatChannelId: channelId,
          chatMessageId: msg.id
        });
        notificationsCreated = true;
      }
    }
    if (Array.isArray(latest.chatMessages) && latest.chatMessages.length > 1000) {
      latest.chatMessages = latest.chatMessages.slice(latest.chatMessages.length - 1000);
    }
    if (Array.isArray(latest.notifications) && latest.notifications.length > 1500) {
      latest.notifications = latest.notifications.slice(0, 1500);
    }
    return { file, sentMessages, notificationsCreated };
  }, { keys: ['userFiles', 'chatMessages', 'chatReads', 'notifications'] });

  if (outcome.skipWrite) {
    return res.status(outcome.status || 400).json({ ok: false, error: outcome.error });
  }
  if (written) {
    for (const msg of outcome.sentMessages || []) {
      emitChatEvent('chat:message', { message: msg, retentionDays: CHAT_RETENTION_DAYS }, msg, db);
    }
    if (outcome.notificationsCreated) emitNotificationsSync(db);
  }
  res.json({
    ok: true,
    file: publicDriveFile(outcome.file, buildUsersMap(db)),
    sentCount: (outcome.sentMessages || []).length
  });
}));

app.post('/api/drive/files/:id/unshare', requireAuth, asyncRoute(async (req, res) => {
  const fileId = String(req.params.id || '').trim();
  const userId = String(req.body && req.body.userId || '').trim();
  if (!userId) return res.status(400).json({ ok: false, error: 'User ID is required.' });
  const { db, outcome } = await mutateDB(latest => {
    const file = (Array.isArray(latest.userFiles) ? latest.userFiles : []).find(f => f && f.id === fileId);
    if (!file) return { skipWrite: true, status: 404, error: 'File not found.' };
    if (file.ownerId !== req.auth.user.id && req.auth.user.role !== 'Admin') {
      return { skipWrite: true, status: 403, error: 'Only the file owner or an Admin can revoke access.' };
    }
    file.sharedWithUserIds = (Array.isArray(file.sharedWithUserIds) ? file.sharedWithUserIds : []).filter(id => id !== userId);
    return { file };
  }, { keys: ['userFiles'] });
  if (outcome.skipWrite) {
    return res.status(outcome.status || 400).json({ ok: false, error: outcome.error });
  }
  res.json({ ok: true, file: publicDriveFile(outcome.file, buildUsersMap(db)) });
}));

app.delete('/api/drive/files/:id', requireAuth, asyncRoute(async (req, res) => {
  const fileId = String(req.params.id || '').trim();
  const { outcome } = await mutateDB(latest => {
    const list = Array.isArray(latest.userFiles) ? latest.userFiles : [];
    const target = list.find(f => f && f.id === fileId);
    if (!target) return { skipWrite: true, status: 404, error: 'File not found.' };
    if (target.ownerId !== req.auth.user.id && req.auth.user.role !== 'Admin') {
      return { skipWrite: true, status: 403, error: 'Only the file owner or an Admin can delete this file.' };
    }
    latest.userFiles = list.filter(f => f && f.id !== fileId);
    return { deleted: target, usage: computeUserStorageUsage(latest.userFiles, target.ownerId) };
  }, { keys: ['userFiles'] });
  if (outcome.skipWrite) {
    return res.status(outcome.status || 400).json({ ok: false, error: outcome.error });
  }
  if (outcome.deleted && outcome.deleted.source !== 'external_link' && outcome.deleted.storedName) {
    try {
      const { fullPath } = safeResolveUserFilePath(DRIVE_DIR, outcome.deleted.ownerId, outcome.deleted.storedName);
      if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
    } catch (_) {}
  }
  res.json({ ok: true, id: fileId, storage: outcome.usage });
}));

app.get('/api/help/posts', requireAuth, asyncRoute(async (_req, res) => {
  await syncDBIfStale();
  const db = readDB();
  const posts = (Array.isArray(db.helpPosts) ? db.helpPosts : [])
    .map(normalizeHelpPost)
    .filter(Boolean)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  res.json({ ok: true, categories: HELP_CATEGORIES, posts });
}));

app.post('/api/help/posts', requireAuth, rateLimit(25, 60 * 1000), asyncRoute(async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const title = typeof body.title === 'string' ? body.title.replace(/[\r\n]+/g, ' ').trim() : '';
  const details = typeof body.body === 'string' ? body.body.replace(/\r\n/g, '\n').trim() : '';
  if (title.length < 4 || title.length > MAX_HELP_TITLE_LENGTH) {
    return res.status(400).json({ ok: false, error: `Question title must be between 4 and ${MAX_HELP_TITLE_LENGTH} characters.` });
  }
  if (details.length < 6 || details.length > MAX_HELP_BODY_LENGTH) {
    return res.status(400).json({ ok: false, error: `Description must be between 6 and ${MAX_HELP_BODY_LENGTH} characters.` });
  }
  const imgCheck = validateHelpImageData(body.imageData);
  if (!imgCheck.ok) {
    return res.status(400).json({ ok: false, error: imgCheck.error });
  }
  const imageName = imgCheck.imageData ? validateHelpImageName(body.imageName) : '';
  const category = normalizeHelpCategory(body.category);

  const { db, outcome, written } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
    const now = new Date().toISOString();
    const post = normalizeHelpPost({
      id: `help_${crypto.randomUUID()}`,
      title,
      body: details,
      category,
      status: 'open',
      acceptedReplyId: '',
      authorId: actor.id,
      authorName: actor.name,
      authorInitials: actor.initials || '',
      authorRole: actor.role || 'User',
      imageData: imgCheck.imageData,
      imageName,
      upvoterIds: [actor.id],
      replies: [],
      createdAt: now,
      updatedAt: now
    });
    if (!Array.isArray(latest.helpPosts)) latest.helpPosts = [];
    latest.helpPosts.unshift(post);
    if (latest.helpPosts.length > MAX_HELP_POSTS) {
      latest.helpPosts = latest.helpPosts.slice(0, MAX_HELP_POSTS);
    }
    return { post };
  }, { keys: ['helpPosts'] });

  if (outcome.skipWrite) {
    return res.status(outcome.status || 400).json({ ok: false, error: outcome.error || 'Could not post question.' });
  }
  if (written) emitHelpEvent('help:post:created', { post: outcome.post }, db);
  res.status(201).json({ ok: true, post: outcome.post });
}));

app.post('/api/help/posts/:id/replies', requireAuth, rateLimit(40, 60 * 1000), asyncRoute(async (req, res) => {
  const postId = String(req.params.id || '').trim();
  if (!postId) return res.status(400).json({ ok: false, error: 'Help post ID is required.' });
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const replyText = typeof body.body === 'string' ? body.body.replace(/\r\n/g, '\n').trim() : '';
  const imgCheck = validateHelpImageData(body.imageData);
  if (!imgCheck.ok) {
    return res.status(400).json({ ok: false, error: imgCheck.error });
  }
  const imageName = imgCheck.imageData ? validateHelpImageName(body.imageName) : '';
  if (!replyText && !imgCheck.imageData) {
    return res.status(400).json({ ok: false, error: 'Type a reply or attach a screenshot.' });
  }
  if (replyText.length > MAX_HELP_REPLY_LENGTH) {
    return res.status(400).json({ ok: false, error: `Reply cannot exceed ${MAX_HELP_REPLY_LENGTH} characters.` });
  }

  const { db, outcome, written } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
    const list = Array.isArray(latest.helpPosts) ? latest.helpPosts : [];
    const idx = list.findIndex(item => item && item.id === postId);
    if (idx === -1) return { skipWrite: true, status: 404, error: 'Help question not found.' };
    const target = normalizeHelpPost(list[idx]);
    if (target.replies.length >= MAX_HELP_REPLIES_PER_POST) {
      return { skipWrite: true, status: 400, error: 'This thread has reached the maximum reply limit.' };
    }
    const now = new Date().toISOString();
    const reply = {
      id: `hrep_${crypto.randomUUID()}`,
      authorId: actor.id,
      authorName: actor.name,
      authorInitials: actor.initials || '',
      authorRole: actor.role || 'User',
      body: replyText,
      imageData: imgCheck.imageData,
      imageName,
      createdAt: now
    };
    target.replies.push(reply);
    target.updatedAt = now;
    list[idx] = target;
    latest.helpPosts = list;

    let notificationsCreated = false;
    if (target.authorId && target.authorId !== actor.id) {
      if (!Array.isArray(latest.notifications)) latest.notifications = [];
      const snippet = replyText ? (replyText.length > 110 ? `${replyText.slice(0, 107)}...` : replyText) : 'Shared a screenshot reply';
      latest.notifications.unshift({
        id: `ntf_${crypto.randomUUID()}`,
        userId: target.authorId,
        type: 'help',
        category: 'help-reply',
        severity: 'info',
        title: `${actor.name} replied to your Help post`,
        message: `${target.title}: ${snippet}`,
        helpPostId: target.id,
        createdAt: now
      });
      if (latest.notifications.length > 1500) latest.notifications = latest.notifications.slice(0, 1500);
      notificationsCreated = true;
    }
    return { post: target, reply, notificationsCreated };
  }, { keys: ['helpPosts', 'notifications'] });

  if (outcome.skipWrite) {
    return res.status(outcome.status || 400).json({ ok: false, error: outcome.error });
  }
  if (written) {
    emitHelpEvent('help:post:updated', { post: outcome.post }, db);
    if (outcome.notificationsCreated) emitNotificationsSync(db);
  }
  res.status(201).json({ ok: true, post: outcome.post, reply: outcome.reply });
}));

app.post('/api/help/posts/:id/upvote', requireAuth, asyncRoute(async (req, res) => {
  const postId = String(req.params.id || '').trim();
  if (!postId) return res.status(400).json({ ok: false, error: 'Help post ID is required.' });
  const { db, outcome, written } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
    const list = Array.isArray(latest.helpPosts) ? latest.helpPosts : [];
    const idx = list.findIndex(item => item && item.id === postId);
    if (idx === -1) return { skipWrite: true, status: 404, error: 'Help question not found.' };
    const target = normalizeHelpPost(list[idx]);
    const upvoted = togglePostUpvote(target, actor.id);
    list[idx] = target;
    latest.helpPosts = list;
    return { post: target, upvoted };
  }, { keys: ['helpPosts'] });

  if (outcome.skipWrite) {
    return res.status(outcome.status || 400).json({ ok: false, error: outcome.error });
  }
  if (written) emitHelpEvent('help:post:updated', { post: outcome.post }, db);
  res.json({ ok: true, post: outcome.post, upvoted: outcome.upvoted });
}));

app.patch('/api/help/posts/:id/solve', requireAuth, asyncRoute(async (req, res) => {
  const postId = String(req.params.id || '').trim();
  if (!postId) return res.status(400).json({ ok: false, error: 'Help post ID is required.' });
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const nextStatus = body.status === 'open' ? 'open' : 'solved';
  const requestedReplyId = typeof body.acceptedReplyId === 'string' ? body.acceptedReplyId.trim() : '';

  const { db, outcome, written } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
    const list = Array.isArray(latest.helpPosts) ? latest.helpPosts : [];
    const idx = list.findIndex(item => item && item.id === postId);
    if (idx === -1) return { skipWrite: true, status: 404, error: 'Help question not found.' };
    const target = normalizeHelpPost(list[idx]);
    if (!canModerateHelpPost(actor, target)) {
      return { skipWrite: true, status: 403, error: 'Only the post author, Moderators, or Admins can mark an issue as Solved.' };
    }
    const now = new Date().toISOString();
    target.status = nextStatus;
    if (nextStatus === 'solved') {
      target.acceptedReplyId = requestedReplyId && target.replies.some(r => r.id === requestedReplyId) ? requestedReplyId : '';
      target.solvedById = actor.id;
      target.solvedByName = actor.name;
      target.solvedAt = now;
    } else {
      target.acceptedReplyId = '';
      target.solvedById = '';
      target.solvedByName = '';
      target.solvedAt = '';
    }
    target.updatedAt = now;
    list[idx] = target;
    latest.helpPosts = list;
    return { post: target };
  }, { keys: ['helpPosts'] });

  if (outcome.skipWrite) {
    return res.status(outcome.status || 400).json({ ok: false, error: outcome.error });
  }
  if (written) emitHelpEvent('help:post:updated', { post: outcome.post }, db);
  res.json({ ok: true, post: outcome.post });
}));

app.delete('/api/help/posts/:id', requireAuth, asyncRoute(async (req, res) => {
  const postId = String(req.params.id || '').trim();
  if (!postId) return res.status(400).json({ ok: false, error: 'Help post ID is required.' });
  const { db, outcome, written } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
    const list = Array.isArray(latest.helpPosts) ? latest.helpPosts : [];
    const target = list.find(item => item && item.id === postId);
    if (!target) return { skipWrite: true, status: 404, error: 'Help question not found.' };
    if (!canModerateHelpPost(actor, target)) {
      return { skipWrite: true, status: 403, error: 'Only the post author, Moderators, or Admins can delete this post.' };
    }
    latest.helpPosts = list.filter(item => item && item.id !== postId);
    return { id: postId };
  }, { keys: ['helpPosts'] });

  if (outcome.skipWrite) {
    return res.status(outcome.status || 400).json({ ok: false, error: outcome.error });
  }
  if (written) emitHelpEvent('help:post:deleted', { id: outcome.id }, db);
  res.json({ ok: true, id: outcome.id });
}));

app.delete('/api/help/posts/:id/replies/:replyId', requireAuth, asyncRoute(async (req, res) => {
  const postId = String(req.params.id || '').trim();
  const replyId = String(req.params.replyId || '').trim();
  if (!postId || !replyId) return res.status(400).json({ ok: false, error: 'Post ID and Reply ID are required.' });
  const { db, outcome, written } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
    const list = Array.isArray(latest.helpPosts) ? latest.helpPosts : [];
    const idx = list.findIndex(item => item && item.id === postId);
    if (idx === -1) return { skipWrite: true, status: 404, error: 'Help question not found.' };
    const target = normalizeHelpPost(list[idx]);
    const reply = target.replies.find(r => r && r.id === replyId);
    if (!reply) return { skipWrite: true, status: 404, error: 'Reply not found.' };
    if (!canDeleteHelpReply(actor, target, reply)) {
      return { skipWrite: true, status: 403, error: 'You cannot delete this reply.' };
    }
    target.replies = target.replies.filter(r => r.id !== replyId);
    if (target.acceptedReplyId === replyId) target.acceptedReplyId = '';
    target.updatedAt = new Date().toISOString();
    list[idx] = target;
    latest.helpPosts = list;
    return { post: target };
  }, { keys: ['helpPosts'] });

  if (outcome.skipWrite) {
    return res.status(outcome.status || 400).json({ ok: false, error: outcome.error });
  }
  if (written) emitHelpEvent('help:post:updated', { post: outcome.post }, db);
  res.json({ ok: true, post: outcome.post });
}));

// =========================================================================
// MULTI-PROJECT WORKSPACE & ADMIN TEMPLATE ROUTES
// =========================================================================
app.get('/api/projects/login-options', rateLimit(60, 60 * 1000), (_req, res) => {
  const db = readDB();
  res.json({ ok: true, projects: loginProjectOptions(db) });
});

app.post('/api/projects/switch', requireAuth, asyncRoute(async (req, res) => {
  const targetId = cleanSingleLine(req.body && req.body.projectId, 100);
  if (!targetId) return res.status(400).json({ ok: false, error: 'Project ID is required.' });
  const { db, outcome } = await mutateDB(latest => {
    ensureProjectsState(latest);
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
    if (actor.role !== 'Admin') {
      return { skipWrite: true, status: 403, error: 'Only Administrators can switch projects inside a session. Sign out to choose another assigned project.' };
    }
    const target = latest.projects.find(p => p && p.id === targetId);
    if (!target) return { skipWrite: true, status: 404, error: 'Project not found.' };
    const session = latest.sessions.find(s => s && s.tokenHash === req.auth.session.tokenHash);
    if (session) session.activeProjectId = target.id;
    return { actor, projectId: target.id, project: target };
  }, { keys: ['sessions'] });
  if (outcome.skipWrite) return res.status(outcome.status || 400).json({ ok: false, error: outcome.error });
  res.json({ ok: true, activeProjectId: outcome.projectId, state: publicState(db, outcome.actor, outcome.projectId) });
}));

app.post('/api/admin/projects', requireAuth, asyncRoute(async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const name = cleanSingleLine(body.name, 100);
  const code = cleanSingleLine(body.code || '', 16).toUpperCase();
  const description = cleanSingleLine(body.description || '', 300);
  const rawCloneFromId = cleanSingleLine(body.cloneFromProjectId || '', 100);
  const rawTemplateMode = cleanSingleLine(body.templateMode || '', 20).toLowerCase();
  const useBlankTemplate = rawTemplateMode === 'blank' || rawCloneFromId === '__blank__';
  const cloneFromId = useBlankTemplate ? '' : rawCloneFromId;
  if (name.length < 2) return res.status(400).json({ ok: false, error: 'Project name must be at least 2 characters.' });

  const { db, outcome } = await mutateDB(latest => {
    ensureProjectsState(latest);
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
    if (actor.role !== 'Admin') return { skipWrite: true, status: 403, error: 'Only Administrators can create projects.' };
    if (latest.projects.some(p => p.name.toLowerCase() === name.toLowerCase())) {
      return { skipWrite: true, status: 409, error: `A project named "${name}" already exists.` };
    }
    const sourceProj = !useBlankTemplate && cloneFromId ? latest.projects.find(p => p.id === cloneFromId) : null;
    if (!useBlankTemplate && cloneFromId && !sourceProj) {
      return { skipWrite: true, status: 400, error: 'Selected source project was not found.' };
    }
    const now = new Date().toISOString();
    const project = {
      id: slugifyProjectId(name),
      name,
      code: code || name.replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase() || 'PRJ',
      description,
      status: 'active',
      isDefault: false,
      memberUserIds: Array.isArray(body.memberUserIds) ? [...new Set(body.memberUserIds.map(v => cleanSingleLine(v, 100)).filter(Boolean))] : [],
      taskCategories: useBlankTemplate
        ? []
        : (sourceProj ? JSON.parse(JSON.stringify(sourceProj.taskCategories)) : JSON.parse(JSON.stringify(DEFAULT_TASK_CATEGORIES))),
      jobFields: useBlankTemplate
        ? createBlankJobFields()
        : (sourceProj ? JSON.parse(JSON.stringify(sourceProj.jobFields)) : JSON.parse(JSON.stringify(DEFAULT_JOB_FIELDS))),
      createdAt: now,
      updatedAt: now
    };
    latest.projects.push(project);
    const originNote = useBlankTemplate ? ' (blank template)' : (sourceProj ? ` (cloned from ${sourceProj.name})` : '');
    appendAdminAudit(latest, actor, 'Project Created', project.name, `Code: ${project.code}${originNote}`);
    return { actor, project };
  }, { keys: ['projects', 'adminAuditLogs'] });
  if (outcome.skipWrite) return res.status(outcome.status || 400).json({ ok: false, error: outcome.error });
  emitStateSync(db);
  const pid = sessionProjectIdFor(db, req.auth.session.tokenHash, outcome.actor);
  res.status(201).json({ ok: true, project: publicProjectSummary(outcome.project, 0, true), state: publicState(db, outcome.actor, pid) });
}));

app.patch('/api/admin/projects/:id', requireAuth, asyncRoute(async (req, res) => {
  const projectId = cleanSingleLine(req.params.id, 100);
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const { db, outcome } = await mutateDB(latest => {
    ensureProjectsState(latest);
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
    if (actor.role !== 'Admin') return { skipWrite: true, status: 403, error: 'Only Administrators can update projects.' };
    const project = latest.projects.find(p => p && p.id === projectId);
    if (!project) return { skipWrite: true, status: 404, error: 'Project not found.' };

    if (body.name !== undefined) {
      const nextName = cleanSingleLine(body.name, 100);
      if (nextName.length < 2) return { skipWrite: true, status: 400, error: 'Project name must be at least 2 characters.' };
      if (latest.projects.some(p => p.id !== project.id && p.name.toLowerCase() === nextName.toLowerCase())) {
        return { skipWrite: true, status: 409, error: `A project named "${nextName}" already exists.` };
      }
      project.name = nextName;
    }
    if (body.code !== undefined) project.code = cleanSingleLine(body.code, 16).toUpperCase() || project.code;
    if (body.description !== undefined) project.description = cleanSingleLine(body.description, 300);
    if (body.status !== undefined) {
      if (project.isDefault && body.status === 'archived') {
        return { skipWrite: true, status: 400, error: 'The default Ziply Permit Project cannot be archived.' };
      }
      project.status = body.status === 'archived' ? 'archived' : 'active';
    }
    if (Array.isArray(body.memberUserIds)) {
      const validIds = new Set(latest.users.map(u => u.id));
      project.memberUserIds = [...new Set(body.memberUserIds.map(v => cleanSingleLine(v, 100)).filter(id => validIds.has(id)))];
    }
    if (Array.isArray(body.taskCategories)) {
      project.taskCategories = normalizeTaskCategories(body.taskCategories);
    }
    if (Array.isArray(body.jobFields)) {
      project.jobFields = normalizeJobFields(body.jobFields);
    }
    project.updatedAt = new Date().toISOString();
    appendAdminAudit(latest, actor, 'Project Updated', project.name, 'Updated project configuration, template, fields, or members.');
    return { actor, project };
  }, { keys: ['projects', 'adminAuditLogs'] });
  if (outcome.skipWrite) return res.status(outcome.status || 400).json({ ok: false, error: outcome.error });
  emitStateSync(db);
  const pid = sessionProjectIdFor(db, req.auth.session.tokenHash, outcome.actor);
  const jobCount = Array.isArray(db.jobs) ? db.jobs.filter(j => j && (j.projectId || DEFAULT_PROJECT_ID) === outcome.project.id).length : 0;
  res.json({ ok: true, project: publicProjectSummary(outcome.project, jobCount, true), state: publicState(db, outcome.actor, pid) });
}));

app.post('/api/admin/projects/:id/sync-tasks', requireAuth, asyncRoute(async (req, res) => {
  const projectId = cleanSingleLine(req.params.id, 100);
  const { db, outcome } = await mutateDB(latest => {
    ensureProjectsState(latest);
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
    if (actor.role !== 'Admin') return { skipWrite: true, status: 403, error: 'Only Administrators can sync project templates.' };
    const project = latest.projects.find(p => p && p.id === projectId);
    if (!project) return { skipWrite: true, status: 404, error: 'Project not found.' };
    const result = syncTemplateTasksToOpenJobs(latest, project);
    appendAdminAudit(latest, actor, 'Project Template Synced', project.name, `Added ${result.addedCount} tasks across ${result.updatedJobs} open jobs.`);
    return { actor, project, result };
  }, { keys: ['jobs', 'adminAuditLogs'] });
  if (outcome.skipWrite) return res.status(outcome.status || 400).json({ ok: false, error: outcome.error });
  emitStateSync(db);
  const pid = sessionProjectIdFor(db, req.auth.session.tokenHash, outcome.actor);
  res.json({ ok: true, ...outcome.result, state: publicState(db, outcome.actor, pid) });
}));

app.delete('/api/admin/projects/:id', requireAuth, asyncRoute(async (req, res) => {
  const projectId = cleanSingleLine(req.params.id, 100);
  const { db, outcome } = await mutateDB(latest => {
    ensureProjectsState(latest);
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
    if (actor.role !== 'Admin') return { skipWrite: true, status: 403, error: 'Only Administrators can delete projects.' };
    const project = latest.projects.find(p => p && p.id === projectId);
    if (!project) return { skipWrite: true, status: 404, error: 'Project not found.' };
    if (project.isDefault || project.id === DEFAULT_PROJECT_ID) {
      return { skipWrite: true, status: 400, error: 'The default Ziply Permit Project cannot be deleted.' };
    }
    const jobCount = latest.jobs.filter(j => j && j.projectId === project.id).length;
    if (jobCount > 0) {
      return { skipWrite: true, status: 400, error: `Cannot delete ${project.name} while it contains ${jobCount} job(s). Archive it instead.` };
    }
    latest.projects = latest.projects.filter(p => p.id !== project.id);
    for (const session of latest.sessions) {
      if (session.activeProjectId === project.id) session.activeProjectId = DEFAULT_PROJECT_ID;
    }
    appendAdminAudit(latest, actor, 'Project Deleted', project.name, `Removed empty project ${project.code}.`);
    return { actor };
  }, { keys: ['projects', 'sessions', 'adminAuditLogs'] });
  if (outcome.skipWrite) return res.status(outcome.status || 400).json({ ok: false, error: outcome.error });
  emitStateSync(db);
  const pid = sessionProjectIdFor(db, req.auth.session.tokenHash, outcome.actor);
  res.json({ ok: true, state: publicState(db, outcome.actor, pid) });
}));

// =========================================================================
// TEAM ENGAGEMENT (TEAM PULSE) ROUTES
// =========================================================================
app.get('/api/engagement/summary', requireAuth, asyncRoute(async (req, res) => {
  await syncDBIfStale();
  const db = readDB();
  const pid = sessionProjectIdFor(db, req.auth.session.tokenHash, req.auth.user);
  res.json({ ok: true, engagement: buildEngagementSummary(db, req.auth.user, new Date(), pid) });
}));

app.post('/api/engagement/kudos', requireAuth, rateLimit(20, 60 * 1000), asyncRoute(async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const toUserId = cleanSingleLine(body.toUserId, 100);
  const tag = cleanSingleLine(body.tag, 60);
  const note = cleanSingleLine(body.note, 240);
  if (!toUserId) return res.status(400).json({ ok: false, error: 'Choose a teammate to recognize.' });
  if (!KUDOS_TAGS.includes(tag)) return res.status(400).json({ ok: false, error: 'Choose a valid recognition tag.' });

  const { db, outcome, written } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
    if (toUserId === actor.id) return { skipWrite: true, status: 400, error: 'Pick a teammate—you cannot send kudos to yourself.' };
    const recipient = (Array.isArray(latest.users) ? latest.users : []).find(u => u && u.id === toUserId && u.enabled !== false);
    if (!recipient) return { skipWrite: true, status: 404, error: 'Teammate account not found or inactive.' };

    const eng = normalizeTeamEngagement(latest.teamEngagement);
    const now = new Date().toISOString();
    const item = {
      id: `kudos_${crypto.randomUUID()}`,
      fromUserId: actor.id,
      fromName: actor.name,
      toUserId: recipient.id,
      toName: recipient.name,
      tag,
      note,
      createdAt: now
    };
    eng.kudos.unshift(item);
    eng.kudos = eng.kudos.slice(0, MAX_KUDOS);
    latest.teamEngagement = eng;
    awardCompanionXp(latest, recipient.id, 10);
    return { item, actor };
  }, { keys: ['teamEngagement', 'userPreferences'] });

  if (outcome.skipWrite) return res.status(outcome.status || 400).json({ ok: false, error: outcome.error });
  if (written) emitEngagementEvent(db);
  res.status(201).json({ ok: true, item: outcome.item, engagement: buildEngagementSummary(db, outcome.actor, new Date(), sessionProjectIdFor(db, req.auth.session.tokenHash, outcome.actor)) });
}));

app.post('/api/engagement/checkin', requireAuth, rateLimit(30, 60 * 1000), asyncRoute(async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const status = cleanSingleLine(body.status, 30).toLowerCase();
  const note = cleanSingleLine(body.note, 160);
  if (!WORKLOAD_STATUSES.includes(status)) {
    return res.status(400).json({ ok: false, error: 'Status must be Clear, Steady, or Swamped.' });
  }

  const { db, outcome, written } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
    const eng = normalizeTeamEngagement(latest.teamEngagement);
    const today = dateKeyInZone(new Date());
    const now = new Date().toISOString();
    const entry = {
      id: `chk_${actor.id}_${today}`,
      userId: actor.id,
      userName: actor.name,
      date: today,
      status,
      note,
      updatedAt: now
    };
    const rest = eng.checkins.filter(item => !(item.userId === actor.id && item.date === today));
    eng.checkins = [entry, ...rest].slice(0, MAX_CHECKINS);
    latest.teamEngagement = eng;
    return { entry, actor };
  }, { keys: ['teamEngagement'] });

  if (outcome.skipWrite) return res.status(outcome.status || 400).json({ ok: false, error: outcome.error });
  if (written) emitEngagementEvent(db);
  res.json({ ok: true, checkin: outcome.entry, engagement: buildEngagementSummary(db, outcome.actor, new Date(), sessionProjectIdFor(db, req.auth.session.tokenHash, outcome.actor)) });
}));

app.post('/api/engagement/handoff', requireAuth, rateLimit(30, 60 * 1000), asyncRoute(async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const note = cleanText(body.note, 400);
  if (note.length < 3) return res.status(400).json({ ok: false, error: 'Write a brief handoff note (at least 3 characters).' });

  const { db, outcome, written } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
    const eng = normalizeTeamEngagement(latest.teamEngagement);
    const now = new Date();
    const item = {
      id: `hof_${crypto.randomUUID()}`,
      userId: actor.id,
      userName: actor.name,
      shift: actor.shift || 'General',
      date: dateKeyInZone(now),
      note,
      createdAt: now.toISOString()
    };
    eng.handoffs.unshift(item);
    eng.handoffs = eng.handoffs.slice(0, MAX_HANDOFFS);
    latest.teamEngagement = eng;
    awardCompanionXp(latest, actor.id, 5);
    return { item, actor };
  }, { keys: ['teamEngagement', 'userPreferences'] });

  if (outcome.skipWrite) return res.status(outcome.status || 400).json({ ok: false, error: outcome.error });
  if (written) emitEngagementEvent(db);
  res.status(201).json({ ok: true, item: outcome.item, engagement: buildEngagementSummary(db, outcome.actor, new Date(), sessionProjectIdFor(db, req.auth.session.tokenHash, outcome.actor)) });
}));

app.delete('/api/engagement/handoff/:id', requireAuth, asyncRoute(async (req, res) => {
  const targetId = cleanSingleLine(req.params.id, 100);
  if (!targetId) return res.status(400).json({ ok: false, error: 'Handoff note ID is required.' });
  const { db, outcome, written } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
    const eng = normalizeTeamEngagement(latest.teamEngagement);
    const target = eng.handoffs.find(item => item.id === targetId);
    if (!target) return { skipWrite: true, status: 404, error: 'Handoff note not found.' };
    if (!canManageEngagementItem(actor, target.userId)) {
      return { skipWrite: true, status: 403, error: 'You can only delete your own handoff notes.' };
    }
    eng.handoffs = eng.handoffs.filter(item => item.id !== targetId);
    latest.teamEngagement = eng;
    return { actor };
  }, { keys: ['teamEngagement'] });

  if (outcome.skipWrite) return res.status(outcome.status || 400).json({ ok: false, error: outcome.error });
  if (written) emitEngagementEvent(db);
  res.json({ ok: true, engagement: buildEngagementSummary(db, outcome.actor, new Date(), sessionProjectIdFor(db, req.auth.session.tokenHash, outcome.actor)) });
}));

app.post('/api/engagement/polls', requireAuth, rateLimit(15, 60 * 1000), asyncRoute(async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const question = cleanSingleLine(body.question, 200);
  const rawOptions = Array.isArray(body.options) ? body.options : [];
  const options = [...new Set(rawOptions.map(v => cleanSingleLine(v, 120)).filter(Boolean))].slice(0, 6);
  if (question.length < 4) return res.status(400).json({ ok: false, error: 'Poll question must be at least 4 characters.' });
  if (options.length < 2) return res.status(400).json({ ok: false, error: 'Add at least 2 distinct poll options.' });

  const { db, outcome, written } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
    const eng = normalizeTeamEngagement(latest.teamEngagement);
    const poll = {
      id: `poll_${crypto.randomUUID()}`,
      question,
      options: options.map((label, idx) => ({ id: `opt_${idx + 1}_${crypto.randomBytes(2).toString('hex')}`, label, voterIds: [] })),
      createdBy: actor.id,
      createdByName: actor.name,
      closed: false,
      createdAt: new Date().toISOString()
    };
    eng.polls.unshift(poll);
    eng.polls = eng.polls.slice(0, MAX_POLLS);
    latest.teamEngagement = eng;
    return { poll, actor };
  }, { keys: ['teamEngagement'] });

  if (outcome.skipWrite) return res.status(outcome.status || 400).json({ ok: false, error: outcome.error });
  if (written) emitEngagementEvent(db);
  res.status(201).json({ ok: true, poll: outcome.poll, engagement: buildEngagementSummary(db, outcome.actor, new Date(), sessionProjectIdFor(db, req.auth.session.tokenHash, outcome.actor)) });
}));

app.post('/api/engagement/polls/:id/vote', requireAuth, rateLimit(40, 60 * 1000), asyncRoute(async (req, res) => {
  const pollId = cleanSingleLine(req.params.id, 100);
  const optionId = cleanSingleLine(req.body && req.body.optionId, 80);
  if (!pollId || !optionId) return res.status(400).json({ ok: false, error: 'Poll and option are required.' });

  const { db, outcome, written } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
    const eng = normalizeTeamEngagement(latest.teamEngagement);
    const poll = eng.polls.find(item => item.id === pollId);
    if (!poll) return { skipWrite: true, status: 404, error: 'Poll not found.' };
    if (poll.closed) return { skipWrite: true, status: 400, error: 'This poll is closed.' };
    const targetOption = poll.options.find(opt => opt.id === optionId);
    if (!targetOption) return { skipWrite: true, status: 404, error: 'Poll option not found.' };
    for (const opt of poll.options) {
      opt.voterIds = opt.voterIds.filter(uid => uid !== actor.id);
    }
    targetOption.voterIds.push(actor.id);
    latest.teamEngagement = eng;
    return { poll, actor };
  }, { keys: ['teamEngagement'] });

  if (outcome.skipWrite) return res.status(outcome.status || 400).json({ ok: false, error: outcome.error });
  if (written) emitEngagementEvent(db);
  res.json({ ok: true, poll: outcome.poll, engagement: buildEngagementSummary(db, outcome.actor, new Date(), sessionProjectIdFor(db, req.auth.session.tokenHash, outcome.actor)) });
}));

app.delete('/api/engagement/polls/:id', requireAuth, asyncRoute(async (req, res) => {
  const pollId = cleanSingleLine(req.params.id, 100);
  if (!pollId) return res.status(400).json({ ok: false, error: 'Poll ID is required.' });
  const { db, outcome, written } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
    const eng = normalizeTeamEngagement(latest.teamEngagement);
    const poll = eng.polls.find(item => item.id === pollId);
    if (!poll) return { skipWrite: true, status: 404, error: 'Poll not found.' };
    if (!canManageEngagementItem(actor, poll.createdBy)) {
      return { skipWrite: true, status: 403, error: 'You cannot delete this poll.' };
    }
    eng.polls = eng.polls.filter(item => item.id !== pollId);
    latest.teamEngagement = eng;
    return { actor };
  }, { keys: ['teamEngagement'] });

  if (outcome.skipWrite) return res.status(outcome.status || 400).json({ ok: false, error: outcome.error });
  if (written) emitEngagementEvent(db);
  res.json({ ok: true, engagement: buildEngagementSummary(db, outcome.actor, new Date(), sessionProjectIdFor(db, req.auth.session.tokenHash, outcome.actor)) });
}));

app.post('/api/engagement/ideas', requireAuth, rateLimit(20, 60 * 1000), asyncRoute(async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const title = cleanSingleLine(body.title, 160);
  const details = cleanText(body.details, 600);
  if (title.length < 4) return res.status(400).json({ ok: false, error: 'Idea title must be at least 4 characters.' });

  const { db, outcome, written } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
    const eng = normalizeTeamEngagement(latest.teamEngagement);
    const now = new Date().toISOString();
    const idea = {
      id: `idea_${crypto.randomUUID()}`,
      title,
      details,
      status: 'new',
      authorId: actor.id,
      authorName: actor.name,
      upvoterIds: [actor.id],
      createdAt: now,
      updatedAt: now
    };
    eng.ideas.unshift(idea);
    eng.ideas = eng.ideas.slice(0, MAX_IDEAS);
    latest.teamEngagement = eng;
    awardCompanionXp(latest, actor.id, 8);
    return { idea, actor };
  }, { keys: ['teamEngagement', 'userPreferences'] });

  if (outcome.skipWrite) return res.status(outcome.status || 400).json({ ok: false, error: outcome.error });
  if (written) emitEngagementEvent(db);
  res.status(201).json({ ok: true, idea: outcome.idea, engagement: buildEngagementSummary(db, outcome.actor, new Date(), sessionProjectIdFor(db, req.auth.session.tokenHash, outcome.actor)) });
}));

app.post('/api/engagement/ideas/:id/upvote', requireAuth, asyncRoute(async (req, res) => {
  const ideaId = cleanSingleLine(req.params.id, 100);
  if (!ideaId) return res.status(400).json({ ok: false, error: 'Idea ID is required.' });
  const { db, outcome, written } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
    const eng = normalizeTeamEngagement(latest.teamEngagement);
    const idea = eng.ideas.find(item => item.id === ideaId);
    if (!idea) return { skipWrite: true, status: 404, error: 'Idea not found.' };
    const exists = idea.upvoterIds.includes(actor.id);
    idea.upvoterIds = exists ? idea.upvoterIds.filter(uid => uid !== actor.id) : [...idea.upvoterIds, actor.id];
    idea.updatedAt = new Date().toISOString();
    latest.teamEngagement = eng;
    return { idea, actor };
  }, { keys: ['teamEngagement'] });

  if (outcome.skipWrite) return res.status(outcome.status || 400).json({ ok: false, error: outcome.error });
  if (written) emitEngagementEvent(db);
  res.json({ ok: true, idea: outcome.idea, engagement: buildEngagementSummary(db, outcome.actor, new Date(), sessionProjectIdFor(db, req.auth.session.tokenHash, outcome.actor)) });
}));

app.patch('/api/engagement/ideas/:id/status', requireAuth, asyncRoute(async (req, res) => {
  const ideaId = cleanSingleLine(req.params.id, 100);
  const status = cleanSingleLine(req.body && req.body.status, 30).toLowerCase();
  if (!ideaId || !IDEA_STATUSES.includes(status)) {
    return res.status(400).json({ ok: false, error: 'Invalid idea status.' });
  }
  const { db, outcome, written } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
    if (actor.role !== 'Admin' && actor.role !== 'Moderator') {
      return { skipWrite: true, status: 403, error: 'Only Admins and Moderators can update idea status.' };
    }
    const eng = normalizeTeamEngagement(latest.teamEngagement);
    const idea = eng.ideas.find(item => item.id === ideaId);
    if (!idea) return { skipWrite: true, status: 404, error: 'Idea not found.' };
    const wasShipped = idea.status === 'shipped';
    idea.status = status;
    idea.updatedAt = new Date().toISOString();
    latest.teamEngagement = eng;
    if (!wasShipped && status === 'shipped' && idea.authorId) {
      awardCompanionXp(latest, idea.authorId, 25);
    }
    return { idea, actor };
  }, { keys: ['teamEngagement', 'userPreferences'] });

  if (outcome.skipWrite) return res.status(outcome.status || 400).json({ ok: false, error: outcome.error });
  if (written) emitEngagementEvent(db);
  res.json({ ok: true, idea: outcome.idea, engagement: buildEngagementSummary(db, outcome.actor, new Date(), sessionProjectIdFor(db, req.auth.session.tokenHash, outcome.actor)) });
}));

app.delete('/api/engagement/ideas/:id', requireAuth, asyncRoute(async (req, res) => {
  const ideaId = cleanSingleLine(req.params.id, 100);
  if (!ideaId) return res.status(400).json({ ok: false, error: 'Idea ID is required.' });
  const { db, outcome, written } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
    const eng = normalizeTeamEngagement(latest.teamEngagement);
    const idea = eng.ideas.find(item => item.id === ideaId);
    if (!idea) return { skipWrite: true, status: 404, error: 'Idea not found.' };
    if (!canManageEngagementItem(actor, idea.authorId)) {
      return { skipWrite: true, status: 403, error: 'You cannot delete this idea.' };
    }
    eng.ideas = eng.ideas.filter(item => item.id !== ideaId);
    latest.teamEngagement = eng;
    return { actor };
  }, { keys: ['teamEngagement'] });

  if (outcome.skipWrite) return res.status(outcome.status || 400).json({ ok: false, error: outcome.error });
  if (written) emitEngagementEvent(db);
  res.json({ ok: true, engagement: buildEngagementSummary(db, outcome.actor, new Date(), sessionProjectIdFor(db, req.auth.session.tokenHash, outcome.actor)) });
}));

function computeStateSectionHash(value) {
  try {
    return crypto.createHash('sha1').update(JSON.stringify(value)).digest('hex').slice(0, 12);
  } catch (_) {
    return String(Date.now());
  }
}

app.get('/api/state/sync', requireAuth, asyncRoute(async (req, res) => {
  await syncDBIfStale();
  const db = readDB();
  const actor = activeSessionUser(db, req.auth.session.tokenHash);
  if (!actor) return res.status(401).json({ ok: false, error: 'Your session has expired. Please sign in again.' });
  const sinceRevision = Number(req.query.sinceRevision);
  if (Number.isFinite(sinceRevision) && sinceRevision === Number(db.revision)) {
    return res.json({ ok: true, unchanged: true, revision: db.revision });
  }
  const full = publicState(db, actor);
  let clientHashes = {};
  if (typeof req.query.hashes === 'string' && req.query.hashes.trim()) {
    try {
      const parsed = JSON.parse(req.query.hashes);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) clientHashes = parsed;
    } catch (_) {}
  }
  const sectionKeys = [
    'users',
    'viewPreferences',
    'jobs',
    'activityLogs',
    'attendanceLogs',
    'leaveRecords',
    'forecastPlans',
    'personalTasks',
    'guidelines',
    'notifications'
  ];
  if (actor.role === 'Admin') sectionKeys.push('adminAuditLogs');
  const sectionHashes = {};
  const changedSections = {};
  const changedKeys = [];
  for (const key of sectionKeys) {
    const val = full[key] !== undefined ? full[key] : [];
    const h = computeStateSectionHash(val);
    sectionHashes[key] = h;
    if (clientHashes[key] !== h) {
      changedSections[key] = val;
      changedKeys.push(key);
    }
  }
  res.json({
    ok: true,
    unchanged: false,
    revision: full.revision,
    sectionHashes,
    changedKeys,
    sections: changedSections,
    meta: {
      maintenanceMode: full.maintenanceMode,
      maintenanceUpdatedAt: full.maintenanceUpdatedAt,
      maintenanceUpdatedBy: full.maintenanceUpdatedBy,
      appTimeZone: full.appTimeZone
    }
  });
}));

app.get('/api/state', requireAuth, asyncRoute(async (req, res) => {
  await syncDBIfStale();
  const db = readDB();
  const actor = activeSessionUser(db, req.auth.session.tokenHash);
  if (!actor) return res.status(401).json({ ok: false, error: 'Your session has expired. Please sign in again.' });
  const activeProjectId = sessionProjectIdFor(db, req.auth.session.tokenHash, actor);
  res.json({ ok: true, state: publicState(db, actor, activeProjectId) });
}));

app.post('/api/state', requireAuth, asyncRoute(async (req, res) => {
  try {
    await runSerializedDB(async () => {
      await syncDBIfStale();
      const db = readDB();
      ensureProjectsState(db);
      const actor = activeSessionUser(db, req.auth.session.tokenHash);
      if (!actor) return res.status(401).json({ ok: false, error: 'Your session has expired. Please sign in again.' });
      req.auth.db = db;
      req.auth.user = actor;
      const activeProjectId = sessionProjectIdFor(db, req.auth.session.tokenHash, actor);
      const { state, baseRevision } = req.body || {};
      if (Number(baseRevision) !== Number(db.revision)) return res.status(409).json({ ok: false, error: 'Another user has updated the workspace. Latest data has been loaded.', state: publicState(db, req.auth.user, activeProjectId) });
    let effectiveState = state;
    // Ordinary employees see only their own attendance. Merge the other employees'
    // records from the authoritative server state so routine task updates do not
    // look like mass deletion attempts, and reject forged cross-user attendance.
    const attendanceMerge = mergeAttendanceForEmployee(db.attendanceLogs, state && state.attendanceLogs, req.auth.user);
    if (attendanceMerge.error) return res.status(403).json({ ok: false, error: attendanceMerge.error, state: publicState(db, req.auth.user, activeProjectId) });
    // Project isolation: merge jobs belonging to other projects from the authoritative
    // server state and strictly reject forged cross-project job submissions.
    const submittedJobs = Array.isArray(state && state.jobs) ? state.jobs : [];
    const foreignJobIds = new Set(db.jobs.filter(j => (j.projectId || DEFAULT_PROJECT_ID) !== activeProjectId).map(j => j.id));
    if (submittedJobs.some(j => j && (foreignJobIds.has(j.id) || (j.projectId && j.projectId !== activeProjectId)))) {
      return res.status(403).json({ ok: false, error: 'You cannot view or modify jobs outside your active project.', state: publicState(db, req.auth.user, activeProjectId) });
    }
    const scopedSubmittedJobs = submittedJobs.map(j => ({ ...j, projectId: activeProjectId }));
    const otherProjectJobs = db.jobs.filter(j => (j.projectId || DEFAULT_PROJECT_ID) !== activeProjectId);
    effectiveState = {
      ...state,
      jobs: [...otherProjectJobs, ...scopedSubmittedJobs],
      attendanceLogs: attendanceMerge.logs,
      forecastPlans: Array.isArray(state && state.forecastPlans) ? state.forecastPlans : (db.forecastPlans || []),
      personalTasks: Array.isArray(state && state.personalTasks) ? state.personalTasks : (db.personalTasks || []).filter(item => item.createdBy === req.auth.user.id)
    };
    const otherPersonalTasks = (db.personalTasks || []).filter(item => item.createdBy !== req.auth.user.id);
    effectiveState.personalTasks = [...otherPersonalTasks, ...effectiveState.personalTasks];
    const validationError = validateIncomingState(db, effectiveState, req.auth.user);
    if (validationError) return res.status(403).json({ ok: false, error: validationError, state: publicState(db, req.auth.user, activeProjectId) });
    const newAssignmentNotifications = createAssignmentNotifications(db.jobs, effectiveState.jobs, req.auth.user);
    if (!Array.isArray(db.notifications)) db.notifications = [];
    const persistentNotifications = [];
    const makeNotification = (userId, type, title, message, job, task) => persistentNotifications.push({
      id: `ntf-${crypto.randomUUID()}`, userId, type, title, message, jobId: job.id, taskId: task.id,
      projectNumber: job.projectNumber, taskName: task.name, createdAt: new Date().toISOString(), readAt: null
    });
    for (const item of newAssignmentNotifications) {
      const job = effectiveState.jobs.find(entry => entry.id === item.jobId);
      const task = job && job.tasks.find(entry => entry.id === item.taskId);
      if (job && task) makeNotification(item.userId, 'assignment', 'Task assigned to you', `${item.assignedByName} assigned ${task.name} to you in ${job.projectNumber}.`, job, task);
    }
    const previousTaskMap = new Map(db.jobs.flatMap(job => (job.tasks || []).map(task => [`${job.id}:${task.id}`, task])));
    for (const job of effectiveState.jobs) for (const task of job.tasks || []) {
      const previous = previousTaskMap.get(`${job.id}:${task.id}`);
      if (!previous || String(previous.note || '') === String(task.note || '') || !String(task.note || '').trim()) continue;
      const note = String(task.note);
      for (const target of db.users) {
        if (target.id === req.auth.user.id || target.enabled === false) continue;
        const mentionNames = [target.name, target.employeeId].filter(Boolean);
        const lowerNote = note.toLocaleLowerCase();
        const isMentioned = mentionNames.some(name => {
          const needle = `@${String(name).toLocaleLowerCase()}`;
          let index = lowerNote.indexOf(needle);
          while (index >= 0) {
            const next = lowerNote[index + needle.length] || '';
            if (!next || /[\s,.;:!?)}\]]/.test(next)) return true;
            index = lowerNote.indexOf(needle, index + needle.length);
          }
          return false;
        });
        if (isMentioned) makeNotification(target.id, 'mention', 'You were mentioned in a task note', `${req.auth.user.name} mentioned you in ${task.name} (${job.projectNumber}).`, job, task);
      }
    }
    // If ownership moves away from an employee, remove the old pending popup so
    // their personal queue does not contain a task they no longer own.
    const nextTaskAssignments = new Map();
    const revokedAssignmentNotifications = [];
    for (const job of effectiveState.jobs) for (const task of job.tasks || []) nextTaskAssignments.set(`${job.id}:${task.id}`, task);
    for (const previousJob of db.jobs) for (const previousTask of previousJob.tasks || []) {
      const oldAssignee = previousTask.assignedTo || '';
      const nextTask = nextTaskAssignments.get(`${previousJob.id}:${previousTask.id}`);
      const newAssignee = nextTask?.assignedTo || '';
      const noLongerNeedsAssignmentAlert = oldAssignee && (oldAssignee !== newAssignee || nextTask?.status === 'Completed');
      if (noLongerNeedsAssignmentAlert) {
        for (const notification of db.assignmentNotifications || []) {
          if (notification.userId === oldAssignee && notification.jobId === previousJob.id && notification.taskId === previousTask.id && !notification.acknowledgedAt) {
            notification.acknowledgedAt = new Date().toISOString();
            revokedAssignmentNotifications.push({ userId: oldAssignee, id: notification.id });
          }
        }
      }
    }
    const automaticClaims = [];
    for (const previousJob of db.jobs) {
      const nextJob = effectiveState.jobs.find(item => item.id === previousJob.id);
      if (!nextJob) continue;
      for (const previousTask of previousJob.tasks) {
        const nextTask = nextJob.tasks.find(item => item.id === previousTask.id);
        if (nextTask && !(previousTask.assignedTo || '') && nextTask.assignedTo === req.auth.user.id && previousTask.status !== nextTask.status) {
          automaticClaims.push({ projectNumber: nextJob.projectNumber, taskName: nextTask.name });
        }
      }
    }
    db.jobs = clone(effectiveState.jobs);
    db.personalTasks = clone(effectiveState.personalTasks || db.personalTasks || []);
    db.assignmentNotifications = [...newAssignmentNotifications, ...(Array.isArray(db.assignmentNotifications) ? db.assignmentNotifications : [])];
    db.notifications = [...persistentNotifications, ...db.notifications].slice(0, 50000);
    if (db.assignmentNotifications.length > 20000) {
      db.assignmentNotifications = db.assignmentNotifications.filter(item => !item.acknowledgedAt).concat(db.assignmentNotifications.filter(item => item.acknowledgedAt).slice(0, 5000));
    }
    // Activity history is server-owned and append-only. Merge only new entries;
    // never replace the authoritative history with a potentially stale browser copy.
    db.activityLogs = clone(mergeNewEntries(db.activityLogs, effectiveState.activityLogs));
    for (const claim of automaticClaims) {
      appendActivity(db, req.auth.user, 'Task Auto-Assigned', claim.projectNumber, claim.taskName,
        'Unassigned', req.auth.user.name, '', 'Automatically assigned to the first user who updated its status.');
    }
    db.attendanceLogs = clone(effectiveState.attendanceLogs);
    const previousForecastPlans = db.forecastPlans || [];
    db.forecastPlans = clone(effectiveState.forecastPlans || previousForecastPlans);
    for (const plan of db.forecastPlans) {
      const previousPlan = previousForecastPlans.find(item => item.month === plan.month);
      if (!previousPlan || !same(previousPlan, plan)) {
        plan.updatedAt = new Date().toISOString();
        plan.updatedBy = req.auth.user.name;
      }
    }
    db.revision += 1;
    await writeDB(db);
    const next = publicState(db, req.auth.user, activeProjectId);
    emitStateSync(db);
    emitAssignmentNotifications(newAssignmentNotifications);
    for (const revoked of revokedAssignmentNotifications) {
      emitToUserSockets(revoked.userId, 'assignment:notifications:acknowledged', [revoked.id], db);
    }
    res.json({ ok: true, state: next });
    });
  } catch (error) {
    console.error('State update error:', error);
    const conflict = error.code === 'REVISION_CONFLICT';
    res.status(conflict ? 409 : 503).json({
      ok: false,
      error: conflict ? error.message : 'Unable to save changes because storage is temporarily unavailable.',
      ...(conflict ? (() => { const latest = readDB(); return { state: publicState(latest, req.auth.user, sessionProjectIdFor(latest, req.auth.session.tokenHash, req.auth.user)) }; })() : {})
    });
  }
}));

io.use((socket, next) => {
  if (!storage) return next(new Error('storage_unavailable'));
  try {
    const req = socket.request;
    const auth = getSession(req);
    if (!auth || auth.user.mustChangePassword) return next(new Error('unauthorized'));
    if (isMaintenanceMode(auth.db) && auth.user.role !== 'Admin') return next(new Error('maintenance_mode'));
    socket.data.user = publicUser(auth.user);
    socket.data.sessionTokenHash = auth.session.tokenHash;
    next();
  } catch (error) {
    next(new Error('unauthorized'));
  }
});

io.on('connection', socket => {
  socket.use((packet, next) => {
    try {
      const active = getActiveSocketUser(socket, readDB());
      if (!active) return next(new Error('unauthorized'));
      next();
    } catch (_) { socket.disconnect(true); next(new Error('unauthorized')); }
  });

  const initialUserId = socket.data && socket.data.user && socket.data.user.id;
  if (initialUserId) {
    const initialVisible = !(socket.handshake && socket.handshake.auth && socket.handshake.auth.tabVisible === false);
    socketPresence.set(socket.id, { userId: initialUserId, visible: initialVisible });
    syncPresenceForUser(initialUserId);
    emitChatPresenceSnapshot(socket);
  }

  socket.on('chat:presence:visibility', payload => {
    const entry = socketPresence.get(socket.id);
    if (!entry) return;
    const nextVisible = Boolean(payload && payload.visible);
    if (entry.visible === nextVisible) return;
    entry.visible = nextVisible;
    syncPresenceForUser(entry.userId);
  });

  socket.on('chat:typing', payload => {
    try {
      const active = getActiveSocketUser(socket, readDB());
      if (!active || !payload || typeof payload !== 'object') return;
      const channelId = String(payload.channelId || '').trim();
      if (!channelId || !canUserAccessChannel(active, channelId)) return;
      setUserTyping(socket, active, channelId, Boolean(payload.typing));
    } catch (_) { /* ignore malformed typing event */ }
  });

  socket.on('chat:delivered', payload => {
    void (async () => {
      try {
        const active = getActiveSocketUser(socket, readDB());
        if (!active || !payload || typeof payload !== 'object') return;
        const channelId = String(payload.channelId || '').trim();
        if (!channelId || !canUserAccessChannel(active, channelId)) return;
        const now = new Date().toISOString();
        const { db, written } = await mutateDB(latest => {
          if (!latest.chatDelivered || typeof latest.chatDelivered !== 'object') latest.chatDelivered = {};
          if (!latest.chatDelivered[active.id] || typeof latest.chatDelivered[active.id] !== 'object') {
            latest.chatDelivered[active.id] = {};
          }
          const prevMs = Date.parse(latest.chatDelivered[active.id][channelId] || '');
          const nextMs = Date.parse(now);
          if (Number.isFinite(prevMs) && prevMs >= nextMs) return { skipWrite: true };
          latest.chatDelivered[active.id][channelId] = now;
          return { channelId, at: now };
        }, { keys: ['chatDelivered'] });
        if (written) {
          emitChatReceipt(channelId, { type: 'delivered', userId: active.id, channelId, at: now }, db);
        }
      } catch (_) { /* non-fatal delivery ack */ }
    })();
  });

  socket.on('disconnect', () => {
    const entry = socketPresence.get(socket.id);
    socketPresence.delete(socket.id);
    clearSocketTyping(socket.id);
    if (entry && entry.userId) syncPresenceForUser(entry.userId);
  });

  (async () => {
    try {
      let db = readDB();
      const activeUser = getActiveSocketUser(socket, db);
      if (!activeUser) return;
      socket.emit('chat:typing:snapshot', getTypingSnapshotForUser(activeUser));
      const knownRevision = Number(socket.handshake.auth && socket.handshake.auth.knownRevision);
      if (!Number.isFinite(knownRevision) || knownRevision < Number(db.revision || 0)) {
        const pid = sessionProjectIdFor(db, socket.data.sessionTokenHash, activeUser);
        socket.emit('state:sync', publicState(db, activeUser, pid));
      }
      const now = new Date().toISOString();
      const { db: latestDb, outcome: delivOutcome, written: delivWritten } = await mutateDB(latest => {
        const created = backfillExistingAssignments(latest, socket.data.user.id);
        const undelivered = computeUndeliveredChannels(latest, activeUser);
        if (undelivered.length) {
          if (!latest.chatDelivered || typeof latest.chatDelivered !== 'object') latest.chatDelivered = {};
          if (!latest.chatDelivered[activeUser.id] || typeof latest.chatDelivered[activeUser.id] !== 'object') {
            latest.chatDelivered[activeUser.id] = {};
          }
          for (const chId of undelivered) latest.chatDelivered[activeUser.id][chId] = now;
        }
        if (!created.length && !undelivered.length) return { skipWrite: true, undelivered: [] };
        return { created, undelivered };
      }, { keys: ['assignmentNotifications', 'chatDelivered'] });
      if (delivWritten) {
        if (delivOutcome.created && delivOutcome.created.length) emitStateSync(latestDb);
        if (delivOutcome.undelivered && delivOutcome.undelivered.length) {
          for (const chId of delivOutcome.undelivered) {
            emitChatReceipt(chId, { type: 'delivered', userId: activeUser.id, channelId: chId, at: now }, latestDb);
          }
        }
      }
      socket.emit('assignment:notifications', pendingAssignmentNotifications(latestDb, socket.data.user.id));
    } catch (error) {
      console.error('Assignment notification delivery error:', error.message);
      socket.disconnect(true);
    }
  })();
});

app.use('/vendor/three', express.static(path.join(__dirname, 'node_modules/three/build'), {
  etag: true,
  maxAge: '7d'
}), (_req, res) => {
  res.status(404).type('text/plain').send('Three.js asset not found');
});

app.use(express.static(path.join(__dirname, 'public'), {
  etag: true,
  maxAge: process.env.NODE_ENV === 'production' ? '1d' : 0,
  setHeaders(res, filePath) {
    const requestUrl = String(res.req && (res.req.originalUrl || res.req.url) || '');
    const hasVersion = /(?:\?|&)v=[A-Za-z0-9._-]+(?:&|$)/.test(requestUrl);
    const alwaysRevalidate = ['index.html', 'sw.js', 'site.webmanifest'].includes(path.basename(filePath));
    if (alwaysRevalidate) {
      res.setHeader('Cache-Control', 'no-cache');
    } else if (hasVersion) {
      // App modules include an explicit release query string, so immutable
      // caching is safe and prevents repeat downloads on every visit.
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
      res.setHeader('Cache-Control', 'public, max-age=604800');
    } else {
      res.setHeader('Cache-Control', 'public, max-age=3600');
    }
    if (filePath.endsWith('sw.js')) res.setHeader('Service-Worker-Allowed', '/');
  }
}));
app.get('*', (req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.join(__dirname, 'public', 'index.html'), { cacheControl: false });
});
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  console.error('Request failed:', error.message);
  const conflict = error.code === 'REVISION_CONFLICT';
  const tooLarge = error.type === 'entity.too.large';
  const invalidJson = error.type === 'entity.parse.failed';
  const status = conflict ? 409 : tooLarge ? 413 : invalidJson ? 400 : 503;
  const message = conflict ? error.message : tooLarge ? 'Request or backup exceeds the 25 MB upload limit. Export a smaller backup or contact the administrator.' : invalidJson ? 'The uploaded JSON is malformed.' : 'Storage is temporarily unavailable. Please retry.';
  return res.status(status).json({
    ok: false,
    error: message,
    ...(conflict && storage ? { state: publicState(readDB(), req.auth && req.auth.user) } : {})
  });
});

let smartNotificationCycleRunning = false;
async function runSmartNotificationCycle() {
  if (smartNotificationCycleRunning || !storage) return;
  smartNotificationCycleRunning = true;
  try {
    const { db, outcome, written } = await mutateDB(latest => {
      const now = new Date();
      const timeZone = process.env.APP_TIME_ZONE || 'Asia/Kolkata';
      const result = processSmartNotifications(latest, { now, timeZone });
      const shiftResult = processShiftPushReminders(latest, { now, timeZone });
      if (!result.changed && !shiftResult.changed) return { skipWrite: true, result, shiftResult };
      return { result, shiftResult };
    }, { keys: ['notifications', 'shiftReminderSnoozes'] });
    if (written) {
      emitNotificationsSync(db);
      console.log(`Notifications: ${outcome.result.created + outcome.shiftResult.created} created, ${outcome.result.updated} escalated/updated.`);
    }
  } catch (error) {
    if (error && error.code !== 'REVISION_CONFLICT') {
      console.error('Smart notification cycle failed:', error.message);
    }
  } finally {
    smartNotificationCycleRunning = false;
  }
}


let pushDeliveryCycleRunning = false;
async function runPushDeliveryCycle() {
  if (pushDeliveryCycleRunning || !storage || !getVapidConfig()) return;
  pushDeliveryCycleRunning = true;
  try {
    const sourceDb = readDB();
    const now = Date.now();
    const client = getWebPushClient();
    if (!client) return;
    const candidates = (sourceDb.notifications || []).filter(item => item
      && ['assignment', 'mention', 'smart-reminder', 'shift-reminder'].includes(item.type)
      && !item.readAt && !item.acknowledgedAt && !item.resolvedAt
      && Number.isFinite(Date.parse(item.createdAt)) && now - Date.parse(item.createdAt) <= 48 * 60 * 60 * 1000
      && !item.pushSuppressedAt
      && (!item.snoozeUntil || !Number.isFinite(Date.parse(item.snoozeUntil)) || Date.parse(item.snoozeUntil) <= now)
      && (item.type !== 'shift-reminder' || isShiftReminderStillRelevant(item, sourceDb, now))).slice(0, 100);
    const outcomes = [];
    const expiredSubscriptionIds = new Set();
    for (const notification of candidates) {
      const delivery = notification.pushDelivery || { deliveredTo: [], attempts: {} };
      const deliveredTo = new Set(Array.isArray(delivery.deliveredTo) ? delivery.deliveredTo : []);
      const subscriptions = activePushSubscriptionsForNotification(sourceDb, notification.userId, notification.createdAt, now);
      for (const subscription of subscriptions) {
        if (deliveredTo.has(subscription.id)) continue;
        const attempt = delivery.attempts && delivery.attempts[subscription.id] || {};
        const count = Number(attempt.count || 0);
        const lastAt = Date.parse(attempt.lastAt || '');
        if (count >= 3 || (Number.isFinite(lastAt) && now - lastAt < 60000)) continue;
        try {
          await client.sendNotification(
            { endpoint: subscription.endpoint, keys: subscription.keys },
            JSON.stringify(buildPushPayload(notification)),
            { TTL: 3600, urgency: (notification.severity === 'critical' || notification.priority === 'high') ? 'high' : 'normal', timeout: 10000 }
          );
          outcomes.push({ notificationId: notification.id, subscriptionId: subscription.id, success: true, count: count + 1, at: new Date().toISOString() });
        } catch (error) {
          const statusCode = Number(error && error.statusCode || 0);
          if (statusCode === 404 || statusCode === 410) expiredSubscriptionIds.add(subscription.id);
          outcomes.push({ notificationId: notification.id, subscriptionId: subscription.id, success: false, count: count + 1, at: new Date().toISOString(), statusCode });
        }
      }
    }
    if (outcomes.length || expiredSubscriptionIds.size) {
      await mutateDB(latest => {
        if (expiredSubscriptionIds.size) latest.pushSubscriptions = (latest.pushSubscriptions || []).filter(item => !expiredSubscriptionIds.has(item.id));
        const notificationById = new Map((latest.notifications || []).map(item => [item.id, item]));
        for (const outcome of outcomes) {
          const notification = notificationById.get(outcome.notificationId);
          if (!notification) continue;
          if (!notification.pushDelivery || typeof notification.pushDelivery !== 'object') notification.pushDelivery = { deliveredTo: [], attempts: {} };
          if (!Array.isArray(notification.pushDelivery.deliveredTo)) notification.pushDelivery.deliveredTo = [];
          if (!notification.pushDelivery.attempts || typeof notification.pushDelivery.attempts !== 'object') notification.pushDelivery.attempts = {};
          if (outcome.success && !notification.pushDelivery.deliveredTo.includes(outcome.subscriptionId)) notification.pushDelivery.deliveredTo.push(outcome.subscriptionId);
          notification.pushDelivery.attempts[outcome.subscriptionId] = { count: outcome.count, lastAt: outcome.at, status: outcome.success ? 'sent' : 'retryable', statusCode: outcome.statusCode || 0 };
        }
        return {};
      }, { keys: ['notifications', 'pushSubscriptions'] });
    }
  } catch (error) {
    if (error && error.code !== 'REVISION_CONFLICT') {
      console.error('Push delivery cycle failed:', error.message);
    }
  } finally {
    pushDeliveryCycleRunning = false;
  }
}

let storageRetryTimer = null;
let shuttingDown = false;

async function initializeStorageWithRetry(attempt = 1) {
  if (shuttingDown) return;
  try {
    if (process.env.DATABASE_URL) {
      storage = await createStorage({
        databaseUrl: process.env.DATABASE_URL,
        dataDir: DATA_DIR,
        nodeEnv: process.env.NODE_ENV,
        logger: console
      });
      console.log('Storage backend: PostgreSQL');
    } else if (process.env.NODE_ENV === 'production') {
      console.warn('WARNING: DATABASE_URL is not configured in production; falling back to local file storage. Configure DATABASE_URL for persistent PostgreSQL storage across restarts.');
      storage = await new FileStorage(DATA_DIR, console).init();
      console.log(`Storage backend: local file storage (${DATA_DIR})`);
    } else {
      storage = await createStorage({
        databaseUrl: process.env.DATABASE_URL,
        dataDir: DATA_DIR,
        nodeEnv: process.env.NODE_ENV,
        logger: console
      });
      console.log(`Storage backend: local file storage (${DATA_DIR})`);
    }
    if (process.env.NODE_ENV === 'production' && !process.env.SETUP_KEY && readDB().users.length === 0) {
      console.warn('WARNING: Set SETUP_KEY before exposing the first-run setup page publicly.');
    }
    // Kick off initial notification, push, and 15-day chat disposal sweeps once storage is ready.
    void runSmartNotificationCycle().then(() => runPushDeliveryCycle());
    void runChatRetentionSweep();
  } catch (error) {
    if (shuttingDown) return;
    if (!process.env.DATABASE_URL) {
      console.error('FiberOps storage initialization failed:', error.message);
      process.exit(1);
    }
    const delayMs = Math.min(30000, 2000 * (2 ** Math.min(attempt - 1, 4)));
    console.error(`FiberOps database initialization failed (attempt ${attempt}): ${error.message}. Retrying in ${delayMs}ms...`);
    if (attempt === 1 && /upstream database|prisma/i.test(String(error.message || ''))) {
      console.error('Hint: Verify the configured DATABASE_URL database service is running and reachable from this deployment.');
    }
    storageRetryTimer = setTimeout(() => {
      storageRetryTimer = null;
      void initializeStorageWithRetry(attempt + 1);
    }, delayMs);
    storageRetryTimer.unref();
  }
}

let chatRetentionRunning = false;
async function runChatRetentionSweep() {
  if (chatRetentionRunning || !storage) return;
  chatRetentionRunning = true;
  try {
    const { db, outcome, written } = await mutateDB(latest => {
      const pruned = pruneExpiredChatMessages(latest);
      if (!pruned.changed) return { skipWrite: true, pruned };
      return { pruned };
    }, { keys: ['chatMessages'] });
    if (written && outcome.pruned.removedCount > 0) {
      emitChatPruned(db);
      console.log(`Chat retention: disposed ${outcome.pruned.removedCount} messages older than ${CHAT_RETENTION_DAYS} days.`);
    }
  } catch (error) {
    if (error && error.code !== 'REVISION_CONFLICT') {
      console.error('Chat retention sweep failed:', error.message);
    }
  } finally {
    chatRetentionRunning = false;
  }
}

async function startServer() {
  const socketSessionSweep = setInterval(revalidateConnectedSockets, 15000);
  socketSessionSweep.unref();
  const smartNotificationSweep = setInterval(() => { runSmartNotificationCycle(); }, 60000);
  smartNotificationSweep.unref();
  const pushDeliverySweep = setInterval(() => { runPushDeliveryCycle(); }, 20000);
  pushDeliverySweep.unref();
  const chatRetentionSweep = setInterval(() => { runChatRetentionSweep(); }, 60 * 60 * 1000);
  chatRetentionSweep.unref();
  server.on('error', error => {
    console.error('FiberOps server failed to listen:', error.message);
    process.exit(1);
  });
  // Bind the HTTP port immediately so Cloud Run health checks pass while storage initializes.
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`FiberOps running on port ${PORT}`);
    void initializeStorageWithRetry();
  });
}

async function shutdown() {
  shuttingDown = true;
  if (storageRetryTimer) {
    clearTimeout(storageRetryTimer);
    storageRetryTimer = null;
  }
  const forceExit = setTimeout(() => process.exit(1), 10000);
  forceExit.unref();
  const finalize = async () => {
    try { if (storage) await storage.close(); } catch (error) { console.error('Storage shutdown error:', error.message); }
    clearTimeout(forceExit);
    process.exit(0);
  };
  if (server.listening) {
    server.close(() => { void finalize(); });
  } else {
    void finalize();
  }
}

startServer().catch(error => {
  console.error('FiberOps startup failed:', error.message);
  process.exit(1);
});

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
