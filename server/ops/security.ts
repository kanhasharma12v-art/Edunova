import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { hash as argon2Hash, verify as argon2Verify } from '@node-rs/argon2';
import { logger } from './logger.ts';

// ---------------------------------------------------------------------------
// Argon2id Password Hashing (with seamless legacy scrypt verification)
// ---------------------------------------------------------------------------
const ARGON2_OPTS = {
  algorithm: 2 as const, // Argon2id
  memoryCost: 19456, // 19 MiB (OWASP recommended baseline)
  timeCost: 2,
  parallelism: 1,
};

export async function hashPasswordArgon2id(password: string): Promise<string> {
  return argon2Hash(password, ARGON2_OPTS);
}

export function isArgon2Hash(storedHash: string): boolean {
  return typeof storedHash === 'string' && storedHash.startsWith('$argon2id$');
}

export async function verifyPasswordWithUpgrade(
  candidate: string,
  stored: { hash: string; salt?: string; algorithm?: string }
): Promise<{ valid: boolean; needsRehash: boolean }> {
  try {
    if (isArgon2Hash(stored.hash)) {
      const valid = await argon2Verify(stored.hash, candidate);
      return { valid, needsRehash: false };
    }
    // Legacy salted scrypt fallback so existing credentials continue working seamlessly
    if (stored.salt && stored.hash) {
      const derived = crypto.scryptSync(candidate, stored.salt, 64);
      const expected = Buffer.from(stored.hash, 'hex');
      const valid = derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
      return { valid, needsRehash: valid };
    }
    return { valid: false, needsRehash: false };
  } catch {
    return { valid: false, needsRehash: false };
  }
}

// ---------------------------------------------------------------------------
// Secure Session Cookies (HttpOnly; Secure; SameSite=None; Partitioned)
// ---------------------------------------------------------------------------
export const SESSION_COOKIE_NAME = 'edunova_session';

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

export function setSecureSessionCookie(res: Response, token: string, maxAgeSeconds = 7 * 24 * 60 * 60) {
  const encoded = encodeURIComponent(token);
  res.append(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encoded}; Path=/; Max-Age=${maxAgeSeconds}; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

export function clearSecureSessionCookie(res: Response) {
  res.append(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

export function isRequestCsrfSafe(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  // Authorization Bearer header is inherently immune to ambient-cookie CSRF
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ') && authHeader.length > 10) {
    return true;
  }
  // If using cookie-based auth, verify same-origin via Origin or explicit custom header
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '').toString().split(',')[0].trim();
  if (typeof origin === 'string' && origin.length > 0 && host) {
    try {
      return new URL(origin).host === host;
    } catch {
      return false;
    }
  }
  return req.headers['x-requested-with'] === 'XMLHttpRequest' || req.headers['x-edunova-client'] === 'web';
}

export function extractSessionToken(req: Request): { token: string; source: 'bearer' | 'cookie' | 'body' | 'none' } {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return { token, source: 'bearer' };
  }
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[SESSION_COOKIE_NAME]) {
    if (isRequestCsrfSafe(req)) {
      return { token: cookies[SESSION_COOKIE_NAME], source: 'cookie' };
    }
    return { token: '', source: 'none' };
  }
  const bodyToken = req.body && typeof req.body === 'object' && typeof req.body.token === 'string' ? req.body.token.trim() : '';
  if (bodyToken) return { token: bodyToken, source: 'body' };
  return { token: '', source: 'none' };
}

// ---------------------------------------------------------------------------
// Security Headers (iframe-friendly: NO X-Frame-Options)
// ---------------------------------------------------------------------------
export function securityHeadersMiddleware(_req: Request, res: Response, next: NextFunction) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), display-capture=(self)');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  res.removeHeader('X-Powered-By');
  next();
}

// ---------------------------------------------------------------------------
// Input Sanitization & NoSQL / Prototype-Pollution Injection Guard
// ---------------------------------------------------------------------------
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const DANGEROUS_OPERATOR_KEY = /^\$(where|ne|gt|gte|lt|lte|in|nin|regex|expr|function|accumulator)$/i;

export function sanitizePayload(value: unknown, depth = 0): { clean: unknown; blocked: boolean; reason?: string } {
  if (depth > 12) return { clean: value, blocked: false };
  if (value === null || value === undefined) return { clean: value, blocked: false };
  if (typeof value === 'string') {
    if (value.includes('\0')) {
      return { clean: value.replace(/\0/g, ''), blocked: false };
    }
    return { clean: value, blocked: false };
  }
  if (typeof value !== 'object') return { clean: value, blocked: false };
  if (Array.isArray(value)) {
    const out: unknown[] = [];
    for (const item of value) {
      const res = sanitizePayload(item, depth + 1);
      if (res.blocked) return res;
      out.push(res.clean);
    }
    return { clean: out, blocked: false };
  }

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(k)) {
      return { clean: null, blocked: true, reason: `Forbidden key "${k}" rejected.` };
    }
    if (DANGEROUS_OPERATOR_KEY.test(k)) {
      return { clean: null, blocked: true, reason: `Disallowed query operator "${k}" rejected.` };
    }
    const res = sanitizePayload(v, depth + 1);
    if (res.blocked) return res;
    out[k] = res.clean;
  }
  return { clean: out, blocked: false };
}

export function injectionGuardMiddleware(req: Request, res: Response, next: NextFunction) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    const check = sanitizePayload(req.body);
    if (check.blocked) {
      logger.warn('injection_payload_blocked', {
        requestId: req.trace?.requestId,
        route: req.originalUrl?.split('?')[0],
        reason: check.reason,
      });
      return res.status(400).json({ success: false, error: 'Invalid request payload rejected.' });
    }
    req.body = check.clean;
  }
  if (req.query && typeof req.query === 'object') {
    for (const [k, v] of Object.entries(req.query)) {
      if (FORBIDDEN_KEYS.has(k) || DANGEROUS_OPERATOR_KEY.test(k)) {
        return res.status(400).json({ success: false, error: 'Invalid query parameter rejected.' });
      }
      if (typeof v === 'object' && v !== null && !Array.isArray(v)) {
        return res.status(400).json({ success: false, error: 'Object query parameters are not allowed.' });
      }
    }
  }
  next();
}

// ---------------------------------------------------------------------------
// Sliding-Window API Rate Limiter
// ---------------------------------------------------------------------------
export interface RateLimiterOptions {
  name: string;
  windowMs: number;
  maxRequests: number;
  skip?: (req: Request) => boolean;
}

export function createRateLimiter(options: RateLimiterOptions) {
  const buckets = new Map<string, number[]>();

  const cleanupTimer = setInterval(() => {
    const cutoff = Date.now() - options.windowMs;
    for (const [key, timestamps] of buckets.entries()) {
      const fresh = timestamps.filter((t) => t > cutoff);
      if (fresh.length === 0) buckets.delete(key);
      else buckets.set(key, fresh);
    }
  }, Math.max(30000, options.windowMs));
  cleanupTimer.unref?.();

  return (req: Request, res: Response, next: NextFunction) => {
    if (options.skip && options.skip(req)) return next();

    const forwarded = req.headers['x-forwarded-for'];
    const ip = typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : req.socket.remoteAddress || '127.0.0.1';
    const key = `${options.name}:${ip}`;
    const now = Date.now();
    const cutoff = now - options.windowMs;

    const existing = buckets.get(key) || [];
    const recent = existing.filter((t) => t > cutoff);

    if (recent.length >= options.maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((recent[0] + options.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
      res.setHeader('X-RateLimit-Remaining', '0');
      return res.status(429).json({
        success: false,
        error: `Too many requests. Please slow down and try again in ${retryAfterSec}s.`,
        retryAfterSeconds: retryAfterSec,
      });
    }

    recent.push(now);
    buckets.set(key, recent);
    res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, options.maxRequests - recent.length)));
    next();
  };
}

// ---------------------------------------------------------------------------
// Firebase ID Token Verification (RS256 via Google Public x509 Certificates)
// ---------------------------------------------------------------------------
const BUILTIN_OWNER_ADMIN_EMAILS = [
  'priyankasharma1986d@gmail.com',
  'kanhasharma12v@gmail.com',
];

export function isAuthorizedAdminEmail(email: string | undefined | null): boolean {
  const clean = String(email || '').trim().toLowerCase();
  if (!clean) return false;
  if (BUILTIN_OWNER_ADMIN_EMAILS.includes(clean)) return true;
  const extraRaw = process.env.AUTHORIZED_ADMIN_EMAILS || process.env.ADMIN_EMAILS || '';
  if (!extraRaw) return false;
  const extras = extraRaw
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return extras.includes(clean);
}

let cachedGoogleCerts: { certs: Record<string, string>; expiresAt: number } | null = null;

async function getGoogleSecureTokenCerts(): Promise<Record<string, string>> {
  if (cachedGoogleCerts && Date.now() < cachedGoogleCerts.expiresAt) {
    return cachedGoogleCerts.certs;
  }
  const res = await fetch('https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com');
  if (!res.ok) {
    throw new Error('Could not fetch Google token certificates.');
  }
  const certs = (await res.json()) as Record<string, string>;
  cachedGoogleCerts = { certs, expiresAt: Date.now() + 60 * 60 * 1000 };
  return certs;
}

function base64UrlDecode(segment: string): Buffer {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(segment.length / 4) * 4, '=');
  return Buffer.from(padded, 'base64');
}

export async function verifyFirebaseOwnerIdToken(
  idToken: string,
  expectedProjectId: string
): Promise<{ valid: boolean; email?: string; uid?: string }> {
  try {
    const parts = String(idToken || '').split('.');
    if (parts.length !== 3) return { valid: false };

    const header = JSON.parse(base64UrlDecode(parts[0]).toString('utf8')) as { alg?: string; kid?: string };
    const payload = JSON.parse(base64UrlDecode(parts[1]).toString('utf8')) as {
      aud?: string;
      iss?: string;
      exp?: number;
      sub?: string;
      email?: string;
      email_verified?: boolean;
    };

    if (header.alg !== 'RS256' || !header.kid) return { valid: false };
    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload.exp || payload.exp < nowSec) return { valid: false };
    if (expectedProjectId) {
      if (payload.aud !== expectedProjectId) return { valid: false };
      if (payload.iss !== `https://securetoken.google.com/${expectedProjectId}`) return { valid: false };
    }
    if (!payload.email || payload.email_verified !== true) return { valid: false };
    if (!isAuthorizedAdminEmail(payload.email)) return { valid: false };

    const certs = await getGoogleSecureTokenCerts();
    const cert = certs[header.kid];
    if (!cert) return { valid: false };

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    verifier.end();
    const signature = base64UrlDecode(parts[2]);
    const ok = verifier.verify(cert, signature);
    if (!ok) return { valid: false };

    return { valid: true, email: payload.email.toLowerCase(), uid: payload.sub };
  } catch {
    return { valid: false };
  }
}

export async function verifyAnyFirebaseIdToken(
  idToken: string,
  expectedProjectId: string
): Promise<{ valid: boolean; email?: string; emailVerified?: boolean; uid?: string; name?: string; picture?: string }> {
  try {
    const parts = String(idToken || '').split('.');
    if (parts.length !== 3) return { valid: false };

    const header = JSON.parse(base64UrlDecode(parts[0]).toString('utf8')) as { alg?: string; kid?: string };
    const payload = JSON.parse(base64UrlDecode(parts[1]).toString('utf8')) as {
      aud?: string;
      iss?: string;
      exp?: number;
      sub?: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
      picture?: string;
    };

    if (header.alg !== 'RS256' || !header.kid) return { valid: false };
    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload.exp || payload.exp < nowSec) return { valid: false };
    if (expectedProjectId) {
      if (payload.aud !== expectedProjectId) return { valid: false };
      if (payload.iss !== `https://securetoken.google.com/${expectedProjectId}`) return { valid: false };
    }
    if (!payload.sub || !payload.email) return { valid: false };

    const certs = await getGoogleSecureTokenCerts();
    const cert = certs[header.kid];
    if (!cert) return { valid: false };

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    verifier.end();
    const signature = base64UrlDecode(parts[2]);
    const ok = verifier.verify(cert, signature);
    if (!ok) return { valid: false };

    return {
      valid: true,
      email: payload.email.toLowerCase(),
      emailVerified: payload.email_verified === true,
      uid: payload.sub,
      name: typeof payload.name === 'string' ? payload.name.slice(0, 60) : undefined,
      picture: typeof payload.picture === 'string' ? payload.picture.slice(0, 400) : undefined,
    };
  } catch {
    return { valid: false };
  }
}
