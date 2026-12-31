import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  MoreVertical,
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Volume1,
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  Loader2,
  AlertCircle,
  Settings,
  Check,
  ChevronRight,
  ChevronLeft,
  BookmarkCheck,
  RefreshCw,
  MessageSquare,
  FileText,
  Info,
  X,
  FastForward,
  PictureInPicture2,
  Repeat,
  Camera,
  Keyboard,
  SkipBack,
  SkipForward,
  List,
  Scan,
  WifiOff,
  Sparkles,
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

interface BufferedRangePct {
  start: number;
  end: number;
}

type SettingsPanel = 'none' | 'main' | 'speed' | 'quality' | 'chapters' | 'audio';

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const BOOST_OPTIONS = [1, 1.5, 2];
const MAX_STALL_AUTO_RETRIES = 2;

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

function readBufferedRanges(v: HTMLVideoElement | null, totalDuration: number): BufferedRangePct[] {
  if (!v || totalDuration <= 0) return [];
  const ranges: BufferedRangePct[] = [];
  try {
    for (let i = 0; i < v.buffered.length; i++) {
      const s = Math.max(0, Math.min(100, (v.buffered.start(i) / totalDuration) * 100));
      const e = Math.max(0, Math.min(100, (v.buffered.end(i) / totalDuration) * 100));
      if (e > s) ranges.push({ start: s, end: e });
    }
  } catch {}
  return ranges;
}

function isSameOriginOrLocalMedia(url: string): boolean {
  if (!url) return false;
  if (url.startsWith('blob:') || url.startsWith('data:') || url.startsWith('/')) return true;
  if (typeof window === 'undefined') return false;
  try {
    const parsed = new URL(url, window.location.href);
    return parsed.origin === window.location.origin;
  } catch {
    return false;
  }
}

function sanitizeFilename(raw: string): string {
  return (raw || 'edunova-lecture')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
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
  const hudTimerRef = useRef<number | null>(null);
  const stallTimerRef = useRef<number | null>(null);
  const stallRetryCountRef = useRef(0);
  const pendingRestoreRef = useRef<{ time: number; wasPlaying: boolean; rate: number } | null>(null);

  // Lazy Web Audio GainNode for optional loudness boost (created only when user chooses > 100%)
  const audioCtxRef = useRef<AudioContext | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const mediaSourceNodeRef = useRef<MediaElementAudioSourceNode | null>(null);
  const mediaSourceVideoElRef = useRef<HTMLVideoElement | null>(null);

  // WebM Infinity duration probe & autoplay guards
  const probingDurationRef = useRef(false);
  const probedSrcRef = useRef<string>('');
  const maxObservedTimeRef = useRef<number>(0);
  const autoplayAttemptedKeyRef = useRef<string>('');

  // Hold-to-2x refs
  const holdTimerRef = useRef<number | null>(null);
  const isHolding2xRef = useRef(false);
  const prevSpeedBeforeHoldRef = useRef(1);
  const suppressClickAfterHoldRef = useRef(false);

  // Fullscreen vertical swipe volume refs
  const volSwipeRef = useRef<{
    active: boolean;
    pointerId: number;
    startY: number;
    startVol: number;
    moved: boolean;
  } | null>(null);

  // Scrubber drag refs (commit video.currentTime once on pointerup to avoid seek jitter)
  const isDraggingScrubRef = useRef(false);
  const pendingScrubSecRef = useRef<number | null>(null);

  // Anti-scrub real playback interval accumulator
  const playSegmentStartRef = useRef<number | null>(null);
  const lastPlayTimeRef = useRef<number>(0);
  const pendingSegmentsRef = useRef<Array<[number, number]>>([]);
  const lastSaveAtRef = useRef<number>(0);

  // Stable refs for callbacks & listeners
  const currentTimeRef = useRef<number>(0);
  const effectiveDurationRef = useRef<number>(0);
  const userIdRef = useRef<string | undefined>(userId);
  const classIdRef = useRef<string>(classId);
  const authContextRef = useRef<ReplayAuthContext | null | undefined>(authContext);
  const onProgressUpdateRef = useRef(onProgressUpdate);
  const loopARef = useRef<number | null>(null);
  const loopBRef = useRef<number | null>(null);
  const keyActionsRef = useRef<{
    togglePlayPause: () => void;
    seekBy: (delta: number) => void;
    seekTo: (target: number) => void;
    toggleMute: () => void;
    adjustVolume: (delta: number) => void;
    toggleFullscreen: () => Promise<void>;
    togglePip: () => Promise<void>;
    cycleSpeed: (dir: -1 | 1) => void;
    jumpChapter: (dir: -1 | 1) => void;
    setLoopA: () => void;
    setLoopB: () => void;
    toggleFitMode: () => void;
    captureFrame: () => void;
    toggleShortcuts: () => void;
    closeOverlays: () => boolean;
    toggleComments?: () => void;
  } | null>(null);

  userIdRef.current = userId;
  classIdRef.current = classId;
  authContextRef.current = authContext;
  onProgressUpdateRef.current = onProgressUpdate;

  // Player state
  const [isPlaying, setIsPlaying] = useState(false);
  const [hasEnded, setHasEnded] = useState(false);
  const [isBuffering, setIsBuffering] = useState(true);
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [controlsVisible, setControlsVisible] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [maxObservedTime, setMaxObservedTime] = useState(0);
  const [bufferedRanges, setBufferedRanges] = useState<BufferedRangePct[]>([]);
  const [autoplayMutedFallback, setAutoplayMutedFallback] = useState(false);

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
  const initialVolumeRef = useRef(volume);
  const initialMutedRef = useRef(isMuted);
  initialVolumeRef.current = volume;
  initialMutedRef.current = isMuted;
  const [audioBoost, setAudioBoost] = useState<number>(1);
  const [speed, setSpeed] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('edunova_player_speed_v1'));
      if (SPEED_OPTIONS.includes(saved)) return saved;
    } catch {}
    return 1;
  });
  const [isHolding2x, setIsHolding2x] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isLandscapeViewport, setIsLandscapeViewport] = useState(() =>
    typeof window !== 'undefined'
      ? window.innerWidth > window.innerHeight && window.innerWidth >= 560
      : false
  );
  const [isDraggingScrub, setIsDraggingScrub] = useState(false);
  const [fitMode, setFitMode] = useState<'contain' | 'cover'>(() => {
    try {
      return localStorage.getItem('edunova_player_fit_v1') === 'cover' ? 'cover' : 'contain';
    } catch {
      return 'contain';
    }
  });
  const [showRemaining, setShowRemaining] = useState<boolean>(() => {
    try {
      return localStorage.getItem('edunova_player_time_mode') === 'remaining';
    } catch {
      return false;
    }
  });

  // A–B loop state
  const [loopA, setLoopAState] = useState<number | null>(null);
  const [loopB, setLoopBState] = useState<number | null>(null);
  loopARef.current = loopA;
  loopBRef.current = loopB;

  // Popovers & menus
  const [settingsOpen, setSettingsOpen] = useState<SettingsPanel>('none');
  const [menuOpen, setMenuOpen] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [selectedQuality, setSelectedQuality] = useState<string>(() => {
    try {
      return localStorage.getItem('edunova_player_quality_v1') || 'auto';
    } catch {
      return 'auto';
    }
  });
  const [sourceResolution, setSourceResolution] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  // Seek ripples & HUD feedback
  const [seekRipple, setSeekRipple] = useState<{ side: 'left' | 'right'; totalSec: number; seq: number } | null>(null);
  const [hudNotice, setHudNotice] = useState<{ text: string; key: number } | null>(null);

  // Watch progress & resume banner
  const [resumeRecord, setResumeRecord] = useState<WatchProgressRecord | null>(null);
  const [showResumeBanner, setShowResumeBanner] = useState(false);
  const [watchedStatus, setWatchedStatus] = useState<'not_watched' | 'in_progress' | 'watched'>('not_watched');

  // Hover preview
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [hoverPct, setHoverPct] = useState<number>(0);

  const supportsPip = useMemo(
    () =>
      typeof document !== 'undefined' &&
      'pictureInPictureEnabled' in document &&
      Boolean(document.pictureInPictureEnabled),
    []
  );

  const activeSrc = useMemo(() => {
    if (selectedQuality !== 'auto' && qualitySources.length > 0) {
      return qualitySources.find((q) => q.label === selectedQuality)?.src || src;
    }
    return src;
  }, [selectedQuality, qualitySources, src]);

  const sortedChapters = useMemo(
    () => [...chapters].sort((a, b) => a.timeSec - b.timeSec),
    [chapters]
  );

  const effectiveDuration = useMemo(() => {
    const safeFallback =
      Number.isFinite(fallbackDurationSec) && fallbackDurationSec > 0 ? fallbackDurationSec : 0;
    return Math.max(duration, safeFallback, maxObservedTime);
  }, [duration, fallbackDurationSec, maxObservedTime]);

  currentTimeRef.current = currentTime;
  effectiveDurationRef.current = effectiveDuration;

  const activeHoverChapter = useMemo(() => {
    if (hoverTime === null || sortedChapters.length === 0) return null;
    let best: VideoChapterMarker | null = null;
    for (const ch of sortedChapters) {
      if (ch.timeSec <= hoverTime + 1) best = ch;
    }
    return best;
  }, [hoverTime, sortedChapters]);

  const activeCurrentChapter = useMemo(() => {
    if (sortedChapters.length === 0) return null;
    let best: VideoChapterMarker | null = null;
    for (const ch of sortedChapters) {
      if (ch.timeSec <= currentTime + 1) best = ch;
    }
    return best;
  }, [currentTime, sortedChapters]);

  const showHud = useCallback((text: string) => {
    setHudNotice({ text, key: Date.now() });
    if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
    hudTimerRef.current = window.setTimeout(() => setHudNotice(null), 1300);
  }, []);

  const syncDurationFromVideo = useCallback((v: HTMLVideoElement | null) => {
    if (!v) return 0;
    const finiteDur = readFiniteDuration(v);
    if (finiteDur > 0) {
      setDuration((prev) => (Math.abs(prev - finiteDur) > 0.25 ? finiteDur : prev));
      setBufferedRanges(readBufferedRanges(v, Math.max(finiteDur, effectiveDurationRef.current)));
      return finiteDur;
    }
    return 0;
  }, []);

  // Safely apply Web Audio gain boost only for same-origin/local sources to avoid silencing CORS media
  const applyAudioBoost = useCallback(
    (level: number) => {
      const v = videoRef.current;
      if (!v) return;
      if (level <= 1) {
        if (gainNodeRef.current) gainNodeRef.current.gain.value = 1;
        setAudioBoost(1);
        showHud('Audio boost off');
        return;
      }
      if (!isSameOriginOrLocalMedia(activeSrc)) {
        setAudioBoost(1);
        showHud('Boost unavailable for external stream');
        return;
      }
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) {
          showHud('Audio boost unsupported here');
          return;
        }
        if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
          audioCtxRef.current = new AudioCtx();
          mediaSourceNodeRef.current = null;
          mediaSourceVideoElRef.current = null;
          gainNodeRef.current = null;
        }
        const ctx = audioCtxRef.current;
        if (ctx.state === 'suspended') {
          void ctx.resume().catch(() => {});
        }
        if (mediaSourceVideoElRef.current !== v || !mediaSourceNodeRef.current || !gainNodeRef.current) {
          const source = ctx.createMediaElementSource(v);
          const gain = ctx.createGain();
          source.connect(gain);
          gain.connect(ctx.destination);
          mediaSourceNodeRef.current = source;
          mediaSourceVideoElRef.current = v;
          gainNodeRef.current = gain;
        }
        gainNodeRef.current.gain.value = level;
        setAudioBoost(level);
        showHud(`Audio boost ${Math.round(level * 100)}%`);
      } catch {
        setAudioBoost(1);
        showHud('Boost unavailable for this stream');
      }
    },
    [activeSrc, showHud]
  );

  // Resolve browser-recorded WebM files whose initial duration header is Infinity
  const runWebmDurationProbe = useCallback((v: HTMLVideoElement, srcKey: string) => {
    if (probedSrcRef.current === srcKey || probingDurationRef.current) return;
    if (Number.isFinite(v.duration) && v.duration > 0) {
      setDuration(v.duration);
      probedSrcRef.current = srcKey;
      return;
    }
    if (v.readyState < 1 || !v.paused) return;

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
      v.removeEventListener('error', finishProbe);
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
    v.addEventListener('error', finishProbe);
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
        !showShortcuts &&
        !isDraggingScrubRef.current
      ) {
        setControlsVisible(false);
      }
    }, 2600);
  }, [settingsOpen, menuOpen, showShortcuts]);

  const revealControls = useCallback(() => {
    setControlsVisible(true);
    scheduleAutoHide();
  }, [scheduleAutoHide]);

  // Flush real watched segments to server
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

  // Load saved student watch progress once per lecture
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

  // Reset source-bound state when media URL actually changes
  useEffect(() => {
    maxObservedTimeRef.current = 0;
    setMaxObservedTime(0);
    stallRetryCountRef.current = 0;
    setLoopAState(null);
    setLoopBState(null);
    setHasEnded(false);
    setAutoplayMutedFallback(false);
  }, [activeSrc]);

  // Reset per-element stream metadata on source change or manual/auto reload
  useEffect(() => {
    probingDurationRef.current = false;
    probedSrcRef.current = '';
    setDuration(0);
    setBufferedRanges([]);
    if (!pendingRestoreRef.current) {
      setCurrentTime(0);
    }
    // Reset Web Audio binding so new video element attaches cleanly if boosted
    if (mediaSourceVideoElRef.current && mediaSourceVideoElRef.current !== videoRef.current) {
      mediaSourceNodeRef.current = null;
      gainNodeRef.current = null;
      mediaSourceVideoElRef.current = null;
      setAudioBoost(1);
    }
  }, [activeSrc, reloadNonce]);

  // Clean autoplay with automatic muted fallback + Tap-to-Unmute prompt when browser blocks audio
  useEffect(() => {
    const v = videoRef.current;
    const key = `${activeSrc}-${reloadNonce}`;
    if (!v || !activeSrc || autoplayAttemptedKeyRef.current === key) return;
    autoplayAttemptedKeyRef.current = key;

    let cancelled = false;
    const startPlayback = async () => {
      try {
        v.volume = initialVolumeRef.current;
        v.muted = initialMutedRef.current;
        const p = v.play();
        if (p && typeof p.then === 'function') {
          await p;
        }
      } catch (err) {
        if (cancelled) return;
        const domErr = err as { name?: string; message?: string } | undefined;
        const isNotAllowed =
          domErr?.name === 'NotAllowedError' ||
          /not allowed|user didn'?t interact|autoplay/i.test(domErr?.message || '');
        if (isNotAllowed) {
          v.muted = true;
          setIsMuted(true);
          setAutoplayMutedFallback(true);
          try {
            await v.play();
          } catch {
            // Even muted autoplay blocked; user can tap Play
          }
        }
      }
    };

    void startPlayback();
    return () => {
      cancelled = true;
    };
  }, [activeSrc, reloadNonce]);

  // Track real browser offline/online state
  useEffect(() => {
    const onOnline = () => {
      setIsOffline(false);
      const v = videoRef.current;
      if (v && errorMsg) {
        setErrorMsg(null);
        pendingRestoreRef.current = {
          time: currentTimeRef.current || 0,
          wasPlaying: true,
          rate: speed,
        };
        setIsBuffering(true);
        setReloadNonce((n) => n + 1);
      }
    };
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [errorMsg, speed]);

  const endHold2x = useCallback(() => {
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
  }, [speed]);

  // Save progress & release timers / hold-to-2x safely on blur, tab hide, or unmount
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'hidden') {
        endHold2x();
        void flushProgress(true);
      }
    };
    const onBlur = () => endHold2x();
    const onBeforeUnload = () => {
      void flushProgress(true);
    };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('blur', onBlur);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('beforeunload', onBeforeUnload);
      if (holdTimerRef.current) window.clearTimeout(holdTimerRef.current);
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
      if (singleTapTimerRef.current) window.clearTimeout(singleTapTimerRef.current);
      if (seekRippleTimerRef.current) window.clearTimeout(seekRippleTimerRef.current);
      if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
      if (stallTimerRef.current) window.clearTimeout(stallTimerRef.current);
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        void audioCtxRef.current.close().catch(() => {});
      }
      void flushProgress(true);
    };
  }, [flushProgress, endHold2x]);

  useEffect(() => {
    setIsFullscreen(isNativeFullscreen());
    const unsubFs = addFullscreenChangeListener(() => {
      setIsFullscreen(isNativeFullscreen());
    });
    const updateOrientation = () => {
      setIsLandscapeViewport(window.innerWidth > window.innerHeight && window.innerWidth >= 560);
    };
    updateOrientation();
    window.addEventListener('resize', updateOrientation);
    window.addEventListener('orientationchange', updateOrientation);
    return () => {
      unsubFs();
      window.removeEventListener('resize', updateOrientation);
      window.removeEventListener('orientationchange', updateOrientation);
    };
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      const actions = keyActionsRef.current;
      if (!videoRef.current || !actions) return;

      const lower = e.key.toLowerCase();
      if (e.key === 'Escape') {
        if (actions.closeOverlays()) {
          e.preventDefault();
        }
        return;
      }
      if (e.key === ' ' || lower === 'k') {
        e.preventDefault();
        actions.togglePlayPause();
      } else if (e.key === 'ArrowLeft' || lower === 'j') {
        e.preventDefault();
        actions.seekBy(-10);
      } else if (e.key === 'ArrowRight' || lower === 'l') {
        e.preventDefault();
        actions.seekBy(10);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        actions.adjustVolume(0.05);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        actions.adjustVolume(-0.05);
      } else if (lower === 'm') {
        e.preventDefault();
        actions.toggleMute();
      } else if (lower === 'f') {
        e.preventDefault();
        void actions.toggleFullscreen();
      } else if (lower === 'p' && !e.shiftKey) {
        e.preventDefault();
        void actions.togglePip();
      } else if (e.key === '>' || (e.shiftKey && e.key === '.')) {
        e.preventDefault();
        actions.cycleSpeed(1);
      } else if (e.key === '<' || (e.shiftKey && e.key === ',')) {
        e.preventDefault();
        actions.cycleSpeed(-1);
      } else if (e.shiftKey && lower === 'n') {
        e.preventDefault();
        actions.jumpChapter(1);
      } else if (e.shiftKey && lower === 'p') {
        e.preventDefault();
        actions.jumpChapter(-1);
      } else if (lower === 'a' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        actions.setLoopA();
      } else if (lower === 'b' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        actions.setLoopB();
      } else if (lower === 'z' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        actions.toggleFitMode();
      } else if (lower === 's' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        actions.captureFrame();
      } else if (lower === 'c' && !e.ctrlKey && !e.metaKey && actions.toggleComments) {
        e.preventDefault();
        actions.toggleComments();
      } else if (e.key === '?') {
        e.preventDefault();
        actions.toggleShortcuts();
      } else if (/^[0-9]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const dur = effectiveDurationRef.current;
        if (dur > 0) {
          e.preventDefault();
          actions.seekTo((Number(e.key) / 10) * dur);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const togglePlayPause = () => {
    const v = videoRef.current;
    if (!v || errorMsg) return;
    if (hasEnded) {
      try {
        v.currentTime = 0;
      } catch {}
      setCurrentTime(0);
      setHasEnded(false);
    }
    if (v.paused) {
      v.play()
        .then(() => showHud('Playing'))
        .catch(() => {
          setErrorMsg('Playback could not start. Tap retry or check your connection.');
        });
    } else {
      v.pause();
      showHud('Paused');
    }
    revealControls();
  };

  const triggerSeekRipple = (side: 'left' | 'right', stepSec: number) => {
    setSeekRipple((prev) => {
      const sameSide = prev && prev.side === side;
      return {
        side,
        totalSec: sameSide ? prev.totalSec + stepSec : stepSec,
        seq: (prev?.seq || 0) + 1,
      };
    });
    if (seekRippleTimerRef.current) window.clearTimeout(seekRippleTimerRef.current);
    seekRippleTimerRef.current = window.setTimeout(() => setSeekRipple(null), 650);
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
    const baseTime = pendingRestoreRef.current ? pendingRestoreRef.current.time : v.currentTime;
    const next = Math.max(0, Math.min(maxD, baseTime + deltaSec));
    if (v.readyState < 1) {
      pendingRestoreRef.current = { time: next, wasPlaying: !v.paused, rate: speed };
    } else {
      try {
        v.currentTime = next;
      } catch {}
    }
    lastPlayTimeRef.current = next;
    playSegmentStartRef.current = v.paused ? null : next;
    setCurrentTime(next);
    setHasEnded(false);
    onTimeChange?.(next);
    triggerSeekRipple(deltaSec < 0 ? 'left' : 'right', Math.abs(deltaSec));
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
    if (v.readyState < 1) {
      pendingRestoreRef.current = { time: clamped, wasPlaying: !v.paused, rate: speed };
    } else {
      try {
        v.currentTime = clamped;
      } catch {}
    }
    lastPlayTimeRef.current = clamped;
    playSegmentStartRef.current = v.paused ? null : clamped;
    setCurrentTime(clamped);
    setHasEnded(false);
    onTimeChange?.(clamped);
    revealControls();
  };

  const resumeSuspendedAudioContext = async () => {
    try {
      if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
        await audioCtxRef.current.resume().catch(() => {});
      } else if (!audioCtxRef.current) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          await ctx.resume().catch(() => {});
          audioCtxRef.current = ctx;
        }
      }
    } catch {}
  };

  const handleTapToUnmute = async () => {
    const v = videoRef.current;
    if (v) {
      v.muted = false;
      v.volume = 1.0;
    }
    setIsMuted(false);
    setVolume(1.0);
    setAutoplayMutedFallback(false);
    await resumeSuspendedAudioContext();
    if (v && v.paused && !errorMsg) {
      void v.play().catch(() => {});
    }
    try {
      localStorage.setItem('edunova_player_muted', '0');
      localStorage.setItem('edunova_player_volume', '1');
    } catch {}
    showHud('Audio Unmuted');
  };

  const toggleMute = () => {
    const v = videoRef.current;
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    if (!nextMuted) {
      setAutoplayMutedFallback(false);
      void resumeSuspendedAudioContext();
    }
    if (v) v.muted = nextMuted;
    try {
      localStorage.setItem('edunova_player_muted', nextMuted ? '1' : '0');
    } catch {}
    showHud(nextMuted ? 'Muted' : `Volume ${Math.round((volume || 1) * 100)}%`);
  };

  const handleVolumeChange = (nextVol: number, withHud = false) => {
    const clamped = Math.round(Math.max(0, Math.min(1, nextVol)) * 100) / 100;
    setVolume(clamped);
    const shouldMute = clamped === 0;
    setIsMuted(shouldMute);
    if (!shouldMute) {
      setAutoplayMutedFallback(false);
      void resumeSuspendedAudioContext();
    }
    if (videoRef.current) {
      videoRef.current.volume = clamped;
      videoRef.current.muted = shouldMute;
    }
    try {
      localStorage.setItem('edunova_player_volume', String(clamped));
      localStorage.setItem('edunova_player_muted', shouldMute ? '1' : '0');
    } catch {}
    if (withHud) {
      showHud(shouldMute ? 'Muted' : `Volume ${Math.round(clamped * 100)}%`);
    }
  };

  const handleSpeedSelect = (rate: number, closeMenu = true) => {
    setSpeed(rate);
    prevSpeedBeforeHoldRef.current = rate;
    if (videoRef.current) videoRef.current.playbackRate = rate;
    try {
      localStorage.setItem('edunova_player_speed_v1', String(rate));
    } catch {}
    if (closeMenu) setSettingsOpen('none');
    showHud(rate === 1 ? '1x Normal' : `${rate}x speed`);
    revealControls();
  };

  const cycleSpeed = (dir: -1 | 1) => {
    const idx = SPEED_OPTIONS.indexOf(speed);
    const safeIdx = idx === -1 ? SPEED_OPTIONS.indexOf(1) : idx;
    const nextIdx = Math.max(0, Math.min(SPEED_OPTIONS.length - 1, safeIdx + dir));
    if (nextIdx !== safeIdx) {
      handleSpeedSelect(SPEED_OPTIONS[nextIdx], false);
    }
  };

  const handleQualitySelect = (label: string) => {
    const v = videoRef.current;
    if (v && qualitySources.length > 0 && label !== selectedQuality) {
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
    showHud(`Quality: ${label === 'auto' ? sourceResolution || 'Auto' : label}`);
    revealControls();
  };

  const jumpChapter = (dir: -1 | 1) => {
    if (sortedChapters.length === 0) return;
    const t = currentTimeRef.current;
    if (dir === 1) {
      const next = sortedChapters.find((c) => c.timeSec > t + 1.5);
      if (next) {
        seekTo(next.timeSec);
        showHud(`Chapter: ${next.label}`);
      }
    } else {
      const prevs = sortedChapters.filter((c) => c.timeSec < t - 2.5);
      const target = prevs[prevs.length - 1] || sortedChapters[0];
      if (target) {
        seekTo(target.timeSec);
        showHud(`Chapter: ${target.label}`);
      }
    }
  };

  const setLoopA = () => {
    const t = currentTimeRef.current;
    setLoopAState(t);
    if (loopBRef.current !== null && loopBRef.current <= t + 0.5) {
      setLoopBState(null);
    }
    showHud(`Loop A: ${formatVideoTime(t)}`);
    revealControls();
  };

  const setLoopB = () => {
    const t = currentTimeRef.current;
    if (loopARef.current === null) {
      setLoopAState(Math.max(0, t - 5));
      setLoopBState(t);
      showHud(`Loop ${formatVideoTime(Math.max(0, t - 5))} – ${formatVideoTime(t)}`);
      revealControls();
      return;
    }
    if (t <= loopARef.current + 0.5) {
      showHud('Point B must be after Point A');
      return;
    }
    setLoopBState(t);
    showHud(`Loop ${formatVideoTime(loopARef.current)} – ${formatVideoTime(t)}`);
    revealControls();
  };

  const clearLoop = () => {
    setLoopAState(null);
    setLoopBState(null);
    showHud('Loop cleared');
  };

  const toggleFitMode = () => {
    setFitMode((cur) => {
      const next = cur === 'contain' ? 'cover' : 'contain';
      try {
        localStorage.setItem('edunova_player_fit_v1', next);
      } catch {}
      showHud(next === 'cover' ? 'Zoomed to fill' : 'Fit to screen');
      return next;
    });
    revealControls();
  };

  const toggleTimeDisplay = () => {
    setShowRemaining((cur) => {
      const next = !cur;
      try {
        localStorage.setItem('edunova_player_time_mode', next ? 'remaining' : 'elapsed');
      } catch {}
      return next;
    });
  };

  const captureFrame = () => {
    const v = videoRef.current;
    if (!v || v.videoWidth === 0 || v.videoHeight === 0) {
      showHud('Wait for video frame to load');
      return;
    }
    try {
      const canvas = document.createElement('canvas');
      canvas.width = v.videoWidth;
      canvas.height = v.videoHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        showHud('Screenshot unavailable');
        return;
      }
      ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = dataUrl;
      const stamp = formatVideoTime(v.currentTime).replace(/:/g, '-');
      a.download = `${sanitizeFilename(title)}-${stamp}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      showHud('Frame saved');
    } catch {
      showHud('Cannot capture protected stream');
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
    const v = videoRef.current as
      | (HTMLVideoElement & { requestPictureInPicture?: () => Promise<unknown> })
      | null;
    if (!v || !supportsPip) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (typeof v.requestPictureInPicture === 'function') {
        await v.requestPictureInPicture();
      }
    } catch {
      showHud('Picture in picture unavailable');
    }
  };

  const closeOverlays = (): boolean => {
    if (showShortcuts) {
      setShowShortcuts(false);
      return true;
    }
    if (settingsOpen !== 'none') {
      setSettingsOpen('none');
      return true;
    }
    if (menuOpen) {
      setMenuOpen(false);
      return true;
    }
    if (fullscreenDrawerContent && onCloseFullscreenDrawer) {
      onCloseFullscreenDrawer();
      return true;
    }
    return false;
  };

  // Timeline scrubbing (pointer capture + commit on release)
  const computeScrubFromClientX = (clientX: number, target: HTMLDivElement) => {
    const rect = target.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const dur = effectiveDuration > 0 ? effectiveDuration : readFiniteDuration(videoRef.current);
    return { pct, sec: dur > 0 ? pct * dur : 0, dur };
  };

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
    if (e.pointerType !== 'mouse') {
      setHoverTime(null);
    }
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

  const handleScrubberKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      e.stopPropagation();
      seekBy(-5);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      e.stopPropagation();
      seekBy(5);
    } else if (e.key === 'Home') {
      e.preventDefault();
      e.stopPropagation();
      seekTo(0);
    } else if (e.key === 'End' && effectiveDuration > 0) {
      e.preventDefault();
      e.stopPropagation();
      seekTo(effectiveDuration);
    }
  };

  // Hold anywhere = 2x speed, OR fullscreen right-edge vertical touch swipe = volume
  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest('button, input, [data-player-control]')) return;

    if (isFullscreen && e.pointerType === 'touch' && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      if (e.clientX - rect.left > rect.width * 0.72) {
        volSwipeRef.current = {
          active: true,
          pointerId: e.pointerId,
          startY: e.clientY,
          startVol: isMuted ? 0 : volume,
          moved: false,
        };
      }
    }

    if (holdTimerRef.current) window.clearTimeout(holdTimerRef.current);
    suppressClickAfterHoldRef.current = false;
    holdTimerRef.current = window.setTimeout(() => {
      if (volSwipeRef.current?.moved) return;
      const v = videoRef.current;
      if (!v || v.paused || errorMsg) return;
      isHolding2xRef.current = true;
      prevSpeedBeforeHoldRef.current = v.playbackRate || speed;
      v.playbackRate = 2;
      setIsHolding2x(true);
      suppressClickAfterHoldRef.current = true;
    }, 320);
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isPlaying && e.pointerType === 'mouse') {
      revealControls();
    }
    const swipe = volSwipeRef.current;
    if (swipe?.active && swipe.pointerId === e.pointerId) {
      const dy = swipe.startY - e.clientY;
      if (Math.abs(dy) > 16) {
        swipe.moved = true;
        suppressClickAfterHoldRef.current = true;
        if (holdTimerRef.current) {
          window.clearTimeout(holdTimerRef.current);
          holdTimerRef.current = null;
        }
        const delta = dy / 180;
        handleVolumeChange(swipe.startVol + delta, true);
      }
    }
  };

  const handleStagePointerUp = () => {
    if (volSwipeRef.current) {
      volSwipeRef.current = null;
    }
    endHold2x();
  };

  const handleStageWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!isFullscreen) return;
    const target = e.target as HTMLElement;
    if (target.closest('[data-player-control], aside')) return;
    e.preventDefault();
    const step = e.deltaY < 0 ? 0.05 : -0.05;
    handleVolumeChange((isMuted ? 0 : volume) + step, true);
  };

  keyActionsRef.current = {
    togglePlayPause,
    seekBy,
    seekTo,
    toggleMute,
    adjustVolume: (delta) => handleVolumeChange((isMuted ? 0 : volume) + delta, true),
    toggleFullscreen,
    togglePip,
    cycleSpeed,
    jumpChapter,
    setLoopA,
    setLoopB,
    toggleFitMode,
    captureFrame,
    toggleShortcuts: () => setShowShortcuts((s) => !s),
    closeOverlays,
    toggleComments: onToggleComments,
  };

  // Single-tap toggles controls smoothly; double-tap left/right seeks ±10s
  const handleStageTap = (e: React.MouseEvent<HTMLDivElement>) => {
    if (suppressClickAfterHoldRef.current) {
      suppressClickAfterHoldRef.current = false;
      return;
    }
    const target = e.target as HTMLElement;
    if (target.closest('button, input, aside, [data-player-control]')) return;
    if (settingsOpen !== 'none' || menuOpen || showShortcuts) {
      setSettingsOpen('none');
      setMenuOpen(false);
      setShowShortcuts(false);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
    const side: 'left' | 'right' = relX < 0.5 ? 'left' : 'right';
    const now = Date.now();
    if (now - lastTapRef.current.time < 280 && lastTapRef.current.side === side) {
      if (singleTapTimerRef.current) {
        window.clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      seekBy(side === 'left' ? -10 : 10);
      lastTapRef.current = { time: now, side };
      return;
    }
    lastTapRef.current = { time: now, side };
    if (singleTapTimerRef.current) window.clearTimeout(singleTapTimerRef.current);
    singleTapTimerRef.current = window.setTimeout(() => {
      singleTapTimerRef.current = null;
      setControlsVisible((prev) => {
        const next = !prev;
        if (next) {
          scheduleAutoHide();
        } else if (hideTimerRef.current) {
          window.clearTimeout(hideTimerRef.current);
          hideTimerRef.current = null;
        }
        return next;
      });
    }, 220);
  };

  const handleResume = () => {
    if (!resumeRecord || !videoRef.current) return;
    seekTo(resumeRecord.positionSec);
    setShowResumeBanner(false);
    videoRef.current.play().catch(() => {});
  };

  const progressPct = effectiveDuration > 0 ? Math.min(100, (currentTime / effectiveDuration) * 100) : 0;
  const loopAPct =
    loopA !== null && effectiveDuration > 0 ? Math.max(0, Math.min(100, (loopA / effectiveDuration) * 100)) : null;
  const loopBPct =
    loopB !== null && effectiveDuration > 0 ? Math.max(0, Math.min(100, (loopB / effectiveDuration) * 100)) : null;
  const hasActiveLoop = loopA !== null || loopB !== null;
  const chromeShown =
    controlsVisible || isDraggingScrub || settingsOpen !== 'none' || menuOpen || showShortcuts;

  const remainingSec = effectiveDuration > 0 ? Math.max(0, effectiveDuration - currentTime) : 0;
  const primaryTimeLabel =
    showRemaining && effectiveDuration > 0
      ? `-${formatVideoTime(remainingSec)}`
      : formatVideoTime(currentTime);

  const VolumeIcon = isMuted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;

  const drawerVisible = Boolean((isFullscreen || isLandscapeViewport) && fullscreenDrawerContent);

  return (
    <div
      ref={containerRef}
      className={`relative w-full bg-black overflow-hidden select-none group flex flex-row ${
        isFullscreen
          ? 'h-full w-full rounded-none'
          : 'aspect-video rounded-none sm:rounded-2xl shadow-[0_24px_60px_-20px_rgba(2,6,23,0.75)] ring-1 ring-white/10'
      }`}
      aria-label={`Video player: ${title}`}
    >
      {/* Main Interactive Video Stage */}
      <div
        onClick={handleStageTap}
        onPointerDown={handleStagePointerDown}
        onPointerMove={handleStagePointerMove}
        onPointerUp={handleStagePointerUp}
        onPointerCancel={handleStagePointerUp}
        onPointerLeave={handleStagePointerUp}
        onWheel={handleStageWheel}
        className="relative flex-1 min-w-0 h-full bg-black overflow-hidden"
      >
      <video
        key={`${activeSrc}-${reloadNonce}`}
        ref={videoRef}
        src={activeSrc}
        poster={poster}
        playsInline
        preload={
          activeSrc.includes('.webm') || activeSrc.includes('live_recordings') || activeSrc.includes('recordings')
            ? 'auto'
            : 'metadata'
        }
        className={`w-full h-full bg-black transition-[object-fit] duration-150 ${
          fitMode === 'cover' ? 'object-cover' : 'object-contain'
        }`}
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
          const dur = syncDurationFromVideo(v) || effectiveDurationRef.current;
          if (dur > 0) setBufferedRanges(readBufferedRanges(v, dur));
        }}
        onPlay={(e) => {
          setIsPlaying(true);
          setHasEnded(false);
          setIsBuffering(false);
          if (stallTimerRef.current) {
            window.clearTimeout(stallTimerRef.current);
            stallTimerRef.current = null;
          }
          playSegmentStartRef.current = e.currentTarget.currentTime;
          lastPlayTimeRef.current = e.currentTarget.currentTime;
          scheduleAutoHide();
        }}
        onPause={(e) => {
          setIsPlaying(false);
          endHold2x();
          if (stallTimerRef.current) {
            window.clearTimeout(stallTimerRef.current);
            stallTimerRef.current = null;
          }
          setControlsVisible(true);
          // Retry WebM Infinity duration probe if skipped while playing earlier
          const v = e.currentTarget;
          if (!Number.isFinite(v.duration) && effectiveDurationRef.current <= 0) {
            runWebmDurationProbe(v, `${activeSrc}-${reloadNonce}`);
          }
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
          if (!v || v.paused || v.readyState >= 3) return;
          setIsBuffering(true);
          if (stallTimerRef.current) window.clearTimeout(stallTimerRef.current);
          stallTimerRef.current = window.setTimeout(() => {
            const curr = videoRef.current;
            if (!curr || curr.paused || curr.readyState >= 3) return;
            // First try a gentle nudge + play so buffered media doesn't get wiped unnecessarily
            if (stallRetryCountRef.current === 0) {
              stallRetryCountRef.current = 1;
              try {
                const dur = readFiniteDuration(curr) || effectiveDurationRef.current;
                if (dur > 0 && curr.currentTime + 0.15 < dur) {
                  curr.currentTime = curr.currentTime + 0.05;
                }
              } catch {}
              curr.play().catch(() => {});
              return;
            }
            if (stallRetryCountRef.current < MAX_STALL_AUTO_RETRIES) {
              stallRetryCountRef.current += 1;
              pendingRestoreRef.current = {
                time: curr.currentTime || 0,
                wasPlaying: true,
                rate: speed,
              };
              setReloadNonce((n) => n + 1);
            } else {
              setIsBuffering(false);
              setErrorMsg('Connection stalled. Tap retry to resume where you left off.');
            }
          }, 5500);
        }}
        onPlaying={() => {
          setIsBuffering(false);
          stallRetryCountRef.current = 0;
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
            if (Math.floor(nowT) > Math.floor(maxObservedTime)) {
              setMaxObservedTime(nowT);
            }
          }

          // Smooth A–B segment looping
          if (
            !isDraggingScrubRef.current &&
            loopARef.current !== null &&
            loopBRef.current !== null &&
            loopBRef.current > loopARef.current + 0.4 &&
            nowT >= loopBRef.current
          ) {
            try {
              v.currentTime = loopARef.current;
            } catch {}
            setCurrentTime(loopARef.current);
            lastPlayTimeRef.current = loopARef.current;
            playSegmentStartRef.current = v.paused ? null : loopARef.current;
            return;
          }

          // Never overwrite user's active scrubber preview while dragging
          if (!isDraggingScrubRef.current) {
            setCurrentTime(nowT);
            onTimeChange?.(nowT);
          }

          const dur = syncDurationFromVideo(v) || effectiveDurationRef.current;
          if (dur > 0) setBufferedRanges(readBufferedRanges(v, dur));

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
          setHasEnded(true);
          endHold2x();
          setControlsVisible(true);
          void flushProgress(true);
        }}
        onError={() => {
          setIsBuffering(false);
          setIsPlaying(false);
          setErrorMsg(
            isOffline
              ? 'You appear to be offline. Playback will resume when connected.'
              : 'Unable to stream this lecture right now.'
          );
        }}
      />

      {/* Hold-to-2x Speed Indicator */}
      {isHolding2x && (
        <div className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 z-30 px-3 py-1 rounded-md bg-black/80 border border-amber-300/40 text-amber-200 text-xs font-semibold tracking-wide inline-flex items-center gap-1.5 shadow-xl">
          <span>2x</span>
          <FastForward className="w-3.5 h-3.5 fill-current" />
        </div>
      )}

      {/* Transient HUD Feedback */}
      {hudNotice && !isHolding2x && (
        <div
          key={hudNotice.key}
          className="pointer-events-none absolute top-14 left-1/2 -translate-x-1/2 z-30 px-3.5 py-1.5 rounded-md bg-black/82 border border-white/15 text-white text-xs font-semibold tabular-nums shadow-xl"
        >
          {hudNotice.text}
        </div>
      )}

      {/* Top Gradient Scrim Bar */}
      <div
        data-player-control
        className={`absolute inset-x-0 top-0 z-20 px-2.5 sm:px-4 pt-2.5 pb-10 bg-gradient-to-b from-black/85 via-black/40 to-transparent flex items-center justify-between gap-2 transition-all duration-300 ease-out ${
          chromeShown
            ? 'translate-y-0 opacity-100 visible pointer-events-auto'
            : '-translate-y-[120%] opacity-0 invisible pointer-events-none'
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
              className="w-10 h-10 rounded-full hover:bg-white/15 flex items-center justify-center text-white cursor-pointer shrink-0 transition-colors active:scale-95"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <div className="min-w-0">
            {isFullscreen && (
              <p className="text-xs sm:text-sm font-semibold text-white truncate max-w-[56vw] drop-shadow">
                {title}
              </p>
            )}
            {(isFullscreen ? subtitle || activeCurrentChapter?.label : activeCurrentChapter?.label) && (
              <p className="text-[11px] text-white/80 truncate max-w-[52vw]">
                {isFullscreen
                  ? activeCurrentChapter?.label || subtitle
                  : activeCurrentChapter?.label}
              </p>
            )}
          </div>
        </div>

        <div className="relative flex items-center gap-2.5 shrink-0">
          {hasActiveLoop && (
            <button
              type="button"
              onClick={clearLoop}
              title="Clear A–B loop"
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-300 hover:text-amber-200 tabular-nums cursor-pointer"
            >
              <Repeat className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                {loopA !== null ? formatVideoTime(loopA) : 'A'}–{loopB !== null ? formatVideoTime(loopB) : '…'}
              </span>
              <X className="w-3 h-3" />
            </button>
          )}

          {watchedStatus === 'watched' && (
            <span className="hidden sm:inline-flex items-center gap-1 text-emerald-300 text-[11px] font-semibold">
              <Check className="w-3.5 h-3.5" />
              <span>Watched</span>
            </span>
          )}

          <button
            type="button"
            onClick={() => {
              setMenuOpen((o) => !o);
              setSettingsOpen('none');
              setShowShortcuts(false);
            }}
            aria-label="More options"
            className="w-10 h-10 rounded-full hover:bg-white/15 flex items-center justify-center text-white cursor-pointer transition-colors active:scale-95"
          >
            <MoreVertical className="w-5 h-5" />
          </button>

          {menuOpen && (
            <div className="absolute top-11 right-0 w-56 max-h-[min(62dvh,300px)] overflow-y-auto overscroll-contain rounded-xl bg-neutral-950/95 backdrop-blur-xl border border-white/15 shadow-2xl text-xs text-slate-100 z-40 py-1">
              {onToggleDetails && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onToggleDetails();
                  }}
                  className="w-full px-3.5 py-2.5 flex items-center gap-2.5 hover:bg-white/10 cursor-pointer transition-colors text-left"
                >
                  <Info className="w-4 h-4 text-slate-300 shrink-0" />
                  <span>Lecture details</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  seekTo(0);
                }}
                className="w-full px-3.5 py-2.5 flex items-center gap-2.5 hover:bg-white/10 cursor-pointer transition-colors text-left"
              >
                <RotateCcw className="w-4 h-4 text-slate-300 shrink-0" />
                <span>Restart from beginning</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  if (loopA === null) setLoopA();
                  else if (loopB === null) setLoopB();
                  else clearLoop();
                }}
                className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 hover:bg-white/10 cursor-pointer transition-colors text-left"
              >
                <span className="flex items-center gap-2.5">
                  <Repeat className={`w-4 h-4 shrink-0 ${hasActiveLoop ? 'text-amber-300' : 'text-slate-300'}`} />
                  <span>
                    {loopA === null
                      ? 'Set loop start (A)'
                      : loopB === null
                      ? 'Set loop end (B)'
                      : 'Clear A–B loop'}
                  </span>
                </span>
                <span className="text-[10px] text-slate-400 font-mono">
                  {loopA === null ? 'A' : loopB === null ? 'B' : '×'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  captureFrame();
                }}
                className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 hover:bg-white/10 cursor-pointer transition-colors text-left"
              >
                <span className="flex items-center gap-2.5">
                  <Camera className="w-4 h-4 text-slate-300 shrink-0" />
                  <span>Save frame snapshot</span>
                </span>
                <span className="text-[10px] text-slate-400 font-mono">S</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  toggleFitMode();
                }}
                className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 hover:bg-white/10 cursor-pointer transition-colors text-left"
              >
                <span className="flex items-center gap-2.5">
                  <Scan className="w-4 h-4 text-slate-300 shrink-0" />
                  <span>{fitMode === 'cover' ? 'Fit to screen' : 'Fill / Zoom video'}</span>
                </span>
                <span className="text-[10px] text-slate-400 font-mono">Z</span>
              </button>
              {supportsPip && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    void togglePip();
                  }}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 hover:bg-white/10 cursor-pointer transition-colors text-left"
                >
                  <span className="flex items-center gap-2.5">
                    <PictureInPicture2 className="w-4 h-4 text-slate-300 shrink-0" />
                    <span>Picture in picture</span>
                  </span>
                  <span className="text-[10px] text-slate-400 font-mono">P</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setShowShortcuts(true);
                }}
                className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 border-t border-white/10 mt-1 hover:bg-white/10 cursor-pointer transition-colors text-left"
              >
                <span className="flex items-center gap-2.5">
                  <Keyboard className="w-4 h-4 text-slate-300 shrink-0" />
                  <span>Keyboard shortcuts</span>
                </span>
                <span className="text-[10px] text-slate-400 font-mono">?</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Cumulative Double-Tap Seek Ripples */}
      {seekRipple && (
        <div
          key={seekRipple.seq}
          className={`pointer-events-none absolute inset-y-0 w-1/3 flex items-center justify-center bg-white/10 transition-opacity ${
            seekRipple.side === 'left' ? 'left-0 rounded-r-full' : 'right-0 rounded-l-full'
          }`}
        >
          <div className="flex flex-col items-center text-white drop-shadow-md">
            {seekRipple.side === 'left' ? (
              <RotateCcw className="w-8 h-8 mb-1" />
            ) : (
              <RotateCw className="w-8 h-8 mb-1" />
            )}
            <span className="text-xs font-bold tabular-nums">
              {seekRipple.side === 'left' ? `-${seekRipple.totalSec}s` : `+${seekRipple.totalSec}s`}
            </span>
          </div>
        </div>
      )}

      {/* Buffering / Offline Spinner */}
      {isBuffering && !errorMsg && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/25">
          <Loader2 className="w-10 h-10 text-white/90 animate-spin drop-shadow-lg" />
          {isOffline && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-200 bg-black/75 px-3 py-1 rounded-md">
              <WifiOff className="w-3.5 h-3.5" />
              Offline — waiting to reconnect
            </span>
          )}
        </div>
      )}

      {/* Error Recovery Overlay */}
      {errorMsg && (
        <div
          data-player-control
          className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 p-6 text-center bg-neutral-950/92 text-slate-100"
        >
          {isOffline ? (
            <WifiOff className="w-9 h-9 text-amber-400" />
          ) : (
            <AlertCircle className="w-9 h-9 text-rose-400" />
          )}
          <p className="text-sm font-semibold max-w-xs">{errorMsg}</p>
          <button
            type="button"
            onClick={() => {
              stallRetryCountRef.current = 0;
              pendingRestoreRef.current = {
                time: currentTimeRef.current || 0,
                wasPlaying: true,
                rate: speed,
              };
              setErrorMsg(null);
              setIsBuffering(true);
              setReloadNonce((n) => n + 1);
            }}
            className="h-10 px-5 rounded-lg bg-sky-500 hover:bg-sky-400 text-neutral-950 text-xs font-bold inline-flex items-center gap-2 cursor-pointer transition-colors"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Retry Playback</span>
          </button>
        </div>
      )}

      {/* Resume Watching Banner */}
      {showResumeBanner && resumeRecord && !errorMsg && (
        <div
          data-player-control
          className="absolute top-14 left-3 right-3 sm:right-auto z-20 flex flex-wrap items-center gap-2 px-3 py-2 rounded-lg bg-neutral-950/90 border border-white/15 text-white shadow-2xl"
        >
          <BookmarkCheck className="w-4 h-4 text-sky-400 shrink-0" />
          <span className="text-xs font-medium">
            Resume from <strong className="tabular-nums">{formatVideoTime(resumeRecord.positionSec)}</strong>
          </span>
          <button
            type="button"
            onClick={handleResume}
            className="h-7 px-3 rounded-md bg-sky-500 hover:bg-sky-400 text-neutral-950 text-[11px] font-bold cursor-pointer transition-colors"
          >
            Resume
          </button>
          <button
            type="button"
            onClick={() => setShowResumeBanner(false)}
            className="h-7 px-1.5 rounded-md text-slate-300 hover:text-white text-[11px] cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Prominent Tap to Unmute Overlay when browser blocked unmuted autoplay */}
      {autoplayMutedFallback && !errorMsg && (
        <button
          type="button"
          data-player-control
          onClick={(e) => {
            e.stopPropagation();
            void handleTapToUnmute();
          }}
          className="absolute top-14 left-1/2 -translate-x-1/2 z-30 min-h-[40px] px-4 rounded-full bg-amber-400 hover:bg-amber-300 text-neutral-950 font-bold text-xs sm:text-sm inline-flex items-center gap-2 shadow-[0_10px_30px_rgba(0,0,0,0.6)] border border-white/40 cursor-pointer active:scale-95 transition-colors whitespace-nowrap"
        >
          <VolumeX className="w-4 h-4 shrink-0" />
          <span>Tap to Unmute</span>
        </button>
      )}

      {/* Center Play / Replay Button */}
      {!isPlaying && !isBuffering && !errorMsg && !showShortcuts && (
        <button
          type="button"
          data-player-control
          onClick={togglePlayPause}
          aria-label={hasEnded ? 'Replay lecture' : 'Play lecture'}
          className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 w-16 h-16 sm:w-18 sm:h-18 rounded-full bg-black/60 hover:bg-sky-500/90 border border-white/30 text-white flex items-center justify-center shadow-[0_12px_40px_rgba(0,0,0,0.65)] transition-all duration-150 active:scale-95 cursor-pointer"
        >
          {hasEnded ? (
            <RotateCcw className="w-7 h-7 sm:w-8 sm:h-8" />
          ) : (
            <Play className="w-7 h-7 sm:w-8 sm:h-8 fill-current ml-0.5" />
          )}
        </button>
      )}

      {/* Keyboard Shortcuts Overlay */}
      {showShortcuts && (
        <div
          data-player-control
          className="absolute inset-0 z-40 bg-black/88 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setShowShortcuts(false)}
        >
          <div
            className="w-full max-w-md max-h-[85%] overflow-y-auto rounded-xl bg-neutral-950 border border-white/15 p-4 text-xs text-slate-100 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2.5 mb-2.5 border-b border-white/10">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Keyboard className="w-4 h-4 text-sky-400" />
                Keyboard Shortcuts
              </h3>
              <button
                type="button"
                onClick={() => setShowShortcuts(false)}
                aria-label="Close shortcuts"
                className="w-7 h-7 rounded-md hover:bg-white/10 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2">
              {[
                ['Space / K', 'Play / Pause'],
                ['← / J', 'Back 10s'],
                ['→ / L', 'Forward 10s'],
                ['↑ / ↓', 'Volume ±5%'],
                ['M', 'Mute / Unmute'],
                ['F', 'Fullscreen'],
                ['< / >', 'Decrease / Increase speed'],
                ['0 – 9', 'Jump to 0% – 90%'],
                ['A / B', 'Set loop start / end'],
                ['Z', 'Fit / Zoom video'],
                ['S', 'Save frame snapshot'],
                ['P', 'Picture in picture'],
                ['Shift + P / N', 'Prev / Next chapter'],
                ['C', 'Toggle comments'],
              ].map(([key, label]) => (
                <div key={key} className="flex items-center justify-between gap-2 py-0.5">
                  <span className="text-slate-300">{label}</span>
                  <kbd className="px-1.5 py-0.5 rounded bg-white/10 border border-white/15 font-mono text-[10px] text-white shrink-0">
                    {key}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Clean Full-Width Bottom Cinema Scrim & Controls */}
      <div
        data-player-control
        className={`absolute inset-x-0 bottom-0 z-20 px-2.5 sm:px-4 pt-8 pb-2 sm:pb-2.5 bg-gradient-to-t from-black/92 via-black/60 to-transparent transition-all duration-300 ease-out ${
          chromeShown
            ? 'translate-y-0 opacity-100 visible pointer-events-auto'
            : 'translate-y-[120%] opacity-0 invisible pointer-events-none'
        }`}
      >
        {/* Interactive Timeline Scrubber */}
        <div
          ref={scrubberRef}
          role="slider"
          aria-label="Recording timeline scrubber"
          aria-valuemin={0}
          aria-valuemax={Math.round(effectiveDuration)}
          aria-valuenow={Math.round(currentTime)}
          aria-valuetext={`${formatVideoTime(currentTime)} of ${
            effectiveDuration > 0 ? formatVideoTime(effectiveDuration) : 'unknown duration'
          }`}
          tabIndex={0}
          onKeyDown={handleScrubberKeyDown}
          className="relative h-7 flex items-center cursor-pointer group/seek touch-none focus:outline-none focus-visible:ring-1 focus-visible:ring-sky-400 rounded"
          onPointerDown={handleScrubberPointerDown}
          onPointerMove={handleScrubberPointerMove}
          onPointerUp={handleScrubberPointerUp}
          onPointerCancel={handleScrubberPointerUp}
          onMouseLeave={() => {
            if (!isDraggingScrubRef.current) setHoverTime(null);
          }}
        >
          {/* Hover Timestamp + Chapter Tooltip */}
          {hoverTime !== null && effectiveDuration > 0 && (
            <div
              className="pointer-events-none absolute -top-9 -translate-x-1/2 px-2.5 py-1 rounded-md bg-black/92 border border-white/20 text-white shadow-xl z-30 flex items-center gap-1.5 whitespace-nowrap max-w-[220px]"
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

          {/* Track: base + multi-segment buffered + A–B loop + progress + hover cursor */}
          <div className="w-full h-1 group-hover/seek:h-1.5 rounded-full bg-white/25 overflow-hidden transition-[height] duration-150 relative">
            {bufferedRanges.map((r, idx) => (
              <div
                key={idx}
                className="absolute inset-y-0 bg-white/35"
                style={{ left: `${r.start}%`, width: `${Math.max(0.4, r.end - r.start)}%` }}
              />
            ))}

            {loopAPct !== null && loopBPct !== null && loopBPct > loopAPct && (
              <div
                className="absolute inset-y-0 bg-amber-400/55"
                style={{ left: `${loopAPct}%`, width: `${loopBPct - loopAPct}%` }}
              />
            )}

            <div
              className="absolute inset-y-0 left-0 bg-sky-400"
              style={{ width: `${progressPct}%` }}
            />

            {hoverTime !== null && effectiveDuration > 0 && (
              <div
                className="absolute inset-y-0 w-0.5 bg-white/90"
                style={{ left: `${hoverPct}%` }}
              />
            )}
          </div>

          {/* A / B loop boundary pins */}
          {loopAPct !== null && (
            <div
              className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-1.5 h-3.5 rounded-xs bg-amber-400 border border-black/80 z-10"
              style={{ left: `${loopAPct}%` }}
              title={`Loop start A: ${formatVideoTime(loopA || 0)}`}
            />
          )}
          {loopBPct !== null && (
            <div
              className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-1.5 h-3.5 rounded-xs bg-amber-400 border border-black/80 z-10"
              style={{ left: `${loopBPct}%` }}
              title={`Loop end B: ${formatVideoTime(loopB || 0)}`}
            />
          )}

          {/* Clickable chapter markers */}
          {effectiveDuration > 0 &&
            sortedChapters.map((ch) => {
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
                    showHud(`Chapter: ${ch.label}`);
                  }}
                  className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2 h-3 rounded-xs bg-white/90 hover:bg-sky-300 border border-black/70 z-10 cursor-pointer transition-transform hover:scale-125"
                  style={{ left: `${pct}%` }}
                />
              );
            })}

          {/* Scrub thumb (always visible while paused/dragging for easy mobile touch grabbing) */}
          <div
            className={`pointer-events-none absolute w-3.5 h-3.5 rounded-full bg-sky-400 ring-2 ring-white shadow-md -translate-x-1/2 transition-transform duration-100 ${
              isDraggingScrub
                ? 'scale-125'
                : !isPlaying
                ? 'scale-100'
                : 'scale-90 sm:scale-0 sm:group-hover/seek:scale-100'
            }`}
            style={{ left: `${progressPct}%` }}
          />
        </div>

        {/* Single Clean Control Row */}
        <div className="flex items-center justify-between gap-1.5 text-white mt-0.5">
          {/* Left: Play/Pause, Chapters, -10s, +10s, Volume, Timecode */}
          <div className="flex items-center gap-0.5 min-w-0">
            <button
              type="button"
              onClick={togglePlayPause}
              aria-label={isPlaying ? 'Pause' : hasEnded ? 'Replay' : 'Play'}
              className="w-10 h-10 flex items-center justify-center rounded-lg hover:bg-white/15 active:scale-95 cursor-pointer transition-colors shrink-0"
            >
              {isPlaying ? (
                <Pause className="w-5 h-5 fill-white" />
              ) : hasEnded ? (
                <RotateCcw className="w-4.5 h-4.5" />
              ) : (
                <Play className="w-5 h-5 fill-white ml-0.5" />
              )}
            </button>

            {sortedChapters.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => jumpChapter(-1)}
                  aria-label="Previous chapter"
                  title="Previous chapter (Shift+P)"
                  className="hidden md:flex w-9 h-10 items-center justify-center rounded-lg hover:bg-white/15 active:scale-95 cursor-pointer transition-colors shrink-0"
                >
                  <SkipBack className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => jumpChapter(1)}
                  aria-label="Next chapter"
                  title="Next chapter (Shift+N)"
                  className="hidden md:flex w-9 h-10 items-center justify-center rounded-lg hover:bg-white/15 active:scale-95 cursor-pointer transition-colors shrink-0"
                >
                  <SkipForward className="w-4 h-4" />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => seekBy(-10)}
              aria-label="Rewind 10 seconds"
              title="Rewind 10s (J)"
              className="w-9 h-10 flex items-center justify-center rounded-lg hover:bg-white/15 active:scale-95 cursor-pointer relative transition-colors shrink-0"
            >
              <RotateCcw className="w-4.5 h-4.5" />
              <span className="absolute text-[7px] font-black mt-0.5 tabular-nums">10</span>
            </button>

            <button
              type="button"
              onClick={() => seekBy(10)}
              aria-label="Forward 10 seconds"
              title="Forward 10s (L)"
              className="w-9 h-10 flex items-center justify-center rounded-lg hover:bg-white/15 active:scale-95 cursor-pointer relative transition-colors shrink-0"
            >
              <RotateCw className="w-4.5 h-4.5" />
              <span className="absolute text-[7px] font-black mt-0.5 tabular-nums">10</span>
            </button>

            <div className="relative flex items-center group/vol shrink-0">
              <button
                type="button"
                onClick={toggleMute}
                aria-label={isMuted ? 'Unmute' : 'Mute'}
                title={isMuted ? 'Unmute (M)' : 'Mute (M)'}
                className="w-9 h-10 flex items-center justify-center rounded-lg hover:bg-white/15 active:scale-95 cursor-pointer relative transition-colors"
              >
                <VolumeIcon
                  className={`w-4.5 h-4.5 ${
                    isMuted || volume === 0
                      ? 'text-rose-300'
                      : audioBoost > 1
                      ? 'text-amber-300'
                      : 'text-white'
                  }`}
                />
              </button>
              <div className="hidden sm:flex items-center gap-1.5 absolute bottom-11 left-1/2 -translate-x-1/2 px-2.5 py-2 rounded-xl bg-neutral-950/95 backdrop-blur-xl border border-white/15 shadow-2xl opacity-0 pointer-events-none group-hover/vol:opacity-100 group-hover/vol:pointer-events-auto focus-within:opacity-100 focus-within:pointer-events-auto transition-opacity duration-150 z-40">
                <input
                  type="range"
                  aria-label="Volume"
                  min={0}
                  max={1}
                  step={0.05}
                  value={isMuted ? 0 : volume}
                  onChange={(e) => handleVolumeChange(Number(e.target.value))}
                  className="w-24 accent-sky-400 cursor-pointer"
                />
                <span className="text-[10px] font-semibold tabular-nums text-slate-200 w-7 text-right">
                  {isMuted ? '0%' : `${Math.round(volume * 100)}%`}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={toggleTimeDisplay}
              title="Click to switch elapsed / remaining time"
              className="ml-0.5 sm:ml-1 px-1.5 py-1 rounded hover:bg-white/10 text-[11px] sm:text-xs font-medium tabular-nums text-white/95 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              {primaryTimeLabel}
              <span className="hidden sm:inline text-white/55">
                {' '}
                / {effectiveDuration > 0 ? formatVideoTime(effectiveDuration) : '--:--'}
              </span>
            </button>

            {audioBoost > 1 && (
              <span className="hidden md:inline-block ml-1 text-[11px] font-bold text-amber-300 tabular-nums whitespace-nowrap">
                {Math.round(audioBoost * 100)}%
              </span>
            )}
          </div>

          {/* Right: Speed, Comments, Notes, Settings, PiP, Fullscreen */}
          <div className="flex items-center gap-0.5 relative shrink-0">
            <button
              type="button"
              onClick={() => {
                const idx = SPEED_OPTIONS.indexOf(speed);
                const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
                handleSpeedSelect(next, false);
              }}
              aria-label={`Playback speed ${speed}x`}
              title="Cycle playback speed (< / >)"
              className={`hidden sm:flex h-10 px-2.5 items-center justify-center rounded-lg hover:bg-white/15 active:scale-95 cursor-pointer text-xs font-bold tabular-nums transition-colors whitespace-nowrap ${
                speed !== 1 ? 'text-sky-300' : 'text-white/90'
              }`}
            >
              {speed}x
            </button>

            {onToggleComments && (
              <button
                type="button"
                onClick={onToggleComments}
                aria-label="Comments"
                title="Comments (C)"
                className="hidden sm:flex w-9 h-10 items-center justify-center rounded-lg hover:bg-white/15 active:scale-95 cursor-pointer transition-colors"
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
                className="hidden md:flex w-9 h-10 items-center justify-center rounded-lg hover:bg-white/15 active:scale-95 cursor-pointer transition-colors"
              >
                <FileText className="w-4.5 h-4.5" />
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setSettingsOpen((cur) => (cur === 'none' ? 'main' : 'none'));
                setMenuOpen(false);
                setShowShortcuts(false);
              }}
              aria-label="Playback settings"
              title="Settings"
              className={`w-9 h-10 flex items-center justify-center rounded-lg hover:bg-white/15 active:scale-95 cursor-pointer transition-colors ${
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
                title="Picture in Picture (P)"
                className="hidden sm:flex w-9 h-10 items-center justify-center rounded-lg hover:bg-white/15 active:scale-95 cursor-pointer transition-colors"
              >
                <PictureInPicture2 className="w-4.5 h-4.5" />
              </button>
            )}

            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
              title={isFullscreen ? 'Exit fullscreen (F)' : 'Fullscreen (F)'}
              className="w-10 h-10 flex items-center justify-center rounded-lg hover:bg-white/15 active:scale-95 cursor-pointer transition-colors"
            >
              {isFullscreen ? (
                <Minimize2 className="w-4.5 h-4.5" />
              ) : (
                <Maximize2 className="w-4.5 h-4.5" />
              )}
            </button>

            {/* Settings Popover */}
            {settingsOpen !== 'none' && (
              <div className="absolute bottom-12 right-0 w-64 max-h-[min(62dvh,300px)] overflow-y-auto overscroll-contain rounded-xl bg-neutral-950/95 backdrop-blur-xl border border-white/15 shadow-2xl text-xs text-slate-100 z-40">
                {settingsOpen === 'main' && (
                  <div className="p-1.5 space-y-0.5">
                    <button
                      type="button"
                      onClick={() => setSettingsOpen('speed')}
                      className="w-full px-3 py-2.5 rounded-lg flex items-center justify-between hover:bg-white/10 cursor-pointer transition-colors"
                    >
                      <span className="font-medium text-slate-200">Playback speed</span>
                      <span className="text-slate-300 font-semibold tabular-nums inline-flex items-center gap-1">
                        {speed === 1 ? 'Normal' : `${speed}x`} <ChevronRight className="w-3.5 h-3.5" />
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setSettingsOpen('quality')}
                      className="w-full px-3 py-2.5 rounded-lg flex items-center justify-between hover:bg-white/10 cursor-pointer transition-colors"
                    >
                      <span className="font-medium text-slate-200">Video quality</span>
                      <span className="text-slate-300 font-semibold inline-flex items-center gap-1">
                        {selectedQuality === 'auto' ? sourceResolution || 'Auto' : selectedQuality}{' '}
                        <ChevronRight className="w-3.5 h-3.5" />
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setSettingsOpen('audio')}
                      className="w-full px-3 py-2.5 rounded-lg flex items-center justify-between hover:bg-white/10 cursor-pointer transition-colors"
                    >
                      <span className="font-medium text-slate-200 inline-flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                        Voice boost
                      </span>
                      <span
                        className={`font-semibold tabular-nums inline-flex items-center gap-1 ${
                          audioBoost > 1 ? 'text-amber-300' : 'text-slate-300'
                        }`}
                      >
                        {Math.round(audioBoost * 100)}% <ChevronRight className="w-3.5 h-3.5" />
                      </span>
                    </button>

                    {sortedChapters.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSettingsOpen('chapters')}
                        className="w-full px-3 py-2.5 rounded-lg flex items-center justify-between hover:bg-white/10 cursor-pointer transition-colors"
                      >
                        <span className="font-medium text-slate-200 inline-flex items-center gap-1.5">
                          <List className="w-3.5 h-3.5 text-sky-300" />
                          Chapters
                        </span>
                        <span className="text-slate-300 font-semibold tabular-nums inline-flex items-center gap-1">
                          {sortedChapters.length} <ChevronRight className="w-3.5 h-3.5" />
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        toggleFitMode();
                        setSettingsOpen('none');
                      }}
                      className="w-full px-3 py-2.5 rounded-lg flex items-center justify-between hover:bg-white/10 cursor-pointer transition-colors"
                    >
                      <span className="font-medium text-slate-200">Display fit</span>
                      <span className="text-slate-300 font-semibold">
                        {fitMode === 'cover' ? 'Fill / Zoom' : 'Fit'}
                      </span>
                    </button>

                    <div className="px-3 py-2.5 flex items-center justify-between gap-2 border-t border-white/10 mt-1">
                      <span className="font-medium text-slate-200">A–B Loop</span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={setLoopA}
                          className={`px-2 py-1 rounded text-[11px] font-semibold tabular-nums cursor-pointer transition-colors ${
                            loopA !== null
                              ? 'bg-amber-400 text-black'
                              : 'bg-white/10 hover:bg-white/20 text-white'
                          }`}
                        >
                          {loopA !== null ? formatVideoTime(loopA) : 'Set A'}
                        </button>
                        <button
                          type="button"
                          onClick={setLoopB}
                          className={`px-2 py-1 rounded text-[11px] font-semibold tabular-nums cursor-pointer transition-colors ${
                            loopB !== null
                              ? 'bg-amber-400 text-black'
                              : 'bg-white/10 hover:bg-white/20 text-white'
                          }`}
                        >
                          {loopB !== null ? formatVideoTime(loopB) : 'Set B'}
                        </button>
                        {hasActiveLoop && (
                          <button
                            type="button"
                            onClick={clearLoop}
                            aria-label="Clear loop"
                            className="p-1 rounded bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="px-3 py-2 flex items-center justify-between gap-3 border-t border-white/10">
                      <span className="font-medium text-slate-300">Volume</span>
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
                  <div className="py-1">
                    <button
                      type="button"
                      onClick={() => setSettingsOpen('main')}
                      className="w-full px-3 py-2.5 text-left text-[11px] font-bold text-slate-300 border-b border-white/10 hover:bg-white/5 cursor-pointer flex items-center gap-1"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      Playback speed
                    </button>
                    {SPEED_OPTIONS.map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => handleSpeedSelect(r)}
                        className="w-full px-3.5 py-2 flex items-center justify-between hover:bg-white/10 cursor-pointer transition-colors"
                      >
                        <span className="tabular-nums">{r === 1 ? 'Normal (1x)' : `${r}x`}</span>
                        {speed === r && <Check className="w-3.5 h-3.5 text-sky-400" />}
                      </button>
                    ))}
                  </div>
                )}

                {settingsOpen === 'quality' && (
                  <div className="py-1">
                    <button
                      type="button"
                      onClick={() => setSettingsOpen('main')}
                      className="w-full px-3 py-2.5 text-left text-[11px] font-bold text-slate-300 border-b border-white/10 hover:bg-white/5 cursor-pointer flex items-center gap-1"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      Video quality
                    </button>
                    <button
                      type="button"
                      onClick={() => handleQualitySelect('auto')}
                      className="w-full px-3.5 py-2.5 flex items-center justify-between hover:bg-white/10 cursor-pointer transition-colors"
                    >
                      <span>Auto {sourceResolution ? `(${sourceResolution})` : '(Original)'}</span>
                      {selectedQuality === 'auto' && <Check className="w-3.5 h-3.5 text-sky-400" />}
                    </button>
                    {qualitySources.length > 0 ? (
                      qualitySources.map((q) => (
                        <button
                          key={q.label}
                          type="button"
                          onClick={() => handleQualitySelect(q.label)}
                          className="w-full px-3.5 py-2 flex items-center justify-between hover:bg-white/10 cursor-pointer transition-colors"
                        >
                          <span className="tabular-nums font-medium">{q.label}</span>
                          {selectedQuality === q.label && (
                            <Check className="w-3.5 h-3.5 text-sky-400" />
                          )}
                        </button>
                      ))
                    ) : (
                      <p className="px-3.5 py-2.5 text-[11px] text-slate-400 leading-relaxed border-t border-white/5">
                        Playing original recorded quality
                        {sourceResolution ? ` (${sourceResolution})` : ''}.
                      </p>
                    )}
                  </div>
                )}

                {settingsOpen === 'audio' && (
                  <div className="py-1">
                    <button
                      type="button"
                      onClick={() => setSettingsOpen('main')}
                      className="w-full px-3 py-2.5 text-left text-[11px] font-bold text-slate-300 border-b border-white/10 hover:bg-white/5 cursor-pointer flex items-center gap-1"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      Voice boost
                    </button>
                    {BOOST_OPTIONS.map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => {
                          applyAudioBoost(lvl);
                          setSettingsOpen('none');
                        }}
                        className="w-full px-3.5 py-2.5 flex items-center justify-between hover:bg-white/10 cursor-pointer transition-colors"
                      >
                        <span className="tabular-nums">
                          {lvl === 1 ? '100% (Standard)' : `${Math.round(lvl * 100)}% (Boosted)`}
                        </span>
                        {audioBoost === lvl && <Check className="w-3.5 h-3.5 text-amber-300" />}
                      </button>
                    ))}
                    <p className="px-3.5 py-2 text-[10.5px] text-slate-400 leading-relaxed border-t border-white/5">
                      Use 150% or 200% for quiet recordings.
                    </p>
                  </div>
                )}

                {settingsOpen === 'chapters' && (
                  <div className="py-1">
                    <button
                      type="button"
                      onClick={() => setSettingsOpen('main')}
                      className="w-full px-3 py-2.5 text-left text-[11px] font-bold text-slate-300 border-b border-white/10 hover:bg-white/5 cursor-pointer flex items-center gap-1"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      Chapters
                    </button>
                    {sortedChapters.map((ch) => {
                      const isActive = activeCurrentChapter?.id === ch.id;
                      return (
                        <button
                          key={ch.id}
                          type="button"
                          onClick={() => {
                            seekTo(ch.timeSec);
                            setSettingsOpen('none');
                            showHud(`Chapter: ${ch.label}`);
                          }}
                          className={`w-full px-3.5 py-2 flex items-center justify-between gap-2 text-left hover:bg-white/10 cursor-pointer transition-colors ${
                            isActive ? 'bg-sky-500/15 text-sky-200' : ''
                          }`}
                        >
                          <span className="truncate">{ch.label}</span>
                          <span className="text-[10.5px] font-mono text-slate-400 tabular-nums shrink-0">
                            {formatVideoTime(ch.timeSec)}
                          </span>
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

      {/* Landscape / Fullscreen Side-by-Side Drawer (Comments & Notes sit cleanly beside the video) */}
      {drawerVisible && (
        <aside
          data-player-control
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          className="relative z-[70] h-full w-[clamp(245px,36vw,360px)] shrink-0 bg-neutral-950/98 border-l border-white/15 text-slate-100 flex flex-col shadow-2xl"
        >
          <div className="h-11 px-3 border-b border-white/12 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1 min-w-0">
              {onToggleComments && onToggleNotes ? (
                <div className="flex items-center gap-1 p-0.5 rounded-lg bg-white/8">
                  <button
                    type="button"
                    onClick={() => {
                      if (!String(fullscreenDrawerTitle || '').toLowerCase().includes('comment')) {
                        onToggleComments();
                      }
                    }}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                      String(fullscreenDrawerTitle || '').toLowerCase().includes('comment')
                        ? 'bg-sky-500 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    Comments
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!String(fullscreenDrawerTitle || '').toLowerCase().includes('note')) {
                        onToggleNotes();
                      }
                    }}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                      String(fullscreenDrawerTitle || '').toLowerCase().includes('note')
                        ? 'bg-sky-500 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    Notes
                  </button>
                </div>
              ) : (
                <h3 className="text-xs font-bold text-white truncate">
                  {fullscreenDrawerTitle || 'Panel'}
                </h3>
              )}
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onCloseFullscreenDrawer?.();
              }}
              aria-label="Close panel"
              className="w-7 h-7 rounded-full hover:bg-white/15 flex items-center justify-center cursor-pointer shrink-0"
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
