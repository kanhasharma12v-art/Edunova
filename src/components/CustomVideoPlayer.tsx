import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  PictureInPicture2,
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

export interface VideoChapterMarker {
  id: string;
  timeSec: number;
  label: string;
  type?: string;
}

export interface CustomVideoPlayerProps {
  classId: string;
  src: string;
  poster?: string;
  title: string;
  subtitle?: string;
  userId?: string;
  authContext?: ReplayAuthContext | null;
  qualitySources?: VideoQualitySource[];
  fallbackDurationSec?: number;
  chapters?: VideoChapterMarker[];
  onProgressUpdate?: (record: WatchProgressRecord) => void;
  onTimeChange?: (timeSec: number) => void;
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

function readFiniteDuration(v: HTMLVideoElement | null): number {
  if (!v) return 0;
  if (Number.isFinite(v.duration) && v.duration > 0) return v.duration;
  try {
    if (v.seekable && v.seekable.length > 0) {
      const end = v.seekable.end(v.seekable.length - 1);
      if (Number.isFinite(end) && end > 0) return end;
    }
  } catch {}
  return 0;
}

export const CustomVideoPlayer: React.FC<CustomVideoPlayerProps> = ({
  classId,
  src,
  poster,
  title,
  subtitle,
  userId,
  authContext,
  qualitySources = [],
  fallbackDurationSec = 0,
  chapters = [],
  onProgressUpdate,
  onTimeChange,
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
  const scrubberRef = useRef<HTMLDivElement | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<{ time: number; side: 'left' | 'right' }>({ time: 0, side: 'left' });
  const singleTapTimerRef = useRef<number | null>(null);
  const seekRippleTimerRef = useRef<number | null>(null);
  const stallTimerRef = useRef<number | null>(null);
  const pendingRestoreRef = useRef<{ time: number; wasPlaying: boolean; rate: number } | null>(null);

  // WebM Infinity duration probe guard (runs at most once per source)
  const probingDurationRef = useRef(false);
  const probedSrcRef = useRef<string>('');
  const maxObservedTimeRef = useRef<number>(0);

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

  // Stable refs so flushProgress and keyboard listeners never churn every second
  const currentTimeRef = useRef<number>(0);
  const effectiveDurationRef = useRef<number>(0);
  const userIdRef = useRef<string | undefined>(userId);
  const classIdRef = useRef<string>(classId);
  const authContextRef = useRef<ReplayAuthContext | null | undefined>(authContext);
  const onProgressUpdateRef = useRef(onProgressUpdate);
  const keyActionsRef = useRef<{
    togglePlayPause: () => void;
    seekBy: (delta: number) => void;
    toggleMute: () => void;
    toggleFullscreen: () => Promise<void>;
  } | null>(null);
  userIdRef.current = userId;
  classIdRef.current = classId;
  authContextRef.current = authContext;
  onProgressUpdateRef.current = onProgressUpdate;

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
  const [isDraggingScrub, setIsDraggingScrub] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState<'none' | 'main' | 'speed' | 'quality'>('none');
  const [menuOpen, setMenuOpen] = useState(false);
  const [selectedQuality, setSelectedQuality] = useState<string>(() => {
    try {
      return localStorage.getItem('edunova_player_quality_v1') || 'auto';
    } catch {
      return 'auto';
    }
  });
  const isDraggingScrubRef = useRef(false);
  const [sourceResolution, setSourceResolution] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [seekRipple, setSeekRipple] = useState<'left' | 'right' | null>(null);
  const [resumeRecord, setResumeRecord] = useState<WatchProgressRecord | null>(null);
  const [showResumeBanner, setShowResumeBanner] = useState(false);
  const [watchedStatus, setWatchedStatus] = useState<'not_watched' | 'in_progress' | 'watched'>('not_watched');
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [hoverPct, setHoverPct] = useState<number>(0);

  const supportsPip = useMemo(
    () => typeof document !== 'undefined' && 'pictureInPictureEnabled' in document && document.pictureInPictureEnabled,
    []
  );

  const activeSrc =
    selectedQuality !== 'auto' && qualitySources.length > 0
      ? qualitySources.find((q) => q.label === selectedQuality)?.src || src
      : src;

  // Always compute a finite, usable duration so the timeline is never frozen/dead
  const effectiveDuration = useMemo(() => {
    const safeFallback = Number.isFinite(fallbackDurationSec) && fallbackDurationSec > 0 ? fallbackDurationSec : 0;
    return Math.max(duration, safeFallback, maxObservedTimeRef.current);
  }, [duration, fallbackDurationSec]);
  currentTimeRef.current = currentTime;
  effectiveDurationRef.current = effectiveDuration;

  const activeHoverChapter = useMemo(() => {
    if (hoverTime === null || chapters.length === 0) return null;
    let best: VideoChapterMarker | null = null;
    for (const ch of chapters) {
      if (ch.timeSec <= hoverTime + 1) best = ch;
    }
    return best;
  }, [hoverTime, chapters]);

  const activeCurrentChapter = useMemo(() => {
    if (chapters.length === 0) return null;
    let best: VideoChapterMarker | null = null;
    for (const ch of chapters) {
      if (ch.timeSec <= currentTime + 1) best = ch;
    }
    return best;
  }, [currentTime, chapters]);

  const syncDurationFromVideo = useCallback((v: HTMLVideoElement | null) => {
    if (!v) return 0;
    const finiteDur = readFiniteDuration(v);
    if (finiteDur > 0) {
      setDuration((prev) => (Math.abs(prev - finiteDur) > 0.25 ? finiteDur : prev));
      return finiteDur;
    }
    return 0;
  }, []);

  // Resolve browser-recorded WebM files whose initial duration header is Infinity
  const runWebmDurationProbe = useCallback((v: HTMLVideoElement, srcKey: string) => {
    if (probedSrcRef.current === srcKey || probingDurationRef.current) return;
    if (Number.isFinite(v.duration) && v.duration > 0) {
      setDuration(v.duration);
      probedSrcRef.current = srcKey;
      return;
    }
    // Never yank playback cursor while the user is actively watching
    if (!v.paused) return;

    probedSrcRef.current = srcKey;
    probingDurationRef.current = true;
    const prevTime = v.currentTime || 0;
    let settled = false;
    let fallbackTimeout = 0;

    const finishProbe = () => {
      if (settled) return;
      settled = true;
      if (fallbackTimeout) window.clearTimeout(fallbackTimeout);
      v.removeEventListener('timeupdate', onProbeUpdate);
      v.removeEventListener('durationchange', onProbeUpdate);
      v.removeEventListener('seeked', onProbeUpdate);
      const found = readFiniteDuration(v);
      if (found > 0) setDuration(found);
      probingDurationRef.current = false;
      try {
        v.currentTime = prevTime;
      } catch {}
    };

    const onProbeUpdate = () => {
      const found = readFiniteDuration(v);
      if (found > 0) {
        setDuration(found);
        finishProbe();
      } else if (v.currentTime > 0 && Number.isFinite(v.currentTime) && v.currentTime < 1e9) {
        setDuration(v.currentTime);
        finishProbe();
      }
    };

    fallbackTimeout = window.setTimeout(() => {
      if (probingDurationRef.current) finishProbe();
    }, 1500);

    v.addEventListener('durationchange', onProbeUpdate);
    v.addEventListener('timeupdate', onProbeUpdate);
    v.addEventListener('seeked', onProbeUpdate);
    try {
      v.currentTime = 1e101;
    } catch {
      finishProbe();
    }
  }, []);

  const scheduleAutoHide = useCallback(() => {
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(() => {
      if (
        videoRef.current &&
        !videoRef.current.paused &&
        settingsOpen === 'none' &&
        !menuOpen &&
        !fullscreenDrawerContent &&
        !isDraggingScrubRef.current
      ) {
        setControlsVisible(false);
      }
    }, 3200);
  }, [settingsOpen, menuOpen, fullscreenDrawerContent]);

  const revealControls = useCallback(() => {
    setControlsVisible(true);
    scheduleAutoHide();
  }, [scheduleAutoHide]);

  // Flush real watched segments to server (stable ref identity — never spams every second!)
  const flushProgress = useCallback(async (force = false) => {
    const uid = userIdRef.current;
    const cid = classIdRef.current;
    if (!uid || !cid) return;
    const v = videoRef.current;
    const cur = v ? v.currentTime : currentTimeRef.current;
    const dur =
      v && Number.isFinite(v.duration) && v.duration > 0
        ? v.duration
        : effectiveDurationRef.current;

    if (playSegmentStartRef.current !== null && cur > playSegmentStartRef.current) {
      const len = cur - playSegmentStartRef.current;
      if (len > 0.25 && len <= 30) {
        pendingSegmentsRef.current.push([playSegmentStartRef.current, cur]);
      }
      playSegmentStartRef.current = v && !v.paused ? cur : null;
    }

    const now = Date.now();
    if (!force && now - lastSaveAtRef.current < 8000) return;
    if (!force && pendingSegmentsRef.current.length === 0 && cur < 2) return;
    if (force && pendingSegmentsRef.current.length === 0 && cur < 1) return;
    lastSaveAtRef.current = now;

    const segs = pendingSegmentsRef.current.splice(0, pendingSegmentsRef.current.length);
    const saved = await saveWatchProgress(
      cid,
      {
        userId: uid,
        positionSec: cur,
        durationSec: dur,
        watchedSegments: segs,
      },
      authContextRef.current
    );
    if (saved) {
      setWatchedStatus(saved.status);
      onProgressUpdateRef.current?.(saved);
    }
  }, []);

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

  // Reset probe marker on source change
  useEffect(() => {
    maxObservedTimeRef.current = 0;
    probingDurationRef.current = false;
    probedSrcRef.current = '';
    setDuration(0);
    setCurrentTime(0);
    setBufferedEnd(0);
  }, [activeSrc, reloadNonce]);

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
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
      if (singleTapTimerRef.current) window.clearTimeout(singleTapTimerRef.current);
      if (seekRippleTimerRef.current) window.clearTimeout(seekRippleTimerRef.current);
      if (stallTimerRef.current) window.clearTimeout(stallTimerRef.current);
      void flushProgress(true);
    };
  }, [flushProgress]);

  useEffect(() => {
    setIsFullscreen(isNativeFullscreen());
    return addFullscreenChangeListener(() => {
      setIsFullscreen(isNativeFullscreen());
    });
  }, []);

  // Keyboard shortcuts (registered once via ref so listener never thrashes)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const v = videoRef.current;
      const actions = keyActionsRef.current;
      if (!v || !actions) return;
      if (e.key === ' ' || e.key.toLowerCase() === 'k') {
        e.preventDefault();
        actions.togglePlayPause();
      } else if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'j') {
        e.preventDefault();
        actions.seekBy(-10);
      } else if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'l') {
        e.preventDefault();
        actions.seekBy(10);
      } else if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        actions.toggleMute();
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        void actions.toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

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
    const maxD = effectiveDuration > 0 ? effectiveDuration : Infinity;
    const next = Math.max(0, Math.min(maxD, v.currentTime + deltaSec));
    try {
      v.currentTime = next;
    } catch {}
    lastPlayTimeRef.current = next;
    playSegmentStartRef.current = v.paused ? null : next;
    setCurrentTime(next);
    onTimeChange?.(next);
    triggerSeekRipple(deltaSec < 0 ? 'left' : 'right');
    revealControls();
  };

  const seekTo = (targetSec: number) => {
    const v = videoRef.current;
    if (!v) return;
    const maxD = effectiveDuration > 0 ? effectiveDuration : readFiniteDuration(v);
    if (playSegmentStartRef.current !== null && v.currentTime > playSegmentStartRef.current) {
      const len = v.currentTime - playSegmentStartRef.current;
      if (len > 0.25 && len <= 30) {
        pendingSegmentsRef.current.push([playSegmentStartRef.current, v.currentTime]);
      }
    }
    const clamped = maxD > 0 ? Math.max(0, Math.min(maxD, targetSec)) : Math.max(0, targetSec);
    try {
      v.currentTime = clamped;
    } catch {}
    lastPlayTimeRef.current = clamped;
    playSegmentStartRef.current = v.paused ? null : clamped;
    setCurrentTime(clamped);
    onTimeChange?.(clamped);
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

  const handleVolumeChange = (nextVol: number) => {
    const clamped = Math.max(0, Math.min(1, nextVol));
    setVolume(clamped);
    const shouldMute = clamped === 0;
    setIsMuted(shouldMute);
    if (videoRef.current) {
      videoRef.current.volume = clamped;
      videoRef.current.muted = shouldMute;
    }
    try {
      localStorage.setItem('edunova_player_volume', String(clamped));
      localStorage.setItem('edunova_player_muted', shouldMute ? '1' : '0');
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
    if (v && qualitySources.length > 0) {
      pendingRestoreRef.current = {
        time: v.currentTime || 0,
        wasPlaying: !v.paused,
        rate: speed,
      };
    }
    setSelectedQuality(label);
    try {
      localStorage.setItem('edunova_player_quality_v1', label);
    } catch {}
    setSettingsOpen('none');
    revealControls();
  };

  const computeScrubFromClientX = (clientX: number, target: HTMLDivElement) => {
    const rect = target.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const dur = effectiveDuration > 0 ? effectiveDuration : readFiniteDuration(videoRef.current);
    return { pct, sec: dur > 0 ? pct * dur : 0, dur };
  };

  const pendingScrubSecRef = useRef<number | null>(null);

  const handleScrubberPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const el = e.currentTarget;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {}
    isDraggingScrubRef.current = true;
    setIsDraggingScrub(true);
    const { pct, sec, dur } = computeScrubFromClientX(e.clientX, el);
    setHoverPct(pct * 100);
    setHoverTime(dur > 0 ? sec : null);
    if (dur > 0) {
      pendingScrubSecRef.current = sec;
      setCurrentTime(sec);
    }
    revealControls();
  };

  const handleScrubberPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const { pct, sec, dur } = computeScrubFromClientX(e.clientX, e.currentTarget);
    setHoverPct(pct * 100);
    setHoverTime(dur > 0 ? sec : null);
    if (isDraggingScrubRef.current && dur > 0) {
      pendingScrubSecRef.current = sec;
      setCurrentTime(sec);
    }
  };

  const handleScrubberPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (isDraggingScrubRef.current) {
      isDraggingScrubRef.current = false;
      setIsDraggingScrub(false);
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {}
      if (pendingScrubSecRef.current !== null) {
        const target = pendingScrubSecRef.current;
        pendingScrubSecRef.current = null;
        seekTo(target);
      }
      scheduleAutoHide();
    }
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

  const togglePip = async () => {
    const v = videoRef.current as (HTMLVideoElement & { requestPictureInPicture?: () => Promise<unknown> }) | null;
    if (!v || !supportsPip) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (typeof v.requestPictureInPicture === 'function') {
        await v.requestPictureInPicture();
      }
    } catch {}
  };

  // Hold anywhere on video = temporary 2x playback speed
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

  keyActionsRef.current = { togglePlayPause, seekBy, toggleMute, toggleFullscreen };

  // Clean single-tap vs double-tap handling (no accidental play/pause collision with -10s/+10s seek)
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
    if (now - lastTapRef.current.time < 260 && lastTapRef.current.side === side) {
      if (singleTapTimerRef.current) {
        window.clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      seekBy(side === 'left' ? -10 : 10);
      lastTapRef.current = { time: 0, side };
      return;
    }
    lastTapRef.current = { time: now, side };
    if (singleTapTimerRef.current) window.clearTimeout(singleTapTimerRef.current);
    singleTapTimerRef.current = window.setTimeout(() => {
      singleTapTimerRef.current = null;
      if (relX > 0.32 && relX < 0.68) {
        togglePlayPause();
      } else if (controlsVisible && isPlaying) {
        setControlsVisible(false);
      } else {
        revealControls();
      }
    }, 220);
  };

  const handleResume = () => {
    if (!resumeRecord || !videoRef.current) return;
    seekTo(resumeRecord.positionSec);
    setShowResumeBanner(false);
    videoRef.current.play().catch(() => {});
  };

  const progressPct = effectiveDuration > 0 ? Math.min(100, (currentTime / effectiveDuration) * 100) : 0;
  const bufferPct = effectiveDuration > 0 ? Math.min(100, (bufferedEnd / effectiveDuration) * 100) : 0;
  const chromeShown = controlsVisible || !isPlaying || isDraggingScrub || settingsOpen !== 'none' || menuOpen;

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
      className={`relative w-full bg-[#05080f] overflow-hidden select-none group ${
        isFullscreen
          ? 'h-full w-full rounded-none'
          : 'aspect-video rounded-none sm:rounded-2xl shadow-[0_24px_60px_-20px_rgba(2,6,23,0.75)] ring-1 ring-white/10'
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
        className="w-full h-full object-contain bg-[#05080f]"
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          const restore = pendingRestoreRef.current;
          pendingRestoreRef.current = null;
          v.playbackRate = restore ? restore.rate : speed;
          v.volume = volume;
          v.muted = isMuted;
          const finiteDur = syncDurationFromVideo(v);
          if (restore && restore.time > 0) {
            try {
              const target = finiteDur > 0 ? Math.min(finiteDur - 0.5, restore.time) : restore.time;
              v.currentTime = Math.max(0, target);
              setCurrentTime(Math.max(0, target));
            } catch {}
            if (restore.wasPlaying) {
              v.play().catch(() => {});
            }
          } else if (finiteDur <= 0 && !Number.isFinite(v.duration)) {
            runWebmDurationProbe(v, `${activeSrc}-${reloadNonce}`);
          }
          setIsBuffering(false);
          setErrorMsg(null);
          if (v.videoWidth > 0 && v.videoHeight > 0) {
            setSourceResolution(`${v.videoHeight}p`);
          }
        }}
        onVolumeChange={(e) => {
          const v = e.currentTarget;
          setIsMuted(v.muted);
          if (Number.isFinite(v.volume) && v.volume >= 0 && v.volume <= 1) {
            setVolume(v.volume);
          }
        }}
        onDurationChange={(e) => {
          syncDurationFromVideo(e.currentTarget);
        }}
        onProgress={(e) => {
          const v = e.currentTarget;
          if (v.buffered.length > 0) {
            setBufferedEnd(v.buffered.end(v.buffered.length - 1));
          }
          syncDurationFromVideo(v);
        }}
        onPlay={(e) => {
          setIsPlaying(true);
          setIsBuffering(false);
          if (stallTimerRef.current) {
            window.clearTimeout(stallTimerRef.current);
            stallTimerRef.current = null;
          }
          playSegmentStartRef.current = e.currentTarget.currentTime;
          lastPlayTimeRef.current = e.currentTarget.currentTime;
          scheduleAutoHide();
        }}
        onPause={() => {
          setIsPlaying(false);
          if (stallTimerRef.current) {
            window.clearTimeout(stallTimerRef.current);
            stallTimerRef.current = null;
          }
          setControlsVisible(true);
          void flushProgress(true);
        }}
        onWaiting={() => {
          setIsBuffering(true);
          if (stallTimerRef.current) window.clearTimeout(stallTimerRef.current);
          stallTimerRef.current = window.setTimeout(() => {
            const v = videoRef.current;
            if (v && !v.paused && v.readyState < 3) {
              v.play().catch(() => {});
            }
          }, 5000);
        }}
        onStalled={() => {
          const v = videoRef.current;
          if (v && !v.paused && v.readyState < 3) {
            setIsBuffering(true);
            if (stallTimerRef.current) window.clearTimeout(stallTimerRef.current);
            stallTimerRef.current = window.setTimeout(() => {
              const curr = videoRef.current;
              if (curr && !curr.paused && curr.readyState < 3) {
                pendingRestoreRef.current = {
                  time: curr.currentTime || 0,
                  wasPlaying: true,
                  rate: speed,
                };
                setReloadNonce((n) => n + 1);
              }
            }, 6500);
          }
        }}
        onPlaying={() => {
          setIsBuffering(false);
          if (stallTimerRef.current) {
            window.clearTimeout(stallTimerRef.current);
            stallTimerRef.current = null;
          }
        }}
        onCanPlay={(e) => {
          setIsBuffering(false);
          if (stallTimerRef.current) {
            window.clearTimeout(stallTimerRef.current);
            stallTimerRef.current = null;
          }
          syncDurationFromVideo(e.currentTarget);
        }}
        onTimeUpdate={(e) => {
          if (probingDurationRef.current) return;
          const v = e.currentTarget;
          const nowT = v.currentTime;
          if (Number.isFinite(nowT) && nowT > maxObservedTimeRef.current) {
            maxObservedTimeRef.current = nowT;
          }
          setCurrentTime(nowT);
          onTimeChange?.(nowT);
          syncDurationFromVideo(v);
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

      {/* Hold-to-2x Speed Glass Pill */}
      {isHolding2x && (
        <div className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 z-30 px-3.5 py-1.5 rounded-full bg-slate-950/75 backdrop-blur-xl border border-amber-300/45 text-amber-200 text-xs font-bold tracking-wide inline-flex items-center gap-1.5 shadow-2xl">
          <span>2x speed</span>
          <FastForward className="w-3.5 h-3.5 fill-current" />
        </div>
      )}

      {/* Floating Frosted Glass Top Overlay Bar */}
      <div
        data-player-control
        className={`absolute inset-x-0 top-0 z-20 px-3 sm:px-4 pt-3 pb-10 bg-gradient-to-b from-slate-950/80 via-slate-950/35 to-transparent flex items-center justify-between gap-2 transition-opacity duration-200 ${
          chromeShown ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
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
              className="w-10 h-10 rounded-full bg-slate-950/50 hover:bg-slate-950/75 backdrop-blur-xl border border-white/15 flex items-center justify-center text-white cursor-pointer shrink-0 transition-transform duration-150 active:scale-95"
            >
              <ArrowLeft className="w-4.5 h-4.5" />
            </button>
          )}
          <div className="min-w-0">
            {isFullscreen && (
              <p className="text-xs sm:text-sm font-semibold text-white truncate max-w-[60vw] drop-shadow">
                {title}
              </p>
            )}
            {(isFullscreen ? subtitle : activeCurrentChapter?.label) && (
              <p className="text-[11px] text-white/75 truncate max-w-[55vw]">
                {isFullscreen ? subtitle : activeCurrentChapter?.label}
              </p>
            )}
          </div>
        </div>

        <div className="relative flex items-center gap-2 shrink-0">
          {watchedStatus === 'watched' && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/20 backdrop-blur-xl border border-emerald-400/35 text-emerald-200 text-[10.5px] font-semibold">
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
            className="w-10 h-10 rounded-full bg-slate-950/50 hover:bg-slate-950/75 backdrop-blur-xl border border-white/15 flex items-center justify-center text-white cursor-pointer transition-transform duration-150 active:scale-95"
          >
            <MoreVertical className="w-4.5 h-4.5" />
          </button>
          {menuOpen && (
            <div className="absolute top-12 right-0 w-52 rounded-2xl bg-slate-950/80 backdrop-blur-2xl border border-white/15 shadow-2xl overflow-hidden text-xs text-slate-100 z-40">
              {onToggleDetails && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onToggleDetails();
                  }}
                  className="w-full px-3.5 py-2.5 flex items-center gap-2.5 hover:bg-white/10 cursor-pointer transition-colors"
                >
                  <Info className="w-3.5 h-3.5 text-slate-300" />
                  <span>Lecture details</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  seekTo(0);
                }}
                className="w-full px-3.5 py-2.5 flex items-center gap-2.5 hover:bg-white/10 cursor-pointer transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5 text-slate-300" />
                <span>Restart from beginning</span>
              </button>
              {supportsPip && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    void togglePip();
                  }}
                  className="w-full px-3.5 py-2.5 flex items-center gap-2.5 hover:bg-white/10 cursor-pointer transition-colors"
                >
                  <PictureInPicture2 className="w-3.5 h-3.5 text-slate-300" />
                  <span>Picture in picture</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Double-tap seek ripples */}
      {seekRipple && (
        <div
          className={`pointer-events-none absolute inset-y-0 w-1/3 flex items-center justify-center bg-sky-400/12 backdrop-blur-[1px] transition-opacity ${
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
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-slate-950/25">
          <div className="w-14 h-14 rounded-full bg-slate-950/55 backdrop-blur-xl border border-white/15 flex items-center justify-center shadow-2xl">
            <Loader2 className="w-6 h-6 text-sky-400 animate-spin" />
          </div>
        </div>
      )}

      {/* Error recovery overlay */}
      {errorMsg && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 p-6 text-center bg-slate-950/92 backdrop-blur-md text-slate-100">
          <AlertCircle className="w-9 h-9 text-rose-400" />
          <p className="text-sm font-semibold">{errorMsg}</p>
          <button
            type="button"
            onClick={() => {
              setErrorMsg(null);
              setIsBuffering(true);
              setReloadNonce((n) => n + 1);
            }}
            className="h-10 px-5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Retry Playback</span>
          </button>
        </div>
      )}

      {/* Resume Watching Frosted Banner */}
      {showResumeBanner && resumeRecord && !errorMsg && (
        <div
          data-player-control
          className="absolute top-15 left-3 right-3 sm:right-auto z-20 flex flex-wrap items-center gap-2 px-3 py-2 rounded-2xl bg-slate-950/70 backdrop-blur-xl border border-white/15 text-white shadow-2xl"
        >
          <BookmarkCheck className="w-4 h-4 text-sky-400 shrink-0" />
          <span className="text-xs font-medium">
            Resume from <strong className="tabular-nums">{formatVideoTime(resumeRecord.positionSec)}</strong>
          </span>
          <button
            type="button"
            onClick={handleResume}
            className="h-7 px-3 rounded-lg bg-blue-500 hover:bg-blue-400 text-white text-[11px] font-semibold cursor-pointer transition-colors"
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

      {/* Center Frosted Glass Play Button when paused */}
      {!isPlaying && !isBuffering && !errorMsg && (
        <button
          type="button"
          data-player-control
          onClick={togglePlayPause}
          aria-label="Play lecture"
          className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 w-16 h-16 sm:w-18 sm:h-18 rounded-full bg-slate-950/55 hover:bg-blue-600/80 backdrop-blur-xl border border-white/25 text-white flex items-center justify-center shadow-[0_12px_40px_rgba(0,0,0,0.55)] transition-transform duration-150 active:scale-95 cursor-pointer"
        >
          <Play className="w-7 h-7 sm:w-8 sm:h-8 fill-current ml-0.5" />
        </button>
      )}

      {/* Floating Frosted Glassmorphism Control Capsule */}
      <div
        data-player-control
        className={`absolute inset-x-0 bottom-0 z-20 p-2 sm:p-3 bg-gradient-to-t from-slate-950/75 via-slate-950/25 to-transparent transition-opacity duration-200 ${
          chromeShown ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="rounded-2xl bg-slate-950/60 backdrop-blur-xl border border-white/15 shadow-[0_12px_40px_rgba(0,0,0,0.48)] px-3 sm:px-4 pt-2 pb-2 flex flex-col gap-1">
          {/* Interactive Draggable Timeline Scrubber (works even when WebM duration is Infinity) */}
          <div
            ref={scrubberRef}
            role="slider"
            aria-label="Recording timeline scrubber"
            aria-valuemin={0}
            aria-valuemax={Math.round(effectiveDuration)}
            aria-valuenow={Math.round(currentTime)}
            tabIndex={0}
            className="relative h-8 flex items-center cursor-pointer group/seek touch-none"
            onPointerDown={handleScrubberPointerDown}
            onPointerMove={handleScrubberPointerMove}
            onPointerUp={handleScrubberPointerUp}
            onPointerCancel={handleScrubberPointerUp}
            onMouseLeave={() => {
              if (!isDraggingScrubRef.current) setHoverTime(null);
            }}
          >
            {/* Floating glass hover preview tooltip (timestamp + chapter label) */}
            {hoverTime !== null && effectiveDuration > 0 && (
              <div
                className="pointer-events-none absolute -top-9 -translate-x-1/2 px-2.5 py-1 rounded-xl bg-slate-950/88 backdrop-blur-xl border border-white/20 text-white shadow-2xl z-30 flex items-center gap-1.5 whitespace-nowrap max-w-[200px]"
                style={{ left: `${Math.max(8, Math.min(92, hoverPct))}%` }}
              >
                <span className="text-[11px] font-bold tabular-nums text-sky-300">
                  {formatVideoTime(hoverTime)}
                </span>
                {activeHoverChapter && (
                  <span className="text-[10.5px] text-slate-200 truncate">
                    {activeHoverChapter.label}
                  </span>
                )}
              </div>
            )}

            {/* Track background + buffered + glowing progress */}
            <div className="w-full h-1.5 group-hover/seek:h-2 rounded-full bg-white/20 overflow-hidden transition-[height] duration-150 relative">
              <div
                className="absolute inset-y-0 left-0 bg-white/35 rounded-full"
                style={{ width: `${bufferPct}%` }}
              />
              <div
                className="absolute inset-y-0 left-0 bg-gradient-to-r from-sky-400 via-blue-500 to-indigo-500 rounded-full"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            {/* Unclipped clickable chapter markers */}
            {effectiveDuration > 0 &&
              chapters.map((ch) => {
                const pct = Math.max(0, Math.min(100, (ch.timeSec / effectiveDuration) * 100));
                return (
                  <button
                    key={ch.id}
                    type="button"
                    title={`${formatVideoTime(ch.timeSec)} · ${ch.label}`}
                    aria-label={`Jump to chapter ${ch.label}`}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      seekTo(ch.timeSec);
                    }}
                    className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-3.5 rounded-sm bg-amber-300/95 hover:bg-white border border-slate-950/70 z-10 cursor-pointer transition-transform hover:scale-125"
                    style={{ left: `${pct}%` }}
                  />
                );
              })}

            {/* Crisp white-ringed scrub thumb */}
            <div
              className={`pointer-events-none absolute w-4 h-4 rounded-full bg-white border-2 border-sky-400 shadow-[0_0_12px_rgba(56,189,248,0.75)] -translate-x-1/2 transition-transform duration-150 ${
                isDraggingScrub ? 'scale-125' : 'scale-95 group-hover/seek:scale-115'
              }`}
              style={{ left: `${progressPct}%` }}
            />
          </div>

          {/* Single Clean Control Row */}
          <div className="flex items-center justify-between gap-2 text-white">
            {/* Left: Play/Pause, -10s, +10s, Volume + slider, Timecode */}
            <div className="flex items-center gap-0.5 sm:gap-1 min-w-0">
              <button
                type="button"
                onClick={togglePlayPause}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="w-10 h-10 flex items-center justify-center rounded-xl hover:bg-white/15 active:scale-95 cursor-pointer transition-transform duration-150 shrink-0"
              >
                {isPlaying ? <Pause className="w-5 h-5 fill-white" /> : <Play className="w-5 h-5 fill-white ml-0.5" />}
              </button>

              <button
                type="button"
                onClick={() => seekBy(-10)}
                aria-label="Rewind 10 seconds"
                className="w-9 h-10 flex items-center justify-center rounded-xl hover:bg-white/15 active:scale-95 cursor-pointer relative transition-transform duration-150 shrink-0"
              >
                <RotateCcw className="w-4.5 h-4.5" />
                <span className="absolute text-[7.5px] font-black mt-0.5 tabular-nums">10</span>
              </button>

              <button
                type="button"
                onClick={() => seekBy(10)}
                aria-label="Forward 10 seconds"
                className="w-9 h-10 flex items-center justify-center rounded-xl hover:bg-white/15 active:scale-95 cursor-pointer relative transition-transform duration-150 shrink-0"
              >
                <RotateCw className="w-4.5 h-4.5" />
                <span className="absolute text-[7.5px] font-black mt-0.5 tabular-nums">10</span>
              </button>

              <div className="flex items-center group/vol shrink-0">
                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={isMuted ? 'Unmute' : 'Mute'}
                  className="w-9 h-10 flex items-center justify-center rounded-xl hover:bg-white/15 active:scale-95 cursor-pointer transition-transform duration-150"
                >
                  {isMuted || volume === 0 ? (
                    <VolumeX className="w-4.5 h-4.5 text-rose-300" />
                  ) : (
                    <Volume2 className="w-4.5 h-4.5" />
                  )}
                </button>
                <input
                  type="range"
                  aria-label="Volume"
                  min={0}
                  max={1}
                  step={0.05}
                  value={isMuted ? 0 : volume}
                  onChange={(e) => handleVolumeChange(Number(e.target.value))}
                  className="hidden sm:block w-0 group-hover/vol:w-16 focus:w-16 transition-[width] duration-150 accent-sky-400 cursor-pointer opacity-0 group-hover/vol:opacity-100 focus:opacity-100"
                />
              </div>

              <span className="ml-1 text-[11px] sm:text-xs font-semibold tabular-nums text-white/95 whitespace-nowrap shrink-0">
                {formatVideoTime(currentTime)}
                <span className="text-white/50"> / {effectiveDuration > 0 ? formatVideoTime(effectiveDuration) : '--:--'}</span>
              </span>

              {speed !== 1 && (
                <span className="inline-block ml-1.5 text-[10.5px] font-bold text-sky-300 tabular-nums whitespace-nowrap">
                  {speed}x
                </span>
              )}
            </div>

            {/* Right: Comments, Notes, Settings, PiP, Fullscreen */}
            <div className="flex items-center gap-0.5 sm:gap-1 relative shrink-0">
              {onToggleComments && (
                <button
                  type="button"
                  onClick={onToggleComments}
                  aria-label="Comments"
                  title="Comments"
                  className="w-9 h-10 flex items-center justify-center rounded-xl hover:bg-white/15 active:scale-95 cursor-pointer transition-transform duration-150"
                >
                  <MessageSquare className="w-4.5 h-4.5" />
                </button>
              )}

              {onToggleNotes && (
                <button
                  type="button"
                  onClick={onToggleNotes}
                  aria-label="Notes and materials"
                  title="Notes & Materials"
                  className="w-9 h-10 flex items-center justify-center rounded-xl hover:bg-white/15 active:scale-95 cursor-pointer transition-transform duration-150"
                >
                  <FileText className="w-4.5 h-4.5" />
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
                className={`w-9 h-10 flex items-center justify-center rounded-xl hover:bg-white/15 active:scale-95 cursor-pointer transition-transform duration-150 ${
                  settingsOpen !== 'none' ? 'bg-white/20 text-sky-300' : ''
                }`}
              >
                <Settings className="w-4.5 h-4.5" />
              </button>

              {supportsPip && (
                <button
                  type="button"
                  onClick={() => void togglePip()}
                  aria-label="Picture in picture"
                  title="Picture in Picture"
                  className="hidden sm:flex w-9 h-10 items-center justify-center rounded-xl hover:bg-white/15 active:scale-95 cursor-pointer transition-transform duration-150"
                >
                  <PictureInPicture2 className="w-4.5 h-4.5" />
                </button>
              )}

              <button
                type="button"
                onClick={() => void toggleFullscreen()}
                aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                className="w-10 h-10 flex items-center justify-center rounded-xl hover:bg-white/15 active:scale-95 cursor-pointer transition-transform duration-150"
              >
                {isFullscreen ? <Minimize2 className="w-4.5 h-4.5" /> : <Maximize2 className="w-4.5 h-4.5" />}
              </button>

              {/* Frosted Glass Settings Popover */}
              {settingsOpen !== 'none' && (
                <div className="absolute bottom-13 right-0 w-62 rounded-2xl bg-slate-950/84 backdrop-blur-2xl border border-white/15 shadow-2xl overflow-hidden text-xs text-slate-100 z-40">
                  {settingsOpen === 'main' && (
                    <div className="p-2 space-y-1">
                      <button
                        type="button"
                        onClick={() => setSettingsOpen('speed')}
                        className="w-full px-3 py-2.5 rounded-xl flex items-center justify-between hover:bg-white/10 cursor-pointer transition-colors"
                      >
                        <span className="font-medium text-slate-200">Playback speed</span>
                        <span className="px-2.5 py-1 rounded-lg bg-white/10 font-bold tabular-nums inline-flex items-center gap-1">
                          {speed === 1 ? 'Normal' : `${speed}x`} <ChevronRight className="w-3 h-3" />
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setSettingsOpen('quality')}
                        className="w-full px-3 py-2.5 rounded-xl flex items-center justify-between hover:bg-white/10 cursor-pointer transition-colors"
                      >
                        <span className="font-medium text-slate-200">Video quality</span>
                        <span className="px-2.5 py-1 rounded-lg bg-white/10 font-bold inline-flex items-center gap-1">
                          {selectedQuality === 'auto' ? sourceResolution || 'Auto' : selectedQuality}{' '}
                          <ChevronRight className="w-3 h-3" />
                        </span>
                      </button>
                      <div className="px-3 py-2 flex items-center justify-between gap-3 border-t border-white/10 mt-1 pt-2.5">
                        <span className="font-medium text-slate-300">Audio</span>
                        <div className="flex items-center gap-2 flex-1 max-w-[130px]">
                          <input
                            type="range"
                            aria-label="Audio volume"
                            min={0}
                            max={1}
                            step={0.05}
                            value={isMuted ? 0 : volume}
                            onChange={(e) => handleVolumeChange(Number(e.target.value))}
                            className="w-full accent-sky-400 cursor-pointer"
                          />
                          <span className="text-[10.5px] font-semibold tabular-nums text-slate-300 w-7 text-right">
                            {isMuted ? '0%' : `${Math.round(volume * 100)}%`}
                          </span>
                        </div>
                      </div>
                    </div>
                  )}

                  {settingsOpen === 'speed' && (
                    <div className="py-1.5">
                      <button
                        type="button"
                        onClick={() => setSettingsOpen('main')}
                        className="w-full px-3.5 py-2 text-left text-[11px] font-bold text-slate-300 border-b border-white/10 hover:bg-white/5 cursor-pointer"
                      >
                        ← Playback speed
                      </button>
                      {SPEED_OPTIONS.map((r) => (
                        <button
                          key={r}
                          type="button"
                          onClick={() => handleSpeedSelect(r)}
                          className="w-full px-3.5 py-2 flex items-center justify-between hover:bg-white/10 cursor-pointer transition-colors"
                        >
                          <span className="tabular-nums">{r === 1 ? '1x (Normal)' : `${r}x`}</span>
                          {speed === r && <Check className="w-3.5 h-3.5 text-sky-400" />}
                        </button>
                      ))}
                    </div>
                  )}

                  {settingsOpen === 'quality' && (
                    <div className="py-1.5">
                      <button
                        type="button"
                        onClick={() => setSettingsOpen('main')}
                        className="w-full px-3.5 py-2 text-left text-[11px] font-bold text-slate-300 border-b border-white/10 hover:bg-white/5 cursor-pointer"
                      >
                        ← Video quality
                      </button>
                      <button
                        type="button"
                        onClick={() => handleQualitySelect('auto')}
                        className="w-full px-3.5 py-2 flex items-center justify-between hover:bg-white/10 cursor-pointer transition-colors"
                      >
                        <span>Auto {sourceResolution ? `(${sourceResolution})` : '(Source)'}</span>
                        {selectedQuality === 'auto' && <Check className="w-3.5 h-3.5 text-sky-400" />}
                      </button>
                      {['720p', '480p', '360p', '240p'].map((ql) => {
                        const active = selectedQuality === ql;
                        return (
                          <button
                            key={ql}
                            type="button"
                            onClick={() => handleQualitySelect(ql)}
                            className="w-full px-3.5 py-2 flex items-center justify-between hover:bg-white/10 cursor-pointer transition-colors"
                          >
                            <span className="tabular-nums font-medium">
                              {ql}{' '}
                              <span className="text-slate-400">
                                {ql === '720p' ? '(HD)' : ql === '480p' ? '(Standard)' : ql === '360p' ? '(Data Saver)' : '(Low)'}
                              </span>
                            </span>
                            {active && <Check className="w-3.5 h-3.5 text-sky-400" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Landscape Fullscreen Frosted Slide-Over Drawer (compact ed-tech ratio) */}
      {isFullscreen && fullscreenDrawerContent && (
        <aside
          data-player-control
          className="fixed inset-y-0 right-0 z-50 w-[min(36vw,340px)] min-w-[240px] max-w-[360px] bg-slate-950/92 backdrop-blur-2xl border-l border-white/15 text-slate-100 flex flex-col shadow-2xl"
        >
          <div className="h-10 px-3 border-b border-white/12 flex items-center justify-between shrink-0">
            <h3 className="text-xs font-bold text-white truncate">
              {fullscreenDrawerTitle || 'Panel'}
            </h3>
            <button
              type="button"
              onClick={onCloseFullscreenDrawer}
              aria-label="Close panel"
              className="w-7 h-7 rounded-full hover:bg-white/15 flex items-center justify-center cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden p-2.5 pb-safe">
            {fullscreenDrawerContent}
          </div>
        </aside>
      )}
    </div>
  );
};
