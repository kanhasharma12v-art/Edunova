import React, { useMemo, useState } from 'react';
import { getSafeHref } from '../lib/safeUrl';
import {
  Play,
  RotateCcw,
  CheckCircle2,
  Clock,
  Calendar,
  FileText,
  ExternalLink,
  Download,
  ClipboardList,
  Trophy,
  X,
  User,
  Video,
  Radio,
  BookOpen,
  Layers,
  Award,
  Sparkles,
  Trash2,
  VideoOff,
} from 'lucide-react';
import type { LiveClass, Quiz, QuizAttempt, StudyMaterial } from '../types';
import {
  formatVideoTime,
  type QuizDraftRecord,
  type WatchProgressRecord,
  type WatchStatus,
} from '../lib/replayClient';

export interface LectureCardProps {
  liveClass: LiveClass;
  watchProgress?: WatchProgressRecord | null;
  materials?: StudyMaterial[];
  assignedQuiz?: Quiz | null;
  quizAttempts?: QuizAttempt[];
  quizDraft?: QuizDraftRecord | null;
  onWatch: (liveClass: LiveClass) => void;
  onOpenMaterial?: (material: StudyMaterial) => void;
  onStartQuiz?: (quiz: Quiz) => void;
  onViewQuizResult?: (quiz: Quiz, attempt: QuizAttempt) => void;
  isTeacher?: boolean;
  canManage?: boolean;
  onDeleteRecording?: (liveClass: LiveClass) => void;
  onDeleteClass?: (liveClass: LiveClass) => void;
}

function normKey(s?: string): string {
  return (s || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function matchLectureMaterials(
  liveClass: LiveClass,
  allMaterials: StudyMaterial[]
): StudyMaterial[] {
  const clsId = liveClass.id;
  const subj = normKey(liveClass.subjectName);
  const chap = normKey(liveClass.chapterTitle);
  const chapFolderId = liveClass.chapterFolderId || '';
  const subjFolderId = liveClass.subjectFolderId || '';

  const matched = allMaterials.filter((m) => {
    if (!m) return false;
    if ((m as any).liveClassId && (m as any).liveClassId === clsId) return true;
    if (chapFolderId && m.chapterFolderId && m.chapterFolderId === chapFolderId) return true;
    const mSubj = normKey(m.subject);
    const mChap = normKey(m.chapter);
    if (chap && mChap && (mChap === chap || (mChap.length >= 4 && chap.length >= 4 && (mChap.includes(chap) || chap.includes(mChap))))) {
      if (!subj || !mSubj || mSubj === subj) return true;
    }
    if (subjFolderId && m.subjectFolderId && m.subjectFolderId === subjFolderId && !chap) {
      return true;
    }
    return false;
  });

  const seen = new Set<string>();
  return matched.filter((m) => {
    if (seen.has(m.id)) return false;
    seen.add(m.id);
    return true;
  });
}

export function matchAssignedQuiz(
  liveClass: LiveClass,
  allQuizzes: Quiz[]
): Quiz | null {
  if (!allQuizzes || allQuizzes.length === 0) return null;
  const chapFolderId = liveClass.chapterFolderId || '';
  const subjFolderId = liveClass.subjectFolderId || '';
  const subj = normKey(liveClass.subjectName);
  const chap = normKey(liveClass.chapterTitle);
  const titleKey = normKey(liveClass.title);

  // 1. Direct liveClassId link (if present)
  const direct = allQuizzes.find((q) => (q as any).liveClassId && (q as any).liveClassId === liveClass.id);
  if (direct) return direct;

  // 2. Exact chapterFolderId match
  if (chapFolderId) {
    const byFolder = allQuizzes.find((q) => q.chapterFolderId && q.chapterFolderId === chapFolderId);
    if (byFolder) return byFolder;
  }

  // 3. Chapter + Subject name match
  if (chap && chap.length >= 3) {
    const byChap = allQuizzes.find((q) => {
      const qc = normKey(q.chapter);
      const qs = normKey(q.subject);
      if (!qc) return false;
      const chapMatches = qc === chap || (qc.length >= 4 && (qc.includes(chap) || chap.includes(qc)));
      const subjMatches = !subj || !qs || qs === subj;
      return chapMatches && subjMatches;
    });
    if (byChap) return byChap;
  }

  // 4. Exact title match in same subjectFolderId (fallback only when explicitly titled)
  if (subjFolderId && titleKey.length >= 6) {
    const byTitle = allQuizzes.find(
      (q) => q.subjectFolderId === subjFolderId && normKey(q.title) === titleKey
    );
    if (byTitle) return byTitle;
  }

  return null;
}

export interface LectureDateGroup {
  dateKey: string;
  label: string;
  items: LiveClass[];
}

function getLectureEffectiveTimestamp(cls: LiveClass): string {
  const isCompleted = cls.status === 'AVAILABLE' || cls.status === 'ENDED' || Boolean(cls.recordingUrl);
  if (isCompleted) {
    return cls.actualStartedAt || cls.actualEndedAt || cls.createdAt || cls.scheduledStartAt || cls.scheduledDate || '';
  }
  return cls.scheduledStartAt || cls.actualStartedAt || cls.createdAt || cls.scheduledDate || '';
}

function getLectureDisplayDate(cls: LiveClass): string {
  const raw = getLectureEffectiveTimestamp(cls);
  if (raw) {
    const dt = new Date(raw);
    if (!Number.isNaN(dt.getTime())) {
      return dt.toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      });
    }
  }
  return cls.scheduledDate || 'Recorded';
}

export function groupLecturesByDate(classes: LiveClass[]): LectureDateGroup[] {
  const today = new Date();
  const todayKey = toDateKey(today);
  const yesterday = new Date(today.getTime() - 86400000);
  const yesterdayKey = toDateKey(yesterday);

  const map = new Map<string, { label: string; sortTs: number; items: LiveClass[] }>();

  for (const cls of classes) {
    const rawDate = getLectureEffectiveTimestamp(cls);
    let dt = rawDate ? new Date(rawDate) : null;
    if (!dt || Number.isNaN(dt.getTime())) {
      dt = cls.scheduledDate ? new Date(cls.scheduledDate) : null;
    }
    const valid = dt && !Number.isNaN(dt.getTime());
    const dateKey = valid ? toDateKey(dt!) : cls.scheduledDate || 'Undated';
    const label = !valid
      ? cls.scheduledDate || 'Earlier Lectures'
      : dateKey === todayKey
      ? 'Today'
      : dateKey === yesterdayKey
      ? 'Yesterday'
      : dt!.toLocaleDateString('en-IN', {
          weekday: 'short',
          day: 'numeric',
          month: 'short',
          year: dt!.getFullYear() !== today.getFullYear() ? 'numeric' : undefined,
        });

    const sortTs = valid ? dt!.getTime() : 0;
    const group = map.get(dateKey);
    if (group) {
      group.items.push(cls);
      if (sortTs > group.sortTs) group.sortTs = sortTs;
    } else {
      map.set(dateKey, { label, sortTs, items: [cls] });
    }
  }

  return Array.from(map.entries())
    .sort((a, b) => b[1].sortTs - a[1].sortTs)
    .map(([dateKey, g]) => ({
      dateKey,
      label: g.label,
      items: g.items.sort((x, y) => {
        const tx = new Date(getLectureEffectiveTimestamp(x) || 0).getTime() || 0;
        const ty = new Date(getLectureEffectiveTimestamp(y) || 0).getTime() || 0;
        return ty - tx;
      }),
    }));
}

function toDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatScheduledTime(cls: LiveClass): string {
  const raw = getLectureEffectiveTimestamp(cls);
  if (raw) {
    const dt = new Date(raw);
    if (!Number.isNaN(dt.getTime())) {
      return dt.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
    }
  }
  return '';
}

function getDurationLabel(cls: LiveClass, watch?: WatchProgressRecord | null): string {
  if (watch && watch.durationSec > 0) {
    return formatVideoTime(watch.durationSec);
  }
  const secs = Number(cls.recordingDurationSeconds || 0);
  if (secs > 0) return formatVideoTime(secs);
  if (cls.expectedDurationMinutes && cls.expectedDurationMinutes > 0) {
    return `${cls.expectedDurationMinutes}m`;
  }
  return '—';
}

function getLectureTypeLabel(cls: LiveClass): { label: string; isLive: boolean; isReplay: boolean } {
  if (cls.status === 'LIVE') return { label: 'Live Now', isLive: true, isReplay: false };
  if (cls.status === 'SCHEDULED') return { label: 'Scheduled', isLive: false, isReplay: false };
  if (cls.recordingUrl || cls.status === 'AVAILABLE') {
    return { label: 'Recorded', isLive: false, isReplay: true };
  }
  return { label: 'Completed Session', isLive: false, isReplay: true };
}

function resolveWatchStatus(watch?: WatchProgressRecord | null): {
  status: WatchStatus;
  pct: number;
  positionSec: number;
} {
  if (!watch) return { status: 'not_watched', pct: 0, positionSec: 0 };
  const pct = Math.max(0, Math.min(100, Math.round(watch.progressPct || 0)));
  if (watch.status === 'watched') {
    return { status: 'watched', pct: 100, positionSec: watch.positionSec || 0 };
  }
  if (watch.status === 'in_progress' || watch.positionSec >= 5 || pct > 0) {
    return { status: 'in_progress', pct, positionSec: watch.positionSec || 0 };
  }
  return { status: 'not_watched', pct: 0, positionSec: 0 };
}

export const LectureCardSkeleton: React.FC = () => (
  <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 animate-pulse space-y-3">
    <div className="flex gap-3.5">
      <div className="w-28 sm:w-36 h-20 sm:h-24 rounded-xl bg-slate-200 dark:bg-slate-800 shrink-0" />
      <div className="flex-1 space-y-2 py-0.5">
        <div className="h-3 w-24 rounded bg-slate-200 dark:bg-slate-800" />
        <div className="h-4 w-4/5 rounded bg-slate-200 dark:bg-slate-800" />
        <div className="h-3 w-1/2 rounded bg-slate-200 dark:bg-slate-800" />
      </div>
    </div>
    <div className="h-2 w-full rounded bg-slate-100 dark:bg-slate-800" />
    <div className="flex gap-2">
      <div className="h-9 flex-1 rounded-xl bg-slate-200 dark:bg-slate-800" />
      <div className="h-9 w-28 rounded-xl bg-slate-100 dark:bg-slate-800" />
    </div>
  </div>
);

interface NotesAndMoreSheetProps {
  liveClass: LiveClass;
  materials: StudyMaterial[];
  onClose: () => void;
  onOpenMaterial?: (material: StudyMaterial) => void;
}

export const NotesAndMoreSheet: React.FC<NotesAndMoreSheetProps> = ({
  liveClass,
  materials,
  onClose,
  onOpenMaterial,
}) => {
  const realAttachedFiles = useMemo(() => {
    const urls = new Set<string>();
    const items: Array<{
      id: string;
      title: string;
      typeLabel: string;
      url?: string;
      fileName?: string;
      material?: StudyMaterial;
    }> = [];

    for (const m of materials) {
      if (m.fileUrl && urls.has(m.fileUrl)) continue;
      if (m.fileUrl) urls.add(m.fileUrl);
      const typeLabel =
        m.category === 'dpp_solution'
          ? 'DPP Solution'
          : m.category === 'dpp'
          ? 'Worksheet / DPP'
          : m.category === 'note'
          ? 'Notes'
          : m.category === 'test'
          ? 'Assignment / Test'
          : m.type?.toUpperCase() || 'Resource';
      items.push({
        id: m.id,
        title: m.title,
        typeLabel,
        url: m.fileUrl,
        fileName: m.fileName,
        material: m,
      });
    }

    return items;
  }, [materials, liveClass]);

  return (
    <div
      className="fixed inset-0 z-[120] bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg max-h-[82vh] bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag handle (mobile) */}
        <div className="sm:hidden pt-2.5 flex justify-center">
          <span className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>

        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-blue-600 dark:text-sky-400">
              Notes &amp; More
            </p>
            <h3 className="text-base font-bold text-slate-900 dark:text-white truncate mt-0.5">
              {liveClass.title}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {liveClass.subjectName}
              {liveClass.chapterTitle ? ` · ${liveClass.chapterTitle}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Notes and More"
            className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto space-y-2.5">
          {realAttachedFiles.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <div className="w-11 h-11 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center mx-auto">
                <BookOpen className="w-5 h-5" />
              </div>
              <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
                No study resources attached yet
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
                Notes, PDFs, worksheets, and assignments uploaded for this lecture or chapter will appear here automatically.
              </p>
            </div>
          ) : (
            realAttachedFiles.map((item) => (
              <div
                key={item.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                    <FileText className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {item.title}
                    </p>
                    <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      {item.typeLabel}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {item.material && onOpenMaterial ? (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenMaterial(item.material!);
                      }}
                      className="h-8 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Open</span>
                    </button>
                  ) : item.url ? (
                    <a
                      href={getSafeHref(item.url)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-8 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Open</span>
                    </a>
                  ) : null}
                  {item.url && (
                    <a
                      href={getSafeHref(item.url)}
                      download={item.fileName || item.title}
                      className="h-8 w-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 inline-flex items-center justify-center"
                      title="Download file"
                      aria-label={`Download ${item.title}`}
                    >
                      <Download className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

interface QuizResultModalProps {
  quiz: Quiz;
  attempts: QuizAttempt[];
  onClose: () => void;
  onReattempt?: () => void;
}

export const QuizResultModal: React.FC<QuizResultModalProps> = ({
  quiz,
  attempts,
  onClose,
  onReattempt,
}) => {
  const sorted = [...attempts].sort(
    (a, b) => new Date(b.completedAt || 0).getTime() - new Date(a.completedAt || 0).getTime()
  );
  const latest = sorted[0];
  const bestPct = sorted.reduce(
    (best, a) => Math.max(best, a.total > 0 ? Math.round((a.score / a.total) * 100) : 0),
    0
  );

  return (
    <div
      className="fixed inset-0 z-[120] bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md max-h-[82vh] bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
              Quiz Results &amp; History
            </p>
            <h3 className="text-base font-bold text-slate-900 dark:text-white truncate mt-0.5">
              {quiz.title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close quiz results"
            className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {latest && (
            <div className="grid grid-cols-3 gap-2.5">
              <div className="rounded-2xl bg-blue-50 dark:bg-blue-950/40 border border-blue-100 dark:border-blue-900/60 p-3 text-center">
                <p className="text-lg font-black text-blue-700 dark:text-sky-300 tabular-nums">
                  {latest.score}/{latest.total}
                </p>
                <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">Latest</p>
              </div>
              <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-100 dark:border-emerald-900/60 p-3 text-center">
                <p className="text-lg font-black text-emerald-700 dark:text-emerald-300 tabular-nums">
                  {bestPct}%
                </p>
                <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">Best</p>
              </div>
              <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-3 text-center">
                <p className="text-lg font-black text-slate-800 dark:text-slate-100 tabular-nums">
                  {sorted.length}
                </p>
                <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  {sorted.length === 1 ? 'Attempt' : 'Attempts'}
                </p>
              </div>
            </div>
          )}

          <div className="space-y-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Attempt History
            </h4>
            {sorted.map((att, idx) => {
              const pct = att.total > 0 ? Math.round((att.score / att.total) * 100) : 0;
              return (
                <div
                  key={att.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                        pct >= 70
                          ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
                          : 'bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      <Award className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-white">
                        Attempt #{sorted.length - idx} · {att.score}/{att.total} ({pct}%)
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {att.completedAt
                          ? new Date(att.completedAt).toLocaleString('en-IN', {
                              day: 'numeric',
                              month: 'short',
                              hour: 'numeric',
                              minute: '2-digit',
                            })
                          : 'Completed'}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 h-10 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            Close
          </button>
          {onReattempt && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onReattempt();
              }}
              className="flex-1 h-10 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Re-Attempt Quiz</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export const LectureCard: React.FC<LectureCardProps> = ({
  liveClass,
  watchProgress,
  materials = [],
  assignedQuiz = null,
  quizAttempts = [],
  quizDraft = null,
  onWatch,
  onOpenMaterial,
  onStartQuiz,
  onViewQuizResult,
  isTeacher = false,
  canManage = false,
  onDeleteRecording,
  onDeleteClass,
}) => {
  const [notesSheetOpen, setNotesSheetOpen] = useState(false);
  const [resultModalOpen, setResultModalOpen] = useState(false);
  const [thumbFailed, setThumbFailed] = useState(false);

  const watch = resolveWatchStatus(watchProgress);
  const typeMeta = getLectureTypeLabel(liveClass);
  const timeStr = formatScheduledTime(liveClass);
  const durationLabel = getDurationLabel(liveClass, watchProgress);
  const thumbnailUrl = !thumbFailed ? (liveClass.teacherAvatar || '') : '';

  const quizDone = quizAttempts.length > 0;
  const hasDraft = Boolean(quizDraft && !quizDone && (quizDraft.answers?.some((a) => a >= 0) || quizDraft.currentIndex > 0));
  const latestAttempt = quizDone
    ? [...quizAttempts].sort(
        (a, b) => new Date(b.completedAt || 0).getTime() - new Date(a.completedAt || 0).getTime()
      )[0]
    : null;

  const resourceCount = materials.length;

  return (
    <>
      <article className="group rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 hover:border-blue-300 dark:hover:border-blue-700/70 transition-all shadow-xs hover:shadow-md overflow-hidden flex flex-col">
        {/* Top Row: Thumbnail + Core Info */}
        <div className="p-3.5 sm:p-4 flex gap-3 sm:gap-4 items-start">
          {/* Thumbnail / Teacher Photo */}
          <button
            type="button"
            onClick={() => onWatch(liveClass)}
            className="relative w-28 sm:w-36 aspect-video rounded-xl overflow-hidden shrink-0 bg-gradient-to-br from-slate-800 via-blue-950 to-indigo-950 border border-slate-200/60 dark:border-slate-700/60 cursor-pointer group/thumb"
            aria-label={`Play ${liveClass.title}`}
          >
            {thumbnailUrl ? (
              <img
                src={thumbnailUrl}
                alt={liveClass.teacherName || liveClass.title}
                referrerPolicy="no-referrer"
                onError={() => setThumbFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center text-white/90 gap-1 p-2">
                {typeMeta.isLive ? (
                  <Radio className="w-6 h-6 text-rose-400 animate-pulse" />
                ) : (
                  <User className="w-6 h-6 text-sky-300" />
                )}
                <span className="text-[10px] font-bold tracking-tight text-white/80 truncate max-w-full">
                  {liveClass.subjectName}
                </span>
              </div>
            )}

            {/* Play overlay on hover / always subtle */}
            <div className="absolute inset-0 bg-slate-950/25 group-hover/thumb:bg-slate-950/40 transition-colors flex items-center justify-center">
              <span className="w-8 h-8 rounded-full bg-white/95 text-slate-900 shadow-md flex items-center justify-center">
                <Play className="w-3.5 h-3.5 ml-0.5 fill-slate-900" />
              </span>
            </div>

            {/* Duration label */}
            {durationLabel !== '—' && (
              <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-slate-950/85 text-white text-[10px] font-bold tabular-nums leading-none">
                {durationLabel}
              </span>
            )}

            {/* Bottom progress track directly inside thumbnail when in progress or watched */}
            {watch.status !== 'not_watched' && (
              <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/30">
                <div
                  className={`h-full transition-all ${
                    watch.status === 'watched' ? 'bg-emerald-500' : 'bg-blue-500'
                  }`}
                  style={{ width: `${watch.status === 'watched' ? 100 : Math.max(4, watch.pct)}%` }}
                />
              </div>
            )}
          </button>

          {/* Details */}
          <div className="flex-1 min-w-0 space-y-1.5">
            {/* Subject + Lecture Type + Watch Status */}
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
              <div className="flex items-center gap-1.5 min-w-0 text-[11px] font-bold uppercase tracking-wider">
                <span className="text-blue-600 dark:text-sky-400 truncate">
                  {liveClass.subjectName}
                </span>
                <span className="text-slate-300 dark:text-slate-700">·</span>
                <span className="text-slate-500 dark:text-slate-400 font-semibold normal-case tracking-normal truncate">
                  {typeMeta.label}
                </span>
              </div>

              {/* 3 Exact Watch Status States */}
              {watch.status === 'watched' ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Watched</span>
                </span>
              ) : watch.status === 'in_progress' ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-600 dark:text-sky-400 tabular-nums shrink-0">
                  <span className="w-2 h-2 rounded-full bg-blue-500 shrink-0" />
                  <span>In Progress · {watch.pct}%</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400 dark:text-slate-500 shrink-0">
                  <span className="w-2 h-2 rounded-full bg-slate-300 dark:bg-slate-600 shrink-0" />
                  <span>Not Watched</span>
                </span>
              )}
            </div>

            {/* Lecture Title */}
            <h4 className="text-sm sm:text-[15px] font-bold text-slate-900 dark:text-white leading-snug line-clamp-2">
              {liveClass.title}
            </h4>

            {/* Teacher + Class/Chapter */}
            <p className="text-xs text-slate-600 dark:text-slate-400 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <span className="font-semibold text-slate-700 dark:text-slate-200 truncate">
                {liveClass.teacherName}
              </span>
              {liveClass.classLevel && (
                <>
                  <span>·</span>
                  <span>{liveClass.classLevel}</span>
                </>
              )}
              {liveClass.chapterTitle && (
                <>
                  <span>·</span>
                  <span className="truncate max-w-[180px]">{liveClass.chapterTitle}</span>
                </>
              )}
            </p>

            {/* Date & Time + Duration */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Calendar className="w-3 h-3 shrink-0" />
                <span>
                  {getLectureDisplayDate(liveClass)}
                  {timeStr ? ` · ${timeStr}` : ''}
                </span>
              </span>
              {durationLabel !== '—' && (
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <Clock className="w-3 h-3 shrink-0" />
                  <span>{durationLabel}</span>
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Dedicated Progress Bar Strip for In Progress / Watched */}
        {watch.status === 'in_progress' && (
          <div className="px-3.5 sm:px-4 pb-2.5">
            <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-blue-600 transition-all duration-300"
                style={{ width: `${Math.max(4, watch.pct)}%` }}
              />
            </div>
          </div>
        )}
        {watch.status === 'watched' && (
          <div className="px-3.5 sm:px-4 pb-2.5">
            <div className="h-1.5 w-full rounded-full bg-emerald-100 dark:bg-emerald-950/60 overflow-hidden">
              <div className="h-full w-full rounded-full bg-emerald-500" />
            </div>
          </div>
        )}

        {/* Action Row: Watch / Resume / Watch Again + Notes & More + Optional Dynamic Quiz */}
        <div className="mt-auto px-3.5 sm:px-4 py-3 border-t border-slate-100 dark:border-slate-800/80 bg-slate-50/50 dark:bg-slate-900/60 flex flex-wrap items-center gap-2">
          {/* Primary Watch Button */}
          <button
            type="button"
            onClick={() => onWatch(liveClass)}
            className={`h-9 px-4 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition cursor-pointer flex-1 min-w-[125px] ${
              watch.status === 'watched'
                ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                : 'bg-blue-600 hover:bg-blue-700 text-white'
            }`}
          >
            {watch.status === 'watched' ? (
              <>
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Watch Again</span>
              </>
            ) : watch.status === 'in_progress' ? (
              <>
                <Play className="w-3.5 h-3.5 fill-white" />
                <span>Resume Watching</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 fill-white" />
                <span>Watch</span>
              </>
            )}
          </button>

          {/* Notes & More Button */}
          <button
            type="button"
            onClick={() => setNotesSheetOpen(true)}
            className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Layers className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
            <span>Notes &amp; More</span>
            {resourceCount > 0 && (
              <span className="text-[10px] font-extrabold text-blue-600 dark:text-sky-400 tabular-nums">
                ({resourceCount})
              </span>
            )}
          </button>

          {/* Dynamic Quiz Button — ONLY rendered when a real quiz is assigned */}
          {assignedQuiz && onStartQuiz && (
            quizDone ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    if (onViewQuizResult && latestAttempt) {
                      onViewQuizResult(assignedQuiz, latestAttempt);
                    } else {
                      setResultModalOpen(true);
                    }
                  }}
                  className="h-9 px-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/70 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Trophy className="w-3.5 h-3.5" />
                  <span>View Result</span>
                </button>
                <button
                  type="button"
                  onClick={() => onStartQuiz(assignedQuiz)}
                  className="h-9 px-3 rounded-xl border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/70 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Re-Attempt Quiz</span>
                </button>
              </div>
            ) : hasDraft ? (
              <button
                type="button"
                onClick={() => onStartQuiz(assignedQuiz)}
                className="h-9 px-3 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/70 hover:bg-amber-100 dark:hover:bg-amber-900/60 text-amber-800 dark:text-amber-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Continue Quiz</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onStartQuiz(assignedQuiz)}
                className="h-9 px-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <ClipboardList className="w-3.5 h-3.5" />
                <span>Attempt Quiz</span>
              </button>
            )
          )}

          {/* Teacher / Admin Management Actions (Delete Recording Only / Delete Class) */}
          {(canManage || isTeacher) && (onDeleteRecording || onDeleteClass) && (
            <div className="flex items-center gap-1.5 ml-auto">
              {Boolean(liveClass.recordingUrl) && onDeleteRecording && (
                <button
                  type="button"
                  onClick={() => onDeleteRecording(liveClass)}
                  title="Delete recording video only"
                  aria-label={`Delete recording for ${liveClass.title}`}
                  className="h-9 px-2.5 rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/50 text-amber-800 dark:text-amber-300 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <VideoOff className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Remove Video</span>
                </button>
              )}
              {onDeleteClass && (
                <button
                  type="button"
                  onClick={() => onDeleteClass(liveClass)}
                  title="Delete this class permanently"
                  aria-label={`Delete class ${liveClass.title}`}
                  className="h-9 px-2.5 rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50/70 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/50 text-rose-700 dark:text-rose-300 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Delete</span>
                </button>
              )}
            </div>
          )}
        </div>
      </article>

      {notesSheetOpen && (
        <NotesAndMoreSheet
          liveClass={liveClass}
          materials={materials}
          onClose={() => setNotesSheetOpen(false)}
          onOpenMaterial={onOpenMaterial}
        />
      )}

      {resultModalOpen && assignedQuiz && (
        <QuizResultModal
          quiz={assignedQuiz}
          attempts={quizAttempts}
          onClose={() => setResultModalOpen(false)}
          onReattempt={onStartQuiz ? () => onStartQuiz(assignedQuiz) : undefined}
        />
      )}
    </>
  );
};
