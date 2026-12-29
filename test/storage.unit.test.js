'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createStorage, emptyDB, normalizeDB, PostgresStorage } = require('../storage');

class FakePgBackend {
  static row = null;
  static tableExists = false;
  static safetyBackups = [];

  constructor() {
    this.handlers = new Set();
  }
  on(event, handler) { this.handlers.add([event, handler]); }
  async connect() { return new FakePgClient(this); }
  async query(sql, params = []) {
    return new FakePgClient(this).query(sql, params);
  }
  async end() {}
}

class FakePgClient {
  constructor(pool) { this.pool = pool; }
  async query(sql, params = []) {
    const q = sql.replace(/\s+/g, ' ').trim().toUpperCase();
    if (q.startsWith('SELECT PG_ADVISORY_XACT_LOCK')) return { rowCount: 1, rows: [{}] };
    if (q.startsWith('DROP TABLE IF EXISTS FIBEROPS_STATE')) {
      FakePgBackend.row = null; FakePgBackend.tableExists = false;
      return { rowCount: 0, rows: [] };
    }
    if (q.startsWith('CREATE TABLE IF NOT EXISTS FIBEROPS_STATE')) {
      FakePgBackend.tableExists = true;
      return { rowCount: 0, rows: [] };
    }
    if (q.startsWith('CREATE TABLE IF NOT EXISTS FIBEROPS_SAFETY_BACKUPS')) return { rowCount: 0, rows: [] };
    if (q.startsWith('INSERT INTO FIBEROPS_SAFETY_BACKUPS')) {
      const row = { id: FakePgBackend.safetyBackups.length + 1, payload: JSON.parse(params[2]), created_at: new Date().toISOString() };
      FakePgBackend.safetyBackups.push(row);
      return { rowCount: 1, rows: [{ id: row.id, created_at: row.created_at }] };
    }
    if (q.startsWith('DELETE FROM FIBEROPS_SAFETY_BACKUPS')) {
      FakePgBackend.safetyBackups = FakePgBackend.safetyBackups.slice(-5);
      return { rowCount: 0, rows: [] };
    }
    if (q.startsWith('SELECT ID, PAYLOAD FROM FIBEROPS_SAFETY_BACKUPS')) {
      const row = FakePgBackend.safetyBackups.at(-1);
      return row ? { rowCount: 1, rows: [{ id: row.id, payload: row.payload }] } : { rowCount: 0, rows: [] };
    }
    if (q.startsWith('SELECT REVISION, PAYLOAD FROM FIBEROPS_STATE WHERE ID = 1 FOR UPDATE')) {
      return FakePgBackend.row ? { rowCount: 1, rows: [{ ...FakePgBackend.row }] } : { rowCount: 0, rows: [] };
    }
    if (q.startsWith('SELECT REVISION, PAYLOAD FROM FIBEROPS_STATE WHERE ID = 1')) {
      return FakePgBackend.row ? { rowCount: 1, rows: [{ ...FakePgBackend.row }] } : { rowCount: 0, rows: [] };
    }
    if (q.startsWith('SELECT REVISION FROM FIBEROPS_STATE WHERE ID = 1 FOR UPDATE')) {
      return FakePgBackend.row ? { rowCount: 1, rows: [{ revision: FakePgBackend.row.revision }] } : { rowCount: 0, rows: [] };
    }
    if (q.startsWith('INSERT INTO FIBEROPS_STATE')) {
      FakePgBackend.row = { revision: Number(params[0]), payload: JSON.parse(params[1]) };
      return { rowCount: 1, rows: [] };
    }
    if (q.startsWith('UPDATE FIBEROPS_STATE SET REVISION')) {
      if (!FakePgBackend.row || Number(FakePgBackend.row.revision) !== Number(params[2])) {
        return { rowCount: 0, rows: [] };
      }
      FakePgBackend.row = { revision: Number(params[0]), payload: JSON.parse(params[1]) };
      return { rowCount: 1, rows: [{ revision: Number(params[0]) }] };
    }
    if (q === 'SELECT 1') return { rowCount: 1, rows: [{ '?COLUMN?': 1 }] };
    if (q === 'BEGIN' || q === 'COMMIT' || q === 'ROLLBACK') return { rowCount: 0, rows: [] };
    throw new Error(`Fake PostgreSQL received an unexpected query: ${q}`);
  }
  release() {}
}

function temporaryDirectory() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'fiberops-storage-'));
}


test('workspace storage initializes persistent assignment notifications for existing Neon payloads', () => {
  assert.deepEqual(emptyDB().assignmentNotifications, []);
  assert.deepEqual(emptyDB().forecastPlans, []);
  assert.deepEqual(emptyDB().shiftReminderSnoozes, []);
  assert.deepEqual(emptyDB().userPreferences, {});
  assert.deepEqual(normalizeDB({ schemaVersion: 2 }).assignmentNotifications, []);
  assert.deepEqual(normalizeDB({ schemaVersion: 2 }).forecastPlans, []);
  assert.deepEqual(normalizeDB({ schemaVersion: 2 }).shiftReminderSnoozes, []);
  assert.deepEqual(normalizeDB({ schemaVersion: 2 }).userPreferences, {});
  const saved = { usr1: { jobsListColumns: { version: 1, order: ['project','location','hub','infinium','clli','dueDate','priority','status','progress','team','actions'], visible: ['project','location','actions'] } } };
  assert.deepEqual(normalizeDB({ schemaVersion: 2, userPreferences: saved }).userPreferences, saved);
});

test('local file storage keeps state across initialization and creates a backup', async t => {
  const dataDir = temporaryDirectory();
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));

  const first = await createStorage({ dataDir, nodeEnv: 'test' });
  const db = first.read();
  assert.equal(db.revision, 0);
  db.revision = 1;
  db.users.push({ id: 'usr-1', employeeId: 'ADM-001', name: 'Test Admin' });
  await first.write(db);
  db.revision = 2;
  await first.write(db);

  const restarted = await createStorage({ dataDir, nodeEnv: 'test' });
  assert.equal(restarted.read().revision, 2);
  assert.equal(restarted.read().users[0].employeeId, 'ADM-001');
  const backups = fs.readdirSync(path.join(dataDir, 'backups')).filter(name => name.endsWith('.json'));
  assert.equal(backups.length, 1);
});

test('file storage creates and serves a pre-restore safety backup without sessions', async t => {
  const dataDir = temporaryDirectory();
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const store = await createStorage({ dataDir, nodeEnv: 'test' });
  const db = store.read();
  db.sessions.push({ tokenHash: 'private-session-hash', userId: 'usr-admin' });
  const result = await store.createSafetyBackup(db, 'pre-restore');
  const latest = await store.latestSafetyBackup();
  assert.equal(result.id, latest.id);
  const payload = JSON.parse(latest.body.toString('utf8'));
  assert.equal(payload.format, 'fiberops-safety-backup');
  assert.deepEqual(payload.data.sessions, []);
});

test('production refuses to start without DATABASE_URL', async () => {
  await assert.rejects(
    createStorage({ databaseUrl: '', dataDir: temporaryDirectory(), nodeEnv: 'production' }),
    /DATABASE_URL is required in production/
  );
});

test('Neon store persists state and rejects stale app-instance writes', async t => {
  FakePgBackend.row = null;
  FakePgBackend.tableExists = false;
  FakePgBackend.safetyBackups = [];
  const dataDir = temporaryDirectory();
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const poolClass = FakePgBackend;
  const first = new PostgresStorage('postgresql://test', dataDir, { info() {}, error() {} }, poolClass);
  await first.init();
  const second = new PostgresStorage('postgresql://test', dataDir, { info() {}, error() {} }, poolClass);
  await second.init();

  // The first-run setup route replaces the empty state object; the adapter must
  // swap its in-memory reference only after the database transaction commits.
  const initialState = { ...emptyDB(), revision: 1, users: [{ id: 'usr-admin', employeeId: 'ADM-001' }] };
  await first.write(initialState);
  assert.equal(first.read().revision, 1);
  assert.equal(first.read().users[0].employeeId, 'ADM-001');
  assert.equal(FakePgBackend.row.revision, 1);

  // The second instance started before the initial administrator was written,
  // so its attempted revision 1 write must be rejected as stale.
  const staleDb = second.read();
  staleDb.revision = 1;
  staleDb.jobs.push({ id: 'job-stale', projectNumber: 'PRJ-STALE', tasks: [] });
  await assert.rejects(second.write(staleDb), error => error.code === 'REVISION_CONFLICT');
  assert.equal(second.read().revision, 1);
  assert.equal(second.read().users[0].employeeId, 'ADM-001');
  assert.equal(second.read().jobs.some(job => job.id === 'job-stale'), false);

  const current = first.read();
  current.revision = 2;
  current.jobs.push({ id: 'job-1', projectNumber: 'PRJ-1', tasks: [] });
  await first.write(current);
  const restarted = new PostgresStorage('postgresql://test', dataDir, { info() {}, error() {} }, poolClass);
  await restarted.init();
  assert.equal(restarted.read().revision, 2);
  assert.equal(restarted.read().jobs[0].projectNumber, 'PRJ-1');
  const snapshot = await first.createSafetyBackup(first.read(), 'pre-restore');
  const latestSnapshot = await first.latestSafetyBackup();
  assert.equal(snapshot.id, latestSnapshot.id);
  await assert.doesNotReject(first.health());
});

test('file storage selects the newest safety backup even when reason labels sort differently', async t => {
  const dataDir = temporaryDirectory();
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const store = await createStorage({ dataDir, nodeEnv: 'test' });
  const first = await store.createSafetyBackup(store.read(), 'zz-first-reason');
  await new Promise(resolve => setTimeout(resolve, 20));
  const second = await store.createSafetyBackup(store.read(), 'aa-second-reason');
  const latest = await store.latestSafetyBackup();
  assert.equal(latest.id, second.id);
  assert.notEqual(latest.id, first.id);
});

test('PostgresStorage.patchKeys never passes undefined values to jsonb_set and falls back to full write', async t => {
  FakePgBackend.row = null;
  FakePgBackend.tableExists = false;
  FakePgBackend.safetyBackups = [];
  const dataDir = temporaryDirectory();
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const warnings = [];
  const store = new PostgresStorage('postgresql://test', dataDir, { info() {}, warn: msg => warnings.push(msg), error() {} }, FakePgBackend);
  await store.init();
  const db = store.read();
  db.revision = 1;
  db.users.push({ id: 'usr-1', email: 'test@example.com' });
  await store.patchKeys(db, ['users', 'nonexistentKey']);
  assert.equal(FakePgBackend.row.revision, 1);
  assert.equal(FakePgBackend.row.payload.users[0].email, 'test@example.com');
  assert.ok(warnings.some(msg => msg.includes('nonexistentKey')));
});

test('all server.js mutateDB keys exist in emptyDB()', () => {
  const validKeys = new Set(Object.keys(emptyDB()));
  const serverSource = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const lines = serverSource.split(/\r?\n/);
  const invalid = [];
  lines.forEach((line, index) => {
    const match = line.match(/keys:\s*\[([^\]]+)\]/);
    if (!match) return;
    const keys = match[1].split(',').map(part => part.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
    for (const key of keys) {
      if (!validKeys.has(key)) invalid.push(`line ${index + 1}: ${key}`);
    }
  });
  assert.deepEqual(invalid, []);
});

