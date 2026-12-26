import Redis from 'ioredis';
import { logger } from './logger.ts';

interface MemoryEntry {
  value: string;
  expiresAt: number;
}

export class CacheService {
  private readonly maxMemoryEntries: number;
  private readonly memory = new Map<string, MemoryEntry>();
  private redis: Redis | null = null;
  private redisReady = false;
  private hits = 0;
  private misses = 0;

  constructor(maxMemoryEntries = 1000) {
    this.maxMemoryEntries = maxMemoryEntries;
    this.initRedisIfConfigured();
  }

  private initRedisIfConfigured() {
    const redisUrl = (process.env.REDIS_URL || '').trim();
    if (!redisUrl) return;

    try {
      const client = new Redis(redisUrl, {
        lazyConnect: true,
        maxRetriesPerRequest: 2,
        enableReadyCheck: true,
        connectTimeout: 4000,
        retryStrategy(times) {
          if (times > 5) return null; // Fall back to memory cleanly after repeated failures
          return Math.min(times * 400, 2000);
        },
      });

      client.on('ready', () => {
        this.redisReady = true;
        logger.info('cache_redis_connected');
      });

      client.on('error', (err) => {
        if (this.redisReady) {
          logger.warn('cache_redis_error_fallback_to_memory', { error: err.message });
        }
        this.redisReady = false;
      });

      client.on('close', () => {
        this.redisReady = false;
      });

      this.redis = client;
      void client.connect().catch((err) => {
        logger.warn('cache_redis_initial_connect_failed', { error: String(err?.message || err) });
        this.redisReady = false;
      });
    } catch (err) {
      logger.warn('cache_redis_init_failed', { error: String((err as Error)?.message || err) });
      this.redis = null;
      this.redisReady = false;
    }
  }

  getMode(): 'redis' | 'memory' {
    return this.redis && this.redisReady ? 'redis' : 'memory';
  }

  private evictExpiredAndOverflow() {
    const now = Date.now();
    for (const [key, entry] of this.memory.entries()) {
      if (entry.expiresAt <= now) {
        this.memory.delete(key);
      }
    }
    while (this.memory.size >= this.maxMemoryEntries) {
      const oldestKey = this.memory.keys().next().value;
      if (!oldestKey) break;
      this.memory.delete(oldestKey);
    }
  }

  async get<T>(key: string): Promise<T | null> {
    if (this.redis && this.redisReady) {
      try {
        const raw = await this.redis.get(key);
        if (raw !== null) {
          this.hits += 1;
          return JSON.parse(raw) as T;
        }
        this.misses += 1;
        return null;
      } catch {
        this.redisReady = false;
      }
    }

    const entry = this.memory.get(key);
    if (!entry || entry.expiresAt <= Date.now()) {
      if (entry) this.memory.delete(key);
      this.misses += 1;
      return null;
    }
    // LRU touch
    this.memory.delete(key);
    this.memory.set(key, entry);
    this.hits += 1;
    try {
      return JSON.parse(entry.value) as T;
    } catch {
      this.memory.delete(key);
      return null;
    }
  }

  async set<T>(key: string, value: T, ttlSeconds = 30): Promise<void> {
    const serialized = JSON.stringify(value);
    const safeTtl = Math.max(1, Math.floor(ttlSeconds));

    if (this.redis && this.redisReady) {
      try {
        await this.redis.set(key, serialized, 'EX', safeTtl);
        return;
      } catch {
        this.redisReady = false;
      }
    }

    this.evictExpiredAndOverflow();
    this.memory.set(key, {
      value: serialized,
      expiresAt: Date.now() + safeTtl * 1000,
    });
  }

  async del(key: string): Promise<void> {
    this.memory.delete(key);
    if (this.redis && this.redisReady) {
      try {
        await this.redis.del(key);
      } catch {
        this.redisReady = false;
      }
    }
  }

  async invalidatePrefix(prefix: string): Promise<void> {
    for (const key of Array.from(this.memory.keys())) {
      if (key.startsWith(prefix)) {
        this.memory.delete(key);
      }
    }
    if (this.redis && this.redisReady) {
      try {
        let cursor = '0';
        do {
          const [nextCursor, keys] = await this.redis.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 100);
          cursor = nextCursor;
          if (keys.length > 0) {
            await this.redis.del(...keys);
          }
        } while (cursor !== '0');
      } catch {
        this.redisReady = false;
      }
    }
  }

  async getOrSet<T>(key: string, ttlSeconds: number, loader: () => Promise<T> | T): Promise<{ value: T; hit: boolean }> {
    const cached = await this.get<T>(key);
    if (cached !== null) {
      return { value: cached, hit: true };
    }
    const fresh = await loader();
    await this.set(key, fresh, ttlSeconds);
    return { value: fresh, hit: false };
  }

  getStats() {
    const total = this.hits + this.misses;
    return {
      mode: this.getMode(),
      redisConfigured: Boolean((process.env.REDIS_URL || '').trim()),
      hits: this.hits,
      misses: this.misses,
      hitRatePct: total > 0 ? Number(((this.hits / total) * 100).toFixed(1)) : 0,
      memoryEntries: this.memory.size,
    };
  }

  async close(): Promise<void> {
    this.memory.clear();
    if (this.redis) {
      try {
        await this.redis.quit();
      } catch {
        this.redis.disconnect();
      }
      this.redis = null;
      this.redisReady = false;
    }
  }
}

export const cacheService = new CacheService(1500);
