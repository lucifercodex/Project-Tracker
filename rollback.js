'use strict';

/**
 * Auto-Rollback Manager:
 * 1) Records pre-deploy / pre-migration / periodic verified state checkpoints.
 * 2) Evaluates live error-rate, P95 latency, and consecutive DB failures against SLO budgets.
 * 3) Automatically rolls back workspace state to the latest verified clean safety backup
 *    (or invokes an orchestrator rollback webhook/shutdown) when critical instability triggers.
 */
class AutoRollbackManager {
  constructor({
    errorRateThresholdPct = Number(process.env.ROLLBACK_ERROR_RATE_PCT || 35),
    minSampleCount = Number(process.env.ROLLBACK_MIN_SAMPLES || 25),
    p95ThresholdMs = Number(process.env.ROLLBACK_P95_THRESHOLD_MS || 8000),
    consecutiveFailureLimit = Number(process.env.ROLLBACK_CONSECUTIVE_FAILURES || 5),
    enabled = process.env.AUTO_ROLLBACK !== '0',
    logger = console
  } = {}) {
    this.errorRateThresholdPct = Math.max(5, Math.min(100, Number(errorRateThresholdPct) || 35));
    this.minSampleCount = Math.max(5, Number(minSampleCount) || 25);
    this.p95ThresholdMs = Math.max(500, Number(p95ThresholdMs) || 8000);
    this.consecutiveFailureLimit = Math.max(2, Number(consecutiveFailureLimit) || 5);
    this.enabled = Boolean(enabled);
    this.logger = logger;

    this.consecutiveFailures = 0;
    this.lastCheckpointId = '';
    this.lastCheckpointAt = '';
    this.history = [];
    this.rolling = false;
  }

  async captureCheckpoint(storage, db, reason = 'verified-release') {
    if (!storage || typeof storage.createSafetyBackup !== 'function' || !db) return null;
    const saved = await storage.createSafetyBackup(db, reason);
    this.lastCheckpointId = saved.id;
    this.lastCheckpointAt = saved.createdAt || new Date().toISOString();
    return saved;
  }

  recordOperationSuccess() {
    this.consecutiveFailures = 0;
  }

  recordOperationFailure() {
    this.consecutiveFailures += 1;
    return this.consecutiveFailures;
  }

  evaluateHealth(metricsSummary) {
    const breaches = [];
    if (this.consecutiveFailures >= this.consecutiveFailureLimit) {
      breaches.push(`consecutive_failures:${this.consecutiveFailures}>=${this.consecutiveFailureLimit}`);
    }
    if (metricsSummary && metricsSummary.totalRequests >= this.minSampleCount) {
      if (metricsSummary.errorRatePct >= this.errorRateThresholdPct) {
        breaches.push(`error_rate:${metricsSummary.errorRatePct}%>=${this.errorRateThresholdPct}%`);
      }
      if (metricsSummary.global && metricsSummary.global.p95Ms >= this.p95ThresholdMs) {
        breaches.push(`p95_latency:${metricsSummary.global.p95Ms}ms>=${this.p95ThresholdMs}ms`);
      }
    }
    return {
      healthy: breaches.length === 0,
      breaches
    };
  }

  async triggerStateRollback({ storage, normalizeDB, validateBackupData, reason = 'auto-rollback', onApplied = null } = {}) {
    if (!storage || typeof storage.latestSafetyBackup !== 'function') {
      return { ok: false, error: 'Safety backup storage is not available.' };
    }
    if (this.rolling) {
      return { ok: false, error: 'Rollback already in progress.' };
    }
    this.rolling = true;
    try {
      const latest = await storage.latestSafetyBackup();
      if (!latest || !latest.body) {
        return { ok: false, error: 'No verified safety backup checkpoint is available for rollback.' };
      }
      const parsed = JSON.parse(latest.body.toString('utf8'));
      const candidate = parsed && parsed.data ? parsed.data : parsed;
      const err = typeof validateBackupData === 'function' ? validateBackupData(candidate) : null;
      if (err) {
        return { ok: false, error: `Safety backup failed integrity check: ${err}` };
      }
      const current = storage.read();
      const restored = normalizeDB({
        ...candidate,
        sessions: Array.isArray(current && current.sessions) ? current.sessions : [],
        revision: Number(current && current.revision || 0) + 1
      });
      await storage.write(restored);
      this.consecutiveFailures = 0;
      const event = {
        id: `rb-${Date.now()}`,
        at: new Date().toISOString(),
        reason,
        restoredBackupId: latest.id,
        revision: restored.revision
      };
      this.history.unshift(event);
      if (this.history.length > 20) this.history.length = 20;
      this.logger.warn?.(`[AutoRollback] Restored checkpoint ${latest.id} (rev ${restored.revision}) due to: ${reason}`);
      if (typeof onApplied === 'function') await onApplied(restored, event);
      return { ok: true, event, state: restored };
    } catch (error) {
      return { ok: false, error: error.message || 'Rollback failed.' };
    } finally {
      this.rolling = false;
    }
  }

  status() {
    return {
      enabled: this.enabled,
      consecutiveFailures: this.consecutiveFailures,
      consecutiveFailureLimit: this.consecutiveFailureLimit,
      errorRateThresholdPct: this.errorRateThresholdPct,
      p95ThresholdMs: this.p95ThresholdMs,
      lastCheckpointId: this.lastCheckpointId || null,
      lastCheckpointAt: this.lastCheckpointAt || null,
      history: this.history.slice(0, 10)
    };
  }
}

module.exports = { AutoRollbackManager };
