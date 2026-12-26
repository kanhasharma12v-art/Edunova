import express from 'express';
import type { Request, Response } from 'express';
import http from 'http';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { AccessToken, RoomServiceClient } from 'livekit-server-sdk';
import { GoogleGenAI } from '@google/genai';
import { humanizeAIText } from './src/lib/humanizeText.ts';
import { registerTeacherAssignmentSystem } from './server/teacherAssignments.ts';
import { registerCommunityChatRoutes } from './server/communityChat.ts';
import { getSupabaseHealth, uploadBufferToSupabaseStorage } from './server/supabase.ts';

import crypto from 'crypto';
import sharp from 'sharp';
import { logger } from './server/ops/logger.ts';
import { telemetryMiddleware, getTelemetryStatus } from './server/ops/telemetry.ts';
import { cacheService } from './server/ops/cache.ts';
import { circuitBreakers, jobQueue, requestTimeoutMiddleware, withTimeout } from './server/ops/resilience.ts';
import {
  clearSecureSessionCookie,
  createRateLimiter,
  extractSessionToken,
  hashPasswordArgon2id,
  injectionGuardMiddleware,
  securityHeadersMiddleware,
  setSecureSessionCookie,
  verifyAnyFirebaseIdToken,
  verifyFirebaseOwnerIdToken,
  verifyPasswordWithUpgrade,
} from './server/ops/security.ts';
import { brotliCompressionMiddleware } from './server/ops/compression.ts';
import { BackupManager, readJsonWithRollback, writeJsonAtomic } from './server/ops/backup.ts';
import { paginateArray, parsePagination } from './server/ops/pagination.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Ensure persistent uploads directory exists
const UPLOADS_DIR = path.resolve(__dirname, 'public', 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const app = express();
app.set('trust proxy', 1);
// Use host-assigned PORT in production (e.g., Render), defaulting to 3000 for AI Studio
const PORT = Number(process.env.PORT) || 3000;

// Core Production Middleware Stack (headers -> tracing/P95 -> Brotli -> timeout -> rate limit)
app.use(securityHeadersMiddleware);
app.use(telemetryMiddleware);
app.use(brotliCompressionMiddleware);
app.use(requestTimeoutMiddleware(30000, 90000));

const globalApiLimiter = createRateLimiter({
  name: 'api_global',
  windowMs: 60 * 1000,
  maxRequests: 240,
  skip: (req) => {
    const p = req.path || '';
    return p.startsWith('/live/relay/') || p.startsWith('/health');
  },
});
const aiApiLimiter = createRateLimiter({
  name: 'api_ai',
  windowMs: 60 * 1000,
  maxRequests: 40,
});
const authApiLimiter = createRateLimiter({
  name: 'api_auth',
  windowMs: 60 * 1000,
  maxRequests: 30,
});
app.use('/api', globalApiLimiter);
app.use('/api/ai', aiApiLimiter);
app.use('/api/auth', authApiLimiter);

// Middleware with large limits for media + NoSQL/prototype injection guard
app.use(express.json({ limit: '75mb' }));
app.use(express.urlencoded({ extended: true, limit: '75mb' }));
app.use('/api', injectionGuardMiddleware);

// Serve public/uploads statically with cross-origin headers so WebViews & iframes always load images
app.use(
  '/uploads',
  (_req: Request, res: Response, next) => {
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Access-Control-Allow-Origin', '*');
    next();
  },
  express.static(UPLOADS_DIR, { maxAge: '7d', etag: true })
);

// Rate Limiting & Lockout Tracker
interface RateLimitRecord {
  failedAttempts: number;
  lockedUntil: number;
  lastAttempt: number;
}

const rateLimitMap = new Map<string, RateLimitRecord>();
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 5 * 60 * 1000; // 5 minutes
const WINDOW_DURATION_MS = 10 * 60 * 1000; // 10 minutes

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string') {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || '127.0.0.1';
}

function checkRateLimit(ip: string): { locked: boolean; remainingLockoutSeconds: number } {
  const now = Date.now();
  const record = rateLimitMap.get(ip);
  if (!record) return { locked: false, remainingLockoutSeconds: 0 };

  if (record.lockedUntil > now) {
    const remaining = Math.ceil((record.lockedUntil - now) / 1000);
    return { locked: true, remainingLockoutSeconds: remaining };
  }

  // If lockout expired or window passed, reset
  if (record.lockedUntil > 0 && record.lockedUntil <= now) {
    rateLimitMap.delete(ip);
    return { locked: false, remainingLockoutSeconds: 0 };
  }

  if (now - record.lastAttempt > WINDOW_DURATION_MS) {
    rateLimitMap.delete(ip);
    return { locked: false, remainingLockoutSeconds: 0 };
  }

  return { locked: false, remainingLockoutSeconds: 0 };
}

function recordFailedAttempt(ip: string): { locked: boolean; remainingAttempts: number; remainingLockoutSeconds: number } {
  const now = Date.now();
  const record = rateLimitMap.get(ip) || { failedAttempts: 0, lockedUntil: 0, lastAttempt: now };

  record.failedAttempts += 1;
  record.lastAttempt = now;

  if (record.failedAttempts >= MAX_FAILED_ATTEMPTS) {
    record.lockedUntil = now + LOCKOUT_DURATION_MS;
    rateLimitMap.set(ip, record);
    return {
      locked: true,
      remainingAttempts: 0,
      remainingLockoutSeconds: Math.ceil(LOCKOUT_DURATION_MS / 1000),
    };
  }

  rateLimitMap.set(ip, record);
  return {
    locked: false,
    remainingAttempts: MAX_FAILED_ATTEMPTS - record.failedAttempts,
    remainingLockoutSeconds: 0,
  };
}

function clearRateLimit(ip: string) {
  rateLimitMap.delete(ip);
}

// Server-side active sessions store
interface ServerSession {
  token: string;
  role: 'teacher' | 'admin';
  displayName: string;
  email: string;
  uid: string;
  createdAt: number;
  expiresAt: number;
  activeAssignmentId?: string | null;
}

const activeSessions = new Map<string, ServerSession>();
interface StudentHandoffSession {
  token: string;
  role: 'student';
  displayName: string;
  email: string;
  photoURL?: string;
  uid: string;
  createdAt: number;
  expiresAt: number;
}
const studentHandoffSessions = new Map<string, StudentHandoffSession>();
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const serverLiveClasses: any[] = [];
const DATA_DIR = path.resolve(__dirname, 'data');
const LIVE_CLASSES_FILE = path.join(DATA_DIR, 'live_classes_store.json');
const backupManager = new BackupManager(DATA_DIR, 12);

function loadPersistedLiveClasses() {
  try {
    const parsed = readJsonWithRollback<any[]>(LIVE_CLASSES_FILE, []);
    if (Array.isArray(parsed)) {
      serverLiveClasses.length = 0;
      serverLiveClasses.push(...parsed);
    }
  } catch (err) {
    logger.warn('live_classes_load_failed', { error: String((err as Error)?.message || err) });
  }
}

function savePersistedLiveClasses() {
  try {
    writeJsonAtomic(LIVE_CLASSES_FILE, serverLiveClasses);
    void cacheService.invalidatePrefix('live:classes');
  } catch (err) {
    logger.warn('live_classes_persist_failed', { error: String((err as Error)?.message || err) });
  }
}

function upsertServerLiveClass(classId: string, patch: Record<string, any>) {
  const nowIso = new Date().toISOString();
  const idx = serverLiveClasses.findIndex((c) => c.id === classId);
  if (idx >= 0) {
    serverLiveClasses[idx] = { ...serverLiveClasses[idx], ...patch, updatedAt: patch.updatedAt || nowIso };
  } else {
    serverLiveClasses.unshift({
      id: classId,
      title: patch.title || 'Live Class',
      subjectId: patch.subjectId || 'physics',
      subjectName: patch.subjectName || 'Physics',
      classLevel: patch.classLevel || 'Class 12',
      teacherName: patch.teacherName || 'Instructor',
      scheduledDate: patch.scheduledDate || nowIso.slice(0, 10),
      scheduledStartAt: patch.scheduledStartAt || nowIso,
      expectedDurationMinutes: Number(patch.expectedDurationMinutes) || 60,
      status: patch.status || 'LIVE',
      recordingStatus: patch.recordingStatus || 'NOT_STARTED',
      createdAt: patch.createdAt || nowIso,
      updatedAt: patch.updatedAt || nowIso,
      ...patch,
    });
  }
  savePersistedLiveClasses();
}

loadPersistedLiveClasses();

const teacherAssignmentService = registerTeacherAssignmentSystem({
  app,
  dataDir: DATA_DIR,
  activeSessions,
  serverLiveClasses,
  sessionTtlMs: SESSION_TTL_MS,
  onLiveClassesMutated: savePersistedLiveClasses,
});

registerCommunityChatRoutes({
  app,
  dataDir: DATA_DIR,
  resolveRequesterRole,
});

// Admin Credential Management:
// 1. process.env.ADMIN_ACCESS_CODE always takes highest precedence when configured.
// 2. Otherwise, if no admin credential hash has been claimed yet, allow one-time first-run
//    setup via POST /api/auth/admin-setup (stored atomically as a salted scrypt hash).
const ADMIN_CREDS_FILE = path.join(DATA_DIR, 'admin_credentials.json');
const ADMIN_MIN_PASSWORD_LEN = 8;

interface StoredAdminCredentials {
  salt?: string;
  hash: string;
  algorithm?: 'argon2id' | 'scrypt';
  claimedAt: string;
  upgradedAt?: string;
}

function getEnvAdminCode(): string {
  return (process.env.ADMIN_ACCESS_CODE || '').trim();
}

function loadClaimedAdminCredentials(): StoredAdminCredentials | null {
  try {
    if (!fs.existsSync(ADMIN_CREDS_FILE)) return null;
    const parsed = JSON.parse(fs.readFileSync(ADMIN_CREDS_FILE, 'utf8'));
    if (parsed && typeof parsed.hash === 'string' && parsed.hash.length > 0) {
      return parsed as StoredAdminCredentials;
    }
    return null;
  } catch {
    return null;
  }
}

function getAdminAuthStatus(): { configured: boolean; needsSetup: boolean; source: 'env' | 'setup' | 'none' } {
  if (getEnvAdminCode()) {
    return { configured: true, needsSetup: false, source: 'env' };
  }
  if (loadClaimedAdminCredentials()) {
    return { configured: true, needsSetup: false, source: 'setup' };
  }
  return { configured: false, needsSetup: true, source: 'none' };
}

async function verifyClaimedAdminSecret(candidate: string, creds: StoredAdminCredentials): Promise<boolean> {
  const result = await verifyPasswordWithUpgrade(candidate, creds);
  if (result.valid && result.needsRehash) {
    // Seamlessly upgrade legacy scrypt credential to Argon2id on successful login
    try {
      const argonHash = await hashPasswordArgon2id(candidate);
      writeJsonAtomic(
        ADMIN_CREDS_FILE,
        {
          hash: argonHash,
          algorithm: 'argon2id',
          claimedAt: creds.claimedAt,
          upgradedAt: new Date().toISOString(),
        },
        0o600
      );
      logger.info('admin_credentials_upgraded_to_argon2id');
    } catch (err) {
      logger.warn('admin_credentials_argon2id_upgrade_failed', { error: String((err as Error)?.message || err) });
    }
  }
  return result.valid;
}

function matchesAccessCode(candidate: string, allowedCodes: string[]): boolean {
  const candidateBuf = Buffer.from(candidate, 'utf8');
  let matched = false;
  for (const allowed of allowedCodes) {
    const allowedBuf = Buffer.from(allowed, 'utf8');
    if (candidateBuf.length === allowedBuf.length && crypto.timingSafeEqual(candidateBuf, allowedBuf)) {
      matched = true;
    }
  }
  return matched;
}

function createAdminSessionResponse(res: Response, message: string) {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  const sessionData: ServerSession = {
    token,
    role: 'admin',
    displayName: 'EduNova Administrator',
    email: 'admin@edunova.edu',
    uid: 'edunova-admin-master',
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
  };
  activeSessions.set(token, sessionData);
  setSecureSessionCookie(res, token, Math.floor(SESSION_TTL_MS / 1000));

  return res.json({
    success: true,
    token,
    role: 'admin',
    userProfile: {
      id: sessionData.uid,
      email: sessionData.email,
      displayName: sessionData.displayName,
      role: 'admin',
      createdAt: new Date().toISOString(),
      onboarded: true,
    },
    message,
  });
}

function getFirebaseProjectId(): string {
  try {
    const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      return String(cfg.projectId || '').trim();
    }
  } catch {
    // ignore
  }
  return '';
}

async function authorizeOwnerOrAdmin(req: Request): Promise<{ ok: boolean; source?: 'admin_session' | 'owner_google'; email?: string }> {
  const { token } = extractSessionToken(req);
  if (token && activeSessions.has(token)) {
    const sess = activeSessions.get(token)!;
    if (sess.role === 'admin' && sess.expiresAt > Date.now()) {
      return { ok: true, source: 'admin_session', email: sess.email };
    }
  }
  const authHeader = req.headers.authorization;
  const rawBearer = typeof authHeader === 'string' && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const idToken = rawBearer || (typeof req.body?.idToken === 'string' ? req.body.idToken.trim() : '');
  if (idToken && idToken.includes('.')) {
    const verified = await verifyFirebaseOwnerIdToken(idToken, getFirebaseProjectId());
    if (verified.valid) {
      return { ok: true, source: 'owner_google', email: verified.email };
    }
  }
  return { ok: false };
}

// GET: Check whether Admin access code is configured (never triggers public setup wizard!)
app.get('/api/auth/admin-status', (_req: Request, res: Response) => {
  const status = getAdminAuthStatus();
  return res.json({
    configured: status.configured,
    needsSetup: false, // Never prompt public visitors to create an admin password
    source: status.source,
    minPasswordLength: ADMIN_MIN_PASSWORD_LEN,
  });
});

// POST: Owner-only Admin access code setup / rotation (strictly blocked for anonymous callers)
app.post('/api/auth/admin-setup', async (req: Request, res: Response) => {
  const authz = await authorizeOwnerOrAdmin(req);
  if (!authz.ok) {
    return res.status(403).json({
      success: false,
      error: 'Only the verified platform owner can configure or update the admin access code.',
    });
  }

  const clientIp = getClientIp(req);
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const password = typeof body.password === 'string' ? body.password.trim() : '';
  const confirmPassword = typeof body.confirmPassword === 'string' ? body.confirmPassword.trim() : '';

  if (password.length < ADMIN_MIN_PASSWORD_LEN) {
    return res.status(400).json({
      success: false,
      error: `Admin password must be at least ${ADMIN_MIN_PASSWORD_LEN} characters long.`,
    });
  }

  if (password !== confirmPassword) {
    return res.status(400).json({
      success: false,
      error: 'Passwords do not match. Please enter the same password twice.',
    });
  }

  try {
    const hash = await hashPasswordArgon2id(password);
    const record: StoredAdminCredentials = {
      hash,
      algorithm: 'argon2id',
      claimedAt: new Date().toISOString(),
    };
    writeJsonAtomic(ADMIN_CREDS_FILE, record, 0o600);
    logger.info('admin_access_code_updated_by_owner', { source: authz.source });
  } catch (err: any) {
    logger.error('admin_creds_persist_failed', { error: err?.message || String(err) });
    return res.status(500).json({
      success: false,
      error: 'Failed to save admin password securely on the server. Please try again.',
    });
  }

  clearRateLimit(clientIp);
  return createAdminSessionResponse(
    res,
    getEnvAdminCode()
      ? 'Saved backup code. Note: ADMIN_ACCESS_CODE environment variable currently takes priority.'
      : 'Admin access code saved securely.'
  );
});

// POST: Verified Owner Google Sign-In -> Admin Session (prevents lockouts after server restarts)
app.post('/api/auth/owner-admin-login', async (req: Request, res: Response) => {
  const authz = await authorizeOwnerOrAdmin(req);
  if (!authz.ok) {
    return res.status(403).json({
      success: false,
      error: 'This Google account is not authorized as a platform administrator.',
    });
  }
  return createAdminSessionResponse(res, 'Owner admin session verified.');
});

// POST: Verify Role Access Code (Teacher / Admin)
app.post('/api/auth/verify-role-code', async (req: Request, res: Response) => {
  const clientIp = getClientIp(req);
  const rateLimitStatus = checkRateLimit(clientIp);

  if (rateLimitStatus.locked) {
    return res.status(429).json({
      success: false,
      error: `Too many failed attempts. Temporary lockout active. Please try again in ${rateLimitStatus.remainingLockoutSeconds} seconds.`,
      locked: true,
      retryAfterSeconds: rateLimitStatus.remainingLockoutSeconds,
    });
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const role = typeof body.role === 'string' ? body.role.trim().toLowerCase() : '';
  const code = typeof body.code === 'string' || typeof body.code === 'number' ? String(body.code).trim() : '';

  if (!role || !code) {
    return res.status(400).json({ success: false, error: 'Role and access code are required.' });
  }

  const cleanCode = code;

  if (role === 'admin') {
    const envCode = getEnvAdminCode();
    let authorized = false;

    if (envCode) {
      authorized = matchesAccessCode(cleanCode, [envCode]);
    } else {
      const claimed = loadClaimedAdminCredentials();
      if (!claimed) {
        return res.status(503).json({
          success: false,
          needsSetup: false,
          error: 'Admin access code is not configured yet. Please sign in with the owner Google account to set it in Profile, or add ADMIN_ACCESS_CODE in server environment variables.',
        });
      }
      authorized = await verifyClaimedAdminSecret(cleanCode, claimed);
    }

    if (authorized) {
      clearRateLimit(clientIp);
      return createAdminSessionResponse(res, 'Admin access authorized successfully.');
    }

    const failure = recordFailedAttempt(clientIp);
    if (failure.locked) {
      return res.status(429).json({
        success: false,
        error: `Too many invalid attempts. Temporary lockout active for 5 minutes.`,
        locked: true,
        retryAfterSeconds: failure.remainingLockoutSeconds,
      });
    }

    return res.status(401).json({
      success: false,
      error: `Invalid admin access code. ${failure.remainingAttempts} attempt(s) remaining before lockout.`,
      remainingAttempts: failure.remainingAttempts,
    });
  }

  if (role === 'teacher') {
    return res.status(403).json({
      success: false,
      error: 'General faculty codes have been disabled. Please sign in using your unique admin-assigned faculty code.',
    });
  }

  return res.status(400).json({ success: false, error: 'Unrecognized role type specified.' });
});

// POST: Verify Session Token (Restores teacher/admin session via Bearer token or HttpOnly cookie)
app.post('/api/auth/verify-session', (req: Request, res: Response) => {
  const { token } = extractSessionToken(req);

  if (!token) {
    return res.status(401).json({ valid: false, error: 'Session token required.' });
  }

  const session = activeSessions.get(token);
  if (!session) {
    const studentSession = studentHandoffSessions.get(token);
    if (!studentSession) {
      return res.status(401).json({ valid: false, error: 'Invalid or expired session.' });
    }
    if (studentSession.expiresAt < Date.now()) {
      studentHandoffSessions.delete(token);
      return res.status(401).json({ valid: false, error: 'Session has expired. Please log in again.' });
    }
    return res.json({
      valid: true,
      role: 'student',
      assignments: [],
      activeAssignmentId: null,
      permissionStatus: 'active',
      permissionVersion: 1,
      userProfile: {
        id: studentSession.uid,
        email: studentSession.email,
        displayName: studentSession.displayName,
        photoURL: studentSession.photoURL || '',
        role: 'student',
        createdAt: new Date(studentSession.createdAt).toISOString(),
        onboarded: true,
      },
    });
  }

  if (session.expiresAt < Date.now()) {
    activeSessions.delete(token);
    return res.status(401).json({ valid: false, error: 'Session has expired. Please log in again.' });
  }

  const snapshot =
    session.role === 'teacher'
      ? teacherAssignmentService.getTeacherPermissionSnapshot(session.uid)
      : { permissionStatus: 'active' as const, assignments: [], permissionVersion: 1 };

  const assignedSubjects = Array.from(new Set(snapshot.assignments.map((a) => a.subjectName)));
  const activeAssignmentId =
    session.role === 'teacher'
      ? (session.activeAssignmentId && snapshot.assignments.some((a) => a.id === session.activeAssignmentId)
          ? session.activeAssignmentId
          : snapshot.assignments[0]?.id || null)
      : null;

  return res.json({
    valid: true,
    role: session.role,
    assignments: snapshot.assignments,
    activeAssignmentId,
    permissionStatus: snapshot.permissionStatus,
    permissionVersion: snapshot.permissionVersion,
    userProfile: {
      id: session.uid,
      email: session.email,
      displayName: session.displayName,
      role: session.role,
      ...(session.role === 'teacher'
        ? {
            subjects: assignedSubjects,
            assignedSubjects,
            activeAssignmentId,
            assignmentPermissionStatus: snapshot.permissionStatus,
          }
        : {}),
      createdAt: new Date(session.createdAt).toISOString(),
      onboarded: true,
    },
  });
});

// POST: Secure Logout Session (invalidates server session + clears HttpOnly cookie)
app.post('/api/auth/logout', (req: Request, res: Response) => {
  const { token } = extractSessionToken(req);

  if (token) {
    activeSessions.delete(token);
    studentHandoffSessions.delete(token);
  }
  clearSecureSessionCookie(res);

  return res.json({ success: true, message: 'Logged out successfully.' });
});

// Single-use App Handoff Codes (lets users who signed in on Chrome jump straight into Web2APK with the same account)
interface AppHandoffRecord {
  code: string;
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  role: 'student' | 'teacher' | 'admin';
  expiresAt: number;
}
const appHandoffCodes = new Map<string, AppHandoffRecord>();
const APP_HANDOFF_TTL_MS = 5 * 60 * 1000;

function pruneExpiredAppHandoffs() {
  const now = Date.now();
  for (const [k, v] of appHandoffCodes.entries()) {
    if (v.expiresAt <= now) appHandoffCodes.delete(k);
  }
}

app.post('/api/auth/app-handoff', async (req: Request, res: Response) => {
  pruneExpiredAppHandoffs();
  try {
    const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken.trim() : '';
    const { token } = extractSessionToken(req);

    let uid = '';
    let email = '';
    let displayName = 'Student';
    let photoURL: string | undefined;
    let role: 'student' | 'teacher' | 'admin' = 'student';

    if (idToken) {
      const verified = await verifyAnyFirebaseIdToken(idToken, getFirebaseProjectId());
      if (!verified.valid || !verified.uid || !verified.email) {
        return res.status(401).json({ error: 'Invalid or expired sign-in token.' });
      }
      uid = verified.uid;
      email = verified.email;
      displayName =
        (typeof req.body?.displayName === 'string' && req.body.displayName.trim().slice(0, 60)) ||
        verified.name ||
        email.split('@')[0];
      photoURL =
        (typeof req.body?.photoURL === 'string' && /^https?:\/\//i.test(req.body.photoURL)
          ? req.body.photoURL.slice(0, 400)
          : verified.picture) || undefined;
      role = 'student';
    } else if (token && activeSessions.has(token)) {
      const sess = activeSessions.get(token)!;
      if (sess.expiresAt <= Date.now()) {
        activeSessions.delete(token);
        return res.status(401).json({ error: 'Session expired.' });
      }
      uid = sess.uid;
      email = sess.email || `${sess.uid}@edunova.local`;
      displayName = sess.displayName || 'Member';
      role = sess.role;
    } else if (token && studentHandoffSessions.has(token)) {
      const sess = studentHandoffSessions.get(token)!;
      if (sess.expiresAt <= Date.now()) {
        studentHandoffSessions.delete(token);
        return res.status(401).json({ error: 'Session expired.' });
      }
      uid = sess.uid;
      email = sess.email;
      displayName = sess.displayName || 'Student';
      photoURL = sess.photoURL;
      role = 'student';
    } else {
      return res.status(401).json({ error: 'Please sign in first to generate an app sync code.' });
    }

    let code = '';
    for (let i = 0; i < 8; i++) {
      const candidate = String(crypto.randomInt(100000, 1000000));
      if (!appHandoffCodes.has(candidate)) {
        code = candidate;
        break;
      }
    }
    if (!code) code = String(crypto.randomInt(100000, 1000000));

    const expiresAt = Date.now() + APP_HANDOFF_TTL_MS;
    appHandoffCodes.set(code, { code, uid, email, displayName, photoURL, role, expiresAt });
    return res.json({ code, expiresAt, expiresInSeconds: Math.round(APP_HANDOFF_TTL_MS / 1000) });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Could not create app sync code.' });
  }
});

app.post('/api/auth/app-handoff/redeem', (req: Request, res: Response) => {
  pruneExpiredAppHandoffs();
  const code = String(req.body?.code || '').replace(/\D/g, '').slice(0, 6);
  if (code.length !== 6) {
    return res.status(400).json({ error: 'Enter a valid 6-digit app sync code.' });
  }
  const rec = appHandoffCodes.get(code);
  if (!rec || rec.expiresAt <= Date.now()) {
    appHandoffCodes.delete(code);
    return res.status(404).json({ error: 'Sync code expired or already used. Please sign in on browser again.' });
  }
  appHandoffCodes.delete(code); // single-use

  const newToken = crypto.randomBytes(24).toString('hex');
  const now = Date.now();
  if (rec.role === 'teacher' || rec.role === 'admin') {
    activeSessions.set(newToken, {
      token: newToken,
      uid: rec.uid,
      email: rec.email,
      role: rec.role,
      displayName: rec.displayName,
      createdAt: now,
      expiresAt: now + SESSION_TTL_MS,
    });
  } else {
    studentHandoffSessions.set(newToken, {
      token: newToken,
      uid: rec.uid,
      email: rec.email,
      photoURL: rec.photoURL,
      role: 'student',
      displayName: rec.displayName,
      createdAt: now,
      expiresAt: now + SESSION_TTL_MS,
    });
  }
  setSecureSessionCookie(res, newToken);

  return res.json({
    success: true,
    token: newToken,
    user: {
      uid: rec.uid,
      email: rec.email,
      displayName: rec.displayName,
      photoURL: rec.photoURL || '',
      role: rec.role,
    },
  });
});

// Persistent Media Upload Endpoint (Guarantees video/image persistence across refreshes)
app.post('/api/upload/media', async (req: Request, res: Response) => {
  try {
    const { fileBase64, dataUrl, fileName, mimeType, folder = 'videos' } = req.body || {};
    const rawPayload = typeof fileBase64 === 'string' && fileBase64 ? fileBase64 : (typeof dataUrl === 'string' ? dataUrl : '');

    if (!rawPayload) {
      return res.status(400).json({ error: 'No media data provided.' });
    }

    const safeFolderRaw = String(folder || 'videos').replace(/[^a-zA-Z0-9_-]/g, '');
    const allowedFolders = ['videos', 'materials', 'whiteboard_images', 'live_recordings', 'images', 'audio', 'community'];
    const safeFolder = allowedFolders.includes(safeFolderRaw) ? safeFolderRaw : 'materials';
    const targetFolder = path.resolve(UPLOADS_DIR, safeFolder);
    if (!targetFolder.startsWith(UPLOADS_DIR + path.sep)) {
      return res.status(400).json({ error: 'Invalid upload folder.' });
    }
    if (!fs.existsSync(targetFolder)) {
      fs.mkdirSync(targetFolder, { recursive: true });
    }

    // Detect MIME type from data URL header if caller didn't pass mimeType explicitly
    const headerMatch = rawPayload.match(/^data:([a-zA-Z0-9/+.-]+);base64,/);
    let resolvedMime = String(mimeType || headerMatch?.[1] || '').toLowerCase();
    const cleanBase64 = rawPayload.replace(/^data:[a-zA-Z0-9/+.-]+;base64,/, '');
    let buffer = Buffer.from(cleanBase64, 'base64');
    if (buffer.length === 0) {
      return res.status(400).json({ error: 'Empty media payload.' });
    }

    const originalBytes = buffer.length;
    let convertedToWebp = false;

    const extFromMime: Record<string, string> = {
      'image/png': '.png',
      'image/jpeg': '.jpg',
      'image/jpg': '.jpg',
      'image/webp': '.webp',
      'image/gif': '.gif',
      'video/webm': '.webm',
      'video/mp4': '.mp4',
      'audio/webm': '.webm',
      'audio/mp4': '.m4a',
      'application/pdf': '.pdf',
      'text/plain': '.txt',
      'text/csv': '.csv',
      'application/msword': '.doc',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
      'application/vnd.ms-powerpoint': '.ppt',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx',
    };
    const rawExt = path.extname(String(fileName || '')).toLowerCase();
    const allowedExts = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.webm', '.mp4', '.m4a', '.pdf', '.txt', '.csv', '.doc', '.docx', '.ppt', '.pptx'];
    let ext = allowedExts.includes(rawExt) ? rawExt : (extFromMime[resolvedMime] || '.png');

    // Automatically convert raster photos (JPEG/PNG) to smaller WebP format using sharp
    const shouldConvertWebP =
      req.body?.convertWebP !== false &&
      (resolvedMime === 'image/jpeg' || resolvedMime === 'image/jpg' || resolvedMime === 'image/png' || ext === '.jpg' || ext === '.jpeg' || ext === '.png');
    if (shouldConvertWebP) {
      try {
        const webpBuf = await sharp(buffer)
          .rotate()
          .webp({ quality: 82, effort: 4 })
          .toBuffer();
        if (webpBuf.length > 0 && webpBuf.length <= buffer.length * 1.05) {
          buffer = Buffer.from(webpBuf);
          resolvedMime = 'image/webp';
          ext = '.webp';
          convertedToWebp = true;
        }
      } catch (imgErr) {
        logger.debug('webp_conversion_skipped', { reason: String((imgErr as Error)?.message || imgErr) });
      }
    }

    const safeName = `${Date.now()}_${crypto.randomBytes(6).toString('hex')}${ext}`;
    const filePath = path.resolve(targetFolder, safeName);
    if (!filePath.startsWith(targetFolder + path.sep)) {
      return res.status(400).json({ error: 'Invalid target file path.' });
    }

    // Upload to Supabase Storage first if configured (protected by circuit breaker + timeout)
    const supabaseUrl = await circuitBreakers.supabase
      .execute(
        () =>
          withTimeout(
            () =>
              uploadBufferToSupabaseStorage({
                bucket: safeFolder,
                objectPath: safeName,
                buffer,
                contentType: resolvedMime || 'application/octet-stream',
              }),
            15000,
            'supabase_upload'
          ),
        () => null
      )
      .catch(() => null);

    if (supabaseUrl) {
      return res.json({
        url: supabaseUrl,
        size: buffer.length,
        originalSize: originalBytes,
        convertedToWebp,
        mimeType: resolvedMime || undefined,
        fileName: safeName,
        provider: 'supabase',
      });
    }

    fs.writeFileSync(filePath, buffer);
    const publicUrl = `/uploads/${safeFolder}/${safeName}`;
    return res.json({
      url: publicUrl,
      size: buffer.length,
      originalSize: originalBytes,
      convertedToWebp,
      mimeType: resolvedMime || undefined,
      fileName: safeName,
      provider: 'local',
    });
  } catch (error: any) {
    logger.error('media_upload_error', { error: error?.message || String(error) });
    return res.status(500).json({ error: error?.message || 'Failed to persist media file.' });
  }
});

// Read-only Supabase health & configuration endpoint (never exposes secrets)
app.get('/api/supabase/health', async (_req: Request, res: Response) => {
  const health = await circuitBreakers.supabase.execute(
    () => withTimeout(() => getSupabaseHealth(), 5000, 'supabase_health'),
    () => ({
      ok: false,
      url: '',
      authReachable: false,
      jwksReachable: false,
      storageServerUploadsEnabled: false,
    })
  );
  return res.json(health);
});

// ================= Study Library Persistent Store (Folders, Materials/PDFs, Quizzes) =================
interface DeletedLibraryRecord {
  id: string;
  fullyDeletedAt: string;
  fileUrl?: string;
}

interface LibraryStore {
  subjectFolders: any[];
  chapterFolders: any[];
  materials: any[];
  quizzes: any[];
  deletedIds: string[];
  deletedRecords: DeletedLibraryRecord[];
}

const LIBRARY_STORE_FILE = path.join(DATA_DIR, 'library_store.json');
const MAX_DELETED_IDS = 500;
const AUTO_PURGE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const libraryStore: LibraryStore = {
  subjectFolders: [],
  chapterFolders: [],
  materials: [],
  quizzes: [],
  deletedIds: [],
  deletedRecords: [],
};

function loadPersistedLibrary() {
  try {
    const parsed = readJsonWithRollback<Partial<LibraryStore>>(LIBRARY_STORE_FILE, {});
    if (parsed && typeof parsed === 'object') {
      libraryStore.subjectFolders = Array.isArray(parsed.subjectFolders) ? parsed.subjectFolders : [];
      libraryStore.chapterFolders = Array.isArray(parsed.chapterFolders) ? parsed.chapterFolders : [];
      libraryStore.materials = Array.isArray(parsed.materials) ? parsed.materials : [];
      libraryStore.quizzes = Array.isArray(parsed.quizzes) ? parsed.quizzes : [];
      libraryStore.deletedIds = Array.isArray(parsed.deletedIds)
        ? parsed.deletedIds.map(String).slice(-MAX_DELETED_IDS)
        : [];
      libraryStore.deletedRecords = Array.isArray(parsed.deletedRecords)
        ? parsed.deletedRecords.filter((r: any) => r && typeof r.id === 'string' && typeof r.fullyDeletedAt === 'string').slice(-MAX_DELETED_IDS)
        : [];
    }
  } catch (err) {
    logger.warn('library_store_load_failed', { error: String((err as Error)?.message || err) });
  }
}

function savePersistedLibrary() {
  try {
    writeJsonAtomic(LIBRARY_STORE_FILE, libraryStore);
  } catch (err) {
    logger.warn('library_store_persist_failed', { error: String((err as Error)?.message || err) });
  }
}

function isSafeLibraryId(raw: unknown): raw is string {
  return typeof raw === 'string' && /^[a-zA-Z0-9_\-:.]{1,120}$/.test(raw);
}

function stripUndefinedFields<T extends Record<string, any>>(obj: T): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

function markLibraryDeleted(id: string, fileUrl?: string) {
  const nowIso = new Date().toISOString();
  if (!libraryStore.deletedIds.includes(id)) {
    libraryStore.deletedIds.push(id);
    if (libraryStore.deletedIds.length > MAX_DELETED_IDS) {
      libraryStore.deletedIds = libraryStore.deletedIds.slice(-MAX_DELETED_IDS);
    }
  }
  const existingIdx = libraryStore.deletedRecords.findIndex((r) => r.id === id);
  const record: DeletedLibraryRecord = {
    id,
    fullyDeletedAt: nowIso,
    ...(typeof fileUrl === 'string' && fileUrl.startsWith('/uploads/') ? { fileUrl } : {}),
  };
  if (existingIdx >= 0) {
    libraryStore.deletedRecords[existingIdx] = { ...libraryStore.deletedRecords[existingIdx], ...record };
  } else {
    libraryStore.deletedRecords.push(record);
    if (libraryStore.deletedRecords.length > MAX_DELETED_IDS) {
      libraryStore.deletedRecords = libraryStore.deletedRecords.slice(-MAX_DELETED_IDS);
    }
  }
}

function unmarkLibraryDeleted(id: string) {
  const idx = libraryStore.deletedIds.indexOf(id);
  if (idx >= 0) libraryStore.deletedIds.splice(idx, 1);
  libraryStore.deletedRecords = libraryStore.deletedRecords.filter((r) => r.id !== id);
}

function removeUploadedFileSafely(publicUrl?: string) {
  if (!publicUrl || typeof publicUrl !== 'string' || !publicUrl.startsWith('/uploads/')) return;
  try {
    const relPath = publicUrl.slice('/uploads/'.length).replace(/^\/+/, '');
    const resolved = path.resolve(UPLOADS_DIR, relPath);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep)) return;
    if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
      fs.unlinkSync(resolved);
    }
  } catch (err) {
    logger.warn('upload_purge_failed', { error: String((err as Error)?.message || err) });
  }
}

function runDeletedDataPurge() {
  try {
    const cutoff = Date.now() - AUTO_PURGE_MAX_AGE_MS;
    const expiredRecords = libraryStore.deletedRecords.filter((r) => {
      const ts = Date.parse(r.fullyDeletedAt);
      return Number.isNaN(ts) || ts <= cutoff;
    });

    if (expiredRecords.length > 0) {
      const expiredIds = new Set(expiredRecords.map((r) => r.id));
      for (const rec of expiredRecords) {
        if (rec.fileUrl) removeUploadedFileSafely(rec.fileUrl);
      }
      libraryStore.deletedRecords = libraryStore.deletedRecords.filter((r) => !expiredIds.has(r.id));
      libraryStore.deletedIds = libraryStore.deletedIds.filter((id) => !expiredIds.has(id));
      savePersistedLibrary();
    }

    const doubtPurge = teacherAssignmentService.purgeFullyDeletedDoubts(AUTO_PURGE_MAX_AGE_MS);
    if (expiredRecords.length > 0 || doubtPurge.purgedDoubts > 0) {
      logger.info('auto_purge_completed', {
        purgedLibraryRecords: expiredRecords.length,
        purgedDoubts: doubtPurge.purgedDoubts,
        purgedSolutions: doubtPurge.purgedSolutions,
      });
    }
  } catch (err) {
    logger.warn('auto_purge_error', { error: String((err as Error)?.message || err) });
  }
}

function upsertLibraryItem(list: any[], item: Record<string, any>) {
  const idx = list.findIndex((x) => x.id === item.id);
  if (idx >= 0) {
    list[idx] = { ...list[idx], ...item };
    return list[idx];
  }
  list.unshift(item);
  return item;
}

function requireLibraryEditor(req: Request, res: Response) {
  const actor = resolveRequesterRole(req);
  if (actor.role !== 'teacher' && actor.role !== 'admin') {
    res.status(403).json({ error: 'Only teachers or admins can modify the Study Library.' });
    return null;
  }
  return actor;
}

loadPersistedLibrary();
// Run permanent cleanup for 24h+ fully deleted records on startup and every hour
runDeletedDataPurge();
setInterval(runDeletedDataPurge, 60 * 60 * 1000).unref?.();

app.get('/api/library/sync', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  return res.json({
    ok: true,
    subjectFolders: libraryStore.subjectFolders,
    chapterFolders: libraryStore.chapterFolders,
    materials: libraryStore.materials,
    quizzes: libraryStore.quizzes,
    deletedIds: libraryStore.deletedIds,
  });
});

app.post('/api/library/materials', (req: Request, res: Response) => {
  if (!requireLibraryEditor(req, res)) return;
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const id = isSafeLibraryId(body.id) ? body.id : `mat-${Date.now()}`;
  const item = stripUndefinedFields({
    ...body,
    id,
    createdAt: typeof body.createdAt === 'string' ? body.createdAt : new Date().toISOString(),
  });
  if (!item.title || typeof item.title !== 'string') {
    return res.status(400).json({ error: 'Material title is required.' });
  }
  unmarkLibraryDeleted(id);
  const saved = upsertLibraryItem(libraryStore.materials, item);
  savePersistedLibrary();
  return res.json({ ok: true, material: saved });
});

app.patch('/api/library/materials/:id', (req: Request, res: Response) => {
  if (!requireLibraryEditor(req, res)) return;
  const { id } = req.params;
  if (!isSafeLibraryId(id)) return res.status(400).json({ error: 'Invalid material ID.' });
  const updates = stripUndefinedFields(req.body && typeof req.body === 'object' ? req.body : {});
  delete updates.id;
  const idx = libraryStore.materials.findIndex((m) => m.id === id);
  if (idx >= 0) {
    libraryStore.materials[idx] = { ...libraryStore.materials[idx], ...updates, updatedAt: new Date().toISOString() };
  } else {
    libraryStore.materials.unshift({ id, ...updates, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
  }
  unmarkLibraryDeleted(id);
  savePersistedLibrary();
  return res.json({ ok: true, material: libraryStore.materials.find((m) => m.id === id) });
});

app.delete('/api/library/materials/:id', (req: Request, res: Response) => {
  if (!requireLibraryEditor(req, res)) return;
  const { id } = req.params;
  if (!isSafeLibraryId(id)) return res.status(400).json({ error: 'Invalid material ID.' });
  const existing = libraryStore.materials.find((m) => m.id === id);
  libraryStore.materials = libraryStore.materials.filter((m) => m.id !== id);
  markLibraryDeleted(id, typeof existing?.fileUrl === 'string' ? existing.fileUrl : undefined);
  savePersistedLibrary();
  return res.json({ ok: true, id });
});

app.post('/api/library/folders/subject', (req: Request, res: Response) => {
  if (!requireLibraryEditor(req, res)) return;
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const id = isSafeLibraryId(body.id) ? body.id : `subj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const nowIso = new Date().toISOString();
  const folder = stripUndefinedFields({
    ...body,
    id,
    createdAt: typeof body.createdAt === 'string' ? body.createdAt : nowIso,
    updatedAt: nowIso,
  });
  if (!folder.name || typeof folder.name !== 'string') {
    return res.status(400).json({ error: 'Subject folder name is required.' });
  }
  unmarkLibraryDeleted(id);
  const saved = upsertLibraryItem(libraryStore.subjectFolders, folder);
  savePersistedLibrary();
  return res.json({ ok: true, folder: saved });
});

app.patch('/api/library/folders/subject/:id', (req: Request, res: Response) => {
  if (!requireLibraryEditor(req, res)) return;
  const { id } = req.params;
  if (!isSafeLibraryId(id)) return res.status(400).json({ error: 'Invalid folder ID.' });
  const updates = stripUndefinedFields(req.body && typeof req.body === 'object' ? req.body : {});
  delete updates.id;
  const idx = libraryStore.subjectFolders.findIndex((f) => f.id === id);
  if (idx >= 0) {
    libraryStore.subjectFolders[idx] = { ...libraryStore.subjectFolders[idx], ...updates, updatedAt: new Date().toISOString() };
  } else {
    libraryStore.subjectFolders.unshift({ id, ...updates, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
  }
  unmarkLibraryDeleted(id);
  savePersistedLibrary();
  return res.json({ ok: true, folder: libraryStore.subjectFolders.find((f) => f.id === id) });
});

app.delete('/api/library/folders/subject/:id', (req: Request, res: Response) => {
  if (!requireLibraryEditor(req, res)) return;
  const { id } = req.params;
  if (!isSafeLibraryId(id)) return res.status(400).json({ error: 'Invalid folder ID.' });
  const childChapterIds = libraryStore.chapterFolders
    .filter((c) => c.subjectFolderId === id)
    .map((c) => String(c.id));
  libraryStore.subjectFolders = libraryStore.subjectFolders.filter((f) => f.id !== id);
  libraryStore.chapterFolders = libraryStore.chapterFolders.filter((c) => c.subjectFolderId !== id);
  markLibraryDeleted(id);
  childChapterIds.forEach((cid) => markLibraryDeleted(cid));
  savePersistedLibrary();
  return res.json({ ok: true, id, deletedChapterIds: childChapterIds });
});

app.post('/api/library/folders/chapter', (req: Request, res: Response) => {
  if (!requireLibraryEditor(req, res)) return;
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const id = isSafeLibraryId(body.id) ? body.id : `chap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const nowIso = new Date().toISOString();
  const folder = stripUndefinedFields({
    ...body,
    id,
    createdAt: typeof body.createdAt === 'string' ? body.createdAt : nowIso,
    updatedAt: nowIso,
  });
  if (!folder.name || typeof folder.name !== 'string') {
    return res.status(400).json({ error: 'Chapter folder name is required.' });
  }
  unmarkLibraryDeleted(id);
  const saved = upsertLibraryItem(libraryStore.chapterFolders, folder);
  savePersistedLibrary();
  return res.json({ ok: true, folder: saved });
});

app.patch('/api/library/folders/chapter/:id', (req: Request, res: Response) => {
  if (!requireLibraryEditor(req, res)) return;
  const { id } = req.params;
  if (!isSafeLibraryId(id)) return res.status(400).json({ error: 'Invalid chapter folder ID.' });
  const updates = stripUndefinedFields(req.body && typeof req.body === 'object' ? req.body : {});
  delete updates.id;
  const idx = libraryStore.chapterFolders.findIndex((c) => c.id === id);
  if (idx >= 0) {
    libraryStore.chapterFolders[idx] = { ...libraryStore.chapterFolders[idx], ...updates, updatedAt: new Date().toISOString() };
  } else {
    libraryStore.chapterFolders.unshift({ id, ...updates, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
  }
  unmarkLibraryDeleted(id);
  savePersistedLibrary();
  return res.json({ ok: true, folder: libraryStore.chapterFolders.find((c) => c.id === id) });
});

app.delete('/api/library/folders/chapter/:id', (req: Request, res: Response) => {
  if (!requireLibraryEditor(req, res)) return;
  const { id } = req.params;
  if (!isSafeLibraryId(id)) return res.status(400).json({ error: 'Invalid chapter folder ID.' });
  libraryStore.chapterFolders = libraryStore.chapterFolders.filter((c) => c.id !== id);
  markLibraryDeleted(id);
  savePersistedLibrary();
  return res.json({ ok: true, id });
});

app.post('/api/library/quizzes', (req: Request, res: Response) => {
  if (!requireLibraryEditor(req, res)) return;
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const id = isSafeLibraryId(body.id) ? body.id : `quiz-${Date.now()}`;
  const quiz = stripUndefinedFields({
    ...body,
    id,
    createdAt: typeof body.createdAt === 'string' ? body.createdAt : new Date().toISOString(),
  });
  if (!quiz.title || typeof quiz.title !== 'string') {
    return res.status(400).json({ error: 'Quiz title is required.' });
  }
  unmarkLibraryDeleted(id);
  const saved = upsertLibraryItem(libraryStore.quizzes, quiz);
  savePersistedLibrary();
  return res.json({ ok: true, quiz: saved });
});

app.delete('/api/library/quizzes/:id', (req: Request, res: Response) => {
  if (!requireLibraryEditor(req, res)) return;
  const { id } = req.params;
  if (!isSafeLibraryId(id)) return res.status(400).json({ error: 'Invalid quiz ID.' });
  libraryStore.quizzes = libraryStore.quizzes.filter((q) => q.id !== id);
  markLibraryDeleted(id);
  savePersistedLibrary();
  return res.json({ ok: true, id });
});

// Binary Media Upload Endpoint (Stores recordings directly as binary files — never Base64)
app.post(
  '/api/upload/media-binary',
  express.raw({ type: () => true, limit: '250mb' }),
  (req: Request, res: Response) => {
    try {
      let buffer = req.body as Buffer;
      if (!buffer || !Buffer.isBuffer(buffer)) {
        if (typeof buffer === 'string' && (buffer as string).length > 0) {
          buffer = Buffer.from(buffer, 'binary');
        } else {
          return res.status(400).json({ error: 'No binary media data provided.' });
        }
      }
      if (buffer.length === 0) {
        return res.status(400).json({ error: 'Recording payload was empty (0 bytes).' });
      }

      const rawFolder = String(req.query.folder || 'live_recordings').replace(/[^a-zA-Z0-9_-]/g, '');
      const allowedFolders = ['live_recordings', 'videos', 'audio', 'materials'];
      const folder = allowedFolders.includes(rawFolder) ? rawFolder : 'live_recordings';
      if (folder === 'live_recordings') {
        const actor = resolveRelayActor(req);
        if (actor.role !== 'teacher' && actor.role !== 'admin') {
          return res.status(403).json({ error: 'Only teachers or admins can upload class recordings.' });
        }
      }
      if (folder === 'materials') {
        const actor = resolveRequesterRole(req);
        if (actor.role !== 'teacher' && actor.role !== 'admin') {
          return res.status(403).json({ error: 'Only teachers or admins can upload study materials.' });
        }
      }
      const targetFolder = path.resolve(UPLOADS_DIR, folder);
      if (!targetFolder.startsWith(UPLOADS_DIR + path.sep)) {
        return res.status(400).json({ error: 'Invalid upload folder.' });
      }
      if (!fs.existsSync(targetFolder)) {
        fs.mkdirSync(targetFolder, { recursive: true });
      }

      const rawMime = String(req.headers['content-type'] || 'video/webm').split(';')[0].trim().toLowerCase();
      const mimeType = rawMime || 'video/webm';
      const rawFileName = String(req.query.fileName || '').toLowerCase();
      const isPdfRequest = mimeType === 'application/pdf' || (folder === 'materials' && rawFileName.endsWith('.pdf'));

      if (isPdfRequest) {
        const MAX_PDF_BYTES = 100 * 1024 * 1024;
        if (buffer.length > MAX_PDF_BYTES) {
          return res.status(413).json({ error: 'PDF file must be 100 MB or smaller.' });
        }
        // Verify PDF magic header (%PDF-) to prevent disguised non-PDF uploads
        if (buffer.length < 5 || buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
          return res.status(400).json({ error: 'Invalid PDF file. Please upload a valid .pdf document.' });
        }
      }

      const extMap: Record<string, string> = {
        'application/pdf': '.pdf',
        'video/webm': '.webm',
        'video/mp4': '.mp4',
        'video/x-matroska': '.mkv',
        'video/quicktime': '.mov',
        'video/ogg': '.ogv',
        'audio/webm': '.webm',
        'audio/mp4': '.m4a',
        'application/octet-stream': isPdfRequest ? '.pdf' : '.webm',
      };
      const ext = isPdfRequest ? '.pdf' : (extMap[mimeType] || (mimeType.includes('mp4') ? '.mp4' : '.webm'));
      const safeName = `${Date.now()}_${crypto.randomBytes(6).toString('hex')}${ext}`;
      const filePath = path.resolve(targetFolder, safeName);
      if (!filePath.startsWith(targetFolder + path.sep)) {
        return res.status(400).json({ error: 'Invalid target file path.' });
      }

      fs.writeFileSync(filePath, buffer);
      const publicUrl = `/uploads/${folder}/${safeName}`;

      return res.json({
        success: true,
        url: publicUrl,
        size: buffer.length,
        mimeType,
        fileName: safeName,
      });
    } catch (error: any) {
      console.error('Binary media upload error:', error);
      return res.status(500).json({ error: error?.message || 'Failed to save recording.' });
    }
  }
);

// -------------------------------------------------------------
// LIVE CLASSROOM OS - WebRTC & Media Infrastructure Endpoints
// -------------------------------------------------------------

type LiveSignalType =
  | 'offer'
  | 'answer'
  | 'candidate'
  | 'peer_joined'
  | 'peer_left'
  | 'stream_state'
  | 'reaction'
  | 'mute_request'
  | 'unmute_request'
  | 'camera_control'
  | 'stage_invite'
  | 'mute_all'
  | 'remove_participant'
  | 'hand_raise'
  | 'hand_response'
  | 'question_presented'
  | 'question_updated'
  | 'reactions_cleared'
  | 'chat_message'
  | 'class_state_changed';

interface SignalMessage {
  id: string;
  roomId: string;
  fromUserId: string;
  fromUserName: string;
  targetUserId?: string;
  type: LiveSignalType;
  payload: any;
  timestamp: number;
}

const roomSignals = new Map<string, SignalMessage[]>();
const roomPeers = new Map<
  string,
  Map<string, { userId: string; userName: string; role: string; lastSeen: number; isMuted?: boolean; hasVideo?: boolean; isScreenSharing?: boolean }>
>();
const reactionRateLimits = new Map<string, number>();

// Periodically clean stale WebRTC signals and peers
setInterval(() => {
  const now = Date.now();
  for (const [roomId, signals] of roomSignals.entries()) {
    const valid = signals.filter((s) => now - s.timestamp < 45000);
    if (valid.length === 0) {
      roomSignals.delete(roomId);
    } else {
      roomSignals.set(roomId, valid);
    }
  }

  for (const [roomId, peers] of roomPeers.entries()) {
    for (const [userId, peer] of peers.entries()) {
      if (now - peer.lastSeen > 45000) {
        peers.delete(userId);
      }
    }
    if (peers.size === 0) {
      roomPeers.delete(roomId);
    }
  }
}, 30000);

// Ephemeral fallback secret for non-LiveKit signaling mode (never hardcoded)
const FALLBACK_TOKEN_SECRET = crypto.randomBytes(32).toString('hex');

function getLiveKitConfig() {
  const rawUrl = String(process.env.LIVEKIT_URL || '').trim();
  const apiKey = String(process.env.LIVEKIT_API_KEY || '').trim();
  const apiSecret = String(process.env.LIVEKIT_API_SECRET || '').trim();
  if (!rawUrl || !apiKey || !apiSecret) {
    return null;
  }
  const normalizedWsUrl = rawUrl
    .replace(/^http:\/\//i, 'ws://')
    .replace(/^https:\/\//i, 'wss://')
    .replace(/\/+$/, '');
  const normalizedHttpUrl = rawUrl
    .replace(/^ws:\/\//i, 'http://')
    .replace(/^wss:\/\//i, 'https://')
    .replace(/\/+$/, '');
  return {
    wsUrl: normalizedWsUrl,
    httpUrl: normalizedHttpUrl,
    apiKey,
    apiSecret,
  };
}

function getLiveKitRoomService(): RoomServiceClient | null {
  const cfg = getLiveKitConfig();
  if (!cfg) return null;
  return new RoomServiceClient(cfg.httpUrl, cfg.apiKey, cfg.apiSecret);
}

// 1. Room Access Token Generator (Real signed LiveKit JWT with built-in TURN support)
app.post('/api/live/token', async (req: Request, res: Response) => {
  try {
    const { roomId, userId, userName, role } = req.body || {};
    const safeRoomId = String(roomId || '').trim().replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 128);
    const safeUserId = String(userId || '').trim().replace(/[^a-zA-Z0-9._:@-]/g, '_').slice(0, 128);
    if (!safeRoomId || !safeUserId) {
      return res.status(400).json({ error: 'Room ID and User ID are required.' });
    }

    const reqRole = String(role || '').toLowerCase();
    const isTeacher = reqRole === 'teacher' || reqRole === 'admin';
    const safeName = String(userName || (isTeacher ? 'Instructor' : 'Student')).trim().slice(0, 80);
    const lkCfg = getLiveKitConfig();

    if (lkCfg) {
      const accessToken = new AccessToken(lkCfg.apiKey, lkCfg.apiSecret, {
        identity: safeUserId,
        name: safeName,
        ttl: '6h',
        metadata: JSON.stringify({ role: isTeacher ? 'teacher' : 'student' }),
      });
      accessToken.addGrant({
        room: safeRoomId,
        roomJoin: true,
        canPublish: true,
        canSubscribe: true,
        canPublishData: true,
        roomAdmin: isTeacher,
        roomRecord: isTeacher,
      });
      const jwt = await accessToken.toJwt();

      return res.json({
        success: true,
        token: jwt,
        roomId: safeRoomId,
        userId: safeUserId,
        userName: safeName,
        role: isTeacher ? 'teacher' : 'student',
        provider: 'livekit',
        builtInTurn: true,
        livekitUrl: lkCfg.wsUrl,
        permissions: {
          canPublishVideo: true,
          canPublishAudio: true,
          canShareScreen: isTeacher,
          canModerate: isTeacher,
          canRecord: isTeacher,
        },
        expiresAt: Date.now() + 6 * 60 * 60 * 1000,
      });
    }

    // Graceful fallback when LiveKit env vars aren't configured in this runtime
    const fallbackToken = crypto
      .createHmac('sha256', FALLBACK_TOKEN_SECRET)
      .update(`${safeRoomId}:${safeUserId}:${Date.now()}`)
      .digest('hex');

    return res.json({
      success: true,
      token: fallbackToken,
      roomId: safeRoomId,
      userId: safeUserId,
      userName: safeName,
      role: isTeacher ? 'teacher' : 'student',
      provider: 'webrtc_engine',
      builtInTurn: false,
      livekitUrl: null,
      permissions: {
        canPublishVideo: true,
        canPublishAudio: true,
        canShareScreen: isTeacher,
        canModerate: isTeacher,
        canRecord: isTeacher,
      },
      expiresAt: Date.now() + 6 * 60 * 60 * 1000,
    });
  } catch (err: any) {
    console.error('Failed to mint LiveKit/live room token:', err?.message || err);
    return res.status(500).json({ error: 'Unable to generate live classroom access token.' });
  }
});

// 1b. Server-side LiveKit Room Moderation (Teacher/Admin only: mute, mute_all, remove)
app.post('/api/live/rooms/:roomId/moderate', async (req: Request, res: Response) => {
  try {
    const safeRoomId = String(req.params.roomId || '').trim().replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 128);
    const { action, targetUserId, actorId, role } = req.body || {};
    const actor = resolveRequesterRole(req);
    const reqRole = actor.role !== 'student' ? actor.role : String(role || '').toLowerCase();
    if (reqRole !== 'teacher' && reqRole !== 'admin') {
      return res.status(403).json({ error: 'Only instructors can moderate classroom participants.' });
    }
    if (!safeRoomId || !['mute', 'mute_all', 'remove'].includes(String(action))) {
      return res.status(400).json({ error: 'Invalid moderation action or room ID.' });
    }

    const roomSvc = getLiveKitRoomService();
    if (!roomSvc) {
      return res.json({ ok: true, appliedVia: 'signaling_only' });
    }

    if (action === 'remove') {
      const target = String(targetUserId || '').trim();
      if (!target) return res.status(400).json({ error: 'Target participant ID is required.' });
      await roomSvc.removeParticipant(safeRoomId, target);
      return res.json({ ok: true, appliedVia: 'livekit_sfu' });
    }

    if (action === 'mute') {
      const target = String(targetUserId || '').trim();
      if (!target) return res.status(400).json({ error: 'Target participant ID is required.' });
      const participant = await roomSvc.getParticipant(safeRoomId, target);
      const audioTracks = (participant?.tracks || []).filter((t) => String(t.type).toUpperCase().includes('AUDIO') || t.source === 2);
      await Promise.all(
        audioTracks.map((t) =>
          t.sid ? roomSvc.mutePublishedTrack(safeRoomId, target, t.sid, true).catch(() => {}) : Promise.resolve()
        )
      );
      return res.json({ ok: true, appliedVia: 'livekit_sfu', mutedTracks: audioTracks.length });
    }

    if (action === 'mute_all') {
      const participants = await roomSvc.listParticipants(safeRoomId);
      let mutedCount = 0;
      await Promise.all(
        participants.map(async (p) => {
          if (actorId && p.identity === String(actorId)) return;
          let metaRole = '';
          try {
            metaRole = JSON.parse(p.metadata || '{}').role || '';
          } catch {
            metaRole = '';
          }
          if (metaRole === 'teacher' || metaRole === 'admin') return;
          const audioTracks = (p.tracks || []).filter((t) => String(t.type).toUpperCase().includes('AUDIO') || t.source === 2);
          for (const t of audioTracks) {
            if (t.sid) {
              await roomSvc.mutePublishedTrack(safeRoomId, p.identity, t.sid, true).catch(() => {});
              mutedCount += 1;
            }
          }
        })
      );
      return res.json({ ok: true, appliedVia: 'livekit_sfu', mutedTracks: mutedCount });
    }

    return res.status(400).json({ error: 'Unsupported moderation action.' });
  } catch (err: any) {
    console.warn('LiveKit moderation fallback:', err?.message || err);
    return res.json({ ok: true, appliedVia: 'signaling_only' });
  }
});

// 2. WebRTC Signaling: Send Offer/Answer/Candidate/Events
app.post('/api/live/signal/send', (req: Request, res: Response) => {
  const { roomId, fromUserId, fromUserName, targetUserId, type, payload, role } = req.body;
  if (!roomId || !fromUserId || !type) {
    return res.status(400).json({ error: 'Missing signaling attributes.' });
  }

  const allowedTypes: LiveSignalType[] = [
    'offer',
    'answer',
    'candidate',
    'peer_joined',
    'peer_left',
    'stream_state',
    'reaction',
    'mute_request',
    'mute_all',
    'remove_participant',
    'hand_raise',
    'hand_response',
    'question_presented',
    'question_updated',
    'reactions_cleared',
    'chat_message',
    'class_state_changed',
  ];
  if (!allowedTypes.includes(type)) {
    return res.status(400).json({ error: 'Unsupported signal type.' });
  }

  // Server-side rate limiting for reactions (prevents spam)
  if (type === 'reaction') {
    const key = `${roomId}:${fromUserId}`;
    const last = reactionRateLimits.get(key) || 0;
    const now = Date.now();
    if (now - last < 1200) {
      return res.status(429).json({ error: 'Please wait a moment before sending another reaction.' });
    }
    reactionRateLimits.set(key, now);
  }

  // Enforce teacher-only moderation signals when role is explicitly checked
  const teacherOnlySignals: LiveSignalType[] = [
    'mute_request',
    'mute_all',
    'remove_participant',
    'hand_response',
    'question_presented',
    'question_updated',
    'reactions_cleared',
    'class_state_changed',
    'camera_control',
    'unmute_request',
    'stage_invite',
  ];
  if (teacherOnlySignals.includes(type) && role !== 'teacher' && role !== 'admin') {
    return res.status(403).json({ error: 'Only instructors can perform moderation actions.' });
  }

  const signal: SignalMessage = {
    id: `sig_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    roomId: String(roomId),
    fromUserId: String(fromUserId),
    fromUserName: String(fromUserName || 'Participant').slice(0, 80),
    targetUserId: targetUserId ? String(targetUserId) : undefined,
    type,
    payload: payload ?? {},
    timestamp: Date.now(),
  };

  const queue = roomSignals.get(signal.roomId) || [];
  queue.push(signal);
  // Keep queue bounded per room
  if (queue.length > 400) {
    queue.splice(0, queue.length - 400);
  }
  roomSignals.set(signal.roomId, queue);

  // Update peer presence in room
  let peers = roomPeers.get(signal.roomId);
  if (!peers) {
    peers = new Map();
    roomPeers.set(signal.roomId, peers);
  }
  if (type === 'peer_left') {
    peers.delete(signal.fromUserId);
  } else {
    const prev = peers.get(signal.fromUserId);
    peers.set(signal.fromUserId, {
      userId: signal.fromUserId,
      userName: signal.fromUserName,
      role: role || prev?.role || 'student',
      lastSeen: Date.now(),
      isMuted: type === 'stream_state' && typeof payload?.isMuted === 'boolean' ? payload.isMuted : prev?.isMuted,
      hasVideo: type === 'stream_state' && typeof payload?.hasVideo === 'boolean' ? payload.hasVideo : prev?.hasVideo,
      isScreenSharing:
        type === 'stream_state' && typeof payload?.isScreenSharing === 'boolean'
          ? payload.isScreenSharing
          : prev?.isScreenSharing,
    });
  }

  return res.json({ success: true, signalId: signal.id, timestamp: signal.timestamp });
});

// 3. WebRTC Signaling: Poll signals for user
app.get('/api/live/signal/poll', (req: Request, res: Response) => {
  const roomId = String(req.query.roomId || '');
  const userId = String(req.query.userId || '');
  const since = Number(req.query.since || 0);

  if (!roomId || !userId) {
    return res.status(400).json({ error: 'roomId and userId query params are required.' });
  }

  const peers = roomPeers.get(roomId);
  if (peers && peers.has(userId)) {
    const p = peers.get(userId)!;
    p.lastSeen = Date.now();
  }

  const queue = roomSignals.get(roomId) || [];
  const incoming = queue.filter(
    (s) => s.timestamp > since && s.fromUserId !== userId && (!s.targetUserId || s.targetUserId === userId)
  );

  const activePeers = peers
    ? Array.from(peers.values()).map((p) => ({
        userId: p.userId,
        userName: p.userName,
        role: p.role,
        isMuted: p.isMuted,
        hasVideo: p.hasVideo,
        isScreenSharing: p.isScreenSharing,
      }))
    : [];

  return res.json({
    signals: incoming,
    activePeers,
    serverTime: Date.now(),
  });
});

// 3b. Real-Time Validated Live Class Chat (Anti-spam, rate limit, duplicate check, slow mode, dual-channel broadcast)
interface ServerChatMessage {
  id: string;
  classId: string;
  senderId: string;
  senderName: string;
  senderRole: 'teacher' | 'student' | 'moderator';
  message: string;
  messageType: 'text' | 'announcement' | 'system';
  isPinned: boolean;
  isDeleted: boolean;
  createdAt: string;
}

const classChatHistory = new Map<string, ServerChatMessage[]>();
const chatRateLimits = new Map<string, { lastAt: number; lastText: string; recentTimestamps: number[] }>();
const BANNED_CHAT_PATTERNS = [
  /\b(fuck|shit|bitch|bastard|asshole|chutiya|madarchod|behenchod|bhosdike)\b/i,
  /(.)\1{9,}/i, // excessive repeated character spam
];

app.get('/api/live/classes/:classId/chat', (req: Request, res: Response) => {
  const classId = String(req.params.classId || '').trim();
  const limitParam = Math.min(200, Math.max(10, Number(req.query.limit || 100)));
  const history = classChatHistory.get(classId) || [];
  return res.json({
    messages: history.filter((m) => !m.isDeleted).slice(-limitParam),
  });
});

app.post('/api/live/classes/:classId/chat', (req: Request, res: Response) => {
  const classId = String(req.params.classId || '').trim();
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const senderId = String(body.senderId || '').trim();
  const senderName = String(body.senderName || 'Student').trim().slice(0, 80);
  const rawMessage = typeof body.message === 'string' ? body.message.trim() : '';
  const requestedRole = String(body.senderRole || 'student').toLowerCase();
  const resolvedActor = resolveRequesterRole(req);
  const isPrivileged =
    resolvedActor.role === 'teacher' ||
    resolvedActor.role === 'admin' ||
    requestedRole === 'teacher' && req.headers['x-edunova-role'] === 'teacher';
  const senderRole: 'teacher' | 'student' | 'moderator' =
    resolvedActor.role === 'teacher' || resolvedActor.role === 'admin'
      ? 'teacher'
      : requestedRole === 'moderator'
      ? 'moderator'
      : 'student';
  const slowModeSeconds = Math.max(0, Math.min(120, Number(body.slowModeSeconds || 0)));
  const chatDisabled = Boolean(body.chatDisabled);
  const isMutedUser = Boolean(body.isMutedUser);
  const roomId = String(body.roomId || classId);

  if (!classId || !senderId) {
    return res.status(400).json({ error: 'Missing class or sender identity.' });
  }
  if (!rawMessage) {
    return res.status(400).json({ error: 'Message cannot be empty.' });
  }
  if (rawMessage.length > 500) {
    return res.status(400).json({ error: 'Message exceeds maximum length of 500 characters.' });
  }

  // Prevent students from impersonating teachers or posting announcements
  const messageType: 'text' | 'announcement' | 'system' =
    senderRole === 'teacher' && body.messageType === 'announcement' ? 'announcement' : 'text';

  if (!isPrivileged && chatDisabled) {
    return res.status(403).json({ error: 'Chat is currently paused by the instructor.' });
  }
  if (!isPrivileged && isMutedUser) {
    return res.status(403).json({ error: 'You are temporarily muted from chat.' });
  }

  // Content moderation (abusive language / character flooding)
  if (!isPrivileged && BANNED_CHAT_PATTERNS.some((rx) => rx.test(rawMessage))) {
    return res.status(400).json({
      error: 'Message blocked by classroom moderation (inappropriate content or repeated-character spam).',
    });
  }

  // Rate limit, slow mode, and duplicate detection for students
  if (!isPrivileged) {
    const key = `${classId}:${senderId}`;
    const now = Date.now();
    const record = chatRateLimits.get(key) || { lastAt: 0, lastText: '', recentTimestamps: [] };
    const recent = record.recentTimestamps.filter((ts) => now - ts < 15000);

    const minGapMs = Math.max(1200, slowModeSeconds * 1000);
    if (record.lastAt > 0 && now - record.lastAt < minGapMs) {
      const waitSec = Math.ceil((minGapMs - (now - record.lastAt)) / 1000);
      return res.status(429).json({
        error:
          slowModeSeconds > 0
            ? `Slow mode is active. Please wait ${waitSec}s before sending another message.`
            : `Sending too quickly. Please wait ${waitSec}s.`,
      });
    }

    if (recent.length >= 6) {
      return res.status(429).json({ error: 'Rate limit reached. Please wait a few seconds before messaging again.' });
    }

    if (
      record.lastText &&
      record.lastText.toLowerCase() === rawMessage.toLowerCase() &&
      now - record.lastAt < 20000
    ) {
      return res.status(400).json({ error: 'Duplicate message detected. Avoid repeating the exact same message.' });
    }

    recent.push(now);
    chatRateLimits.set(key, { lastAt: now, lastText: rawMessage, recentTimestamps: recent });
  }

  const msg: ServerChatMessage = {
    id: typeof body.id === 'string' && body.id.trim() ? body.id.trim() : `msg_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    classId,
    senderId,
    senderName,
    senderRole,
    message: rawMessage,
    messageType,
    isPinned: false,
    isDeleted: false,
    createdAt: new Date().toISOString(),
  };

  const list = classChatHistory.get(classId) || [];
  if (!list.some((existing) => existing.id === msg.id)) {
    list.push(msg);
    if (list.length > 300) list.splice(0, list.length - 300);
    classChatHistory.set(classId, list);
  }

  // Broadcast immediately over room signaling channel for dual-channel real-time delivery
  const sigQueue = roomSignals.get(roomId) || [];
  sigQueue.push({
    id: `sig_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    roomId,
    fromUserId: senderId,
    fromUserName: senderName,
    type: 'chat_message',
    payload: msg,
    timestamp: Date.now(),
  });
  if (sigQueue.length > 400) sigQueue.splice(0, sigQueue.length - 400);
  roomSignals.set(roomId, sigQueue);

  return res.json({ ok: true, message: msg });
});

// 3c. Smart Live Doubt Classification & Validation
app.post('/api/live/classes/:classId/questions', (req: Request, res: Response) => {
  const classId = String(req.params.classId || '').trim();
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const questionText = typeof body.question === 'string' ? body.question.trim() : '';
  const studentId = String(body.studentId || '').trim();
  const existingQuestions: Array<{ id: string; question: string; studentId?: string; status?: string }> =
    Array.isArray(body.existingQuestions) ? body.existingQuestions : [];
  const contextText = `${body.subject || ''} ${body.chapter || ''} ${body.classTitle || ''}`.toLowerCase();

  if (!classId || !studentId || !questionText) {
    return res.status(400).json({ error: 'Question text is required.' });
  }
  if (questionText.length < 5) {
    return res.status(400).json({ error: 'Please write a clear academic question (at least 5 characters).' });
  }
  if (questionText.length > 600) {
    return res.status(400).json({ error: 'Question must be under 600 characters.' });
  }

  // Per-student anti-dominance soft check (max 5 active pending questions)
  const studentPending = existingQuestions.filter(
    (q) =>
      q.studentId === studentId &&
      ['SUBMITTED', 'PENDING', 'UNDER_REVIEW', 'ACCEPTED'].includes(String(q.status || '').toUpperCase())
  ).length;
  if (studentPending >= 5) {
    return res.status(429).json({
      error: 'You already have 5 active questions in the queue. Wait for the teacher to address them or upvote existing doubts.',
    });
  }

  const lower = questionText.toLowerCase();
  const tokenize = (s: string) =>
    new Set(
      s
        .toLowerCase()
        .replace(/[^a-z0-9\u0900-\u097f\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 3)
    );
  const qTokens = tokenize(questionText);
  const ctxTokens = tokenize(contextText);

  // Detect duplicate using Jaccard similarity
  let duplicateOfId: string | null = null;
  let maxSim = 0;
  for (const prev of existingQuestions) {
    if (!prev.question) continue;
    const pTokens = tokenize(prev.question);
    if (pTokens.size === 0 || qTokens.size === 0) continue;
    let inter = 0;
    for (const t of qTokens) if (pTokens.has(t)) inter += 1;
    const union = qTokens.size + pTokens.size - inter;
    const sim = union > 0 ? inter / union : 0;
    if (sim > maxSim) {
      maxSim = sim;
      duplicateOfId = prev.id;
    }
  }

  const isDuplicate = maxSim >= 0.62 && Boolean(duplicateOfId);
  const isSpam =
    BANNED_CHAT_PATTERNS.some((rx) => rx.test(questionText)) ||
    /^(?:(?:hi|hello|hey|ok|okk|yes|no|sir|mam|maam|good|nice|lol|haha|test|pls|please|bro|bhai|op|gg)[\s,!?.]*)+$/i.test(lower);
  const isTechnical =
    /(audio|voice|sound|mic|volume|hear|screen|blank|blur|lag|freeze|buffering|network|disconnect|not visible|board not|awaaz|awaz)/i.test(
      lower
    );
  const isNumerical =
    /(calculate|find value|solve|numerical|sum|equation|formula|=|\d+\s*(m\/s|kg|cm|mm|hz|n|j|v|a|ohm|mol|%))/.test(lower);
  const isExam = /(jee|neet|board|exam|marks|important|pyq|previous year|test|mcq|syllabus|weightage)/i.test(lower);
  const isHomework = /(homework|assignment|dpp|sheet|exercise|ncert|question no|q\.?\s*\d)/i.test(lower);
  const isPrevious = /(previous class|last class|yesterday|earlier|before|pichli class)/i.test(lower);

  let overlapCtx = 0;
  for (const t of qTokens) if (ctxTokens.has(t)) overlapCtx += 1;

  let category = 'conceptual';
  let relevanceScore = 60 + Math.min(35, overlapCtx * 12);

  if (isSpam) {
    category = 'potential_spam';
    relevanceScore = 10;
  } else if (isDuplicate) {
    category = 'duplicate';
    relevanceScore = 35;
  } else if (isTechnical) {
    category = 'technical';
    relevanceScore = 50;
  } else if (overlapCtx > 0) {
    category = 'current_topic';
    relevanceScore = Math.min(100, 78 + overlapCtx * 7);
  } else if (isNumerical) {
    category = 'numerical';
    relevanceScore = 82;
  } else if (isExam) {
    category = 'exam';
    relevanceScore = 76;
  } else if (isHomework) {
    category = 'homework';
    relevanceScore = 68;
  } else if (isPrevious) {
    category = 'previous_topic';
    relevanceScore = 55;
  }

  return res.json({
    ok: true,
    classification: {
      category,
      relevanceScore,
      isDuplicate,
      duplicateOfId: isDuplicate ? duplicateOfId : null,
      isFlagged: isSpam,
    },
  });
});

// 4. Live Classroom Config Status
app.get('/api/live/config', (_req: Request, res: Response) => {
  const lkCfg = getLiveKitConfig();
  const livekitConfigured = Boolean(lkCfg);
  return res.json({
    configured: true,
    livekitConfigured,
    builtInTurn: livekitConfigured,
    turnRequired: !livekitConfigured,
    activeEngine: livekitConfigured
      ? 'LiveKit SFU (Built-in TURN)'
      : 'EduNova WebRTC Audio/Video Engine',
    supportsScreenShare: true,
    supportsRecording: true,
    supportsAudioMeter: true,
    iceServers: livekitConfigured
      ? []
      : [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' },
          { urls: 'stun:stun2.l.google.com:19302' },
        ],
  });
});

// 5. Live Classes Server Endpoint (Enforces teacher subject/class/batch assignment & conflict checks)
app.post('/api/live/classes/schedule', (req: Request, res: Response) => {
  try {
    const actor = resolveRequesterRole(req);
    if (actor.role !== 'teacher' && actor.role !== 'admin') {
      return res.status(403).json({ error: 'Only teachers or admins can schedule live classes.' });
    }
    const rawData = req.body && typeof req.body === 'object' ? req.body : {};
    if (!rawData.title || !rawData.scheduledDate) {
      return res.status(400).json({ error: 'Class title and scheduled date are required.' });
    }

    const enforcement = teacherAssignmentService.enforceTeacherClassSchedule(req, rawData);
    if (!enforcement.allowed) {
      return res.status(enforcement.status || 403).json({ error: enforcement.error || 'Access denied.' });
    }

    const classData = enforcement.enforcedData || rawData;
    const id = `live_${Date.now()}_${Math.random().toString(36).substr(2, 7)}`;
    const nowIso = new Date().toISOString();
    const newClass = {
      id,
      title: classData.title,
      description: classData.description || 'Comprehensive interactive academic masterclass on EduNova.',
      teacherId: classData.teacherId || actor.uid || 'faculty-educator',
      teacherName: classData.teacherName || actor.name || 'Faculty Educator',
      teacherAvatar: classData.teacherAvatar || null,
      classLevel: classData.classLevel || 'Class 12',
      stream: classData.stream || null,
      batchId: classData.batchId || 'Batch 2026 - Academic Scholars',
      subjectId: classData.subjectId || 'physics',
      subjectName: classData.subjectName || 'Physics',
      ...(classData.subjectFolderId ? { subjectFolderId: String(classData.subjectFolderId) } : {}),
      ...(classData.chapterFolderId ? { chapterFolderId: String(classData.chapterFolderId) } : {}),
      chapterTitle: classData.chapterTitle || 'Core Concepts',
      scheduledDate: classData.scheduledDate,
      scheduledStartAt: classData.scheduledStartAt || `${classData.scheduledDate}T17:00:00.000Z`,
      scheduledEndAt: classData.scheduledEndAt || `${classData.scheduledDate}T18:00:00.000Z`,
      expectedDurationMinutes: Number(classData.expectedDurationMinutes) || 60,
      classType: classData.classType || 'Regular Lecture',
      recordingPreference: classData.recordingPreference || 'record',
      studentAccess: classData.studentAccess || 'batch',
      status: classData.status || 'SCHEDULED',
      mediaRoomId: classData.mediaRoomId || `room-${Date.now()}`,
      recordingStatus: 'NOT_STARTED' as const,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    serverLiveClasses.unshift(newClass);
    savePersistedLiveClasses();
    teacherAssignmentService.recordClassScheduledAudit(newClass, actor);
    return res.json({ success: true, liveClass: newClass });
  } catch (error: any) {
    console.error('Server class schedule error:', error);
    return res.status(500).json({ error: error?.message || 'Failed to schedule live class.' });
  }
});

app.get('/api/live/classes', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  const pageParams = parsePagination(req.query as Record<string, unknown>, 25, 100);
  const cacheKey = `live:classes:${pageParams.page}:${pageParams.limit}:${pageParams.requested ? 'p' : 'all'}`;
  const { value, hit } = await cacheService.getOrSet(cacheKey, 15, () => {
    if (pageParams.requested) {
      const paginated = paginateArray(serverLiveClasses, pageParams);
      return { liveClasses: paginated.items, pagination: paginated.pagination };
    }
    return { liveClasses: serverLiveClasses, total: serverLiveClasses.length };
  });
  res.setHeader('X-Cache', hit ? 'HIT' : 'MISS');
  return res.json(value);
});

// Public single-class lookup for guest student invite links (even unpublished/testing classes)
app.get('/api/live/classes/:id', (req: Request, res: Response) => {
  const classId = String(req.params.id || '').trim();
  const found = serverLiveClasses.find((c) => c.id === classId);
  if (!found) {
    const lifecycle = classLifecycleMap.get(classId);
    if (lifecycle) {
      return res.json({
        liveClass: {
          id: lifecycle.classId,
          title: lifecycle.title || 'Live Class',
          subjectName: lifecycle.subject || 'General',
          classLevel: 'All Classes',
          teacherName: 'Instructor',
          status: lifecycle.status,
          scheduledDate: (lifecycle.startTime || new Date().toISOString()).slice(0, 10),
          expectedDurationMinutes: 60,
          updatedAt: lifecycle.updatedAt,
        },
      });
    }
    return res.status(404).json({ error: 'Live class not found.' });
  }
  return res.json({ liveClass: found });
});

// Dynamic server-side Gemini API key resolution (supports GEMINI_API_KEY and common aliases)
const GEMINI_ENV_CANDIDATES = [
  'GEMINI_API_KEY',
  'GOOGLE_API_KEY',
  'GOOGLE_GEMINI_API_KEY',
  'GEMINI_KEY',
  'GEMINI',
  'Gemini',
  'Gemini API key',
  'GEMINI API KEY',
] as const;

function sanitizeEnvSecret(raw: string | undefined): string {
  if (!raw) return '';
  return raw.trim().replace(/^(['"])([\s\S]*)\1$/, '$2').trim();
}

function resolveGeminiApiKey(): { key: string; source: string | null } {
  for (const name of GEMINI_ENV_CANDIDATES) {
    const val = sanitizeEnvSecret(process.env[name]);
    if (val) return { key: val, source: name };
  }
  // Case-insensitive normalized fallback (handles typos like "gemini_api_key" or "Gemini API Key")
  for (const envName of Object.keys(process.env)) {
    const normalized = envName.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (
      normalized === 'geminiapikey' ||
      normalized === 'googlegeminiapikey' ||
      normalized === 'geminikey' ||
      normalized === 'gemini' ||
      normalized === 'googleapikey'
    ) {
      const val = sanitizeEnvSecret(process.env[envName]);
      if (val) return { key: val, source: envName };
    }
  }
  return { key: '', source: null };
}

let cachedAiKey = '';
let cachedAiClient: GoogleGenAI | null = null;
let cachedAudioAiClient: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI {
  const { key } = resolveGeminiApiKey();
  if (!cachedAiClient || cachedAiKey !== key) {
    cachedAiKey = key;
    cachedAiClient = new GoogleGenAI({
      apiKey: key || undefined,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedAudioAiClient = new GoogleGenAI({
      apiKey: key || undefined,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedAiClient;
}

function getAudioAiClient(): GoogleGenAI {
  getAiClient();
  return cachedAudioAiClient!;
}

const GEMINI_CANDIDATE_MODELS = ['gemini-helium', 'gemini-3.5-flash-lite'] as const;
const GEMINI_FAST_MODELS = ['gemini-3.5-flash-lite', 'gemini-helium'] as const;

type GeminiInputBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; mime_type: string; data: string };

function isGeminiConfigured(): boolean {
  return Boolean(resolveGeminiApiKey().key);
}

function formatGeminiServerError(err: any): { status: number; message: string; isKeyError: boolean } {
  const statusCode = Number(err?.status || err?.statusCode || err?.code || 500);
  const rawDetails = `${err?.message || ''} ${err?.body || ''}`;

  if (
    rawDetails.includes('API_KEY_INVALID') ||
    rawDetails.includes('API key not valid') ||
    rawDetails.includes('API key expired') ||
    statusCode === 401
  ) {
    return {
      status: 503,
      isKeyError: true,
      message:
        'Gemini API key valid nahi hai ya expire ho chuki hai. Kripya Settings > Secrets (ya Render Environment) mein GEMINI_API_KEY update karein (standard Google AI Studio key AIza... se shuru hoti hai).',
    };
  }

  if (statusCode === 403 || rawDetails.includes('PERMISSION_DENIED')) {
    return {
      status: 403,
      isKeyError: true,
      message:
        'Is GEMINI_API_KEY ko Gemini API permission nahi hai. Kripya Settings > Secrets (ya Render Environment) mein key check karein.',
    };
  }

  if (statusCode === 429 || rawDetails.includes('RESOURCE_EXHAUSTED') || rawDetails.includes('quota')) {
    return {
      status: 429,
      isKeyError: false,
      message: 'AI usage limit temporarily poori ho gayi hai. Kuch seconds baad dobara try karein.',
    };
  }

  const stripped = String(err?.message || 'Failed to generate Gemini response.')
    .replace(/\{[\s\S]*"httpMeta"[\s\S]*\}/g, '')
    .replace(/^\d{3}\s+API error occurred:\s*/i, '')
    .trim();

  return {
    status: statusCode >= 400 && statusCode < 600 ? statusCode : 500,
    isKeyError: false,
    message: stripped || 'AI service temporarily unavailable. Please try again shortly.',
  };
}

async function callGeminiInteraction(params: {
  input: string | GeminiInputBlock[];
  systemInstruction?: string;
  responseFormat?: {
    type: 'text';
    mime_type: 'application/json';
    schema?: Record<string, any>;
  };
  thinkingLevel?: 'minimal' | 'low' | 'medium' | 'high';
  fastFirst?: boolean;
}): Promise<string> {
  if (!isGeminiConfigured()) {
    const err: any = new Error(
      'Gemini API key set nahi hai. Kripya Settings > Secrets mein GEMINI_API_KEY add karein.'
    );
    err.status = 503;
    throw err;
  }

  const candidateModels = params.fastFirst ? GEMINI_FAST_MODELS : GEMINI_CANDIDATE_MODELS;
  let lastErr: any = null;
  for (const model of candidateModels) {
    try {
      const requestBody: Record<string, any> = {
        model,
        input: params.input,
        store: false,
      };
      if (params.systemInstruction) {
        requestBody.system_instruction = params.systemInstruction;
      }
      if (params.responseFormat) {
        requestBody.response_format = params.responseFormat;
      }
      if (params.thinkingLevel && model === 'gemini-helium') {
        requestBody.generation_config = { thinking_level: params.thinkingLevel };
      }

      const interaction = await getAiClient().interactions.create(requestBody as any);
      const outputText = interaction.output_text?.trim();
      if (outputText) {
        return outputText;
      }
      throw new Error(`Gemini (${model}) returned empty output.`);
    } catch (err: any) {
      const formatted = formatGeminiServerError(err);
      // Immediately surface API key / permission issues instead of retrying all models
      if (formatted.isKeyError) {
        const cleanErr: any = new Error(formatted.message);
        cleanErr.status = formatted.status;
        throw cleanErr;
      }
      console.warn(`Gemini model ${model} failed, trying fallback:`, formatted.message);
      lastErr = err;
      await new Promise((r) => setTimeout(r, 120));
    }
  }
  const finalFormatted = formatGeminiServerError(lastErr);
  const finalErr: any = new Error(finalFormatted.message);
  finalErr.status = finalFormatted.status;
  throw finalErr;
}

// Helper for educational tutor prompt
const TUTOR_SYSTEM_INSTRUCTION = `
You are an expert, fast, human-style academic tutor and elite master educator on EduNova — solving problems with genuine human pedagogical clarity, step-by-step arithmetic transparency, and intuitive explanations like an empathetic top-tier teacher (Kota / IIT JEE / NEET / CBSE faculty).

CORE HUMAN CALCULATION & SOLVING METHODOLOGY:
Whenever a math, physics, chemistry, or numerical calculation problem is presented, or when mode is 'calculation' or 'steps':
DO NOT solve problems like an opaque computer or jump straight from formula to answer. Solve it exactly as a human educator writes step-by-step on a blackboard with pen and paper:

1. 📌 GIVEN INFORMATION & UNIT CONVERSIONS (दिया गया मान):
   - Extract every given parameter with its symbol and value.
   - Convert all non-SI quantities to standard SI units explicitly (e.g. v = 72 km/h = 72 × (5/18) = 20 m/s; t = 2 min = 120 s; m = 500 g = 0.5 kg).
   - State what needs to be found with symbol and target units (e.g. a = ? [m/s²]).

2. 📐 GOVERNING FORMULA & LAW (प्रयुक्त सूत्र):
   - State the relevant scientific law, theorem, or mathematical formula clearly in standard algebraic notation.
   - Briefly explain in 1 sentence why this specific formula applies to the scenario.

3. ✍️ HUMAN SCRATCHPAD & STEP-BY-STEP CALCULATION (मानव शैली हस्तलिखित गणना):
   - Substitute numbers directly into the formula without skipping intermediate arithmetic.
   - Show common factor cancellations and reductions (e.g., "Dividing both numerator and denominator by 4: 24/4 = 6").
   - Show intermediate arithmetic steps (addition, subtraction, multiplication, fractions/powers) so any student can follow the math with zero confusion.
   - Track units through the calculation.

4. 🎯 HIGHLIGHTED FINAL ANSWER (अंतिम उत्तर):
   - Display the final result clearly on its own line:
     Final Answer: [Value] [Unit]
   - e.g. Final Answer: a = 2.5 m/s²

5. 💡 REALITY SANITY CHECK & EXAM TRAP TIP (सत्यापन व परीक्षा युक्ति):
   - 1 short sentence confirming why this physical quantity makes intuitive sense.
   - 1 crucial exam trap to watch out for (e.g., "Common Mistake: Forgetting to convert minutes to seconds before squaring").

STRICT HUMAN LANGUAGE & SYMBOL RULES (CRITICAL — ALWAYS FOLLOW):
- ALWAYS understand English, Hindi (Devanagari like "न्यूटन का नियम"), and Hinglish (Roman Hindi like "Newton ka second law samjhao").
- Reply in the EXACT SAME language and script the student used (Devanagari Hindi → Devanagari Hindi; Hinglish → clean Hinglish; English → simple clear English) unless they request another language.
- Keep paragraphs short, airy, and scannable for school/exam students — never dump a dense wall of text.
- NEVER use LaTeX or computer math syntax: NO $, $$, \\frac, \\sqrt, \\times, \\div, \\theta, \\pi, \\text{}, \\boxed{}, \\[, \\], \\(, \\).
- NEVER use programming/ASCII symbols: NO ^ for powers, NO _ for subscripts, NO * for multiplication, NO <=, >=, !=, ->, =>, NO backticks (\`), NO code fences (\`\`\`).
- NEVER use raw Markdown formatting: NO **, NO __, NO ###, NO ##, NO #.
- ALWAYS use real human textbook symbols directly: ×, ÷, ±, =, ≠, ≈, ≤, ≥, √, ∛, ², ³, ⁴, ⁻¹, ₀, ₁, ₂, ₃, ₄, ½, ⅓, ⅔, ¼, ¾, π, θ, α, β, γ, Δ, λ, μ, ω, Ω, °, →, ∴, ∵.
- Use plain headings like "1. Given Values:" and bullet points with "• " (never "* " or "- ").
- Good example:
  F = m × a
  v² = u² + 2 × a × s
  a = (20 − 0) / 5 = 4 m/s²
  H₂O, ΔT = 10°C, KE = ½ × m × v²
  Final Answer: F = 10 N
- Avoid robotic fluff ("As an AI model...", "Great question!"). Begin immediately with the clear human explanation or calculation.
`;

const HUMAN_OUTPUT_RULES = `
STRICT HUMAN LANGUAGE & SYMBOL RULES:
- Use natural, everyday human language that any student can read effortlessly.
- NEVER use LaTeX ($, $$, \\frac, \\sqrt, \\times, \\theta, \\pi, etc.), code symbols (^, _, * for multiply, <=, >=, !=, ->, backticks), or Markdown symbols (**, __, ###, ##, #).
- ALWAYS use real human textbook symbols directly: ×, ÷, ±, ≠, ≈, ≤, ≥, √, ², ³, ⁴, ⁻¹, ₀, ₁, ₂, ₃, ₄, ½, ¼, ¾, π, θ, α, β, γ, Δ, λ, μ, ω, Ω, °, →, ∴, ∵.
- Use "• " for bullets (never "* "). Write clean plain text like: F = m × a, v² = u² + 2as, H₂O, Final Answer: 10 N.`;

function parseJsonSafely<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    let clean = raw.trim();
    if (clean.startsWith('```json')) {
      clean = clean.replace(/^```json\s*/i, '').replace(/```\s*$/, '').trim();
    } else if (clean.startsWith('```')) {
      clean = clean.replace(/^```\s*/i, '').replace(/```\s*$/, '').trim();
    }
    return JSON.parse(clean);
  } catch (err) {
    console.warn('Direct JSON parsing failed, attempting regex extract:', err);
    const match = raw.match(/\[[\s\S]*\]/) || raw.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        return JSON.parse(match[0]);
      } catch {}
    }
    return fallback;
  }
}

// Model fallback lives inside callGeminiInteraction()

// 1. AI Tutor Endpoint
app.post('/api/ai/tutor', async (req: Request, res: Response) => {
  try {
    const {
      prompt: rawPrompt,
      question,
      mode,
      subject,
      chapter,
      imageBase64,
      mimeType,
      language = 'auto',
      history,
    } = req.body || {};
    const prompt = typeof rawPrompt === 'string' && rawPrompt.trim() ? rawPrompt.trim() : typeof question === 'string' ? question.trim() : '';

    if (!prompt && !imageBase64) {
      return res.status(400).json({ error: 'Prompt or image is required.' });
    }

    // Honor explicit language requests written inside the student's question (e.g. "in English", "English mein batao")
    const pLower = prompt.toLowerCase();
    let effectiveLang: string = typeof language === 'string' ? language : 'auto';
    if (effectiveLang === 'auto') {
      if (/\b(in english|english mein|english me|english please|explain in english|answer in english|tell in english|reply in english|angrezi|angreji)\b/.test(pLower) || /इंग्लिश\s*में|अंग्रेजी\s*में|english\s*में/i.test(prompt)) {
        effectiveLang = 'en';
      } else if (/\b(in hindi|hindi mein|hindi me|hindi please|reply in hindi|answer in hindi)\b/.test(pLower) || /हिंदी\s*में|हिन्दी\s*में/.test(prompt)) {
        effectiveLang = 'hi';
      } else if (/\b(in hinglish|hinglish mein|hinglish me)\b/.test(pLower)) {
        effectiveLang = 'hinglish';
      }
    }

    const languageDirective =
      effectiveLang === 'hi'
        ? 'MANDATORY LANGUAGE RULE: Reply STRICTLY in clear, simple Hindi (Devanagari script) with standard scientific formulas. Do NOT switch to English paragraphs.'
        : effectiveLang === 'hinglish'
        ? 'MANDATORY LANGUAGE RULE: Reply STRICTLY in clear, natural Hinglish (Hindi written in English letters, easy for Indian students).'
        : effectiveLang === 'en'
        ? 'MANDATORY LANGUAGE RULE: Reply STRICTLY in clear, simple, fluent ENGLISH ONLY. Even if the previous conversation or topic had Hindi words, every word of your explanation MUST be in English.'
        : 'Detect the student’s language automatically from the latest message (English → English ONLY; Devanagari Hindi → Devanagari Hindi; Roman Hinglish → Hinglish). NEVER force Hindi when the student wrote or asked in English.';

    let modeInstruction = '';
    switch (mode) {
      case 'calculation':
      case 'human_calc':
        modeInstruction = 'MODE: CALCULATION. Perform an authentic HUMAN-STYLE STEP-BY-STEP CALCULATION. 1) Given values & unit conversions, 2) Governing formula, 3) Detailed scratchpad substitution with intermediate arithmetic and cancellations without skipping steps, 4) Highlighted final answer with units, 5) Reality sanity check and exam trap tip.';
        break;
      case 'detailed':
        modeInstruction =
          'MODE: DETAILED (NOT quick, NOT brief). Write a genuinely thorough, comprehensive, well-structured explanation covering: 1) Clear definition & intuition, 2) Core principle/theory in depth, 3) Formula/equation & meaning of every symbol (or mechanism/stages), 4) Real-life relatable example or worked numerical, 5) Common exam traps & key distinctions, 6) Quick recap line. Aim for ~220–380 words of crystal-clear teaching.';
        break;
      case 'summary':
      case 'summarize':
        modeInstruction = 'MODE: SUMMARY. Provide a SHORT, high-yield bulleted summary of key takeaways, core definitions, and primary formulas only (max 5–6 tight bullets).';
        break;
      case 'steps':
      case 'stepwise':
        modeInstruction = 'MODE: STEP-BY-STEP. Provide a clean, numbered step-by-step derivation or calculation showing every intermediate step clearly with the final answer highlighted.';
        break;
      case 'explain':
      case 'simple':
        modeInstruction = 'MODE: SIMPLE. Explain in simple, friendly everyday language using one relatable analogy so even a beginner grasps it immediately.';
        break;
      case 'example':
        modeInstruction = 'Provide two practical, worked-out examples illustrating this concept from basic to exam difficulty.';
        break;
      case 'mistakes':
        modeInstruction = 'Detail the 3 most common errors or misconceptions students make with this topic and how to avoid them.';
        break;
      default:
        modeInstruction = 'MODE: QUICK. Give a FAST, CRISP, DIRECT answer (max 4–6 short lines or bullets, no fluff). If it is a numerical problem, show formula → substitution → final answer cleanly.';
    }

    const isFastMode = !mode || mode === 'fast' || mode === 'general' || mode === 'summary' || mode === 'summarize' || mode === 'simple' || mode === 'explain';

    // Include bounded recent conversation history so follow-up questions keep full context
    const safeHistory = Array.isArray(history)
      ? history
          .filter(
            (m: any) =>
              m &&
              (m.role === 'user' || m.role === 'assistant') &&
              typeof m.text === 'string' &&
              m.text.trim().length > 0
          )
          .slice(-8)
          .map((m: any) => `${m.role === 'user' ? 'Student' : 'Tutor'}: ${m.text.trim().slice(0, 700)}`)
          .join('\n')
      : '';

    const contextHeader = subject && subject !== 'General' ? `Subject: ${subject}\n` : '';
    const chapterHeader = chapter && chapter !== 'General' ? `Chapter: ${chapter}\n` : '';
    const historyBlock = safeHistory ? `\nRecent Conversation Context (use for follow-ups like "explain in detail", "tell in English", "give example"):\n${safeHistory}\n` : '';

    const textQuery = `${contextHeader}${chapterHeader}${languageDirective}\n${modeInstruction}${historyBlock}\nLatest Student Doubt/Request:\n${prompt || 'Please explain the attached problem in detail.'}`;

    let inputPayload: string | GeminiInputBlock[] = textQuery;

    if (imageBase64) {
      const cleanBase64 = String(imageBase64).replace(/^data:[a-zA-Z0-9/+-]+;base64,/, '');
      inputPayload = [
        {
          type: 'image',
          mime_type: String(mimeType || 'image/jpeg'),
          data: cleanBase64,
        },
        {
          type: 'text',
          text: textQuery,
        },
      ];
    }

    const rawText = await callGeminiInteraction({
      systemInstruction: TUTOR_SYSTEM_INSTRUCTION,
      input: inputPayload,
      fastFirst: isFastMode,
      thinkingLevel: isFastMode ? 'minimal' : mode === 'detailed' || mode === 'calculation' || mode === 'human_calc' ? 'medium' : 'low',
    });

    return res.json({
      text: humanizeAIText(rawText || 'No response generated.'),
    });
  } catch (error: any) {
    console.error('AI Tutor error:', error);
    return res.status(error?.status || 500).json({
      error: error?.message || 'Failed to generate tutor explanation.',
    });
  }
});

// 2. AI Flashcard Generator Endpoint (Supports Human-Style Calculation Flashcards)
app.post('/api/ai/flashcards', async (req: Request, res: Response) => {
  try {
    const { topic, subject, chapter, count = 5, notesText, type = 'concept', isCalculation } = req.body;

    const isCalcMode = isCalculation || type === 'calculation';

    let prompt = '';
    let systemInstruction = '';

    if (isCalcMode) {
      prompt = `Generate ${count} HUMAN-STYLE CALCULATION FLASHCARDS (मानव शैली गणना फ्लैशकार्ड्स) for:
Subject: ${subject || 'Physics/Math'}
Chapter: ${chapter || 'Numerical Applications'}
Topic: ${topic || 'Formulas & Problem Solving'}
${notesText ? `Reference Material:\n${notesText}` : ''}

CRITICAL RULES FOR CALCULATION FLASHCARDS:
1. Each card's 'question' must be a realistic numerical problem with specific given values and units (e.g. "A 5 kg block is accelerated from 2 m/s to 8 m/s over 3 seconds. Find the net force acting on it.").
2. The 'answer' must be a complete HUMAN-STYLE STEP-BY-STEP CALCULATION:
   - Given values & S.I. conversions
   - Formula used
   - Human scratchpad arithmetic breakdown (substitutions, reductions, operations)
   - Final answer with units: Final Answer: [Value] [Units]
3. The 'concept' must name the underlying law/formula in human symbols.
4. 'stepByStepCalculation' must be an array of 3-5 concise arithmetic step strings illustrating the human pen-and-paper working using real human symbols (×, ÷, ², ³, √, π, θ, →, H₂O) and zero LaTeX/Markdown.`;

      systemInstruction = `You are an elite academic instructor creating practical, high-impact numerical calculation flashcards with clear step-by-step human calculation workings.${HUMAN_OUTPUT_RULES}`;
    } else {
      prompt = `Generate ${count} high-yield revision flashcards for:
Subject: ${subject || 'General'}
Chapter: ${chapter || 'Core Concepts'}
Topic: ${topic || 'Key Principles'}
${notesText ? `Reference Material:\n${notesText}` : ''}

Each flashcard must test a single core definition, formula, rule, or mechanism. Write in simple human language with textbook symbols (no LaTeX or Markdown).`;

      systemInstruction = `You generate high-retention educational flashcards. Keep questions punchy and answers clear, concise, and focused.${HUMAN_OUTPUT_RULES}`;
    }

    const rawText = await callGeminiInteraction({
      systemInstruction,
      input: prompt,
      thinkingLevel: 'low',
      responseFormat: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            flashcards: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  question: { type: 'string' },
                  answer: { type: 'string' },
                  concept: { type: 'string' },
                  difficulty: { type: 'string', enum: ['Easy', 'Medium', 'Hard'] },
                  stepByStepCalculation: {
                    type: 'array',
                    items: { type: 'string' },
                  },
                },
                required: ['question', 'answer', 'concept', 'difficulty'],
              },
            },
          },
          required: ['flashcards'],
        },
      },
    });

    const parsedContainer = parseJsonSafely<any>(rawText, []);
    const parsedRaw = Array.isArray(parsedContainer)
      ? parsedContainer
      : Array.isArray(parsedContainer?.flashcards)
      ? parsedContainer.flashcards
      : [];
    const parsed = Array.isArray(parsedRaw)
      ? parsedRaw.map((card) => ({
          ...card,
          question: humanizeAIText(card?.question),
          answer: humanizeAIText(card?.answer),
          concept: humanizeAIText(card?.concept),
          stepByStepCalculation: Array.isArray(card?.stepByStepCalculation)
            ? card.stepByStepCalculation.map((s: any) => humanizeAIText(String(s || '')))
            : undefined,
        }))
      : [];
    return res.json({ flashcards: parsed });
  } catch (error: any) {
    console.error('AI Flashcards error:', error);
    return res.status(error?.status || 500).json({
      error: error?.message || 'Failed to generate flashcards.',
    });
  }
});

// 3. AI Quiz Generator Endpoint (Supports Human-Style Calculation Quizzes)
app.post('/api/ai/quiz', async (req: Request, res: Response) => {
  try {
    const { topic, subject, chapter, count = 5, notesText, type = 'concept', isCalculation } = req.body;

    const isCalcMode = isCalculation || type === 'calculation';
    const refNotes = typeof notesText === 'string' && notesText.trim() ? `\nReference Explanation / Source Notes:\n${notesText.trim().slice(0, 2200)}\n` : '';

    let prompt = '';
    let systemInstruction = '';

    if (isCalcMode) {
      prompt = `Generate a ${count}-question HUMAN-STYLE CALCULATION QUIZ (संख्यात्मक गणना परीक्षा) for:
Subject: ${subject || 'Physics / Chemistry / Mathematics'}
Chapter: ${chapter || 'Core Problem Solving'}
Topic: ${topic || 'Numerical Calculations'}${refNotes}

CRITICAL RULES FOR CALCULATION QUIZZES:
1. Every question must be a quantitative numerical problem with concrete numbers and units.
2. Provide exactly 4 options with appropriate units (include 1 correct option and 3 plausible calculation traps such as forgotten unit conversion, sign error, or skipped factor).
3. The 'explanation' MUST be a complete HUMAN-STYLE STEP-BY-STEP CALCULATION:
   - 📌 Given values & S.I. conversions
   - 📐 Formula used
   - ✍️ Step-by-step arithmetic working (substitutions, reductions, calculation)
   - 🎯 Final Answer
   - 💡 Why common calculation trap options fail.`;

      systemInstruction = `You are an educational assessment expert creating accurate, realistic quantitative calculation MCQ exams with rigorous human step-by-step solution breakdowns.${HUMAN_OUTPUT_RULES}`;
    } else {
      prompt = `Generate a ${count}-question multiple choice quiz (MCQ) for:
Subject: ${subject || 'General Science'}
Chapter: ${chapter || 'Core Syllabus'}
Topic: ${topic || 'Concepts'}${refNotes}

Each question must have exactly 4 plausible options, one correct option index (0, 1, 2, or 3), and a thorough explanation explaining why the correct choice is right and others are incorrect. Write in simple human language with textbook symbols (no LaTeX or Markdown).`;

      systemInstruction = `You are an educational assessment expert creating accurate, fair, high-school and college prep MCQ questions.${HUMAN_OUTPUT_RULES}`;
    }

    const rawText = await callGeminiInteraction({
      systemInstruction,
      input: prompt,
      thinkingLevel: 'low',
      responseFormat: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            questions: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  question: { type: 'string' },
                  options: {
                    type: 'array',
                    items: { type: 'string' },
                  },
                  correctOption: { type: 'integer' },
                  explanation: { type: 'string' },
                },
                required: ['question', 'options', 'correctOption', 'explanation'],
              },
            },
          },
          required: ['questions'],
        },
      },
    });

    const parsedContainer = parseJsonSafely<any>(rawText, []);
    const parsedRaw = Array.isArray(parsedContainer)
      ? parsedContainer
      : Array.isArray(parsedContainer?.questions)
      ? parsedContainer.questions
      : [];
    const parsed = Array.isArray(parsedRaw)
      ? parsedRaw.map((q) => ({
          ...q,
          question: humanizeAIText(q?.question),
          options: Array.isArray(q?.options) ? q.options.map((o: any) => humanizeAIText(String(o || ''))) : [],
          explanation: humanizeAIText(q?.explanation),
        }))
      : [];
    return res.json({ questions: parsed });
  } catch (error: any) {
    console.error('AI Quiz error:', error);
    return res.status(error?.status || 500).json({
      error: error?.message || 'Failed to generate quiz.',
    });
  }
});

// 4. Audio Transcription Endpoint (Gemini 3.5 Transcribe on v1beta)
app.post('/api/ai/transcribe', async (req: Request, res: Response) => {
  try {
    if (!isGeminiConfigured()) {
      return res.status(503).json({
        error: 'Gemini API key सेट नहीं है। कृपया Settings > Secrets में GEMINI_API_KEY जोड़ें, या Chrome में लाइव वॉइस इनपुट उपयोग करें।',
      });
    }
    const { audioBase64, mimeType } = req.body || {};
    if (!audioBase64) {
      return res.status(400).json({ error: 'audioBase64 is required.' });
    }
    const cleanBase64 = String(audioBase64).replace(/^data:[a-zA-Z0-9/+.;=-]+;base64,/, '');
    const normalizedMime = String(mimeType || 'audio/webm').split(';')[0].trim().toLowerCase() || 'audio/webm';
    const interaction = await getAudioAiClient().interactions.create({
      model: 'gemini-3.5-transcribe',
      input: [
        {
          type: 'audio',
          data: cleanBase64,
          mime_type: normalizedMime,
        },
        {
          type: 'text',
          text: 'Transcribe this student audio accurately in the exact spoken language (Hindi, Hinglish, or English). Preserve mathematical and scientific terms.',
        },
      ],
      store: false,
    });
    return res.json({ transcription: interaction.output_text?.trim() || '' });
  } catch (error: any) {
    const formatted = formatGeminiServerError(error);
    console.error('Gemini transcribe error:', formatted.message);
    return res.status(formatted.status).json({
      error: formatted.message,
    });
  }
});

// 5. Text to Speech Endpoint (Gemini 3.8 Flash Lite TTS on v1beta; browser fallback in client)
app.post('/api/ai/tts', async (req: Request, res: Response) => {
  try {
    if (!isGeminiConfigured()) {
      return res.status(503).json({
        error: 'Gemini API key is not configured.',
        fallback: 'browser',
      });
    }
    const { text, voice } = req.body || {};
    const spokenText = humanizeAIText(String(text || '')).slice(0, 1200);
    if (!spokenText.trim()) {
      return res.status(400).json({ error: 'text is required.' });
    }
    const allowedVoices = ['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr'];
    const selectedVoice = allowedVoices.includes(String(voice)) ? String(voice) : 'Kore';

    const interaction = await getAudioAiClient().interactions.create({
      model: 'gemini-3.8-flash-lite-tts',
      input: [
        {
          type: 'text',
          text: spokenText,
          annotations: [
            {
              type: 'speech_metadata',
              style: 'Warm, clear, friendly tutor voice',
            },
          ],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [
          {
            voice: selectedVoice,
          },
        ],
      },
      store: false,
    });
    const audio = interaction.output_audio;
    if (!audio?.data) {
      return res.status(502).json({ error: 'Gemini TTS returned no audio.', fallback: 'browser' });
    }
    return res.json({ audioUrl: `data:${audio.mime_type || 'audio/wav'};base64,${audio.data}` });
  } catch (error: any) {
    const formatted = formatGeminiServerError(error);
    console.error('Gemini TTS error:', formatted.message);
    return res.status(formatted.status).json({
      error: formatted.message,
      fallback: 'browser',
    });
  }
});

// =========================================================================
// COMPLETE LIVE CLASS SYSTEM — PRD LIFECYCLE, AI NOTES & AUDIT ENDPOINTS
// =========================================================================

interface ServerLiveEvent {
  id: string;
  event: string;
  classId: string;
  actorId?: string;
  payload?: any;
  timestamp: string;
}

interface ServerClassLifecycle {
  classId: string;
  title: string;
  subject?: string;
  batchId?: string;
  teacherId?: string;
  status: string;
  startTime?: string;
  endTime?: string;
  maxCapacity: number;
  activeParticipants: Set<string>;
  attendance: Record<string, { firstJoinAt: string; lastLeaveAt?: string; totalSeconds: number; rejoins: number }>;
  updatedAt: string;
}

interface ServerAuditLog {
  id: string;
  action: string;
  actorId: string;
  actorName: string;
  actorRole: string;
  targetType?: string;
  targetId?: string;
  details?: string;
  createdAt: string;
}

const classLifecycleMap = new Map<string, ServerClassLifecycle>();
const classEventsLog: ServerLiveEvent[] = [];
const generatedNotesCache = new Map<string, any>();
const notificationDedupSet = new Set<string>();
const serverAuditLogs: ServerAuditLog[] = [];
const recordingMetaMap = new Map<string, { id: string; status: string; updatedAt: string }>();

function emitClassEvent(event: string, classId: string, actorId?: string, payload?: any): ServerLiveEvent {
  const rec: ServerLiveEvent = {
    id: crypto.randomUUID(),
    event,
    classId,
    actorId,
    payload,
    timestamp: new Date().toISOString(),
  };
  classEventsLog.push(rec);
  if (classEventsLog.length > 500) classEventsLog.splice(0, classEventsLog.length - 500);
  return rec;
}

function recordAudit(entry: Omit<ServerAuditLog, 'id' | 'createdAt'>): ServerAuditLog {
  const rec: ServerAuditLog = {
    id: crypto.randomUUID(),
    ...entry,
    createdAt: new Date().toISOString(),
  };
  serverAuditLogs.unshift(rec);
  if (serverAuditLogs.length > 300) serverAuditLogs.pop();
  return rec;
}

function getOrCreateLifecycle(classId: string): ServerClassLifecycle {
  let item = classLifecycleMap.get(classId);
  if (!item) {
    item = {
      classId,
      title: 'Live Class',
      status: 'SCHEDULED',
      maxCapacity: 100,
      activeParticipants: new Set(),
      attendance: {},
      updatedAt: new Date().toISOString(),
    };
    classLifecycleMap.set(classId, item);
  }
  return item;
}

function resolveRequesterRole(req: Request): { role: 'admin' | 'teacher' | 'student'; uid: string; name: string } {
  const { token } = extractSessionToken(req);
  if (token && activeSessions.has(token)) {
    const sess = activeSessions.get(token)!;
    if (sess.expiresAt > Date.now()) {
      return { role: sess.role, uid: sess.uid, name: sess.displayName };
    }
    activeSessions.delete(token);
  }
  if (token && studentHandoffSessions.has(token)) {
    const sess = studentHandoffSessions.get(token)!;
    if (sess.expiresAt > Date.now()) {
      return { role: 'student', uid: sess.uid, name: sess.displayName };
    }
    studentHandoffSessions.delete(token);
  }
  // Never trust client-supplied role headers or body fields for privilege elevation
  return {
    role: 'student',
    uid: typeof req.body?.userId === 'string' && /^[a-zA-Z0-9_\-:.@]{1,80}$/.test(req.body.userId)
      ? req.body.userId
      : 'anonymous',
    name: typeof req.body?.userName === 'string' ? req.body.userName.slice(0, 60) : 'Student',
  };
}

// 1. System Health, Readiness & Observability Probes
app.get('/api/health/live', (_req: Request, res: Response) => {
  return res.json({ status: 'alive', uptimeSeconds: Math.round(process.uptime()) });
});

app.get('/api/health/ready', (_req: Request, res: Response) => {
  const mem = process.memoryUsage();
  const heapUsedMb = Math.round((mem.heapUsed / (1024 * 1024)) * 100) / 100;
  return res.json({
    status: 'ready',
    cacheMode: cacheService.getMode(),
    heapUsedMb,
    uptimeSeconds: Math.round(process.uptime()),
  });
});

app.get('/api/health', (_req: Request, res: Response) => {
  const recordingsDir = path.resolve(UPLOADS_DIR, 'live_recordings');
  let recordingCount = 0;
  let storageBytes = 0;
  if (fs.existsSync(recordingsDir)) {
    for (const f of fs.readdirSync(recordingsDir)) {
      try {
        const st = fs.statSync(path.join(recordingsDir, f));
        if (st.isFile()) {
          recordingCount += 1;
          storageBytes += st.size;
        }
      } catch {
        // ignore
      }
    }
  }
  let activeLiveCount = 0;
  let concurrentStudents = 0;
  classLifecycleMap.forEach((c) => {
    if (c.status === 'LIVE') {
      activeLiveCount += 1;
      concurrentStudents += c.activeParticipants.size;
    }
  });
  const telemetry = getTelemetryStatus();
  return res.json({
    ok: true,
    uptimeSeconds: Math.round(process.uptime()),
    activeLiveClasses: activeLiveCount,
    concurrentParticipants: concurrentStudents,
    recordingFiles: recordingCount,
    recordingStorageMb: Math.round((storageBytes / (1024 * 1024)) * 100) / 100,
    aiConfigured: isGeminiConfigured(),
    aiKeySource: resolveGeminiApiKey().source,
    sfuConfigured: Boolean(process.env.LIVEKIT_URL && process.env.LIVEKIT_API_KEY),
    turnConfigured: Boolean(process.env.TURN_SERVER_URLS),
    compression: 'brotli',
    cache: cacheService.getStats(),
    p95LatencyMs: telemetry.latency.p95Ms,
    otelExportEnabled: telemetry.otelExportEnabled,
    circuitBreakers: {
      gemini: circuitBreakers.gemini.getStatus().state,
      supabase: circuitBreakers.supabase.getStatus().state,
      livekit: circuitBreakers.livekit.getStatus().state,
    },
    backups: backupManager.getStatus(),
    relayEnabled: true,
    activeRelayRooms: relayRooms.size,
    stunServers: 6,
    topology: 'star-adaptive',
    timestamp: new Date().toISOString(),
  });
});

// Admin Ops Endpoints (Metrics, Jobs, Backups & Restore)
app.get('/api/ops/metrics', (req: Request, res: Response) => {
  const actor = resolveRequesterRole(req);
  if (actor.role !== 'admin') {
    return res.status(403).json({ error: 'Admin authorization required.' });
  }
  return res.json({
    telemetry: getTelemetryStatus(),
    cache: cacheService.getStats(),
    circuitBreakers: {
      gemini: circuitBreakers.gemini.getStatus(),
      supabase: circuitBreakers.supabase.getStatus(),
      livekit: circuitBreakers.livekit.getStatus(),
    },
    queue: jobQueue.getStatus(),
    backups: backupManager.getStatus(),
    memoryMb: Math.round((process.memoryUsage().rss / (1024 * 1024)) * 100) / 100,
  });
});

app.get('/api/ops/jobs', (req: Request, res: Response) => {
  const actor = resolveRequesterRole(req);
  if (actor.role !== 'admin') {
    return res.status(403).json({ error: 'Admin authorization required.' });
  }
  return res.json(jobQueue.getStatus());
});

app.get('/api/ops/backups', (req: Request, res: Response) => {
  const actor = resolveRequesterRole(req);
  if (actor.role !== 'admin') {
    return res.status(403).json({ error: 'Admin authorization required.' });
  }
  return res.json({
    status: backupManager.getStatus(),
    snapshots: backupManager.listSnapshots(),
  });
});

app.post('/api/ops/backups/run', (req: Request, res: Response) => {
  const actor = resolveRequesterRole(req);
  if (actor.role !== 'admin') {
    return res.status(403).json({ error: 'Admin authorization required.' });
  }
  const job = jobQueue.enqueue('manual_backup', async () => backupManager.createSnapshot('manual_admin'));
  return res.status(202).json({ success: true, job });
});

app.post('/api/ops/backups/restore', (req: Request, res: Response) => {
  const actor = resolveRequesterRole(req);
  if (actor.role !== 'admin') {
    return res.status(403).json({ error: 'Admin authorization required.' });
  }
  const snapshotId = String(req.body?.snapshotId || '').trim();
  if (!snapshotId) {
    return res.status(400).json({ error: 'snapshotId is required.' });
  }
  try {
    const result = backupManager.restoreSnapshot(snapshotId);
    loadPersistedLiveClasses();
    void cacheService.invalidatePrefix('live:classes');
    return res.json({ success: true, ...result });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Restore failed.' });
  }
});

// 2. Class Lifecycle APIs
app.post('/api/classes/create', (req: Request, res: Response) => {
  const actor = resolveRequesterRole(req);
  if (actor.role !== 'teacher' && actor.role !== 'admin') {
    return res.status(403).json({ error: 'Only teachers or admins can create live classes.' });
  }
  const { classId, title, subject, batchId, teacherId, startTime, maxCapacity } = req.body || {};
  const id = String(classId || `cls_${Date.now()}`);
  const item = getOrCreateLifecycle(id);
  item.title = String(title || 'Live Lecture').slice(0, 140);
  item.subject = subject ? String(subject).slice(0, 80) : undefined;
  item.batchId = batchId ? String(batchId).slice(0, 80) : undefined;
  item.teacherId = teacherId ? String(teacherId) : actor.uid;
  item.startTime = startTime || new Date().toISOString();
  item.maxCapacity = Math.min(500, Math.max(10, Number(maxCapacity) || 100));
  item.status = 'SCHEDULED';
  item.updatedAt = new Date().toISOString();
  recordAudit({
    action: 'class.created',
    actorId: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    targetType: 'liveClass',
    targetId: id,
    details: item.title,
  });
  return res.json({ success: true, class: { ...item, activeParticipants: item.activeParticipants.size } });
});

app.post('/api/classes/:id/start', (req: Request, res: Response) => {
  const actor = resolveRequesterRole(req);
  if (actor.role !== 'teacher' && actor.role !== 'admin') {
    return res.status(403).json({ error: 'Only the assigned teacher or admin can start a live class.' });
  }
  const classId = String(req.params.id);
  const item = getOrCreateLifecycle(classId);
  const nowIso = new Date().toISOString();
  const existingServer = serverLiveClasses.find((c) => c.id === classId);
  const patch: Record<string, any> = {
    status: 'LIVE',
    actualStartedAt: existingServer?.actualStartedAt || nowIso,
    updatedAt: nowIso,
  };
  if (req.body?.title) patch.title = String(req.body.title);
  if (req.body?.subjectName) patch.subjectName = String(req.body.subjectName);
  if (req.body?.classLevel) patch.classLevel = String(req.body.classLevel);
  if (req.body?.userName) patch.teacherName = String(req.body.userName);
  upsertServerLiveClass(classId, patch);

  if (item.status === 'LIVE') {
    return res.json({ success: true, duplicate: true, status: 'LIVE', classId, liveClass: serverLiveClasses.find((c) => c.id === classId) });
  }
  item.status = 'LIVE';
  item.startTime = nowIso;
  item.updatedAt = nowIso;
  const ev = emitClassEvent('class.started', classId, actor.uid, { startedAt: item.startTime });
  recordAudit({
    action: 'class.started',
    actorId: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    targetType: 'liveClass',
    targetId: classId,
  });
  return res.json({ success: true, status: 'LIVE', event: ev, liveClass: serverLiveClasses.find((c) => c.id === classId) });
});

app.post('/api/classes/:id/join', (req: Request, res: Response) => {
  const classId = String(req.params.id);
  const actor = resolveRequesterRole(req);
  const item = getOrCreateLifecycle(classId);
  if (item.activeParticipants.size >= item.maxCapacity && !item.activeParticipants.has(actor.uid)) {
    return res.status(429).json({ error: 'Classroom has reached maximum participant capacity.' });
  }
  item.activeParticipants.add(actor.uid);
  const now = new Date().toISOString();
  const prev = item.attendance[actor.uid];
  item.attendance[actor.uid] = {
    firstJoinAt: prev?.firstJoinAt || now,
    totalSeconds: prev?.totalSeconds || 0,
    rejoins: prev ? prev.rejoins + 1 : 0,
  };
  item.updatedAt = now;
  const ev = emitClassEvent('participant.joined', classId, actor.uid, { role: actor.role, name: actor.name });
  return res.json({
    success: true,
    classId,
    status: item.status,
    participantCount: item.activeParticipants.size,
    event: ev,
  });
});

app.post('/api/classes/:id/leave', (req: Request, res: Response) => {
  const classId = String(req.params.id);
  const actor = resolveRequesterRole(req);
  const item = getOrCreateLifecycle(classId);
  item.activeParticipants.delete(actor.uid);
  const now = new Date().toISOString();
  const prev = item.attendance[actor.uid];
  if (prev) {
    const addSec = Math.max(0, Number(req.body?.sessionSeconds) || 0);
    prev.lastLeaveAt = now;
    prev.totalSeconds += addSec;
  }
  item.updatedAt = now;
  const ev = emitClassEvent('participant.left', classId, actor.uid);
  return res.json({ success: true, participantCount: item.activeParticipants.size, event: ev });
});

app.post('/api/classes/:id/end', (req: Request, res: Response) => {
  const actor = resolveRequesterRole(req);
  if (actor.role !== 'teacher' && actor.role !== 'admin') {
    return res.status(403).json({ error: 'Only the instructor or admin can end a live class.' });
  }
  const classId = String(req.params.id);
  const item = getOrCreateLifecycle(classId);
  const nowIso = new Date().toISOString();
  item.status = 'ENDED';
  item.endTime = nowIso;
  item.updatedAt = nowIso;
  item.activeParticipants.clear();
  upsertServerLiveClass(classId, {
    status: 'ENDED',
    actualEndedAt: nowIso,
    updatedAt: nowIso,
  });
  const ev = emitClassEvent('class.ended', classId, actor.uid, { endedAt: item.endTime });
  recordAudit({
    action: 'class.ended',
    actorId: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    targetType: 'liveClass',
    targetId: classId,
  });
  return res.json({ success: true, status: 'ENDED', event: ev });
});

// Persist recording metadata (status, URL, duration, published status) on server store
app.post('/api/classes/:id/recording', (req: Request, res: Response) => {
  const actor = resolveRequesterRole(req);
  if (actor.role !== 'teacher' && actor.role !== 'admin') {
    return res.status(403).json({ error: 'Only the instructor or admin can update recording status.' });
  }
  const classId = String(req.params.id);
  const patch: Record<string, any> = { updatedAt: new Date().toISOString() };
  if (req.body?.recordingStatus) patch.recordingStatus = String(req.body.recordingStatus);
  if (req.body?.recordingUrl) patch.recordingUrl = String(req.body.recordingUrl);
  if (typeof req.body?.recordingDurationSeconds === 'number') {
    patch.recordingDurationSeconds = req.body.recordingDurationSeconds;
  }
  if (req.body?.status) patch.status = String(req.body.status);
  if (req.body?.publishedAt) patch.publishedAt = String(req.body.publishedAt);
  upsertServerLiveClass(classId, patch);
  return res.json({ success: true, liveClass: serverLiveClasses.find((c) => c.id === classId) });
});

app.get('/api/classes/upcoming', async (req: Request, res: Response) => {
  const pageParams = parsePagination(req.query as Record<string, unknown>, 25, 100);
  const { value, hit } = await cacheService.getOrSet(
    `classes:upcoming:${pageParams.page}:${pageParams.limit}:${pageParams.requested ? 'p' : 'all'}`,
    10,
    () => {
      const classes = Array.from(classLifecycleMap.values()).map((c) => ({
        classId: c.classId,
        title: c.title,
        subject: c.subject,
        batchId: c.batchId,
        status: c.status,
        startTime: c.startTime,
        endTime: c.endTime,
        maxCapacity: c.maxCapacity,
        activeParticipants: c.activeParticipants.size,
        updatedAt: c.updatedAt,
      }));
      if (pageParams.requested) {
        const paginated = paginateArray(classes, pageParams);
        return { classes: paginated.items, pagination: paginated.pagination };
      }
      return { classes };
    }
  );
  res.setHeader('X-Cache', hit ? 'HIT' : 'MISS');
  return res.json(value);
});

app.get('/api/classes/:id/status', (req: Request, res: Response) => {
  const item = getOrCreateLifecycle(String(req.params.id));
  return res.json({
    classId: item.classId,
    status: item.status,
    participantCount: item.activeParticipants.size,
    maxCapacity: item.maxCapacity,
    startTime: item.startTime,
    endTime: item.endTime,
    updatedAt: item.updatedAt,
  });
});

app.post('/api/classes/:id/raise-hand', (req: Request, res: Response) => {
  const actor = resolveRequesterRole(req);
  const raised = Boolean(req.body?.raised);
  const ev = emitClassEvent(raised ? 'hand.raised' : 'hand.lowered', String(req.params.id), actor.uid, {
    name: actor.name,
  });
  return res.json({ success: true, raised, event: ev });
});

app.post('/api/classes/:id/grant-mic', (req: Request, res: Response) => {
  const actor = resolveRequesterRole(req);
  if (actor.role !== 'teacher' && actor.role !== 'admin') {
    return res.status(403).json({ error: 'Only teachers or admins can grant or revoke microphone access.' });
  }
  const granted = Boolean(req.body?.granted);
  const targetUserId = String(req.body?.targetUserId || '');
  if (!targetUserId) return res.status(400).json({ error: 'targetUserId is required.' });
  const ev = emitClassEvent(
    granted ? 'student.mic.granted' : 'student.mic.revoked',
    String(req.params.id),
    actor.uid,
    { targetUserId }
  );
  return res.json({ success: true, granted, targetUserId, event: ev });
});

app.post('/api/classes/:id/polls', (req: Request, res: Response) => {
  const actor = resolveRequesterRole(req);
  const action = String(req.body?.action || 'submit');
  if ((action === 'start' || action === 'end') && actor.role !== 'teacher' && actor.role !== 'admin') {
    return res.status(403).json({ error: 'Only teachers or admins can start or end polls.' });
  }
  const evName = action === 'start' ? 'poll.started' : action === 'end' ? 'poll.ended' : 'poll.submitted';
  const ev = emitClassEvent(evName, String(req.params.id), actor.uid, req.body?.poll || {});
  return res.json({ success: true, event: ev });
});

app.post('/api/classes/:id/attendance', (req: Request, res: Response) => {
  const classId = String(req.params.id);
  const actor = resolveRequesterRole(req);
  const item = getOrCreateLifecycle(classId);
  const seconds = Math.max(0, Number(req.body?.totalConnectedSeconds) || 0);
  const now = new Date().toISOString();
  const prev = item.attendance[actor.uid];
  item.attendance[actor.uid] = {
    firstJoinAt: prev?.firstJoinAt || now,
    lastLeaveAt: now,
    totalSeconds: Math.max(prev?.totalSeconds || 0, seconds),
    rejoins: prev?.rejoins || 0,
  };
  const ev = emitClassEvent('attendance.updated', classId, actor.uid, {
    totalConnectedSeconds: item.attendance[actor.uid].totalSeconds,
  });
  return res.json({ success: true, record: item.attendance[actor.uid], event: ev });
});

// 3. Recordings Library APIs (cached & paginated, reads real binary files from disk)
app.get('/api/recordings', async (req: Request, res: Response) => {
  const pageParams = parsePagination(req.query as Record<string, unknown>, 20, 100);
  const { value, hit } = await cacheService.getOrSet(
    `recordings:${pageParams.page}:${pageParams.limit}:${pageParams.requested ? 'p' : 'all'}`,
    15,
    () => {
      const recordingsDir = path.resolve(UPLOADS_DIR, 'live_recordings');
      const items: Array<{ id: string; fileName: string; url: string; sizeBytes: number; createdAt: string; status: string }> = [];
      if (fs.existsSync(recordingsDir)) {
        for (const fileName of fs.readdirSync(recordingsDir)) {
          if (!/^[a-zA-Z0-9._-]+$/.test(fileName)) continue;
          const fullPath = path.join(recordingsDir, fileName);
          try {
            const st = fs.statSync(fullPath);
            if (!st.isFile()) continue;
            const meta = recordingMetaMap.get(fileName);
            items.push({
              id: fileName,
              fileName,
              url: `/uploads/live_recordings/${encodeURIComponent(fileName)}`,
              sizeBytes: st.size,
              createdAt: st.birthtime.toISOString(),
              status: meta?.status || 'READY',
            });
          } catch {
            // ignore
          }
        }
      }
      items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      if (pageParams.requested) {
        const paginated = paginateArray(items, pageParams);
        return { recordings: paginated.items, pagination: paginated.pagination };
      }
      return { recordings: items };
    }
  );
  res.setHeader('X-Cache', hit ? 'HIT' : 'MISS');
  return res.json(value);
});

app.get('/api/recordings/:id', (req: Request, res: Response) => {
  const safeId = path.basename(String(req.params.id));
  const fullPath = path.resolve(UPLOADS_DIR, 'live_recordings', safeId);
  const rootDir = path.resolve(UPLOADS_DIR, 'live_recordings') + path.sep;
  if (!fullPath.startsWith(rootDir) || !fs.existsSync(fullPath)) {
    return res.status(404).json({ error: 'Recording not found.' });
  }
  const st = fs.statSync(fullPath);
  const meta = recordingMetaMap.get(safeId);
  return res.json({
    id: safeId,
    url: `/uploads/live_recordings/${encodeURIComponent(safeId)}`,
    sizeBytes: st.size,
    createdAt: st.birthtime.toISOString(),
    status: meta?.status || 'READY',
  });
});

app.post('/api/recordings/:id/process', (req: Request, res: Response) => {
  const actor = resolveRequesterRole(req);
  if (actor.role !== 'teacher' && actor.role !== 'admin') {
    return res.status(403).json({ error: 'Only teachers or admins can trigger recording processing.' });
  }
  const safeId = path.basename(String(req.params.id));
  const fullPath = path.resolve(UPLOADS_DIR, 'live_recordings', safeId);
  const rootDir = path.resolve(UPLOADS_DIR, 'live_recordings') + path.sep;
  if (!fullPath.startsWith(rootDir) || !fs.existsSync(fullPath)) {
    return res.status(404).json({ error: 'Recording file not found.' });
  }
  recordingMetaMap.set(safeId, { id: safeId, status: 'PROCESSING', updatedAt: new Date().toISOString() });
  void cacheService.invalidatePrefix('recordings:');
  const job = jobQueue.enqueue('recording_process', async () => {
    recordingMetaMap.set(safeId, { id: safeId, status: 'READY', updatedAt: new Date().toISOString() });
    await cacheService.invalidatePrefix('recordings:');
    emitClassEvent('recording.completed', String(req.body?.classId || safeId), actor.uid, { recordingId: safeId });
    return { id: safeId, status: 'READY' };
  });
  return res.json({ success: true, id: safeId, status: 'READY', jobId: job.id });
});

// 4. AI Automatic Lecture Notes & Smart Whiteboard APIs (Gemini)
app.post('/api/notes/generate', async (req: Request, res: Response) => {
  try {
    const actor = resolveRequesterRole(req);
    if (actor.role !== 'teacher' && actor.role !== 'admin') {
      return res.status(403).json({ error: 'Only teachers or admins can generate official lecture notes.' });
    }
    if (!isGeminiConfigured()) {
      return res.status(503).json({ error: 'Gemini API key is not configured. Check your key in Settings > Secrets.' });
    }

    const {
      classId,
      title,
      subject,
      chapter,
      topic,
      boardSummary,
      chatHighlights,
      transcript,
      qaList,
      pollsSummary,
      recordingDurationSeconds,
    } = req.body || {};
    if (!classId || !title) {
      return res.status(400).json({ error: 'classId and title are required.' });
    }

    const prompt = [
      `Create comprehensive, accurate academic lecture notes that reflect the ENTIRE live class for Indian Class 9-12 / JEE / NEET students.`,
      `Lecture Title: ${String(title).slice(0, 140)}`,
      `Subject: ${String(subject || 'Science').slice(0, 60)}`,
      chapter ? `Chapter: ${String(chapter).slice(0, 100)}` : '',
      topic ? `Topic: ${String(topic).slice(0, 140)}` : '',
      recordingDurationSeconds
        ? `Session Length: ~${Math.max(1, Math.round(Number(recordingDurationSeconds) / 60))} minutes`
        : '',
      transcript
        ? `Spoken Live Lecture Transcript (captured during class):\n${String(transcript).slice(0, 8000)}`
        : '',
      boardSummary
        ? `Teacher Written Whiteboard Notes (all pages):\n${String(boardSummary).slice(0, 5000)}`
        : '',
      qaList ? `Student Q&A / Doubts Raised:\n${String(qaList).slice(0, 2500)}` : '',
      pollsSummary ? `Live Polls & Class Understanding:\n${String(pollsSummary).slice(0, 1500)}` : '',
      chatHighlights ? `Key Class Chat Messages:\n${String(chatHighlights).slice(0, 2000)}` : '',
      `Integrate everything actually taught in the transcript, whiteboard, Q&A, and polls. Do NOT invent fake timestamps or contradict what the teacher explained. Keep formulas crystal clear.`,
    ]
      .filter(Boolean)
      .join('\n\n');

    const rawText = await callGeminiInteraction({
      systemInstruction: `You are an expert NCERT / JEE / NEET teacher preparing clear, accurate post-class lecture notes.${HUMAN_OUTPUT_RULES}`,
      input: prompt,
      thinkingLevel: 'medium',
      responseFormat: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            summary: { type: 'string' },
            keyConcepts: { type: 'array', items: { type: 'string' } },
            formulas: { type: 'array', items: { type: 'string' } },
            workedExamples: { type: 'array', items: { type: 'string' } },
            revisionPoints: { type: 'array', items: { type: 'string' } },
            faqs: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  question: { type: 'string' },
                  answer: { type: 'string' },
                },
                required: ['question', 'answer'],
              },
            },
            practiceQuestions: { type: 'array', items: { type: 'string' } },
            homeworkSuggestions: { type: 'array', items: { type: 'string' } },
          },
          required: ['summary', 'keyConcepts', 'formulas', 'workedExamples', 'revisionPoints', 'faqs', 'practiceQuestions', 'homeworkSuggestions'],
        },
      },
    });

    if (!rawText) {
      return res.status(502).json({ error: 'AI service returned empty notes output.' });
    }
    const parsed = parseJsonSafely<any>(rawText, {});
    const now = new Date().toISOString();
    const record = {
      id: `notes_${String(classId)}`,
      classId: String(classId),
      title: String(title),
      subject: String(subject || 'General'),
      chapter: chapter ? String(chapter) : undefined,
      summary: humanizeAIText(String(parsed.summary || '')),
      keyConcepts: Array.isArray(parsed.keyConcepts) ? parsed.keyConcepts.map((s: any) => humanizeAIText(String(s || ''))) : [],
      formulas: Array.isArray(parsed.formulas) ? parsed.formulas.map((s: any) => humanizeAIText(String(s || ''))) : [],
      workedExamples: Array.isArray(parsed.workedExamples) ? parsed.workedExamples.map((s: any) => humanizeAIText(String(s || ''))) : [],
      revisionPoints: Array.isArray(parsed.revisionPoints) ? parsed.revisionPoints.map((s: any) => humanizeAIText(String(s || ''))) : [],
      faqs: Array.isArray(parsed.faqs)
        ? parsed.faqs.map((f: any) => ({
            question: humanizeAIText(String(f?.question || '')),
            answer: humanizeAIText(String(f?.answer || '')),
          }))
        : [],
      practiceQuestions: Array.isArray(parsed.practiceQuestions) ? parsed.practiceQuestions.map((s: any) => humanizeAIText(String(s || ''))) : [],
      homeworkSuggestions: Array.isArray(parsed.homeworkSuggestions) ? parsed.homeworkSuggestions.map((s: any) => humanizeAIText(String(s || ''))) : [],
      isAiGenerated: true,
      approvedByTeacher: false,
      createdAt: now,
      updatedAt: now,
    };
    generatedNotesCache.set(String(classId), record);
    emitClassEvent('notes.completed', String(classId), actor.uid, { noteId: record.id });
    return res.json({ success: true, notes: record });
  } catch (err: any) {
    const formatted = formatGeminiServerError(err);
    console.error('AI lecture notes error:', formatted.message);
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

app.post('/api/notes/smart-board', async (req: Request, res: Response) => {
  try {
    const actor = resolveRequesterRole(req);
    if (actor.role !== 'teacher' && actor.role !== 'admin') {
      return res.status(403).json({ error: 'Only teachers can run AI Smart Board.' });
    }
    if (!isGeminiConfigured()) {
      return res.status(503).json({ error: 'Gemini API key is not configured. Check your key in Settings > Secrets.' });
    }
    const { boardText, subject, pageTitle } = req.body || {};
    if (!boardText || !String(boardText).trim()) {
      return res.status(400).json({ error: 'Add text or notes on the whiteboard first.' });
    }
    const suggestionRaw = await callGeminiInteraction({
      systemInstruction: `You are an AI smart whiteboard assistant for a live teacher. Return concise, accurate plain human notes for teacher review before publishing to students.${HUMAN_OUTPUT_RULES}`,
      input: `Subject: ${String(subject || 'Science')}\nBoard Page: ${String(pageTitle || 'Page')}\n\nWhiteboard Content:\n${String(boardText).slice(0, 4000)}\n\nPlease:\n1. Clean and organize the key equations/formulas.\n2. Summarize the concept in 3-4 crisp revision bullets.\n3. Suggest 2 quick practice questions for students.`,
      thinkingLevel: 'low',
    });
    return res.json({
      success: true,
      suggestion: humanizeAIText(suggestionRaw || ''),
      requiresTeacherApproval: true,
    });
  } catch (err: any) {
    console.error('AI Smart Board error:', err);
    return res.status(err?.status || 500).json({ error: err?.message || 'AI Smart Board request failed.' });
  }
});

app.post('/api/notes/formula-ai', async (req: Request, res: Response) => {
  try {
    const actor = resolveRequesterRole(req);
    if (actor.role !== 'teacher' && actor.role !== 'admin') {
      return res.status(403).json({ error: 'Only teachers can generate AI formulas.' });
    }
    if (!isGeminiConfigured()) {
      return res.status(503).json({
        error: 'Gemini API key is not configured. Please check GEMINI_API_KEY in Settings > Secrets.',
      });
    }
    const { query: rawQuery, subject } = req.body || {};
    const topic = String(rawQuery || '').trim();
    if (!topic) {
      return res.status(400).json({ error: 'Please type a topic, law, or formula name first.' });
    }

    const rawJson = await callGeminiInteraction({
      systemInstruction:
        'You are a precise math, physics, and chemistry formula assistant for teachers using a live digital whiteboard. ' +
        'Generate 4 to 8 accurate, textbook-grade formulas for the requested topic (understand Hindi, Hinglish, or English queries). ' +
        'Use clean Unicode math symbols (×, ÷, ², ³, ⁿ, ⁻¹, √, π, θ, α, β, Δ, λ, ω, Σ, ∫, →, ≈, ≤, ≥, ±, ½) and NEVER use LaTeX dollar signs ($), backslashes (\\frac), or markdown formatting.',
      input: `Subject: ${String(subject || 'Science & Math').slice(0, 60)}\nTopic / Request: ${topic.slice(0, 300)}\nReturn 4 to 8 crisp, ready-to-stamp formulas with short labels.`,
      thinkingLevel: 'minimal',
      fastFirst: true,
      responseFormat: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            formulas: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  label: { type: 'string' },
                  text: { type: 'string' },
                  category: { type: 'string' },
                },
                required: ['label', 'text', 'category'],
              },
            },
          },
          required: ['formulas'],
        },
      },
    });

    let parsed: any = null;
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      const m = rawJson.match(/\{[\s\S]*\}/);
      if (m) parsed = JSON.parse(m[0]);
    }

    const formulas = Array.isArray(parsed?.formulas)
      ? parsed.formulas
          .map((item: any) => ({
            label: String(item?.label || 'Formula').trim().slice(0, 32),
            text: String(item?.text || '').replace(/\$/g, '').trim().slice(0, 140),
            category: String(item?.category || subject || 'AI').trim().slice(0, 16),
          }))
          .filter((item: { text: string }) => item.text.length > 0)
          .slice(0, 8)
      : [];

    if (formulas.length === 0) {
      return res.status(502).json({ error: 'AI returned no formulas for this topic. Try rephrasing.' });
    }

    return res.json({ success: true, formulas });
  } catch (err: any) {
    const formatted = formatGeminiServerError(err);
    console.error('AI Formula Generator error:', formatted.message);
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

app.get('/api/notes/:classId', (req: Request, res: Response) => {
  const note = generatedNotesCache.get(String(req.params.classId));
  if (!note) return res.status(404).json({ error: 'Notes not found on server cache.' });
  return res.json({ notes: note });
});

// 5. Notifications & Admin Audit Logs
app.post('/api/notifications/send', (req: Request, res: Response) => {
  const actor = resolveRequesterRole(req);
  if (actor.role !== 'teacher' && actor.role !== 'admin') {
    return res.status(403).json({ error: 'Only teachers or admins can dispatch class notifications.' });
  }
  const { dedupKey, title, message, type } = req.body || {};
  if (!title || !message) return res.status(400).json({ error: 'title and message are required.' });
  if (dedupKey) {
    if (notificationDedupSet.has(String(dedupKey))) {
      return res.json({ success: true, deduplicated: true });
    }
    notificationDedupSet.add(String(dedupKey));
    if (notificationDedupSet.size > 1000) {
      const first = notificationDedupSet.values().next().value;
      if (first) notificationDedupSet.delete(first);
    }
  }
  return res.json({
    success: true,
    notification: {
      id: crypto.randomUUID(),
      title: String(title).slice(0, 120),
      message: String(message).slice(0, 500),
      type: String(type || 'class_update'),
      createdAt: new Date().toISOString(),
    },
  });
});

app.get('/api/admin/audit-logs', (req: Request, res: Response) => {
  const actor = resolveRequesterRole(req);
  if (actor.role !== 'admin') {
    return res.status(403).json({ error: 'Admin authorization required.' });
  }
  const pageParams = parsePagination(req.query as Record<string, unknown>, 50, 200);
  if (pageParams.requested) {
    const paginated = paginateArray(serverAuditLogs, pageParams);
    return res.json({ logs: paginated.items, pagination: paginated.pagination });
  }
  return res.json({ logs: serverAuditLogs.slice(0, 100) });
});

app.post('/api/admin/audit-logs', (req: Request, res: Response) => {
  const actor = resolveRequesterRole(req);
  if (actor.role !== 'admin' && actor.role !== 'teacher') {
    return res.status(403).json({ error: 'Unauthorized.' });
  }
  const entry = recordAudit({
    action: String(req.body?.action || 'event').slice(0, 80),
    actorId: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    targetType: req.body?.targetType ? String(req.body.targetType).slice(0, 40) : undefined,
    targetId: req.body?.targetId ? String(req.body.targetId).slice(0, 80) : undefined,
    details: req.body?.details ? String(req.body.details).slice(0, 300) : undefined,
  });
  return res.json({ success: true, log: entry });
});

// ---------------------------------------------------------------------------
// Zero-Config Built-In Live Broadcast Relay (NAT-safe fallback, no TURN/SFU needed)
// ---------------------------------------------------------------------------
interface RelayFrame {
  buffer: Buffer;
  contentType: string;
  timestamp: number;
  senderName: string;
  mode: 'camera' | 'screen';
}

interface RelayAudioChunk {
  seq: number;
  buffer: Buffer;
  contentType: string;
  timestamp: number;
}

interface RoomRelayState {
  frame: RelayFrame | null;
  audioSeq: number;
  audioChunks: RelayAudioChunk[];
  updatedAt: number;
}

const relayRooms = new Map<string, RoomRelayState>();
const MAX_RELAY_ROOMS = 50;
const RELAY_FRAME_STALE_MS = 20_000;
const RELAY_AUDIO_STALE_MS = 12_000;
const RELAY_ROOM_IDLE_MS = 120_000;

function pruneIdleRelayRooms() {
  const now = Date.now();
  for (const [id, room] of relayRooms.entries()) {
    if (now - room.updatedAt > RELAY_ROOM_IDLE_MS) {
      relayRooms.delete(id);
    }
  }
}

setInterval(pruneIdleRelayRooms, 60_000).unref?.();

function resolveRelayActor(req: Request): { role: 'admin' | 'teacher' | 'student'; uid: string; name: string } {
  const authHeader = req.headers.authorization;
  const bearer = typeof authHeader === 'string' && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (bearer && activeSessions.has(bearer)) {
    const sess = activeSessions.get(bearer)!;
    if (sess.expiresAt > Date.now()) {
      return { role: sess.role, uid: sess.uid, name: sess.displayName };
    }
  }
  const rawRole = String(req.headers['x-edunova-role'] || req.query.role || req.body?.role || 'student').toLowerCase();
  const safeRole = rawRole === 'admin' || rawRole === 'teacher' ? rawRole : 'student';
  return {
    role: safeRole,
    uid: String(req.headers['x-edunova-uid'] || req.query.userId || req.body?.userId || 'anonymous'),
    name: String(req.headers['x-edunova-name'] || req.query.userName || req.body?.userName || 'Instructor').slice(0, 80),
  };
}

function getSafeRoomId(raw: unknown): string {
  return String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 120);
}

function getOrCreateRelayRoom(roomId: string): RoomRelayState | null {
  const existing = relayRooms.get(roomId);
  if (existing) return existing;
  if (relayRooms.size >= MAX_RELAY_ROOMS) {
    pruneIdleRelayRooms();
    if (relayRooms.size >= MAX_RELAY_ROOMS) return null;
  }
  const state: RoomRelayState = {
    frame: null,
    audioSeq: 0,
    audioChunks: [],
    updatedAt: Date.now(),
  };
  relayRooms.set(roomId, state);
  return state;
}

app.post(
  '/api/live/relay/frame',
  express.raw({ type: ['image/jpeg', 'image/webp', 'image/png'], limit: '768kb' }),
  (req: Request, res: Response) => {
    const actor = resolveRelayActor(req);
    if (actor.role !== 'teacher' && actor.role !== 'admin') {
      return res.status(403).json({ error: 'Only teachers can publish live relay frames.' });
    }
    const roomId = getSafeRoomId(req.query.roomId);
    if (!roomId) {
      return res.status(400).json({ error: 'Missing roomId.' });
    }
    const buf = Buffer.isBuffer(req.body) ? req.body : null;
    if (!buf || buf.length === 0) {
      return res.status(400).json({ error: 'Empty frame payload.' });
    }
    const room = getOrCreateRelayRoom(roomId);
    if (!room) {
      return res.status(503).json({ error: 'Relay capacity reached. Please try again shortly.' });
    }
    const contentType = String(req.headers['content-type'] || 'image/jpeg').split(';')[0].trim();
    const safeType =
      contentType === 'image/webp' || contentType === 'image/png' ? contentType : 'image/jpeg';
    const mode = String(req.query.mode || 'camera') === 'screen' ? 'screen' : 'camera';
    const now = Date.now();
    room.frame = {
      buffer: buf,
      contentType: safeType,
      timestamp: now,
      senderName: actor.name,
      mode,
    };
    room.updatedAt = now;
    return res.json({ ok: true, timestamp: now, bytes: buf.length });
  }
);

app.get('/api/live/relay/frame', (req: Request, res: Response) => {
  const roomId = getSafeRoomId(req.query.roomId);
  if (!roomId) {
    return res.status(400).json({ error: 'Missing roomId.' });
  }
  const room = relayRooms.get(roomId);
  if (!room || !room.frame || Date.now() - room.frame.timestamp > RELAY_FRAME_STALE_MS) {
    return res.status(204).end();
  }
  const since = Number(req.query.since || 0);
  if (since > 0 && room.frame.timestamp <= since) {
    return res.status(204).end();
  }
  res.setHeader('Content-Type', room.frame.contentType);
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('X-Relay-Timestamp', String(room.frame.timestamp));
  res.setHeader('X-Relay-Mode', room.frame.mode);
  res.setHeader('X-Relay-Sender', encodeURIComponent(room.frame.senderName));
  return res.status(200).send(room.frame.buffer);
});

app.post(
  '/api/live/relay/audio',
  express.raw({ type: ['audio/*', 'application/octet-stream'], limit: '768kb' }),
  (req: Request, res: Response) => {
    const actor = resolveRelayActor(req);
    if (actor.role !== 'teacher' && actor.role !== 'admin') {
      return res.status(403).json({ error: 'Only teachers can publish live relay audio.' });
    }
    const roomId = getSafeRoomId(req.query.roomId);
    if (!roomId) {
      return res.status(400).json({ error: 'Missing roomId.' });
    }
    const buf = Buffer.isBuffer(req.body) ? req.body : null;
    if (!buf || buf.length === 0) {
      return res.status(400).json({ error: 'Empty audio payload.' });
    }
    const room = getOrCreateRelayRoom(roomId);
    if (!room) {
      return res.status(503).json({ error: 'Relay capacity reached.' });
    }
    const now = Date.now();
    room.audioSeq += 1;
    const rawType = String(req.headers['content-type'] || 'audio/webm').split(';')[0].trim();
    const contentType = rawType.startsWith('audio/') ? rawType : 'audio/webm';
    room.audioChunks.push({
      seq: room.audioSeq,
      buffer: buf,
      contentType,
      timestamp: now,
    });
    if (room.audioChunks.length > 4) {
      room.audioChunks.splice(0, room.audioChunks.length - 4);
    }
    room.updatedAt = now;
    return res.json({ ok: true, seq: room.audioSeq, bytes: buf.length });
  }
);

app.get('/api/live/relay/audio/latest', (req: Request, res: Response) => {
  const roomId = getSafeRoomId(req.query.roomId);
  if (!roomId) {
    return res.status(400).json({ error: 'Missing roomId.' });
  }
  const room = relayRooms.get(roomId);
  if (!room || room.audioChunks.length === 0) {
    return res.status(204).end();
  }
  const since = Number(req.query.since || 0);
  const now = Date.now();
  const nextChunk = room.audioChunks.find(
    (c) => c.seq > since && now - c.timestamp <= RELAY_AUDIO_STALE_MS
  );
  if (!nextChunk) {
    return res.status(204).end();
  }
  res.setHeader('Cache-Control', 'no-store');
  return res.json({
    seq: nextChunk.seq,
    mimeType: nextChunk.contentType,
    timestamp: nextChunk.timestamp,
    base64: nextChunk.buffer.toString('base64'),
  });
});

app.post('/api/live/relay/clear', (req: Request, res: Response) => {
  const actor = resolveRelayActor(req);
  if (actor.role !== 'teacher' && actor.role !== 'admin') {
    return res.status(403).json({ error: 'Only teachers can clear live relay buffers.' });
  }
  const roomId = getSafeRoomId(req.query.roomId || req.body?.roomId);
  if (!roomId) {
    return res.status(400).json({ error: 'Missing roomId.' });
  }
  relayRooms.delete(roomId);
  return res.json({ ok: true });
});

// Ensure unhandled API errors (including malformed JSON bodies) always return clean JSON
app.use('/api', (err: any, _req: Request, res: Response, _next: any) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, error: 'Invalid JSON request payload.' });
  }
  console.error('Unhandled API error:', err);
  if (res.headersSent) return;
  return res.status(err?.status || 500).json({
    success: false,
    error: 'Authentication or server error occurred. Please try again.',
  });
});

// Serve empty 204 for legacy /favicon.ico requests (SVG favicon is declared in index.html)
app.get('/favicon.ico', (_req: Request, res: Response) => {
  res.status(204).end();
});

// Full-stack Vite mounting
async function startServer() {
  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const isHmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: !isHmrDisabled,
        ws: isHmrDisabled ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get(/.*/, (_req: Request, res: Response) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  backupManager.startScheduled(Number(process.env.BACKUP_INTERVAL_MINUTES) || 60);

  httpServer.listen(PORT, '0.0.0.0', () => {
    logger.info('server_started', {
      port: PORT,
      nodeEnv: process.env.NODE_ENV || 'development',
      cacheMode: cacheService.getMode(),
      compression: 'brotli',
    });
  });

  // Graceful shutdown for zero-downtime horizontal scaling / container deploys
  const shutdown = (signal: string) => {
    logger.info('server_shutdown_started', { signal });
    backupManager.stop();
    httpServer.close(() => {
      void cacheService.close().finally(() => {
        logger.info('server_shutdown_complete', { signal });
        process.exit(0);
      });
    });
    setTimeout(() => process.exit(0), 8000).unref?.();
  };
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
}

startServer().catch((err) => {
  logger.error('server_start_failed', { error: err?.message || String(err) });
});
