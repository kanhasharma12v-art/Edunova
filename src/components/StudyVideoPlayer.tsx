import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  AlertCircle,
  ArrowLeft,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  FileText,
  Info,
  Loader2,
  Lock,
  Maximize2,
  MessageSquare,
  Minimize2,
  Pause,
  PictureInPicture2,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Settings,
  Unlock,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  fetchWatchProgress,
  formatVideoTime,
  saveWatchProgress,
  type ReplayAuthContext,
  type WatchProgressRecord,
} from '../lib/replayClient';
import { computeLiveCatchupAction, getRecommendedBufferTargets } from '../lib/hybridMediaEngine';

export interface StudyQualitySource {
  label: string;
  src: string;
}

export interface StudyChapterMarker {
  id: string;
  timeSec: number;
  label: string;
  type?: string;
}

export interface StudyStudentInfo {
  userId?: string;
  email?: string;
  name?: string;
}

export interface StudyVideoPlayerProps {
  src: string;
  title: string;
  subtitle?: string;
  isLive?: boolean;
  lectureId?: string;
  classId?: string;
  studentInfo?: StudyStudentInfo;
  userId?: string;
  poster?: string;
  fallbackDurationSec?: number;
  qualitySources?: StudyQualitySource[];
  chapters?: StudyChapterMarker[];
  authContext?: ReplayAuthContext | null;
  autoPlay?: boolean;
  onBack?: () => void;
  onTimeChange?: (timeSec: number) => void;
  onProgressUpdate?: (record: WatchProgressRecord) => void;
  onToggleComments?: () => void;
  onToggleNotes?: () => void;
  onToggleDetails?: () => void;
  fullscreenDrawerTitle?: string | null;
  fullscreenDrawerContent?: React.ReactNode;
  onCloseFullscreenDrawer?: () => void;
}

interface QualityOption {
  id: number; // -1 = Auto, >= 0 = HLS level index or source index
  label: string;
  height?: number;
}

type SettingsPanel = 'none' | 'main' | 'quality' | 'speed';

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2];
const AUTO_HIDE_MS = 3000;
const RESUME_SAVE_INTERVAL_MS = 5000;
const WATERMARK_INTERVAL_MS = 10000;
const LIVE_EDGE_THRESHOLD_SEC = 6;
const VOLUME_STORAGE_KEY = 'study_player_volume_v1';

function isHlsStream(url: string): boolean {
  if (!url) return false;
  return /\.m3u8(\?|#|$)/i.test(url) || url.includes('mpegurl');
}

function getSeekableRange(video: HTMLVideoElement | null, fallbackDuration: number): {
  start: number;
  end: number;
  duration: number;
} {
  if (!video) {
    return { start: 0, end: fallbackDuration, duration: fallbackDuration };
  }
  if (Number.isFinite(video.duration) && video.duration > 0) {
    return { start: 0, end: video.duration, duration: video.duration };
  }
  try {
    if (video.seekable && video.seekable.length > 0) {
      const start = Math.max(0, video.seekable.start(0));
      const end = video.seekable.end(video.seekable.length - 1);
      if (Number.isFinite(end) && end > start) {
        return { start, end, duration: end - start };
      }
    }
  } catch {
    // Some browsers throw before metadata settles
  }
  return { start: 0, end: fallbackDuration, duration: fallbackDuration };
}

function formatOffsetBehindLive(secondsBehind: number): string {
  const safe = Math.max(0, Math.floor(secondsBehind));
  if (safe < 2) return 'LIVE';
  return `-${formatVideoTime(safe)}`;
}

function readStoredVolume(): number {
  if (typeof window === 'undefined') return 1;
  try {
    const val = Number(localStorage.getItem(VOLUME_STORAGE_KEY));
    if (Number.isFinite(val) && val >= 0 && val <= 1) return val;
  } catch {
    // Ignore storage access errors
  }
  return 1;
}

/**
 * Zero-jitter unified EdTech Video Player.
 *
 * Key engineering invariants:
 * - Current time, progress width, buffered bar, and time text NEVER live in React state.
 * - A single requestAnimationFrame loop updates DOM refs directly at 60fps while playing.
 * - hls.js is cleanly constructed and destroyed per source change to eliminate leaks.
 */
export const StudyVideoPlayer: React.FC<StudyVideoPlayerProps> = ({
  src,
  title,
  subtitle,
  isLive = false,
  lectureId,
  classId,
  studentInfo,
  userId,
  poster,
  fallbackDurationSec = 0,
  qualitySources = [],
  chapters = [],
  authContext,
  autoPlay = false,
  onBack,
  onTimeChange,
  onProgressUpdate,
  onToggleComments,
  onToggleNotes,
  onToggleDetails,
  fullscreenDrawerTitle,
  fullscreenDrawerContent,
  onCloseFullscreenDrawer,
}) => {
  const effectiveId = lectureId || classId || '';
  const storageKey = effectiveId ? `study_player_pos_${effectiveId}` : `study_player_pos_${src.slice(0, 120)}`;
  const watermarkLabel = useMemo(() => {
    const parts = [studentInfo?.userId || userId, studentInfo?.email].filter(Boolean);
    return parts.join(' · ') || 'Protected Lecture';
  }, [studentInfo?.userId, studentInfo?.email, userId]);

  const sortedChapters = useMemo(
    () => [...chapters].filter((c) => Number.isFinite(c.timeSec) && c.timeSec >= 0).sort((a, b) => a.timeSec - b.timeSec),
    [chapters]
  );

  // Core DOM & streaming refs (zero re-renders during playback)
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const rafRef = useRef<number | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const lastSavedSecRef = useRef<number>(-1);
  const resumeAppliedRef = useRef<boolean>(false);
  const retryCountRef = useRef<number>(0);

  // Direct-DOM timeline & timecode refs
  const scrubTrackRef = useRef<HTMLDivElement | null>(null);
  const progressFillRef = useRef<HTMLDivElement | null>(null);
  const bufferedFillRef = useRef<HTMLDivElement | null>(null);
  const progressThumbRef = useRef<HTMLDivElement | null>(null);
  const timeTextRef = useRef<HTMLSpanElement | null>(null);
  const hoverTooltipRef = useRef<HTMLDivElement | null>(null);
  const hoverTimeRef = useRef<HTMLSpanElement | null>(null);
  const liveEdgeBtnRef = useRef<HTMLButtonElement | null>(null);
  const watermarkRef = useRef<HTMLDivElement | null>(null);

  // Mutable playback interaction refs
  const isDraggingRef = useRef<boolean>(false);
  const isPlayingRef = useRef<boolean>(false);
  const controlsVisibleRef = useRef<boolean>(true);
  const isLockedRef = useRef<boolean>(false);
  const settingsOpenRef = useRef<SettingsPanel>('none');
  const tapTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<{ time: number; side: 'left' | 'right' | 'center' }>({ time: 0, side: 'center' });
  const rippleTimerRef = useRef<number | null>(null);
  const hudTimerRef = useRef<number | null>(null);
  const pendingSeekRef = useRef<{ timeSec: number; resumePlay: boolean } | null>(null);
  const volumeRef = useRef<number>(readStoredVolume());
  const isMutedRef = useRef<boolean>(false);
  const onTimeChangeRef = useRef(onTimeChange);
  const onProgressUpdateRef = useRef(onProgressUpdate);
  const fallbackDurationRef = useRef(fallbackDurationSec);

  useEffect(() => {
    onTimeChangeRef.current = onTimeChange;
  }, [onTimeChange]);

  useEffect(() => {
    onProgressUpdateRef.current = onProgressUpdate;
  }, [onProgressUpdate]);

  useEffect(() => {
    fallbackDurationRef.current = fallbackDurationSec;
  }, [fallbackDurationSec]);

  // Low-frequency UI state (only changes on user/lifecycle events, never per frame)
  const [activeSrc, setActiveSrc] = useState<string>(src);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isBuffering, setIsBuffering] = useState<boolean>(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [autoplayBlocked, setAutoplayBlocked] = useState<boolean>(false);
  const [controlsVisible, setControlsVisible] = useState<boolean>(true);
  const [isLocked, setIsLocked] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [isLandscapeViewport, setIsLandscapeViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth > window.innerHeight && window.innerWidth >= 560 : false
  );
  const [settingsOpen, setSettingsOpen] = useState<SettingsPanel>('none');
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [volume, setVolume] = useState<number>(volumeRef.current);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [qualities, setQualities] = useState<QualityOption[]>([{ id: -1, label: 'Auto' }]);
  const [selectedQualityId, setSelectedQualityId] = useState<number>(-1);
  const [resumeNoticeSec, setResumeNoticeSec] = useState<number | null>(null);
  const [seekRipple, setSeekRipple] = useState<{ side: 'left' | 'right'; delta: number; key: number } | null>(null);
  const [actionHud, setActionHud] = useState<{ label: string; key: number } | null>(null);
  const [reloadNonce, setReloadNonce] = useState<number>(0);
  const [videoBrightness, setVideoBrightness] = useState<number>(1);
  const [isCatchingUp, setIsCatchingUp] = useState<boolean>(false);
  const catchingUpRef = useRef<boolean>(false);
  const touchSwipeRef = useRef<{
    startX: number;
    startY: number;
    mode: 'none' | 'volume' | 'brightness';
    startVal: number;
  } | null>(null);

  const hasHls = isHlsStream(activeSrc);
  // Always preload active media immediately for instant playback start
  const shouldPreloadAuto = true;

  const showActionHud = useCallback((label: string) => {
    if (hudTimerRef.current !== null) window.clearTimeout(hudTimerRef.current);
    setActionHud({ label, key: Date.now() });
    hudTimerRef.current = window.setTimeout(() => setActionHud(null), 900);
  }, []);

  useEffect(() => {
    setActiveSrc(src);
    resumeAppliedRef.current = false;
    retryCountRef.current = 0;
    setStreamError(null);
    setResumeNoticeSec(null);
    setSelectedQualityId(-1);
  }, [src]);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    controlsVisibleRef.current = controlsVisible;
  }, [controlsVisible]);

  useEffect(() => {
    isLockedRef.current = isLocked;
  }, [isLocked]);

  useEffect(() => {
    settingsOpenRef.current = settingsOpen;
  }, [settingsOpen]);

  useEffect(() => {
    volumeRef.current = volume;
  }, [volume]);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  // ---------------------------------------------------------------------------
  // Direct DOM timeline painter (60fps, zero React re-renders)
  // ---------------------------------------------------------------------------
  const paintTimeline = useCallback(
    (overrideTimeSec?: number) => {
      const video = videoRef.current;
      if (!video) return;

      const range = getSeekableRange(video, fallbackDurationRef.current);
      const total = Math.max(0, range.duration);
      const rawCurrent = overrideTimeSec !== undefined ? overrideTimeSec : video.currentTime;
      const current = isLive
        ? Math.max(0, Math.min(total, rawCurrent - range.start))
        : Math.max(0, total > 0 ? Math.min(total, rawCurrent) : rawCurrent);

      const pct = total > 0 ? Math.max(0, Math.min(100, (current / total) * 100)) : isLive ? 100 : 0;

      if (progressFillRef.current) {
        progressFillRef.current.style.width = `${pct}%`;
      }
      if (progressThumbRef.current) {
        progressThumbRef.current.style.left = `${pct}%`;
      }

      if (bufferedFillRef.current && total > 0) {
        let bufPct = 0;
        try {
          if (video.buffered && video.buffered.length > 0) {
            const bufEnd = video.buffered.end(video.buffered.length - 1);
            const relEnd = isLive ? bufEnd - range.start : bufEnd;
            bufPct = Math.max(0, Math.min(100, (relEnd / total) * 100));
          }
        } catch {
          bufPct = 0;
        }
        bufferedFillRef.current.style.width = `${bufPct}%`;
      }

      if (isLive) {
        const behind = Math.max(0, range.end - rawCurrent);
        const atLive = behind <= LIVE_EDGE_THRESHOLD_SEC;
        if (timeTextRef.current) {
          timeTextRef.current.textContent = atLive
            ? 'Live'
            : catchingUpRef.current
            ? `Syncing • ${formatOffsetBehindLive(behind)}`
            : formatOffsetBehindLive(behind);
        }
        if (liveEdgeBtnRef.current) {
          liveEdgeBtnRef.current.setAttribute('data-at-live', atLive ? 'true' : 'false');
        }
        // Adaptive live-edge catch-up: gently nudge rate when drifting behind (PW-style)
        if (!video.paused && !isDraggingRef.current && overrideTimeSec === undefined) {
          const action = computeLiveCatchupAction(behind);
          if (action.mode === 'catchup') {
            if (Math.abs(video.playbackRate - action.targetRate) > 0.01) {
              video.playbackRate = action.targetRate;
            }
            if (!catchingUpRef.current) {
              catchingUpRef.current = true;
              setIsCatchingUp(true);
            }
          } else if (action.mode === 'live') {
            if (Math.abs(video.playbackRate - 1.0) > 0.01) {
              video.playbackRate = 1.0;
            }
            if (catchingUpRef.current) {
              catchingUpRef.current = false;
              setIsCatchingUp(false);
            }
          }
        }
      } else if (timeTextRef.current) {
        timeTextRef.current.textContent = `${formatVideoTime(current)} / ${total > 0 ? formatVideoTime(total) : '--:--'}`;
      }
    },
    [isLive]
  );

  const stopRafLoop = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const startRafLoop = useCallback(() => {
    stopRafLoop();
    const tick = () => {
      paintTimeline();
      if (isPlayingRef.current || isDraggingRef.current) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
      }
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [paintTimeline, stopRafLoop]);

  useEffect(() => {
    return () => {
      stopRafLoop();
      if (hudTimerRef.current !== null) window.clearTimeout(hudTimerRef.current);
      if (rippleTimerRef.current !== null) window.clearTimeout(rippleTimerRef.current);
      if (tapTimerRef.current !== null) window.clearTimeout(tapTimerRef.current);
    };
  }, [stopRafLoop]);

  // ---------------------------------------------------------------------------
  // Auto-hide UI & cursor after 3s of inactivity while playing
  // ---------------------------------------------------------------------------
  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const scheduleAutoHide = useCallback(() => {
    clearHideTimer();
    if (!isPlayingRef.current || isDraggingRef.current || settingsOpenRef.current !== 'none' || isLockedRef.current) {
      return;
    }
    hideTimerRef.current = window.setTimeout(() => {
      setControlsVisible(false);
    }, AUTO_HIDE_MS);
  }, [clearHideTimer]);

  const revealControls = useCallback(() => {
    if (isLockedRef.current) return;
    setControlsVisible(true);
    scheduleAutoHide();
  }, [scheduleAutoHide]);

  useEffect(() => {
    if (!isPlaying || settingsOpen !== 'none') {
      clearHideTimer();
      if (!isLocked) setControlsVisible(true);
      return;
    }
    if (!isLocked && controlsVisible) {
      scheduleAutoHide();
    }
    return clearHideTimer;
  }, [isPlaying, settingsOpen, isLocked, controlsVisible, clearHideTimer, scheduleAutoHide]);

  // ---------------------------------------------------------------------------
  // Dynamic anti-piracy watermark (repositions every 10s inside container)
  // ---------------------------------------------------------------------------
  useEffect(() => {
    const moveWatermark = () => {
      const container = containerRef.current;
      const el = watermarkRef.current;
      if (!container || !el) return;
      const cw = container.clientWidth || 640;
      const ch = container.clientHeight || 360;
      const ew = el.offsetWidth || 160;
      const eh = el.offsetHeight || 28;
      const padX = Math.max(16, cw * 0.06);
      const padY = Math.max(44, ch * 0.14);
      const maxX = Math.max(padX, cw - ew - padX);
      const maxY = Math.max(padY, ch - eh - padY);
      const x = padX + Math.random() * (maxX - padX);
      const y = padY + Math.random() * (maxY - padY);
      el.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
    };

    moveWatermark();
    const timer = window.setInterval(moveWatermark, WATERMARK_INTERVAL_MS);
    window.addEventListener('resize', moveWatermark);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('resize', moveWatermark);
    };
  }, [isFullscreen, watermarkLabel]);

  // ---------------------------------------------------------------------------
  // Progress persistence (localStorage every 5s + optional server watch sync)
  // ---------------------------------------------------------------------------
  const persistProgress = useCallback(
    (force = false) => {
      if (isLive) return;
      const video = videoRef.current;
      if (!video) return;
      const current = Number(video.currentTime) || 0;
      if (!Number.isFinite(current) || current < 1) return;
      if (!force && Math.abs(current - lastSavedSecRef.current) < 1) return;
      lastSavedSecRef.current = current;

      try {
        localStorage.setItem(storageKey, String(Math.floor(current)));
      } catch {
        // Ignore quota/storage errors
      }

      const total = getSeekableRange(video, fallbackDurationRef.current).duration;
      onTimeChangeRef.current?.(current);

      if (classId && authContext?.userId) {
        void saveWatchProgress(
          classId,
          {
            userId: authContext.userId,
            positionSec: current,
            durationSec: total > 0 ? total : fallbackDurationRef.current,
          },
          authContext
        )
          .then((rec) => {
            if (rec) onProgressUpdateRef.current?.(rec);
          })
          .catch(() => {});
      }
    },
    [isLive, storageKey, classId, authContext]
  );

  useEffect(() => {
    if (isLive) return;
    saveTimerRef.current = window.setInterval(() => {
      if (isPlayingRef.current) persistProgress(false);
    }, RESUME_SAVE_INTERVAL_MS);

    const onHide = () => persistProgress(true);
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('beforeunload', onHide);

    return () => {
      if (saveTimerRef.current !== null) window.clearInterval(saveTimerRef.current);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('beforeunload', onHide);
      persistProgress(true);
    };
  }, [isLive, persistProgress]);

  const applyResumeIfAvailable = useCallback(async () => {
    if (isLive || resumeAppliedRef.current) return;
    resumeAppliedRef.current = true;
    const video = videoRef.current;
    if (!video) return;

    let savedSec = 0;
    try {
      const localVal = Number(localStorage.getItem(storageKey));
      if (Number.isFinite(localVal) && localVal > 3) savedSec = localVal;
    } catch {
      // ignore
    }

    if (savedSec <= 3 && classId && authContext?.userId) {
      try {
        const rec = await fetchWatchProgress(classId, authContext.userId, authContext);
        if (rec && Number(rec.positionSec) > 3 && !rec.completedAt) {
          savedSec = Number(rec.positionSec);
        }
      } catch {
        // ignore network errors
      }
    }

    const total = getSeekableRange(video, fallbackDurationRef.current).duration;
    if (savedSec > 3 && (total === 0 || savedSec < total - 5)) {
      try {
        video.currentTime = savedSec;
        lastSavedSecRef.current = savedSec;
        setResumeNoticeSec(savedSec);
        paintTimeline(savedSec);
      } catch {
        // ignore seek error before ready
      }
    }
  }, [isLive, storageKey, classId, authContext, paintTimeline]);

  // ---------------------------------------------------------------------------
  // HLS.js & Native Source Lifecycle (strict cleanup to prevent leaks)
  // ---------------------------------------------------------------------------
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !activeSrc) return;

    let destroyed = false;
    setStreamError(null);
    setIsBuffering(true);
    setAutoplayBlocked(false);

    // Tear down any previous HLS instance first
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    const tryAutoplay = () => {
      if (!autoPlay || destroyed) return;
      video.play().catch(() => {
        if (destroyed) return;
        video.muted = true;
        setIsMuted(true);
        setAutoplayBlocked(true);
        void video.play().catch(() => {});
      });
    };

    let preloadLink: HTMLLinkElement | null = null;
    if (isHlsStream(activeSrc)) {
      // Hint browser to start fetching the HLS manifest immediately at high priority
      try {
        preloadLink = document.createElement('link');
        preloadLink.rel = 'preload';
        preloadLink.as = 'fetch';
        preloadLink.href = activeSrc;
        if (/^https?:\/\//i.test(activeSrc) && !activeSrc.startsWith(window.location.origin)) {
          preloadLink.crossOrigin = 'anonymous';
        }
        document.head.appendChild(preloadLink);
      } catch {
        preloadLink = null;
      }
      if (Hls.isSupported()) {
        const targets = getRecommendedBufferTargets(isLive);
        const hls = new Hls(
          isLive
            ? {
                enableWorker: true,
                lowLatencyMode: true,
                startFragPrefetch: true,
                progressive: true,
                liveSyncDurationCount: 2,
                liveMaxLatencyDurationCount: 5,
                maxLiveSyncPlaybackRate: 1.15,
                maxBufferLength: targets.maxBufferLength,
                maxMaxBufferLength: targets.maxMaxBufferLength,
                backBufferLength: targets.backBufferLength,
                maxBufferHole: 0.3,
                abrEwmaFastLive: 2.0,
                abrEwmaSlowLive: 6.0,
                abrEwmaDefaultEstimate: targets.abrEwmaDefaultEstimate,
                manifestLoadingTimeOut: 8000,
                fragLoadingTimeOut: 10000,
                fragLoadingRetryDelay: 400,
                manifestLoadingRetryDelay: 400,
              }
            : {
                enableWorker: true,
                lowLatencyMode: false,
                startFragPrefetch: true,
                progressive: true,
                maxBufferLength: targets.maxBufferLength,
                maxMaxBufferLength: targets.maxMaxBufferLength,
                backBufferLength: targets.backBufferLength,
                maxBufferHole: 0.5,
                abrEwmaDefaultEstimate: targets.abrEwmaDefaultEstimate,
                manifestLoadingTimeOut: 10000,
                fragLoadingTimeOut: 14000,
                fragLoadingRetryDelay: 500,
                manifestLoadingRetryDelay: 500,
              }
        );
        hlsRef.current = hls;

        hls.loadSource(activeSrc);
        hls.attachMedia(video);

        hls.on(Hls.Events.FRAG_LOADED, () => {
          retryCountRef.current = 0;
        });

        hls.on(Hls.Events.MANIFEST_PARSED, (_evt, data) => {
          if (destroyed) return;
          const levelMap = new Map<number, QualityOption>();
          (data.levels || []).forEach((lvl, idx) => {
            const h = lvl.height || 0;
            const label = h > 0 ? `${h}p` : `${Math.round((lvl.bitrate || 0) / 1000)} kbps`;
            if (!levelMap.has(h || idx)) {
              levelMap.set(h || idx, { id: idx, label, height: h });
            }
          });
          const sorted = Array.from(levelMap.values()).sort((a, b) => (b.height || 0) - (a.height || 0));
          setQualities([{ id: -1, label: 'Auto' }, ...sorted]);
          setSelectedQualityId(-1);
          setIsBuffering(false);
          retryCountRef.current = 0;
          tryAutoplay();
          paintTimeline();
        });

        hls.on(Hls.Events.LEVEL_SWITCHED, () => {
          paintTimeline();
        });

        hls.on(Hls.Events.ERROR, (_evt, data) => {
          if (destroyed || !data.fatal) return;
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
            if (retryCountRef.current < 1) {
              retryCountRef.current += 1;
              hls.startLoad();
              return;
            }
            setIsBuffering(false);
            setStreamError('Stream Interrupted — Check your connection and retry.');
          } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            if (retryCountRef.current < 1) {
              retryCountRef.current += 1;
              hls.recoverMediaError();
              return;
            }
            setIsBuffering(false);
            setStreamError('Playback interrupted — Tap Retry to recover.');
          } else {
            setIsBuffering(false);
            setStreamError('Stream Interrupted — Unable to load this stream.');
            hls.destroy();
            hlsRef.current = null;
          }
        });
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
        // Safari native HLS fallback
        video.src = activeSrc;
        video.load();
        setQualities([{ id: -1, label: 'Auto' }]);
        tryAutoplay();
      } else {
        setIsBuffering(false);
        setStreamError('This browser does not support HLS video playback.');
      }
    } else {
      // Standard MP4 / WebM / MOV progressive playback
      video.src = activeSrc;
      video.load();
      if (qualitySources.length > 0) {
        setQualities(qualitySources.map((q, idx) => ({ id: idx, label: q.label })));
      } else {
        setQualities([{ id: -1, label: 'Auto' }]);
      }
      tryAutoplay();
    }

    return () => {
      destroyed = true;
      stopRafLoop();
      if (preloadLink && preloadLink.parentNode) {
        try {
          preloadLink.parentNode.removeChild(preloadLink);
        } catch {}
      }
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [activeSrc, isLive, autoPlay, reloadNonce, qualitySources, paintTimeline, stopRafLoop]);

  // Apply volume & mute without restarting playback
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = Math.max(0, Math.min(1, volume));
    video.muted = isMuted;
  }, [volume, isMuted]);

  // Apply playbackRate
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.playbackRate = playbackRate;
  }, [playbackRate]);

  // ---------------------------------------------------------------------------
  // True Container Fullscreen + Mobile Landscape Orientation Lock
  // ---------------------------------------------------------------------------
  useEffect(() => {
    const onFsChange = () => {
      const fsEl = document.fullscreenElement || (document as unknown as { webkitFullscreenElement?: Element }).webkitFullscreenElement;
      const active = Boolean(fsEl && containerRef.current && (fsEl === containerRef.current || containerRef.current.contains(fsEl)));
      setIsFullscreen(active);
      if (!active) {
        try {
          if (typeof screen !== 'undefined' && screen.orientation && typeof screen.orientation.unlock === 'function') {
            screen.orientation.unlock();
          }
        } catch {
          // Safe fallback for unsupported browsers
        }
      }
    };

    const updateLandscape = () => {
      setIsLandscapeViewport(window.innerWidth > window.innerHeight && window.innerWidth >= 560);
    };

    onFsChange();
    updateLandscape();
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    window.addEventListener('resize', updateLandscape);
    window.addEventListener('orientationchange', updateLandscape);

    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
      window.removeEventListener('resize', updateLandscape);
      window.removeEventListener('orientationchange', updateLandscape);
    };
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const container = containerRef.current;
    if (!container) return;
    const fsEl = document.fullscreenElement || (document as unknown as { webkitFullscreenElement?: Element }).webkitFullscreenElement;

    if (!fsEl) {
      try {
        if (container.requestFullscreen) {
          await container.requestFullscreen();
        } else if ((container as unknown as { webkitRequestFullscreen?: () => Promise<void> }).webkitRequestFullscreen) {
          await (container as unknown as { webkitRequestFullscreen: () => Promise<void> }).webkitRequestFullscreen();
        }
        // Lock to landscape on mobile viewports (wrapped safely)
        if (window.innerWidth <= 900) {
          try {
            const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
            if (orientation && typeof orientation.lock === 'function') {
              await orientation.lock('landscape');
            }
          } catch {
            // Desktop or iOS Safari may disallow orientation lock
          }
        }
      } catch {
        // Fallback silently if blocked
      }
    } else {
      try {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else if ((document as unknown as { webkitExitFullscreen?: () => Promise<void> }).webkitExitFullscreen) {
          await (document as unknown as { webkitExitFullscreen: () => Promise<void> }).webkitExitFullscreen();
        }
      } catch {
        // ignore
      }
      try {
        if (typeof screen !== 'undefined' && screen.orientation && typeof screen.orientation.unlock === 'function') {
          screen.orientation.unlock();
        }
      } catch {
        // ignore
      }
    }
  }, []);

  // ---------------------------------------------------------------------------
  // Playback Actions
  // ---------------------------------------------------------------------------
  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused || video.ended) {
      video
        .play()
        .then(() => showActionHud('Playing'))
        .catch(() => {
          video.muted = true;
          setIsMuted(true);
          setAutoplayBlocked(true);
          showActionHud('Muted · Tap to Unmute');
          void video.play().catch(() => {});
        });
    } else {
      video.pause();
      showActionHud('Paused');
    }
    revealControls();
  }, [revealControls, showActionHud]);

  const seekBy = useCallback(
    (deltaSec: number, rippleSide?: 'left' | 'right') => {
      const video = videoRef.current;
      if (!video) return;
      const range = getSeekableRange(video, fallbackDurationRef.current);
      const minT = isLive ? range.start : 0;
      const maxT = range.end > minT ? range.end : Math.max(video.currentTime + Math.max(0, deltaSec), 0);
      const next = Math.max(minT, Math.min(maxT, video.currentTime + deltaSec));
      try {
        video.currentTime = next;
      } catch {
        return;
      }
      paintTimeline(next);
      if (rippleSide) {
        if (rippleTimerRef.current !== null) window.clearTimeout(rippleTimerRef.current);
        setSeekRipple({ side: rippleSide, delta: deltaSec, key: Date.now() });
        rippleTimerRef.current = window.setTimeout(() => setSeekRipple(null), 580);
      }
      revealControls();
    },
    [isLive, paintTimeline, revealControls]
  );

  const jumpToLiveEdge = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    const hls = hlsRef.current;
    const target =
      hls && Number.isFinite(hls.liveSyncPosition) && (hls.liveSyncPosition as number) > 0
        ? (hls.liveSyncPosition as number)
        : Math.max(0, getSeekableRange(video, 0).end - 0.5);
    if (target > 0) {
      try {
        video.currentTime = target;
      } catch {
        // ignore
      }
    }
    if (video.paused) {
      void video.play().catch(() => {});
    }
    paintTimeline(target);
    showActionHud('Live Edge');
    revealControls();
  }, [paintTimeline, revealControls, showActionHud]);

  const handleVolumeChange = useCallback(
    (nextVol: number) => {
      const clamped = Math.max(0, Math.min(1, Math.round(nextVol * 100) / 100));
      setVolume(clamped);
      const nextMuted = clamped === 0;
      setIsMuted(nextMuted);
      if (!nextMuted) setAutoplayBlocked(false);
      try {
        localStorage.setItem(VOLUME_STORAGE_KEY, String(clamped));
      } catch {
        // ignore
      }
      if (videoRef.current) {
        videoRef.current.volume = clamped;
        videoRef.current.muted = nextMuted;
      }
      showActionHud(nextMuted ? 'Muted' : `Volume ${Math.round(clamped * 100)}%`);
    },
    [showActionHud]
  );

  const toggleMute = useCallback(() => {
    const nextMuted = !isMutedRef.current;
    setIsMuted(nextMuted);
    if (!nextMuted) {
      setAutoplayBlocked(false);
      if (volumeRef.current === 0) {
        setVolume(0.8);
        if (videoRef.current) videoRef.current.volume = 0.8;
      }
    }
    if (videoRef.current) {
      videoRef.current.muted = nextMuted;
    }
    showActionHud(nextMuted ? 'Muted' : 'Sound On');
  }, [showActionHud]);

  const handleUnmuteTap = useCallback(() => {
    setIsMuted(false);
    setAutoplayBlocked(false);
    const vol = volumeRef.current > 0 ? volumeRef.current : 1;
    setVolume(vol);
    if (videoRef.current) {
      videoRef.current.muted = false;
      videoRef.current.volume = vol;
      void videoRef.current.play().catch(() => {});
    }
    showActionHud('Audio Enabled');
  }, [showActionHud]);

  const handleQualitySelect = useCallback(
    (option: QualityOption) => {
      setSelectedQualityId(option.id);
      if (hasHls && hlsRef.current) {
        // -1 enables ABR auto-selection, >= 0 locks specific level
        hlsRef.current.currentLevel = option.id;
      } else if (!hasHls && qualitySources[option.id]) {
        const video = videoRef.current;
        pendingSeekRef.current = {
          timeSec: video?.currentTime || 0,
          resumePlay: Boolean(video && !video.paused),
        };
        setActiveSrc(qualitySources[option.id].src);
      }
      showActionHud(`Quality: ${option.label}`);
      setSettingsOpen('none');
      revealControls();
    },
    [hasHls, qualitySources, revealControls, showActionHud]
  );

  const togglePiP = useCallback(async () => {
    const video = videoRef.current as (HTMLVideoElement & {
      requestPictureInPicture?: () => Promise<void>;
    }) | null;
    if (!video) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (typeof video.requestPictureInPicture === 'function') {
        await video.requestPictureInPicture();
      }
    } catch {
      // ignore if unsupported
    }
  }, []);

  const handleRetryStream = useCallback(() => {
    retryCountRef.current = 0;
    setStreamError(null);
    setIsBuffering(true);
    setReloadNonce((n) => n + 1);
  }, []);

  // ---------------------------------------------------------------------------
  // Interactive Scrub Bar (Zero-Re-render pointer drag + hover preview)
  // ---------------------------------------------------------------------------
  const getTimeFromClientX = useCallback(
    (clientX: number): { pct: number; timeSec: number; relSec: number } | null => {
      const track = scrubTrackRef.current;
      const video = videoRef.current;
      if (!track || !video) return null;
      const rect = track.getBoundingClientRect();
      if (rect.width <= 0) return null;
      const pct = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const range = getSeekableRange(video, fallbackDurationRef.current);
      const relSec = pct * range.duration;
      return { pct: pct * 100, timeSec: range.start + relSec, relSec };
    },
    []
  );

  const updateHoverPreview = useCallback(
    (clientX: number) => {
      const info = getTimeFromClientX(clientX);
      if (!info || !hoverTooltipRef.current || !hoverTimeRef.current) return;
      hoverTooltipRef.current.style.opacity = '1';
      hoverTooltipRef.current.style.left = `${Math.max(7, Math.min(93, info.pct))}%`;
      if (isLive) {
        const range = getSeekableRange(videoRef.current, fallbackDurationRef.current);
        hoverTimeRef.current.textContent = formatOffsetBehindLive(range.end - info.timeSec);
      } else {
        hoverTimeRef.current.textContent = formatVideoTime(info.relSec);
      }
    },
    [getTimeFromClientX, isLive]
  );

  const hideHoverPreview = useCallback(() => {
    if (hoverTooltipRef.current) hoverTooltipRef.current.style.opacity = '0';
  }, []);

  const handleScrubPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const video = videoRef.current;
    if (!video) return;
    isDraggingRef.current = true;
    // Pause wasted forward downloads & downscale ABR cap for instant zero-lag scrubbing
    if (hasHls && hlsRef.current) {
      try {
        hlsRef.current.stopLoad();
        if (selectedQualityId === -1) {
          hlsRef.current.autoLevelCapping = 1;
        }
      } catch {}
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const info = getTimeFromClientX(e.clientX);
    if (info) {
      paintTimeline(info.timeSec);
      updateHoverPreview(e.clientX);
    }
    startRafLoop();
    clearHideTimer();
  };

  const handleScrubPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    updateHoverPreview(e.clientX);
    if (!isDraggingRef.current) return;
    const info = getTimeFromClientX(e.clientX);
    if (info) {
      paintTimeline(info.timeSec);
    }
  };

  const handleScrubPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const info = getTimeFromClientX(e.clientX);
    if (info && videoRef.current) {
      const prevTime = videoRef.current.currentTime || 0;
      const isLargeJump = Math.abs(info.timeSec - prevTime) > 10;
      try {
        videoRef.current.currentTime = info.timeSec;
      } catch {
        // ignore
      }
      if (hasHls && hlsRef.current) {
        const hls = hlsRef.current;
        try {
          const targets = getRecommendedBufferTargets(isLive);
          // Discard old distant back-buffer segments immediately on large rewind/seek jumps
          hls.config.backBufferLength = isLargeJump ? 12 : targets.backBufferLength;
          hls.startLoad(info.timeSec);
          if (selectedQualityId === -1) {
            window.setTimeout(() => {
              if (hlsRef.current === hls && !isDraggingRef.current) {
                hls.autoLevelCapping = -1;
                hls.config.backBufferLength = targets.backBufferLength;
              }
            }, 1400);
          }
        } catch {}
      }
      paintTimeline(info.timeSec);
    } else if (hasHls && hlsRef.current) {
      try {
        if (selectedQualityId === -1) hlsRef.current.autoLevelCapping = -1;
        hlsRef.current.startLoad();
      } catch {}
    }
    hideHoverPreview();
    scheduleAutoHide();
  };

  // ---------------------------------------------------------------------------
  // Stage Tap & Double-Tap Seek (-10s left 30%, +10s right 30%)
  // ---------------------------------------------------------------------------
  const handleStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-player-control]')) return;
    if (isLockedRef.current) return;

    if (settingsOpenRef.current !== 'none') {
      setSettingsOpen('none');
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const relX = rect.width > 0 ? (e.clientX - rect.left) / rect.width : 0.5;
    const side: 'left' | 'right' | 'center' = relX <= 0.3 ? 'left' : relX >= 0.7 ? 'right' : 'center';
    const now = Date.now();

    if (side !== 'center' && now - lastTapRef.current.time < 280 && lastTapRef.current.side === side) {
      // Double-tap seek
      if (tapTimerRef.current !== null) {
        window.clearTimeout(tapTimerRef.current);
        tapTimerRef.current = null;
      }
      lastTapRef.current = { time: 0, side: 'center' };
      seekBy(side === 'left' ? -10 : 10, side);
      return;
    }

    lastTapRef.current = { time: now, side };
    if (tapTimerRef.current !== null) window.clearTimeout(tapTimerRef.current);
    tapTimerRef.current = window.setTimeout(() => {
      tapTimerRef.current = null;
      setControlsVisible((prev) => {
        const next = !prev;
        clearHideTimer();
        if (next && isPlayingRef.current && settingsOpenRef.current === 'none') {
          hideTimerRef.current = window.setTimeout(() => setControlsVisible(false), AUTO_HIDE_MS);
        }
        return next;
      });
    }, 220);
  };

  // ---------------------------------------------------------------------------
  // Keyboard Shortcuts
  // ---------------------------------------------------------------------------
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const key = e.key.toLowerCase();
      if (e.key === ' ' || key === 'k') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'ArrowLeft' || key === 'j') {
        e.preventDefault();
        seekBy(-10, 'left');
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        seekBy(10, 'right');
      } else if (key === 'l') {
        e.preventDefault();
        if (isLive) jumpToLiveEdge();
        else seekBy(10, 'right');
      } else if (/^[0-9]$/.test(key) && !isLive && videoRef.current) {
        const video = videoRef.current;
        const range = getSeekableRange(video, fallbackDurationRef.current);
        if (range.duration > 0) {
          e.preventDefault();
          const pct = Number(key) / 10;
          video.currentTime = range.start + range.duration * pct;
          paintTimeline();
          showActionHud(`${Number(key) * 10}%`);
          revealControls();
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        handleVolumeChange((isMutedRef.current ? 0 : volumeRef.current) + 0.05);
        revealControls();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        handleVolumeChange((isMutedRef.current ? 0 : volumeRef.current) - 0.05);
        revealControls();
      } else if (key === 'm') {
        e.preventDefault();
        toggleMute();
        revealControls();
      } else if (key === 'f') {
        e.preventDefault();
        void toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isLive, togglePlay, seekBy, handleVolumeChange, toggleMute, toggleFullscreen, jumpToLiveEdge, revealControls, paintTimeline, showActionHud]);

  const handleCaptureSnapshot = useCallback(() => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      showActionHud('Frame not ready');
      return;
    }
    try {
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      const safeName = (title || 'lecture').replace(/[^a-z0-9-_]+/gi, '_').slice(0, 40);
      link.href = dataUrl;
      link.download = `${safeName}_${Math.round(video.currentTime || 0)}s.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      showActionHud('Snapshot saved');
    } catch {
      showActionHud('Snapshot unavailable');
    }
  }, [title, showActionHud]);

  const VolumeIcon = isMuted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;
  const activeQualityLabel = qualities.find((q) => q.id === selectedQualityId)?.label || 'Auto';
  const chromeShown = !isLocked && (controlsVisible || !isPlaying || settingsOpen !== 'none');
  const drawerVisible = Boolean((isFullscreen || isLandscapeViewport) && fullscreenDrawerContent);

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      aria-label={`Study video player: ${title}`}
      className={`relative w-full bg-black overflow-hidden select-none flex flex-row focus:outline-none ${
        isFullscreen
          ? 'h-screen w-screen rounded-none'
          : 'aspect-video rounded-none sm:rounded-2xl shadow-[0_24px_60px_-20px_rgba(2,6,23,0.75)] ring-1 ring-white/10'
      }`}
    >
      {/* Main Video Stage */}
      <div
        onClick={handleStageClick}
        onPointerMove={(e) => {
          if (e.pointerType === 'mouse' && !isLockedRef.current) {
            revealControls();
          }
        }}
        onPointerLeave={() => {
          if (isPlayingRef.current && settingsOpenRef.current === 'none') {
            scheduleAutoHide();
          }
        }}
        onTouchStart={(e) => {
          if (isLockedRef.current || e.touches.length !== 1) return;
          const t = e.touches[0];
          const rect = e.currentTarget.getBoundingClientRect();
          const isRight = t.clientX - rect.left > rect.width * 0.5;
          touchSwipeRef.current = {
            startX: t.clientX,
            startY: t.clientY,
            mode: isRight ? 'volume' : 'brightness',
            startVal: isRight ? (isMutedRef.current ? 0 : volumeRef.current) : videoBrightness,
          };
        }}
        onTouchMove={(e) => {
          const sw = touchSwipeRef.current;
          if (!sw || isLockedRef.current || e.touches.length !== 1) return;
          const t = e.touches[0];
          const dy = sw.startY - t.clientY;
          const dx = Math.abs(t.clientX - sw.startX);
          if (Math.abs(dy) < 14 || dx > Math.abs(dy)) return;
          const delta = dy / 180;
          if (sw.mode === 'volume') {
            const nextVol = Math.max(0, Math.min(1, sw.startVal + delta));
            handleVolumeChange(nextVol);
            showActionHud(`Volume ${Math.round(nextVol * 100)}%`);
          } else {
            const nextB = Math.max(0.45, Math.min(1.5, sw.startVal + delta));
            setVideoBrightness(nextB);
            showActionHud(`Brightness ${Math.round(nextB * 100)}%`);
          }
        }}
        onTouchEnd={() => {
          touchSwipeRef.current = null;
        }}
        className={`relative flex-1 min-w-0 h-full bg-black overflow-hidden ${
          !chromeShown && isPlaying && !isLocked ? 'cursor-none' : 'cursor-pointer'
        }`}
      >
        <video
          ref={videoRef}
          poster={poster}
          playsInline
          crossOrigin={
            typeof window !== 'undefined' &&
            (activeSrc.startsWith('/') || activeSrc.startsWith(window.location.origin))
              ? 'anonymous'
              : undefined
          }
          preload={shouldPreloadAuto ? 'auto' : 'metadata'}
          style={videoBrightness !== 1 ? { filter: `brightness(${videoBrightness})` } : undefined}
          className="w-full h-full object-contain bg-black"
          onLoadedMetadata={() => {
            const pending = pendingSeekRef.current;
            if (pending && videoRef.current) {
              pendingSeekRef.current = null;
              try {
                videoRef.current.currentTime = pending.timeSec;
                if (pending.resumePlay) void videoRef.current.play().catch(() => {});
              } catch {
                // ignore
              }
            } else {
              void applyResumeIfAvailable();
            }
            paintTimeline();
          }}
          onLoadedData={() => {
            setIsBuffering(false);
            paintTimeline();
          }}
          onDurationChange={() => paintTimeline()}
          onProgress={() => paintTimeline()}
          onPlay={() => {
            setIsPlaying(true);
            isPlayingRef.current = true;
            setIsBuffering(false);
            setStreamError(null);
            startRafLoop();
            scheduleAutoHide();
          }}
          onPause={() => {
            setIsPlaying(false);
            isPlayingRef.current = false;
            stopRafLoop();
            paintTimeline();
            persistProgress(true);
            clearHideTimer();
            if (!isLockedRef.current) setControlsVisible(true);
          }}
          onEnded={() => {
            setIsPlaying(false);
            isPlayingRef.current = false;
            stopRafLoop();
            paintTimeline();
            setControlsVisible(true);
          }}
          onWaiting={() => setIsBuffering(true)}
          onPlaying={() => {
            setIsBuffering(false);
            setStreamError(null);
          }}
          onCanPlay={() => {
            setIsBuffering(false);
            paintTimeline();
          }}
          onError={(e) => {
            // Let hls.js handle fatal HLS errors first
            if (hasHls && hlsRef.current) return;
            setIsBuffering(false);
            const errCode = (e.currentTarget as HTMLVideoElement)?.error?.code;
            if (errCode === 2) {
              setStreamError('Network error while loading this video. Check your connection and retry.');
            } else if (errCode === 3) {
              setStreamError('Video playback failed to decode. Try retrying or uploading an MP4 file.');
            } else if (errCode === 4) {
              setStreamError('This video format could not be played or the file is unavailable.');
            } else {
              setStreamError('Unable to load this video. Please tap Retry.');
            }
          }}
        />

        {/* Transient Action HUD (Playing, Paused, Speed, Volume, Quality) */}
        {actionHud && !isLocked && (
          <div
            key={actionHud.key}
            className="pointer-events-none absolute top-14 sm:top-16 left-1/2 -translate-x-1/2 z-[25] px-3.5 py-1.5 rounded-full bg-black/75 backdrop-blur-md border border-white/15 text-white text-xs font-semibold tracking-wide shadow-xl whitespace-nowrap"
          >
            {actionHud.label}
          </div>
        )}

        {/* Dynamic Anti-Piracy Watermark (repositions every 10s, stays inside fullscreen) */}
        <div
          ref={watermarkRef}
          aria-hidden="true"
          className="study-watermark-float pointer-events-none absolute top-0 left-0 z-[12] px-2.5 py-1 rounded bg-black/25 text-white/75 text-[10.5px] sm:text-xs font-mono tracking-wide whitespace-nowrap"
        >
          {watermarkLabel}
        </div>

        {/* Double-Tap Seek Ripple Feedback */}
        {seekRipple && (
          <div
            key={seekRipple.key}
            className={`pointer-events-none absolute inset-y-0 w-[34%] z-[15] flex items-center justify-center ${
              seekRipple.side === 'left' ? 'left-0' : 'right-0'
            }`}
          >
            <div className="relative flex flex-col items-center justify-center text-white">
              <span className="study-seek-ripple absolute w-24 h-24 rounded-full bg-white/25" />
              <div className="relative z-10 flex items-center gap-1 text-sm font-bold tabular-nums drop-shadow">
                {seekRipple.side === 'left' ? (
                  <RotateCcw className="w-5 h-5" />
                ) : (
                  <RotateCw className="w-5 h-5" />
                )}
                <span>{seekRipple.delta > 0 ? `+${seekRipple.delta}s` : `${seekRipple.delta}s`}</span>
              </div>
            </div>
          </div>
        )}

        {/* Resume Notification (non-blocking, recorded lectures only) */}
        {!isLive && resumeNoticeSec !== null && !isLocked && (
          <div
            data-player-control
            onClick={(e) => e.stopPropagation()}
            className={`absolute left-3 sm:left-4 z-30 flex items-center gap-2.5 px-3 py-1.5 rounded-lg bg-neutral-950/90 border border-white/15 text-xs text-slate-100 shadow-xl transition-[top,opacity] duration-200 ${
              chromeShown ? 'top-14 sm:top-16' : 'top-3'
            }`}
          >
            <span className="tabular-nums">Resumed at {formatVideoTime(resumeNoticeSec)}</span>
            <button
              type="button"
              onClick={() => {
                if (videoRef.current) {
                  videoRef.current.currentTime = 0;
                  paintTimeline(0);
                }
                setResumeNoticeSec(null);
              }}
              className="text-sky-400 hover:text-sky-300 font-semibold cursor-pointer whitespace-nowrap"
            >
              Start over
            </button>
            <button
              type="button"
              onClick={() => setResumeNoticeSec(null)}
              aria-label="Dismiss resume notice"
              className="text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Tap to Unmute (browser autoplay fallback) */}
        {autoplayBlocked && (
          <button
            type="button"
            data-player-control
            onClick={(e) => {
              e.stopPropagation();
              handleUnmuteTap();
            }}
            className="absolute top-14 left-1/2 -translate-x-1/2 z-30 min-h-[40px] px-4 rounded-full bg-amber-400 hover:bg-amber-300 text-neutral-950 font-bold text-xs sm:text-sm inline-flex items-center gap-2 shadow-2xl border border-white/30 cursor-pointer active:scale-95 transition-transform whitespace-nowrap"
          >
            <VolumeX className="w-4 h-4 shrink-0" />
            <span>Tap to Unmute</span>
          </button>
        )}

        {/* Screen Lock Floating Unlock Button */}
        {isLocked && (
          <button
            type="button"
            data-player-control
            onClick={(e) => {
              e.stopPropagation();
              setIsLocked(false);
              setControlsVisible(true);
              scheduleAutoHide();
            }}
            aria-label="Unlock screen controls"
            className="absolute top-4 left-4 z-40 h-10 px-3.5 rounded-xl bg-black/75 hover:bg-black/90 border border-white/25 text-white text-xs font-semibold inline-flex items-center gap-2 shadow-xl cursor-pointer transition-colors"
          >
            <Lock className="w-4 h-4 text-amber-300" />
            <span>Screen Locked · Tap to Unlock</span>
          </button>
        )}

        {/* Non-blocking Buffering Spinner */}
        {isBuffering && !streamError && (
          <div className="pointer-events-none absolute inset-0 z-[16] flex items-center justify-center">
            <div className="p-3 rounded-full bg-black/55 border border-white/15 backdrop-blur-sm">
              <Loader2 className="w-6 h-6 text-white animate-spin" />
            </div>
          </div>
        )}

        {/* Resilient Stream Error Overlay */}
        {streamError && (
          <div
            data-player-control
            onClick={(e) => e.stopPropagation()}
            className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 p-6 text-center bg-neutral-950/92 text-slate-100"
          >
            <AlertCircle className="w-9 h-9 text-rose-400" />
            <p className="text-sm font-semibold max-w-sm leading-snug">{streamError}</p>
            <button
              type="button"
              onClick={handleRetryStream}
              className="h-10 px-5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold inline-flex items-center gap-2 cursor-pointer transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Retry</span>
            </button>
          </div>
        )}

        {/* Center Play / Pause Button (only shown when paused or revealed with no buffering/error) */}
        {!isLocked && !isBuffering && !streamError && !isPlaying && (
          <button
            type="button"
            data-player-control
            onClick={(e) => {
              e.stopPropagation();
              togglePlay();
            }}
            aria-label="Play video"
            className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[18] w-16 h-16 sm:w-[72px] sm:h-[72px] rounded-full bg-black/65 hover:bg-sky-500/90 border border-white/25 text-white flex items-center justify-center shadow-[0_14px_40px_rgba(0,0,0,0.6)] backdrop-blur-md transition-transform duration-150 hover:scale-105 active:scale-95 cursor-pointer"
          >
            <Play className="w-7 h-7 sm:w-8 sm:h-8 fill-current ml-0.5" />
          </button>
        )}

        {/* TOP OVERLAY BAR */}
        <div
          data-player-control
          onClick={(e) => e.stopPropagation()}
          className={`absolute inset-x-0 top-0 z-20 px-3 sm:px-4 pt-2.5 sm:pt-3 pb-8 bg-gradient-to-b from-black/75 via-black/35 to-transparent flex items-center justify-between gap-3 transition-[transform,opacity,visibility] duration-250 ease-out ${
            chromeShown
              ? 'translate-y-0 opacity-100 visible pointer-events-auto'
              : '-translate-y-[120%] opacity-0 invisible pointer-events-none'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0 text-white">
            {(onBack || isFullscreen) && (
              <button
                type="button"
                onClick={() => {
                  if (isFullscreen) {
                    void toggleFullscreen();
                  } else {
                    onBack?.();
                  }
                }}
                aria-label={isFullscreen ? 'Minimize from fullscreen' : 'Go back'}
                className="w-9 h-9 rounded-lg hover:bg-white/15 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <p className="text-xs sm:text-sm font-semibold truncate leading-tight drop-shadow">{title}</p>
                {isLive && (
                  <span className="px-1.5 py-0.5 rounded bg-rose-600 text-[9px] font-bold uppercase tracking-wider text-white shrink-0">
                    {isCatchingUp ? 'Syncing' : 'Live'}
                  </span>
                )}
              </div>
              {subtitle && <p className="text-[11px] text-slate-300/90 truncate">{subtitle}</p>}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0 text-white relative">
            <button
              type="button"
              onClick={handleCaptureSnapshot}
              aria-label="Save board frame snapshot"
              title="Save Frame Snapshot (PNG)"
              className="w-9 h-9 rounded-xl bg-black/40 backdrop-blur-md border border-white/10 hover:bg-white/15 inline-flex items-center justify-center cursor-pointer transition-colors"
            >
              <Camera className="w-4 h-4 shrink-0" />
            </button>
            <button
              type="button"
              onClick={() => {
                setSettingsOpen((cur) => (cur === 'none' ? 'main' : 'none'));
              }}
              aria-label="Player settings"
              title="Quality & Speed"
              className={`h-9 px-2.5 rounded-xl bg-black/40 backdrop-blur-md border border-white/10 inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer transition-colors whitespace-nowrap ${
                settingsOpen !== 'none' ? 'bg-white/20 text-sky-300 border-sky-400/40' : 'hover:bg-white/15'
              }`}
            >
              <Settings className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline tabular-nums">
                {isLive ? activeQualityLabel : `${playbackRate}x · ${activeQualityLabel}`}
              </span>
            </button>

            {/* Settings Popover (Quality + Playback Speed) */}
            {settingsOpen !== 'none' && (
              <div
                data-player-control
                className="absolute top-11 right-0 w-56 max-h-[min(60dvh,280px)] overflow-y-auto rounded-xl bg-neutral-950/95 backdrop-blur-xl border border-white/15 shadow-2xl text-xs text-slate-100 z-50"
              >
                {settingsOpen === 'main' && (
                  <div className="p-1.5 space-y-0.5">
                    <button
                      type="button"
                      onClick={() => setSettingsOpen('quality')}
                      className="w-full px-3 py-2.5 rounded-lg flex items-center justify-between hover:bg-white/10 cursor-pointer"
                    >
                      <span className="text-slate-200 font-medium">Quality</span>
                      <span className="text-sky-300 font-semibold inline-flex items-center gap-1">
                        {activeQualityLabel}
                        <ChevronRight className="w-3.5 h-3.5" />
                      </span>
                    </button>
                    {!isLive && (
                      <button
                        type="button"
                        onClick={() => setSettingsOpen('speed')}
                        className="w-full px-3 py-2.5 rounded-lg flex items-center justify-between hover:bg-white/10 cursor-pointer"
                      >
                        <span className="text-slate-200 font-medium">Playback Speed</span>
                        <span className="text-sky-300 font-semibold tabular-nums inline-flex items-center gap-1">
                          {playbackRate}x
                          <ChevronRight className="w-3.5 h-3.5" />
                        </span>
                      </button>
                    )}
                  </div>
                )}

                {settingsOpen === 'quality' && (
                  <div className="py-1">
                    <button
                      type="button"
                      onClick={() => setSettingsOpen('main')}
                      className="w-full px-3 py-2 text-left text-[11px] font-semibold text-slate-300 border-b border-white/10 hover:bg-white/5 flex items-center gap-1 cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      Quality
                    </button>
                    {qualities.map((q) => (
                      <button
                        key={`${q.id}-${q.label}`}
                        type="button"
                        onClick={() => handleQualitySelect(q)}
                        className="w-full px-3.5 py-2 flex items-center justify-between hover:bg-white/10 cursor-pointer"
                      >
                        <span className="tabular-nums font-medium">{q.label}</span>
                        {selectedQualityId === q.id && <Check className="w-3.5 h-3.5 text-sky-400" />}
                      </button>
                    ))}
                  </div>
                )}

                {settingsOpen === 'speed' && (
                  <div className="py-1">
                    <button
                      type="button"
                      onClick={() => setSettingsOpen('main')}
                      className="w-full px-3 py-2 text-left text-[11px] font-semibold text-slate-300 border-b border-white/10 hover:bg-white/5 flex items-center gap-1 cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      Playback Speed
                    </button>
                    {SPEED_OPTIONS.map((rate) => (
                      <button
                        key={rate}
                        type="button"
                        onClick={() => {
                          setPlaybackRate(rate);
                          showActionHud(`Speed: ${rate}x`);
                          setSettingsOpen('none');
                        }}
                        className="w-full px-3.5 py-2 flex items-center justify-between hover:bg-white/10 cursor-pointer"
                      >
                        <span className="tabular-nums">{rate === 1 ? '1x (Normal)' : `${rate}x`}</span>
                        {playbackRate === rate && <Check className="w-3.5 h-3.5 text-sky-400" />}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* BOTTOM FLOATING FROSTED-GLASS CONTROL TRAY */}
        <div
          data-player-control
          onClick={(e) => e.stopPropagation()}
          className={`absolute inset-x-0 bottom-0 z-20 px-2 pb-2 sm:px-3 sm:pb-3 pt-6 transition-[transform,opacity,visibility] duration-250 ease-out ${
            chromeShown
              ? 'translate-y-0 opacity-100 visible pointer-events-auto'
              : 'translate-y-[125%] opacity-0 invisible pointer-events-none'
          }`}
        >
          <div className="rounded-2xl bg-neutral-950/72 backdrop-blur-xl border border-white/12 shadow-[0_14px_38px_rgba(0,0,0,0.6)] px-2.5 sm:px-3.5 pt-1.5 pb-1.5 sm:pb-2">
            {/* Interactive Timeline / DVR Scrub Bar (100% direct-DOM updated at 60fps) */}
            <div
              ref={scrubTrackRef}
              role="slider"
              aria-label={isLive ? 'Live stream DVR timeline' : 'Video progress timeline'}
              aria-valuemin={0}
              aria-valuemax={100}
              tabIndex={0}
              onPointerDown={handleScrubPointerDown}
              onPointerMove={handleScrubPointerMove}
              onPointerUp={handleScrubPointerUp}
              onPointerCancel={handleScrubPointerUp}
              onMouseLeave={hideHoverPreview}
              className="relative h-7 flex items-center cursor-pointer group/scrub touch-none"
            >
              {/* Hover timestamp preview tooltip (direct-DOM updated) */}
              <div
                ref={hoverTooltipRef}
                className="pointer-events-none absolute -top-8 -translate-x-1/2 px-2.5 py-0.5 rounded-lg bg-neutral-950/95 border border-white/20 text-white text-[11px] font-semibold tabular-nums shadow-xl opacity-0 transition-opacity duration-100 whitespace-nowrap"
              >
                <span ref={hoverTimeRef}>00:00</span>
              </div>

              <div className="relative w-full h-1.5 group-hover/scrub:h-2.5 rounded-full bg-white/25 overflow-hidden transition-[height] duration-150">
                {/* Buffered indicator */}
                <div
                  ref={bufferedFillRef}
                  className="absolute inset-y-0 left-0 bg-white/35 rounded-full"
                />
                {/* Played progress indicator */}
                <div
                  ref={progressFillRef}
                  className={`absolute inset-y-0 left-0 rounded-full ${
                    isLive ? 'bg-rose-500' : 'bg-gradient-to-r from-sky-400 to-cyan-300'
                  }`}
                />
                {/* Optional Chapter ticks */}
                {!isLive &&
                  sortedChapters.length > 0 &&
                  (() => {
                    const total = getSeekableRange(videoRef.current, fallbackDurationRef.current).duration;
                    if (total <= 0) return null;
                    return sortedChapters.map((ch) => {
                      const pct = Math.max(0, Math.min(100, (ch.timeSec / total) * 100));
                      return (
                        <span
                          key={ch.id}
                          title={ch.label}
                          className="absolute top-0 bottom-0 w-0.5 bg-black/75"
                          style={{ left: `${pct}%` }}
                        />
                      );
                    });
                  })()}
              </div>

              {/* Scrubber Thumb */}
              <div
                ref={progressThumbRef}
                className={`pointer-events-none absolute w-4 h-4 rounded-full -translate-x-1/2 shadow-[0_2px_10px_rgba(0,0,0,0.65)] transition-transform duration-150 group-hover/scrub:scale-120 ${
                  isLive ? 'bg-rose-500 ring-2 ring-white' : 'bg-white ring-2 ring-sky-400'
                }`}
              />
            </div>

            {/* Control Buttons Row */}
            <div className="flex items-center justify-between gap-1 text-white pt-0.5">
              {/* Left Group */}
              <div className="flex items-center gap-0.5 sm:gap-1 min-w-0">
                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
                  className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center rounded-xl hover:bg-white/15 active:scale-95 transition-transform cursor-pointer shrink-0"
                >
                  {isPlaying ? (
                    <Pause className="w-5 h-5 fill-current" />
                  ) : (
                    <Play className="w-5 h-5 fill-current ml-0.5" />
                  )}
                </button>

                {!isLive && (
                  <>
                    <button
                      type="button"
                      onClick={() => seekBy(-10, 'left')}
                      aria-label="Rewind 10 seconds"
                      title="Rewind 10s (←)"
                      className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center rounded-xl hover:bg-white/15 active:scale-95 transition-transform cursor-pointer relative shrink-0"
                    >
                      <RotateCcw className="w-4 h-4" />
                      <span className="absolute text-[7px] font-black mt-0.5 tabular-nums">10</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => seekBy(10, 'right')}
                      aria-label="Forward 10 seconds"
                      title="Forward 10s (→)"
                      className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center rounded-xl hover:bg-white/15 active:scale-95 transition-transform cursor-pointer relative shrink-0"
                    >
                      <RotateCw className="w-4 h-4" />
                      <span className="absolute text-[7px] font-black mt-0.5 tabular-nums">10</span>
                    </button>
                  </>
                )}

                {/* Volume Button + Expanding Slider with % */}
                <div className="flex items-center group/vol shrink-0">
                  <button
                    type="button"
                    onClick={toggleMute}
                    aria-label={isMuted ? 'Unmute' : 'Mute'}
                    title={isMuted ? 'Unmute (M)' : 'Mute (M)'}
                    className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center rounded-xl hover:bg-white/15 active:scale-95 transition-transform cursor-pointer"
                  >
                    <VolumeIcon className={`w-4 h-4 sm:w-[18px] sm:h-[18px] ${isMuted ? 'text-rose-300' : ''}`} />
                  </button>
                  <div className="hidden sm:flex items-center gap-1.5 w-0 group-hover/vol:w-28 focus-within:w-28 overflow-hidden transition-[width] duration-200 ease-out">
                    <input
                      type="range"
                      aria-label="Volume"
                      min={0}
                      max={1}
                      step={0.05}
                      value={isMuted ? 0 : volume}
                      onChange={(e) => handleVolumeChange(Number(e.target.value))}
                      className="w-18 accent-sky-400 cursor-pointer ml-0.5"
                    />
                    <span className="text-[10px] text-slate-300 font-semibold tabular-nums w-7 shrink-0">
                      {isMuted ? '0%' : `${Math.round(volume * 100)}%`}
                    </span>
                  </div>
                </div>

                {/* Live Badge OR Direct-DOM Timecode */}
                {isLive ? (
                  <button
                    ref={liveEdgeBtnRef}
                    data-at-live="true"
                    type="button"
                    onClick={jumpToLiveEdge}
                    title="Jump to real-time live edge (L)"
                    className="study-player-live-btn h-7 px-2.5 ml-1 rounded-lg bg-rose-600/90 hover:bg-rose-500 border border-rose-400/50 text-white text-[11px] font-bold tracking-wide uppercase inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0"
                  >
                    <span className="study-live-dot w-2 h-2 rounded-full bg-white shrink-0" />
                    <span ref={timeTextRef} className="tabular-nums">
                      Live
                    </span>
                  </button>
                ) : (
                  <span
                    ref={timeTextRef}
                    className="text-[11px] sm:text-xs font-medium tabular-nums text-white/95 ml-1 whitespace-nowrap shrink-0"
                  >
                    00:00 / --:--
                  </span>
                )}
              </div>

              {/* Right Group */}
              <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
                {!isLive && (
                  <button
                    type="button"
                    onClick={() => {
                      const nextIdx = (SPEED_OPTIONS.indexOf(playbackRate) + 1) % SPEED_OPTIONS.length;
                      const nextRate = SPEED_OPTIONS[nextIdx];
                      setPlaybackRate(nextRate);
                      showActionHud(`Speed: ${nextRate}x`);
                    }}
                    title="Cycle playback speed"
                    aria-label={`Playback speed ${playbackRate}x`}
                    className={`h-8 sm:h-9 px-2 sm:px-2.5 flex items-center justify-center rounded-xl hover:bg-white/15 active:scale-95 text-[11px] sm:text-xs font-bold tabular-nums cursor-pointer whitespace-nowrap border transition-colors ${
                      playbackRate !== 1
                        ? 'text-sky-300 border-sky-400/35 bg-sky-500/15'
                        : 'text-white border-transparent'
                    }`}
                  >
                    {playbackRate}x
                  </button>
                )}

                {onToggleComments && (
                  <button
                    type="button"
                    onClick={onToggleComments}
                    aria-label="Comments"
                    title="Comments"
                    className="w-8 h-8 sm:w-9 sm:h-9 flex items-center justify-center rounded-xl hover:bg-white/15 active:scale-95 transition-transform cursor-pointer"
                  >
                    <MessageSquare className="w-4 h-4" />
                  </button>
                )}

                {onToggleNotes && (
                  <button
                    type="button"
                    onClick={onToggleNotes}
                    aria-label="Notes and materials"
                    title="Notes & Materials"
                    className="w-8 h-8 sm:w-9 sm:h-9 flex items-center justify-center rounded-xl hover:bg-white/15 active:scale-95 transition-transform cursor-pointer"
                  >
                    <FileText className="w-4 h-4" />
                  </button>
                )}

                {onToggleDetails && (
                  <button
                    type="button"
                    onClick={onToggleDetails}
                    aria-label="Lecture details"
                    title="Details"
                    className="hidden md:flex w-9 h-9 items-center justify-center rounded-xl hover:bg-white/15 active:scale-95 transition-transform cursor-pointer"
                  >
                    <Info className="w-4 h-4" />
                  </button>
                )}

                {/* Screen Lock Toggle (prevents accidental taps while taking notes) */}
                <button
                  type="button"
                  onClick={() => {
                    setIsLocked(true);
                    setSettingsOpen('none');
                    setControlsVisible(false);
                  }}
                  aria-label="Lock screen controls"
                  title="Lock controls"
                  className="w-8 h-8 sm:w-9 sm:h-9 flex items-center justify-center rounded-xl hover:bg-white/15 active:scale-95 transition-transform cursor-pointer"
                >
                  <Unlock className="w-4 h-4" />
                </button>

                {typeof document !== 'undefined' && 'pictureInPictureEnabled' in document && (
                  <button
                    type="button"
                    onClick={() => void togglePiP()}
                    aria-label="Picture in Picture"
                    title="Picture in Picture"
                    className="hidden sm:flex w-9 h-9 items-center justify-center rounded-xl hover:bg-white/15 active:scale-95 transition-transform cursor-pointer"
                  >
                    <PictureInPicture2 className="w-4 h-4" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => void toggleFullscreen()}
                  aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
                  title={isFullscreen ? 'Exit fullscreen (F)' : 'Fullscreen (F)'}
                  className="w-8 h-8 sm:w-9 sm:h-9 flex items-center justify-center rounded-xl hover:bg-white/15 active:scale-95 transition-transform cursor-pointer"
                >
                  {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Side-by-Side Landscape / Fullscreen Drawer (Comments, Notes, Details) */}
      {drawerVisible && (
        <aside
          data-player-control
          onClick={(e) => e.stopPropagation()}
          className="relative z-40 h-full w-[clamp(245px,36vw,360px)] shrink-0 bg-neutral-950/98 border-l border-white/15 text-slate-100 flex flex-col shadow-2xl"
        >
          <div className="h-11 px-3 border-b border-white/12 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1 min-w-0">
              {onToggleComments && onToggleNotes ? (
                <div className="flex items-center gap-1 p-0.5 rounded-lg bg-white/10">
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
                <h3 className="text-xs font-bold text-white truncate">{fullscreenDrawerTitle || 'Panel'}</h3>
              )}
            </div>
            <button
              type="button"
              onClick={() => onCloseFullscreenDrawer?.()}
              aria-label="Close panel"
              className="w-8 h-8 rounded-full hover:bg-white/15 flex items-center justify-center cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex-1 min-h-0 overflow-hidden p-2.5 pb-safe">{fullscreenDrawerContent}</div>
        </aside>
      )}
    </div>
  );
};
