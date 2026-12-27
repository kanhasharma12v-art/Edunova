import type { Express, Request, Response } from 'express';
import path from 'path';
import { readJsonWithRollback, writeJsonAtomic } from './ops/backup.ts';

export interface ReplayCommentRecord {
  id: string;
  classId: string;
  parentId: string | null;
  userId: string;
  userName: string;
  userRole: 'student' | 'teacher' | 'admin';
  userPhoto: string | null;
  text: string;
  likes: string[];
  reportedBy: string[];
  pinned: boolean;
  hidden: boolean;
  deleted: boolean;
  createdAt: string;
  updatedAt: string;
}

export type WatchStatus = 'not_watched' | 'in_progress' | 'watched';

export interface WatchProgressRecord {
  userId: string;
  classId: string;
  status: WatchStatus;
  positionSec: number;
  durationSec: number;
  watchedRanges: Array<[number, number]>;
  uniqueWatchedSec: number;
  progressPct: number;
  completedAt: string | null;
  updatedAt: string;
}

export interface QuizDraftRecord {
  userId: string;
  quizId: string;
  answers: number[];
  currentIndex: number;
  startedAt: string;
  updatedAt: string;
}

export interface QuizAttemptRecord {
  id: string;
  quizId: string;
  quizTitle: string;
  userId: string;
  score: number;
  total: number;
  answers: number[];
  completedAt: string;
}

export interface ReplayStoreActor {
  role: 'admin' | 'teacher' | 'student';
  uid: string;
  name: string;
  photoURL?: string | null;
}

export interface ReplayStoreOptions {
  dataDir: string;
  resolveActor: (req: Request) => ReplayStoreActor;
}

export function sanitizeStoreId(raw: unknown): string {
  return String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 128);
}

/**
 * Merges overlapping or adjacent [start, end] playback ranges so
 * real watched time cannot be double-counted or faked by scrubbing.
 */
export function mergeWatchedRanges(
  existing: Array<[number, number]>,
  additions: Array<[number, number]>,
  durationSec: number
): Array<[number, number]> {
  const maxDur = durationSec > 0 && Number.isFinite(durationSec) ? durationSec : 86_400;
  const cleaned: Array<[number, number]> = [];
  for (const r of [...existing, ...additions]) {
    if (!Array.isArray(r) || r.length !== 2) continue;
    const s = Math.max(0, Math.min(maxDur, Number(r[0]) || 0));
    const e = Math.max(0, Math.min(maxDur, Number(r[1]) || 0));
    if (e <= s) continue;
    // Ignore suspicious huge single jump segments (> 30s) in a single heartbeat
    if (e - s > 35 && additions.includes(r)) continue;
    cleaned.push([Math.round(s * 10) / 10, Math.round(e * 10) / 10]);
  }
  if (cleaned.length === 0) return [];
  cleaned.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [cleaned[0]];
  for (let i = 1; i < cleaned.length; i += 1) {
    const prev = merged[merged.length - 1];
    const cur = cleaned[i];
    if (cur[0] <= prev[1] + 1.5) {
      prev[1] = Math.max(prev[1], cur[1]);
    } else {
      merged.push([cur[0], cur[1]]);
    }
  }
  // Keep compact (at most 120 intervals per lecture)
  return merged.slice(-120);
}

export function sumWatchedRanges(ranges: Array<[number, number]>): number {
  let total = 0;
  for (const [s, e] of ranges) {
    if (e > s) total += e - s;
  }
  return Math.round(total * 10) / 10;
}

export class ReplayStore {
  private readonly commentsFile: string;
  private readonly watchFile: string;
  private readonly quizFile: string;

  private commentsByClass: Record<string, ReplayCommentRecord[]> = {};
  private watchByKey: Record<string, WatchProgressRecord> = {};
  private quizState: {
    drafts: Record<string, QuizDraftRecord>;
    attempts: Record<string, QuizAttemptRecord[]>;
  } = { drafts: {}, attempts: {} };

  constructor(dataDir: string) {
    this.commentsFile = path.resolve(dataDir, 'replay_comments.json');
    this.watchFile = path.resolve(dataDir, 'watch_progress.json');
    this.quizFile = path.resolve(dataDir, 'lecture_quiz_state.json');
    this.loadAll();
  }

  private loadAll() {
    const c = readJsonWithRollback<Record<string, ReplayCommentRecord[]>>(this.commentsFile, {});
    if (c && typeof c === 'object') this.commentsByClass = c;

    const w = readJsonWithRollback<Record<string, WatchProgressRecord>>(this.watchFile, {});
    if (w && typeof w === 'object') this.watchByKey = w;

    const q = readJsonWithRollback<{
      drafts: Record<string, QuizDraftRecord>;
      attempts: Record<string, QuizAttemptRecord[]>;
    }>(this.quizFile, { drafts: {}, attempts: {} });
    if (q && typeof q === 'object') {
      this.quizState = {
        drafts: q.drafts && typeof q.drafts === 'object' ? q.drafts : {},
        attempts: q.attempts && typeof q.attempts === 'object' ? q.attempts : {},
      };
    }
  }

  private persistComments() {
    writeJsonAtomic(this.commentsFile, this.commentsByClass, 0o600);
  }

  private persistWatch() {
    writeJsonAtomic(this.watchFile, this.watchByKey, 0o600);
  }

  private persistQuiz() {
    writeJsonAtomic(this.quizFile, this.quizState, 0o600);
  }

  // ==================== REPLAY COMMENTS ====================
  public listComments(params: {
    classId: string;
    viewerId?: string;
    isModerator?: boolean;
    sort?: 'newest' | 'oldest' | 'top';
    limit?: number;
    offset?: number;
  }) {
    const cid = sanitizeStoreId(params.classId);
    const all = (this.commentsByClass[cid] || []).filter((c) => {
      if (c.deleted) return false;
      if (c.hidden && !params.isModerator && c.userId !== params.viewerId) return false;
      return true;
    });
    const viewerId = sanitizeStoreId(params.viewerId || '');
    const mapComment = (c: ReplayCommentRecord) => ({
      id: c.id,
      classId: c.classId,
      parentId: c.parentId,
      userId: c.userId,
      userName: c.userName,
      userRole: c.userRole,
      userPhoto: c.userPhoto,
      text: c.text,
      likeCount: c.likes.length,
      likedByMe: Boolean(viewerId && c.likes.includes(viewerId)),
      reportCount: c.reportedBy.length,
      reportedByMe: Boolean(viewerId && c.reportedBy.includes(viewerId)),
      pinned: c.pinned,
      hidden: c.hidden,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
    });

    const repliesByParent = new Map<string, ReturnType<typeof mapComment>[]>();
    const topLevel: ReplayCommentRecord[] = [];
    for (const c of all) {
      if (c.parentId) {
        const list = repliesByParent.get(c.parentId) || [];
        list.push(mapComment(c));
        repliesByParent.set(c.parentId, list);
      } else {
        topLevel.push(c);
      }
    }

    const sort = params.sort || 'newest';
    topLevel.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (sort === 'top') {
        const diff = b.likes.length - a.likes.length;
        if (diff !== 0) return diff;
      }
      const tA = Date.parse(a.createdAt) || 0;
      const tB = Date.parse(b.createdAt) || 0;
      return sort === 'oldest' ? tA - tB : tB - tA;
    });

    for (const [, list] of repliesByParent) {
      list.sort((a, b) => (Date.parse(a.createdAt) || 0) - (Date.parse(b.createdAt) || 0));
    }

    const total = topLevel.length;
    const totalWithReplies = all.length;
    const offset = Math.max(0, Number(params.offset) || 0);
    const limit = Math.max(1, Math.min(50, Number(params.limit) || 20));
    const slice = topLevel.slice(offset, offset + limit).map((c) => ({
      ...mapComment(c),
      replies: repliesByParent.get(c.id) || [],
    }));

    return {
      comments: slice,
      total,
      totalWithReplies,
      offset,
      limit,
      hasMore: offset + limit < total,
    };
  }

  public addComment(input: {
    classId: string;
    parentId?: string | null;
    userId: string;
    userName: string;
    userRole: 'student' | 'teacher' | 'admin';
    userPhoto?: string | null;
    text: string;
  }): ReplayCommentRecord | null {
    const cid = sanitizeStoreId(input.classId);
    const cleanText = String(input.text || '').trim().slice(0, 2000);
    if (!cid || !cleanText || !input.userId) return null;

    const list = this.commentsByClass[cid] || [];
    let parentId: string | null = null;
    if (input.parentId) {
      const pid = sanitizeStoreId(input.parentId);
      const exists = list.some((c) => c.id === pid && !c.deleted);
      if (exists) parentId = pid;
    }

    const nowIso = new Date().toISOString();
    const record: ReplayCommentRecord = {
      id: `rc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      classId: cid,
      parentId,
      userId: sanitizeStoreId(input.userId),
      userName: String(input.userName || 'Student').trim().slice(0, 80) || 'Student',
      userRole: input.userRole,
      userPhoto: input.userPhoto ? String(input.userPhoto).slice(0, 1000) : null,
      text: cleanText,
      likes: [],
      reportedBy: [],
      pinned: false,
      hidden: false,
      deleted: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    list.push(record);
    this.commentsByClass[cid] = list;
    this.persistComments();
    return record;
  }

  public toggleLike(classId: string, commentId: string, userId: string): ReplayCommentRecord | null {
    const cid = sanitizeStoreId(classId);
    const id = sanitizeStoreId(commentId);
    const uid = sanitizeStoreId(userId);
    if (!cid || !id || !uid) return null;
    const target = (this.commentsByClass[cid] || []).find((c) => c.id === id && !c.deleted);
    if (!target) return null;
    const idx = target.likes.indexOf(uid);
    if (idx >= 0) target.likes.splice(idx, 1);
    else target.likes.push(uid);
    target.updatedAt = new Date().toISOString();
    this.persistComments();
    return target;
  }

  public reportComment(classId: string, commentId: string, userId: string): ReplayCommentRecord | null {
    const cid = sanitizeStoreId(classId);
    const id = sanitizeStoreId(commentId);
    const uid = sanitizeStoreId(userId);
    if (!cid || !id || !uid) return null;
    const target = (this.commentsByClass[cid] || []).find((c) => c.id === id && !c.deleted);
    if (!target) return null;
    if (!target.reportedBy.includes(uid)) {
      target.reportedBy.push(uid);
      target.updatedAt = new Date().toISOString();
      this.persistComments();
    }
    return target;
  }

  public moderateComment(
    classId: string,
    commentId: string,
    action: 'pin' | 'unpin' | 'hide' | 'unhide' | 'delete'
  ): ReplayCommentRecord | null {
    const cid = sanitizeStoreId(classId);
    const id = sanitizeStoreId(commentId);
    const list = this.commentsByClass[cid] || [];
    const target = list.find((c) => c.id === id);
    if (!target) return null;
    if (action === 'pin') target.pinned = true;
    else if (action === 'unpin') target.pinned = false;
    else if (action === 'hide') target.hidden = true;
    else if (action === 'unhide') target.hidden = false;
    else if (action === 'delete') target.deleted = true;
    target.updatedAt = new Date().toISOString();
    this.persistComments();
    return target;
  }

  public deleteComment(
    classId: string,
    commentId: string,
    requesterUid: string,
    isModerator: boolean
  ): { ok: boolean; status: number; error?: string } {
    const cid = sanitizeStoreId(classId);
    const id = sanitizeStoreId(commentId);
    const uid = sanitizeStoreId(requesterUid);
    const target = (this.commentsByClass[cid] || []).find((c) => c.id === id && !c.deleted);
    if (!target) return { ok: false, status: 404, error: 'Comment not found.' };
    if (!isModerator && target.userId !== uid) {
      return { ok: false, status: 403, error: 'You can only delete your own comments.' };
    }
    target.deleted = true;
    target.updatedAt = new Date().toISOString();
    this.persistComments();
    return { ok: true, status: 200 };
  }

  // ==================== SMART WATCH PROGRESS (ANTI-SCRUB) ====================
  public getWatchProgress(userId: string, classId: string): WatchProgressRecord | null {
    const key = `${sanitizeStoreId(userId)}::${sanitizeStoreId(classId)}`;
    return this.watchByKey[key] || null;
  }

  public getAllWatchProgressForUser(userId: string): Record<string, WatchProgressRecord> {
    const uid = sanitizeStoreId(userId);
    const prefix = `${uid}::`;
    const result: Record<string, WatchProgressRecord> = {};
    for (const [k, v] of Object.entries(this.watchByKey)) {
      if (k.startsWith(prefix)) {
        result[v.classId] = v;
      }
    }
    return result;
  }

  public recordWatchProgress(input: {
    userId: string;
    classId: string;
    positionSec: number;
    durationSec: number;
    watchedSegments?: Array<[number, number]>;
  }): WatchProgressRecord | null {
    const uid = sanitizeStoreId(input.userId);
    const cid = sanitizeStoreId(input.classId);
    if (!uid || !cid) return null;
    const key = `${uid}::${cid}`;
    const existing = this.watchByKey[key];
    const durationSec = Math.max(
      existing?.durationSec || 0,
      Number.isFinite(input.durationSec) && input.durationSec > 0 ? Math.round(input.durationSec * 10) / 10 : 0
    );
    const positionSec = Math.max(
      0,
      durationSec > 0
        ? Math.min(durationSec, Number(input.positionSec) || 0)
        : Math.max(0, Number(input.positionSec) || 0)
    );

    const incoming = Array.isArray(input.watchedSegments) ? input.watchedSegments : [];
    const mergedRanges = mergeWatchedRanges(existing?.watchedRanges || [], incoming, durationSec);
    const uniqueWatchedSec = sumWatchedRanges(mergedRanges);

    const pctRaw =
      durationSec > 0 ? Math.min(100, Math.round((uniqueWatchedSec / durationSec) * 100)) : 0;

    // Anti-scrub completion rule:
    // A lecture is marked 'watched' ONLY once real playback intervals cover >= 85%
    // (or >= 80% for short clips <= 30s). Seeking straight to the end does NOT trigger completion.
    const threshold = durationSec > 0 && durationSec <= 30 ? 80 : 85;
    const alreadyWatched = existing?.status === 'watched';
    const newlyCompleted = durationSec > 0 && pctRaw >= threshold;

    let status: WatchStatus = 'not_watched';
    let completedAt: string | null = existing?.completedAt || null;
    if (alreadyWatched || newlyCompleted) {
      status = 'watched';
      if (!completedAt) completedAt = new Date().toISOString();
    } else if (positionSec >= 2 || uniqueWatchedSec >= 2) {
      status = 'in_progress';
    }

    const record: WatchProgressRecord = {
      userId: uid,
      classId: cid,
      status,
      positionSec: Math.round(positionSec * 10) / 10,
      durationSec,
      watchedRanges: mergedRanges,
      uniqueWatchedSec,
      progressPct: status === 'watched' ? 100 : pctRaw,
      completedAt,
      updatedAt: new Date().toISOString(),
    };
    this.watchByKey[key] = record;
    this.persistWatch();
    return record;
  }

  // ==================== QUIZ DRAFTS & ATTEMPTS ====================
  public getQuizStateForUser(userId: string) {
    const uid = sanitizeStoreId(userId);
    const drafts: Record<string, QuizDraftRecord> = {};
    const prefix = `${uid}::`;
    for (const [k, d] of Object.entries(this.quizState.drafts)) {
      if (k.startsWith(prefix)) drafts[d.quizId] = d;
    }
    const attempts = this.quizState.attempts[uid] || [];
    return { drafts, attempts };
  }

  public saveQuizDraft(input: {
    userId: string;
    quizId: string;
    answers: number[];
    currentIndex?: number;
  }): QuizDraftRecord | null {
    const uid = sanitizeStoreId(input.userId);
    const qid = sanitizeStoreId(input.quizId);
    if (!uid || !qid || !Array.isArray(input.answers)) return null;
    const key = `${uid}::${qid}`;
    const nowIso = new Date().toISOString();
    const record: QuizDraftRecord = {
      userId: uid,
      quizId: qid,
      answers: input.answers.slice(0, 200).map((a) => (typeof a === 'number' ? a : -1)),
      currentIndex: Math.max(0, Number(input.currentIndex) || 0),
      startedAt: this.quizState.drafts[key]?.startedAt || nowIso,
      updatedAt: nowIso,
    };
    this.quizState.drafts[key] = record;
    this.persistQuiz();
    return record;
  }

  public submitQuizAttempt(input: QuizAttemptRecord): QuizAttemptRecord | null {
    const uid = sanitizeStoreId(input.userId);
    const qid = sanitizeStoreId(input.quizId);
    if (!uid || !qid) return null;
    const record: QuizAttemptRecord = {
      id: sanitizeStoreId(input.id) || `att_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      quizId: qid,
      quizTitle: String(input.quizTitle || 'Quiz').slice(0, 200),
      userId: uid,
      score: Math.max(0, Number(input.score) || 0),
      total: Math.max(0, Number(input.total) || 0),
      answers: Array.isArray(input.answers) ? input.answers.slice(0, 200) : [],
      completedAt: input.completedAt || new Date().toISOString(),
    };
    delete this.quizState.drafts[`${uid}::${qid}`];
    const list = this.quizState.attempts[uid] || [];
    list.unshift(record);
    this.quizState.attempts[uid] = list.slice(0, 300);
    this.persistQuiz();
    return record;
  }
}

export function registerReplayStoreRoutes(app: Express, opts: ReplayStoreOptions): ReplayStore {
  const store = new ReplayStore(opts.dataDir);

  // ---------- REPLAY COMMENTS ----------
  app.get('/api/replays/:classId/comments', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const actor = opts.resolveActor(req);
    const viewerId = String(req.query.viewerId || actor.uid || '').trim();
    const isModerator = actor.role === 'teacher' || actor.role === 'admin';
    const rawSort = String(req.query.sort || 'newest');
    const sort: 'newest' | 'oldest' | 'top' =
      rawSort === 'oldest' ? 'oldest' : rawSort === 'top' ? 'top' : 'newest';
    const result = store.listComments({
      classId: String(req.params.classId),
      viewerId,
      isModerator,
      sort,
      limit: Number(req.query.limit || 20),
      offset: Number(req.query.offset || 0),
    });
    return res.json({ ok: true, ...result });
  });

  app.post('/api/replays/:classId/comments', (req: Request, res: Response) => {
    const actor = opts.resolveActor(req);
    const userId = String(actor.uid && actor.uid !== 'anonymous' ? actor.uid : req.body?.userId || '').trim();
    if (!userId || userId === 'anonymous') {
      return res.status(401).json({ error: 'Please sign in to post a comment.' });
    }
    const text = String(req.body?.text || '').trim();
    if (!text) return res.status(400).json({ error: 'Comment text is required.' });
    const record = store.addComment({
      classId: String(req.params.classId),
      parentId: req.body?.parentId ? String(req.body.parentId) : null,
      userId,
      userName: String(req.body?.userName || actor.name || 'Student'),
      userRole: actor.role === 'admin' || actor.role === 'teacher' ? actor.role : 'student',
      userPhoto: req.body?.userPhoto || actor.photoURL || null,
      text,
    });
    if (!record) return res.status(400).json({ error: 'Could not save comment.' });
    return res.status(201).json({
      ok: true,
      comment: {
        ...record,
        likeCount: 0,
        likedByMe: false,
        reportCount: 0,
        reportedByMe: false,
        replies: [],
      },
    });
  });

  app.post('/api/replays/:classId/comments/:commentId/like', (req: Request, res: Response) => {
    const actor = opts.resolveActor(req);
    const userId = String(actor.uid && actor.uid !== 'anonymous' ? actor.uid : req.body?.userId || '').trim();
    if (!userId || userId === 'anonymous') {
      return res.status(401).json({ error: 'Please sign in to like comments.' });
    }
    const updated = store.toggleLike(String(req.params.classId), String(req.params.commentId), userId);
    if (!updated) return res.status(404).json({ error: 'Comment not found.' });
    return res.json({
      ok: true,
      likeCount: updated.likes.length,
      likedByMe: updated.likes.includes(sanitizeStoreId(userId)),
    });
  });

  app.post('/api/replays/:classId/comments/:commentId/report', (req: Request, res: Response) => {
    const actor = opts.resolveActor(req);
    const userId = String(actor.uid && actor.uid !== 'anonymous' ? actor.uid : req.body?.userId || '').trim();
    if (!userId || userId === 'anonymous') {
      return res.status(401).json({ error: 'Please sign in to report comments.' });
    }
    const updated = store.reportComment(String(req.params.classId), String(req.params.commentId), userId);
    if (!updated) return res.status(404).json({ error: 'Comment not found.' });
    return res.json({ ok: true, reportCount: updated.reportedBy.length, reportedByMe: true });
  });

  app.post('/api/replays/:classId/comments/:commentId/moderate', (req: Request, res: Response) => {
    const actor = opts.resolveActor(req);
    if (actor.role !== 'teacher' && actor.role !== 'admin') {
      return res.status(403).json({ error: 'Only teachers or admins can moderate comments.' });
    }
    const action = String(req.body?.action || '');
    if (!['pin', 'unpin', 'hide', 'unhide', 'delete'].includes(action)) {
      return res.status(400).json({ error: 'Invalid moderation action.' });
    }
    const updated = store.moderateComment(
      String(req.params.classId),
      String(req.params.commentId),
      action as 'pin' | 'unpin' | 'hide' | 'unhide' | 'delete'
    );
    if (!updated) return res.status(404).json({ error: 'Comment not found.' });
    return res.json({ ok: true, comment: updated });
  });

  app.delete('/api/replays/:classId/comments/:commentId', (req: Request, res: Response) => {
    const actor = opts.resolveActor(req);
    const userId = String(
      actor.uid && actor.uid !== 'anonymous' ? actor.uid : req.query.userId || req.body?.userId || ''
    ).trim();
    const isModerator = actor.role === 'teacher' || actor.role === 'admin';
    const result = store.deleteComment(
      String(req.params.classId),
      String(req.params.commentId),
      userId,
      isModerator
    );
    if (!result.ok) return res.status(result.status).json({ error: result.error });
    return res.json({ ok: true });
  });

  // ---------- SMART WATCH PROGRESS ----------
  app.get('/api/watch-progress', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const actor = opts.resolveActor(req);
    const userId = String(req.query.userId || actor.uid || '').trim();
    if (!userId || userId === 'anonymous') return res.json({ ok: true, progress: {} });
    return res.json({ ok: true, progress: store.getAllWatchProgressForUser(userId) });
  });

  app.get('/api/watch-progress/:classId', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const actor = opts.resolveActor(req);
    const userId = String(req.query.userId || actor.uid || '').trim();
    if (!userId || userId === 'anonymous') return res.json({ ok: true, progress: null });
    return res.json({ ok: true, progress: store.getWatchProgress(userId, String(req.params.classId)) });
  });

  app.post('/api/watch-progress/:classId', (req: Request, res: Response) => {
    const actor = opts.resolveActor(req);
    const userId = String(actor.uid && actor.uid !== 'anonymous' ? actor.uid : req.body?.userId || '').trim();
    if (!userId || userId === 'anonymous') {
      return res.status(400).json({ error: 'userId is required to save watch progress.' });
    }
    const saved = store.recordWatchProgress({
      userId,
      classId: String(req.params.classId),
      positionSec: Number(req.body?.positionSec) || 0,
      durationSec: Number(req.body?.durationSec) || 0,
      watchedSegments: Array.isArray(req.body?.watchedSegments) ? req.body.watchedSegments : undefined,
    });
    if (!saved) return res.status(400).json({ error: 'Could not persist watch progress.' });
    return res.json({ ok: true, progress: saved });
  });

  // ---------- QUIZ DRAFT & ATTEMPT PERSISTENCE ----------
  app.get('/api/quiz-state', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const actor = opts.resolveActor(req);
    const userId = String(req.query.userId || actor.uid || '').trim();
    if (!userId || userId === 'anonymous') {
      return res.json({ ok: true, drafts: {}, attempts: [] });
    }
    return res.json({ ok: true, ...store.getQuizStateForUser(userId) });
  });

  app.post('/api/quiz-state/:quizId/draft', (req: Request, res: Response) => {
    const actor = opts.resolveActor(req);
    const userId = String(actor.uid && actor.uid !== 'anonymous' ? actor.uid : req.body?.userId || '').trim();
    if (!userId || userId === 'anonymous') {
      return res.status(400).json({ error: 'userId is required.' });
    }
    const saved = store.saveQuizDraft({
      userId,
      quizId: String(req.params.quizId),
      answers: Array.isArray(req.body?.answers) ? req.body.answers : [],
      currentIndex: Number(req.body?.currentIndex) || 0,
    });
    if (!saved) return res.status(400).json({ error: 'Could not save quiz draft.' });
    return res.json({ ok: true, draft: saved });
  });

  app.post('/api/quiz-state/:quizId/submit', (req: Request, res: Response) => {
    const actor = opts.resolveActor(req);
    const userId = String(actor.uid && actor.uid !== 'anonymous' ? actor.uid : req.body?.userId || '').trim();
    if (!userId || userId === 'anonymous') {
      return res.status(400).json({ error: 'userId is required.' });
    }
    const saved = store.submitQuizAttempt({
      id: String(req.body?.id || ''),
      quizId: String(req.params.quizId),
      quizTitle: String(req.body?.quizTitle || 'Quiz'),
      userId,
      score: Number(req.body?.score) || 0,
      total: Number(req.body?.total) || 0,
      answers: Array.isArray(req.body?.answers) ? req.body.answers : [],
      completedAt: String(req.body?.completedAt || new Date().toISOString()),
    });
    if (!saved) return res.status(400).json({ error: 'Could not save quiz attempt.' });
    return res.json({ ok: true, attempt: saved });
  });

  return store;
}
