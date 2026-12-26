import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { logger } from './logger.ts';

// ---------------------------------------------------------------------------
// API Timeout Wrapper (AbortController)
// ---------------------------------------------------------------------------
export async function withTimeout<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
  label = 'external_call'
): Promise<T> {
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  let timedOut = false;

  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      const err = new Error(`${label} timed out after ${timeoutMs}ms`);
      err.name = 'TimeoutError';
      controller.abort();
      reject(err);
    }, timeoutMs);
    timer.unref?.();
  });

  try {
    return await Promise.race([operation(controller.signal), timeoutPromise]);
  } catch (err) {
    if (timedOut) {
      const timeoutErr = new Error(`${label} timed out after ${timeoutMs}ms`);
      timeoutErr.name = 'TimeoutError';
      throw timeoutErr;
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function requestTimeoutMiddleware(defaultTimeoutMs = 30000, extendedTimeoutMs = 90000) {
  return (req: Request, res: Response, next: NextFunction) => {
    const p = (req.originalUrl || req.path || '').split('?')[0];
    const isExtended =
      p.startsWith('/api/ai/') ||
      p.startsWith('/api/notes/') ||
      p.startsWith('/api/upload/');
    const limitMs = isExtended ? extendedTimeoutMs : defaultTimeoutMs;

    const timer = setTimeout(() => {
      if (!res.headersSent) {
        logger.warn('http_request_timeout', {
          requestId: req.trace?.requestId,
          method: req.method,
          route: p,
          timeoutMs: limitMs,
        });
        res.status(504).json({
          success: false,
          error: 'Request timed out. Please try again.',
          requestId: req.trace?.requestId,
        });
      }
    }, limitMs);
    timer.unref?.();

    const clear = () => clearTimeout(timer);
    res.on('finish', clear);
    res.on('close', clear);
    next();
  };
}

// ---------------------------------------------------------------------------
// Circuit Breaker Pattern
// ---------------------------------------------------------------------------
export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export class CircuitBreakerOpenError extends Error {
  constructor(name: string, retryAfterMs: number) {
    super(`Circuit breaker "${name}" is OPEN. Retry in ${Math.ceil(retryAfterMs / 1000)}s.`);
    this.name = 'CircuitBreakerOpenError';
  }
}

export class CircuitBreaker {
  private readonly name: string;
  private readonly failureThreshold: number;
  private readonly resetTimeoutMs: number;
  private state: CircuitState = 'CLOSED';
  private consecutiveFailures = 0;
  private totalFailures = 0;
  private totalSuccesses = 0;
  private openedAt = 0;
  private lastError: string | null = null;

  constructor(name: string, failureThreshold = 5, resetTimeoutMs = 30000) {
    this.name = name;
    this.failureThreshold = failureThreshold;
    this.resetTimeoutMs = resetTimeoutMs;
  }

  getState(): CircuitState {
    if (this.state === 'OPEN' && Date.now() - this.openedAt >= this.resetTimeoutMs) {
      this.state = 'HALF_OPEN';
    }
    return this.state;
  }

  async execute<T>(fn: () => Promise<T>, fallback?: () => T | Promise<T>): Promise<T> {
    const current = this.getState();
    if (current === 'OPEN') {
      const retryAfterMs = Math.max(0, this.resetTimeoutMs - (Date.now() - this.openedAt));
      if (fallback) return await fallback();
      throw new CircuitBreakerOpenError(this.name, retryAfterMs);
    }

    try {
      const result = await fn();
      this.consecutiveFailures = 0;
      this.totalSuccesses += 1;
      if (this.state !== 'CLOSED') {
        logger.info('circuit_breaker_closed', { breaker: this.name });
        this.state = 'CLOSED';
      }
      return result;
    } catch (err) {
      this.consecutiveFailures += 1;
      this.totalFailures += 1;
      this.lastError = String((err as Error)?.message || err);

      if (this.state === 'HALF_OPEN' || this.consecutiveFailures >= this.failureThreshold) {
        this.state = 'OPEN';
        this.openedAt = Date.now();
        logger.warn('circuit_breaker_opened', {
          breaker: this.name,
          failures: this.consecutiveFailures,
          resetTimeoutMs: this.resetTimeoutMs,
        });
      }

      if (fallback) return await fallback();
      throw err;
    }
  }

  getStatus() {
    return {
      name: this.name,
      state: this.getState(),
      consecutiveFailures: this.consecutiveFailures,
      totalSuccesses: this.totalSuccesses,
      totalFailures: this.totalFailures,
      lastError: this.lastError,
    };
  }
}

export const circuitBreakers = {
  gemini: new CircuitBreaker('gemini_ai', 5, 25000),
  supabase: new CircuitBreaker('supabase_storage', 4, 30000),
  livekit: new CircuitBreaker('livekit_rtc', 4, 20000),
};

// ---------------------------------------------------------------------------
// Async Background Job Queue with Retries & Backoff
// ---------------------------------------------------------------------------
export interface BackgroundJob {
  id: string;
  type: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  attempts: number;
  maxRetries: number;
  createdAt: string;
  updatedAt: string;
  lastError?: string;
  result?: unknown;
}

interface InternalJob extends BackgroundJob {
  run: () => Promise<unknown>;
  nextRunAt: number;
}

export class BackgroundJobQueue {
  private readonly concurrency: number;
  private activeCount = 0;
  private readonly queue: InternalJob[] = [];
  private readonly history = new Map<string, BackgroundJob>();
  private completedCount = 0;
  private failedCount = 0;
  private pumpTimer: NodeJS.Timeout | null = null;

  constructor(concurrency = 3) {
    this.concurrency = Math.max(1, concurrency);
  }

  enqueue(type: string, run: () => Promise<unknown>, maxRetries = 2): BackgroundJob {
    const nowIso = new Date().toISOString();
    const job: InternalJob = {
      id: `job_${crypto.randomBytes(6).toString('hex')}`,
      type,
      status: 'queued',
      attempts: 0,
      maxRetries,
      createdAt: nowIso,
      updatedAt: nowIso,
      nextRunAt: Date.now(),
      run,
    };

    this.queue.push(job);
    this.saveHistory(job);
    this.pump();
    return this.toPublic(job);
  }

  private toPublic(job: InternalJob): BackgroundJob {
    return {
      id: job.id,
      type: job.type,
      status: job.status,
      attempts: job.attempts,
      maxRetries: job.maxRetries,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
      ...(job.lastError ? { lastError: job.lastError } : {}),
      ...(job.result !== undefined ? { result: job.result } : {}),
    };
  }

  private saveHistory(job: InternalJob) {
    if (this.history.size > 150) {
      const oldest = this.history.keys().next().value;
      if (oldest) this.history.delete(oldest);
    }
    this.history.set(job.id, this.toPublic(job));
  }

  private schedulePump(delayMs: number) {
    if (this.pumpTimer) return;
    this.pumpTimer = setTimeout(() => {
      this.pumpTimer = null;
      this.pump();
    }, delayMs);
    this.pumpTimer.unref?.();
  }

  private pump() {
    const now = Date.now();
    while (this.activeCount < this.concurrency) {
      const idx = this.queue.findIndex((j) => j.nextRunAt <= now);
      if (idx === -1) {
        if (this.queue.length > 0) {
          const soonest = Math.min(...this.queue.map((j) => j.nextRunAt));
          this.schedulePump(Math.max(50, soonest - now));
        }
        return;
      }

      const [job] = this.queue.splice(idx, 1);
      this.activeCount += 1;
      job.status = 'running';
      job.attempts += 1;
      job.updatedAt = new Date().toISOString();
      this.saveHistory(job);

      Promise.resolve()
        .then(() => job.run())
        .then((result) => {
          job.status = 'completed';
          job.result = result;
          job.updatedAt = new Date().toISOString();
          this.completedCount += 1;
          this.saveHistory(job);
        })
        .catch((err) => {
          job.lastError = String((err as Error)?.message || err);
          job.updatedAt = new Date().toISOString();
          if (job.attempts <= job.maxRetries) {
            const backoffMs = Math.min(10000, 400 * 2 ** (job.attempts - 1));
            job.status = 'queued';
            job.nextRunAt = Date.now() + backoffMs;
            this.queue.push(job);
            this.saveHistory(job);
          } else {
            job.status = 'failed';
            this.failedCount += 1;
            this.saveHistory(job);
            logger.warn('background_job_failed', { jobId: job.id, type: job.type, error: job.lastError });
          }
        })
        .finally(() => {
          this.activeCount -= 1;
          this.pump();
        });
    }
  }

  getJob(id: string): BackgroundJob | null {
    return this.history.get(id) || null;
  }

  getStatus() {
    return {
      concurrency: this.concurrency,
      active: this.activeCount,
      queued: this.queue.length,
      completed: this.completedCount,
      failed: this.failedCount,
      recentJobs: Array.from(this.history.values()).slice(-20).reverse(),
    };
  }
}

export const jobQueue = new BackgroundJobQueue(3);
