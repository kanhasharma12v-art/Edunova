import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { LiveDvrEngine, sanitizeDvrId } from '../server/liveDvr.ts';

function makeTempDirs() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'edunova-dvr-test-'));
  const uploadsDir = path.join(root, 'uploads');
  const dataDir = path.join(root, 'data');
  fs.mkdirSync(uploadsDir, { recursive: true });
  fs.mkdirSync(dataDir, { recursive: true });
  return { root, uploadsDir, dataDir };
}

test('sanitizeDvrId strips path traversal characters', () => {
  assert.equal(sanitizeDvrId('../../etc/passwd'), 'etcpasswd');
  assert.equal(sanitizeDvrId('class_11-physics'), 'class_11-physics');
});

test('LiveDvrEngine persists frames, gaps, and whiteboard snapshots across restart', () => {
  const { root, uploadsDir, dataDir } = makeTempDirs();
  try {
    const classId = 'cls-45min-session';
    const engine1 = new LiveDvrEngine(uploadsDir, dataDir);
    const t0 = Date.now() - 45 * 60_000;

    // Frame 1 at t0
    const f1 = engine1.appendFrame({
      classId,
      buffer: Buffer.from('jpeg-frame-1'),
      contentType: 'image/jpeg',
      mode: 'whiteboard',
      ts: t0,
      force: true,
    });
    assert.ok(f1);

    // Frame 2 after 20s interruption gap (>= 12s triggers gap entry)
    const f2 = engine1.appendFrame({
      classId,
      buffer: Buffer.from('jpeg-frame-2'),
      contentType: 'image/jpeg',
      mode: 'camera',
      ts: t0 + 20_000,
      force: true,
    });
    assert.ok(f2);

    // Historical whiteboard snapshot at t0 (Page 1) and t0 + 30min (Page 2)
    engine1.appendWhiteboardSnapshot({
      classId,
      pages: [{ id: 'p1', title: 'Page 1', background: 'grid', elements: [{ id: 'e1', tool: 'text', text: 'Ohm Law' }] }],
      activePageIndex: 0,
      zoom: 1,
      pan: { x: 0, y: 0 },
      ts: t0,
    });
    engine1.appendWhiteboardSnapshot({
      classId,
      pages: [
        { id: 'p1', title: 'Page 1', background: 'grid', elements: [{ id: 'e1', tool: 'text', text: 'Ohm Law' }] },
        { id: 'p2', title: 'Page 2', background: 'blank', elements: [{ id: 'e2', tool: 'text', text: 'Kirchhoff' }] },
      ],
      activePageIndex: 1,
      zoom: 1.2,
      pan: { x: 10, y: 20 },
      ts: t0 + 30 * 60_000,
    });

    // Audio segments at t0 and t0 + 5s
    engine1.appendAudioSegment({
      classId,
      buffer: Buffer.from('audio-seg-1'),
      contentType: 'audio/webm',
      startTs: t0,
      durationMs: 3_000,
    });
    engine1.appendAudioSegment({
      classId,
      buffer: Buffer.from('audio-seg-2'),
      contentType: 'audio/webm',
      startTs: t0 + 5_000,
      durationMs: 3_000,
    });

    // Flush explicitly to simulate clean server shutdown
    engine1.flushManifest(classId);

    // Save per-student progress
    engine1.saveStudentProgress({
      userId: 'student-abc',
      classId,
      positionMs: 12 * 60_000,
      cursorTs: t0 + 12 * 60_000,
      durationMs: 45 * 60_000,
      updatedAt: new Date().toISOString(),
    });

    // Recreate engine instance to simulate full backend restart
    const engine2 = new LiveDvrEngine(uploadsDir, dataDir);
    const manifest = engine2.getManifest(classId, false);
    assert.ok(manifest);
    assert.equal(manifest.frames.length, 2);
    assert.equal(manifest.audioSegments.length, 2);
    assert.equal(manifest.wbSnapshots.length, 2);
    assert.equal(manifest.gaps.length, 1);
    assert.ok(manifest.gaps[0].durationMs >= 19_000);

    // Frame lookup returns exact older frame before gap
    const frameAtT0 = engine2.readFrameAt(classId, t0 + 5_000);
    assert.ok(frameAtT0);
    assert.equal(frameAtT0.buffer.toString('utf8'), 'jpeg-frame-1');
    assert.equal(frameAtT0.entry.mode, 'whiteboard');

    // Audio binary search lookup returns segment 1 at t0 + 2s and segment 2 at t0 + 6s
    const audio1 = engine2.readAudioAt(classId, t0 + 2_000);
    assert.ok(audio1);
    assert.equal(audio1.buffer.toString('utf8'), 'audio-seg-1');
    const audio2 = engine2.readAudioAt(classId, t0 + 6_000);
    assert.ok(audio2);
    assert.equal(audio2.buffer.toString('utf8'), 'audio-seg-2');

    // Historical whiteboard lookup at t0 + 10min MUST NOT leak Page 2 from t0 + 30min!
    const wbEarly = engine2.readWbSnapshotAt(classId, t0 + 10 * 60_000);
    assert.ok(wbEarly);
    assert.equal(wbEarly.snapshot.pages.length, 1);
    assert.equal(wbEarly.snapshot.activePageIndex, 0);
    assert.equal(wbEarly.snapshot.pages[0].elements[0].text, 'Ohm Law');

    const wbLate = engine2.readWbSnapshotAt(classId, t0 + 35 * 60_000);
    assert.ok(wbLate);
    assert.equal(wbLate.snapshot.pages.length, 2);
    assert.equal(wbLate.snapshot.activePageIndex, 1);
    assert.equal(wbLate.snapshot.pages[1].elements[0].text, 'Kirchhoff');

    // Student playback progress survives restart
    const progress = engine2.getStudentProgress('student-abc', classId);
    assert.ok(progress);
    assert.equal(progress.positionMs, 12 * 60_000);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('resizeFrameForQuality genuinely downscales live/DVR frames for 240p–720p and preserves auto', async () => {
  const { default: sharp } = await import('sharp');
  const { resizeFrameForQuality } = await import('../server/liveDvr.ts');

  const sourceBuf = await sharp({
    create: { width: 1280, height: 720, channels: 3, background: { r: 20, g: 40, b: 90 } },
  })
    .png()
    .toBuffer();

  const autoRes = await resizeFrameForQuality(sourceBuf, 'image/png', 'auto');
  assert.equal(autoRes.appliedQuality, 'auto');
  assert.equal(autoRes.contentType, 'image/png');
  assert.equal(autoRes.buffer.equals(sourceBuf), true);

  const q240 = await resizeFrameForQuality(sourceBuf, 'image/png', '240p', 'test-frame-1');
  const meta240 = await sharp(q240.buffer).metadata();
  assert.equal(q240.appliedQuality, '240p');
  assert.equal(q240.contentType, 'image/jpeg');
  assert.ok((meta240.width || 0) <= 426 && (meta240.width || 0) > 0);

  const q480 = await resizeFrameForQuality(sourceBuf, 'image/png', '480p', 'test-frame-1');
  const meta480 = await sharp(q480.buffer).metadata();
  assert.equal(q480.appliedQuality, '480p');
  assert.ok((meta480.width || 0) <= 854 && (meta480.width || 0) > (meta240.width || 0));

  const q720 = await resizeFrameForQuality(sourceBuf, 'image/png', '720p', 'test-frame-1');
  const meta720 = await sharp(q720.buffer).metadata();
  assert.equal(q720.appliedQuality, '720p');
  assert.ok((meta720.width || 0) <= 1280 && (meta720.width || 0) >= (meta480.width || 0));
});

