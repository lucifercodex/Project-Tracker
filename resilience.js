'use strict';

class CircuitBreaker {
  constructor(name, {
    failureThreshold = 5,
    resetTimeoutMs = 30000,
    halfOpenMaxCalls = 2,
    timeoutMs = 8000
  } = {}) {
    this.name = String(name || 'default');
    this.failureThreshold = Math.max(1, Number(failureThreshold) || 5);
    this.resetTimeoutMs = Math.max(1000, Number(resetTimeoutMs) || 30000);
    this.halfOpenMaxCalls = Math.max(1, Number(halfOpenMaxCalls) || 2);
    this.timeoutMs = Math.max(100, Number(timeoutMs) || 8000);

    this.state = 'CLOSED'; // 'CLOSED' | 'OPEN' | 'HALF_OPEN'
    this.failureCount = 0;
    this.successCount = 0;
    this.halfOpenCalls = 0;
    this.openedAt = 0;
    this.lastError = '';
    this.totalCalls = 0;
    this.totalFailures = 0;
    this.totalRejected = 0;
  }

  _maybeTransitionHalfOpen() {
    if (this.state === 'OPEN' && (Date.now() - this.openedAt) >= this.resetTimeoutMs) {
      this.state = 'HALF_OPEN';
      this.halfOpenCalls = 0;
      this.successCount = 0;
    }
  }

  async exec(fn, fallback = null) {
    this._maybeTransitionHalfOpen();
    this.totalCalls += 1;

    if (this.state === 'OPEN') {
      this.totalRejected += 1;
      if (typeof fallback === 'function') return fallback(new Error(`Circuit "${this.name}" is OPEN`));
      const err = new Error(`Service temporarily unavailable (${this.name} circuit open).`);
      err.code = 'CIRCUIT_OPEN';
      err.status = 503;
      throw err;
    }

    if (this.state === 'HALF_OPEN') {
      if (this.halfOpenCalls >= this.halfOpenMaxCalls) {
        this.totalRejected += 1;
        if (typeof fallback === 'function') return fallback(new Error(`Circuit "${this.name}" half-open limit reached`));
        const err = new Error(`Service recovering (${this.name} circuit busy).`);
        err.code = 'CIRCUIT_OPEN';
        err.status = 503;
        throw err;
      }
      this.halfOpenCalls += 1;
    }

    let timer = null;
    try {
      const result = await Promise.race([
        Promise.resolve().then(fn),
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            const timeoutErr = new Error(`${this.name} operation timed out after ${this.timeoutMs}ms`);
            timeoutErr.code = 'TIMEOUT';
            timeoutErr.status = 504;
            reject(timeoutErr);
          }, this.timeoutMs);
          if (typeof timer.unref === 'function') timer.unref();
        })
      ]);
      this.recordSuccess();
      return result;
    } catch (error) {
      this.recordFailure(error);
      if (typeof fallback === 'function') return fallback(error);
      throw error;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  recordSuccess() {
    this.failureCount = 0;
    this.lastError = '';
    if (this.state === 'HALF_OPEN') {
      this.successCount += 1;
      if (this.successCount >= this.halfOpenMaxCalls) {
        this.state = 'CLOSED';
        this.halfOpenCalls = 0;
        this.successCount = 0;
      }
    } else {
      this.state = 'CLOSED';
    }
  }

  recordFailure(error) {
    this.totalFailures += 1;
    this.failureCount += 1;
    this.lastError = error && error.message ? String(error.message).slice(0, 200) : 'Failure';
    if (this.state === 'HALF_OPEN' || this.failureCount >= this.failureThreshold) {
      this.state = 'OPEN';
      this.openedAt = Date.now();
      this.halfOpenCalls = 0;
      this.successCount = 0;
    }
  }

  snapshot() {
    this._maybeTransitionHalfOpen();
    return {
      name: this.name,
      state: this.state,
      failureCount: this.failureCount,
      failureThreshold: this.failureThreshold,
      resetTimeoutMs: this.resetTimeoutMs,
      totalCalls: this.totalCalls,
      totalFailures: this.totalFailures,
      totalRejected: this.totalRejected,
      lastError: this.lastError,
      openedAt: this.openedAt ? new Date(this.openedAt).toISOString() : null
    };
  }
}

class LatencyMonitor {
  constructor({ maxSamples = 2000 } = {}) {
    this.maxSamples = Math.max(100, Number(maxSamples) || 2000);
    this.globalSamples = [];
    this.routeMap = new Map();
    this.totalRequests = 0;
    this.totalErrors = 0;
    this.total5xx = 0;
    this.startedAt = Date.now();
  }

  static normalizeRoute(req) {
    if (req && req.route && req.route.path) {
      return `${req.method || 'GET'} ${req.baseUrl || ''}${req.route.path}`;
    }
    const raw = String((req && req.path) || '/').replace(/\/[a-f0-9-]{8,}|\/(?:usr|str|job|tsk|prd|quo|mreq|hlp|gdl|act|ntf)-[A-Za-z0-9_-]+|\/\d+/gi, '/:id');
    return `${(req && req.method) || 'GET'} ${raw}`;
  }

  record(routeKey, durationMs, statusCode = 200) {
    const ms = Math.max(0, Math.round(Number(durationMs || 0) * 100) / 100);
    this.totalRequests += 1;
    if (statusCode >= 400) this.totalErrors += 1;
    if (statusCode >= 500) this.total5xx += 1;

    this.globalSamples.push(ms);
    if (this.globalSamples.length > this.maxSamples) {
      this.globalSamples.splice(0, this.globalSamples.length - this.maxSamples);
    }

    let routeRec = this.routeMap.get(routeKey);
    if (!routeRec) {
      if (this.routeMap.size >= 250) {
        const oldestKey = this.routeMap.keys().next().value;
        if (oldestKey) this.routeMap.delete(oldestKey);
      }
      routeRec = { samples: [], count: 0, errors: 0, serverErrors: 0, maxMs: 0 };
      this.routeMap.set(routeKey, routeRec);
    }
    routeRec.count += 1;
    if (statusCode >= 400) routeRec.errors += 1;
    if (statusCode >= 500) routeRec.serverErrors += 1;
    if (ms > routeRec.maxMs) routeRec.maxMs = ms;
    routeRec.samples.push(ms);
    if (routeRec.samples.length > 400) {
      routeRec.samples.splice(0, routeRec.samples.length - 400);
    }
  }

  static percentiles(samples) {
    if (!samples || !samples.length) {
      return { count: 0, avgMs: 0, p50Ms: 0, p95Ms: 0, p99Ms: 0, maxMs: 0 };
    }
    const sorted = samples.slice().sort((a, b) => a - b);
    const len = sorted.length;
    const sum = sorted.reduce((acc, v) => acc + v, 0);
    const pick = pct => sorted[Math.min(len - 1, Math.max(0, Math.ceil((pct / 100) * len) - 1))];
    return {
      count: len,
      avgMs: Math.round((sum / len) * 100) / 100,
      p50Ms: pick(50),
      p95Ms: pick(95),
      p99Ms: pick(99),
      maxMs: sorted[len - 1]
    };
  }

  summary() {
    const global = LatencyMonitor.percentiles(this.globalSamples);
    const routes = [];
    for (const [route, rec] of this.routeMap.entries()) {
      const p = LatencyMonitor.percentiles(rec.samples);
      routes.push({
        route,
        requests: rec.count,
        errors: rec.errors,
        serverErrors: rec.serverErrors,
        avgMs: p.avgMs,
        p50Ms: p.p50Ms,
        p95Ms: p.p95Ms,
        p99Ms: p.p99Ms,
        maxMs: rec.maxMs
      });
    }
    routes.sort((a, b) => b.p95Ms - a.p95Ms);
    return {
      uptimeSec: Math.round((Date.now() - this.startedAt) / 1000),
      totalRequests: this.totalRequests,
      totalErrors: this.totalErrors,
      total5xx: this.total5xx,
      errorRatePct: this.totalRequests ? Math.round((this.total5xx / this.totalRequests) * 10000) / 100 : 0,
      global,
      slowestRoutesP95: routes.slice(0, 20)
    };
  }
}

function createApiTimeoutMiddleware({ timeoutMs = 25000, onTimeout = null } = {}) {
  const safeTimeoutMs = Math.max(500, Math.min(120000, Number(timeoutMs) || 25000));
  return function apiTimeoutMiddleware(req, res, next) {
    if (!req || !res) return next();
    const requestTimeoutMs = req.path === '/export.xlsx' || req.path === '/admin/backup'
      ? Math.max(safeTimeoutMs, 45000)
      : safeTimeoutMs;
    let timedOut = false;

    const origJson = res.json.bind(res);
    const origSend = res.send.bind(res);

    const timer = setTimeout(() => {
      if (res.headersSent || res.writableEnded) return;
      timedOut = true;
      if (typeof onTimeout === 'function') {
        try { onTimeout(req, requestTimeoutMs); } catch (_) {}
      }
      res.status(504);
      origJson({
        ok: false,
        code: 'API_TIMEOUT',
        error: `Request timed out after ${requestTimeoutMs}ms. Please retry.`
      });
    }, requestTimeoutMs);
    if (typeof timer.unref === 'function') timer.unref();

    const clear = () => clearTimeout(timer);
    res.on('finish', clear);
    res.on('close', clear);

    res.json = payload => {
      if (timedOut || res.headersSent) return res;
      return origJson(payload);
    };
    res.send = payload => {
      if (timedOut || res.headersSent) return res;
      return origSend(payload);
    };

    next();
  };
}

function createLatencyMiddleware(monitor, { onFinish = null } = {}) {
  return function latencyMiddleware(req, res, next) {
    const start = process.hrtime.bigint();
    const originalWriteHead = res.writeHead;
    res.writeHead = function patchedWriteHead(...args) {
      if (!res.headersSent) {
        const ms = Math.round((Number(process.hrtime.bigint() - start) / 1e6) * 100) / 100;
        try { res.setHeader('Server-Timing', `app;dur=${ms}`); } catch (_) {}
      }
      return originalWriteHead.apply(this, args);
    };
    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
      const routeKey = LatencyMonitor.normalizeRoute(req);
      monitor.record(routeKey, durationMs, res.statusCode);
      if (typeof onFinish === 'function') {
        try { onFinish({ req, res, routeKey, durationMs, statusCode: res.statusCode }); } catch (_) {}
      }
    });
    next();
  };
}

module.exports = {
  CircuitBreaker,
  LatencyMonitor,
  createApiTimeoutMiddleware,
  createLatencyMiddleware
};
