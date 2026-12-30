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
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Doubt, MistakeItem, LiveClass } from '../types';
import HeroReadingMascots from './HeroReadingMascots';
import { resolveLiveClassPoster } from '../lib/subjectPosters';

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

export const StudentDashboard: React.FC<StudentDashboardProps> = ({
  onOpenAITutor,
  onNavigateTab,
  onOpenLiveClass,
  liveClasses = [],
  mistakes = [],
  stats,
}) => {
  const { userProfile } = useAuth();
  const [heroSlide, setHeroSlide] = useState(0);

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

  // Interactive Hero Slides grounded in real student data
  const heroSlides = useMemo(
    () => [
      {
        greeting: `Hello, ${firstName}!`,
        titleStart: 'Let’s learn something',
        highlight: 'amazing',
        titleEnd: 'today!',
        subtitle: userProfile?.grade
          ? `Your ${userProfile.grade}${userProfile.stream ? ` ${userProfile.stream}` : ''} learning journey starts here.`
          : 'Live classes, revision tables & instant doubt solving in one place.',
        ctaLabel: 'Start Learning',
        onCta: () => onNavigateTab('learn'),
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
          }
        : {
            greeting: 'AI Study Studio',
            titleStart: 'Master topics with',
            highlight: 'tables',
            titleEnd: '& tricks',
            subtitle: 'Complete comparison tables, IUPAC special suffixes & Hinglish memory tricks.',
            ctaLabel: 'Open AI Tutor',
            onCta: () => onOpenAITutor('', 'doubt'),
          },
      {
        greeting: 'Practice & Revise',
        titleStart: 'Keep sharpening your',
        highlight: 'concepts',
        titleEnd: 'daily',
        subtitle: `${stats.doubtsSolved} doubts solved • ${stats.quizzesAttempted} quizzes • ${stats.flashcardsReviewed} cards reviewed`,
        ctaLabel: unresolvedMistakes.length > 0 ? 'Review Mistakes' : 'Open Quizzes',
        onCta: () => onOpenAITutor(undefined, unresolvedMistakes.length > 0 ? 'mistakes' : 'quiz'),
      },
    ],
    [
      firstName,
      userProfile?.grade,
      userProfile?.stream,
      featuredClass,
      stats.doubtsSolved,
      stats.quizzesAttempted,
      stats.flashcardsReviewed,
      unresolvedMistakes.length,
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

  return (
    <div className="space-y-4 sm:space-y-5 lg:space-y-6 pb-4 sm:pb-6 lg:pb-8 animate-slide-up w-full min-w-0">
      {/* 1. CLEAN, RESPONSIVE HERO BANNER */}
      <section className="space-y-2.5 sm:space-y-3">
        <div
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') setHeroSlide((prev) => (prev + 1) % heroSlides.length);
            if (e.key === 'ArrowLeft')
              setHeroSlide((prev) => (prev - 1 + heroSlides.length) % heroSlides.length);
          }}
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
          className="relative overflow-hidden rounded-[22px] sm:rounded-[26px] lg:rounded-[30px] hero-edunova text-white min-h-[154px] min-[390px]:min-h-[166px] sm:min-h-[200px] md:min-h-[220px] lg:min-h-[240px] xl:min-h-[258px] select-none touch-pan-y cursor-grab active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
        >
          {/* Soft purple & sky ambient lighting washes */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-16 left-1/4 w-64 h-44 rounded-full bg-violet-400/32 blur-3xl"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-10 right-6 w-52 h-52 rounded-full bg-fuchsia-500/26 blur-3xl"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-16 -left-8 w-48 h-48 rounded-full bg-sky-400/22 blur-3xl"
          />

          {/* Seamless reading mascots pinned bottom-right inside hero lighting */}
          <div className="pointer-events-none absolute right-1 min-[390px]:right-2 sm:right-6 lg:right-10 bottom-[2px] sm:bottom-[6px] w-[36%] min-[390px]:w-[38%] sm:w-[31%] md:w-[28%] lg:w-[26%] xl:w-[24%] max-w-[126px] min-[390px]:max-w-[152px] sm:max-w-[208px] md:max-w-[228px] lg:max-w-[252px] xl:max-w-[268px] z-[2]">
            <HeroReadingMascots className="w-full" />
          </div>

          {/* Smooth GPU-accelerated sliding track */}
          <div
            className={`relative z-10 flex will-change-transform ${
              isDraggingHero
                ? ''
                : 'transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]'
            }`}
            style={{
              transform: `translate3d(calc(-${heroSlide * 100}% + ${dragOffsetPx}px), 0, 0)`,
            }}
          >
            {heroSlides.map((slide, idx) => (
              <div
                key={idx}
                className="w-full shrink-0 px-4 py-3.5 min-[390px]:px-5 sm:px-8 sm:py-6 lg:px-10 lg:py-8 min-h-[154px] min-[390px]:min-h-[166px] sm:min-h-[200px] md:min-h-[220px] lg:min-h-[240px] xl:min-h-[258px] flex items-center"
              >
                <div className="w-full max-w-[63%] sm:max-w-[65%] md:max-w-[66%] lg:max-w-[64%] space-y-1.5 sm:space-y-2.5 lg:space-y-3 min-w-0">
                  <p className="text-[10.5px] min-[390px]:text-[11px] sm:text-xs lg:text-[13px] font-bold uppercase tracking-wider text-indigo-100/85 truncate">
                    {slide.greeting}
                  </p>

                  <h1 className="text-[clamp(1.0625rem,4.4vw,2.25rem)] font-extrabold leading-[1.13] tracking-tight text-white drop-shadow-[0_2px_10px_rgba(16,6,68,0.35)] text-balance">
                    {slide.titleStart}{' '}
                    <span className="text-[#ffd426]">{slide.highlight}</span>{' '}
                    {slide.titleEnd}
                  </h1>

                  <p className="hidden sm:block text-xs md:text-[13px] lg:text-sm font-medium text-indigo-100/88 line-clamp-2 max-w-lg leading-relaxed">
                    {slide.subtitle}
                  </p>

                  <div className="flex flex-nowrap items-center gap-2 pt-1 sm:pt-1.5">
                    <button
                      type="button"
                      onClick={slide.onCta}
                      className="h-8 sm:h-9 lg:h-10 px-3.5 sm:px-5 rounded-full bg-white text-[#23108f] hover:bg-violet-50 font-extrabold text-[11px] sm:text-[13px] lg:text-sm shadow-[0_10px_22px_-6px_rgba(10,5,44,0.50)] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-0.5 active:scale-95 shrink-0"
                    >
                      <Play className="w-3 h-3 lg:w-3.5 lg:h-3.5 fill-[#5214d8] text-[#5214d8] shrink-0" />
                      <span>{slide.ctaLabel}</span>
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Carousel Indicator Dots */}
        <div
          className="flex items-center justify-center gap-1.5"
          role="tablist"
          aria-label="Featured slides"
        >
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

      {/* 2. FIVE RESPONSIVE PASTEL QUICK ACTION TILES */}
      <section className="glass-panel rounded-[22px] sm:rounded-[26px] p-1.5 min-[390px]:p-2 sm:p-3 lg:p-3.5">
        <div className="grid grid-cols-5 gap-1 min-[390px]:gap-1.5 sm:gap-2.5 lg:gap-3.5 min-w-0">
          {quickActions.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.label}
                type="button"
                onClick={item.onClick}
                className={`group min-w-0 rounded-[14px] min-[390px]:rounded-2xl lg:rounded-[20px] py-2 px-0.5 min-[390px]:py-2.5 min-[390px]:px-1 sm:py-3.5 sm:px-2 lg:py-5 lg:px-3 flex flex-col items-center justify-center gap-1 min-[390px]:gap-1.5 lg:gap-2.5 text-center cursor-pointer transition-all duration-150 hover:-translate-y-0.5 hover:shadow-md active:scale-95 min-h-[70px] min-[390px]:min-h-[76px] sm:min-h-[96px] lg:min-h-[112px] border border-white/70 dark:border-white/5 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] ${item.tileBg}`}
              >
                <Icon
                  className={`w-5 h-5 min-[390px]:w-6 min-[390px]:h-6 sm:w-7 sm:h-7 lg:w-8 lg:h-8 shrink-0 ${item.iconColor} transition-transform duration-150 group-hover:scale-110 ${
                    item.fillIcon ? 'fill-current' : 'stroke-[2.2]'
                  }`}
                />
                <span className="text-[9.5px] min-[390px]:text-[10.5px] sm:text-xs lg:text-[13px] font-extrabold text-slate-900 dark:text-white leading-[1.15] whitespace-pre-line max-w-full">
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
          role="button"
          tabIndex={0}
          onClick={() => onOpenAITutor(undefined, 'mistakes')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onOpenAITutor(undefined, 'mistakes');
            }
          }}
          className="glass-panel card-3d-hover rounded-[22px] sm:rounded-3xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 cursor-pointer border-amber-300/70 dark:border-amber-700/50"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-[#fff0e1] dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <Lightbulb className="w-5 h-5" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400 tabular-nums">
                {unresolvedMistakes.length} Misconception{unresolvedMistakes.length > 1 ? 's' : ''} To Clear
              </p>
              <h4 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                {unresolvedMistakes[0].question}
              </h4>
            </div>
          </div>
          <span className="h-9 sm:h-10 px-4 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1 shrink-0 shadow-xs w-full sm:w-auto">
            Review
            <ChevronRight className="w-4 h-4" />
          </span>
        </section>
      )}

      {/* 4. FULL-WIDTH RESPONSIVE UPCOMING / LIVE CLASS CARD */}
      <section className="glass-panel rounded-[22px] sm:rounded-[26px] p-4 sm:p-5 lg:p-6 flex flex-col gap-3.5 sm:gap-4 w-full min-w-0">
        <div className="flex items-center justify-between gap-3 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            {activeLiveClass ? (
              <span className="relative flex h-2.5 w-2.5 shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-85" />
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-500" />
              </span>
            ) : (
              <Radio className="w-4 h-4 sm:w-5 sm:h-5 text-[#6d1cf5] dark:text-violet-400 shrink-0" />
            )}
            <h2 className="text-base sm:text-lg lg:text-xl font-extrabold text-slate-900 dark:text-white tracking-tight truncate">
              {activeLiveClass ? 'Live Class Happening Now' : 'Upcoming Live Class'}
            </h2>
          </div>

          <button
            type="button"
            onClick={() => onNavigateTab('live')}
            className="text-xs sm:text-sm font-bold text-[#5b18e8] dark:text-violet-300 hover:underline inline-flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
          >
            <span>View Details</span>
            <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </button>
        </div>

        {featuredClass ? (
          <div className="flex flex-col sm:flex-row sm:items-center gap-3.5 sm:gap-5 lg:gap-6 min-w-0">
            {/* Responsive Thumbnail */}
            <div className="relative w-full aspect-[16/9] sm:aspect-auto sm:w-44 md:w-52 lg:w-64 sm:h-28 md:h-32 lg:h-36 rounded-2xl overflow-hidden shrink-0 bg-gradient-to-br from-[#3a1fd6] to-[#6d1cf5] shadow-md">
              <img
                src={resolveLiveClassPoster(featuredClass)}
                alt={`${featuredClass.subjectName || 'Live'} - ${featuredClass.title}`}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#1f0e8a]/80 via-transparent to-transparent" />
              {isClassStreaming(featuredClass) && (
                <span className="absolute top-2.5 left-2.5 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-extrabold tracking-wide shadow-sm">
                  <Radio className="w-3 h-3" />
                  LIVE
                </span>
              )}
            </div>

            {/* Details */}
            <div className="flex-1 min-w-0 space-y-1.5 sm:space-y-2">
              <h3 className="text-base sm:text-lg lg:text-xl font-extrabold text-slate-900 dark:text-white leading-snug truncate">
                {featuredClass.subjectName || 'Live Classroom'}
              </h3>
              <p className="text-xs sm:text-sm lg:text-[15px] font-medium text-slate-600 dark:text-slate-300 line-clamp-2">
                {featuredClass.title}
              </p>
              <div className="flex items-center gap-1.5 text-xs sm:text-[13px] font-bold text-slate-700 dark:text-violet-200/85 pt-0.5">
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
              className="h-10 sm:h-11 px-4 sm:px-6 rounded-2xl btn-edunova text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer whitespace-nowrap w-full sm:w-auto"
            >
              <Radio className="w-4 h-4" />
              <span>{isClassStreaming(featuredClass) ? 'Join Live' : 'Open Class'}</span>
            </button>
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 sm:gap-5 rounded-2xl bg-[#f6f4ff] dark:bg-violet-950/35 border border-violet-100 dark:border-violet-800/40 p-4 sm:p-5">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-[#efeaff] dark:bg-violet-900/60 text-[#6d1cf5] dark:text-violet-300 flex items-center justify-center shrink-0">
                <Calendar className="w-5 h-5 sm:w-6 sm:h-6" />
              </div>
              <div className="min-w-0">
                <p className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                  No upcoming live class scheduled
                </p>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                  Catch up on past recordings or practice notes.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('live')}
              className="h-10 sm:h-11 px-4 sm:px-5 rounded-xl btn-edunova text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer whitespace-nowrap w-full sm:w-auto"
            >
              <span>Open Live Hub</span>
            </button>
          </div>
        )}
      </section>
    </div>
  );
};
