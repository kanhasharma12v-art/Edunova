import express from 'express';
import type { Request, Response } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  TeacherAssignment,
  TeacherAssignmentPermissions,
  TeacherAssignmentStatus,
  TeacherRoleType,
  TeacherProfileRecord,
  AssignmentAuditEntry,
  AssignmentDashboardStats,
  NotificationItem,
  Doubt,
  Solution,
  LiveClass,
} from '../src/types/index.ts';

export function canStudentDeleteDoubt(doubtStudentId: string | undefined | null, requesterStudentId: string | undefined | null): boolean {
  const ownerId = String(doubtStudentId || '').trim();
  const requesterId = String(requesterStudentId || '').trim();
  if (!ownerId || !requesterId) return false;
  if (ownerId === requesterId) return true;
  const isDemoRequester = requesterId === 'student-demo-101' || requesterId === 'student-user';
  const isDemoOwner = ownerId === 'student-demo-101' || ownerId === 'student-user';
  return isDemoRequester && isDemoOwner;
}

export interface ServerSessionRef {
  token: string;
  role: 'teacher' | 'admin';
  displayName: string;
  email: string;
  uid: string;
  createdAt: number;
  expiresAt: number;
  activeAssignmentId?: string | null;
}

interface StoredTeacherAssignment extends TeacherAssignment {
  codeSalt: string;
  codeHash: string;
  codeLookup?: string;
}

interface StoredTeacherAccount {
  id: string;
  displayName: string;
  email: string;
  createdAt: string;
  lastActiveAt?: string | null;
}

interface AssignmentStoreSchema {
  teachers: StoredTeacherAccount[];
  assignments: StoredTeacherAssignment[];
  doubts: Doubt[];
  solutions: Solution[];
  notifications: NotificationItem[];
  auditLogs: AssignmentAuditEntry[];
  permissionVersion: number;
  updatedAt: string;
}

const DEFAULT_PERMISSIONS: TeacherAssignmentPermissions = {
  canManageDoubts: true,
  canScheduleClasses: true,
  canStartLive: true,
  canManageMaterials: true,
  canViewAttendance: true,
  canViewProgress: true,
  canManageRecordings: true,
};

const VALID_SUBJECTS: Record<string, string> = {
  physics: 'Physics',
  chemistry: 'Chemistry',
  mathematics: 'Mathematics',
  maths: 'Mathematics',
  math: 'Mathematics',
  biology: 'Biology',
};

const SUBJECT_CANONICAL_ID: Record<string, string> = {
  physics: 'physics',
  chemistry: 'chemistry',
  mathematics: 'mathematics',
  maths: 'mathematics',
  math: 'mathematics',
  biology: 'biology',
};

const VALID_CLASSES = ['Class 9', 'Class 10', 'Class 11', 'Class 12'];
const VALID_STREAMS = ['PCM', 'PCB', 'PCMB'];
const VALID_ROLES: TeacherRoleType[] = ['primary', 'secondary', 'substitute'];
const VALID_STATUSES: TeacherAssignmentStatus[] = ['active', 'inactive', 'suspended', 'revoked'];

const MAX_CODE_VERIFY_ATTEMPTS = 5;
const CODE_LOCKOUT_MS = 5 * 60 * 1000;
const CODE_WINDOW_MS = 10 * 60 * 1000;

interface CodeRateEntry {
  attempts: number;
  lockedUntil: number;
  lastAttempt: number;
}

function normalizeCode(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, '')
    .toUpperCase();
}

function maskCode(raw: string): string {
  const norm = normalizeCode(raw);
  if (norm.length <= 4) return '••••';
  return `••••-${norm.slice(-4)}`;
}

function computeLookupHash(raw: string): string {
  return crypto.createHash('sha256').update(`edunova-code-v1:${normalizeCode(raw)}`).digest('hex');
}

function hashAccessCode(raw: string, salt: string): string {
  const normalized = normalizeCode(raw);
  return crypto.scryptSync(normalized, salt, 64).toString('hex');
}

function verifyHash(raw: string, salt: string, storedHash: string): boolean {
  try {
    const computed = hashAccessCode(raw, salt);
    const a = Buffer.from(computed, 'hex');
    const b = Buffer.from(storedHash, 'hex');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function generateSecureAssignmentCode(subjectId = 'GEN'): string {
  const prefix = subjectId.slice(0, 3).toUpperCase().replace(/[^A-Z]/g, 'X') || 'EDU';
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let part1 = '';
  let part2 = '';
  for (let i = 0; i < 4; i++) {
    part1 += alphabet[bytes[i] % alphabet.length];
    part2 += alphabet[bytes[i + 4] % alphabet.length];
  }
  return `${prefix}-${part1}-${part2}`;
}

function stripSecrets(assignment: StoredTeacherAssignment): TeacherAssignment {
  const { codeSalt: _s, codeHash: _h, codeLookup: _l, ...safe } = assignment;
  return safe;
}

function isExpired(assignment: Pick<TeacherAssignment, 'expiresAt'>): boolean {
  if (!assignment.expiresAt) return false;
  const ts = Date.parse(assignment.expiresAt);
  if (Number.isNaN(ts)) return false;
  return ts <= Date.now();
}

function isActiveAndValid(assignment: StoredTeacherAssignment): boolean {
  return assignment.status === 'active' && !isExpired(assignment);
}

function normalizeSubjectId(raw: string): string {
  const k = String(raw || '').trim().toLowerCase();
  return SUBJECT_CANONICAL_ID[k] || k;
}

function normalizeSubjectName(raw: string): string {
  const id = normalizeSubjectId(raw);
  return VALID_SUBJECTS[id] || String(raw || '').trim();
}

function normalizeClassLevel(raw: string): string {
  const s = String(raw || '').trim();
  if (/^\d+$/.test(s)) return `Class ${s}`;
  return s;
}

function slugifyId(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40) || `item_${crypto.randomBytes(3).toString('hex')}`
  );
}

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string') {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || '127.0.0.1';
}

function parseBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const t = authHeader.slice(7).trim();
    if (t) return t;
  }
  return null;
}

function sanitizePermissions(raw: any): TeacherAssignmentPermissions {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    canManageDoubts: typeof src.canManageDoubts === 'boolean' ? src.canManageDoubts : DEFAULT_PERMISSIONS.canManageDoubts,
    canScheduleClasses: typeof src.canScheduleClasses === 'boolean' ? src.canScheduleClasses : DEFAULT_PERMISSIONS.canScheduleClasses,
    canStartLive: typeof src.canStartLive === 'boolean' ? src.canStartLive : DEFAULT_PERMISSIONS.canStartLive,
    canManageMaterials: typeof src.canManageMaterials === 'boolean' ? src.canManageMaterials : DEFAULT_PERMISSIONS.canManageMaterials,
    canViewAttendance: typeof src.canViewAttendance === 'boolean' ? src.canViewAttendance : DEFAULT_PERMISSIONS.canViewAttendance,
    canViewProgress: typeof src.canViewProgress === 'boolean' ? src.canViewProgress : DEFAULT_PERMISSIONS.canViewProgress,
    canManageRecordings: typeof src.canManageRecordings === 'boolean' ? src.canManageRecordings : DEFAULT_PERMISSIONS.canManageRecordings,
  };
}

function matchesDoubtScope(assignment: StoredTeacherAssignment, doubt: Doubt): boolean {
  if (!isActiveAndValid(assignment)) return false;
  if (normalizeSubjectId(assignment.subjectId) !== normalizeSubjectId(doubt.subjectId)) {
    return false;
  }
  const targetClasses = Array.isArray(doubt.classLevels) && doubt.classLevels.length > 0
    ? doubt.classLevels.map((c) => normalizeClassLevel(c).toLowerCase())
    : doubt.classLevel
      ? [normalizeClassLevel(doubt.classLevel).toLowerCase()]
      : [];
  if (targetClasses.length === 0) {
    return false;
  }
  const assignClass = normalizeClassLevel(assignment.classLevel).toLowerCase();
  if (!targetClasses.includes('all') && !targetClasses.includes('all classes') && !targetClasses.includes(assignClass)) {
    return false;
  }
  if (doubt.batchId && doubt.batchId.trim() && assignment.batchId.trim()) {
    const dBatch = doubt.batchId.trim().toLowerCase();
    const aBatch = assignment.batchId.trim().toLowerCase();
    if (dBatch !== 'all' && aBatch !== 'all' && dBatch !== aBatch) {
      return false;
    }
  }
  return true;
}

function matchesClassScope(assignment: TeacherAssignment, liveClass: LiveClass): boolean {
  if (normalizeSubjectId(assignment.subjectId) !== normalizeSubjectId(liveClass.subjectId)) {
    return false;
  }
  if (normalizeClassLevel(assignment.classLevel) !== normalizeClassLevel(liveClass.classLevel)) {
    return false;
  }
  if (liveClass.batchId && assignment.batchId) {
    const cBatch = liveClass.batchId.trim().toLowerCase();
    const aBatch = assignment.batchId.trim().toLowerCase();
    if (cBatch !== 'all' && aBatch !== 'all' && cBatch !== aBatch) {
      return false;
    }
  }
  return true;
}

function hasScheduleConflict(
  existingClasses: LiveClass[],
  candidate: {
    teacherId: string;
    classLevel: string;
    batchId: string;
    subjectId: string;
    scheduledStartAt: string;
    expectedDurationMinutes: number;
    title: string;
    excludeClassId?: string;
  }
): { conflict: boolean; reason?: string } {
  const startMs = Date.parse(candidate.scheduledStartAt);
  if (Number.isNaN(startMs)) return { conflict: false };
  const endMs = startMs + Math.max(15, candidate.expectedDurationMinutes || 60) * 60 * 1000;
  const candTitle = candidate.title.trim().toLowerCase();

  for (const cls of existingClasses) {
    if (candidate.excludeClassId && cls.id === candidate.excludeClassId) continue;
    if (cls.status === 'CANCELLED' || cls.status === 'ENDED') continue;

    const cStart = Date.parse(cls.scheduledStartAt);
    if (Number.isNaN(cStart)) continue;
    const cEnd = cStart + Math.max(15, cls.expectedDurationMinutes || 60) * 60 * 1000;
    const overlaps = startMs < cEnd && endMs > cStart;

    if (overlaps && cls.teacherId === candidate.teacherId) {
      return {
        conflict: true,
        reason: `Schedule conflict: you already have "${cls.title}" scheduled during this time window.`,
      };
    }

    const sameCohort =
      normalizeClassLevel(cls.classLevel) === normalizeClassLevel(candidate.classLevel) &&
      (cls.batchId || '').trim().toLowerCase() === candidate.batchId.trim().toLowerCase() &&
      normalizeSubjectId(cls.subjectId) === normalizeSubjectId(candidate.subjectId);

    if (sameCohort && cls.title.trim().toLowerCase() === candTitle && Math.abs(cStart - startMs) < 24 * 60 * 60 * 1000) {
      return {
        conflict: true,
        reason: `Duplicate class: "${cls.title}" is already scheduled for ${candidate.classLevel} (${candidate.batchId}).`,
      };
    }

    if (sameCohort && overlaps) {
      return {
        conflict: true,
        reason: `Batch conflict: "${cls.title}" is already scheduled for ${candidate.classLevel} (${candidate.batchId}) at this time.`,
      };
    }
  }
  return { conflict: false };
}

export interface RegisterTeacherAssignmentDeps {
  app: express.Express;
  dataDir: string;
  activeSessions: Map<string, ServerSessionRef>;
  serverLiveClasses: LiveClass[];
  sessionTtlMs: number;
  matchesExternalCode?: (rawCode: string) => Promise<boolean> | boolean;
  onLiveClassesMutated?: () => void;
  onSessionsMutated?: () => void;
  verifyStudentRequester?: (req: Request) => Promise<{ ok: boolean; uid?: string }>;
}

export interface TeacherUnifiedVerifyResult {
  matched: boolean;
  ok: boolean;
  status?: number;
  error?: string;
  codeStatus?: string;
  token?: string;
  userProfile?: Record<string, unknown>;
  assignments?: TeacherAssignment[];
  activeAssignmentId?: string | null;
  permissionStatus?: 'active' | 'unassigned' | 'suspended' | 'revoked' | 'expired';
  permissionVersion?: number;
}

export interface TeacherAssignmentService {
  enforceTeacherClassSchedule: (
    req: Request,
    classData: any
  ) => { allowed: boolean; status?: number; error?: string; enforcedData?: any; assignment?: TeacherAssignment };
  recordClassScheduledAudit: (cls: LiveClass, actor: { uid: string; name: string; role: string }) => void;
  getActiveAssignmentsForTeacher: (teacherId: string) => TeacherAssignment[];
  getTeacherPermissionSnapshot: (teacherId: string) => {
    permissionStatus: 'active' | 'unassigned' | 'suspended' | 'revoked' | 'expired';
    assignments: TeacherAssignment[];
    permissionVersion: number;
  };
  findActiveTeacherByEmail: (email: string) => { id: string; name: string } | null;
  hasMatchingCode: (rawCode: string) => boolean;
  verifyTeacherCodeForLogin: (rawCode: string, ip?: string) => TeacherUnifiedVerifyResult;
  purgeFullyDeletedDoubts: (maxAgeMs?: number) => { purgedDoubts: number; purgedSolutions: number };
}

export function registerTeacherAssignmentSystem(deps: RegisterTeacherAssignmentDeps): TeacherAssignmentService {
  const {
    app,
    dataDir,
    activeSessions,
    serverLiveClasses,
    verifyStudentRequester,
    sessionTtlMs,
    matchesExternalCode,
    onLiveClassesMutated,
    onSessionsMutated,
  } = deps;

  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  const storePath = path.join(dataDir, 'teacher_assignments_store.json');

  const codeRateLimits = new Map<string, CodeRateEntry>();

  function createEmptyStore(): AssignmentStoreSchema {
    return {
      teachers: [],
      assignments: [],
      doubts: [],
      solutions: [],
      notifications: [],
      auditLogs: [],
      permissionVersion: 1,
      updatedAt: new Date().toISOString(),
    };
  }

  function loadStore(): AssignmentStoreSchema {
    try {
      if (fs.existsSync(storePath)) {
        const raw = fs.readFileSync(storePath, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return {
            teachers: Array.isArray(parsed.teachers) ? parsed.teachers : [],
            assignments: Array.isArray(parsed.assignments) ? parsed.assignments : [],
            doubts: Array.isArray(parsed.doubts) ? parsed.doubts : [],
            solutions: Array.isArray(parsed.solutions) ? parsed.solutions : [],
            notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
            auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
            permissionVersion: Number(parsed.permissionVersion) || 1,
            updatedAt: parsed.updatedAt || new Date().toISOString(),
          };
        }
      }
    } catch (err) {
      console.warn('Teacher assignment store load notice, starting clean:', err);
    }
    return createEmptyStore();
  }

  let store: AssignmentStoreSchema = loadStore();

  function saveStore(): void {
    const tmp = `${storePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
    try {
      store.updatedAt = new Date().toISOString();
      fs.writeFileSync(tmp, JSON.stringify(store), 'utf8');
      fs.renameSync(tmp, storePath);
    } catch (err) {
      try {
        if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
      } catch {}
      console.error('Failed to persist teacher assignments store:', err);
    }
  }

  function bumpPermissionVersion(): void {
    store.permissionVersion = (store.permissionVersion || 1) + 1;
  }

  function addAudit(entry: Omit<AssignmentAuditEntry, 'id' | 'createdAt'>): void {
    const safeEntry: AssignmentAuditEntry = {
      id: `aud_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      ...entry,
      details: String(entry.details || '').slice(0, 600),
      createdAt: new Date().toISOString(),
    };
    store.auditLogs.unshift(safeEntry);
    if (store.auditLogs.length > 500) {
      store.auditLogs = store.auditLogs.slice(0, 500);
    }
  }

  function addNotification(notif: Omit<NotificationItem, 'id' | 'createdAt' | 'read'>): void {
    // Deduplicate identical recent alerts within 60 seconds
    const now = Date.now();
    const duplicate = store.notifications.some(
      (n) =>
        n.userId === notif.userId &&
        n.type === notif.type &&
        n.relatedId === notif.relatedId &&
        now - Date.parse(n.createdAt) < 60_000
    );
    if (duplicate) return;

    store.notifications.unshift({
      id: `notif_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      ...notif,
      read: false,
      createdAt: new Date().toISOString(),
    });
    if (store.notifications.length > 600) {
      store.notifications = store.notifications.slice(0, 600);
    }
  }

  function upsertTeacherAccount(id: string, displayName: string, email: string): StoredTeacherAccount {
    let existing = store.teachers.find(
      (t) => t.id === id || (email && t.email.toLowerCase() === email.toLowerCase())
    );
    if (!existing) {
      existing = {
        id,
        displayName: displayName.trim() || 'Faculty Educator',
        email: email.trim().toLowerCase() || `${slugifyId(displayName)}@edunova.edu`,
        createdAt: new Date().toISOString(),
        lastActiveAt: null,
      };
      store.teachers.push(existing);
    } else {
      if (displayName.trim()) existing.displayName = displayName.trim();
      if (email.trim()) existing.email = email.trim().toLowerCase();
    }
    return existing;
  }

  function getSession(req: Request): ServerSessionRef | null {
    const token = parseBearerToken(req);
    if (!token) return null;
    const sess = activeSessions.get(token);
    if (!sess) return null;
    if (sess.expiresAt <= Date.now()) {
      activeSessions.delete(token);
      return null;
    }
    return sess;
  }

  function requireAdmin(req: Request, res: Response): ServerSessionRef | null {
    const sess = getSession(req);
    if (!sess) {
      res.status(401).json({ error: 'Authentication required. Please sign in as Admin.' });
      return null;
    }
    if (sess.role !== 'admin') {
      addAudit({
        action: 'access_denied',
        actorId: sess.uid,
        actorName: sess.displayName,
        actorRole: sess.role,
        details: `Non-admin attempted admin endpoint ${req.method} ${req.path}`,
      });
      saveStore();
      res.status(403).json({ error: 'Access denied. Admin privileges required.' });
      return null;
    }
    return sess;
  }

  function requireTeacherOrAdmin(req: Request, res: Response): ServerSessionRef | null {
    const sess = getSession(req);
    if (!sess) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return null;
    }
    if (sess.role !== 'teacher' && sess.role !== 'admin') {
      res.status(403).json({ error: 'Access denied. Faculty authorization required.' });
      return null;
    }
    return sess;
  }

  function getTeacherPermissionSnapshot(teacherId: string) {
    const mine = store.assignments.filter((a) => a.teacherId === teacherId);
    const active = mine.filter((a) => isActiveAndValid(a)).map(stripSecrets);
    if (active.length > 0) {
      return { permissionStatus: 'active' as const, assignments: active, permissionVersion: store.permissionVersion };
    }
    if (mine.length === 0) {
      return { permissionStatus: 'unassigned' as const, assignments: [], permissionVersion: store.permissionVersion };
    }
    if (mine.some((a) => a.status === 'suspended')) {
      return { permissionStatus: 'suspended' as const, assignments: [], permissionVersion: store.permissionVersion };
    }
    if (mine.some((a) => a.status === 'active' && isExpired(a))) {
      return { permissionStatus: 'expired' as const, assignments: [], permissionVersion: store.permissionVersion };
    }
    return { permissionStatus: 'revoked' as const, assignments: [], permissionVersion: store.permissionVersion };
  }

  function getActiveAssignmentsForTeacher(teacherId: string): TeacherAssignment[] {
    return store.assignments.filter((a) => a.teacherId === teacherId && isActiveAndValid(a)).map(stripSecrets);
  }

  function resolveAuthorizedAssignment(
    sess: ServerSessionRef,
    requestedAssignmentId?: string | null,
    requiredPermission?: keyof TeacherAssignmentPermissions
  ): { ok: boolean; status?: number; error?: string; assignment?: StoredTeacherAssignment } {
    if (sess.role === 'admin') {
      if (requestedAssignmentId) {
        const found = store.assignments.find((a) => a.id === requestedAssignmentId);
        if (found) return { ok: true, assignment: found };
      }
      return { ok: true };
    }

    const mine = store.assignments.filter((a) => a.teacherId === sess.uid);
    if (mine.length === 0) {
      return {
        ok: false,
        status: 403,
        error: 'Access denied. No active teacher assignment linked to your account.',
      };
    }

    const targetId = requestedAssignmentId || sess.activeAssignmentId || null;
    let chosen: StoredTeacherAssignment | undefined;

    if (targetId) {
      chosen = store.assignments.find((a) => a.id === targetId);
      if (!chosen || chosen.teacherId !== sess.uid) {
        return {
          ok: false,
          status: 403,
          error: 'Access denied. You are not authorized to access that subject assignment.',
        };
      }
    } else {
      chosen = mine.find((a) => isActiveAndValid(a));
    }

    if (!chosen) {
      const snap = getTeacherPermissionSnapshot(sess.uid);
      const reasonMap: Record<string, string> = {
        suspended: 'Your teacher assignment has been suspended by the administrator.',
        revoked: 'Your teacher assignment has been revoked. Please contact the administrator.',
        expired: 'Your teacher assignment has expired. Please enter a renewed assignment code.',
        unassigned: 'No active subject assignment found for your account.',
      };
      return {
        ok: false,
        status: 403,
        error: reasonMap[snap.permissionStatus] || 'Access denied.',
      };
    }

    if (chosen.status !== 'active') {
      return {
        ok: false,
        status: 403,
        error:
          chosen.status === 'suspended'
            ? 'Your assignment is currently suspended by the administrator.'
            : 'Your assignment is no longer active. Please contact the administrator.',
      };
    }

    if (isExpired(chosen)) {
      return {
        ok: false,
        status: 403,
        error: 'Your assignment has expired. Please request a renewed assignment code from Admin.',
      };
    }

    if (requiredPermission && !chosen.permissions[requiredPermission]) {
      return {
        ok: false,
        status: 403,
        error: `Access denied. Permission "${requiredPermission}" is disabled for this assignment.`,
      };
    }

    chosen.lastActiveAt = new Date().toISOString();
    const acct = store.teachers.find((t) => t.id === sess.uid);
    if (acct) acct.lastActiveAt = chosen.lastActiveAt;

    return { ok: true, assignment: chosen };
  }

  function hasMatchingCode(rawCode: string): boolean {
    const normalized = normalizeCode(rawCode);
    if (!normalized) return false;
    const lookup = computeLookupHash(normalized);
    for (const a of store.assignments) {
      if (a.status === 'revoked') continue;
      if (a.codeLookup && a.codeLookup !== lookup) continue;
      if (verifyHash(normalized, a.codeSalt, a.codeHash)) {
        if (!a.codeLookup) {
          a.codeLookup = lookup;
          saveStore();
        }
        return true;
      }
    }
    return false;
  }

  function isCodeUnique(rawCode: string, excludeAssignmentId?: string, allowSameTeacherId?: string): boolean {
    const normalized = normalizeCode(rawCode);
    const lookup = computeLookupHash(normalized);
    for (const a of store.assignments) {
      if (excludeAssignmentId && a.id === excludeAssignmentId) continue;
      if (a.status === 'revoked') continue;
      if (allowSameTeacherId && a.teacherId === allowSameTeacherId) continue;
      if (a.codeLookup && a.codeLookup !== lookup) continue;
      if (verifyHash(normalized, a.codeSalt, a.codeHash)) {
        return false;
      }
    }
    return true;
  }

  function checkCodeRateLimit(ip: string): { locked: boolean; retryAfterSeconds: number } {
    const now = Date.now();
    const rec = codeRateLimits.get(ip);
    if (!rec) return { locked: false, retryAfterSeconds: 0 };
    if (rec.lockedUntil > now) {
      return { locked: true, retryAfterSeconds: Math.ceil((rec.lockedUntil - now) / 1000) };
    }
    if ((rec.lockedUntil > 0 && rec.lockedUntil <= now) || now - rec.lastAttempt > CODE_WINDOW_MS) {
      codeRateLimits.delete(ip);
      return { locked: false, retryAfterSeconds: 0 };
    }
    return { locked: false, retryAfterSeconds: 0 };
  }

  function recordCodeFailure(ip: string): { locked: boolean; remainingAttempts: number; retryAfterSeconds: number } {
    const now = Date.now();
    const rec = codeRateLimits.get(ip) || { attempts: 0, lockedUntil: 0, lastAttempt: now };
    rec.attempts += 1;
    rec.lastAttempt = now;
    if (rec.attempts >= MAX_CODE_VERIFY_ATTEMPTS) {
      rec.lockedUntil = now + CODE_LOCKOUT_MS;
      codeRateLimits.set(ip, rec);
      return { locked: true, remainingAttempts: 0, retryAfterSeconds: Math.ceil(CODE_LOCKOUT_MS / 1000) };
    }
    codeRateLimits.set(ip, rec);
    return { locked: false, remainingAttempts: MAX_CODE_VERIFY_ATTEMPTS - rec.attempts, retryAfterSeconds: 0 };
  }

  function computeStats(): AssignmentDashboardStats {
    const subjectWiseTeacherCount: Record<string, number> = {
      Physics: 0,
      Chemistry: 0,
      Mathematics: 0,
      Biology: 0,
    };
    const classWiseTeacherCount: Record<string, number> = {
      'Class 9': 0,
      'Class 10': 0,
      'Class 11': 0,
      'Class 12': 0,
    };

    const teacherIds = new Set<string>(store.teachers.map((t) => t.id));
    for (const a of store.assignments) teacherIds.add(a.teacherId);

    let activeTeachers = 0;
    let unassignedTeachers = 0;
    let suspendedTeachers = 0;

    for (const tid of teacherIds) {
      const mine = store.assignments.filter((a) => a.teacherId === tid);
      if (mine.some((a) => isActiveAndValid(a))) {
        activeTeachers += 1;
      } else if (mine.some((a) => a.status === 'suspended')) {
        suspendedTeachers += 1;
      } else {
        unassignedTeachers += 1;
      }
    }

    const activeAssignments = store.assignments.filter((a) => isActiveAndValid(a));
    const suspendedAssignments = store.assignments.filter((a) => a.status === 'suspended').length;
    const revokedAssignments = store.assignments.filter((a) => a.status === 'revoked').length;

    const subjectTeacherSets = new Map<string, Set<string>>();
    const classTeacherSets = new Map<string, Set<string>>();

    for (const a of activeAssignments) {
      if (!subjectTeacherSets.has(a.subjectName)) subjectTeacherSets.set(a.subjectName, new Set());
      subjectTeacherSets.get(a.subjectName)!.add(a.teacherId);

      if (!classTeacherSets.has(a.classLevel)) classTeacherSets.set(a.classLevel, new Set());
      classTeacherSets.get(a.classLevel)!.add(a.teacherId);
    }

    for (const [subj, set] of subjectTeacherSets.entries()) {
      subjectWiseTeacherCount[subj] = set.size;
    }
    for (const [cls, set] of classTeacherSets.entries()) {
      classWiseTeacherCount[cls] = set.size;
    }

    const pendingUnassignedDoubts = store.doubts.filter(
      (d) => d.status === 'pending' && d.assignmentStatus === 'unassigned_queue'
    ).length;

    const upcomingClassesCount = serverLiveClasses.filter((c) => c.status === 'SCHEDULED' || c.status === 'LIVE').length;

    return {
      totalTeachers: teacherIds.size,
      activeTeachers,
      unassignedTeachers,
      suspendedTeachers,
      totalAssignments: store.assignments.length,
      activeAssignments: activeAssignments.length,
      suspendedAssignments,
      revokedAssignments,
      pendingUnassignedDoubts,
      upcomingClassesCount,
      subjectWiseTeacherCount,
      classWiseTeacherCount,
    };
  }

  function buildTeacherProfiles(): TeacherProfileRecord[] {
    const map = new Map<string, TeacherProfileRecord>();
    for (const t of store.teachers) {
      const mine = store.assignments.filter((a) => a.teacherId === t.id);
      const active = mine.filter((a) => isActiveAndValid(a));
      const status: TeacherProfileRecord['status'] =
        active.length > 0 ? 'active' : mine.some((a) => a.status === 'suspended') ? 'suspended' : 'unassigned';
      map.set(t.id, {
        id: t.id,
        displayName: t.displayName,
        email: t.email,
        status,
        activeAssignmentsCount: active.length,
        totalAssignmentsCount: mine.length,
        assignedSubjects: Array.from(new Set(active.map((a) => a.subjectName))),
        lastActiveAt: t.lastActiveAt || active[0]?.lastActiveAt || null,
        createdAt: t.createdAt,
      });
    }
    return Array.from(map.values()).sort((a, b) => a.displayName.localeCompare(b.displayName));
  }

  function syncTeacherSessionAssignments(teacherId: string): void {
    const active = store.assignments.filter((a) => a.teacherId === teacherId && isActiveAndValid(a));
    for (const sess of activeSessions.values()) {
      if (sess.role === 'teacher' && sess.uid === teacherId) {
        if (active.length === 0) {
          sess.activeAssignmentId = null;
        } else if (!sess.activeAssignmentId || !active.some((a) => a.id === sess.activeAssignmentId)) {
          sess.activeAssignmentId = active[0].id;
        }
      }
    }
  }

  // ------------------------------------------------------------------
  // ADMIN ROUTES
  // ------------------------------------------------------------------

  // GET /api/admin/assignments — list assignments with filters & stats
  app.get('/api/admin/assignments', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;

    const subjectFilter = String(req.query.subject || '').trim().toLowerCase();
    const classFilter = String(req.query.classLevel || '').trim().toLowerCase();
    const batchFilter = String(req.query.batchId || '').trim().toLowerCase();
    const statusFilter = String(req.query.status || '').trim().toLowerCase();
    const search = String(req.query.search || '').trim().toLowerCase();

    const filtered = store.assignments
      .filter((a) => {
        if (subjectFilter && subjectFilter !== 'all' && normalizeSubjectId(a.subjectId) !== normalizeSubjectId(subjectFilter)) {
          return false;
        }
        if (classFilter && classFilter !== 'all' && a.classLevel.toLowerCase() !== classFilter) {
          return false;
        }
        if (batchFilter && batchFilter !== 'all' && !a.batchId.toLowerCase().includes(batchFilter)) {
          return false;
        }
        if (statusFilter && statusFilter !== 'all') {
          if (statusFilter === 'expired') {
            if (!isExpired(a)) return false;
          } else if (a.status !== statusFilter) {
            return false;
          }
        }
        if (search) {
          const hay = `${a.teacherName} ${a.teacherEmail} ${a.subjectName} ${a.classLevel} ${a.batchId} ${a.stream}`.toLowerCase();
          if (!hay.includes(search)) return false;
        }
        return true;
      })
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
      .map(stripSecrets);

    return res.json({
      assignments: filtered,
      teachers: buildTeacherProfiles(),
      stats: computeStats(),
      unassignedDoubts: store.doubts.filter((d) => d.status === 'pending' && d.assignmentStatus === 'unassigned_queue'),
      permissionVersion: store.permissionVersion,
    });
  });

  // GET /api/admin/teachers
  app.get('/api/admin/teachers', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    return res.json({ teachers: buildTeacherProfiles() });
  });

  // GET /api/admin/assignments/audit-logs — private admin-only logs (no raw codes!)
  app.get('/api/admin/assignments/audit-logs', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    const assignmentId = String(req.query.assignmentId || '').trim();
    const logs = assignmentId
      ? store.auditLogs.filter((l) => l.assignmentId === assignmentId)
      : store.auditLogs;
    return res.json({ logs: logs.slice(0, 200) });
  });

  // POST /api/admin/assignments — create teacher assignment(s) (supports multi-class with one unique code)
  app.post('/api/admin/assignments', async (req: Request, res: Response) => {
    const admin = requireAdmin(req, res);
    if (!admin) return;

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const teacherName = String(body.teacherName || '').trim();
    const teacherEmail = String(body.teacherEmail || '').trim().toLowerCase();
    const subjectId = normalizeSubjectId(body.subjectId || body.subjectName || '');
    const subjectName = normalizeSubjectName(subjectId);

    // Support both single classLevel and multi-select classLevels[]
    const rawClassesInput: string[] = Array.isArray(body.classLevels) && body.classLevels.length > 0
      ? body.classLevels.map((c: unknown) => normalizeClassLevel(String(c || '')))
      : body.classLevel
      ? [normalizeClassLevel(String(body.classLevel))]
      : [];
    const targetClasses = Array.from(new Set(rawClassesInput.filter(Boolean)));

    const streamRaw = String(body.stream || 'PCM').trim().toUpperCase();
    const stream = VALID_STREAMS.includes(streamRaw) ? streamRaw : 'PCM';
    const batchId = String(body.batchId || '').trim();
    const roleType: TeacherRoleType = VALID_ROLES.includes(body.roleType) ? body.roleType : 'primary';
    const status: TeacherAssignmentStatus = VALID_STATUSES.includes(body.status) ? body.status : 'active';
    const singleUse = Boolean(body.singleUse);
    const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 400) : '';
    const expiresAtRaw = body.expiresAt ? String(body.expiresAt).trim() : null;
    const expiresAt = expiresAtRaw && !Number.isNaN(Date.parse(expiresAtRaw)) ? new Date(expiresAtRaw).toISOString() : null;

    if (!teacherName || !subjectId || targetClasses.length === 0 || !batchId) {
      return res.status(400).json({
        error: 'Teacher name, subject, at least one class, and batch are required.',
      });
    }
    if (!VALID_SUBJECTS[subjectId]) {
      return res.status(400).json({ error: 'Please select a valid subject (Physics, Chemistry, Mathematics, or Biology).' });
    }
    const invalidClass = targetClasses.find((c) => !VALID_CLASSES.includes(c));
    if (invalidClass) {
      return res.status(400).json({ error: 'Please select valid classes (Class 9, Class 10, Class 11, or Class 12).' });
    }

    // Create or link teacher account identity BEFORE uniqueness check so same teacher can share one code across classes
    const requestedTeacherId = typeof body.teacherId === 'string' && body.teacherId.trim() ? body.teacherId.trim() : '';
    const existingByEmail = teacherEmail
      ? store.teachers.find((t) => t.email.toLowerCase() === teacherEmail)
      : undefined;
    const teacherId =
      requestedTeacherId ||
      existingByEmail?.id ||
      `teacher_${slugifyId(teacherName)}_${crypto.randomBytes(2).toString('hex')}`;

    // Generate or validate admin-defined access code
    const rawCodeInput = typeof body.accessCode === 'string' ? body.accessCode.trim() : '';
    const plainCode = rawCodeInput ? normalizeCode(rawCodeInput) : generateSecureAssignmentCode(subjectId);

    if (plainCode.length < 6) {
      return res.status(400).json({ error: 'Access code must be at least 6 characters long.' });
    }
    if (!isCodeUnique(plainCode, undefined, teacherId)) {
      return res.status(409).json({
        error: 'This access code is already assigned to another active teacher. Please choose a unique code.',
      });
    }
    if (matchesExternalCode && (await matchesExternalCode(plainCode))) {
      return res.status(409).json({
        error: 'This access code is already in use for another account role. Please choose a unique code.',
      });
    }

    const teacherAccount = upsertTeacherAccount(teacherId, teacherName, teacherEmail || `${slugifyId(teacherName)}@edunova.edu`);
    const nowIso = new Date().toISOString();
    const permissions = sanitizePermissions(body.permissions);

    const createdAssignments: StoredTeacherAssignment[] = [];
    for (const classLevel of targetClasses) {
      const codeSalt = crypto.randomBytes(16).toString('hex');
      const codeHash = hashAccessCode(plainCode, codeSalt);
      const codeLookup = computeLookupHash(plainCode);

      const newAssignment: StoredTeacherAssignment = {
        id: `asgn_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
        teacherId: teacherAccount.id,
        teacherName: teacherAccount.displayName,
        teacherEmail: teacherAccount.email,
        subjectId,
        subjectName,
        classLevel,
        stream,
        batchId,
        status,
        roleType,
        permissions: { ...permissions },
        singleUse,
        isUsed: false,
        usedAt: null,
        usedByTeacherId: null,
        expiresAt,
        lastActiveAt: null,
        assignedAt: nowIso,
        updatedAt: nowIso,
        createdBy: admin.email || admin.displayName,
        codeSalt,
        codeHash,
        codeLookup,
        codeMasked: maskCode(plainCode),
        version: 1,
        notes,
      };

      store.assignments.unshift(newAssignment);
      createdAssignments.push(newAssignment);

      addAudit({
        action: 'assignment_created',
        actorId: admin.uid,
        actorName: admin.displayName,
        actorRole: admin.role,
        teacherId: teacherAccount.id,
        teacherName: teacherAccount.displayName,
        assignmentId: newAssignment.id,
        subjectName,
        classLevel,
        batchId,
        details: `Created ${roleType} assignment for ${teacherAccount.displayName} → ${subjectName}, ${classLevel} ${stream}, ${batchId} (${status}). Code stored securely as salted hash.`,
      });
    }

    bumpPermissionVersion();
    syncTeacherSessionAssignments(teacherAccount.id);

    const classesLabel = targetClasses.join(', ');
    addNotification({
      userId: teacherAccount.id,
      type: 'assignment_created',
      title: `Assigned to ${subjectName}`,
      message: `Admin assigned you to ${subjectName} (${classesLabel} • ${stream} • ${batchId}). Verify your assignment code to access your dashboard.`,
      relatedId: createdAssignments[0].id,
      subjectId,
      classLevel: targetClasses[0],
      batchId,
    });

    saveStore();

    return res.status(201).json({
      success: true,
      assignment: stripSecrets(createdAssignments[0]),
      assignments: createdAssignments.map(stripSecrets),
      // Plaintext code returned ONLY ONCE on creation so admin can copy/share securely
      issuedAccessCode: plainCode,
      message:
        createdAssignments.length > 1
          ? `Assigned ${teacherAccount.displayName} to ${subjectName} across ${createdAssignments.length} classes (${classesLabel}). Copy the single access code now.`
          : `Assignment created for ${teacherAccount.displayName} (${subjectName} · ${classesLabel}). Copy the access code now — it will not be shown again.`,
    });
  });

  // PATCH /api/admin/assignments/:id — edit subject/class/batch/stream/permissions/status/expiry/role
  app.patch('/api/admin/assignments/:id', (req: Request, res: Response) => {
    const admin = requireAdmin(req, res);
    if (!admin) return;

    const id = req.params.id;
    const target = store.assignments.find((a) => a.id === id);
    if (!target) {
      return res.status(404).json({ error: 'Assignment not found.' });
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const prevSubject = target.subjectName;
    const prevClass = target.classLevel;
    const prevBatch = target.batchId;
    const prevStatus = target.status;

    if (typeof body.teacherName === 'string' && body.teacherName.trim()) {
      target.teacherName = body.teacherName.trim();
      const acct = store.teachers.find((t) => t.id === target.teacherId);
      if (acct) acct.displayName = target.teacherName;
    }
    if (typeof body.teacherEmail === 'string' && body.teacherEmail.trim()) {
      target.teacherEmail = body.teacherEmail.trim().toLowerCase();
    }
    if (body.subjectId || body.subjectName) {
      const nextSubId = normalizeSubjectId(body.subjectId || body.subjectName);
      if (!VALID_SUBJECTS[nextSubId]) {
        return res.status(400).json({ error: 'Invalid subject specified.' });
      }
      target.subjectId = nextSubId;
      target.subjectName = normalizeSubjectName(nextSubId);
    }
    if (body.classLevel) {
      const nextCls = normalizeClassLevel(body.classLevel);
      if (!VALID_CLASSES.includes(nextCls)) {
        return res.status(400).json({ error: 'Invalid class level specified.' });
      }
      target.classLevel = nextCls;
    }
    if (body.stream && VALID_STREAMS.includes(String(body.stream).toUpperCase())) {
      target.stream = String(body.stream).toUpperCase();
    }
    if (typeof body.batchId === 'string' && body.batchId.trim()) {
      target.batchId = body.batchId.trim();
    }
    if (body.roleType && VALID_ROLES.includes(body.roleType)) {
      target.roleType = body.roleType;
    }
    if (body.status && VALID_STATUSES.includes(body.status)) {
      target.status = body.status;
    }
    if (typeof body.singleUse === 'boolean') {
      target.singleUse = body.singleUse;
    }
    if (body.expiresAt === null || body.expiresAt === '') {
      target.expiresAt = null;
    } else if (typeof body.expiresAt === 'string' && !Number.isNaN(Date.parse(body.expiresAt))) {
      target.expiresAt = new Date(body.expiresAt).toISOString();
    }
    if (body.permissions && typeof body.permissions === 'object') {
      target.permissions = sanitizePermissions({ ...target.permissions, ...body.permissions });
    }
    if (typeof body.notes === 'string') {
      target.notes = body.notes.trim().slice(0, 400);
    }

    target.version = (target.version || 1) + 1;
    target.updatedAt = new Date().toISOString();
    bumpPermissionVersion();
    syncTeacherSessionAssignments(target.teacherId);

    const subjectChanged =
      prevSubject !== target.subjectName || prevClass !== target.classLevel || prevBatch !== target.batchId;

    addNotification({
      userId: target.teacherId,
      type:
        target.status === 'suspended'
          ? 'assignment_suspended'
          : target.status === 'revoked'
          ? 'assignment_revoked'
          : 'assignment_updated',
      title: subjectChanged ? `Assignment Updated: ${target.subjectName}` : 'Teacher Assignment Updated',
      message: subjectChanged
        ? `Your assignment changed to ${target.subjectName} (${target.classLevel} ${target.stream} • ${target.batchId}).`
        : `Your assignment for ${target.subjectName} (${target.classLevel}) was updated (status: ${target.status}).`,
      relatedId: target.id,
      subjectId: target.subjectId,
      classLevel: target.classLevel,
      batchId: target.batchId,
    });

    addAudit({
      action: subjectChanged
        ? 'subject_changed'
        : prevStatus !== target.status && target.status === 'suspended'
        ? 'assignment_suspended'
        : prevStatus !== target.status && target.status === 'revoked'
        ? 'assignment_revoked'
        : prevStatus !== target.status && target.status === 'active'
        ? 'assignment_reactivated'
        : 'assignment_edited',
      actorId: admin.uid,
      actorName: admin.displayName,
      actorRole: admin.role,
      teacherId: target.teacherId,
      teacherName: target.teacherName,
      assignmentId: target.id,
      subjectName: target.subjectName,
      classLevel: target.classLevel,
      batchId: target.batchId,
      details: subjectChanged
        ? `Changed from ${prevSubject} (${prevClass}, ${prevBatch}) to ${target.subjectName} (${target.classLevel}, ${target.batchId}).`
        : `Updated assignment details/permissions (status: ${prevStatus} → ${target.status}).`,
    });

    saveStore();

    return res.json({
      success: true,
      assignment: stripSecrets(target),
      message: 'Assignment updated and applied immediately.',
    });
  });

  // POST /api/admin/assignments/:id/regenerate-code
  app.post('/api/admin/assignments/:id/regenerate-code', async (req: Request, res: Response) => {
    const admin = requireAdmin(req, res);
    if (!admin) return;

    const target = store.assignments.find((a) => a.id === req.params.id);
    if (!target) return res.status(404).json({ error: 'Assignment not found.' });

    const customCode = typeof req.body?.accessCode === 'string' ? req.body.accessCode.trim() : '';
    const newPlainCode = customCode ? normalizeCode(customCode) : generateSecureAssignmentCode(target.subjectId);

    if (newPlainCode.length < 6) {
      return res.status(400).json({ error: 'Access code must be at least 6 characters.' });
    }
    if (!isCodeUnique(newPlainCode, target.id)) {
      return res.status(409).json({ error: 'That code is already in use by another assignment.' });
    }
    if (matchesExternalCode && (await matchesExternalCode(newPlainCode))) {
      return res.status(409).json({ error: 'That code is already in use for another account role.' });
    }

    const salt = crypto.randomBytes(16).toString('hex');
    target.codeSalt = salt;
    target.codeHash = hashAccessCode(newPlainCode, salt);
    target.codeLookup = computeLookupHash(newPlainCode);
    target.codeMasked = maskCode(newPlainCode);
    target.isUsed = false;
    target.usedAt = null;
    target.usedByTeacherId = null;
    target.version = (target.version || 1) + 1;
    target.updatedAt = new Date().toISOString();
    bumpPermissionVersion();

    addAudit({
      action: 'code_regenerated',
      actorId: admin.uid,
      actorName: admin.displayName,
      actorRole: admin.role,
      teacherId: target.teacherId,
      teacherName: target.teacherName,
      assignmentId: target.id,
      subjectName: target.subjectName,
      classLevel: target.classLevel,
      batchId: target.batchId,
      details: 'Regenerated unique access code (previous code invalidated immediately).',
    });

    saveStore();

    return res.json({
      success: true,
      assignment: stripSecrets(target),
      issuedAccessCode: newPlainCode,
      message: 'New access code generated. Copy it now — the previous code is invalidated.',
    });
  });

  // POST /api/admin/assignments/:id/suspend
  app.post('/api/admin/assignments/:id/suspend', (req: Request, res: Response) => {
    const admin = requireAdmin(req, res);
    if (!admin) return;

    const target = store.assignments.find((a) => a.id === req.params.id);
    if (!target) return res.status(404).json({ error: 'Assignment not found.' });

    target.status = 'suspended';
    target.version = (target.version || 1) + 1;
    target.updatedAt = new Date().toISOString();
    bumpPermissionVersion();
    syncTeacherSessionAssignments(target.teacherId);

    addNotification({
      userId: target.teacherId,
      type: 'assignment_suspended',
      title: `Assignment Suspended: ${target.subjectName}`,
      message: `Your access to ${target.subjectName} (${target.classLevel} • ${target.batchId}) has been temporarily suspended by Admin.`,
      relatedId: target.id,
      subjectId: target.subjectId,
    });

    addAudit({
      action: 'assignment_suspended',
      actorId: admin.uid,
      actorName: admin.displayName,
      actorRole: admin.role,
      teacherId: target.teacherId,
      teacherName: target.teacherName,
      assignmentId: target.id,
      subjectName: target.subjectName,
      classLevel: target.classLevel,
      batchId: target.batchId,
      details: `Suspended access immediately for ${target.teacherName} (${target.subjectName}).`,
    });

    saveStore();
    return res.json({ success: true, assignment: stripSecrets(target), message: 'Assignment suspended immediately.' });
  });

  // POST /api/admin/assignments/:id/revoke
  app.post('/api/admin/assignments/:id/revoke', (req: Request, res: Response) => {
    const admin = requireAdmin(req, res);
    if (!admin) return;

    const target = store.assignments.find((a) => a.id === req.params.id);
    if (!target) return res.status(404).json({ error: 'Assignment not found.' });

    target.status = 'revoked';
    target.version = (target.version || 1) + 1;
    target.updatedAt = new Date().toISOString();
    bumpPermissionVersion();
    syncTeacherSessionAssignments(target.teacherId);

    addNotification({
      userId: target.teacherId,
      type: 'assignment_revoked',
      title: `Assignment Revoked: ${target.subjectName}`,
      message: `Your assignment for ${target.subjectName} (${target.classLevel} • ${target.batchId}) has been revoked by Admin. Please contact your administrator.`,
      relatedId: target.id,
      subjectId: target.subjectId,
    });

    addAudit({
      action: 'assignment_revoked',
      actorId: admin.uid,
      actorName: admin.displayName,
      actorRole: admin.role,
      teacherId: target.teacherId,
      teacherName: target.teacherName,
      assignmentId: target.id,
      subjectName: target.subjectName,
      classLevel: target.classLevel,
      batchId: target.batchId,
      details: `Revoked assignment and access code immediately for ${target.teacherName} (${target.subjectName}).`,
    });

    saveStore();
    return res.json({ success: true, assignment: stripSecrets(target), message: 'Assignment revoked immediately.' });
  });

  // DELETE /api/admin/assignments/:id
  app.delete('/api/admin/assignments/:id', (req: Request, res: Response) => {
    const admin = requireAdmin(req, res);
    if (!admin) return;

    const idx = store.assignments.findIndex((a) => a.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Assignment not found.' });

    const [removed] = store.assignments.splice(idx, 1);
    bumpPermissionVersion();
    syncTeacherSessionAssignments(removed.teacherId);

    addAudit({
      action: 'assignment_deleted',
      actorId: admin.uid,
      actorName: admin.displayName,
      actorRole: admin.role,
      teacherId: removed.teacherId,
      teacherName: removed.teacherName,
      assignmentId: removed.id,
      subjectName: removed.subjectName,
      classLevel: removed.classLevel,
      batchId: removed.batchId,
      details: `Deleted assignment for ${removed.teacherName} (${removed.subjectName}).`,
    });

    saveStore();
    return res.json({ success: true, message: 'Assignment deleted.' });
  });

  // ------------------------------------------------------------------
  // TEACHER CODE VERIFICATION & REAL-TIME PERMISSION ROUTES
  // ------------------------------------------------------------------

  // POST /api/teacher-assignments/verify-code
  // Supports both:
  // (a) Authenticated unassigned teacher verifying their admin-issued code
  // (b) Direct sign-in using a unique admin-issued assignment code (issues per-teacher session token)
  app.post('/api/teacher-assignments/verify-code', (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const rate = checkCodeRateLimit(ip);
    if (rate.locked) {
      return res.status(429).json({
        success: false,
        error: `Too many failed attempts. Please wait ${rate.retryAfterSeconds} seconds before trying again.`,
        locked: true,
        retryAfterSeconds: rate.retryAfterSeconds,
      });
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const rawCode = typeof body.code === 'string' ? body.code : '';
    const normalized = normalizeCode(rawCode);
    const teacherNameHint = typeof body.teacherName === 'string' ? body.teacherName.trim() : '';

    if (!normalized || normalized.length < 4) {
      return res.status(400).json({
        success: false,
        error: 'Please enter a valid assignment code.',
      });
    }

    const existingSession = getSession(req);

    // Search assignment using scrypt + timingSafeEqual (NEVER reveals details on invalid code)
    let matched: StoredTeacherAssignment | null = null;
    for (const asgn of store.assignments) {
      if (verifyHash(normalized, asgn.codeSalt, asgn.codeHash)) {
        matched = asgn;
        break;
      }
    }

    if (!matched) {
      const fail = recordCodeFailure(ip);
      addAudit({
        action: 'code_verification_failed',
        actorId: existingSession?.uid || `ip_${ip}`,
        actorName: existingSession?.displayName || teacherNameHint || 'Unverified User',
        actorRole: existingSession?.role || 'teacher',
        details: 'Failed assignment code verification attempt (invalid code; value not logged).',
      });
      saveStore();

      if (fail.locked) {
        return res.status(429).json({
          success: false,
          error: 'Too many invalid attempts. Temporary lockout active for 5 minutes.',
          locked: true,
          retryAfterSeconds: fail.retryAfterSeconds,
        });
      }
      return res.status(401).json({
        success: false,
        error: `Invalid assignment code. ${fail.remainingAttempts} attempt(s) remaining before temporary lockout.`,
        remainingAttempts: fail.remainingAttempts,
      });
    }

    // Check status
    if (matched.status === 'revoked') {
      addAudit({
        action: 'code_verification_failed',
        actorId: existingSession?.uid || matched.teacherId,
        actorName: existingSession?.displayName || matched.teacherName,
        actorRole: 'teacher',
        assignmentId: matched.id,
        details: 'Attempted verification with a revoked assignment code.',
      });
      saveStore();
      return res.status(403).json({
        success: false,
        error: 'This assignment code has been revoked by the administrator. Please contact your admin.',
        codeStatus: 'revoked',
      });
    }

    if (matched.status === 'suspended' || matched.status === 'inactive') {
      addAudit({
        action: 'code_verification_failed',
        actorId: existingSession?.uid || matched.teacherId,
        actorName: existingSession?.displayName || matched.teacherName,
        actorRole: 'teacher',
        assignmentId: matched.id,
        details: `Attempted verification on ${matched.status} assignment.`,
      });
      saveStore();
      return res.status(403).json({
        success: false,
        error:
          matched.status === 'suspended'
            ? 'This assignment is temporarily suspended. Please contact your administrator.'
            : 'This assignment is currently inactive. Please contact your administrator.',
        codeStatus: matched.status,
      });
    }

    // Check expiry
    if (isExpired(matched)) {
      addAudit({
        action: 'code_verification_failed',
        actorId: existingSession?.uid || matched.teacherId,
        actorName: existingSession?.displayName || matched.teacherName,
        actorRole: 'teacher',
        assignmentId: matched.id,
        details: 'Attempted verification with an expired assignment code.',
      });
      saveStore();
      return res.status(403).json({
        success: false,
        error: 'This assignment code has expired. Please request a new code from your administrator.',
        codeStatus: 'expired',
      });
    }

    // Determine teacher identity binding
    const callerUid =
      existingSession && existingSession.role === 'teacher' && existingSession.uid !== 'edunova-faculty-master'
        ? existingSession.uid
        : matched.teacherId;

    // Single-use check: allow same bound teacher to re-login/refresh, block different teacher reuse
    if (matched.singleUse && matched.isUsed && matched.usedByTeacherId && matched.usedByTeacherId !== callerUid) {
      addAudit({
        action: 'code_verification_failed',
        actorId: callerUid,
        actorName: existingSession?.displayName || teacherNameHint || 'Teacher',
        actorRole: 'teacher',
        assignmentId: matched.id,
        details: 'Attempted reuse of single-use assignment code by another teacher.',
      });
      saveStore();
      return res.status(409).json({
        success: false,
        error: 'This single-use assignment code has already been used. Please request a new code from your admin.',
        codeStatus: 'used',
      });
    }

    // If caller authenticated with generic master session or unauthenticated, ensure teacher identity matches assignment
    codeRateLimits.delete(ip);

    const nowIso = new Date().toISOString();
    matched.isUsed = true;
    matched.usedAt = matched.usedAt || nowIso;
    matched.usedByTeacherId = matched.teacherId;
    matched.lastActiveAt = nowIso;
    matched.updatedAt = nowIso;

    const acct = upsertTeacherAccount(matched.teacherId, matched.teacherName, matched.teacherEmail);
    acct.lastActiveAt = nowIso;

    // Issue/upgrade dedicated teacher-scoped session token (NEVER grants admin role!)
    const newToken = crypto.randomBytes(32).toString('hex');
    const now = Date.now();
    const upgradedSession: ServerSessionRef = {
      token: newToken,
      role: 'teacher',
      displayName: matched.teacherName,
      email: matched.teacherEmail,
      uid: matched.teacherId,
      createdAt: now,
      expiresAt: now + sessionTtlMs,
      activeAssignmentId: matched.id,
    };
    activeSessions.set(newToken, upgradedSession);

    // Retire previous generic session token if upgrading
    const prevToken = parseBearerToken(req);
    if (prevToken && prevToken !== newToken) {
      activeSessions.delete(prevToken);
    }
    onSessionsMutated?.();

    addAudit({
      action: 'code_verified',
      actorId: matched.teacherId,
      actorName: matched.teacherName,
      actorRole: 'teacher',
      teacherId: matched.teacherId,
      teacherName: matched.teacherName,
      assignmentId: matched.id,
      subjectName: matched.subjectName,
      classLevel: matched.classLevel,
      batchId: matched.batchId,
      details: `Verified assignment code successfully for ${matched.teacherName} (${matched.subjectName}, ${matched.classLevel}, ${matched.batchId}).`,
    });

    saveStore();

    const snapshot = getTeacherPermissionSnapshot(matched.teacherId);
    const assignedSubjects = Array.from(new Set(snapshot.assignments.map((a) => a.subjectName)));

    return res.json({
      success: true,
      token: newToken,
      role: 'teacher',
      activeAssignment: stripSecrets(matched),
      assignments: snapshot.assignments,
      permissionStatus: snapshot.permissionStatus,
      permissionVersion: snapshot.permissionVersion,
      userProfile: {
        id: matched.teacherId,
        email: matched.teacherEmail,
        displayName: matched.teacherName,
        role: 'teacher',
        subjects: assignedSubjects,
        assignedSubjects,
        activeAssignmentId: matched.id,
        assignmentPermissionStatus: snapshot.permissionStatus,
        createdAt: acct.createdAt,
        onboarded: true,
      },
      message: `Verified! Opening ${matched.subjectName} Dashboard (${matched.classLevel} • ${matched.batchId}).`,
    });
  });

  // GET /api/teacher/me/assignments — real-time permission & assignment sync
  app.get('/api/teacher/me/assignments', (req: Request, res: Response) => {
    const sess = requireTeacherOrAdmin(req, res);
    if (!sess) return;

    if (sess.role === 'admin') {
      return res.json({
        role: 'admin',
        permissionStatus: 'active',
        assignments: store.assignments.filter((a) => isActiveAndValid(a)).map(stripSecrets),
        activeAssignmentId: null,
        permissionVersion: store.permissionVersion,
      });
    }

    const snapshot = getTeacherPermissionSnapshot(sess.uid);
    let activeId = sess.activeAssignmentId || null;
    if (!activeId || !snapshot.assignments.some((a) => a.id === activeId)) {
      activeId = snapshot.assignments[0]?.id || null;
      sess.activeAssignmentId = activeId;
    }

    return res.json({
      role: 'teacher',
      teacherId: sess.uid,
      teacherName: sess.displayName,
      permissionStatus: snapshot.permissionStatus,
      assignments: snapshot.assignments,
      activeAssignmentId: activeId,
      permissionVersion: snapshot.permissionVersion,
    });
  });

  // POST /api/teacher/me/select-assignment — switch between authorized assignments
  app.post('/api/teacher/me/select-assignment', (req: Request, res: Response) => {
    const sess = requireTeacherOrAdmin(req, res);
    if (!sess) return;

    const assignmentId = String(req.body?.assignmentId || '').trim();
    const check = resolveAuthorizedAssignment(sess, assignmentId);
    if (!check.ok || !check.assignment) {
      return res.status(check.status || 403).json({ error: check.error || 'Access denied.' });
    }

    sess.activeAssignmentId = check.assignment.id;
    onSessionsMutated?.();
    return res.json({
      success: true,
      activeAssignment: stripSecrets(check.assignment),
    });
  });

  // ------------------------------------------------------------------
  // SUBJECT-WISE DOUBT ROUTING & TEACHER-SCOPED ENDPOINTS
  // ------------------------------------------------------------------

  // POST /api/doubts/route — routes student doubt strictly to matching active teachers
  app.post('/api/doubts/route', (req: Request, res: Response) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const subjectId = normalizeSubjectId(body.subjectId || body.subjectName || '');
    const subjectName = normalizeSubjectName(subjectId);
    const classLevel = normalizeClassLevel(body.classLevel || 'Class 11');
    const stream = body.stream ? String(body.stream).toUpperCase() : null;
    const batchId = String(body.batchId || 'All').trim();
    const questionText = String(body.questionText || '').trim();

    if (!subjectId || !questionText) {
      return res.status(400).json({ error: 'Subject and question text are required.' });
    }

    const doubtId = typeof body.id === 'string' && body.id.trim() ? body.id.trim() : `doubt_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const createdAt = typeof body.createdAt === 'string' ? body.createdAt : new Date().toISOString();

    const doubt: Doubt = {
      id: doubtId,
      studentId: String(body.studentId || 'student'),
      studentName: String(body.studentName || 'Student'),
      studentPhoto: body.studentPhoto || undefined,
      subjectId,
      subjectName,
      classLevel,
      stream,
      batchId,
      chapterTitle: String(body.chapterTitle || 'General'),
      topicTitle: String(body.topicTitle || ''),
      questionText,
      questionImageUrl: body.questionImageUrl || null,
      status: 'pending',
      createdAt,
    };

    // Match active assignments strictly on subject + class (+ batch if specified)
    const matchedAssignments = store.assignments.filter((a) => matchesDoubtScope(a, doubt));
    const matchedTeacherIds = Array.from(new Set(matchedAssignments.map((a) => a.teacherId)));

    doubt.assignmentStatus = matchedTeacherIds.length > 0 ? 'assigned' : 'unassigned_queue';
    doubt.assignedTeacherIds = matchedTeacherIds;

    // Replace if same id exists, else prepend
    const existingIdx = store.doubts.findIndex((d) => d.id === doubt.id);
    if (existingIdx >= 0) {
      store.doubts[existingIdx] = doubt;
    } else {
      store.doubts.unshift(doubt);
    }
    if (store.doubts.length > 1000) {
      store.doubts = store.doubts.slice(0, 1000);
    }

    const createdNotifications: NotificationItem[] = [];

    if (matchedTeacherIds.length > 0) {
      for (const tid of matchedTeacherIds) {
        const notif: Omit<NotificationItem, 'id' | 'createdAt' | 'read'> = {
          userId: tid,
          type: 'doubt_received',
          title: `New ${subjectName} Doubt (${classLevel})`,
          message: `${doubt.studentName} asked: "${questionText.slice(0, 75)}"`,
          relatedId: doubt.id,
          subjectId,
          classLevel,
          batchId,
        };
        addNotification(notif);
        createdNotifications.push({
          id: `notif_t_${tid}_${doubt.id}`,
          ...notif,
          read: false,
          createdAt,
        });
      }
      addAudit({
        action: 'doubt_routed',
        actorId: doubt.studentId,
        actorName: doubt.studentName,
        actorRole: 'student',
        subjectName,
        classLevel,
        batchId,
        details: `Routed ${subjectName} doubt (${doubt.id}) to ${matchedTeacherIds.length} assigned teacher(s).`,
      });
    } else {
      const adminNotif: Omit<NotificationItem, 'id' | 'createdAt' | 'read'> = {
        userId: 'edunova-admin-master',
        type: 'unassigned_doubt',
        title: `Unassigned ${subjectName} Doubt`,
        message: `No active teacher assigned for ${subjectName} (${classLevel} • ${batchId}). Doubt placed in unassigned queue.`,
        relatedId: doubt.id,
        subjectId,
        classLevel,
        batchId,
      };
      addNotification(adminNotif);
      createdNotifications.push({
        id: `notif_admin_${doubt.id}`,
        ...adminNotif,
        read: false,
        createdAt,
      });
      addAudit({
        action: 'unassigned_doubt_queued',
        actorId: doubt.studentId,
        actorName: doubt.studentName,
        actorRole: 'student',
        subjectName,
        classLevel,
        batchId,
        details: `No matching active teacher found for ${subjectName} (${classLevel}, ${batchId}). Added doubt ${doubt.id} to Admin unassigned queue.`,
      });
    }

    saveStore();

    return res.json({
      success: true,
      doubt,
      routedToTeacherCount: matchedTeacherIds.length,
      notifications: createdNotifications,
    });
  });

  // GET /api/teacher/doubts — strictly filtered by verified assignment
  app.get('/api/teacher/doubts', (req: Request, res: Response) => {
    const sess = requireTeacherOrAdmin(req, res);
    if (!sess) return;

    if (sess.role === 'admin') {
      return res.json({ doubts: store.doubts.filter((d) => !d.adminDeleted && !d.fullyDeletedAt) });
    }

    const assignmentId = typeof req.query.assignmentId === 'string' ? req.query.assignmentId : null;
    const requestedSubject = typeof req.query.subjectId === 'string' ? req.query.subjectId : null;

    const check = resolveAuthorizedAssignment(sess, assignmentId, 'canManageDoubts');
    if (!check.ok || !check.assignment) {
      return res.status(check.status || 403).json({ error: check.error || 'Access denied.' });
    }

    // Never trust client-submitted subjectId if it doesn't match the authorized assignment
    if (requestedSubject && normalizeSubjectId(requestedSubject) !== normalizeSubjectId(check.assignment.subjectId)) {
      addAudit({
        action: 'access_denied',
        actorId: sess.uid,
        actorName: sess.displayName,
        actorRole: 'teacher',
        assignmentId: check.assignment.id,
        details: `Blocked cross-subject doubt query for "${requestedSubject}" (authorized: ${check.assignment.subjectName}).`,
      });
      saveStore();
      return res.status(403).json({
        error: `Access denied. You are only authorized for ${check.assignment.subjectName} doubts.`,
      });
    }

    const scoped = store.doubts.filter(
      (d) => !d.teacherDeleted && !d.adminDeleted && !d.fullyDeletedAt && matchesDoubtScope(check.assignment!, d)
    );
    return res.json({
      assignment: stripSecrets(check.assignment),
      doubts: scoped,
    });
  });

  // GET /api/doubts/sync — authoritative doubt status, deletion flags & solutions overlay
  app.get('/api/doubts/sync', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const deletedDoubtIds = store.doubts
      .filter((d) => Boolean(d.adminDeleted || d.fullyDeletedAt))
      .map((d) => d.id);
    const activeDoubts = store.doubts.filter((d) => !d.adminDeleted && !d.fullyDeletedAt);
    const activeDoubtIds = new Set(activeDoubts.map((d) => d.id));
    return res.json({
      doubts: activeDoubts,
      solutions: store.solutions.filter((s) => activeDoubtIds.has(s.doubtId)),
      deletedDoubtIds,
      updatedAt: store.updatedAt,
    });
  });

  // POST /api/doubts/:doubtId/delete — persistent soft-delete per end; marks fullyDeletedAt when deleted from all ends
  app.post('/api/doubts/:doubtId/delete', async (req: Request, res: Response) => {
    const doubtId = String(req.params.doubtId || '').trim();
    if (!doubtId || !/^[a-zA-Z0-9_\-:.]{1,128}$/.test(doubtId)) {
      return res.status(400).json({ error: 'Invalid doubt ID.' });
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const requestedRole = String(body.role || 'student').trim().toLowerCase();
    const nowIso = new Date().toISOString();

    let doubt = store.doubts.find((d) => d.id === doubtId);

    // If a verified teacher/admin session is attached, honor elevated role; never let unauthenticated callers act as teacher/admin
    const token = parseBearerToken(req);
    const sess = token ? activeSessions.get(token) : undefined;
    const isValidSess = Boolean(sess && sess.expiresAt > Date.now());

    if (requestedRole === 'admin' || requestedRole === 'teacher') {
      if (!isValidSess || !sess || (sess.role !== 'admin' && sess.role !== 'teacher')) {
        return res.status(401).json({ error: 'Authorized teacher or admin session required to delete doubts.' });
      }
      if (!doubt) {
        // Create tombstone so future syncs never resurrect it
        doubt = {
          id: doubtId,
          studentId: String(body.studentId || 'unknown'),
          studentName: 'Student',
          subjectId: normalizeSubjectId(String(body.subjectId || 'general')),
          subjectName: String(body.subjectName || 'General'),
          chapterTitle: 'General',
          questionText: '',
          status: 'closed',
          createdAt: nowIso,
        };
        store.doubts.unshift(doubt);
      }

      if (sess.role === 'admin') {
        doubt.adminDeleted = true;
        doubt.teacherDeleted = true;
        doubt.teacherDeletedAt = doubt.teacherDeletedAt || nowIso;
        doubt.deletedAt = nowIso;
        doubt.fullyDeletedAt = nowIso;
        store.solutions = store.solutions.filter((s) => s.doubtId !== doubtId);
      } else {
        doubt.teacherDeleted = true;
        doubt.teacherDeletedAt = nowIso;
        if (doubt.studentDeleted) {
          doubt.deletedAt = nowIso;
          doubt.fullyDeletedAt = nowIso;
        }
      }

      saveStore();
      return res.json({ ok: true, id: doubtId, doubt });
    }

    // Student soft-delete (strictly verified token owner — blocks IDOR spoofing of studentId)
    let studentId = '';
    if (verifyStudentRequester) {
      const verified = await verifyStudentRequester(req);
      if (!verified.ok || !verified.uid) {
        return res.status(401).json({ error: 'Verified sign-in session required to delete your doubt.' });
      }
      studentId = verified.uid;
    } else {
      studentId = String(body.studentId || '').trim();
    }
    if (!studentId) {
      return res.status(400).json({ error: 'Student ID is required.' });
    }
    if (!doubt) {
      doubt = {
        id: doubtId,
        studentId,
        studentName: 'Student',
        subjectId: normalizeSubjectId(String(body.subjectId || 'general')),
        subjectName: String(body.subjectName || 'General'),
        chapterTitle: 'General',
        questionText: '',
        status: 'pending',
        createdAt: nowIso,
        studentDeleted: true,
        studentDeletedAt: nowIso,
      };
      store.doubts.unshift(doubt);
      saveStore();
      return res.json({ ok: true, id: doubtId, doubt });
    }

    if (!canStudentDeleteDoubt(doubt.studentId, studentId)) {
      return res.status(403).json({ error: 'You can only remove your own doubts.' });
    }

    doubt.studentDeleted = true;
    doubt.studentDeletedAt = nowIso;
    if (doubt.teacherDeleted || doubt.adminDeleted) {
      doubt.deletedAt = doubt.deletedAt || nowIso;
      doubt.fullyDeletedAt = doubt.fullyDeletedAt || nowIso;
      store.solutions = store.solutions.filter((s) => s.doubtId !== doubtId);
    }
    saveStore();
    return res.json({ ok: true, id: doubtId, doubt });
  });

  // PATCH /api/doubts/:doubtId/subject — strictly ADMIN-ONLY editor for doubt subject & target classes
  app.patch('/api/doubts/:doubtId/subject', (req: Request, res: Response) => {
    const sess = requireTeacherOrAdmin(req, res);
    if (!sess) return;
    if (sess.role !== 'admin') {
      return res.status(403).json({
        success: false,
        error: 'Only admins can edit a doubt subject or change its target classes.',
      });
    }

    const doubtId = String(req.params.doubtId || '').trim();
    if (!doubtId || !/^[a-zA-Z0-9_\-:.]{1,128}$/.test(doubtId)) {
      return res.status(400).json({ success: false, error: 'Invalid doubt ID.' });
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const rawSubjectName = typeof body.subjectName === 'string' ? body.subjectName.trim().slice(0, 60) : '';
    const rawSubjectId = typeof body.subjectId === 'string' ? body.subjectId.trim().slice(0, 60) : '';
    const subjectId = normalizeSubjectId(rawSubjectId || rawSubjectName);
    const subjectName = rawSubjectName || normalizeSubjectName(subjectId);
    if (!subjectId || !subjectName) {
      return res.status(400).json({ success: false, error: 'Subject name is required.' });
    }

    const rawClassesInput: string[] = Array.isArray(body.classLevels) && body.classLevels.length > 0
      ? body.classLevels.map((c: unknown) => String(c || '').trim())
      : typeof body.classLevel === 'string' && body.classLevel.trim()
        ? [body.classLevel.trim()]
        : [];
    const normalizedClasses = Array.from(
      new Set(
        rawClassesInput
          .map((c) => {
            const norm = normalizeClassLevel(c);
            const m = norm.toLowerCase().match(/(?:class|grade|std)?\s*(\d{1,2})(?:st|nd|rd|th)?/i);
            if (m && m[1]) return `Class ${m[1]}`;
            return norm.toLowerCase() === 'all' || norm.toLowerCase() === 'all classes' ? 'All Classes' : norm;
          })
          .filter(Boolean)
      )
    );
    if (normalizedClasses.length === 0) {
      return res.status(400).json({ success: false, error: 'Please select at least one target class.' });
    }

    const nowIso = new Date().toISOString();
    const chapterTitle =
      typeof body.chapterTitle === 'string' && body.chapterTitle.trim()
        ? body.chapterTitle.trim().slice(0, 120)
        : undefined;

    let doubt = store.doubts.find((d) => d.id === doubtId);
    if (!doubt) {
      const snap = body.doubt && typeof body.doubt === 'object' ? (body.doubt as Partial<Doubt>) : {};
      doubt = {
        id: doubtId,
        studentId: String(snap.studentId || 'student'),
        studentName: String(snap.studentName || 'Student'),
        subjectId,
        subjectName,
        classLevel: normalizedClasses[0],
        classLevels: normalizedClasses,
        stream: snap.stream || null,
        batchId: String(snap.batchId || 'All'),
        chapterTitle: chapterTitle || String(snap.chapterTitle || 'General'),
        topicTitle: String(snap.topicTitle || ''),
        questionText: String(snap.questionText || ''),
        questionImageUrl: snap.questionImageUrl || null,
        status: (snap.status as Doubt['status']) || 'pending',
        createdAt: String(snap.createdAt || nowIso),
      };
      store.doubts.unshift(doubt);
    } else {
      doubt.subjectId = subjectId;
      doubt.subjectName = subjectName;
      doubt.classLevel = normalizedClasses[0];
      doubt.classLevels = normalizedClasses;
      if (chapterTitle) doubt.chapterTitle = chapterTitle;
    }

    // Re-route to matching active teachers for the updated subject & classes
    const matchedTeacherIds = Array.from(
      new Set(
        store.assignments
          .filter((a) => matchesDoubtScope(a, doubt!))
          .map((a) => a.teacherId)
      )
    );
    doubt.assignedTeacherIds = matchedTeacherIds;
    doubt.assignmentStatus = matchedTeacherIds.length > 0 ? 'assigned' : 'unassigned_queue';

    addAudit({
      action: 'subject_changed',
      actorId: sess.uid,
      actorName: sess.displayName,
      actorRole: 'admin',
      subjectName: doubt.subjectName,
      classLevel: normalizedClasses.join(', '),
      details: `Admin updated doubt "${doubt.id}" to ${doubt.subjectName} for ${normalizedClasses.join(', ')}${chapterTitle ? ` (${chapterTitle})` : ''}.`,
    });

    saveStore();
    return res.json({
      success: true,
      doubt,
      routedToTeacherCount: matchedTeacherIds.length,
    });
  });

  // POST /api/teacher/doubts/:doubtId/action — accept/solve/reply with zero-trust check + persistent upsert
  app.post('/api/teacher/doubts/:doubtId/action', (req: Request, res: Response) => {
    const sess = requireTeacherOrAdmin(req, res);
    if (!sess) return;

    let doubt = store.doubts.find((d) => d.id === req.params.doubtId);
    if (!doubt && req.body?.doubt && typeof req.body.doubt === 'object') {
      const incoming = req.body.doubt as Partial<Doubt>;
      doubt = {
        id: String(req.params.doubtId),
        studentId: String(incoming.studentId || 'student'),
        studentName: String(incoming.studentName || 'Student'),
        subjectId: normalizeSubjectId(incoming.subjectId || incoming.subjectName || 'physics'),
        subjectName: String(incoming.subjectName || normalizeSubjectName(incoming.subjectId || 'physics')),
        classLevel: normalizeClassLevel(incoming.classLevel || 'Class 11'),
        stream: incoming.stream || null,
        batchId: String(incoming.batchId || 'All'),
        chapterTitle: String(incoming.chapterTitle || 'General'),
        topicTitle: String(incoming.topicTitle || ''),
        questionText: String(incoming.questionText || ''),
        questionImageUrl: incoming.questionImageUrl || null,
        status: incoming.status || 'pending',
        createdAt: String(incoming.createdAt || new Date().toISOString()),
      };
      store.doubts.unshift(doubt);
    }

    if (!doubt) {
      return res.status(404).json({ error: 'Doubt not found.' });
    }

    const assignmentId = typeof req.body?.assignmentId === 'string' ? req.body.assignmentId : null;
    const check = resolveAuthorizedAssignment(sess, assignmentId, 'canManageDoubts');
    if (!check.ok) {
      return res.status(check.status || 403).json({ error: check.error || 'Access denied.' });
    }

    if (sess.role === 'teacher' && check.assignment && !matchesDoubtScope(check.assignment, doubt)) {
      addAudit({
        action: 'access_denied',
        actorId: sess.uid,
        actorName: sess.displayName,
        actorRole: 'teacher',
        assignmentId: check.assignment.id,
        details: `Blocked cross-subject doubt action on ${doubt.subjectName} doubt (${doubt.id}).`,
      });
      saveStore();
      return res.status(403).json({
        error: 'Access denied. You cannot reply to doubts outside your assigned subject, class, and batch.',
      });
    }

    const action = String(req.body?.action || '').trim();
    const nowIso = new Date().toISOString();
    let savedSolution: Solution | undefined;

    if (action === 'accept') {
      doubt.status = 'accepted';
      doubt.teacherId = sess.uid;
      doubt.teacherName = sess.displayName;
      doubt.acceptedAt = nowIso;

      addNotification({
        userId: doubt.studentId,
        type: 'doubt_accepted',
        title: 'Teacher Accepted Your Doubt',
        message: `${sess.displayName} accepted your ${doubt.subjectName} doubt.`,
        relatedId: doubt.id,
        subjectId: doubt.subjectId,
      });
    } else if (action === 'solve') {
      doubt.status = 'solved';
      doubt.teacherId = sess.uid;
      doubt.teacherName = sess.displayName;
      doubt.solvedAt = nowIso;

      if (req.body?.solution && typeof req.body.solution === 'object') {
        const solInput = req.body.solution as Partial<Solution>;
        savedSolution = {
          id: String(solInput.id || `sol-${Date.now()}`),
          doubtId: doubt.id,
          teacherId: String(solInput.teacherId || sess.uid),
          teacherName: String(solInput.teacherName || sess.displayName),
          text: String(solInput.text || ''),
          videoUrl: solInput.videoUrl || null,
          createdAt: String(solInput.createdAt || nowIso),
        };
        store.solutions = [
          savedSolution,
          ...store.solutions.filter((s) => s.doubtId !== doubt!.id),
        ];
      }

      addNotification({
        userId: doubt.studentId,
        type: 'doubt_solved',
        title: 'Your Doubt Has Been Solved!',
        message: `${sess.displayName} published a solution for your ${doubt.subjectName} doubt.`,
        relatedId: doubt.id,
        subjectId: doubt.subjectId,
      });
    } else {
      return res.status(400).json({ error: 'Invalid doubt action.' });
    }

    addAudit({
      action: 'doubt_answered',
      actorId: sess.uid,
      actorName: sess.displayName,
      actorRole: sess.role,
      teacherId: sess.uid,
      teacherName: sess.displayName,
      assignmentId: check.assignment?.id,
      subjectName: doubt.subjectName,
      classLevel: doubt.classLevel,
      batchId: doubt.batchId,
      details: `${sess.displayName} performed "${action}" on doubt ${doubt.id}.`,
    });

    saveStore();
    return res.json({ success: true, doubt, solution: savedSolution });
  });

  // ------------------------------------------------------------------
  // SUBJECT-WISE LIVE CLASS MANAGEMENT & DASHBOARD DATA
  // ------------------------------------------------------------------

  // GET /api/teacher/classes — scoped classes & recordings
  app.get('/api/teacher/classes', (req: Request, res: Response) => {
    const sess = requireTeacherOrAdmin(req, res);
    if (!sess) return;

    if (sess.role === 'admin') {
      return res.json({ liveClasses: serverLiveClasses });
    }

    const assignmentId = typeof req.query.assignmentId === 'string' ? req.query.assignmentId : null;
    const check = resolveAuthorizedAssignment(sess, assignmentId);
    if (!check.ok || !check.assignment) {
      return res.status(check.status || 403).json({ error: check.error || 'Access denied.' });
    }

    const safeAsgn = stripSecrets(check.assignment);
    const scoped = serverLiveClasses.filter((c) => matchesClassScope(safeAsgn, c));
    return res.json({ assignment: safeAsgn, liveClasses: scoped });
  });

  // PATCH /api/teacher/classes/:id — reschedule / cancel with strict ownership & conflict check
  app.patch('/api/teacher/classes/:id', (req: Request, res: Response) => {
    const sess = requireTeacherOrAdmin(req, res);
    if (!sess) return;

    const cls = serverLiveClasses.find((c) => c.id === req.params.id);
    if (!cls) return res.status(404).json({ error: 'Class not found.' });

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const check = resolveAuthorizedAssignment(sess, body.assignmentId || null, 'canScheduleClasses');
    if (!check.ok) {
      return res.status(check.status || 403).json({ error: check.error || 'Access denied.' });
    }

    if (sess.role === 'teacher' && check.assignment && !matchesClassScope(stripSecrets(check.assignment), cls)) {
      return res.status(403).json({
        error: 'Access denied. You can only modify classes inside your assigned subject, class, and batch.',
      });
    }

    const nowIso = new Date().toISOString();
    if (body.action === 'cancel' || body.status === 'CANCELLED') {
      cls.status = 'CANCELLED';
      cls.updatedAt = nowIso;
      addAudit({
        action: 'class_cancelled',
        actorId: sess.uid,
        actorName: sess.displayName,
        actorRole: sess.role,
        assignmentId: check.assignment?.id,
        subjectName: cls.subjectName,
        classLevel: cls.classLevel,
        batchId: cls.batchId,
        details: `Cancelled live class "${cls.title}".`,
      });
      saveStore();
      onLiveClassesMutated?.();
      return res.json({ success: true, liveClass: cls });
    }

    const nextDate = typeof body.scheduledDate === 'string' ? body.scheduledDate : cls.scheduledDate;
    const nextStart = typeof body.scheduledStartAt === 'string' ? body.scheduledStartAt : cls.scheduledStartAt;
    const nextDuration = Number(body.expectedDurationMinutes) || cls.expectedDurationMinutes || 60;
    const nextTitle = typeof body.title === 'string' && body.title.trim() ? body.title.trim() : cls.title;

    const conflictCheck = hasScheduleConflict(serverLiveClasses, {
      teacherId: cls.teacherId,
      classLevel: cls.classLevel,
      batchId: cls.batchId,
      subjectId: cls.subjectId,
      scheduledStartAt: nextStart,
      expectedDurationMinutes: nextDuration,
      title: nextTitle,
      excludeClassId: cls.id,
    });
    if (conflictCheck.conflict) {
      return res.status(409).json({ error: conflictCheck.reason });
    }

    cls.title = nextTitle;
    cls.scheduledDate = nextDate;
    cls.scheduledStartAt = nextStart;
    cls.expectedDurationMinutes = nextDuration;
    if (!Number.isNaN(Date.parse(nextStart))) {
      cls.scheduledEndAt = new Date(Date.parse(nextStart) + nextDuration * 60 * 1000).toISOString();
    }
    if (typeof body.description === 'string') cls.description = body.description.trim();
    cls.updatedAt = nowIso;

    addAudit({
      action: 'class_rescheduled',
      actorId: sess.uid,
      actorName: sess.displayName,
      actorRole: sess.role,
      assignmentId: check.assignment?.id,
      subjectName: cls.subjectName,
      classLevel: cls.classLevel,
      batchId: cls.batchId,
      details: `Rescheduled live class "${cls.title}" to ${nextDate}.`,
    });

    saveStore();
    onLiveClassesMutated?.();
    return res.json({ success: true, liveClass: cls });
  });

  // GET /api/teacher/dashboard-data — authoritative dynamic teacher dashboard payload
  app.get('/api/teacher/dashboard-data', (req: Request, res: Response) => {
    const sess = requireTeacherOrAdmin(req, res);
    if (!sess) return;

    const assignmentId = typeof req.query.assignmentId === 'string' ? req.query.assignmentId : null;
    const check = resolveAuthorizedAssignment(sess, assignmentId);
    if (!check.ok || !check.assignment) {
      return res.status(check.status || 403).json({
        error: check.error || 'Access denied.',
        permissionStatus: sess.role === 'teacher' ? getTeacherPermissionSnapshot(sess.uid).permissionStatus : 'active',
      });
    }

    const safeAsgn = stripSecrets(check.assignment);
    const scopedDoubts = check.assignment.permissions.canManageDoubts
      ? store.doubts.filter(
          (d) => !d.teacherDeleted && !d.adminDeleted && !d.fullyDeletedAt && matchesDoubtScope(check.assignment!, d)
        )
      : [];
    const scopedClasses = serverLiveClasses.filter((c) => matchesClassScope(safeAsgn, c));
    const todayStr = new Date().toISOString().split('T')[0];

    const notifications = store.notifications
      .filter((n) => n.userId === sess.uid)
      .slice(0, 50);

    return res.json({
      assignment: safeAsgn,
      doubts: scopedDoubts,
      liveClasses: scopedClasses,
      recordings: check.assignment.permissions.canManageRecordings
        ? scopedClasses.filter((c) => c.status === 'AVAILABLE' || Boolean(c.recordingUrl))
        : [],
      notifications,
      metrics: {
        pendingDoubts: scopedDoubts.filter((d) => d.status === 'pending').length,
        solvingDoubts: scopedDoubts.filter((d) => d.status === 'accepted' || d.status === 'solving').length,
        solvedDoubts: scopedDoubts.filter((d) => d.status === 'solved').length,
        todaysClasses: scopedClasses.filter((c) => c.scheduledDate === todayStr && c.status !== 'CANCELLED').length,
        upcomingClasses: scopedClasses.filter((c) => c.status === 'SCHEDULED').length,
        activeLiveClasses: scopedClasses.filter((c) => c.status === 'LIVE').length,
        recordingsCount: scopedClasses.filter((c) => c.status === 'AVAILABLE' || Boolean(c.recordingUrl)).length,
      },
      permissionVersion: store.permissionVersion,
    });
  });

  // GET /api/notifications/me — targeted notifications
  app.get('/api/notifications/me', (req: Request, res: Response) => {
    const sess = getSession(req);
    const queryUserId = typeof req.query.userId === 'string' ? req.query.userId : '';
    const targetId = sess ? sess.uid : queryUserId;
    if (!targetId) return res.json({ notifications: [] });

    const items = store.notifications
      .filter((n) => n.userId === targetId || (sess?.role === 'admin' && n.userId === 'edunova-admin-master'))
      .slice(0, 60);
    return res.json({ notifications: items });
  });

  // POST /api/notifications/read — mark specific notification IDs read
  app.post('/api/notifications/read', (req: Request, res: Response) => {
    const sess = getSession(req);
    const targetId = sess ? sess.uid : String(req.body?.userId || '');
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [];
    if (!targetId || ids.length === 0) return res.json({ success: true });
    const idSet = new Set(ids);
    for (const n of store.notifications) {
      if (
        idSet.has(n.id) &&
        (n.userId === targetId || (sess?.role === 'admin' && n.userId === 'edunova-admin-master'))
      ) {
        n.read = true;
      }
    }
    saveStore();
    return res.json({ success: true });
  });

  // POST /api/notifications/read-all
  app.post('/api/notifications/read-all', (req: Request, res: Response) => {
    const sess = getSession(req);
    const targetId = sess ? sess.uid : String(req.body?.userId || '');
    if (!targetId) return res.json({ success: true });
    for (const n of store.notifications) {
      if (n.userId === targetId || (sess?.role === 'admin' && n.userId === 'edunova-admin-master')) {
        n.read = true;
      }
    }
    saveStore();
    return res.json({ success: true });
  });

  // ------------------------------------------------------------------
  // EXPORTED HOOKS FOR EXISTING /api/live/classes/schedule
  // ------------------------------------------------------------------
  function enforceTeacherClassSchedule(req: Request, classData: any) {
    const sess = getSession(req);
    if (!sess) {
      return { allowed: false, status: 401, error: 'Authentication required to schedule a live class.' };
    }
    if (sess.role === 'admin') {
      const conflict = hasScheduleConflict(serverLiveClasses, {
        teacherId: String(classData.teacherId || sess.uid),
        classLevel: normalizeClassLevel(classData.classLevel || 'Class 12'),
        batchId: String(classData.batchId || 'All'),
        subjectId: normalizeSubjectId(classData.subjectId || 'physics'),
        scheduledStartAt: String(classData.scheduledStartAt || `${classData.scheduledDate}T17:00:00.000Z`),
        expectedDurationMinutes: Number(classData.expectedDurationMinutes) || 60,
        title: String(classData.title || ''),
      });
      if (conflict.conflict) return { allowed: false, status: 409, error: conflict.reason };
      return { allowed: true, enforcedData: classData };
    }

    if (sess.role !== 'teacher') {
      return { allowed: false, status: 403, error: 'Access denied. Only authorized teachers or admins can schedule live classes.' };
    }

    // Zero-trust enforcement: every teacher must hold an active verified assignment
    const check = resolveAuthorizedAssignment(sess, classData.assignmentId || null, 'canScheduleClasses');
    if (!check.ok || !check.assignment) {
      return { allowed: false, status: check.status || 403, error: check.error || 'Access denied.' };
    }

    const safeAsgn = stripSecrets(check.assignment);
    // Reject tampered subject/class/batch values from frontend
    if (classData.subjectId && normalizeSubjectId(classData.subjectId) !== normalizeSubjectId(safeAsgn.subjectId)) {
      addAudit({
        action: 'access_denied',
        actorId: sess.uid,
        actorName: sess.displayName,
        actorRole: 'teacher',
        assignmentId: safeAsgn.id,
        details: `Blocked attempt to schedule ${classData.subjectId} class using ${safeAsgn.subjectName} assignment.`,
      });
      saveStore();
      return {
        allowed: false,
        status: 403,
        error: `Access denied. You are only authorized to schedule ${safeAsgn.subjectName} classes.`,
      };
    }
    if (classData.classLevel && normalizeClassLevel(classData.classLevel) !== normalizeClassLevel(safeAsgn.classLevel)) {
      return {
        allowed: false,
        status: 403,
        error: `Access denied. Your assignment is locked to ${safeAsgn.classLevel}.`,
      };
    }

    // Lock/override server-side fields strictly to verified assignment
    const enforcedData = {
      ...classData,
      teacherId: sess.uid,
      teacherName: safeAsgn.teacherName,
      subjectId: safeAsgn.subjectId,
      subjectName: safeAsgn.subjectName,
      classLevel: safeAsgn.classLevel,
      stream: safeAsgn.stream,
      batchId: safeAsgn.batchId,
      assignmentId: safeAsgn.id,
    };

    const conflict = hasScheduleConflict(serverLiveClasses, {
      teacherId: sess.uid,
      classLevel: safeAsgn.classLevel,
      batchId: safeAsgn.batchId,
      subjectId: safeAsgn.subjectId,
      scheduledStartAt: String(enforcedData.scheduledStartAt || `${enforcedData.scheduledDate}T17:00:00.000Z`),
      expectedDurationMinutes: Number(enforcedData.expectedDurationMinutes) || 60,
      title: String(enforcedData.title || ''),
    });
    if (conflict.conflict) return { allowed: false, status: 409, error: conflict.reason };

    return { allowed: true, enforcedData, assignment: safeAsgn };
  }

  function recordClassScheduledAudit(cls: LiveClass, actor: { uid: string; name: string; role: string }) {
    addAudit({
      action: 'class_scheduled',
      actorId: actor.uid,
      actorName: actor.name,
      actorRole: actor.role,
      teacherId: cls.teacherId,
      teacherName: cls.teacherName,
      subjectName: cls.subjectName,
      classLevel: cls.classLevel,
      batchId: cls.batchId,
      details: `Scheduled live class "${cls.title}" for ${cls.subjectName} (${cls.classLevel} • ${cls.batchId}) on ${cls.scheduledDate}.`,
    });
    saveStore();
  }

  function purgeFullyDeletedDoubts(maxAgeMs = 24 * 60 * 60 * 1000): {
    purgedDoubts: number;
    purgedSolutions: number;
  } {
    const cutoff = Date.now() - maxAgeMs;
    const beforeDoubts = store.doubts.length;
    const removedIds = new Set<string>();
    store.doubts = store.doubts.filter((d) => {
      if (!d.fullyDeletedAt) return true;
      const ts = Date.parse(d.fullyDeletedAt);
      if (Number.isNaN(ts) || ts <= cutoff) {
        removedIds.add(d.id);
        return false;
      }
      return true;
    });
    const purgedDoubts = beforeDoubts - store.doubts.length;

    let purgedSolutions = 0;
    if (removedIds.size > 0) {
      const beforeSol = store.solutions.length;
      store.solutions = store.solutions.filter((s) => !removedIds.has(s.doubtId));
      purgedSolutions = beforeSol - store.solutions.length;
      saveStore();
    }
    return { purgedDoubts, purgedSolutions };
  }

  function verifyTeacherCodeForLogin(rawCode: string, ip = 'unknown'): TeacherUnifiedVerifyResult {
    const normalized = normalizeCode(rawCode);
    if (!normalized || normalized.length < 4) return { matched: false, ok: false };

    const lookup = computeLookupHash(normalized);
    let matched: StoredTeacherAssignment | null = null;
    for (const asgn of store.assignments) {
      if (asgn.codeLookup && asgn.codeLookup !== lookup) continue;
      if (verifyHash(normalized, asgn.codeSalt, asgn.codeHash)) {
        if (!asgn.codeLookup) {
          asgn.codeLookup = lookup;
        }
        matched = asgn;
        break;
      }
    }
    if (!matched) return { matched: false, ok: false };

    if (matched.status === 'revoked') {
      return {
        matched: true,
        ok: false,
        status: 403,
        error: 'This access code has been disabled. Please contact your administrator.',
        codeStatus: 'revoked',
      };
    }
    if (matched.status === 'suspended' || matched.status === 'inactive') {
      return {
        matched: true,
        ok: false,
        status: 403,
        error: 'This access code is currently inactive. Please contact your administrator.',
        codeStatus: matched.status,
      };
    }
    if (isExpired(matched)) {
      return {
        matched: true,
        ok: false,
        status: 403,
        error: 'This access code has expired. Please request a new code from your administrator.',
        codeStatus: 'expired',
      };
    }
    if (matched.singleUse && matched.isUsed && matched.usedByTeacherId && matched.usedByTeacherId !== matched.teacherId) {
      return {
        matched: true,
        ok: false,
        status: 409,
        error: 'This single-use access code has already been used.',
        codeStatus: 'used',
      };
    }

    codeRateLimits.delete(ip);
    const nowIso = new Date().toISOString();
    matched.isUsed = true;
    matched.usedAt = matched.usedAt || nowIso;
    matched.usedByTeacherId = matched.teacherId;
    matched.lastActiveAt = nowIso;
    matched.updatedAt = nowIso;

    const acct = upsertTeacherAccount(matched.teacherId, matched.teacherName, matched.teacherEmail);
    acct.lastActiveAt = nowIso;

    const newToken = crypto.randomBytes(32).toString('hex');
    const now = Date.now();
    const upgradedSession: ServerSessionRef = {
      token: newToken,
      role: 'teacher',
      displayName: matched.teacherName,
      email: matched.teacherEmail,
      uid: matched.teacherId,
      createdAt: now,
      expiresAt: now + sessionTtlMs,
      activeAssignmentId: matched.id,
    };
    activeSessions.set(newToken, upgradedSession);
    onSessionsMutated?.();

    addAudit({
      action: 'code_verified',
      actorId: matched.teacherId,
      actorName: matched.teacherName,
      actorRole: 'teacher',
      teacherId: matched.teacherId,
      teacherName: matched.teacherName,
      assignmentId: matched.id,
      subjectName: matched.subjectName,
      classLevel: matched.classLevel,
      batchId: matched.batchId,
      details: `Verified unified access code for ${matched.teacherName} (${matched.subjectName}, ${matched.classLevel}, ${matched.batchId}).`,
    });
    saveStore();

    const snapshot = getTeacherPermissionSnapshot(matched.teacherId);
    const assignedSubjects = Array.from(new Set(snapshot.assignments.map((a) => a.subjectName)));

    return {
      matched: true,
      ok: true,
      token: newToken,
      assignments: snapshot.assignments,
      activeAssignmentId: matched.id,
      permissionStatus: snapshot.permissionStatus,
      permissionVersion: snapshot.permissionVersion,
      userProfile: {
        id: matched.teacherId,
        email: matched.teacherEmail,
        displayName: matched.teacherName,
        role: 'teacher',
        subjects: assignedSubjects,
        createdAt: acct.createdAt,
        onboarded: true,
      },
    };
  }

  function findActiveTeacherByEmail(email: string): { id: string; name: string } | null {
    const clean = String(email || '').trim().toLowerCase();
    if (!clean) return null;
    const now = Date.now();
    const match = store.assignments.find((a) => {
      if (a.teacherEmail.toLowerCase() !== clean) return false;
      if (a.status !== 'active') return false;
      if (a.expiresAt && new Date(a.expiresAt).getTime() < now) return false;
      return true;
    });
    if (!match) return null;
    return { id: match.teacherId, name: match.teacherName };
  }

  return {
    enforceTeacherClassSchedule,
    recordClassScheduledAudit,
    getActiveAssignmentsForTeacher,
    getTeacherPermissionSnapshot,
    findActiveTeacherByEmail,
    hasMatchingCode,
    verifyTeacherCodeForLogin,
    purgeFullyDeletedDoubts,
  };
}
