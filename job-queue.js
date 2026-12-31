'use strict';

const crypto = require('crypto');

class BackgroundJobQueue {
  constructor({ concurrency = 3, maxHistory = 200, cache = null, logger = console } = {}) {
    this.concurrency = Math.max(1, Number(concurrency) || 3);
    this.maxHistory = Math.max(20, Number(maxHistory) || 200);
    this.cache = cache;
    this.logger = logger;
    this.handlers = new Map();
    this.pending = [];
    this.activeCount = 0;
    this.jobs = new Map();
    this.stats = { enqueued: 0, completed: 0, failed: 0, retried: 0 };
  }

  register(type, handler) {
    if (typeof type !== 'string' || !type || typeof handler !== 'function') {
      throw new Error('Job handler must have a valid type name and function.');
    }
    this.handlers.set(type, handler);
  }

  _trimHistory() {
    if (this.jobs.size <= this.maxHistory) return;
    for (const [id, job] of this.jobs.entries()) {
      if (['completed', 'failed'].includes(job.status)) {
        this.jobs.delete(id);
        if (this.jobs.size <= this.maxHistory) break;
      }
    }
  }

  enqueue(type, payload = {}, { maxAttempts = 3, delayMs = 0, meta = {} } = {}) {
    if (!this.handlers.has(type)) {
      throw new Error(`No handler registered for queue job type "${type}".`);
    }
    const id = `jq-${crypto.randomUUID()}`;
    const job = {
      id,
      type,
      payload,
      meta,
      status: 'queued',
      attempts: 0,
      maxAttempts: Math.max(1, Number(maxAttempts) || 3),
      createdAt: new Date().toISOString(),
      startedAt: null,
      completedAt: null,
      error: '',
      result: null
    };
    this._trimHistory();
    this.jobs.set(id, job);
    this.stats.enqueued += 1;

    const pushToRun = () => {
      this.pending.push(job);
      this._drain();
    };
    if (delayMs > 0) {
      const t = setTimeout(pushToRun, delayMs);
      if (typeof t.unref === 'function') t.unref();
    } else {
      setImmediate(pushToRun);
    }
    return { id: job.id, type: job.type, status: job.status, createdAt: job.createdAt };
  }

  async _runJob(job) {
    const handler = this.handlers.get(job.type);
    job.status = 'running';
    job.attempts += 1;
    job.startedAt = new Date().toISOString();
    try {
      const result = await handler(job.payload, job);
      job.status = 'completed';
      job.completedAt = new Date().toISOString();
      job.result = result === undefined ? { ok: true } : result;
      job.error = '';
      this.stats.completed += 1;
    } catch (error) {
      const msg = error && error.message ? String(error.message).slice(0, 300) : 'Job failed';
      job.error = msg;
      if (job.attempts < job.maxAttempts) {
        this.stats.retried += 1;
        job.status = 'queued';
        const backoff = 250 * (2 ** (job.attempts - 1));
        const t = setTimeout(() => {
          this.pending.push(job);
          this._drain();
        }, backoff);
        if (typeof t.unref === 'function') t.unref();
      } else {
        job.status = 'failed';
        job.completedAt = new Date().toISOString();
        this.stats.failed += 1;
        this.logger.error?.(`[JobQueue] Job ${job.id} (${job.type}) failed permanently:`, msg);
      }
    }
  }

  _drain() {
    while (this.activeCount < this.concurrency && this.pending.length > 0) {
      const job = this.pending.shift();
      if (!job) continue;
      this.activeCount += 1;
      void this._runJob(job).finally(() => {
        this.activeCount = Math.max(0, this.activeCount - 1);
        this._drain();
      });
    }
  }

  getJob(id) {
    const job = this.jobs.get(id);
    if (!job) return null;
    const { payload: _payload, ...publicJob } = job;
    return {
      ...publicJob,
      hasResult: job.result !== null
    };
  }

  getJobWithResult(id) {
    return this.jobs.get(id) || null;
  }

  summary() {
    return {
      concurrency: this.concurrency,
      active: this.activeCount,
      queued: this.pending.length,
      tracked: this.jobs.size,
      stats: { ...this.stats },
      registeredTypes: [...this.handlers.keys()]
    };
  }
}

module.exports = { BackgroundJobQueue };
