import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  Flame,
  IndianRupee,
  Loader2,
  Plus,
  Trash2,
  Trophy,
  BarChart3,
  AlertTriangle,
} from 'lucide-react';
import type { MistakeItem, UserRole } from '../types';
import {
  createFeeRecord,
  createPlannerEvent,
  deleteFeeRecord,
  deletePlannerEvent,
  fetchFeeRecords,
  fetchPlannerEvents,
  fetchWeeklyLeaderboard,
  toggleFeeStatus,
  type FeeRecordItem,
  type PlannerEventItem,
  type WeeklyLeaderItem,
} from '../lib/instituteOpsClient';

interface InstituteAndPlannerHubProps {
  userId: string;
  role: UserRole;
  sessionToken?: string | null;
  mistakes?: MistakeItem[];
  onPracticeWeakTopic?: (topic: string) => void;
}

const CLASS_OPTIONS = ['All Classes', 'Class 9', 'Class 10', 'Class 11', 'Class 12'];

function getDaysUntil(dateStr: string): number {
  const target = new Date(`${dateStr.slice(0, 10)}T00:00:00`).getTime();
  if (Number.isNaN(target)) return 0;
  return Math.ceil((target - new Date().setHours(0, 0, 0, 0)) / 86400000);
}

export const InstituteAndPlannerHub: React.FC<InstituteAndPlannerHubProps> = ({
  userId,
  role,
  sessionToken,
  mistakes = [],
  onPracticeWeakTopic,
}) => {
  const isStaff = role === 'teacher' || role === 'admin';
  const [tab, setTab] = useState<'planner' | 'leaderboard' | 'heatmap' | 'fees'>(
    isStaff ? 'fees' : 'planner'
  );

  const [plannerItems, setPlannerItems] = useState<PlannerEventItem[]>([]);
  const [leaders, setLeaders] = useState<WeeklyLeaderItem[]>([]);
  const [fees, setFees] = useState<FeeRecordItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Planner composer
  const [plKind, setPlKind] = useState<'exam' | 'slot'>('exam');
  const [plTitle, setPlTitle] = useState('');
  const [plSubject, setPlSubject] = useState('Physics');
  const [plDateOrDay, setPlDateOrDay] = useState(() =>
    new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)
  );
  const [savingPl, setSavingPl] = useState(false);

  // Fee composer (staff only)
  const [feeStudent, setFeeStudent] = useState('');
  const [feeClass, setFeeClass] = useState('Class 11');
  const [feeAmount, setFeeAmount] = useState('');
  const [feeDue, setFeeDue] = useState(() => new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10));
  const [feeNote, setFeeNote] = useState('');
  const [savingFee, setSavingFee] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      userId ? fetchPlannerEvents(userId) : Promise.resolve([]),
      fetchWeeklyLeaderboard(),
      isStaff ? fetchFeeRecords(sessionToken) : Promise.resolve([]),
    ])
      .then(([pl, lb, fr]) => {
        if (!active) return;
        setPlannerItems(pl);
        setLeaders(lb);
        setFees(fr);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [userId, isStaff, sessionToken]);

  // Real topic/chapter weakness heatmap from recorded mistakes
  const chapterHeatmap = useMemo(() => {
    const map = new Map<string, { subject: string; chapter: string; total: number; resolved: number }>();
    for (const m of mistakes) {
      const subject = (m.subject || 'General').trim();
      const chapter = (m.chapter || 'Practice').trim();
      const key = `${subject}::${chapter}`;
      const cur = map.get(key) || { subject, chapter, total: 0, resolved: 0 };
      cur.total += 1;
      if (m.resolved) cur.resolved += 1;
      map.set(key, cur);
    }
    return Array.from(map.values())
      .map((item) => {
        const masteryPct = item.total > 0 ? Math.round((item.resolved / item.total) * 100) : 100;
        return { ...item, unresolved: item.total - item.resolved, masteryPct };
      })
      .sort((a, b) => b.unresolved - a.unresolved || a.masteryPct - b.masteryPct);
  }, [mistakes]);

  const pendingFeesTotal = useMemo(
    () => fees.filter((f) => f.status === 'pending').reduce((sum, f) => sum + (Number(f.amount) || 0), 0),
    [fees]
  );

  const overdueFeesCount = useMemo(
    () => fees.filter((f) => f.status === 'pending' && getDaysUntil(f.dueDate) < 0).length,
    [fees]
  );

  const handleAddPlanner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!plTitle.trim() || !userId || savingPl) return;
    setSavingPl(true);
    try {
      const created = await createPlannerEvent({
        userId,
        kind: plKind,
        title: plTitle.trim(),
        subject: plSubject.trim() || 'General',
        dateOrDay: plDateOrDay.trim() || new Date().toISOString().slice(0, 10),
      });
      if (created) {
        setPlannerItems((prev) => [created, ...prev]);
        setPlTitle('');
      }
    } finally {
      setSavingPl(false);
    }
  };

  const handleAddFee = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(feeAmount);
    if (!feeStudent.trim() || !(amt > 0) || savingFee) return;
    setSavingFee(true);
    try {
      const created = await createFeeRecord(
        {
          studentName: feeStudent.trim(),
          classLevel: feeClass,
          amount: amt,
          dueDate: feeDue,
          note: feeNote.trim() || undefined,
        },
        sessionToken
      );
      if (created) {
        setFees((prev) => [created, ...prev]);
        setFeeStudent('');
        setFeeAmount('');
        setFeeNote('');
      }
    } finally {
      setSavingFee(false);
    }
  };

  return (
    <section className="glass-panel rounded-3xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div>
          <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
            {isStaff ? 'Institute Planner, Leaderboard & Fees' : 'Study Planner & Top Learners'}
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {isStaff
              ? 'Manage fee due-dates, track weekly top learners, and keep study schedules organized.'
              : 'Exam countdowns, study slots, and weekly batch rankings.'}
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-slate-800/80 overflow-x-auto no-scrollbar">
          {isStaff && (
            <button
              type="button"
              onClick={() => setTab('fees')}
              className={`h-8 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer transition ${
                tab === 'fees'
                  ? 'bg-white dark:bg-slate-900 text-violet-700 dark:text-violet-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <IndianRupee className="w-3.5 h-3.5" />
              <span>Fees</span>
              {overdueFeesCount > 0 && (
                <span className="px-1.5 rounded-full bg-rose-600 text-white text-[10px] tabular-nums">
                  {overdueFeesCount}
                </span>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => setTab('leaderboard')}
            className={`h-8 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer transition ${
              tab === 'leaderboard'
                ? 'bg-white dark:bg-slate-900 text-violet-700 dark:text-violet-300 shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Trophy className="w-3.5 h-3.5" />
            <span>Top Learners</span>
          </button>
          {!isStaff && (
            <button
              type="button"
              onClick={() => setTab('planner')}
              className={`h-8 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer transition ${
                tab === 'planner'
                  ? 'bg-white dark:bg-slate-900 text-violet-700 dark:text-violet-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <CalendarClock className="w-3.5 h-3.5" />
              <span>Planner</span>
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading...
        </div>
      ) : tab === 'fees' && isStaff ? (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/50">
              <p className="text-[10px] font-bold uppercase text-amber-700 dark:text-amber-300">Pending Total</p>
              <p className="text-base font-black text-slate-900 dark:text-white tabular-nums">
                ₹{pendingFeesTotal.toLocaleString('en-IN')}
              </p>
            </div>
            <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-800/50">
              <p className="text-[10px] font-bold uppercase text-rose-700 dark:text-rose-300">Overdue</p>
              <p className="text-base font-black text-rose-700 dark:text-rose-300 tabular-nums">{overdueFeesCount}</p>
            </div>
            <div className="col-span-2 sm:col-span-1 p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800/50">
              <p className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-300">Paid Records</p>
              <p className="text-base font-black text-emerald-700 dark:text-emerald-300 tabular-nums">
                {fees.filter((f) => f.status === 'paid').length}
              </p>
            </div>
          </div>

          <form
            onSubmit={handleAddFee}
            className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/80 grid grid-cols-1 sm:grid-cols-5 gap-2"
          >
            <input
              type="text"
              value={feeStudent}
              onChange={(e) => setFeeStudent(e.target.value)}
              placeholder="Student name"
              className="h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs"
            />
            <select
              value={feeClass}
              onChange={(e) => setFeeClass(e.target.value)}
              className="h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs font-semibold"
            >
              {CLASS_OPTIONS.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <input
              type="number"
              min={1}
              value={feeAmount}
              onChange={(e) => setFeeAmount(e.target.value)}
              placeholder="Amount (₹)"
              className="h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs tabular-nums"
            />
            <input
              type="date"
              value={feeDue}
              onChange={(e) => setFeeDue(e.target.value)}
              className="h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs"
            />
            <button
              type="submit"
              disabled={savingFee || !feeStudent.trim() || !(Number(feeAmount) > 0)}
              className="h-9 px-3 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add Fee
            </button>
          </form>

          {fees.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">No fee records added yet.</p>
          ) : (
            <div className="space-y-2">
              {fees.map((f) => {
                const daysLeft = getDaysUntil(f.dueDate);
                const overdue = f.status === 'pending' && daysLeft < 0;
                return (
                  <div
                    key={f.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-2xl p-3 border border-slate-200/80 dark:border-slate-800 bg-white/80 dark:bg-slate-900/70"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-slate-900 dark:text-white">
                        {f.studentName}{' '}
                        <span className="font-semibold text-slate-500">· {f.classLevel}</span>
                      </p>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        ₹{Number(f.amount).toLocaleString('en-IN')} · Due {f.dueDate}
                        {overdue ? ` (${Math.abs(daysLeft)}d overdue)` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          void toggleFeeStatus(f.id, f.status === 'paid' ? 'pending' : 'paid', sessionToken).then(
                            (updated) => {
                              if (updated) setFees((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
                            }
                          )
                        }
                        className={`h-7 px-2.5 rounded-lg text-[10px] font-bold cursor-pointer inline-flex items-center gap-1 ${
                          f.status === 'paid'
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : overdue
                            ? 'bg-rose-600 text-white'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                        }`}
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        {f.status === 'paid' ? 'Paid' : 'Mark Paid'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void deleteFeeRecord(f.id, sessionToken).then((ok) => {
                            if (ok) setFees((prev) => prev.filter((x) => x.id !== f.id));
                          })
                        }
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 cursor-pointer"
                        title="Delete fee record"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : tab === 'leaderboard' ? (
        leaders.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">
            No weekly learner rankings yet — attend live classes and take tests to climb the board!
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
            {leaders.slice(0, 10).map((row, idx) => {
              const isMe = row.userId === userId;
              return (
                <div
                  key={row.userId}
                  className={`px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs ${
                    isMe ? 'bg-violet-50 dark:bg-violet-950/40 font-bold' : 'bg-white/80 dark:bg-slate-900/60'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-6 h-6 rounded-full text-[11px] font-black flex items-center justify-center shrink-0 tabular-nums ${
                        idx === 0
                          ? 'bg-amber-400 text-slate-950'
                          : idx === 1
                          ? 'bg-slate-300 text-slate-900'
                          : idx === 2
                          ? 'bg-orange-400 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <span className="truncate text-slate-900 dark:text-white">
                      {row.userName} {isMe ? '(You)' : ''}
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0 tabular-nums">
                    <span className="hidden sm:inline-flex items-center gap-0.5 text-[10px] font-bold text-amber-600 dark:text-amber-400">
                      <Flame className="w-3 h-3" /> {row.streakDays}d
                    </span>
                    <span className="text-[11px] font-extrabold text-violet-700 dark:text-violet-300">
                      +{row.weeklyXp} XP
                    </span>
                    {row.testsCount > 0 && (
                      <span className="text-[10px] font-semibold text-slate-500">{row.avgScorePct}% avg</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : tab === 'heatmap' ? (
        chapterHeatmap.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">
            Take quizzes to generate your chapter accuracy heatmap and weak-topic alerts.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {chapterHeatmap.map((item) => {
              const isWeak = item.unresolved > 0 && item.masteryPct < 60;
              return (
                <div
                  key={`${item.subject}-${item.chapter}`}
                  className={`p-3 rounded-2xl border space-y-1.5 ${
                    isWeak
                      ? 'bg-rose-50/70 dark:bg-rose-950/25 border-rose-200 dark:border-rose-900/60'
                      : item.masteryPct >= 80
                      ? 'bg-emerald-50/60 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900/50'
                      : 'bg-amber-50/60 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900/50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                        {item.subject}
                      </p>
                      <p className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                        {item.chapter}
                      </p>
                    </div>
                    <span className="text-xs font-black tabular-nums text-slate-900 dark:text-white">
                      {item.masteryPct}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-white/80 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        isWeak ? 'bg-rose-500' : item.masteryPct >= 80 ? 'bg-emerald-500' : 'bg-amber-500'
                      }`}
                      style={{ width: `${Math.max(8, item.masteryPct)}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[10px]">
                    <span className="font-semibold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1">
                      {isWeak && <AlertTriangle className="w-3 h-3 text-rose-600" />}
                      {item.unresolved} open mistake{item.unresolved === 1 ? '' : 's'}
                    </span>
                    {isWeak && onPracticeWeakTopic && (
                      <button
                        type="button"
                        onClick={() => onPracticeWeakTopic(`${item.subject} ${item.chapter}`)}
                        className="font-bold text-rose-700 dark:text-rose-300 hover:underline cursor-pointer"
                      >
                        Practice →
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : (
        <div className="space-y-3">
          <form
            onSubmit={handleAddPlanner}
            className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/80 grid grid-cols-1 sm:grid-cols-4 gap-2"
          >
            <select
              value={plKind}
              onChange={(e) => setPlKind(e.target.value === 'slot' ? 'slot' : 'exam')}
              className="h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs font-semibold"
            >
              <option value="exam">Exam Countdown</option>
              <option value="slot">Study Slot</option>
            </select>
            <input
              type="text"
              value={plTitle}
              onChange={(e) => setPlTitle(e.target.value)}
              placeholder={plKind === 'exam' ? 'e.g. Unit Test 2' : 'e.g. Physics Numericals'}
              className="h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs"
            />
            {plKind === 'exam' ? (
              <input
                type="date"
                value={plDateOrDay}
                onChange={(e) => setPlDateOrDay(e.target.value)}
                className="h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs"
              />
            ) : (
              <input
                type="text"
                value={plDateOrDay}
                onChange={(e) => setPlDateOrDay(e.target.value)}
                placeholder="e.g. Mon-Fri 6 PM"
                className="h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs"
              />
            )}
            <button
              type="submit"
              disabled={savingPl || !plTitle.trim()}
              className="h-9 px-3 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add
            </button>
          </form>

          {plannerItems.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">
              Add an upcoming exam countdown or daily study slot to stay on track.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {plannerItems.map((item) => {
                const daysLeft = item.kind === 'exam' ? getDaysUntil(item.dateOrDay) : null;
                return (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 p-3 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white/80 dark:bg-slate-900/70"
                  >
                    <div className="min-w-0">
                      <span className="text-[10px] font-bold uppercase tracking-wide text-violet-600 dark:text-violet-400">
                        {item.kind === 'exam' ? 'Exam Countdown' : 'Study Slot'}
                      </span>
                      <p className="text-xs font-extrabold text-slate-900 dark:text-white truncate">{item.title}</p>
                      <p className="text-[11px] text-slate-500">{item.dateOrDay}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {daysLeft !== null && (
                        <span
                          className={`px-2 py-1 rounded-xl text-[11px] font-black tabular-nums ${
                            daysLeft < 0
                              ? 'bg-slate-100 text-slate-500 dark:bg-slate-800'
                              : daysLeft <= 3
                              ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                              : 'bg-violet-100 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300'
                          }`}
                        >
                          {daysLeft < 0 ? 'Done' : daysLeft === 0 ? 'Today!' : `${daysLeft}d left`}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          void deletePlannerEvent(userId, item.id).then((ok) => {
                            if (ok) setPlannerItems((prev) => prev.filter((p) => p.id !== item.id));
                          })
                        }
                        className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                        aria-label="Remove item"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
