'use strict';

const crypto = require('crypto');
const { promisify } = require('util');
const argon2 = require('argon2');

const scrypt = promisify(crypto.scrypt);

const ARGON2ID_OPTIONS = Object.freeze({
  type: argon2.argon2id,
  memoryCost: Number.parseInt(process.env.ARGON2_MEMORY_KB || '', 10) || 19456, // 19 MiB OWASP baseline
  timeCost: Number.parseInt(process.env.ARGON2_TIME_COST || '', 10) || 2,
  parallelism: Number.parseInt(process.env.ARGON2_PARALLELISM || '', 10) || 1
});

function isArgon2Hash(hash) {
  return typeof hash === 'string' && hash.startsWith('$argon2id$');
}

async function hashPasswordArgon2id(password) {
  if (typeof password !== 'string' || !password.length) {
    throw new Error('Password cannot be empty.');
  }
  const passwordHash = await argon2.hash(password, ARGON2ID_OPTIONS);
  return {
    passwordHash,
    passwordSalt: crypto.randomBytes(16).toString('hex'),
    passwordAlg: 'argon2id'
  };
}

async function verifyScryptLegacy(password, user) {
  if (!user || !user.passwordHash || !user.passwordSalt) return false;
  const key = await scrypt(password, user.passwordSalt, 64, {
    N: 16384,
    r: 8,
    p: 1,
    maxmem: 64 * 1024 * 1024
  });
  const a = Buffer.from(key.toString('hex'), 'hex');
  const b = Buffer.from(String(user.passwordHash), 'hex');
  return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Verifies against Argon2id first, falling back seamlessly to legacy scrypt hashes
 * and signalling `needsRehash: true` so existing logins transparently upgrade to Argon2id.
 */
async function verifyPasswordWithUpgrade(password, user) {
  if (typeof password !== 'string' || !password.length || !user || !user.passwordHash) {
    return { valid: false, needsRehash: false };
  }
  if (isArgon2Hash(user.passwordHash)) {
    try {
      const valid = await argon2.verify(user.passwordHash, password);
      const needsRehash = valid && argon2.needsRehash(user.passwordHash, ARGON2ID_OPTIONS);
      return { valid, needsRehash };
    } catch (_) {
      return { valid: false, needsRehash: false };
    }
  }
  try {
    const valid = await verifyScryptLegacy(password, user);
    return { valid, needsRehash: valid };
  } catch (_) {
    return { valid: false, needsRehash: false };
  }
}

function isSecureCookieContext(res, env = process.env) {
  const req = res && res.req;
  const forwardedProto = req && req.headers
    ? String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase()
    : '';
  const host = req && req.headers ? String(req.headers.host || '').toLowerCase() : '';
  const isLocalHost = host.startsWith('localhost') || host.startsWith('127.0.0.1') || host.startsWith('[::1]');
  if (forwardedProto === 'https' || Boolean(req && req.secure)) return true;
  if (env.NODE_ENV === 'production' && !isLocalHost) return true;
  return false;
}

function formatCookieHeader(name, value, {
  maxAgeSeconds = 0,
  path = '/',
  httpOnly = true,
  secure = false,
  sameSite = secure ? 'None' : 'Lax',
  partitioned = secure
} = {}) {
  const parts = [
    `${name}=${encodeURIComponent(String(value ?? ''))}`,
    `Path=${path}`,
    `Max-Age=${Math.max(0, Math.floor(Number(maxAgeSeconds) || 0))}`
  ];
  if (httpOnly) parts.push('HttpOnly');
  parts.push(`SameSite=${sameSite}`);
  if (secure) {
    parts.push('Secure');
    if (partitioned && sameSite === 'None') parts.push('Partitioned');
  }
  return parts.join('; ');
}

function setSecureHttpCookie(res, name, value, options = {}) {
  const secure = Object.hasOwn(options, 'secure')
    ? Boolean(options.secure)
    : isSecureCookieContext(res);
  const header = formatCookieHeader(name, value, { ...options, secure });
  if (typeof res.append === 'function') res.append('Set-Cookie', header);
  else res.setHeader('Set-Cookie', header);
  return header;
}

/**
 * Sliding/fixed window rate limiter using bounded in-memory TTL stores.
 */
function createDistributedRateLimiter({
  cache = null,
  prefix = 'rl',
  max = 60,
  windowMs = 60000,
  keyFn = null,
  message = 'Too many attempts. Please try again later.'
} = {}) {
  const localHits = new Map();
  const maxLocalEntries = 10000;

  function pruneLocal(now) {
    if (localHits.size < maxLocalEntries) return;
    for (const [k, entry] of localHits.entries()) {
      if (!entry || entry.resetAt <= now) localHits.delete(k);
    }
    while (localHits.size >= maxLocalEntries) {
      const oldest = localHits.keys().next().value;
      if (!oldest) break;
      localHits.delete(oldest);
    }
  }

  return async function rateLimitMiddleware(req, res, next) {
    const now = Date.now();
    const identity = typeof keyFn === 'function'
      ? keyFn(req)
      : `${req.ip || req.socket?.remoteAddress || 'unknown'}:${req.baseUrl || ''}${req.path || ''}`;
    const storeKey = `${prefix}:${identity}`;
    let count = 1;
    let resetAt = now + windowMs;

    if (cache && typeof cache.incrementWindow === 'function') {
      const resWin = await cache.incrementWindow(storeKey, windowMs);
      if (resWin && Number.isFinite(resWin.count)) {
        count = resWin.count;
        resetAt = resWin.resetAt;
      }
    } else {
      pruneLocal(now);
      let entry = localHits.get(storeKey);
      if (!entry || entry.resetAt <= now) {
        entry = { count: 1, resetAt: now + windowMs };
        localHits.set(storeKey, entry);
      } else {
        entry.count += 1;
      }
      count = entry.count;
      resetAt = entry.resetAt;
    }

    const remaining = Math.max(0, max - count);
    const retryAfterSec = Math.max(1, Math.ceil((resetAt - now) / 1000));
    if (res && typeof res.setHeader === 'function') {
      res.setHeader('X-RateLimit-Limit', String(max));
      res.setHeader('X-RateLimit-Remaining', String(remaining));
      res.setHeader('X-RateLimit-Reset', String(Math.ceil(resetAt / 1000)));
    }
    if (count > max) {
      if (res && typeof res.setHeader === 'function') {
        res.setHeader('Retry-After', String(retryAfterSec));
      }
      return res.status(429).json({ ok: false, error: message, retryAfterSec });
    }
    return next();
  };
}

/**
 * Ensures safe SQL identifier formatting for any dynamic internal table/column helper.
 * Application queries always use parameterized `$1..$n` placeholders via pg.
 */
function assertSafeSqlIdentifier(identifier) {
  if (typeof identifier !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(identifier)) {
    throw new Error(`Unsafe SQL identifier rejected: ${String(identifier)}`);
  }
  return identifier;
}

module.exports = {
  ARGON2ID_OPTIONS,
  isArgon2Hash,
  hashPasswordArgon2id,
  verifyScryptLegacy,
  verifyPasswordWithUpgrade,
  isSecureCookieContext,
  formatCookieHeader,
  setSecureHttpCookie,
  createDistributedRateLimiter,
  assertSafeSqlIdentifier
};
