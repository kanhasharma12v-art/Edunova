import type { Express, Request, Response } from 'express';
import express from 'express';
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import { readJsonWithRollback, writeJsonAtomic } from './ops/backup.ts';

const QUALITY_PROFILES: Record<string, { width: number; quality: number }> = {
  '240p': { width: 426, quality: 52 },
  '360p': { width: 640, quality: 62 },
  '480p': { width: 854, quality: 72 },
  '720p': { width: 1280, quality: 82 },
};

const qualityCache = new Map<string, { buf: Buffer; contentType: string; ts: number }>();
const qualityInFlight = new Map<string, Promise<{ buffer: Buffer; contentType: string; appliedQuality: string }>>();

export async function resizeFrameForQuality(
  buffer: Buffer,
  contentType: string,
  rawQuality: unknown,
  cacheKey?: string
): Promise<{ buffer: Buffer; contentType: string; appliedQuality: string }> {
  const q = String(rawQuality || '').trim().toLowerCase();
  const profile = QUALITY_PROFILES[q];
  if (!profile) {
    return { buffer, contentType, appliedQuality: 'auto' };
  }
  const fullKey = cacheKey ? `${cacheKey}:${q}` : '';
  if (fullKey) {
    const hit = qualityCache.get(fullKey);
    if (hit && Date.now() - hit.ts < 120_000) {
      return { buffer: hit.buf, contentType: hit.contentType, appliedQuality: q };
    }
    const pending = qualityInFlight.get(fullKey);
    if (pending) {
      return pending;
    }
  }
  const task = (async () => {
    try {
      const out = await sharp(buffer)
        .resize({ width: profile.width, withoutEnlargement: true })
        .jpeg({ quality: profile.quality, mozjpeg: false })
        .toBuffer();
      if (fullKey) {
        if (qualityCache.size > 320) {
          const oldest = qualityCache.keys().next().value;
          if (oldest) qualityCache.delete(oldest);
        }
        qualityCache.set(fullKey, { buf: out, contentType: 'image/jpeg', ts: Date.now() });
      }
      return { buffer: out, contentType: 'image/jpeg', appliedQuality: q };
    } catch {
      return { buffer, contentType, appliedQuality: 'auto' };
    } finally {
      if (fullKey) qualityInFlight.delete(fullKey);
    }
  })();
  if (fullKey) {
    qualityInFlight.set(fullKey, task);
  }
  return task;
}

export interface DvrFrameEntry {
  seq: number;
  ts: number;
  offsetMs: number;
  file: string;
  mode: 'camera' | 'screen' | 'whiteboard';
  contentType: string;
  bytes: number;
}

export interface DvrAudioSegmentEntry {
  seq: number;
  startTs: number;
  endTs: number;
  offsetMs: number;
  durationMs: number;
  file: string;
  contentType: string;
  bytes: number;
}

export interface DvrWbSnapshotEntry {
  seq: number;
  ts: number;
  offsetMs: number;
  file: string;
  activePageIndex: number;
  pageCount: number;
  bytes: number;
}

export interface DvrEventEntry {
  id: string;
  ts: number;
  offsetMs: number;
  type: 'chat' | 'doubt' | 'poll' | 'announcement' | 'mode' | 'page' | 'recording_gap';
  author?: string;
  summary: string;
  payload?: Record<string, any>;
}

export interface DvrGapEntry {
  startTs: number;
  endTs: number;
  startOffsetMs: number;
  endOffsetMs: number;
  durationMs: number;
}

export interface DvrManifest {
  classId: string;
  status: 'LIVE' | 'ENDED' | 'PROCESSING' | 'AVAILABLE' | 'FAILED';
  startedAtTs: number;
  endedAtTs: number | null;
  latestTs: number;
  frameSeq: number;
  audioSeq: number;
  wbSeq: number;
  frames: DvrFrameEntry[];
  audioSegments: DvrAudioSegmentEntry[];
  wbSnapshots: DvrWbSnapshotEntry[];
  events: DvrEventEntry[];
  gaps: DvrGapEntry[];
  updatedAt: string;
}

export interface PlaybackProgressEntry {
  userId: string;
  classId: string;
  positionMs: number; // offset from session start (or media currentTime * 1000)
  cursorTs: number;   // absolute epoch ms for live DVR
  durationMs: number;
  updatedAt: string;
}

export interface LiveDvrActor {
  role: 'admin' | 'teacher' | 'student';
  uid: string;
  name: string;
}

export interface LiveDvrOptions {
  uploadsDir: string;
  dataDir: string;
  resolveActor: (req: Request) => LiveDvrActor;
}

const GAP_THRESHOLD_MS = 12_000;
const MIN_FRAME_INTERVAL_MS = 700;
const MIN_WB_INTERVAL_MS = 450;
const MAX_EVENTS_PER_CLASS = 1_500;
const MAX_FRAMES_PER_CLASS = 10_800; // 3 hours @ 1 frame/sec or 6 hours @ 1 frame/2s
const MAX_AUDIO_SEGMENTS_PER_CLASS = 7_200; // 6 hours @ 3s segments
const MAX_WB_SNAPSHOTS_PER_CLASS = 2_400;

export function sanitizeDvrId(raw: unknown): string {
  return String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 120);
}

function binarySearchLastLe<T>(arr: T[], target: number, getVal: (item: T) => number): T | null {
  if (arr.length === 0) return null;
  let lo = 0;
  let hi = arr.length - 1;
  let best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (getVal(arr[mid]) <= target) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best >= 0 ? arr[best] : arr[0];
}

export class LiveDvrEngine {
  private readonly dvrRootDir: string;
  private readonly progressFile: string;
  private readonly manifests = new Map<string, DvrManifest>();
  private readonly dirtyTimers = new Map<string, NodeJS.Timeout>();
  private progressMap: Record<string, PlaybackProgressEntry> = {};

  constructor(uploadsDir: string, dataDir: string) {
    this.dvrRootDir = path.resolve(uploadsDir, 'live_dvr');
    this.progressFile = path.resolve(dataDir, 'playback_progress.json');
    fs.mkdirSync(this.dvrRootDir, { recursive: true });
    this.loadProgress();
  }

  private loadProgress() {
    try {
      const loaded = readJsonWithRollback<Record<string, PlaybackProgressEntry>>(this.progressFile, {});
      if (loaded && typeof loaded === 'object') {
        this.progressMap = loaded;
      }
    } catch {
      this.progressMap = {};
    }
  }

  private saveProgress() {
    try {
      writeJsonAtomic(this.progressFile, this.progressMap, 0o600);
    } catch (err) {
      console.warn('Could not persist playback progress:', err);
    }
  }

  private getClassDir(safeClassId: string): string {
    const dir = path.resolve(this.dvrRootDir, safeClassId);
    if (!dir.startsWith(this.dvrRootDir + path.sep)) {
      throw new Error('Invalid DVR class path.');
    }
    return dir;
  }

  private getManifestPath(safeClassId: string): string {
    return path.join(this.getClassDir(safeClassId), 'manifest.json');
  }

  private ensureDirs(safeClassId: string): string {
    const base = this.getClassDir(safeClassId);
    fs.mkdirSync(path.join(base, 'frames'), { recursive: true });
    fs.mkdirSync(path.join(base, 'audio'), { recursive: true });
    fs.mkdirSync(path.join(base, 'wb'), { recursive: true });
    return base;
  }

  public getManifest(rawClassId: string, createIfMissing = false): DvrManifest | null {
    const classId = sanitizeDvrId(rawClassId);
    if (!classId) return null;
    const cached = this.manifests.get(classId);
    if (cached) return cached;

    const manifestPath = this.getManifestPath(classId);
    if (fs.existsSync(manifestPath)) {
      const loaded = readJsonWithRollback<DvrManifest | null>(manifestPath, null);
      if (loaded && loaded.classId) {
        loaded.frames = Array.isArray(loaded.frames) ? loaded.frames : [];
        loaded.audioSegments = Array.isArray(loaded.audioSegments) ? loaded.audioSegments : [];
        loaded.wbSnapshots = Array.isArray(loaded.wbSnapshots) ? loaded.wbSnapshots : [];
        loaded.events = Array.isArray(loaded.events) ? loaded.events : [];
        loaded.gaps = Array.isArray(loaded.gaps) ? loaded.gaps : [];
        this.manifests.set(classId, loaded);
        return loaded;
      }
    }

    if (!createIfMissing) return null;
    const now = Date.now();
    const fresh: DvrManifest = {
      classId,
      status: 'LIVE',
      startedAtTs: now,
      endedAtTs: null,
      latestTs: now,
      frameSeq: 0,
      audioSeq: 0,
      wbSeq: 0,
      frames: [],
      audioSegments: [],
      wbSnapshots: [],
      events: [],
      gaps: [],
      updatedAt: new Date(now).toISOString(),
    };
    this.ensureDirs(classId);
    this.manifests.set(classId, fresh);
    this.flushManifest(classId);
    return fresh;
  }

  private scheduleManifestFlush(safeClassId: string) {
    if (this.dirtyTimers.has(safeClassId)) return;
    const timer = setTimeout(() => {
      this.dirtyTimers.delete(safeClassId);
      this.flushManifest(safeClassId);
    }, 600);
    timer.unref?.();
    this.dirtyTimers.set(safeClassId, timer);
  }

  public flushManifest(rawClassId: string) {
    const classId = sanitizeDvrId(rawClassId);
    if (!classId) return;
    const m = this.manifests.get(classId);
    if (!m) return;
    try {
      this.ensureDirs(classId);
      m.updatedAt = new Date().toISOString();
      writeJsonAtomic(this.getManifestPath(classId), m);
    } catch (err) {
      console.warn(`DVR manifest flush warning (${classId}):`, err);
    }
  }

  private maybeRecordGap(m: DvrManifest, nowTs: number) {
    if (m.status !== 'LIVE') return;
    const prev = m.frames.length > 0 ? m.frames[m.frames.length - 1].ts : m.latestTs;
    if (m.frames.length > 0 && nowTs - prev >= GAP_THRESHOLD_MS) {
      const gap: DvrGapEntry = {
        startTs: prev,
        endTs: nowTs,
        startOffsetMs: Math.max(0, prev - m.startedAtTs),
        endOffsetMs: Math.max(0, nowTs - m.startedAtTs),
        durationMs: nowTs - prev,
      };
      m.gaps.push(gap);
      if (m.gaps.length > 100) m.gaps.shift();
      m.events.push({
        id: `gap_${nowTs}`,
        ts: nowTs,
        offsetMs: gap.endOffsetMs,
        type: 'recording_gap',
        summary: `Recording paused/interrupted for ${Math.round(gap.durationMs / 1000)}s`,
      });
    }
  }

  public appendFrame(params: {
    classId: string;
    buffer: Buffer;
    contentType: string;
    mode: 'camera' | 'screen' | 'whiteboard';
    ts?: number;
    force?: boolean;
  }): DvrFrameEntry | null {
    const classId = sanitizeDvrId(params.classId);
    if (!classId || !params.buffer || params.buffer.length === 0) return null;
    const m = this.getManifest(classId, true)!;
    const now = typeof params.ts === 'number' && Number.isFinite(params.ts) ? params.ts : Date.now();
    if (m.frames.length === 0 && m.audioSegments.length === 0 && m.wbSnapshots.length === 0) {
      m.startedAtTs = now;
      m.latestTs = now;
    } else if (now < m.startedAtTs) {
      m.startedAtTs = now;
    }
    const last = m.frames[m.frames.length - 1];
    if (!params.force && last && last.mode === params.mode && now - last.ts < MIN_FRAME_INTERVAL_MS) {
      return last;
    }

    this.maybeRecordGap(m, now);
    this.ensureDirs(classId);

    const ext = params.contentType === 'image/webp' ? 'webp' : params.contentType === 'image/png' ? 'png' : 'jpg';
    m.frameSeq += 1;
    const fileName = `f_${String(m.frameSeq).padStart(6, '0')}.${ext}`;
    const fullPath = path.resolve(this.getClassDir(classId), 'frames', fileName);
    if (!fullPath.startsWith(this.getClassDir(classId) + path.sep)) return null;
    fs.writeFileSync(fullPath, params.buffer);

    const entry: DvrFrameEntry = {
      seq: m.frameSeq,
      ts: now,
      offsetMs: Math.max(0, now - m.startedAtTs),
      file: fileName,
      mode: params.mode,
      contentType: params.contentType,
      bytes: params.buffer.length,
    };
    m.frames.push(entry);
    if (m.frames.length > MAX_FRAMES_PER_CLASS) {
      m.frames.shift();
    }
    if (now > m.latestTs) m.latestTs = now;
    if (m.status !== 'LIVE') m.status = 'LIVE';
    this.scheduleManifestFlush(classId);
    return entry;
  }

  public appendAudioSegment(params: {
    classId: string;
    buffer: Buffer;
    contentType: string;
    startTs?: number;
    durationMs?: number;
  }): DvrAudioSegmentEntry | null {
    const classId = sanitizeDvrId(params.classId);
    if (!classId || !params.buffer || params.buffer.length === 0) return null;
    const m = this.getManifest(classId, true)!;
    const now = Date.now();
    const durationMs = Math.max(500, Math.min(30_000, Number(params.durationMs) || 3_000));
    const startTs = typeof params.startTs === 'number' && Number.isFinite(params.startTs) ? params.startTs : now - durationMs;
    const endTs =
      typeof params.startTs === 'number' && Number.isFinite(params.startTs)
        ? startTs + durationMs
        : Math.max(startTs + 250, now);
    if (m.frames.length === 0 && m.audioSegments.length === 0 && m.wbSnapshots.length === 0) {
      m.startedAtTs = startTs;
      m.latestTs = endTs;
    } else if (startTs < m.startedAtTs) {
      m.startedAtTs = startTs;
    }

    this.ensureDirs(classId);
    const ext = params.contentType.includes('mp4') ? 'm4a' : params.contentType.includes('ogg') ? 'ogg' : 'webm';
    m.audioSeq += 1;
    const fileName = `a_${String(m.audioSeq).padStart(6, '0')}.${ext}`;
    const fullPath = path.resolve(this.getClassDir(classId), 'audio', fileName);
    if (!fullPath.startsWith(this.getClassDir(classId) + path.sep)) return null;
    fs.writeFileSync(fullPath, params.buffer);

    const entry: DvrAudioSegmentEntry = {
      seq: m.audioSeq,
      startTs,
      endTs,
      offsetMs: Math.max(0, startTs - m.startedAtTs),
      durationMs: endTs - startTs,
      file: fileName,
      contentType: params.contentType || 'audio/webm',
      bytes: params.buffer.length,
    };
    m.audioSegments.push(entry);
    if (m.audioSegments.length > MAX_AUDIO_SEGMENTS_PER_CLASS) {
      m.audioSegments.shift();
    }
    if (endTs > m.latestTs) m.latestTs = endTs;
    this.scheduleManifestFlush(classId);
    return entry;
  }

  public appendWhiteboardSnapshot(params: {
    classId: string;
    pages: any[];
    activePageIndex: number;
    zoom?: number;
    pan?: { x: number; y: number };
    ts?: number;
    teacherPresence?: {
      activeTool?: string;
      activeColor?: string;
      activeWidth?: number;
      activePanel?: string | null;
      cursorX?: number;
      cursorY?: number;
      cursorDown?: boolean;
      updatedAt?: number;
    } | null;
  }): DvrWbSnapshotEntry | null {
    const classId = sanitizeDvrId(params.classId);
    if (!classId || !Array.isArray(params.pages)) return null;
    const m = this.getManifest(classId, true)!;
    const now = typeof params.ts === 'number' && Number.isFinite(params.ts) ? params.ts : Date.now();
    if (m.frames.length === 0 && m.audioSegments.length === 0 && m.wbSnapshots.length === 0) {
      m.startedAtTs = now;
      m.latestTs = now;
    } else if (now < m.startedAtTs) {
      m.startedAtTs = now;
    }
    const last = m.wbSnapshots[m.wbSnapshots.length - 1];
    if (last && now - last.ts < MIN_WB_INTERVAL_MS && last.activePageIndex === params.activePageIndex) {
      return last;
    }

    this.ensureDirs(classId);
    m.wbSeq += 1;
    const fileName = `w_${String(m.wbSeq).padStart(6, '0')}.json`;
    const fullPath = path.resolve(this.getClassDir(classId), 'wb', fileName);
    if (!fullPath.startsWith(this.getClassDir(classId) + path.sep)) return null;

    const rawTp = params.teacherPresence && typeof params.teacherPresence === 'object' ? params.teacherPresence : null;
    const sanitizedPresence = rawTp
      ? {
          ...(typeof rawTp.activeTool === 'string' ? { activeTool: rawTp.activeTool.slice(0, 40) } : {}),
          ...(typeof rawTp.activeColor === 'string' ? { activeColor: rawTp.activeColor.slice(0, 24) } : {}),
          ...(typeof rawTp.activeWidth === 'number' && Number.isFinite(rawTp.activeWidth)
            ? { activeWidth: Math.max(1, Math.min(80, rawTp.activeWidth)) }
            : {}),
          ...(rawTp.activePanel === null
            ? { activePanel: null }
            : typeof rawTp.activePanel === 'string'
            ? { activePanel: rawTp.activePanel.slice(0, 48) }
            : {}),
          ...(typeof rawTp.cursorX === 'number' && Number.isFinite(rawTp.cursorX)
            ? { cursorX: Math.max(0, Math.min(1, rawTp.cursorX)) }
            : {}),
          ...(typeof rawTp.cursorY === 'number' && Number.isFinite(rawTp.cursorY)
            ? { cursorY: Math.max(0, Math.min(1, rawTp.cursorY)) }
            : {}),
          ...(typeof rawTp.cursorDown === 'boolean' ? { cursorDown: rawTp.cursorDown } : {}),
        }
      : undefined;

    const payload = JSON.stringify({
      ts: now,
      offsetMs: Math.max(0, now - m.startedAtTs),
      activePageIndex: Math.max(0, Math.min(params.pages.length - 1, Number(params.activePageIndex) || 0)),
      zoom: typeof params.zoom === 'number' ? params.zoom : 1,
      pan: params.pan && typeof params.pan.x === 'number' && typeof params.pan.y === 'number' ? params.pan : { x: 0, y: 0 },
      pages: params.pages,
      ...(sanitizedPresence ? { teacherPresence: sanitizedPresence } : {}),
    });
    const bytes = Buffer.byteLength(payload, 'utf8');
    if (bytes > 2 * 1024 * 1024) return null; // safety cap per snapshot
    fs.writeFileSync(fullPath, payload, 'utf8');

    const entry: DvrWbSnapshotEntry = {
      seq: m.wbSeq,
      ts: now,
      offsetMs: Math.max(0, now - m.startedAtTs),
      file: fileName,
      activePageIndex: Math.max(0, Number(params.activePageIndex) || 0),
      pageCount: params.pages.length,
      bytes,
    };
    m.wbSnapshots.push(entry);
    if (m.wbSnapshots.length > MAX_WB_SNAPSHOTS_PER_CLASS) {
      m.wbSnapshots.shift();
    }
    if (now > m.latestTs) m.latestTs = now;
    this.scheduleManifestFlush(classId);
    return entry;
  }

  public appendEvent(params: {
    classId: string;
    type: DvrEventEntry['type'];
    author?: string;
    summary: string;
    payload?: Record<string, any>;
    ts?: number;
  }): DvrEventEntry | null {
    const classId = sanitizeDvrId(params.classId);
    if (!classId || !params.summary) return null;
    const m = this.getManifest(classId, true)!;
    const now = typeof params.ts === 'number' && Number.isFinite(params.ts) ? params.ts : Date.now();
    const entry: DvrEventEntry = {
      id: `evt_${now}_${Math.random().toString(36).slice(2, 6)}`,
      ts: now,
      offsetMs: Math.max(0, now - m.startedAtTs),
      type: params.type,
      author: params.author ? String(params.author).slice(0, 60) : undefined,
      summary: String(params.summary).slice(0, 300),
      ...(params.payload ? { payload: params.payload } : {}),
    };
    m.events.push(entry);
    if (m.events.length > MAX_EVENTS_PER_CLASS) m.events.shift();
    if (now > m.latestTs) m.latestTs = now;
    this.scheduleManifestFlush(classId);
    return entry;
  }

  public markEnded(rawClassId: string, status: DvrManifest['status'] = 'ENDED') {
    const m = this.getManifest(rawClassId, false);
    if (!m) return;
    m.status = status;
    m.endedAtTs = m.endedAtTs || Date.now();
    this.flushManifest(m.classId);
  }

  public readFrameAt(rawClassId: string, targetTs: number): { entry: DvrFrameEntry; buffer: Buffer } | null {
    const m = this.getManifest(rawClassId, false);
    if (!m || m.frames.length === 0) return null;
    const entry = targetTs > 0 ? binarySearchLastLe(m.frames, targetTs, (f) => f.ts) : m.frames[m.frames.length - 1];
    if (!entry) return null;
    const fullPath = path.resolve(this.getClassDir(m.classId), 'frames', path.basename(entry.file));
    if (!fullPath.startsWith(this.getClassDir(m.classId) + path.sep) || !fs.existsSync(fullPath)) return null;
    return { entry, buffer: fs.readFileSync(fullPath) };
  }

  public readAudioAt(rawClassId: string, targetTs: number): { entry: DvrAudioSegmentEntry; buffer: Buffer } | null {
    const m = this.getManifest(rawClassId, false);
    if (!m || m.audioSegments.length === 0) return null;
    const entry = targetTs > 0
      ? binarySearchLastLe(m.audioSegments, targetTs, (a) => a.startTs)
      : m.audioSegments[m.audioSegments.length - 1];
    if (!entry) return null;
    const fullPath = path.resolve(this.getClassDir(m.classId), 'audio', path.basename(entry.file));
    if (!fullPath.startsWith(this.getClassDir(m.classId) + path.sep) || !fs.existsSync(fullPath)) return null;
    return { entry, buffer: fs.readFileSync(fullPath) };
  }

  public readWbSnapshotAt(rawClassId: string, targetTs: number): { entry: DvrWbSnapshotEntry; snapshot: any } | null {
    const m = this.getManifest(rawClassId, false);
    if (!m || m.wbSnapshots.length === 0) return null;
    const entry = targetTs > 0
      ? binarySearchLastLe(m.wbSnapshots, targetTs, (w) => w.ts)
      : m.wbSnapshots[m.wbSnapshots.length - 1];
    if (!entry) return null;
    const fullPath = path.resolve(this.getClassDir(m.classId), 'wb', path.basename(entry.file));
    if (!fullPath.startsWith(this.getClassDir(m.classId) + path.sep) || !fs.existsSync(fullPath)) return null;
    try {
      const snapshot = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
      return { entry, snapshot };
    } catch {
      return null;
    }
  }

  public saveStudentProgress(entry: PlaybackProgressEntry): PlaybackProgressEntry {
    const key = `${sanitizeDvrId(entry.userId)}::${sanitizeDvrId(entry.classId)}`;
    const record: PlaybackProgressEntry = {
      userId: sanitizeDvrId(entry.userId),
      classId: sanitizeDvrId(entry.classId),
      positionMs: Math.max(0, Number(entry.positionMs) || 0),
      cursorTs: Math.max(0, Number(entry.cursorTs) || 0),
      durationMs: Math.max(0, Number(entry.durationMs) || 0),
      updatedAt: new Date().toISOString(),
    };
    this.progressMap[key] = record;
    this.saveProgress();
    return record;
  }

  public getStudentProgress(userId: string, classId: string): PlaybackProgressEntry | null {
    const key = `${sanitizeDvrId(userId)}::${sanitizeDvrId(classId)}`;
    return this.progressMap[key] || null;
  }
}

export function registerLiveDvrRoutes(app: Express, opts: LiveDvrOptions): LiveDvrEngine {
  const engine = new LiveDvrEngine(opts.uploadsDir, opts.dataDir);

  // Full-session manifest (timeline bounds, gaps, counts, optional incremental slice)
  app.get('/api/live/dvr/:classId/manifest', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const classId = sanitizeDvrId(req.params.classId);
    if (!classId) return res.status(400).json({ error: 'Invalid classId.' });
    const m = engine.getManifest(classId, false);
    if (!m) {
      return res.json({
        ok: true,
        exists: false,
        classId,
        status: 'NOT_STARTED',
        startedAtTs: null,
        latestTs: null,
        durationMs: 0,
        frameCount: 0,
        audioCount: 0,
        wbCount: 0,
        gaps: [],
        frames: [],
        audioSegments: [],
      });
    }
    const sinceTs = Number(req.query.sinceTs || 0);
    const oldestTs = m.frames[0]?.ts || m.audioSegments[0]?.startTs || m.startedAtTs;
    const newestTs = m.latestTs || oldestTs;
    const includeLists = req.query.lite !== '1';
    return res.json({
      ok: true,
      exists: true,
      classId: m.classId,
      status: m.status,
      startedAtTs: m.startedAtTs,
      endedAtTs: m.endedAtTs,
      oldestTs,
      newestTs,
      durationMs: Math.max(0, newestTs - m.startedAtTs),
      frameCount: m.frames.length,
      audioCount: m.audioSegments.length,
      wbCount: m.wbSnapshots.length,
      gaps: m.gaps,
      ...(includeLists
        ? {
            frames: (sinceTs > 0 ? m.frames.filter((f) => f.ts > sinceTs) : m.frames).map((f) => ({
              seq: f.seq,
              ts: f.ts,
              offsetMs: f.offsetMs,
              mode: f.mode,
            })),
            audioSegments: (sinceTs > 0 ? m.audioSegments.filter((a) => a.endTs > sinceTs) : m.audioSegments).map(
              (a) => ({
                seq: a.seq,
                startTs: a.startTs,
                endTs: a.endTs,
                offsetMs: a.offsetMs,
                durationMs: a.durationMs,
              })
            ),
          }
        : {}),
    });
  });

  // Publish visual keyframe to disk (supports 3+ hour sessions!)
  app.post(
    '/api/live/dvr/:classId/frame',
    express.raw({ type: ['image/jpeg', 'image/webp', 'image/png'], limit: '1mb' }),
    (req: Request, res: Response) => {
      const actor = opts.resolveActor(req);
      if (actor.role !== 'teacher' && actor.role !== 'admin') {
        return res.status(403).json({ error: 'Only teachers or admins can write DVR frames.' });
      }
      const buf = Buffer.isBuffer(req.body) ? req.body : null;
      if (!buf || buf.length === 0) return res.status(400).json({ error: 'Empty frame payload.' });
      const rawMode = String(req.query.mode || 'camera');
      const mode: 'camera' | 'screen' | 'whiteboard' =
        rawMode === 'whiteboard' ? 'whiteboard' : rawMode === 'screen' ? 'screen' : 'camera';
      const contentType = String(req.headers['content-type'] || 'image/jpeg').split(';')[0].trim();
      const entry = engine.appendFrame({
        classId: String(req.params.classId),
        buffer: buf,
        contentType,
        mode,
        force: req.query.force === '1',
      });
      if (!entry) return res.status(400).json({ error: 'Could not store DVR frame.' });
      return res.json({ ok: true, entry });
    }
  );

  // Read frame at or before timestamp (supports real chunk resolution via ?quality=240p|360p|480p|720p)
  app.get('/api/live/dvr/:classId/frame', async (req: Request, res: Response) => {
    const targetTs = Number(req.query.ts || 0);
    const result = engine.readFrameAt(String(req.params.classId), targetTs);
    if (!result) return res.status(204).end();
    const shaped = await resizeFrameForQuality(
      result.buffer,
      result.entry.contentType,
      req.query.quality,
      `dvr:${req.params.classId}:${result.entry.ts}`
    );
    res.setHeader('Content-Type', shaped.contentType);
    res.setHeader('Cache-Control', 'public, max-age=3600, immutable');
    res.setHeader('X-Dvr-Ts', String(result.entry.ts));
    res.setHeader('X-Dvr-Offset-Ms', String(result.entry.offsetMs));
    res.setHeader('X-Dvr-Mode', result.entry.mode);
    res.setHeader('X-Stream-Quality', shaped.appliedQuality);
    return res.status(200).send(shaped.buffer);
  });

  // Publish audio segment to disk
  app.post(
    '/api/live/dvr/:classId/audio',
    express.raw({ type: ['audio/*', 'application/octet-stream'], limit: '2mb' }),
    (req: Request, res: Response) => {
      const actor = opts.resolveActor(req);
      if (actor.role !== 'teacher' && actor.role !== 'admin') {
        return res.status(403).json({ error: 'Only teachers or admins can write DVR audio.' });
      }
      const buf = Buffer.isBuffer(req.body) ? req.body : null;
      if (!buf || buf.length === 0) return res.status(400).json({ error: 'Empty audio payload.' });
      const contentType = String(req.headers['content-type'] || 'audio/webm').split(';')[0].trim();
      const entry = engine.appendAudioSegment({
        classId: String(req.params.classId),
        buffer: buf,
        contentType,
        startTs: Number(req.query.startTs || 0) || undefined,
        durationMs: Number(req.query.durationMs || 0) || undefined,
      });
      if (!entry) return res.status(400).json({ error: 'Could not store DVR audio segment.' });
      return res.json({ ok: true, entry });
    }
  );

  // Read audio segment covering timestamp
  app.get('/api/live/dvr/:classId/audio', (req: Request, res: Response) => {
    const targetTs = Number(req.query.ts || 0);
    const result = engine.readAudioAt(String(req.params.classId), targetTs);
    if (!result) return res.status(204).end();
    res.setHeader('Content-Type', result.entry.contentType);
    res.setHeader('Cache-Control', 'public, max-age=3600, immutable');
    res.setHeader('X-Dvr-Seq', String(result.entry.seq));
    res.setHeader('X-Dvr-Start-Ts', String(result.entry.startTs));
    res.setHeader('X-Dvr-End-Ts', String(result.entry.endTs));
    res.setHeader('X-Dvr-Duration-Ms', String(result.entry.durationMs));
    return res.status(200).send(result.buffer);
  });

  // Publish historical whiteboard snapshot
  app.post('/api/live/dvr/:classId/whiteboard', (req: Request, res: Response) => {
    const actor = opts.resolveActor(req);
    if (actor.role !== 'teacher' && actor.role !== 'admin') {
      return res.status(403).json({ error: 'Only teachers or admins can publish whiteboard snapshots.' });
    }
    const { pages, activePageIndex = 0, zoom = 1, pan = { x: 0, y: 0 }, ts, teacherPresence } = req.body || {};
    if (!Array.isArray(pages)) return res.status(400).json({ error: 'pages array is required.' });
    const entry = engine.appendWhiteboardSnapshot({
      classId: String(req.params.classId),
      pages,
      activePageIndex: Number(activePageIndex) || 0,
      zoom: typeof zoom === 'number' ? zoom : 1,
      pan,
      ts: typeof ts === 'number' ? ts : undefined,
      teacherPresence,
    });
    if (!entry) return res.status(400).json({ error: 'Could not store whiteboard snapshot.' });
    return res.json({ ok: true, entry });
  });

  // Fetch exact historical whiteboard state at or before viewer's timestamp
  app.get('/api/live/dvr/:classId/whiteboard', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const targetTs = Number(req.query.ts || 0);
    const result = engine.readWbSnapshotAt(String(req.params.classId), targetTs);
    if (!result) return res.json({ ok: true, exists: false, snapshot: null });
    return res.json({ ok: true, exists: true, entry: result.entry, snapshot: result.snapshot });
  });

  // Timestamped classroom events (chat, doubts, polls, announcements)
  app.post('/api/live/dvr/:classId/event', (req: Request, res: Response) => {
    const actor = opts.resolveActor(req);
    const { type = 'chat', summary, payload, ts } = req.body || {};
    const allowed: DvrEventEntry['type'][] = ['chat', 'doubt', 'poll', 'announcement', 'mode', 'page'];
    const safeType = allowed.includes(type) ? type : 'chat';
    if (!summary) return res.status(400).json({ error: 'summary is required.' });
    const entry = engine.appendEvent({
      classId: String(req.params.classId),
      type: safeType,
      author: actor.name,
      summary: String(summary),
      payload: payload && typeof payload === 'object' ? payload : undefined,
      ts: typeof ts === 'number' ? ts : undefined,
    });
    return res.json({ ok: true, entry });
  });

  app.get('/api/live/dvr/:classId/events', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const m = engine.getManifest(String(req.params.classId), false);
    if (!m) return res.json({ ok: true, events: [] });
    const upToTs = Number(req.query.upToTs || 0);
    const events = upToTs > 0 ? m.events.filter((e) => e.ts <= upToTs) : m.events;
    return res.json({ ok: true, events: events.slice(-250) });
  });

  // Per-student persistent playback progress (Resume Watching across refresh/device)
  app.get('/api/live/dvr/:classId/progress', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const actor = opts.resolveActor(req);
    const userId = String(req.query.userId || actor.uid || '').trim();
    if (!userId || userId === 'anonymous') return res.json({ ok: true, progress: null });
    const progress = engine.getStudentProgress(userId, String(req.params.classId));
    return res.json({ ok: true, progress });
  });

  app.post('/api/live/dvr/:classId/progress', (req: Request, res: Response) => {
    const actor = opts.resolveActor(req);
    const userId = String(req.body?.userId || actor.uid || '').trim();
    if (!userId || userId === 'anonymous') {
      return res.status(400).json({ error: 'userId is required to save playback progress.' });
    }
    const saved = engine.saveStudentProgress({
      userId,
      classId: String(req.params.classId),
      positionMs: Number(req.body?.positionMs) || 0,
      cursorTs: Number(req.body?.cursorTs) || 0,
      durationMs: Number(req.body?.durationMs) || 0,
      updatedAt: new Date().toISOString(),
    });
    return res.json({ ok: true, progress: saved });
  });

  return engine;
}
