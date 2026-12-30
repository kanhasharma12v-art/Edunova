import express from 'express';
import type { Request, Response } from 'express';
import crypto from 'crypto';
import path from 'path';
import { writeJsonAtomic, readJsonWithRollback } from './ops/backup.ts';

export type StudentCodeStatus = 'active' | 'inactive' | 'suspended' | 'revoked';

export interface StudentAccessRecord {
  id: string;
  studentId: string;
  studentName: string;
  studentEmail?: string;
  classLevel: string;
  stream?: 'PCM' | 'PCB' | 'PCMB';
  batchId?: string;
  codeMask: string;
  status: StudentCodeStatus;
  expiresAt?: string | null;
  singleUse?: boolean;
  isUsed?: boolean;
  usedAt?: string | null;
  lastActiveAt?: string | null;
  notes?: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}

interface StoredStudentAccess extends StudentAccessRecord {
  codeSalt: string;
  codeHash: string;
  codeLookup?: string;
}

interface StudentAccessStore {
  students: StoredStudentAccess[];
  updatedAt: string;
}

export function normalizeAccessCode(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, '')
    .toUpperCase();
}

export function computeCodeLookup(raw: string): string {
  return crypto.createHash('sha256').update(`edunova-code-v1:${normalizeAccessCode(raw)}`).digest('hex');
}

function hashScryptCode(raw: string, salt: string): string {
  return crypto.scryptSync(normalizeAccessCode(raw), salt, 64).toString('hex');
}

function verifyScryptCode(raw: string, salt: string, storedHash: string): boolean {
  try {
    const computed = hashScryptCode(raw, salt);
    const a = Buffer.from(computed, 'hex');
    const b = Buffer.from(storedHash, 'hex');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

function maskCode(raw: string): string {
  const norm = normalizeAccessCode(raw);
  if (norm.length <= 4) return '••••';
  return `••••-${norm.slice(-4)}`;
}

export function generateSecureStudentCode(classLevel = '11'): string {
  const digitMatch = String(classLevel || '').match(/\d+/);
  const clsTag = digitMatch ? `S${digitMatch[0]}` : 'STU';
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let p1 = '';
  let p2 = '';
  for (let i = 0; i < 4; i++) {
    p1 += alphabet[bytes[i] % alphabet.length];
    p2 += alphabet[bytes[i + 4] % alphabet.length];
  }
  return `${clsTag}-${p1}-${p2}`;
}

function stripSecrets(rec: StoredStudentAccess): StudentAccessRecord {
  const { codeSalt: _s, codeHash: _h, codeLookup: _l, ...safe } = rec;
  return safe;
}

function isExpired(rec: Pick<StudentAccessRecord, 'expiresAt'>): boolean {
  if (!rec.expiresAt) return false;
  const ts = Date.parse(rec.expiresAt);
  if (Number.isNaN(ts)) return false;
  return ts <= Date.now();
}

function parseOptionalExpiresAt(raw: unknown): { ok: true; value: string | null } | { ok: false } {
  if (raw === undefined || raw === null || (typeof raw === 'string' && !raw.trim())) {
    return { ok: true, value: null };
  }
  if (typeof raw !== 'string') return { ok: false };
  const trimmed = raw.trim();
  const ts = Date.parse(trimmed);
  if (Number.isNaN(ts)) return { ok: false };
  return { ok: true, value: new Date(ts).toISOString() };
}

function normalizeClassLevel(raw: string): string {
  const s = String(raw || '').trim();
  if (/^\d+$/.test(s)) return `Class ${s}`;
  const m = s.match(/class\s*(\d+)/i);
  if (m) return `Class ${m[1]}`;
  return s || 'Class 11';
}

function normalizeStream(raw: unknown): 'PCM' | 'PCB' | 'PCMB' | undefined {
  const v = String(raw || '').trim().toUpperCase();
  if (v === 'PCM' || v === 'PCB' || v === 'PCMB') return v;
  return undefined;
}

export interface StudentVerifyResult {
  matched: boolean;
  ok: boolean;
  status?: number;
  error?: string;
  student?: StudentAccessRecord;
}

export interface RegisterStudentAccessOptions {
  app: express.Express;
  dataDir: string;
  authorizeAdmin: (req: Request) => Promise<{ ok: boolean; email?: string; uid?: string }>;
  matchesOtherRoleCode: (rawCode: string, role: 'admin' | 'teacher') => Promise<boolean> | boolean;
  onRevokeStudentSessions?: (studentId: string) => void;
  onStudentUpdated?: (student: StudentAccessRecord) => void;
  onStoreMutated?: (reason: string) => void;
}

export function registerStudentAccessSystem(options: RegisterStudentAccessOptions) {
  const { app, dataDir, authorizeAdmin, matchesOtherRoleCode, onRevokeStudentSessions, onStudentUpdated, onStoreMutated } = options;
  const storePath = path.join(dataDir, 'student_access_codes.json');

  let store: StudentAccessStore = { students: [], updatedAt: new Date().toISOString() };
  try {
    const loaded = readJsonWithRollback<Partial<StudentAccessStore>>(storePath, { students: [] });
    if (Array.isArray(loaded?.students)) {
      store = {
        students: loaded.students.filter((s) => s && typeof s.id === 'string' && typeof s.codeHash === 'string'),
        updatedAt: typeof loaded.updatedAt === 'string' ? loaded.updatedAt : new Date().toISOString(),
      };
    }
  } catch {
    store = { students: [], updatedAt: new Date().toISOString() };
  }

  // Build in-memory O(1) lookup index for blazingly fast code checks
  const lookupIndex = new Map<string, StoredStudentAccess>();
  const rebuildIndex = () => {
    lookupIndex.clear();
    for (const s of store.students) {
      if (s.codeLookup) {
        lookupIndex.set(s.codeLookup, s);
      }
    }
  };
  rebuildIndex();

  const saveStore = (reason = 'student_access_update') => {
    store.updatedAt = new Date().toISOString();
    writeJsonAtomic(storePath, store, 0o600);
    rebuildIndex();
    onStoreMutated?.(reason);
  };

  function updateStudentProfileById(
    studentId: string,
    updates: {
      studentName?: string;
      classLevel?: string;
      stream?: 'PCM' | 'PCB' | 'PCMB';
      studentEmail?: string;
    }
  ): boolean {
    if (!studentId) return false;
    const target = store.students.find((s) => s.studentId === studentId);
    if (!target) return false;
    let changed = false;
    if (typeof updates.studentName === 'string') {
      const cleanName = updates.studentName.trim().slice(0, 80);
      if (cleanName && cleanName.toLowerCase() !== 'student' && cleanName !== target.studentName) {
        target.studentName = cleanName;
        changed = true;
      }
    }
    if (typeof updates.classLevel === 'string' && updates.classLevel.trim()) {
      const normClass = normalizeClassLevel(updates.classLevel);
      if (normClass !== target.classLevel) {
        target.classLevel = normClass;
        changed = true;
      }
    }
    if (updates.stream && ['PCM', 'PCB', 'PCMB'].includes(updates.stream) && updates.stream !== target.stream) {
      target.stream = updates.stream;
      changed = true;
    }
    if (typeof updates.studentEmail === 'string' && updates.studentEmail.trim() && updates.studentEmail.trim() !== target.studentEmail) {
      target.studentEmail = updates.studentEmail.trim().slice(0, 120);
      changed = true;
    }
    if (changed) {
      target.updatedAt = new Date().toISOString();
      saveStore('student_profile_sync');
      onStudentUpdated?.(stripSecrets(target));
    }
    return changed;
  }

  function hasMatchingCode(rawCode: string, excludeId?: string): boolean {
    const norm = normalizeAccessCode(rawCode);
    if (!norm) return false;
    const lookup = computeCodeLookup(norm);
    const indexed = lookupIndex.get(lookup);
    if (indexed && indexed.id !== excludeId && indexed.status !== 'revoked') {
      if (verifyScryptCode(norm, indexed.codeSalt, indexed.codeHash)) return true;
    }
    for (const s of store.students) {
      if (excludeId && s.id === excludeId) continue;
      if (s.status === 'revoked') continue;
      if (s.codeLookup && s.codeLookup !== lookup) continue;
      if (verifyScryptCode(norm, s.codeSalt, s.codeHash)) return true;
    }
    return false;
  }

  function verifyStudentCode(rawCode: string): StudentVerifyResult {
    const norm = normalizeAccessCode(rawCode);
    if (!norm || norm.length < 4) return { matched: false, ok: false };

    const lookup = computeCodeLookup(norm);
    let candidate = lookupIndex.get(lookup) || null;
    if (candidate) {
      if (!verifyScryptCode(norm, candidate.codeSalt, candidate.codeHash)) {
        candidate = null;
      }
    }
    if (!candidate) {
      for (const s of store.students) {
        if (s.codeLookup && s.codeLookup !== lookup) continue;
        if (verifyScryptCode(norm, s.codeSalt, s.codeHash)) {
          candidate = s;
          if (!s.codeLookup) {
            s.codeLookup = lookup;
            saveStore();
          }
          break;
        }
      }
    }

    if (!candidate) return { matched: false, ok: false };

    if (candidate.status === 'revoked') {
      return {
        matched: true,
        ok: false,
        status: 403,
        error: 'This access code has been disabled. Please contact your administrator.',
      };
    }
    if (candidate.status === 'suspended' || candidate.status === 'inactive') {
      return {
        matched: true,
        ok: false,
        status: 403,
        error: 'This access code is currently inactive. Please contact your administrator.',
      };
    }
    if (isExpired(candidate)) {
      return {
        matched: true,
        ok: false,
        status: 403,
        error: 'This access code has expired. Please request a new code from your administrator.',
      };
    }

    const nowIso = new Date().toISOString();
    candidate.isUsed = true;
    candidate.usedAt = candidate.usedAt || nowIso;
    candidate.lastActiveAt = nowIso;
    candidate.updatedAt = nowIso;
    saveStore();

    return { matched: true, ok: true, student: stripSecrets(candidate) };
  }

  // Admin-only routes for managing student access codes
  app.get('/api/student-access', async (req: Request, res: Response) => {
    const authz = await authorizeAdmin(req);
    if (!authz.ok) {
      return res.status(403).json({ success: false, error: 'Administrator access required.' });
    }
    return res.json({
      success: true,
      students: store.students
        .slice()
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .map(stripSecrets),
    });
  });

  app.post('/api/student-access', async (req: Request, res: Response) => {
    const authz = await authorizeAdmin(req);
    if (!authz.ok) {
      return res.status(403).json({ success: false, error: 'Administrator access required.' });
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const studentName = String(body.studentName || '').trim().slice(0, 80);
    const studentEmail = String(body.studentEmail || '').trim().slice(0, 120);
    const classLevel = normalizeClassLevel(String(body.classLevel || 'Class 11'));
    const stream = normalizeStream(body.stream) || 'PCM';
    const batchId = String(body.batchId || `${classLevel} - ${stream}`).trim().slice(0, 80);
    const notes = String(body.notes || '').trim().slice(0, 240);
    const parsedExpiry = parseOptionalExpiresAt(body.expiresAt);
    if (!parsedExpiry.ok) {
      return res.status(400).json({ success: false, error: 'Invalid expiry date.' });
    }
    const expiresAt = parsedExpiry.value;
    const rawCustomCode = typeof body.accessCode === 'string' ? body.accessCode.trim() : '';

    if (!studentName) {
      return res.status(400).json({ success: false, error: 'Student name is required.' });
    }

    let plainCode = rawCustomCode ? normalizeAccessCode(rawCustomCode) : generateSecureStudentCode(classLevel);
    if (plainCode.length < 6 || plainCode.length > 48) {
      return res.status(400).json({
        success: false,
        error: 'Access code must be between 6 and 48 characters.',
      });
    }

    const isCodeTaken = async (candidate: string) =>
      hasMatchingCode(candidate) ||
      (await matchesOtherRoleCode(candidate, 'admin')) ||
      (await matchesOtherRoleCode(candidate, 'teacher'));

    if (rawCustomCode) {
      if (await isCodeTaken(plainCode)) {
        return res.status(409).json({
          success: false,
          error: 'This code is already assigned. Please choose a unique code.',
        });
      }
    } else {
      let uniqueFound = false;
      for (let attempt = 0; attempt < 5; attempt++) {
        if (!(await isCodeTaken(plainCode))) {
          uniqueFound = true;
          break;
        }
        plainCode = generateSecureStudentCode(classLevel);
      }
      if (!uniqueFound) {
        return res.status(500).json({
          success: false,
          error: 'Could not generate a unique code. Please try again.',
        });
      }
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const codeHash = hashScryptCode(plainCode, salt);
    const codeLookup = computeCodeLookup(plainCode);
    const nowIso = new Date().toISOString();
    const id = `stu_code_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const studentId = `stu_${crypto.randomBytes(6).toString('hex')}`;

    const record: StoredStudentAccess = {
      id,
      studentId,
      studentName,
      ...(studentEmail ? { studentEmail } : {}),
      classLevel,
      stream,
      batchId,
      codeMask: maskCode(plainCode),
      status: 'active',
      expiresAt,
      singleUse: false,
      isUsed: false,
      usedAt: null,
      lastActiveAt: null,
      ...(notes ? { notes } : {}),
      createdAt: nowIso,
      updatedAt: nowIso,
      createdBy: authz.email || 'admin',
      codeSalt: salt,
      codeHash,
      codeLookup,
    };

    store.students.push(record);
    saveStore();

    return res.status(201).json({
      success: true,
      student: stripSecrets(record),
      backupRecord: record,
      issuedCode: plainCode, // Shown once to admin upon creation
    });
  });

  app.get('/api/student-access/backup', async (req: Request, res: Response) => {
    const authz = await authorizeAdmin(req);
    if (!authz.ok) {
      return res.status(403).json({ success: false, error: 'Administrator access required.' });
    }
    return res.json({
      success: true,
      records: store.students.map((s) => ({ ...s })),
    });
  });

  app.post('/api/student-access/restore', async (req: Request, res: Response) => {
    const authz = await authorizeAdmin(req);
    if (!authz.ok) {
      return res.status(403).json({ success: false, error: 'Administrator access required.' });
    }
    const incoming = Array.isArray(req.body?.records) ? req.body.records : [];
    let merged = 0;
    const byId = new Map<string, StoredStudentAccess>(store.students.map((s) => [s.id, s]));
    for (const raw of incoming) {
      if (!raw || typeof raw.id !== 'string' || typeof raw.codeHash !== 'string' || typeof raw.codeSalt !== 'string') {
        continue;
      }
      const existing = byId.get(raw.id);
      const rawUpdated = Date.parse(String(raw.updatedAt || raw.createdAt || '')) || 0;
      const existingUpdated = existing ? Date.parse(String(existing.updatedAt || existing.createdAt || '')) || 0 : -1;
      if (!existing || rawUpdated >= existingUpdated) {
        byId.set(raw.id, {
          id: raw.id,
          studentId: String(raw.studentId || raw.id),
          studentName: String(raw.studentName || 'Student').slice(0, 80),
          ...(raw.studentEmail ? { studentEmail: String(raw.studentEmail).slice(0, 120) } : {}),
          classLevel: normalizeClassLevel(String(raw.classLevel || 'Class 11')),
          ...(normalizeStream(raw.stream) ? { stream: normalizeStream(raw.stream) } : {}),
          ...(raw.batchId ? { batchId: String(raw.batchId).slice(0, 80) } : {}),
          codeMask: String(raw.codeMask || '••••'),
          status: ['active', 'inactive', 'suspended', 'revoked'].includes(raw.status) ? raw.status : 'active',
          expiresAt: raw.expiresAt ?? null,
          singleUse: Boolean(raw.singleUse),
          isUsed: Boolean(raw.isUsed),
          usedAt: raw.usedAt ?? null,
          lastActiveAt: raw.lastActiveAt ?? null,
          ...(raw.notes ? { notes: String(raw.notes).slice(0, 240) } : {}),
          createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
          updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
          createdBy: typeof raw.createdBy === 'string' ? raw.createdBy : 'admin',
          codeSalt: raw.codeSalt,
          codeHash: raw.codeHash,
          ...(typeof raw.codeLookup === 'string' ? { codeLookup: raw.codeLookup } : {}),
        });
        merged++;
      }
    }
    if (merged > 0) {
      store.students = Array.from(byId.values());
      saveStore();
    }
    return res.json({
      success: true,
      restored: merged,
      students: store.students
        .slice()
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .map(stripSecrets),
    });
  });

  app.patch('/api/student-access/:id', async (req: Request, res: Response) => {
    const authz = await authorizeAdmin(req);
    if (!authz.ok) {
      return res.status(403).json({ success: false, error: 'Administrator access required.' });
    }
    const id = String(req.params.id || '');
    const target = store.students.find((s) => s.id === id);
    if (!target) {
      return res.status(404).json({ success: false, error: 'Student code record not found.' });
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    if (typeof body.studentName === 'string' && body.studentName.trim()) {
      target.studentName = body.studentName.trim().slice(0, 80);
    }
    if (typeof body.studentEmail === 'string') {
      target.studentEmail = body.studentEmail.trim().slice(0, 120) || undefined;
    }
    if (typeof body.classLevel === 'string' && body.classLevel.trim()) {
      target.classLevel = normalizeClassLevel(body.classLevel);
    }
    if (body.stream !== undefined) {
      target.stream = normalizeStream(body.stream) || target.stream;
    }
    if (typeof body.batchId === 'string') {
      target.batchId = body.batchId.trim().slice(0, 80);
    }
    if (typeof body.notes === 'string') {
      target.notes = body.notes.trim().slice(0, 240);
    }
    if (body.expiresAt !== undefined) {
      const parsedExpiry = parseOptionalExpiresAt(body.expiresAt);
      if (!parsedExpiry.ok) {
        return res.status(400).json({ success: false, error: 'Invalid expiry date.' });
      }
      target.expiresAt = parsedExpiry.value;
    }
    if (
      typeof body.status === 'string' &&
      ['active', 'inactive', 'suspended', 'revoked'].includes(body.status)
    ) {
      target.status = body.status as StudentCodeStatus;
      if (target.status !== 'active') {
        onRevokeStudentSessions?.(target.studentId);
      }
    }
    target.updatedAt = new Date().toISOString();
    saveStore('student_admin_edit');
    const safeStudent = stripSecrets(target);
    onStudentUpdated?.(safeStudent);
    return res.json({ success: true, student: safeStudent, backupRecord: target });
  });

  app.post('/api/student-access/:id/regenerate', async (req: Request, res: Response) => {
    const authz = await authorizeAdmin(req);
    if (!authz.ok) {
      return res.status(403).json({ success: false, error: 'Administrator access required.' });
    }
    const id = String(req.params.id || '');
    const target = store.students.find((s) => s.id === id);
    if (!target) {
      return res.status(404).json({ success: false, error: 'Student code record not found.' });
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const custom = typeof body.accessCode === 'string' ? body.accessCode.trim() : '';
    const plainCode = custom ? normalizeAccessCode(custom) : generateSecureStudentCode(target.classLevel);
    if (plainCode.length < 6 || plainCode.length > 48) {
      return res.status(400).json({
        success: false,
        error: 'Access code must be between 6 and 48 characters.',
      });
    }
    if (
      hasMatchingCode(plainCode, target.id) ||
      (await matchesOtherRoleCode(plainCode, 'admin')) ||
      (await matchesOtherRoleCode(plainCode, 'teacher'))
    ) {
      return res.status(409).json({
        success: false,
        error: 'This code is already assigned. Please choose a unique code.',
      });
    }
    const salt = crypto.randomBytes(16).toString('hex');
    target.codeSalt = salt;
    target.codeHash = hashScryptCode(plainCode, salt);
    target.codeLookup = computeCodeLookup(plainCode);
    target.codeMask = maskCode(plainCode);
    target.status = 'active';
    target.updatedAt = new Date().toISOString();
    saveStore();
    onRevokeStudentSessions?.(target.studentId);

    return res.json({
      success: true,
      student: stripSecrets(target),
      backupRecord: target,
      issuedCode: plainCode,
    });
  });

  app.delete('/api/student-access/:id', async (req: Request, res: Response) => {
    const authz = await authorizeAdmin(req);
    if (!authz.ok) {
      return res.status(403).json({ success: false, error: 'Administrator access required.' });
    }
    const id = String(req.params.id || '');
    const idx = store.students.findIndex((s) => s.id === id);
    if (idx === -1) {
      return res.status(404).json({ success: false, error: 'Student code record not found.' });
    }
    const [removed] = store.students.splice(idx, 1);
    saveStore();
    onRevokeStudentSessions?.(removed.studentId);
    return res.json({ success: true });
  });

  return {
    verifyStudentCode,
    hasMatchingCode,
    updateStudentProfileById,
  };
}
