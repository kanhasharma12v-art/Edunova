import React, { useMemo } from 'react';
import {
  Play,
  ChevronRight,
  Radio,
  Lightbulb,
  Plus,
  Calendar,
  CheckCircle2,
  Clock,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Doubt, MistakeItem, LiveClass } from '../types';
import heroAtom3d from '../assets/images/edunova_hero_3d_1797853635538.jpg';
import iconAiTutor from '../assets/images/icon_ai_tutor_1798131024417.jpg';
import iconDoubts from '../assets/images/icon_doubts_chat_1798131027090.jpg';
import iconTests from '../assets/images/icon_tests_quiz_1798131027283.jpg';
import iconNotes from '../assets/images/icon_notes_book_1798131027575.jpg';
import defaultAvatar3d from '../assets/images/student_avatar_3d_1798131028699.jpg';

interface StudentDashboardProps {
  onOpenAskDoubt: (mode?: 'type' | 'upload') => void;
  onOpenAITutor: (initialQuery?: string, initialTab?: 'doubt' | 'flashcards' | 'quiz' | 'mistakes') => void;
  onNavigateTab: (tab: 'home' | 'learn' | 'live' | 'doubts' | 'ai' | 'profile') => void;
  onOpenDoubt: (doubt: Doubt) => void;
  onOpenNotifications?: () => void;
  onOpenLiveClass?: (liveClass: LiveClass) => void;
  doubts: Doubt[];
  liveClasses?: LiveClass[];
  mistakes?: MistakeItem[];
  subjectFoldersCount?: number;
  materialsCount?: number;
  stats: {
    doubtsAsked: number;
    doubtsSolved: number;
    flashcardsReviewed: number;
    quizzesAttempted: number;
  };
}

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function formatScheduledTime(value?: string): string {
  if (!value) return 'Scheduled';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Scheduled';
  return date.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function timeAgoLabel(value?: string): string {
  if (!value) return 'Recently';
  const ms = Date.now() - new Date(value).getTime();
  if (Number.isNaN(ms) || ms < 0) return 'Just now';
  const mins = Math.floor(ms / 60000);
  if (mins < 60) return `${Math.max(1, mins)}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return days === 1 ? 'Yesterday' : `${days}d ago`;
}

export const StudentDashboard: React.FC<StudentDashboardProps> = ({
  onOpenAskDoubt,
  onOpenAITutor,
  onNavigateTab,
  onOpenDoubt,
  onOpenLiveClass,
  doubts,
  liveClasses = [],
  mistakes = [],
  subjectFoldersCount = 0,
  materialsCount = 0,
  stats,
}) => {
  const { userProfile } = useAuth();

  const studentDoubts = useMemo(
    () =>
      doubts.filter(
        (d) =>
          !d.studentDeleted &&
          (d.studentId === userProfile?.id ||
            d.studentId === 'student-user' ||
            d.studentId === 'student-demo-101')
      ),
    [doubts, userProfile?.id]
  );

  const recentDoubt = studentDoubts[0];
  const displayName = userProfile?.displayName?.trim() || 'Student';
  const firstName = displayName.split(/\s+/)[0];

  const isClassStreaming = (cls: LiveClass) =>
    cls.status === 'LIVE' || (cls.status as string) === 'live' || Boolean((cls as any).isLive);

  const isClassScheduled = (cls: LiveClass) =>
    cls.status === 'SCHEDULED' || (cls.status as string) === 'scheduled';

  const activeLiveClass = useMemo(() => liveClasses.find(isClassStreaming) || null, [liveClasses]);
  const upcomingLiveClasses = useMemo(() => liveClasses.filter(isClassScheduled), [liveClasses]);
  const scheduleList = useMemo(
    () => [...liveClasses.filter(isClassStreaming), ...upcomingLiveClasses].slice(0, 3),
    [liveClasses, upcomingLiveClasses]
  );

  const unresolvedMistakes = useMemo(() => mistakes.filter((m) => !m.resolved), [mistakes]);

  // Real computed metrics (zero fake numbers)
  const resolutionPercent =
    stats.doubtsAsked > 0 ? Math.min(100, Math.round((stats.doubtsSolved / stats.doubtsAsked) * 100)) : 0;

  const avatarSrc = userProfile?.photoURL || defaultAvatar3d;
  const heroProgress = activeLiveClass ? 100 : resolutionPercent;

  return (
    <div className="space-y-5 sm:space-y-6 pb-24 animate-slide-up">
      {/* 1. CLEAN STUDY HEADER */}
      <header className="flex items-center justify-between gap-3 pt-1">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => onNavigateTab('profile')}
            className="w-11 h-11 sm:w-12 sm:h-12 rounded-full p-[2px] bg-gradient-to-tr from-cyan-400 via-blue-500 to-violet-600 shrink-0 cursor-pointer transition-shadow hover:shadow-[0_0_0_4px_rgba(59,130,246,0.18)]"
            title="View Profile"
          >
            <div className="w-full h-full rounded-full overflow-hidden bg-white dark:bg-slate-900">
              <img
                src={avatarSrc}
                alt={firstName}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover object-top"
              />
            </div>
          </button>

          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight truncate leading-tight">
              Hello, <span className="edunova-gradient-text">{firstName}</span>
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 font-medium truncate">
              {getTimeGreeting()}
              {userProfile?.grade ? ` · ${userProfile.grade}` : ''}
              {userProfile?.stream ? ` ${userProfile.stream}` : ''}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onOpenAskDoubt('type')}
          className="h-10 px-4 rounded-xl btn-edunova text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4 stroke-[2.25]" />
          <span>Ask Doubt</span>
        </button>
      </header>

      {/* 2. FOCUSED GRADIENT HERO CARD */}
      <section className="relative overflow-hidden rounded-3xl hero-edunova text-white p-5 sm:p-7">
        {/* Crisp decorative diagonal light sheen */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-16 w-72 h-72 rounded-full bg-cyan-300/20"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-28 -left-16 w-64 h-64 rounded-full bg-fuchsia-400/20"
        />
        <div className="relative z-10 grid md:grid-cols-12 items-center gap-5">
          <div className="md:col-span-8 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-white/90">
              {activeLiveClass ? (
                <span className="inline-flex items-center gap-1.5">
                  <span className="relative flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-300 opacity-90" />
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-500" />
                  </span>
                  Live Now
                </span>
              ) : (
                <span>
                  {upcomingLiveClasses[0]
                    ? 'Next Live Class'
                    : recentDoubt
                    ? 'Continue Learning'
                    : 'Ready To Learn'}
                </span>
              )}
              {activeLiveClass?.subjectName && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{activeLiveClass.subjectName}</span>
                </>
              )}
            </div>

            <h2 className="text-xl sm:text-3xl font-bold text-white leading-snug line-clamp-2">
              {activeLiveClass
                ? activeLiveClass.title
                : upcomingLiveClasses[0]
                ? upcomingLiveClasses[0].title
                : recentDoubt
                ? recentDoubt.subjectName
                : 'Focus on Your Next Chapter'}
            </h2>

            <p className="text-xs sm:text-sm text-white/90 line-clamp-2 max-w-lg leading-relaxed">
              {activeLiveClass
                ? `Faculty: ${activeLiveClass.teacherName} · Tap to join the interactive classroom`
                : upcomingLiveClasses[0]
                ? `Faculty: ${upcomingLiveClasses[0].teacherName} · ${formatScheduledTime(upcomingLiveClasses[0].scheduledStartAt)}`
                : recentDoubt
                ? recentDoubt.chapterTitle || recentDoubt.questionText
                : 'Ask doubts, practice active-recall flashcards and quizzes, or review clear step-by-step explanations.'}
            </p>

            {/* Luminous Progress Track */}
            <div className="flex items-center gap-3 pt-1 max-w-xs">
              <div className="flex-1 h-2 bg-white/28 rounded-full overflow-hidden backdrop-blur-xs">
                <div
                  className="h-full bg-white rounded-full shadow-[0_0_12px_rgba(255,255,255,0.75)] transition-all duration-700"
                  style={{ width: `${Math.max(8, heroProgress)}%` }}
                />
              </div>
              <span className="text-xs font-extrabold text-white tabular-nums">
                {activeLiveClass ? 'LIVE' : `${heroProgress}%`}
              </span>
            </div>

            {/* Glossy Action Buttons */}
            <div className="flex flex-wrap items-center gap-2.5 pt-2">
              {activeLiveClass ? (
                <button
                  type="button"
                  onClick={() =>
                    onOpenLiveClass ? onOpenLiveClass(activeLiveClass) : onNavigateTab('live')
                  }
                  className="h-10 px-5 rounded-full bg-white text-blue-700 hover:bg-sky-50 font-bold text-xs shadow-[0_10px_24px_-6px_rgba(15,23,42,0.28)] flex items-center gap-2 transition-all cursor-pointer active:scale-95"
                >
                  <Radio className="w-4 h-4 text-rose-500" />
                  <span>Join Live Class</span>
                </button>
              ) : upcomingLiveClasses[0] ? (
                <button
                  type="button"
                  onClick={() =>
                    onOpenLiveClass ? onOpenLiveClass(upcomingLiveClasses[0]) : onNavigateTab('live')
                  }
                  className="h-10 px-5 rounded-full bg-white/22 hover:bg-white/32 backdrop-blur-md text-white font-bold text-xs border border-white/35 shadow-md flex items-center gap-2 transition-all cursor-pointer active:scale-95"
                >
                  <Play className="w-3.5 h-3.5 fill-white" />
                  <span>Open Session</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => (recentDoubt ? onOpenDoubt(recentDoubt) : onNavigateTab('ai'))}
                  className="h-10 px-5 rounded-full bg-gradient-to-r from-[#5a6fff] to-[#7f5bff] hover:brightness-110 text-white font-bold text-xs border border-white/35 shadow-[0_10px_24px_-6px_rgba(56,42,168,0.55)] flex items-center gap-2 transition-all cursor-pointer active:scale-95"
                >
                  <Play className="w-3.5 h-3.5 fill-white" />
                  <span>{recentDoubt ? 'Resume Doubt' : 'Resume Learning'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => onNavigateTab('learn')}
                className="h-10 px-4 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md text-white font-semibold text-xs border border-white/28 transition-all cursor-pointer active:scale-95"
              >
                Browse Notes
              </button>
            </div>
          </div>

          {/* Razor-Sharp 3D Atom + Notebook Visual (zero rotation/blur distortion) */}
          <div className="hidden sm:flex md:col-span-4 justify-end">
            <div className="relative w-44 md:w-52 lg:w-60 aspect-[4/3] rounded-2xl overflow-hidden shadow-[0_18px_36px_-12px_rgba(15,23,42,0.45)] ring-1 ring-white/35 transition-transform duration-200 hover:-translate-y-1">
              <img
                src={heroAtom3d}
                alt="Study notebook and atom orbit"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        </div>
      </section>

      {/* 3. LIVE CLASS OR MISCONCEPTION ALERT STRIP */}
      {unresolvedMistakes.length > 0 && (
        <section
          onClick={() => onOpenAITutor(undefined, 'mistakes')}
          className="glass-panel card-3d-hover rounded-2xl p-4 flex items-center justify-between gap-4 cursor-pointer border-amber-300/60 dark:border-amber-700/50"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 text-white flex items-center justify-center shrink-0 shadow-[0_8px_18px_-6px_rgba(245,158,11,0.55)]">
              <Lightbulb className="w-5 h-5" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400 tabular-nums">
                {unresolvedMistakes.length} Misconception{unresolvedMistakes.length > 1 ? 's' : ''} Detected
              </p>
              <h4 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                {unresolvedMistakes[0].question}
              </h4>
            </div>
          </div>
          <span className="h-9 px-3.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 text-white text-xs font-bold inline-flex items-center gap-1 shrink-0 shadow-sm">
            Review
            <ChevronRight className="w-3.5 h-3.5" />
          </span>
        </section>
      )}

      {/* 4. QUICK ACTIONS — Crisp 1024px 3D Glassmorphic Tiles (Zero pixelation or zoom crop) */}
      <section className="space-y-3.5">
        <div className="flex items-center justify-between px-0.5">
          <h3 className="text-lg font-extrabold text-slate-900 dark:text-white tracking-tight">
            Quick Actions
          </h3>
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Instant study tools
          </span>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-3.5">
          {[
            {
              title: 'AI Tutor',
              subtitle: 'Smart companion',
              img: iconAiTutor,
              ring: 'ring-violet-200/80 dark:ring-violet-500/30',
              tint: 'hover:bg-gradient-to-br hover:from-white hover:to-violet-50/80 dark:hover:from-slate-900 dark:hover:to-violet-950/40',
              glow: 'group-hover:text-violet-600 dark:group-hover:text-violet-300',
              onClick: () => onNavigateTab('ai'),
            },
            {
              title: 'Doubts',
              subtitle: 'Ask faculty live',
              img: iconDoubts,
              ring: 'ring-sky-200/80 dark:ring-sky-500/30',
              tint: 'hover:bg-gradient-to-br hover:from-white hover:to-sky-50/80 dark:hover:from-slate-900 dark:hover:to-sky-950/40',
              glow: 'group-hover:text-blue-600 dark:group-hover:text-sky-300',
              onClick: () => onNavigateTab('doubts'),
            },
            {
              title: 'Tests',
              subtitle: 'Practice quizzes',
              img: iconTests,
              ring: 'ring-indigo-200/80 dark:ring-indigo-500/30',
              tint: 'hover:bg-gradient-to-br hover:from-white hover:to-indigo-50/80 dark:hover:from-slate-900 dark:hover:to-indigo-950/40',
              glow: 'group-hover:text-indigo-600 dark:group-hover:text-indigo-300',
              onClick: () => onOpenAITutor(undefined, 'quiz'),
            },
            {
              title: 'Notes',
              subtitle: 'Study library',
              img: iconNotes,
              ring: 'ring-amber-200/80 dark:ring-amber-500/30',
              tint: 'hover:bg-gradient-to-br hover:from-white hover:to-amber-50/70 dark:hover:from-slate-900 dark:hover:to-amber-950/30',
              glow: 'group-hover:text-amber-600 dark:group-hover:text-amber-300',
              onClick: () => onNavigateTab('learn'),
            },
          ].map((item) => (
            <button
              key={item.title}
              type="button"
              onClick={item.onClick}
              className={`group glass-panel card-3d-hover rounded-2xl p-3 sm:p-4 flex items-center gap-3 text-left cursor-pointer ${item.tint}`}
            >
              <div className={`w-12 h-12 sm:w-14 sm:h-14 rounded-2xl overflow-hidden shrink-0 ring-1 shadow-sm ${item.ring}`}>
                <img
                  src={item.img}
                  alt={item.title}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="min-w-0 flex-1">
                <h4 className={`font-extrabold text-sm sm:text-base text-slate-900 dark:text-white transition-colors truncate ${item.glow}`}>
                  {item.title}
                </h4>
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                  {item.subtitle}
                </p>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-300 dark:text-slate-600 group-hover:text-blue-500 dark:group-hover:text-sky-400 group-hover:translate-x-0.5 transition-transform shrink-0 hidden sm:block" />
            </button>
          ))}
        </div>

        {/* Connected Study Snapshot — 1 unified glass bar linking every study area */}
        <div className="glass-panel rounded-2xl grid grid-cols-2 sm:grid-cols-4 divide-x divide-y sm:divide-y-0 divide-slate-200/60 dark:divide-indigo-300/12 overflow-hidden tabular-nums">
          <button
            type="button"
            onClick={() => onNavigateTab('live')}
            className="p-3.5 sm:p-4 text-left hover:bg-white/60 dark:hover:bg-slate-800/40 transition-colors cursor-pointer group"
          >
            <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Live &amp; Upcoming
            </span>
            <span className="mt-0.5 flex items-baseline justify-between gap-2">
              <span className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
                {activeLiveClass ? 1 + upcomingLiveClasses.length : upcomingLiveClasses.length}
              </span>
              <span className="text-[11px] font-semibold text-blue-600 dark:text-sky-400 group-hover:translate-x-0.5 transition-transform">
                Open →
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('doubts')}
            className="p-3.5 sm:p-4 text-left hover:bg-white/60 dark:hover:bg-slate-800/40 transition-colors cursor-pointer group"
          >
            <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Doubts Solved
            </span>
            <span className="mt-0.5 flex items-baseline justify-between gap-2">
              <span className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
                {stats.doubtsSolved}/{stats.doubtsAsked}
              </span>
              <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                {resolutionPercent}%
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('learn')}
            className="p-3.5 sm:p-4 text-left hover:bg-white/60 dark:hover:bg-slate-800/40 transition-colors cursor-pointer group"
          >
            <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Library Items
            </span>
            <span className="mt-0.5 flex items-baseline justify-between gap-2">
              <span className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
                {materialsCount}
              </span>
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {subjectFoldersCount} subj
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => onOpenAITutor(undefined, 'quiz')}
            className="p-3.5 sm:p-4 text-left hover:bg-white/60 dark:hover:bg-slate-800/40 transition-colors cursor-pointer group"
          >
            <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Quizzes &amp; Cards
            </span>
            <span className="mt-0.5 flex items-baseline justify-between gap-2">
              <span className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
                {stats.quizzesAttempted}
              </span>
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {stats.flashcardsReviewed} cards
              </span>
            </span>
          </button>
        </div>
      </section>

      {/* 5. MAIN 2-COLUMN WORKSPACE: Recent Doubts + Live Schedule */}
      <div className="grid lg:grid-cols-12 gap-5 items-start">
        {/* LEFT: Recent Doubts */}
        <div className="lg:col-span-7 space-y-5">
          {/* Recent Doubts List */}
          <section className="glass-panel rounded-[26px] overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200/60 dark:border-indigo-300/10 flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">Recent Doubts</h3>
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                  {studentDoubts.length} question{studentDoubts.length === 1 ? '' : 's'} asked
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('doubts')}
                className="text-xs font-bold text-blue-600 dark:text-sky-400 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
              >
                <span>Open Doubts</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {studentDoubts.length === 0 ? (
              <div className="p-8 text-center space-y-2.5">
                <p className="text-sm font-bold text-slate-900 dark:text-white">No doubts yet</p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
                  Upload a photo or type any question to get step-by-step help from your faculty.
                </p>
                <button
                  type="button"
                  onClick={() => onOpenAskDoubt('type')}
                  className="mt-1 h-9 px-4 rounded-xl btn-edunova text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Ask First Doubt</span>
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-200/60 dark:divide-indigo-300/10">
                {studentDoubts.slice(0, 4).map((doubt) => {
                  const solved = doubt.status === 'solved';
                  return (
                    <button
                      key={doubt.id}
                      type="button"
                      onClick={() => onOpenDoubt(doubt)}
                      className="w-full px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-blue-50/50 dark:hover:bg-indigo-950/30 transition text-left cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {doubt.questionText || doubt.topicTitle || doubt.chapterTitle}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                          {doubt.subjectName}
                          {doubt.chapterTitle ? ` · ${doubt.chapterTitle}` : ''} · {timeAgoLabel(doubt.createdAt)}
                        </p>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 text-xs font-semibold shrink-0 whitespace-nowrap ${
                          solved
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {solved ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Clock className="w-3.5 h-3.5" />}
                        {solved ? 'Solved' : 'Pending'}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* RIGHT: Live Schedule */}
        <div className="lg:col-span-5 space-y-5">
          {/* Live Schedule Card */}
          <section className="glass-panel rounded-[26px] overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200/60 dark:border-indigo-300/10 flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">Live Schedule</h3>
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Upcoming broadcasts &amp; classes
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('live')}
                className="text-xs font-bold text-blue-600 dark:text-sky-400 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
              >
                <span>All</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {scheduleList.length === 0 ? (
              <div className="p-6 text-center space-y-1.5">
                <Calendar className="w-5 h-5 text-blue-400 mx-auto" />
                <p className="text-sm font-bold text-slate-900 dark:text-white">No live classes right now</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Check recordings or join when your faculty goes live.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-200/60 dark:divide-indigo-300/10">
                {scheduleList.map((cls) => {
                  const streaming = isClassStreaming(cls);
                  return (
                    <button
                      key={cls.id}
                      type="button"
                      onClick={() => (onOpenLiveClass ? onOpenLiveClass(cls) : onNavigateTab('live'))}
                      className="w-full px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-blue-50/50 dark:hover:bg-indigo-950/30 transition text-left cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-900 dark:text-white truncate">{cls.title}</p>
                        <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {cls.subjectName || (cls as any).subject} · {cls.teacherName}
                        </p>
                      </div>
                      <span
                        className={`text-xs font-semibold shrink-0 whitespace-nowrap tabular-nums ${
                          streaming
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-blue-600 dark:text-sky-400'
                        }`}
                      >
                        {streaming ? 'Live Now' : formatScheduledTime(cls.scheduledStartAt)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
