'use strict';

function boundedInteger(value, fallback, min, max) {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
}

function postgresPoolOptions(env = process.env) {
  return {
    // Neon pooled URLs are recommended. Keep a modest default for the Render
    // single-instance deployment while allowing an explicit bounded override.
    max: boundedInteger(env.PG_POOL_MAX, 4, 1, 10),
    idleTimeoutMillis: boundedInteger(env.PG_IDLE_TIMEOUT_MS, 15000, 1000, 120000),
    connectionTimeoutMillis: boundedInteger(env.PG_CONNECT_TIMEOUT_MS, 8000, 1000, 60000),
    query_timeout: boundedInteger(env.PG_QUERY_TIMEOUT_MS, 25000, 1000, 120000),
    statement_timeout: boundedInteger(env.PG_STATEMENT_TIMEOUT_MS, 20000, 1000, 120000),
    idle_in_transaction_session_timeout: boundedInteger(env.PG_IDLE_TX_TIMEOUT_MS, 10000, 1000, 120000),
    keepAlive: true,
    keepAliveInitialDelayMillis: 10000,
    application_name: 'fiberops-task-logger'
  };
}

function elapsedMilliseconds(startedAt, now = process.hrtime.bigint()) {
  return Number(now - startedAt) / 1e6;
}

module.exports = { boundedInteger, postgresPoolOptions, elapsedMilliseconds };
