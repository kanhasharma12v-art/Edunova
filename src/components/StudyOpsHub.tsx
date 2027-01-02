import React, { useEffect, useMemo, useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  Circle,
  ClipboardCheck,
  Pin,
  Plus,
  RotateCcw,
  Trash2,
  Loader2,
  BookOpen,
} from 'lucide-react';
import type { MistakeItem, UserRole } from '../types';
import { SUBJECTS } from '../lib/constants';
import {
  createAnnouncementItem,
  createHomeworkItem,
  deleteAnnouncementItem,
  deleteHomeworkItem,
  fetchAnnouncementsList,
  fetchHomeworkList,
  markAnnouncementRead,
  toggleHomeworkComplete,
  togglePinAnnouncement,
  type AnnouncementItem,
  type HomeworkItem,
} from '../lib/studyOpsClient';

interface StudyOpsHubProps {
  userId: string;
  role: UserRole;
  classLevel?: string;
  sessionToken?: string | null;
  mistakes?: MistakeItem[];
  onResolveMistake?: (id: string) => void;
  onPracticeMistakes?: () => void;
  defaultTab?: 'announcements' | 'homework' | 'revision';
}

const CLASS_OPTIONS = ['All Classes', 'Class 9', 'Class 10', 'Class 11', 'Class 12'];

function getDueBadge(dueDate: string): { label: string; cls: string } {
  const diffDays = Math.ceil((new Date(dueDate).getTime() - Date.now()) / 86400000);
  if (Number.isNaN(diffDays)) return { label: 'Upcoming', cls: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300' };
  if (diffDays < 0) return { label: `Overdue ${Math.abs(diffDays)}d`, cls: 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300' };
  if (diffDays === 0) return { label: 'Due Today', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300' };
  if (diffDays === 1) return { label: 'Due Tomorrow', cls: 'bg-sky-100 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300' };
  return { label: `In ${diffDays}d`, cls: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300' };
}

export const StudyOpsHub: React.FC<StudyOpsHubProps> = ({
  userId,
  role,
  classLevel,
  sessionToken,
  mistakes = [],
  onResolveMistake,
  onPracticeMistakes,
  defaultTab = 'announcements',
}) => {
  const isStaff = role === 'teacher' || role === 'admin';
  const [tab, setTab] = useState<'announcements' | 'homework' | 'revision'>(defaultTab);
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [homework, setHomework] = useState<HomeworkItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Announcement composer (staff)
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annClass, setAnnClass] = useState(classLevel || 'All Classes');
  const [annPinned, setAnnPinned] = useState(true);
  const [postingAnn, setPostingAnn] = useState(false);

  // Homework composer (staff)
  const [hwTitle, setHwTitle] = useState('');
  const [hwSubject, setHwSubject] = useState(SUBJECTS[0]?.name || 'Physics');
  const [hwClass, setHwClass] = useState(classLevel || 'All Classes');
  const [hwDue, setHwDue] = useState(() => {
    const d = new Date(Date.now() + 86400000 * 2);
    return d.toISOString().slice(0, 10);
  });
  const [hwDesc, setHwDesc] = useState('');
  const [postingHw, setPostingHw] = useState(false);

  // Revision filter (student)
  const [revSubject, setRevSubject] = useState('All');

  useEffect(() => {
    let active = true;
    setLoading(true);
    const filterLevel = isStaff ? undefined : classLevel;
    Promise.all([fetchAnnouncementsList(filterLevel), fetchHomeworkList(filterLevel)])
      .then(([anns, hws]) => {
        if (!active) return;
        setAnnouncements(anns);
        setHomework(hws);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isStaff, classLevel]);

  const unresolvedMistakes = useMemo(
    () =>
      mistakes
        .filter((m) => !m.resolved)
        .slice()
        .sort((a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime()),
    [mistakes]
  );

  const mistakeSubjects = useMemo(
    () => ['All', ...Array.from(new Set(unresolvedMistakes.map((m) => m.subject || 'General')))],
    [unresolvedMistakes]
  );

  const visibleMistakes = useMemo(
    () =>
      revSubject === 'All'
        ? unresolvedMistakes
        : unresolvedMistakes.filter((m) => (m.subject || 'General') === revSubject),
    [unresolvedMistakes, revSubject]
  );

  const unreadCount = useMemo(
    () => announcements.filter((a) => !a.readBy.includes(userId)).length,
    [announcements, userId]
  );

  const pendingHwCount = useMemo(
    () => homework.filter((h) => !h.completedBy.includes(userId)).length,
    [homework, userId]
  );

  const handlePostAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!annTitle.trim() || !annBody.trim() || postingAnn) return;
    setPostingAnn(true);
    try {
      const created = await createAnnouncementItem(
        {
          title: annTitle.trim(),
          body: annBody.trim(),
          pinned: annPinned,
          classLevel: annClass,
        },
        sessionToken
      );
      if (created) {
        setAnnouncements((prev) =>
          [created, ...prev].sort((a, b) => (a.pinned === b.pinned ? 0 : a.pinned ? -1 : 1))
        );
        setAnnTitle('');
        setAnnBody('');
      }
    } finally {
      setPostingAnn(false);
    }
  };

  const handlePostHomework = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hwTitle.trim() || postingHw) return;
    setPostingHw(true);
    try {
      const created = await createHomeworkItem(
        {
          title: hwTitle.trim(),
          subject: hwSubject,
          classLevel: hwClass,
          dueDate: hwDue ? new Date(`${hwDue}T23:59:00`).toISOString() : new Date(Date.now() + 86400000 * 2).toISOString(),
          description: hwDesc.trim(),
        },
        sessionToken
      );
      if (created) {
        setHomework((prev) =>
          [...prev, created].sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime())
        );
        setHwTitle('');
        setHwDesc('');
      }
    } finally {
      setPostingHw(false);
    }
  };

  return (
    <section className="glass-panel rounded-3xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
            {isStaff ? 'Announcements & Batch Homework' : 'Daily Study Hub'}
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {isStaff
              ? 'Post pinned notices with read receipts and track batch homework.'
              : 'Notices, due-date checklist, and your daily mistake revision queue.'}
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-slate-800/80">
          <button
            type="button"
            onClick={() => setTab('announcements')}
            className={`h-8 px-2.5 sm:px-3 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition ${
              tab === 'announcements'
                ? 'bg-white dark:bg-slate-900 text-violet-700 dark:text-violet-300 shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <BellRing className="w-3.5 h-3.5" />
            <span>Notices</span>
            {!isStaff && unreadCount > 0 ? (
              <span className="px-1.5 rounded-full bg-violet-600 text-white text-[10px] tabular-nums">
                {unreadCount}
              </span>
            ) : null}
          </button>
          <button
            type="button"
            onClick={() => setTab('homework')}
            className={`h-8 px-2.5 sm:px-3 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition ${
              tab === 'homework'
                ? 'bg-white dark:bg-slate-900 text-violet-700 dark:text-violet-300 shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <ClipboardCheck className="w-3.5 h-3.5" />
            <span>Homework</span>
            {!isStaff && pendingHwCount > 0 ? (
              <span className="px-1.5 rounded-full bg-amber-500 text-white text-[10px] tabular-nums">
                {pendingHwCount}
              </span>
            ) : null}
          </button>
          {!isStaff ? (
            <button
              type="button"
              onClick={() => setTab('revision')}
              className={`h-8 px-2.5 sm:px-3 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition ${
                tab === 'revision'
                  ? 'bg-white dark:bg-slate-900 text-violet-700 dark:text-violet-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Revision</span>
              {unresolvedMistakes.length > 0 ? (
                <span className="px-1.5 rounded-full bg-rose-600 text-white text-[10px] tabular-nums">
                  {unresolvedMistakes.length}
                </span>
              ) : null}
            </button>
          ) : null}
        </div>
      </div>

      {loading ? (
        <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading updates...
        </div>
      ) : tab === 'announcements' ? (
        <div className="space-y-3">
          {isStaff ? (
            <form
              onSubmit={handlePostAnnouncement}
              className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/80 space-y-2.5"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={annTitle}
                  onChange={(e) => setAnnTitle(e.target.value)}
                  placeholder="Announcement title"
                  className="sm:col-span-2 h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs"
                />
                <select
                  value={annClass}
                  onChange={(e) => setAnnClass(e.target.value)}
                  className="h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs font-semibold"
                >
                  {CLASS_OPTIONS.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <textarea
                rows={2}
                value={annBody}
                onChange={(e) => setAnnBody(e.target.value)}
                placeholder="Write a clear message for students..."
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 text-xs resize-none"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={annPinned}
                    onChange={(e) => setAnnPinned(e.target.checked)}
                    className="rounded"
                  />
                  Pin to top
                </label>
                <button
                  type="submit"
                  disabled={postingAnn || !annTitle.trim() || !annBody.trim()}
                  className="h-8 px-3.5 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Post Notice
                </button>
              </div>
            </form>
          ) : null}

          {announcements.length === 0 ? (
            <p className="text-xs text-slate-500 py-3 text-center">No announcements yet.</p>
          ) : (
            <div className="space-y-2">
              {announcements.map((item) => {
                const isRead = item.readBy.includes(userId);
                return (
                  <div
                    key={item.id}
                    className={`rounded-2xl p-3.5 border transition ${
                      item.pinned
                        ? 'bg-violet-50/70 dark:bg-violet-950/30 border-violet-200 dark:border-violet-800/70'
                        : 'bg-white/80 dark:bg-slate-900/70 border-slate-200/80 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {item.pinned ? (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-violet-700 dark:text-violet-300">
                              <Pin className="w-3 h-3" /> Pinned
                            </span>
                          ) : null}
                          <span className="text-[10px] font-semibold text-slate-500">{item.classLevel}</span>
                          <span className="text-[10px] text-slate-400">· {item.createdBy}</span>
                        </div>
                        <p className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
                          {item.title}
                        </p>
                        <p className="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-line">
                          {item.body}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {isStaff ? (
                          <>
                            <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 px-2 py-0.5 rounded-full tabular-nums">
                              {item.readBy.length} read
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                void togglePinAnnouncement(item.id, sessionToken).then((updated) => {
                                  if (!updated) return;
                                  setAnnouncements((prev) =>
                                    prev
                                      .map((a) => (a.id === updated.id ? updated : a))
                                      .sort((a, b) => (a.pinned === b.pinned ? 0 : a.pinned ? -1 : 1))
                                  );
                                })
                              }
                              className="p-1.5 rounded-lg text-slate-400 hover:text-violet-600 cursor-pointer"
                              title={item.pinned ? 'Unpin' : 'Pin'}
                            >
                              <Pin className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void deleteAnnouncementItem(item.id, sessionToken).then((ok) => {
                                  if (ok) setAnnouncements((prev) => prev.filter((a) => a.id !== item.id));
                                })
                              }
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 cursor-pointer"
                              title="Delete announcement"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        ) : isRead ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Read
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              void markAnnouncementRead(item.id, userId).then((updated) => {
                                if (updated) {
                                  setAnnouncements((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
                                }
                              })
                            }
                            className="h-7 px-2.5 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-[10px] font-bold cursor-pointer"
                          >
                            Mark Read
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : tab === 'homework' ? (
        <div className="space-y-3">
          {isStaff ? (
            <form
              onSubmit={handlePostHomework}
              className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/80 space-y-2.5"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={hwTitle}
                  onChange={(e) => setHwTitle(e.target.value)}
                  placeholder="Homework task (e.g. Solve NCERT Ex 4.2 Q1-Q10)"
                  className="sm:col-span-2 h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs"
                />
                <input
                  type="text"
                  value={hwSubject}
                  onChange={(e) => setHwSubject(e.target.value)}
                  placeholder="Subject"
                  className="h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={hwClass}
                    onChange={(e) => setHwClass(e.target.value)}
                    className="h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs font-semibold"
                  >
                    {CLASS_OPTIONS.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                  <input
                    type="date"
                    value={hwDue}
                    onChange={(e) => setHwDue(e.target.value)}
                    className="h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={hwDesc}
                  onChange={(e) => setHwDesc(e.target.value)}
                  placeholder="Short instruction (optional)"
                  className="flex-1 h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs"
                />
                <button
                  type="submit"
                  disabled={postingHw || !hwTitle.trim()}
                  className="h-8 px-3.5 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" /> Assign
                </button>
              </div>
            </form>
          ) : null}

          {homework.length === 0 ? (
            <p className="text-xs text-slate-500 py-3 text-center">No homework assigned yet.</p>
          ) : (
            <div className="space-y-2">
              {homework.map((hw) => {
                const done = hw.completedBy.includes(userId);
                const badge = getDueBadge(hw.dueDate);
                return (
                  <div
                    key={hw.id}
                    className="flex items-start justify-between gap-2.5 rounded-2xl p-3 border border-slate-200/80 dark:border-slate-800 bg-white/80 dark:bg-slate-900/70"
                  >
                    <button
                      type="button"
                      disabled={isStaff}
                      onClick={() =>
                        void toggleHomeworkComplete(hw.id, userId).then((updated) => {
                          if (updated) setHomework((prev) => prev.map((h) => (h.id === updated.id ? updated : h)));
                        })
                      }
                      className={`mt-0.5 shrink-0 ${isStaff ? 'cursor-default opacity-60' : 'cursor-pointer'}`}
                      aria-label={done ? 'Mark incomplete' : 'Mark complete'}
                    >
                      {done ? (
                        <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                      ) : (
                        <Circle className="w-5 h-5 text-slate-300 dark:text-slate-600" />
                      )}
                    </button>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p
                        className={`text-xs sm:text-sm font-bold ${
                          done && !isStaff ? 'line-through text-slate-400' : 'text-slate-900 dark:text-white'
                        }`}
                      >
                        {hw.title}
                      </p>
                      {hw.description ? (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">{hw.description}</p>
                      ) : null}
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <span className="text-[10px] font-semibold text-slate-500">{hw.subject}</span>
                        <span className="text-[10px] text-slate-400">· {hw.classLevel}</span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${badge.cls}`}>
                          {badge.label}
                        </span>
                        {isStaff ? (
                          <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                            {hw.completedBy.length} done
                          </span>
                        ) : null}
                      </div>
                    </div>
                    {isStaff ? (
                      <button
                        type="button"
                        onClick={() =>
                          void deleteHomeworkItem(hw.id, sessionToken).then((ok) => {
                            if (ok) setHomework((prev) => prev.filter((h) => h.id !== hw.id));
                          })
                        }
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                        title="Delete homework"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {mistakeSubjects.length > 1 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {mistakeSubjects.map((sub) => (
                <button
                  key={sub}
                  type="button"
                  onClick={() => setRevSubject(sub)}
                  className={`h-7 px-2.5 rounded-full text-[11px] font-bold border cursor-pointer transition ${
                    revSubject === sub
                      ? 'bg-rose-600 text-white border-rose-600'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {sub}
                </button>
              ))}
            </div>
          ) : null}

          {visibleMistakes.length === 0 ? (
            <div className="py-5 text-center space-y-2">
              <BookOpen className="w-6 h-6 mx-auto text-emerald-500" />
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                All caught up! Zero pending mistakes in your revision queue.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {visibleMistakes.slice(0, 5).map((m) => (
                <div
                  key={m.id}
                  className="rounded-2xl p-3 border border-rose-200/70 dark:border-rose-900/50 bg-rose-50/40 dark:bg-rose-950/20 space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[10px] font-bold uppercase tracking-wide text-rose-600 dark:text-rose-400">
                        {m.subject || 'General'} · {m.chapter || 'Practice'}
                      </span>
                      <p className="text-xs font-bold text-slate-900 dark:text-white line-clamp-2">
                        {m.question}
                      </p>
                    </div>
                    {onResolveMistake ? (
                      <button
                        type="button"
                        onClick={() => onResolveMistake(m.id)}
                        className="h-7 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold shrink-0 cursor-pointer"
                      >
                        Mark Revised
                      </button>
                    ) : null}
                  </div>
                  {m.correctAnswer ? (
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">
                      <span className="font-bold text-emerald-700 dark:text-emerald-300">Answer:</span> {m.correctAnswer}
                    </p>
                  ) : null}
                </div>
              ))}
              {onPracticeMistakes ? (
                <button
                  type="button"
                  onClick={onPracticeMistakes}
                  className="w-full h-9 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold cursor-pointer"
                >
                  Open Full Mistake Notebook ({unresolvedMistakes.length})
                </button>
              ) : null}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
