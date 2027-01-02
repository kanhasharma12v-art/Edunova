import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { getSafeHref } from '../lib/safeUrl';
import { createPortal } from 'react-dom';
import {
  enterLiveFullscreenAndLandscape,
  exitLiveFullscreenAndLandscape,
  isNativeFullscreen,
  addFullscreenChangeListener,
  lockLandscapeOrientation,
  setLiveChromeHidden,
  getOrientationCapabilities,
} from '../lib/liveFullscreen';
import {
  computeAdaptiveDvrQuality,
  readPeerConnectionTelemetry,
  type DvrChunkQuality,
  type HybridTelemetrySnapshot,
} from '../lib/hybridMediaEngine';
import { logClassAttendance } from '../lib/engagementClient';
import { useLiveFocusTracker } from '../hooks/useLiveFocusTracker';
import {
  fetchLectureSummary,
  fetchLiveFocusReport,
  formatShortTimestamp,
  updateLectureSummary,
  type LectureSummaryPayload,
  type LiveFocusReport,
} from '../lib/studyOpsClient';
import {
  ChevronLeft,
  Mic,
  MicOff,
  Video,
  VideoOff,
  Monitor,
  MessageSquare,
  HelpCircle,
  BarChart2,
  FolderDown,
  Users,
  MoreHorizontal,
  Send,
  Pin,
  Trash2,
  ExternalLink,
  Plus,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  X,
  Volume2,
  VolumeX,
  Settings,
  Wifi,
  WifiOff,
  RefreshCw,
  PhoneOff,
  ArrowDown,
  UserX,
  Circle,
  Square,
  SwitchCamera,
  SlidersHorizontal,
  SmilePlus,
  PenTool,
  Download,
  Minimize2,
  Maximize2,
  Search,
  Clock,
  Pause,
  Play,
  Lock,
  Minus,
  LayoutGrid,
  Upload,
  ImagePlus,
  Star,
  Reply,
  Pencil,
  History,
  RotateCw,
  PictureInPicture2,
  BookmarkPlus,
  Eye,
} from 'lucide-react';
import {
  collection,
  doc,
  onSnapshot,
  setDoc,
  updateDoc,
  addDoc,
  deleteDoc,
  deleteField,
  query,
  limit,
} from 'firebase/firestore';
import { RoomContext, RoomAudioRenderer } from '@livekit/components-react';
import { Track, type Room } from 'livekit-client';
import { ref as storageRef, uploadBytesResumable, getDownloadURL } from 'firebase/storage';
import { auth, db, storage } from '../lib/firebase';
import {
  LiveClass,
  LiveMessage,
  LiveQuestion,
  LivePoll,
  LiveResource,
  LiveParticipant,
  LiveReactionEvent,
  TeachingMode,
  VideoQualityPreset,
  WhiteboardBackground,
} from '../types';
import { useAuth } from '../context/AuthContext';
import {
  ClassroomRecorder,
  VIDEO_QUALITY_PRESETS,
  applyAudioOutputDevice,
  type IncomingSignal,
} from '../lib/webrtc';
import { useLiveMedia } from '../hooks/useLiveMedia';
import {
  LiveWhiteboard,
  drawBackgroundOnContext,
  getActiveToolLabel,
  type TeacherPresencePayload,
  type WhiteboardCompositeSource,
  type WhiteboardSyncPayload,
} from './LiveWhiteboard';
import { LiveDoubtManager, PresentedQuestionOverlay } from './LiveDoubtManager';
import { LivePollComposer, type LaunchPollPayload, type EditablePollData } from './LivePollComposer';
import {
  LiveDvrBar,
  LiveStudentDock,
  DVR_SPEED_OPTIONS,
  formatBehindLabel,
  type DvrFrameEntry,
  type DvrGapMarker,
} from './LiveStageAndDvrControls';
import { FastChatComposer, FastChatMessageList } from './FastChatPanel';
import {
  HistoricalWhiteboardOverlay,
  type HistoricalWhiteboardSnapshot,
} from './HistoricalWhiteboardOverlay';

interface LiveClassroomModalProps {
  isOpen: boolean;
  liveClass: LiveClass;
  initialAudioEnabled?: boolean;
  initialVideoEnabled?: boolean;
  onClose: () => void;
  onClassEnded?: () => void;
}

type DrawerTab = 'chat' | 'participants' | 'qa' | 'polls' | 'resources';

const REACTION_OPTIONS = [
  { emoji: '👍', label: 'Like' },
  { emoji: '😊', label: 'Happy' },
  { emoji: '🔥', label: 'Fire' },
  { emoji: '❓', label: 'Not Understood' },
  { emoji: '✅', label: 'Understood' },
];

const QUALITY_ORDER: VideoQualityPreset[] = ['auto', 'audio-board', '720p', '480p', '360p', '240p'];

function isSafeHttpUrl(raw?: string | null): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw, window.location.origin);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function formatDuration(sec: number): string {
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const rem = sec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(rem)}` : `${pad(mins)}:${pad(rem)}`;
}

// Reusable <video> wrapper that ALWAYS re-binds srcObject whenever mounted/remounted
interface MediaVideoProps {
  stream: MediaStream | null;
  muted?: boolean;
  mirrored?: boolean;
  audioOutputDevice?: string;
  objectFit?: 'cover' | 'contain';
  className?: string;
}

const MediaVideo: React.FC<MediaVideoProps> = ({
  stream,
  muted = false,
  mirrored = false,
  audioOutputDevice,
  objectFit = 'cover',
  className = '',
}) => {
  const ref = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }
    if (stream) {
      el.play().catch(() => {
        // Autoplay may be deferred until user gesture on some mobile browsers
      });
    }
  }, [stream]);

  useEffect(() => {
    if (!muted && ref.current && audioOutputDevice && audioOutputDevice !== 'default') {
      applyAudioOutputDevice(ref.current, audioOutputDevice);
    }
  }, [audioOutputDevice, muted, stream]);

  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted={muted}
      className={`${objectFit === 'contain' ? 'object-contain' : 'object-cover'} ${
        mirrored ? '-scale-x-100' : ''
      } ${className}`}
    />
  );
};

// Persistent off-screen <audio> element (audio-only stream, never display:none) so students ALWAYS hear the teacher across all modes in P2P fallback
const RemoteAudioTrack: React.FC<{
  stream: MediaStream | null;
  muted?: boolean;
  volume?: number;
  audioOutputDevice?: string;
  audioRef: React.MutableRefObject<HTMLAudioElement | null>;
  onAutoplayChange: (blocked: boolean) => void;
}> = React.memo(({ stream, muted = false, volume = 1, audioOutputDevice, audioRef, onAutoplayChange }) => {
  const audioOnlyTrackKey = stream
    ? stream
        .getAudioTracks()
        .filter((t) => t.readyState === 'live')
        .map((t) => t.id)
        .sort()
        .join(',')
    : '';

  const audioOnlyStream = useMemo(() => {
    if (!stream || !audioOnlyTrackKey) return null;
    const tracks = stream.getAudioTracks().filter((t) => t.readyState === 'live');
    return tracks.length > 0 ? new MediaStream(tracks) : null;
  }, [stream, audioOnlyTrackKey]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.muted = muted;
    el.volume = Math.max(0, Math.min(1, volume));
    if (!muted && el.srcObject && el.paused) {
      el.play()
        .then(() => onAutoplayChange(false))
        .catch((err: any) => {
          if (err?.name === 'NotAllowedError') onAutoplayChange(true);
        });
    }
  }, [muted, volume, audioRef, audioOnlyStream, onAutoplayChange]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    if (el.srcObject !== audioOnlyStream) {
      el.srcObject = audioOnlyStream;
    }
    if (!audioOnlyStream || audioOnlyStream.getAudioTracks().length === 0) {
      onAutoplayChange(false);
      return;
    }
    const attemptPlay = () => {
      if (el.muted) return;
      el.play()
        .then(() => onAutoplayChange(false))
        .catch((err: any) => {
          if (err?.name === 'NotAllowedError') {
            onAutoplayChange(true);
          }
        });
    };
    attemptPlay();
    const onReady = () => attemptPlay();
    el.addEventListener('loadedmetadata', onReady);
    el.addEventListener('canplay', onReady);
    const audioTracks = audioOnlyStream.getAudioTracks();
    audioTracks.forEach((t) => t.addEventListener('unmute', onReady));
    return () => {
      el.removeEventListener('loadedmetadata', onReady);
      el.removeEventListener('canplay', onReady);
      audioTracks.forEach((t) => t.removeEventListener('unmute', onReady));
    };
  }, [audioOnlyStream, audioRef, onAutoplayChange]);

  useEffect(() => {
    const el = audioRef.current;
    if (el && audioOutputDevice && audioOutputDevice !== 'default') {
      applyAudioOutputDevice(el, audioOutputDevice);
    }
  }, [audioOutputDevice, audioRef, audioOnlyStream]);

  return (
    <audio
      ref={audioRef}
      autoPlay
      playsInline
      muted={muted}
      className="fixed -left-[9999px] top-0 w-px h-px opacity-0 pointer-events-none overflow-hidden"
      aria-hidden="true"
    />
  );
});

// Camera-off avatar placeholder
const AvatarStage: React.FC<{
  name: string;
  photoURL?: string | null;
  roleLabel?: string;
  subtitle?: string;
  speaking?: boolean;
  compact?: boolean;
}> = ({ name, photoURL, roleLabel, subtitle, speaking, compact }) => {
  const initial = (name || 'U').trim().charAt(0).toUpperCase();
  return (
    <div className="w-full h-full flex flex-col items-center justify-center bg-[radial-gradient(circle_at_50%_35%,#162440_0%,#0a101d_70%)] px-4 text-center">
      <div
        className={`relative rounded-full flex items-center justify-center font-bold text-white shadow-xl border transition-transform duration-200 ${
          compact ? 'w-12 h-12 text-lg' : 'w-24 h-24 sm:w-28 sm:h-28 text-3xl sm:text-4xl'
        } ${
          speaking
            ? 'border-emerald-400 ring-4 ring-emerald-400/35 scale-[1.03]'
            : 'border-white/15'
        } bg-gradient-to-br from-blue-600 to-indigo-700 overflow-hidden`}
      >
        {photoURL && isSafeHttpUrl(photoURL) ? (
          <img src={photoURL} alt={name} loading="lazy" decoding="async" className="w-full h-full object-cover" />
        ) : (
          initial
        )}
      </div>
      {!compact ? (
        <>
          <p className="mt-4 text-base sm:text-lg font-semibold text-white max-w-xs truncate">
            {name}
          </p>
          {roleLabel ? (
            <span className="mt-1 text-[11px] uppercase tracking-[0.08em] font-semibold text-blue-300">
              {roleLabel}
            </span>
          ) : null}
          {subtitle ? (
            <p className="mt-2 text-xs text-slate-400 max-w-sm">{subtitle}</p>
          ) : null}
        </>
      ) : null}
    </div>
  );
};

export const LiveClassroomModal: React.FC<LiveClassroomModalProps> = ({
  isOpen,
  liveClass,
  initialAudioEnabled = true,
  initialVideoEnabled = true,
  onClose,
  onClassEnded,
}) => {
  const { userProfile, currentUser, role, sessionToken } = useAuth();
  const isTeacher = role === 'teacher' || role === 'admin';
  const fallbackUid = `user-${liveClass.id.slice(0, 6)}`;
  const hasStableAuthUid = Boolean(currentUser?.uid || userProfile?.id);
  const currentUid = currentUser?.uid || userProfile?.id || fallbackUid;
  const currentDisplayName =
    userProfile?.displayName || (isTeacher ? 'Instructor' : 'Student');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const autoRecordStartedRef = useRef<boolean>(false);
  const userStoppedRecordingRef = useRef<boolean>(false);

  // Classroom Firestore state
  const [classroomData, setClassroomData] = useState<LiveClass>(liveClass);
  const [messages, setMessages] = useState<LiveMessage[]>([]);
  const [questions, setQuestions] = useState<LiveQuestion[]>([]);
  const [polls, setPolls] = useState<LivePoll[]>([]);
  const [resources, setResources] = useState<LiveResource[]>([]);
  const boardClassResources = useMemo(
    () =>
      resources.map((r) => ({
        id: r.id,
        name: r.name,
        fileUrl: r.fileUrl,
        fileType: r.fileType,
      })),
    [resources]
  );
  const [participants, setParticipants] = useState<LiveParticipant[]>([]);

  // UI & Panel states
  const [activeDrawer, setActiveDrawer] = useState<DrawerTab | null>(null);
  const [chatExpanded, setChatExpanded] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('edunova_live_sidebar_w'));
      if (Number.isFinite(saved) && saved >= 248 && saved <= 520) return saved;
    } catch {}
    return 285;
  });
  const [chatSearchQuery, setChatSearchQuery] = useState('');
  const [replyingTo, setReplyingTo] = useState<LiveMessage | null>(null);
  const [editingPoll, setEditingPoll] = useState<EditablePollData | null>(null);
  const [pollFilter, setPollFilter] = useState<'active' | 'history'>('active');
  const [leaderboardScope, setLeaderboardScope] = useState<string>('overall');
  const [pendingDeletePollId, setPendingDeletePollId] = useState<string | null>(null);
  const startSidebarResize = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      const startX = e.clientX;
      const startW = sidebarWidth;
      const maxW = Math.min(540, Math.round(window.innerWidth * 0.44));
      let latest = startW;
      const onMove = (ev: PointerEvent) => {
        const delta = startX - ev.clientX;
        latest = Math.max(248, Math.min(maxW, startW + delta));
        setSidebarWidth(latest);
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        try {
          localStorage.setItem('edunova_live_sidebar_w', String(latest));
        } catch {}
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [sidebarWidth]
  );
  const [isReactionsOpen, setIsReactionsOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isConnectionInfoOpen, setIsConnectionInfoOpen] = useState(false);
  const [isEndConfirmOpen, setIsEndConfirmOpen] = useState(false);
  const [viewingSharedScreen, setViewingSharedScreen] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [uploadingLiveFile, setUploadingLiveFile] = useState(false);
  const liveFileInputRef = useRef<HTMLInputElement | null>(null);
  const chatInputRef = useRef<HTMLInputElement | null>(null);
  const [mobileSheetMaxH, setMobileSheetMaxH] = useState<string>('68dvh');
  const [teachingMode, setTeachingMode] = useState<TeachingMode>(
    ((liveClass as any).teachingMode as TeachingMode) || 'camera'
  );
  const boardSummaryRef = useRef<string>('');

  // Full-class recording compositor refs (Whiteboard + Screen + Camera + continuous Mic audio)
  const whiteboardCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const whiteboardBgRef = useRef<string>('grid');
  const whiteboardCustomBgRef = useRef<string | undefined>(undefined);
  const whiteboardCompositeRef = useRef<WhiteboardCompositeSource | null>(null);
  const teacherToolPresenceRef = useRef<TeacherPresencePayload | null>(null);
  const [incomingWbPresence, setIncomingWbPresence] = useState<TeacherPresencePayload | null>(null);
  const [incomingBoardSync, setIncomingBoardSync] = useState<WhiteboardSyncPayload | null>(null);
  const compositorCleanupRef = useRef<(() => void) | null>(null);
  const audioCtxResumeFnRef = useRef<(() => void) | null>(null);
  const recImgCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const recBgCacheRef = useRef<{ canvas: HTMLCanvasElement; key: string } | null>(null);
  const recTopBarCacheRef = useRef<{ canvas: HTMLCanvasElement; key: string } | null>(null);
  const recDockCacheRef = useRef<{ canvas: HTMLCanvasElement; key: string } | null>(null);
  const liveModeRef = useRef<TeachingMode>('camera');
  const liveLocalStreamRef = useRef<MediaStream | null>(null);
  const liveScreenStreamRef = useRef<MediaStream | null>(null);
  const liveRemotePeersRef = useRef<any[]>([]);
  const livekitRoomRefForRec = useRef<Room | null>(null);
  const liveCamEnabledRef = useRef<boolean>(false);
  const liveScreenEnabledRef = useRef<boolean>(false);
  const liveMicEnabledRef = useRef<boolean>(false);
  const teacherAudioMutedRef = useRef<boolean>(false);
  const teacherAudioVolumeRef = useRef<number>(1);
  const transcriptLinesRef = useRef<string[]>([]);
  const lastTranscriptLineRef = useRef<string>('');
  const lastSavedBoardUrlRef = useRef<string>('');

  // Built-in zero-config Live Broadcast Relay (NAT-safe fallback, no TURN/SFU required)
  const [relayForced, setRelayForced] = useState(false);
  const [relayFrameUrl, setRelayFrameUrl] = useState<string | null>(null);
  const [relayFrameMode, setRelayFrameMode] = useState<'camera' | 'screen'>('camera');
  const [relayActive, setRelayActive] = useState(false);
  const [relayPublishing, setRelayPublishing] = useState(false);
  const relayLastTsRef = useRef<number>(0);
  const relayObjectUrlRef = useRef<string | null>(null);
  const relayLastFrameReceivedAtRef = useRef<number>(0);
  const relayAudioSeqRef = useRef<number>(0);
  const relayAudioPlayingRef = useRef<boolean>(false);
  const relayAudioQueueRef = useRef<{ url: string; seq: number }[]>([]);
  const relayMissingP2PSinceRef = useRef<number>(0);

  // Rolling Live DVR Playback
  const [dvrBarVisible, setDvrBarVisible] = useState(false);
  const [dvrBehindLive, setDvrBehindLive] = useState(false);
  const [dvrPaused, setDvrPaused] = useState(false);
  const [dvrSpeed, setDvrSpeed] = useState<number>(1);
  const [dvrCursorTs, setDvrCursorTs] = useState<number>(0);
  const [dvrBounds, setDvrBounds] = useState<{ oldest: number; newest: number; count: number }>({
    oldest: 0,
    newest: 0,
    count: 0,
  });
  const [dvrActiveFrame, setDvrActiveFrame] = useState<DvrFrameEntry | null>(null);
  const [dvrServerMode, setDvrServerMode] = useState<boolean>(false);
  const [dvrGaps, setDvrGaps] = useState<DvrGapMarker[]>([]);
  const [dvrHasAudio, setDvrHasAudio] = useState<boolean>(false);
  const [dvrResumePromptMs, setDvrResumePromptMs] = useState<number | null>(null);
  const [dvrResumeTargetTs, setDvrResumeTargetTs] = useState<number | null>(null);
  const [dvrWbSnapshot, setDvrWbSnapshot] = useState<HistoricalWhiteboardSnapshot | null>(null);
  const dvrFramesRef = useRef<DvrFrameEntry[]>([]);
  const dvrAudioRef = useRef<HTMLAudioElement | null>(null);
  const dvrAudioUrlRef = useRef<string | null>(null);
  const dvrAudioStartTsRef = useRef<number>(0);
  const dvrAudioEndTsRef = useRef<number>(0);
  const dvrFrameBlobUrlRef = useRef<string | null>(null);
  const dvrLastWbPushRef = useRef<number>(0);
  const dvrResumeLoadedRef = useRef<boolean>(false);
  const dvrLastProgressSaveRef = useRef<number>(0);
  const dvrLastFetchTsRef = useRef<number>(0);
  const dvrFetchSeqRef = useRef<number>(0);
  const dvrAbortRef = useRef<AbortController | null>(null);
  const dvrLastWbTsRef = useRef<number>(-1);
  const dvrSeekDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dvrLastSeekSaveRef = useRef<number>(0);
  const dvrFrameCacheRef = useRef<
    Map<number, { ts: number; url: string; mode: 'camera' | 'screen' | 'whiteboard'; quality: DvrChunkQuality }>
  >(new Map());
  const dvrFrameInflightRef = useRef<
    Map<number, Promise<{ ts: number; url: string; mode: 'camera' | 'screen' | 'whiteboard'; quality: DvrChunkQuality } | null>>
  >(new Map());
  const dvrAudioPrefetchRef = useRef<{ url: string; startTs: number; endTs: number } | null>(null);
  const dvrAudioPrefetchingForRef = useRef<number>(0);
  const dvrChunkMbpsRef = useRef<number | null>(null);
  const dvrLastAnchorTsRef = useRef<number>(0);
  const hybridTelemetryRef = useRef<HybridTelemetrySnapshot | null>(null);
  const [dvrAbrQuality, setDvrAbrQuality] = useState<DvrChunkQuality>('720p');
  const [dvrBuffering, setDvrBuffering] = useState<boolean>(false);
  const [isPiPActive, setIsPiPActive] = useState<boolean>(false);
  const pipVideoRef = useRef<HTMLVideoElement | null>(null);
  const pipCanvasTimerRef = useRef<number | null>(null);
  const pipStreamRef = useRef<MediaStream | null>(null);
  const mainStageRef = useRef<HTMLDivElement | null>(null);

  // Exit notices (replaces window.alert)
  const [exitNotice, setExitNotice] = useState<{ title: string; body: string } | null>(null);
  const [recordingAudioBlocked, setRecordingAudioBlocked] = useState<boolean>(false);

  // Toast / inline banners
  const [toast, setToast] = useState<{ id: number; text: string; tone?: 'info' | 'warn' | 'success' | 'error' } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = useCallback(
    (text: string, tone: 'info' | 'warn' | 'success' | 'error' = 'info', duration = 3800) => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      setToast({ id: Date.now(), text, tone });
      toastTimerRef.current = setTimeout(() => setToast(null), duration);
    },
    []
  );

  // Reactions state (rate-limited 1.2s, grouped + deduplicated dual-channel)
  const [floatingReactions, setFloatingReactions] = useState<LiveReactionEvent[]>([]);
  const lastReactionSentRef = useRef<number>(0);
  const seenReactionIdsRef = useRef<Set<string>>(new Set());
  const [reactionCountsSession, setReactionCountsSession] = useState<Record<string, number>>({});
  const chatDisabledRef = useRef<boolean>(Boolean(liveClass.chatDisabled));
  const reactionsEnabledRef = useRef<boolean>(liveClass.reactionsEnabled !== false);

  // Auto-hide controls state (default visible briefly, then hides after 4s of inactivity)
  const [controlsVisible, setControlsVisible] = useState(true);
  const autoHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Forced automatic landscape mode when viewport is portrait (frozen while keyboard input is focused!)
  const [isForcedLandscape, setIsForcedLandscape] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      if (window.screen?.orientation?.type) {
        return window.screen.orientation.type.startsWith('portrait');
      }
      if (window.matchMedia) {
        return window.matchMedia('(orientation: portrait)').matches;
      }
    } catch {}
    return window.innerHeight > window.innerWidth;
  });
  const [viewportDims, setViewportDims] = useState<{ w: number; h: number }>(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1024,
    h: typeof window !== 'undefined' ? window.innerHeight : 768,
  }));
  const hasActiveTimedPollRef = useRef<boolean>(false);
  const chromeVisibleRef = useRef<boolean>(true);

  // Chat state (isolated input lives inside FastChatComposer so typing never re-renders the whole modal!)
  const [chatError, setChatError] = useState<string | null>(null);
  const lastChatSentAtRef = useRef<number>(0);
  const [chatMinimized, setChatMinimized] = useState(false);
  const [visibleChatLimit, setVisibleChatLimit] = useState(40);
  const [playerFlash, setPlayerFlash] = useState<{ label: string; side: 'left' | 'center' | 'right'; seq: number } | null>(null);
  const playerFlashTimerRef = useRef<number | null>(null);
  const lastStageTapRef = useRef<{ time: number; side: 'left' | 'center' | 'right' }>({ time: 0, side: 'center' });
  const [serverMessages, setServerMessages] = useState<LiveMessage[]>([]);
  const [pendingMessages, setPendingMessages] = useState<LiveMessage[]>([]);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [participantSearch, setParticipantSearch] = useState('');
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const [audioAutoplayBlocked, setAudioAutoplayBlocked] = useState(false);
  const [teacherAudioMuted, setTeacherAudioMuted] = useState(false);
  const [teacherAudioVolume, setTeacherAudioVolume] = useState(1);
  const [teacherPipSize, setTeacherPipSize] = useState<'sm' | 'md' | 'lg'>('sm');
  const [teacherPipCorner, setTeacherPipCorner] = useState<'br' | 'tr' | 'bl' | 'tl'>('br');
  const remoteTeacherAudioRef = useRef<HTMLAudioElement | null>(null);
  const relayAudioElRef = useRef<HTMLAudioElement | null>(null);
  const lastSeenMsgCountRef = useRef(0);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const activeDrawerRef = useRef<DrawerTab | null>(null);
  const chatMinimizedRef = useRef<boolean>(false);

  // Merged deduplicated chat messages (Firestore + Server real-time mirror + local sending/failed)
  const mergedMessages = useMemo(() => {
    const byId = new Map<string, LiveMessage>();
    for (const m of serverMessages) byId.set(m.id, m);
    for (const m of messages) byId.set(m.id, m);
    for (const m of pendingMessages) {
      if (!byId.has(m.id)) byId.set(m.id, m);
    }
    return Array.from(byId.values())
      .filter((m) => !m.isDeleted)
      .sort((a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime());
  }, [serverMessages, messages, pendingMessages]);

  useEffect(() => {
    activeDrawerRef.current = activeDrawer;
    chatMinimizedRef.current = chatMinimized;
    if (activeDrawer === 'chat' && !chatMinimized) {
      setUnreadChatCount(0);
      lastSeenMsgCountRef.current = mergedMessages.length;
    }
  }, [activeDrawer, chatMinimized, mergedMessages.length]);

  // Reactive layout + exact visualViewport keyboard tracking (video stays visible, zero black screen, buttons move with keyboard!)
  const [isSideDrawerLayout, setIsSideDrawerLayout] = useState<boolean>(true);
  const [vpBox, setVpBox] = useState<{ top: number; height: number; keyboardOpen: boolean }>(() => ({
    top: 0,
    height: typeof window !== 'undefined' ? (window.visualViewport?.height || window.innerHeight) : 768,
    keyboardOpen: false,
  }));
  const baseViewportHeightRef = useRef<number>(
    typeof window !== 'undefined' ? window.innerHeight : 768
  );

  useEffect(() => {
    const isInputFocused = () => {
      const el = document.activeElement as HTMLElement | null;
      if (!el) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
    };
    const pendingTimers: number[] = [];
    const syncVisualViewport = () => {
      const vv = window.visualViewport;
      const vvH = Math.round(vv && vv.height > 0 ? vv.height : window.innerHeight);
      const vvTop = Math.round(vv && vv.offsetTop >= 0 ? vv.offsetTop : 0);
      if (vvH <= 0) return;
      if (!isInputFocused() && vvH > baseViewportHeightRef.current * 0.85) {
        baseViewportHeightRef.current = Math.max(window.innerHeight, vvH);
      }
      const keyboardOpen =
        isInputFocused() && baseViewportHeightRef.current - vvH > 120;
      setVpBox((prev) =>
        prev.top === vvTop && prev.height === vvH && prev.keyboardOpen === keyboardOpen
          ? prev
          : { top: vvTop, height: vvH, keyboardOpen }
      );
    };
    const updateLayout = (forceOrientationEvent = false) => {
      syncVisualViewport();
      // Only freeze orientation/drawer-layout switching while user is typing so screen never flashes/rotates
      if (!forceOrientationEvent && isInputFocused()) {
        return;
      }
      const vvW = window.visualViewport?.width;
      const vvH = window.visualViewport?.height;
      const rawW = Math.round(vvW && vvW > 0 ? vvW : window.innerWidth);
      const rawH = Math.round(vvH && vvH > 0 ? vvH : window.innerHeight);
      if (rawW <= 0 || rawH <= 0) return;
      baseViewportHeightRef.current = Math.max(window.innerHeight, rawH);

      let portrait = rawH > rawW;
      try {
        if (window.screen?.orientation?.type) {
          portrait = window.screen.orientation.type.startsWith('portrait');
        } else if (window.matchMedia) {
          portrait = window.matchMedia('(orientation: portrait)').matches;
        }
      } catch {}
      setIsForcedLandscape(portrait);
      setViewportDims({ w: rawW, h: rawH });
      setIsSideDrawerLayout(!portrait && rawW >= 640);
    };
    const scheduleSettledLayout = () => {
      updateLayout(true);
      [90, 240, 480].forEach((ms) => {
        const id = window.setTimeout(() => updateLayout(true), ms);
        pendingTimers.push(id);
      });
    };
    const onFocusChange = () => {
      syncVisualViewport();
      window.setTimeout(syncVisualViewport, 120);
      window.setTimeout(syncVisualViewport, 320);
    };
    updateLayout(true);
    const onResize = () => updateLayout(false);
    const onVvScroll = () => syncVisualViewport();
    const onOrientationChange = () => scheduleSettledLayout();
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onOrientationChange);
    window.addEventListener('focusin', onFocusChange);
    window.addEventListener('focusout', onFocusChange);
    window.visualViewport?.addEventListener('resize', onResize);
    window.visualViewport?.addEventListener('scroll', onVvScroll);
    try {
      window.screen?.orientation?.addEventListener?.('change', onOrientationChange);
    } catch {}
    return () => {
      pendingTimers.forEach((id) => window.clearTimeout(id));
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onOrientationChange);
      window.removeEventListener('focusin', onFocusChange);
      window.removeEventListener('focusout', onFocusChange);
      window.visualViewport?.removeEventListener('resize', onResize);
      window.visualViewport?.removeEventListener('scroll', onVvScroll);
      try {
        window.screen?.orientation?.removeEventListener?.('change', onOrientationChange);
      } catch {}
    };
  }, []);

  // Q&A / Poll / Resource form states
  const [isCreatingPoll, setIsCreatingPoll] = useState(false);
  const [endingPollId, setEndingPollId] = useState<string | null>(null);
  const [endingPollCorrectId, setEndingPollCorrectId] = useState<string | null>(null);
  const [dismissedPollKeys, setDismissedPollKeys] = useState<Record<string, boolean>>({});
  const [isAddingResource, setIsAddingResource] = useState(false);
  const [newResName, setNewResName] = useState('');
  const [newResUrl, setNewResUrl] = useState('');

  // Recording state (teacher only, raw binary upload — never Base64)
  const recorderRef = useRef<ClassroomRecorder | null>(null);
  const [recordingStatus, setRecordingStatus] = useState<'IDLE' | 'RECORDING' | 'PROCESSING' | 'READY' | 'FAILED'>('IDLE');
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const recordingSecondsRef = useRef(0);
  const recordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Elapsed session timer
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const joinedAtRef = useRef<number>(Date.now());
  const sessionStartRef = useRef<number>(
    liveClass.actualStartedAt ? new Date(liveClass.actualStartedAt).getTime() : Date.now()
  );

  // Real student tab-switch & focus tracking during live class
  useLiveFocusTracker({
    classId: liveClass.id,
    userId: currentUid,
    userName: currentDisplayName,
    enabled: !isTeacher && Boolean(liveClass.id && currentUid),
  });

  // Teacher live chapter timestamps / auto-summary + focus report state
  const [showChapterPopover, setShowChapterPopover] = useState(false);
  const [chapterTitleInput, setChapterTitleInput] = useState('');
  const [savingChapter, setSavingChapter] = useState(false);
  const [lectureSummary, setLectureSummary] = useState<LectureSummaryPayload | null>(null);
  const [showFocusPopover, setShowFocusPopover] = useState(false);
  const [focusReport, setFocusReport] = useState<LiveFocusReport | null>(null);
  const [loadingFocus, setLoadingFocus] = useState(false);

  useEffect(() => {
    if (!isTeacher || !showChapterPopover) return;
    void fetchLectureSummary(liveClass.id).then((res) => {
      if (res) setLectureSummary(res);
    });
  }, [isTeacher, showChapterPopover, liveClass.id]);

  useEffect(() => {
    if (!isTeacher || !showFocusPopover) return;
    setLoadingFocus(true);
    void fetchLiveFocusReport(liveClass.id, sessionToken)
      .then((res) => setFocusReport(res))
      .finally(() => setLoadingFocus(false));
  }, [isTeacher, showFocusPopover, liveClass.id, sessionToken]);

  const handleAddChapterMarker = async () => {
    const clean = chapterTitleInput.trim();
    if (!clean || savingChapter) return;
    setSavingChapter(true);
    try {
      const updated = await updateLectureSummary(
        liveClass.id,
        {
          action: 'add_chapter',
          tsSec: elapsedSeconds,
          title: clean,
          lectureTitle: classroomData.title,
          subject: classroomData.subjectName,
        },
        sessionToken
      );
      if (updated) {
        setLectureSummary(updated);
        setChapterTitleInput('');
        showToast(`Chapter saved at ${formatShortTimestamp(elapsedSeconds)}`, 'success', 2000);
      }
    } finally {
      setSavingChapter(false);
    }
  };

  // Swipe-up gesture tracking on bottom control bar


  // Append floating reaction helper (groups repeated emojis + deduplicates across channels)
  const pushReaction = useCallback((ev: LiveReactionEvent) => {
    if (seenReactionIdsRef.current.has(ev.id)) return;
    seenReactionIdsRef.current.add(ev.id);
    if (seenReactionIdsRef.current.size > 200) {
      const first = seenReactionIdsRef.current.values().next().value;
      if (first) seenReactionIdsRef.current.delete(first);
    }

    setReactionCountsSession((prev) => ({
      ...prev,
      [ev.label]: (prev[ev.label] || 0) + 1,
    }));

    setFloatingReactions((prev) => {
      const existingIdx = prev.findIndex((item) => item.emoji === ev.emoji);
      if (existingIdx >= 0) {
        const next = [...prev];
        const prevItem = next[existingIdx];
        next[existingIdx] = {
          ...prevItem,
          id: ev.id,
          userName: ev.userName,
          count: (prevItem.count || 1) + 1,
          timestamp: ev.timestamp,
        };
        return next;
      }
      return [...prev.slice(-6), { ...ev, count: 1 }];
    });

    const targetId = ev.id;
    setTimeout(() => {
      setFloatingReactions((prev) => prev.filter((item) => item.id !== targetId));
    }, 3200);
  }, []);

  // Forward signaling events (reactions, chat_message, question_presented, remove_participant)
  const handleSignalEvent = useCallback(
    (signal: IncomingSignal) => {
      if (signal.type === 'reaction') {
        if (reactionsEnabledRef.current === false) return;
        const emoji = signal.payload?.emoji || '👍';
        const label = signal.payload?.label || 'Like';
        pushReaction({
          id: signal.payload?.reactionId || signal.id || `${signal.fromUserId}-${signal.timestamp}`,
          userId: signal.fromUserId,
          userName: signal.fromUserName || 'Participant',
          emoji,
          label,
          timestamp: signal.timestamp || Date.now(),
        });
      } else if (signal.type === 'reactions_cleared') {
        setFloatingReactions([]);
      } else if (signal.type === 'chat_message' && signal.payload?.id) {
        const incoming = signal.payload as LiveMessage;
        setServerMessages((prev) => {
          if (prev.some((m) => m.id === incoming.id)) return prev;
          return [...prev.slice(-299), incoming];
        });
        if (activeDrawerRef.current !== 'chat' || chatMinimizedRef.current) {
          setUnreadChatCount((c) => c + 1);
        }
      } else if (signal.type === 'question_created' && signal.payload?.id) {
        const incomingQ = signal.payload as LiveQuestion;
        setQuestions((prev) =>
          prev.some((item) => item.id === incomingQ.id) ? prev : [...prev, incomingQ]
        );
      } else if (signal.type === 'question_presented') {
        const q = signal.payload?.question || null;
        setClassroomData((prev) => ({ ...prev, presentedQuestion: q }));
        if (q && q.studentId === currentUid) {
          showToast('Your question is now being displayed to the class!', 'success', 4500);
        }
      } else if (signal.type === 'question_updated' && signal.payload?.questionId) {
        const payload = signal.payload;
        setQuestions((prev) =>
          prev.map((item) =>
            item.id === payload.questionId
              ? {
                  ...item,
                  ...(payload.status ? { status: payload.status } : {}),
                  ...(payload.teacherResponse ? { teacherResponse: payload.teacherResponse } : {}),
                  ...(payload.rejectionReason ? { rejectionReason: payload.rejectionReason } : {}),
                  ...(payload.answeredAt ? { answeredAt: payload.answeredAt } : {}),
                }
              : item
          )
        );
        if (payload.studentId === currentUid) {
          const st = payload.status;
          if (st === 'ANSWERED' || st === 'RESOLVED') {
            showToast('Your doubt was marked as answered!', 'success', 4000);
          } else if (st === 'REJECTED') {
            showToast(
              `Your doubt was skipped: ${payload.rejectionReason || 'See doubts panel'}`,
              'warn',
              5000
            );
          }
        }
      } else if (signal.type === 'class_state_changed' && signal.payload) {
        if (typeof signal.payload.chatDisabled === 'boolean') {
          chatDisabledRef.current = signal.payload.chatDisabled;
        }
        if (typeof signal.payload.reactionsEnabled === 'boolean') {
          reactionsEnabledRef.current = signal.payload.reactionsEnabled;
          if (signal.payload.reactionsEnabled === false) {
            setFloatingReactions([]);
          }
        }
        if (signal.payload.status === 'ENDED' || signal.payload.status === 'CANCELLED') {
          try {
            const rawEnded = localStorage.getItem('edunova_ended_class_ids_v1');
            const set = new Set<string>(rawEnded ? JSON.parse(rawEnded) : []);
            set.add(liveClass.id);
            localStorage.setItem('edunova_ended_class_ids_v1', JSON.stringify(Array.from(set).slice(-300)));
          } catch {}
          if (!isTeacher) {
            setExitNotice({
              title: 'Class Has Ended',
              body: 'The instructor ended this live classroom session. Recordings and notes will appear in the post-class hub.',
            });
          }
        }
        setClassroomData((prev) => ({ ...prev, ...signal.payload }));
      } else if (signal.type === 'poll_updated' && signal.payload?.poll?.id) {
        const incoming = signal.payload.poll as LivePoll;
        setPolls((prev) => {
          const rest = prev.filter((p) => p.id !== incoming.id);
          return [incoming, ...rest].sort(
            (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
          );
        });
      } else if (signal.type === 'poll_deleted' && signal.payload?.pollId) {
        const pid = String(signal.payload.pollId);
        setPolls((prev) => prev.filter((p) => p.id !== pid));
      } else if (signal.type === 'poll_voted' && signal.payload?.pollId && signal.payload?.userId) {
        const { pollId, userId, value, meta } = signal.payload as {
          pollId: string;
          userId: string;
          value: string;
          meta?: { name: string; timeMs: number; answeredAt: string };
        };
        setPolls((prev) =>
          prev.map((p) => {
            if (p.id !== pollId) return p;
            const nextResponses = { ...(p.responses || {}) };
            const nextMeta = { ...(p.responseMeta || {}) };
            if (!value) {
              delete nextResponses[userId];
              delete nextMeta[userId];
            } else {
              nextResponses[userId] = value;
              if (meta) nextMeta[userId] = meta;
            }
            return { ...p, responses: nextResponses, responseMeta: nextMeta };
          })
        );
      } else if (signal.type === 'remove_participant' && signal.targetUserId === currentUid && !isTeacher) {
        setExitNotice({
          title: 'Removed from Classroom',
          body: 'The instructor removed you from this live session.',
        });
      } else if (signal.type === 'wb_presence' && signal.payload) {
        if (!isTeacher) {
          setIncomingWbPresence(signal.payload as TeacherPresencePayload);
        }
      } else if (signal.type === 'wb_sync' && signal.payload) {
        if (!isTeacher) {
          setIncomingBoardSync(signal.payload as WhiteboardSyncPayload);
        }
      }
    },
    [currentUid, isTeacher, pushReaction, showToast]
  );

  // Sync local media state to Firestore participant doc (Firebase Auth users only)
  const syncParticipantMedia = useCallback(
    (state: {
      isMuted: boolean;
      hasVideo: boolean;
      isScreenSharing: boolean;
      facingMode: 'user' | 'environment';
      connectionState: string;
    }) => {
      if (!hasStableAuthUid || !auth.currentUser) return;
      const partRef = doc(db, 'liveClasses', liveClass.id, 'participants', currentUid);
      updateDoc(partRef, {
        isMuted: state.isMuted,
        hasVideo: state.hasVideo,
        isScreenSharing: state.isScreenSharing,
        facingMode: state.facingMode,
        connectionState: state.connectionState,
        isOnline: true,
        lastSeenAt: Date.now(),
      }).catch(() => {
        // doc may not be created yet during first mount tick
      });
    },
    [currentUid, hasStableAuthUid, liveClass.id]
  );

  const media = useLiveMedia({
    isOpen: isOpen && !exitNotice && hasStableAuthUid,
    roomId: liveClass.mediaRoomId || liveClass.id,
    userId: currentUid,
    userName: currentDisplayName,
    role: isTeacher ? 'teacher' : 'student',
    initialAudioEnabled: isTeacher ? initialAudioEnabled : false,
    initialVideoEnabled: isTeacher ? initialVideoEnabled : false,
    sessionToken,
    useRoomAudioRenderer: true,
    onSignalEvent: handleSignalEvent,
    onMediaStateChange: syncParticipantMedia,
  });

  // Keep moderation toggle refs strictly in sync with classroomData (prevents stale closures)
  useEffect(() => {
    chatDisabledRef.current = Boolean(classroomData.chatDisabled);
    reactionsEnabledRef.current = classroomData.reactionsEnabled !== false;
    if (classroomData.reactionsEnabled === false) {
      setFloatingReactions([]);
    }
  }, [classroomData.chatDisabled, classroomData.reactionsEnabled]);

  // Always mirror real local mic/camera track state into Firestore participant doc
  useEffect(() => {
    if (!isOpen || !currentUid || !hasStableAuthUid || !auth.currentUser) return;
    const partRef = doc(db, 'liveClasses', liveClass.id, 'participants', currentUid);
    setDoc(
      partRef,
      {
        id: currentUid,
        userId: currentUid,
        displayName: currentDisplayName,
        role: isTeacher ? 'teacher' : 'student',
        isMuted: !media.microphoneEnabled,
        hasVideo: media.cameraEnabled,
        isScreenSharing: media.screenShareEnabled,
        isOnline: true,
        removed: false,
        lastSeenAt: Date.now(),
      },
      { merge: true }
    ).catch(() => {});
  }, [isOpen, liveClass.id, currentUid, hasStableAuthUid, currentDisplayName, isTeacher, media.microphoneEnabled, media.cameraEnabled, media.screenShareEnabled]);

  // Keep live media & student audio refs fresh for compositor + DVR
  useEffect(() => {
    liveModeRef.current = ((classroomData as any).teachingMode as TeachingMode) || teachingMode;
  }, [classroomData, teachingMode]);
  useEffect(() => {
    liveLocalStreamRef.current = media.localStream;
    liveScreenStreamRef.current = media.screenStream;
    liveRemotePeersRef.current = media.remotePeers;
    livekitRoomRefForRec.current = media.livekitRoom;
    liveCamEnabledRef.current = media.cameraEnabled;
    liveScreenEnabledRef.current = media.screenShareEnabled;
    liveMicEnabledRef.current = media.microphoneEnabled;
  }, [
    media.localStream,
    media.screenStream,
    media.remotePeers,
    media.livekitRoom,
    media.cameraEnabled,
    media.screenShareEnabled,
    media.microphoneEnabled,
  ]);
  const [hybridTelemetry, setHybridTelemetry] = useState<HybridTelemetrySnapshot | null>(null);
  useEffect(() => {
    if (!isOpen || exitNotice) return;
    let cancelled = false;
    const sample = async () => {
      const roomAny = media.livekitRoom as any;
      const pc: RTCPeerConnection | undefined = isTeacher
        ? roomAny?.engine?.pcManager?.publisher?.pc || roomAny?.engine?.pcManager?.subscriber?.pc
        : roomAny?.engine?.pcManager?.subscriber?.pc || roomAny?.engine?.pcManager?.publisher?.pc;
      const mode =
        media.transportMode === 'livekit'
          ? 'livekit-hybrid'
          : pc
          ? 'webrtc-direct'
          : media.connectionState === 'RECONNECTING' || media.connectionState === 'DISCONNECTED'
          ? 'connecting'
          : 'relay-fallback';
      const snap = await readPeerConnectionTelemetry(pc, mode);
      hybridTelemetryRef.current = snap;
      if (!cancelled) setHybridTelemetry(snap);
    };
    void sample();
    const id = window.setInterval(() => {
      void sample();
    }, 3000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [isOpen, exitNotice, isTeacher, media.livekitRoom, media.transportMode, media.connectionState]);
  useEffect(() => {
    teacherAudioMutedRef.current = teacherAudioMuted;
    teacherAudioVolumeRef.current = teacherAudioVolume;
    if (dvrAudioRef.current) {
      dvrAudioRef.current.muted = teacherAudioMuted;
      dvrAudioRef.current.volume = teacherAudioVolume;
    }
  }, [teacherAudioMuted, teacherAudioVolume]);

  // Capture live spoken captions into rolling transcript buffer for full-class AI understanding
  useEffect(() => {
    if (!media.captionsEnabled || !media.captionsText) return;
    const clean = media.captionsText.trim();
    if (clean.length < 8 || clean === lastTranscriptLineRef.current) return;
    lastTranscriptLineRef.current = clean;
    transcriptLinesRef.current.push(clean);
    if (transcriptLinesRef.current.length > 160) {
      transcriptLinesRef.current.splice(0, transcriptLinesRef.current.length - 160);
    }
  }, [media.captionsEnabled, media.captionsText]);

  // Cleanup compositor on unmount
  useEffect(() => {
    return () => {
      compositorCleanupRef.current?.();
      compositorCleanupRef.current = null;
    };
  }, []);

  // Register participant in Firestore on join & update leave timestamp on exit
  useEffect(() => {
    if (!isOpen || !hasStableAuthUid || !auth.currentUser) return;
    joinedAtRef.current = Date.now();
    const partRef = doc(db, 'liveClasses', liveClass.id, 'participants', currentUid);
    const nowIso = new Date().toISOString();
    const nowMs = Date.now();

    // Clean up any leftover synthetic fallback participant doc created before auth resolved
    if (isTeacher && fallbackUid !== currentUid) {
      updateDoc(doc(db, 'liveClasses', liveClass.id, 'participants', fallbackUid), {
        isOnline: false,
        lastLeftAt: nowIso,
        isScreenSharing: false,
      }).catch(() => {});
    }

    setDoc(
      partRef,
      {
        id: currentUid,
        classId: liveClass.id,
        userId: currentUid,
        displayName: currentDisplayName,
        role: isTeacher ? 'teacher' : 'student',
        photoURL: userProfile?.photoURL || null,
        joinedAt: nowIso,
        lastSeenAt: nowMs,
        totalConnectedSeconds: 0,
        rejoinCount: 0,
        attendanceStatus: 'present',
        isMuted: media.localStream ? !media.microphoneEnabled : !initialAudioEnabled,
        hasVideo: media.localStream ? media.cameraEnabled : initialVideoEnabled,
        isScreenSharing: false,
        facingMode: 'user',
        connectionState: 'GOOD',
        isOnline: true,
        removed: false,
      },
      { merge: true }
    ).catch(() => {});

    // Record student attendance (Firestore + real server attendance/XP store)
    if (!isTeacher) {
      const attRef = doc(db, 'liveClasses', liveClass.id, 'attendance', currentUid);
      setDoc(
        attRef,
        {
          id: currentUid,
          classId: liveClass.id,
          studentId: currentUid,
          studentName: currentDisplayName,
          classLevel: userProfile?.grade || liveClass.classLevel,
          stream: userProfile?.stream || null,
          firstJoinAt: nowIso,
          status: 'present',
          totalConnectedSeconds: 0,
          rejoinCount: 0,
          updatedAt: nowIso,
        },
        { merge: true }
      ).catch(() => {});
      void logClassAttendance(liveClass.id, {
        userId: currentUid,
        userName: currentDisplayName,
        classTitle: liveClass.title,
        subjectName: liveClass.subjectName,
        teacherName: liveClass.teacherName,
        classLevel: userProfile?.grade || liveClass.classLevel,
        durationSeconds: 0,
        event: 'join',
      });
    }

    // Periodic presence heartbeat so active users never get stuck offline due to transient cleanup/tab switches
    const heartbeatTimer = window.setInterval(() => {
      setDoc(
        partRef,
        {
          isOnline: true,
          removed: false,
          displayName: currentDisplayName,
          role: isTeacher ? 'teacher' : 'student',
          lastSeenAt: Date.now(),
        },
        { merge: true }
      ).catch(() => {});
      if (!isTeacher) {
        const connectedSec = Math.max(0, Math.round((Date.now() - joinedAtRef.current) / 1000));
        void logClassAttendance(liveClass.id, {
          userId: currentUid,
          userName: currentDisplayName,
          classTitle: liveClass.title,
          subjectName: liveClass.subjectName,
          teacherName: liveClass.teacherName,
          classLevel: userProfile?.grade || liveClass.classLevel,
          durationSeconds: connectedSec,
          event: 'heartbeat',
        });
      }
    }, 25000);

    const markOffline = () => {
      const connectedSec = Math.max(0, Math.round((Date.now() - joinedAtRef.current) / 1000));
      const leaveIso = new Date().toISOString();
      updateDoc(partRef, {
        isOnline: false,
        lastLeftAt: leaveIso,
        lastSeenAt: Date.now(),
        totalConnectedSeconds: connectedSec,
        isScreenSharing: false,
      }).catch(() => {});
      if (!isTeacher) {
        updateDoc(doc(db, 'liveClasses', liveClass.id, 'attendance', currentUid), {
          lastLeaveAt: leaveIso,
          totalConnectedSeconds: connectedSec,
          updatedAt: leaveIso,
        }).catch(() => {});
        void logClassAttendance(liveClass.id, {
          userId: currentUid,
          userName: currentDisplayName,
          classTitle: liveClass.title,
          subjectName: liveClass.subjectName,
          teacherName: liveClass.teacherName,
          classLevel: userProfile?.grade || liveClass.classLevel,
          durationSeconds: connectedSec,
          event: 'leave',
        });
      }
    };

    window.addEventListener('pagehide', markOffline);

    return () => {
      window.clearInterval(heartbeatTimer);
      window.removeEventListener('pagehide', markOffline);
      markOffline();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, liveClass.id, currentUid, hasStableAuthUid]);

  // Firestore real-time subscriptions
  useEffect(() => {
    if (!isOpen) return;

    const unsubClass = onSnapshot(
      doc(db, 'liveClasses', liveClass.id),
      (snap) => {
        if (snap.exists()) {
          const data = { id: snap.id, ...snap.data() } as LiveClass;
          chatDisabledRef.current = Boolean(data.chatDisabled);
          reactionsEnabledRef.current = data.reactionsEnabled !== false;
          if (data.reactionsEnabled === false) {
            setFloatingReactions([]);
          }
          setClassroomData(data);
          if ((data.status === 'ENDED' || data.status === 'CANCELLED') && !isTeacher) {
            try {
              const rawEnded = localStorage.getItem('edunova_ended_class_ids_v1');
              const set = new Set<string>(rawEnded ? JSON.parse(rawEnded) : []);
              set.add(liveClass.id);
              localStorage.setItem('edunova_ended_class_ids_v1', JSON.stringify(Array.from(set).slice(-300)));
            } catch {}
            setExitNotice({
              title: 'Class Has Ended',
              body: 'The instructor ended this live classroom session. Recordings and notes will appear in the post-class hub.',
            });
          }
        }
      },
      () => {}
    );

    const unsubMsgs = onSnapshot(
      query(collection(db, 'liveClasses', liveClass.id, 'messages'), limit(200)),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() } as LiveMessage))
          .filter((m) => !m.isDeleted)
          .sort((a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime());
        setMessages(list);
        if (
          (activeDrawerRef.current !== 'chat' || chatMinimizedRef.current) &&
          list.length > lastSeenMsgCountRef.current
        ) {
          setUnreadChatCount(list.length - lastSeenMsgCountRef.current);
        } else {
          lastSeenMsgCountRef.current = list.length;
        }
      },
      () => {}
    );

    // Optional server chat history mirror (safe on static preview hosts)
    const chatToken = localStorage.getItem('edunova_session_token') || '';
    fetch(`/api/live/classes/${encodeURIComponent(liveClass.id)}/chat`, {
      headers: {
        Accept: 'application/json',
        ...(chatToken ? { Authorization: `Bearer ${chatToken}` } : {}),
      },
    })
      .then((res) => {
        const ct = res.headers.get('content-type') || '';
        return res.ok && ct.includes('application/json') ? res.json() : null;
      })
      .then((data) => {
        if (data?.messages && Array.isArray(data.messages)) {
          setServerMessages(data.messages);
        }
      })
      .catch(() => {});

    const unsubQs = onSnapshot(
      query(collection(db, 'liveClasses', liveClass.id, 'questions'), limit(120)),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() } as LiveQuestion))
          .sort((a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime());
        setQuestions((prev) => {
          const merged = new Map<string, LiveQuestion>();
          for (const q of prev) merged.set(q.id, q);
          for (const q of list) merged.set(q.id, q);
          return Array.from(merged.values()).sort(
            (a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime()
          );
        });
      },
      () => {}
    );

    // Hydrate server doubt mirror for access-code sessions & fast initial sync
    fetch(`/api/live/classes/${encodeURIComponent(liveClass.id)}/questions`, {
      headers: {
        Accept: 'application/json',
        ...(chatToken ? { Authorization: `Bearer ${chatToken}` } : {}),
      },
    })
      .then((res) => {
        const ct = res.headers.get('content-type') || '';
        return res.ok && ct.includes('application/json') ? res.json() : null;
      })
      .then((data) => {
        if (!data?.questions || !Array.isArray(data.questions)) return;
        setQuestions((prev) => {
          const merged = new Map<string, LiveQuestion>();
          for (const q of data.questions as LiveQuestion[]) merged.set(q.id, q);
          for (const q of prev) merged.set(q.id, q);
          return Array.from(merged.values()).sort(
            (a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime()
          );
        });
      })
      .catch(() => {});

    const unsubPolls = onSnapshot(
      query(collection(db, 'liveClasses', liveClass.id, 'polls'), limit(60)),
      (snap) => {
        const fsList = snap.docs
          .map((d) => ({ id: d.id, ...d.data() } as LivePoll))
          .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
        if (fsList.length === 0) return;
        setPolls((prev) => {
          const merged = new Map<string, LivePoll>();
          for (const p of prev) merged.set(p.id, p);
          for (const p of fsList) {
            const existing = merged.get(p.id);
            if (!existing) {
              merged.set(p.id, p);
            } else {
              merged.set(p.id, {
                ...existing,
                ...p,
                responses: { ...(existing.responses || {}), ...(p.responses || {}) },
                responseMeta: { ...(existing.responseMeta || {}), ...(p.responseMeta || {}) },
              });
            }
          }
          return Array.from(merged.values()).sort(
            (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
          );
        });
      },
      () => {}
    );

    // Server-backed hydration for teachingMode & polls (guarantees sync for access-code sessions too)
    const hydrateClassAndPolls = () => {
      const token = localStorage.getItem('edunova_session_token') || '';
      const headers: Record<string, string> = {
        Accept: 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      };
      void fetch(`/api/live/classes/${encodeURIComponent(liveClass.id)}/polls`, { headers })
        .then((res) => {
          const ct = res.headers.get('content-type') || '';
          return res.ok && ct.includes('application/json') ? res.json() : null;
        })
        .then((data) => {
          if (!data?.polls || !Array.isArray(data.polls)) return;
          const srvPolls = data.polls as LivePoll[];
          if (srvPolls.length === 0) return;
          setPolls((prev) => {
            const merged = new Map<string, LivePoll>();
            for (const p of prev) merged.set(p.id, p);
            for (const p of srvPolls) {
              const existing = merged.get(p.id);
              merged.set(
                p.id,
                existing
                  ? {
                      ...existing,
                      ...p,
                      responses: { ...(existing.responses || {}), ...(p.responses || {}) },
                      responseMeta: { ...(existing.responseMeta || {}), ...(p.responseMeta || {}) },
                    }
                  : p
              );
            }
            return Array.from(merged.values()).sort(
              (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
            );
          });
        })
        .catch(() => {});

      void fetch(`/api/live/classes/${encodeURIComponent(liveClass.id)}`, { headers })
        .then((res) => {
          const ct = res.headers.get('content-type') || '';
          return res.ok && ct.includes('application/json') ? res.json() : null;
        })
        .then((data) => {
          const remoteMode = data?.liveClass?.teachingMode;
          if (
            typeof remoteMode === 'string' &&
            ['camera', 'whiteboard', 'screen', 'presentation', 'audio-only'].includes(remoteMode)
          ) {
            setClassroomData((prev) =>
              (prev as { teachingMode?: TeachingMode }).teachingMode === remoteMode
                ? prev
                : ({ ...prev, teachingMode: remoteMode as TeachingMode } as LiveClass)
            );
          }
        })
        .catch(() => {});
    };

    hydrateClassAndPolls();
    const pollSyncTimer = setInterval(hydrateClassAndPolls, 15000);

    const unsubRes = onSnapshot(
      query(collection(db, 'liveClasses', liveClass.id, 'resources'), limit(60)),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() } as LiveResource))
          .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
        setResources(list);
      },
      () => {}
    );

    // Participant privacy: teachers/admins subscribe to full roster; students ONLY subscribe to their own doc
    const unsubParts = isTeacher
      ? onSnapshot(
          query(collection(db, 'liveClasses', liveClass.id, 'participants'), limit(250)),
          (snap) => {
            const list = snap.docs.map((d) => {
              const data = d.data() as Partial<LiveParticipant>;
              return { ...data, id: d.id, userId: data.userId || d.id } as LiveParticipant;
            });
            setParticipants(list);

            // Sync recent reactions while respecting Reactions Off toggle
            if (reactionsEnabledRef.current !== false) {
              const nowMs = Date.now();
              for (const p of list) {
                const rx = p.lastReaction;
                if (rx && rx.id && nowMs - (rx.timestamp || 0) < 6000) {
                  pushReaction({
                    id: rx.id,
                    userId: p.userId,
                    userName: p.displayName || 'Student',
                    emoji: rx.emoji,
                    label: rx.label,
                    timestamp: rx.timestamp,
                  });
                }
              }
            }

          },
          () => {}
        )
      : onSnapshot(
          doc(db, 'liveClasses', liveClass.id, 'participants', currentUid),
          (snap) => {
            if (!snap.exists()) return;
            const data = snap.data() as Partial<LiveParticipant>;
            const me = { ...data, id: snap.id, userId: data.userId || snap.id } as LiveParticipant;
            setParticipants([me]);
            if (me.removed) {
              setExitNotice({
                title: 'Removed from Classroom',
                body: 'The instructor removed you from this live session.',
              });
            }
          },
          () => {}
        );

    return () => {
      clearInterval(pollSyncTimer);
      unsubClass();
      unsubMsgs();
      unsubQs();
      unsubPolls();
      unsubRes();
      unsubParts();
    };
  }, [isOpen, liveClass.id, currentUid, isTeacher, pushReaction]);

  // Session duration & live poll countdown timer (only re-renders when header visible or a timed poll is active!)
  useEffect(() => {
    if (!isOpen) return;
    const tick = () => {
      const now = Date.now();
      if (chromeVisibleRef.current) {
        const diff = Math.max(0, Math.floor((now - sessionStartRef.current) / 1000));
        setElapsedSeconds(diff);
      }
      if (hasActiveTimedPollRef.current) {
        setNowTick(now);
      }
    };
    const diff0 = Math.max(0, Math.floor((Date.now() - sessionStartRef.current) / 1000));
    setElapsedSeconds(diff0);
    setNowTick(Date.now());
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [isOpen]);

  // Sync latest elapsed/recording counters instantly whenever top chrome becomes visible
  useEffect(() => {
    if (!controlsVisible && !activeDrawer) return;
    setElapsedSeconds(Math.max(0, Math.floor((Date.now() - sessionStartRef.current) / 1000)));
    setRecordingSeconds(recordingSecondsRef.current);
  }, [controlsVisible, activeDrawer]);

  // Force fullscreen & landscape orientation automatically when entering live class (no prompt!)
  useEffect(() => {
    if (!isOpen) return;
    setLiveChromeHidden(true);
    void lockLandscapeOrientation();
    return () => {
      void exitLiveFullscreenAndLandscape();
    };
  }, [isOpen]);

  // Hardware / browser back button closes active overlay/sheet BEFORE leaving the class
  useEffect(() => {
    if (!isOpen) return;
    const hasOverlay =
      Boolean(activeDrawer && !chatMinimized) ||
      isReactionsOpen ||
      isSettingsOpen ||
      isConnectionInfoOpen;
    if (!hasOverlay) return;

    window.history.pushState({ edunovaOverlay: true }, '');
    const onPop = () => {
      if (isReactionsOpen) setIsReactionsOpen(false);
      else if (isSettingsOpen) setIsSettingsOpen(false);
      else if (isConnectionInfoOpen) setIsConnectionInfoOpen(false);
      else if (activeDrawer) setActiveDrawer(null);
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
    };
  }, [isOpen, activeDrawer, chatMinimized, isReactionsOpen, isSettingsOpen, isConnectionInfoOpen]);

  // Auto-hide controls after 4s of inactivity (never hides while typing or interacting with panels)
  const scheduleAutoHide = useCallback(() => {
    if (autoHideTimerRef.current) clearTimeout(autoHideTimerRef.current);
    autoHideTimerRef.current = setTimeout(() => {
      const overlayOpen =
        Boolean(activeDrawerRef.current && !chatMinimizedRef.current) ||
        isReactionsOpen ||
        isSettingsOpen ||
        isConnectionInfoOpen ||
        isEndConfirmOpen;
      const isTyping =
        document.activeElement?.tagName === 'INPUT' ||
        document.activeElement?.tagName === 'TEXTAREA' ||
        document.activeElement?.tagName === 'SELECT';
      if (!overlayOpen && !isTyping) {
        setControlsVisible(false);
      }
    }, 4200);
  }, [isReactionsOpen, isSettingsOpen, isConnectionInfoOpen, isEndConfirmOpen]);

  const revealControls = useCallback(() => {
    setControlsVisible(true);
    scheduleAutoHide();
  }, [scheduleAutoHide]);

  useEffect(() => {
    if (!isOpen) return;
    revealControls();
    return () => {
      if (autoHideTimerRef.current) clearTimeout(autoHideTimerRef.current);
    };
  }, [isOpen, revealControls]);

  // Fullscreen state listener (including webkit/ms) — re-locks landscape once fullscreen activates
  useEffect(() => {
    setIsFullscreen(isNativeFullscreen());
    const removeFsListener = addFullscreenChangeListener(() => {
      const fsActive = isNativeFullscreen();
      setIsFullscreen(fsActive);
      if (fsActive && isOpen) {
        void lockLandscapeOrientation();
      }
    });
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    const onVvResize = () => {
      if (!vv) return;
      const available = Math.max(260, Math.min(Math.round(vv.height * 0.72), Math.round(vv.height - 84)));
      setMobileSheetMaxH(`${available}px`);
    };
    if (vv) {
      onVvResize();
      vv.addEventListener('resize', onVvResize);
    }
    return () => {
      removeFsListener();
      vv?.removeEventListener('resize', onVvResize);
    };
  }, [isOpen]);

  // Class Notes drawer removed per user request (resources remain available under Resources)

  // Auto-scroll chat when already near bottom
  useEffect(() => {
    if (activeDrawer === 'chat' && chatScrollRef.current && !showScrollBottom) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [messages.length, activeDrawer, showScrollBottom]);

  // Recording cleanup on unmount
  useEffect(() => {
    return () => {
      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Derived active lists & main stage selection (unified across Firestore + live WebRTC peers)
  const onlineParticipants = useMemo(() => {
    const byId = new Map<string, LiveParticipant>();
    const activePeerIds = new Set(
      media.remotePeers.filter((peer) => peer.userId !== currentUid).map((peer) => peer.userId)
    );
    const nowMs = Date.now();
    const selfNormName = (currentDisplayName || '').trim().toLowerCase();
    const classTeacherId = classroomData.teacherId || liveClass.teacherId || '';

    const isSameTeacherDuplicate = (candidateId: string, candidateName: string, candidateRole: string) => {
      if (candidateId === currentUid) return true;
      if (candidateRole !== 'teacher') return false;
      const candName = (candidateName || '').trim().toLowerCase();
      // Always collapse synthetic fallback temp IDs created before auth resolved
      if (candidateId === fallbackUid || candidateId.startsWith('user-')) return true;
      // When current user IS the teacher, collapse duplicate sessions/tabs/UID mismatches for the same teacher
      if (isTeacher) {
        if (classTeacherId && candidateId === classTeacherId) return true;
        if (!candName || candName === 'instructor' || candName === 'teacher') return true;
        if (selfNormName && candName === selfNormName) return true;
      }
      return false;
    };

    // Always seed current user first so self is the authoritative entry
    const selfDoc = participants.find((p) => (p.userId || p.id) === currentUid);
    byId.set(currentUid, {
      ...(selfDoc || {}),
      id: currentUid,
      classId: liveClass.id,
      userId: currentUid,
      displayName: currentDisplayName || selfDoc?.displayName || (isTeacher ? 'Instructor' : 'Student'),
      role: isTeacher ? 'teacher' : 'student',
      photoURL: userProfile?.photoURL || selfDoc?.photoURL || null,
      joinedAt: selfDoc?.joinedAt || new Date().toISOString(),
      totalConnectedSeconds: selfDoc?.totalConnectedSeconds || 0,
      rejoinCount: selfDoc?.rejoinCount || 0,
      attendanceStatus: selfDoc?.attendanceStatus || 'present',
      isMuted: !media.microphoneEnabled,
      hasVideo: media.cameraEnabled,
      isScreenSharing: media.screenShareEnabled,
      isOnline: true,
      removed: false,
    });

    const seenTeacherNames = new Map<string, string>();
    if (isTeacher && selfNormName) {
      seenTeacherNames.set(selfNormName, currentUid);
    }

    for (const p of participants) {
      if (p.removed) continue;
      const uid = p.userId || p.id;
      if (!uid || uid === currentUid) continue;
      // Drop synthetic temp fallback docs completely when a real UID is present
      if (uid === fallbackUid || (hasStableAuthUid && uid.startsWith('user-'))) continue;

      const peer = media.remotePeers.find((rp) => rp.userId === uid);
      const lastSeenMs = Number((p as any).lastSeenAt || 0);
      const isHeartbeatStale = lastSeenMs > 0 && nowMs - lastSeenMs > 90_000;

      // Keep participants if online & fresh in Firestore OR actively connected via WebRTC/relay
      if ((p.isOnline === false || isHeartbeatStale) && !activePeerIds.has(uid)) {
        continue;
      }

      const normalizedRole = p.role === 'teacher' ? 'teacher' : 'student';
      const candName = (p.displayName || '').trim().toLowerCase();
      if (isSameTeacherDuplicate(uid, p.displayName || '', normalizedRole)) {
        continue;
      }
      if (normalizedRole === 'teacher' && candName) {
        const existingTid = seenTeacherNames.get(candName);
        if (existingTid && existingTid !== uid) {
          const prev = byId.get(existingTid);
          const prevSeen = Number((prev as any)?.lastSeenAt || 0);
          if (lastSeenMs > prevSeen || (peer && !activePeerIds.has(existingTid))) {
            byId.delete(existingTid);
            seenTeacherNames.set(candName, uid);
          } else {
            continue;
          }
        } else {
          seenTeacherNames.set(candName, uid);
        }
      }

      byId.set(uid, {
        ...p,
        userId: uid,
        role: normalizedRole,
        isOnline: true,
        isMuted: peer ? Boolean(peer.isMuted) : Boolean(p.isMuted),
        hasVideo: peer ? Boolean(peer.hasVideo || p.hasVideo) : Boolean(p.hasVideo),
        isScreenSharing: peer ? Boolean(peer.isScreenSharing) : Boolean(p.isScreenSharing),
      });
    }

    // Merge any connected WebRTC peer whose Firestore participant doc hasn't arrived yet
    for (const peer of media.remotePeers) {
      if (!peer.userId || peer.userId === currentUid) continue;
      const peerRole = peer.role === 'teacher' ? 'teacher' : 'student';
      const peerNormName = (peer.userName || '').trim().toLowerCase();
      if (isSameTeacherDuplicate(peer.userId, peer.userName || '', peerRole)) {
        continue;
      }
      if (peerRole === 'teacher' && peerNormName && seenTeacherNames.has(peerNormName)) {
        continue;
      }
      if (!byId.has(peer.userId)) {
        byId.set(peer.userId, {
          id: peer.userId,
          classId: liveClass.id,
          userId: peer.userId,
          displayName: peer.userName || 'Participant',
          role: peerRole,
          joinedAt: new Date().toISOString(),
          totalConnectedSeconds: 0,
          rejoinCount: 0,
          attendanceStatus: 'present',
          isMuted: Boolean(peer.isMuted),
          hasVideo: Boolean(peer.hasVideo),
          isScreenSharing: Boolean(peer.isScreenSharing),
          isOnline: true,
          removed: false,
        });
        if (peerRole === 'teacher' && peerNormName) {
          seenTeacherNames.set(peerNormName, peer.userId);
        }
      }
    }

    return Array.from(byId.values()).sort((a, b) => {
      if (a.role === 'teacher' && b.role !== 'teacher') return -1;
      if (b.role === 'teacher' && a.role !== 'teacher') return 1;
      if (a.userId === currentUid) return -1;
      if (b.userId === currentUid) return 1;
      return (a.displayName || '').localeCompare(b.displayName || '');
    });
  }, [
    participants,
    media.remotePeers,
    media.microphoneEnabled,
    media.cameraEnabled,
    media.screenShareEnabled,
    currentUid,
    fallbackUid,
    hasStableAuthUid,
    currentDisplayName,
    isTeacher,
    classroomData.teacherId,
    liveClass.teacherId,
    liveClass.id,
    userProfile?.photoURL,
  ]);

  const participantCount = Math.max(1, onlineParticipants.length);
  const activePollsCount = useMemo(
    () => polls.filter((p) => p.status === 'active').length,
    [polls]
  );
  const pendingQuestions = useMemo(
    () => questions.filter((q) => q.status === 'PENDING'),
    [questions]
  );
  const pinnedMessages = useMemo(
    () => messages.filter((m) => m.isPinned),
    [messages]
  );

  // Remote screen sharer
  const remoteScreenPeer = useMemo(
    () => media.remotePeers.find((p) => p.isScreenSharing && p.stream),
    [media.remotePeers]
  );
  const hasAnyScreenShare = media.screenShareEnabled || Boolean(remoteScreenPeer);

  // Primary teacher remote stream (for students)
  const remoteTeacherPeer = useMemo(
    () =>
      media.remotePeers.find((p) => p.role === 'teacher') ||
      media.remotePeers.find((p) => p.userId === classroomData.teacherId) ||
      null,
    [media.remotePeers, classroomData.teacherId]
  );

  const relayRoomId = liveClass.mediaRoomId || liveClass.id;
  const rawSyncedMode: TeachingMode =
    ((classroomData as any).teachingMode as TeachingMode) || teachingMode;
  const activeSyncedMode: TeachingMode = rawSyncedMode === 'screen' ? 'camera' : rawSyncedMode;
  const hasDirectTeacherVideo = Boolean(
    (remoteTeacherPeer?.stream &&
      remoteTeacherPeer.hasVideo &&
      remoteTeacherPeer.connectionState !== 'failed') ||
      (remoteScreenPeer?.stream && remoteScreenPeer.connectionState !== 'failed')
  );
  const hasDirectTeacherAudio = Boolean(
    remoteTeacherPeer?.stream
      ?.getAudioTracks()
      .some((t) => t.readyState === 'live' && t.enabled && !t.muted) &&
      remoteTeacherPeer.connectionState === 'connected'
  );

  // Teacher: broadcast compact JPEG frame snapshots to built-in relay when camera/screen is active
  useEffect(() => {
    if (!isOpen || exitNotice || !isTeacher || media.transportMode === 'livekit') {
      setRelayPublishing(false);
      return;
    }
    const useScreen = Boolean(media.screenShareEnabled && media.screenStream);
    const useCamera = Boolean(
      !useScreen &&
        media.cameraEnabled &&
        media.localStream &&
        activeSyncedMode !== 'audio-only' &&
        activeSyncedMode !== 'whiteboard'
    );
    const sourceStream = useScreen ? media.screenStream : useCamera ? media.localStream : null;
    if (!sourceStream) {
      setRelayPublishing(false);
      return;
    }
    const videoTracks = sourceStream.getVideoTracks().filter((t) => t.readyState === 'live');
    if (videoTracks.length === 0) {
      setRelayPublishing(false);
      return;
    }

    let cancelled = false;
    let inFlight = false;
    const mode: 'camera' | 'screen' = useScreen ? 'screen' : 'camera';
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = new MediaStream(videoTracks);
    video.play().catch(() => {});

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const token = sessionToken || localStorage.getItem('edunova_session_token') || '';
    setRelayPublishing(true);

    const publishFrame = () => {
      if (
        cancelled ||
        inFlight ||
        (typeof document !== 'undefined' && document.hidden) ||
        !ctx ||
        video.readyState < 2 ||
        video.videoWidth === 0
      )
        return;
      const targetW = mode === 'screen' ? 640 : 480;
      const scale = Math.min(1, targetW / video.videoWidth);
      const w = Math.max(160, Math.round(video.videoWidth * scale));
      const h = Math.max(90, Math.round(video.videoHeight * scale));
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      try {
        ctx.drawImage(video, 0, 0, w, h);
      } catch {
        return;
      }
      inFlight = true;
      canvas.toBlob(
        async (blob) => {
          try {
            if (!blob || cancelled) return;
            await fetch(
              `/api/live/relay/frame?roomId=${encodeURIComponent(relayRoomId)}&mode=${mode}`,
              {
                method: 'POST',
                headers: {
                  'Content-Type': 'image/jpeg',
                  'x-edunova-role': 'teacher',
                  'x-edunova-uid': currentUid,
                  'x-edunova-name': currentDisplayName,
                  ...(token ? { Authorization: `Bearer ${token}` } : {}),
                },
                body: blob,
              }
            );
          } catch {
            // transient network error ignored; next frame retries
          } finally {
            inFlight = false;
          }
        },
        'image/jpeg',
        mode === 'screen' ? 0.62 : 0.56
      );
    };

    const interval = setInterval(publishFrame, mode === 'screen' ? 550 : 480);
    const warmup = setTimeout(publishFrame, 250);

    return () => {
      cancelled = true;
      clearInterval(interval);
      clearTimeout(warmup);
      setRelayPublishing(false);
      try {
        video.srcObject = null;
      } catch {
        // ignore
      }
    };
  }, [
    isOpen,
    exitNotice,
    isTeacher,
    media.screenShareEnabled,
    media.screenStream,
    media.cameraEnabled,
    media.localStream,
    activeSyncedMode,
    relayRoomId,
    media.transportMode,
    currentUid,
    currentDisplayName,
  ]);

  // Teacher: broadcast short self-contained audio fallback chunks while mic is unmuted
  useEffect(() => {
    if (!isOpen || exitNotice || !isTeacher || !media.microphoneEnabled || !media.localStream || media.transportMode === 'livekit') return;
    if (typeof MediaRecorder === 'undefined') return;
    const liveAudioTracks = media.localStream.getAudioTracks().filter((t) => t.readyState === 'live');
    if (liveAudioTracks.length === 0) return;

    let cancelled = false;
    let activeRecorder: MediaRecorder | null = null;
    let cycleTimer: ReturnType<typeof setTimeout> | null = null;
    const token = localStorage.getItem('edunova_session_token') || '';
    const audioStream = new MediaStream(liveAudioTracks);
    const mimeCandidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
    const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported?.(m)) || '';

    const runSegment = () => {
      if (cancelled) return;
      const chunks: Blob[] = [];
      let rec: MediaRecorder;
      try {
        rec = mimeType
          ? new MediaRecorder(audioStream, { mimeType, audioBitsPerSecond: 24000 })
          : new MediaRecorder(audioStream);
      } catch {
        return;
      }
      activeRecorder = rec;
      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      rec.onstop = () => {
        if (!cancelled && chunks.length > 0) {
          const blob = new Blob(chunks, { type: rec.mimeType || mimeType || 'audio/webm' });
          if (blob.size > 400 && blob.size < 700_000) {
            fetch(`/api/live/relay/audio?roomId=${encodeURIComponent(relayRoomId)}`, {
              method: 'POST',
              headers: {
                'Content-Type': blob.type.split(';')[0] || 'audio/webm',
                'x-edunova-role': 'teacher',
                'x-edunova-uid': currentUid,
                'x-edunova-name': currentDisplayName,
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
              },
              body: blob,
            }).catch(() => {});
          }
        }
        if (!cancelled) {
          cycleTimer = setTimeout(runSegment, 40);
        }
      };
      try {
        rec.start();
        cycleTimer = setTimeout(() => {
          if (rec.state === 'recording') {
            try {
              rec.stop();
            } catch {
              // ignore
            }
          }
        }, 1800);
      } catch {
        // ignore unsupported browser error
      }
    };

    runSegment();

    return () => {
      cancelled = true;
      if (cycleTimer) clearTimeout(cycleTimer);
      if (activeRecorder && activeRecorder.state === 'recording') {
        try {
          activeRecorder.stop();
        } catch {
          // ignore
        }
      }
    };
  }, [
    isOpen,
    exitNotice,
    isTeacher,
    media.microphoneEnabled,
    media.localStream,
    relayRoomId,
    media.transportMode,
    currentUid,
    currentDisplayName,
  ]);

  // Student: auto-fallback to built-in relay video when direct WebRTC P2P video isn't arriving
  useEffect(() => {
    if (!isOpen || exitNotice || isTeacher || media.transportMode === 'livekit') {
      setRelayActive(false);
      return;
    }

    if (hasDirectTeacherVideo && !relayForced) {
      relayMissingP2PSinceRef.current = 0;
      setRelayActive(false);
      if (relayObjectUrlRef.current) {
        URL.revokeObjectURL(relayObjectUrlRef.current);
        relayObjectUrlRef.current = null;
      }
      setRelayFrameUrl(null);
      return;
    }

    if (relayMissingP2PSinceRef.current === 0) {
      relayMissingP2PSinceRef.current = Date.now();
    }

    let cancelled = false;
    let inFlight = false;
    let activeAbort: AbortController | null = null;
    const pendingRevokes = new Set<ReturnType<typeof setTimeout>>();

    const pollRelayFrame = async () => {
      if (cancelled || inFlight || (typeof document !== 'undefined' && document.hidden)) return;
      const waitedMs = Date.now() - relayMissingP2PSinceRef.current;
      if (!relayForced && waitedMs < 3200) return;

      inFlight = true;
      const ctrl = new AbortController();
      activeAbort = ctrl;
      const abortTimer = setTimeout(() => ctrl.abort(), 8000);
      try {
        const qualityParam =
          media.videoQuality === '240p' ||
          media.videoQuality === '360p' ||
          media.videoQuality === '480p' ||
          media.videoQuality === '720p'
            ? `&quality=${encodeURIComponent(media.videoQuality)}`
            : '';
        const res = await fetch(
          `/api/live/relay/frame?roomId=${encodeURIComponent(relayRoomId)}&since=${relayLastTsRef.current}${qualityParam}`,
          { cache: 'no-store', signal: ctrl.signal }
        );
        if (cancelled) return;
        if (res.status === 200) {
          const ts = Number(res.headers.get('X-Relay-Timestamp') || Date.now());
          const modeHeader = res.headers.get('X-Relay-Mode') === 'screen' ? 'screen' : 'camera';
          const blob = await res.blob();
          if (cancelled || blob.size === 0) return;
          const nextUrl = URL.createObjectURL(blob);
          const prevUrl = relayObjectUrlRef.current;
          relayObjectUrlRef.current = nextUrl;
          relayLastTsRef.current = ts;
          relayLastFrameReceivedAtRef.current = Date.now();
          setRelayFrameUrl(nextUrl);
          setRelayFrameMode(modeHeader);
          setRelayActive(true);
          if (prevUrl) {
            const rt = setTimeout(() => {
              pendingRevokes.delete(rt);
              URL.revokeObjectURL(prevUrl);
            }, 250);
            pendingRevokes.add(rt);
          }
        } else if (
          res.status === 204 &&
          relayLastFrameReceivedAtRef.current > 0 &&
          Date.now() - relayLastFrameReceivedAtRef.current > 8000
        ) {
          setRelayActive(false);
        }
      } catch {
        // ignore transient errors / abort timeouts
      } finally {
        clearTimeout(abortTimer);
        if (activeAbort === ctrl) activeAbort = null;
        inFlight = false;
      }
    };

    const interval = setInterval(pollRelayFrame, 520);
    pollRelayFrame();

    return () => {
      cancelled = true;
      clearInterval(interval);
      activeAbort?.abort();
      pendingRevokes.forEach((rt) => clearTimeout(rt));
      pendingRevokes.clear();
    };
  }, [isOpen, exitNotice, isTeacher, hasDirectTeacherVideo, relayForced, relayRoomId, media.transportMode, media.videoQuality]);

  // Student: play fallback relay audio chunks through a persistent unlocked <audio> element
  useEffect(() => {
    if (!isOpen || exitNotice || isTeacher || media.transportMode === 'livekit') return;
    if (hasDirectTeacherAudio && !relayForced) return;

    let cancelled = false;
    const playNext = () => {
      if (cancelled || relayAudioPlayingRef.current) return;
      const item = relayAudioQueueRef.current.shift();
      if (!item) return;
      const audio = relayAudioElRef.current || new Audio(item.url);
      if (audio.src && audio.src.startsWith('blob:') && audio.src !== item.url) {
        try { URL.revokeObjectURL(audio.src); } catch {}
      }
      relayAudioPlayingRef.current = true;
      audio.src = item.url;
      audio.muted = teacherAudioMuted;
      audio.volume = Math.max(0, Math.min(1, teacherAudioVolume));
      if (media.audioOutputDevice && typeof (audio as any).setSinkId === 'function') {
        (audio as any).setSinkId(media.audioOutputDevice).catch(() => {});
      }
      const finish = () => {
        relayAudioPlayingRef.current = false;
        try { URL.revokeObjectURL(item.url); } catch {}
        if (!cancelled) playNext();
      };
      audio.onended = finish;
      audio.onerror = finish;
      audio
        .play()
        .then(() => setAudioAutoplayBlocked(false))
        .catch((err: any) => {
          if (err?.name === 'NotAllowedError') {
            setAudioAutoplayBlocked(true);
            // Put the chunk back only once so tapping "Turn on sound" plays immediately
            if (relayAudioQueueRef.current.length === 0) {
              relayAudioQueueRef.current.unshift(item);
              relayAudioPlayingRef.current = false;
              return;
            }
          }
          finish();
        });
    };

    const interval = setInterval(async () => {
      if (cancelled) return;
      try {
        const res = await fetch(
          `/api/live/relay/audio/latest?roomId=${encodeURIComponent(relayRoomId)}&since=${relayAudioSeqRef.current}`,
          { cache: 'no-store' }
        );
        if (res.status !== 200 || cancelled) return;
        const data = await res.json();
        if (!data?.base64 || !data?.seq) return;
        relayAudioSeqRef.current = data.seq;
        const binary = atob(data.base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) {
          bytes[i] = binary.charCodeAt(i);
        }
        const blob = new Blob([bytes], { type: data.mimeType || 'audio/webm' });
        const url = URL.createObjectURL(blob);
        relayAudioQueueRef.current.push({ url, seq: data.seq });
        if (relayAudioQueueRef.current.length > 3) {
          const dropped = relayAudioQueueRef.current.shift();
          if (dropped) URL.revokeObjectURL(dropped.url);
        }
        playNext();
      } catch {
        // ignore transient error
      }
    }, 850);

    return () => {
      cancelled = true;
      clearInterval(interval);
      relayAudioPlayingRef.current = false;
      relayAudioQueueRef.current.forEach((item) => {
        try { URL.revokeObjectURL(item.url); } catch {}
      });
      relayAudioQueueRef.current = [];
    };
  }, [
    isOpen,
    exitNotice,
    isTeacher,
    hasDirectTeacherAudio,
    relayForced,
    relayRoomId,
    media.transportMode,
    media.audioOutputDevice,
    teacherAudioMuted,
    teacherAudioVolume,
  ]);

  const lkSetRemoteAudioOutput = media.setRemoteAudioOutput;
  const lkUnlockAudio = media.unlockAudio;

  // Sync mute, volume & DVR pause state to LiveKit's natively attached <audio> elements
  useEffect(() => {
    if (isTeacher) return;
    lkSetRemoteAudioOutput?.(teacherAudioMuted || dvrBehindLive, teacherAudioVolume);
  }, [isTeacher, lkSetRemoteAudioOutput, teacherAudioMuted, teacherAudioVolume, dvrBehindLive]);

  // One-tap / gesture global audio unlock for students (covers LiveKit startAudio + Web AudioContext + HTMLMediaElement!)
  const unlockAllStudentAudio = useCallback(async () => {
    const lk = media.livekitRoom;
    if (lk && typeof lk.startAudio === 'function') {
      try {
        await lk.startAudio();
      } catch {
        // handled below
      }
    }
    try {
      await lkUnlockAudio?.();
    } catch {
      // ignore
    }
    try {
      audioCtxResumeFnRef.current?.();
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      if (AC) {
        const probeCtx = new AC();
        if (probeCtx.state === 'suspended') {
          await probeCtx.resume().catch(() => {});
        }
        void probeCtx.close().catch(() => {});
      }
    } catch {
      // ignore
    }
    const directEl = remoteTeacherAudioRef.current;
    if (directEl && directEl.srcObject) {
      directEl.muted = teacherAudioMuted;
      directEl.volume = Math.max(0, Math.min(1, teacherAudioVolume));
      directEl
        .play()
        .then(() => setAudioAutoplayBlocked(false))
        .catch((err: any) => {
          if (err?.name === 'NotAllowedError') setAudioAutoplayBlocked(true);
        });
    }
    const relayEl = relayAudioElRef.current;
    if (relayEl && relayEl.src) {
      relayEl.muted = teacherAudioMuted;
      relayEl.volume = Math.max(0, Math.min(1, teacherAudioVolume));
      relayEl
        .play()
        .then(() => setAudioAutoplayBlocked(false))
        .catch((err: any) => {
          if (err?.name === 'NotAllowedError') setAudioAutoplayBlocked(true);
        });
    }
    if (lk && lk.canPlaybackAudio) {
      setAudioAutoplayBlocked(false);
    }
  }, [media.livekitRoom, lkUnlockAudio, teacherAudioMuted, teacherAudioVolume]);

  useEffect(() => {
    if (!isOpen || exitNotice || isTeacher) return;
    if (!audioAutoplayBlocked && !media.audioPlaybackBlocked) return;
    const onGesture = () => {
      unlockAllStudentAudio();
    };
    window.addEventListener('pointerdown', onGesture, { passive: true });
    window.addEventListener('keydown', onGesture);
    return () => {
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('keydown', onGesture);
    };
  }, [isOpen, exitNotice, isTeacher, audioAutoplayBlocked, media.audioPlaybackBlocked, unlockAllStudentAudio]);

  // Revoke any remaining object URL on unmount
  useEffect(() => {
    return () => {
      if (relayObjectUrlRef.current) {
        URL.revokeObjectURL(relayObjectUrlRef.current);
        relayObjectUrlRef.current = null;
      }
    };
  }, []);

  // Actions
  const handleToggleFullscreen = async () => {
    try {
      const caps = getOrientationCapabilities();
      if (!isNativeFullscreen()) {
        const locked = await enterLiveFullscreenAndLandscape(document.documentElement);
        if (!locked && !caps.hasNativeBridge && window.innerHeight > window.innerWidth) {
          showToast(
            caps.isEmbeddedWebView
              ? 'Rotate your phone to landscape (Enable Auto-rotate if locked).'
              : 'Fullscreen active — rotate your device to landscape for best view.',
            'info',
            3600
          );
        }
      } else {
        await exitLiveFullscreenAndLandscape();
        // Keep app chrome hidden while still inside the live classroom
        setLiveChromeHidden(true);
      }
    } catch {
      showToast('Fullscreen is not available in this view.', 'info');
    }
  };

  const handleCycleVideoQuality = async () => {
    const idx = QUALITY_ORDER.indexOf(media.videoQuality);
    const next = QUALITY_ORDER[(idx + 1) % QUALITY_ORDER.length];
    await media.setVideoQualityPreset(next);
    showToast(`Video quality set to ${VIDEO_QUALITY_PRESETS[next].label}`, 'info', 2200);
  };

  // Update shared classroom setting (Teacher only — instant optimistic UI + parallel sync)
  const updateClassSetting = (patch: Partial<LiveClass>, toastMsg?: string) => {
    if (!isTeacher) return;
    if (typeof patch.chatDisabled === 'boolean') {
      chatDisabledRef.current = patch.chatDisabled;
    }
    if (typeof patch.reactionsEnabled === 'boolean') {
      reactionsEnabledRef.current = patch.reactionsEnabled;
      if (patch.reactionsEnabled === false) {
        setFloatingReactions([]);
      }
    }
    setClassroomData((prev) => ({ ...prev, ...patch }));
    if (toastMsg) showToast(toastMsg, 'info', 1800);
    const token = localStorage.getItem('edunova_session_token') || '';
    void Promise.allSettled([
      setDoc(
        doc(db, 'liveClasses', liveClass.id),
        { ...patch, updatedAt: new Date().toISOString() },
        { merge: true }
      ),
      media.sendSignal('class_state_changed', patch),
      fetch(`/api/live/classes/${encodeURIComponent(liveClass.id)}/state`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(patch),
      }),
    ]);
  };

  const handleToggleReactionsEnabled = () => {
    const nextEnabled = reactionsEnabledRef.current === false ? true : false;
    updateClassSetting(
      { reactionsEnabled: nextEnabled },
      nextEnabled ? 'Reactions enabled.' : 'Reactions paused.'
    );
    if (!nextEnabled) {
      setFloatingReactions([]);
      void media.sendSignal('reactions_cleared', {}).catch(() => {});
    }
  };

  const handleClearReactions = () => {
    if (!isTeacher) return;
    setFloatingReactions([]);
    void media.sendSignal('reactions_cleared', {}).catch(() => {});
    showToast('Visible reactions cleared.', 'info', 1600);
  };

  const handleToggleQuestionsEnabled = () =>
    updateClassSetting(
      { questionsEnabled: classroomData.questionsEnabled === false ? true : false },
      classroomData.questionsEnabled === false ? 'Student doubts enabled.' : 'Student doubts paused.'
    );

  const handleToggleHideStudentName = () =>
    updateClassSetting(
      { hideStudentNameInQuestion: !classroomData.hideStudentNameInQuestion },
      !classroomData.hideStudentNameInQuestion
        ? 'Student names hidden on board.'
        : 'Student names visible on board.'
    );

  const handleTogglePauseClass = () =>
    updateClassSetting(
      { isPaused: !classroomData.isPaused },
      !classroomData.isPaused ? 'Class paused.' : 'Class resumed.'
    );

  const handleToggleEntryLock = () =>
    updateClassSetting(
      { entryLocked: !classroomData.entryLocked },
      !classroomData.entryLocked ? 'Classroom entry locked.' : 'Classroom entry unlocked.'
    );

  const handleCycleSlowMode = () => {
    const order = [0, 5, 10, 30];
    const curr = classroomData.slowModeSeconds || 0;
    const next = order[(order.indexOf(curr) + 1) % order.length];
    void updateClassSetting(
      { slowModeSeconds: next },
      next === 0 ? 'Slow mode turned off.' : `Slow mode set to ${next}s.`
    );
  };

  const handleToggleChatMuteUser = async (targetUserId: string, targetName: string) => {
    if (!isTeacher) return;
    const currentList = classroomData.chatMutedUserIds || [];
    const isMuted = currentList.includes(targetUserId);
    const nextList = isMuted
      ? currentList.filter((id) => id !== targetUserId)
      : [...currentList, targetUserId];
    await updateClassSetting(
      { chatMutedUserIds: nextList },
      isMuted ? `${targetName} can chat again.` : `${targetName} muted from chat.`
    );
  };

  // Send instant optimistic reaction (parallel signal + Firestore; strictly blocked when OFF)
  const handleSendReaction = (emoji: string, label: string) => {
    if (reactionsEnabledRef.current === false) {
      showToast('Reactions are paused. Turn Reactions ON to send.', 'warn', 2000);
      return;
    }
    const now = Date.now();
    if (now - lastReactionSentRef.current < 900) {
      return;
    }
    lastReactionSentRef.current = now;
    setIsReactionsOpen(false);

    const reactionId = `rx_${currentUid}_${now}`;
    const ev: LiveReactionEvent = {
      id: reactionId,
      userId: currentUid,
      userName: currentDisplayName,
      emoji,
      label,
      timestamp: now,
    };
    pushReaction(ev);

    void media.sendSignal('reaction', { reactionId, emoji, label }).catch(() => {});
    void setDoc(
      doc(db, 'liveClasses', liveClass.id, 'participants', currentUid),
      { lastReaction: { id: reactionId, emoji, label, timestamp: now } },
      { merge: true }
    ).catch(() => {});
  };

  // Ultra-fast Optimistic Dual-Channel Chat (instant UI <1ms, immediate parallel Firestore write, non-blocking server mirror)
  const dispatchChatMessage = useCallback(
    (
      text: string,
      tempId: string,
      asAnnouncement: boolean,
      replyMeta?: { replyToId?: string; replyToSender?: string; replyToSnippet?: string }
    ) => {
      setChatError(null);
      if (chatDisabledRef.current && !(isTeacher && asAnnouncement)) {
        const reason = isTeacher
          ? 'Chat is paused. Turn Chat On (or check Announcement) to send.'
          : 'Chat is currently paused by the instructor.';
        setChatError(reason);
        setPendingMessages((prev) =>
          prev.map((m) => (m.id === tempId ? { ...m, status: 'failed', error: reason } : m))
        );
        return;
      }
      const isMutedUser = Boolean((classroomData.chatMutedUserIds || []).includes(currentUid));
      if (isMutedUser && !isTeacher) {
        const reason = 'You are temporarily muted in chat by the instructor.';
        setChatError(reason);
        setPendingMessages((prev) =>
          prev.map((m) => (m.id === tempId ? { ...m, status: 'failed', error: reason } : m))
        );
        return;
      }

      const confirmed: LiveMessage = {
        id: tempId,
        classId: liveClass.id,
        senderId: currentUid,
        senderName: currentDisplayName,
        senderRole: isTeacher ? 'teacher' : 'student',
        message: text,
        messageType: isTeacher && asAnnouncement ? 'announcement' : 'text',
        isPinned: false,
        isDeleted: false,
        createdAt: new Date().toISOString(),
        status: 'sent',
        ...(replyMeta?.replyToId ? replyMeta : {}),
      };

      // Dual-channel send: Firestore + authoritative server API (+ instant LiveKit DataChannel).
      // Only show "Could not send" if BOTH Firestore AND the server fail!
      let settledOk = false;
      let fsDone = false;
      let srvDone = false;
      let fsFailed = false;
      let srvFailed = false;
      let srvBlockMsg = '';
      let broadcasted = false;

      const markDelivered = () => {
        if (settledOk) return;
        settledOk = true;
        setChatError(null);
        setPendingMessages((prev) => prev.filter((m) => m.id !== tempId));
        setServerMessages((prev) =>
          prev.some((m) => m.id === confirmed.id) ? prev : [...prev.slice(-299), confirmed]
        );
        if (!broadcasted) {
          broadcasted = true;
          void media.sendSignal('chat_message', confirmed).catch(() => {});
        }
      };

      const checkBothFailed = () => {
        if (settledOk) return;
        if (fsDone && srvDone && fsFailed && srvFailed) {
          const reason = srvBlockMsg || 'Could not send. Tap Retry.';
          setChatError(reason);
          setPendingMessages((prev) =>
            prev.map((m) => (m.id === tempId ? { ...m, status: 'failed', error: reason } : m))
          );
        }
      };

      setDoc(doc(db, 'liveClasses', liveClass.id, 'messages', confirmed.id), confirmed, {
        merge: true,
      })
        .then(() => {
          fsDone = true;
          markDelivered();
        })
        .catch(() => {
          fsDone = true;
          fsFailed = true;
          checkBothFailed();
        });

      const token = localStorage.getItem('edunova_session_token') || '';
      void fetch(`/api/live/classes/${encodeURIComponent(liveClass.id)}/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          id: tempId,
          roomId: relayRoomId,
          senderId: currentUid,
          senderName: currentDisplayName,
          senderRole: isTeacher ? 'teacher' : 'student',
          message: text,
          messageType: isTeacher && asAnnouncement ? 'announcement' : 'text',
          slowModeSeconds: classroomData.slowModeSeconds || 0,
          chatDisabled: Boolean(chatDisabledRef.current),
          isMutedUser,
          ...(replyMeta?.replyToId ? replyMeta : {}),
        }),
      })
        .then(async (res) => {
          srvDone = true;
          if (res.ok) {
            markDelivered();
          } else {
            srvFailed = true;
            if (res.status === 403 || res.status === 429) {
              try {
                const body = await res.json();
                if (body?.error && typeof body.error === 'string') {
                  srvBlockMsg = body.error;
                }
              } catch {
                // ignore JSON parse error
              }
            }
            checkBothFailed();
          }
        })
        .catch(() => {
          srvDone = true;
          srvFailed = true;
          checkBothFailed();
        });
    },
    [
      isTeacher,
      classroomData.chatMutedUserIds,
      classroomData.slowModeSeconds,
      currentUid,
      currentDisplayName,
      liveClass.id,
      relayRoomId,
      media.sendSignal,
    ]
  );

  const handleSendFastChat = useCallback(
    (rawText: string, asAnn: boolean) => {
      const text = rawText.trim();
      if (!text) return;
      if (chatDisabledRef.current && !(isTeacher && asAnn)) {
        setChatError(
          isTeacher
            ? 'Chat is paused. Turn Chat On (or check Announcement) to send.'
            : 'Chat is currently paused by the instructor.'
        );
        return;
      }
      const slowSec = classroomData.slowModeSeconds || 0;
      if (!isTeacher && slowSec > 0) {
        const waitMs = slowSec * 1000 - (Date.now() - lastChatSentAtRef.current);
        if (waitMs > 0) {
          setChatError(`Slow mode: wait ${Math.ceil(waitMs / 1000)}s`);
          return;
        }
      }
      lastChatSentAtRef.current = Date.now();

      const tempId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const replyMeta = replyingTo
        ? {
            replyToId: replyingTo.id,
            replyToSender: replyingTo.senderName,
            replyToSnippet: replyingTo.message.slice(0, 90),
          }
        : undefined;
      const optimistic: LiveMessage = {
        id: tempId,
        classId: liveClass.id,
        senderId: currentUid,
        senderName: currentDisplayName,
        senderRole: isTeacher ? 'teacher' : 'student',
        message: text,
        messageType: isTeacher && asAnn ? 'announcement' : 'text',
        isPinned: false,
        isDeleted: false,
        status: 'sent',
        createdAt: new Date().toISOString(),
        ...(replyMeta || {}),
      };
      setReplyingTo(null);
      setPendingMessages((prev) => [...prev, optimistic]);
      // Instant auto-scroll on own send
      requestAnimationFrame(() => {
        if (chatScrollRef.current) {
          chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
        }
      });
      dispatchChatMessage(text, tempId, asAnn, replyMeta);
    },
    [
      isTeacher,
      classroomData.slowModeSeconds,
      replyingTo,
      liveClass.id,
      currentUid,
      currentDisplayName,
      dispatchChatMessage,
    ]
  );

  const handleRetryChatMessage = useCallback(
    (failedMsg: LiveMessage) => {
      setPendingMessages((prev) =>
        prev.map((m) => (m.id === failedMsg.id ? { ...m, status: 'sent', error: undefined } : m))
      );
      dispatchChatMessage(
        failedMsg.message,
        failedMsg.id,
        failedMsg.messageType === 'announcement',
        failedMsg.replyToId
          ? {
              replyToId: failedMsg.replyToId,
              replyToSender: failedMsg.replyToSender,
              replyToSnippet: failedMsg.replyToSnippet,
            }
          : undefined
      );
    },
    [dispatchChatMessage]
  );

  const handleTogglePinMessage = useCallback(
    (msg: LiveMessage) => {
      if (!isTeacher) return;
      void setDoc(
        doc(db, 'liveClasses', liveClass.id, 'messages', msg.id),
        { isPinned: !msg.isPinned },
        { merge: true }
      ).catch(() => {});
    },
    [isTeacher, liveClass.id]
  );

  const handleDeleteMessage = useCallback(
    (msg: LiveMessage) => {
      if (!isTeacher) return;
      setServerMessages((prev) => prev.filter((m) => m.id !== msg.id));
      setPendingMessages((prev) => prev.filter((m) => m.id !== msg.id));
      void setDoc(
        doc(db, 'liveClasses', liveClass.id, 'messages', msg.id),
        { isDeleted: true },
        { merge: true }
      ).catch(() => {});
    },
    [isTeacher, liveClass.id]
  );

  const handleToggleChatEnabled = useCallback(() => {
    if (!isTeacher) return;
    const nextDisabled = !chatDisabledRef.current;
    updateClassSetting(
      { chatDisabled: nextDisabled },
      nextDisabled ? 'Chat paused.' : 'Chat enabled.'
    );
  }, [isTeacher, updateClassSetting]);

  const handleReplyToMsg = useCallback((m: LiveMessage) => setReplyingTo(m), []);
  const handleCancelReply = useCallback(() => setReplyingTo(null), []);
  const handleClearChatError = useCallback(() => setChatError(null), []);
  const handleChatScrollStateChange = useCallback((atBottom: boolean) => setShowScrollBottom(!atBottom), []);
  const handleLoadOlderChat = useCallback(() => setVisibleChatLimit((l) => l + 40), []);
  const handleJumpChatBottom = useCallback(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
    setShowScrollBottom(false);
  }, []);

  const triggerPlayerFlash = useCallback((label: string, side: 'left' | 'center' | 'right' = 'center') => {
    setPlayerFlash({ label, side, seq: Date.now() });
    if (playerFlashTimerRef.current) window.clearTimeout(playerFlashTimerRef.current);
    playerFlashTimerRef.current = window.setTimeout(() => setPlayerFlash(null), 520);
  }, []);

  // Participant moderation (teacher only — LiveKit SFU server-side + signaling)
  const callLiveKitModeration = async (action: 'remove', targetUserId?: string) => {
    if (media.transportMode !== 'livekit') return;
    try {
      const token = localStorage.getItem('edunova_session_token') || '';
      await fetch(`/api/live/rooms/${encodeURIComponent(relayRoomId)}/moderate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-edunova-role': 'teacher',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          action,
          targetUserId,
          actorId: currentUid,
          role: 'teacher',
        }),
      });
    } catch {
      // ignore fallback — signaling still delivers action
    }
  };

  const handleRemoveParticipant = async (target: LiveParticipant) => {
    if (!isTeacher) return;
    await Promise.all([
      media.sendSignal('remove_participant', {}, target.userId),
      callLiveKitModeration('remove', target.userId),
    ]);
    await setDoc(
      doc(db, 'liveClasses', liveClass.id, 'participants', target.userId),
      {
        removed: true,
        isOnline: false,
        lastLeftAt: new Date().toISOString(),
      },
      { merge: true }
    ).catch(() => {});
    showToast(`Removed ${target.displayName} from the classroom.`, 'info', 3000);
  };

  const handleToggleDvrEnabled = async () => {
    if (!isTeacher) return;
    const next = classroomData.dvrEnabled === false ? true : false;
    await setDoc(
      doc(db, 'liveClasses', liveClass.id),
      {
        dvrEnabled: next,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    ).catch(() => {});
    showToast(next ? 'Student DVR rewind enabled.' : 'Student DVR rewind disabled.', 'info', 2500);
  };

  // Helper to build auth headers for DVR endpoints
  const buildDvrAuthHeaders = useCallback(async (extra: Record<string, string> = {}) => {
    const headers: Record<string, string> = {
      'x-edunova-role': isTeacher ? 'teacher' : 'student',
      'x-edunova-uid': currentUid,
      'x-edunova-name': currentDisplayName,
      ...extra,
    };
    try {
      const token = await currentUser?.getIdToken?.();
      if (token) headers.Authorization = `Bearer ${token}`;
    } catch {}
    return headers;
  }, [isTeacher, currentUid, currentDisplayName, currentUser]);

  // Persistent per-student playback progress helper
  const persistDvrProgress = useCallback(
    async (cursorTs: number, force = false) => {
      if (!currentUid || currentUid.startsWith('user-')) return;
      const now = Date.now();
      if (!force && now - dvrLastProgressSaveRef.current < 7000) return;
      dvrLastProgressSaveRef.current = now;
      const oldest = dvrBounds.oldest || 0;
      const newest = dvrBounds.newest || cursorTs;
      const positionMs = oldest > 0 ? Math.max(0, cursorTs - oldest) : 0;
      const durationMs = oldest > 0 ? Math.max(0, newest - oldest) : 0;
      try {
        const headers = await buildDvrAuthHeaders({ 'Content-Type': 'application/json' });
        await fetch(`/api/live/dvr/${encodeURIComponent(liveClass.id)}/progress`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            userId: currentUid,
            positionMs,
            cursorTs,
            durationMs,
          }),
        });
      } catch {}
    },
    [buildDvrAuthHeaders, currentUid, liveClass.id, dvrBounds.oldest, dvrBounds.newest]
  );

  // Publish historical whiteboard JSON snapshot whenever teacher edits & flushes board
  const handleBoardStateSnapshot = useCallback(
    (snap: {
      pages: any[];
      activePageIndex: number;
      zoom: number;
      pan: { x: number; y: number };
    }) => {
      if (!isTeacher || classroomData.dvrEnabled === false) return;
      const now = Date.now();
      if (now - dvrLastWbPushRef.current < 850) return;
      dvrLastWbPushRef.current = now;
      void (async () => {
        try {
          const headers = await buildDvrAuthHeaders({ 'Content-Type': 'application/json' });
          await fetch(`/api/live/dvr/${encodeURIComponent(liveClass.id)}/whiteboard`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
              ...snap,
              teacherPresence: teacherToolPresenceRef.current || undefined,
              ts: now,
            }),
          });
        } catch {}
      })();
    },
    [isTeacher, classroomData.dvrEnabled, buildDvrAuthHeaders, liveClass.id]
  );

  // Pause & clear DVR historical audio element safely
  const stopDvrAudio = useCallback(() => {
    const el = dvrAudioRef.current;
    if (el) {
      try {
        el.pause();
      } catch {}
    }
  }, []);

  // Instantly discard old/distant cached DVR chunks outside active window during scrub or rewind
  const discardDistantDvrChunks = useCallback((anchorTs: number) => {
    const minBucket = Math.floor((anchorTs - 6000) / 1000);
    const maxBucket = Math.ceil((anchorTs + 14000) / 1000);
    for (const [bucket, entry] of dvrFrameCacheRef.current.entries()) {
      if (bucket < minBucket || bucket > maxBucket) {
        dvrFrameCacheRef.current.delete(bucket);
        if (entry.url && entry.url !== dvrFrameBlobUrlRef.current) {
          try {
            URL.revokeObjectURL(entry.url);
          } catch {}
        }
      }
    }
    const pref = dvrAudioPrefetchRef.current;
    if (pref && (pref.endTs < anchorTs - 6000 || pref.startTs > anchorTs + 18000)) {
      if (pref.url && pref.url !== dvrAudioUrlRef.current) {
        try {
          URL.revokeObjectURL(pref.url);
        } catch {}
      }
      dvrAudioPrefetchRef.current = null;
      dvrAudioPrefetchingForRef.current = 0;
    }
  }, []);

  // Fetch & pre-decode a DVR frame with dynamic ABR chunk resolution & LRU caching
  const fetchDvrFrameCached = useCallback(
    async (
      targetTs: number,
      signal?: AbortSignal,
      opts?: { isScrub?: boolean; forcedQuality?: DvrChunkQuality }
    ): Promise<{ ts: number; url: string; mode: 'camera' | 'screen' | 'whiteboard'; quality: DvrChunkQuality } | null> => {
      const bucket = Math.round(targetTs / 1000);
      const isScrub = Boolean(opts?.isScrub);
      const tel = hybridTelemetryRef.current;
      const desiredQuality =
        opts?.forcedQuality ||
        computeAdaptiveDvrQuality({
          isScrubbing: isScrub,
          rttMs: tel?.rttMs ?? null,
          packetLossPct: tel?.packetLossPct ?? null,
          chunkMbps: dvrChunkMbpsRef.current,
        });
      const qualityRank = (q: DvrChunkQuality) => (q === '720p' ? 4 : q === '480p' ? 3 : q === '360p' ? 2 : 1);

      const cached = dvrFrameCacheRef.current.get(bucket);
      if (cached) {
        // Touch LRU order; reuse immediately if scrubbing or cached quality already meets ABR target
        dvrFrameCacheRef.current.delete(bucket);
        dvrFrameCacheRef.current.set(bucket, cached);
        if (isScrub || qualityRank(cached.quality) >= qualityRank(desiredQuality)) {
          return cached;
        }
      }
      const existing = dvrFrameInflightRef.current.get(bucket);
      if (existing) return existing;

      const classIdEnc = encodeURIComponent(liveClass.id);
      const roundedTs = Math.round(targetTs);
      const promise = (async () => {
        const startedAt = performance.now();
        try {
          const frameRes = await fetch(
            `/api/live/dvr/${classIdEnc}/frame?ts=${roundedTs}&quality=${desiredQuality}`,
            signal ? { signal } : undefined
          );
          if (frameRes.status !== 200) return cached || null;
          const blob = await frameRes.blob();
          if (!blob || blob.size === 0) return cached || null;
          // Measure real chunk throughput (EWMA) for smooth ABR adaptation
          const elapsedSec = Math.max(0.04, (performance.now() - startedAt) / 1000);
          const measuredMbps = Math.min(80, Math.max(0.2, (blob.size * 8) / (elapsedSec * 1_000_000)));
          dvrChunkMbpsRef.current =
            dvrChunkMbpsRef.current === null
              ? measuredMbps
              : dvrChunkMbpsRef.current * 0.65 + measuredMbps * 0.35;

          const url = URL.createObjectURL(blob);
          // Pre-decode image off-thread before React swaps <img> src so frames never flash blank
          try {
            const img = new Image();
            img.src = url;
            if (typeof img.decode === 'function') {
              await img.decode();
            }
          } catch {}
          const headerMode = frameRes.headers.get('X-Dvr-Mode');
          const mode: 'camera' | 'screen' | 'whiteboard' =
            headerMode === 'whiteboard' ? 'whiteboard' : headerMode === 'screen' ? 'screen' : 'camera';
          const tsVal = Number(frameRes.headers.get('X-Dvr-Ts') || targetTs);
          const entry = { ts: tsVal, url, mode, quality: desiredQuality };
          const prevEntry = dvrFrameCacheRef.current.get(bucket);
          dvrFrameCacheRef.current.set(bucket, entry);
          if (prevEntry?.url && prevEntry.url !== dvrFrameBlobUrlRef.current && prevEntry.url !== url) {
            try {
              URL.revokeObjectURL(prevEntry.url);
            } catch {}
          }
          // Evict oldest cached frame blobs above 36 entries (keep RAM lean)
          while (dvrFrameCacheRef.current.size > 36) {
            const oldestKey = dvrFrameCacheRef.current.keys().next().value;
            if (oldestKey === undefined || oldestKey === bucket) break;
            const victim = dvrFrameCacheRef.current.get(oldestKey);
            dvrFrameCacheRef.current.delete(oldestKey);
            if (victim?.url && victim.url !== dvrFrameBlobUrlRef.current) {
              try {
                URL.revokeObjectURL(victim.url);
              } catch {}
            }
          }
          return entry;
        } catch {
          return cached || null;
        } finally {
          dvrFrameInflightRef.current.delete(bucket);
        }
      })();
      dvrFrameInflightRef.current.set(bucket, promise);
      return promise;
    },
    [liveClass.id]
  );

  // Quietly look ahead (+4 frames forward, -1 behind) & warm next audio segment, pruning old segments
  const prefetchDvrAhead = useCallback(
    (baseTs: number, speed: number) => {
      const newest = dvrBounds.newest;
      const oldest = dvrBounds.oldest;
      if (newest <= 0) return;
      discardDistantDvrChunks(baseTs);
      const tel = hybridTelemetryRef.current;
      const targetQ = computeAdaptiveDvrQuality({
        isScrubbing: false,
        rttMs: tel?.rttMs ?? null,
        packetLossPct: tel?.packetLossPct ?? null,
        chunkMbps: dvrChunkMbpsRef.current,
      });
      setDvrAbrQuality((prev) => (prev === targetQ ? prev : targetQ));
      const stepMs = Math.max(1000, Math.round(1000 * Math.max(0.75, speed)));
      for (let i = 1; i <= 4; i += 1) {
        const aheadTs = baseTs + i * stepMs;
        if (aheadTs <= newest) {
          void fetchDvrFrameCached(aheadTs, undefined, { forcedQuality: targetQ });
        }
      }
      // Keep 1 frame behind warm for instant micro-rewind
      const prevTs = baseTs - stepMs;
      if (prevTs >= oldest && prevTs > 0) {
        void fetchDvrFrameCached(prevTs, undefined, { forcedQuality: targetQ });
      }
      if (dvrHasAudio && dvrAudioEndTsRef.current > 0) {
        const nextAudioTs = dvrAudioEndTsRef.current + 120;
        const alreadyPrefetched =
          dvrAudioPrefetchRef.current &&
          nextAudioTs >= dvrAudioPrefetchRef.current.startTs &&
          nextAudioTs < dvrAudioPrefetchRef.current.endTs - 150;
        if (
          !alreadyPrefetched &&
          nextAudioTs <= newest &&
          dvrAudioPrefetchingForRef.current !== Math.round(nextAudioTs / 1000)
        ) {
          const marker = Math.round(nextAudioTs / 1000);
          dvrAudioPrefetchingForRef.current = marker;
          const classIdEnc = encodeURIComponent(liveClass.id);
          void fetch(`/api/live/dvr/${classIdEnc}/audio?ts=${Math.round(nextAudioTs)}`)
            .then(async (res) => {
              if (res.status !== 200) return;
              const startTs = Number(res.headers.get('X-Dvr-Start-Ts') || nextAudioTs);
              const endTs = Number(res.headers.get('X-Dvr-End-Ts') || startTs + 3000);
              const blob = await res.blob();
              if (!blob || blob.size === 0) return;
              const url = URL.createObjectURL(blob);
              const prev = dvrAudioPrefetchRef.current;
              dvrAudioPrefetchRef.current = { url, startTs, endTs };
              if (prev?.url && prev.url !== dvrAudioUrlRef.current) {
                try {
                  URL.revokeObjectURL(prev.url);
                } catch {}
              }
            })
            .catch(() => {})
            .finally(() => {
              if (dvrAudioPrefetchingForRef.current === marker) {
                dvrAudioPrefetchingForRef.current = 0;
              }
            });
        }
      }
    },
    [dvrBounds.newest, dvrBounds.oldest, dvrHasAudio, fetchDvrFrameCached, discardDistantDvrChunks, liveClass.id]
  );

  // Fetch exact historical frame + whiteboard snapshot + audio segment in parallel (instant cache hit + look-ahead!)
  const loadServerDvrAtTs = useCallback(
    async (targetTs: number, autoPlayAudio: boolean, speed: number, isScrub = false) => {
      const seq = ++dvrFetchSeqRef.current;
      // On large jump or manual scrub, immediately discard distant cached chunks & abort stale scrubs
      if (isScrub || Math.abs(targetTs - dvrLastAnchorTsRef.current) > 8000) {
        discardDistantDvrChunks(targetTs);
      }
      dvrLastAnchorTsRef.current = targetTs;
      let ac: AbortController | undefined;
      if (isScrub) {
        try {
          dvrAbortRef.current?.abort();
        } catch {}
        ac = new AbortController();
        dvrAbortRef.current = ac;
      }
      const tel = hybridTelemetryRef.current;
      const reqQuality = computeAdaptiveDvrQuality({
        isScrubbing: isScrub,
        rttMs: tel?.rttMs ?? null,
        packetLossPct: tel?.packetLossPct ?? null,
        chunkMbps: dvrChunkMbpsRef.current,
      });
      setDvrAbrQuality((prev) => (prev === reqQuality ? prev : reqQuality));
      dvrLastFetchTsRef.current = targetTs;
      const classIdEnc = encodeURIComponent(liveClass.id);
      const roundedTs = Math.round(targetTs);

      const bucket = Math.round(targetTs / 1000);
      const cachedHit = dvrFrameCacheRef.current.get(bucket);
      let bufferTimer: number | null = null;
      if (cachedHit) {
        dvrFrameBlobUrlRef.current = cachedHit.url;
        setDvrActiveFrame({ ts: cachedHit.ts, url: cachedHit.url, mode: cachedHit.mode, isObjectUrl: true });
        setDvrBuffering(false);
      } else {
        bufferTimer = window.setTimeout(() => {
          if (seq === dvrFetchSeqRef.current) setDvrBuffering(true);
        }, 220);
      }

      const frameTask = cachedHit && (isScrub || cachedHit.quality === reqQuality)
        ? Promise.resolve()
        : (async () => {
            const entry = await fetchDvrFrameCached(targetTs, ac?.signal, { isScrub, forcedQuality: reqQuality });
            if (bufferTimer !== null) window.clearTimeout(bufferTimer);
            if (seq !== dvrFetchSeqRef.current) return;
            setDvrBuffering(false);
            if (entry) {
              dvrFrameBlobUrlRef.current = entry.url;
              setDvrActiveFrame({ ts: entry.ts, url: entry.url, mode: entry.mode, isObjectUrl: true });
            }
          })();

      // Skip heavy whiteboard JSON re-fetch if we already have one within 1.4s of targetTs
      const shouldFetchWb = dvrLastWbTsRef.current < 0 || Math.abs(targetTs - dvrLastWbTsRef.current) >= 1400;
      const wbTask = shouldFetchWb
        ? (async () => {
            try {
              const wbRes = await fetch(
                `/api/live/dvr/${classIdEnc}/whiteboard?ts=${roundedTs}`,
                ac ? { signal: ac.signal } : undefined
              );
              if (seq !== dvrFetchSeqRef.current) return;
              if (wbRes.ok) {
                const data = await wbRes.json();
                if (seq !== dvrFetchSeqRef.current) return;
                dvrLastWbTsRef.current = targetTs;
                if (data?.exists && data?.snapshot && Array.isArray(data.snapshot.pages)) {
                  setDvrWbSnapshot({
                    ...data.snapshot,
                    ts: data.entry?.ts,
                    offsetMs: data.entry?.offsetMs,
                  });
                } else {
                  setDvrWbSnapshot(null);
                }
              }
            } catch {}
          })()
        : Promise.resolve();

      const audioTask = (async () => {
        if (dvrHasAudio && autoPlayAudio) {
          const outsideCurrent =
            targetTs < dvrAudioStartTsRef.current || targetTs >= dvrAudioEndTsRef.current - 150;
          if (outsideCurrent || !dvrAudioUrlRef.current) {
            try {
              const pref = dvrAudioPrefetchRef.current;
              let nextUrl = '';
              let startTs = targetTs;
              let endTs = targetTs + 3000;
              if (pref && targetTs >= pref.startTs - 80 && targetTs < pref.endTs - 150) {
                nextUrl = pref.url;
                startTs = pref.startTs;
                endTs = pref.endTs;
                dvrAudioPrefetchRef.current = null;
              } else {
                const audioRes = await fetch(
                  `/api/live/dvr/${classIdEnc}/audio?ts=${roundedTs}`,
                  ac ? { signal: ac.signal } : undefined
                );
                if (seq !== dvrFetchSeqRef.current) return;
                if (audioRes.status === 200) {
                  startTs = Number(audioRes.headers.get('X-Dvr-Start-Ts') || targetTs);
                  endTs = Number(audioRes.headers.get('X-Dvr-End-Ts') || startTs + 3000);
                  const blob = await audioRes.blob();
                  if (seq !== dvrFetchSeqRef.current) return;
                  nextUrl = URL.createObjectURL(blob);
                }
              }
              if (nextUrl) {
                const prevAudioUrl = dvrAudioUrlRef.current;
                dvrAudioUrlRef.current = nextUrl;
                dvrAudioStartTsRef.current = startTs;
                dvrAudioEndTsRef.current = endTs;

                let el = dvrAudioRef.current;
                if (!el) {
                  el = new Audio();
                  dvrAudioRef.current = el;
                }
                el.muted = teacherAudioMutedRef.current;
                el.volume = teacherAudioVolumeRef.current;
                el.src = nextUrl;
                el.playbackRate = speed;
                el.currentTime = Math.max(0, (targetTs - startTs) / 1000);
                el.play().catch(() => {});
                if (prevAudioUrl && prevAudioUrl !== nextUrl) {
                  setTimeout(() => {
                    try {
                      URL.revokeObjectURL(prevAudioUrl);
                    } catch {}
                  }, 500);
                }
              }
            } catch {}
          } else if (dvrAudioRef.current) {
            dvrAudioRef.current.muted = teacherAudioMutedRef.current;
            dvrAudioRef.current.volume = teacherAudioVolumeRef.current;
            dvrAudioRef.current.playbackRate = speed;
            if (dvrAudioRef.current.paused) {
              dvrAudioRef.current.play().catch(() => {});
            }
          }
        } else {
          stopDvrAudio();
        }
      })();

      await Promise.allSettled([frameTask, wbTask, audioTask]);
      if (bufferTimer !== null) window.clearTimeout(bufferTimer);
      if (seq === dvrFetchSeqRef.current) {
        setDvrBuffering(false);
        prefetchDvrAhead(targetTs, speed);
      }
    },
    [liveClass.id, dvrHasAudio, stopDvrAudio, fetchDvrFrameCached, prefetchDvrAhead, discardDistantDvrChunks]
  );

  // Rolling local fallback buffer (used only if server manifest hasn't recorded yet)
  const pushDvrFrame = useCallback((entry: DvrFrameEntry) => {
    const arr = dvrFramesRef.current;
    arr.push(entry);
    while (arr.length > 180) {
      const removed = arr.shift();
      if (removed?.isObjectUrl) {
        try {
          URL.revokeObjectURL(removed.url);
        } catch {}
      }
    }
    if (!dvrServerMode) {
      setDvrBounds({
        oldest: arr[0]?.ts || 0,
        newest: arr[arr.length - 1]?.ts || 0,
        count: arr.length,
      });
    }
  }, [dvrServerMode]);

  const findDvrFrameAt = useCallback((ts: number): DvrFrameEntry | null => {
    const arr = dvrFramesRef.current;
    if (arr.length === 0) return null;
    let chosen = arr[0];
    for (let i = 0; i < arr.length; i += 1) {
      if (arr[i].ts <= ts) chosen = arr[i];
      else break;
    }
    return chosen;
  }, []);

  // Poll full-session server DVR manifest (gives late joiners the entire 0:00 -> Live timeline!)
  useEffect(() => {
    if (!isOpen || exitNotice || classroomData.dvrEnabled === false) return;
    let cancelled = false;

    const pollManifest = async () => {
      try {
        const res = await fetch(
          `/api/live/dvr/${encodeURIComponent(liveClass.id)}/manifest?lite=1`,
          { cache: 'no-store' }
        );
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (cancelled || !data?.exists) return;
        const oldest = Number(data.oldestTs || data.startedAtTs || 0);
        const newest = Number(data.newestTs || oldest);
        const totalItems = Number(data.frameCount || 0) + Number(data.wbCount || 0) + Number(data.audioCount || 0);
        if (totalItems > 0 && oldest > 0) {
          setDvrServerMode(true);
          setDvrHasAudio(Number(data.audioCount || 0) > 0);
          setDvrGaps(Array.isArray(data.gaps) ? data.gaps : []);
          setDvrBounds({
            oldest,
            newest: Math.max(oldest, newest),
            count: Math.max(Number(data.frameCount || 0), Number(data.wbCount || 0)),
          });

          // Load student's saved Resume Watching position once per open
          if (!dvrResumeLoadedRef.current && currentUid && !currentUid.startsWith('user-')) {
            dvrResumeLoadedRef.current = true;
            try {
              const pRes = await fetch(
                `/api/live/dvr/${encodeURIComponent(liveClass.id)}/progress?userId=${encodeURIComponent(currentUid)}`,
                { cache: 'no-store' }
              );
              if (pRes.ok && !cancelled) {
                const pData = await pRes.json();
                const saved = pData?.progress;
                if (saved && saved.positionMs >= 5000) {
                  const targetTs = saved.cursorTs >= oldest && saved.cursorTs <= newest - 8000
                    ? saved.cursorTs
                    : oldest + saved.positionMs;
                  if (targetTs > oldest + 3000 && newest - targetTs > 8000) {
                    setDvrResumePromptMs(saved.positionMs);
                    setDvrResumeTargetTs(targetTs);
                    setDvrBarVisible(true);
                  }
                }
              }
            } catch {}
          }
        }
      } catch {}
    };

    void pollManifest();
    const timer = window.setInterval(pollManifest, 7500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [isOpen, exitNotice, classroomData.dvrEnabled, liveClass.id, currentUid]);

  // Capture teacher keyframes to disk-backed DVR (skip heavy student captures when server DVR is active)
  useEffect(() => {
    if (!isOpen || exitNotice || classroomData.dvrEnabled === false) return;
    if (!isTeacher && dvrServerMode) return;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let lastServerUploadAt = 0;

    const capture = () => {
      try {
        const now = Date.now();
        const mode: TeachingMode = isTeacher
          ? teachingMode
          : ((classroomData as any).teachingMode as TeachingMode) || teachingMode;

        let captured = false;
        let frameMode: 'camera' | 'screen' | 'whiteboard' = 'camera';

        if (mode === 'whiteboard' && whiteboardCanvasRef.current) {
          const comp = whiteboardCompositeRef.current;
          const wb = comp?.inkCanvas || whiteboardCanvasRef.current;
          if (wb.width > 0 && wb.height > 0) {
            const w = Math.min(960, wb.width);
            const h = Math.max(120, Math.round((wb.height / wb.width) * w));
            canvas.width = w;
            canvas.height = h;
            const bg = (comp?.background || whiteboardBgRef.current || 'grid') as WhiteboardBackground;
            drawBackgroundOnContext(ctx, w, h, bg, comp?.customBgColor ?? whiteboardCustomBgRef.current);
            if (comp?.elements?.length) {
              const scaleX = w / Math.max(1, wb.clientWidth || wb.width);
              const scaleY = h / Math.max(1, wb.clientHeight || wb.height);
              ctx.save();
              ctx.translate((comp.pan?.x || 0) * scaleX, (comp.pan?.y || 0) * scaleY);
              ctx.scale((comp.zoom || 1) * scaleX, (comp.zoom || 1) * scaleY);
              for (const el of comp.elements) {
                if (el.tool !== 'image' || !el.imageUrl || el.hidden) continue;
                let cached = recImgCacheRef.current.get(el.imageUrl);
                if (!cached) {
                  cached = new Image();
                  cached.crossOrigin = 'anonymous';
                  cached.src = el.imageUrl;
                  recImgCacheRef.current.set(el.imageUrl, cached);
                }
                if (cached.complete && cached.naturalWidth > 0) {
                  const x = Math.min(el.x1 ?? 40, el.x2 ?? 440);
                  const y = Math.min(el.y1 ?? 40, el.y2 ?? 340);
                  const bw = Math.max(20, Math.abs((el.x2 ?? 440) - (el.x1 ?? 40)));
                  const bh = Math.max(20, Math.abs((el.y2 ?? 340) - (el.y1 ?? 40)));
                  if (el.frameBg && el.frameBg !== 'transparent') {
                    ctx.fillStyle = el.frameBg;
                    ctx.fillRect(x, y, bw, bh);
                  }
                  const ir = cached.naturalWidth / cached.naturalHeight;
                  const br = bw / bh;
                  let dw = bw;
                  let dh = bh;
                  if (el.fitMode === 'cover') {
                    if (ir > br) dw = bh * ir;
                    else dh = bw / ir;
                  } else {
                    if (ir > br) dh = bw / ir;
                    else dw = bh * ir;
                  }
                  ctx.save();
                  ctx.beginPath();
                  ctx.rect(x, y, bw, bh);
                  ctx.clip();
                  ctx.drawImage(cached, x + (bw - dw) / 2, y + (bh - dh) / 2, dw, dh);
                  ctx.restore();
                }
              }
              ctx.restore();
            }
            ctx.drawImage(wb, 0, 0, w, h);
            if (comp?.activeCanvas && comp.activeCanvas.width > 0 && comp.activeCanvas.height > 0) {
              ctx.drawImage(comp.activeCanvas, 0, 0, w, h);
            }
            frameMode = 'whiteboard';
            captured = true;
          }
        }

        if (!captured && mainStageRef.current) {
          const videoEl = mainStageRef.current.querySelector('video');
          if (videoEl && videoEl.readyState >= 2 && videoEl.videoWidth > 0 && videoEl.videoHeight > 0) {
            const w = Math.min(854, videoEl.videoWidth);
            const h = Math.max(120, Math.round((videoEl.videoHeight / videoEl.videoWidth) * w));
            canvas.width = w;
            canvas.height = h;
            ctx.drawImage(videoEl, 0, 0, w, h);
            frameMode = hasAnyScreenShare && viewingSharedScreen ? 'screen' : 'camera';
            captured = true;
          }
        }

        if (!captured && relayActive && mainStageRef.current) {
          const imgEl = mainStageRef.current.querySelector('img[alt="Instructor live relay stream"]') as HTMLImageElement | null;
          if (imgEl && imgEl.complete && imgEl.naturalWidth > 0 && imgEl.naturalHeight > 0) {
            const w = Math.min(854, imgEl.naturalWidth);
            const h = Math.max(120, Math.round((imgEl.naturalHeight / imgEl.naturalWidth) * w));
            canvas.width = w;
            canvas.height = h;
            ctx.drawImage(imgEl, 0, 0, w, h);
            frameMode = relayFrameMode;
            captured = true;
          }
        }

        if (captured) {
          if (isTeacher && now - lastServerUploadAt >= 1000) {
            lastServerUploadAt = now;
            canvas.toBlob(
              async (blob) => {
                if (!blob) return;
                try {
                  const headers = await buildDvrAuthHeaders({ 'Content-Type': 'image/jpeg' });
                  await fetch(
                    `/api/live/dvr/${encodeURIComponent(liveClass.id)}/frame?mode=${frameMode}`,
                    {
                      method: 'POST',
                      headers,
                      body: blob,
                    }
                  );
                } catch {}
              },
              'image/jpeg',
              frameMode === 'whiteboard' ? 0.8 : 0.76
            );
          }
          if (!dvrServerMode) {
            const dataUrl = canvas.toDataURL('image/jpeg', frameMode === 'whiteboard' ? 0.72 : 0.68);
            pushDvrFrame({ ts: now, url: dataUrl, mode: frameMode });
          }
        }
      } catch {
        // Ignore tainted canvas / transient frame errors
      }
    };

    const interval = window.setInterval(capture, isTeacher ? 1000 : 2000);
    const first = window.setTimeout(capture, 1000);
    return () => {
      window.clearInterval(interval);
      window.clearTimeout(first);
    };
  }, [isOpen, exitNotice, classroomData.dvrEnabled, isTeacher, teachingMode, hasAnyScreenShare, viewingSharedScreen, relayActive, relayFrameMode, pushDvrFrame, dvrServerMode, liveClass.id, buildDvrAuthHeaders]);

  // Cleanup DVR object URLs & audio element on unmount / close
  useEffect(() => {
    if (!isOpen) {
      if (dvrBehindLive && dvrCursorTs > 0) {
        void persistDvrProgress(dvrCursorTs, true);
      }
      stopDvrAudio();
      if (dvrAudioUrlRef.current) {
        try {
          URL.revokeObjectURL(dvrAudioUrlRef.current);
        } catch {}
        dvrAudioUrlRef.current = null;
      }
      if (dvrFrameBlobUrlRef.current) {
        try {
          URL.revokeObjectURL(dvrFrameBlobUrlRef.current);
        } catch {}
        dvrFrameBlobUrlRef.current = null;
      }
      for (const f of dvrFramesRef.current) {
        if (f.isObjectUrl) {
          try {
            URL.revokeObjectURL(f.url);
          } catch {}
        }
      }
      dvrFramesRef.current = [];
      dvrFrameCacheRef.current.forEach((entry) => {
        try {
          URL.revokeObjectURL(entry.url);
        } catch {}
      });
      dvrFrameCacheRef.current.clear();
      dvrFrameInflightRef.current.clear();
      if (dvrAudioPrefetchRef.current?.url) {
        try {
          URL.revokeObjectURL(dvrAudioPrefetchRef.current.url);
        } catch {}
        dvrAudioPrefetchRef.current = null;
      }
      dvrAudioPrefetchingForRef.current = 0;
      setDvrBuffering(false);
      dvrResumeLoadedRef.current = false;
      dvrAudioStartTsRef.current = 0;
      dvrAudioEndTsRef.current = 0;
      setDvrServerMode(false);
      setDvrGaps([]);
      setDvrHasAudio(false);
      setDvrResumePromptMs(null);
      setDvrResumeTargetTs(null);
      setDvrWbSnapshot(null);
      setDvrBounds({ oldest: 0, newest: 0, count: 0 });
      setDvrBehindLive(false);
      setDvrPaused(false);
      setDvrSpeed(1);
      setDvrActiveFrame(null);
      setDvrBarVisible(false);
    }
  }, [isOpen, dvrBehindLive, dvrCursorTs, persistDvrProgress, stopDvrAudio]);

  const handleDvrGoLive = useCallback(() => {
    if (dvrSeekDebounceRef.current) {
      clearTimeout(dvrSeekDebounceRef.current);
      dvrSeekDebounceRef.current = null;
    }
    stopDvrAudio();
    setDvrBehindLive(false);
    setDvrPaused(false);
    setDvrSpeed(1);
    setDvrActiveFrame(null);
    setDvrWbSnapshot(null);
    setDvrResumePromptMs(null);
    const liveEdge = dvrServerMode
      ? dvrBounds.newest || Date.now()
      : dvrFramesRef.current[dvrFramesRef.current.length - 1]?.ts || Date.now();
    setDvrCursorTs(liveEdge);
    if (dvrServerMode) {
      void persistDvrProgress(liveEdge, true);
    }
  }, [stopDvrAudio, dvrServerMode, dvrBounds.newest, persistDvrProgress]);

  // Automatically snap back to live if teacher disables DVR mid-class
  useEffect(() => {
    if (classroomData.dvrEnabled === false && dvrBehindLive && !isTeacher) {
      handleDvrGoLive();
      setDvrBarVisible(false);
    }
  }, [classroomData.dvrEnabled, dvrBehindLive, isTeacher, handleDvrGoLive]);

  const handleDvrSeekTs = useCallback(
    (targetTs: number) => {
      const oldest = dvrServerMode ? dvrBounds.oldest : dvrFramesRef.current[0]?.ts || 0;
      const newest = dvrServerMode
        ? dvrBounds.newest
        : dvrFramesRef.current[dvrFramesRef.current.length - 1]?.ts || 0;
      if (oldest <= 0 || newest <= 0) return;
      const clamped = Math.max(oldest, Math.min(newest, targetTs));
      if (newest - clamped <= 900) {
        handleDvrGoLive();
        return;
      }
      setDvrResumePromptMs(null);
      setDvrCursorTs(clamped);
      setDvrBehindLive(true);
      setDvrBarVisible(true);
      if (dvrServerMode) {
        if (dvrSeekDebounceRef.current) clearTimeout(dvrSeekDebounceRef.current);
        dvrSeekDebounceRef.current = setTimeout(() => {
          void loadServerDvrAtTs(clamped, !dvrPaused, dvrSpeed, true);
        }, 70);
        const nowMs = Date.now();
        if (nowMs - dvrLastSeekSaveRef.current >= 5000) {
          dvrLastSeekSaveRef.current = nowMs;
          void persistDvrProgress(clamped);
        }
      } else {
        setDvrActiveFrame(findDvrFrameAt(clamped));
      }
    },
    [dvrServerMode, dvrBounds.oldest, dvrBounds.newest, findDvrFrameAt, handleDvrGoLive, loadServerDvrAtTs, dvrPaused, dvrSpeed, persistDvrProgress]
  );

  const handleDvrStartFromBeginning = useCallback(() => {
    const oldest = dvrServerMode ? dvrBounds.oldest : dvrFramesRef.current[0]?.ts || 0;
    if (oldest <= 0) return;
    setDvrPaused(false);
    handleDvrSeekTs(oldest);
  }, [dvrServerMode, dvrBounds.oldest, handleDvrSeekTs]);

  const handleDvrResumeSavedProgress = useCallback(() => {
    if (!dvrResumeTargetTs) {
      setDvrResumePromptMs(null);
      return;
    }
    const target = dvrResumeTargetTs;
    setDvrResumePromptMs(null);
    setDvrPaused(false);
    handleDvrSeekTs(target);
  }, [dvrResumeTargetTs, handleDvrSeekTs]);

  const handleDvrTogglePause = useCallback(() => {
    const newest = dvrServerMode
      ? dvrBounds.newest
      : dvrFramesRef.current[dvrFramesRef.current.length - 1]?.ts || 0;
    if (newest <= 0) return;
    if (!dvrBehindLive) {
      setDvrCursorTs(newest);
      setDvrBehindLive(true);
      setDvrPaused(true);
      setDvrBarVisible(true);
      stopDvrAudio();
      if (dvrServerMode) {
        void loadServerDvrAtTs(newest, false, dvrSpeed);
        void persistDvrProgress(newest, true);
      } else {
        setDvrActiveFrame(dvrFramesRef.current[dvrFramesRef.current.length - 1] || null);
      }
      return;
    }
    setDvrPaused((p) => {
      const nextPaused = !p;
      if (nextPaused) {
        stopDvrAudio();
        void persistDvrProgress(dvrCursorTs, true);
      } else if (dvrServerMode) {
        void loadServerDvrAtTs(dvrCursorTs, true, dvrSpeed);
      }
      return nextPaused;
    });
  }, [dvrServerMode, dvrBounds.newest, dvrBehindLive, stopDvrAudio, loadServerDvrAtTs, dvrSpeed, persistDvrProgress, dvrCursorTs]);

  const handleDvrSeekOffsetSeconds = useCallback(
    (deltaSec: number) => {
      const newest = dvrServerMode
        ? dvrBounds.newest
        : dvrFramesRef.current[dvrFramesRef.current.length - 1]?.ts || 0;
      if (newest <= 0) return;
      const base = dvrBehindLive ? dvrCursorTs : newest;
      handleDvrSeekTs(base + deltaSec * 1000);
      setDvrBarVisible(true);
    },
    [dvrServerMode, dvrBounds.newest, dvrBehindLive, dvrCursorTs, handleDvrSeekTs]
  );

  const handleDvrCycleSpeed = useCallback(() => {
    const idx = DVR_SPEED_OPTIONS.indexOf(dvrSpeed as any);
    const next = DVR_SPEED_OPTIONS[(idx + 1) % DVR_SPEED_OPTIONS.length];
    setDvrSpeed(next);
    if (dvrAudioRef.current) {
      dvrAudioRef.current.playbackRate = next;
    }
    triggerPlayerFlash(`${next}x`, 'center');
  }, [dvrSpeed, triggerPlayerFlash]);

  // Picture-in-Picture (PiP) cleanup helper
  const stopPiPCapture = useCallback(() => {
    if (pipCanvasTimerRef.current !== null) {
      window.clearInterval(pipCanvasTimerRef.current);
      pipCanvasTimerRef.current = null;
    }
    if (pipStreamRef.current) {
      pipStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
      pipStreamRef.current = null;
    }
    if (pipVideoRef.current) {
      try {
        pipVideoRef.current.pause();
        pipVideoRef.current.srcObject = null;
      } catch {}
    }
  }, []);

  // Enter/exit native Picture-in-Picture (works for Camera, Screen Share, AND Whiteboard/Relay via live canvas stream!)
  const handleTogglePiP = useCallback(async () => {
    const docAny = document as any;
    if (typeof document === 'undefined') return;
    const pipSupported = Boolean(
      docAny.pictureInPictureEnabled ||
        (HTMLVideoElement.prototype as any).webkitSupportsPresentationMode
    );
    if (!pipSupported) {
      showToast('Picture-in-Picture is not supported on this browser.', 'warn', 2400);
      return;
    }

    try {
      // Exit PiP if already active
      if (docAny.pictureInPictureElement) {
        await docAny.exitPictureInPicture();
        stopPiPCapture();
        setIsPiPActive(false);
        return;
      }

      // Try native live <video> element first when in Camera or Screen Share mode
      const stageVideos = Array.from(
        mainStageRef.current?.querySelectorAll('video') || []
      ) as HTMLVideoElement[];
      const liveVideo = stageVideos.find(
        (v) => v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0 && !v.disablePictureInPicture
      );
      if (liveVideo && teachingMode !== 'whiteboard') {
        if (typeof (liveVideo as any).requestPictureInPicture === 'function') {
          await (liveVideo as any).requestPictureInPicture();
          setIsPiPActive(true);
          showToast('Picture-in-Picture active — keep learning across tabs!', 'info', 2200);
          return;
        }
        if (typeof (liveVideo as any).webkitSetPresentationMode === 'function') {
          (liveVideo as any).webkitSetPresentationMode('picture-in-picture');
          setIsPiPActive(true);
          return;
        }
      }

      // Fallback / Whiteboard mode: stream live whiteboard + teacher stage via canvas.captureStream -> PiP
      const canvas = document.createElement('canvas');
      canvas.width = 960;
      canvas.height = 540;
      const ctx = canvas.getContext('2d');
      if (!ctx || typeof (canvas as any).captureStream !== 'function') {
        showToast('Start camera or whiteboard video to use Picture-in-Picture.', 'warn', 2400);
        return;
      }

      const drawFrame = () => {
        ctx.fillStyle = '#091224';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        // Draw whiteboard if active
        const comp = whiteboardCompositeRef.current;
        const wb = comp?.inkCanvas || whiteboardCanvasRef.current;
        let drewMain = false;
        if (teachingMode === 'whiteboard' && wb && wb.width > 0 && wb.height > 0) {
          const bg = (comp?.background || whiteboardBgRef.current || 'grid') as WhiteboardBackground;
          drawBackgroundOnContext(ctx, canvas.width, canvas.height, bg, comp?.customBgColor ?? whiteboardCustomBgRef.current);
          ctx.drawImage(wb, 0, 0, canvas.width, canvas.height);
          if (comp?.activeCanvas && comp.activeCanvas.width > 0 && comp.activeCanvas.height > 0) {
            ctx.drawImage(comp.activeCanvas, 0, 0, canvas.width, canvas.height);
          }
          drewMain = true;
        }

        // Otherwise draw active video or relay image
        if (!drewMain && liveVideo && liveVideo.readyState >= 2) {
          ctx.drawImage(liveVideo, 0, 0, canvas.width, canvas.height);
          drewMain = true;
        }
        if (!drewMain && mainStageRef.current) {
          const relayImg = mainStageRef.current.querySelector('img[alt="Instructor live relay stream"]') as HTMLImageElement | null;
          if (relayImg && relayImg.complete && relayImg.naturalWidth > 0) {
            ctx.drawImage(relayImg, 0, 0, canvas.width, canvas.height);
            drewMain = true;
          }
        }
        if (!drewMain) {
          ctx.fillStyle = '#e2e8f0';
          ctx.font = 'bold 28px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(classroomData.title || 'Live Class', canvas.width / 2, canvas.height / 2);
        }

        // Overlay small teacher camera PiP corner during whiteboard teaching
        if (teachingMode === 'whiteboard' && liveVideo && liveVideo.readyState >= 2) {
          const pw = 216;
          const ph = 122;
          const px = canvas.width - pw - 16;
          const py = canvas.height - ph - 16;
          ctx.save();
          ctx.fillStyle = '#0f172a';
          ctx.fillRect(px - 2, py - 2, pw + 4, ph + 4);
          ctx.drawImage(liveVideo, px, py, pw, ph);
          ctx.restore();
        }
      };

      drawFrame();
      stopPiPCapture();
      const stream: MediaStream = (canvas as any).captureStream(20);
      pipStreamRef.current = stream;

      let pipVideo = pipVideoRef.current;
      if (!pipVideo) {
        pipVideo = document.createElement('video');
        pipVideo.muted = true;
        pipVideo.playsInline = true;
        pipVideo.autoplay = true;
        pipVideo.style.position = 'fixed';
        pipVideo.style.left = '-9999px';
        pipVideo.style.width = '1px';
        pipVideo.style.height = '1px';
        document.body.appendChild(pipVideo);
        pipVideoRef.current = pipVideo;
      }
      pipVideo.srcObject = stream;
      await pipVideo.play().catch(() => {});

      pipCanvasTimerRef.current = window.setInterval(drawFrame, 60);
      if (typeof (pipVideo as any).requestPictureInPicture === 'function') {
        await (pipVideo as any).requestPictureInPicture();
        setIsPiPActive(true);
        showToast('Live board Picture-in-Picture active!', 'info', 2200);
      }
    } catch {
      stopPiPCapture();
      showToast('Could not start Picture-in-Picture right now.', 'warn', 2200);
    }
  }, [classroomData.title, teachingMode, showToast, stopPiPCapture]);

  // Keep PiP state synced with browser window close & clean up on modal unmount/close
  useEffect(() => {
    const onEnter = () => setIsPiPActive(true);
    const onLeave = () => {
      setIsPiPActive(false);
      stopPiPCapture();
    };
    document.addEventListener('enterpictureinpicture', onEnter, true);
    document.addEventListener('leavepictureinpicture', onLeave, true);
    return () => {
      document.removeEventListener('enterpictureinpicture', onEnter, true);
      document.removeEventListener('leavepictureinpicture', onLeave, true);
    };
  }, [stopPiPCapture]);

  useEffect(() => {
    if (!isOpen) {
      const docAny = document as any;
      if (docAny.pictureInPictureElement) {
        void docAny.exitPictureInPicture?.().catch(() => {});
      }
      stopPiPCapture();
      if (pipVideoRef.current && pipVideoRef.current.parentNode) {
        try {
          pipVideoRef.current.parentNode.removeChild(pipVideoRef.current);
        } catch {}
        pipVideoRef.current = null;
      }
      setIsPiPActive(false);
    }
  }, [isOpen, stopPiPCapture]);

  // Fast desktop keyboard shortcuts for students (Space/K play-pause, J/← -10s, L/→ +10s, ↑/↓ volume, </> speed, M mute, F fullscreen, C chat)
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 'c') {
        e.preventDefault();
        setActiveDrawer((prev) => (prev === 'chat' && !chatMinimizedRef.current ? null : 'chat'));
        setChatMinimized(false);
        return;
      }
      if (key === 'f') {
        e.preventDefault();
        void handleToggleFullscreen();
        return;
      }
      if (!isTeacher) {
        if (key === 'm') {
          e.preventDefault();
          setTeacherAudioMuted((m) => {
            const next = !m;
            if (!next) unlockAllStudentAudio();
            triggerPlayerFlash(next ? 'Muted' : 'Sound On', 'center');
            return next;
          });
          return;
        }
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          const delta = e.key === 'ArrowUp' ? 0.05 : -0.05;
          const nextVol = Math.round(Math.max(0, Math.min(1, (teacherAudioMutedRef.current ? 0 : teacherAudioVolumeRef.current) + delta)) * 100) / 100;
          setTeacherAudioVolume(nextVol);
          setTeacherAudioMuted(nextVol === 0);
          if (nextVol > 0) unlockAllStudentAudio();
          triggerPlayerFlash(nextVol === 0 ? 'Muted' : `Volume ${Math.round(nextVol * 100)}%`, 'center');
          return;
        }
        if (key === 'p') {
          e.preventDefault();
          void handleTogglePiP();
          return;
        }
        if (classroomData.dvrEnabled !== false) {
          if (key === ' ' || key === 'k') {
            e.preventDefault();
            handleDvrTogglePause();
            triggerPlayerFlash(dvrPaused ? 'Playing' : 'Paused', 'center');
          } else if (key === 'j' || e.key === 'ArrowLeft') {
            e.preventDefault();
            handleDvrSeekOffsetSeconds(-10);
            triggerPlayerFlash('−10s', 'left');
          } else if (key === 'l' || e.key === 'ArrowRight') {
            e.preventDefault();
            handleDvrSeekOffsetSeconds(10);
            triggerPlayerFlash('+10s', 'right');
          } else if (e.key === '>' || e.key === '<') {
            e.preventDefault();
            const dir = e.key === '>' ? 1 : -1;
            const curIdx = DVR_SPEED_OPTIONS.indexOf(dvrSpeed as any);
            const safeIdx = curIdx === -1 ? DVR_SPEED_OPTIONS.indexOf(1) : curIdx;
            const nextIdx = Math.max(0, Math.min(DVR_SPEED_OPTIONS.length - 1, safeIdx + dir));
            const nextRate = DVR_SPEED_OPTIONS[nextIdx];
            setDvrSpeed(nextRate);
            if (dvrAudioRef.current) dvrAudioRef.current.playbackRate = nextRate;
            triggerPlayerFlash(`${nextRate}x`, 'center');
          }
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isOpen,
    isTeacher,
    classroomData.dvrEnabled,
    dvrPaused,
    dvrSpeed,
    handleDvrTogglePause,
    handleDvrSeekOffsetSeconds,
    handleTogglePiP,
    triggerPlayerFlash,
    unlockAllStudentAudio,
  ]);

  // Advance DVR playback smoothly when unpaused behind live edge (syncs audio + frames + WB!)
  useEffect(() => {
    if (!dvrBehindLive || dvrPaused) return;
    let lastTick = Date.now();
    const timer = window.setInterval(() => {
      const now = Date.now();
      const dt = now - lastTick;
      lastTick = now;
      const newest = dvrServerMode
        ? dvrBounds.newest
        : dvrFramesRef.current[dvrFramesRef.current.length - 1]?.ts || 0;
      if (newest <= 0) return;
      setDvrCursorTs((prev) => {
        const next = prev + dt * dvrSpeed;
        if (next >= newest - 750) {
          stopDvrAudio();
          setDvrBehindLive(false);
          setDvrSpeed(1);
          setDvrActiveFrame(null);
          setDvrWbSnapshot(null);
          return newest;
        }
        if (dvrServerMode) {
          if (Math.abs(next - dvrLastFetchTsRef.current) >= 950) {
            void loadServerDvrAtTs(next, true, dvrSpeed, false);
          }
          if (now - dvrLastProgressSaveRef.current >= 8000) {
            void persistDvrProgress(next);
          }
        } else {
          setDvrActiveFrame(findDvrFrameAt(next));
        }
        return next;
      });
    }, 350);
    return () => window.clearInterval(timer);
  }, [dvrBehindLive, dvrPaused, dvrSpeed, dvrServerMode, dvrBounds.newest, findDvrFrameAt, loadServerDvrAtTs, stopDvrAudio, persistDvrProgress]);

  // Smart Live Doubt Manager Handlers (Instant optimistic + direct Firestore delivery so teacher & admin ALWAYS receive student doubts!)
  const handleSubmitSmartQuestion = async (
    text: string,
    chapter?: string
  ): Promise<{ ok: boolean; error?: string; warning?: string }> => {
    if (classroomData.questionsEnabled === false && !isTeacher) {
      return { ok: false, error: 'Questions are paused by the instructor right now.' };
    }
    const cleanText = text.trim().slice(0, 600);
    if (!cleanText) {
      return { ok: false, error: 'Please type your doubt first.' };
    }
    if (cleanText.length < 5) {
      return { ok: false, error: 'Please write a clear doubt (at least 5 characters).' };
    }

    const qId = `q_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const nowIso = new Date().toISOString();
    const firebaseAuthUid = auth.currentUser?.uid || null;
    const effectiveStudentId = firebaseAuthUid || currentUid;
    const newQuestion: LiveQuestion = {
      id: qId,
      classId: liveClass.id,
      studentId: effectiveStudentId,
      studentName: currentDisplayName,
      ...(userProfile?.photoURL ? { studentPhoto: userProfile.photoURL } : {}),
      subject: classroomData.subjectName || '',
      classLevel: classroomData.classLevel || '',
      chapter: chapter || classroomData.chapterTitle || '',
      question: cleanText,
      status: 'SUBMITTED',
      category: 'conceptual',
      relevanceScore: 70,
      isDuplicate: false,
      duplicateOfId: null,
      isFlagged: false,
      upvotes: [effectiveStudentId],
      createdAt: nowIso,
    };

    // Optimistic append so student sees their doubt immediately
    setQuestions((prev) => (prev.some((q) => q.id === qId) ? prev : [...prev, newQuestion]));

    let savedInFirestore = false;
    if (firebaseAuthUid) {
      try {
        await setDoc(doc(db, 'liveClasses', liveClass.id, 'questions', qId), newQuestion);
        savedInFirestore = true;
      } catch (err: any) {
        const code = String(err?.code || '');
        if (code !== 'permission-denied') {
          console.warn('Firestore live doubt write fallback:', err?.message || err);
        }
      }
    }

    // Persist + classify + broadcast through backend API (required for access-code logins and seamless fallback)
    const token = sessionToken || localStorage.getItem('edunova_session_token') || '';
    try {
      const res = await fetch(`/api/live/classes/${encodeURIComponent(liveClass.id)}/questions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          id: qId,
          roomId: relayRoomId,
          studentId: effectiveStudentId,
          studentName: currentDisplayName,
          classLevel: classroomData.classLevel || '',
          question: cleanText,
          subject: classroomData.subjectName,
          chapter: chapter || classroomData.chapterTitle,
          classTitle: classroomData.title,
          createdAt: nowIso,
          persist: true,
          existingQuestions: questions.slice(-30).map((q) => ({
            id: q.id,
            question: q.question,
            studentId: q.studentId,
            status: q.status,
          })),
        }),
      });
      const data = res.ok ? await res.json().catch(() => null) : null;
      if (data?.classification) {
        const cls = data.classification;
        const patch = {
          category: cls.category || 'conceptual',
          relevanceScore: cls.relevanceScore ?? 70,
          isDuplicate: Boolean(cls.isDuplicate),
          duplicateOfId: cls.duplicateOfId || null,
          isFlagged: Boolean(cls.isFlagged),
        };
        setQuestions((prev) =>
          prev.map((item) => (item.id === qId ? { ...item, ...patch } : item))
        );
        if (savedInFirestore) {
          await setDoc(doc(db, 'liveClasses', liveClass.id, 'questions', qId), patch, {
            merge: true,
          }).catch(() => {});
        }
      }
      if (!savedInFirestore && !res.ok) {
        const errMsg = data?.error || 'Could not save doubt. Check your connection and retry.';
        setQuestions((prev) => prev.filter((q) => q.id !== qId));
        return { ok: false, error: errMsg };
      }
      return { ok: true };
    } catch {
      if (savedInFirestore) {
        return { ok: true };
      }
      setQuestions((prev) => prev.filter((q) => q.id !== qId));
      return { ok: false, error: 'Could not save doubt. Check your connection and retry.' };
    }
  };

  const handleUpvoteQuestion = async (q: LiveQuestion) => {
    const existing = q.upvotes || [];
    const next = existing.includes(currentUid)
      ? existing.filter((id) => id !== currentUid)
      : [...existing, currentUid];
    // Optimistic UI: update upvote state immediately before cloud write finishes
    setQuestions((prev) =>
      prev.map((item) => (item.id === q.id ? { ...item, upvotes: next } : item))
    );
    try {
      await setDoc(
        doc(db, 'liveClasses', liveClass.id, 'questions', q.id),
        { upvotes: next },
        { merge: true }
      );
    } catch {
      setQuestions((prev) =>
        prev.map((item) => (item.id === q.id ? { ...item, upvotes: existing } : item))
      );
    }
  };

  const handleUpdateQuestionStatus = async (
    q: LiveQuestion,
    status: LiveQuestion['status'],
    extra: Partial<LiveQuestion> = {}
  ) => {
    if (!isTeacher) return;
    setQuestions((prev) =>
      prev.map((item) => (item.id === q.id ? { ...item, status, ...extra } : item))
    );
    if (auth.currentUser) {
      await setDoc(
        doc(db, 'liveClasses', liveClass.id, 'questions', q.id),
        { status, ...extra },
        { merge: true }
      ).catch(() => {});
    }
    const token = sessionToken || localStorage.getItem('edunova_session_token') || '';
    void fetch(
      `/api/live/classes/${encodeURIComponent(liveClass.id)}/questions/${encodeURIComponent(q.id)}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          status,
          teacherResponse: extra.teacherResponse,
          rejectionReason: extra.rejectionReason,
          answeredAt: extra.answeredAt,
        }),
      }
    ).catch(() => {});
    await media
      .sendSignal('question_updated', {
        questionId: q.id,
        studentId: q.studentId,
        status,
        teacherResponse: extra.teacherResponse,
        rejectionReason: extra.rejectionReason,
        answeredAt: extra.answeredAt,
      })
      .catch(() => {});
  };

  const handlePresentQuestion = async (q: LiveQuestion | null) => {
    if (!isTeacher) return;
    setClassroomData((prev) => ({ ...prev, presentedQuestion: q }));
    await setDoc(
      doc(db, 'liveClasses', liveClass.id),
      { presentedQuestion: q || null, updatedAt: new Date().toISOString() },
      { merge: true }
    ).catch(() => {});
    await media.sendSignal('question_presented', { question: q || null }).catch(() => {});
  };

  const handleMergeDuplicate = async (dup: LiveQuestion, targetId: string) => {
    if (!isTeacher) return;
    const target = questions.find((x) => x.id === targetId);
    if (!target) return;
    const mergedUpvotes = Array.from(new Set([...(target.upvotes || []), ...(dup.upvotes || []), dup.studentId]));
    await setDoc(
      doc(db, 'liveClasses', liveClass.id, 'questions', targetId),
      { upvotes: mergedUpvotes, mergedCount: (target.mergedCount || 0) + 1 },
      { merge: true }
    ).catch(() => {});
    await handleUpdateQuestionStatus(dup, 'RESOLVED', {
      rejectionReason: 'Merged with similar doubt #' + targetId.slice(-4),
    });
    showToast('Duplicate doubt merged into primary question.', 'success', 2400);
  };

  // Polls — instant optimistic launch/edit/vote/end/delete (<2ms UI response, background Firestore sync)
  const handleLaunchPollFromComposer = useCallback(
    async (payload: LaunchPollPayload) => {
      if (!isTeacher) return;
      const now = Date.now();
      const isEditing = Boolean(payload.editPollId);
      const existing = isEditing ? polls.find((p) => p.id === payload.editPollId) : null;
      const pollId = existing ? existing.id : `poll_${now}_${Math.random().toString(36).slice(2, 7)}`;
      const formattedOptions = payload.options.map((text, idx) => ({
        id: existing?.options[idx]?.id || `opt_${idx}_${now}`,
        text,
        votesCount: existing?.options[idx]?.votesCount || 0,
      }));
      const rawCorrectIdxs =
        payload.correctIdxs && payload.correctIdxs.length > 0
          ? payload.correctIdxs
          : payload.correctIdx !== null
          ? [payload.correctIdx]
          : [];
      const correctOptionIds = rawCorrectIdxs
        .map((i) => formattedOptions[i]?.id)
        .filter((id): id is string => Boolean(id));
      const correctOptionId = correctOptionIds[0] || null;
      const expiresAt =
        payload.durationSec > 0 ? new Date(now + payload.durationSec * 1000).toISOString() : null;

      const optimisticPoll: LivePoll = {
        id: pollId,
        classId: liveClass.id,
        question: payload.question,
        pollType: payload.pollType,
        options: formattedOptions,
        correctOptionId,
        correctOptionIds,
        timeLimitSeconds: payload.durationSec,
        expiresAt,
        status: existing?.status || 'active',
        responses: existing?.responses || {},
        createdAt: existing?.createdAt || new Date(now).toISOString(),
      };

      setPolls((prev) =>
        isEditing
          ? prev.map((p) => (p.id === pollId ? optimisticPoll : p))
          : [optimisticPoll, ...prev.filter((p) => p.id !== pollId)]
      );
      setIsCreatingPoll(false);
      setEditingPoll(null);
      setPollFilter(optimisticPoll.status === 'ended' ? 'history' : 'active');
      showToast(
        isEditing ? 'Poll updated!' : 'Live poll launched to all students!',
        'success',
        2200
      );

      const pollDocPayload = {
        id: pollId,
        classId: liveClass.id,
        question: payload.question,
        pollType: payload.pollType,
        options: formattedOptions,
        correctOptionId,
        correctOptionIds,
        timeLimitSeconds: payload.durationSec,
        expiresAt,
        status: optimisticPoll.status,
        responses: optimisticPoll.responses,
        responseMeta: optimisticPoll.responseMeta || {},
        createdAt: optimisticPoll.createdAt,
      };

      // Instant LiveKit DataChannel broadcast to all students
      void media.sendSignal('poll_updated', { poll: optimisticPoll }).catch(() => {});

      const token = localStorage.getItem('edunova_session_token') || '';
      const fsPromise = setDoc(
        doc(db, 'liveClasses', liveClass.id, 'polls', pollId),
        pollDocPayload,
        { merge: true }
      )
        .then(() => true)
        .catch(() => false);

      const srvPromise = fetch(`/api/live/classes/${encodeURIComponent(liveClass.id)}/polls`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(pollDocPayload),
      })
        .then((res) => res.ok)
        .catch(() => false);

      void Promise.all([fsPromise, srvPromise]).then(([fsOk, srvOk]) => {
        if (!fsOk && !srvOk) {
          if (!isEditing) {
            setPolls((prev) => prev.filter((p) => p.id !== pollId));
          }
          showToast('Could not sync poll to server. Check connection.', 'error', 3200);
        }
      });
    },
    [isTeacher, liveClass.id, polls, showToast, media.sendSignal]
  );

  const handleDeletePoll = useCallback(
    async (pollId: string) => {
      if (!isTeacher) return;
      const backup = polls;
      setPolls((prev) => prev.filter((p) => p.id !== pollId));
      setPendingDeletePollId(null);
      showToast('Poll deleted.', 'info', 2000);
      void media.sendSignal('poll_deleted', { pollId }).catch(() => {});
      const token = localStorage.getItem('edunova_session_token') || '';
      const [fsOk, srvOk] = await Promise.all([
        deleteDoc(doc(db, 'liveClasses', liveClass.id, 'polls', pollId))
          .then(() => true)
          .catch(() => false),
        fetch(
          `/api/live/classes/${encodeURIComponent(liveClass.id)}/polls/${encodeURIComponent(pollId)}`,
          {
            method: 'DELETE',
            headers: token ? { Authorization: `Bearer ${token}` } : {},
          }
        )
          .then((res) => res.ok)
          .catch(() => false),
      ]);
      if (!fsOk && !srvOk) {
        setPolls(backup);
        showToast('Could not delete poll.', 'error', 2600);
      }
    },
    [isTeacher, liveClass.id, polls, showToast, media.sendSignal]
  );

  const handleVotePoll = async (poll: LivePoll, optionId: string) => {
    if (poll.status === 'ended') return;
    if (poll.expiresAt && Date.now() > new Date(poll.expiresAt).getTime()) {
      showToast('This poll has closed.', 'warn', 2200);
      return;
    }
    const prevResponses = poll.responses || {};
    // Enforce single vote per student per poll (multiple-choice allows toggling before poll ends)
    if (poll.pollType !== 'multiple' && prevResponses[currentUid]) {
      showToast('You have already submitted your vote for this poll.', 'info', 2000);
      return;
    }
    let nextVal = optionId;
    if (poll.pollType === 'multiple') {
      const currentPicked = prevResponses[currentUid]
        ? prevResponses[currentUid].split(',').filter(Boolean)
        : [];
      const exists = currentPicked.includes(optionId);
      const updated = exists
        ? currentPicked.filter((id) => id !== optionId)
        : [...currentPicked, optionId];
      nextVal = updated.join(',');
    }
    const prevMeta = poll.responseMeta || {};
    const nowIso = new Date().toISOString();
    const createdMs = poll.createdAt ? Date.parse(poll.createdAt) : NaN;
    const timeMs = Number.isFinite(createdMs) ? Math.max(100, Math.min(3_600_000, Date.now() - createdMs)) : 0;
    const nextMetaEntry = {
      name: currentDisplayName || 'Student',
      timeMs,
      answeredAt: nowIso,
    };
    const nextResponses = { ...prevResponses, [currentUid]: nextVal };
    const nextResponseMeta = { ...prevMeta };
    if (!nextVal) {
      delete nextResponses[currentUid];
      delete nextResponseMeta[currentUid];
    } else {
      nextResponseMeta[currentUid] = nextMetaEntry;
    }
    // Instant optimistic vote feedback with response speed
    setPolls((prev) =>
      prev.map((p) => (p.id === poll.id ? { ...p, responses: nextResponses, responseMeta: nextResponseMeta } : p))
    );
    if (!isTeacher && poll.pollType !== 'multiple') {
      showToast('Vote submitted! Waiting for teacher to reveal result.', 'success', 2000);
    }
    void media
      .sendSignal('poll_voted', {
        pollId: poll.id,
        userId: currentUid,
        value: nextVal,
        meta: nextVal ? nextMetaEntry : undefined,
      })
      .catch(() => {});

    const token = localStorage.getItem('edunova_session_token') || '';
    const [fsOk, srvOk] = await Promise.all([
      setDoc(
        doc(db, 'liveClasses', liveClass.id, 'polls', poll.id),
        nextVal
          ? {
              responses: { [currentUid]: nextVal },
              responseMeta: { [currentUid]: nextMetaEntry },
            }
          : {
              responses: { [currentUid]: deleteField() },
              responseMeta: { [currentUid]: deleteField() },
            },
        { merge: true }
      )
        .then(() => true)
        .catch(() => false),
      fetch(
        `/api/live/classes/${encodeURIComponent(liveClass.id)}/polls/${encodeURIComponent(poll.id)}/vote`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            userId: currentUid,
            value: nextVal,
            meta: nextVal ? nextMetaEntry : undefined,
          }),
        }
      )
        .then((res) => res.ok)
        .catch(() => false),
    ]);
    if (!fsOk && !srvOk) {
      setPolls((prev) =>
        prev.map((p) => (p.id === poll.id ? { ...p, responses: prevResponses, responseMeta: prevMeta } : p))
      );
      showToast('Could not record vote.', 'error');
    }
  };

  const handleEndPoll = async (pollId: string, correctOptionId?: string | null) => {
    if (!isTeacher) return;
    const endedAt = new Date().toISOString();
    const current = polls.find((p) => p.id === pollId);
    const updatedPoll: LivePoll | null = current
      ? { ...current, status: 'ended', correctOptionId: correctOptionId || null, endedAt }
      : null;
    // Instant optimistic close
    setPolls((prev) =>
      prev.map((p) =>
        p.id === pollId ? { ...p, status: 'ended', correctOptionId: correctOptionId || null, endedAt } : p
      )
    );
    setEndingPollId(null);
    setEndingPollCorrectId(null);
    showToast(
      correctOptionId ? 'Poll ended & answer revealed to students!' : 'Poll ended.',
      'success',
      2400
    );
    if (updatedPoll) {
      void media.sendSignal('poll_updated', { poll: updatedPoll }).catch(() => {});
    }
    const token = localStorage.getItem('edunova_session_token') || '';
    const [fsOk, srvOk] = await Promise.all([
      updateDoc(doc(db, 'liveClasses', liveClass.id, 'polls', pollId), {
        status: 'ended',
        correctOptionId: correctOptionId || null,
        endedAt,
      })
        .then(() => true)
        .catch(() => false),
      fetch(`/api/live/classes/${encodeURIComponent(liveClass.id)}/polls`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          ...(updatedPoll || {}),
          id: pollId,
          status: 'ended',
          correctOptionId: correctOptionId || null,
          endedAt,
        }),
      })
        .then((res) => res.ok)
        .catch(() => false),
    ]);
    if (!fsOk && !srvOk) {
      showToast('Could not update poll.', 'error');
    }
  };

  const handleRevealPollAnswer = async (pollId: string, correctOptionId: string) => {
    if (!isTeacher) return;
    const current = polls.find((p) => p.id === pollId);
    const updatedPoll: LivePoll | null = current
      ? { ...current, status: 'ended', correctOptionId }
      : null;
    // Instant optimistic reveal
    setPolls((prev) =>
      prev.map((p) => (p.id === pollId ? { ...p, status: 'ended', correctOptionId } : p))
    );
    setEndingPollId(null);
    setEndingPollCorrectId(null);
    showToast('Correct answer revealed to students!', 'success', 2400);
    if (updatedPoll) {
      void media.sendSignal('poll_updated', { poll: updatedPoll }).catch(() => {});
    }
    const token = localStorage.getItem('edunova_session_token') || '';
    const [fsOk, srvOk] = await Promise.all([
      updateDoc(doc(db, 'liveClasses', liveClass.id, 'polls', pollId), {
        correctOptionId,
        status: 'ended',
      })
        .then(() => true)
        .catch(() => false),
      fetch(`/api/live/classes/${encodeURIComponent(liveClass.id)}/polls`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          ...(updatedPoll || {}),
          id: pollId,
          correctOptionId,
          status: 'ended',
        }),
      })
        .then((res) => res.ok)
        .catch(() => false),
    ]);
    if (!fsOk && !srvOk) {
      showToast('Could not mark correct answer.', 'error');
    }
  };

  // Resources
  const handleAddResource = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newResName.trim();
    const url = newResUrl.trim();
    if (!name || !isSafeHttpUrl(url)) {
      showToast('Please enter a valid resource name and http(s) URL.', 'warn');
      return;
    }
    try {
      let token = sessionToken || '';
      if (!token) {
        try {
          token = localStorage.getItem('edunova_session_token') || '';
        } catch {}
      }
      const createdAt = new Date().toISOString();
      const libMat = {
        id: `mat-link-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: name,
        subject: liveClass.subjectName || 'General',
        chapter: liveClass.chapterTitle || 'General',
        topic: liveClass.title,
        ...(liveClass.subjectFolderId ? { subjectFolderId: liveClass.subjectFolderId } : {}),
        ...(liveClass.chapterFolderId ? { chapterFolderId: liveClass.chapterFolderId } : {}),
        category: 'note',
        classLevels: liveClass.classLevel ? [liveClass.classLevel] : ['All Classes'],
        type: 'link',
        content: `Shared during live class: ${liveClass.title}`,
        fileUrl: url,
        relatedClassId: liveClass.id,
        createdAt,
      };
      const srvPromise = fetch('/api/library/materials', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(libMat),
      })
        .then((r) => r.ok)
        .catch(() => false);

      let fsOk = false;
      if (auth.currentUser) {
        fsOk = await addDoc(collection(db, 'liveClasses', liveClass.id, 'resources'), {
          classId: liveClass.id,
          name,
          fileUrl: url,
          fileType: 'link',
          uploadedBy: currentUid,
          uploadedByName: currentDisplayName,
          createdAt,
        })
          .then(() => true)
          .catch(() => false);
      }

      const srvOk = await srvPromise;
      if (!fsOk && !srvOk) {
        throw new Error('Could not share resource.');
      }
      setNewResName('');
      setNewResUrl('');
      setIsAddingResource(false);
      showToast('Resource shared with class.', 'success');
    } catch {
      showToast('Could not share resource.', 'error');
    }
  };

  const handleUploadLiveResource = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !isTeacher) return;
    if (file.size > 15 * 1024 * 1024) {
      showToast('File must be smaller than 15 MB.', 'warn');
      return;
    }
    setUploadingLiveFile(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Could not read file.'));
        reader.readAsDataURL(file);
      });
      const token = (() => {
        try {
          return localStorage.getItem('edunova_session_token') || '';
        } catch {
          return '';
        }
      })();
      const res = await fetch('/api/upload/media', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-edunova-role': role || 'teacher',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          fileBase64: dataUrl,
          fileName: file.name,
          mimeType: file.type,
          folder: file.type.startsWith('image/') ? 'whiteboard_images' : 'materials',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.url) throw new Error(data?.error || 'Upload failed.');
      const resTitle = newResName.trim() || file.name;
      await addDoc(collection(db, 'liveClasses', liveClass.id, 'resources'), {
        classId: liveClass.id,
        name: resTitle,
        fileUrl: data.url,
        fileType: file.type || 'application/octet-stream',
        fileSize: file.size,
        uploadedBy: currentUid,
        uploadedByName: currentDisplayName,
        createdAt: new Date().toISOString(),
      }).catch(() => {});
      // Also persist into Study Library so students joining later always see uploaded class notes
      const isPdf = (file.type || '').toLowerCase().includes('pdf') || file.name.toLowerCase().endsWith('.pdf');
      const libMat = {
        id: `mat-live-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: resTitle.replace(/\.pdf$/i, ''),
        subject: liveClass.subjectName || 'General',
        chapter: liveClass.chapterTitle || 'General',
        topic: liveClass.title,
        ...(liveClass.subjectFolderId ? { subjectFolderId: liveClass.subjectFolderId } : {}),
        ...(liveClass.chapterFolderId ? { chapterFolderId: liveClass.chapterFolderId } : {}),
        category: 'note',
        classLevels: liveClass.classLevel ? [liveClass.classLevel] : ['All Classes'],
        type: isPdf ? 'pdf' : 'note',
        content: `Shared during live class: ${liveClass.title}`,
        fileUrl: data.url,
        fileName: file.name,
        fileSizeBytes: file.size,
        relatedClassId: liveClass.id,
        createdAt: new Date().toISOString(),
      };
      await fetch('/api/library/materials', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(libMat),
      }).catch(() => {});
      setNewResName('');
      showToast(`Shared "${file.name}" with the class & saved to Study Library!`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Could not upload file.', 'error');
    } finally {
      setUploadingLiveFile(false);
    }
  };

  const handleDeleteResource = async (resId: string) => {
    if (!isTeacher) return;
    await deleteDoc(doc(db, 'liveClasses', liveClass.id, 'resources', resId)).catch(() => {});
  };

  // Helper: create a 1280x720 composited MediaStream capturing 1:1 Whiteboard + Screen + Camera + drop-free continuous Mic audio
  const startRecordingCompositor = (): { stream: MediaStream; cleanup: () => void; hasAudioTrack: boolean } => {
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    const ctx = canvas.getContext('2d');

    const camVideo = document.createElement('video');
    camVideo.muted = true;
    camVideo.autoplay = true;
    camVideo.playsInline = true;
    const screenVideo = document.createElement('video');
    screenVideo.muted = true;
    screenVideo.autoplay = true;
    screenVideo.playsInline = true;

    let currentCamTrackId = '';
    let currentScreenTrackId = '';
    let lastDomCamScanMs = 0;
    let cachedDomCamEl: HTMLVideoElement | null = null;

    const findBestLocalCamVideoEl = (camTrack?: MediaStreamTrack): HTMLVideoElement | null => {
      // Reuse cached live DOM video if still mounted & decoding
      if (
        cachedDomCamEl &&
        cachedDomCamEl.isConnected &&
        cachedDomCamEl.readyState >= 2 &&
        cachedDomCamEl.videoWidth > 0 &&
        !cachedDomCamEl.paused
      ) {
        return cachedDomCamEl;
      }
      const now = Date.now();
      if (now - lastDomCamScanMs > 400) {
        lastDomCamScanMs = now;
        cachedDomCamEl = null;
        try {
          const videos = Array.from(document.querySelectorAll('video')) as HTMLVideoElement[];
          // 1. Exact track match on any playing on-screen video element
          if (camTrack) {
            const exact = videos.find((v) => {
              const ms = v.srcObject as MediaStream | null;
              return (
                v !== camVideo &&
                v !== screenVideo &&
                ms?.getVideoTracks?.().some((t) => t.id === camTrack.id) &&
                v.readyState >= 2 &&
                v.videoWidth > 0
              );
            });
            if (exact) cachedDomCamEl = exact;
          }
          // 2. LiveKit local participant camera tile
          if (!cachedDomCamEl) {
            const lkLocal = videos.find(
              (v) =>
                v !== camVideo &&
                v !== screenVideo &&
                Boolean(v.closest('[data-lk-local-participant="true"]')) &&
                v.readyState >= 2 &&
                v.videoWidth > 0
            );
            if (lkLocal) cachedDomCamEl = lkLocal;
          }
        } catch {
          // ignore DOM query errors
        }
      }
      if (cachedDomCamEl && cachedDomCamEl.readyState >= 2 && cachedDomCamEl.videoWidth > 0) {
        return cachedDomCamEl;
      }
      if (camVideo.readyState >= 2 && camVideo.videoWidth > 0) {
        return camVideo;
      }
      return null;
    };

    const roundPath = (targetCtx: CanvasRenderingContext2D, x: number, y: number, rw: number, rh: number, rad: number) => {
      targetCtx.beginPath();
      if (typeof (targetCtx as any).roundRect === 'function') {
        (targetCtx as any).roundRect(x, y, rw, rh, rad);
      } else {
        targetCtx.rect(x, y, rw, rh);
      }
    };

    const drawVideoCover = (vid: HTMLVideoElement, dx: number, dy: number, dw: number, dh: number) => {
      if (!ctx) return;
      const vw = vid.videoWidth;
      const vh = vid.videoHeight;
      if (!vw || !vh) return;
      const targetRatio = dw / dh;
      const vidRatio = vw / vh;
      let sx = 0;
      let sy = 0;
      let sw = vw;
      let sh = vh;
      if (vidRatio > targetRatio) {
        sw = vh * targetRatio;
        sx = (vw - sw) / 2;
      } else {
        sh = vw / targetRatio;
        sy = (vh - sh) / 2;
      }
      ctx.drawImage(vid, sx, sy, sw, sh, dx, dy, dw, dh);
    };

    const drawLoop = () => {
      if (!ctx) return;
      const w = canvas.width;
      const h = canvas.height;
      const mode = liveModeRef.current;

      // Keep offscreen video elements synced with latest LiveKit / local tracks
      const camStream = liveLocalStreamRef.current;
      const lkCamTrack = livekitRoomRefForRec.current?.localParticipant
        ?.getTrackPublication(Track.Source.Camera)
        ?.track?.mediaStreamTrack;
      const camTrack =
        (lkCamTrack && lkCamTrack.readyState === 'live' && lkCamTrack.enabled ? lkCamTrack : undefined) ||
        camStream?.getVideoTracks().find((t) => t.readyState === 'live' && t.enabled) ||
        (lkCamTrack && lkCamTrack.readyState === 'live' ? lkCamTrack : undefined) ||
        camStream?.getVideoTracks().find((t) => t.readyState === 'live');
      if (camTrack && camTrack.id !== currentCamTrackId) {
        currentCamTrackId = camTrack.id;
        camVideo.srcObject = new MediaStream([camTrack]);
        camVideo.play().catch(() => {});
      } else if (camTrack && camVideo.paused && camVideo.srcObject) {
        camVideo.play().catch(() => {});
      } else if (!camTrack && currentCamTrackId) {
        currentCamTrackId = '';
        camVideo.srcObject = null;
      }
      const activeCamVideoEl = findBestLocalCamVideoEl(camTrack);
      const isCamLiveAndVisible = Boolean(
        activeCamVideoEl &&
          ((camTrack && camTrack.readyState === 'live' && camTrack.enabled && !camTrack.muted) ||
            liveCamEnabledRef.current)
      );

      const scrStream = liveScreenStreamRef.current;
      const scrTrack = scrStream?.getVideoTracks().find((t) => t.readyState === 'live');
      if (scrTrack && scrTrack.id !== currentScreenTrackId) {
        currentScreenTrackId = scrTrack.id;
        screenVideo.srcObject = new MediaStream([scrTrack]);
        screenVideo.play().catch(() => {});
      } else if (scrTrack && screenVideo.paused && screenVideo.srcObject) {
        screenVideo.play().catch(() => {});
      }

      if (mode === 'whiteboard' && whiteboardCanvasRef.current) {
        const comp = whiteboardCompositeRef.current;
        const inkCanvas = comp?.inkCanvas || whiteboardCanvasRef.current;
        const bg = (comp?.background || whiteboardBgRef.current || 'grid') as WhiteboardBackground;
        const customBg = comp?.customBgColor ?? whiteboardCustomBgRef.current;

        // 1. Cached offscreen background canvas (eliminates per-frame grid redraw lag)
        const bgKey = `${w}x${h}:${bg}:${customBg || ''}`;
        if (!recBgCacheRef.current || recBgCacheRef.current.key !== bgKey) {
          const bgCan = recBgCacheRef.current?.canvas || document.createElement('canvas');
          bgCan.width = w;
          bgCan.height = h;
          const bgCtx = bgCan.getContext('2d');
          if (bgCtx) {
            drawBackgroundOnContext(bgCtx, w, h, bg, customBg);
          }
          recBgCacheRef.current = { canvas: bgCan, key: bgKey };
        }
        ctx.drawImage(recBgCacheRef.current.canvas, 0, 0, w, h);

        // Compute logical coordinate transform matching live whiteboard CSS viewport
        const logicalW = Math.max(1, inkCanvas.clientWidth || inkCanvas.width || w);
        const logicalH = Math.max(1, inkCanvas.clientHeight || inkCanvas.height || h);
        const scaleX = w / logicalW;
        const scaleY = h / logicalH;
        const tp = teacherToolPresenceRef.current;
        const wbPan =
          comp?.pan ||
          (typeof tp?.panX === 'number' && typeof tp?.panY === 'number'
            ? { x: tp.panX, y: tp.panY }
            : { x: 0, y: 0 });
        const wbZoom = comp?.zoom || tp?.zoom || 1;

        // 2. Imported PDFs, Diagrams & Images layer (behind committed ink!)
        const boardElems = comp?.elements || [];
        if (boardElems.length > 0) {
          ctx.save();
          ctx.translate(wbPan.x * scaleX, wbPan.y * scaleY);
          ctx.scale(wbZoom * scaleX, wbZoom * scaleY);
          for (const el of boardElems) {
            if (el.tool !== 'image' || !el.imageUrl || el.hidden) continue;
            let imgEl = recImgCacheRef.current.get(el.imageUrl);
            if (!imgEl) {
              imgEl = new Image();
              imgEl.crossOrigin = 'anonymous';
              imgEl.src = el.imageUrl;
              recImgCacheRef.current.set(el.imageUrl, imgEl);
            }
            if (imgEl.complete && imgEl.naturalWidth > 0) {
              const x = Math.min(el.x1 ?? 40, el.x2 ?? 440);
              const y = Math.min(el.y1 ?? 40, el.y2 ?? 340);
              const bw = Math.max(40, Math.abs((el.x2 ?? 440) - (el.x1 ?? 40)));
              const bh = Math.max(40, Math.abs((el.y2 ?? 340) - (el.y1 ?? 40)));
              ctx.save();
              ctx.beginPath();
              ctx.rect(x, y, bw, bh);
              ctx.clip();
              if (el.frameBg && el.frameBg !== 'transparent') {
                ctx.fillStyle = el.frameBg;
                ctx.fillRect(x, y, bw, bh);
              }
              const ir = imgEl.naturalWidth / imgEl.naturalHeight;
              const br = bw / bh;
              let dw = bw;
              let dh = bh;
              if (el.fitMode === 'cover') {
                if (ir > br) dw = bh * ir;
                else dh = bw / ir;
              } else {
                if (ir > br) dh = bw / ir;
                else dw = bh * ir;
              }
              ctx.drawImage(imgEl, x + (bw - dw) / 2, y + (bh - dh) / 2, dw, dh);
              ctx.restore();
            }
          }
          ctx.restore();
        }

        // 3. Committed Ink & Shapes + Live Active Pen Strokes / Laser
        try {
          if (inkCanvas.width > 0 && inkCanvas.height > 0) {
            ctx.drawImage(inkCanvas, 0, 0, w, h);
          }
          if (comp?.activeCanvas && comp.activeCanvas.width > 0 && comp.activeCanvas.height > 0) {
            ctx.drawImage(comp.activeCanvas, 0, 0, w, h);
          }
        } catch {
          // ignore transient resize frame
        }

        // Split divider line if active
        if (comp?.splitDivider?.show) {
          const sx = (comp.splitDivider.pct / 100) * w;
          ctx.save();
          ctx.fillStyle = 'rgba(99, 102, 241, 0.85)';
          ctx.fillRect(sx - 1.5, 0, 3, h);
          ctx.restore();
        }

        // 4. Teaching Overlays (Curtain, Spotlight, Ruler, Protractor, SetSquare, Timer, Calculator)
        const ov = tp?.overlays;
        if (ov?.curtain) {
          const ch = Math.max(0.08, Math.min(0.95, ov.curtain.revealPct / 100)) * h;
          const cy = ov.curtain.fromTop ? 0 : h - ch;
          ctx.save();
          ctx.fillStyle = 'rgba(10, 15, 30, 0.96)';
          ctx.fillRect(0, cy, w, ch);
          ctx.fillStyle = '#818cf8';
          ctx.fillRect(0, ov.curtain.fromTop ? ch - 4 : cy, w, 4);
          ctx.restore();
        }
        if (ov?.spotlight) {
          const sx = (ov.spotlight.x / 100) * w;
          const sy = (ov.spotlight.y / 100) * h;
          const sr = Math.max(60, ov.spotlight.radius * scaleX);
          ctx.save();
          if (ov.spotlight.shape === 'band') {
            const bandHalf = sr * 0.55;
            ctx.fillStyle = 'rgba(2, 6, 23, 0.78)';
            ctx.fillRect(0, 0, w, Math.max(0, sy - bandHalf));
            ctx.fillRect(0, sy + bandHalf, w, Math.max(0, h - (sy + bandHalf)));
          } else {
            const grad = ctx.createRadialGradient(sx, sy, sr * 0.75, sx, sy, sr * 1.15);
            grad.addColorStop(0, 'rgba(2,6,23,0)');
            grad.addColorStop(1, 'rgba(2,6,23,0.78)');
            ctx.fillStyle = grad;
            ctx.fillRect(0, 0, w, h);
          }
          ctx.restore();
        }
        if (ov?.ruler) {
          ctx.save();
          ctx.translate(ov.ruler.x * scaleX, ov.ruler.y * scaleY);
          ctx.rotate((ov.ruler.angle * Math.PI) / 180);
          const rLen = Math.max(120, ov.ruler.length * scaleX);
          const rH = 44;
          ctx.fillStyle = 'rgba(254, 243, 199, 0.92)';
          ctx.strokeStyle = 'rgba(217, 119, 6, 0.85)';
          ctx.lineWidth = 2;
          roundPath(ctx, 0, 0, rLen, rH, 6);
          ctx.fill();
          ctx.stroke();
          ctx.strokeStyle = '#78350f';
          ctx.lineWidth = 1;
          for (let tx = 14; tx < rLen - 8; tx += 14) {
            const major = tx % 56 === 0;
            ctx.beginPath();
            ctx.moveTo(tx, 0);
            ctx.lineTo(tx, major ? 15 : 8);
            ctx.stroke();
          }
          ctx.restore();
        }
        if (ov?.protractor) {
          ctx.save();
          ctx.translate(ov.protractor.x * scaleX, ov.protractor.y * scaleY);
          ctx.rotate((ov.protractor.angle * Math.PI) / 180);
          const pr = Math.max(80, ov.protractor.radius * scaleX);
          ctx.fillStyle = 'rgba(224, 242, 254, 0.78)';
          ctx.strokeStyle = 'rgba(2, 132, 199, 0.85)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(0, 0, pr, Math.PI, 0, false);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
        if (ov?.setSquare) {
          ctx.save();
          ctx.translate(ov.setSquare.x * scaleX, ov.setSquare.y * scaleY);
          ctx.rotate((ov.setSquare.angle * Math.PI) / 180);
          const sz = Math.max(90, ov.setSquare.size * scaleX);
          ctx.fillStyle = 'rgba(220, 252, 231, 0.78)';
          ctx.strokeStyle = 'rgba(22, 163, 74, 0.85)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(sz, 0);
          ctx.lineTo(0, sz);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
        if (ov?.timer) {
          const tSec = Math.max(0, Math.round(ov.timer.secondsVal || 0));
          const mm = String(Math.floor(tSec / 60)).padStart(2, '0');
          const ss = String(tSec % 60).padStart(2, '0');
          const tx = typeof ov.timer.xPct === 'number' ? (ov.timer.xPct / 100) * w : w - 180;
          const ty = typeof ov.timer.yPct === 'number' ? (ov.timer.yPct / 100) * h : 74;
          const bx = Math.max(16, Math.min(w - 170, tx));
          const by = Math.max(66, Math.min(h - 140, ty));
          ctx.save();
          ctx.fillStyle = ov.timer.alarmActive ? 'rgba(190, 18, 60, 0.94)' : 'rgba(15, 23, 42, 0.94)';
          roundPath(ctx, bx, by, 152, 54, 14);
          ctx.fill();
          ctx.strokeStyle = ov.timer.running ? 'rgba(52, 211, 153, 0.65)' : 'rgba(255,255,255,0.22)';
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.fillStyle = '#94a3b8';
          ctx.font = '700 10px system-ui, sans-serif';
          ctx.fillText(ov.timer.mode === 'stopwatch' ? 'STOPWATCH' : 'CLASS TIMER', bx + 14, by + 18);
          ctx.fillStyle = '#ffffff';
          ctx.font = '800 22px ui-monospace, monospace';
          ctx.fillText(`${mm}:${ss}`, bx + 14, by + 44);
          ctx.restore();
        }
        if (ov?.calculator) {
          const cx0 = Math.max(16, Math.min(w - 236, (ov.calculator.xPct / 100) * w));
          const cy0 = Math.max(66, Math.min(h - 210, (ov.calculator.yPct / 100) * h));
          ctx.save();
          ctx.fillStyle = 'rgba(15, 23, 42, 0.95)';
          roundPath(ctx, cx0, cy0, 220, 118, 16);
          ctx.fill();
          ctx.strokeStyle = 'rgba(34, 211, 238, 0.5)';
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.fillStyle = '#67e8f9';
          ctx.font = '700 10px system-ui, sans-serif';
          ctx.fillText(`CALCULATOR · ${ov.calculator.tab.toUpperCase()} (${ov.calculator.angleMode})`, cx0 + 14, cy0 + 22);
          ctx.fillStyle = 'rgba(2, 6, 23, 0.85)';
          roundPath(ctx, cx0 + 12, cy0 + 32, 196, 72, 10);
          ctx.fill();
          ctx.fillStyle = '#94a3b8';
          ctx.font = '600 12px ui-monospace, monospace';
          ctx.fillText(String(ov.calculator.expr || '').slice(-22), cx0 + 20, cy0 + 54);
          ctx.fillStyle = '#ffffff';
          ctx.font = '800 22px ui-monospace, monospace';
          ctx.fillText(String(ov.calculator.display || '0').slice(-14), cx0 + 20, cy0 + 88);
          ctx.restore();
        }

        // 5. Teacher active cursor / laser / eraser ring (fast translucent halo, zero expensive shadowBlur)
        if (tp && typeof tp.cursorX === 'number' && typeof tp.cursorY === 'number') {
          const cx = tp.cursorX * w;
          const cy = tp.cursorY * h;
          ctx.save();
          if (tp.activeTool === 'laser') {
            ctx.fillStyle = 'rgba(244, 63, 94, 0.16)';
            ctx.beginPath();
            ctx.arc(cx, cy, 22, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = 'rgba(244, 63, 94, 0.34)';
            ctx.beginPath();
            ctx.arc(cx, cy, 14, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#f43f5e';
            ctx.beginPath();
            ctx.arc(cx, cy, 7, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 2;
            ctx.stroke();
          } else if (tp.activeTool === 'eraser' || tp.activeTool === 'areaEraser') {
            const rad = Math.max(12, Math.min(34, (tp.eraserWidth || 28) / 2));
            ctx.strokeStyle = 'rgba(244, 63, 94, 0.92)';
            ctx.fillStyle = 'rgba(244, 63, 94, 0.16)';
            ctx.lineWidth = 2.5;
            ctx.setLineDash([5, 3]);
            ctx.beginPath();
            ctx.arc(cx, cy, rad, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.setLineDash([]);
          } else {
            ctx.fillStyle = 'rgba(0,0,0,0.28)';
            ctx.beginPath();
            ctx.arc(cx, cy, tp.cursorDown ? 11 : 9, 0, Math.PI * 2);
            ctx.fill();
            if (tp.cursorDown) {
              ctx.strokeStyle = 'rgba(255,255,255,0.65)';
              ctx.lineWidth = 2.5;
              ctx.beginPath();
              ctx.arc(cx, cy, 11, 0, Math.PI * 2);
              ctx.stroke();
            }
            ctx.fillStyle = tp.activeColor || '#3b82f6';
            ctx.beginPath();
            ctx.arc(cx, cy, tp.cursorDown ? 7 : 5.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 2;
            ctx.stroke();
          }
          ctx.restore();
        }

        // 6. CACHED 1:1 TOP SMARTBOARD BAR (redraws only when page/zoom/save state changes)
        if (!tp?.focusZenMode) {
          const pIdx = (comp?.pageIndex ?? tp?.activePageIndex ?? 0) + 1;
          const pTot = Math.max(1, comp?.totalPages ?? tp?.totalPages ?? 1);
          const sState = comp?.saveState || tp?.saveState || 'saved';
          const zPct = Math.round(wbZoom * 100);
          const topKey = `${w}:${pIdx}:${pTot}:${sState}:${zPct}:${tp?.viewMode ? 1 : 0}`;
          if (!recTopBarCacheRef.current || recTopBarCacheRef.current.key !== topKey) {
            const tCan = recTopBarCacheRef.current?.canvas || document.createElement('canvas');
            tCan.width = w;
            tCan.height = 58;
            const tCtx = tCan.getContext('2d');
            if (tCtx) {
              tCtx.clearRect(0, 0, w, 58);
              const barY = 12;
              const barH = 38;
              const leftCapsuleW = 226;
              tCtx.fillStyle = 'rgba(15, 23, 42, 0.94)';
              roundPath(tCtx, 12, barY, leftCapsuleW, barH, 16);
              tCtx.fill();
              tCtx.strokeStyle = 'rgba(255,255,255,0.16)';
              tCtx.lineWidth = 1;
              tCtx.stroke();
              tCtx.fillStyle = '#94a3b8';
              tCtx.font = '700 13px system-ui, sans-serif';
              tCtx.textBaseline = 'middle';
              tCtx.fillText('‹', 24, barY + barH / 2);
              tCtx.fillText('›', 142, barY + barH / 2);
              tCtx.fillStyle = '#38bdf8';
              tCtx.font = '700 12px system-ui, sans-serif';
              tCtx.fillText('≡', 44, barY + barH / 2);
              tCtx.fillStyle = '#ffffff';
              tCtx.fillText(`Page ${pIdx} / ${pTot}`, 60, barY + barH / 2);
              tCtx.fillStyle = '#2563eb';
              roundPath(tCtx, 162, barY + 5, 68, barH - 10, 11);
              tCtx.fill();
              tCtx.fillStyle = '#ffffff';
              tCtx.fillText('+ Add', 178, barY + barH / 2);

              tCtx.fillStyle = 'rgba(15, 23, 42, 0.94)';
              roundPath(tCtx, 246, barY, 84, barH, 16);
              tCtx.fill();
              tCtx.strokeStyle = 'rgba(255,255,255,0.14)';
              tCtx.stroke();
              tCtx.fillStyle = sState === 'saving' ? '#38bdf8' : '#34d399';
              tCtx.beginPath();
              tCtx.arc(262, barY + barH / 2, 4, 0, Math.PI * 2);
              tCtx.fill();
              tCtx.fillStyle = '#f8fafc';
              tCtx.font = '600 11px system-ui, sans-serif';
              tCtx.fillText(sState === 'saving' ? 'Saving' : 'Saved', 274, barY + barH / 2);

              const rightEnd = w - 12;
              const moreW = 38;
              const sendW = 104;
              const viewW = 72;
              const zoomW = 112;
              const rGap = 8;
              const moreX = rightEnd - moreW;
              const sendX = moreX - rGap - sendW;
              const viewX = sendX - rGap - viewW;
              const zoomX = viewX - rGap - zoomW;

              tCtx.fillStyle = 'rgba(15, 23, 42, 0.94)';
              roundPath(tCtx, zoomX, barY, zoomW, barH, 16);
              tCtx.fill();
              tCtx.strokeStyle = 'rgba(255,255,255,0.15)';
              tCtx.stroke();
              tCtx.fillStyle = '#e2e8f0';
              tCtx.font = '700 12px system-ui, sans-serif';
              tCtx.fillText('−', zoomX + 14, barY + barH / 2);
              tCtx.textAlign = 'center';
              tCtx.fillText(`${zPct}%`, zoomX + zoomW / 2, barY + barH / 2);
              tCtx.textAlign = 'left';
              tCtx.fillText('+', zoomX + zoomW - 22, barY + barH / 2);

              tCtx.fillStyle = tp?.viewMode ? '#f59e0b' : 'rgba(15, 23, 42, 0.94)';
              roundPath(tCtx, viewX, barY, viewW, barH, 16);
              tCtx.fill();
              tCtx.strokeStyle = 'rgba(255,255,255,0.15)';
              tCtx.stroke();
              tCtx.fillStyle = tp?.viewMode ? '#0f172a' : '#f8fafc';
              tCtx.textAlign = 'center';
              tCtx.fillText(tp?.viewMode ? 'View On' : 'View', viewX + viewW / 2, barY + barH / 2);

              tCtx.fillStyle = '#2563eb';
              roundPath(tCtx, sendX, barY, sendW, barH, 16);
              tCtx.fill();
              tCtx.fillStyle = '#ffffff';
              tCtx.fillText('Send Notes', sendX + sendW / 2, barY + barH / 2);

              tCtx.fillStyle = 'rgba(15, 23, 42, 0.94)';
              roundPath(tCtx, moreX, barY, moreW, barH, 16);
              tCtx.fill();
              tCtx.strokeStyle = 'rgba(255,255,255,0.15)';
              tCtx.stroke();
              tCtx.fillStyle = '#ffffff';
              tCtx.fillText('•••', moreX + moreW / 2, barY + barH / 2);
              tCtx.textAlign = 'left';
            }
            recTopBarCacheRef.current = { canvas: tCan, key: topKey };
          }
          ctx.drawImage(recTopBarCacheRef.current.canvas, 0, 0);
        }

        // 7. CACHED 1:1 LABELED BOTTOM DOCK
        if (!tp?.focusZenMode && !tp?.viewMode) {
          const rawTool = String(tp?.activeTool || 'pen').toLowerCase();
          const rawPanel = String(tp?.activePanel || '').toLowerCase();
          const dockKey = `${w}:${rawTool}:${rawPanel}:${comp?.hasUndo ? 1 : 0}:${comp?.hasRedo ? 1 : 0}:${ov?.timer ? 1 : 0}:${ov?.calculator ? 1 : 0}:${ov?.ruler ? 1 : 0}`;
          if (!recDockCacheRef.current || recDockCacheRef.current.key !== dockKey) {
            const dCan = recDockCacheRef.current?.canvas || document.createElement('canvas');
            dCan.width = w;
            dCan.height = 68;
            const dCtx = dCan.getContext('2d');
            if (dCtx) {
              dCtx.clearRect(0, 0, w, 68);
              const isSelectOn = rawTool === 'select';
              const isPenOn =
                rawPanel === 'drawing' ||
                ['pen', 'pencil', 'calligraphy', 'marker', 'brush', 'finepen', 'thickpen', 'highlighter', 'laser'].includes(rawTool);
              const isEraserOn = rawPanel === 'eraser' || rawTool === 'eraser' || rawTool === 'areaeraser';
              const isShapesOn =
                rawPanel === 'geometry' ||
                rawPanel === 'shapes' ||
                ['line', 'dashedline', 'arrow', 'doublearrow', 'rect', 'circle', 'triangle', 'ellipse', 'polygon', 'compass'].includes(rawTool) ||
                Boolean(ov?.ruler || ov?.protractor || ov?.setSquare);
              const isMathOn = rawPanel === 'math' || rawPanel === 'equation' || Boolean(ov?.tableOpen);
              const isCalcOn = Boolean(ov?.calculatorOpen || ov?.calculator || rawPanel.includes('calc'));
              const isTimerOn = Boolean(ov?.timer);
              const isTextOn = rawTool === 'text';
              const isPlusOn = rawPanel === 'insert';
              const isLayersOn = rawPanel === 'layers';

              const slots: Array<{ id: string; label: string; glyph: string; bg?: string; color: string; dividerAfter?: boolean }> = [
                { id: 'select', label: 'Select', glyph: '⌖', bg: isSelectOn ? '#2563eb' : undefined, color: isSelectOn ? '#ffffff' : '#e2e8f0' },
                { id: 'pen', label: 'Draw', glyph: '✎', bg: isPenOn ? '#2563eb' : undefined, color: isPenOn ? '#ffffff' : '#e2e8f0' },
                { id: 'eraser', label: 'Eraser', glyph: '⌫', bg: isEraserOn ? '#e11d48' : undefined, color: isEraserOn ? '#ffffff' : '#e2e8f0' },
                { id: 'undo', label: 'Undo', glyph: '↶', color: comp?.hasUndo ? '#e2e8f0' : 'rgba(226,232,240,0.35)' },
                { id: 'redo', label: 'Redo', glyph: '↷', color: comp?.hasRedo ? '#e2e8f0' : 'rgba(226,232,240,0.35)', dividerAfter: true },
                { id: 'shapes', label: 'Shapes', glyph: '△', bg: isShapesOn ? '#2563eb' : undefined, color: isShapesOn ? '#ffffff' : '#e2e8f0' },
                { id: 'math', label: 'Math', glyph: 'Σ', bg: isMathOn ? '#4f46e5' : undefined, color: isMathOn ? '#ffffff' : '#fcd34d' },
                { id: 'calc', label: 'Calc', glyph: '⊞', bg: isCalcOn ? '#0891b2' : undefined, color: isCalcOn ? '#ffffff' : '#67e8f9' },
                { id: 'timer', label: 'Timer', glyph: '⏱', bg: isTimerOn ? '#059669' : undefined, color: isTimerOn ? '#ffffff' : '#6ee7b7' },
                { id: 'text', label: 'Text', glyph: 'T', bg: isTextOn ? '#2563eb' : undefined, color: isTextOn ? '#ffffff' : '#e2e8f0' },
                { id: 'insert', label: 'Insert', glyph: '+', bg: isPlusOn ? '#0d9488' : undefined, color: isPlusOn ? '#ffffff' : '#5eead4', dividerAfter: true },
                { id: 'layers', label: 'Layers', glyph: '▤', bg: isLayersOn ? '#9333ea' : undefined, color: isLayersOn ? '#ffffff' : '#e2e8f0' },
                { id: 'search', label: 'Search', glyph: '⌕', color: '#7dd3fc' },
              ];
              const slotGap = 5;
              const divW = 10;
              const padX = 10;
              const dockH = 44;
              const slotWidths = slots.map((s) => 28 + s.label.length * 6.4);
              const totalSlotsW = slotWidths.reduce((a, b) => a + b, 0);
              const divCount = slots.filter((s) => s.dividerAfter).length;
              const dockW = totalSlotsW + (slots.length - 1) * slotGap + divCount * divW + padX * 2;
              const dockX = Math.max(12, (w - dockW) / 2);
              const dockY = 10;

              dCtx.fillStyle = 'rgba(15, 23, 42, 0.95)';
              roundPath(dCtx, dockX, dockY, dockW, dockH, 16);
              dCtx.fill();
              dCtx.strokeStyle = 'rgba(255,255,255,0.16)';
              dCtx.lineWidth = 1;
              dCtx.stroke();

              let curX = dockX + padX;
              const cy = dockY + dockH / 2;
              dCtx.textBaseline = 'middle';
              slots.forEach((slot, idx) => {
                const sw = slotWidths[idx];
                if (slot.bg) {
                  dCtx.fillStyle = slot.bg;
                  roundPath(dCtx, curX, dockY + 5, sw, dockH - 10, 11);
                  dCtx.fill();
                }
                dCtx.fillStyle = slot.color;
                dCtx.font = '700 12px system-ui, sans-serif';
                dCtx.fillText(slot.glyph, curX + 8, cy);
                dCtx.font = '700 11px system-ui, sans-serif';
                dCtx.fillText(slot.label, curX + 22, cy);
                curX += sw + slotGap;
                if (slot.dividerAfter) {
                  dCtx.fillStyle = 'rgba(255,255,255,0.18)';
                  dCtx.fillRect(curX + 2, dockY + 11, 1, dockH - 22);
                  curX += divW;
                }
              });
            }
            recDockCacheRef.current = { canvas: dCan, key: dockKey };
          }
          ctx.drawImage(recDockCacheRef.current.canvas, 0, h - 68);
        }

        // 8. Corner teacher webcam Picture-in-Picture (uses live DOM video or offscreen video so face always renders!)
        {
          const bw = teacherPipSize === 'lg' ? 248 : teacherPipSize === 'md' ? 196 : 164;
          const bh = Math.round(bw * 0.62);
          const pipX = teacherPipCorner === 'tl' || teacherPipCorner === 'bl' ? 16 : w - bw - 16;
          const pipY = teacherPipCorner === 'tl' || teacherPipCorner === 'tr' ? 62 : h - bh - 76;
          ctx.save();
          roundPath(ctx, pipX, pipY, bw, bh, 14);
          ctx.clip();
          ctx.fillStyle = '#0f172a';
          ctx.fillRect(pipX, pipY, bw, bh);
          if (isCamLiveAndVisible && activeCamVideoEl) {
            drawVideoCover(activeCamVideoEl, pipX, pipY, bw, bh);
          } else {
            const initials = (currentDisplayName || 'T')
              .split(/\s+/)
              .map((part) => part[0] || '')
              .join('')
              .slice(0, 2)
              .toUpperCase();
            ctx.fillStyle = '#1e293b';
            ctx.beginPath();
            ctx.arc(pipX + bw / 2, pipY + bh / 2 - 7, Math.min(20, bh * 0.24), 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#e2e8f0';
            ctx.font = '700 13px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(initials || 'T', pipX + bw / 2, pipY + bh / 2 - 7);
            ctx.fillStyle = '#94a3b8';
            ctx.font = '600 10px system-ui, sans-serif';
            ctx.fillText('Camera Off', pipX + bw / 2, pipY + bh - 15);
            ctx.textAlign = 'left';
          }
          ctx.restore();
          ctx.save();
          ctx.strokeStyle = 'rgba(255,255,255,0.72)';
          ctx.lineWidth = 2.5;
          roundPath(ctx, pipX, pipY, bw, bh, 14);
          ctx.stroke();
          ctx.restore();
        }
      } else if (
        (mode === 'screen' || liveScreenEnabledRef.current) &&
        liveScreenEnabledRef.current &&
        screenVideo.readyState >= 2
      ) {
        ctx.fillStyle = '#060b14';
        ctx.fillRect(0, 0, w, h);
        const ratio = Math.min(w / screenVideo.videoWidth, h / screenVideo.videoHeight);
        const dw = screenVideo.videoWidth * ratio;
        const dh = screenVideo.videoHeight * ratio;
        ctx.drawImage(screenVideo, (w - dw) / 2, (h - dh) / 2, dw, dh);
        if (isCamLiveAndVisible && activeCamVideoEl) {
          const bw = 200;
          const bh = 120;
          ctx.save();
          roundPath(ctx, w - bw - 20, h - bh - 20, bw, bh, 14);
          ctx.clip();
          drawVideoCover(activeCamVideoEl, w - bw - 20, h - bh - 20, bw, bh);
          ctx.restore();
          ctx.save();
          ctx.strokeStyle = 'rgba(255,255,255,0.7)';
          ctx.lineWidth = 3;
          roundPath(ctx, w - bw - 20, h - bh - 20, bw, bh, 14);
          ctx.stroke();
          ctx.restore();
        }
      } else if (mode !== 'audio-only' && isCamLiveAndVisible && activeCamVideoEl) {
        ctx.fillStyle = '#060b14';
        ctx.fillRect(0, 0, w, h);
        drawVideoCover(activeCamVideoEl, 0, 0, w, h);
      } else {
        // Branded EduNova slide when camera is off or in audio-only mode
        const grad = ctx.createLinearGradient(0, 0, w, h);
        grad.addColorStop(0, '#0a192f');
        grad.addColorStop(1, '#1e3a5f');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 42px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(classroomData.title.slice(0, 48), w / 2, h / 2 - 20);
        ctx.fillStyle = '#93c5fd';
        ctx.font = '600 24px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(
          `${classroomData.subjectName || 'Live Class'} • ${currentDisplayName}`,
          w / 2,
          h / 2 + 28
        );
      }
    };

    // Smooth steady 30fps compositor loop: requestAnimationFrame in foreground, setInterval fallback in background tab
    let stopped = false;
    let rafId = 0;
    let lastDrawMs = 0;
    const rafLoop = (ts: number) => {
      if (stopped) return;
      if (!document.hidden && ts - lastDrawMs >= 31) {
        lastDrawMs = ts;
        drawLoop();
      }
      rafId = requestAnimationFrame(rafLoop);
    };
    drawLoop();
    rafId = requestAnimationFrame(rafLoop);
    const bgTimer = setInterval(() => {
      if (!stopped && document.hidden) drawLoop();
    }, 50);

    const outputStream = canvas.captureStream(30);

    // Rock-solid drop-free audio pipeline:
    // Keep ONE persistent AudioContext alive (never close synchronously on frame 0!).
    // If browser leaves AudioContext suspended without a gesture, show an explicit unlock button
    // and only engage a direct cloned mic track fallback if still suspended after 1500ms.
    let audioCtx: AudioContext | null = null;
    let audioDest: MediaStreamAudioDestinationNode | null = null;
    let micGain: GainNode | null = null;
    let micCompressor: DynamicsCompressorNode | null = null;
    let screenGain: GainNode | null = null;
    let keepaliveOsc: OscillatorNode | null = null;
    let keepaliveGain: GainNode | null = null;
    let currentMicSrc: MediaStreamAudioSourceNode | null = null;
    let currentScreenAudioSrc: MediaStreamAudioSourceNode | null = null;
    let connectedMicTrackId: string | null = null;
    let connectedScreenAudioTrackId: string | null = null;
    let clonedFallbackTrack: MediaStreamTrack | null = null;
    let fallbackTrackSourceId: string | null = null;
    let audioWatchTimer: ReturnType<typeof setInterval> | null = null;
    let hasAudioTrack = false;
    let usingDirectFallback = false;
    const startedAtMs = Date.now();

    const pickBestLiveMic = (): { track: MediaStreamTrack | null; unmuted: boolean } => {
      const lkPub = livekitRoomRefForRec.current?.localParticipant?.getTrackPublication(
        Track.Source.Microphone
      );
      const lkTrack = lkPub?.track?.mediaStreamTrack || null;
      const localTracks = liveLocalStreamRef.current?.getAudioTracks() || [];
      const liveUnmutedLocal = localTracks.find(
        (t) => t.readyState === 'live' && !t.muted && t.enabled
      );
      const lkLive = lkTrack && lkTrack.readyState === 'live' ? lkTrack : null;
      const lkUnmuted = Boolean(lkLive && !lkPub?.isMuted && !lkLive.muted);

      if (lkLive && lkUnmuted) return { track: lkLive, unmuted: true };
      if (liveUnmutedLocal) return { track: liveUnmutedLocal, unmuted: true };

      const anyLiveLocal = localTracks.find((t) => t.readyState === 'live') || null;
      const bestTrack = lkLive || anyLiveLocal;
      const isEffectivelyOn = Boolean(
        bestTrack &&
          (liveMicEnabledRef.current || Boolean(lkPub && !lkPub.isMuted)) &&
          bestTrack.enabled
      );
      return { track: bestTrack, unmuted: isEffectivelyOn };
    };

    const resumeAudioCtx = () => {
      if (audioCtx && audioCtx.state === 'suspended') {
        audioCtx
          .resume()
          .then(() => {
            if (audioCtx && audioCtx.state === 'running') {
              setRecordingAudioBlocked(false);
            }
          })
          .catch(() => {});
      } else if (audioCtx && audioCtx.state === 'running') {
        setRecordingAudioBlocked(false);
      }
    };
    audioCtxResumeFnRef.current = resumeAudioCtx;

    const initialMic = pickBestLiveMic();
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (AC) {
      try {
        audioCtx = new AC();
        if (audioCtx.state === 'suspended') {
          setRecordingAudioBlocked(true);
          audioCtx
            .resume()
            .then(() => {
              if (audioCtx && audioCtx.state === 'running') setRecordingAudioBlocked(false);
            })
            .catch(() => {});
        } else {
          setRecordingAudioBlocked(false);
        }

        if (audioCtx) {
          audioDest = audioCtx.createMediaStreamDestination();

          // Silent keepalive oscillator keeps the audio track frame clock running continuously
          // even when mic is toggled off or while switching between Camera <-> Whiteboard!
          keepaliveOsc = audioCtx.createOscillator();
          keepaliveGain = audioCtx.createGain();
          keepaliveOsc.frequency.value = 30;
          keepaliveGain.gain.value = 0.00001;
          keepaliveOsc.connect(keepaliveGain);
          keepaliveGain.connect(audioDest);
          keepaliveOsc.start();

          // Soft broadcast compressor + slight makeup gain so teacher voice is clear & balanced
          micCompressor = audioCtx.createDynamicsCompressor();
          micCompressor.threshold.value = -24;
          micCompressor.knee.value = 18;
          micCompressor.ratio.value = 3.5;
          micCompressor.attack.value = 0.005;
          micCompressor.release.value = 0.15;

          micGain = audioCtx.createGain();
          micGain.gain.value = initialMic.unmuted || liveMicEnabledRef.current ? 1.35 : 0;
          micGain.connect(micCompressor);
          micCompressor.connect(audioDest);

          screenGain = audioCtx.createGain();
          screenGain.gain.value = 0.9;
          screenGain.connect(audioDest);

          audioDest.stream.getAudioTracks().forEach((t) => {
            outputStream.addTrack(t);
            hasAudioTrack = true;
          });
        }
      } catch {
        audioCtx = null;
      }
    }

    const remoteAudioSrcsMap = new Map<string, { src: MediaStreamAudioSourceNode; gain: GainNode }>();

    const syncAudioSources = () => {
      const { track: liveMic, unmuted: micIsOn } = pickBestLiveMic();
      const liveScreenAudio =
        liveScreenStreamRef.current?.getAudioTracks().find((t) => t.readyState === 'live') || null;

      if (!audioCtx || !audioDest || !micGain) {
        if (!hasAudioTrack && liveMic) {
          try {
            clonedFallbackTrack = liveMic.clone();
            clonedFallbackTrack.enabled = Boolean(micIsOn || liveMicEnabledRef.current);
            outputStream.addTrack(clonedFallbackTrack);
            hasAudioTrack = true;
            usingDirectFallback = true;
          } catch {}
        }
        if (clonedFallbackTrack) {
          clonedFallbackTrack.enabled = Boolean(micIsOn || liveMicEnabledRef.current);
        }
        return;
      }

      resumeAudioCtx();

      if (audioCtx.state === 'suspended') {
        setRecordingAudioBlocked(true);
        // Only engage direct cloned mic fallback if AudioContext stays suspended > 1.5s
        if (!usingDirectFallback && liveMic && Date.now() - startedAtMs > 1500) {
          try {
            clonedFallbackTrack = liveMic.clone();
            clonedFallbackTrack.enabled = Boolean(micIsOn || liveMicEnabledRef.current);
            outputStream.addTrack(clonedFallbackTrack);
            fallbackTrackSourceId = liveMic.id;
            usingDirectFallback = true;
            hasAudioTrack = true;
          } catch {}
        } else if (usingDirectFallback && liveMic && liveMic.id !== fallbackTrackSourceId) {
          try {
            if (clonedFallbackTrack) {
              outputStream.removeTrack(clonedFallbackTrack);
              clonedFallbackTrack.stop();
            }
            clonedFallbackTrack = liveMic.clone();
            clonedFallbackTrack.enabled = Boolean(micIsOn || liveMicEnabledRef.current);
            outputStream.addTrack(clonedFallbackTrack);
            fallbackTrackSourceId = liveMic.id;
          } catch {}
        }
      } else {
        setRecordingAudioBlocked(false);
        if (usingDirectFallback && clonedFallbackTrack) {
          try {
            outputStream.removeTrack(clonedFallbackTrack);
            clonedFallbackTrack.stop();
          } catch {}
          clonedFallbackTrack = null;
          fallbackTrackSourceId = null;
          usingDirectFallback = false;
        }
      }

      if (!liveMic && currentMicSrc) {
        try {
          currentMicSrc.disconnect();
        } catch {}
        currentMicSrc = null;
        connectedMicTrackId = null;
      } else if (liveMic && (liveMic.id !== connectedMicTrackId || !currentMicSrc)) {
        try {
          currentMicSrc?.disconnect();
        } catch {}
        try {
          currentMicSrc = audioCtx.createMediaStreamSource(new MediaStream([liveMic]));
          currentMicSrc.connect(micGain);
          connectedMicTrackId = liveMic.id;
          hasAudioTrack = true;
        } catch {
          currentMicSrc = null;
        }
      }

      const targetGain = liveMic && (micIsOn || liveMicEnabledRef.current) ? 1.35 : 0;
      if (Math.abs(micGain.gain.value - targetGain) > 0.01) {
        micGain.gain.setTargetAtTime(targetGain, audioCtx.currentTime, 0.015);
      }

      if (liveScreenAudio && screenGain && (liveScreenAudio.id !== connectedScreenAudioTrackId || !currentScreenAudioSrc)) {
        try {
          currentScreenAudioSrc?.disconnect();
        } catch {}
        try {
          currentScreenAudioSrc = audioCtx.createMediaStreamSource(new MediaStream([liveScreenAudio]));
          currentScreenAudioSrc.connect(screenGain);
          connectedScreenAudioTrackId = liveScreenAudio.id;
        } catch {
          currentScreenAudioSrc = null;
        }
      }

      // Mix all live remote participant audio tracks (students / co-hosts via LiveKit & WebRTC)
      const activeRemoteAudioTracks = new Map<string, MediaStreamTrack>();
      liveRemotePeersRef.current.forEach((peer) => {
        peer?.stream?.getAudioTracks?.().forEach((tr: MediaStreamTrack) => {
          if (tr.readyState === 'live') activeRemoteAudioTracks.set(tr.id, tr);
        });
      });
      livekitRoomRefForRec.current?.remoteParticipants?.forEach((rp) => {
        rp.audioTrackPublications.forEach((pub) => {
          const mst = pub.track?.mediaStreamTrack;
          if (mst && mst.readyState === 'live' && !pub.isMuted) {
            activeRemoteAudioTracks.set(mst.id, mst);
          }
        });
      });
      activeRemoteAudioTracks.forEach((tr, trackId) => {
        if (!remoteAudioSrcsMap.has(trackId) && audioCtx && audioDest) {
          try {
            const src = audioCtx.createMediaStreamSource(new MediaStream([tr]));
            const gain = audioCtx.createGain();
            gain.gain.value = 0.95;
            src.connect(gain);
            gain.connect(audioDest);
            remoteAudioSrcsMap.set(trackId, { src, gain });
          } catch {}
        }
      });
      remoteAudioSrcsMap.forEach((node, trackId) => {
        if (!activeRemoteAudioTracks.has(trackId)) {
          try {
            node.src.disconnect();
            node.gain.disconnect();
          } catch {}
          remoteAudioSrcsMap.delete(trackId);
        }
      });
    };

    syncAudioSources();

    window.addEventListener('pointerdown', resumeAudioCtx, { passive: true });
    window.addEventListener('touchstart', resumeAudioCtx, { passive: true });
    window.addEventListener('touchend', resumeAudioCtx, { passive: true });
    window.addEventListener('click', resumeAudioCtx, { passive: true });
    window.addEventListener('keydown', resumeAudioCtx, { passive: true });
    audioWatchTimer = setInterval(syncAudioSources, 300);

    const cleanup = () => {
      stopped = true;
      cancelAnimationFrame(rafId);
      clearInterval(bgTimer);
      if (audioWatchTimer) clearInterval(audioWatchTimer);
      window.removeEventListener('pointerdown', resumeAudioCtx);
      window.removeEventListener('touchstart', resumeAudioCtx);
      window.removeEventListener('touchend', resumeAudioCtx);
      window.removeEventListener('click', resumeAudioCtx);
      window.removeEventListener('keydown', resumeAudioCtx);
      audioCtxResumeFnRef.current = null;
      setRecordingAudioBlocked(false);
      if (clonedFallbackTrack) {
        try {
          clonedFallbackTrack.stop();
        } catch {}
        clonedFallbackTrack = null;
      }
      try {
        camVideo.srcObject = null;
        screenVideo.srcObject = null;
      } catch {
        // ignore
      }
      try {
        keepaliveOsc?.stop();
        keepaliveOsc?.disconnect();
        keepaliveGain?.disconnect();
        currentMicSrc?.disconnect();
        currentScreenAudioSrc?.disconnect();
        remoteAudioSrcsMap.forEach((node) => {
          node.src.disconnect();
          node.gain.disconnect();
        });
        remoteAudioSrcsMap.clear();
        micGain?.disconnect();
        micCompressor?.disconnect();
        screenGain?.disconnect();
      } catch {}
      if (audioCtx) {
        audioCtx.close().catch(() => {});
        audioCtx = null;
      }
    };

    return { stream: outputStream, cleanup, hasAudioTrack };
  };

  // Recording (Teacher only — captures FULL class: Whiteboard + Camera + Mic audio!)
  const handleToggleRecording = async () => {
    if (!isTeacher) return;
    if (recordingStatus === 'PROCESSING') return;

    if (recordingStatus === 'RECORDING') {
      userStoppedRecordingRef.current = true;
      autoRecordStartedRef.current = true;
      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current);
        recordingTimerRef.current = null;
      }
      const durationSec = Math.max(1, recordingSecondsRef.current || recordingSeconds);
      const activeRecorder = recorderRef.current;
      const activeCleanup = compositorCleanupRef.current;
      recorderRef.current = null;
      compositorCleanupRef.current = null;

      setRecordingStatus('PROCESSING');
      showToast('Saving class recording...', 'info', 4000);

      const processingPromise = auth.currentUser
        ? setDoc(
            doc(db, 'liveClasses', liveClass.id),
            {
              recordingStatus: 'PROCESSING',
              updatedAt: new Date().toISOString(),
            },
            { merge: true }
          ).catch(() => {})
        : Promise.resolve();

      const blob = await activeRecorder?.stop();
      activeCleanup?.();
      await processingPromise;

      let token =
        sessionToken ||
        (() => {
          try {
            return localStorage.getItem('edunova_session_token') || '';
          } catch {
            return '';
          }
        })();
      if (!token && auth.currentUser) {
        token = await auth.currentUser.getIdToken().catch(() => '');
      }

      if (!blob || blob.size === 0) {
        setRecordingStatus('FAILED');
        if (auth.currentUser) {
          await setDoc(
            doc(db, 'liveClasses', liveClass.id),
            {
              recordingStatus: 'FAILED',
              updatedAt: new Date().toISOString(),
            },
            { merge: true }
          ).catch(() => {});
        }
        showToast('Recording was empty. Please tap Record to try again.', 'error');
        return;
      }

      try {
        let finalVideoUrl = '';
        // Prefer Firebase Storage when signed in via Firebase Auth; seamlessly fall back to persistent binary server storage
        if (auth.currentUser && storage) {
          try {
            const sRef = storageRef(storage, `recordings/${liveClass.id}/${Date.now()}.webm`);
            const uploadTask = uploadBytesResumable(sRef, blob, {
              contentType: blob.type || 'video/webm',
            });
            await new Promise<void>((resolve, reject) => {
              uploadTask.on('state_changed', undefined, reject, () => resolve());
            });
            finalVideoUrl = await getDownloadURL(uploadTask.snapshot.ref);
          } catch (fbStorageErr) {
            console.warn('Firebase Storage upload fell back to server storage:', fbStorageErr);
          }
        }

        if (!finalVideoUrl) {
          const res = await fetch('/api/upload/media-binary?folder=live_recordings', {
            method: 'POST',
            credentials: 'same-origin',
            headers: {
              'Content-Type': blob.type || 'video/webm',
              'x-edunova-role': role || 'teacher',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: blob,
          });
          if (!res.ok) {
            const errJson = await res.json().catch(() => ({}));
            throw new Error(errJson?.error || `Upload failed (${res.status})`);
          }
          const data = await res.json();
          if (!data?.url) throw new Error('Server did not return a recording URL.');
          finalVideoUrl = String(data.url);
        }

        const recRes = await fetch(`/api/classes/${encodeURIComponent(liveClass.id)}/recording`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'x-edunova-role': role || 'teacher',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            recordingStatus: 'READY',
            recordingUrl: finalVideoUrl,
            videoUrl: finalVideoUrl,
            recordingDurationSeconds: durationSec,
            recordedDuration: durationSec,
            title: liveClass.title,
            classLevel: liveClass.classLevel,
            subjectId: liveClass.subjectId,
            subjectName: liveClass.subjectName,
            teacherId: liveClass.teacherId,
            teacherName: liveClass.teacherName,
            chapterTitle: liveClass.chapterTitle,
            subjectFolderId: liveClass.subjectFolderId,
            chapterFolderId: liveClass.chapterFolderId,
            scheduledDate: liveClass.scheduledDate,
            scheduledStartAt: liveClass.scheduledStartAt,
            actualStartedAt: liveClass.actualStartedAt,
          }),
        });
        if (!recRes.ok) {
          const recErr = await recRes.json().catch(() => ({}));
          throw new Error(recErr?.error || `Could not save recording metadata (${recRes.status})`);
        }

        if (auth.currentUser) {
          await setDoc(
            doc(db, 'liveClasses', liveClass.id),
            {
              status: 'AVAILABLE',
              recordingStatus: 'READY',
              recordingUrl: finalVideoUrl,
              videoUrl: finalVideoUrl,
              recordingDurationSeconds: durationSec,
              recordedDuration: durationSec,
              updatedAt: new Date().toISOString(),
            },
            { merge: true }
          ).catch(() => {});
        }

        setRecordingStatus('READY');
        showToast(
          `Recording saved (${Math.round((blob.size / (1024 * 1024)) * 10) / 10} MB)!`,
          'success',
          4500
        );
      } catch (err: any) {
        console.error('Recording binary upload failed:', err);
        setRecordingStatus('FAILED');
        if (auth.currentUser) {
          await setDoc(
            doc(db, 'liveClasses', liveClass.id),
            {
              recordingStatus: 'FAILED',
              updatedAt: new Date().toISOString(),
            },
            { merge: true }
          ).catch(() => {});
        }
        showToast('Recording upload failed. Check your connection.', 'error', 5000);
      }
      return;
    }

    // Start FULL-CLASS composited recording
    userStoppedRecordingRef.current = false;
    autoRecordStartedRef.current = true;
    const { stream, cleanup, hasAudioTrack } = startRecordingCompositor();
    const recorder = new ClassroomRecorder();
    const ok = recorder.start(stream);
    if (!ok) {
      cleanup();
      showToast('Recording is not supported in this browser.', 'error');
      return;
    }
    compositorCleanupRef.current = cleanup;
    recorderRef.current = recorder;
    recordingSecondsRef.current = 0;
    setRecordingSeconds(0);
    setRecordingStatus('RECORDING');
    if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
    recordingTimerRef.current = setInterval(() => {
      recordingSecondsRef.current += 1;
      if (chromeVisibleRef.current) {
        setRecordingSeconds(recordingSecondsRef.current);
      }
    }, 1000);
    if (auth.currentUser) {
      setDoc(
        doc(db, 'liveClasses', liveClass.id),
        {
          recordingStatus: 'RECORDING',
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      ).catch(() => {});
    }
    showToast(
      hasAudioTrack
        ? 'Recording started (Camera + Board + Mic Audio).'
        : 'Recording started — turn on your mic to capture voice.',
      hasAudioTrack ? 'success' : 'warn',
      3800
    );
  };

  // Auto-start class recording once the teacher's mic is live (max 10s wait for silent/board-only classes)
  useEffect(() => {
    if (!isOpen || !isTeacher) {
      autoRecordStartedRef.current = false;
      userStoppedRecordingRef.current = false;
      return;
    }
    if (autoRecordStartedRef.current || userStoppedRecordingRef.current) return;
    if (recordingStatus === 'RECORDING' || recordingStatus === 'PROCESSING') return;

    let cancelled = false;
    const startedWaitingAt = Date.now();
    const startAuto = () => {
      if (cancelled || autoRecordStartedRef.current || userStoppedRecordingRef.current) return;
      if (typeof MediaRecorder === 'undefined') return;
      autoRecordStartedRef.current = true;
      const { stream, cleanup, hasAudioTrack } = startRecordingCompositor();
      const recorder = new ClassroomRecorder();
      const ok = recorder.start(stream);
      if (!ok) {
        cleanup();
        return;
      }
      compositorCleanupRef.current = cleanup;
      recorderRef.current = recorder;
      recordingSecondsRef.current = 0;
      setRecordingSeconds(0);
      setRecordingStatus('RECORDING');
      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = setInterval(() => {
        recordingSecondsRef.current += 1;
        if (chromeVisibleRef.current) {
          setRecordingSeconds(recordingSecondsRef.current);
        }
      }, 1000);
      if (auth.currentUser) {
        setDoc(
          doc(db, 'liveClasses', liveClass.id),
          {
            recordingStatus: 'RECORDING',
            updatedAt: new Date().toISOString(),
          },
          { merge: true }
        ).catch(() => {});
      }
      showToast(
        hasAudioTrack
          ? 'Auto-recording started with Mic audio.'
          : 'Auto-recording started. Tap Mic to include your voice.',
        hasAudioTrack ? 'info' : 'warn',
        3200
      );
    };

    const waitTimer = setInterval(() => {
      if (cancelled || autoRecordStartedRef.current || userStoppedRecordingRef.current) {
        clearInterval(waitTimer);
        return;
      }
      const lkMicReady = Boolean(
        livekitRoomRefForRec.current?.localParticipant
          ?.getTrackPublication(Track.Source.Microphone)
          ?.track?.mediaStreamTrack?.readyState === 'live'
      );
      const micReady = Boolean(
        lkMicReady ||
          liveLocalStreamRef.current?.getAudioTracks().some((t) => t.readyState === 'live')
      );
      const waitedMs = Date.now() - startedWaitingAt;
      if (micReady || waitedMs >= 10_000) {
        clearInterval(waitTimer);
        startAuto();
      }
    }, 450);

    return () => {
      cancelled = true;
      clearInterval(waitTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, isTeacher, liveClass.id]);

  // Switch teaching mode without disconnecting students (Teacher ONLY — Camera or Digital Board)
  const handleSwitchTeachingMode = async (mode: TeachingMode) => {
    if (!isTeacher) return;
    audioCtxResumeFnRef.current?.();
    const safeMode: TeachingMode = mode === 'screen' ? 'camera' : mode;
    setTeachingMode(safeMode);
    setClassroomData((prev) => ({ ...prev, teachingMode: safeMode }));

    // 1. Instant LiveKit DataChannel broadcast (zero latency!)
    void media.sendSignal('class_state_changed', { teachingMode: safeMode }).catch(() => {});

    // 2. Authoritative server API fallback (for access-code sessions & late joiners!)
    const token =
      sessionToken ||
      (() => {
        try {
          return localStorage.getItem('edunova_session_token') || '';
        } catch {
          return '';
        }
      })();
    void fetch(`/api/live/classes/${encodeURIComponent(liveClass.id)}/state`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ teachingMode: safeMode }),
    }).catch(() => {});

    // 3. Firestore persistence (when signed in with Firebase Auth)
    if (auth.currentUser) {
      setDoc(
        doc(db, 'liveClasses', liveClass.id),
        {
          teachingMode: safeMode,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      ).catch(() => {});
    }

    if (safeMode === 'audio-only' && media.cameraEnabled) {
      await media.toggleCamera();
    }
  };

  // Export real classroom attendance as CSV (Teacher only)
  const handleExportAttendanceCsv = () => {
    const rows = [
      ['Student Name', 'Role', 'Status', 'Joined At', 'Connected Seconds', 'Rejoins'],
      ...participants.map((p) => [
        `"${(p.displayName || '').replace(/"/g, '""')}"`,
        p.role,
        p.attendanceStatus || 'present',
        p.joinedAt || '',
        String(p.totalConnectedSeconds || 0),
        String(p.rejoinCount || 0),
      ]),
    ];
    const csv = rows.map((r) => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `attendance-${liveClass.id}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // Memoized whiteboard callbacks so React.memo(LiveWhiteboard) never re-renders on chat/poll/timer updates
  const handleBoardTextChange = useCallback((s: string) => {
    boardSummaryRef.current = s;
  }, []);

  const handleCanvasReady = useCallback(
    (
      canvas: HTMLCanvasElement | null,
      bg: WhiteboardBackground,
      customBgColor?: string,
      composite?: WhiteboardCompositeSource
    ) => {
      whiteboardCanvasRef.current = canvas;
      whiteboardBgRef.current = bg;
      whiteboardCustomBgRef.current = customBgColor;
      whiteboardCompositeRef.current = composite || null;
    },
    []
  );

  const handleBroadcastWbPresence = useCallback(
    (p: TeacherPresencePayload, unreliable?: boolean) => {
      void media.sendSignal('wb_presence', p, undefined, { unreliable, livekitOnly: true });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [media.sendSignal]
  );

  const handleBroadcastWbSync = useCallback(
    (payload: WhiteboardSyncPayload, opts?: { unreliable?: boolean }) => {
      void media.sendSignal('wb_sync', payload, undefined, {
        unreliable: Boolean(opts?.unreliable),
        livekitOnly: true,
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [media.sendSignal]
  );

  const handleTeacherPresenceChange = useCallback(
    (p: TeacherPresencePayload | null) => {
      teacherToolPresenceRef.current = p;
      if (!isTeacher && p) {
        if (p.teacherPipSize) {
          setTeacherPipSize((prev) => (prev === p.teacherPipSize ? prev : p.teacherPipSize!));
        }
        if (p.teacherPipCorner) {
          setTeacherPipCorner((prev) => (prev === p.teacherPipCorner ? prev : p.teacherPipCorner!));
        }
      }
    },
    [isTeacher]
  );



  // Send written whiteboard page snapshot to ALL students (resources + materials + chat + notification)
  const handleSendBoardNotes = useCallback(async (payload: {
    imageUrl: string;
    pageTitle: string;
    textSummary: string;
    pageCount: number;
  }) => {
    if (!isTeacher) return;
    lastSavedBoardUrlRef.current = payload.imageUrl;
    const nowIso = new Date().toISOString();
    const noteTitle = `${classroomData.title} — ${payload.pageTitle} Notes`;

    let token = sessionToken || '';
    if (!token) {
      try {
        token = localStorage.getItem('edunova_session_token') || '';
      } catch {}
    }

    await fetch('/api/library/materials', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        id: `mat-wb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: noteTitle,
        subject: classroomData.subjectName || 'General',
        chapter: classroomData.chapterTitle || 'Live Class Notes',
        topic: classroomData.title,
        ...(classroomData.subjectFolderId ? { subjectFolderId: classroomData.subjectFolderId } : {}),
        ...(classroomData.chapterFolderId ? { chapterFolderId: classroomData.chapterFolderId } : {}),
        category: 'note',
        classLevels: classroomData.classLevel ? [classroomData.classLevel] : ['All Classes'],
        type: 'notes',
        content: payload.textSummary
          ? payload.textSummary.slice(0, 400)
          : `Written whiteboard notes from ${classroomData.title} (${payload.pageCount} pages).`,
        fileUrl: payload.imageUrl,
        relatedClassId: liveClass.id,
        createdAt: nowIso,
      }),
    }).catch(() => {});

    if (auth.currentUser) {
      await addDoc(collection(db, 'liveClasses', liveClass.id, 'resources'), {
        name: noteTitle,
        fileUrl: payload.imageUrl,
        fileType: 'image/png',
        uploadedById: currentUid,
        uploadedByName: currentDisplayName,
        createdAt: nowIso,
      }).catch(() => {});

      await addDoc(collection(db, 'materials'), {
        title: noteTitle,
        subject: classroomData.subjectName || 'General',
        chapter: classroomData.chapterTitle || 'Live Class Notes',
        type: 'notes',
        fileUrl: payload.imageUrl,
        summary: payload.textSummary
          ? payload.textSummary.slice(0, 400)
          : `Written whiteboard notes from ${classroomData.title} (${payload.pageCount} pages).`,
        uploadedBy: currentDisplayName,
        classLevel: classroomData.classLevel || 'Class 12',
        createdAt: nowIso,
      }).catch(() => {});

      await addDoc(collection(db, 'liveClasses', liveClass.id, 'messages'), {
        classId: liveClass.id,
        senderId: currentUid,
        senderName: currentDisplayName,
        senderRole: 'teacher',
        message: `Written Board Notes Shared: ${payload.pageTitle} — Open Resources tab to view & download.`,
        messageType: 'announcement',
        isPinned: true,
        isDeleted: false,
        createdAt: nowIso,
      }).catch(() => {});

      await addDoc(collection(db, 'notifications'), {
        userId: 'all_students',
        type: 'new_material',
        title: `Board Notes: ${classroomData.title}`,
        message: `${currentDisplayName} sent written whiteboard notes (${payload.pageTitle}).`,
        relatedId: liveClass.id,
        read: false,
        createdAt: nowIso,
      }).catch(() => {});
    }

    showToast('Written board notes sent to all students!', 'success', 3500);
  }, [
    isTeacher,
    sessionToken,
    classroomData.title,
    classroomData.subjectName,
    classroomData.chapterTitle,
    classroomData.subjectFolderId,
    classroomData.chapterFolderId,
    classroomData.classLevel,
    liveClass.id,
    currentUid,
    currentDisplayName,
    showToast,
  ]);

  // Leave class (never ends class for everyone)
  const handleLeaveClass = () => {
    fetch(`/api/classes/${encodeURIComponent(liveClass.id)}/leave`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: currentUid,
        sessionSeconds: Math.max(0, Math.round((Date.now() - joinedAtRef.current) / 1000)),
      }),
    }).catch(() => {});
    media.cleanupAll();
    void exitLiveFullscreenAndLandscape();
    onClose();
  };

  // End class for everyone IMMEDIATELY (teacher only) — upload recording in background
  const handleConfirmEndClass = async () => {
    if (!isTeacher) return;
    setIsEndConfirmOpen(false);

    let token =
      sessionToken ||
      (() => {
        try {
          return localStorage.getItem('edunova_session_token') || '';
        } catch {
          return '';
        }
      })();
    if (!token && auth.currentUser) {
      token = await auth.currentUser.getIdToken().catch(() => '');
    }
    const classId = liveClass.id;
    const roomId = relayRoomId;
    const durSec = recordingSecondsRef.current || recordingSeconds || elapsedSeconds;
    const wasRecording = recordingStatus === 'RECORDING';
    const activeRecorder = recorderRef.current;
    const activeCleanup = compositorCleanupRef.current;

    // Stop recording timer and grab buffered video blob fast (capped at ~1.2s in ClassroomRecorder)
    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    recorderRef.current = null;
    compositorCleanupRef.current = null;

    let recordedBlob: Blob | null | undefined;
    if (wasRecording && activeRecorder) {
      recordedBlob = await activeRecorder.stop().catch(() => null);
      activeCleanup?.();
      setRecordingStatus('PROCESSING');
    }

    // Immediately notify all connected students & persist local ended tombstone so it never flips back to LIVE
    const endedAtIso = new Date().toISOString();
    try {
      const rawEnded = localStorage.getItem('edunova_ended_class_ids_v1');
      const set = new Set<string>(rawEnded ? JSON.parse(rawEnded) : []);
      set.add(classId);
      localStorage.setItem('edunova_ended_class_ids_v1', JSON.stringify(Array.from(set).slice(-300)));
    } catch {}
    void media
      .sendSignal('class_state_changed', {
        status: 'ENDED',
        actualEndedAt: endedAtIso,
        updatedAt: endedAtIso,
      })
      .catch(() => {});
    window.setTimeout(() => {
      void media
        .sendSignal('class_state_changed', {
          status: 'ENDED',
          actualEndedAt: endedAtIso,
          updatedAt: endedAtIso,
        })
        .catch(() => {});
    }, 180);

    const firestoreEndPromise = auth.currentUser
      ? setDoc(
          doc(db, 'liveClasses', classId),
          {
            status: 'ENDED',
            actualEndedAt: endedAtIso,
            updatedAt: endedAtIso,
            ...(wasRecording ? { recordingStatus: 'PROCESSING' } : {}),
          },
          { merge: true }
        ).catch(() => {})
      : Promise.resolve();

    fetch(`/api/live/relay/clear?roomId=${encodeURIComponent(roomId)}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-edunova-role': role || 'teacher',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ roomId, role: role || 'teacher' }),
    }).catch(() => {});

    const sendEndRequest = () =>
      fetch(`/api/classes/${encodeURIComponent(classId)}/end`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'x-edunova-role': role || 'teacher',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          role: role || 'teacher',
          userId: currentUid,
          userName: currentDisplayName,
          title: classroomData.title || liveClass.title,
          classLevel: classroomData.classLevel || liveClass.classLevel,
          subjectId: classroomData.subjectId || liveClass.subjectId,
          subjectName: classroomData.subjectName || liveClass.subjectName,
          teacherId: classroomData.teacherId || liveClass.teacherId,
          teacherName: classroomData.teacherName || liveClass.teacherName,
          chapterTitle: classroomData.chapterTitle || liveClass.chapterTitle,
          subjectFolderId: classroomData.subjectFolderId || liveClass.subjectFolderId,
          chapterFolderId: classroomData.chapterFolderId || liveClass.chapterFolderId,
          scheduledDate: classroomData.scheduledDate || liveClass.scheduledDate,
          scheduledStartAt: classroomData.scheduledStartAt || liveClass.scheduledStartAt,
          actualStartedAt: classroomData.actualStartedAt || liveClass.actualStartedAt,
        }),
      });

    const endPromise = sendEndRequest()
      .then((res) => (res.ok ? res : sendEndRequest()))
      .catch(() => sendEndRequest().catch(() => {}));

    // Run recording upload in the background after modal closes (authoritative server first, Firestore sync best-effort)
    void (async () => {
      if (wasRecording) {
        if (recordedBlob && recordedBlob.size > 0) {
          try {
            const upRes = await fetch('/api/upload/media-binary?folder=live_recordings', {
              method: 'POST',
              credentials: 'same-origin',
              headers: {
                'Content-Type': recordedBlob.type || 'video/webm',
                'x-edunova-role': role || 'teacher',
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
              },
              body: recordedBlob,
            });
            if (!upRes.ok) {
              const upErr = await upRes.json().catch(() => ({}));
              throw new Error(upErr?.error || `Upload failed (${upRes.status})`);
            }
            const upData = await upRes.json();
            if (!upData?.url) throw new Error('Missing recording URL');

            // Wait for /end so serverLiveClasses status transition doesn't race with READY/AVAILABLE update
            await endPromise;

            const recRes = await fetch(`/api/classes/${encodeURIComponent(classId)}/recording`, {
              method: 'POST',
              credentials: 'same-origin',
              headers: {
                'Content-Type': 'application/json',
                'x-edunova-role': role || 'teacher',
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
              },
              body: JSON.stringify({
                recordingStatus: 'READY',
                recordingUrl: upData.url,
                recordingDurationSeconds: durSec,
                title: classroomData.title || liveClass.title,
                classLevel: classroomData.classLevel || liveClass.classLevel,
                subjectId: classroomData.subjectId || liveClass.subjectId,
                subjectName: classroomData.subjectName || liveClass.subjectName,
                teacherId: classroomData.teacherId || liveClass.teacherId,
                teacherName: classroomData.teacherName || liveClass.teacherName,
                chapterTitle: classroomData.chapterTitle || liveClass.chapterTitle,
                subjectFolderId: classroomData.subjectFolderId || liveClass.subjectFolderId,
                chapterFolderId: classroomData.chapterFolderId || liveClass.chapterFolderId,
                scheduledDate: classroomData.scheduledDate || liveClass.scheduledDate,
                scheduledStartAt: classroomData.scheduledStartAt || liveClass.scheduledStartAt,
                actualStartedAt: classroomData.actualStartedAt || liveClass.actualStartedAt,
              }),
            });
            if (!recRes.ok) {
              const recErr = await recRes.json().catch(() => ({}));
              throw new Error(recErr?.error || `Metadata save failed (${recRes.status})`);
            }

            if (auth.currentUser) {
              await setDoc(
                doc(db, 'liveClasses', classId),
                {
                  status: 'AVAILABLE',
                  recordingStatus: 'READY',
                  recordingUrl: upData.url,
                  videoUrl: upData.url,
                  recordingDurationSeconds: durSec,
                  recordedDuration: durSec,
                  updatedAt: new Date().toISOString(),
                },
                { merge: true }
              ).catch(() => {});
            }
          } catch (err) {
            console.error('Background recording upload failed:', err);
            fetch(`/api/classes/${encodeURIComponent(classId)}/recording`, {
              method: 'POST',
              credentials: 'same-origin',
              headers: {
                'Content-Type': 'application/json',
                'x-edunova-role': role || 'teacher',
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
              },
              body: JSON.stringify({ recordingStatus: 'FAILED' }),
            }).catch(() => {});
            if (auth.currentUser) {
              await setDoc(
                doc(db, 'liveClasses', classId),
                {
                  recordingStatus: 'FAILED',
                  updatedAt: new Date().toISOString(),
                },
                { merge: true }
              ).catch(() => {});
            }
          }
        } else {
          fetch(`/api/classes/${encodeURIComponent(classId)}/recording`, {
            method: 'POST',
            credentials: 'same-origin',
            headers: {
              'Content-Type': 'application/json',
              'x-edunova-role': role || 'teacher',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify({ recordingStatus: 'FAILED' }),
          }).catch(() => {});
          if (auth.currentUser) {
            await setDoc(
              doc(db, 'liveClasses', classId),
              {
                recordingStatus: 'FAILED',
                updatedAt: new Date().toISOString(),
              },
              { merge: true }
            ).catch(() => {});
          }
        }
      }
    })();

    await Promise.race([
      Promise.allSettled([endPromise, firestoreEndPromise]),
      new Promise((resolve) => setTimeout(resolve, 4500)),
    ]);

    media.cleanupAll();
    onClassEnded?.();
    onClose();
  };

  if (!isOpen) return null;

  // Exit notice screen (removed or class ended)
  if (exitNotice) {
    return (
      <div className="fixed inset-0 z-[90] h-[100dvh] w-full bg-[#060b14] text-white flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-3xl bg-[#0e1627] border border-white/10 p-7 text-center shadow-2xl">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-500/15 border border-amber-400/30 text-amber-300 flex items-center justify-center mb-4">
            <AlertTriangle className="w-7 h-7" />
          </div>
          <h2 className="text-xl font-bold text-white">{exitNotice.title}</h2>
          <p className="mt-2 text-sm text-slate-300 leading-relaxed">{exitNotice.body}</p>
          <button
            type="button"
            onClick={() => {
              media.cleanupAll();
              onClose();
            }}
            className="mt-6 w-full h-12 rounded-2xl bg-blue-600 hover:bg-blue-500 text-white font-semibold text-sm transition-colors"
          >
            Back to Live Classes
          </button>
        </div>
      </div>
    );
  }

  // Connection badge styling
  const connState = media.connectionState;
  const connBadgeClass =
    connState === 'EXCELLENT'
      ? 'text-emerald-300 bg-emerald-500/15 border-emerald-400/30'
      : connState === 'GOOD'
      ? 'text-sky-300 bg-sky-500/15 border-sky-400/30'
      : connState === 'MODERATE'
      ? 'text-yellow-300 bg-yellow-500/15 border-yellow-400/30'
      : connState === 'POOR' || connState === 'RECONNECTING'
      ? 'text-amber-300 bg-amber-500/15 border-amber-400/30'
      : 'text-rose-300 bg-rose-500/15 border-rose-400/30';

  // Main stage video / whiteboard source (simple one-way teacher broadcast only)
  const renderMainStage = () => {
    const syncedMode = ((classroomData as any).teachingMode as TeachingMode) || teachingMode;
    // Students always follow the teacher's synced mode; only teacher can preview their own mode directly
    const rawEffectiveMode: TeachingMode = isTeacher ? teachingMode : syncedMode;
    const effectiveMode: TeachingMode = rawEffectiveMode === 'screen' ? 'camera' : rawEffectiveMode;

    if (effectiveMode === 'whiteboard') {
      return (
        <div className="relative w-full h-full">
          <LiveWhiteboard
            classId={liveClass.id}
            subject={classroomData.subjectName}
            isTeacher={isTeacher}
            chromeVisible={chromeVisible}
            forceRotated={false}
            classResources={boardClassResources}
            externalActivePanel={isCreatingPoll || editingPoll ? 'poll' : null}
            onSendBoardNotes={isTeacher ? handleSendBoardNotes : undefined}
            onBoardTextChange={handleBoardTextChange}
            onCanvasReady={handleCanvasReady}
            onBoardStateSnapshot={isTeacher ? handleBoardStateSnapshot : undefined}
            teacherPipSize={teacherPipSize}
            teacherPipCorner={teacherPipCorner}
            sessionToken={sessionToken}
            actorRole={role}
            onTeacherPresenceChange={handleTeacherPresenceChange}
            onBroadcastPresence={isTeacher ? handleBroadcastWbPresence : undefined}
            incomingPresence={!isTeacher ? incomingWbPresence : null}
            onBroadcastBoardSync={isTeacher ? handleBroadcastWbSync : undefined}
            incomingBoardSync={!isTeacher ? incomingBoardSync : null}
          />
          {/* Floating resizable & corner-movable teacher camera bubble over whiteboard (never overlaps top/bottom toolbars) */}
          {((isTeacher && media.cameraEnabled && media.localStream) ||
            (!isTeacher && remoteTeacherPeer?.stream && remoteTeacherPeer.hasVideo)) ? (() => {
              const sizeClass =
                teacherPipSize === 'lg'
                  ? 'w-44 h-28 sm:w-64 sm:h-40'
                  : teacherPipSize === 'md'
                  ? 'w-32 h-22 sm:w-48 sm:h-32'
                  : 'w-24 h-16 sm:w-36 sm:h-24';
              const topSafe = chromeVisible ? 'top-[104px]' : 'top-[58px]';
              const bottomSafe = chromeVisible
                ? !isTeacher && classroomData.dvrEnabled !== false
                  ? 'bottom-[138px]'
                  : 'bottom-[120px]'
                : 'bottom-[62px]';
              const cornerClass =
                teacherPipCorner === 'tr'
                  ? `${topSafe} right-2.5`
                  : teacherPipCorner === 'tl'
                  ? `${topSafe} left-2.5`
                  : teacherPipCorner === 'bl'
                  ? `${bottomSafe} left-2.5`
                  : `${bottomSafe} right-2.5`;
              const nextSize = () =>
                setTeacherPipSize((s) => (s === 'sm' ? 'md' : s === 'md' ? 'lg' : 'sm'));
              const nextCorner = () =>
                setTeacherPipCorner((c) => (c === 'br' ? 'tr' : c === 'tr' ? 'tl' : c === 'tl' ? 'bl' : 'br'));
              return (
                <div
                  data-no-autohide
                  className={`group absolute ${cornerClass} ${sizeClass} rounded-xl sm:rounded-2xl overflow-hidden border-2 border-white/55 bg-[#0d1424] shadow-2xl z-10 transition-all duration-200`}
                >
                  {isTeacher && media.localStream ? (
                    <MediaVideo
                      stream={media.localStream}
                      muted
                      mirrored={media.mirrorLocalVideo}
                      className="w-full h-full"
                    />
                  ) : remoteTeacherPeer?.stream ? (
                    <MediaVideo
                      stream={remoteTeacherPeer.stream}
                      muted
                      className="w-full h-full"
                    />
                  ) : null}
                  {isTeacher && (
                    <div className="absolute top-1 right-1 flex items-center gap-1 opacity-80 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          nextCorner();
                        }}
                        title="Move camera corner"
                        aria-label="Move camera bubble corner"
                        className="w-5 h-5 rounded-md bg-black/75 hover:bg-blue-600 text-white flex items-center justify-center cursor-pointer"
                      >
                        <RotateCw className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          nextSize();
                        }}
                        title={`Resize camera (${teacherPipSize.toUpperCase()})`}
                        aria-label="Resize camera bubble"
                        className="w-5 h-5 rounded-md bg-black/75 hover:bg-blue-600 text-white flex items-center justify-center cursor-pointer"
                      >
                        {teacherPipSize === 'lg' ? (
                          <Minimize2 className="w-3 h-3" />
                        ) : (
                          <Maximize2 className="w-3 h-3" />
                        )}
                      </button>
                    </div>
                  )}
                </div>
              );
            })() : null}
        </div>
      );
    }

    if (effectiveMode === 'audio-only') {
      return (
        <AvatarStage
          name={isTeacher ? currentDisplayName : classroomData.teacherName || 'Instructor'}
          photoURL={isTeacher ? userProfile?.photoURL : classroomData.teacherAvatar}
          roleLabel="Audio-Only Mode"
          subtitle="Low-data teaching mode active. Video is paused to prioritize crystal-clear audio."
          speaking={isTeacher ? media.localAudioLevel > 18 : media.activeSpeakerId === remoteTeacherPeer?.userId}
        />
      );
    }

    if (hasAnyScreenShare && viewingSharedScreen) {
      if (media.screenShareEnabled && media.screenStream) {
        return (
          <div className="relative w-full h-full bg-black">
            <MediaVideo
              stream={media.screenStream}
              muted
              objectFit="contain"
              className="w-full h-full"
            />
            <div className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-blue-600/90 text-white text-[11px] font-semibold flex items-center gap-1.5 shadow-lg">
              <Monitor className="w-3.5 h-3.5" />
              You are sharing your screen
            </div>
          </div>
        );
      }
      if (remoteScreenPeer?.stream) {
        return (
          <div className="relative w-full h-full bg-black">
            <MediaVideo
              stream={remoteScreenPeer.stream}
              muted={
                media.transportMode === 'livekit' ||
                Boolean(remoteTeacherPeer?.stream && remoteScreenPeer.userId === remoteTeacherPeer.userId)
              }
              audioOutputDevice={media.audioOutputDevice}
              objectFit="contain"
              className="w-full h-full"
            />
            <div className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-blue-600/90 text-white text-[11px] font-semibold flex items-center gap-1.5 shadow-lg">
              <Monitor className="w-3.5 h-3.5" />
              {remoteScreenPeer.userName} is presenting
            </div>
          </div>
        );
      }
    }

    // Student main stage: show direct WebRTC teacher stream when present (fit full content when drawer opens)
    if (!isTeacher && !relayForced && remoteTeacherPeer?.stream && remoteTeacherPeer.hasVideo) {
      return (
        <div className="relative w-full h-full bg-black flex items-center justify-center">
          <MediaVideo
            stream={remoteTeacherPeer.stream}
            muted
            objectFit={activeDrawer ? 'contain' : 'cover'}
            className="w-full h-full"
          />
        </div>
      );
    }

    // Student automatic NAT-safe Relay fallback when P2P stream is blocked/unavailable
    if (!isTeacher && relayActive && relayFrameUrl) {
      return (
        <div className="relative w-full h-full bg-black flex items-center justify-center">
          <img
            src={relayFrameUrl}
            alt="Instructor live relay stream"
            className={`w-full h-full ${
              relayFrameMode === 'screen' || activeDrawer ? 'object-contain' : 'object-cover'
            }`}
          />
          <div className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-amber-500/90 text-slate-950 text-[10px] font-bold flex items-center gap-1.5 shadow-lg">
            <Wifi className="w-3 h-3" />
            {relayFrameMode === 'screen' ? 'Relay Screen' : 'Relay Mode'}
          </div>
        </div>
      );
    }

    if (!isTeacher && remoteTeacherPeer) {
      return (
        <AvatarStage
          name={remoteTeacherPeer.userName || classroomData.teacherName}
          roleLabel="Instructor"
          subtitle="Instructor's camera is currently off"
          speaking={media.activeSpeakerId === remoteTeacherPeer.userId}
        />
      );
    }

    // Teacher main stage (or student alone waiting for instructor)
    if (isTeacher) {
      if (media.cameraEnabled && media.localStream) {
        return (
          <div className="relative w-full h-full bg-black flex items-center justify-center">
            <MediaVideo
              stream={media.localStream}
              muted
              mirrored={media.mirrorLocalVideo}
              objectFit={activeDrawer ? 'contain' : 'cover'}
              className="w-full h-full"
            />
          </div>
        );
      }
      return (
        <AvatarStage
          name={currentDisplayName}
          photoURL={userProfile?.photoURL}
          roleLabel="Instructor"
          subtitle={
            media.isInitializing
              ? 'Connecting camera and microphone...'
              : 'Your camera is turned off. Tap Camera below to start video.'
          }
          speaking={media.localAudioLevel > 18}
        />
      );
    }

    // Student waiting for teacher to join stream
    return (
      <AvatarStage
        name={classroomData.teacherName || 'Instructor'}
        photoURL={classroomData.teacherAvatar}
        roleLabel="Instructor"
        subtitle="Waiting for the instructor's live video stream..."
      />
    );
  };

  // Side / Bottom Drawer Content
  const renderDrawerBody = () => {
    if (activeDrawer === 'chat') {
      const normalizedQuery = chatSearchQuery.trim().toLowerCase();
      const filteredMessages = normalizedQuery
        ? mergedMessages.filter(
            (m) =>
              m.message.toLowerCase().includes(normalizedQuery) ||
              m.senderName.toLowerCase().includes(normalizedQuery)
          )
        : mergedMessages;
      const visibleSlice = filteredMessages.slice(
        Math.max(0, filteredMessages.length - visibleChatLimit)
      );
      const hasOlder = filteredMessages.length > visibleChatLimit;
      const isMeChatMuted = Boolean((classroomData.chatMutedUserIds || []).includes(currentUid));

      return (
        <div className="flex flex-col h-full min-h-0 overflow-hidden">
          {isTeacher ? (
            <div className="px-3 py-1.5 border-b border-white/[0.08] flex flex-wrap items-center gap-1.5 text-[10px] shrink-0 bg-white/[0.02]">
              <button
                type="button"
                onClick={handleToggleChatEnabled}
                className={`px-2 py-0.5 rounded-full font-bold border transition-colors ${
                  classroomData.chatDisabled
                    ? 'bg-rose-500/20 border-rose-400/40 text-rose-200'
                    : 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                }`}
              >
                {classroomData.chatDisabled ? 'Chat Paused' : 'Chat On'}
              </button>
              <button
                type="button"
                onClick={handleCycleSlowMode}
                className="px-2 py-0.5 rounded-full font-semibold border border-white/15 bg-white/[0.06] text-slate-200"
                title="Set slow mode cooldown for students"
              >
                Slow: {classroomData.slowModeSeconds ? `${classroomData.slowModeSeconds}s` : 'Off'}
              </button>
              <button
                type="button"
                onClick={handleToggleReactionsEnabled}
                className={`px-2 py-0.5 rounded-full font-semibold border ${
                  classroomData.reactionsEnabled === false
                    ? 'bg-rose-500/15 border-rose-400/35 text-rose-200'
                    : 'bg-white/[0.06] border-white/15 text-slate-200'
                }`}
              >
                Reacts {classroomData.reactionsEnabled === false ? 'Off' : 'On'}
              </button>
              <button
                type="button"
                onClick={handleClearReactions}
                className="ml-auto px-2 py-0.5 rounded-full font-semibold bg-white/[0.06] border border-white/15 text-slate-300 hover:text-white"
              >
                Clear
              </button>
            </div>
          ) : null}

          {/* Chat Search Bar */}
          <div className="px-3 py-1.5 border-b border-white/[0.06] shrink-0">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                dir="ltr"
                value={chatSearchQuery}
                onChange={(e) => setChatSearchQuery(e.target.value)}
                placeholder="Search chat messages..."
                className="w-full h-7 pl-8 pr-7 rounded-lg bg-white/[0.05] border border-white/10 text-[11px] text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-400"
              />
              {chatSearchQuery ? (
                <button
                  type="button"
                  onClick={() => setChatSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                >
                  <X className="w-3 h-3" />
                </button>
              ) : null}
            </div>
          </div>

          {pinnedMessages.length > 0 ? (
            <div className="px-3 py-1.5 bg-amber-500/12 border-b border-amber-400/25 flex items-start gap-2 shrink-0">
              <Pin className="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-bold text-amber-200">Pinned</p>
                <p className="text-xs text-amber-100/90 truncate" dir="ltr">
                  {pinnedMessages[pinnedMessages.length - 1].message}
                </p>
              </div>
            </div>
          ) : null}

          <FastChatMessageList
            messages={visibleSlice}
            totalCount={filteredMessages.length}
            visibleLimit={visibleChatLimit}
            currentUid={currentUid}
            isTeacher={isTeacher}
            normalizedQuery={normalizedQuery}
            scrollRef={chatScrollRef}
            showScrollBottom={showScrollBottom}
            onScrollStateChange={handleChatScrollStateChange}
            onLoadOlder={handleLoadOlderChat}
            onJumpToBottom={handleJumpChatBottom}
            onReply={handleReplyToMsg}
            onToggleMute={handleToggleChatMuteUser}
            onTogglePin={handleTogglePinMessage}
            onDelete={handleDeleteMessage}
            onRetry={handleRetryChatMessage}
          />

          {/* Quick Reaction strip right inside Chat */}
          <div className="px-2.5 pt-1.5 pb-1 border-t border-white/[0.08] flex items-center gap-1.5 overflow-x-auto scrollbar-none shrink-0">
            {classroomData.reactionsEnabled === false ? (
              <div className="flex items-center gap-1.5">
                <span className="text-[10.5px] font-semibold text-amber-200/95 px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-400/30 whitespace-nowrap">
                  Reactions paused
                </span>
                {isTeacher ? (
                  <button
                    type="button"
                    onClick={handleToggleReactionsEnabled}
                    className="text-[10px] font-bold text-emerald-200 px-2 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/35 hover:bg-emerald-500/30 cursor-pointer whitespace-nowrap"
                  >
                    Turn On
                  </button>
                ) : null}
              </div>
            ) : (
              REACTION_OPTIONS.map((r) => (
                <button
                  key={r.label}
                  type="button"
                  onClick={() => handleSendReaction(r.emoji, r.label)}
                  title={r.label}
                  aria-label={`React ${r.label}`}
                  className="shrink-0 h-8 w-8 rounded-full bg-white/[0.07] hover:bg-white/[0.18] border border-white/[0.08] flex items-center justify-center text-base transition-transform active:scale-90 cursor-pointer"
                >
                  {r.emoji}
                </button>
              ))
            )}
          </div>

          <FastChatComposer
            inputRef={chatInputRef}
            isTeacher={isTeacher}
            isMeChatMuted={isMeChatMuted}
            chatDisabled={Boolean(classroomData.chatDisabled)}
            replyingTo={replyingTo}
            chatError={chatError}
            onCancelReply={handleCancelReply}
            onClearError={handleClearChatError}
            onToggleChatEnabled={handleToggleChatEnabled}
            onSend={handleSendFastChat}
          />
        </div>
      );
    }

    if (activeDrawer === 'participants') {
      if (!isTeacher) return null;
      return (
        <div className="flex flex-col h-full">
          {isTeacher ? (
            <div className="px-4 py-2.5 border-b border-white/[0.08] flex items-center justify-between gap-2">
              <span className="text-xs text-slate-300 font-semibold">
                {onlineParticipants.length} active
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleExportAttendanceCsv}
                  className="h-9 px-2.5 rounded-xl bg-white/[0.08] border border-white/15 text-slate-100 text-xs font-semibold flex items-center gap-1 hover:bg-white/[0.15]"
                  title="Export attendance CSV"
                >
                  <Download className="w-3.5 h-3.5" /> CSV
                </button>
              </div>
            </div>
          ) : null}

          <div className="px-3 py-2 border-b border-white/[0.07] shrink-0">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={participantSearch}
                onChange={(e) => setParticipantSearch(e.target.value)}
                placeholder="Search participants..."
                className="w-full h-8 pl-8 pr-2.5 rounded-xl bg-white/[0.06] border border-white/10 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-400"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-2 pb-safe">
            {onlineParticipants
              .filter((p) =>
                !participantSearch.trim()
                  ? true
                  : (p.displayName || '').toLowerCase().includes(participantSearch.toLowerCase())
              )
              .map((p, idx) => {
              const isSelf = p.userId === currentUid;
              const isRoleTeacher = p.role === 'teacher';
              const liveMuted = isSelf ? !media.microphoneEnabled : Boolean(p.isMuted);
              const liveVideo = isSelf ? media.cameraEnabled : Boolean(p.hasVideo);
              return (
                <div
                  key={p.userId || p.id || `part-${idx}`}
                  className="px-3 py-2.5 rounded-2xl bg-white/[0.05] border border-white/[0.08] space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex items-center gap-2.5">
                      <div className="relative w-9 h-9 rounded-full bg-gradient-to-br from-blue-600 to-indigo-700 flex items-center justify-center text-xs font-bold text-white shrink-0 overflow-hidden">
                        {p.photoURL ? (
                          <img src={p.photoURL} alt={p.displayName} className="w-full h-full object-cover" />
                        ) : (
                          (p.displayName || 'U').charAt(0).toUpperCase()
                        )}
                        <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-[#0a1120]" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white truncate">
                          {p.displayName}
                          {isSelf ? ' (You)' : ''}
                        </p>
                        <p className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                          <span className="capitalize">{p.role}</span>
                          {!isRoleTeacher ? <span>• Listening</span> : null}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {isRoleTeacher ? (
                        <>
                          {liveMuted ? (
                            <MicOff className="w-4 h-4 text-rose-400" />
                          ) : (
                            <Mic className="w-4 h-4 text-emerald-400" />
                          )}
                          {liveVideo ? (
                            <Video className="w-4 h-4 text-blue-300" />
                          ) : (
                            <VideoOff className="w-4 h-4 text-slate-500" />
                          )}
                        </>
                      ) : null}
                    </div>
                  </div>
                  {isTeacher && !isSelf && p.role !== 'teacher' ? (
                    <div className="flex items-center justify-end gap-1.5 pt-1 border-t border-white/[0.06]">
                      <button
                        type="button"
                        onClick={() => handleRemoveParticipant(p)}
                        aria-label={`Remove ${p.displayName}`}
                        title="Remove from class"
                        className="h-7 px-2.5 rounded-xl bg-white/[0.06] border border-white/10 hover:bg-rose-500/30 text-slate-300 hover:text-rose-200 flex items-center gap-1 text-[10.5px] font-semibold cursor-pointer"
                      >
                        <UserX className="w-3.5 h-3.5" />
                        <span>Remove</span>
                      </button>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      );
    }

    if (activeDrawer === 'qa') {
      return (
        <LiveDoubtManager
          questions={questions}
          isTeacher={isTeacher}
          currentUid={currentUid}
          subjectName={classroomData.subjectName}
          classLevel={classroomData.classLevel}
          chapterTitle={classroomData.chapterTitle}
          questionsEnabled={classroomData.questionsEnabled !== false}
          hideStudentName={Boolean(classroomData.hideStudentNameInQuestion)}
          presentedQuestionId={classroomData.presentedQuestion?.id || null}
          onToggleQuestionsEnabled={handleToggleQuestionsEnabled}
          onToggleHideStudentName={handleToggleHideStudentName}
          onSubmitQuestion={handleSubmitSmartQuestion}
          onUpvoteQuestion={handleUpvoteQuestion}
          onUpdateQuestionStatus={handleUpdateQuestionStatus}
          onPresentQuestion={handlePresentQuestion}
          onMergeDuplicate={handleMergeDuplicate}
        />
      );
    }

    if (activeDrawer === 'polls') {
      const activePollsList = polls.filter((p) => p.status === 'active');
      const historyPollsList = polls.filter((p) => p.status === 'ended');
      const displayedPolls = pollFilter === 'active' ? activePollsList : historyPollsList;
      const ltrStyle: React.CSSProperties = {
        direction: 'ltr',
        unicodeBidi: 'plaintext',
        textAlign: 'left',
      };

      return (
        <div
          dir="ltr"
          className="flex flex-col h-full min-h-0 overflow-y-auto px-3.5 py-3 space-y-3 pb-safe"
        >
          {isTeacher ? (
            isCreatingPoll || editingPoll ? (
              <LivePollComposer
                initialPoll={editingPoll}
                onLaunch={handleLaunchPollFromComposer}
                onCancel={() => {
                  setIsCreatingPoll(false);
                  setEditingPoll(null);
                }}
              />
            ) : (
              <div className="space-y-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setEditingPoll(null);
                    setIsCreatingPoll(true);
                  }}
                  className="w-full h-10 rounded-xl bg-blue-600/25 hover:bg-blue-600/35 border border-blue-400/40 text-blue-100 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" /> Create Live Poll
                </button>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      void handleLaunchPollFromComposer({
                        question: 'Choose the correct option',
                        pollType: 'single',
                        options: ['A', 'B', 'C', 'D'],
                        correctIdx: null,
                        correctIdxs: [],
                        durationSec: 30,
                      })
                    }
                    className="h-8 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-400/30 text-emerald-100 text-[10.5px] font-bold cursor-pointer transition-colors"
                  >
                    A–D • 30s
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void handleLaunchPollFromComposer({
                        question: 'Choose the correct option',
                        pollType: 'single',
                        options: ['A', 'B', 'C', 'D'],
                        correctIdx: null,
                        correctIdxs: [],
                        durationSec: 60,
                      })
                    }
                    className="h-8 rounded-lg bg-sky-600/20 hover:bg-sky-600/30 border border-sky-400/30 text-sky-100 text-[10.5px] font-bold cursor-pointer transition-colors"
                  >
                    A–D • 60s
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void handleLaunchPollFromComposer({
                        question: 'True or False?',
                        pollType: 'single',
                        options: ['True', 'False'],
                        correctIdx: null,
                        correctIdxs: [],
                        durationSec: 30,
                      })
                    }
                    className="h-8 rounded-lg bg-violet-600/20 hover:bg-violet-600/30 border border-violet-400/30 text-violet-100 text-[10.5px] font-bold cursor-pointer transition-colors"
                  >
                    T / F • 30s
                  </button>
                </div>
              </div>
            )
          ) : null}

          {/* Active vs History Toggle */}
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-black/30 border border-white/10 shrink-0">
            <button
              type="button"
              onClick={() => setPollFilter('active')}
              className={`h-7 rounded-lg text-[11px] font-bold transition cursor-pointer tabular-nums ${
                pollFilter === 'active'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Active ({activePollsList.length})
            </button>
            <button
              type="button"
              onClick={() => setPollFilter('history')}
              className={`h-7 rounded-lg text-[11px] font-bold transition cursor-pointer tabular-nums ${
                pollFilter === 'history'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              History ({historyPollsList.length})
            </button>
          </div>

          {/* Teacher-only Top 10 Leaderboard (prevents leaking other students' names to students) */}
          {isTeacher && (() => {
            const chronologicalPolls = [...polls]
              .filter((p) => Object.keys(p.responses || {}).length > 0)
              .sort(
                (a, b) =>
                  new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime()
              );
            if (chronologicalPolls.length === 0) return null;

            const activeScopeValid =
              leaderboardScope === 'overall' ||
              chronologicalPolls.some((p) => p.id === leaderboardScope);
            const effectiveScope = activeScopeValid ? leaderboardScope : 'overall';
            const scopedPolls =
              effectiveScope === 'overall'
                ? chronologicalPolls
                : chronologicalPolls.filter((p) => p.id === effectiveScope);

            const scores = new Map<
              string,
              {
                uid: string;
                name: string;
                correct: number;
                gradedAttempts: number;
                totalAttempts: number;
                totalTimeMs: number;
                timedCount: number;
              }
            >();

            for (const p of scopedPolls) {
              const resp = p.responses || {};
              const meta = p.responseMeta || {};
              const cIds =
                p.correctOptionIds && p.correctOptionIds.length > 0
                  ? p.correctOptionIds
                  : p.correctOptionId
                  ? [p.correctOptionId]
                  : [];
              const hasAnswerKey = cIds.length > 0;
              for (const [uid, rawVal] of Object.entries(resp)) {
                if (!rawVal) continue;
                const part = onlineParticipants.find((pt) => pt.userId === uid) ||
                  participants.find((pt) => pt.userId === uid);
                const m = meta[uid];
                const prev = scores.get(uid) || {
                  uid,
                  name:
                    m?.name ||
                    part?.displayName ||
                    (uid === currentUid ? currentDisplayName : `Student ${uid.slice(0, 5)}`),
                  correct: 0,
                  gradedAttempts: 0,
                  totalAttempts: 0,
                  totalTimeMs: 0,
                  timedCount: 0,
                };
                if (m?.name && prev.name.startsWith('Student ')) prev.name = m.name;
                prev.totalAttempts += 1;
                if (hasAnswerKey) {
                  prev.gradedAttempts += 1;
                  const picked =
                    p.pollType === 'multiple'
                      ? String(rawVal).split(',').filter(Boolean)
                      : [String(rawVal)];
                  const isHit =
                    picked.length === cIds.length && cIds.every((id) => picked.includes(id));
                  if (isHit) prev.correct += 1;
                }
                if (m && Number.isFinite(m.timeMs) && m.timeMs > 0) {
                  prev.totalTimeMs += m.timeMs;
                  prev.timedCount += 1;
                }
                scores.set(uid, prev);
              }
            }

            const leaders = Array.from(scores.values())
              .map((entry) => ({
                ...entry,
                accuracyPct:
                  entry.gradedAttempts > 0
                    ? Math.round((entry.correct / entry.gradedAttempts) * 100)
                    : null,
                avgMs:
                  entry.timedCount > 0
                    ? entry.totalTimeMs / entry.timedCount
                    : Number.POSITIVE_INFINITY,
              }))
              .sort((a, b) => {
                // Sort by correct answers, then cumulative accuracy %, then attempts, then fastest average speed
                if (b.correct !== a.correct) return b.correct - a.correct;
                const aAcc = a.accuracyPct ?? -1;
                const bAcc = b.accuracyPct ?? -1;
                if (bAcc !== aAcc) return bAcc - aAcc;
                if (b.totalAttempts !== a.totalAttempts) return b.totalAttempts - a.totalAttempts;
                return a.avgMs - b.avgMs;
              })
              .slice(0, 10);

            if (leaders.length === 0) return null;

            return (
              <div className="rounded-2xl bg-gradient-to-b from-amber-500/14 to-slate-900/80 border border-amber-400/35 p-3 space-y-2.5 shrink-0 shadow-lg">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-amber-200 flex items-center gap-1.5">
                    <Star className="w-4 h-4 fill-amber-300 text-amber-300" />
                    Top 10 Leaderboard
                  </span>
                  <span className="text-[10px] font-bold text-amber-100/85 px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/25 tabular-nums">
                    {effectiveScope === 'overall'
                      ? `Overall • ${chronologicalPolls.length} Poll${chronologicalPolls.length > 1 ? 's' : ''}`
                      : `Poll ${chronologicalPolls.findIndex((p) => p.id === effectiveScope) + 1}`}
                  </span>
                </div>

                {/* Cumulative vs Per-Poll selector */}
                <div className="flex items-center gap-1 overflow-x-auto scrollbar-none pb-0.5">
                  <button
                    type="button"
                    onClick={() => setLeaderboardScope('overall')}
                    className={`shrink-0 h-6 px-2.5 rounded-full text-[10px] font-bold border transition cursor-pointer ${
                      effectiveScope === 'overall'
                        ? 'bg-amber-400 text-slate-950 border-amber-300'
                        : 'bg-white/[0.06] text-slate-300 border-white/10 hover:bg-white/[0.12]'
                    }`}
                  >
                    Overall Avg
                  </button>
                  {chronologicalPolls.map((p, idx) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setLeaderboardScope(p.id)}
                      className={`shrink-0 h-6 px-2.5 rounded-full text-[10px] font-bold border transition cursor-pointer whitespace-nowrap ${
                        effectiveScope === p.id
                          ? 'bg-blue-600 text-white border-blue-400'
                          : 'bg-white/[0.06] text-slate-300 border-white/10 hover:bg-white/[0.12]'
                      }`}
                    >
                      Poll {idx + 1}
                      {p.status === 'active' ? ' • Live' : ''}
                    </button>
                  ))}
                </div>

                <div className="space-y-1.5">
                  {leaders.map((entry, idx) => {
                    const rankClass =
                      idx === 0
                        ? 'bg-amber-400 text-slate-950'
                        : idx === 1
                        ? 'bg-slate-200 text-slate-900'
                        : idx === 2
                        ? 'bg-orange-400 text-slate-950'
                        : 'bg-white/10 text-slate-200';
                    const avgLabel = Number.isFinite(entry.avgMs)
                      ? `${(entry.avgMs / 1000).toFixed(1)}s`
                      : null;
                    return (
                      <div
                        key={entry.uid}
                        className={`rounded-xl px-2.5 py-2 border transition ${
                          entry.uid === currentUid
                            ? 'bg-blue-600/25 border-blue-400/50 text-white'
                            : 'bg-black/30 border-white/[0.07] text-slate-100'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`w-6 h-6 rounded-full text-[10.5px] font-black flex items-center justify-center shrink-0 tabular-nums ${rankClass}`}
                            >
                              {idx + 1}
                            </span>
                            <div className="min-w-0">
                              <p className="text-xs font-bold truncate leading-tight">
                                {entry.name}
                                {entry.uid === currentUid ? ' (You)' : ''}
                              </p>
                              <p className="text-[10px] text-slate-300/85 tabular-nums flex items-center gap-1.5 mt-0.5">
                                {entry.gradedAttempts > 0 ? (
                                  <span className="text-emerald-300 font-semibold">
                                    {entry.correct}/{entry.gradedAttempts} correct
                                  </span>
                                ) : (
                                  <span className="text-sky-300 font-semibold">
                                    {entry.totalAttempts} answered
                                  </span>
                                )}
                                {avgLabel ? (
                                  <span className="text-slate-400">• {avgLabel} avg</span>
                                ) : null}
                              </p>
                            </div>
                          </div>
                          <div className="text-right shrink-0 tabular-nums">
                            {entry.accuracyPct !== null ? (
                              <span className="text-xs font-black text-amber-300 block leading-none">
                                {entry.accuracyPct}%
                              </span>
                            ) : (
                              <span className="text-[10px] font-bold text-sky-300 block leading-none">
                                Voted
                              </span>
                            )}
                            <span className="text-[9px] text-slate-400 uppercase tracking-wide">
                              {effectiveScope === 'overall' ? 'Avg' : 'Score'}
                            </span>
                          </div>
                        </div>
                        {entry.accuracyPct !== null ? (
                          <div className="mt-1.5 h-1 w-full rounded-full bg-white/10 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-amber-300 transition-all duration-300"
                              style={{ width: `${entry.accuracyPct}%` }}
                            />
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}

          {displayedPolls.length === 0 ? (
            <div className="flex flex-col items-center justify-center text-center text-slate-400 py-10">
              <BarChart2 className="w-8 h-8 mb-2 opacity-40" />
              <p className="text-sm font-medium">
                {pollFilter === 'active' ? 'No active polls right now' : 'No ended polls yet'}
              </p>
              {!isTeacher && pollFilter === 'active' ? (
                <p className="text-xs text-slate-500 mt-1">
                  Polls will pop up automatically when your teacher starts one.
                </p>
              ) : null}
            </div>
          ) : (
            displayedPolls.map((poll) => {
              const responses = poll.responses || {};
              const myVoteRaw = responses[currentUid] || '';
              const myVotes = poll.pollType === 'multiple'
                ? myVoteRaw.split(',').filter(Boolean)
                : myVoteRaw
                ? [myVoteRaw]
                : [];
              const totalVotes = Object.keys(responses).filter((uid) => Boolean(responses[uid])).length;
              const correctIds =
                poll.correctOptionIds && poll.correctOptionIds.length > 0
                  ? poll.correctOptionIds
                  : poll.correctOptionId
                  ? [poll.correctOptionId]
                  : [];
              const isRevealed = poll.status === 'ended' && correctIds.length > 0;
              const isEndingThis = endingPollId === poll.id;
              const expiryMs = poll.expiresAt ? Date.parse(poll.expiresAt) : NaN;
              const remainingSec = Number.isFinite(expiryMs)
                ? Math.max(0, Math.ceil((expiryMs - nowTick) / 1000))
                : null;
              const isExpired = poll.status === 'active' && remainingSec === 0;
              return (
                <div
                  key={poll.id}
                  dir="ltr"
                  className="p-3.5 rounded-2xl bg-white/[0.05] border border-white/[0.08] space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-1">
                      <p dir="ltr" style={ltrStyle} className="text-sm font-semibold text-white break-words">
                        {poll.question}
                      </p>
                      {poll.pollType === 'multiple' ? (
                        <span className="inline-block text-[9px] uppercase tracking-wider font-bold text-sky-300 bg-sky-500/15 border border-sky-400/30 px-1.5 py-0.5 rounded">
                          Multiple Choice
                        </span>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {poll.status === 'active' && remainingSec !== null ? (
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                            remainingSec <= 5
                              ? 'bg-rose-500/25 text-rose-200 border border-rose-400/40'
                              : 'bg-blue-500/20 text-blue-200 border border-blue-400/30'
                          }`}
                        >
                          <Clock className="w-2.5 h-2.5" />
                          {remainingSec > 0 ? `${remainingSec}s` : 'Closed'}
                        </span>
                      ) : null}
                      <span
                        className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full shrink-0 ${
                          poll.status === 'active' && !isExpired
                            ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/30'
                            : 'bg-white/10 text-slate-300'
                        }`}
                      >
                        {poll.status === 'active'
                          ? isExpired
                            ? 'Time Up'
                            : 'Live'
                          : isRevealed
                          ? 'Revealed'
                          : 'Ended'}
                      </span>
                    </div>
                  </div>
                  {(isTeacher || poll.status === 'ended' || Boolean(poll.showResultsToStudents)) ? (() => {
                    const audienceCount = Math.max(
                      totalVotes,
                      onlineParticipants.filter((pt) => pt.role === 'student').length
                    );
                    const participationPct =
                      audienceCount > 0 ? Math.min(100, Math.round((totalVotes / audienceCount) * 100)) : 0;
                    return (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[10px] font-semibold text-slate-300 tabular-nums">
                          <span>{totalVotes} {totalVotes === 1 ? 'response' : 'responses'}</span>
                          {audienceCount > 0 ? (
                            <span className="text-sky-300">{participationPct}% participation</span>
                          ) : null}
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-sky-400 to-emerald-400 transition-all duration-300"
                            style={{ width: `${participationPct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })() : null}
                  <div className="space-y-1.5">
                    {poll.options.map((opt, optIdx) => {
                      const count = Object.values(responses).filter((v) =>
                        poll.pollType === 'multiple'
                          ? String(v || '').split(',').includes(opt.id)
                          : v === opt.id
                      ).length;
                      const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
                      const selected = myVotes.includes(opt.id);
                      const isCorrectOpt = correctIds.includes(opt.id);
                      const showCorrectGreen = isRevealed && isCorrectOpt;
                      const showWrongRed = !isTeacher && isRevealed && selected && !isCorrectOpt;
                      const showResultsBar = isTeacher || poll.status === 'ended' || Boolean(poll.showResultsToStudents);
                      const hasVotedSingle = !isTeacher && poll.pollType !== 'multiple' && myVotes.length > 0;

                      return (
                        <button
                          key={`${poll.id}-${opt.id || 'opt'}-${optIdx}`}
                          type="button"
                          dir="ltr"
                          disabled={poll.status === 'ended' || isExpired || isTeacher || hasVotedSingle}
                          onClick={() => handleVotePoll(poll, opt.id)}
                          className={`relative w-full overflow-hidden text-left px-3 py-2.5 rounded-xl border text-xs font-semibold transition-all ${
                            showCorrectGreen
                              ? 'bg-gradient-to-r from-emerald-500 to-green-600 border-emerald-300 text-white shadow-lg shadow-emerald-950/50'
                              : showWrongRed
                              ? 'bg-gradient-to-r from-rose-500 to-red-600 border-rose-300 text-white shadow-lg shadow-rose-950/50'
                              : selected
                              ? 'border-blue-400/70 bg-blue-600/25 text-white'
                              : 'border-white/10 bg-white/[0.04] text-slate-200 hover:bg-white/[0.08]'
                          }`}
                        >
                          {showResultsBar && !showCorrectGreen && !showWrongRed ? (
                            <div
                              className="absolute inset-y-0 left-0 bg-blue-500/25 transition-all duration-300"
                              style={{ width: `${pct}%` }}
                            />
                          ) : null}
                          <div className="relative flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 min-w-0">
                              {showCorrectGreen ? (
                                <CheckCircle2 className="w-4 h-4 shrink-0 text-white" />
                              ) : showWrongRed ? (
                                <XCircle className="w-4 h-4 shrink-0 text-white" />
                              ) : null}
                              <span dir="ltr" style={ltrStyle} className="truncate">
                                {opt.text}
                              </span>
                            </span>
                            {showResultsBar ? (
                              <span className="tabular-nums text-[11px] opacity-90 shrink-0">
                                {pct}% ({count})
                              </span>
                            ) : selected ? (
                              <span className="text-[10px] font-bold text-blue-200 shrink-0">Selected</span>
                            ) : null}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Per-poll Top 10 Fastest Correct Leaderboard after poll ends */}
                  {isRevealed ? (() => {
                    const meta = poll.responseMeta || {};
                    const winners = Object.entries(responses)
                      .filter(([, rawVal]) => {
                        if (!rawVal) return false;
                        const picked = poll.pollType === 'multiple' ? String(rawVal).split(',').filter(Boolean) : [String(rawVal)];
                        return picked.length === correctIds.length && correctIds.every((id) => picked.includes(id));
                      })
                      .map(([uid]) => {
                        const m = meta[uid];
                        const part = participants.find((pt) => pt.userId === uid);
                        return {
                          uid,
                          name:
                            m?.name ||
                            part?.displayName ||
                            (uid === currentUid ? currentDisplayName : `Student ${uid.slice(0, 5)}`),
                          timeMs: m && Number.isFinite(m.timeMs) && m.timeMs > 0 ? m.timeMs : Number.POSITIVE_INFINITY,
                        };
                      })
                      .sort((a, b) => a.timeMs - b.timeMs)
                      .slice(0, 10);
                    if (winners.length === 0) return null;
                    return (
                      <div className="rounded-xl bg-emerald-500/10 border border-emerald-400/25 p-2 space-y-1">
                        <div className="flex items-center justify-between text-[10px] font-bold text-emerald-200">
                          <span className="flex items-center gap-1">
                            <Star className="w-3 h-3 fill-amber-300 text-amber-300" />
                            Top 10 Fastest
                          </span>
                          <span className="text-emerald-200/75 tabular-nums">{winners.length} right</span>
                        </div>
                        <div className="space-y-0.5 max-h-36 overflow-y-auto pr-0.5">
                          {winners.map((w, idx) => (
                            <div
                              key={w.uid}
                              className={`flex items-center justify-between gap-2 px-1.5 py-0.5 rounded text-[10px] ${
                                w.uid === currentUid
                                  ? 'bg-blue-600/30 text-white font-bold'
                                  : 'bg-black/25 text-slate-200'
                              }`}
                            >
                              <span className="flex items-center gap-1.5 min-w-0 truncate">
                                <span
                                  className={`w-4 font-black tabular-nums shrink-0 ${
                                    idx === 0
                                      ? 'text-amber-300'
                                      : idx === 1
                                      ? 'text-slate-200'
                                      : idx === 2
                                      ? 'text-orange-300'
                                      : 'text-slate-400'
                                  }`}
                                >
                                  #{idx + 1}
                                </span>
                                <span className="truncate">
                                  {w.name}
                                  {w.uid === currentUid ? ' (You)' : ''}
                                </span>
                              </span>
                              <span className="tabular-nums font-bold text-sky-300 shrink-0">
                                {Number.isFinite(w.timeMs) ? `${(w.timeMs / 1000).toFixed(1)}s` : '—'}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })() : null}

                  {/* Student waiting indicator when active */}
                  {!isTeacher && poll.status === 'active' && myVotes.length > 0 ? (
                    <p className="text-[11px] text-amber-200 font-medium">
                      Vote recorded — waiting for teacher to end poll &amp; reveal answer.
                    </p>
                  ) : null}

                  {/* Teacher End & Reveal Answer picker */}
                  {isTeacher && isEndingThis ? (
                    <div className="p-2.5 rounded-xl bg-black/35 border border-white/15 space-y-2">
                      <p className="text-[11px] font-semibold text-emerald-200">
                        Select the correct answer to reveal:
                      </p>
                      <div className="space-y-1.5">
                        {poll.options.map((opt, optIdx) => {
                          const picked = endingPollCorrectId === opt.id;
                          return (
                            <button
                              key={`${poll.id}-end-${opt.id || 'opt'}-${optIdx}`}
                              type="button"
                              dir="ltr"
                              onClick={() => setEndingPollCorrectId(opt.id)}
                              className={`w-full px-2.5 py-1.5 rounded-lg border text-left text-xs font-medium flex items-center justify-between ${
                                picked
                                  ? 'bg-gradient-to-r from-emerald-500 to-green-600 border-emerald-300 text-white'
                                  : 'bg-white/[0.05] border-white/10 text-slate-200 hover:bg-white/[0.12]'
                              }`}
                            >
                              <span dir="ltr" style={ltrStyle} className="truncate">{opt.text}</span>
                              {picked ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> : null}
                            </button>
                          );
                        })}
                      </div>
                      <div className="flex items-center gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEndingPollId(null);
                            setEndingPollCorrectId(null);
                          }}
                          className="h-8 px-2.5 rounded-lg bg-white/10 text-[11px] font-semibold text-slate-200"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            poll.status === 'active'
                              ? handleEndPoll(poll.id, endingPollCorrectId)
                              : endingPollCorrectId
                              ? handleRevealPollAnswer(poll.id, endingPollCorrectId)
                              : setEndingPollId(null)
                          }
                          className="ml-auto h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold"
                        >
                          {poll.status === 'active' ? 'End & Reveal' : 'Reveal Answer'}
                        </button>
                      </div>
                    </div>
                  ) : null}

                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                    <span className="tabular-nums">
                      {isTeacher || poll.status === 'ended'
                        ? `${totalVotes} vote${totalVotes === 1 ? '' : 's'}`
                        : 'Live Poll'}
                    </span>
                    {isTeacher && !isEndingThis ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            const cIdxs = correctIds
                              .map((cid) => poll.options.findIndex((o) => o.id === cid))
                              .filter((i) => i >= 0);
                            setIsCreatingPoll(false);
                            setEditingPoll({
                              id: poll.id,
                              question: poll.question,
                              pollType: poll.pollType || 'single',
                              options: poll.options.map((o) => o.text),
                              correctIdx: cIdxs.length > 0 ? cIdxs[0] : null,
                              correctIdxs: cIdxs,
                              durationSec: poll.timeLimitSeconds || 60,
                            });
                          }}
                          title="Edit poll"
                          className="w-7 h-7 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        {pendingDeletePollId === poll.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleDeletePoll(poll.id)}
                              className="px-2 py-1 rounded-lg bg-rose-600 text-white text-[10px] font-bold cursor-pointer"
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingDeletePollId(null)}
                              className="px-1.5 py-1 rounded-lg bg-white/10 text-slate-300 text-[10px] cursor-pointer"
                            >
                              No
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setPendingDeletePollId(poll.id)}
                            title="Delete poll"
                            className="w-7 h-7 rounded-lg bg-white/[0.06] hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            const nextShow = !poll.showResultsToStudents;
                            setPolls((prev) =>
                              prev.map((item) =>
                                item.id === poll.id
                                  ? { ...item, showResultsToStudents: nextShow }
                                  : item
                              )
                            );
                            if (auth.currentUser) {
                              await updateDoc(doc(db, 'liveClasses', liveClass.id, 'polls', poll.id), {
                                showResultsToStudents: nextShow,
                              }).catch(() => {});
                            }
                            const token =
                              sessionToken ||
                              (() => {
                                try {
                                  return localStorage.getItem('edunova_session_token') || '';
                                } catch {
                                  return '';
                                }
                              })();
                            void fetch(`/api/live/classes/${encodeURIComponent(liveClass.id)}/polls`, {
                              method: 'POST',
                              headers: {
                                'Content-Type': 'application/json',
                                ...(token ? { Authorization: `Bearer ${token}` } : {}),
                              },
                              body: JSON.stringify({
                                ...poll,
                                showResultsToStudents: nextShow,
                              }),
                            }).catch(() => {});
                            void media
                              .sendSignal('poll_updated', {
                                poll: { ...poll, showResultsToStudents: nextShow },
                              })
                              .catch(() => {});
                            showToast(
                              nextShow
                                ? 'Live poll results visible to students.'
                                : 'Poll results hidden from students.',
                              'info',
                              2000
                            );
                          }}
                          className={`px-2 py-1 rounded-lg border text-[10px] font-semibold cursor-pointer whitespace-nowrap ${
                            poll.showResultsToStudents
                              ? 'bg-sky-500/20 border-sky-400/35 text-sky-200'
                              : 'bg-white/[0.06] border-white/10 text-slate-300 hover:bg-white/[0.12]'
                          }`}
                          title="Toggle whether students can see live vote counts and percentages"
                        >
                          {poll.showResultsToStudents ? 'Results On' : 'Results Off'}
                        </button>
                        {poll.status === 'active' ? (
                          <button
                            type="button"
                            onClick={() => {
                              setEndingPollId(poll.id);
                              setEndingPollCorrectId(poll.correctOptionId || null);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-rose-500/20 border border-rose-400/35 text-rose-200 font-semibold cursor-pointer whitespace-nowrap"
                          >
                            End &amp; Reveal
                          </button>
                        ) : correctIds.length === 0 ? (
                          <button
                            type="button"
                            onClick={() => {
                              setEndingPollId(poll.id);
                              setEndingPollCorrectId(null);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-emerald-500/20 border border-emerald-400/35 text-emerald-200 font-semibold cursor-pointer whitespace-nowrap"
                          >
                            Mark Correct
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })
          )}
        </div>
      );
    }

    if (activeDrawer === 'resources') {
      return (
        <div className="flex flex-col h-full overflow-y-auto px-3.5 py-3 space-y-3 pb-safe">
          {isTeacher ? (
            isAddingResource ? (
              <form
                onSubmit={handleAddResource}
                className="p-3.5 rounded-2xl bg-white/[0.06] border border-white/10 space-y-2.5"
              >
                <input
                  type="text"
                  value={newResName}
                  onChange={(e) => setNewResName(e.target.value)}
                  placeholder="Resource title..."
                  className="w-full h-10 px-3 rounded-xl bg-black/30 border border-white/10 text-sm text-white"
                />
                <input
                  type="url"
                  value={newResUrl}
                  onChange={(e) => setNewResUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full h-10 px-3 rounded-xl bg-black/30 border border-white/10 text-sm text-white"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setIsAddingResource(false)}
                    className="h-9 px-3 rounded-xl bg-white/[0.08] text-xs font-semibold"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="h-9 px-3.5 rounded-xl bg-blue-600 text-white text-xs font-semibold"
                  >
                    Share
                  </button>
                </div>
              </form>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => liveFileInputRef.current?.click()}
                  disabled={uploadingLiveFile}
                  className="h-11 rounded-2xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  {uploadingLiveFile ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Upload className="w-4 h-4" />
                  )}
                  <span>{uploadingLiveFile ? 'Uploading...' : 'Upload File / Photo'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsAddingResource(true)}
                  className="h-11 rounded-2xl bg-white/[0.08] hover:bg-white/[0.15] border border-white/12 text-slate-100 text-xs font-semibold flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-4 h-4" /> Share Link
                </button>
              </div>
            )
          ) : null}

          {resources.length === 0 ? (
            <div className="flex flex-col items-center justify-center text-center text-slate-400 py-10">
              <FolderDown className="w-8 h-8 mb-2 opacity-40" />
              <p className="text-sm font-medium">No files or images shared yet</p>
            </div>
          ) : (
            resources.map((r) => {
              const isImg =
                r.fileType?.startsWith('image/') ||
                /\.(png|jpe?g|webp|gif)(\?|$)/i.test(r.fileUrl || '');
              return (
                <div
                  key={r.id}
                  className="p-3 rounded-2xl bg-white/[0.05] border border-white/[0.08] space-y-2"
                >
                  {isImg && isSafeHttpUrl(r.fileUrl) ? (
                    <a href={getSafeHref(r.fileUrl)} target="_blank" rel="noopener noreferrer" className="block rounded-xl overflow-hidden bg-black/30">
                      <img src={r.fileUrl} alt={r.name} loading="lazy" decoding="async" className="w-full max-h-36 object-contain" />
                    </a>
                  ) : null}
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">{r.name}</p>
                      <p className="text-[11px] text-slate-400 truncate">Shared by {r.uploadedByName}</p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {isSafeHttpUrl(r.fileUrl) ? (
                        <a
                          href={getSafeHref(r.fileUrl)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="h-9 px-3 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold flex items-center gap-1"
                        >
                          Open <ExternalLink className="w-3 h-3" />
                        </a>
                      ) : null}
                      {isTeacher ? (
                        <button
                          type="button"
                          onClick={() => handleDeleteResource(r.id)}
                          className="w-9 h-9 rounded-xl bg-white/[0.07] hover:bg-rose-500/30 text-slate-300 flex items-center justify-center"
                          aria-label="Delete resource"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      );
    }

    return null;
  };

  const myParticipant = participants.find((p) => p.userId === currentUid);
  // STRICT: Only teacher & admin can control camera/mic (also enforced server-side in LiveKit token!)
  const canControlOwnCamera = isTeacher;

  const drawerTitle: Record<DrawerTab, string> = {
    chat: 'Class Chat',
    participants: `Participants (${participantCount})`,
    qa: 'Live Doubts',
    polls: 'Live Polls',
    resources: 'Class Resources',
  };

  const overlayActive =
    Boolean(activeDrawer && !chatMinimized) ||
    isReactionsOpen ||
    isSettingsOpen ||
    isConnectionInfoOpen ||
    isEndConfirmOpen;
  const chromeVisible = controlsVisible || overlayActive;
  const isPortraitSplitOpen = !isSideDrawerLayout && Boolean(activeDrawer && !chatMinimized);
  const presentedList = questions.filter((q) => q.status !== 'RESOLVED' && q.status !== 'REJECTED');
  const presentedIdx = classroomData.presentedQuestion
    ? presentedList.findIndex((q) => q.id === classroomData.presentedQuestion?.id)
    : -1;

  // Keep timer refs fresh without causing extra re-renders
  chromeVisibleRef.current = chromeVisible;
  hasActiveTimedPollRef.current = polls.some((p) => p.status === 'active' && Boolean(p.expiresAt));

  const modalContent = (
    <div
      ref={containerRef}
      onPointerMove={() => {
        if (controlsVisible) scheduleAutoHide();
      }}
      onClick={(e) => {
        const target = e.target as HTMLElement;
        if (target.closest('button, input, textarea, select, aside, header, footer, [data-no-autohide]')) return;
        if (controlsVisible && !overlayActive) {
          setControlsVisible(false);
        } else {
          revealControls();
        }
      }}
      className="fixed left-0 right-0 z-[1000] bg-[#060b14] text-white flex flex-col overflow-hidden overscroll-none select-none"
      data-viewport={`${viewportDims.w}x${viewportDims.h}`}
      style={{
        top: `${vpBox.top}px`,
        height: `${vpBox.height}px`,
        width: '100%',
      }}
    >
      {/* RESPONSIVE SPLIT STAGE: Desktop/Landscape pushes left, Portrait Mobile stacks stage above full drawer (video stays visible even when keyboard opens!) */}
      <div
        className={`flex-1 min-h-0 flex relative overflow-hidden ${
          isPortraitSplitOpen ? 'flex-col' : 'flex-row'
        }`}
      >
        <main
          className={`relative flex flex-col min-w-0 overflow-hidden transition-[height] duration-150 ${
            isPortraitSplitOpen
              ? vpBox.keyboardOpen
                ? 'w-full h-[34%] min-h-[125px] max-h-[210px] shrink-0 border-b border-white/15'
                : 'w-full h-[36%] min-h-[195px] max-h-[300px] shrink-0 border-b border-white/15'
              : 'flex-1 min-h-0 w-full h-full'
          }`}
        >
          {/* PERSISTENT MINIMAL STATE A CHIP (Scoped inside stage; avoids whiteboard top bar AND bottom toolbar!) */}
          {!chromeVisible ? (
            <button
              type="button"
              onClick={revealControls}
              className={`absolute z-30 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#0a1120]/92 border border-white/15 shadow-lg transition-all cursor-pointer ${
                (isTeacher ? teachingMode : ((classroomData as any).teachingMode as TeachingMode) || teachingMode) === 'whiteboard'
                  ? 'top-[52px] right-2.5'
                  : 'top-2.5 left-2.5'
              }`}
              aria-label="Show classroom controls"
            >
              <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
              <span className="text-[10px] font-bold uppercase tracking-wider text-white">Live</span>
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  connState === 'DISCONNECTED'
                    ? 'bg-rose-400'
                    : connState === 'RECONNECTING' || connState === 'POOR'
                    ? 'bg-amber-400'
                    : 'bg-emerald-400'
                }`}
              />
              {classroomData.isPaused ? (
                <span className="text-[9px] font-bold text-amber-300 uppercase">Paused</span>
              ) : null}
              {classroomData.entryLocked ? (
                <Lock className="w-2.5 h-2.5 text-amber-300" />
              ) : null}
            </button>
          ) : null}

          {/* FLOATING AUTO-HIDING TOP BAR (Scoped strictly inside stage — never overlaps side drawer tabs!) */}
          <header
            data-no-autohide
            className={`absolute top-0 inset-x-0 pt-safe px-2 sm:px-3.5 py-2 bg-gradient-to-b from-slate-950/90 via-slate-950/45 to-transparent flex items-center justify-between gap-2 z-30 transition-all duration-150 ${
              chromeVisible ? 'translate-y-0 opacity-100' : '-translate-y-full opacity-0 pointer-events-none'
            }`}
          >
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 pr-2.5 pl-1 py-1 rounded-2xl bg-[#080f1e]/88 border border-white/12 shadow-lg">
              <button
                type="button"
                onClick={handleLeaveClass}
                aria-label="Leave classroom"
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl hover:bg-white/15 text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                <h1 className="text-[11.5px] sm:text-sm font-bold text-white truncate leading-tight">
                  {classroomData.title}
                </h1>
                <div className="flex items-center gap-1.5 text-[9.5px] sm:text-[10px] text-slate-300">
                  <span className="inline-flex items-center gap-1 text-rose-400 font-bold uppercase tracking-wider shrink-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
                    Live
                  </span>
                  <span className="tabular-nums text-slate-200 shrink-0">{formatDuration(elapsedSeconds)}</span>
                  {hybridTelemetry ? (
                    <span
                      title={`Transport: ${hybridTelemetry.label}${hybridTelemetry.jitterMs !== null ? ` • Jitter ${hybridTelemetry.jitterMs}ms` : ''}${hybridTelemetry.packetLossPct !== null ? ` • Loss ${hybridTelemetry.packetLossPct}%` : ''}`}
                      className={`hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold tabular-nums shrink-0 border ${
                        hybridTelemetry.qualityTier === 'ultra'
                          ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/30'
                          : hybridTelemetry.qualityTier === 'good'
                          ? 'bg-sky-500/20 text-sky-200 border-sky-400/30'
                          : hybridTelemetry.qualityTier === 'fair'
                          ? 'bg-amber-500/20 text-amber-200 border-amber-400/30'
                          : 'bg-rose-500/20 text-rose-200 border-rose-400/30'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          hybridTelemetry.qualityTier === 'ultra'
                            ? 'bg-emerald-400'
                            : hybridTelemetry.qualityTier === 'good'
                            ? 'bg-sky-400'
                            : hybridTelemetry.qualityTier === 'fair'
                            ? 'bg-amber-400'
                            : 'bg-rose-400'
                        }`}
                      />
                      {hybridTelemetry.label}
                    </span>
                  ) : null}
                  {!isTeacher && classroomData.teacherName ? (
                    <span className="hidden sm:inline truncate text-slate-300/90">
                      • {classroomData.teacherName}
                    </span>
                  ) : null}
                  {classroomData.isPaused ? (
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-500/25 text-amber-200 text-[9px] font-bold shrink-0">
                      <Pause className="w-2.5 h-2.5" /> Paused
                    </span>
                  ) : null}
                  {classroomData.entryLocked ? (
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-500/35 text-slate-200 text-[9px] font-bold shrink-0">
                      <Lock className="w-2.5 h-2.5" /> Locked
                    </span>
                  ) : null}
                  {recordingStatus === 'RECORDING' ? (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-600/40 text-rose-100 text-[9px] font-bold tabular-nums shrink-0">
                      REC {formatDuration(recordingSeconds)}
                    </span>
                  ) : recordingStatus === 'PROCESSING' ? (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/30 text-amber-100 text-[9px] font-bold shrink-0">
                      <Loader2 className="w-2.5 h-2.5 animate-spin" /> Saving
                    </span>
                  ) : null}
                  {isTeacher && recordingStatus === 'RECORDING' && recordingAudioBlocked ? (
                    <button
                      type="button"
                      onClick={() => {
                        audioCtxResumeFnRef.current?.();
                        setRecordingAudioBlocked(false);
                        showToast('Recording microphone audio enabled.', 'success', 2600);
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-400 hover:bg-amber-300 text-slate-950 text-[9.5px] font-bold cursor-pointer shrink-0 shadow"
                    >
                      <VolumeX className="w-3 h-3" /> Tap to Enable Rec Audio
                    </button>
                  ) : null}
                </div>
              </div>
            </div>

            {/* Center Teacher-Only Sleek 2-Mode Switcher (Cam / Board) */}
            {isTeacher ? (
              <div className="flex items-center gap-0.5 p-0.5 rounded-full bg-slate-950/60 backdrop-blur-xl border border-white/15 shrink-0">
                {(
                  [
                    { id: 'camera', label: 'Cam', icon: <Video className="w-3.5 h-3.5" /> },
                    { id: 'whiteboard', label: 'Board', icon: <PenTool className="w-3.5 h-3.5" /> },
                  ] as Array<{ id: TeachingMode; label: string; icon: React.ReactNode }>
                ).map((m) => {
                  const active = teachingMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => handleSwitchTeachingMode(m.id)}
                      className={`h-7 px-2.5 sm:px-3 rounded-full text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer ${
                        active ? 'bg-blue-600 text-white shadow' : 'text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      {m.icon}
                      <span className="hidden sm:inline">{m.label}</span>
                    </button>
                  );
                })}
              </div>
            ) : null}

            <div className="flex items-center gap-1 shrink-0">
              {isForcedLandscape && !isPortraitSplitOpen ? (
                <button
                  type="button"
                  onClick={handleToggleFullscreen}
                  aria-label="Rotate to landscape fullscreen"
                  title="Switch to landscape fullscreen"
                  className="h-8 px-2.5 rounded-full bg-blue-600 hover:bg-blue-500 text-white text-[10.5px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
                >
                  <RotateCw className="w-3 h-3" />
                  <span className="inline">Rotate</span>
                </button>
              ) : null}

              <button
                type="button"
                onClick={() => void handleTogglePiP()}
                aria-label={isPiPActive ? 'Exit Picture-in-Picture' : 'Picture-in-Picture'}
                title={isPiPActive ? 'Exit Picture-in-Picture (P)' : 'Picture-in-Picture (P)'}
                className={`h-7 sm:h-8 w-7 sm:w-8 rounded-full border flex items-center justify-center backdrop-blur-xl transition-colors cursor-pointer ${
                  isPiPActive
                    ? 'bg-sky-500/30 border-sky-400/60 text-sky-200'
                    : 'bg-slate-950/60 border-white/15 text-slate-200 hover:bg-white/15'
                }`}
              >
                <PictureInPicture2 className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => setIsConnectionInfoOpen(true)}
                aria-label="Connection quality details"
                className={`h-7 sm:h-8 px-2 rounded-full border text-[10px] font-semibold flex items-center gap-1 backdrop-blur-xl transition-colors cursor-pointer ${connBadgeClass}`}
              >
                {connState === 'DISCONNECTED' ? (
                  <WifiOff className="w-3 h-3" />
                ) : (
                  <Wifi className="w-3 h-3" />
                )}
              </button>

              {isTeacher ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setShowFocusPopover(false);
                      setShowChapterPopover((v) => !v);
                    }}
                    aria-label="Mark lecture chapter"
                    title="Mark Chapter & Summary"
                    className={`h-7 sm:h-8 w-7 sm:w-8 rounded-full border flex items-center justify-center backdrop-blur-xl transition-colors cursor-pointer ${
                      showChapterPopover
                        ? 'bg-violet-500/35 border-violet-400/60 text-violet-100'
                        : 'bg-slate-950/60 border-white/15 text-slate-200 hover:bg-white/15'
                    }`}
                  >
                    <BookmarkPlus className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowChapterPopover(false);
                      setShowFocusPopover((v) => !v);
                    }}
                    aria-label="Student focus report"
                    title="Student Focus & Tab-Switch Report"
                    className={`h-7 sm:h-8 w-7 sm:w-8 rounded-full border flex items-center justify-center backdrop-blur-xl transition-colors cursor-pointer ${
                      showFocusPopover
                        ? 'bg-emerald-500/35 border-emerald-400/60 text-emerald-100'
                        : 'bg-slate-950/60 border-white/15 text-slate-200 hover:bg-white/15'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveDrawer(activeDrawer === 'participants' ? null : 'participants')}
                    aria-label="View participants"
                    className="h-7 sm:h-8 px-2 rounded-full bg-slate-950/60 backdrop-blur-xl hover:bg-white/[0.18] border border-white/15 text-[11px] font-semibold flex items-center gap-1 tabular-nums cursor-pointer"
                  >
                    <Users className="w-3.5 h-3.5" />
                    {participantCount}
                  </button>
                </>
              ) : null}

              <button
                type="button"
                onClick={handleToggleFullscreen}
                aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
                title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                className="h-7 w-7 sm:h-8 sm:w-8 rounded-full bg-slate-950/60 backdrop-blur-xl hover:bg-white/[0.18] border border-white/15 flex items-center justify-center transition-colors cursor-pointer"
              >
                {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              </button>

              {isTeacher ? (
                <button
                  type="button"
                  onClick={() => setIsEndConfirmOpen(true)}
                  className="h-7 sm:h-8 px-2.5 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <PhoneOff className="w-3 h-3" />
                  <span className="hidden sm:inline">End</span>
                </button>
              ) : null}
            </div>
          </header>

          {/* Teacher Live Chapter Timestamp & Auto-Summary Popover */}
          {isTeacher && showChapterPopover ? (
            <div
              data-no-autohide
              className="absolute top-14 right-2.5 sm:right-4 z-40 w-[min(92vw,340px)] rounded-2xl bg-slate-950/95 border border-violet-400/35 shadow-2xl p-3.5 text-white backdrop-blur-xl space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-extrabold text-white">Chapter Markers &amp; Summary</p>
                  <p className="text-[10px] text-slate-400 tabular-nums">
                    Current time: {formatShortTimestamp(elapsedSeconds)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowChapterPopover(false)}
                  className="p-1 rounded-lg text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={chapterTitleInput}
                  onChange={(e) => setChapterTitleInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleAddChapterMarker();
                    }
                  }}
                  placeholder="e.g. Newton's 2nd Law derivation"
                  className="flex-1 h-8 rounded-xl bg-white/10 border border-white/15 px-2.5 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-violet-400"
                />
                <button
                  type="button"
                  disabled={savingChapter || !chapterTitleInput.trim()}
                  onClick={() => void handleAddChapterMarker()}
                  className="h-8 px-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-[11px] font-bold shrink-0 cursor-pointer"
                >
                  {savingChapter ? 'Saving...' : 'Mark'}
                </button>
              </div>
              {lectureSummary?.chapters && lectureSummary.chapters.length > 0 ? (
                <div className="space-y-1 max-h-40 overflow-y-auto pr-0.5">
                  {lectureSummary.chapters.map((ch) => (
                    <div
                      key={ch.id}
                      className="flex items-center justify-between gap-2 rounded-lg bg-white/8 px-2 py-1.5 text-[11px]"
                    >
                      <div className="min-w-0 flex items-center gap-2">
                        <span className="font-mono font-bold text-violet-300 shrink-0 tabular-nums">
                          {formatShortTimestamp(ch.tsSec)}
                        </span>
                        <span className="truncate text-slate-100">{ch.title}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void updateLectureSummary(
                            liveClass.id,
                            { action: 'delete_chapter', chapterId: ch.id },
                            sessionToken
                          ).then((res) => {
                            if (res) setLectureSummary(res);
                          })
                        }
                        className="text-slate-400 hover:text-rose-400 shrink-0 cursor-pointer"
                        aria-label="Remove chapter"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-slate-400">
                  Add markers while teaching — students get clickable jump chips &amp; an auto summary in Replay.
                </p>
              )}
            </div>
          ) : null}

          {/* Teacher Student Focus & Tab-Switch Report Popover */}
          {isTeacher && showFocusPopover ? (
            <div
              data-no-autohide
              className="absolute top-14 right-2.5 sm:right-4 z-40 w-[min(92vw,340px)] rounded-2xl bg-slate-950/95 border border-emerald-400/35 shadow-2xl p-3.5 text-white backdrop-blur-xl space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-extrabold text-white">Live Student Focus</p>
                  <p className="text-[10px] text-slate-400 tabular-nums">
                    Avg Focus: {focusReport?.avgFocusPct ?? 100}% · Tab switches: {focusReport?.totalSwitches ?? 0}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setLoadingFocus(true);
                      void fetchLiveFocusReport(liveClass.id, sessionToken)
                        .then((res) => setFocusReport(res))
                        .finally(() => setLoadingFocus(false));
                    }}
                    className="p-1 rounded-lg text-slate-400 hover:text-white cursor-pointer"
                    title="Refresh focus report"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingFocus ? 'animate-spin' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowFocusPopover(false)}
                    className="p-1 rounded-lg text-slate-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
              {loadingFocus && !focusReport ? (
                <p className="text-[11px] text-slate-400 py-2">Loading focus metrics...</p>
              ) : focusReport && focusReport.records.length > 0 ? (
                <div className="space-y-1 max-h-48 overflow-y-auto pr-0.5">
                  {focusReport.records.map((rec) => (
                    <div
                      key={rec.userId}
                      className="flex items-center justify-between gap-2 rounded-lg bg-white/8 px-2.5 py-1.5 text-[11px]"
                    >
                      <span className="truncate font-semibold text-slate-100">{rec.userName}</span>
                      <div className="flex items-center gap-2 shrink-0 tabular-nums">
                        <span className="text-[10px] text-slate-400">{rec.tabSwitches} switch</span>
                        <span
                          className={`font-extrabold ${
                            rec.focusPct >= 85
                              ? 'text-emerald-300'
                              : rec.focusPct >= 60
                              ? 'text-amber-300'
                              : 'text-rose-300'
                          }`}
                        >
                          {rec.focusPct}%
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-slate-400">
                  No focus reports yet — updates appear automatically as students join and stay in class.
                </p>
              )}
            </div>
          ) : null}

          <div
            ref={mainStageRef}
            onClick={(e) => {
              if (isTeacher || classroomData.dvrEnabled === false) return;
              const target = e.target as HTMLElement;
              if (target.closest('button, input, textarea, select, [data-no-autohide]')) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const xRel = (e.clientX - rect.left) / Math.max(1, rect.width);
              const side: 'left' | 'center' | 'right' =
                xRel < 0.34 ? 'left' : xRel > 0.66 ? 'right' : 'center';
              const now = Date.now();
              if (now - lastStageTapRef.current.time < 280 && lastStageTapRef.current.side === side) {
                e.stopPropagation();
                if (side === 'left') {
                  handleDvrSeekOffsetSeconds(-10);
                  triggerPlayerFlash('−10s', 'left');
                } else if (side === 'right') {
                  handleDvrSeekOffsetSeconds(10);
                  triggerPlayerFlash('+10s', 'right');
                } else {
                  handleDvrTogglePause();
                  triggerPlayerFlash(dvrPaused ? 'Playing' : 'Paused', 'center');
                }
                lastStageTapRef.current = { time: 0, side: 'center' };
                return;
              }
              lastStageTapRef.current = { time: now, side };
            }}
            className="relative flex-1 min-h-0 w-full overflow-hidden bg-[#060b14]"
          >
            {playerFlash ? (
              <div
                key={playerFlash.seq}
                className={`pointer-events-none absolute top-1/2 -translate-y-1/2 z-[46] px-4 py-2 rounded-full bg-black/75 border border-white/20 text-white text-sm font-black shadow-2xl animate-pulse ${
                  playerFlash.side === 'left'
                    ? 'left-[18%]'
                    : playerFlash.side === 'right'
                    ? 'right-[18%]'
                    : 'left-1/2 -translate-x-1/2'
                }`}
              >
                {playerFlash.label}
              </div>
            ) : null}
            {!isTeacher ? (
              <>
                <RemoteAudioTrack
                  stream={!dvrBehindLive && media.transportMode !== 'livekit' ? remoteTeacherPeer?.stream || null : null}
                  muted={teacherAudioMuted}
                  volume={teacherAudioVolume}
                  audioOutputDevice={media.audioOutputDevice}
                  audioRef={remoteTeacherAudioRef}
                  onAutoplayChange={setAudioAutoplayBlocked}
                />
                <audio
                  ref={relayAudioElRef}
                  playsInline
                  muted={teacherAudioMuted}
                  className="fixed -left-[9999px] top-0 w-px h-px opacity-0 pointer-events-none overflow-hidden"
                  aria-hidden="true"
                />
              </>
            ) : null}
            {!isTeacher && (audioAutoplayBlocked || media.audioPlaybackBlocked) && !dvrBehindLive ? (
              <button
                type="button"
                data-no-autohide
                onClick={() => void unlockAllStudentAudio()}
                className="absolute top-14 left-1/2 -translate-x-1/2 z-[45] min-h-[40px] px-4 py-2 rounded-full bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-[0_10px_30px_rgba(0,0,0,0.55)] border border-white/30 flex items-center gap-2 cursor-pointer transition-colors whitespace-nowrap"
              >
                <Volume2 className="w-4 h-4 shrink-0" />
                <span>Tap to Enable Class Audio</span>
              </button>
            ) : !isTeacher && !dvrBehindLive && media.transportMode === 'livekit' && remoteTeacherPeer && !media.teacherAudioLive && remoteTeacherPeer.isMuted ? (
              <div className="pointer-events-none absolute top-14 left-1/2 -translate-x-1/2 z-[44] px-3 py-1 rounded-full bg-[#091224]/90 border border-white/15 text-slate-200 text-[11px] font-semibold flex items-center gap-1.5 shadow-lg">
                <MicOff className="w-3.5 h-3.5 text-rose-300" />
                <span>Teacher mic muted</span>
              </div>
            ) : null}
            {(media.isInitializing || connState === 'RECONNECTING') && !dvrBehindLive ? (
              <div className="pointer-events-none absolute top-14 right-3 z-[40] px-3 py-1 rounded-full bg-[#091224]/92 border border-amber-400/40 text-amber-200 text-[10.5px] font-bold flex items-center gap-1.5 shadow-lg">
                <Loader2 className="w-3 h-3 animate-spin" />
                <span>{connState === 'RECONNECTING' ? 'Reconnecting...' : 'Connecting...'}</span>
              </div>
            ) : null}
            {renderMainStage()}
            {dvrBehindLive ? (() => {
              const behindMs = Math.max(0, dvrBounds.newest - dvrCursorTs);
              const showWbHistory =
                dvrWbSnapshot &&
                Array.isArray(dvrWbSnapshot.pages) &&
                dvrWbSnapshot.pages.length > 0 &&
                (!dvrActiveFrame || dvrActiveFrame.mode === 'whiteboard');
              return (
                <div className="absolute inset-0 z-[25] bg-[#060b14] flex items-center justify-center">
                  {showWbHistory ? (
                    <HistoricalWhiteboardOverlay
                      snapshot={dvrWbSnapshot!}
                      bottomOffsetClass={
                        !isTeacher && classroomData.dvrEnabled !== false ? 'bottom-[94px]' : 'bottom-14 sm:bottom-16'
                      }
                    />
                  ) : dvrActiveFrame ? (
                    <img
                      src={dvrActiveFrame.url}
                      alt="Live DVR playback frame"
                      decoding="sync"
                      className={`w-full h-full ${
                        dvrActiveFrame.mode === 'whiteboard' || dvrActiveFrame.mode === 'screen'
                          ? 'object-contain'
                          : 'object-cover'
                      }`}
                    />
                  ) : (
                    <div className="flex items-center gap-2 text-slate-300 text-xs font-semibold">
                      <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                      <span>Loading replay moment...</span>
                    </div>
                  )}
                  <div className="absolute top-14 left-3 px-2.5 py-1 rounded-full bg-amber-500/95 text-slate-950 text-[10.5px] font-black uppercase tracking-wider flex items-center gap-1.5 shadow-lg">
                    {dvrBuffering ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <History className="w-3 h-3" />
                    )}
                    <span>
                      {dvrPaused ? 'Paused' : dvrBuffering ? 'Buffering' : `DVR ${dvrSpeed}x`} · {formatBehindLabel(behindMs)} · {dvrAbrQuality}
                    </span>
                  </div>
                </div>
              );
            })() : null}

            {/* Teacher Question Presentation Mode Overlay (visible to ALL students) */}
            {classroomData.presentedQuestion ? (
              <PresentedQuestionOverlay
                question={classroomData.presentedQuestion}
                isTeacher={isTeacher}
                hideStudentName={Boolean(classroomData.hideStudentNameInQuestion)}
                onPrev={
                  presentedIdx > 0
                    ? () => handlePresentQuestion(presentedList[presentedIdx - 1])
                    : undefined
                }
                onNext={
                  presentedIdx >= 0 && presentedIdx < presentedList.length - 1
                    ? () => handlePresentQuestion(presentedList[presentedIdx + 1])
                    : undefined
                }
                onMarkAnswered={async () => {
                  const pq = classroomData.presentedQuestion;
                  if (!pq) return;
                  await handleUpdateQuestionStatus(pq, 'ANSWERED');
                  await handlePresentQuestion(null);
                }}
                onHide={() => handlePresentQuestion(null)}
              />
            ) : null}

            {/* Active Speaker / Camera label pill (placed clear of whiteboard bottom toolbar!) */}
            {((isTeacher ? teachingMode : ((classroomData as any).teachingMode as TeachingMode) || teachingMode) !== 'whiteboard' || !chromeVisible) && (
              <div
                className={`absolute left-3 px-2.5 py-1 rounded-full bg-black/75 text-[11px] font-semibold text-white flex items-center gap-1.5 max-w-[65%] transition-all duration-200 z-20 ${
                  (isTeacher ? teachingMode : ((classroomData as any).teachingMode as TeachingMode) || teachingMode) === 'whiteboard'
                    ? 'top-[52px]'
                    : chromeVisible
                    ? isPortraitSplitOpen
                      ? 'bottom-2'
                      : !isTeacher && classroomData.dvrEnabled !== false
                      ? 'bottom-[94px]'
                      : 'bottom-16'
                    : 'bottom-3'
                }`}
              >
              {!isTeacher && remoteTeacherPeer ? (
                <>
                  {remoteTeacherPeer.isMuted ? (
                    <MicOff className="w-3 h-3 text-rose-400 shrink-0" />
                  ) : (
                    <Mic className="w-3 h-3 text-emerald-400 shrink-0" />
                  )}
                  <span className="truncate">{remoteTeacherPeer.userName}</span>
                </>
              ) : (
                <>
                  {media.microphoneEnabled ? (
                    <Mic className="w-3 h-3 text-emerald-400 shrink-0" />
                  ) : (
                    <MicOff className="w-3 h-3 text-rose-400 shrink-0" />
                  )}
                  <span className="truncate">
                    {isTeacher ? `${currentDisplayName} (You)` : classroomData.teacherName}
                  </span>
                </>
              )}
              </div>
            )}

            {/* Self PiP preview ONLY for teacher when sharing screen (never shown to students!) */}
            {isTeacher && media.screenShareEnabled && viewingSharedScreen ? (
              <div
                className={`absolute right-3 w-24 h-32 sm:w-32 sm:h-40 rounded-2xl overflow-hidden border-2 border-white/20 bg-[#0d1424] shadow-2xl transition-all duration-200 ${
                  chromeVisible
                    ? isPortraitSplitOpen
                      ? 'bottom-2'
                      : 'bottom-16'
                    : 'bottom-3'
                }`}
              >
                {media.cameraEnabled && media.localStream ? (
                  <MediaVideo
                    stream={media.localStream}
                    muted
                    mirrored={media.mirrorLocalVideo}
                    className="w-full h-full"
                  />
                ) : (
                  <AvatarStage
                    name={currentDisplayName}
                    photoURL={userProfile?.photoURL}
                    compact
                    speaking={media.localAudioLevel > 18}
                  />
                )}
                <div className="absolute bottom-1.5 left-1.5 right-1.5 flex items-center justify-between">
                  <span className="px-1.5 py-0.5 rounded bg-black/60 text-[10px] font-semibold truncate">
                    You
                  </span>
                  {media.microphoneEnabled ? (
                    <Mic className="w-3.5 h-3.5 text-emerald-400 drop-shadow" />
                  ) : (
                    <MicOff className="w-3.5 h-3.5 text-rose-400 drop-shadow" />
                  )}
                </div>
              </div>
            ) : null}

            {/* Grouped Floating Reactions (never block whiteboard) */}
            <div className="pointer-events-none absolute bottom-20 right-4 flex flex-col items-end gap-2 z-20">
              {floatingReactions.map((r, idx) => (
                <div
                  key={`${r.id || r.emoji}-${idx}`}
                  className="animate-float-reaction flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#0a1120]/92 border border-white/15 shadow-lg"
                >
                  <span className="text-xl leading-none">{r.emoji}</span>
                  <span className="text-[11px] font-semibold text-white max-w-[100px] truncate">
                    {r.userName}
                  </span>
                  {r.count && r.count > 1 ? (
                    <span className="px-1.5 py-0.5 rounded-full bg-blue-500/80 text-white text-[10px] font-bold tabular-nums">
                      ×{r.count}
                    </span>
                  ) : null}
                </div>
              ))}
            </div>

            {/* Student camera/mic/stage prompts removed completely (teacher/admin broadcast only) */}

            {/* Media Error Banner */}
            {media.mediaError ? (
              <div className="absolute top-14 left-3 right-3 sm:left-auto sm:max-w-sm z-30 p-3 rounded-2xl bg-rose-950/96 border border-rose-500/45 flex items-start gap-2.5 shadow-xl">
                <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-rose-100 leading-snug">{media.mediaError}</p>
                  <div className="mt-2 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={media.retryMedia}
                      className="px-2.5 py-1 rounded-lg bg-rose-500 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                    >
                      <RefreshCw className="w-3 h-3" /> Retry
                    </button>
                    <button
                      type="button"
                      onClick={media.clearMediaError}
                      className="px-2 py-1 text-[11px] text-rose-200 font-medium"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              </div>
            ) : null}

            {/* Toast Notification Banner */}
            {toast ? (
              <div
                className={`absolute top-14 left-1/2 -translate-x-1/2 z-40 max-w-[92%] px-3.5 py-2 rounded-2xl border text-xs font-semibold flex items-center gap-2 shadow-xl ${
                  toast.tone === 'success'
                    ? 'bg-emerald-950/92 border-emerald-400/40 text-emerald-100'
                    : toast.tone === 'warn'
                    ? 'bg-amber-950/92 border-amber-400/40 text-amber-100'
                    : toast.tone === 'error'
                    ? 'bg-rose-950/92 border-rose-400/40 text-rose-100'
                    : 'bg-[#0f172a]/92 border-white/15 text-slate-100'
                }`}
              >
                {toast.tone === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-300" />
                ) : toast.tone === 'warn' || toast.tone === 'error' ? (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                ) : null}
                <span>{toast.text}</span>
              </div>
            ) : null}

            {/* AUTO POP-UP LIVE POLL OVERLAY FOR STUDENTS (with countdown timer!) */}
            {!isTeacher && (() => {
              const sortedPolls = [...polls].sort((a, b) =>
                String(b.endedAt || b.createdAt || '').localeCompare(String(a.endedAt || a.createdAt || ''))
              );
              const popupPoll = sortedPolls.find((p) => {
                const key = `${p.id}_${p.status}`;
                if (dismissedPollKeys[key]) return false;
                if (p.status === 'active') return true;
                if (p.status === 'ended' && p.correctOptionId) return true;
                return false;
              });
              if (!popupPoll) return null;

              const responses = popupPoll.responses || {};
              const myVote = responses[currentUid];
              const totalVotes = Object.keys(responses).length;
              const isRevealed = popupPoll.status === 'ended' && Boolean(popupPoll.correctOptionId);
              const gotItRight = isRevealed && myVote && myVote === popupPoll.correctOptionId;
              const gotItWrong = isRevealed && myVote && myVote !== popupPoll.correctOptionId;
              const dismissKey = `${popupPoll.id}_${popupPoll.status}`;
              const remainingSec = popupPoll.expiresAt
                ? Math.max(0, Math.ceil((new Date(popupPoll.expiresAt).getTime() - nowTick) / 1000))
                : null;
              const isExpired = popupPoll.status === 'active' && remainingSec === 0;

              return (
                <div
                  data-no-autohide
                  className={`absolute z-40 rounded-2xl border shadow-2xl overflow-y-auto ${
                    isRevealed
                      ? gotItRight
                        ? 'bg-[#071f17] border-emerald-400/50'
                        : gotItWrong
                        ? 'bg-[#21090e] border-rose-400/50'
                        : 'bg-[#0c1526] border-emerald-400/35'
                      : 'bg-[#0c1526] border-blue-400/45'
                  } ${
                    isSideDrawerLayout
                      ? 'bottom-16 left-3 w-[290px] max-w-[46vw] max-h-[76%] p-3'
                      : 'bottom-16 left-3 right-3 mx-auto max-w-sm max-h-[68%] p-3.5'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wide shrink-0 ${
                          popupPoll.status === 'active' && !isExpired
                            ? 'bg-blue-500/25 text-blue-200 border border-blue-400/40 animate-pulse'
                            : isExpired
                            ? 'bg-amber-500/25 text-amber-200 border border-amber-400/40'
                            : gotItRight
                            ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/40'
                            : gotItWrong
                            ? 'bg-rose-500/25 text-rose-200 border border-rose-400/40'
                            : 'bg-emerald-500/20 text-emerald-200'
                        }`}
                      >
                        {popupPoll.status === 'active'
                          ? isExpired
                            ? 'Time Up'
                            : 'Live Poll'
                          : gotItRight
                          ? 'Correct!'
                          : gotItWrong
                          ? 'Wrong Answer'
                          : 'Result'}
                      </span>
                      {popupPoll.status === 'active' && remainingSec !== null ? (
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                            remainingSec <= 5
                              ? 'bg-rose-500/25 text-rose-200'
                              : 'bg-white/10 text-slate-200'
                          }`}
                        >
                          <Clock className="w-2.5 h-2.5" />
                          {remainingSec}s
                        </span>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      onClick={() => setDismissedPollKeys((prev) => ({ ...prev, [dismissKey]: true }))}
                      aria-label="Close poll popup"
                      className="w-6 h-6 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <p
                    dir="ltr"
                    style={{ direction: 'ltr', unicodeBidi: 'plaintext', textAlign: 'left' }}
                    className="text-xs sm:text-sm font-bold text-white leading-snug mb-2.5"
                  >
                    {popupPoll.question}
                  </p>

                  <div className="space-y-1.5" dir="ltr">
                    {popupPoll.options.map((opt, optIdx) => {
                      const popupCorrectIds =
                        popupPoll.correctOptionIds && popupPoll.correctOptionIds.length > 0
                          ? popupPoll.correctOptionIds
                          : popupPoll.correctOptionId
                          ? [popupPoll.correctOptionId]
                          : [];
                      const count = Object.values(responses).filter((v) =>
                        popupPoll.pollType === 'multiple'
                          ? String(v || '').split(',').includes(opt.id)
                          : v === opt.id
                      ).length;
                      const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
                      const selected =
                        popupPoll.pollType === 'multiple'
                          ? String(myVote || '').split(',').includes(opt.id)
                          : myVote === opt.id;
                      const isCorrectOpt = popupCorrectIds.includes(opt.id);
                      const showGreen = isRevealed && isCorrectOpt;
                      const showRed = isRevealed && selected && !isCorrectOpt;

                      return (
                        <button
                          key={`${popupPoll.id}-pop-${opt.id || 'opt'}-${optIdx}`}
                          type="button"
                          dir="ltr"
                          disabled={popupPoll.status === 'ended' || isExpired}
                          onClick={() => handleVotePoll(popupPoll, opt.id)}
                          className={`relative w-full overflow-hidden text-left px-3 py-2 rounded-xl border text-xs font-semibold transition-all disabled:opacity-70 ${
                            showGreen
                              ? 'bg-gradient-to-r from-emerald-500 to-green-600 border-emerald-300 text-white shadow-lg shadow-emerald-950/60'
                              : showRed
                              ? 'bg-gradient-to-r from-rose-500 to-red-600 border-rose-300 text-white shadow-lg shadow-rose-950/60'
                              : selected
                              ? 'bg-blue-600/30 border-blue-400/75 text-white'
                              : 'bg-white/[0.06] border-white/15 text-slate-100 hover:bg-white/[0.14]'
                          }`}
                        >
                          {isRevealed && !showGreen && !showRed ? (
                            <div
                              className="absolute inset-y-0 left-0 bg-white/10 transition-all duration-300"
                              style={{ width: `${pct}%` }}
                            />
                          ) : null}
                          <div className="relative flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 min-w-0">
                              {showGreen ? (
                                <CheckCircle2 className="w-4 h-4 shrink-0 text-white" />
                              ) : showRed ? (
                                <XCircle className="w-4 h-4 shrink-0 text-white" />
                              ) : null}
                              <span
                                dir="ltr"
                                style={{ direction: 'ltr', unicodeBidi: 'plaintext', textAlign: 'left' }}
                                className="truncate"
                              >
                                {opt.text}
                              </span>
                            </span>
                            {isRevealed ? (
                              <span className="tabular-nums text-[10px] opacity-90 shrink-0">{pct}%</span>
                            ) : selected ? (
                              <span className="text-[10px] text-blue-200 font-bold shrink-0">Picked</span>
                            ) : null}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {popupPoll.status === 'active' ? (
                    <p className="mt-2 text-[11px] text-slate-300">
                      {isExpired
                        ? 'Time is up — waiting for teacher to reveal result.'
                        : myVote
                        ? 'Submitted! Waiting for teacher to reveal result...'
                        : 'Tap an option to submit your answer.'}
                    </p>
                  ) : (
                    <div className="mt-2.5 space-y-2">
                      {isRevealed ? (() => {
                        const cIds =
                          popupPoll.correctOptionIds && popupPoll.correctOptionIds.length > 0
                            ? popupPoll.correctOptionIds
                            : popupPoll.correctOptionId
                            ? [popupPoll.correctOptionId]
                            : [];
                        const meta = popupPoll.responseMeta || {};
                        const winners = Object.entries(responses)
                          .filter(([, rawVal]) => {
                            if (!rawVal) return false;
                            const picked = popupPoll.pollType === 'multiple' ? String(rawVal).split(',').filter(Boolean) : [String(rawVal)];
                            return picked.length === cIds.length && cIds.every((id) => picked.includes(id));
                          })
                          .map(([uid]) => {
                            const m = meta[uid];
                            const part = participants.find((pt) => pt.userId === uid);
                            return {
                              uid,
                              name:
                                m?.name ||
                                part?.displayName ||
                                (uid === currentUid ? currentDisplayName : `Student ${uid.slice(0, 5)}`),
                              timeMs: m && Number.isFinite(m.timeMs) && m.timeMs > 0 ? m.timeMs : Number.POSITIVE_INFINITY,
                            };
                          })
                          .sort((a, b) => a.timeMs - b.timeMs)
                          .slice(0, 10);
                        if (winners.length === 0) return null;
                        return (
                          <div className="rounded-xl bg-black/35 border border-emerald-400/25 p-2 space-y-1">
                            <p className="text-[10px] font-bold text-amber-200 flex items-center gap-1">
                              <Star className="w-3 h-3 fill-amber-300 text-amber-300" />
                              Top 10 Fastest
                            </p>
                            <div className="space-y-0.5 max-h-28 overflow-y-auto pr-0.5">
                              {winners.map((w, idx) => (
                                <div
                                  key={w.uid}
                                  className={`flex items-center justify-between gap-2 px-1.5 py-0.5 rounded text-[10px] ${
                                    w.uid === currentUid ? 'bg-blue-600/35 text-white font-bold' : 'text-slate-200'
                                  }`}
                                >
                                  <span className="truncate flex items-center gap-1 min-w-0">
                                    <span className="font-black text-amber-300 tabular-nums w-4 shrink-0">#{idx + 1}</span>
                                    <span className="truncate">{w.name}{w.uid === currentUid ? ' (You)' : ''}</span>
                                  </span>
                                  <span className="tabular-nums font-bold text-sky-300 shrink-0">
                                    {Number.isFinite(w.timeMs) ? `${(w.timeMs / 1000).toFixed(1)}s` : '—'}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        );
                      })() : null}
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-slate-300 tabular-nums">
                          {totalVotes} vote{totalVotes === 1 ? '' : 's'}
                        </span>
                        <button
                          type="button"
                          onClick={() => setDismissedPollKeys((prev) => ({ ...prev, [dismissKey]: true }))}
                          className="px-3 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-[11px] font-bold text-white cursor-pointer"
                        >
                          Got it
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>

          {/* Teacher-Only Rolling Live DVR Bar (Students use the integrated YouTube-style scrubber inside LiveStudentDock!) */}
          {isTeacher && (
            <LiveDvrBar
              visible={dvrBarVisible && (chromeVisible || isPortraitSplitOpen)}
              isBehindLive={dvrBehindLive}
              isPaused={dvrPaused}
              playbackSpeed={dvrSpeed}
              oldestTs={dvrBounds.oldest}
              newestTs={dvrBounds.newest}
              cursorTs={dvrCursorTs}
              bufferedCount={dvrBounds.count}
              gaps={dvrGaps}
              hasAudio={dvrHasAudio}
              resumePromptMs={dvrResumePromptMs}
              compactOffset={isPortraitSplitOpen}
              onTogglePause={handleDvrTogglePause}
              onSeekOffsetSeconds={handleDvrSeekOffsetSeconds}
              onSeekTs={handleDvrSeekTs}
              onStartFromBeginning={handleDvrStartFromBeginning}
              onResumeSavedProgress={handleDvrResumeSavedProgress}
              onDismissResumePrompt={() => setDvrResumePromptMs(null)}
              onCycleSpeed={handleDvrCycleSpeed}
              onGoLive={handleDvrGoLive}
              onClose={() => setDvrBarVisible(false)}
            />
          )}

          {/* FLOATING AUTO-HIDING BOTTOM CONTROL DOCK (No swipe-up gestures; dedicated teacher & student bars) */}
          <footer
            data-no-autohide
            className={`absolute bottom-0 inset-x-0 pb-safe px-2 sm:px-3.5 pb-2 sm:pb-2.5 pt-2 z-30 transition-all duration-150 items-center justify-center pointer-events-none ${
              isPortraitSplitOpen
                ? 'hidden'
                : chromeVisible
                ? 'flex translate-y-0 opacity-100'
                : 'flex translate-y-full opacity-0'
            }`}
          >
            {!isTeacher ? (
              <LiveStudentDock
                dvrEnabled={classroomData.dvrEnabled !== false}
                isBehindLive={dvrBehindLive}
                isPaused={dvrPaused}
                playbackSpeed={dvrSpeed}
                oldestTs={dvrBounds.oldest}
                newestTs={dvrBounds.newest}
                cursorTs={dvrCursorTs}
                bufferedCount={dvrBounds.count}
                gaps={dvrGaps}
                resumePromptMs={dvrResumePromptMs}
                teacherAudioMuted={teacherAudioMuted}
                teacherAudioVolume={teacherAudioVolume}
                activeDrawer={activeDrawer}
                chatMinimized={chatMinimized}
                unreadChatCount={unreadChatCount}
                pendingQuestionsCount={pendingQuestions.length}
                activePollsCount={activePollsCount}
                reactionsEnabled={classroomData.reactionsEnabled !== false}
                onTogglePause={() => {
                  handleDvrTogglePause();
                  triggerPlayerFlash(dvrPaused ? 'Playing' : 'Paused', 'center');
                }}
                onSeekOffsetSeconds={(sec) => {
                  handleDvrSeekOffsetSeconds(sec);
                  triggerPlayerFlash(sec < 0 ? `${sec}s` : `+${sec}s`, sec < 0 ? 'left' : 'right');
                }}
                onSeekTs={handleDvrSeekTs}
                onCycleSpeed={handleDvrCycleSpeed}
                onGoLive={handleDvrGoLive}
                onResumeSavedProgress={handleDvrResumeSavedProgress}
                onDismissResumePrompt={() => setDvrResumePromptMs(null)}
                onToggleMute={() => {
                  setTeacherAudioMuted((m) => {
                    const next = !m;
                    if (!next) unlockAllStudentAudio();
                    triggerPlayerFlash(next ? 'Muted' : 'Sound On', 'center');
                    return next;
                  });
                }}
                onVolumeChange={(nextVol) => {
                  const clamped = Math.round(Math.max(0, Math.min(1, nextVol)) * 100) / 100;
                  setTeacherAudioVolume(clamped);
                  setTeacherAudioMuted(clamped === 0);
                  if (clamped > 0) unlockAllStudentAudio();
                }}
                isFullscreen={isFullscreen}
                onToggleFullscreen={() => void handleToggleFullscreen()}
                onToggleChat={() => {
                  if (activeDrawer === 'chat' && !chatMinimized) {
                    setActiveDrawer(null);
                  } else {
                    setChatMinimized(false);
                    setActiveDrawer('chat');
                  }
                }}
                onToggleDoubts={() => {
                  setActiveDrawer(activeDrawer === 'qa' ? null : 'qa');
                }}
                onTogglePolls={() => {
                  setActiveDrawer(activeDrawer === 'polls' ? null : 'polls');
                }}
                onOpenReactions={() => {
                  setIsReactionsOpen(true);
                }}
                onOpenSettings={() => {
                  setIsSettingsOpen(true);
                }}
              />
            ) : (
              /* Dedicated Single-Row Professional Teacher Toolbar (Zero swipe-up panel, every tool 1-tap!) */
              <div className="pointer-events-auto flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1.5 max-w-full overflow-x-auto scrollbar-none rounded-2xl bg-[#080f1e]/94 border border-white/15 shadow-[0_12px_36px_rgba(0,0,0,0.55)]">
                {/* Mic (with live speech activity ring so teacher immediately verifies audio capture) */}
                <button
                  type="button"
                  onClick={media.toggleMicrophone}
                  aria-label={media.microphoneEnabled ? 'Mute microphone' : 'Unmute microphone'}
                  title={
                    !media.canPublishAudio
                      ? 'Sign in again as Teacher to enable microphone'
                      : media.microphoneEnabled
                      ? media.localAudioLevel > 8
                        ? 'Mic Active (Voice Detected) — Tap to Mute'
                        : 'Mute Mic'
                      : 'Unmute Mic'
                  }
                  className={`relative shrink-0 w-9 h-9 rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
                    !media.canPublishAudio
                      ? 'bg-amber-600/80 hover:bg-amber-500 text-white ring-2 ring-amber-300/60'
                      : media.microphoneEnabled
                      ? media.localAudioLevel > 8
                        ? 'bg-emerald-600 hover:bg-emerald-500 text-white ring-2 ring-emerald-300/80 shadow-[0_0_14px_rgba(16,185,129,0.55)]'
                        : 'bg-white/[0.12] hover:bg-white/[0.2] text-white'
                      : 'bg-rose-600 hover:bg-rose-500 text-white'
                  }`}
                >
                  {media.microphoneEnabled ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                  {media.microphoneEnabled && media.localAudioLevel > 8 ? (
                    <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-300 border border-[#080f1e]" />
                  ) : null}
                </button>

                {/* Camera */}
                <button
                  type="button"
                  onClick={media.toggleCamera}
                  aria-label={media.cameraEnabled ? 'Turn off camera' : 'Turn on camera'}
                  title={media.cameraEnabled ? 'Camera Off' : 'Camera On'}
                  className={`shrink-0 w-9 h-9 rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
                    media.cameraEnabled
                      ? 'bg-white/[0.12] hover:bg-white/[0.2] text-white'
                      : 'bg-rose-600 hover:bg-rose-500 text-white'
                  }`}
                >
                  {media.cameraEnabled ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
                </button>

                {/* Whiteboard */}
                <button
                  type="button"
                  onClick={() => handleSwitchTeachingMode(teachingMode === 'whiteboard' ? 'camera' : 'whiteboard')}
                  aria-label="Toggle whiteboard"
                  title={teachingMode === 'whiteboard' ? 'Switch to Camera' : 'Open Whiteboard'}
                  className={`shrink-0 h-9 px-2.5 rounded-full flex items-center gap-1.5 text-[11px] font-bold transition-all active:scale-95 cursor-pointer ${
                    teachingMode === 'whiteboard'
                      ? 'bg-blue-600 text-white'
                      : 'bg-white/[0.12] hover:bg-white/[0.2] text-white'
                  }`}
                >
                  <PenTool className="w-3.5 h-3.5" />
                  <span className="hidden lg:inline">Board</span>
                </button>

                {/* Screen Share */}
                <button
                  type="button"
                  onClick={media.toggleScreenShare}
                  aria-label={media.screenShareEnabled ? 'Stop screen share' : 'Share screen'}
                  title={media.screenShareEnabled ? 'Stop Sharing' : 'Share Screen'}
                  className={`shrink-0 w-9 h-9 rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
                    media.screenShareEnabled
                      ? 'bg-blue-600 text-white'
                      : 'bg-white/[0.12] hover:bg-white/[0.2] text-white'
                  }`}
                >
                  <Monitor className="w-4 h-4" />
                </button>

                {/* Record */}
                <button
                  type="button"
                  onClick={handleToggleRecording}
                  aria-label={recordingStatus === 'RECORDING' ? 'Stop recording' : 'Start recording'}
                  title={recordingStatus === 'RECORDING' ? `Stop REC (${formatDuration(recordingSeconds)})` : 'Record Class'}
                  className={`shrink-0 h-9 px-2.5 rounded-full flex items-center gap-1 text-[11px] font-bold transition-all active:scale-95 cursor-pointer ${
                    recordingStatus === 'RECORDING'
                      ? 'bg-rose-600 text-white'
                      : 'bg-white/[0.12] hover:bg-white/[0.2] text-white'
                  }`}
                >
                  {recordingStatus === 'RECORDING' ? (
                    <>
                      <Square className="w-3 h-3 fill-current" />
                      <span className="tabular-nums">{formatDuration(recordingSeconds)}</span>
                    </>
                  ) : (
                    <>
                      <Circle className="w-3.5 h-3.5 text-rose-400 fill-rose-400" />
                      <span className="hidden xl:inline">Rec</span>
                    </>
                  )}
                </button>

                <div className="shrink-0 w-px h-5 bg-white/15 mx-0.5" />

                {/* Chat */}
                <button
                  type="button"
                  onClick={() => {
                    if (activeDrawer === 'chat' && !chatMinimized) {
                      setActiveDrawer(null);
                    } else {
                      setChatMinimized(false);
                      setActiveDrawer('chat');
                    }
                  }}
                  aria-label="Open chat"
                  title="Class Chat"
                  className={`relative shrink-0 h-9 px-2.5 rounded-full flex items-center gap-1 text-[11px] font-bold transition-all active:scale-95 cursor-pointer ${
                    activeDrawer === 'chat' && !chatMinimized
                      ? 'bg-blue-600 text-white'
                      : 'bg-white/[0.12] hover:bg-white/[0.2] text-white'
                  }`}
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">Chat</span>
                  {unreadChatCount > 0 ? (
                    <span className="absolute -top-0.5 -right-0.5 min-w-[15px] h-[15px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center">
                      {unreadChatCount > 99 ? '99+' : unreadChatCount}
                    </span>
                  ) : null}
                </button>

                {/* Doubts */}
                <button
                  type="button"
                  onClick={() => {
                    setActiveDrawer(activeDrawer === 'qa' ? null : 'qa');
                  }}
                  aria-label="Open doubts"
                  title="Student Doubts"
                  className={`relative shrink-0 h-9 px-2.5 rounded-full flex items-center gap-1 text-[11px] font-bold transition-all active:scale-95 cursor-pointer ${
                    activeDrawer === 'qa'
                      ? 'bg-blue-600 text-white'
                      : 'bg-white/[0.12] hover:bg-white/[0.2] text-white'
                  }`}
                >
                  <HelpCircle className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">Doubts</span>
                  {pendingQuestions.length > 0 ? (
                    <span className="absolute -top-0.5 -right-0.5 min-w-[15px] h-[15px] px-1 rounded-full bg-amber-400 text-slate-950 text-[9px] font-black flex items-center justify-center">
                      {pendingQuestions.length > 99 ? '99+' : pendingQuestions.length}
                    </span>
                  ) : null}
                </button>

                {/* Polls */}
                <button
                  type="button"
                  onClick={() => {
                    if (activeDrawer === 'polls') {
                      setActiveDrawer(null);
                    } else {
                      setActiveDrawer('polls');
                      if (activePollsCount === 0) {
                        setEditingPoll(null);
                        setIsCreatingPoll(true);
                      }
                    }
                  }}
                  aria-label="Open polls"
                  title="Live Polls"
                  className={`relative shrink-0 h-9 px-2.5 rounded-full flex items-center gap-1 text-[11px] font-bold transition-all active:scale-95 cursor-pointer ${
                    activeDrawer === 'polls' || activePollsCount > 0
                      ? 'bg-indigo-600 text-white'
                      : 'bg-white/[0.12] hover:bg-white/[0.2] text-white'
                  }`}
                >
                  <BarChart2 className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">Poll</span>
                  {activePollsCount > 0 ? (
                    <span className="absolute -top-0.5 -right-0.5 min-w-[15px] h-[15px] px-1 rounded-full bg-emerald-400 text-slate-950 text-[9px] font-black flex items-center justify-center">
                      {activePollsCount}
                    </span>
                  ) : null}
                </button>

                {/* Reactions */}
                <button
                  type="button"
                  onClick={() => setIsReactionsOpen(true)}
                  aria-label="Reactions and feedback"
                  title={classroomData.reactionsEnabled === false ? 'Reactions paused' : 'Reactions & Feedback'}
                  className={`shrink-0 w-9 h-9 rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
                    classroomData.reactionsEnabled === false
                      ? 'bg-white/[0.04] text-slate-500 border border-white/10'
                      : 'bg-white/[0.12] hover:bg-white/[0.2] text-white'
                  }`}
                >
                  <SmilePlus className="w-4 h-4" />
                </button>

                {/* Participants & Attendance (Teacher Only) */}
                <button
                  type="button"
                  onClick={() => setActiveDrawer(activeDrawer === 'participants' ? null : 'participants')}
                  aria-label="Participants and attendance"
                  title="Participants & Attendance"
                  className={`shrink-0 h-9 px-2.5 rounded-full flex items-center gap-1 text-[11px] font-bold tabular-nums transition-all active:scale-95 cursor-pointer ${
                    activeDrawer === 'participants'
                      ? 'bg-blue-600 text-white'
                      : 'bg-white/[0.12] hover:bg-white/[0.2] text-white'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>{participantCount}</span>
                </button>

                {/* Settings */}
                <button
                  type="button"
                  onClick={() => setIsSettingsOpen(true)}
                  aria-label="Classroom settings"
                  title="Settings"
                  className="shrink-0 w-9 h-9 rounded-full bg-white/[0.12] hover:bg-white/[0.2] text-white flex items-center justify-center transition-all active:scale-95 cursor-pointer"
                >
                  <Settings className="w-4 h-4" />
                </button>
              </div>
            )}
          </footer>
        </main>

        {/* SPACIOUS FULL-HEIGHT RIGHT-SIDE SIDEBAR (Desktop / Landscape — stage shrinks smoothly alongside!) */}
        {activeDrawer && isSideDrawerLayout && !(activeDrawer === 'chat' && chatMinimized) ? (
          <aside
            data-no-autohide
            className="relative h-full shrink-0 w-[330px] md:w-[360px] lg:w-[400px] xl:w-[430px] bg-[#0a1120] border-l border-white/12 shadow-2xl z-30 flex flex-col overflow-hidden"
          >
            {/* Clean 4-tab switcher header (File & Shrink buttons removed for maximum clarity) */}
            <div className="px-2.5 pt-2.5 pb-2 border-b border-white/[0.08] flex items-center justify-between gap-2 shrink-0 bg-[#080e1a]">
              <div className={`grid gap-1 flex-1 min-w-0 p-0.5 rounded-xl bg-black/40 border border-white/[0.06] ${isTeacher ? 'grid-cols-4' : 'grid-cols-3'}`}>
                {(
                  [
                    { id: 'chat' as DrawerTab, label: 'Chat', badge: unreadChatCount },
                    { id: 'qa' as DrawerTab, label: 'Doubts', badge: pendingQuestions.length },
                    { id: 'polls' as DrawerTab, label: 'Polls', badge: activePollsCount },
                    ...(isTeacher ? [{ id: 'participants' as DrawerTab, label: 'People', badge: participantCount }] : []),
                  ]
                ).map((tab) => {
                  const isActive = activeDrawer === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        setChatMinimized(false);
                        setActiveDrawer(tab.id);
                      }}
                      className={`relative h-8 px-1.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition cursor-pointer whitespace-nowrap ${
                        isActive
                          ? 'bg-blue-600 text-white shadow-sm'
                          : 'text-slate-400 hover:text-white hover:bg-white/[0.06]'
                      }`}
                    >
                      <span className="truncate">{tab.label}</span>
                      {tab.badge > 0 ? (
                        <span
                          className={`px-1 min-w-[16px] h-[16px] rounded-full text-[9px] font-bold flex items-center justify-center tabular-nums ${
                            isActive ? 'bg-white/25 text-white' : 'bg-white/12 text-slate-200'
                          }`}
                        >
                          {tab.badge > 99 ? '99+' : tab.badge}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() => {
                  setChatMinimized(false);
                  setActiveDrawer(null);
                }}
                aria-label="Close panel"
                className="w-8 h-8 rounded-xl bg-white/[0.08] hover:bg-rose-500/25 flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4 text-slate-200" />
              </button>
            </div>

            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">{renderDrawerBody()}</div>
          </aside>
        ) : null}

        {/* PORTRAIT MOBILE DOCKED BOTTOM PANEL (No overlay blocking stage — video/board stays fully visible on top!) */}
        {activeDrawer && !isSideDrawerLayout && !(activeDrawer === 'chat' && chatMinimized) ? (
          <aside
            data-no-autohide
            className="flex-1 min-h-0 w-full bg-[#0a1120] border-t border-white/12 flex flex-col overflow-hidden z-30 pb-safe"
          >
            <div className="px-2.5 pt-2 pb-1.5 border-b border-white/[0.08] flex items-center justify-between shrink-0 gap-2 bg-[#080e1a]">
              <div className={`grid gap-1 flex-1 min-w-0 p-0.5 rounded-xl bg-black/40 border border-white/[0.06] ${isTeacher ? 'grid-cols-4' : 'grid-cols-3'}`}>
                {(
                  [
                    { id: 'chat' as DrawerTab, label: 'Chat', badge: unreadChatCount },
                    { id: 'qa' as DrawerTab, label: 'Doubts', badge: pendingQuestions.length },
                    { id: 'polls' as DrawerTab, label: 'Polls', badge: activePollsCount },
                    ...(isTeacher ? [{ id: 'participants' as DrawerTab, label: 'People', badge: participantCount }] : []),
                  ]
                ).map((tab) => {
                  const isActive = activeDrawer === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        setChatMinimized(false);
                        setActiveDrawer(tab.id);
                      }}
                      className={`relative h-8 rounded-lg text-[11px] font-bold transition whitespace-nowrap flex items-center justify-center gap-1 cursor-pointer ${
                        isActive
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      <span>{tab.label}</span>
                      {tab.badge > 0 ? (
                        <span
                          className={`px-1 min-w-[15px] h-[15px] rounded-full text-[9px] font-bold flex items-center justify-center tabular-nums ${
                            isActive ? 'bg-white/25 text-white' : 'bg-white/12 text-slate-200'
                          }`}
                        >
                          {tab.badge > 99 ? '99+' : tab.badge}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() => {
                  setChatMinimized(false);
                  setActiveDrawer(null);
                }}
                aria-label="Close panel"
                className="w-8 h-8 rounded-xl bg-white/[0.08] hover:bg-rose-500/25 flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4 text-slate-200" />
              </button>
            </div>
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">{renderDrawerBody()}</div>
          </aside>
        ) : null}
      </div>

      {/* Hidden teacher file/image uploader shared by Teach menu & Resources drawer */}
      {isTeacher ? (
        <input
          ref={liveFileInputRef}
          type="file"
          accept="image/*,.pdf,.doc,.docx,.ppt,.pptx,.txt,.csv"
          className="hidden"
          onChange={handleUploadLiveResource}
        />
      ) : null}

      {/* REACTIONS PICKER SHEET (with Teacher Understanding Feedback Summary — exact 5 reactions) */}
      {isReactionsOpen ? (
        <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center p-4" data-no-autohide>
          <div className="absolute inset-0 bg-black/55" onClick={() => setIsReactionsOpen(false)} />
          <div className="relative w-full max-w-sm rounded-3xl bg-[#0e1627] border border-white/14 p-5 shadow-2xl space-y-3.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <SmilePlus className="w-4 h-4 text-blue-300" />
                {isTeacher ? 'Reactions & Feedback' : 'Send Reaction'}
              </h3>
              <button
                type="button"
                onClick={() => setIsReactionsOpen(false)}
                className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isTeacher ? (
              <div className="p-3 rounded-2xl bg-white/[0.05] border border-white/10 space-y-2.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                  Understanding Feedback
                </p>
                <div className="grid grid-cols-5 gap-1.5 text-center">
                  {REACTION_OPTIONS.map((opt) => (
                    <div key={opt.emoji} className="p-1.5 rounded-xl bg-white/[0.06] border border-white/10">
                      <div className="text-base font-bold text-white tabular-nums">
                        {reactionCountsSession[opt.emoji] || 0}
                      </div>
                      <div className="text-sm leading-none mt-0.5">{opt.emoji}</div>
                      <div className="text-[8.5px] text-slate-300 truncate mt-0.5">{opt.label}</div>
                    </div>
                  ))}
                </div>
                <div className="flex items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={handleToggleReactionsEnabled}
                    className={`flex-1 h-8 rounded-xl border text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer ${
                      classroomData.reactionsEnabled === false
                        ? 'bg-amber-500/20 border-amber-400/40 text-amber-200'
                        : 'bg-white/[0.06] border-white/10 text-slate-200'
                    }`}
                  >
                    {classroomData.reactionsEnabled === false ? (
                      <>
                        <Play className="w-3 h-3" /> Enable Reactions
                      </>
                    ) : (
                      <>
                        <Pause className="w-3 h-3" /> Pause Reactions
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleClearReactions}
                    className="h-8 px-3 rounded-xl bg-rose-500/20 border border-rose-400/35 text-rose-200 text-[11px] font-semibold cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              </div>
            ) : classroomData.reactionsEnabled === false ? (
              <p className="text-xs text-amber-200 bg-amber-500/15 border border-amber-400/30 rounded-xl px-3 py-2">
                Reactions are temporarily paused by your teacher.
              </p>
            ) : null}

            <div className="grid grid-cols-5 gap-2">
              {REACTION_OPTIONS.map((r) => (
                <button
                  key={r.label}
                  type="button"
                  disabled={classroomData.reactionsEnabled === false}
                  onClick={() => handleSendReaction(r.emoji, r.label)}
                  className="min-h-[68px] rounded-2xl bg-white/[0.06] hover:bg-white/[0.14] disabled:opacity-35 disabled:pointer-events-none border border-white/[0.08] flex flex-col items-center justify-center gap-1 transition-transform active:scale-95 cursor-pointer"
                >
                  <span className="text-2xl leading-none">{r.emoji}</span>
                  <span className="text-[9px] font-medium text-slate-200 text-center leading-tight px-0.5">{r.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {/* CLEAN SETTINGS SHEET (Camera On/Off + Switch Camera + Video Quality only) */}
      {isSettingsOpen ? (
        <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center p-4" data-no-autohide>
          <div className="absolute inset-0 bg-black/55" onClick={() => setIsSettingsOpen(false)} />
          <div className="relative w-full max-w-sm max-h-[82dvh] overflow-y-auto rounded-3xl bg-[#0e1627] border border-white/10 p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">Settings</h3>
              <button
                type="button"
                onClick={() => setIsSettingsOpen(false)}
                className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {canControlOwnCamera ? (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={media.toggleCamera}
                  className={`h-12 px-3 rounded-2xl border text-xs font-bold flex items-center justify-center gap-2 cursor-pointer ${
                    media.cameraEnabled
                      ? 'bg-blue-600/30 border-blue-400/60 text-white'
                      : 'bg-rose-500/20 border-rose-400/40 text-rose-100'
                  }`}
                >
                  {media.cameraEnabled ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
                  {media.cameraEnabled ? 'Camera On' : 'Camera Off'}
                </button>
                <button
                  type="button"
                  onClick={media.switchCamera}
                  disabled={media.isSwitchingCamera || !media.canSwitchCamera}
                  className="h-12 px-3 rounded-2xl bg-white/[0.08] hover:bg-white/[0.15] border border-white/15 text-xs font-bold text-white flex items-center justify-center gap-2 disabled:opacity-40 cursor-pointer"
                >
                  <SwitchCamera className={`w-4 h-4 ${media.isSwitchingCamera ? 'animate-spin' : ''}`} />
                  {media.cameraFacingMode === 'environment' ? 'Front Cam' : 'Rear Cam'}
                </button>
              </div>
            ) : (
              <div className="p-3 rounded-2xl bg-white/[0.05] border border-white/10 text-xs text-slate-300 flex items-center gap-2">
                <Lock className="w-4 h-4 text-amber-300 shrink-0" />
                <span>Camera and microphone are controlled by the Teacher.</span>
              </div>
            )}

            {/* Video quality */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                <SlidersHorizontal className="w-3.5 h-3.5" /> Video Quality
              </label>
              <div className="grid grid-cols-2 gap-2">
                {QUALITY_ORDER.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => media.setVideoQualityPreset(q)}
                    className={`h-10 rounded-xl border text-xs font-semibold cursor-pointer ${
                      media.videoQuality === q
                        ? 'bg-blue-600/30 border-blue-400/60 text-white'
                        : 'bg-white/[0.05] border-white/10 text-slate-300'
                    }`}
                  >
                    {VIDEO_QUALITY_PRESETS[q].label}
                  </button>
                ))}
              </div>
            </div>

            {/* Audio & Volume Controls */}
            {!isTeacher ? (
              <div className="space-y-2.5 pt-2 border-t border-white/10">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                    {teacherAudioMuted || teacherAudioVolume === 0 ? (
                      <VolumeX className="w-3.5 h-3.5 text-rose-300" />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5 text-emerald-300" />
                    )}
                    Instructor Audio ({teacherAudioMuted ? 'Muted' : `${Math.round(teacherAudioVolume * 100)}%`})
                  </label>
                  <button
                    type="button"
                    onClick={() => setTeacherAudioMuted((m) => !m)}
                    className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-semibold text-white cursor-pointer"
                  >
                    {teacherAudioMuted ? 'Unmute' : 'Mute'}
                  </button>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={teacherAudioMuted ? 0 : teacherAudioVolume}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setTeacherAudioVolume(v);
                    if (v > 0 && teacherAudioMuted) setTeacherAudioMuted(false);
                  }}
                  aria-label="Instructor audio volume"
                  className="w-full accent-blue-500 cursor-pointer"
                />
                {media.devices.audioOutputs.length > 0 ? (
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-slate-400">Speaker / Output</label>
                    <select
                      value={media.audioOutputDevice}
                      onChange={(e) => media.setAudioOutput(e.target.value)}
                      className="w-full h-9 px-3 rounded-xl bg-white/[0.06] border border-white/15 text-xs text-white focus:outline-none focus:border-blue-400"
                    >
                      <option value="default" className="bg-[#0e1627]">Default Speaker</option>
                      {media.devices.audioOutputs.map((d, idx) => (
                        <option key={`${d.deviceId || 'out'}-${idx}`} value={d.deviceId} className="bg-[#0e1627]">
                          {d.label || `Speaker ${(d.deviceId || String(idx + 1)).slice(0, 6)}`}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}
                <div className="flex items-center justify-between pt-1">
                  <span className="text-[11px] text-slate-300">Low-Latency Relay Fallback</span>
                  <button
                    type="button"
                    onClick={() => setRelayForced((v) => !v)}
                    className={`px-3 py-1 rounded-full text-[11px] font-bold border cursor-pointer ${
                      relayForced
                        ? 'bg-amber-500/25 border-amber-400/50 text-amber-200'
                        : 'bg-white/[0.05] border-white/15 text-slate-300'
                    }`}
                  >
                    {relayForced ? 'On' : 'Auto'}
                  </button>
                </div>
              </div>
            ) : media.devices.audioInputs.length > 0 ? (
              <div className="space-y-1 pt-2 border-t border-white/10">
                <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                  <Mic className="w-3.5 h-3.5" /> Microphone Input
                </label>
                <select
                  value={media.selectedAudioInputId}
                  onChange={(e) => void media.setAudioInput(e.target.value)}
                  className="w-full h-9 px-3 rounded-xl bg-white/[0.06] border border-white/15 text-xs text-white focus:outline-none focus:border-blue-400"
                >
                  {media.devices.audioInputs.map((d, idx) => (
                    <option key={`${d.deviceId || 'in'}-${idx}`} value={d.deviceId} className="bg-[#0e1627]">
                      {d.label || `Microphone ${(d.deviceId || String(idx + 1)).slice(0, 6)}`}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
            {isTeacher ? (
              <div className="space-y-2 pt-2 border-t border-white/10">
                <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-sky-300" /> Classroom Controls
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleToggleChatEnabled}
                    className={`h-10 px-2.5 rounded-xl border text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                      classroomData.chatDisabled
                        ? 'bg-rose-500/20 border-rose-400/40 text-rose-200'
                        : 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                    }`}
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    {classroomData.chatDisabled ? 'Chat Off' : 'Chat On'}
                  </button>
                  <button
                    type="button"
                    onClick={handleToggleQuestionsEnabled}
                    className={`h-10 px-2.5 rounded-xl border text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                      classroomData.questionsEnabled === false
                        ? 'bg-rose-500/20 border-rose-400/40 text-rose-200'
                        : 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                    }`}
                  >
                    <HelpCircle className="w-3.5 h-3.5" />
                    {classroomData.questionsEnabled === false ? 'Doubts Off' : 'Doubts On'}
                  </button>
                  <button
                    type="button"
                    onClick={handleToggleReactionsEnabled}
                    className={`h-10 px-2.5 rounded-xl border text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                      classroomData.reactionsEnabled === false
                        ? 'bg-rose-500/20 border-rose-400/40 text-rose-200'
                        : 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                    }`}
                  >
                    <SmilePlus className="w-3.5 h-3.5" />
                    {classroomData.reactionsEnabled === false ? 'React Off' : 'React On'}
                  </button>
                  <button
                    type="button"
                    onClick={handleTogglePauseClass}
                    className={`h-10 px-2.5 rounded-xl border text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                      classroomData.isPaused
                        ? 'bg-amber-500/25 border-amber-400/45 text-amber-100'
                        : 'bg-white/[0.06] border-white/10 text-slate-200'
                    }`}
                  >
                    {classroomData.isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                    {classroomData.isPaused ? 'Resume Class' : 'Pause Class'}
                  </button>
                  <button
                    type="button"
                    onClick={handleToggleEntryLock}
                    className={`h-10 px-2.5 rounded-xl border text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                      classroomData.entryLocked
                        ? 'bg-amber-500/25 border-amber-400/45 text-amber-100'
                        : 'bg-white/[0.06] border-white/10 text-slate-200'
                    }`}
                  >
                    <Lock className="w-3.5 h-3.5" />
                    {classroomData.entryLocked ? 'Entry Locked' : 'Entry Open'}
                  </button>
                  <button
                    type="button"
                    onClick={handleToggleDvrEnabled}
                    className={`h-10 px-2.5 rounded-xl border text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                      classroomData.dvrEnabled === false
                        ? 'bg-white/[0.06] border-white/10 text-slate-300'
                        : 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                    }`}
                  >
                    <History className="w-3.5 h-3.5" />
                    {classroomData.dvrEnabled === false ? 'Rewind Off' : 'Rewind On'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsSettingsOpen(false);
                      setIsEndConfirmOpen(true);
                    }}
                    className="h-10 px-2.5 rounded-xl bg-rose-600/85 hover:bg-rose-500 border border-rose-400/40 text-white text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer col-span-2"
                  >
                    <PhoneOff className="w-3.5 h-3.5" />
                    End Class
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* CONNECTION INFO SHEET */}
      {isConnectionInfoOpen ? (
        <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/55" onClick={() => setIsConnectionInfoOpen(false)} />
          <div className="relative w-full max-w-sm rounded-3xl bg-[#0e1627] border border-white/10 p-5 shadow-2xl space-y-3.5">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">Connection Information</h3>
              <button
                type="button"
                onClick={() => setIsConnectionInfoOpen(false)}
                className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between py-2 border-b border-white/[0.07]">
                <span className="text-slate-400">Status</span>
                <span className="font-bold text-white">{media.connectionStats.state}</span>
              </div>
              <div className="flex justify-between py-2 border-b border-white/[0.07]">
                <span className="text-slate-400">Round-Trip Time</span>
                <span className="font-semibold text-white tabular-nums">
                  {media.connectionStats.rttMs !== null ? `${media.connectionStats.rttMs} ms` : 'Measuring / Local'}
                </span>
              </div>
              <div className="flex justify-between py-2 border-b border-white/[0.07]">
                <span className="text-slate-400">Packet Loss</span>
                <span className="font-semibold text-white tabular-nums">
                  {media.connectionStats.packetLossPct !== null
                    ? `${media.connectionStats.packetLossPct}%`
                    : '0%'}
                </span>
              </div>
              <div className="flex justify-between py-2 border-b border-white/[0.07]">
                <span className="text-slate-400">Jitter</span>
                <span className="font-semibold text-white tabular-nums">
                  {media.connectionStats.jitterMs !== null && media.connectionStats.jitterMs !== undefined
                    ? `${media.connectionStats.jitterMs} ms`
                    : '—'}
                </span>
              </div>
              <div className="flex justify-between py-2 border-b border-white/[0.07]">
                <span className="text-slate-400">Bitrate</span>
                <span className="font-semibold text-white tabular-nums">
                  {media.connectionStats.bitrateKbps !== null
                    ? `${media.connectionStats.bitrateKbps} kbps`
                    : '—'}
                </span>
              </div>
              <div className="flex justify-between py-2 border-b border-white/[0.07]">
                <span className="text-slate-400">Video Resolution</span>
                <span className="font-semibold text-white tabular-nums">
                  {media.connectionStats.resolution || '—'}
                </span>
              </div>
              <div className="flex justify-between py-2 border-b border-white/[0.07]">
                <span className="text-slate-400">Connected Peers</span>
                <span className="font-semibold text-white tabular-nums">
                  {media.connectionStats.activePeers}
                </span>
              </div>
              <div className="flex justify-between py-2 border-b border-white/[0.07]">
                <span className="text-slate-400">Room ID</span>
                <span className="font-mono text-[11px] text-slate-200 truncate max-w-[160px]">
                  {classroomData.mediaRoomId || classroomData.id}
                </span>
              </div>
              <div className="flex justify-between py-2 border-b border-white/[0.07]">
                <span className="text-slate-400">Transport</span>
                <span className="font-semibold text-emerald-300">
                  {media.transportMode === 'livekit'
                    ? 'LiveKit SFU (Built-in TURN)'
                    : isTeacher
                    ? relayPublishing
                      ? 'WebRTC + Relay Mirror'
                      : 'Direct WebRTC P2P'
                    : relayActive
                      ? 'EduNova Relay (NAT-Safe)'
                      : 'Direct WebRTC P2P'}
                </span>
              </div>
              <div className="flex justify-between py-2 border-b border-white/[0.07]">
                <span className="text-slate-400">NAT / Topology</span>
                <span className="font-semibold text-slate-200">
                  {media.transportMode === 'livekit'
                    ? 'LiveKit Auto TURN • Simulcast SFU'
                    : '6 STUN • Adaptive Star'}
                </span>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-slate-400">Engine</span>
                <span className="font-semibold text-blue-300">{media.connectionStats.engine}</span>
              </div>
            </div>
            {!isTeacher && media.transportMode !== 'livekit' ? (
              <button
                type="button"
                onClick={() => {
                  setRelayForced((prev) => !prev);
                  showToast(
                    !relayForced
                      ? 'Switched to NAT-Safe Relay Mode'
                      : 'Switched back to Auto Direct WebRTC',
                    'info'
                  );
                }}
                className={`w-full py-2.5 rounded-xl text-xs font-bold border transition-colors ${
                  relayForced
                    ? 'bg-amber-500/20 border-amber-400/40 text-amber-200'
                    : 'bg-white/[0.06] border-white/10 text-slate-200 hover:bg-white/[0.12]'
                }`}
              >
                {relayForced ? 'Switch to Auto WebRTC' : 'Force Relay Mode (Weak Network)'}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* END CLASS CONFIRMATION MODAL (Teacher Only) */}
      {isEndConfirmOpen && isTeacher ? (
        <div className="fixed inset-0 z-[85] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/65" onClick={() => setIsEndConfirmOpen(false)} />
          <div className="relative w-full max-w-sm rounded-3xl bg-[#0e1627] border border-white/10 p-6 text-center shadow-2xl">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-rose-500/20 border border-rose-400/35 text-rose-300 flex items-center justify-center mb-3.5">
              <PhoneOff className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-bold text-white">End Live Class?</h3>
            <p className="mt-1.5 text-xs text-slate-300 leading-relaxed">
              This will end the class for all students. If you only want to step out briefly, choose Leave Class instead.
            </p>
            <div className="mt-5 grid grid-cols-1 gap-2">
              <button
                type="button"
                onClick={handleConfirmEndClass}
                className="h-11 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold"
              >
                End Class for Everyone
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsEndConfirmOpen(false);
                  handleLeaveClass();
                }}
                className="h-11 rounded-2xl bg-white/10 hover:bg-white/15 text-white text-sm font-semibold"
              >
                Just Leave Class
              </button>
              <button
                type="button"
                onClick={() => setIsEndConfirmOpen(false)}
                className="h-10 rounded-2xl text-slate-400 hover:text-white text-xs font-semibold"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {media.livekitRoom ? (
        <RoomContext.Provider value={media.livekitRoom}>
          <RoomAudioRenderer
            room={media.livekitRoom}
            volume={isTeacher ? 1 : teacherAudioVolume}
            muted={isTeacher ? false : teacherAudioMuted || dvrBehindLive}
          />
        </RoomContext.Provider>
      ) : null}
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
