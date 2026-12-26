export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const REDACTED_KEYS = /(password|secret|token|authorization|cookie|api[-_]?key|credential|salt|hash)/i;

function sanitizeValue(value: unknown, depth = 0): unknown {
  if (depth > 4) return '[Truncated]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    // Mask bearer tokens or long AI keys embedded in strings
    return value
      .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
      .replace(/AQ\.[A-Za-z0-9\-_]{12,}/g, '[REDACTED_KEY]')
      .replace(/AIza[0-9A-Za-z\-_]{12,}/g, '[REDACTED_KEY]');
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Error) {
    return {
      name: value.name,
      message: sanitizeValue(value.message, depth + 1),
      stack: process.env.NODE_ENV === 'production' ? undefined : value.stack?.split('\n').slice(0, 6).join('\n'),
    };
  }
  if (Array.isArray(value)) {
    return value.slice(0, 25).map((item) => sanitizeValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      out[key] = REDACTED_KEYS.test(key) ? '[REDACTED]' : sanitizeValue(val, depth + 1);
    }
    return out;
  }
  return String(value);
}

export interface LogEntry {
  timestamp: string;
  level: LogLevel;
  service: string;
  message: string;
  requestId?: string;
  traceId?: string;
  spanId?: string;
  [key: string]: unknown;
}

class StructuredLogger {
  private readonly service: string;
  private readonly minLevelRank: number;
  private static readonly LEVEL_RANK: Record<LogLevel, number> = {
    debug: 10,
    info: 20,
    warn: 30,
    error: 40,
  };

  constructor(service = 'edunova-server') {
    this.service = service;
    const configured = String(process.env.LOG_LEVEL || 'info').toLowerCase() as LogLevel;
    this.minLevelRank = StructuredLogger.LEVEL_RANK[configured] ?? 20;
  }

  private emit(level: LogLevel, message: string, meta?: Record<string, unknown>) {
    if (StructuredLogger.LEVEL_RANK[level] < this.minLevelRank) return;
    const entry: LogEntry = {
      timestamp: new Date().toISOString(),
      level,
      service: this.service,
      message: String(sanitizeValue(message)),
      ...(meta ? (sanitizeValue(meta) as Record<string, unknown>) : {}),
    };
    const line = JSON.stringify(entry);
    if (level === 'error') {
      console.error(line);
    } else if (level === 'warn') {
      console.warn(line);
    } else {
      console.log(line);
    }
  }

  debug(message: string, meta?: Record<string, unknown>) {
    this.emit('debug', message, meta);
  }
  info(message: string, meta?: Record<string, unknown>) {
    this.emit('info', message, meta);
  }
  warn(message: string, meta?: Record<string, unknown>) {
    this.emit('warn', message, meta);
  }
  error(message: string, meta?: Record<string, unknown>) {
    this.emit('error', message, meta);
  }
}

export const logger = new StructuredLogger('edunova-server');
