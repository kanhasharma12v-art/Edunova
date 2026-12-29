import React, { useEffect, useRef, useState } from 'react';
import { EduNovaLogo } from './EduNovaLogo';

interface AnimatedSplashScreenProps {
  /** Called once the intro video finishes or the user taps Skip. */
  onComplete?: () => void;
  /** Keep visible while initial auth state is still resolving. */
  holdOpen?: boolean;
  /** Allow skipping immediately. */
  allowSkip?: boolean;
}

const INTRO_VIDEO_SRC = '/assets/aistudio/clean_by_devriq_tools_1000105264_49705758.mp4';
const INTRO_POSTER_SRC = '/assets/aistudio/edunova_intro_poster.jpg';

/**
 * Full-screen responsive intro video splash playing the original uploaded MP4
 * untouched (zero re-encoding, full native sharpness). Adapts cleanly to every
 * screen aspect ratio with an ambient matching backdrop on landscape screens,
 * plays audio automatically (with a gentle one-tap unlock if blocked by the
 * browser's autoplay policy), and shows only a Skip button and progress bar.
 */
export const AnimatedSplashScreen: React.FC<AnimatedSplashScreenProps> = ({
  onComplete,
  holdOpen = false,
  allowSkip = true,
}) => {
  const mainVideoRef = useRef<HTMLVideoElement | null>(null);
  const ambientVideoRef = useRef<HTMLVideoElement | null>(null);
  const exitCalledRef = useRef(false);

  const [progress, setProgress] = useState(0);
  const [exiting, setExiting] = useState(false);
  const [needsSoundTap, setNeedsSoundTap] = useState(false);
  const [videoReady, setVideoReady] = useState(false);

  const handleExit = () => {
    if (exitCalledRef.current || holdOpen || !onComplete) return;
    exitCalledRef.current = true;
    try {
      mainVideoRef.current?.pause();
      ambientVideoRef.current?.pause();
    } catch {
      // ignore
    }
    setExiting(true);
    window.setTimeout(() => onComplete(), 380);
  };

  // Attempt unmuted playback immediately; fall back gracefully only if browser blocks autoplay audio
  useEffect(() => {
    const vid = mainVideoRef.current;
    const amb = ambientVideoRef.current;
    if (!vid) return;

    let cancelled = false;

    const startPlayback = async () => {
      vid.volume = 1;
      vid.muted = false;
      try {
        await vid.play();
        if (!cancelled) setNeedsSoundTap(false);
        amb?.play().catch(() => {});
      } catch {
        // Browser blocked unmuted autoplay before gesture: play muted smoothly so user isn't stuck on frame 0
        try {
          vid.muted = true;
          await vid.play();
          if (!cancelled) setNeedsSoundTap(true);
          amb?.play().catch(() => {});
        } catch {
          if (!cancelled) setNeedsSoundTap(true);
        }
      }
    };

    void startPlayback();

    const unlockOnGesture = () => {
      const el = mainVideoRef.current;
      if (!el) return;
      el.muted = false;
      el.volume = 1;
      el.play()
        .then(() => {
          setNeedsSoundTap(false);
        })
        .catch(() => {});
      ambientVideoRef.current?.play().catch(() => {});
    };

    window.addEventListener('pointerdown', unlockOnGesture, { passive: true });
    window.addEventListener('keydown', unlockOnGesture, { passive: true });

    return () => {
      cancelled = true;
      window.removeEventListener('pointerdown', unlockOnGesture);
      window.removeEventListener('keydown', unlockOnGesture);
    };
  }, []);

  // Keep ambient backdrop synced to main video playback
  useEffect(() => {
    const vid = mainVideoRef.current;
    const amb = ambientVideoRef.current;
    if (!vid || !amb) return;

    const syncTime = () => {
      if (Math.abs(amb.currentTime - vid.currentTime) > 0.35) {
        try {
          amb.currentTime = vid.currentTime;
        } catch {
          // ignore
        }
      }
    };
    const onPlay = () => amb.play().catch(() => {});
    const onPause = () => amb.pause();

    vid.addEventListener('timeupdate', syncTime);
    vid.addEventListener('play', onPlay);
    vid.addEventListener('pause', onPause);
    return () => {
      vid.removeEventListener('timeupdate', syncTime);
      vid.removeEventListener('play', onPlay);
      vid.removeEventListener('pause', onPause);
    };
  }, []);

  // Safety fallback if video completely fails to load (e.g., offline)
  const handleVideoError = () => {
    if (!holdOpen && onComplete) {
      handleExit();
    }
  };

  return (
    <div
      role="dialog"
      aria-label="EduNova intro animation"
      className={`fixed inset-0 z-[100] w-screen h-dvh flex items-center justify-center overflow-hidden select-none transition-all duration-400 ${
        exiting ? 'opacity-0 scale-[1.03] pointer-events-none' : 'opacity-100 scale-100'
      }`}
      style={{
        background:
          'radial-gradient(ellipse 80% 70% at 50% 48%, #2e18b5 0%, #160a52 55%, #07041c 100%)',
      }}
    >
      {/* Ambient full-bleed blurred backdrop on wide/landscape devices (zero harsh black bars) */}
      <video
        ref={ambientVideoRef}
        src={INTRO_VIDEO_SRC}
        poster={INTRO_POSTER_SRC}
        muted
        playsInline
        loop
        preload="auto"
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 w-full h-full object-cover scale-110 blur-3xl opacity-45 brightness-75 saturate-125 hidden sm:block"
      />

      {/* Crisp foreground video stage — untouched original quality, zero cropping on any aspect ratio */}
      <div className="relative z-10 w-full h-full flex items-center justify-center">
        <video
          ref={mainVideoRef}
          src={INTRO_VIDEO_SRC}
          poster={INTRO_POSTER_SRC}
          playsInline
          autoPlay
          preload="auto"
          onLoadedData={() => setVideoReady(true)}
          onTimeUpdate={(e) => {
            const v = e.currentTarget;
            if (v.duration && Number.isFinite(v.duration)) {
              setProgress(Math.min(100, Math.max(0, (v.currentTime / v.duration) * 100)));
            }
          }}
          onEnded={() => {
            setProgress(100);
            handleExit();
          }}
          onError={handleVideoError}
          className={`w-full h-full object-cover sm:object-contain drop-shadow-[0_28px_80px_rgba(0,0,0,0.65)] transition-opacity duration-300 ${
            videoReady ? 'opacity-100' : 'opacity-95'
          }`}
          style={{
            transform: 'translateZ(0)',
            imageRendering: 'auto',
          }}
        />
      </div>

      {/* Subtle Top Overlay: Progress bar + Brand badge + Skip button ONLY */}
      <div className="pointer-events-none fixed top-0 left-0 right-0 z-20 p-3 sm:p-5 bg-gradient-to-b from-black/55 via-black/20 to-transparent flex flex-col gap-2.5">
        <div className="max-w-xl w-full mx-auto h-1 rounded-full bg-white/25 overflow-hidden">
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#38bdf8] via-[#c4b5fd] to-[#ffd426] transition-[width] duration-150 ease-linear"
            style={{ width: `${progress}%` }}
          />
        </div>

        <div className="max-w-5xl w-full mx-auto flex items-center justify-between gap-3">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-black/40 backdrop-blur-md border border-white/20 text-white shadow-sm">
            <EduNovaLogo className="w-5 h-5" />
            <span className="text-xs font-extrabold tracking-tight">EduNova</span>
          </div>

          {allowSkip && !holdOpen && onComplete && (
            <button
              type="button"
              onClick={handleExit}
              className="pointer-events-auto h-8 sm:h-9 px-4 rounded-full bg-white/95 hover:bg-white text-[#1a104f] text-xs font-extrabold cursor-pointer shadow-lg transition active:scale-95"
            >
              Skip →
            </button>
          )}
        </div>
      </div>

      {/* Only shown if browser autoplay policy muted audio before first interaction */}
      {needsSoundTap && (
        <button
          type="button"
          onClick={() => {
            const el = mainVideoRef.current;
            if (!el) return;
            el.muted = false;
            el.volume = 1;
            el.play().catch(() => {});
            setNeedsSoundTap(false);
          }}
          className="fixed bottom-8 left-1/2 -translate-x-1/2 z-30 h-10 px-5 rounded-full bg-black/68 hover:bg-black/82 backdrop-blur-md border border-white/28 text-white text-xs font-extrabold tracking-tight shadow-xl animate-pulse cursor-pointer"
        >
          Tap anywhere for sound
        </button>
      )}
    </div>
  );
};
