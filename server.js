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
const { attendanceForViewer, leavesForViewer, activityLogsForViewer, mergeAttendanceForEmployee, filterActivityLogsForProject } = require('./state-security');
const { createAssignmentNotifications, backfillExistingAssignments, pendingAssignmentNotifications, acknowledgeAssignmentNotifications } = require('./assignment-notifications');
const { processSmartNotifications, acknowledgeSmartNotifications } = require('./smart-notifications');
const { processShiftPushReminders, isShiftReminderStillRelevant } = require('./shift-reminders');
const { upsertPushSubscription, listUserPushDevices, removePushDevice, unbindPushSession, unbindPushUser, prunePushSubscriptions, activePushSubscriptionsForNotification, buildPushPayload } = require('./push-notifications');
const QRCode = require('qrcode');
const { createXlsxWorkbook, MIME_XLSX } = require('./excel-export');
const { validateForecastPlans, validMonth } = require('./forecast-planning');
const { buildAdminProjectSummary } = require('./project-summary');
const attendanceUtils = require('./public/attendance-utils');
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
  normalizeProjectId,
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
  projectsForUser,
  resolveSessionProject,
  publicProjectSummary,
  loginProjectOptions,
  validateCustomFields,
  syncTemplateTasksToOpenJobs
} = require('./projects');
const {
  ensureMarketplaceState,
  buildStorePortalPayload,
  buildMarketplaceFeedPayload,
  updateStoreProfile,
  createProduct: createMarketplaceProduct,
  updateProduct: updateMarketplaceProduct,
  deleteProduct: deleteMarketplaceProduct,
  createQuotation: createMarketplaceQuotation,
  updateQuotation: updateMarketplaceQuotation,
  deleteQuotation: deleteMarketplaceQuotation,
  toggleProductLike: toggleMarketplaceProductLike,
  addProductComment: addMarketplaceProductComment,
  deleteProductComment: deleteMarketplaceProductComment,
  createProductRequest: createMarketplaceProductRequest,
  replyProductRequest: replyMarketplaceProductRequest,
  cleanTimeHHMM,
  formatStoreTiming
} = require('./marketplace');
const { createTypedDataBackup, validateTypedDataBackup } = require('./admin-data-backups');
const { currentDeliveredJobLogs } = require('./public/calendar-utils');
const { mapWmoCodeToCondition, describeWmoCode, resolveDayPhase, inferFallbackWeather } = require('./public/weather-theme');
const {
  OAUTH_STATE_COOKIE,
  OAUTH_PROVIDERS,
  getOAuthRedirectUri,
  getOAuthRedirectUriForRequest,
  getConfiguredOAuthProviders,
  formatOAuthErrorMessage,
  createOAuthState,
  consumeOAuthState,
  normalizeOAuthProfile,
  publicOAuthIdentity,
  renderOAuthCallbackHtml
} = require('./drive-and-oauth');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { promisify } = require('util');
const {
  hashPasswordArgon2id,
  verifyPasswordWithUpgrade,
  setSecureHttpCookie,
  createDistributedRateLimiter
} = require('./security-core');
const {
  CircuitBreaker,
  LatencyMonitor,
  createApiTimeoutMiddleware,
  createLatencyMiddleware
} = require('./resilience');
const { HybridCache } = require('./cache');
const { createBrotliMiddleware } = require('./compression-middleware');
const { convertDataUrlToWebp } = require('./image-webp');
const { parsePaginationQuery, paginateArray, applyPaginationHeaders } = require('./pagination');
const { BackgroundJobQueue } = require('./job-queue');
const { AutoRollbackManager } = require('./rollback');

const scrypt = promisify(crypto.scrypt);
const app = express();
const server = http.createServer(app);
const cache = new HybridCache({
  keyPrefix: 'fiberops:',
  maxMemoryEntries: 2500,
  logger: console
});
const latencyMonitor = new LatencyMonitor({ maxSamples: 2000 });
const jobQueue = new BackgroundJobQueue({ concurrency: 4, cache, logger: console });
const rollbackManager = new AutoRollbackManager({
  errorRateThresholdPct: Number(process.env.ROLLBACK_ERROR_RATE_PCT || 40),
  p95ThresholdMs: Number(process.env.ROLLBACK_P95_THRESHOLD_MS || 5000),
  enabled: process.env.AUTO_ROLLBACK !== '0',
  logger: console
});
const weatherBreaker = new CircuitBreaker('open-meteo-forecast', { failureThreshold: 3, resetTimeoutMs: 30000, timeoutMs: 3500 });
const geoBreaker = new CircuitBreaker('open-meteo-geocode', { failureThreshold: 3, resetTimeoutMs: 30000, timeoutMs: 4200 });
const oauthBreaker = new CircuitBreaker('linkedin-oauth', { failureThreshold: 4, resetTimeoutMs: 30000, timeoutMs: 15000 });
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
let storage = null;
const SESSION_COOKIE = 'fiberops_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_RENEW_INTERVAL_MS = 6 * 60 * 60 * 1000;
const renewingSessionHashes = new Set();
const TASK_STATUSES = new Set(['Not Started', 'In Progress', 'Completed', 'QC Required', 'Have Doubt', 'Need Query Raise']);
const TASK_PRIORITIES = new Set(['Normal', 'Low', 'Medium', 'High', 'Critical']);
const JOB_PRIORITIES = new Set(['Normal', 'Low', 'Medium', 'High', 'Critical']);
const JOB_STATUSES = new Set(['Not Started', 'Production In Progress', 'QC In Progress', 'Delivery Today', 'In Query', 'Hold By Client', 'Completed', 'Delivered']);
const ROLES = new Set(['Admin', 'Moderator', 'User', 'Store']);
const SHIFTS = new Set(['Morning', 'General', 'Evening', 'Night']);
const SHIFT_SCHEDULED_HOURS = attendanceUtils.SHIFT_SCHEDULED_HOURS;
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
        cache.invalidatePrefix('api:');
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
  return { session, user, db, token };
}

function maybeRenewSession(req, res, auth) {
  if (!auth || !auth.session || !auth.session.tokenHash) return;
  const now = Date.now();
  const expiresAtMs = Date.parse(auth.session.expiresAt);
  if (!Number.isFinite(expiresAtMs) || expiresAtMs <= now) return;
  // Refresh at most once per SESSION_RENEW_INTERVAL_MS so active or returning users stay logged in cleanly for 30 days.
  if (expiresAtMs - now > SESSION_TTL_MS - SESSION_RENEW_INTERVAL_MS) return;

  const nextExpiresAt = new Date(now + SESSION_TTL_MS).toISOString();
  auth.session.expiresAt = nextExpiresAt;
  if (res && !res.headersSent && auth.token) {
    setSessionCookie(res, auth.token);
  }
  const tokenHash = auth.session.tokenHash;
  if (renewingSessionHashes.has(tokenHash)) return;
  renewingSessionHashes.add(tokenHash);
  void mutateDB(latest => {
    const target = Array.isArray(latest.sessions)
      ? latest.sessions.find(s => s && s.tokenHash === tokenHash && Date.parse(s.expiresAt) > Date.now())
      : null;
    if (!target) return { skipWrite: true };
    target.expiresAt = nextExpiresAt;
    return {};
  }, { keys: ['sessions'] })
    .catch(() => {})
    .finally(() => renewingSessionHashes.delete(tokenHash));
}

const MAINTENANCE_ERROR = '409 - Server maintenance is in the way.';

function isMaintenanceMode(db = readDB()) {
  return Boolean(db && db.settings && db.settings.maintenanceMode);
}

function isStoreEnabled(db = readDB()) {
  if (!db || !db.settings || typeof db.settings !== 'object') return true;
  return db.settings.storeEnabled !== false;
}

function maintenanceMeta(db = readDB()) {
  const settings = db && db.settings && typeof db.settings === 'object' ? db.settings : {};
  return {
    maintenanceMode: Boolean(settings.maintenanceMode),
    maintenanceUpdatedAt: settings.maintenanceUpdatedAt ? String(settings.maintenanceUpdatedAt) : '',
    maintenanceUpdatedBy: settings.maintenanceUpdatedBy ? String(settings.maintenanceUpdatedBy) : '',
    storeEnabled: settings.storeEnabled !== false,
    storeUpdatedAt: settings.storeUpdatedAt ? String(settings.storeUpdatedAt) : '',
    storeUpdatedBy: settings.storeUpdatedBy ? String(settings.storeUpdatedBy) : ''
  };
}

function deviceLabelFromHash(hash) {
  return hash ? `DEV-${String(hash).slice(0, 6).toUpperCase()}` : '';
}

function publicUser(user) {
  const { passwordHash, passwordSalt, boundDeviceIdHash, totpSecret, totpSecretEnc, totpPendingSecretEnc, totpLastStep, msAuthBoundAt, ...safe } = user;
  return {
    ...safe,
    deviceBound: Boolean(boundDeviceIdHash),
    boundDeviceLabel: boundDeviceIdHash
      ? (user.boundDeviceLabel || deviceLabelFromHash(boundDeviceIdHash))
      : '',
    msAuthBound: Boolean(totpSecretEnc),
    msAuthBoundAt: totpSecretEnc ? String(msAuthBoundAt || '') : ''
  };
}

const ALLOWED_BANNER_PRESETS = new Set([
  'aurora-midnight',
  'sunset-horizon',
  'emerald-matrix',
  'obsidian-mesh',
  'electric-violet',
  'golden-dusk',
  'cyber-grid',
  'ocean-wave'
]);
const SAFE_BANNER_IMAGE_REGEX = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/;

function sanitizeProfileBanner(rawBanner) {
  if (!rawBanner || typeof rawBanner !== 'object' || Array.isArray(rawBanner)) {
    return { mode: 'accent' };
  }
  if (rawBanner.mode === 'preset' && typeof rawBanner.presetId === 'string' && ALLOWED_BANNER_PRESETS.has(rawBanner.presetId)) {
    return { mode: 'preset', presetId: rawBanner.presetId };
  }
  if (rawBanner.mode === 'image' && typeof rawBanner.imageData === 'string') {
    const imageData = rawBanner.imageData.trim();
    if (SAFE_BANNER_IMAGE_REGEX.test(imageData) && imageData.length <= 950000) {
      return { mode: 'image', imageData };
    }
  }
  return { mode: 'accent' };
}

function publicState(db, viewer = null, requestedProjectId = null) {
  ensureProjectsState(db);
  if (viewer && viewer.role === 'Store') {
    return {
      revision: db.revision,
      activeProjectId: '',
      activeProject: null,
      projects: [],
      users: [publicUser(viewer)],
      viewPreferences: db.userPreferences && db.userPreferences[viewer.id] ? db.userPreferences[viewer.id] : {},
      jobs: [],
      activityLogs: [],
      attendanceLogs: [],
      leaveRecords: [],
      forecastPlans: [],
      personalTasks: [],
      guidelines: [],
      notifications: [],
      maintenanceMode: isMaintenanceMode(db),
      maintenanceUpdatedAt: db.settings && db.settings.maintenanceUpdatedAt ? db.settings.maintenanceUpdatedAt : '',
      maintenanceUpdatedBy: db.settings && db.settings.maintenanceUpdatedBy ? db.settings.maintenanceUpdatedBy : '',
      storeEnabled: isStoreEnabled(db),
      storeUpdatedAt: db.settings && db.settings.storeUpdatedAt ? db.settings.storeUpdatedAt : '',
      storeUpdatedBy: db.settings && db.settings.storeUpdatedBy ? db.settings.storeUpdatedBy : '',
      appTimeZone: process.env.APP_TIME_ZONE || 'Asia/Kolkata'
    };
  }
  const isAdmin = Boolean(viewer && viewer.role === 'Admin');
  const isManager = Boolean(viewer && (viewer.role === 'Admin' || viewer.role === 'Moderator'));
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
  const accessibleProjects = viewer ? projectsForUser(db, viewer) : [];
  const projectsPayload = isAdmin
    ? db.projects.map(p => publicProjectSummary(p, jobCountByProject.get(p.id) || 0, true))
    : accessibleProjects.map(p => ({ id: p.id, name: p.name, code: p.code, status: p.status }));
  const linkedByUser = new Map();
  for (const ident of Array.isArray(db.oauthIdentities) ? db.oauthIdentities : []) {
    if (!ident || !ident.userId || !ident.provider) continue;
    if (!linkedByUser.has(ident.userId)) linkedByUser.set(ident.userId, new Set());
    linkedByUser.get(ident.userId).add(String(ident.provider).toLowerCase());
  }
  return {
    revision: db.revision,
    activeProjectId,
    activeProject: activeProject ? publicProjectSummary(activeProject, jobCountByProject.get(activeProject.id) || 0, isManager) : null,
    projects: projectsPayload,
    users: db.users.map(u => {
      const storeRec = (u && u.role === 'Store' && db.marketplace && db.marketplace.stores && db.marketplace.stores[u.id])
        ? db.marketplace.stores[u.id]
        : null;
      return {
        ...publicUser(u),
        linkedProviders: Array.from(linkedByUser.get(u.id) || []),
        ...(storeRec ? {
          storeProfile: {
            openingTime: storeRec.openingTime || '',
            closingTime: storeRec.closingTime || '',
            timing: storeRec.timing || '',
            openDays: Array.isArray(storeRec.openDays) ? storeRec.openDays : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
            phone: storeRec.phone || '',
            address: storeRec.address || ''
          }
        } : {})
      };
    }),
    viewPreferences: viewer && db.userPreferences && db.userPreferences[viewer.id] ? db.userPreferences[viewer.id] : {},
    jobs: scopedJobs,
    activityLogs: filterActivityLogsForProject(
      activityLogsForViewer(db.activityLogs, viewer),
      db.jobs,
      activeProjectId,
      DEFAULT_PROJECT_ID
    ),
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
    storeEnabled: isStoreEnabled(db),
    storeUpdatedAt: db.settings && db.settings.storeUpdatedAt ? db.settings.storeUpdatedAt : '',
    storeUpdatedBy: db.settings && db.settings.storeUpdatedBy ? db.settings.storeUpdatedBy : '',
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
  setSecureHttpCookie(res, name, value, {
    maxAgeSeconds,
    path: '/',
    nodeEnv: process.env.NODE_ENV
  });
}

function setSessionCookie(res, token) {
  appendAuthCookie(res, SESSION_COOKIE, token, Math.floor(SESSION_TTL_MS / 1000));
}

function clearSessionCookie(res) {
  appendAuthCookie(res, SESSION_COOKIE, '', 0);
}

function safeHashEqual(aHex, bHex) {
  if (typeof aHex !== 'string' || typeof bHex !== 'string') return false;
  const a = Buffer.from(aHex, 'hex');
  const b = Buffer.from(bHex, 'hex');
  return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function makePasswordHash(password, _legacySalt = null) {
  return hashPasswordArgon2id(password);
}

async function verifyPasswordDetailed(password, user) {
  return verifyPasswordWithUpgrade(password, user);
}

async function verifyPassword(password, user) {
  const result = await verifyPasswordDetailed(password, user);
  return Boolean(result && result.valid);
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
    maybeRenewSession(req, res, auth);
    const allowedRoles = requiredRolesForRequest(req);
    if (allowedRoles && !allowedRoles.includes(auth.user.role)) {
      return res.status(403).json({ ok: false, error: 'You do not have permission to perform this action.' });
    }
    if (auth.user.mustChangePassword && !['/api/auth/password', '/api/auth/logout'].includes(req.path)) {
      return res.status(428).json({ ok: false, error: 'Change your temporary password before using FiberOps.' });
    }
    if (auth.user.role === 'Store') {
      const p = String(req.path || '');
      const m = String(req.method || 'GET').toUpperCase();
      const allowedForStore =
        p === '/api/auth/logout' ||
        p === '/api/auth/password' ||
        p === '/api/auth/me' ||
        (p === '/api/state' && m === 'GET') ||
        p === '/api/preferences' ||
        p === '/api/user-preferences' ||
        p === '/api/profile/email' ||
        p.startsWith('/api/help/posts') ||
        p.startsWith('/api/marketplace/');
      if (!allowedForStore) {
        return res.status(403).json({
          ok: false,
          error: 'Store accounts cannot access workspace projects or employee data.'
        });
      }
    } else if (String(req.path || '').startsWith('/api/marketplace/') && !isStoreEnabled(auth.db)) {
      return res.status(403).json({ ok: false, error: 'Marketplace is currently hidden by the Administrator.' });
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
  return createDistributedRateLimiter({ cache, max, windowMs });
}

function safeString(value, max = 2000) {
  return typeof value === 'string' && value.length <= max;
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function appendActivity(db, actor, action, projectNumber, taskName, oldStatus, newStatus, filePath = '', note = '', projectId = '') {
  const entry = {
    id: 'act-' + crypto.randomUUID(), timestamp: new Date().toISOString(),
    userName: actor.name, userRole: actor.role, action, projectNumber, taskName,
    oldStatus, newStatus, filePath, note
  };
  if (projectId && typeof projectId === 'string') entry.projectId = projectId;
  db.activityLogs.unshift(entry);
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
    if (user && user.role !== 'Store') {
      const pid = sessionProjectIdFor(db, socket.data.sessionTokenHash, user);
      socket.emit('state:sync', publicState(db, user, pid));
    }
  }
}

function emitMarketplaceSync(db) {
  const storeEnabled = isStoreEnabled(db);
  for (const socket of io.sockets.sockets.values()) {
    const user = getActiveSocketUser(socket, db);
    if (user) {
      socket.emit('marketplace:sync', { revision: db.revision, storeEnabled, at: new Date().toISOString() });
    }
  }
}

function emitNotificationsSync(db) {
  for (const socket of io.sockets.sockets.values()) {
    const user = getActiveSocketUser(socket, db);
    if (!user || user.role === 'Store') continue;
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
    if (user && user.role !== 'Store' && canUserAccessMessage(user, message)) {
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

function emitEngagementEvent(db = readDB(), projectId = '') {
  const targetPid = projectId ? normalizeProjectId(projectId) : '';
  for (const socket of io.sockets.sockets.values()) {
    const user = getActiveSocketUser(socket, db);
    if (!user) continue;
    const sockPid = sessionProjectIdFor(db, socket.data.sessionTokenHash, user);
    if (targetPid && sockPid !== targetPid) continue;
    socket.emit('engagement:updated', {
      projectId: sockPid,
      revision: db.revision,
      updatedAt: new Date().toISOString()
    });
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
  const activeUserIds = new Set((db.users || []).filter(u => u && u.enabled !== false).map(u => u.id));
  const projectsById = new Map((db.projects || []).filter(Boolean).map(p => [p.id, p]));
  const existingProjectNumbers = new Map();
  for (const j of db.jobs) {
    if (!j || !j.projectNumber) continue;
    const scope = j.projectId || DEFAULT_PROJECT_ID;
    let mapForScope = existingProjectNumbers.get(scope);
    if (!mapForScope) { mapForScope = new Map(); existingProjectNumbers.set(scope, mapForScope); }
    mapForScope.set(String(j.projectNumber).toLowerCase(), j.id);
  }
  const incomingTaskMapsByJobId = new Map();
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
    const scopeNumbers = existingProjectNumbers.get(jobProjectScope);
    const conflictingProjectJobId = scopeNumbers ? scopeNumbers.get(String(job.projectNumber).toLowerCase()) : null;
    if (!old) {
      if (!manager) return 'Only Admin or Moderator can create jobs.';
      if (!JOB_STATUSES.has(job.status) || ['Completed', 'Delivered'].includes(job.status)) return 'A new job cannot be created directly as Completed or Delivered. Create the job first, then update its job status as work progresses and mark it Delivered only after formal delivery.';
      if (!JOB_PRIORITIES.has(job.priority)) return 'Job priority must be Normal, Low, Medium, High or Critical.';
      if (conflictingProjectJobId) return `Project number ${job.projectNumber} already exists in this project.`;
      if (!incoming.activityLogs.some(log => log && log.action === 'Job Created' && log.projectNumber === job.projectNumber && log.userName === actor.name && log.userRole === actor.role)) return 'Creating a job requires a Job Created activity log.';
    } else {
      const protectedJobKeys = ['state', 'cityName', 'projectNumber', 'hubId', 'infiniumId', 'clliCode', 'receivedDate', 'dueDate', 'inputDataPath', 'createdBy', 'createdAt', 'archivedAt'];
      const metadataChanged = protectedJobKeys.some(k => !same(old[k], job[k])) || !same(old.customFields || {}, job.customFields || {});
      if (metadataChanged && !manager) return 'Only Admin or Moderator can edit job details.';
      const otpRemarkChanged = ['otpMissRemark', 'otpMissRemarkBy', 'otpMissRemarkAt'].some(k => (old[k] || '') !== (job[k] || ''));
      if (otpRemarkChanged && !manager) return 'Only Admin or Moderator can add or edit OTP miss remarks.';
      const oldScopeNumbers = existingProjectNumbers.get(old.projectId || DEFAULT_PROJECT_ID);
      const oldConflictId = oldScopeNumbers ? oldScopeNumbers.get(String(job.projectNumber).toLowerCase()) : null;
      if (old.projectNumber.toLowerCase() !== job.projectNumber.toLowerCase() && oldConflictId && oldConflictId !== job.id) return `Project number ${job.projectNumber} already exists in this project.`;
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
      incomingTaskMapsByJobId.set(job.id, newTasks);
      if (newTasks.size !== job.tasks.length || old.tasks.some(t => !newTasks.has(t.id))) return 'Existing task records cannot be removed or duplicated.';
      const addedTasks = job.tasks.filter(task => !oldTasks.has(task.id));
      if (addedTasks.length && !manager) return 'Only Admin or Moderator can add tasks to an existing job.';
      const oldTaskNameLowerSet = new Set(old.tasks.map(item => String(item.name || '').trim().toLowerCase()));
      const oldCategorySet = new Set(old.tasks.map(item => item.category));
      const addedTaskNameSeen = new Set();
      const jobProject = projectsById.get(jobProjectScope);
      const tplCategories = new Set((jobProject && Array.isArray(jobProject.taskCategories) ? jobProject.taskCategories : []).filter(Boolean).map(c => c.category));
      for (const task of addedTasks) {
        const categoryAllowed = oldCategorySet.has(task.category) || tplCategories.has(task.category) || (old.tasks.length === 0 && task.category === 'General');
        if (!task || Object.keys(task).some(k => !taskFields.has(k)) || !safeString(task.id, 100) || !/^custom-[A-Za-z0-9_-]+$/.test(task.id) || !safeString(task.category, 120, true) || !categoryAllowed || !safeString(task.subgroup, 160) || !task.subgroup.trim() || !safeString(task.name, 200) || !task.name.trim() || !TASK_STATUSES.has(task.status) || task.status !== 'Not Started' || task.locked !== false || !TASK_PRIORITIES.has(task.priority || 'Normal') || (task.priority || 'Normal') !== 'Normal' || !safeString(task.filePath || '', 4000) || !safeString(task.note || '', 4000) || !safeString(task.assignedTo || '', 100) || (task.dueDate !== undefined && task.dueDate !== '' && !validIsoDateOnly(task.dueDate)) || (task.dependsOn !== undefined && (!Array.isArray(task.dependsOn) || task.dependsOn.length)) || (task.archivedAt !== null && task.archivedAt !== undefined)) return 'A new task must use an existing category, a valid name and subgroup, and a clean initial state.';
        const lowerTaskName = task.name.trim().toLowerCase();
        if (oldTaskNameLowerSet.has(lowerTaskName) || addedTaskNameSeen.has(lowerTaskName)) return 'A task with this name already exists in this job.';
        addedTaskNameSeen.add(lowerTaskName);
        if (task.assignedTo && !activeUserIds.has(task.assignedTo)) return 'New task assignment must reference an active employee account.';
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
        if (task.dependsOn !== undefined && (!Array.isArray(task.dependsOn) || task.dependsOn.length > 48 || new Set(task.dependsOn).size !== task.dependsOn.length || task.dependsOn.some(id => typeof id !== 'string' || id === task.id || !oldTasks.has(id)))) return 'Task dependencies must reference other tasks in the same job.';
        if (planningChanged && !manager) return 'Only Admin or Moderator can change task deadlines or dependencies.';
        if (statusChanged && task.status === 'Completed') {
          const dependencyIds = Array.isArray(task.dependsOn) ? task.dependsOn : (previous.dependsOn || []);
          const incomplete = dependencyIds.filter(id => { const dependency = newTasks.get(id); return dependency && dependency.status !== 'Completed'; });
          if (incomplete.length) return `Complete prerequisite task(s) before completing ${task.name}.`;
        }
        const taskArchiveChanged = (previous.archivedAt || null) !== (task.archivedAt || null);
        if ((priorityChanged || taskArchiveChanged) && !manager) return 'Only Admin or Moderator can change task priority or archive tasks.';
        if (task.locked !== (task.status === 'Completed')) return 'Task lock must match its completion status.';
        const automaticSelfClaim = !previousAssignee && statusChanged && task.assignedTo === actor.id;
        if (!manager && task.assignedTo !== previousAssignee && !automaticSelfClaim) return 'Only Admin or Moderator can manually assign tasks.';
        if (task.assignedTo && !activeUserIds.has(task.assignedTo)) return 'Task assignment must reference an active employee account.';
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
    const jobTasksById = incomingTaskMapsByJobId.get(job.id) || new Map(job.tasks.map(t => [t.id, t]));
    if (!incomingTaskMapsByJobId.has(job.id)) incomingTaskMapsByJobId.set(job.id, jobTasksById);
    for (const task of job.tasks) {
      if (!task || !Object.keys(task).every(k => taskFields.has(k)) || !safeString(task.id, 100) || !/^[A-Za-z0-9_-]+$/.test(task.id) ||
          !safeString(task.category || '', 120) || !safeString(task.subgroup || '', 160) || !safeString(task.name || '', 200) ||
          !TASK_STATUSES.has(task.status) || !safeString(task.filePath || '', 4000) || !safeString(task.note || '', 4000) ||
          !TASK_PRIORITIES.has(task.priority || 'Normal') || (task.archivedAt && !Number.isFinite(Date.parse(task.archivedAt))) ||
          (task.dueDate !== undefined && task.dueDate !== '' && !validIsoDateOnly(task.dueDate)) ||
          (task.dependsOn !== undefined && (!Array.isArray(task.dependsOn) || task.dependsOn.length > 48 || new Set(task.dependsOn).size !== task.dependsOn.length || task.dependsOn.some(id => id === task.id || !jobTasksById.has(id)))) ||
          !safeString(task.updatedBy || '', 100) || !safeString(task.updatedAt || '', 60) ||
          task.locked !== (task.status === 'Completed') || !safeString(task.assignedTo || '', 100) ||
          (task.assignedTo && !activeUserIds.has(task.assignedTo))) {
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

  const oldAttendance = new Map(db.attendanceLogs.map(a => [a.id, a]));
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
      const hasPunch = incoming.attendanceLogs.some(entry => !oldAttendance.has(entry.id) && entry.userId === actor.id && !entry.punchOut);
      if (!hasPunch) return 'Punch In activity must correspond to a new open attendance record.';
    }
    if (log.action === 'Shift Extended for Overtime') {
      const hasExtension = incoming.attendanceLogs.some(entry => entry.userId === actor.id && !entry.punchOut && Boolean(entry.overtimeStartedAt));
      if (!hasExtension) return 'Overtime extension activity must correspond to an open attendance record.';
    }
    if (log.action === 'Punch Out') {
      const hasPunch = incoming.attendanceLogs.some(entry => {
        const previous = oldAttendance.get(entry.id);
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
        const nextTaskMap = incomingTaskMapsByJobId.get(id);
        if (!nextJob || (nextJob.projectNumber !== log.projectNumber && previousJob.projectNumber !== log.projectNumber)) return false;
        return previousJob.tasks.some(previousTask => {
          const nextTask = nextTaskMap ? nextTaskMap.get(previousTask.id) : nextJob.tasks.find(task => task.id === previousTask.id);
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

  const newAttendance = new Map(incoming.attendanceLogs.map(a => [a.id, a]));
  if (newAttendance.size !== incoming.attendanceLogs.length) return 'Duplicate attendance record IDs are not allowed.';
  const shiftHours = SHIFT_SCHEDULED_HOURS;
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
      const closedFields = attendanceUtils.computeClosedAttendanceFields(
        { ...oldEntry, overtimeStartedAt: next.overtimeStartedAt, scheduledHours: shiftHours[oldEntry.shift] || shiftHours.General },
        next.punchOut,
        { useShiftSchedule: true }
      );
      next.workedHours = closedFields.workedHours;
      next.scheduledHours = closedFields.scheduledHours;
      next.overtimeHours = closedFields.overtimeHours;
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
    const userReferenceValid = activeUserIds.has(entry.userId) ||
      Boolean(previousAttendance && previousAttendance.userId === entry.userId);
    if (!safeString(entry.id, 100) || !/^[A-Za-z0-9_-]+$/.test(entry.id) || !userReferenceValid || !safeString(entry.userName, 100) || !SHIFTS.has(entry.shift) || !/^\d{4}-\d{2}-\d{2}$/.test(entry.date || '') || !Number.isFinite(punchInMs) || (entry.punchOut && (!Number.isFinite(punchOutMs) || punchOutMs < punchInMs)) || (entry.overtimeStartedAt && !Number.isFinite(Date.parse(entry.overtimeStartedAt))) || (entry.overtimeExtensionAcknowledgedAt && !Number.isFinite(Date.parse(entry.overtimeExtensionAcknowledgedAt)))) return 'Attendance record contains invalid dates or employee details.';
  }
  return null;
}

app.disable('x-powered-by');
app.set('trust proxy', process.env.TRUST_PROXY === '0' ? false : 1);
app.use(createLatencyMiddleware(latencyMonitor, {
  onFinish: ({ statusCode }) => {
    if (statusCode >= 500) rollbackManager.recordOperationFailure();
    else rollbackManager.recordOperationSuccess();
    if (rollbackManager.enabled && storage && !rollbackManager.rolling) {
      const health = rollbackManager.evaluateHealth(latencyMonitor.summary());
      if (!health.healthy && statusCode >= 500) {
        void rollbackManager.triggerStateRollback({
          storage,
          normalizeDB,
          validateBackupData: d => validateBackupData(d),
          reason: `slo-breach:${health.breaches.join(',')}`,
          onApplied: restored => {
            cache.invalidatePrefix('');
            emitStateSync(restored);
          }
        });
      }
    }
  }
}));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
  if (process.env.NODE_ENV === 'production') res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' https://cdn.tailwindcss.com https://cdn.jsdelivr.net https://unpkg.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self' wss:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self' https://aistudio.google.com https://*.google.com https://*.run.app");
  res.setHeader('Cache-Control', req.path.startsWith('/api/') ? 'no-store' : 'no-cache');
  next();
});
// Prefer Brotli (`br`) for modern browsers with clean fallback to gzip/deflate.
app.use(createBrotliMiddleware({ threshold: 1024, quality: 4 }));
app.use(compression({
  threshold: 1024,
  level: 5,
  filter(req, res) {
    if (req.headers['x-no-compression']) return false;
    return compression.filter(req, res);
  }
}));
app.use(express.json({ limit: '25mb' }));
app.use('/api', createApiTimeoutMiddleware({
  timeoutMs: Number(process.env.API_TIMEOUT_MS) || 25000
}));
app.use('/api', checkSameOrigin);
app.use('/api', rateLimit(Number(process.env.API_RATE_LIMIT_MAX) || 300, 60 * 1000));
app.use('/api', asyncRoute(async (req, res, next) => {
  if (storage || req.path === '/push/config') return next();
  await waitForStorage(8000);
  if (storage) return next();
  res.setHeader('Retry-After', '5');
  return res.status(503).json({
    ok: false,
    code: 'STORAGE_UNAVAILABLE',
    error: 'Database is temporarily unavailable. Reconnecting automatically…'
  });
}));

app.get('/healthz', asyncRoute(async (req, res) => {
  if (!storage) await waitForStorage(2500);
  if (!storage) {
    return res.status(503).json({ ok: false, service: 'fiberops', error: 'Storage is initializing.' });
  }
  try {
    const storageStatus = await storage.health();
    const metrics = latencyMonitor.summary();
    res.json({
      ok: true,
      service: 'fiberops',
      workerPid: process.pid,
      storage: storageStatus.backend,
      databaseLatencyMs: storageStatus.latencyMs ?? null,
      cacheBackend: cache.status().backend,
      latency: { p50Ms: metrics.global.p50Ms, p95Ms: metrics.global.p95Ms, p99Ms: metrics.global.p99Ms },
      time: new Date().toISOString()
    });
  } catch (error) {
    res.status(503).json({ ok: false, service: 'fiberops', error: 'Database is temporarily unavailable.' });
  }
}));

app.get('/readyz', asyncRoute(async (req, res) => {
  if (!storage) await waitForStorage(2500);
  if (!storage) {
    return res.status(503).json({ ok: false, ready: false, error: 'Storage is initializing.' });
  }
  try {
    const storageStatus = await storage.health();
    const metrics = latencyMonitor.summary();
    const slo = rollbackManager.evaluateHealth(metrics);
    res.status(slo.healthy ? 200 : 503).json({
      ok: slo.healthy,
      ready: slo.healthy,
      breaches: slo.breaches,
      workerPid: process.pid,
      storage: storageStatus.backend,
      databaseLatencyMs: storageStatus.latencyMs ?? null,
      cache: cache.status(),
      latency: metrics.global,
      breakers: {
        weather: weatherBreaker.snapshot(),
        geocode: geoBreaker.snapshot(),
        oauth: oauthBreaker.snapshot()
      },
      queue: jobQueue.summary(),
      rollback: rollbackManager.status(),
      time: new Date().toISOString()
    });
  } catch (error) {
    res.status(503).json({ ok: false, ready: false, error: 'Database health check failed.' });
  }
}));

app.get('/api/admin/metrics', requireAuth, requireRole('Admin'), asyncRoute(async (req, res) => {
  const storageStatus = storage ? await storage.health().catch(() => ({ backend: 'unknown' })) : { backend: 'uninitialized' };
  const metrics = latencyMonitor.summary();
  res.json({
    ok: true,
    workerPid: process.pid,
    storage: storageStatus,
    cache: cache.status(),
    latency: metrics,
    breakers: {
      weather: weatherBreaker.snapshot(),
      geocode: geoBreaker.snapshot(),
      oauth: oauthBreaker.snapshot()
    },
    queue: jobQueue.summary(),
    rollback: rollbackManager.status(),
    time: new Date().toISOString()
  });
}));

app.post('/api/admin/rollback', requireAuth, requireRole('Admin'), asyncRoute(async (req, res) => {
  const reason = cleanSingleLine((req.body && req.body.reason) || 'manual-admin-rollback', 160);
  const result = await rollbackManager.triggerStateRollback({
    storage,
    normalizeDB,
    validateBackupData: d => validateBackupData(d, req.auth.user.id),
    reason,
    onApplied: restored => {
      cache.invalidatePrefix('');
      emitStateSync(restored);
    }
  });
  if (!result.ok) {
    return res.status(409).json({ ok: false, error: result.error || 'Rollback could not be completed.' });
  }
  const activePid = sessionProjectIdFor(result.state, req.auth.session.tokenHash, req.auth.user);
  res.json({
    ok: true,
    event: result.event,
    state: publicState(result.state, req.auth.user, activePid),
    message: `Workspace rolled back to checkpoint ${result.event.restoredBackupId}.`
  });
}));

app.post('/api/admin/export-async', requireAuth, requireRole('Admin'), asyncRoute(async (req, res) => {
  const dbSnapshot = readDB();
  const job = jobQueue.enqueue('export:xlsx', {
    requestedBy: req.auth.user.id,
    revision: dbSnapshot.revision
  }, { maxAttempts: 2 });
  res.status(202).json({ ok: true, job });
}));

app.get('/api/admin/jobs/:id', requireAuth, requireRole('Admin'), asyncRoute(async (req, res) => {
  const jobId = cleanSingleLine(req.params.id, 120);
  const job = jobQueue.getJobWithResult(jobId);
  if (!job) return res.status(404).json({ ok: false, error: 'Background job not found.' });
  if (req.query.download === '1' && job.status === 'completed' && job.type === 'export:xlsx' && job.result && Buffer.isBuffer(job.result.buffer)) {
    res.setHeader('Content-Type', MIME_XLSX);
    res.setHeader('Content-Disposition', `attachment; filename="${job.result.filename || 'FiberOps-Workspace.xlsx'}"`);
    res.setHeader('Content-Length', String(job.result.buffer.length));
    return res.send(job.result.buffer);
  }
  const summary = jobQueue.getJob(jobId);
  return res.json({ ok: true, job: summary });
}));

app.get('/api/jobs', requireAuth, asyncRoute(async (req, res) => {
  await syncDBIfStale();
  const db = readDB();
  const activePid = sessionProjectIdFor(db, req.auth.session.tokenHash, req.auth.user);
  const scoped = (Array.isArray(db.jobs) ? db.jobs : []).filter(j => j && (j.projectId || DEFAULT_PROJECT_ID) === activePid);
  const statusFilter = cleanSingleLine(req.query.status || '', 60);
  const q = cleanSingleLine(req.query.q || '', 120).toLowerCase();
  const filtered = scoped.filter(job => {
    if (statusFilter && job.status !== statusFilter) return false;
    if (q) {
      const hay = `${job.projectNumber || ''} ${job.cityName || ''} ${job.state || ''} ${job.hubId || ''} ${job.clliCode || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  const paged = paginateArray(filtered, req.query, { defaultLimit: 50, maxLimit: 200 });
  applyPaginationHeaders(res, paged.pagination);
  res.json({ ok: true, jobs: paged.items, pagination: paged.pagination, projectId: activePid });
}));

app.get('/api/activity', requireAuth, asyncRoute(async (req, res) => {
  await syncDBIfStale();
  const db = readDB();
  const activePid = sessionProjectIdFor(db, req.auth.session.tokenHash, req.auth.user);
  const visible = filterActivityLogsForProject(
    activityLogsForViewer(db.activityLogs, req.auth.user),
    db.jobs,
    activePid,
    DEFAULT_PROJECT_ID
  );
  const paged = paginateArray(visible, req.query, { defaultLimit: 50, maxLimit: 200 });
  applyPaginationHeaders(res, paged.pagination);
  res.json({ ok: true, activityLogs: paged.items, pagination: paged.pagination, projectId: activePid });
}));

app.get('/api/users', requireAuth, asyncRoute(async (req, res) => {
  await syncDBIfStale();
  const db = readDB();
  const q = cleanSingleLine(req.query.q || '', 120).toLowerCase();
  const list = (Array.isArray(db.users) ? db.users : [])
    .map(u => publicUser(u))
    .filter(u => !q || `${u.name || ''} ${u.employeeId || ''} ${u.role || ''} ${u.location || ''}`.toLowerCase().includes(q));
  const paged = paginateArray(list, req.query, { defaultLimit: 50, maxLimit: 200 });
  applyPaginationHeaders(res, paged.pagination);
  res.json({ ok: true, users: paged.items, pagination: paged.pagination });
}));

app.get('/api/setup/status', (req, res) => {
  const db = readDB();
  res.json({ setupRequired: db.users.length === 0, setupKeyConfigured: Boolean(process.env.SETUP_KEY) });
});

const OFFICE_COORDS = {
  berhampur: { lat: 19.3149, lon: 84.7941, label: 'Berhampur' },
  bhubaneshwar: { lat: 20.2961, lon: 85.8245, label: 'Bhubaneswar' },
  bhubaneswar: { lat: 20.2961, lon: 85.8245, label: 'Bhubaneswar' },
  balasore: { lat: 21.4934, lon: 86.9135, label: 'Balasore' },
  delhi: { lat: 28.6139, lon: 77.2090, label: 'New Delhi' }
};

const TZ_COORDS = {
  'asia/kolkata': { lat: 20.2961, lon: 85.8245, label: 'Bhubaneswar, IN' },
  'asia/calcutta': { lat: 20.2961, lon: 85.8245, label: 'Bhubaneswar, IN' },
  'america/los_angeles': { lat: 34.0522, lon: -118.2437, label: 'Los Angeles' },
  'america/new_york': { lat: 40.7128, lon: -74.0060, label: 'New York' },
  'america/chicago': { lat: 41.8781, lon: -87.6298, label: 'Chicago' },
  'america/denver': { lat: 39.7392, lon: -104.9903, label: 'Denver' },
  'america/toronto': { lat: 43.6532, lon: -79.3832, label: 'Toronto' },
  'europe/london': { lat: 51.5072, lon: -0.1276, label: 'London' },
  'europe/berlin': { lat: 52.5200, lon: 13.4050, label: 'Berlin' },
  'europe/paris': { lat: 48.8566, lon: 2.3522, label: 'Paris' },
  'asia/tokyo': { lat: 35.6762, lon: 139.6503, label: 'Tokyo' },
  'asia/singapore': { lat: 1.3521, lon: 103.8198, label: 'Singapore' },
  'asia/dubai': { lat: 25.2048, lon: 55.2708, label: 'Dubai' },
  'australia/sydney': { lat: -33.8688, lon: 151.2093, label: 'Sydney' }
};

const weatherCache = new Map();
const WEATHER_CACHE_TTL_MS = 15 * 60 * 1000;

app.get('/api/weather/local', asyncRoute(async (req, res) => {
  const rawLat = req.query.lat !== undefined ? Number(req.query.lat) : NaN;
  const rawLon = req.query.lon !== undefined ? Number(req.query.lon) : NaN;
  const tz = String(req.query.tz || '').trim();
  const tzLower = tz.toLowerCase();
  const locationQuery = String(req.query.location || '').trim().toLowerCase();
  const clientHourRaw = req.query.hour !== undefined ? Number(req.query.hour) : NaN;
  const clientHour = Number.isFinite(clientHourRaw) ? ((Math.floor(clientHourRaw) % 24) + 24) % 24 : new Date().getHours();

  let coords = null;
  let sourceType = 'timezone';
  if (Number.isFinite(rawLat) && Number.isFinite(rawLon) && rawLat >= -90 && rawLat <= 90 && rawLon >= -180 && rawLon <= 180) {
    const cleanLabel = String(req.query.label || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 80);
    coords = { lat: rawLat, lon: rawLon, label: cleanLabel || `${rawLat.toFixed(2)}, ${rawLon.toFixed(2)}` };
    sourceType = cleanLabel ? 'manual' : 'gps';
  } else if (OFFICE_COORDS[locationQuery]) {
    coords = OFFICE_COORDS[locationQuery];
    sourceType = 'office';
  } else if (TZ_COORDS[tzLower]) {
    coords = TZ_COORDS[tzLower];
    sourceType = 'timezone';
  } else if (tzLower.includes('/')) {
    const cityPart = tzLower.split('/').pop().replace(/_/g, ' ');
    coords = { lat: 20.2961, lon: 85.8245, label: cityPart.replace(/\b\w/g, c => c.toUpperCase()) };
    if (tzLower.startsWith('america/')) coords = { lat: 37.7749, lon: -122.4194, label: cityPart.replace(/\b\w/g, c => c.toUpperCase()) };
    else if (tzLower.startsWith('europe/')) coords = { lat: 51.5072, lon: -0.1276, label: cityPart.replace(/\b\w/g, c => c.toUpperCase()) };
  } else {
    coords = OFFICE_COORDS.berhampur;
    sourceType = 'default';
  }

  const cacheKey = `weather:local:${coords.lat.toFixed(2)},${coords.lon.toFixed(2)}`;
  const cachedEntry = await cache.get(cacheKey);
  if (cachedEntry) {
    return res.json({ ...cachedEntry, dayPhase: resolveDayPhase(clientHour), cached: true });
  }
  const legacyCached = weatherCache.get(cacheKey);
  if (legacyCached && (Date.now() - legacyCached.fetchedAt) < WEATHER_CACHE_TTL_MS) {
    return res.json({ ...legacyCached.payload, dayPhase: resolveDayPhase(clientHour), cached: true });
  }

  try {
    const data = await weatherBreaker.exec(async () => {
      const apiUrl = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(coords.lat)}&longitude=${encodeURIComponent(coords.lon)}&current=temperature_2m,weather_code,is_day,wind_speed_10m&timezone=auto`;
      const upstream = await fetch(apiUrl, { signal: AbortSignal.timeout(3200), headers: { Accept: 'application/json' } });
      if (!upstream.ok) throw new Error(`Open-Meteo HTTP ${upstream.status}`);
      return upstream.json();
    });
    const current = data && data.current ? data.current : null;
    if (!current) throw new Error('Missing current weather payload');

    const wmoCode = Number(current.weather_code);
    const windKmh = Number(current.wind_speed_10m || 0);
    const tempC = Number.isFinite(Number(current.temperature_2m)) ? Math.round(Number(current.temperature_2m)) : null;
    const condition = mapWmoCodeToCondition(wmoCode, windKmh);
    const description = describeWmoCode(wmoCode);

    // Derive hour from upstream local timestamp if GPS/location timezone differs, else clientHour
    let resolvedHour = clientHour;
    if (typeof current.time === 'string' && current.time.includes('T')) {
      const hh = Number(current.time.split('T')[1].slice(0, 2));
      if (Number.isFinite(hh)) resolvedHour = hh;
    }
    const dayPhase = current.is_day === 0 ? 'night' : resolveDayPhase(resolvedHour);

    const payload = {
      ok: true,
      condition,
      description,
      dayPhase,
      tempC,
      windKmh: Math.round(windKmh),
      isDay: current.is_day !== 0,
      locationLabel: coords.label,
      source: `open-meteo:${sourceType}`,
      fetchedAt: new Date().toISOString()
    };
    weatherCache.set(cacheKey, { fetchedAt: Date.now(), payload });
    await cache.set(cacheKey, payload, WEATHER_CACHE_TTL_MS);
    return res.json(payload);
  } catch (err) {
    const fallback = inferFallbackWeather({ hour: clientHour, timeZone: tz });
    return res.json({
      ok: true,
      condition: fallback.condition,
      description: fallback.description,
      dayPhase: resolveDayPhase(clientHour),
      tempC: fallback.tempC,
      windKmh: 8,
      isDay: clientHour >= 6 && clientHour < 19,
      locationLabel: coords.label,
      source: `fallback:${sourceType}`
    });
  }
}));

const weatherSearchCache = new Map();
const WEATHER_SEARCH_CACHE_TTL_MS = 30 * 60 * 1000;

app.get('/api/weather/search', rateLimit(30, 60 * 1000), asyncRoute(async (req, res) => {
  const q = String(req.query.q || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 80);
  if (q.length < 2) {
    return res.json({ ok: true, results: [] });
  }
  const cacheKey = q.toLowerCase();
  const distCached = await cache.get(`weather:search:${cacheKey}`);
  if (distCached) {
    return res.json({ ok: true, results: distCached, cached: true });
  }
  const cached = weatherSearchCache.get(cacheKey);
  if (cached && (Date.now() - cached.fetchedAt) < WEATHER_SEARCH_CACHE_TTL_MS) {
    return res.json({ ok: true, results: cached.results, cached: true });
  }

  const presetMatches = Object.values(OFFICE_COORDS)
    .filter((entry, idx, arr) => arr.findIndex(other => other.label === entry.label) === idx)
    .filter(entry => entry.label.toLowerCase().includes(cacheKey))
    .map(entry => ({
      label: entry.label,
      city: entry.label,
      region: 'Office Preset',
      country: 'India',
      lat: entry.lat,
      lon: entry.lon
    }));

  try {
    const data = await geoBreaker.exec(async () => {
      const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=en&format=json`;
      const upstream = await fetch(geoUrl, { signal: AbortSignal.timeout(4000), headers: { Accept: 'application/json' } });
      if (!upstream.ok) throw new Error(`Geocoding HTTP ${upstream.status}`);
      return upstream.json();
    });
    const rawResults = Array.isArray(data && data.results) ? data.results : [];
    const seen = new Set(presetMatches.map(item => `${item.lat.toFixed(2)},${item.lon.toFixed(2)}`));
    const remoteResults = [];
    for (const item of rawResults) {
      const lat = Number(item && item.latitude);
      const lon = Number(item && item.longitude);
      const city = String(item && item.name || '').trim().slice(0, 60);
      if (!city || !Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) continue;
      const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const region = String(item && item.admin1 || '').trim().slice(0, 60);
      const country = String(item && item.country || '').trim().slice(0, 60);
      const label = [city, region && region !== city ? region : '', country].filter(Boolean).join(', ').slice(0, 80);
      remoteResults.push({ label, city, region, country, lat: Number(lat.toFixed(4)), lon: Number(lon.toFixed(4)) });
    }
    const results = [...presetMatches, ...remoteResults].slice(0, 6);
    if (weatherSearchCache.size > 200) {
      const oldestKey = weatherSearchCache.keys().next().value;
      if (oldestKey) weatherSearchCache.delete(oldestKey);
    }
    weatherSearchCache.set(cacheKey, { fetchedAt: Date.now(), results });
    await cache.set(`weather:search:${cacheKey}`, results, WEATHER_SEARCH_CACHE_TTL_MS);
    return res.json({ ok: true, results });
  } catch (_) {
    return res.json({ ok: true, results: presetMatches.slice(0, 6), offlineFallback: true });
  }
}));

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
    const { employeeId, storeId, loginType, password, projectId: requestedProjectId } = req.body || {};
    const isStoreLogin = String(loginType || '').toLowerCase() === 'store' || Boolean(storeId && !employeeId);
    const identifier = String(isStoreLogin ? (storeId || employeeId || '') : (employeeId || '')).trim().toLowerCase();
    ensureProjectsState(db);
    if (!identifier) {
      return res.status(400).json({ ok: false, error: isStoreLogin ? 'Please enter your Store ID.' : 'Please enter your Employee ID.' });
    }
    const user = db.users.find(u => {
      const empMatch = u.employeeId && u.employeeId.toLowerCase() === identifier;
      const storeMatch = u.storeId && u.storeId.toLowerCase() === identifier;
      return isStoreLogin ? (u.role === 'Store' && (storeMatch || empMatch)) : (empMatch && u.role !== 'Store');
    });
    if (!user) {
      if (isMaintenanceMode(db)) return res.status(409).json({ ok: false, error: MAINTENANCE_ERROR });
      const wrongPortalMatch = db.users.find(u => (u.employeeId && u.employeeId.toLowerCase() === identifier) || (u.storeId && u.storeId.toLowerCase() === identifier));
      if (wrongPortalMatch && !isStoreLogin && wrongPortalMatch.role === 'Store') {
        return res.status(403).json({ ok: false, error: 'This is a Store ID. Please switch to the Store Login tab to sign in.' });
      }
      if (wrongPortalMatch && isStoreLogin && wrongPortalMatch.role !== 'Store') {
        return res.status(403).json({ ok: false, error: 'This is an Employee ID. Please switch to the User Login tab to sign in.' });
      }
      return res.status(401).json({ ok: false, error: isStoreLogin ? 'Invalid Store ID or password.' : 'Invalid employee ID or password.' });
    }
    const authCheck = await verifyPasswordDetailed(String(password || ''), user);
    if (!authCheck.valid) {
      if (isMaintenanceMode(db)) return res.status(409).json({ ok: false, error: MAINTENANCE_ERROR });
      return res.status(401).json({ ok: false, error: isStoreLogin ? 'Invalid Store ID or password.' : 'Invalid employee ID or password.' });
    }
    const upgradedHashes = authCheck.needsRehash ? await makePasswordHash(String(password || '')) : null;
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
    const isStoreAccount = user.role === 'Store';
    const cleanedProjectId = typeof requestedProjectId === 'string' ? requestedProjectId.trim() : '';
    let selectedProject = null;
    if (!isStoreAccount) {
      if (cleanedProjectId) {
        const candidate = db.projects.find(p => p && p.id === cleanedProjectId && p.status === 'active') || null;
        if (candidate && userCanAccessProject(user, candidate)) {
          selectedProject = candidate;
        }
      }
      if (!selectedProject && user.lastActiveProjectId) {
        const lastProj = db.projects.find(p => p && p.id === user.lastActiveProjectId && p.status === 'active') || null;
        if (lastProj && userCanAccessProject(user, lastProj)) {
          selectedProject = lastProj;
        }
      }
      if (!selectedProject) {
        selectedProject = resolveSessionProject(db, null, user);
      }
      if (!selectedProject) {
        return res.status(403).json({ ok: false, error: 'Your account is not assigned to any active project yet. Please contact an Admin.' });
      }
    }
    const oldSession = getSession(req, db);
    const token = crypto.randomBytes(32).toString('base64url');
    const tokenHash = hashToken(token);
    const mutateKeys = upgradedHashes ? ['users', 'sessions', 'pushSubscriptions'] : ['sessions', 'pushSubscriptions'];
    const { db: latestDb, outcome } = await mutateDB(async latest => {
      ensureProjectsState(latest);
      const currentUser = latest.users.find(u => u.id === user.id);
      if (!currentUser) return { skipWrite: true, status: 401, error: isStoreLogin ? 'Invalid Store ID or password.' : 'Invalid employee ID or password.' };
      if (currentUser.passwordHash !== user.passwordHash && !await verifyPassword(String(password || ''), currentUser)) {
        return { skipWrite: true, status: 401, error: isStoreLogin ? 'Invalid Store ID or password.' : 'Invalid employee ID or password.' };
      }
      if (upgradedHashes) Object.assign(currentUser, upgradedHashes);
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
      let targetProjId = null;
      if (currentUser.role !== 'Store') {
        const targetProj = latest.projects.find(p => p && p.id === selectedProject.id);
        const resolved = (targetProj && userCanAccessProject(currentUser, targetProj))
          ? targetProj
          : resolveSessionProject(latest, null, currentUser);
        if (!resolved) {
          return { skipWrite: true, status: 403, error: 'Your account is not assigned to any active project yet. Please contact an Admin.' };
        }
        targetProjId = resolved.id;
      }
      if (oldSession) unbindPushSession(latest, oldSession.session.tokenHash);
      latest.sessions = latest.sessions.filter(s => Date.parse(s.expiresAt) > Date.now() && (!oldSession || s.tokenHash !== oldSession.session.tokenHash));
      prunePushSubscriptions(latest, Date.now());
      latest.sessions.push({
        tokenHash,
        userId: currentUser.id,
        accountType: currentUser.role === 'Store' ? 'store' : 'user',
        activeProjectId: targetProjId,
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString()
      });
      return { currentUser, activeProjectId: targetProjId || '' };
    }, { keys: mutateKeys });
    if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
    setSessionCookie(res, token);
    return res.json({ ok: true, user: publicUser(outcome.currentUser), state: publicState(latestDb, outcome.currentUser, outcome.activeProjectId || null) });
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
// MICROSOFT AUTHENTICATOR (TOTP RFC 6238), FORGOT PASSWORD & QR SIGN-IN
// =========================================================================
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const TOTP_PERIOD_SEC = 30;
const MS_AUTH_ISSUER = 'FiberOps';
const QR_LOGIN_TTL_MS = 2 * 60 * 1000;
const QR_MAX_CHALLENGES = 500;
const globalAuthStore = globalThis;
if (!globalAuthStore.__fiberopsQrChallenges) globalAuthStore.__fiberopsQrChallenges = new Map();
const qrLoginChallenges = globalAuthStore.__fiberopsQrChallenges;

let cachedTotpKey = null;
let warnedEphemeralTotpKey = false;
function getTotpEncryptionKey() {
  if (cachedTotpKey) return cachedTotpKey;
  let envSeed = String(process.env.TOTP_ENC_KEY || '').trim();
  if (!envSeed) {
    if (!warnedEphemeralTotpKey) {
      warnedEphemeralTotpKey = true;
      console.warn('[MS Auth] TOTP_ENC_KEY is not set; using an ephemeral key for this server session. Set TOTP_ENC_KEY in Secrets so bound Authenticator apps survive restarts.');
    }
    envSeed = crypto.randomBytes(32).toString('hex');
  }
  cachedTotpKey = crypto.createHash('sha256').update(`fiberops-totp-key:${envSeed}`).digest();
  return cachedTotpKey;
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

function base32Encode(buf) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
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

function verifyTotpCode(base32Secret, rawCode, lastStep = -1, windowSteps = 1) {
  const cleanCode = String(rawCode || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleanCode)) return { ok: false, step: -1 };
  if (!base32Secret) return { ok: false, step: -1 };
  const currentStep = Math.floor(Date.now() / 1000 / TOTP_PERIOD_SEC);
  const supplied = Buffer.from(cleanCode, 'utf8');
  for (let delta = -windowSteps; delta <= windowSteps; delta += 1) {
    const step = currentStep + delta;
    if (step < 0 || (Number.isInteger(lastStep) && step <= lastStep)) continue;
    const expected = totpCodeForStep(base32Secret, step);
    if (!expected) continue;
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (expectedBuf.length === supplied.length && crypto.timingSafeEqual(expectedBuf, supplied)) {
      return { ok: true, step };
    }
  }
  return { ok: false, step: -1 };
}

function pruneQrChallenges() {
  const now = Date.now();
  for (const [token, entry] of qrLoginChallenges.entries()) {
    if (!entry || entry.expiresAt <= now) qrLoginChallenges.delete(token);
  }
  while (qrLoginChallenges.size >= QR_MAX_CHALLENGES) {
    const oldestKey = qrLoginChallenges.keys().next().value;
    if (!oldestKey) break;
    qrLoginChallenges.delete(oldestKey);
  }
}

app.post('/api/auth/ms-auth/setup', requireAuth, rateLimit(15, 15 * 60 * 1000), asyncRoute(async (req, res) => {
  const targetId = req.body && typeof req.body.userId === 'string' && req.auth.user.role === 'Admin'
    ? req.body.userId.trim()
    : req.auth.user.id;
  const secret = base32Encode(crypto.randomBytes(20));
  const encrypted = encryptTotpSecret(secret);
  const { outcome } = await mutateDB(latest => {
    const target = (latest.users || []).find(u => u && u.id === targetId);
    if (!target) return { skipWrite: true, status: 404, error: 'Account not found.' };
    if (req.auth.user.role !== 'Admin' && target.id !== req.auth.user.id) {
      return { skipWrite: true, status: 403, error: 'Not allowed to configure another user.' };
    }
    target.totpPendingSecretEnc = encrypted;
    return { target };
  }, { keys: ['users'] });
  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
  const accountLabel = `${MS_AUTH_ISSUER}:${outcome.target.employeeId || outcome.target.name}`;
  const otpauthUri = `otpauth://totp/${encodeURIComponent(accountLabel)}?secret=${secret}&issuer=${encodeURIComponent(MS_AUTH_ISSUER)}&algorithm=SHA1&digits=6&period=${TOTP_PERIOD_SEC}`;
  const qrSvg = await QRCode.toString(otpauthUri, {
    type: 'svg', errorCorrectionLevel: 'M', margin: 2, width: 220,
    color: { dark: '#0f1c30', light: '#ffffff' }
  });
  return res.json({
    ok: true,
    userId: outcome.target.id,
    employeeId: outcome.target.employeeId,
    manualKey: secret,
    otpauthUri,
    qrSvg,
    issuer: MS_AUTH_ISSUER
  });
}));

app.post('/api/auth/ms-auth/verify', requireAuth, rateLimit(20, 15 * 60 * 1000), asyncRoute(async (req, res) => {
  const code = String((req.body && req.body.code) || '').trim();
  const targetId = req.body && typeof req.body.userId === 'string' && req.auth.user.role === 'Admin'
    ? req.body.userId.trim()
    : req.auth.user.id;
  if (!/^\d{6}$/.test(code.replace(/\s+/g, ''))) {
    return res.status(400).json({ ok: false, error: 'Enter the 6-digit code shown in Microsoft Authenticator.' });
  }
  const { db, outcome } = await mutateDB(latest => {
    const target = (latest.users || []).find(u => u && u.id === targetId);
    if (!target) return { skipWrite: true, status: 404, error: 'Account not found.' };
    if (req.auth.user.role !== 'Admin' && target.id !== req.auth.user.id) {
      return { skipWrite: true, status: 403, error: 'Not allowed to verify another user.' };
    }
    if (!target.totpPendingSecretEnc) {
      return { skipWrite: true, status: 400, error: 'Start Authenticator setup first to generate a QR code.' };
    }
    const secret = decryptTotpSecret(target.totpPendingSecretEnc);
    const check = verifyTotpCode(secret, code, -1, 1);
    if (!check.ok) {
      return { skipWrite: true, status: 401, error: 'Invalid or expired 6-digit code. Check the time on your phone and try again.' };
    }
    target.totpSecretEnc = target.totpPendingSecretEnc;
    delete target.totpPendingSecretEnc;
    target.totpLastStep = check.step;
    target.msAuthBoundAt = new Date().toISOString();
    appendActivity(latest, req.auth.user, 'Authenticator Connected', 'Security', `${target.name} (${target.employeeId})`, 'Unbound', 'Microsoft Authenticator Bound', '', 'Microsoft Authenticator 6-digit TOTP verified and activated.');
    return { target };
  }, { keys: ['users', 'activityLogs'] });
  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
  emitStateSync(db);
  return res.json({
    ok: true,
    user: publicUser(outcome.target),
    state: publicState(db, req.auth.user, req.auth.session.activeProjectId)
  });
}));

app.post('/api/auth/ms-auth/disconnect', requireAuth, rateLimit(15, 15 * 60 * 1000), asyncRoute(async (req, res) => {
  const { db, outcome } = await mutateDB(latest => {
    const target = (latest.users || []).find(u => u && u.id === req.auth.user.id);
    if (!target) return { skipWrite: true, status: 404, error: 'Account not found.' };
    const hadAuth = Boolean(target.totpSecretEnc || target.totpPendingSecretEnc);
    delete target.totpSecretEnc;
    delete target.totpPendingSecretEnc;
    delete target.totpLastStep;
    delete target.msAuthBoundAt;
    if (hadAuth) {
      appendActivity(latest, req.auth.user, 'Authenticator Disconnected', 'Security', `${target.name} (${target.employeeId})`, 'Microsoft Authenticator Bound', 'Unbound', '', 'Employee disconnected Microsoft Authenticator from Profile.');
    }
    return { target };
  }, { keys: ['users', 'activityLogs'] });
  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
  emitStateSync(db);
  return res.json({
    ok: true,
    user: publicUser(outcome.target),
    state: publicState(db, req.auth.user, req.auth.session.activeProjectId)
  });
}));

app.post('/api/auth/ms-auth/login', rateLimit(12, 15 * 60 * 1000), asyncRoute(async (req, res) => {
  await syncDBIfStale();
  const db = readDB();
  ensureProjectsState(db);
  const employeeId = String((req.body && req.body.employeeId) || '').trim();
  const code = String((req.body && req.body.code) || '').replace(/\s+/g, '');
  const requestedProjectId = typeof (req.body && req.body.projectId) === 'string' ? req.body.projectId.trim() : '';
  if (!/^\d{6}$/.test(code)) {
    return res.status(400).json({ ok: false, error: 'Enter the 6-digit code from Microsoft Authenticator.' });
  }
  const candidates = employeeId
    ? db.users.filter(u => u && u.employeeId && u.employeeId.toLowerCase() === employeeId.toLowerCase() && u.totpSecretEnc)
    : db.users.filter(u => u && u.totpSecretEnc);
  let matchedUser = null;
  let matchedStep = -1;
  for (const user of candidates) {
    const secret = decryptTotpSecret(user.totpSecretEnc);
    const check = verifyTotpCode(secret, code, Number.isInteger(user.totpLastStep) ? user.totpLastStep : -1, 1);
    if (check.ok) {
      if (matchedUser) {
        return res.status(409).json({ ok: false, error: 'Enter your Employee ID along with the 6-digit code to sign in.' });
      }
      matchedUser = user;
      matchedStep = check.step;
    }
  }
  if (!matchedUser) {
    return res.status(401).json({ ok: false, error: employeeId ? 'Invalid Employee ID or Authenticator code (or Authenticator not set up).' : 'No bound Microsoft Authenticator account matched that code.' });
  }
  if (isMaintenanceMode(db) && matchedUser.role !== 'Admin') {
    return res.status(409).json({ ok: false, error: MAINTENANCE_ERROR });
  }
  if (matchedUser.enabled === false) {
    return res.status(403).json({ ok: false, error: 'Your login access is paused or pending approval. Contact an Administrator.' });
  }
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashToken(token);
  const oldSession = getSession(req, db);
  const { db: latestDb, outcome } = await mutateDB(latest => {
    ensureProjectsState(latest);
    const target = (latest.users || []).find(u => u && u.id === matchedUser.id);
    if (!target || !target.totpSecretEnc) return { skipWrite: true, status: 401, error: 'Invalid Authenticator code.' };
    if (Number.isInteger(target.totpLastStep) && matchedStep <= target.totpLastStep) {
      return { skipWrite: true, status: 401, error: 'That 6-digit code was already used. Wait for the next code.' };
    }
    let targetProj = requestedProjectId
      ? latest.projects.find(p => p && p.id === requestedProjectId && p.status === 'active')
      : null;
    if (targetProj && !userCanAccessProject(target, targetProj)) {
      return { skipWrite: true, status: 403, error: `You do not have access to ${targetProj.name}.` };
    }
    if (!targetProj) targetProj = resolveSessionProject(latest, null, target);
    if (!targetProj) return { skipWrite: true, status: 403, error: 'Your account is not assigned to an active project yet.' };
    target.totpLastStep = matchedStep;
    if (oldSession) unbindPushSession(latest, oldSession.session.tokenHash);
    latest.sessions = (latest.sessions || []).filter(s => Date.parse(s.expiresAt) > Date.now() && (!oldSession || s.tokenHash !== oldSession.session.tokenHash));
    latest.sessions.push({
      tokenHash,
      userId: target.id,
      activeProjectId: targetProj.id,
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString()
    });
    return { target, activeProjectId: targetProj.id };
  }, { keys: ['users', 'sessions', 'pushSubscriptions'] });
  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
  setSessionCookie(res, token);
  return res.json({ ok: true, user: publicUser(outcome.target), state: publicState(latestDb, outcome.target, outcome.activeProjectId) });
}));

app.post('/api/auth/forgot-password/check', rateLimit(15, 15 * 60 * 1000), asyncRoute(async (req, res) => {
  await syncDBIfStale();
  const db = readDB();
  const employeeId = String((req.body && req.body.employeeId) || '').trim();
  if (!employeeId) {
    return res.status(400).json({ ok: false, error: 'Enter your Employee ID first.' });
  }
  const user = (db.users || []).find(u => u && u.employeeId && u.employeeId.toLowerCase() === employeeId.toLowerCase());
  const bound = Boolean(user && user.totpSecretEnc);
  return res.json({
    ok: true,
    authenticatorBound: bound,
    message: bound
      ? 'Microsoft Authenticator is connected. Enter your current 6-digit code and choose a new password.'
      : 'Microsoft Authenticator is not linked to this Employee ID. Please contact an Administrator to reset your password.'
  });
}));

app.post('/api/auth/forgot-password/reset', rateLimit(10, 15 * 60 * 1000), asyncRoute(async (req, res) => {
  await syncDBIfStale();
  const employeeId = String((req.body && req.body.employeeId) || '').trim();
  const code = String((req.body && req.body.code) || '').replace(/\s+/g, '');
  const newPassword = String((req.body && req.body.newPassword) || '');
  if (!employeeId) return res.status(400).json({ ok: false, error: 'Employee ID is required.' });
  if (!/^\d{6}$/.test(code)) return res.status(400).json({ ok: false, error: 'Enter a valid 6-digit Authenticator code.' });

  const dbCheck = readDB();
  const candidate = (dbCheck.users || []).find(u => u && u.employeeId && u.employeeId.toLowerCase() === employeeId.toLowerCase());
  if (!candidate || !candidate.totpSecretEnc) {
    return res.status(401).json({ ok: false, error: 'Authenticator is not bound for this account. Contact an Administrator.' });
  }
  const secret = decryptTotpSecret(candidate.totpSecretEnc);
  const check = verifyTotpCode(secret, code, Number.isInteger(candidate.totpLastStep) ? candidate.totpLastStep : -1, 1);
  if (!check.ok) {
    return res.status(401).json({ ok: false, error: 'Invalid, expired, or already-used 6-digit code.' });
  }
  const pwErr = passwordValidationError(newPassword);
  if (pwErr) return res.status(400).json({ ok: false, error: pwErr });
  if (candidate.enabled === false) {
    return res.status(403).json({ ok: false, error: 'Your login access is paused. Contact an Administrator.' });
  }

  const hashes = await makePasswordHash(newPassword);
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashToken(token);
  const { db: latestDb, outcome } = await mutateDB(latest => {
    ensureProjectsState(latest);
    const target = (latest.users || []).find(u => u && u.id === candidate.id);
    if (!target || !target.totpSecretEnc) return { skipWrite: true, status: 401, error: 'Authenticator is not bound for this account.' };
    if (Number.isInteger(target.totpLastStep) && check.step <= target.totpLastStep) {
      return { skipWrite: true, status: 401, error: 'That 6-digit code was already used. Wait for the next code.' };
    }
    const targetProj = resolveSessionProject(latest, null, target);
    Object.assign(target, hashes);
    target.mustChangePassword = false;
    target.totpLastStep = check.step;
    // Revoke all previous sessions for this user after password reset
    latest.sessions = (latest.sessions || []).filter(s => s && s.userId !== target.id && Date.parse(s.expiresAt) > Date.now());
    if (targetProj) {
      latest.sessions.push({
        tokenHash,
        userId: target.id,
        activeProjectId: targetProj.id,
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString()
      });
    }
    appendActivity(latest, target, 'Password Reset (Authenticator)', 'Security', `${target.name} (${target.employeeId})`, 'Old password', 'Updated', '', 'Self-service password reset verified via Microsoft Authenticator; all previous sessions revoked.');
    return { target, activeProjectId: targetProj ? targetProj.id : DEFAULT_PROJECT_ID };
  }, { keys: ['users', 'sessions', 'activityLogs'] });
  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
  setSessionCookie(res, token);
  emitStateSync(latestDb);
  return res.json({
    ok: true,
    user: publicUser(outcome.target),
    state: publicState(latestDb, outcome.target, outcome.activeProjectId),
    message: 'Password updated and you are now signed in.'
  });
}));

app.post('/api/auth/qr/create', rateLimit(20, 10 * 60 * 1000), asyncRoute(async (req, res) => {
  pruneQrChallenges();
  const token = crypto.randomBytes(24).toString('base64url');
  const projectId = typeof (req.body && req.body.projectId) === 'string' ? req.body.projectId.trim().slice(0, 120) : '';
  const expiresAt = Date.now() + QR_LOGIN_TTL_MS;
  const entry = {
    status: 'pending',
    projectId,
    approvedUserId: '',
    approvedProjectId: '',
    createdAt: Date.now(),
    expiresAt
  };
  qrLoginChallenges.set(token, entry);
  await cache.set(`qr:${token}`, entry, QR_LOGIN_TTL_MS);
  const baseUrl = installBaseUrl(req);
  const approveUrl = `${baseUrl}/qr-login?token=${encodeURIComponent(token)}`;
  const qrSvg = await QRCode.toString(approveUrl, {
    type: 'svg', errorCorrectionLevel: 'M', margin: 2, width: 220,
    color: { dark: '#0f1c30', light: '#ffffff' }
  });
  return res.json({ ok: true, token, approveUrl, qrSvg, expiresAt });
}));

app.get('/api/auth/qr/status', rateLimit(120, 5 * 60 * 1000), asyncRoute(async (req, res) => {
  pruneQrChallenges();
  const token = String(req.query.token || '').trim();
  const entry = token ? ((await cache.get(`qr:${token}`)) || qrLoginChallenges.get(token)) : null;
  if (!entry || entry.expiresAt <= Date.now()) {
    if (token) {
      qrLoginChallenges.delete(token);
      await cache.del(`qr:${token}`);
    }
    return res.json({ ok: true, status: 'expired' });
  }
  if (entry.status !== 'approved' || !entry.approvedUserId) {
    return res.json({ ok: true, status: 'pending', expiresAt: entry.expiresAt });
  }
  qrLoginChallenges.delete(token); // Single-use
  await cache.del(`qr:${token}`);
  await syncDBIfStale();
  const sessionToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashToken(sessionToken);
  const { db: latestDb, outcome } = await mutateDB(latest => {
    ensureProjectsState(latest);
    const target = (latest.users || []).find(u => u && u.id === entry.approvedUserId && u.enabled !== false);
    if (!target) return { skipWrite: true, status: 403, error: 'Approving account is no longer active.' };
    if (isMaintenanceMode(latest) && target.role !== 'Admin') {
      return { skipWrite: true, status: 409, error: MAINTENANCE_ERROR };
    }
    const targetProj = latest.projects.find(p => p && p.id === entry.approvedProjectId && p.status === 'active') || resolveSessionProject(latest, null, target);
    if (!targetProj) return { skipWrite: true, status: 403, error: 'No active project assigned.' };
    latest.sessions = (latest.sessions || []).filter(s => Date.parse(s.expiresAt) > Date.now());
    latest.sessions.push({
      tokenHash,
      userId: target.id,
      activeProjectId: targetProj.id,
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString()
    });
    return { target, activeProjectId: targetProj.id };
  }, { keys: ['sessions'] });
  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, status: 'error', error: outcome.error });
  setSessionCookie(res, sessionToken);
  return res.json({ ok: true, status: 'approved', user: publicUser(outcome.target), state: publicState(latestDb, outcome.target, outcome.activeProjectId) });
}));

app.post('/api/auth/qr/approve', requireAuth, rateLimit(20, 10 * 60 * 1000), asyncRoute(async (req, res) => {
  pruneQrChallenges();
  const token = String((req.body && req.body.token) || '').trim();
  const entry = token ? ((await cache.get(`qr:${token}`)) || qrLoginChallenges.get(token)) : null;
  if (!entry || entry.expiresAt <= Date.now()) {
    if (token) {
      qrLoginChallenges.delete(token);
      await cache.del(`qr:${token}`);
    }
    return res.status(410).json({ ok: false, error: 'This QR login code has expired. Refresh the QR code on your computer and try again.' });
  }
  const db = req.auth.db;
  ensureProjectsState(db);
  if (isMaintenanceMode(db) && req.auth.user.role !== 'Admin') {
    return res.status(409).json({ ok: false, error: MAINTENANCE_ERROR });
  }
  let targetProj = entry.projectId
    ? db.projects.find(p => p && p.id === entry.projectId && p.status === 'active')
    : null;
  if (!targetProj || !userCanAccessProject(req.auth.user, targetProj)) {
    targetProj = resolveSessionProject(db, req.auth.session, req.auth.user);
  }
  if (!targetProj) return res.status(403).json({ ok: false, error: 'You do not have access to an active project.' });
  const updated = {
    ...entry,
    status: 'approved',
    approvedUserId: req.auth.user.id,
    approvedProjectId: targetProj.id
  };
  qrLoginChallenges.set(token, updated);
  await cache.set(`qr:${token}`, updated, Math.max(5000, updated.expiresAt - Date.now()));
  return res.json({ ok: true, message: 'Sign-in approved! Your computer will open FiberOps automatically.' });
}));

// =========================================================================
// LINKEDIN OAUTH 2.0 (Sign-In, Pending Signup, Account Linking)
// =========================================================================
function setOAuthStateCookie(res, nonce) {
  setSecureHttpCookie(res, OAUTH_STATE_COOKIE, nonce, {
    maxAgeSeconds: 600,
    path: '/auth/callback',
    nodeEnv: process.env.NODE_ENV
  });
}

function clearOAuthStateCookie(res) {
  setSecureHttpCookie(res, OAUTH_STATE_COOKIE, '', {
    maxAgeSeconds: 0,
    path: '/auth/callback',
    nodeEnv: process.env.NODE_ENV
  });
}

function uniqueEmployeeIdFromOAuth(users, email, seed) {
  const prefix = 'LN';
  const local = String(email || '').split('@')[0].replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 8) || 'USER';
  const existing = new Set((Array.isArray(users) ? users : []).map(u => String(u && u.employeeId || '').toUpperCase()));
  for (let i = 0; i < 20; i += 1) {
    const suffix = i === 0 ? crypto.randomBytes(2).toString('hex').toUpperCase() : crypto.randomBytes(3).toString('hex').toUpperCase();
    const candidate = `${prefix}-${local}-${suffix}`.slice(0, 32);
    if (!existing.has(candidate)) return candidate;
  }
  return `${prefix}-${String(seed || crypto.randomBytes(4).toString('hex')).replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 12)}`;
}

app.get('/api/auth/oauth/providers', (req, res) => {
  res.json({ ok: true, providers: getConfiguredOAuthProviders(req) });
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
      error: `${provider.label} sign-in is not configured yet. Add ${provider.clientIdEnv} and ${provider.clientSecretEnv} in Settings > Secrets.`
    });
  }
  const redirectUri = getOAuthRedirectUriForRequest(providerId, req);
  if (!redirectUri) {
    return res.status(400).json({ ok: false, error: 'Application URL (APP_URL or PUBLIC_APP_URL) is not configured for LinkedIn redirect URI.' });
  }
  const mode = req.query.mode === 'link' ? 'link' : req.query.mode === 'signup' ? 'signup' : 'login';
  let linkUserId = '';
  if (mode === 'link') {
    const db = readDB();
    const auth = getSession(req, db);
    if (!auth) {
      return res.status(401).json({ ok: false, error: 'Sign in first to link your LinkedIn account.' });
    }
    linkUserId = auth.user.id;
  }
  const projectId = typeof req.query.projectId === 'string' ? req.query.projectId.trim().slice(0, 120) : '';
  const { state, nonce } = createOAuthState({ provider: providerId, mode, linkUserId, projectId, redirectUri });
  setOAuthStateCookie(res, nonce);

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: provider.scope,
    state
  });
  return res.json({ ok: true, provider: providerId, redirectUri, url: `${provider.authorizeUrl}?${params.toString()}` });
});

function sendOAuthCallback(res, statusCode, success, details = {}) {
  const cspNonce = crypto.randomBytes(16).toString('base64');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader(
    'Content-Security-Policy',
    `default-src 'none'; script-src 'nonce-${cspNonce}'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'self' https://aistudio.google.com https://*.google.com https://*.run.app`
  );
  return res.status(statusCode).type('html').send(renderOAuthCallbackHtml(success, { ...details, cspNonce }));
}

app.get(['/auth/callback/:provider', '/auth/callback/:provider/'], asyncRoute(async (req, res) => {
  const providerId = String(req.params.provider || '').trim().toLowerCase();
  const provider = OAUTH_PROVIDERS[providerId];
  const cookies = parseCookies(req.headers.cookie || '');
  const stateNonce = cookies[OAUTH_STATE_COOKIE] || '';
  clearOAuthStateCookie(res);

  if (!provider) {
    return sendOAuthCallback(res, 400, false, { error: 'Unsupported OAuth provider.' });
  }
  const oauthError = typeof req.query.error === 'string' ? req.query.error.trim().slice(0, 120) : '';
  const oauthErrorDesc = typeof req.query.error_description === 'string' ? req.query.error_description.trim().slice(0, 240) : '';
  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const stateParam = typeof req.query.state === 'string' ? req.query.state : '';

  const stateEntry = oauthError || !code ? null : consumeOAuthState(stateParam, stateNonce, providerId);
  const fallbackRedirectUri = getOAuthRedirectUriForRequest(providerId, req);
  if (!stateEntry) {
    const friendlyErr = oauthError || oauthErrorDesc
      ? formatOAuthErrorMessage(oauthError, oauthErrorDesc, provider.label, fallbackRedirectUri)
      : 'Invalid or expired sign-in state. Please try again.';
    return sendOAuthCallback(res, 400, false, {
      provider: providerId,
      error: friendlyErr
    });
  }

  const clientId = String(process.env[provider.clientIdEnv] || '').trim();
  const clientSecret = String(process.env[provider.clientSecretEnv] || '').trim();
  if (!clientId || !clientSecret) {
    return sendOAuthCallback(res, 500, false, {
      provider: providerId,
      error: `${provider.label} credentials are not configured on the server.`
    });
  }

  const effectiveRedirectUri = stateEntry.redirectUri || fallbackRedirectUri || getOAuthRedirectUri(providerId);
  try {
    const tokenResp = await oauthBreaker.exec(() => fetch(provider.tokenUrl, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: effectiveRedirectUri,
        client_id: clientId,
        client_secret: clientSecret
      }),
      signal: AbortSignal.timeout(15000)
    }));
    const tokenData = await tokenResp.json().catch(() => ({}));
    if (!tokenResp.ok || !tokenData.access_token) {
      const errCode = String(tokenData.error || `http_${tokenResp.status}`);
      const errDesc = String(tokenData.error_description || '');
      console.error(`OAuth ${providerId} token exchange failed`, { status: tokenResp.status, error: errCode, description: errDesc.slice(0, 200), redirectUri: effectiveRedirectUri });
      const friendly = new Error(formatOAuthErrorMessage(errCode, errDesc, provider.label, effectiveRedirectUri));
      friendly.isPublicOAuthError = true;
      throw friendly;
    }

    const userInfoResp = await oauthBreaker.exec(() => fetch(provider.userInfoUrl, {
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
        Accept: 'application/json'
      },
      signal: AbortSignal.timeout(15000)
    }));
    const rawProfile = await userInfoResp.json().catch(() => ({}));
    if (!userInfoResp.ok) {
      console.error(`OAuth ${providerId} userinfo failed`, { status: userInfoResp.status, message: String(rawProfile.message || rawProfile.error || '').slice(0, 200) });
      const friendly = new Error(`Could not load your ${provider.label} profile (HTTP ${userInfoResp.status}). Verify OpenID Connect is enabled in your LinkedIn app.`);
      friendly.isPublicOAuthError = true;
      throw friendly;
    }
    const profile = normalizeOAuthProfile(providerId, rawProfile);
    if (!profile.providerUserId) {
      const friendly = new Error(`Missing user identifier from ${provider.label}.`);
      friendly.isPublicOAuthError = true;
      throw friendly;
    }

    const oldSession = getSession(req, readDB());
    const sessionToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = hashToken(sessionToken);
    const now = new Date().toISOString();
    const existingDbSnapshot = readDB();
    const hasExistingOAuthMatch = (Array.isArray(existingDbSnapshot.oauthIdentities) ? existingDbSnapshot.oauthIdentities : []).some(
      i => i && i.provider === providerId && i.providerUserId === profile.providerUserId
    ) || Boolean(profile.email && profile.emailVerified !== false && (existingDbSnapshot.users || []).some(
      u => u && typeof u.email === 'string' && u.email.trim().toLowerCase() === profile.email
    ));
    const signupHashes = (stateEntry.mode === 'link' || hasExistingOAuthMatch)
      ? null
      : await makePasswordHash(crypto.randomBytes(16).toString('base64url'));

    const { db: latestDb, outcome } = await mutateDB(latest => {
      ensureProjectsState(latest);
      if (!Array.isArray(latest.oauthIdentities)) latest.oauthIdentities = [];
      const existingIdent = latest.oauthIdentities.find(
        i => i && i.provider === providerId && i.providerUserId === profile.providerUserId
      );

      if (stateEntry.mode === 'link' && stateEntry.linkUserId) {
        const targetUser = (latest.users || []).find(u => u && u.id === stateEntry.linkUserId);
        if (!targetUser) return { skipWrite: true, status: 404, error: 'Account not found.' };
        if (existingIdent && existingIdent.userId !== targetUser.id) {
          return { skipWrite: true, status: 409, error: 'This LinkedIn account is already linked to another user.' };
        }
        if (existingIdent) {
          existingIdent.email = profile.email || existingIdent.email;
          existingIdent.displayName = profile.name || existingIdent.displayName;
          existingIdent.avatarUrl = profile.avatarUrl || existingIdent.avatarUrl;
          existingIdent.linkedAt = now;
        } else {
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
        targetUser.linkedinId = profile.providerUserId;
        targetUser.linkedinName = profile.name;
        if (!targetUser.name && profile.name) targetUser.name = profile.name;
        if (!targetUser.initials && profile.initials) targetUser.initials = profile.initials;
        return { mode: 'linked', email: profile.email };
      }

      let matchedUser = null;
      if (existingIdent) {
        matchedUser = (latest.users || []).find(u => u && u.id === existingIdent.userId) || null;
      }
      if (!matchedUser && profile.email && profile.emailVerified !== false) {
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
        matchedUser.linkedinId = profile.providerUserId;
        matchedUser.linkedinName = profile.name;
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

      if (!latest.users.length) {
        return { skipWrite: true, status: 409, error: 'Initial administrator setup has not been completed yet.' };
      }
      if (isMaintenanceMode(latest)) {
        return { skipWrite: true, status: 409, error: MAINTENANCE_ERROR };
      }
      if (!signupHashes) {
        return { skipWrite: true, status: 409, error: 'Please retry LinkedIn sign-in to complete account creation.' };
      }
      const empId = uniqueEmployeeIdFromOAuth(latest.users, profile.email, profile.providerUserId);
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
        linkedinId: profile.providerUserId,
        linkedinName: profile.name,
        createdAt: now,
        ...signupHashes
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
        'New LinkedIn Application',
        'Revoked (Pending Approval)',
        '',
        `Joined via LinkedIn${profile.email ? ` (${profile.email})` : ''} · LinkedIn ID: ${profile.providerUserId}. Pending Admin approval.`
      );
      return {
        mode: 'pending_approval',
        email: profile.email,
        employeeId: newUser.employeeId,
        message: `Application created via LinkedIn (${newUser.employeeId}). An Admin must approve your account before signing in.`
      };
    });

    if (outcome.skipWrite) {
      return sendOAuthCallback(res, outcome.status || 400, false, {
        provider: providerId,
        error: outcome.error
      });
    }
    if (outcome.mode === 'signed_in') {
      setSessionCookie(res, sessionToken);
      emitStateSync(latestDb);
      return sendOAuthCallback(res, 200, true, {
        status: 'signed_in',
        provider: providerId
      });
    }
    emitStateSync(latestDb);
    return sendOAuthCallback(res, 200, true, {
      status: outcome.mode,
      provider: providerId,
      email: outcome.email || '',
      employeeId: outcome.employeeId || '',
      message: outcome.message || ''
    });
  } catch (err) {
    console.error(`OAuth ${providerId} callback error:`, err && err.message ? err.message : err);
    return sendOAuthCallback(res, 500, false, {
      provider: providerId,
      error: (err && err.isPublicOAuthError && err.message)
        ? err.message
        : `${provider.label} sign-in failed. Please verify the Redirect URL (${effectiveRedirectUri}) and credentials in LinkedIn Developer Portal.`
    });
  }
}));

app.get('/api/profile/oauth-identities', requireAuth, (req, res) => {
  const db = readDB();
  const list = (Array.isArray(db.oauthIdentities) ? db.oauthIdentities : [])
    .filter(item => item && item.userId === req.auth.user.id)
    .map(publicOAuthIdentity)
    .filter(Boolean);
  res.json({ ok: true, identities: list, providers: getConfiguredOAuthProviders(req) });
});

app.delete('/api/profile/oauth-identities/:provider', requireAuth, asyncRoute(async (req, res) => {
  const providerId = String(req.params.provider || '').trim().toLowerCase();
  if (!OAUTH_PROVIDERS[providerId]) {
    return res.status(400).json({ ok: false, error: 'Unsupported provider.' });
  }
  const removeEmail = req.query.removeEmail === '1' || Boolean(req.body && req.body.removeEmail === true);
  const { db, outcome } = await mutateDB(latest => {
    const before = Array.isArray(latest.oauthIdentities) ? latest.oauthIdentities.length : 0;
    latest.oauthIdentities = (Array.isArray(latest.oauthIdentities) ? latest.oauthIdentities : []).filter(
      item => !(item && item.userId === req.auth.user.id && item.provider === providerId)
    );
    const targetUser = (latest.users || []).find(u => u && u.id === req.auth.user.id);
    if (targetUser) {
      if (providerId === 'linkedin') {
        delete targetUser.linkedinId;
        delete targetUser.linkedinName;
      }
      if (removeEmail && targetUser.email) {
        const previousEmail = targetUser.email;
        targetUser.email = '';
        appendActivity(latest, targetUser, 'Email Delinked', 'Users', `${targetUser.name} (${targetUser.employeeId})`, previousEmail, 'Not connected', '', 'Connected email delinked along with LinkedIn.');
      }
    }
    return { removed: latest.oauthIdentities.length < before, user: targetUser };
  }, { keys: ['oauthIdentities', 'users', 'activityLogs'] });
  emitStateSync(db);
  res.json({ ok: true, removed: Boolean(outcome.removed), state: publicState(db, outcome.user || req.auth.user) });
}));

function validateEmailAddressInput(rawEmail) {
  if (typeof rawEmail !== 'string') return { ok: false, error: 'Email address must be text.' };
  const cleaned = rawEmail.trim().toLowerCase();
  if (!cleaned) return { ok: true, email: '' };
  if (cleaned.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleaned)) {
    return { ok: false, error: 'Enter a valid email address (for example name@company.com).' };
  }
  return { ok: true, email: cleaned };
}

app.patch('/api/profile/email', requireAuth, rateLimit(20, 15 * 60 * 1000), asyncRoute(async (req, res) => {
  const rawEmail = req.body && typeof req.body === 'object' ? req.body.email : undefined;
  const check = validateEmailAddressInput(rawEmail);
  if (!check.ok) return res.status(400).json({ ok: false, error: check.error });

  const { db, outcome } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
    if (check.email && latest.users.some(u => u && u.id !== actor.id && typeof u.email === 'string' && u.email.trim().toLowerCase() === check.email)) {
      return { skipWrite: true, status: 409, error: 'This email address is already linked to another account.' };
    }
    const previousEmail = String(actor.email || '').trim().toLowerCase();
    if (previousEmail === check.email) return { skipWrite: true, status: 200, actor };
    actor.email = check.email;
    appendActivity(
      latest,
      actor,
      check.email ? (previousEmail ? 'Email Updated' : 'Email Connected') : 'Email Delinked',
      'Users',
      `${actor.name} (${actor.employeeId})`,
      previousEmail || 'Not connected',
      check.email || 'Not connected',
      '',
      check.email ? 'User updated their connected email address from Profile.' : 'User delinked their connected email address from Profile.'
    );
    return { actor, email: check.email };
  }, { keys: ['users', 'activityLogs'] });

  if (outcome.skipWrite) {
    if (outcome.status === 200) {
      return res.json({
        ok: true,
        email: outcome.actor.email || '',
        user: publicUser(outcome.actor),
        state: publicState(db, outcome.actor),
        message: outcome.actor.email ? 'Email address is unchanged.' : 'No email was connected.'
      });
    }
    return res.status(outcome.status).json({ ok: false, error: outcome.error });
  }
  emitStateSync(db);
  return res.json({
    ok: true,
    email: outcome.email,
    user: publicUser(outcome.actor),
    state: publicState(db, outcome.actor),
    message: outcome.email ? 'Connected email updated.' : 'Connected email delinked.'
  });
}));

app.delete('/api/profile/email', requireAuth, rateLimit(20, 15 * 60 * 1000), asyncRoute(async (req, res) => {
  const { db, outcome } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
    const previousEmail = String(actor.email || '').trim();
    if (!previousEmail) return { skipWrite: true, status: 200, actor };
    actor.email = '';
    appendActivity(
      latest,
      actor,
      'Email Delinked',
      'Users',
      `${actor.name} (${actor.employeeId})`,
      previousEmail,
      'Not connected',
      '',
      'User delinked their connected email address from Profile.'
    );
    return { actor };
  }, { keys: ['users', 'activityLogs'] });

  if (outcome.skipWrite) {
    if (outcome.status === 200) {
      return res.json({ ok: true, email: '', user: publicUser(outcome.actor), state: publicState(db, outcome.actor), message: 'No email was connected.' });
    }
    return res.status(outcome.status).json({ ok: false, error: outcome.error });
  }
  emitStateSync(db);
  return res.json({ ok: true, email: '', user: publicUser(outcome.actor), state: publicState(db, outcome.actor), message: 'Connected email delinked.' });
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

app.patch('/api/admin/store-visibility', requireAuth, requireRole('Admin'), asyncRoute(async (req, res) => {
  const enabled = req.body && req.body.enabled;
  if (typeof enabled !== 'boolean') {
    return res.status(400).json({ ok: false, error: 'Store visibility enabled flag must be true or false.' });
  }
  const { db, outcome } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor || actor.role !== 'Admin') return { skipWrite: true, status: 403, error: 'Administrator access is required.' };
    const previous = isStoreEnabled(latest);
    if (!latest.settings || typeof latest.settings !== 'object' || Array.isArray(latest.settings)) latest.settings = {};
    latest.settings.storeEnabled = enabled;
    latest.settings.storeUpdatedAt = new Date().toISOString();
    latest.settings.storeUpdatedBy = actor.name;
    if (previous !== enabled) {
      appendActivity(
        latest,
        actor,
        enabled ? 'Marketplace Icon Shown' : 'Marketplace Icon Hidden',
        'System',
        'Marketplace Icon',
        previous ? 'Visible' : 'Hidden',
        enabled ? 'Visible' : 'Hidden',
        '',
        enabled
          ? 'Shown the Marketplace icon for organizational users (Admins, Moderators, and Project Users). Store accounts remain active.'
          : 'Hidden the Marketplace icon from organizational users (Admins, Moderators, and Project Users). Store accounts can still log in and use the Store Portal.'
      );
      appendAdminAudit(
        latest,
        actor,
        enabled ? 'Marketplace Icon Shown' : 'Marketplace Icon Hidden',
        enabled
          ? 'Made Marketplace icon visible to organizational users.'
          : 'Hid Marketplace icon from organizational users while keeping Store accounts active.'
      );
    }
    return { actor, enabled };
  });
  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
  emitStateSync(db);
  emitMarketplaceSync(db);
  return res.json({
    ok: true,
    storeEnabled: outcome.enabled,
    state: publicState(db, outcome.actor),
    message: outcome.enabled
      ? 'Marketplace icon is now visible to organizational users.'
      : 'Marketplace icon is now hidden from organizational users. Store accounts can still sign in.'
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
  maybeRenewSession(req, res, auth);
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
    if (rawBanner === null) {
      patch.profileBanner = { mode: 'accent' };
    } else if (!rawBanner || typeof rawBanner !== 'object' || Array.isArray(rawBanner)) {
      return res.status(400).json({ ok: false, error: 'profileBanner preference must be an object or null.' });
    } else if (rawBanner.mode === 'accent') {
      patch.profileBanner = { mode: 'accent' };
    } else if (rawBanner.mode === 'preset') {
      if (typeof rawBanner.presetId !== 'string' || !ALLOWED_BANNER_PRESETS.has(rawBanner.presetId)) {
        return res.status(400).json({ ok: false, error: 'Invalid profile banner preset.' });
      }
      patch.profileBanner = { mode: 'preset', presetId: rawBanner.presetId };
    } else if (rawBanner.mode === 'image') {
      const rawImageData = typeof rawBanner.imageData === 'string' ? rawBanner.imageData.trim() : '';
      if (!SAFE_BANNER_IMAGE_REGEX.test(rawImageData) || rawImageData.length > 950000) {
        return res.status(400).json({ ok: false, error: 'Custom banner image must be a valid PNG, JPG, WebP, or GIF image under 700 KB.' });
      }
      const imageData = await convertDataUrlToWebp(rawImageData, {
        maxWidth: 1600,
        maxHeight: 720,
        quality: 82,
        maxOutputBytes: 700 * 1024
      });
      patch.profileBanner = { mode: 'image', imageData };
    } else {
      return res.status(400).json({ ok: false, error: 'Invalid profile banner mode.' });
    }
  }
  if ('uiStyle' in body) {
    if (body.uiStyle !== 'glass' && body.uiStyle !== 'classic') {
      return res.status(400).json({ ok: false, error: 'Invalid UI style preference. Must be glass or classic.' });
    }
    patch.uiStyle = body.uiStyle;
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

app.get('/api/guidelines', requireAuth, asyncRoute(async (req, res) => {
  const db = req.auth.db;
  const { value: allGuidelines } = await cache.getOrSet(
    `api:guidelines:${db.revision || 0}`,
    60000,
    async () => (Array.isArray(db.guidelines) ? db.guidelines : [])
  );
  const paged = paginateArray(allGuidelines, req.query, { defaultLimit: 100, maxLimit: 500 });
  applyPaginationHeaders(res, paged.pagination);
  res.json({
    ok: true,
    guidelines: paged.isPaginatedRequest ? paged.items : allGuidelines,
    pagination: paged.pagination
  });
}));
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
    const { name, employeeId, storeId, initials, role, shift, location } = req.body || {};
    const isStoreRole = role === 'Store';
    const rawCode = isStoreRole ? (storeId || employeeId) : employeeId;
    const emp = String(rawCode || '').trim().toUpperCase();
    const cleanedShift = isStoreRole ? 'General' : shift;
    const cleanedLocation = isStoreRole || location === undefined || location === null ? '' : String(location).trim();
    if (!safeString(name, 100) || name.trim().length < 2 || !/^[A-Z0-9_-]{3,40}$/.test(emp)) {
      return res.status(400).json({ ok: false, error: isStoreRole ? 'Please provide a valid store name and Store ID.' : 'Please provide a valid name and employee ID.' });
    }
    if (!ROLES.has(role) || !SHIFTS.has(cleanedShift)) return res.status(400).json({ ok: false, error: 'Invalid role or shift.' });
    if (cleanedLocation && !USER_LOCATIONS.has(cleanedLocation)) return res.status(400).json({ ok: false, error: 'Please select a valid office location.' });
    if (db.users.some(u => u.employeeId.toLowerCase() === emp.toLowerCase() || (u.storeId && u.storeId.toLowerCase() === emp.toLowerCase()))) {
      return res.status(409).json({ ok: false, error: isStoreRole ? 'Store ID already exists.' : 'Employee ID already exists.' });
    }
    const temporaryPassword = crypto.randomBytes(12).toString('base64url');
    const hashes = await makePasswordHash(temporaryPassword);
    const { db: latestDB, outcome } = await mutateDB(latest => {
      const actor = activeSessionUser(latest, req.auth.session.tokenHash);
      if (!actor || actor.role !== 'Admin') return { skipWrite: true, status: 403, error: 'Administrator access is required.' };
      if (latest.users.some(u => u.employeeId.toLowerCase() === emp.toLowerCase() || (u.storeId && u.storeId.toLowerCase() === emp.toLowerCase()))) {
        return { skipWrite: true, status: 409, error: isStoreRole ? 'Store ID already exists.' : 'Employee ID already exists.' };
      }
      const user = {
        id: (isStoreRole ? 'str-' : 'usr-') + crypto.randomUUID(),
        employeeId: emp,
        ...(isStoreRole ? { storeId: emp } : {}),
        name: name.trim(),
        initials: String(initials || name.trim().split(/\s+/).map(v => v[0]).join('').slice(0, 3)).toUpperCase(),
        ...(cleanedLocation ? { location: cleanedLocation } : {}),
        role,
        shift: cleanedShift,
        enabled: true,
        mustChangePassword: true,
        createdAt: new Date().toISOString(),
        ...hashes
      };
      latest.users.push(user);
      if (isStoreRole) {
        const mp = ensureMarketplaceState(latest);
        const openT = cleanTimeHHMM(req.body && req.body.openingTime);
        const closeT = cleanTimeHHMM(req.body && req.body.closingTime);
        mp.stores[user.id] = {
          storeUserId: user.id,
          storeCode: emp,
          storeName: name.trim(),
          openingTime: openT,
          closingTime: closeT,
          timing: formatStoreTiming(openT, closeT),
          openDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
          phone: '',
          address: '',
          tagline: '',
          updatedAt: new Date().toISOString()
        };
      }
      appendActivity(latest, actor, isStoreRole ? 'Store Account Created' : 'User Created', 'Admin', `${user.name} (${user.employeeId})`, '—', isStoreRole ? 'Store' : `${user.role} (${user.shift})`, '', `${cleanedLocation ? `Location: ${cleanedLocation}. ` : ''}Temporary password issued; change required at first sign-in.`);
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

app.get('/api/users/:id/profile', requireAuth, asyncRoute(async (req, res) => {
  const db = await readDB();
  ensureProjectsState(db);
  const viewer = req.auth.user;
  const target = findUserById(db, req.params.id);
  if (!target) {
    return res.status(404).json({ ok: false, error: 'User profile not found.' });
  }
  const isSelf = target.id === viewer.id;
  const isAdmin = viewer.role === 'Admin';
  if (target.role === 'Store' && !isAdmin && !isSelf) {
    return res.status(403).json({ ok: false, error: 'Store account profiles are restricted to administrators.' });
  }
  const activeProject = resolveSessionProject(db, req.auth.session, viewer);
  const activeProjectId = activeProject ? activeProject.id : DEFAULT_PROJECT_ID;
  const cacheKey = `api:user-profile:${db.revision || 0}:${activeProjectId}:${target.id}:${isSelf ? 'self' : isAdmin ? 'adm' : 'peer'}`;
  const { value: profile } = await cache.getOrSet(cacheKey, 20000, async () => {
    const targetPrefs = (db.userPreferences && db.userPreferences[target.id]) || {};
    const profileBanner = sanitizeProfileBanner(targetPrefs.profileBanner);
    const accentTheme = typeof targetPrefs.accentTheme === 'string' && /^[a-z0-9-]{1,32}$/.test(targetPrefs.accentTheme)
      ? targetPrefs.accentTheme
      : '';
    const scopedJobs = Array.isArray(db.jobs)
      ? db.jobs.filter(j => j && (j.projectId || DEFAULT_PROJECT_ID) === activeProjectId)
      : [];
    let assignedTasks = 0;
    let completedTasks = 0;
    let activeTasks = 0;
    for (const job of scopedJobs) {
      for (const task of Array.isArray(job.tasks) ? job.tasks : []) {
        if (!task || task.assignedTo !== target.id) continue;
        assignedTasks += 1;
        if (task.status === 'Completed') completedTasks += 1;
        else if (!task.archivedAt) activeTasks += 1;
      }
    }
    const isPunchedIn = (Array.isArray(db.attendanceLogs) ? db.attendanceLogs : [])
      .some(l => l && l.userId === target.id && !l.punchOut);
    const completionPct = assignedTasks ? Math.round((completedTasks / assignedTasks) * 100) : 0;
    const storeRec = (target.role === 'Store' && db.marketplace && db.marketplace.stores && db.marketplace.stores[target.id])
      ? db.marketplace.stores[target.id]
      : null;
    return {
      id: target.id,
      name: target.name || '',
      employeeId: target.employeeId || '',
      initials: target.initials || '',
      role: target.role || 'User',
      shift: target.shift || '',
      location: target.location || '',
      avatar: target.avatar || '',
      enabled: target.enabled !== false,
      createdAt: target.createdAt || '',
      profileBanner,
      accentTheme,
      isSelf,
      ...(isSelf || isAdmin ? { email: target.email || '' } : {}),
      ...(storeRec ? {
        storeProfile: {
          openingTime: storeRec.openingTime || '',
          closingTime: storeRec.closingTime || '',
          timing: storeRec.timing || '',
          openDays: Array.isArray(storeRec.openDays) ? storeRec.openDays : [],
          phone: storeRec.phone || '',
          address: storeRec.address || ''
        }
      } : {}),
      stats: {
        projectName: activeProject ? activeProject.name : '',
        projectCode: activeProject ? activeProject.code : '',
        assignedTasks,
        completedTasks,
        activeTasks,
        completionPct,
        isPunchedIn
      }
    };
  });
  return res.json({ ok: true, profile });
}));

app.patch('/api/users/:id', requireAuth, asyncRoute(async (req, res) => {
  const changes = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const allowedFields = new Set(['name', 'employeeId', 'initials', 'location', 'email', 'role', 'shift', 'avatar', 'enabled', 'resetDevice']);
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
    if (Object.hasOwn(changes, 'email') && target.id !== actor.id && actor.role !== 'Admin') {
      return { skipWrite: true, status: 403, error: 'You can only update your own email address.' };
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
      email: String(target.email || '').trim().toLowerCase(),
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
    if (Object.hasOwn(changes, 'email')) {
      const check = validateEmailAddressInput(changes.email);
      if (!check.ok) return { skipWrite: true, status: 400, error: check.error };
      if (check.email && latest.users.some(user => user && user.id !== target.id && typeof user.email === 'string' && user.email.trim().toLowerCase() === check.email)) {
        return { skipWrite: true, status: 409, error: 'This email address is already linked to another account.' };
      }
      next.email = check.email;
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
    const emailChanged = before.email !== next.email;
    const avatarChanged = before.avatar !== next.avatar;
    const roleChanged = before.role !== next.role;
    const shiftChanged = before.shift !== next.shift;
    const enabledChanged = before.enabled !== next.enabled;
    const hasStoreHoursChange = next.role === 'Store' && (Object.hasOwn(changes, 'openingTime') || Object.hasOwn(changes, 'closingTime'));
    const changed = profileChanged.length > 0 || emailChanged || avatarChanged || roleChanged || shiftChanged || enabledChanged || deviceReset || hasStoreHoursChange;
    if (!changed) return { skipWrite: true, status: 200, target, actor };

    const wasPendingApproval = Boolean(target.pendingApproval);
    const previousDeviceLabel = target.boundDeviceLabel || deviceLabelFromHash(target.boundDeviceIdHash);
    Object.assign(target, next);
    if (roleChanged || hasStoreHoursChange) {
      if (next.role === 'Store') {
        target.storeId = target.employeeId;
        const mp = ensureMarketplaceState(latest);
        const cur = mp.stores[target.id] || {
          storeUserId: target.id,
          storeCode: target.employeeId,
          storeName: target.name,
          openingTime: '',
          closingTime: '',
          timing: '',
          openDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
          phone: '',
          address: '',
          tagline: ''
        };
        const nextOpen = Object.hasOwn(changes, 'openingTime') ? cleanTimeHHMM(changes.openingTime) : (cur.openingTime || '');
        const nextClose = Object.hasOwn(changes, 'closingTime') ? cleanTimeHHMM(changes.closingTime) : (cur.closingTime || '');
        mp.stores[target.id] = {
          ...cur,
          storeCode: target.employeeId,
          storeName: cur.storeName || target.name,
          openingTime: nextOpen,
          closingTime: nextClose,
          timing: formatStoreTiming(nextOpen, nextClose) || cur.timing || '',
          updatedAt: new Date().toISOString()
        };
      } else {
        delete target.storeId;
      }
    }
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
      appendActivity(latest, actor, 'Bound Device Reset', 'Security', `${target.name} (${target.employeeId})`, previousDeviceLabel || 'Bound', 'Unbound', '', 'Employee bound device and Microsoft Authenticator cleared.');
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
    if (emailChanged) {
      appendActivity(
        latest,
        actor,
        next.email ? (before.email ? 'Email Updated' : 'Email Connected') : 'Email Delinked',
        'Users',
        `${target.name} (${target.employeeId})`,
        before.email || 'Not connected',
        next.email || 'Not connected'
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
        `Permanently deleted by ${actor.name}; ${Array.isArray(job.tasks) ? job.tasks.length : 0} task records removed. Historical activity retained.`,
        job.projectId || DEFAULT_PROJECT_ID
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
  const next = publicState(db, outcome.actor, sessionProjectIdFor(db, req.auth.session.tokenHash, outcome.actor));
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
    appendActivity(latest, actor, willArchive ? 'Job Archived' : 'Job Restored', job.projectNumber, 'Job', wasArchived ? 'Archived' : 'Active', willArchive ? 'Archived' : 'Active', '', '', job.projectId || DEFAULT_PROJECT_ID);
    return { actor };
  });
  if (outcome.skipWrite) {
    if (outcome.status === 200) return res.json({ ok: true, state: publicState(db, outcome.actor, sessionProjectIdFor(db, req.auth.session.tokenHash, outcome.actor)) });
    return res.status(outcome.status).json({ ok: false, error: outcome.error });
  }
  const next = publicState(db, outcome.actor, sessionProjectIdFor(db, req.auth.session.tokenHash, outcome.actor));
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
        remark || 'OTP miss remark cleared.',
        job.projectId || DEFAULT_PROJECT_ID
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
    if (outcome.status === 200) return res.json({ ok: true, state: publicState(db, outcome.actor, sessionProjectIdFor(db, req.auth.session.tokenHash, outcome.actor)) });
    return res.status(outcome.status).json({ ok: false, error: outcome.error });
  }
  const next = publicState(db, outcome.actor, sessionProjectIdFor(db, req.auth.session.tokenHash, outcome.actor));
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
    ensureProjectsState(latest);
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor || !['Admin', 'Moderator'].includes(actor.role)) return { skipWrite: true, status: 403, error: 'Only Admin or Moderator can correct attendance.' };
    const record = latest.attendanceLogs.find(item => item.id === req.params.id);
    if (!record) return { skipWrite: true, status: 404, error: 'Attendance record not found.' };
    if (actor.role === 'Moderator') {
      const pid = sessionProjectIdFor(latest, req.auth.session.tokenHash, actor);
      const proj = (latest.projects || []).find(p => p && p.id === pid);
      if (proj && Array.isArray(proj.memberUserIds) && !proj.memberUserIds.includes(record.userId) && record.userId !== actor.id) {
        return { skipWrite: true, status: 403, error: 'Moderators can only correct attendance for employees in their active project.' };
      }
    }
    const previous = { date: record.date, shift: record.shift, punchIn: record.punchIn, punchOut: record.punchOut || null };
    if (punchOut) {
      const closedFields = attendanceUtils.computeClosedAttendanceFields(
        { ...record, shift, punchIn },
        punchOut,
        { useShiftSchedule: true, ignoreOvertimeExtension: true }
      );
      Object.assign(record, {
        date, shift, punchIn, punchOut,
        workedHours: closedFields.workedHours,
        scheduledHours: closedFields.scheduledHours,
        overtimeHours: closedFields.overtimeHours
      });
    } else {
      Object.assign(record, {
        date, shift, punchIn, punchOut: null,
        workedHours: 0,
        scheduledHours: attendanceUtils.getScheduledHoursValue(shift),
        overtimeHours: 0
      });
    }
    delete record.overtimeStartedAt;
    delete record.overtimeExtensionAcknowledgedAt;
    appendActivity(latest, actor, 'Attendance Corrected', 'Attendance', `${record.userName} (${record.date})`, JSON.stringify(previous), JSON.stringify({ date, shift, punchIn, punchOut }), '', reason);
    return { actor };
  });
  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
  emitStateSync(db);
  const pid = sessionProjectIdFor(db, req.auth.session.tokenHash, outcome.actor);
  res.json({ ok: true, state: publicState(db, outcome.actor, pid), message: 'Attendance correction saved and recorded in Activity Log.' });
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
    ensureProjectsState(latest);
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
    if (actor.role === 'Moderator' && targetUserId !== actor.id) {
      const pid = sessionProjectIdFor(latest, req.auth.session.tokenHash, actor);
      const proj = (latest.projects || []).find(p => p && p.id === pid);
      if (proj && Array.isArray(proj.memberUserIds) && !proj.memberUserIds.includes(targetUserId)) {
        return { skipWrite: true, status: 403, error: 'Moderators can only mark leave or attendance for employees in their active project.' };
      }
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
  const pid = sessionProjectIdFor(db, req.auth.session.tokenHash, outcome.actor);
  res.status(201).json({
    ok: true,
    count: outcome.count,
    added: outcome.added,
    updated: outcome.updated,
    state: publicState(db, outcome.actor, pid),
    message: `Marked ${LEAVE_TYPE_LABELS[type] || type} for ${outcome.targetName} (${outcome.count} day${outcome.count === 1 ? '' : 's'}).`
  });
}));

app.delete('/api/leaves/:id', requireAuth, asyncRoute(async (req, res) => {
  const leaveId = String(req.params.id || '').trim();
  if (!leaveId) return res.status(400).json({ ok: false, error: 'Leave record ID is required.' });

  const { db, outcome } = await mutateDB(latest => {
    ensureProjectsState(latest);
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
    if (actor.role === 'Moderator' && target.userId !== actor.id) {
      const pid = sessionProjectIdFor(latest, req.auth.session.tokenHash, actor);
      const proj = (latest.projects || []).find(p => p && p.id === pid);
      if (proj && Array.isArray(proj.memberUserIds) && !proj.memberUserIds.includes(target.userId)) {
        return { skipWrite: true, status: 403, error: 'Moderators can only remove entries for employees in their active project.' };
      }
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
  const pid = sessionProjectIdFor(db, req.auth.session.tokenHash, outcome.actor);
  res.json({
    ok: true,
    state: publicState(db, outcome.actor, pid),
    message: `Removed ${outcome.removed.type} for ${outcome.removed.userName} on ${outcome.removed.date}.`
  });
}));

function computeClosedAttendanceFields(record, punchOutIso) {
  const closed = attendanceUtils.computeClosedAttendanceFields(record, punchOutIso);
  return {
    punchOut: closed.punchOut,
    workedHours: closed.workedHours,
    scheduledHours: closed.scheduledHours,
    overtimeHours: closed.overtimeHours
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
    ensureProjectsState(latest);
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor || !['Admin', 'Moderator'].includes(actor.role)) {
      return { skipWrite: true, status: 403, error: 'Only Admin or Moderator can force punch out active shifts.' };
    }
    if (logoutSessions && actor.role !== 'Admin') {
      return { skipWrite: true, status: 403, error: 'Only Admin can force logout active login sessions.' };
    }
    const pid = sessionProjectIdFor(latest, req.auth.session.tokenHash, actor);
    const proj = (latest.projects || []).find(p => p && p.id === pid);
    const projectMemberIds = proj && Array.isArray(proj.memberUserIds) ? new Set(proj.memberUserIds) : null;
    const overdueRecords = (latest.attendanceLogs || []).filter(entry => {
      if (!entry || entry.punchOut || !entry.userId) return false;
      if (projectMemberIds && !projectMemberIds.has(entry.userId) && entry.userId !== actor.id) return false;
      const punchInMs = Date.parse(entry.punchIn || '');
      if (!Number.isFinite(punchInMs)) return false;
      const scheduled = Number.isFinite(Number(entry.scheduledHours)) && Number(entry.scheduledHours) > 0
        ? Number(entry.scheduledHours)
        : (SHIFT_SCHEDULED_HOURS[entry.shift] || SHIFT_SCHEDULED_HOURS.General);
      return ((nowMs - punchInMs) / 3600000) > scheduled;
    });
    if (!overdueRecords.length) {
      return { skipWrite: true, status: 409, error: 'No over-punched-in members are currently active in this project.' };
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
  const overduePid = sessionProjectIdFor(db, req.auth.session.tokenHash, outcome.actor);
  res.json({
    ok: true,
    count: outcome.closedCount,
    loggedOutCount: outcome.disconnectUserIds.length,
    skippedSelf: outcome.skippedSelf,
    state: publicState(db, outcome.actor, overduePid),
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
    ensureProjectsState(latest);
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor || !['Admin', 'Moderator'].includes(actor.role)) {
      return { skipWrite: true, status: 403, error: 'Only Admin or Moderator can force punch out active shifts.' };
    }
    if (logoutSession && actor.role !== 'Admin') {
      return { skipWrite: true, status: 403, error: 'Only Admin can force logout an active login session.' };
    }
    const record = (latest.attendanceLogs || []).find(item => item && item.id === req.params.id);
    if (!record) return { skipWrite: true, status: 404, error: 'Attendance record not found.' };
    if (actor.role === 'Moderator') {
      const pid = sessionProjectIdFor(latest, req.auth.session.tokenHash, actor);
      const proj = (latest.projects || []).find(p => p && p.id === pid);
      if (proj && Array.isArray(proj.memberUserIds) && !proj.memberUserIds.includes(record.userId) && record.userId !== actor.id) {
        return { skipWrite: true, status: 403, error: 'Moderators can only force punch out employees in their active project.' };
      }
    }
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
  const forcePid = sessionProjectIdFor(db, req.auth.session.tokenHash, outcome.actor);
  res.json({
    ok: true,
    loggedOut: Boolean(outcome.disconnectUserId),
    state: publicState(db, outcome.actor, forcePid),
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
  const paged = paginateArray(visible, req.query, { defaultLimit: 100, maxLimit: 500 });
  applyPaginationHeaders(res, paged.pagination);
  res.json({
    ok: true,
    retentionDays: CHAT_RETENTION_DAYS,
    messages: paged.isPaginatedRequest ? paged.items : visible,
    pagination: paged.pagination,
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
  const convertedImageData = imgCheck.imageData
    ? await convertDataUrlToWebp(imgCheck.imageData, { maxWidth: 1280, maxHeight: 1280, quality: 80 })
    : '';
  const imageName = convertedImageData ? validateChatImageName(body.imageName) : '';
  if (!rawText && !convertedImageData) {
    return res.status(400).json({ ok: false, error: 'Type a message or attach an image to send.' });
  }
  const requestedRecipientId = channelType === 'dm' ? String(body.recipientId || '').trim() : '';
  const requestedMentionEveryone = channelType === 'boardroom' && body.mentionEveryone === true;
  const declaredMentions = Array.isArray(body.mentionIds) ? body.mentionIds.slice(0, 30).map(String) : [];
  const declaredJobIds = Array.isArray(body.jobMentionIds) ? body.jobMentionIds.slice(0, 20).map(String) : [];
  const declaredTaskRefs = Array.isArray(body.taskMentions) ? body.taskMentions.slice(0, 20) : [];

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
      imageData: convertedImageData,
      imageName,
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

    return { message, deliveredUserIds, notificationsCreated, shouldPushNow };
  }, { keys: ['chatMessages', 'chatReads', 'chatDelivered', 'notifications'] });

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
      jobQueue.enqueue('push:dispatch', { source: 'chat-mention' }, { maxAttempts: 2 });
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

app.get('/api/help/posts', requireAuth, asyncRoute(async (req, res) => {
  await syncDBIfStale();
  const db = readDB();
  const { value: posts } = await cache.getOrSet(
    `api:help:posts:${db.revision || 0}`,
    30000,
    async () => (Array.isArray(db.helpPosts) ? db.helpPosts : [])
      .map(normalizeHelpPost)
      .filter(Boolean)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
  );
  const paged = paginateArray(posts, req.query, { defaultLimit: 50, maxLimit: 250 });
  applyPaginationHeaders(res, paged.pagination);
  res.json({
    ok: true,
    categories: HELP_CATEGORIES,
    posts: paged.isPaginatedRequest ? paged.items : posts,
    pagination: paged.pagination
  });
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
  const convertedImageData = imgCheck.imageData
    ? await convertDataUrlToWebp(imgCheck.imageData, { maxWidth: 1280, maxHeight: 1280, quality: 80 })
    : '';
  const imageName = convertedImageData ? validateHelpImageName(body.imageName) : '';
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
      imageData: convertedImageData,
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
  const convertedImageData = imgCheck.imageData
    ? await convertDataUrlToWebp(imgCheck.imageData, { maxWidth: 1280, maxHeight: 1280, quality: 80 })
    : '';
  const imageName = convertedImageData ? validateHelpImageName(body.imageName) : '';
  if (!replyText && !convertedImageData) {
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
      imageData: convertedImageData,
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
    if (actor.role === 'Store') {
      return { skipWrite: true, status: 403, error: 'Store accounts cannot access workspace projects.' };
    }
    const target = latest.projects.find(p => p && p.id === targetId);
    if (!target) return { skipWrite: true, status: 404, error: 'Project not found.' };
    if (!userCanAccessProject(actor, target)) {
      return { skipWrite: true, status: 403, error: 'You do not have access to this project.' };
    }
    const session = latest.sessions.find(s => s && s.tokenHash === req.auth.session.tokenHash);
    if (session) session.activeProjectId = target.id;
    actor.lastActiveProjectId = target.id;
    return { actor, projectId: target.id, project: target };
  }, { keys: ['sessions', 'users'] });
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

app.get('/api/admin/project-summary', requireAuth, asyncRoute(async (req, res) => {
  await syncDBIfStale();
  const db = readDB();
  const actor = activeSessionUser(db, req.auth.session.tokenHash);
  if (!actor) return res.status(401).json({ ok: false, error: 'Your session has expired. Please sign in again.' });
  if (actor.role !== 'Admin') {
    return res.status(403).json({ ok: false, error: 'Only Administrators can view the cross-project summary.' });
  }
  const rawMonth = cleanSingleLine(req.query && req.query.month ? String(req.query.month) : '', 10);
  const month = validMonth(rawMonth) ? rawMonth : undefined;
  const { value: summary } = await cache.getOrSet(
    `api:project-summary:${db.revision || 0}:${month || 'current'}`,
    20000,
    async () => buildAdminProjectSummary(db, { month })
  );
  res.json({ ok: true, summary });
}));

app.patch('/api/admin/project-summary/forecast', requireAuth, asyncRoute(async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const projectId = cleanSingleLine(body.projectId, 100);
  const month = cleanSingleLine(body.month, 10);
  const rawTarget = body.monthlyTarget;
  const targetVal = (rawTarget === '' || rawTarget === null || rawTarget === undefined)
    ? null
    : Number(rawTarget);
  if (!projectId) return res.status(400).json({ ok: false, error: 'Project ID is required.' });
  if (!validMonth(month)) return res.status(400).json({ ok: false, error: 'Forecast month must use YYYY-MM format.' });
  if (targetVal !== null && (!Number.isInteger(targetVal) || targetVal < 0 || targetVal > 50000)) {
    return res.status(400).json({ ok: false, error: 'Monthly project forecast target must be a whole number from 0 to 50,000.' });
  }

  const { db, outcome } = await mutateDB(latest => {
    ensureProjectsState(latest);
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
    if (actor.role !== 'Admin') {
      return { skipWrite: true, status: 403, error: 'Only Administrators can set per-project forecast targets.' };
    }
    const project = latest.projects.find(p => p && p.id === projectId);
    if (!project) return { skipWrite: true, status: 404, error: 'Project not found.' };
    if (!Array.isArray(latest.forecastPlans)) latest.forecastPlans = [];
    let plan = latest.forecastPlans.find(p => p && p.month === month);
    if (!plan) {
      plan = {
        month,
        monthlyTarget: 0,
        weeklyTargets: [],
        plannedJobs: [],
        projectTargets: {},
        updatedAt: new Date().toISOString(),
        updatedBy: actor.name || ''
      };
      latest.forecastPlans.push(plan);
    }
    if (!plan.projectTargets || typeof plan.projectTargets !== 'object' || Array.isArray(plan.projectTargets)) {
      plan.projectTargets = {};
    }
    if (targetVal === null) {
      delete plan.projectTargets[projectId];
    } else {
      plan.projectTargets[projectId] = targetVal;
    }
    plan.updatedAt = new Date().toISOString();
    plan.updatedBy = actor.name || '';
    latest.forecastPlans.sort((a, b) => String(a.month || '').localeCompare(String(b.month || '')));
    appendAdminAudit(latest, actor, 'Project Forecast Updated', project.name, `${month}: target set to ${targetVal === null ? 'Auto (due-based)' : targetVal}`);
    return { actor, project };
  }, { keys: ['forecastPlans', 'adminAuditLogs'] });

  if (outcome.skipWrite) return res.status(outcome.status || 400).json({ ok: false, error: outcome.error });
  emitStateSync(db);
  const pid = sessionProjectIdFor(db, req.auth.session.tokenHash, outcome.actor);
  const summary = buildAdminProjectSummary(db, { month });
  res.json({ ok: true, summary, state: publicState(db, outcome.actor, pid) });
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
    ensureProjectsState(latest);
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
    const projectId = sessionProjectIdFor(latest, req.auth.session.tokenHash, actor);
    if (toUserId === actor.id) return { skipWrite: true, status: 400, error: 'Pick a teammate—you cannot send kudos to yourself.' };
    const recipient = (Array.isArray(latest.users) ? latest.users : []).find(u => u && u.id === toUserId && u.enabled !== false);
    if (!recipient) return { skipWrite: true, status: 404, error: 'Teammate account not found or inactive.' };
    const project = (Array.isArray(latest.projects) ? latest.projects : []).find(p => p && p.id === projectId);
    if (project && Array.isArray(project.memberUserIds) && recipient.role !== 'Admin' && !project.memberUserIds.includes(recipient.id)) {
      return { skipWrite: true, status: 400, error: 'Choose a teammate who belongs to this project.' };
    }

    const eng = normalizeTeamEngagement(latest.teamEngagement);
    const now = new Date().toISOString();
    const item = {
      id: `kudos_${crypto.randomUUID()}`,
      projectId,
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
    return { item, actor, projectId };
  }, { keys: ['teamEngagement', 'userPreferences'] });

  if (outcome.skipWrite) return res.status(outcome.status || 400).json({ ok: false, error: outcome.error });
  if (written) emitEngagementEvent(db, outcome.projectId);
  res.status(201).json({ ok: true, item: outcome.item, engagement: buildEngagementSummary(db, outcome.actor, new Date(), outcome.projectId) });
}));

app.post('/api/engagement/checkin', requireAuth, rateLimit(30, 60 * 1000), asyncRoute(async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const status = cleanSingleLine(body.status, 30).toLowerCase();
  const note = cleanSingleLine(body.note, 160);
  if (!WORKLOAD_STATUSES.includes(status)) {
    return res.status(400).json({ ok: false, error: 'Status must be Clear, Steady, or Swamped.' });
  }

  const { db, outcome, written } = await mutateDB(latest => {
    ensureProjectsState(latest);
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
    const projectId = sessionProjectIdFor(latest, req.auth.session.tokenHash, actor);
    const eng = normalizeTeamEngagement(latest.teamEngagement);
    const today = dateKeyInZone(new Date());
    const now = new Date().toISOString();
    const entry = {
      id: `chk_${projectId}_${actor.id}_${today}`,
      projectId,
      userId: actor.id,
      userName: actor.name,
      date: today,
      status,
      note,
      updatedAt: now
    };
    const rest = eng.checkins.filter(item => !(item.userId === actor.id && item.date === today && normalizeProjectId(item.projectId) === projectId));
    eng.checkins = [entry, ...rest].slice(0, MAX_CHECKINS);
    latest.teamEngagement = eng;
    return { entry, actor, projectId };
  }, { keys: ['teamEngagement'] });

  if (outcome.skipWrite) return res.status(outcome.status || 400).json({ ok: false, error: outcome.error });
  if (written) emitEngagementEvent(db, outcome.projectId);
  res.json({ ok: true, checkin: outcome.entry, engagement: buildEngagementSummary(db, outcome.actor, new Date(), outcome.projectId) });
}));

app.post('/api/engagement/handoff', requireAuth, rateLimit(30, 60 * 1000), asyncRoute(async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const note = cleanText(body.note, 400);
  if (note.length < 3) return res.status(400).json({ ok: false, error: 'Write a brief handoff note (at least 3 characters).' });

  const { db, outcome, written } = await mutateDB(latest => {
    ensureProjectsState(latest);
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
    const projectId = sessionProjectIdFor(latest, req.auth.session.tokenHash, actor);
    const eng = normalizeTeamEngagement(latest.teamEngagement);
    const now = new Date();
    const item = {
      id: `hof_${crypto.randomUUID()}`,
      projectId,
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
    return { item, actor, projectId };
  }, { keys: ['teamEngagement', 'userPreferences'] });

  if (outcome.skipWrite) return res.status(outcome.status || 400).json({ ok: false, error: outcome.error });
  if (written) emitEngagementEvent(db, outcome.projectId);
  res.status(201).json({ ok: true, item: outcome.item, engagement: buildEngagementSummary(db, outcome.actor, new Date(), outcome.projectId) });
}));

app.delete('/api/engagement/handoff/:id', requireAuth, asyncRoute(async (req, res) => {
  const targetId = cleanSingleLine(req.params.id, 100);
  if (!targetId) return res.status(400).json({ ok: false, error: 'Handoff note ID is required.' });
  const { db, outcome, written } = await mutateDB(latest => {
    ensureProjectsState(latest);
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
    const projectId = sessionProjectIdFor(latest, req.auth.session.tokenHash, actor);
    const eng = normalizeTeamEngagement(latest.teamEngagement);
    const target = eng.handoffs.find(item => item.id === targetId && normalizeProjectId(item.projectId) === projectId);
    if (!target) return { skipWrite: true, status: 404, error: 'Handoff note not found.' };
    if (!canManageEngagementItem(actor, target.userId)) {
      return { skipWrite: true, status: 403, error: 'You can only delete your own handoff notes.' };
    }
    eng.handoffs = eng.handoffs.filter(item => item.id !== targetId);
    latest.teamEngagement = eng;
    return { actor, projectId };
  }, { keys: ['teamEngagement'] });

  if (outcome.skipWrite) return res.status(outcome.status || 400).json({ ok: false, error: outcome.error });
  if (written) emitEngagementEvent(db, outcome.projectId);
  res.json({ ok: true, engagement: buildEngagementSummary(db, outcome.actor, new Date(), outcome.projectId) });
}));

app.post('/api/engagement/polls', requireAuth, rateLimit(15, 60 * 1000), asyncRoute(async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const question = cleanSingleLine(body.question, 200);
  const rawOptions = Array.isArray(body.options) ? body.options : [];
  const options = [...new Set(rawOptions.map(v => cleanSingleLine(v, 120)).filter(Boolean))].slice(0, 6);
  if (question.length < 4) return res.status(400).json({ ok: false, error: 'Poll question must be at least 4 characters.' });
  if (options.length < 2) return res.status(400).json({ ok: false, error: 'Add at least 2 distinct poll options.' });

  const { db, outcome, written } = await mutateDB(latest => {
    ensureProjectsState(latest);
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
    const projectId = sessionProjectIdFor(latest, req.auth.session.tokenHash, actor);
    const eng = normalizeTeamEngagement(latest.teamEngagement);
    const poll = {
      id: `poll_${crypto.randomUUID()}`,
      projectId,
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
    return { poll, actor, projectId };
  }, { keys: ['teamEngagement'] });

  if (outcome.skipWrite) return res.status(outcome.status || 400).json({ ok: false, error: outcome.error });
  if (written) emitEngagementEvent(db, outcome.projectId);
  res.status(201).json({ ok: true, poll: outcome.poll, engagement: buildEngagementSummary(db, outcome.actor, new Date(), outcome.projectId) });
}));

app.post('/api/engagement/polls/:id/vote', requireAuth, rateLimit(40, 60 * 1000), asyncRoute(async (req, res) => {
  const pollId = cleanSingleLine(req.params.id, 100);
  const optionId = cleanSingleLine(req.body && req.body.optionId, 80);
  if (!pollId || !optionId) return res.status(400).json({ ok: false, error: 'Poll and option are required.' });

  const { db, outcome, written } = await mutateDB(latest => {
    ensureProjectsState(latest);
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
    const projectId = sessionProjectIdFor(latest, req.auth.session.tokenHash, actor);
    const eng = normalizeTeamEngagement(latest.teamEngagement);
    const poll = eng.polls.find(item => item.id === pollId && normalizeProjectId(item.projectId) === projectId);
    if (!poll) return { skipWrite: true, status: 404, error: 'Poll not found.' };
    if (poll.closed) return { skipWrite: true, status: 400, error: 'This poll is closed.' };
    const targetOption = poll.options.find(opt => opt.id === optionId);
    if (!targetOption) return { skipWrite: true, status: 404, error: 'Poll option not found.' };
    for (const opt of poll.options) {
      opt.voterIds = opt.voterIds.filter(uid => uid !== actor.id);
    }
    targetOption.voterIds.push(actor.id);
    latest.teamEngagement = eng;
    return { poll, actor, projectId };
  }, { keys: ['teamEngagement'] });

  if (outcome.skipWrite) return res.status(outcome.status || 400).json({ ok: false, error: outcome.error });
  if (written) emitEngagementEvent(db, outcome.projectId);
  res.json({ ok: true, poll: outcome.poll, engagement: buildEngagementSummary(db, outcome.actor, new Date(), outcome.projectId) });
}));

app.delete('/api/engagement/polls/:id', requireAuth, asyncRoute(async (req, res) => {
  const pollId = cleanSingleLine(req.params.id, 100);
  if (!pollId) return res.status(400).json({ ok: false, error: 'Poll ID is required.' });
  const { db, outcome, written } = await mutateDB(latest => {
    ensureProjectsState(latest);
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
    const projectId = sessionProjectIdFor(latest, req.auth.session.tokenHash, actor);
    const eng = normalizeTeamEngagement(latest.teamEngagement);
    const poll = eng.polls.find(item => item.id === pollId && normalizeProjectId(item.projectId) === projectId);
    if (!poll) return { skipWrite: true, status: 404, error: 'Poll not found.' };
    if (!canManageEngagementItem(actor, poll.createdBy)) {
      return { skipWrite: true, status: 403, error: 'You cannot delete this poll.' };
    }
    eng.polls = eng.polls.filter(item => item.id !== pollId);
    latest.teamEngagement = eng;
    return { actor, projectId };
  }, { keys: ['teamEngagement'] });

  if (outcome.skipWrite) return res.status(outcome.status || 400).json({ ok: false, error: outcome.error });
  if (written) emitEngagementEvent(db, outcome.projectId);
  res.json({ ok: true, engagement: buildEngagementSummary(db, outcome.actor, new Date(), outcome.projectId) });
}));

app.post('/api/engagement/ideas', requireAuth, rateLimit(20, 60 * 1000), asyncRoute(async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const title = cleanSingleLine(body.title, 160);
  const details = cleanText(body.details, 600);
  if (title.length < 4) return res.status(400).json({ ok: false, error: 'Idea title must be at least 4 characters.' });

  const { db, outcome, written } = await mutateDB(latest => {
    ensureProjectsState(latest);
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
    const projectId = sessionProjectIdFor(latest, req.auth.session.tokenHash, actor);
    const eng = normalizeTeamEngagement(latest.teamEngagement);
    const now = new Date().toISOString();
    const idea = {
      id: `idea_${crypto.randomUUID()}`,
      projectId,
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
    return { idea, actor, projectId };
  }, { keys: ['teamEngagement', 'userPreferences'] });

  if (outcome.skipWrite) return res.status(outcome.status || 400).json({ ok: false, error: outcome.error });
  if (written) emitEngagementEvent(db, outcome.projectId);
  res.status(201).json({ ok: true, idea: outcome.idea, engagement: buildEngagementSummary(db, outcome.actor, new Date(), outcome.projectId) });
}));

app.post('/api/engagement/ideas/:id/upvote', requireAuth, asyncRoute(async (req, res) => {
  const ideaId = cleanSingleLine(req.params.id, 100);
  if (!ideaId) return res.status(400).json({ ok: false, error: 'Idea ID is required.' });
  const { db, outcome, written } = await mutateDB(latest => {
    ensureProjectsState(latest);
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
    const projectId = sessionProjectIdFor(latest, req.auth.session.tokenHash, actor);
    const eng = normalizeTeamEngagement(latest.teamEngagement);
    const idea = eng.ideas.find(item => item.id === ideaId && normalizeProjectId(item.projectId) === projectId);
    if (!idea) return { skipWrite: true, status: 404, error: 'Idea not found.' };
    const exists = idea.upvoterIds.includes(actor.id);
    idea.upvoterIds = exists ? idea.upvoterIds.filter(uid => uid !== actor.id) : [...idea.upvoterIds, actor.id];
    idea.updatedAt = new Date().toISOString();
    latest.teamEngagement = eng;
    return { idea, actor, projectId };
  }, { keys: ['teamEngagement'] });

  if (outcome.skipWrite) return res.status(outcome.status || 400).json({ ok: false, error: outcome.error });
  if (written) emitEngagementEvent(db, outcome.projectId);
  res.json({ ok: true, idea: outcome.idea, engagement: buildEngagementSummary(db, outcome.actor, new Date(), outcome.projectId) });
}));

app.patch('/api/engagement/ideas/:id/status', requireAuth, asyncRoute(async (req, res) => {
  const ideaId = cleanSingleLine(req.params.id, 100);
  const status = cleanSingleLine(req.body && req.body.status, 30).toLowerCase();
  if (!ideaId || !IDEA_STATUSES.includes(status)) {
    return res.status(400).json({ ok: false, error: 'Invalid idea status.' });
  }
  const { db, outcome, written } = await mutateDB(latest => {
    ensureProjectsState(latest);
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
    if (actor.role !== 'Admin' && actor.role !== 'Moderator') {
      return { skipWrite: true, status: 403, error: 'Only Admins and Moderators can update idea status.' };
    }
    const projectId = sessionProjectIdFor(latest, req.auth.session.tokenHash, actor);
    const eng = normalizeTeamEngagement(latest.teamEngagement);
    const idea = eng.ideas.find(item => item.id === ideaId && normalizeProjectId(item.projectId) === projectId);
    if (!idea) return { skipWrite: true, status: 404, error: 'Idea not found.' };
    const wasShipped = idea.status === 'shipped';
    idea.status = status;
    idea.updatedAt = new Date().toISOString();
    latest.teamEngagement = eng;
    if (!wasShipped && status === 'shipped' && idea.authorId) {
      awardCompanionXp(latest, idea.authorId, 25);
    }
    return { idea, actor, projectId };
  }, { keys: ['teamEngagement', 'userPreferences'] });

  if (outcome.skipWrite) return res.status(outcome.status || 400).json({ ok: false, error: outcome.error });
  if (written) emitEngagementEvent(db, outcome.projectId);
  res.json({ ok: true, idea: outcome.idea, engagement: buildEngagementSummary(db, outcome.actor, new Date(), outcome.projectId) });
}));

app.delete('/api/engagement/ideas/:id', requireAuth, asyncRoute(async (req, res) => {
  const ideaId = cleanSingleLine(req.params.id, 100);
  if (!ideaId) return res.status(400).json({ ok: false, error: 'Idea ID is required.' });
  const { db, outcome, written } = await mutateDB(latest => {
    ensureProjectsState(latest);
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Your session has expired. Please sign in again.' };
    const projectId = sessionProjectIdFor(latest, req.auth.session.tokenHash, actor);
    const eng = normalizeTeamEngagement(latest.teamEngagement);
    const idea = eng.ideas.find(item => item.id === ideaId && normalizeProjectId(item.projectId) === projectId);
    if (!idea) return { skipWrite: true, status: 404, error: 'Idea not found.' };
    if (!canManageEngagementItem(actor, idea.authorId)) {
      return { skipWrite: true, status: 403, error: 'You cannot delete this idea.' };
    }
    eng.ideas = eng.ideas.filter(item => item.id !== ideaId);
    latest.teamEngagement = eng;
    return { actor, projectId };
  }, { keys: ['teamEngagement'] });

  if (outcome.skipWrite) return res.status(outcome.status || 400).json({ ok: false, error: outcome.error });
  if (written) emitEngagementEvent(db, outcome.projectId);
  res.json({ ok: true, engagement: buildEngagementSummary(db, outcome.actor, new Date(), outcome.projectId) });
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
  const activeProjectId = sessionProjectIdFor(db, req.auth.session.tokenHash, actor);
  const clientProjectId = cleanSingleLine(req.query.projectId || '', 100);
  const projectChanged = Boolean(clientProjectId && clientProjectId !== activeProjectId);
  const sinceRevision = Number(req.query.sinceRevision);
  if (!projectChanged && Number.isFinite(sinceRevision) && sinceRevision === Number(db.revision)) {
    return res.json({ ok: true, unchanged: true, revision: db.revision, activeProjectId });
  }
  const full = publicState(db, actor, activeProjectId);
  let clientHashes = {};
  if (!projectChanged && typeof req.query.hashes === 'string' && req.query.hashes.trim()) {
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
    if (projectChanged || clientHashes[key] !== h) {
      changedSections[key] = val;
      changedKeys.push(key);
    }
  }
  res.json({
    ok: true,
    unchanged: false,
    revision: full.revision,
    activeProjectId: full.activeProjectId,
    activeProject: full.activeProject,
    projects: full.projects,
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

// =========================================================================
// MARKETPLACE & STORE OPERATOR API (Strict Store / Workspace Isolation)
// =========================================================================
app.get('/api/marketplace/store', requireAuth, asyncRoute(async (req, res) => {
  await syncDBIfStale();
  const db = readDB();
  const actor = activeSessionUser(db, req.auth.session.tokenHash);
  if (!actor) return res.status(401).json({ ok: false, error: 'Please sign in again.' });
  if (actor.role !== 'Store') {
    return res.status(403).json({ ok: false, error: 'Only Store accounts can open the Store Operator portal.' });
  }
  const { value: payload } = await cache.getOrSet(
    `api:marketplace:store:${db.revision || 0}:${actor.id}`,
    20000,
    async () => buildStorePortalPayload(db, actor)
  );
  const pagedProducts = paginateArray(payload.products || [], req.query, { defaultLimit: 40, maxLimit: 200 });
  applyPaginationHeaders(res, pagedProducts.pagination);
  return res.json({
    ok: true,
    ...payload,
    products: pagedProducts.isPaginatedRequest ? pagedProducts.items : payload.products,
    pagination: pagedProducts.pagination
  });
}));

app.put('/api/marketplace/store/profile', requireAuth, asyncRoute(async (req, res) => {
  const { db, outcome } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Please sign in again.' };
    if (actor.role !== 'Store') return { skipWrite: true, status: 403, error: 'Only Store managers can edit store details.' };
    try {
      const profile = updateStoreProfile(latest, actor, req.body || {});
      return { actor, profile };
    } catch (err) {
      return { skipWrite: true, status: err.status || 400, error: err.message };
    }
  }, { keys: ['marketplace'] });
  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
  emitMarketplaceSync(db);
  return res.json({ ok: true, profile: outcome.profile, ...buildStorePortalPayload(db, outcome.actor) });
}));

app.post('/api/marketplace/store/products', requireAuth, asyncRoute(async (req, res) => {
  const incomingBody = req.body && typeof req.body === 'object' ? { ...req.body } : {};
  if (typeof incomingBody.imageData === 'string' && incomingBody.imageData.trim()) {
    incomingBody.imageData = await convertDataUrlToWebp(incomingBody.imageData, { maxWidth: 1200, maxHeight: 1200, quality: 80 });
  }
  const { db, outcome } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Please sign in again.' };
    if (actor.role !== 'Store') return { skipWrite: true, status: 403, error: 'Only Store accounts can add store products.' };
    try {
      const product = createMarketplaceProduct(latest, actor, incomingBody);
      return { actor, product };
    } catch (err) {
      return { skipWrite: true, status: err.status || 400, error: err.message };
    }
  }, { keys: ['marketplace'] });
  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
  emitMarketplaceSync(db);
  return res.status(201).json({ ok: true, product: outcome.product, ...buildStorePortalPayload(db, outcome.actor) });
}));

app.patch('/api/marketplace/store/products/:id', requireAuth, asyncRoute(async (req, res) => {
  const incomingBody = req.body && typeof req.body === 'object' ? { ...req.body } : {};
  if (typeof incomingBody.imageData === 'string' && incomingBody.imageData.trim()) {
    incomingBody.imageData = await convertDataUrlToWebp(incomingBody.imageData, { maxWidth: 1200, maxHeight: 1200, quality: 80 });
  }
  const { db, outcome } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Please sign in again.' };
    if (actor.role !== 'Store' && actor.role !== 'Admin') return { skipWrite: true, status: 403, error: 'Only Store managers can edit products.' };
    try {
      const product = updateMarketplaceProduct(latest, actor, req.params.id, incomingBody);
      return { actor, product };
    } catch (err) {
      return { skipWrite: true, status: err.status || 400, error: err.message };
    }
  }, { keys: ['marketplace'] });
  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
  emitMarketplaceSync(db);
  return res.json({ ok: true, product: outcome.product, ...(outcome.actor.role === 'Store' ? buildStorePortalPayload(db, outcome.actor) : {}) });
}));

app.delete('/api/marketplace/store/products/:id', requireAuth, asyncRoute(async (req, res) => {
  const { db, outcome } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Please sign in again.' };
    if (actor.role !== 'Store' && actor.role !== 'Admin') return { skipWrite: true, status: 403, error: 'Only Store managers can delete products.' };
    try {
      deleteMarketplaceProduct(latest, actor, req.params.id);
      return { actor };
    } catch (err) {
      return { skipWrite: true, status: err.status || 400, error: err.message };
    }
  }, { keys: ['marketplace'] });
  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
  emitMarketplaceSync(db);
  return res.json({ ok: true, ...(outcome.actor.role === 'Store' ? buildStorePortalPayload(db, outcome.actor) : {}) });
}));

app.post('/api/marketplace/store/quotations', requireAuth, asyncRoute(async (req, res) => {
  const { db, outcome } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Please sign in again.' };
    if (actor.role !== 'Store') return { skipWrite: true, status: 403, error: 'Only Store accounts can add quotations.' };
    try {
      const quotation = createMarketplaceQuotation(latest, actor, req.body || {});
      return { actor, quotation };
    } catch (err) {
      return { skipWrite: true, status: err.status || 400, error: err.message };
    }
  }, { keys: ['marketplace'] });
  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
  emitMarketplaceSync(db);
  return res.status(201).json({ ok: true, quotation: outcome.quotation, ...buildStorePortalPayload(db, outcome.actor) });
}));

app.patch('/api/marketplace/store/quotations/:id', requireAuth, asyncRoute(async (req, res) => {
  const { db, outcome } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Please sign in again.' };
    if (actor.role !== 'Store' && actor.role !== 'Admin') return { skipWrite: true, status: 403, error: 'Only Store managers can edit quotations.' };
    try {
      const quotation = updateMarketplaceQuotation(latest, actor, req.params.id, req.body || {});
      return { actor, quotation };
    } catch (err) {
      return { skipWrite: true, status: err.status || 400, error: err.message };
    }
  }, { keys: ['marketplace'] });
  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
  emitMarketplaceSync(db);
  return res.json({ ok: true, quotation: outcome.quotation, ...(outcome.actor.role === 'Store' ? buildStorePortalPayload(db, outcome.actor) : {}) });
}));

app.delete('/api/marketplace/store/quotations/:id', requireAuth, asyncRoute(async (req, res) => {
  const { db, outcome } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Please sign in again.' };
    if (actor.role !== 'Store' && actor.role !== 'Admin') return { skipWrite: true, status: 403, error: 'Only Store managers can delete quotations.' };
    try {
      deleteMarketplaceQuotation(latest, actor, req.params.id);
      return { actor };
    } catch (err) {
      return { skipWrite: true, status: err.status || 400, error: err.message };
    }
  }, { keys: ['marketplace'] });
  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
  emitMarketplaceSync(db);
  return res.json({ ok: true, ...(outcome.actor.role === 'Store' ? buildStorePortalPayload(db, outcome.actor) : {}) });
}));

app.get('/api/marketplace/feed', requireAuth, asyncRoute(async (req, res) => {
  await syncDBIfStale();
  const db = readDB();
  const actor = activeSessionUser(db, req.auth.session.tokenHash);
  if (!actor) return res.status(401).json({ ok: false, error: 'Please sign in again.' });
  if (actor.role === 'Store') {
    return res.status(403).json({ ok: false, error: 'Store accounts use the Store Operator portal.' });
  }
  const { value: feed } = await cache.getOrSet(
    `api:marketplace:feed:${db.revision || 0}:${actor.id}`,
    20000,
    async () => buildMarketplaceFeedPayload(db, actor)
  );
  const pagedProducts = paginateArray(feed.products || [], req.query, { defaultLimit: 40, maxLimit: 200 });
  applyPaginationHeaders(res, pagedProducts.pagination);
  return res.json({
    ok: true,
    ...feed,
    products: pagedProducts.isPaginatedRequest ? pagedProducts.items : feed.products,
    pagination: pagedProducts.pagination
  });
}));

app.post('/api/marketplace/products/:id/like', requireAuth, asyncRoute(async (req, res) => {
  const { db, outcome } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Please sign in again.' };
    if (actor.role === 'Store') return { skipWrite: true, status: 403, error: 'Store accounts cannot like posts.' };
    try {
      const result = toggleMarketplaceProductLike(latest, actor, req.params.id);
      return { actor, result };
    } catch (err) {
      return { skipWrite: true, status: err.status || 400, error: err.message };
    }
  }, { keys: ['marketplace'] });
  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
  emitMarketplaceSync(db);
  return res.json({ ok: true, ...outcome.result });
}));

app.post('/api/marketplace/products/:id/comments', requireAuth, asyncRoute(async (req, res) => {
  const { db, outcome } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Please sign in again.' };
    if (actor.role === 'Store') {
      const mp = ensureMarketplaceState(latest);
      const prod = mp.products.find(p => p && p.id === req.params.id);
      if (!prod || prod.storeUserId !== actor.id) {
        return { skipWrite: true, status: 403, error: 'You can only reply to comments on your own store products.' };
      }
    }
    try {
      const result = addMarketplaceProductComment(latest, actor, req.params.id, req.body && req.body.body);
      return { actor, result };
    } catch (err) {
      return { skipWrite: true, status: err.status || 400, error: err.message };
    }
  }, { keys: ['marketplace'] });
  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
  emitMarketplaceSync(db);
  return res.status(201).json({ ok: true, ...outcome.result });
}));

app.delete('/api/marketplace/products/:id/comments/:commentId', requireAuth, asyncRoute(async (req, res) => {
  const { db, outcome } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Please sign in again.' };
    try {
      const result = deleteMarketplaceProductComment(latest, actor, req.params.id, req.params.commentId);
      return { actor, result };
    } catch (err) {
      return { skipWrite: true, status: err.status || 400, error: err.message };
    }
  }, { keys: ['marketplace'] });
  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
  emitMarketplaceSync(db);
  return res.json({ ok: true, ...outcome.result });
}));

app.post('/api/marketplace/requests', requireAuth, asyncRoute(async (req, res) => {
  const { db, outcome } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Please sign in again.' };
    if (actor.role === 'Store') return { skipWrite: true, status: 403, error: 'Store accounts cannot raise product requests.' };
    try {
      const requestItem = createMarketplaceProductRequest(latest, actor, req.body || {});
      return { actor, requestItem };
    } catch (err) {
      return { skipWrite: true, status: err.status || 400, error: err.message };
    }
  }, { keys: ['marketplace'] });
  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
  emitMarketplaceSync(db);
  return res.status(201).json({ ok: true, request: outcome.requestItem, ...buildMarketplaceFeedPayload(db, outcome.actor) });
}));

app.post('/api/marketplace/requests/:id/reply', requireAuth, asyncRoute(async (req, res) => {
  const { db, outcome } = await mutateDB(latest => {
    const actor = activeSessionUser(latest, req.auth.session.tokenHash);
    if (!actor) return { skipWrite: true, status: 401, error: 'Please sign in again.' };
    try {
      const result = replyMarketplaceProductRequest(latest, actor, req.params.id, req.body || {});
      if (result.request && result.request.requesterId) {
        if (!Array.isArray(latest.notifications)) latest.notifications = [];
        latest.notifications.unshift({
          id: 'ntf-' + crypto.randomUUID(),
          userId: result.request.requesterId,
          title: result.markedRestocked ? `Restocked: ${result.request.productName}` : `Store Reply: ${result.request.productName}`,
          message: `${result.senderName}: ${result.replyText}`,
          category: 'marketplace',
          type: result.markedRestocked ? 'success' : 'info',
          read: false,
          createdAt: new Date().toISOString()
        });
        if (latest.notifications.length > 2000) latest.notifications = latest.notifications.slice(0, 2000);
      }
      return { actor, ...result };
    } catch (err) {
      return { skipWrite: true, status: err.status || 400, error: err.message };
    }
  }, { keys: ['marketplace', 'notifications'] });
  if (outcome.skipWrite) return res.status(outcome.status).json({ ok: false, error: outcome.error });
  emitMarketplaceSync(db);
  emitNotificationsSync(db);
  return res.json({ ok: true, request: outcome.request, ...(outcome.actor.role === 'Store' ? buildStorePortalPayload(db, outcome.actor) : {}) });
}));

app.get('/api/state', requireAuth, asyncRoute(async (req, res) => {
  await syncDBIfStale();
  const db = readDB();
  const actor = activeSessionUser(db, req.auth.session.tokenHash);
  if (!actor) return res.status(401).json({ ok: false, error: 'Your session has expired. Please sign in again.' });
  const activeProjectId = actor.role === 'Store' ? null : sessionProjectIdFor(db, req.auth.session.tokenHash, actor);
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
    const effectiveJobById = new Map();
    const effectiveTaskMap = new Map();
    for (const job of effectiveState.jobs) {
      if (!job) continue;
      effectiveJobById.set(job.id, job);
      for (const task of job.tasks || []) {
        if (task) effectiveTaskMap.set(`${job.id}:${task.id}`, task);
      }
    }
    for (const item of newAssignmentNotifications) {
      const job = effectiveJobById.get(item.jobId);
      const task = effectiveTaskMap.get(`${item.jobId}:${item.taskId}`);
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
    const revokedAssignmentNotifications = [];
    for (const previousJob of db.jobs) for (const previousTask of previousJob.tasks || []) {
      const oldAssignee = previousTask.assignedTo || '';
      const nextTask = effectiveTaskMap.get(`${previousJob.id}:${previousTask.id}`);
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
      const nextJob = effectiveJobById.get(previousJob.id);
      if (!nextJob) continue;
      for (const previousTask of previousJob.tasks) {
        const nextTask = effectiveTaskMap.get(`${previousJob.id}:${previousTask.id}`);
        if (nextTask && !(previousTask.assignedTo || '') && nextTask.assignedTo === req.auth.user.id && previousTask.status !== nextTask.status) {
          automaticClaims.push({ projectNumber: nextJob.projectNumber, taskName: nextTask.name, projectId: nextJob.projectId || activeProjectId });
        }
      }
    }
    const existingLogIds = new Set(db.activityLogs.map(a => a && a.id));
    const nonProjectActions = new Set(['Punch In', 'Punch Out', 'Shift Extended for Overtime']);
    const scopedActivityAdditions = (Array.isArray(effectiveState.activityLogs) ? effectiveState.activityLogs : []).map(log => {
      if (!log || existingLogIds.has(log.id)) return log;
      if (nonProjectActions.has(log.action) || log.projectNumber === 'Attendance') return log;
      return { ...log, projectId: activeProjectId };
    });
    db.jobs = clone(effectiveState.jobs);
    db.personalTasks = clone(effectiveState.personalTasks || db.personalTasks || []);
    db.assignmentNotifications = [...newAssignmentNotifications, ...(Array.isArray(db.assignmentNotifications) ? db.assignmentNotifications : [])];
    db.notifications = [...persistentNotifications, ...db.notifications].slice(0, 50000);
    if (db.assignmentNotifications.length > 20000) {
      db.assignmentNotifications = db.assignmentNotifications.filter(item => !item.acknowledgedAt).concat(db.assignmentNotifications.filter(item => item.acknowledgedAt).slice(0, 5000));
    }
    // Activity history is server-owned and append-only. Merge only new entries;
    // never replace the authoritative history with a potentially stale browser copy.
    db.activityLogs = clone(mergeNewEntries(db.activityLogs, scopedActivityAdditions));
    for (const claim of automaticClaims) {
      appendActivity(db, req.auth.user, 'Task Auto-Assigned', claim.projectNumber, claim.taskName,
        'Unassigned', req.auth.user.name, '', 'Automatically assigned to the first user who updated its status.', claim.projectId);
    }
    db.attendanceLogs = clone(effectiveState.attendanceLogs);
    const previousForecastPlans = db.forecastPlans || [];
    const previousForecastByMonth = new Map(previousForecastPlans.filter(Boolean).map(item => [item.month, item]));
    db.forecastPlans = clone(effectiveState.forecastPlans || previousForecastPlans);
    for (const plan of db.forecastPlans) {
      const previousPlan = previousForecastByMonth.get(plan.month);
      if (!previousPlan || !same(previousPlan, plan)) {
        plan.updatedAt = new Date().toISOString();
        plan.updatedBy = req.auth.user.name;
      }
    }
    db.revision += 1;
    await writeDB(db);
    cache.invalidatePrefix('api:');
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
    maybeRenewSession(req, null, auth);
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

  const initialUserRole = socket.data && socket.data.user && socket.data.user.role;
  const initialUserId = socket.data && socket.data.user && socket.data.user.id;
  if (initialUserId && initialUserRole !== 'Store') {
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
      if (!active || active.role === 'Store' || !payload || typeof payload !== 'object') return;
      const channelId = String(payload.channelId || '').trim();
      if (!channelId || !canUserAccessChannel(active, channelId)) return;
      setUserTyping(socket, active, channelId, Boolean(payload.typing));
    } catch (_) { /* ignore malformed typing event */ }
  });

  socket.on('chat:delivered', payload => {
    void (async () => {
      try {
        const active = getActiveSocketUser(socket, readDB());
        if (!active || active.role === 'Store' || !payload || typeof payload !== 'object') return;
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
let resolveStorageReady = null;
const storageReadyPromise = new Promise(resolve => { resolveStorageReady = resolve; });

function waitForStorage(maxWaitMs = 8000) {
  if (storage || shuttingDown) return Promise.resolve(Boolean(storage));
  return new Promise(resolve => {
    let settled = false;
    const done = ready => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(Boolean(ready));
    };
    const timer = setTimeout(() => done(Boolean(storage)), maxWaitMs);
    if (typeof timer.unref === 'function') timer.unref();
    storageReadyPromise.then(() => done(Boolean(storage))).catch(() => done(false));
  });
}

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
    if (resolveStorageReady) {
      resolveStorageReady();
      resolveStorageReady = null;
    }
    if (process.env.NODE_ENV === 'production' && !process.env.SETUP_KEY && readDB().users.length === 0) {
      console.warn('WARNING: Set SETUP_KEY before exposing the first-run setup page publicly.');
    }
    // Capture a clean initial release safety checkpoint & enqueue background maintenance.
    void rollbackManager.captureCheckpoint(storage, readDB(), 'boot-verified').catch(() => {});
    jobQueue.enqueue('notifications:sweep', { reason: 'boot' }, { maxAttempts: 2 });
    jobQueue.enqueue('chat:retention', { reason: 'boot' }, { maxAttempts: 2 });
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

jobQueue.register('notifications:sweep', async () => {
  await runSmartNotificationCycle();
  await runPushDeliveryCycle();
  return { ok: true };
});
jobQueue.register('push:dispatch', async () => {
  await runPushDeliveryCycle();
  return { ok: true };
});
jobQueue.register('chat:retention', async () => {
  await runChatRetentionSweep();
  return { ok: true };
});
jobQueue.register('export:xlsx', async () => {
  const snapshot = readDB();
  const buffer = createXlsxWorkbook(snapshot);
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  return { buffer, filename: `FiberOps-Workspace-${stamp}.xlsx`, bytes: buffer.length };
});
jobQueue.register('backup:safety', async payload => {
  if (!storage) return { skipped: true };
  return rollbackManager.captureCheckpoint(storage, readDB(), (payload && payload.reason) || 'scheduled');
});

async function startServer() {
  const socketSessionSweep = setInterval(revalidateConnectedSockets, 15000);
  socketSessionSweep.unref();
  const smartNotificationSweep = setInterval(() => { jobQueue.enqueue('notifications:sweep', { reason: 'interval' }); }, 60000);
  smartNotificationSweep.unref();
  const pushDeliverySweep = setInterval(() => { jobQueue.enqueue('push:dispatch', { reason: 'interval' }); }, 20000);
  pushDeliverySweep.unref();
  const chatRetentionSweep = setInterval(() => { jobQueue.enqueue('chat:retention', { reason: 'interval' }); }, 60 * 60 * 1000);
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
    try { await cache.close(); } catch (_) {}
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

if (require.main === module) {
  startServer().catch(error => {
    console.error('FiberOps startup failed:', error.message);
    process.exit(1);
  });
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

module.exports = {
  app,
  server,
  io,
  startServer,
  shutdown,
  cache,
  latencyMonitor,
  jobQueue,
  rollbackManager
};
