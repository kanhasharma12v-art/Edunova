import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  ArrowRight,
  ChevronRight,
  Radio,
  Lightbulb,
  FileText,
  ClipboardCheck,
  MessageSquareText,
  Sparkles,
  Calendar,
  BarChart3,
  Trophy,
  BookOpen,
  CheckCircle2,
  Clock,
  Plus,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Doubt, MistakeItem, LiveClass } from '../types';
import { EduNovaBuddiesWidget } from './EduNovaBuddiesWidget';
import heroAtom3d from '../assets/images/edunova_hero_3d_1797853635538.jpg';
import focusBanner from '../assets/images/student_focus_banner_1797853143489.jpg';
import {
  getStudyFocusStats,
  getStudyGoals,
  STUDY_STORAGE_UPDATED_EVENT,
  type StudyFocusStats,
  type StudyGoalItem,
} from '../lib/studentStudyStore';

interface StudentDashboardProps {
  onOpenAskDoubt: (mode?: 'type' | 'upload') => void;
  onOpenAITutor: (initialQuery?: string, initialTab?: 'doubt' | 'flashcards' | 'quiz' | 'mistakes') => void;
  onNavigateTab: (tab: 'home' | 'learn' | 'live' | 'doubts' | 'ai' | 'profile' | 'community') => void;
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

function formatScheduledTime(value?: string): string {
  if (!value) return 'Upcoming Session';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Upcoming Session';
  const today = new Date();
  const isToday =
    date.getDate() === today.getDate() &&
    date.getMonth() === today.getMonth() &&
    date.getFullYear() === today.getFullYear();
  const timeStr = date.toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
  });
  if (isToday) return `Today • ${timeStr}`;
  return `${date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} • ${timeStr}`;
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
  const { userProfile, currentUser } = useAuth();
  const activeStudentId = currentUser?.uid || userProfile?.id || '';

  const [focusStats, setFocusStats] = useState<StudyFocusStats>(() =>
    getStudyFocusStats(activeStudentId || 'student-user')
  );
  const [studyGoals, setStudyGoals] = useState<StudyGoalItem[]>(() =>
    getStudyGoals(activeStudentId || 'student-user')
  );
  const [heroSlide, setHeroSlide] = useState(0);

  useEffect(() => {
    const uid = activeStudentId || 'student-user';
    const refresh = () => {
      setFocusStats(getStudyFocusStats(uid));
      setStudyGoals(getStudyGoals(uid));
    };
    refresh();
    window.addEventListener(STUDY_STORAGE_UPDATED_EVENT, refresh);
    return () => window.removeEventListener(STUDY_STORAGE_UPDATED_EVENT, refresh);
  }, [activeStudentId]);

  const studentDoubts = useMemo(
    () =>
      doubts.filter((d) => {
        if (d.studentDeleted) return false;
        if (!activeStudentId) {
          return d.studentId === 'student-user' || d.studentId === 'student-demo-101';
        }
        return d.studentId === activeStudentId;
      }),
    [doubts, activeStudentId]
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
  const featuredClass = activeLiveClass || upcomingLiveClasses[0] || null;
  const unresolvedMistakes = useMemo(() => mistakes.filter((m) => !m.resolved), [mistakes]);

  // Real computed metrics (zero fake numbers!)
  const resolutionPercent =
    stats.doubtsAsked > 0 ? Math.min(100, Math.round((stats.doubtsSolved / stats.doubtsAsked) * 100)) : 0;
  const completedGoalsCount = studyGoals.filter((g) => g.completed).length;
  const goalsPercent =
    studyGoals.length > 0 ? Math.round((completedGoalsCount / studyGoals.length) * 100) : 0;

  const overallCompletion = useMemo(() => {
    const signals: number[] = [];
    if (stats.doubtsAsked > 0) signals.push(resolutionPercent);
    if (studyGoals.length > 0) signals.push(goalsPercent);
    if (stats.quizzesAttempted > 0 || stats.flashcardsReviewed > 0) {
      signals.push(Math.min(100, stats.quizzesAttempted * 20 + stats.flashcardsReviewed * 5));
    }
    if (signals.length === 0) return 0;
    return Math.round(signals.reduce((acc, v) => acc + v, 0) / signals.length);
  }, [stats.doubtsAsked, stats.quizzesAttempted, stats.flashcardsReviewed, resolutionPercent, studyGoals.length, goalsPercent]);

  // Luminous pulse & bounce celebration when daily streak or learning progress increases
  const [streakPulseKey, setStreakPulseKey] = useState(0);
  const [isStreakPulsing, setIsStreakPulsing] = useState(false);
  const prevProgressRef = useRef<{
    streakDays: number;
    overallCompletion: number;
    doubtsSolved: number;
    quizzesAttempted: number;
    flashcardsReviewed: number;
  } | null>(null);
  const pulseTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const current = {
      streakDays: focusStats.streakDays,
      overallCompletion,
      doubtsSolved: stats.doubtsSolved,
      quizzesAttempted: stats.quizzesAttempted,
      flashcardsReviewed: stats.flashcardsReviewed,
    };
    const prev = prevProgressRef.current;
    prevProgressRef.current = current;
    if (!prev) return;

    const increased =
      current.streakDays > prev.streakDays ||
      current.overallCompletion > prev.overallCompletion ||
      current.doubtsSolved > prev.doubtsSolved ||
      current.quizzesAttempted > prev.quizzesAttempted ||
      current.flashcardsReviewed > prev.flashcardsReviewed;

    if (increased) {
      setStreakPulseKey((k) => k + 1);
      setIsStreakPulsing(true);
      if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current);
      pulseTimerRef.current = window.setTimeout(() => {
        setIsStreakPulsing(false);
      }, 1250);
    }
  }, [
    focusStats.streakDays,
    overallCompletion,
    stats.doubtsSolved,
    stats.quizzesAttempted,
    stats.flashcardsReviewed,
  ]);

  useEffect(() => {
    return () => {
      if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current);
    };
  }, []);

  // Interactive Hero Slides grounded in real student data
  const heroSlides = useMemo(
    () => [
      {
        greeting: `Hello, ${firstName}!`,
        titleStart: 'Let’s learn something',
        highlight: 'amazing',
        titleEnd: 'today!',
        subtitle: userProfile?.grade
          ? `Your ${userProfile.grade}${userProfile.stream ? ` ${userProfile.stream}` : ''} learning journey starts here...`
          : 'Live classes, revision tables & instant doubt solving in one place.',
        ctaLabel: recentDoubt ? 'Continue Learning' : 'Start Learning',
        onCta: () => (recentDoubt ? onOpenDoubt(recentDoubt) : onNavigateTab('learn')),
        image: heroAtom3d,
        alt: 'EduNova learning studio illustration',
      },
      featuredClass
        ? {
            greeting: isClassStreaming(featuredClass) ? 'Live Now' : 'Next Live Class',
            titleStart: 'Join',
            highlight: featuredClass.subjectName || 'Live',
            titleEnd: 'session now',
            subtitle: `${featuredClass.title} • ${featuredClass.teacherName}`,
            ctaLabel: isClassStreaming(featuredClass) ? 'Join Live Class' : 'View Details',
            onCta: () => (onOpenLiveClass ? onOpenLiveClass(featuredClass) : onNavigateTab('live')),
            image: focusBanner,
            alt: featuredClass.title,
          }
        : {
            greeting: 'AI Study Studio',
            titleStart: 'Master topics with',
            highlight: 'tables',
            titleEnd: '& tricks',
            subtitle: 'Complete comparison tables, IUPAC special suffixes & Hinglish memory tricks.',
            ctaLabel: 'Open AI Tutor',
            onCta: () => onOpenAITutor('', 'doubt'),
            image: focusBanner,
            alt: 'AI Study Studio',
          },
      {
        greeting: 'Practice & Revise',
        titleStart: 'Track your real',
        highlight: 'progress',
        titleEnd: 'daily',
        subtitle: `${stats.doubtsSolved} doubts solved • ${stats.quizzesAttempted} quizzes • ${stats.flashcardsReviewed} cards reviewed`,
        ctaLabel: unresolvedMistakes.length > 0 ? 'Review Mistakes' : 'Open Quizzes',
        onCta: () => onOpenAITutor(undefined, unresolvedMistakes.length > 0 ? 'mistakes' : 'quiz'),
        image: heroAtom3d,
        alt: 'Study progress and quizzes',
      },
    ],
    [
      firstName,
      userProfile?.grade,
      userProfile?.stream,
      recentDoubt,
      featuredClass,
      stats.doubtsSolved,
      stats.quizzesAttempted,
      stats.flashcardsReviewed,
      unresolvedMistakes.length,
      onOpenDoubt,
      onNavigateTab,
      onOpenLiveClass,
      onOpenAITutor,
    ]
  );

  // Smooth swipe/drag state for hero carousel
  const [dragOffsetPx, setDragOffsetPx] = useState(0);
  const [isDraggingHero, setIsDraggingHero] = useState(false);
  const heroDragRef = useRef<{ pointerId: number; startX: number; moved: boolean } | null>(null);
  const suppressHeroClickRef = useRef(false);

  // Subtle auto-rotate for hero carousel (pauses while dragging & respects prefers-reduced-motion)
  useEffect(() => {
    if (isDraggingHero) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;
    const id = window.setInterval(() => {
      setHeroSlide((prev) => (prev + 1) % heroSlides.length);
    }, 6500);
    return () => window.clearInterval(id);
  }, [heroSlides.length, isDraggingHero]);

  const handleHeroPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Only track primary mouse button or touch/pen
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    heroDragRef.current = { pointerId: e.pointerId, startX: e.clientX, moved: false };
    suppressHeroClickRef.current = false;
    setIsDraggingHero(true);
    setDragOffsetPx(0);
  };

  const handleHeroPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = heroDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const delta = e.clientX - drag.startX;
    if (Math.abs(delta) > 8) {
      drag.moved = true;
      suppressHeroClickRef.current = true;
    }
    // Soft rubber-band resistance at the first and last slides
    const atStartEdge = heroSlide === 0 && delta > 0;
    const atEndEdge = heroSlide === heroSlides.length - 1 && delta < 0;
    setDragOffsetPx(atStartEdge || atEndEdge ? delta * 0.32 : delta);
  };

  const finishHeroDrag = (e?: React.PointerEvent<HTMLDivElement>) => {
    const drag = heroDragRef.current;
    if (!drag) return;
    if (e && drag.pointerId !== e.pointerId) return;
    const delta = dragOffsetPx;
    const threshold = 48;
    if (delta < -threshold && heroSlide < heroSlides.length - 1) {
      setHeroSlide((prev) => prev + 1);
    } else if (delta > threshold && heroSlide > 0) {
      setHeroSlide((prev) => prev - 1);
    }
    heroDragRef.current = null;
    setIsDraggingHero(false);
    setDragOffsetPx(0);
    if (drag.moved) {
      window.setTimeout(() => {
        suppressHeroClickRef.current = false;
      }, 120);
    }
  };

  const quickActions = [
    {
      label: 'Live Classes',
      shortLabel: 'Live\nClasses',
      icon: Play,
      tileBg: 'bg-[#efeaff] dark:bg-violet-950/70',
      iconColor: 'text-[#6d1cf5] dark:text-violet-300',
      fillIcon: true,
      onClick: () => onNavigateTab('live'),
    },
    {
      label: 'Notes & PDFs',
      shortLabel: 'Notes &\nPDFs',
      icon: FileText,
      tileBg: 'bg-[#e6f1ff] dark:bg-blue-950/70',
      iconColor: 'text-[#2563eb] dark:text-sky-300',
      fillIcon: false,
      onClick: () => onNavigateTab('learn'),
    },
    {
      label: 'Quizzes & Tests',
      shortLabel: 'Quizzes &\nTests',
      icon: ClipboardCheck,
      tileBg: 'bg-[#e5f8ee] dark:bg-emerald-950/70',
      iconColor: 'text-[#059669] dark:text-emerald-300',
      fillIcon: false,
      onClick: () => onOpenAITutor(undefined, 'quiz'),
    },
    {
      label: 'Doubts',
      shortLabel: 'Doubts',
      icon: MessageSquareText,
      tileBg: 'bg-[#fff0e1] dark:bg-amber-950/60',
      iconColor: 'text-[#ea580c] dark:text-amber-300',
      fillIcon: false,
      onClick: () => onNavigateTab('doubts'),
    },
    {
      label: 'AI Learning',
      shortLabel: 'AI\nLearning',
      icon: Sparkles,
      tileBg: 'bg-[#f1e9ff] dark:bg-fuchsia-950/60',
      iconColor: 'text-[#7c3aed] dark:text-fuchsia-300',
      fillIcon: true,
      onClick: () => onNavigateTab('ai'),
    },
  ];

  // Right-hand achievement summary strictly derived from real data
  const highlightStat =
    focusStats.streakDays > 0
      ? { top: `${focusStats.streakDays}d`, accent: 'Streak', sub: 'Daily focus streak' }
      : stats.doubtsSolved > 0
      ? { top: `${stats.doubtsSolved}`, accent: 'Solved', sub: 'Doubts resolved' }
      : { top: `${materialsCount}`, accent: 'Notes', sub: `${subjectFoldersCount} subjects open` };

  return (
    <div className="space-y-4 sm:space-y-6 pb-28 animate-slide-up">
      {/* 1. ELECTRIC ROYAL PURPLE-INDIGO SWIPEABLE HERO CAROUSEL */}
      <section className="space-y-2.5">
        <div
          onPointerDown={handleHeroPointerDown}
          onPointerMove={handleHeroPointerMove}
          onPointerUp={finishHeroDrag}
          onPointerCancel={finishHeroDrag}
          onPointerLeave={finishHeroDrag}
          onClickCapture={(e) => {
            if (suppressHeroClickRef.current) {
              e.preventDefault();
              e.stopPropagation();
            }
          }}
          className="relative overflow-hidden rounded-[28px] hero-edunova text-white min-h-[212px] sm:min-h-[236px] select-none touch-pan-y cursor-grab active:cursor-grabbing"
        >
          {/* Decorative soft aurora glow blobs */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-20 right-16 w-64 h-64 rounded-full bg-sky-400/25 blur-2xl"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-24 -left-12 w-60 h-60 rounded-full bg-fuchsia-400/25 blur-2xl"
          />

          {/* Decorative 4-point sparkles */}
          <Sparkles
            aria-hidden="true"
            className="animate-sparkle-twinkle pointer-events-none hidden sm:block absolute top-6 right-[38%] w-5 h-5 text-[#ffd426]/80"
          />

          {/* Smooth GPU-accelerated sliding track */}
          <div
            className={`relative z-10 flex will-change-transform ${
              isDraggingHero ? '' : 'transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]'
            }`}
            style={{
              transform: `translate3d(calc(-${heroSlide * 100}% + ${dragOffsetPx}px), 0, 0)`,
            }}
          >
            {heroSlides.map((slide, idx) => (
              <div
                key={idx}
                className="w-full shrink-0 p-5 sm:p-7 lg:p-8 min-h-[222px] sm:min-h-[246px] flex items-center"
              >
                <div className="w-full grid grid-cols-12 items-center gap-4 sm:gap-6">
                  <div className="col-span-12 sm:col-span-7 lg:col-span-7 pr-[124px] sm:pr-0 space-y-2.5 sm:space-y-3">
                    <p className="text-sm sm:text-base font-bold text-white/95 tracking-tight">
                      {slide.greeting}
                    </p>

                    <h1 className="text-[24px] sm:text-4xl lg:text-[42px] font-extrabold leading-[1.12] tracking-tight text-white">
                      {slide.titleStart}{' '}
                      <span className="text-[#ffd426]">{slide.highlight}</span>{' '}
                      {slide.titleEnd}
                    </h1>

                    <p className="text-xs sm:text-sm font-medium text-indigo-100/92 line-clamp-2 max-w-md leading-relaxed">
                      {slide.subtitle}
                    </p>

                    <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 pt-1.5">
                      <button
                        type="button"
                        onClick={slide.onCta}
                        className="h-10 sm:h-11 px-4 sm:px-6 rounded-full bg-white text-[#28139e] hover:bg-violet-50 font-extrabold text-xs sm:text-sm shadow-[0_12px_28px_-8px_rgba(12,7,51,0.48)] inline-flex items-center gap-2 cursor-pointer transition active:scale-95"
                      >
                        <Play className="w-3.5 h-3.5 sm:w-4 sm:h-4 fill-[#5b18e8] text-[#5b18e8]" />
                        <span>{slide.ctaLabel}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onOpenAskDoubt('type')}
                        className="h-10 sm:h-11 px-3.5 sm:px-4 rounded-full bg-white/14 hover:bg-white/24 border border-white/28 backdrop-blur-xs text-white font-bold text-xs sm:text-sm inline-flex items-center gap-1.5 cursor-pointer transition active:scale-95"
                      >
                        <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                        <span>Ask Doubt</span>
                      </button>
                    </div>
                  </div>

                  {/* Space reserved for the live sitting EduNova buddies */}
                  <div className="hidden sm:block sm:col-span-5 lg:col-span-5" aria-hidden="true" />
                </div>
              </div>
            ))}
          </div>

          {/* LIVE REAL-TIME EDUNOVA BUDDIES — Seated permanently on the Home hero, flipping pages! */}
          <div className="hidden sm:flex items-end justify-end absolute right-4 lg:right-8 bottom-0 z-20 pointer-events-auto">
            <EduNovaBuddiesWidget onTapStudy={() => onOpenAITutor(undefined, 'doubt')} />
          </div>
          <div className="sm:hidden absolute right-0.5 bottom-0 z-20 pointer-events-auto">
            <EduNovaBuddiesWidget compact onTapStudy={() => onOpenAITutor(undefined, 'doubt')} />
          </div>
        </div>

        {/* Carousel Indicator Dots matching reference */}
        <div className="flex items-center justify-center gap-1.5" role="tablist" aria-label="Featured slides">
          {heroSlides.map((_, idx) => (
            <button
              key={idx}
              type="button"
              role="tab"
              aria-selected={heroSlide === idx}
              aria-label={`Slide ${idx + 1}`}
              onClick={() => setHeroSlide(idx)}
              className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
                heroSlide === idx
                  ? 'w-6 bg-[#5b18e8] dark:bg-[#a78bfa]'
                  : 'w-1.5 bg-violet-200 dark:bg-violet-800 hover:bg-violet-400'
              }`}
            />
          ))}
        </div>
      </section>

      {/* 2. FIVE PASTEL QUICK ACTION TILES IN ONE UNIFIED WHITE CARD ROW */}
      <section className="glass-panel rounded-[26px] p-2.5 sm:p-3.5">
        <div className="grid grid-cols-5 gap-1.5 sm:gap-3">
          {quickActions.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.label}
                type="button"
                onClick={item.onClick}
                className={`group rounded-2xl py-3 px-1 sm:py-4 sm:px-2 flex flex-col items-center justify-center gap-1.5 sm:gap-2 text-center cursor-pointer transition-transform duration-150 hover:-translate-y-0.5 active:scale-95 min-h-[78px] sm:min-h-[96px] ${item.tileBg}`}
              >
                <Icon
                  className={`w-6 h-6 sm:w-7 sm:h-7 ${item.iconColor} transition-transform group-hover:scale-110 ${
                    item.fillIcon ? 'fill-current' : 'stroke-[2.2]'
                  }`}
                />
                <span className="text-[10.5px] sm:text-xs font-extrabold text-slate-900 dark:text-white leading-[1.18] whitespace-pre-line">
                  {item.shortLabel}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 3. MISCONCEPTION ALERT (only shown when real unresolved mistakes exist) */}
      {unresolvedMistakes.length > 0 && (
        <section
          onClick={() => onOpenAITutor(undefined, 'mistakes')}
          className="glass-panel card-3d-hover rounded-3xl p-4 flex items-center justify-between gap-4 cursor-pointer border-amber-300/70 dark:border-amber-700/50"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-[#fff0e1] dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <Lightbulb className="w-5 h-5" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400 tabular-nums">
                {unresolvedMistakes.length} Misconception{unresolvedMistakes.length > 1 ? 's' : ''} To Clear
              </p>
              <h4 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                {unresolvedMistakes[0].question}
              </h4>
            </div>
          </div>
          <span className="h-9 px-3.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold inline-flex items-center gap-1 shrink-0 shadow-xs">
            Review
            <ChevronRight className="w-3.5 h-3.5" />
          </span>
        </section>
      )}

      {/* 4. MAIN REFERENCE CARDS GRID (Stacked cleanly on mobile, balanced 2-col on desktop) */}
      <div className="grid lg:grid-cols-12 gap-4 sm:gap-5 items-stretch">
        {/* UPCOMING LIVE CLASS CARD */}
        <section className="lg:col-span-7 glass-panel rounded-[26px] p-4 sm:p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {activeLiveClass ? (
                <span className="relative flex h-2.5 w-2.5 shrink-0">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-85" />
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-500" />
                </span>
              ) : (
                <Radio className="w-4 h-4 text-[#6d1cf5] dark:text-violet-400 shrink-0" />
              )}
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white tracking-tight">
                {activeLiveClass ? 'Live Class Happening Now' : 'Upcoming Live Class'}
              </h2>
            </div>

            <button
              type="button"
              onClick={() => onNavigateTab('live')}
              className="text-xs sm:text-sm font-bold text-[#5b18e8] dark:text-violet-300 hover:underline inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              <span>View Details</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {featuredClass ? (
            <div className="flex flex-col sm:flex-row sm:items-center gap-3.5 sm:gap-4">
              {/* Thumbnail */}
              <div className="relative w-full sm:w-44 h-28 rounded-2xl overflow-hidden shrink-0 bg-gradient-to-br from-[#3a1fd6] to-[#6d1cf5] shadow-md">
                <img
                  src={focusBanner}
                  alt={featuredClass.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover opacity-85"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#1f0e8a]/80 via-transparent to-transparent" />
                {isClassStreaming(featuredClass) && (
                  <span className="absolute top-2.5 left-2.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-extrabold tracking-wide shadow-sm">
                    <Radio className="w-3 h-3" />
                    LIVE
                  </span>
                )}
              </div>

              {/* Details */}
              <div className="flex-1 min-w-0 space-y-1.5">
                <h3 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white leading-snug truncate">
                  {featuredClass.subjectName || 'Live Classroom'}
                </h3>
                <p className="text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300 line-clamp-1">
                  {featuredClass.title}
                </p>
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-violet-200/85 pt-0.5">
                  <Calendar className="w-4 h-4 text-[#6d1cf5] dark:text-violet-400 shrink-0" />
                  <span className="truncate">
                    {isClassStreaming(featuredClass)
                      ? `Streaming • ${featuredClass.teacherName}`
                      : formatScheduledTime(featuredClass.scheduledStartAt)}
                  </span>
                </div>
              </div>

              {/* Join Live Button */}
              <button
                type="button"
                onClick={() => (onOpenLiveClass ? onOpenLiveClass(featuredClass) : onNavigateTab('live'))}
                className="h-11 px-5 rounded-2xl btn-edunova text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer whitespace-nowrap"
              >
                <Radio className="w-4 h-4" />
                <span>{isClassStreaming(featuredClass) ? 'Join Live' : 'Open Class'}</span>
              </button>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl bg-[#f6f4ff] dark:bg-violet-950/35 border border-violet-100 dark:border-violet-800/40 p-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-12 h-12 rounded-2xl bg-[#efeaff] dark:bg-violet-900/60 text-[#6d1cf5] dark:text-violet-300 flex items-center justify-center shrink-0">
                  <Calendar className="w-6 h-6" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-extrabold text-slate-900 dark:text-white">
                    No upcoming live class scheduled
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Catch up on past recordings or practice notes in your library.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('live')}
                className="h-10 px-4 rounded-xl btn-edunova text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
              >
                <span>Open Live Hub</span>
              </button>
            </div>
          )}
        </section>

        {/* YOUR PROGRESS BANNER (Matching deep royal purple card with Trophy!) */}
        <section className="lg:col-span-5 relative overflow-hidden rounded-[26px] progress-banner-edunova text-white p-5 sm:p-6 flex flex-col justify-between gap-4">
          <div className="flex items-center gap-2 text-white/95">
            <BarChart3 className="w-5 h-5 text-white" />
            <h2 className="text-base sm:text-lg font-extrabold tracking-tight">Your Progress</h2>
          </div>

          <div className="flex items-center gap-4 sm:gap-5">
            {/* Left Percentage & Progress Bar */}
            <div className="flex-1 min-w-0 space-y-2">
              <div>
                <div className="text-4xl sm:text-[42px] font-black leading-none tracking-tight tabular-nums">
                  {overallCompletion}%
                </div>
                <p className="text-xs font-medium text-indigo-100/90 mt-1">
                  Overall Completion
                </p>
              </div>
              <div className="w-full h-2.5 rounded-full bg-white/25 overflow-hidden">
                <div
                  key={`bar-${streakPulseKey}`}
                  className={`h-full rounded-full bg-gradient-to-r from-[#a78bfa] via-white to-[#ffd426] transition-all duration-700 ${
                    isStreakPulsing ? 'animate-progress-glow' : ''
                  }`}
                  style={{ width: `${Math.max(4, overallCompletion)}%` }}
                />
              </div>
            </div>

            {/* Subtle vertical divider */}
            <div aria-hidden="true" className="w-px self-stretch bg-white/22 shrink-0" />

            {/* Right Golden Trophy & Daily Study Streak Counter */}
            <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
              <div
                key={`halo-${streakPulseKey}`}
                className={`relative w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-[#ffd426]/18 border border-[#ffd426]/35 flex items-center justify-center shadow-[0_0_24px_rgba(255,212,38,0.28)] transition-colors ${
                  isStreakPulsing
                    ? 'animate-streak-halo bg-[#ffd426]/32 border-[#ffd426]/85'
                    : ''
                }`}
              >
                {isStreakPulsing && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-2xl bg-[#ffd426]/45 animate-ping"
                  />
                )}
                <Trophy className="relative z-10 w-6 h-6 sm:w-7 sm:h-7 text-[#ffd426] fill-[#ffd426]/25" />
              </div>
              <div
                key={`stat-${streakPulseKey}`}
                className={`min-w-0 ${isStreakPulsing ? 'animate-streak-bounce' : ''}`}
              >
                <div className="text-base sm:text-lg font-extrabold leading-tight whitespace-nowrap tabular-nums">
                  {highlightStat.top}{' '}
                  <span
                    className={`text-[#ffd426] ${
                      isStreakPulsing ? 'drop-shadow-[0_0_10px_rgba(255,212,38,0.85)]' : ''
                    }`}
                  >
                    {highlightStat.accent}
                  </span>
                </div>
                <p className="text-[11px] font-medium text-indigo-100/85 leading-snug">
                  {highlightStat.sub}
                </p>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* 5. CONTINUE LEARNING CARD + RECENT DOUBTS */}
      <div className="grid lg:grid-cols-12 gap-4 sm:gap-5 items-start">
        {/* CONTINUE LEARNING CARD (Matches reference layout cleanly) */}
        <section className="lg:col-span-5 glass-panel rounded-[26px] p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BookOpen className="w-5 h-5 text-[#6d1cf5] dark:text-violet-400" />
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white tracking-tight">
                Continue Learning
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('learn')}
              className="text-xs sm:text-sm font-bold text-[#5b18e8] dark:text-violet-300 hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <span>See All</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => (recentDoubt ? onOpenDoubt(recentDoubt) : onNavigateTab('learn'))}
            className="w-full flex items-center gap-3.5 text-left group cursor-pointer"
          >
            <div className="w-24 sm:w-28 h-20 rounded-2xl overflow-hidden shrink-0 bg-[#1e1268] shadow-sm">
              <img
                src={heroAtom3d}
                alt="Current subject"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
              />
            </div>

            <div className="flex-1 min-w-0 space-y-2">
              <div>
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
                  {recentDoubt ? recentDoubt.subjectName : 'Study Library'}
                </h3>
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  {recentDoubt
                    ? recentDoubt.chapterTitle || recentDoubt.questionText
                    : `${materialsCount} study files across ${subjectFoldersCount} subjects`}
                </p>
              </div>
              <div className="flex items-center gap-2.5">
                <div className="flex-1 h-2 rounded-full bg-violet-100 dark:bg-violet-950 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#4b1fe0] to-[#8420ff] transition-all duration-500"
                    style={{ width: `${Math.max(8, resolutionPercent || overallCompletion)}%` }}
                  />
                </div>
                <span className="text-[11px] font-bold text-slate-600 dark:text-violet-200 whitespace-nowrap tabular-nums">
                  {stats.doubtsAsked > 0 ? `${resolutionPercent}%` : `${overallCompletion}%`} Complete
                </span>
              </div>
            </div>

            <div className="w-9 h-9 rounded-full bg-[#efeaff] dark:bg-violet-900/60 text-[#5b18e8] dark:text-violet-200 group-hover:bg-[#5b18e8] group-hover:text-white flex items-center justify-center shrink-0 transition-colors">
              <ArrowRight className="w-4 h-4" />
            </div>
          </button>
        </section>

        {/* RECENT DOUBTS LIST */}
        <section className="lg:col-span-7 glass-panel rounded-[26px] overflow-hidden">
          <div className="px-5 py-4 border-b border-violet-100/80 dark:border-violet-500/15 flex items-center justify-between">
            <div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">Recent Doubts</h2>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                {studentDoubts.length} question{studentDoubts.length === 1 ? '' : 's'} asked
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('doubts')}
              className="text-xs font-bold text-[#5b18e8] dark:text-violet-300 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
            >
              <span>Open Doubts</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {studentDoubts.length === 0 ? (
            <div className="p-6 text-center space-y-2.5">
              <p className="text-sm font-bold text-slate-900 dark:text-white">No doubts asked yet</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
                Snap a photo or type any question for clear step-by-step faculty guidance.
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
            <div className="divide-y divide-violet-100/70 dark:divide-violet-500/12">
              {studentDoubts.slice(0, 3).map((doubt) => {
                const solved = doubt.status === 'solved';
                return (
                  <button
                    key={doubt.id}
                    type="button"
                    onClick={() => onOpenDoubt(doubt)}
                    className="w-full px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-violet-50/55 dark:hover:bg-violet-950/30 transition text-left cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {doubt.questionText || doubt.topicTitle || doubt.chapterTitle}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                        {doubt.subjectName}
                        {doubt.chapterTitle ? ` • ${doubt.chapterTitle}` : ''} • {timeAgoLabel(doubt.createdAt)}
                      </p>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-bold shrink-0 whitespace-nowrap ${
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
    </div>
  );
};
