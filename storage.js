'use strict';

const fs = require('fs');
const path = require('path');
const { postgresPoolOptions, elapsedMilliseconds } = require('./connectivity');
const { emptyTeamEngagement, normalizeTeamEngagement } = require('./engagement');
const { ensureProjectsState } = require('./projects');
const { emptyMarketplace, normalizeMarketplace } = require('./marketplace');
const { assertSafeSqlIdentifier } = require('./security-core');

const ALLOWED_PATCH_KEYS = new Set(Object.keys(emptyDB()));

const MAX_BACKUPS = 10;
const POSTGRES_LOCK_KEY = '731948205114';

function emptyDB() {
  const now = new Date().toISOString();
  return {
    schemaVersion: 2,
    revision: 0,
    users: [],
    userPreferences: {},
    projects: [],
    jobs: [],
    activityLogs: [],
    adminAuditLogs: [],
    attendanceLogs: [],
    leaveRecords: [],
    assignmentNotifications: [],
    notifications: [],
    pushSubscriptions: [],
    shiftReminderSnoozes: [],
    forecastPlans: [],
    personalTasks: [],
    guidelines: [],
    helpPosts: [],
    chatMessages: [],
    chatReads: {},
    chatDelivered: {},
    oauthIdentities: [],
    teamEngagement: emptyTeamEngagement(),
    marketplace: emptyMarketplace(),
    sessions: [],
    settings: { maintenanceMode: false },
    createdAt: now,
    updatedAt: now
  };
}

function normalizeDB(value) {
  const db = { ...emptyDB(), ...(value && typeof value === 'object' ? value : {}) };
  for (const key of ['users', 'projects', 'jobs', 'activityLogs', 'adminAuditLogs', 'attendanceLogs', 'leaveRecords', 'assignmentNotifications', 'notifications', 'pushSubscriptions', 'shiftReminderSnoozes', 'forecastPlans', 'personalTasks', 'guidelines', 'helpPosts', 'chatMessages', 'oauthIdentities', 'sessions']) {
    if (!Array.isArray(db[key])) db[key] = [];
  }
  if (!db.chatReads || typeof db.chatReads !== 'object' || Array.isArray(db.chatReads)) db.chatReads = {};
  if (!db.chatDelivered || typeof db.chatDelivered !== 'object' || Array.isArray(db.chatDelivered)) db.chatDelivered = {};
  db.teamEngagement = normalizeTeamEngagement(db.teamEngagement);
  db.marketplace = normalizeMarketplace(db.marketplace);
  ensureProjectsState(db);
  if (!db.userPreferences || typeof db.userPreferences !== 'object' || Array.isArray(db.userPreferences)) db.userPreferences = {};
  if (!db.settings || typeof db.settings !== 'object' || Array.isArray(db.settings)) db.settings = { maintenanceMode: false };
  db.settings.maintenanceMode = Boolean(db.settings.maintenanceMode);
  db.revision = Number.isFinite(Number(db.revision)) ? Number(db.revision) : 0;
  db.schemaVersion = 2;
  return db;
}

function cloneDB(db) {
  return JSON.parse(JSON.stringify(db));
}

function readLegacyFile(dbPath) {
  if (!fs.existsSync(dbPath)) return null;
  try {
    return normalizeDB(JSON.parse(fs.readFileSync(dbPath, 'utf8')));
  } catch (error) {
    error.message = `Legacy database file could not be read; refusing to start: ${error.message}`;
    throw error;
  }
}

class FileStorage {
  constructor(dataDir, logger = console) {
    this.dataDir = path.resolve(dataDir);
    this.dbPath = path.join(this.dataDir, 'db.json');
    this.backupDir = path.join(this.dataDir, 'backups');
    this.logger = logger;
    this.state = null;
  }

  async init() {
    fs.mkdirSync(this.dataDir, { recursive: true });
    fs.mkdirSync(this.backupDir, { recursive: true });
    this.state = readLegacyFile(this.dbPath) || emptyDB();
    return this;
  }

  read() {
    if (!this.state) throw new Error('File storage has not been initialized.');
    return this.state;
  }

  async write(db) {
    db.updatedAt = new Date().toISOString();
    const snapshot = cloneDB(db);
    const tmpPath = `${this.dbPath}.${process.pid}.tmp`;
    const fd = fs.openSync(tmpPath, 'w', 0o600);
    try {
      fs.writeFileSync(fd, JSON.stringify(snapshot, null, 2), 'utf8');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    if (fs.existsSync(this.dbPath)) {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      fs.copyFileSync(this.dbPath, path.join(this.backupDir, `db-${stamp}.json`));
      const backups = fs.readdirSync(this.backupDir).filter(name => name.endsWith('.json')).sort();
      while (backups.length > MAX_BACKUPS) {
        fs.unlinkSync(path.join(this.backupDir, backups.shift()));
      }
    }
    fs.renameSync(tmpPath, this.dbPath);
    this.state = db;
  }

  async createSafetyBackup(db, reason = 'pre-restore') {
    const backupDir = path.join(this.backupDir, 'safety');
    fs.mkdirSync(backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backup = cloneDB({ ...db, sessions: [], pushSubscriptions: [] });
    const file = path.join(backupDir, `fiberops-${reason}-${stamp}.json`);
    fs.writeFileSync(file, JSON.stringify({ format: 'fiberops-safety-backup', version: 1, createdAt: new Date().toISOString(), data: backup }, null, 2), { mode: 0o600 });
    const files = fs.readdirSync(backupDir).filter(name => name.endsWith('.json')).sort();
    while (files.length > 5) fs.unlinkSync(path.join(backupDir, files.shift()));
    return { id: file, createdAt: new Date().toISOString() };
  }

  async latestSafetyBackup() {
    const backupDir = path.join(this.backupDir, 'safety');
    if (!fs.existsSync(backupDir)) return null;
    const files = fs.readdirSync(backupDir).filter(name => name.endsWith('.json'));
    if (!files.length) return null;
    // Backup filenames include a reason before the timestamp, so lexical order
    // does not reliably identify the newest backup across different reasons.
    files.sort((a, b) => fs.statSync(path.join(backupDir, b)).mtimeMs - fs.statSync(path.join(backupDir, a)).mtimeMs);
    const file = path.join(backupDir, files[0]);
    return { id: file, body: fs.readFileSync(file) };
  }

  async patchKeys(db, _keys) {
    return this.write(db);
  }

  async refreshFromDatabase() {}

  async syncIfStale() {
    return false;
  }

  async health() {
    return { ok: true, backend: 'file' };
  }

  async close() {}
}

class PostgresStorage {
  constructor(connectionString, dataDir, logger = console, PoolClass = null) {
    this.connectionString = connectionString;
    this.PoolClass = PoolClass;
    this.dataDir = path.resolve(dataDir);
    this.dbPath = path.join(this.dataDir, 'db.json');
    this.logger = logger;
    this.pool = null;
    this.state = null;
    this.writeQueue = Promise.resolve();
  }

  async init() {
    const Pool = this.PoolClass || require('pg').Pool;
    const pool = new Pool({
      connectionString: this.connectionString,
      ...postgresPoolOptions()
    });
    pool.on('error', error => this.logger.error('Neon PostgreSQL idle client error:', error.message));

    let client = null;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock($1::bigint)', [POSTGRES_LOCK_KEY]);
      if (process.env.NODE_ENV === 'test' && process.env.FIBEROPS_TEST_RESET_DB === '1') {
        await client.query('DROP TABLE IF EXISTS fiberops_state');
      }
      await client.query(`
        CREATE TABLE IF NOT EXISTS fiberops_state (
          id SMALLINT PRIMARY KEY CHECK (id = 1),
          revision BIGINT NOT NULL,
          payload JSONB NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
      // Small, separate safety-snapshot store for destructive restores. This does not
      // normalize or migrate the live workspace JSONB schema.
      await client.query(`
        CREATE TABLE IF NOT EXISTS fiberops_safety_backups (
          id BIGSERIAL PRIMARY KEY,
          reason TEXT NOT NULL,
          revision BIGINT NOT NULL,
          payload JSONB NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
      const result = await client.query('SELECT revision, payload FROM fiberops_state WHERE id = 1 FOR UPDATE');
      if (result.rowCount) {
        this.state = normalizeDB(result.rows[0].payload);
        if (Number(this.state.revision) !== Number(result.rows[0].revision)) {
          throw new Error('Neon database revision metadata does not match the stored workspace payload.');
        }
      } else {
        // One-time migration: if a local JSON database exists beside the app, seed Neon from it.
        // On Render Free the filesystem is ephemeral, so a new deployment starts with an empty workspace.
        const legacy = readLegacyFile(this.dbPath);
        const initial = legacy || emptyDB();
        await client.query(
          'INSERT INTO fiberops_state (id, revision, payload, updated_at) VALUES (1, $1, $2::jsonb, NOW())',
          [initial.revision, JSON.stringify(initial)]
        );
        this.state = initial;
        if (legacy) this.logger.info('Imported existing DATA_DIR/db.json into Neon PostgreSQL.');
      }
      await client.query('COMMIT');
      this.pool = pool;
    } catch (error) {
      if (client) {
        try { await client.query('ROLLBACK'); } catch (_) {}
      }
      this.pool = null;
      if (client) {
        try { client.release(true); } catch (_) {}
        client = null;
      }
      try { await pool.end(); } catch (_) {}
      throw error;
    } finally {
      if (client) client.release();
    }
    return this;
  }

  read() {
    if (!this.state) throw new Error('Neon PostgreSQL storage has not been initialized.');
    return this.state;
  }

  async refreshFromDatabase() {
    const result = await this.pool.query('SELECT revision, payload FROM fiberops_state WHERE id = 1');
    if (result.rowCount) {
      const fresh = normalizeDB(result.rows[0].payload);
      if (Number(fresh.revision) !== Number(result.rows[0].revision)) {
        throw new Error('Neon database revision metadata does not match the stored workspace payload.');
      }
      this.state = fresh;
    }
  }

  async syncIfStale() {
    if (!this.pool) return false;
    const result = await this.pool.query('SELECT revision FROM fiberops_state WHERE id = 1');
    if (!result.rowCount) return false;
    const remoteRevision = Number(result.rows[0].revision);
    const localRevision = this.state ? Number(this.state.revision) : NaN;
    if (remoteRevision !== localRevision) {
      await this.refreshFromDatabase();
      return true;
    }
    return false;
  }

  async write(db) {
    db.updatedAt = new Date().toISOString();
    const expectedRevision = Number(db.revision) - 1;
    const targetRevision = db.revision;
    const serialized = JSON.stringify(db);
    const persist = async () => {
      try {
        // One atomic compare-and-swap removes the previous SELECT FOR UPDATE +
        // UPDATE round trip. PostgreSQL serializes the conditional row update,
        // so two Render instances cannot both commit the same base revision.
        const result = await this.pool.query(
          `UPDATE fiberops_state
             SET revision = $1, payload = $2::jsonb, updated_at = NOW()
           WHERE id = 1 AND revision = $3
           RETURNING revision`,
          [targetRevision, serialized, expectedRevision]
        );
        if (!result.rowCount) {
          await this.refreshFromDatabase();
          const conflict = new Error('The Neon workspace was updated by another app instance. Latest data has been reloaded; retry the change.');
          conflict.code = 'REVISION_CONFLICT';
          throw conflict;
        }
        // If another caller mutated the shared object while this write was
        // queued, restore the committed snapshot so local revision never drifts
        // from the stored Neon row.
        this.state = Number(db.revision) === Number(targetRevision) ? db : normalizeDB(JSON.parse(serialized));
      } catch (error) {
        if (error.code !== 'REVISION_CONFLICT') {
          try { await this.refreshFromDatabase(); } catch (refreshError) {
            this.logger.error('Could not refresh workspace after a database write error:', refreshError.message);
          }
        }
        throw error;
      }
    };

    const pending = this.writeQueue.then(persist, persist);
    this.writeQueue = pending.catch(() => {});
    await pending;
  }

  async createSafetyBackup(db, reason = 'pre-restore') {
    const snapshot = cloneDB({ ...db, sessions: [] });
    const result = await this.pool.query(
      'INSERT INTO fiberops_safety_backups (reason, revision, payload) VALUES ($1, $2, $3::jsonb) RETURNING id, created_at',
      [reason, Number(snapshot.revision) || 0, JSON.stringify({ format: 'fiberops-safety-backup', version: 1, createdAt: new Date().toISOString(), data: snapshot })]
    );
    await this.pool.query(`DELETE FROM fiberops_safety_backups WHERE id NOT IN (SELECT id FROM fiberops_safety_backups ORDER BY id DESC LIMIT 5)`);
    return { id: String(result.rows[0].id), createdAt: result.rows[0].created_at };
  }

  async latestSafetyBackup() {
    const result = await this.pool.query('SELECT id, payload FROM fiberops_safety_backups ORDER BY id DESC LIMIT 1');
    if (!result.rowCount) return null;
    return { id: String(result.rows[0].id), body: Buffer.from(JSON.stringify(result.rows[0].payload, null, 2), 'utf8') };
  }

  async patchKeys(db, keys) {
    if (!Array.isArray(keys) || !keys.length) return this.write(db);
    const uniqueKeys = [...new Set([...keys, 'revision', 'updatedAt'])];
    for (const key of uniqueKeys) {
      try {
        const safeKey = assertSafeSqlIdentifier(key);
        if (!ALLOWED_PATCH_KEYS.has(safeKey)) {
          this.logger.warn?.(`PostgresStorage.patchKeys fell back to full write because key "${key}" is unknown.`);
          return this.write(db);
        }
      } catch {
        this.logger.warn?.(`PostgresStorage.patchKeys fell back to full write because key "${key}" is not a safe identifier.`);
        return this.write(db);
      }
    }
    db.updatedAt = new Date().toISOString();
    const expectedRevision = Number(db.revision) - 1;
    const targetRevision = db.revision;
    const params = [targetRevision, expectedRevision];
    let expr = 'payload';
    for (const key of uniqueKeys) {
      const serializedValue = JSON.stringify(db[key]);
      if (serializedValue === undefined) {
        this.logger.warn?.(`PostgresStorage.patchKeys fell back to full write because key "${key}" is undefined.`);
        return this.write(db);
      }
      const keyIdx = params.push(key);
      const valIdx = params.push(serializedValue);
      expr = `jsonb_set(${expr}, ARRAY[$${keyIdx}::text], $${valIdx}::jsonb, true)`;
    }
    const sql = `
      UPDATE fiberops_state
         SET revision = $1,
             payload = ${expr},
             updated_at = NOW()
       WHERE id = 1 AND revision = $2
       RETURNING revision
    `;
    const persist = async () => {
      try {
        const result = await this.pool.query(sql, params);
        if (!result.rowCount) {
          await this.refreshFromDatabase();
          const conflict = new Error('The Neon workspace was updated by another app instance. Latest data has been reloaded; retry the change.');
          conflict.code = 'REVISION_CONFLICT';
          throw conflict;
        }
        if (Number(db.revision) !== Number(targetRevision)) {
          await this.refreshFromDatabase();
        } else {
          this.state = db;
        }
      } catch (error) {
        if (error.code !== 'REVISION_CONFLICT') {
          try { await this.refreshFromDatabase(); } catch (refreshError) {
            this.logger.error('Could not refresh workspace after a database write error:', refreshError.message);
          }
        }
        throw error;
      }
    };

    const pending = this.writeQueue.then(persist, persist);
    this.writeQueue = pending.catch(() => {});
    await pending;
  }

  async health() {
    const startedAt = process.hrtime.bigint();
    await this.pool.query('SELECT 1');
    return { ok: true, backend: 'neon-postgresql', latencyMs: Math.round(elapsedMilliseconds(startedAt) * 10) / 10 };
  }

  async close() {
    await this.writeQueue.catch(() => {});
    if (this.pool) await this.pool.end();
  }
}

async function createStorage({ databaseUrl, dataDir, nodeEnv, logger = console, PoolClass = null }) {
  if (databaseUrl) return new PostgresStorage(databaseUrl, dataDir, logger, PoolClass).init();
  if (nodeEnv === 'production') {
    throw new Error('DATABASE_URL is required in production. Configure the Neon pooled connection string; local file storage is disabled for cloud production.');
  }
  return new FileStorage(dataDir, logger).init();
}

module.exports = { createStorage, emptyDB, normalizeDB, FileStorage, PostgresStorage };
