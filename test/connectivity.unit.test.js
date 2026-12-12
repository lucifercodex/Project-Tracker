'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { boundedInteger, postgresPoolOptions, elapsedMilliseconds } = require('../connectivity');

test('PostgreSQL pool uses small safe defaults and explicit bounded overrides', () => {
  const defaults = postgresPoolOptions({});
  assert.equal(defaults.max, 4);
  assert.equal(defaults.connectionTimeoutMillis, 8000);
  assert.equal(defaults.query_timeout, 25000);
  assert.equal(defaults.statement_timeout, 20000);
  assert.equal(defaults.keepAlive, true);
  assert.equal(defaults.application_name, 'fiberops-task-logger');

  const configured = postgresPoolOptions({
    PG_POOL_MAX: '8', PG_CONNECT_TIMEOUT_MS: '12000', PG_QUERY_TIMEOUT_MS: '30000'
  });
  assert.equal(configured.max, 8);
  assert.equal(configured.connectionTimeoutMillis, 12000);
  assert.equal(configured.query_timeout, 30000);
});

test('PostgreSQL pool overrides are clamped and malformed values fall back safely', () => {
  assert.equal(boundedInteger('999', 4, 1, 10), 10);
  assert.equal(boundedInteger('0', 4, 1, 10), 1);
  assert.equal(boundedInteger('not-a-number', 4, 1, 10), 4);
  assert.equal(postgresPoolOptions({ PG_POOL_MAX: '100' }).max, 10);
  assert.equal(postgresPoolOptions({ PG_IDLE_TIMEOUT_MS: '-5' }).idleTimeoutMillis, 1000);
});

test('database latency helper returns elapsed milliseconds', () => {
  const started = process.hrtime.bigint();
  const elapsed = elapsedMilliseconds(started, started + 2500000n);
  assert.equal(elapsed, 2.5);
});
