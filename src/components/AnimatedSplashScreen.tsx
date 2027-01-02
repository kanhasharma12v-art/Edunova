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

const INTRO_VIDEO_FAST_SRC = '/assets/aistudio/edunova_intro_fast.mp4';
const INTRO_VIDEO_ORIGINAL_SRC = '/assets/aistudio/clean_by_devriq_tools_1000105264_49705758.mp4';
const INTRO_POSTER_SRC = '/assets/aistudio/edunova_intro_poster.jpg';
const SPLASH_CACHE_NAME = 'edunova-splash-media-v1';

const START_TIMEOUT_MS = 6500;
const STALL_TIMEOUT_MS = 5000;

/**
 * Silently warms the Cache API with the splash poster & fast-start MP4 so
 * repeat sessions play in 0ms straight from local disk without waiting on network.
 */
async function warmSplashCache(): Promise<string | null> {
  if (typeof window === 'undefined' || !('caches' in window)) return null;
  try {
    const cache = await caches.open(SPLASH_CACHE_NAME);
    const cached = await cache.match(INTRO_VIDEO_FAST_SRC);
    if (cached) {
      const blob = await cached.blob();
      if (blob.size > 100_000) {
        return URL.createObjectURL(blob);
      }
    }
    // Warm in background without blocking playback start
    void cache.add(INTRO_POSTER_SRC).catch(() => {});
    void fetch(INTRO_VIDEO_FAST_SRC, { cache: 'force-cache' })
      .then((res) => {
        if (res.ok && res.status === 200) {
          void cache.put(INTRO_VIDEO_FAST_SRC, res.clone()).catch(() => {});
        }
      })
      .catch(() => {});
  } catch {
    // Ignore storage/quota errors on private browsing modes
  }
  return null;
}

/**
 * Full-screen responsive intro video splash using the fast-start streaming MP4
 * (2.9 MB vs 7.6 MB original, moov atom at byte 28) with Cache API pre-warming,
 * instant poster backdrop, zero second decoder overhead, and a strict stall
 * watchdog so no user is ever stuck waiting 1–2 minutes.
 */
export const AnimatedSplashScreen: React.FC<AnimatedSplashScreenProps> = ({
  onComplete,
  holdOpen = false,
  allowSkip = true,
}) => {
  const mainVideoRef = useRef<HTMLVideoElement | null>(null);
  const exitCalledRef = useRef(false);
  const playedOnceRef = useRef(false);
  const lastProgressAtRef = useRef<number>(Date.now());
  const objectUrlRef = useRef<string | null>(null);

  const [videoSrc, setVideoSrc] = useState<string>(INTRO_VIDEO_FAST_SRC);
  const [exiting, setExiting] = useState(false);
  const [needsSoundTap, setNeedsSoundTap] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const [usedFallbackSrc, setUsedFallbackSrc] = useState(false);

  const handleExit = () => {
    if (exitCalledRef.current || holdOpen || !onComplete) return;
    exitCalledRef.current = true;
    try {
      mainVideoRef.current?.pause();
    } catch {
      // ignore
    }
    setExiting(true);
    window.setTimeout(() => onComplete(), 280);
  };

  // Pre-warm or load directly from Cache API for instant 0ms playback on repeat visits
  useEffect(() => {
    let active = true;
    void warmSplashCache().then((cachedBlobUrl) => {
      if (!active || !cachedBlobUrl) return;
      if (!playedOnceRef.current) {
        objectUrlRef.current = cachedBlobUrl;
        setVideoSrc(cachedBlobUrl);
      } else {
        URL.revokeObjectURL(cachedBlobUrl);
      }
    });
    return () => {
      active = false;
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
    };
  }, []);

  // Attempt playback immediately + strict startup/stall watchdog so it never hangs
  useEffect(() => {
    const vid = mainVideoRef.current;
    if (!vid) return;

    let cancelled = false;
    lastProgressAtRef.current = Date.now();

    const startPlayback = async () => {
      vid.volume = 1;
      vid.muted = false;
      try {
        await vid.play();
        if (!cancelled) setNeedsSoundTap(false);
      } catch {
        // Autoplay with audio blocked before gesture: start muted immediately so frame 1 flows
        try {
          vid.muted = true;
          await vid.play();
          if (!cancelled) setNeedsSoundTap(true);
        } catch {
          if (!cancelled) setNeedsSoundTap(true);
        }
      }
    };

    void startPlayback();

    const watchdog = window.setInterval(() => {
      if (cancelled || exitCalledRef.current || holdOpen || !onComplete) return;
      const elapsed = Date.now() - lastProgressAtRef.current;
      if (!playedOnceRef.current && elapsed > START_TIMEOUT_MS) {
        handleExit();
      } else if (playedOnceRef.current && !vid.paused && !vid.ended && elapsed > STALL_TIMEOUT_MS) {
        handleExit();
      }
    }, 1000);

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
    };

    window.addEventListener('pointerdown', unlockOnGesture, { passive: true });
    window.addEventListener('keydown', unlockOnGesture, { passive: true });

    return () => {
      cancelled = true;
      window.clearInterval(watchdog);
      window.removeEventListener('pointerdown', unlockOnGesture);
      window.removeEventListener('keydown', unlockOnGesture);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoSrc, holdOpen]);

  const handleVideoError = () => {
    if (!usedFallbackSrc && videoSrc !== INTRO_VIDEO_ORIGINAL_SRC) {
      setUsedFallbackSrc(true);
      setVideoSrc(INTRO_VIDEO_ORIGINAL_SRC);
      return;
    }
    if (!holdOpen && onComplete) {
      handleExit();
    }
  };

  return (
    <div
      role="dialog"
      aria-label="EduNova intro animation"
      className={`fixed inset-0 z-[100] w-screen h-dvh flex items-center justify-center overflow-hidden select-none transition-all duration-300 ${
        exiting ? 'opacity-0 scale-[1.02] pointer-events-none' : 'opacity-100 scale-100'
      }`}
      style={{
        background:
          'radial-gradient(ellipse 80% 70% at 50% 48%, #2e18b5 0%, #160a52 55%, #07041c 100%)',
      }}
    >
      {/* Instant 0ms ambient backdrop using preloaded poster image */}
      <img
        src={INTRO_POSTER_SRC}
        alt=""
        aria-hidden="true"
        decoding="async"
        className="pointer-events-none absolute inset-0 w-full h-full object-cover scale-110 blur-2xl opacity-55 brightness-75 saturate-125 hidden sm:block will-change-transform"
        {...({ fetchPriority: 'high' } as React.ImgHTMLAttributes<HTMLImageElement>)}
      />

      {/* Crisp foreground video stage */}
      <div className="relative z-10 w-full h-full flex items-center justify-center">
        <video
          ref={mainVideoRef}
          src={videoSrc}
          poster={INTRO_POSTER_SRC}
          playsInline
          autoPlay
          preload="auto"
          onCanPlay={() => {
            lastProgressAtRef.current = Date.now();
            setVideoReady(true);
          }}
          onPlaying={() => {
            playedOnceRef.current = true;
            lastProgressAtRef.current = Date.now();
            setVideoReady(true);
          }}
          onTimeUpdate={() => {
            lastProgressAtRef.current = Date.now();
          }}
          onLoadedData={() => {
            lastProgressAtRef.current = Date.now();
            setVideoReady(true);
          }}
          onEnded={() => handleExit()}
          onError={handleVideoError}
          className={`w-full h-full object-cover sm:object-contain drop-shadow-[0_24px_60px_rgba(0,0,0,0.58)] transition-opacity duration-200 will-change-transform ${
            videoReady ? 'opacity-100' : 'opacity-95'
          }`}
          style={{ transform: 'translateZ(0)' }}
          {...({ fetchPriority: 'high' } as React.VideoHTMLAttributes<HTMLVideoElement>)}
        />
      </div>

      {/* Minimal Top Overlay */}
      <div className="pointer-events-none fixed top-0 left-0 right-0 z-20 p-3 sm:p-5 bg-gradient-to-b from-black/45 via-black/15 to-transparent">
        <div className="max-w-5xl w-full mx-auto flex items-center justify-between gap-3">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-black/38 backdrop-blur-md border border-white/20 text-white shadow-sm">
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
