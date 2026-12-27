import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  MoreVertical,
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  Loader2,
  AlertCircle,
  Settings,
  Check,
  ChevronRight,
  BookmarkCheck,
  RefreshCw,
  MessageSquare,
  FileText,
  Info,
  X,
  FastForward,
} from 'lucide-react';
import {
  enterLiveFullscreenAndLandscape,
  exitLiveFullscreenAndLandscape,
  addFullscreenChangeListener,
  isNativeFullscreen,
} from '../lib/liveFullscreen';
import {
  formatVideoTime,
  fetchWatchProgress,
  saveWatchProgress,
  type ReplayAuthContext,
  type WatchProgressRecord,
} from '../lib/replayClient';

export interface VideoQualitySource {
  label: string; // e.g., '240p', '360p', '480p', '720p'
  src: string;
}

export interface CustomVideoPlayerProps {
  classId: string;
  src: string;
  poster?: string;
  title: string;
  userId?: string;
  authContext?: ReplayAuthContext | null;
  qualitySources?: VideoQualitySource[];
  onProgressUpdate?: (record: WatchProgressRecord) => void;
  autoResumePrompt?: boolean;
  onBack?: () => void;
  onToggleComments?: () => void;
  onToggleNotes?: () => void;
  onToggleDetails?: () => void;
  fullscreenDrawerTitle?: string | null;
  fullscreenDrawerContent?: React.ReactNode;
  onCloseFullscreenDrawer?: () => void;
}

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

export const CustomVideoPlayer: React.FC<CustomVideoPlayerProps> = ({
  classId,
  src,
  poster,
  title,
  userId,
  authContext,
  qualitySources = [],
  onProgressUpdate,
  autoResumePrompt = true,
  onBack,
  onToggleComments,
  onToggleNotes,
  onToggleDetails,
  fullscreenDrawerTitle,
  fullscreenDrawerContent,
  onCloseFullscreenDrawer,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<{ time: number; side: 'left' | 'right' }>({ time: 0, side: 'left' });
  const seekRippleTimerRef = useRef<number | null>(null);

  // YouTube-style hold-to-2x refs
  const holdTimerRef = useRef<number | null>(null);
  const isHolding2xRef = useRef(false);
  const prevSpeedBeforeHoldRef = useRef(1);
  const suppressClickAfterHoldRef = useRef(false);

  // Anti-scrub real playback interval accumulator
  const playSegmentStartRef = useRef<number | null>(null);
  const lastPlayTimeRef = useRef<number>(0);
  const pendingSegmentsRef = useRef<Array<[number, number]>>([]);
  const lastSaveAtRef = useRef<number>(0);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(true);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [volume, setVolume] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('edunova_player_volume'));
      if (Number.isFinite(saved) && saved >= 0 && saved <= 1) return saved;
    } catch {}
    return 1;
  });
  const [isMuted, setIsMuted] = useState<boolean>(() => {
    try {
      return localStorage.getItem('edunova_player_muted') === '1';
    } catch {
      return false;
    }
  });
  const [speed, setSpeed] = useState<number>(1);
  const [isHolding2x, setIsHolding2x] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState<'none' | 'main' | 'speed' | 'quality'>('none');
  const [menuOpen, setMenuOpen] = useState(false);
  const [selectedQuality, setSelectedQuality] = useState<string>('auto');
  const [sourceResolution, setSourceResolution] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [seekRipple, setSeekRipple] = useState<'left' | 'right' | null>(null);
  const [resumeRecord, setResumeRecord] = useState<WatchProgressRecord | null>(null);
  const [showResumeBanner, setShowResumeBanner] = useState(false);
  const [watchedStatus, setWatchedStatus] = useState<'not_watched' | 'in_progress' | 'watched'>('not_watched');
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [hoverPct, setHoverPct] = useState<number>(0);

  const activeSrc =
    selectedQuality !== 'auto' && qualitySources.length > 0
      ? qualitySources.find((q) => q.label === selectedQuality)?.src || src
      : src;

  const scheduleAutoHide = useCallback(() => {
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(() => {
      if (
        videoRef.current &&
        !videoRef.current.paused &&
        settingsOpen === 'none' &&
        !menuOpen &&
        !fullscreenDrawerContent
      ) {
        setControlsVisible(false);
      }
    }, 3200);
  }, [settingsOpen, menuOpen, fullscreenDrawerContent]);

  const revealControls = useCallback(() => {
    setControlsVisible(true);
    scheduleAutoHide();
  }, [scheduleAutoHide]);

  // Flush real watched segments to server (anti-scrub!)
  const flushProgress = useCallback(
    async (force = false) => {
      if (!userId || !classId) return;
      const v = videoRef.current;
      const cur = v ? v.currentTime : currentTime;
      const dur = v && Number.isFinite(v.duration) && v.duration > 0 ? v.duration : duration;

      if (playSegmentStartRef.current !== null && cur > playSegmentStartRef.current) {
        const len = cur - playSegmentStartRef.current;
        if (len > 0.25 && len <= 30) {
          pendingSegmentsRef.current.push([playSegmentStartRef.current, cur]);
        }
        playSegmentStartRef.current = v && !v.paused ? cur : null;
      }

      const now = Date.now();
      if (!force && now - lastSaveAtRef.current < 6000) return;
      if (!force && pendingSegmentsRef.current.length === 0 && cur < 2) return;
      lastSaveAtRef.current = now;

      const segs = pendingSegmentsRef.current.splice(0, pendingSegmentsRef.current.length);
      const saved = await saveWatchProgress(
        classId,
        {
          userId,
          positionSec: cur,
          durationSec: dur,
          watchedSegments: segs,
        },
        authContext
      );
      if (saved) {
        setWatchedStatus(saved.status);
        onProgressUpdate?.(saved);
      }
    },
    [userId, classId, currentTime, duration, authContext, onProgressUpdate]
  );

  // Load saved student watch progress once on mount / class change
  useEffect(() => {
    if (!userId || !classId) return;
    let cancelled = false;
    (async () => {
      const rec = await fetchWatchProgress(classId, userId, authContext);
      if (cancelled || !rec) return;
      setWatchedStatus(rec.status);
      if (
        autoResumePrompt &&
        rec.positionSec >= 5 &&
        rec.status !== 'watched' &&
        (!rec.durationSec || rec.positionSec < rec.durationSec - 8)
      ) {
        setResumeRecord(rec);
        setShowResumeBanner(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [classId, userId, authContext, autoResumePrompt]);

  // Save progress reliably on unmount / tab hidden
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'hidden') {
        void flushProgress(true);
      }
    };
    const onBeforeUnload = () => {
      void flushProgress(true);
    };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('beforeunload', onBeforeUnload);
      if (holdTimerRef.current) window.clearTimeout(holdTimerRef.current);
      void flushProgress(true);
    };
  }, [flushProgress]);

  useEffect(() => {
    setIsFullscreen(isNativeFullscreen());
    return addFullscreenChangeListener(() => {
      setIsFullscreen(isNativeFullscreen());
    });
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const v = videoRef.current;
      if (!v) return;
      if (e.key === ' ' || e.key.toLowerCase() === 'k') {
        e.preventDefault();
        togglePlayPause();
      } else if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'j') {
        e.preventDefault();
        seekBy(-10);
      } else if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'l') {
        e.preventDefault();
        seekBy(10);
      } else if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        toggleMute();
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        void toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const togglePlayPause = () => {
    const v = videoRef.current;
    if (!v || errorMsg) return;
    if (v.paused) {
      v.play().catch(() => {
        setErrorMsg('Playback could not start. Tap retry or check your connection.');
      });
    } else {
      v.pause();
    }
    revealControls();
  };

  const triggerSeekRipple = (side: 'left' | 'right') => {
    setSeekRipple(side);
    if (seekRippleTimerRef.current) window.clearTimeout(seekRippleTimerRef.current);
    seekRippleTimerRef.current = window.setTimeout(() => setSeekRipple(null), 550);
  };

  const seekBy = (deltaSec: number) => {
    const v = videoRef.current;
    if (!v) return;
    if (playSegmentStartRef.current !== null && v.currentTime > playSegmentStartRef.current) {
      const len = v.currentTime - playSegmentStartRef.current;
      if (len > 0.25 && len <= 30) {
        pendingSegmentsRef.current.push([playSegmentStartRef.current, v.currentTime]);
      }
    }
    const maxD = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : Infinity;
    const next = Math.max(0, Math.min(maxD, v.currentTime + deltaSec));
    v.currentTime = next;
    lastPlayTimeRef.current = next;
    playSegmentStartRef.current = v.paused ? null : next;
    setCurrentTime(next);
    triggerSeekRipple(deltaSec < 0 ? 'left' : 'right');
    revealControls();
  };

  const seekTo = (targetSec: number) => {
    const v = videoRef.current;
    if (!v || !Number.isFinite(v.duration) || v.duration <= 0) return;
    if (playSegmentStartRef.current !== null && v.currentTime > playSegmentStartRef.current) {
      const len = v.currentTime - playSegmentStartRef.current;
      if (len > 0.25 && len <= 30) {
        pendingSegmentsRef.current.push([playSegmentStartRef.current, v.currentTime]);
      }
    }
    const clamped = Math.max(0, Math.min(v.duration, targetSec));
    v.currentTime = clamped;
    lastPlayTimeRef.current = clamped;
    playSegmentStartRef.current = v.paused ? null : clamped;
    setCurrentTime(clamped);
    revealControls();
  };

  const toggleMute = () => {
    const v = videoRef.current;
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    if (v) v.muted = nextMuted;
    try {
      localStorage.setItem('edunova_player_muted', nextMuted ? '1' : '0');
    } catch {}
  };

  const handleSpeedSelect = (rate: number) => {
    setSpeed(rate);
    prevSpeedBeforeHoldRef.current = rate;
    if (videoRef.current) videoRef.current.playbackRate = rate;
    setSettingsOpen('none');
    revealControls();
  };

  const handleQualitySelect = (label: string) => {
    const v = videoRef.current;
    const resumeAt = v?.currentTime || 0;
    const wasPlaying = Boolean(v && !v.paused);
    setSelectedQuality(label);
    setSettingsOpen('none');
    if (qualitySources.length > 0 && v) {
      window.setTimeout(() => {
        if (!videoRef.current) return;
        videoRef.current.currentTime = resumeAt;
        videoRef.current.playbackRate = speed;
        if (wasPlaying) videoRef.current.play().catch(() => {});
      }, 60);
    }
    revealControls();
  };

  const toggleFullscreen = async () => {
    if (!containerRef.current) return;
    if (!isNativeFullscreen()) {
      await enterLiveFullscreenAndLandscape(containerRef.current);
    } else {
      onCloseFullscreenDrawer?.();
      await exitLiveFullscreenAndLandscape();
    }
    revealControls();
  };

  // YouTube-style hold anywhere on video = temporary 2x playback speed
  const startHold2x = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest('button, input, [data-player-control]')) return;
    if (holdTimerRef.current) window.clearTimeout(holdTimerRef.current);
    suppressClickAfterHoldRef.current = false;
    holdTimerRef.current = window.setTimeout(() => {
      const v = videoRef.current;
      if (!v || v.paused || errorMsg) return;
      isHolding2xRef.current = true;
      prevSpeedBeforeHoldRef.current = v.playbackRate || speed;
      v.playbackRate = 2;
      setIsHolding2x(true);
      suppressClickAfterHoldRef.current = true;
    }, 320);
  };

  const endHold2x = () => {
    if (holdTimerRef.current) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (isHolding2xRef.current) {
      isHolding2xRef.current = false;
      setIsHolding2x(false);
      if (videoRef.current) {
        videoRef.current.playbackRate = prevSpeedBeforeHoldRef.current || speed || 1;
      }
    }
  };

  // Single tap toggles controls (or play/pause cleanly on center zone); double-tap left/right skips -10s/+10s
  const handleStageTap = (e: React.MouseEvent<HTMLDivElement>) => {
    if (suppressClickAfterHoldRef.current) {
      suppressClickAfterHoldRef.current = false;
      return;
    }
    const target = e.target as HTMLElement;
    if (target.closest('button, input, [data-player-control]')) return;
    if (settingsOpen !== 'none' || menuOpen) {
      setSettingsOpen('none');
      setMenuOpen(false);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
    const side: 'left' | 'right' = relX < 0.5 ? 'left' : 'right';
    const now = Date.now();
    if (now - lastTapRef.current.time < 280 && lastTapRef.current.side === side) {
      seekBy(side === 'left' ? -10 : 10);
      lastTapRef.current = { time: 0, side };
      return;
    }
    lastTapRef.current = { time: now, side };
    // Center single tap toggles play/pause & shows controls (YouTube-style responsiveness)
    if (relX > 0.3 && relX < 0.7) {
      togglePlayPause();
      return;
    }
    if (controlsVisible && isPlaying) {
      setControlsVisible(false);
    } else {
      revealControls();
    }
  };

  const handleResume = () => {
    if (!resumeRecord || !videoRef.current) return;
    videoRef.current.currentTime = resumeRecord.positionSec;
    setCurrentTime(resumeRecord.positionSec);
    setShowResumeBanner(false);
    videoRef.current.play().catch(() => {});
  };

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const bufferPct = duration > 0 ? Math.min(100, (bufferedEnd / duration) * 100) : 0;
  const chromeShown = controlsVisible || !isPlaying || settingsOpen !== 'none' || menuOpen;

  return (
    <div
      ref={containerRef}
      onClick={handleStageTap}
      onPointerDown={startHold2x}
      onPointerUp={endHold2x}
      onPointerCancel={endHold2x}
      onPointerLeave={endHold2x}
      onMouseMove={() => {
        if (isPlaying) revealControls();
      }}
      className={`relative w-full bg-black overflow-hidden select-none group ${
        isFullscreen ? 'h-full w-full rounded-none' : 'aspect-video rounded-none sm:rounded-2xl shadow-xl'
      }`}
      aria-label={`Video player: ${title}`}
    >
      <video
        key={`${activeSrc}-${reloadNonce}`}
        ref={videoRef}
        src={activeSrc}
        poster={poster}
        playsInline
        preload="metadata"
        className="w-full h-full object-contain bg-black"
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          v.playbackRate = speed;
          v.volume = volume;
          v.muted = isMuted;
          setDuration(Number.isFinite(v.duration) ? v.duration : 0);
          setIsBuffering(false);
          setErrorMsg(null);
          if (v.videoWidth > 0 && v.videoHeight > 0) {
            setSourceResolution(`${v.videoHeight}p`);
          }
        }}
        onPlay={(e) => {
          setIsPlaying(true);
          setIsBuffering(false);
          playSegmentStartRef.current = e.currentTarget.currentTime;
          lastPlayTimeRef.current = e.currentTarget.currentTime;
          scheduleAutoHide();
        }}
        onPause={() => {
          setIsPlaying(false);
          setControlsVisible(true);
          void flushProgress(true);
        }}
        onWaiting={() => setIsBuffering(true)}
        onPlaying={() => setIsBuffering(false)}
        onCanPlay={() => setIsBuffering(false)}
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          const nowT = v.currentTime;
          setCurrentTime(nowT);
          if (v.buffered.length > 0) {
            setBufferedEnd(v.buffered.end(v.buffered.length - 1));
          }
          if (!v.paused) {
            const delta = nowT - lastPlayTimeRef.current;
            if (delta > 3.5 || delta < -0.5) {
              if (playSegmentStartRef.current !== null && lastPlayTimeRef.current > playSegmentStartRef.current) {
                const segLen = lastPlayTimeRef.current - playSegmentStartRef.current;
                if (segLen > 0.25 && segLen <= 30) {
                  pendingSegmentsRef.current.push([playSegmentStartRef.current, lastPlayTimeRef.current]);
                }
              }
              playSegmentStartRef.current = nowT;
            } else if (playSegmentStartRef.current === null) {
              playSegmentStartRef.current = nowT;
            }
            lastPlayTimeRef.current = nowT;
            void flushProgress(false);
          }
        }}
        onEnded={() => {
          setIsPlaying(false);
          setControlsVisible(true);
          void flushProgress(true);
        }}
        onError={() => {
          setIsBuffering(false);
          setIsPlaying(false);
          setErrorMsg('Unable to stream this lecture right now.');
        }}
      />

      {/* YouTube-style hold-to-2x speed indicator */}
      {isHolding2x && (
        <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-30 px-3.5 py-1.5 rounded-full bg-black/80 border border-white/15 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-xl">
          <span>2x</span>
          <FastForward className="w-3.5 h-3.5 fill-white" />
        </div>
      )}

      {/* Top Overlay Bar: Back arrow (left) + Overflow menu (right) matching reference */}
      <div
        data-player-control
        className={`absolute inset-x-0 top-0 z-20 px-2.5 sm:px-3.5 pt-2.5 pb-8 bg-gradient-to-b from-black/80 via-black/35 to-transparent flex items-center justify-between transition-opacity duration-200 ${
          chromeShown ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={() => {
                if (isFullscreen) {
                  void exitLiveFullscreenAndLandscape();
                } else {
                  onBack();
                }
              }}
              aria-label="Back"
              className="w-9 h-9 rounded-full hover:bg-white/15 flex items-center justify-center text-white cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <span className="text-xs sm:text-sm font-semibold text-white/95 truncate max-w-[65vw]">
            {isFullscreen ? title : ''}
          </span>
        </div>

        <div className="relative flex items-center gap-1 shrink-0">
          {watchedStatus === 'watched' && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-600/90 text-white text-[10px] font-bold">
              <Check className="w-3 h-3" />
              <span>Watched</span>
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              setMenuOpen((o) => !o);
              setSettingsOpen('none');
            }}
            aria-label="More options"
            className="w-9 h-9 rounded-full hover:bg-white/15 flex items-center justify-center text-white cursor-pointer"
          >
            <MoreVertical className="w-5 h-5" />
          </button>
          {menuOpen && (
            <div className="absolute top-10 right-0 w-48 rounded-xl bg-[#111522]/96 backdrop-blur-md border border-white/15 shadow-2xl overflow-hidden text-xs text-slate-100 z-40">
              {onToggleDetails && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onToggleDetails();
                  }}
                  className="w-full px-3.5 py-2.5 flex items-center gap-2.5 hover:bg-white/10 cursor-pointer"
                >
                  <Info className="w-3.5 h-3.5 text-slate-400" />
                  <span>Lecture Details</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  seekTo(0);
                }}
                className="w-full px-3.5 py-2.5 flex items-center gap-2.5 hover:bg-white/10 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5 text-slate-400" />
                <span>Restart from beginning</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Double-tap seek ripples */}
      {seekRipple && (
        <div
          className={`pointer-events-none absolute inset-y-0 w-1/3 flex items-center justify-center bg-white/10 transition-opacity ${
            seekRipple === 'left' ? 'left-0 rounded-r-full' : 'right-0 rounded-l-full'
          }`}
        >
          <div className="flex flex-col items-center text-white drop-shadow-md">
            {seekRipple === 'left' ? <RotateCcw className="w-8 h-8 mb-1" /> : <RotateCw className="w-8 h-8 mb-1" />}
            <span className="text-xs font-bold tabular-nums">{seekRipple === 'left' ? '-10s' : '+10s'}</span>
          </div>
        </div>
      )}

      {/* Buffering spinner */}
      {isBuffering && !errorMsg && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25">
          <Loader2 className="w-10 h-10 text-white animate-spin" />
        </div>
      )}

      {/* Error recovery overlay */}
      {errorMsg && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 p-6 text-center bg-slate-950/95 text-slate-100">
          <AlertCircle className="w-9 h-9 text-rose-400" />
          <p className="text-sm font-bold">{errorMsg}</p>
          <button
            type="button"
            onClick={() => {
              setErrorMsg(null);
              setIsBuffering(true);
              setReloadNonce((n) => n + 1);
            }}
            className="h-10 px-5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Retry Playback</span>
          </button>
        </div>
      )}

      {/* Resume Watching prompt banner */}
      {showResumeBanner && resumeRecord && !errorMsg && (
        <div
          data-player-control
          className="absolute top-12 left-3 right-3 sm:right-auto z-20 flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-xl bg-black/85 backdrop-blur-md border border-white/15 text-white shadow-lg"
        >
          <BookmarkCheck className="w-4 h-4 text-sky-400 shrink-0" />
          <span className="text-xs font-medium">
            Resume from <strong className="tabular-nums">{formatVideoTime(resumeRecord.positionSec)}</strong>
          </span>
          <button
            type="button"
            onClick={handleResume}
            className="h-7 px-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-bold cursor-pointer"
          >
            Resume
          </button>
          <button
            type="button"
            onClick={() => setShowResumeBanner(false)}
            className="h-7 px-1.5 rounded-lg text-slate-300 hover:text-white text-[11px] cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Center Play overlay when paused */}
      {!isPlaying && !isBuffering && !errorMsg && (
        <button
          type="button"
          data-player-control
          onClick={togglePlayPause}
          aria-label="Play lecture"
          className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 w-15 h-15 rounded-full bg-black/60 hover:bg-black/80 border border-white/25 text-white flex items-center justify-center shadow-2xl transition-transform active:scale-95 cursor-pointer"
        >
          <Play className="w-7 h-7 fill-current ml-0.5" />
        </button>
      )}

      {/* Bottom Controls Bar — clean YouTube / reference layout */}
      <div
        data-player-control
        className={`absolute inset-x-0 bottom-0 z-20 pt-10 pb-2 px-3 sm:px-4 bg-gradient-to-t from-black/95 via-black/65 to-transparent transition-opacity duration-200 ${
          chromeShown ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      >
        {/* Timecode directly above left edge of seek bar */}
        <div className="flex items-center justify-between mb-1 px-0.5">
          <span className="text-[11px] sm:text-xs font-semibold tabular-nums text-white drop-shadow">
            {formatVideoTime(currentTime)} <span className="text-white/60">/ {formatVideoTime(duration)}</span>
          </span>
          {speed !== 1 && (
            <span className="text-[10px] font-bold text-sky-300 tabular-nums">{speed}x</span>
          )}
        </div>

        {/* Full-width interactive Seek Bar */}
        <div
          className="relative h-4 flex items-center cursor-pointer group/seek mb-1"
          onMouseMove={(e) => {
            if (duration <= 0) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
            setHoverPct(pct * 100);
            setHoverTime(pct * duration);
          }}
          onMouseLeave={() => setHoverTime(null)}
          onClick={(e) => {
            if (duration <= 0) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
            seekTo(pct * duration);
          }}
        >
          {hoverTime !== null && (
            <span
              className="pointer-events-none absolute -top-7 -translate-x-1/2 px-2 py-0.5 rounded bg-slate-900 text-white text-[11px] font-semibold tabular-nums shadow"
              style={{ left: `${hoverPct}%` }}
            >
              {formatVideoTime(hoverTime)}
            </span>
          )}
          <div className="w-full h-[3px] group-hover/seek:h-1 rounded-full bg-white/30 overflow-hidden transition-all relative">
            <div className="absolute inset-y-0 left-0 bg-white/50" style={{ width: `${bufferPct}%` }} />
            <div className="absolute inset-y-0 left-0 bg-blue-500" style={{ width: `${progressPct}%` }} />
          </div>
          <div
            className="pointer-events-none absolute w-3 h-3 rounded-full bg-blue-500 border-2 border-white shadow -translate-x-1/2"
            style={{ left: `${progressPct}%` }}
          />
        </div>

        {/* Single Clean Control Row matching Reference Screenshot 1 */}
        <div className="flex items-center justify-between gap-2 text-white">
          {/* Left: Play/Pause, -10, +10, Volume */}
          <div className="flex items-center gap-0.5 sm:gap-1.5">
            <button
              type="button"
              onClick={togglePlayPause}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="w-10 h-9 flex items-center justify-center rounded-lg hover:bg-white/15 cursor-pointer"
            >
              {isPlaying ? <Pause className="w-5 h-5 fill-white" /> : <Play className="w-5 h-5 fill-white" />}
            </button>

            <button
              type="button"
              onClick={() => seekBy(-10)}
              aria-label="Rewind 10 seconds"
              className="w-10 h-9 flex items-center justify-center rounded-lg hover:bg-white/15 cursor-pointer relative"
            >
              <RotateCcw className="w-5 h-5" />
              <span className="absolute text-[8px] font-black mt-0.5 tabular-nums">10</span>
            </button>

            <button
              type="button"
              onClick={() => seekBy(10)}
              aria-label="Forward 10 seconds"
              className="w-10 h-9 flex items-center justify-center rounded-lg hover:bg-white/15 cursor-pointer relative"
            >
              <RotateCw className="w-5 h-5" />
              <span className="absolute text-[8px] font-black mt-0.5 tabular-nums">10</span>
            </button>

            <button
              type="button"
              onClick={toggleMute}
              aria-label={isMuted ? 'Unmute' : 'Mute'}
              className="w-10 h-9 flex items-center justify-center rounded-lg hover:bg-white/15 cursor-pointer"
            >
              {isMuted || volume === 0 ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
            </button>
          </div>

          {/* Right: Comments, Notes, Settings (Speed + Quality), Fullscreen */}
          <div className="flex items-center gap-0.5 sm:gap-1.5 relative shrink-0">
            {onToggleComments && (
              <button
                type="button"
                onClick={onToggleComments}
                aria-label="Comments"
                title="Comments"
                className="w-10 h-9 flex items-center justify-center rounded-lg hover:bg-white/15 cursor-pointer"
              >
                <MessageSquare className="w-5 h-5" />
              </button>
            )}

            {onToggleNotes && (
              <button
                type="button"
                onClick={onToggleNotes}
                aria-label="Notes and materials"
                title="Notes & Materials"
                className="w-10 h-9 flex items-center justify-center rounded-lg hover:bg-white/15 cursor-pointer"
              >
                <FileText className="w-5 h-5" />
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setSettingsOpen((cur) => (cur === 'none' ? 'main' : 'none'));
                setMenuOpen(false);
              }}
              aria-label="Settings"
              title="Speed & Quality"
              className="w-10 h-9 flex items-center justify-center rounded-lg hover:bg-white/15 cursor-pointer"
            >
              <Settings className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
              className="w-10 h-9 flex items-center justify-center rounded-lg hover:bg-white/15 cursor-pointer"
            >
              {isFullscreen ? <Minimize2 className="w-5 h-5" /> : <Maximize2 className="w-5 h-5" />}
            </button>

            {/* Clean Dark Settings Popover matching Reference Screenshot 3 */}
            {settingsOpen !== 'none' && (
              <div className="absolute bottom-11 right-0 w-60 rounded-2xl bg-[#14141d]/96 backdrop-blur-md border border-white/12 shadow-2xl overflow-hidden text-xs text-slate-100 z-40">
                {settingsOpen === 'main' && (
                  <div className="p-2 space-y-1">
                    <button
                      type="button"
                      onClick={() => setSettingsOpen('speed')}
                      className="w-full px-3 py-2.5 rounded-xl flex items-center justify-between hover:bg-white/10 cursor-pointer"
                    >
                      <span className="font-medium text-slate-200">Speed</span>
                      <span className="px-2.5 py-1 rounded-lg bg-white/10 font-bold tabular-nums inline-flex items-center gap-1">
                        {speed} <ChevronRight className="w-3 h-3" />
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSettingsOpen('quality')}
                      className="w-full px-3 py-2.5 rounded-xl flex items-center justify-between hover:bg-white/10 cursor-pointer"
                    >
                      <span className="font-medium text-slate-200">Quality</span>
                      <span className="px-2.5 py-1 rounded-lg bg-white/10 font-bold inline-flex items-center gap-1">
                        {selectedQuality === 'auto' ? sourceResolution || 'Auto' : selectedQuality}{' '}
                        <ChevronRight className="w-3 h-3" />
                      </span>
                    </button>
                  </div>
                )}

                {settingsOpen === 'speed' && (
                  <div className="py-1.5">
                    <button
                      type="button"
                      onClick={() => setSettingsOpen('main')}
                      className="w-full px-3.5 py-2 text-left text-[11px] font-bold text-slate-400 border-b border-white/10 hover:bg-white/5 cursor-pointer"
                    >
                      ← Speed
                    </button>
                    {SPEED_OPTIONS.map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => handleSpeedSelect(r)}
                        className="w-full px-3.5 py-2 flex items-center justify-between hover:bg-white/10 cursor-pointer"
                      >
                        <span className="tabular-nums">{r === 1 ? '1x (Normal)' : `${r}x`}</span>
                        {speed === r && <Check className="w-3.5 h-3.5 text-blue-400" />}
                      </button>
                    ))}
                  </div>
                )}

                {settingsOpen === 'quality' && (
                  <div className="py-1.5">
                    <button
                      type="button"
                      onClick={() => setSettingsOpen('main')}
                      className="w-full px-3.5 py-2 text-left text-[11px] font-bold text-slate-400 border-b border-white/10 hover:bg-white/5 cursor-pointer"
                    >
                      ← Quality
                    </button>
                    <button
                      type="button"
                      onClick={() => handleQualitySelect('auto')}
                      className="w-full px-3.5 py-2 flex items-center justify-between hover:bg-white/10 cursor-pointer"
                    >
                      <span>Auto {sourceResolution ? `(${sourceResolution})` : '(Source)'}</span>
                      {selectedQuality === 'auto' && <Check className="w-3.5 h-3.5 text-blue-400" />}
                    </button>
                    {qualitySources.length > 0 ? (
                      qualitySources.map((q) => (
                        <button
                          key={q.label}
                          type="button"
                          onClick={() => handleQualitySelect(q.label)}
                          className="w-full px-3.5 py-2 flex items-center justify-between hover:bg-white/10 cursor-pointer"
                        >
                          <span>{q.label}</span>
                          {selectedQuality === q.label && <Check className="w-3.5 h-3.5 text-blue-400" />}
                        </button>
                      ))
                    ) : (
                      <div className="px-3.5 py-2.5 text-[11px] text-slate-400 border-t border-white/10 leading-relaxed">
                        Playing original single-file source{sourceResolution ? ` (${sourceResolution})` : ''}. Multi-bitrate chunked renditions (240p–720p) are active for DVR &amp; live relay streams.
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Landscape Fullscreen Tap-to-Open Slide-Over Drawer (Comments / Notes / Details without leaving fullscreen!) */}
      {isFullscreen && fullscreenDrawerContent && (
        <aside
          data-player-control
          className="fixed inset-y-0 right-0 z-50 w-full max-w-sm bg-slate-950/96 backdrop-blur-lg border-l border-white/15 text-slate-100 flex flex-col shadow-2xl"
        >
          <div className="h-12 px-4 border-b border-white/10 flex items-center justify-between shrink-0">
            <h3 className="text-sm font-bold text-white truncate">
              {fullscreenDrawerTitle || 'Panel'}
            </h3>
            <button
              type="button"
              onClick={onCloseFullscreenDrawer}
              aria-label="Close panel"
              className="w-8 h-8 rounded-full hover:bg-white/15 flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden p-3">
            {fullscreenDrawerContent}
          </div>
        </aside>
      )}
    </div>
  );
};
