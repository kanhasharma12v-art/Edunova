import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { logger } from './logger.ts';

export interface RequestTraceContext {
  requestId: string;
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  startTimeMs: number;
  startHr: bigint;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      trace?: RequestTraceContext;
    }
  }
}

interface CompletedSpan {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  startTimeUnixNano: string;
  endTimeUnixNano: string;
  attributes: Array<{ key: string; value: { stringValue?: string; intValue?: string } }>;
  status: { code: number };
}

const TRACEPARENT_RE = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/i;

export function parseOrCreateTraceContext(traceparentHeader?: string | string[]): {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  traceFlags: string;
} {
  const raw = Array.isArray(traceparentHeader) ? traceparentHeader[0] : traceparentHeader;
  const match = typeof raw === 'string' ? raw.trim().match(TRACEPARENT_RE) : null;
  const spanId = crypto.randomBytes(8).toString('hex');
  if (match) {
    return {
      traceId: match[1].toLowerCase(),
      parentSpanId: match[2].toLowerCase(),
      spanId,
      traceFlags: match[3].toLowerCase(),
    };
  }
  return {
    traceId: crypto.randomBytes(16).toString('hex'),
    spanId,
    traceFlags: '01',
  };
}

// Rolling ring-buffer latency monitor for P50 / P95 / P99 tracking
const MAX_GLOBAL_SAMPLES = 2000;
const MAX_ROUTE_SAMPLES = 300;

class LatencyTracker {
  private readonly globalSamples: number[] = [];
  private readonly routeSamples = new Map<string, number[]>();
  private readonly routeCounts = new Map<string, { total: number; errors5xx: number; errors4xx: number }>();

  private pushSample(arr: number[], value: number, maxLen: number) {
    arr.push(value);
    if (arr.length > maxLen) {
      arr.splice(0, arr.length - maxLen);
    }
  }

  record(routeKey: string, durationMs: number, statusCode: number) {
    const cleanDuration = Math.max(0, Number(durationMs.toFixed(2)));
    this.pushSample(this.globalSamples, cleanDuration, MAX_GLOBAL_SAMPLES);

    let bucket = this.routeSamples.get(routeKey);
    if (!bucket) {
      // Bound route cardinality
      if (this.routeSamples.size >= 150) {
        const firstKey = this.routeSamples.keys().next().value;
        if (firstKey) {
          this.routeSamples.delete(firstKey);
          this.routeCounts.delete(firstKey);
        }
      }
      bucket = [];
      this.routeSamples.set(routeKey, bucket);
    }
    this.pushSample(bucket, cleanDuration, MAX_ROUTE_SAMPLES);

    const counters = this.routeCounts.get(routeKey) || { total: 0, errors5xx: 0, errors4xx: 0 };
    counters.total += 1;
    if (statusCode >= 500) counters.errors5xx += 1;
    else if (statusCode >= 400) counters.errors4xx += 1;
    this.routeCounts.set(routeKey, counters);
  }

  static percentile(values: number[], pct: number): number {
    if (values.length === 0) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((pct / 100) * sorted.length) - 1));
    return Number(sorted[idx].toFixed(2));
  }

  getSummary() {
    const p50 = LatencyTracker.percentile(this.globalSamples, 50);
    const p95 = LatencyTracker.percentile(this.globalSamples, 95);
    const p99 = LatencyTracker.percentile(this.globalSamples, 99);
    const avg =
      this.globalSamples.length > 0
        ? Number((this.globalSamples.reduce((a, b) => a + b, 0) / this.globalSamples.length).toFixed(2))
        : 0;

    const routes: Array<{
      route: string;
      requests: number;
      errors4xx: number;
      errors5xx: number;
      p50Ms: number;
      p95Ms: number;
      p99Ms: number;
    }> = [];

    for (const [route, samples] of this.routeSamples.entries()) {
      const counters = this.routeCounts.get(route) || { total: 0, errors4xx: 0, errors5xx: 0 };
      routes.push({
        route,
        requests: counters.total,
        errors4xx: counters.errors4xx,
        errors5xx: counters.errors5xx,
        p50Ms: LatencyTracker.percentile(samples, 50),
        p95Ms: LatencyTracker.percentile(samples, 95),
        p99Ms: LatencyTracker.percentile(samples, 99),
      });
    }

    routes.sort((a, b) => b.p95Ms - a.p95Ms);

    return {
      sampleCount: this.globalSamples.length,
      avgMs: avg,
      p50Ms: p50,
      p95Ms: p95,
      p99Ms: p99,
      slowestRoutes: routes.slice(0, 15),
    };
  }

  reset() {
    this.globalSamples.length = 0;
    this.routeSamples.clear();
    this.routeCounts.clear();
  }
}

export const latencyTracker = new LatencyTracker();

// Optional lightweight OTLP/HTTP JSON span exporter (active only when OTEL_EXPORTER_OTLP_ENDPOINT is set)
const pendingSpans: CompletedSpan[] = [];
let otlpFlushTimer: NodeJS.Timeout | null = null;

function enqueueOtlpSpan(span: CompletedSpan) {
  const endpoint = (process.env.OTEL_EXPORTER_OTLP_ENDPOINT || '').trim();
  if (!endpoint) return;
  pendingSpans.push(span);
  if (pendingSpans.length > 500) {
    pendingSpans.splice(0, pendingSpans.length - 500);
  }
  if (!otlpFlushTimer) {
    otlpFlushTimer = setTimeout(() => {
      void flushOtlpSpans();
    }, 5000);
    otlpFlushTimer.unref?.();
  }
}

async function flushOtlpSpans() {
  otlpFlushTimer = null;
  const endpoint = (process.env.OTEL_EXPORTER_OTLP_ENDPOINT || '').trim();
  if (!endpoint || pendingSpans.length === 0) return;

  const batch = pendingSpans.splice(0, 100);
  const url = endpoint.endsWith('/v1/traces') ? endpoint : `${endpoint.replace(/\/+$/, '')}/v1/traces`;

  const payload = {
    resourceSpans: [
      {
        resource: {
          attributes: [{ key: 'service.name', value: { stringValue: 'edunova-server' } }],
        },
        scopeSpans: [{ scope: { name: 'edunova-telemetry' }, spans: batch }],
      },
    ],
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch {
    // Non-fatal telemetry drop
  } finally {
    clearTimeout(timer);
  }
}

function normalizeRoutePath(req: Request): string {
  const raw = (req.originalUrl || req.url || '/').split('?')[0];
  return raw
    .replace(/\/[0-9a-f]{20,}/gi, '/:id')
    .replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '/:id')
    .replace(/\/\d{4,}/g, '/:id');
}

export function telemetryMiddleware(req: Request, res: Response, next: NextFunction) {
  const parsed = parseOrCreateTraceContext(req.headers.traceparent);
  const incomingReqId = req.headers['x-request-id'];
  const requestId =
    typeof incomingReqId === 'string' && /^[a-zA-Z0-9\-_]{6,64}$/.test(incomingReqId.trim())
      ? incomingReqId.trim()
      : crypto.randomUUID();

  const startTimeMs = Date.now();
  const startHr = process.hrtime.bigint();

  req.trace = {
    requestId,
    traceId: parsed.traceId,
    spanId: parsed.spanId,
    parentSpanId: parsed.parentSpanId,
    startTimeMs,
    startHr,
  };

  res.setHeader('X-Request-Id', requestId);
  res.setHeader('traceparent', `00-${parsed.traceId}-${parsed.spanId}-${parsed.traceFlags}`);

  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - startHr) / 1e6;
    const pathLabel = req.originalUrl?.split('?')[0] || req.path || '/';
    const isApi = pathLabel.startsWith('/api');
    const isNoisyPoll = pathLabel.includes('/live/relay/frame') || pathLabel.includes('/live/relay/audio/latest');

    if (isApi) {
      const routeKey = `${req.method} ${normalizeRoutePath(req)}`;
      latencyTracker.record(routeKey, durationMs, res.statusCode);

      if (!isNoisyPoll) {
        const level = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : durationMs > 1500 ? 'warn' : 'info';
        logger[level]('http_request', {
          requestId,
          traceId: parsed.traceId,
          spanId: parsed.spanId,
          method: req.method,
          route: normalizeRoutePath(req),
          statusCode: res.statusCode,
          latencyMs: Number(durationMs.toFixed(2)),
        });
      }

      const nanosPerMs = BigInt(1000000);
      const startNs = (BigInt(startTimeMs) * nanosPerMs).toString();
      const endNs = (BigInt(startTimeMs) * nanosPerMs + (process.hrtime.bigint() - startHr)).toString();
      enqueueOtlpSpan({
        traceId: parsed.traceId,
        spanId: parsed.spanId,
        parentSpanId: parsed.parentSpanId,
        name: routeKey,
        startTimeUnixNano: startNs,
        endTimeUnixNano: endNs,
        attributes: [
          { key: 'http.method', value: { stringValue: req.method } },
          { key: 'http.route', value: { stringValue: normalizeRoutePath(req) } },
          { key: 'http.status_code', value: { intValue: String(res.statusCode) } },
        ],
        status: { code: res.statusCode >= 500 ? 2 : 1 },
      });
    }
  });

  next();
}

export function getTelemetryStatus() {
  return {
    otelExportEnabled: Boolean((process.env.OTEL_EXPORTER_OTLP_ENDPOINT || '').trim()),
    pendingSpans: pendingSpans.length,
    latency: latencyTracker.getSummary(),
  };
}
