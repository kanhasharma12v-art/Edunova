import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Flame, Sparkles, Volume2, VolumeX, X, Trophy, Zap } from 'lucide-react';
import {
  STREAK_CELEBRATION_EVENT,
  fireStreakConfettiBurst,
  getStreakSoundEnabled,
  playSparkPopSound,
  playStreakFanfareSound,
  setStreakSoundEnabled,
  type StreakCelebrationDetail,
} from '../lib/streakCelebration';

interface CssBurstWave {
  id: number;
  x: number;
  y: number;
  isCenter?: boolean;
}

type ParticleShape = 'dot' | 'diamond' | 'pill' | 'star';

interface ParticleSpec {
  className: string;
  shape: ParticleShape;
  colorClass: string;
  fillHex: string;
  sizeClass: string;
}

const CSS_PARTICLE_SPECS: ParticleSpec[] = [
  { className: 'streak-css-p-0', shape: 'star', colorClass: 'text-amber-400', fillHex: '#fbbf24', sizeClass: 'w-4 h-4' },
  { className: 'streak-css-p-1', shape: 'pill', colorClass: 'bg-pink-400 shadow-[0_0_10px_#f472b6]', fillHex: '#f472b6', sizeClass: 'w-2 h-4 rounded-full' },
  { className: 'streak-css-p-2', shape: 'dot', colorClass: 'bg-yellow-300 shadow-[0_0_12px_#fde047]', fillHex: '#fde047', sizeClass: 'w-3 h-3 rounded-full' },
  { className: 'streak-css-p-3', shape: 'diamond', colorClass: 'bg-violet-400 shadow-[0_0_10px_#a78bfa]', fillHex: '#a78bfa', sizeClass: 'w-3 h-3 rotate-45 rounded-[2px]' },
  { className: 'streak-css-p-4', shape: 'star', colorClass: 'text-orange-400', fillHex: '#fb923c', sizeClass: 'w-3.5 h-3.5' },
  { className: 'streak-css-p-5', shape: 'pill', colorClass: 'bg-sky-400 shadow-[0_0_10px_#38bdf8]', fillHex: '#38bdf8', sizeClass: 'w-2 h-4 rounded-full' },
  { className: 'streak-css-p-6', shape: 'dot', colorClass: 'bg-emerald-400 shadow-[0_0_10px_#34d399]', fillHex: '#34d399', sizeClass: 'w-2.5 h-2.5 rounded-full' },
  { className: 'streak-css-p-7', shape: 'diamond', colorClass: 'bg-amber-400 shadow-[0_0_10px_#fbbf24]', fillHex: '#fbbf24', sizeClass: 'w-3 h-3 rotate-45 rounded-[2px]' },
  { className: 'streak-css-p-8', shape: 'star', colorClass: 'text-yellow-300', fillHex: '#fde047', sizeClass: 'w-4 h-4' },
  { className: 'streak-css-p-9', shape: 'pill', colorClass: 'bg-orange-400 shadow-[0_0_10px_#fb923c]', fillHex: '#fb923c', sizeClass: 'w-2 h-3.5 rounded-full' },
  { className: 'streak-css-p-10', shape: 'dot', colorClass: 'bg-pink-400 shadow-[0_0_10px_#f472b6]', fillHex: '#f472b6', sizeClass: 'w-3 h-3 rounded-full' },
  { className: 'streak-css-p-11', shape: 'diamond', colorClass: 'bg-sky-400 shadow-[0_0_10px_#38bdf8]', fillHex: '#38bdf8', sizeClass: 'w-2.5 h-2.5 rotate-45 rounded-[2px]' },
  { className: 'streak-css-p-12', shape: 'star', colorClass: 'text-violet-400', fillHex: '#a78bfa', sizeClass: 'w-3.5 h-3.5' },
  { className: 'streak-css-p-13', shape: 'dot', colorClass: 'bg-amber-300 shadow-[0_0_10px_#fcd34d]', fillHex: '#fcd34d', sizeClass: 'w-2.5 h-2.5 rounded-full' },
  { className: 'streak-css-p-14', shape: 'pill', colorClass: 'bg-emerald-400 shadow-[0_0_10px_#34d399]', fillHex: '#34d399', sizeClass: 'w-2 h-3.5 rounded-full' },
  { className: 'streak-css-p-15', shape: 'diamond', colorClass: 'bg-rose-400 shadow-[0_0_10px_#fb7185]', fillHex: '#fb7185', sizeClass: 'w-3 h-3 rotate-45 rounded-[2px]' },
];

const AMBIENT_EMBERS = [
  'left-[14%] bottom-[16%] w-2 h-2 bg-amber-300/90 rounded-full [--ember-x:-18px] [animation-delay:0s] [animation-duration:2.1s]',
  'left-[24%] bottom-[12%] w-2.5 h-2.5 bg-orange-400/85 rotate-45 rounded-[2px] [--ember-x:16px] [animation-delay:0.45s] [animation-duration:2.4s]',
  'left-[36%] bottom-[10%] w-1.5 h-1.5 bg-yellow-300/95 rounded-full [--ember-x:-10px] [animation-delay:0.9s] [animation-duration:2.0s]',
  'left-[48%] bottom-[14%] w-2 h-2 bg-pink-400/80 rounded-full [--ember-x:22px] [animation-delay:0.25s] [animation-duration:2.6s]',
  'left-[62%] bottom-[11%] w-2 h-2 bg-amber-400/90 rotate-45 rounded-[2px] [--ember-x:-14px] [animation-delay:0.7s] [animation-duration:2.2s]',
  'left-[74%] bottom-[15%] w-2.5 h-2.5 bg-violet-400/80 rounded-full [--ember-x:14px] [animation-delay:1.1s] [animation-duration:2.5s]',
  'left-[84%] bottom-[13%] w-1.5 h-1.5 bg-orange-300/90 rounded-full [--ember-x:-20px] [animation-delay:0.35s] [animation-duration:2.3s]',
  'left-[56%] bottom-[18%] w-2 h-2 bg-sky-300/80 rounded-full [--ember-x:12px] [animation-delay:1.35s] [animation-duration:2.15s]',
];

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  );
}

const ParticleGlyph: React.FC<{ spec: ParticleSpec }> = ({ spec }) => {
  if (spec.shape === 'star') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill={spec.fillHex}
        className={`${spec.sizeClass} ${spec.colorClass} drop-shadow-[0_0_8px_currentColor]`}
        aria-hidden="true"
      >
        <path d="M12 2l2.6 6.4L21 9.3l-4.9 4.5 1.4 6.7L12 17.2l-5.5 3.3 1.4-6.7L3 9.3l6.4-.9L12 2z" />
      </svg>
    );
  }
  return <span className={`block ${spec.sizeClass} ${spec.colorClass}`} />;
};

export const StreakCelebrationOverlay: React.FC = () => {
  const [active, setActive] = useState<StreakCelebrationDetail | null>(null);
  const [soundEnabled, setSoundEnabledState] = useState<boolean>(() => getStreakSoundEnabled());
  const [burstCount, setBurstCount] = useState(0);
  const [ringKey, setRingKey] = useState(0);
  const [bursts, setBursts] = useState<CssBurstWave[]>([]);
  const nextBurstIdRef = useRef(1);
  const burstTimersRef = useRef<Map<number, number>>(new Map());
  const cleanupConfettiRef = useRef<(() => void) | null>(null);

  const clearBurstTimers = useCallback(() => {
    burstTimersRef.current.forEach((timerId) => window.clearTimeout(timerId));
    burstTimersRef.current.clear();
  }, []);

  const spawnCssBurst = useCallback((x: number, y: number, isCenter = false) => {
    if (prefersReducedMotion()) return;
    const id = nextBurstIdRef.current++;
    setBursts((prev) => {
      const next = [...prev, { id, x, y, isCenter }];
      return next.length > 6 ? next.slice(next.length - 6) : next;
    });
    const timerId = window.setTimeout(() => {
      setBursts((prev) => prev.filter((b) => b.id !== id));
      burstTimersRef.current.delete(id);
    }, 1350);
    burstTimersRef.current.set(id, timerId);
  }, []);

  const handleClose = useCallback(() => {
    cleanupConfettiRef.current?.();
    cleanupConfettiRef.current = null;
    clearBurstTimers();
    setBursts([]);
    setActive(null);
  }, [clearBurstTimers]);

  // Listen globally for streak celebration events
  useEffect(() => {
    const onCelebrate = (e: Event) => {
      const detail = (e as CustomEvent<StreakCelebrationDetail>).detail;
      if (!detail) return;
      cleanupConfettiRef.current?.();
      clearBurstTimers();
      setBursts([]);
      setActive(detail);
      setBurstCount(1);
      setRingKey((k) => k + 1);
      playStreakFanfareSound(detail.streakDays);
      cleanupConfettiRef.current = fireStreakConfettiBurst(detail.streakDays);
      if (typeof window !== 'undefined') {
        spawnCssBurst(window.innerWidth * 0.5, window.innerHeight * 0.46, true);
      }
    };
    window.addEventListener(STREAK_CELEBRATION_EVENT, onCelebrate);
    return () => {
      window.removeEventListener(STREAK_CELEBRATION_EVENT, onCelebrate);
      cleanupConfettiRef.current?.();
      clearBurstTimers();
    };
  }, [spawnCssBurst, clearBurstTimers]);

  // Escape key closes cleanly
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, handleClose]);

  if (!active) return null;

  const reduced = prefersReducedMotion();

  const handleStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    const x = e.clientX;
    const y = e.clientY;
    spawnCssBurst(x, y, false);
    playSparkPopSound();
    void fireStreakConfettiBurst(active.streakDays, {
      x: Math.min(0.95, Math.max(0.05, x / window.innerWidth)),
      y: Math.min(0.95, Math.max(0.05, y / window.innerHeight)),
    });
    setBurstCount((c) => c + 1);
  };

  const handleReplayBurst = () => {
    cleanupConfettiRef.current?.();
    playStreakFanfareSound(active.streakDays);
    cleanupConfettiRef.current = fireStreakConfettiBurst(active.streakDays);
    setRingKey((k) => k + 1);
    spawnCssBurst(window.innerWidth * 0.5, window.innerHeight * 0.45, true);
    setBurstCount((c) => c + 1);
  };

  const handleToggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabledState(next);
    setStreakSoundEnabled(next);
    if (next) playSparkPopSound();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Daily study streak completed"
      onClick={handleStageClick}
      className="fixed inset-0 z-[220] flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-sm select-none cursor-pointer overflow-hidden"
    >
      {/* Ambient Rising CSS Embers */}
      {!reduced && (
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[221] overflow-hidden">
          {AMBIENT_EMBERS.map((emberClass, idx) => (
            <span
              key={idx}
              className={`streak-ember absolute opacity-0 shadow-[0_0_12px_rgba(251,191,36,0.75)] ${emberClass}`}
            />
          ))}
        </div>
      )}

      {/* GPU-Accelerated Pure CSS Radial Particle Bursts */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[226] overflow-hidden">
        {bursts.map((burst) => (
          <div
            key={burst.id}
            style={{ left: burst.x, top: burst.y }}
            className="pointer-events-none fixed w-0 h-0"
          >
            {burst.isCenter && (
              <>
                <span className="streak-shockwave-ring absolute left-0 top-0 w-24 h-24 rounded-full border-2 border-amber-300/80 shadow-[0_0_24px_rgba(251,191,36,0.55)]" />
                <span className="streak-shockwave-ring-delayed absolute left-0 top-0 w-24 h-24 rounded-full border-2 border-pink-400/60" />
              </>
            )}
            {CSS_PARTICLE_SPECS.map((spec, idx) => (
              <span key={idx} className={`streak-css-particle ${spec.className}`}>
                <ParticleGlyph spec={spec} />
              </span>
            ))}
          </div>
        ))}
      </div>

      {/* Celebratory Streak Card */}
      <div className="relative z-[225] w-full max-w-sm rounded-3xl bg-white dark:bg-[#141030] border border-amber-300/80 dark:border-amber-500/40 shadow-[0_24px_80px_rgba(245,158,11,0.32)] overflow-hidden p-6 text-center cursor-default animate-streak-bounce">
        {/* Diagonal Shimmer Sweep */}
        {!reduced && (
          <div
            key={`shimmer-${ringKey}`}
            aria-hidden="true"
            className="streak-shimmer-sweep pointer-events-none absolute inset-y-0 -left-1/3 w-1/2 bg-gradient-to-r from-transparent via-amber-200/30 dark:via-amber-300/15 to-transparent"
          />
        )}

        {/* Top ambient glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-20 left-1/2 -translate-x-1/2 w-64 h-44 rounded-full bg-gradient-to-b from-amber-400/35 via-orange-400/20 to-transparent blur-2xl"
        />

        {/* Sound & Close Controls */}
        <div className="absolute top-3 right-3 flex items-center gap-1.5 z-10">
          <button
            type="button"
            onClick={handleToggleSound}
            aria-label={soundEnabled ? 'Mute celebration sound' : 'Enable celebration sound'}
            title={soundEnabled ? 'Sound On' : 'Sound Muted'}
            className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800/80 hover:bg-amber-100 dark:hover:bg-amber-950/60 text-slate-600 dark:text-slate-300 flex items-center justify-center transition cursor-pointer"
          >
            {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close streak celebration"
            className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800/80 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Animated Flame Emblem with Expanding CSS Shockwave Rings */}
        <div className="relative mx-auto w-24 h-24 flex items-center justify-center mb-4">
          {!reduced && (
            <React.Fragment key={`rings-${ringKey}`}>
              <span
                aria-hidden="true"
                className="streak-shockwave-ring pointer-events-none absolute left-1/2 top-1/2 w-20 h-20 rounded-full border-2 border-amber-400/80"
              />
              <span
                aria-hidden="true"
                className="streak-shockwave-ring-delayed pointer-events-none absolute left-1/2 top-1/2 w-20 h-20 rounded-full border-2 border-orange-400/60"
              />
            </React.Fragment>
          )}
          <span
            aria-hidden="true"
            className="absolute inset-0 rounded-full bg-gradient-to-tr from-amber-400/40 via-orange-500/35 to-violet-500/30 animate-streak-halo"
          />
          <button
            type="button"
            onClick={handleReplayBurst}
            title="Tap to burst sparks!"
            className="relative w-20 h-20 rounded-full bg-gradient-to-br from-amber-400 via-orange-500 to-rose-500 text-white shadow-xl shadow-orange-500/40 flex flex-col items-center justify-center hover:scale-105 active:scale-95 transition-transform cursor-pointer"
          >
            <Flame className="w-10 h-10 drop-shadow-md fill-amber-100/40" />
          </button>
        </div>

        <p className="relative z-[1] text-[11px] font-black uppercase tracking-[0.18em] text-amber-600 dark:text-amber-400 flex items-center justify-center gap-1.5">
          <Trophy className="w-3.5 h-3.5" />
          <span>{active.milestoneLabel}</span>
        </p>

        <h2 className="relative z-[1] mt-1.5 text-3xl font-black text-slate-900 dark:text-white tracking-tight tabular-nums">
          {active.streakDays} Day{active.streakDays === 1 ? '' : 's'} Streak
        </h2>

        <p className="relative z-[1] mt-1.5 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          {active.source === 'focus_session'
            ? 'Focus session complete! Your daily study flame stays bright.'
            : 'Awesome consistency — you completed your daily study target!'}
        </p>

        {/* Real Metrics Strip */}
        <div className="relative z-[1] mt-4 flex items-center justify-center gap-2 flex-wrap tabular-nums">
          <span className="px-3 py-1 rounded-full bg-amber-50 dark:bg-amber-950/50 border border-amber-200/80 dark:border-amber-700/60 text-[11px] font-extrabold text-amber-700 dark:text-amber-300">
            {active.todayMinutes}/{active.dailyGoalMinutes} min today
          </span>
          {typeof active.xpEarned === 'number' && active.xpEarned > 0 && (
            <span className="px-3 py-1 rounded-full bg-violet-50 dark:bg-violet-950/50 border border-violet-200/80 dark:border-violet-700/60 text-[11px] font-extrabold text-violet-700 dark:text-violet-300 inline-flex items-center gap-1">
              <Zap className="w-3 h-3" />+{active.xpEarned} XP
            </span>
          )}
        </div>

        <p className="relative z-[1] mt-3 text-[10px] font-semibold text-slate-400 dark:text-slate-500">
          Tap anywhere around the card for extra spark bursts ({burstCount})
        </p>

        {/* Action Buttons */}
        <div className="relative z-[1] mt-5 flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleReplayBurst}
            className="flex-1 h-10 rounded-xl bg-amber-100 hover:bg-amber-200 dark:bg-amber-950/60 dark:hover:bg-amber-900/60 text-amber-800 dark:text-amber-200 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Burst Again</span>
          </button>
          <button
            type="button"
            onClick={handleClose}
            className="flex-1 h-10 rounded-xl btn-edunova text-white text-xs font-extrabold shadow-md transition cursor-pointer"
          >
            Keep Going
          </button>
        </div>
      </div>
    </div>
  );
};
