import React, { useEffect, useState } from 'react';
import {
  BookmarkCheck,
  CheckCircle2,
  Circle,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Table2,
  Target,
  Timer,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  deleteRevisionSheet,
  getRevisionSheets,
  getStudyFocusStats,
  getStudyGoals,
  recordFocusSessionCompletion,
  saveStudyGoals,
  STUDY_STORAGE_UPDATED_EVENT,
  type RevisionSheet,
  type StudyFocusStats,
  type StudyGoalItem,
} from '../lib/studentStudyStore';
import { RichStudyRenderer } from './RichStudyRenderer';
import { emitStreakCelebration } from '../lib/streakCelebration';

interface StudentStudyToolsProps {
  onOpenAITutor: (initialQuery?: string, initialTab?: 'doubt' | 'flashcards' | 'quiz' | 'mistakes') => void;
}

const FOCUS_PRESETS = [
  { id: '25', label: '25m Focus', minutes: 25, isBreak: false },
  { id: '50', label: '50m Deep', minutes: 50, isBreak: false },
  { id: '5', label: '5m Break', minutes: 5, isBreak: true },
] as const;

const QUICK_REVISION_PROMPTS = [
  {
    title: 'IUPAC Special Suffixes Table',
    kind: 'Table',
    prompt:
      'Give ALL IUPAC special suffixes (complete NCERT + JEE/NEET list) in a clean comparison table with functional group, normal suffix, special suffix, condition, and example.',
  },
  {
    title: 'Functional Group Priority Trick',
    kind: 'Trick',
    prompt:
      'Give a catchy Hinglish memory trick with a 1-to-1 decoder table to remember IUPAC functional group priority order completely.',
  },
  {
    title: 'Electrostatics vs Magnetism Formulas',
    kind: 'Table',
    prompt:
      'Compare Electrostatics and Magnetism analogous formulas in a clean side-by-side comparison table for fast exam revision.',
  },
  {
    title: 'Reactivity Series Memory Trick',
    kind: 'Trick',
    prompt:
      'Give a memorable Hinglish trick with a 1-to-1 table for the complete Metal Reactivity Series from Potassium to Gold.',
  },
];

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const StudentStudyTools: React.FC<StudentStudyToolsProps> = ({ onOpenAITutor }) => {
  const { userProfile } = useAuth();
  const userId = userProfile?.id || 'student-user';

  // 1. Focus Timer state
  const [presetIdx, setPresetIdx] = useState<number>(0);
  const [secondsLeft, setSecondsLeft] = useState<number>(FOCUS_PRESETS[0].minutes * 60);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [focusStats, setFocusStats] = useState<StudyFocusStats>(() => getStudyFocusStats(userId));
  const [sessionDoneMsg, setSessionDoneMsg] = useState<string | null>(null);

  // 2. Daily Study Checklist
  const [goals, setGoals] = useState<StudyGoalItem[]>(() => getStudyGoals(userId));
  const [newGoalText, setNewGoalText] = useState<string>('');

  // 3. Saved Revision Sheets
  const [sheets, setSheets] = useState<RevisionSheet[]>(() => getRevisionSheets(userId));
  const [previewSheet, setPreviewSheet] = useState<RevisionSheet | null>(null);

  useEffect(() => {
    const refresh = () => {
      setFocusStats(getStudyFocusStats(userId));
      setGoals(getStudyGoals(userId));
      setSheets(getRevisionSheets(userId));
    };
    refresh();
    window.addEventListener(STUDY_STORAGE_UPDATED_EVENT, refresh);
    return () => window.removeEventListener(STUDY_STORAGE_UPDATED_EVENT, refresh);
  }, [userId]);

  useEffect(() => {
    if (!isRunning) return;
    const timer = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setIsRunning(false);
          const preset = FOCUS_PRESETS[presetIdx];
          if (!preset.isBreak) {
            const before = getStudyFocusStats(userId);
            const updated = recordFocusSessionCompletion(userId, preset.minutes);
            setFocusStats(updated);
            setSessionDoneMsg(`${preset.minutes}m focus session completed!`);
            if (before.lastActiveDate !== updated.lastActiveDate) {
              emitStreakCelebration({
                streakDays: updated.streakDays,
                todayMinutes: updated.totalFocusMinutes,
                dailyGoalMinutes: Math.max(preset.minutes, updated.totalFocusMinutes),
                source: 'focus_session',
              });
            }
          } else {
            setSessionDoneMsg('Break finished — ready for the next study sprint.');
          }
          setTimeout(() => setSessionDoneMsg(null), 5000);
          return preset.minutes * 60;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [isRunning, presetIdx, userId]);

  const handleSelectPreset = (idx: number) => {
    setIsRunning(false);
    setPresetIdx(idx);
    setSecondsLeft(FOCUS_PRESETS[idx].minutes * 60);
    setSessionDoneMsg(null);
  };

  const handleResetTimer = () => {
    setIsRunning(false);
    setSecondsLeft(FOCUS_PRESETS[presetIdx].minutes * 60);
    setSessionDoneMsg(null);
  };

  const handleAddGoal = (e: React.FormEvent) => {
    e.preventDefault();
    const text = newGoalText.trim();
    if (!text) return;
    const nextGoal: StudyGoalItem = {
      id: `goal_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      text,
      completed: false,
      createdAt: new Date().toISOString(),
    };
    const next = saveStudyGoals(userId, [nextGoal, ...goals]);
    setGoals(next);
    setNewGoalText('');
  };

  const handleToggleGoal = (id: string) => {
    const next = saveStudyGoals(
      userId,
      goals.map((g) => (g.id === id ? { ...g, completed: !g.completed } : g))
    );
    setGoals(next);
  };

  const handleDeleteGoal = (id: string) => {
    const next = saveStudyGoals(
      userId,
      goals.filter((g) => g.id !== id)
    );
    setGoals(next);
  };

  const handleDeleteSheet = (id: string) => {
    const next = deleteRevisionSheet(userId, id);
    setSheets(next);
    if (previewSheet?.id === id) setPreviewSheet(null);
  };

  const completedGoalsCount = goals.filter((g) => g.completed).length;
  const activePreset = FOCUS_PRESETS[presetIdx];
  const progressRatio =
    1 - secondsLeft / Math.max(1, activePreset.minutes * 60);

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between px-0.5">
        <h3 className="text-lg font-extrabold text-slate-900 dark:text-white tracking-tight">
          Student Revision &amp; Focus Hub
        </h3>
        <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
          {focusStats.streakDays > 0 ? `${focusStats.streakDays}d streak` : 'Daily study tools'}
        </span>
      </div>

      <div className="grid lg:grid-cols-12 gap-5 items-start">
        {/* LEFT: Focus Study Timer + Daily Study Checklist */}
        <div className="lg:col-span-6 space-y-5">
          {/* Focus Pomodoro Card */}
          <div className="glass-panel rounded-[26px] p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-[#efeaff] dark:bg-violet-950/70 text-[#6d1cf5] dark:text-violet-300 flex items-center justify-center">
                  <Timer className="w-4 h-4" />
                </div>
                <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  Focus Study Timer
                </h4>
              </div>
              <div className="flex items-center gap-1 bg-[#f4f1ff] dark:bg-violet-950/50 p-1 rounded-xl">
                {FOCUS_PRESETS.map((p, idx) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleSelectPreset(idx)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                      presetIdx === idx
                        ? 'bg-white dark:bg-[#231c54] text-[#5b18e8] dark:text-violet-200 shadow-xs'
                        : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-3xl sm:text-4xl font-black tracking-tight text-slate-900 dark:text-white tabular-nums">
                  {formatCountdown(secondsLeft)}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                  Today: {focusStats.totalFocusMinutes} min · {focusStats.completedSessions} sprint
                  {focusStats.completedSessions === 1 ? '' : 's'}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsRunning((r) => !r)}
                  className="h-10 px-4 rounded-xl btn-edunova text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {isRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  <span>{isRunning ? 'Pause' : 'Start'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleResetTimer}
                  className="h-10 w-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white/70 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center transition cursor-pointer"
                  title="Reset timer"
                  aria-label="Reset timer"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="h-2 rounded-full bg-violet-100 dark:bg-violet-950 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#4b1fe0] to-[#8420ff] transition-all duration-500"
                style={{ width: `${Math.min(100, Math.max(2, Math.round(progressRatio * 100)))}%` }}
              />
            </div>

            {sessionDoneMsg && (
              <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                {sessionDoneMsg}
              </p>
            )}
          </div>

          {/* Daily Study Goals Checklist */}
          <div className="glass-panel rounded-[26px] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-violet-100/80 dark:border-violet-500/15 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-[#e5f8ee] dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                  <Target className="w-4 h-4" />
                </div>
                <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  Today&apos;s Study Checklist
                </h4>
              </div>
              <span className="text-xs font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                {completedGoalsCount}/{goals.length} done
              </span>
            </div>

            <form
              onSubmit={handleAddGoal}
              className="p-3.5 border-b border-violet-100/80 dark:border-violet-500/15 flex items-center gap-2"
            >
              <input
                type="text"
                value={newGoalText}
                onChange={(e) => setNewGoalText(e.target.value)}
                placeholder="Add goal (e.g., Revise IUPAC special suffixes)..."
                className="flex-1 min-w-0 bg-[#f8f7ff] dark:bg-[#171336] border border-violet-200/80 dark:border-violet-700/50 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-500"
              />
              <button
                type="submit"
                disabled={!newGoalText.trim()}
                className="h-9 px-3 rounded-xl btn-edunova disabled:opacity-40 text-xs font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </form>

            {goals.length === 0 ? (
              <div className="p-5 text-center text-xs text-slate-500 dark:text-slate-400">
                Add today&apos;s chapters or numerical targets to stay on track.
              </div>
            ) : (
              <div className="divide-y divide-slate-200/60 dark:divide-indigo-300/10 max-h-56 overflow-y-auto">
                {goals.map((goal) => (
                  <div
                    key={goal.id}
                    className="px-4 py-2.5 flex items-center justify-between gap-2.5 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => handleToggleGoal(goal.id)}
                      className="flex items-center gap-2.5 flex-1 min-w-0 text-left cursor-pointer"
                    >
                      {goal.completed ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      ) : (
                        <Circle className="w-4 h-4 text-slate-400 shrink-0" />
                      )}
                      <span
                        className={`truncate font-medium ${
                          goal.completed
                            ? 'line-through text-slate-400 dark:text-slate-500'
                            : 'text-slate-800 dark:text-slate-100'
                        }`}
                      >
                        {goal.text}
                      </span>
                    </button>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onOpenAITutor(goal.text, 'doubt')}
                        className="px-2 py-1 rounded-lg bg-[#efeaff] dark:bg-violet-950/60 text-[#5b18e8] dark:text-violet-300 hover:bg-violet-200/70 text-[11px] font-bold cursor-pointer"
                        title="Revise this topic with AI Tutor"
                      >
                        Ask AI
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteGoal(goal.id)}
                        className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer"
                        title="Delete goal"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT: 1-Tap Comparison Tables & Memory Tricks + Saved Revision Sheets */}
        <div className="lg:col-span-6 space-y-5">
          {/* 1-Tap Tables & Tricks Launcher */}
          <div className="glass-panel rounded-[26px] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-violet-100/80 dark:border-violet-500/15 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-[#f1e9ff] dark:bg-violet-950/70 text-[#6d1cf5] dark:text-violet-300 flex items-center justify-center">
                  <Sparkles className="w-4 h-4" />
                </div>
                <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  1-Tap Revision Tables &amp; Memory Tricks
                </h4>
              </div>
              <button
                type="button"
                onClick={() => onOpenAITutor('', 'doubt')}
                className="text-xs font-bold text-[#5b18e8] dark:text-violet-300 hover:underline cursor-pointer"
              >
                Open Tutor
              </button>
            </div>

            <div className="divide-y divide-violet-100/70 dark:divide-violet-500/12">
              {QUICK_REVISION_PROMPTS.map((item) => (
                <button
                  key={item.title}
                  type="button"
                  onClick={() => onOpenAITutor(item.prompt, 'doubt')}
                  className="w-full px-5 py-3 flex items-center justify-between gap-3 text-left hover:bg-violet-50/55 dark:hover:bg-violet-950/30 transition cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        item.kind === 'Table'
                          ? 'bg-[#e6f1ff] dark:bg-blue-950/60 text-blue-600 dark:text-sky-400'
                          : 'bg-[#fff0e1] dark:bg-amber-950/60 text-orange-600 dark:text-amber-300'
                      }`}
                    >
                      {item.kind === 'Table' ? (
                        <Table2 className="w-4 h-4" />
                      ) : (
                        <Wand2 className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                        {item.title}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {item.kind} • Verified complete list
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-bold text-[#5b18e8] dark:text-violet-300 shrink-0">
                    Open →
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Saved Revision Sheets Vault */}
          <div className="glass-panel rounded-[26px] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-violet-100/80 dark:border-violet-500/15 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-[#e6f1ff] dark:bg-blue-950/60 text-blue-600 dark:text-sky-400 flex items-center justify-center">
                  <BookmarkCheck className="w-4 h-4" />
                </div>
                <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  Saved Revision Sheets
                </h4>
              </div>
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                {sheets.length} saved
              </span>
            </div>

            {sheets.length === 0 ? (
              <div className="p-5 text-center text-xs text-slate-500 dark:text-slate-400">
                Tap &ldquo;Save Sheet&rdquo; on any AI Tutor table or trick to pin it here for exam revision.
              </div>
            ) : (
              <div className="divide-y divide-slate-200/60 dark:divide-indigo-300/10 max-h-56 overflow-y-auto">
                {sheets.slice(0, 6).map((sheet) => (
                  <div
                    key={sheet.id}
                    className="px-5 py-3 flex items-center justify-between gap-2 text-xs hover:bg-blue-50/40 dark:hover:bg-indigo-950/25"
                  >
                    <button
                      type="button"
                      onClick={() => setPreviewSheet(sheet)}
                      className="flex-1 min-w-0 text-left cursor-pointer"
                    >
                      <p className="font-bold text-slate-900 dark:text-white truncate">
                        {sheet.title}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {sheet.subject} · {sheet.mode === 'trick' ? 'Memory Trick' : 'Revision Sheet'}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteSheet(sheet.id)}
                      className="p-1.5 text-slate-400 hover:text-rose-500 cursor-pointer shrink-0"
                      title="Delete saved sheet"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Clean Saved Sheet Reader Modal */}
      {previewSheet && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
          onClick={() => setPreviewSheet(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl w-full max-w-3xl max-h-[85dvh] flex flex-col shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h4 className="text-base font-extrabold text-slate-900 dark:text-white truncate">
                  {previewSheet.title}
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {previewSheet.subject} · Saved Revision Sheet
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewSheet(null)}
                className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                aria-label="Close preview"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 text-slate-800 dark:text-slate-200">
              <RichStudyRenderer text={previewSheet.content} className="text-sm" />
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
