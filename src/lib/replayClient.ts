import type { QuizAttempt } from '../types';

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

export interface ReplayCommentItem {
  id: string;
  classId: string;
  parentId: string | null;
  userId: string;
  userName: string;
  userRole: 'student' | 'teacher' | 'admin';
  userPhoto: string | null;
  text: string;
  likeCount: number;
  likedByMe: boolean;
  reportCount: number;
  reportedByMe: boolean;
  pinned: boolean;
  hidden: boolean;
  createdAt: string;
  updatedAt: string;
  replies?: ReplayCommentItem[];
}

export interface QuizDraftRecord {
  userId: string;
  quizId: string;
  answers: number[];
  currentIndex: number;
  startedAt: string;
  updatedAt: string;
}

export interface ReplayAuthContext {
  userId: string;
  userName?: string;
  userRole?: string;
  userPhoto?: string | null;
  token?: string | null;
  sessionToken?: string | null;
}

export function buildReplayHeaders(auth?: ReplayAuthContext | null, json = false): Record<string, string> {
  const h: Record<string, string> = {};
  if (json) h['Content-Type'] = 'application/json';
  const bearer = auth?.token || auth?.sessionToken;
  if (bearer) h.Authorization = `Bearer ${String(bearer).replace(/[^\x20-\x7E]/g, '')}`;
  if (auth?.userId) h['x-edunova-uid'] = String(auth.userId).replace(/[^\x20-\x7E]/g, '');
  if (auth?.userName) h['x-edunova-name'] = encodeURIComponent(String(auth.userName).slice(0, 80));
  if (auth?.userRole) h['x-edunova-role'] = String(auth.userRole).replace(/[^\x20-\x7E]/g, '');
  if (auth?.userPhoto && /^https?:\/\//i.test(auth.userPhoto)) {
    h['x-edunova-photo'] = String(auth.userPhoto).replace(/[^\x20-\x7E]/g, '');
  }
  return h;
}

export async function fetchAllWatchProgress(
  userId: string,
  auth?: ReplayAuthContext | null
): Promise<Record<string, WatchProgressRecord>> {
  if (!userId) return {};
  try {
    const res = await fetch(`/api/watch-progress?userId=${encodeURIComponent(userId)}`, {
      cache: 'no-store',
      headers: buildReplayHeaders(auth),
    });
    if (!res.ok) return {};
    const data = await res.json();
    return data?.progress && typeof data.progress === 'object' ? data.progress : {};
  } catch {
    return {};
  }
}

export async function fetchWatchProgress(
  classId: string,
  userId: string,
  auth?: ReplayAuthContext | null
): Promise<WatchProgressRecord | null> {
  if (!userId || !classId) return null;
  try {
    const res = await fetch(
      `/api/watch-progress/${encodeURIComponent(classId)}?userId=${encodeURIComponent(userId)}`,
      { cache: 'no-store', headers: buildReplayHeaders(auth) }
    );
    if (!res.ok) return null;
    const data = await res.json();
    return data?.progress || null;
  } catch {
    return null;
  }
}

export async function saveWatchProgress(
  classId: string,
  payload: {
    userId: string;
    positionSec: number;
    durationSec: number;
    watchedSegments?: Array<[number, number]>;
  },
  auth?: ReplayAuthContext | null
): Promise<WatchProgressRecord | null> {
  if (!payload.userId || !classId) return null;
  try {
    const res = await fetch(`/api/watch-progress/${encodeURIComponent(classId)}`, {
      method: 'POST',
      headers: buildReplayHeaders(auth, true),
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.progress || null;
  } catch {
    return null;
  }
}

export async function fetchQuizState(
  userId: string,
  auth?: ReplayAuthContext | null
): Promise<{ drafts: Record<string, QuizDraftRecord>; attempts: QuizAttempt[] }> {
  if (!userId) return { drafts: {}, attempts: [] };
  try {
    const res = await fetch(`/api/quiz-state?userId=${encodeURIComponent(userId)}`, {
      cache: 'no-store',
      headers: buildReplayHeaders(auth),
    });
    if (!res.ok) return { drafts: {}, attempts: [] };
    const data = await res.json();
    return {
      drafts: data?.drafts && typeof data.drafts === 'object' ? data.drafts : {},
      attempts: Array.isArray(data?.attempts) ? data.attempts : [],
    };
  } catch {
    return { drafts: {}, attempts: [] };
  }
}

export async function saveQuizDraft(
  quizId: string,
  payload: { userId: string; answers: number[]; currentIndex: number },
  auth?: ReplayAuthContext | null
): Promise<void> {
  if (!quizId || !payload.userId) return;
  try {
    await fetch(`/api/quiz-state/${encodeURIComponent(quizId)}/draft`, {
      method: 'POST',
      headers: buildReplayHeaders(auth, true),
      body: JSON.stringify(payload),
    });
  } catch {}
}

export async function submitQuizStateAttempt(
  attempt: QuizAttempt,
  auth?: ReplayAuthContext | null
): Promise<void> {
  if (!attempt.quizId || !attempt.userId) return;
  try {
    await fetch(`/api/quiz-state/${encodeURIComponent(attempt.quizId)}/submit`, {
      method: 'POST',
      headers: buildReplayHeaders(auth, true),
      body: JSON.stringify(attempt),
    });
  } catch {}
}

export function formatVideoTime(sec: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  return `${m}:${String(r).padStart(2, '0')}`;
}

export function formatRelativeTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.floor(hr / 24);
  if (day < 30) return `${day}d ago`;
  return new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}
