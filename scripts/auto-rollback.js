'use strict';

const fs = require('fs');
const path = require('path');
const { createStorage } = require('../storage');
const { backupFromEnvelope } = require('../backup-validation');

async function verifyCanaryAndRollback({
  baseUrl = process.env.CANARY_URL || `http://127.0.0.1:${process.env.PORT || 3000}`,
  maxP95Ms = Number(process.env.ROLLBACK_P95_THRESHOLD_MS) || 1500,
  samples = 3,
  dataDir = process.env.DATA_DIR || path.join(__dirname, '..', 'data'),
  databaseUrl = process.env.DATABASE_URL || '',
  dryRun = false
} = {}) {
  const results = [];
  let unhealthyCount = 0;

  for (let i = 0; i < samples; i += 1) {
    const started = performance.now();
    try {
      const res = await fetch(`${baseUrl.replace(/\/$/, '')}/readyz`, {
        signal: AbortSignal.timeout(5000)
      });
      const elapsed = Math.round((performance.now() - started) * 10) / 10;
      const body = await res.json().catch(() => ({}));
      const p95Ms = Number(body?.latency?.p95Ms || 0);
      const healthy = res.ok && body.ok !== false && p95Ms <= maxP95Ms;
      if (!healthy) unhealthyCount += 1;
      results.push({ attempt: i + 1, status: res.status, elapsedMs: elapsed, p95Ms, healthy });
    } catch (err) {
      unhealthyCount += 1;
      results.push({ attempt: i + 1, status: 0, error: err.message, healthy: false });
    }
  }

  const shouldRollback = unhealthyCount >= Math.ceil(samples / 2);
  if (!shouldRollback) {
    return { rolledBack: false, reason: 'Canary healthy', results };
  }

  if (dryRun) {
    return { rolledBack: false, wouldRollback: true, reason: 'SLO check failed (dry-run)', results };
  }

  const storage = await createStorage({
    databaseUrl,
    dataDir,
    nodeEnv: process.env.NODE_ENV || 'development'
  });
  try {
    const latest = await storage.latestSafetyBackup();
    if (!latest) {
      return { rolledBack: false, reason: 'No safety backup checkpoint available', results };
    }
    const parsed = JSON.parse(latest.body.toString('utf8'));
    const restored = backupFromEnvelope(parsed);
    const current = storage.read();
    restored.revision = Number(current.revision || 0) + 1;
    await storage.write(restored);
    return {
      rolledBack: true,
      backupId: latest.id,
      restoredRevision: restored.revision,
      results
    };
  } finally {
    await storage.close();
  }
}

if (require.main === module) {
  const dryRun = process.argv.includes('--dry-run');
  verifyCanaryAndRollback({ dryRun })
    .then(report => {
      console.log(JSON.stringify(report, null, 2));
      process.exit(report.rolledBack ? 2 : 0);
    })
    .catch(err => {
      console.error('Auto-rollback script error:', err);
      process.exit(1);
    });
}

module.exports = { verifyCanaryAndRollback };
