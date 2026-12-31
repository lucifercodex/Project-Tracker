'use strict';

class HybridCache {
  constructor({ keyPrefix = 'fiberops:', maxMemoryEntries = 2500, logger = console } = {}) {
    this.keyPrefix = String(keyPrefix || 'fiberops:');
    this.maxMemoryEntries = Math.max(100, Number(maxMemoryEntries) || 2500);
    this.logger = logger;
    this.memory = new Map();
    this.namespaceVersion = 1;
    this.stats = { hits: 0, misses: 0, sets: 0, invalidations: 0 };
  }

  _pruneMemory() {
    const now = Date.now();
    for (const [k, item] of this.memory.entries()) {
      if (!item || item.expiresAt <= now) this.memory.delete(k);
    }
    while (this.memory.size >= this.maxMemoryEntries) {
      const oldest = this.memory.keys().next().value;
      if (!oldest) break;
      this.memory.delete(oldest);
    }
  }

  _scopedKey(key) {
    return `v${this.namespaceVersion}:${key}`;
  }

  async get(key) {
    const scoped = this._scopedKey(key);
    const now = Date.now();
    const local = this.memory.get(scoped);
    if (local && local.expiresAt > now) {
      this.memory.delete(scoped);
      this.memory.set(scoped, local);
      this.stats.hits += 1;
      return local.value;
    }
    if (local) this.memory.delete(scoped);
    this.stats.misses += 1;
    return undefined;
  }

  async set(key, value, ttlMs = 60000) {
    const scoped = this._scopedKey(key);
    const safeTtlMs = Math.max(500, Number(ttlMs) || 60000);
    this._pruneMemory();
    this.memory.set(scoped, { value, expiresAt: Date.now() + safeTtlMs });
    this.stats.sets += 1;
    return value;
  }

  async getOrSet(key, ttlMs, loader) {
    const cached = await this.get(key);
    if (cached !== undefined) return { value: cached, cached: true };
    const fresh = await loader();
    if (fresh !== undefined) await this.set(key, fresh, ttlMs);
    return { value: fresh, cached: false };
  }

  async del(key) {
    const scoped = this._scopedKey(key);
    this.memory.delete(scoped);
  }

  invalidatePrefix(prefix = '') {
    this.stats.invalidations += 1;
    if (!prefix) {
      this.namespaceVersion += 1;
      this.memory.clear();
      return;
    }
    const token = `v${this.namespaceVersion}:${prefix}`;
    for (const k of this.memory.keys()) {
      if (k.startsWith(token)) this.memory.delete(k);
    }
  }

  async incrementWindow(key, windowMs = 60000) {
    const safeWin = Math.max(1000, Number(windowMs) || 60000);
    const now = Date.now();
    const scopedKey = `rl:${key}`;
    const existing = this.memory.get(scopedKey);
    if (!existing || existing.expiresAt <= now) {
      this._pruneMemory();
      const entry = { value: 1, expiresAt: now + safeWin };
      this.memory.set(scopedKey, entry);
      return { count: 1, resetAt: entry.expiresAt };
    }
    existing.value = Number(existing.value || 0) + 1;
    return { count: existing.value, resetAt: existing.expiresAt };
  }

  status() {
    return {
      backend: 'memory-lru',
      memoryEntries: this.memory.size,
      maxMemoryEntries: this.maxMemoryEntries,
      namespaceVersion: this.namespaceVersion,
      stats: { ...this.stats }
    };
  }

  async close() {
    this.memory.clear();
  }
}

module.exports = { HybridCache };
