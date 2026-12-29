import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import http from 'http';
import { resolveBinaryUploadSpec } from '../server/uploadUtils.ts';
import {
  canStudentDeleteDoubt,
  registerTeacherAssignmentSystem,
  type ServerSessionRef,
} from '../server/teacherAssignments.ts';
import type { LiveClass } from '../src/types/index.ts';

function startTestServer(app: express.Express): Promise<{ baseUrl: string; close: () => Promise<void> }> {
  return new Promise((resolve, reject) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        reject(new Error('Failed to bind ephemeral port'));
        return;
      }
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () =>
          new Promise<void>((res, rej) => {
            server.close((err) => (err ? rej(err) : res()));
          }),
      });
    });
  });
}

test('resolveBinaryUploadSpec preserves image, document, and PDF extensions in materials without forcing .webm', () => {
  assert.deepEqual(
    resolveBinaryUploadSpec({ folder: 'materials', mimeType: 'image/png', fileName: 'diagram.png' }),
    { ok: true, ext: '.png', isPdf: false }
  );
  assert.deepEqual(
    resolveBinaryUploadSpec({
      folder: 'materials',
      mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      fileName: 'lecture-slides.pptx',
    }),
    { ok: true, ext: '.pptx', isPdf: false }
  );
  assert.deepEqual(
    resolveBinaryUploadSpec({
      folder: 'materials',
      mimeType: 'application/octet-stream',
      fileName: 'notes.docx',
    }),
    { ok: true, ext: '.docx', isPdf: false }
  );
  assert.deepEqual(
    resolveBinaryUploadSpec({
      folder: 'materials',
      mimeType: 'application/pdf',
      fileName: 'chapter.pdf',
    }),
    { ok: true, ext: '.pdf', isPdf: true }
  );

  const rejectedLive = resolveBinaryUploadSpec({
    folder: 'live_recordings',
    mimeType: 'image/png',
    fileName: 'avatar.png',
  });
  assert.equal(rejectedLive.ok, false);
});

test('canStudentDeleteDoubt strictly prevents real students from deleting demo or other students doubts', () => {
  assert.equal(canStudentDeleteDoubt('uid-alice', 'uid-alice'), true);
  assert.equal(canStudentDeleteDoubt('uid-alice', 'uid-bob'), false);
  assert.equal(canStudentDeleteDoubt('student-demo-101', 'uid-alice'), false);
  assert.equal(canStudentDeleteDoubt('student-user', 'uid-alice'), false);
  assert.equal(canStudentDeleteDoubt('uid-alice', ''), false);
  assert.equal(canStudentDeleteDoubt('student-demo-101', 'student-user'), true);
});

test('PATCH /api/teacher/classes/:id cancel persists live classes via onLiveClassesMutated and POST /api/doubts/:id/delete enforces studentId', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'edunova-bugfix-'));
  const app = express();
  app.use(express.json());

  const sessions = new Map<string, ServerSessionRef>();
  sessions.set('admin-tok', {
    token: 'admin-tok',
    role: 'admin',
    displayName: 'Admin',
    email: 'admin@example.com',
    uid: 'admin-uid',
    createdAt: Date.now(),
    expiresAt: Date.now() + 60_000,
    activeAssignmentId: null,
  });

  const liveClasses: LiveClass[] = [
    {
      id: 'cls-cancel-test-1',
      title: 'Electrostatics Live',
      description: 'Coulomb Law',
      teacherId: 'teacher-1',
      teacherName: 'Dr. Rao',
      classLevel: 'Class 12',
      batchId: 'Batch A',
      subjectId: 'physics',
      subjectName: 'Physics',
      scheduledDate: '2026-12-30',
      scheduledStartAt: '2026-12-30T10:00:00.000Z',
      expectedDurationMinutes: 60,
      classType: 'Regular Lecture',
      recordingPreference: 'record',
      studentAccess: 'batch',
      status: 'SCHEDULED',
      mediaRoomId: 'room-1',
      recordingStatus: 'NOT_STARTED',
      createdAt: '2026-12-28T00:00:00.000Z',
      updatedAt: '2026-12-28T00:00:00.000Z',
    },
  ];

  let liveClassesMutatedCount = 0;

  registerTeacherAssignmentSystem({
    app,
    dataDir: tmpDir,
    activeSessions: sessions,
    serverLiveClasses: liveClasses,
    sessionTtlMs: 60_000,
    onLiveClassesMutated: () => {
      liveClassesMutatedCount += 1;
    },
  });

  const { baseUrl, close } = await startTestServer(app);
  try {
    // 1. Cancel live class and confirm onLiveClassesMutated fires
    const cancelRes = await fetch(`${baseUrl}/api/teacher/classes/cls-cancel-test-1`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer admin-tok',
      },
      body: JSON.stringify({ action: 'cancel' }),
    });
    assert.equal(cancelRes.status, 200);
    const cancelJson: any = await cancelRes.json();
    assert.equal(cancelJson.liveClass.status, 'CANCELLED');
    assert.equal(liveClassesMutatedCount, 1);

    // 2. Seed a student doubt via route endpoint
    const routeRes = await fetch(`${baseUrl}/api/doubts/route`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 'doubt-owner-test-1',
        studentId: 'student-demo-101',
        studentName: 'Demo',
        subjectId: 'physics',
        subjectName: 'Physics',
        classLevel: 'Class 12',
        chapterTitle: 'Optics',
        questionText: 'What is Snell law?',
        status: 'pending',
        createdAt: new Date().toISOString(),
      }),
    });
    assert.equal(routeRes.status, 200);

    // 3. Deleting without studentId must return 400 (no empty-string auth bypass)
    const missingIdRes = await fetch(`${baseUrl}/api/doubts/doubt-owner-test-1/delete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'student' }),
    });
    assert.equal(missingIdRes.status, 400);

    // 4. Deleting a demo doubt with a real studentId must return 403
    const wrongStudentRes = await fetch(`${baseUrl}/api/doubts/doubt-owner-test-1/delete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'student', studentId: 'real-student-uid-999' }),
    });
    assert.equal(wrongStudentRes.status, 403);
  } finally {
    await close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Frontend regression invariants: single Edit Profile modal and user-scoped Firestore queries', () => {
  const rootDir = path.resolve(process.cwd());
  const profileSrc = fs.readFileSync(path.join(rootDir, 'src/components/ProfileView.tsx'), 'utf8');
  const modalMarkers = profileSrc.match(/\{\/\*\s*EDIT PROFILE MODAL\s*\*\/\}/g) || [];
  assert.equal(modalMarkers.length, 1, 'ProfileView.tsx should render only one Edit Profile modal');

  const appSrc = fs.readFileSync(path.join(rootDir, 'src/App.tsx'), 'utf8');
  assert.match(appSrc, /query\(bmCol,\s*where\('userId',\s*'==',\s*currentUser\.uid\)/);
  assert.match(appSrc, /query\(collection\(db,\s*'flashcards'\),\s*where\('userId',\s*'==',\s*currentUser\.uid\)/);
  assert.match(appSrc, /query\(collection\(db,\s*'notifications'\),\s*where\('userId',\s*'==',\s*currentUser\.uid\)/);
  assert.match(appSrc, /query\(collection\(db,\s*'mistakes'\),\s*where\('userId',\s*'==',\s*currentUser\.uid\)/);
});
