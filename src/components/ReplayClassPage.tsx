import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getSafeHref } from '../lib/safeUrl';
import {
  ArrowLeft,
  Calendar,
  Clock,
  ThumbsUp,
  Reply,
  Flag,
  Trash2,
  Pin,
  EyeOff,
  Eye,
  Send,
  FileText,
  ExternalLink,
  Download,
  Upload,
  Loader2,
  CheckCircle2,
  ClipboardList,
  AlertCircle,
  Video,
  VideoOff,
  History,
  MessageSquare,
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Volume1,
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  Settings,
  Check,
  ChevronRight,
  SkipBack,
  SkipForward,
  X,
  HardDriveDownload,
} from 'lucide-react';
import {
  getOfflineBlobUrl,
  isCacheApiSupported,
  isSavedOffline,
  removeOfflineItem,
  saveItemOffline,
} from '../lib/offlineVault';
import { addDoc, collection, doc, onSnapshot, updateDoc } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import type { LiveClass, LiveResource, Quiz, QuizAttempt, StudyMaterial } from '../types';
import { useAuth } from '../context/AuthContext';
import { matchesStudentClass } from '../lib/constants';
import { uploadMedia } from '../lib/storage';
import { StudyVideoPlayer } from './StudyVideoPlayer';
import { ReplayNotesAndChaptersPanel } from './ReplayNotesAndChaptersPanel';
import { HistoricalWhiteboardOverlay, type HistoricalWhiteboardSnapshot } from './HistoricalWhiteboardOverlay';
import {
  enterLiveFullscreenAndLandscape,
  exitLiveFullscreenAndLandscape,
  addFullscreenChangeListener,
  isNativeFullscreen,
} from '../lib/liveFullscreen';
import {
  buildReplayHeaders,
  formatRelativeTime,
  formatVideoTime,
  type QuizDraftRecord,
  type ReplayAuthContext,
  type ReplayCommentItem,
  type WatchProgressRecord,
} from '../lib/replayClient';

export interface ReplayClassPageProps {
  liveClass: LiveClass;
  relatedMaterials?: StudyMaterial[];
  assignedQuiz?: Quiz | null;
  quizAttempts?: QuizAttempt[];
  quizDraft?: QuizDraftRecord | null;
  onStartQuiz?: (quiz: Quiz) => void;
  onViewQuizResult?: (quiz: Quiz, attempt: QuizAttempt) => void;
  onOpenMaterial?: (material: StudyMaterial) => void;
  onWatchProgressUpdated?: (record: WatchProgressRecord) => void;
  onDeleteRecording?: (liveClass: LiveClass) => void;
  onDeleteClass?: (liveClass: LiveClass) => void;
  onClose: () => void;
}

type SortMode = 'newest' | 'oldest' | 'top';
type MobileTab = 'comments' | 'materials' | 'details';

export const ReplayClassPage: React.FC<ReplayClassPageProps> = ({
  liveClass,
  relatedMaterials = [],
  assignedQuiz = null,
  quizAttempts = [],
  quizDraft = null,
  onStartQuiz,
  onViewQuizResult,
  onOpenMaterial,
  onWatchProgressUpdated,
  onDeleteRecording,
  onDeleteClass,
  onClose,
}) => {
  const { currentUser, userProfile, role, sessionToken } = useAuth();
  const isModerator = role === 'teacher' || role === 'admin';
  const currentUid = currentUser?.uid || userProfile?.id || '';
  const currentName = userProfile?.displayName || currentUser?.displayName || (isModerator ? 'Instructor' : 'Student');
  const currentPhoto = userProfile?.photoURL || currentUser?.photoURL || null;

  const [classDoc, setClassDoc] = useState<LiveClass>(liveClass);
  useEffect(() => {
    setClassDoc(liveClass);
  }, [liveClass]);
  const [resources, setResources] = useState<LiveResource[]>([]);
  const rawVideoUrl = classDoc.recordingUrl || classDoc.videoUrl || '';
  const [savedOffline, setSavedOffline] = useState<boolean>(() => isSavedOffline('video', rawVideoUrl));
  const [savingOffline, setSavingOffline] = useState<boolean>(false);
  const [offlineProgress, setOfflineProgress] = useState<number>(0);
  const [offlineVideoSrc, setOfflineVideoSrc] = useState<string | null>(null);
  const [videoTimeSec, setVideoTimeSec] = useState<number>(0);

  useEffect(() => {
    let active = true;
    const saved = isSavedOffline('video', rawVideoUrl);
    setSavedOffline(saved);
    if (!saved || !rawVideoUrl) {
      setOfflineVideoSrc((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      return;
    }
    getOfflineBlobUrl(rawVideoUrl).then((blobUrl) => {
      if (!active) {
        if (blobUrl) URL.revokeObjectURL(blobUrl);
        return;
      }
      setOfflineVideoSrc((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return blobUrl;
      });
    });
    return () => {
      active = false;
    };
  }, [rawVideoUrl]);

  const handleToggleOfflineReplay = async () => {
    if (!rawVideoUrl || savingOffline) return;
    if (savedOffline) {
      await removeOfflineItem('video', rawVideoUrl);
      setSavedOffline(false);
      setOfflineVideoSrc((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      return;
    }
    setSavingOffline(true);
    setOfflineProgress(0);
    try {
      await saveItemOffline(
        {
          kind: 'video',
          url: rawVideoUrl,
          title: classDoc.title,
          subtitle: [classDoc.subjectName, classDoc.teacherName].filter(Boolean).join(' · '),
        },
        (pct) => setOfflineProgress(pct)
      );
      setSavedOffline(true);
      const blobUrl = await getOfflineBlobUrl(rawVideoUrl);
      if (blobUrl) setOfflineVideoSrc(blobUrl);
    } catch (err) {
      console.warn('Offline replay save failed:', err);
    } finally {
      setSavingOffline(false);
    }
  };
  const [mobileTab, setMobileTab] = useState<MobileTab>('comments');
  const [fullscreenDrawerTab, setFullscreenDrawerTab] = useState<MobileTab | null>(null);
  const [dvrQuality, setDvrQuality] = useState<'auto' | '240p' | '360p' | '480p' | '720p'>(() => {
    try {
      const saved = localStorage.getItem('edunova_player_quality_v1');
      if (saved === '720p' || saved === '480p' || saved === '360p' || saved === '240p' || saved === 'auto') {
        return saved as any;
      }
    } catch {}
    return 'auto';
  });
  const [dvrSettingsOpen, setDvrSettingsOpen] = useState<'none' | 'main' | 'speed' | 'quality'>('none');
  const [dvrAudioMuted, setDvrAudioMuted] = useState(false);
  const dvrAudioMutedRef = useRef(false);
  const [dvrAudioVolume, setDvrAudioVolume] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('edunova_player_volume'));
      if (Number.isFinite(saved) && saved >= 0 && saved <= 1) return saved;
    } catch {}
    return 1;
  });
  const dvrAudioVolumeRef = useRef(dvrAudioVolume);
  const [dvrAutoplayBlocked, setDvrAutoplayBlocked] = useState(false);
  const [dvrBuffering, setDvrBuffering] = useState(false);
  const [dvrError, setDvrError] = useState<string | null>(null);
  const [isDvrFullscreen, setIsDvrFullscreen] = useState(false);
  const [isDvrLandscape, setIsDvrLandscape] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth > window.innerHeight && window.innerWidth >= 560 : false
  );
  const [dvrChromeVisible, setDvrChromeVisible] = useState(true);
  const dvrHideTimerRef = useRef<number | null>(null);
  const [dvrHoverTime, setDvrHoverTime] = useState<number | null>(null);
  const [dvrHoverPct, setDvrHoverPct] = useState<number>(0);
  const [isDvrDragging, setIsDvrDragging] = useState(false);
  const isDvrScrubbingRef = useRef(false);
  const dvrScrubDebounceRef = useRef<number | null>(null);
  const dvrReqSeqRef = useRef(0);
  const dvrAbortRef = useRef<AbortController | null>(null);
  const dvrAudioUrlRef = useRef<string | null>(null);
  const dvrContainerRef = useRef<HTMLDivElement | null>(null);
  const [watchRecord, setWatchRecord] = useState<WatchProgressRecord | null>(null);

  // Server DVR replay fallback state (when class ended with DVR frames/WB/audio and no MP4/WebM yet)
  const [dvrMeta, setDvrMeta] = useState<{
    exists: boolean;
    oldestTs: number;
    newestTs: number;
    durationMs: number;
    hasAudio: boolean;
  } | null>(null);
  const [dvrPlaying, setDvrPlaying] = useState(false);
  const [dvrCursorTs, setDvrCursorTs] = useState(0);
  const [dvrSpeed, setDvrSpeed] = useState(1);
  const [dvrFrameUrl, setDvrFrameUrl] = useState<string | null>(null);
  const [dvrWbSnap, setDvrWbSnap] = useState<HistoricalWhiteboardSnapshot | null>(null);
  const [dvrChapters, setDvrChapters] = useState<Array<{ id: string; ts: number; label: string; type: string }>>([]);
  const [exportingBoardPdf, setExportingBoardPdf] = useState(false);
  const dvrAudioRef = useRef<HTMLAudioElement | null>(null);
  const dvrAudioBoundsRef = useRef<{ start: number; end: number }>({ start: 0, end: 0 });
  const dvrFrameUrlRef = useRef<string | null>(null);

  useEffect(() => {
    dvrAudioMutedRef.current = dvrAudioMuted;
    dvrAudioVolumeRef.current = dvrAudioVolume;
    if (dvrAudioRef.current) {
      dvrAudioRef.current.muted = dvrAudioMuted;
      dvrAudioRef.current.volume = Math.max(0, Math.min(1, dvrAudioVolume));
    }
  }, [dvrAudioMuted, dvrAudioVolume]);

  // Permanent Replay Comments state (separate from Live Chat)
  const [comments, setComments] = useState<ReplayCommentItem[]>([]);
  const [totalComments, setTotalComments] = useState(0);
  const [hasMoreComments, setHasMoreComments] = useState(false);
  const [commentsLoading, setCommentsLoading] = useState(true);
  const [commentsError, setCommentsError] = useState<string | null>(null);
  const [sortMode, setSortMode] = useState<SortMode>('newest');
  const [commentInput, setCommentInput] = useState('');
  const [replyingTo, setReplyingTo] = useState<ReplayCommentItem | null>(null);
  const [submittingComment, setSubmittingComment] = useState(false);
  const [commentFeedback, setCommentFeedback] = useState<string | null>(null);

  // Teacher media upload state
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const attachInputRef = useRef<HTMLInputElement | null>(null);
  const videoUploadRef = useRef<HTMLInputElement | null>(null);

  const authCtx = useMemo<ReplayAuthContext>(
    () => ({
      userId: currentUid,
      userName: currentName,
      userRole: role || 'student',
      userPhoto: currentPhoto,
      sessionToken,
    }),
    [currentUid, currentName, role, currentPhoto, sessionToken]
  );

  const commentsReqSeqRef = useRef(0);

  const resolveAuthWithToken = useCallback(async (): Promise<ReplayAuthContext> => {
    let token: string | null = null;
    if (currentUser?.getIdToken) {
      let timer: number | undefined;
      try {
        token = await Promise.race([
          currentUser.getIdToken(),
          new Promise<null>((resolve) => {
            timer = window.setTimeout(() => resolve(null), 3000);
          }),
        ]);
      } catch {
        token = null;
      } finally {
        if (timer) window.clearTimeout(timer);
      }
    }
    return { ...authCtx, token };
  }, [authCtx, currentUser]);

  // Listen to live class doc & attached class resources
  useEffect(() => {
    if (!liveClass.id) return;
    const unsubClass = onSnapshot(
      doc(db, 'liveClasses', liveClass.id),
      (snap) => {
        if (snap.exists()) setClassDoc({ id: snap.id, ...(snap.data() as any) });
      },
      () => {}
    );
    const unsubRes = onSnapshot(
      collection(db, 'liveClasses', liveClass.id, 'resources'),
      (snap) => {
        const list: LiveResource[] = [];
        snap.forEach((d) => list.push({ id: d.id, ...(d.data() as any) }));
        setResources(list);
      },
      () => {}
    );
    return () => {
      unsubClass();
      unsubRes();
    };
  }, [liveClass.id]);

  // Check if disk-backed DVR replay exists when no direct recordingUrl is present
  useEffect(() => {
    if (!liveClass.id || classDoc.recordingUrl || classDoc.videoUrl) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/live/dvr/${encodeURIComponent(liveClass.id)}/manifest?lite=1`, {
          cache: 'no-store',
        });
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (cancelled) return;
        if (data?.exists && (Number(data.frameCount || 0) > 0 || Number(data.wbCount || 0) > 0)) {
          const oldestTs = Number(data.oldestTs || data.startedAtTs || 0);
          const newestTs = Number(data.newestTs || oldestTs);
          setDvrMeta({
            exists: true,
            oldestTs,
            newestTs,
            durationMs: Math.max(0, newestTs - oldestTs),
            hasAudio: Number(data.audioCount || 0) > 0,
          });
          setDvrCursorTs(oldestTs);
          // Load real timestamped chapter events (board pages, mode switches, announcements)
          try {
            const evRes = await fetch(`/api/live/dvr/${encodeURIComponent(liveClass.id)}/events`, {
              cache: 'no-store',
            });
            if (evRes.ok && !cancelled) {
              const evData = await evRes.json();
              const rawEvents: any[] = Array.isArray(evData?.events) ? evData.events : [];
              const chapters = rawEvents
                .filter((ev) => ['page', 'mode', 'announcement', 'poll'].includes(String(ev?.type || '')))
                .slice(0, 24)
                .map((ev, idx) => ({
                  id: String(ev.id || `ch_${idx}`),
                  ts: Number(ev.ts || oldestTs),
                  label: String(ev.summary || ev.type || `Chapter ${idx + 1}`).slice(0, 48),
                  type: String(ev.type || 'page'),
                }))
                .filter((c) => Number.isFinite(c.ts) && c.ts >= oldestTs);
              setDvrChapters(chapters);
            }
          } catch {}
        } else {
          setDvrMeta({ exists: false, oldestTs: 0, newestTs: 0, durationMs: 0, hasAudio: false });
          setDvrChapters([]);
        }
      } catch {}
    })();
    return () => {
      cancelled = true;
    };
  }, [liveClass.id, classDoc.recordingUrl, classDoc.videoUrl]);

  // Safe HTML escaper for printable Board PDF export
  const escapeHtml = (input: string) =>
    input
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  // Export recorded whiteboard pages to a clean printable PDF document via hidden iframe
  const handleExportBoardPdf = useCallback(async () => {
    if (!dvrMeta?.exists || exportingBoardPdf) return;
    setExportingBoardPdf(true);
    try {
      const cid = encodeURIComponent(liveClass.id);
      const sampleTs = dvrChapters.length > 0
        ? Array.from(new Set([dvrMeta.oldestTs, ...dvrChapters.map((c) => c.ts), dvrMeta.newestTs]))
        : [dvrMeta.newestTs];
      let pagesToPrint: any[] = [];
      for (const ts of sampleTs.slice(-12)) {
        const res = await fetch(`/api/live/dvr/${cid}/whiteboard?ts=${Math.round(ts)}`);
        if (res.ok) {
          const data = await res.json();
          if (data?.exists && Array.isArray(data?.snapshot?.pages) && data.snapshot.pages.length > pagesToPrint.length) {
            pagesToPrint = data.snapshot.pages;
          }
        }
      }
      if (pagesToPrint.length === 0 && dvrWbSnap?.pages?.length) {
        pagesToPrint = dvrWbSnap.pages;
      }
      if (pagesToPrint.length === 0) {
        setExportingBoardPdf(false);
        return;
      }

      const sectionsHtml = pagesToPrint
        .map((pg: any, idx: number) => {
          const notes = Array.isArray(pg?.elements)
            ? pg.elements
                .filter((el: any) => (el?.tool === 'text' || el?.tool === 'note') && el?.text)
                .map((el: any) => `<li>${escapeHtml(String(el.text))}</li>`)
                .join('')
            : '';
          const strokeCount = Array.isArray(pg?.elements)
            ? pg.elements.filter((el: any) => el?.tool !== 'text' && el?.tool !== 'note').length
            : 0;
          return `<section class="page">
            <div class="hdr"><strong>${escapeHtml(String(classDoc.title || 'EduNova Lecture'))}</strong><span>${escapeHtml(String(pg?.title || `Page ${idx + 1}`))}</span></div>
            <p class="meta">${escapeHtml(String(classDoc.subjectName || ''))}${classDoc.chapterTitle ? ` · ${escapeHtml(String(classDoc.chapterTitle))}` : ''} · ${escapeHtml(String(classDoc.teacherName || 'Instructor'))} · ${escapeHtml(String(classDoc.scheduledDate || ''))}</p>
            ${notes ? `<ul>${notes}</ul>` : `<p class="empty">Visual whiteboard page with ${strokeCount} drawn element${strokeCount === 1 ? '' : 's'}.</p>`}
          </section>`;
        })
        .join('');

      const htmlDoc = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(String(classDoc.title || 'Board Notes'))}</title>
        <style>
          body{font-family:system-ui,-apple-system,sans-serif;margin:0;padding:24px;color:#0f172a;background:#fff}
          .page{border:1px solid #cbd5e1;border-radius:12px;padding:20px;margin-bottom:20px;page-break-after:always}
          .page:last-child{page-break-after:auto}
          .hdr{display:flex;justify-content:space-between;font-size:16px;border-bottom:2px solid #2563eb;padding-bottom:8px;margin-bottom:8px}
          .meta{font-size:12px;color:#475569;margin:0 0 14px}
          ul{margin:0;padding-left:20px;line-height:1.65;font-size:14px}
          .empty{font-size:13px;color:#64748b;font-style:italic}
        </style></head><body>${sectionsHtml}</body></html>`;

      const frame = document.createElement('iframe');
      frame.style.position = 'fixed';
      frame.style.right = '0';
      frame.style.bottom = '0';
      frame.style.width = '0';
      frame.style.height = '0';
      frame.style.border = '0';
      frame.srcdoc = htmlDoc;
      document.body.appendChild(frame);
      frame.onload = () => {
        try {
          frame.contentWindow?.focus();
          frame.contentWindow?.print();
        } catch {}
        window.setTimeout(() => frame.remove(), 2500);
      };
    } catch {
      // silent fallback
    } finally {
      setExportingBoardPdf(false);
    }
  }, [dvrMeta, exportingBoardPdf, liveClass.id, dvrChapters, dvrWbSnap, classDoc]);

  // DVR Replay fetcher with request sequencing, cancellation, blob URL cleanup & autoplay guard
  const loadDvrAt = useCallback(
    async (
      ts: number,
      autoAudio: boolean,
      quality: 'auto' | '240p' | '360p' | '480p' | '720p' = dvrQuality
    ) => {
      const seq = ++dvrReqSeqRef.current;
      dvrAbortRef.current?.abort();
      const ctrl = new AbortController();
      dvrAbortRef.current = ctrl;

      const cid = encodeURIComponent(liveClass.id);
      const qualityQuery = quality && quality !== 'auto' ? `&quality=${encodeURIComponent(quality)}` : '';
      setDvrBuffering(true);
      setDvrError(null);

      try {
        const [frameRes, wbRes] = await Promise.allSettled([
          fetch(`/api/live/dvr/${cid}/frame?ts=${Math.round(ts)}${qualityQuery}`, { signal: ctrl.signal }),
          fetch(`/api/live/dvr/${cid}/whiteboard?ts=${Math.round(ts)}`, { signal: ctrl.signal }),
        ]);

        if (seq !== dvrReqSeqRef.current || ctrl.signal.aborted) return;

        let gotAnyVisual = false;
        if (frameRes.status === 'fulfilled' && frameRes.value.status === 200) {
          const blob = await frameRes.value.blob();
          if (seq !== dvrReqSeqRef.current || ctrl.signal.aborted) return;
          const url = URL.createObjectURL(blob);
          const prev = dvrFrameUrlRef.current;
          dvrFrameUrlRef.current = url;
          setDvrFrameUrl(url);
          if (prev && prev !== url) window.setTimeout(() => URL.revokeObjectURL(prev), 350);
          gotAnyVisual = true;
        }

        if (wbRes.status === 'fulfilled' && wbRes.value.ok) {
          const data = await wbRes.value.json();
          if (seq !== dvrReqSeqRef.current || ctrl.signal.aborted) return;
          if (data?.exists && data?.snapshot?.pages?.length) {
            setDvrWbSnap(data.snapshot);
            gotAnyVisual = true;
          } else {
            setDvrWbSnap(null);
          }
        }

        if (!gotAnyVisual && frameRes.status === 'rejected' && wbRes.status === 'rejected') {
          setDvrError('Could not load replay frame. Check your connection and retry.');
        }

        if (autoAudio && dvrMeta?.hasAudio) {
          if (ts < dvrAudioBoundsRef.current.start || ts >= dvrAudioBoundsRef.current.end - 150) {
            try {
              const ar = await fetch(`/api/live/dvr/${cid}/audio?ts=${Math.round(ts)}`, { signal: ctrl.signal });
              if (seq !== dvrReqSeqRef.current || ctrl.signal.aborted) return;
              if (ar.status === 200) {
                const s = Number(ar.headers.get('X-Dvr-Start-Ts') || ts);
                const e = Number(ar.headers.get('X-Dvr-End-Ts') || s + 3000);
                const blob = await ar.blob();
                if (seq !== dvrReqSeqRef.current || ctrl.signal.aborted) return;
                const url = URL.createObjectURL(blob);
                const prevAudioUrl = dvrAudioUrlRef.current;
                dvrAudioUrlRef.current = url;
                if (!dvrAudioRef.current) dvrAudioRef.current = new Audio();
                dvrAudioRef.current.src = url;
                dvrAudioRef.current.muted = dvrAudioMutedRef.current;
                dvrAudioRef.current.volume = Math.max(0, Math.min(1, dvrAudioVolumeRef.current));
                dvrAudioRef.current.playbackRate = dvrSpeed;
                dvrAudioRef.current.currentTime = Math.max(0, (ts - s) / 1000);
                dvrAudioBoundsRef.current = { start: s, end: e };
                if (prevAudioUrl && prevAudioUrl !== url) {
                  window.setTimeout(() => URL.revokeObjectURL(prevAudioUrl), 500);
                }
                dvrAudioRef.current.play().then(() => {
                  setDvrAutoplayBlocked(false);
                }).catch((err: any) => {
                  const isNotAllowed =
                    err?.name === 'NotAllowedError' ||
                    /not allowed|user didn'?t interact|autoplay/i.test(err?.message || '');
                  if (isNotAllowed) {
                    setDvrAutoplayBlocked(true);
                  }
                });
              }
            } catch {}
          }
        } else {
          dvrAudioRef.current?.pause();
        }
      } finally {
        if (seq === dvrReqSeqRef.current) {
          setDvrBuffering(false);
        }
      }
    },
    [liveClass.id, dvrMeta?.hasAudio, dvrSpeed, dvrQuality]
  );

  const handleDvrTogglePlay = useCallback(() => {
    if (!dvrMeta?.exists) return;
    if (dvrPlaying) {
      setDvrPlaying(false);
      dvrAudioRef.current?.pause();
      return;
    }
    const atEnd = dvrCursorTs >= dvrMeta.newestTs - 500;
    const startTs = atEnd ? dvrMeta.oldestTs : dvrCursorTs;
    if (atEnd) {
      setDvrCursorTs(startTs);
      dvrAudioBoundsRef.current = { start: 0, end: 0 };
    }
    setDvrPlaying(true);
    void loadDvrAt(startTs, true);
  }, [dvrMeta, dvrPlaying, dvrCursorTs, loadDvrAt]);

  const handleDvrVolumeChange = useCallback((nextVol: number) => {
    const clamped = Math.round(Math.max(0, Math.min(1, nextVol)) * 100) / 100;
    setDvrAudioVolume(clamped);
    const shouldMute = clamped === 0;
    setDvrAudioMuted(shouldMute);
    if (!shouldMute) setDvrAutoplayBlocked(false);
    if (dvrAudioRef.current) {
      dvrAudioRef.current.volume = clamped;
      dvrAudioRef.current.muted = shouldMute;
    }
    try {
      localStorage.setItem('edunova_player_volume', String(clamped));
    } catch {}
  }, []);

  const handleDvrTapToUnmute = useCallback(() => {
    setDvrAudioMuted(false);
    setDvrAudioVolume(1);
    setDvrAutoplayBlocked(false);
    if (dvrAudioRef.current) {
      dvrAudioRef.current.muted = false;
      dvrAudioRef.current.volume = 1;
      void dvrAudioRef.current.play().catch(() => {});
    }
  }, []);

  const jumpDvrChapter = useCallback(
    (dir: -1 | 1) => {
      if (!dvrMeta?.exists || dvrChapters.length === 0) return;
      if (dir === 1) {
        const next = dvrChapters.find((ch) => ch.ts > dvrCursorTs + 1500);
        if (next) {
          setDvrCursorTs(next.ts);
          void loadDvrAt(next.ts, dvrPlaying);
        }
      } else {
        const prevs = dvrChapters.filter((ch) => ch.ts < dvrCursorTs - 2500);
        const target = prevs[prevs.length - 1] || dvrChapters[0];
        if (target) {
          setDvrCursorTs(target.ts);
          void loadDvrAt(target.ts, dvrPlaying);
        }
      }
    },
    [dvrMeta, dvrChapters, dvrCursorTs, dvrPlaying, loadDvrAt]
  );

  useEffect(() => {
    if (!dvrPlaying || !dvrMeta?.exists) return;
    let last = Date.now();
    const t = window.setInterval(() => {
      const now = Date.now();
      const dt = now - last;
      last = now;
      setDvrCursorTs((prev) => {
        const next = prev + dt * dvrSpeed;
        if (next >= dvrMeta.newestTs) {
          setDvrPlaying(false);
          dvrAudioRef.current?.pause();
          return dvrMeta.newestTs;
        }
        void loadDvrAt(next, true);
        return next;
      });
    }, 900);
    return () => window.clearInterval(t);
  }, [dvrPlaying, dvrMeta, dvrSpeed, loadDvrAt]);

  useEffect(() => {
    return () => {
      dvrAbortRef.current?.abort();
      if (dvrScrubDebounceRef.current) window.clearTimeout(dvrScrubDebounceRef.current);
      if (dvrHideTimerRef.current) window.clearTimeout(dvrHideTimerRef.current);
      dvrAudioRef.current?.pause();
      if (dvrAudioUrlRef.current) URL.revokeObjectURL(dvrAudioUrlRef.current);
      if (dvrFrameUrlRef.current) URL.revokeObjectURL(dvrFrameUrlRef.current);
    };
  }, []);

  useEffect(() => {
    setIsDvrFullscreen(isNativeFullscreen());
    const unsubFs = addFullscreenChangeListener(() => {
      setIsDvrFullscreen(isNativeFullscreen());
    });
    const updateLandscape = () => {
      setIsDvrLandscape(window.innerWidth > window.innerHeight && window.innerWidth >= 560);
    };
    updateLandscape();
    window.addEventListener('resize', updateLandscape);
    window.addEventListener('orientationchange', updateLandscape);
    return () => {
      unsubFs();
      window.removeEventListener('resize', updateLandscape);
      window.removeEventListener('orientationchange', updateLandscape);
    };
  }, []);

  const clearDvrHideTimer = useCallback(() => {
    if (dvrHideTimerRef.current) {
      window.clearTimeout(dvrHideTimerRef.current);
      dvrHideTimerRef.current = null;
    }
  }, []);

  const scheduleDvrAutoHide = useCallback(() => {
    clearDvrHideTimer();
    if (!dvrPlaying || dvrSettingsOpen !== 'none' || isDvrDragging || isDvrScrubbingRef.current) return;
    dvrHideTimerRef.current = window.setTimeout(() => {
      setDvrChromeVisible(false);
    }, 2600);
  }, [clearDvrHideTimer, dvrPlaying, dvrSettingsOpen, isDvrDragging]);

  useEffect(() => {
    if (!dvrPlaying || dvrSettingsOpen !== 'none' || isDvrDragging) {
      clearDvrHideTimer();
      setDvrChromeVisible(true);
      return;
    }
    if (dvrChromeVisible) {
      scheduleDvrAutoHide();
    }
  }, [dvrPlaying, dvrSettingsOpen, isDvrDragging, dvrChromeVisible, clearDvrHideTimer, scheduleDvrAutoHide]);

  const handleDvrStageTap = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-dvr-control]')) return;
      if (dvrSettingsOpen !== 'none') {
        setDvrSettingsOpen('none');
        return;
      }
      setDvrChromeVisible((prev) => {
        const next = !prev;
        clearDvrHideTimer();
        if (next && dvrPlaying && !isDvrDragging && !isDvrScrubbingRef.current) {
          dvrHideTimerRef.current = window.setTimeout(() => setDvrChromeVisible(false), 2600);
        }
        return next;
      });
    },
    [dvrSettingsOpen, dvrPlaying, isDvrDragging, clearDvrHideTimer]
  );

  const toggleDvrFullscreen = useCallback(async () => {
    if (!dvrContainerRef.current) return;
    if (!isNativeFullscreen()) {
      await enterLiveFullscreenAndLandscape(dvrContainerRef.current);
    } else {
      await exitLiveFullscreenAndLandscape();
    }
  }, []);

  // Keyboard shortcuts for DVR replay mode (when no MP4/WebM video is active)
  useEffect(() => {
    const hasVideoFile = Boolean(classDoc.recordingUrl || classDoc.videoUrl);
    if (hasVideoFile || !dvrMeta?.exists) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const lower = e.key.toLowerCase();
      if (e.key === ' ' || lower === 'k') {
        e.preventDefault();
        handleDvrTogglePlay();
      } else if (e.key === 'ArrowLeft' || lower === 'j') {
        e.preventDefault();
        const next = Math.max(dvrMeta.oldestTs, dvrCursorTs - 10000);
        setDvrCursorTs(next);
        void loadDvrAt(next, dvrPlaying);
      } else if (e.key === 'ArrowRight' || lower === 'l') {
        e.preventDefault();
        const next = Math.min(dvrMeta.newestTs, dvrCursorTs + 10000);
        setDvrCursorTs(next);
        void loadDvrAt(next, dvrPlaying);
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        handleDvrVolumeChange((dvrAudioMutedRef.current ? 0 : dvrAudioVolumeRef.current) + (e.key === 'ArrowUp' ? 0.05 : -0.05));
      } else if (lower === 'm') {
        e.preventDefault();
        setDvrAudioMuted((m) => !m);
      } else if (lower === 'f') {
        e.preventDefault();
        void toggleDvrFullscreen();
      } else if (e.key === '>' || e.key === '<') {
        e.preventDefault();
        const rates = [0.5, 0.75, 1, 1.25, 1.5, 2];
        const idx = rates.indexOf(dvrSpeed);
        const safeIdx = idx === -1 ? 2 : idx;
        const nextRate = rates[Math.max(0, Math.min(rates.length - 1, safeIdx + (e.key === '>' ? 1 : -1)))];
        setDvrSpeed(nextRate);
        if (dvrAudioRef.current) dvrAudioRef.current.playbackRate = nextRate;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    classDoc.recordingUrl,
    classDoc.videoUrl,
    dvrMeta,
    dvrCursorTs,
    dvrPlaying,
    dvrSpeed,
    handleDvrTogglePlay,
    handleDvrVolumeChange,
    loadDvrAt,
    toggleDvrFullscreen,
  ]);

  const scheduleDvrScrubFetch = (targetTs: number, immediate = false) => {
    if (dvrScrubDebounceRef.current) {
      window.clearTimeout(dvrScrubDebounceRef.current);
      dvrScrubDebounceRef.current = null;
    }
    if (immediate) {
      void loadDvrAt(targetTs, dvrPlaying);
      return;
    }
    dvrScrubDebounceRef.current = window.setTimeout(() => {
      void loadDvrAt(targetTs, dvrPlaying);
    }, 120);
  };

  const handleDvrScrubDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dvrMeta?.exists || dvrMeta.durationMs <= 0) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    isDvrScrubbingRef.current = true;
    setIsDvrDragging(true);
    const rect = e.currentTarget.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const targetTs = dvrMeta.oldestTs + pct * dvrMeta.durationMs;
    setDvrHoverPct(pct * 100);
    setDvrHoverTime((targetTs - dvrMeta.oldestTs) / 1000);
    setDvrCursorTs(targetTs);
    scheduleDvrScrubFetch(targetTs, false);
  };

  const handleDvrScrubMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dvrMeta?.exists || dvrMeta.durationMs <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const targetTs = dvrMeta.oldestTs + pct * dvrMeta.durationMs;
    setDvrHoverPct(pct * 100);
    setDvrHoverTime((targetTs - dvrMeta.oldestTs) / 1000);
    if (isDvrScrubbingRef.current) {
      setDvrCursorTs(targetTs);
      scheduleDvrScrubFetch(targetTs, false);
    }
  };

  const handleDvrScrubUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse') {
      setDvrHoverTime(null);
    }
    if (isDvrScrubbingRef.current) {
      isDvrScrubbingRef.current = false;
      setIsDvrDragging(false);
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {}
      scheduleDvrScrubFetch(dvrCursorTs, true);
    }
  };

  const handleDvrScrubKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!dvrMeta?.exists) return;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      e.stopPropagation();
      const next = Math.max(dvrMeta.oldestTs, dvrCursorTs - 5000);
      setDvrCursorTs(next);
      void loadDvrAt(next, dvrPlaying);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      e.stopPropagation();
      const next = Math.min(dvrMeta.newestTs, dvrCursorTs + 5000);
      setDvrCursorTs(next);
      void loadDvrAt(next, dvrPlaying);
    } else if (e.key === 'Home') {
      e.preventDefault();
      e.stopPropagation();
      setDvrCursorTs(dvrMeta.oldestTs);
      void loadDvrAt(dvrMeta.oldestTs, dvrPlaying);
    } else if (e.key === 'End') {
      e.preventDefault();
      e.stopPropagation();
      setDvrCursorTs(dvrMeta.newestTs);
      void loadDvrAt(dvrMeta.newestTs, false);
    }
  };

  const handleDvrQualityChange = (q: 'auto' | '240p' | '360p' | '480p' | '720p') => {
    setDvrQuality(q);
    try {
      localStorage.setItem('edunova_player_quality_v1', q);
    } catch {}
    setDvrSettingsOpen('none');
    void loadDvrAt(dvrCursorTs, dvrPlaying, q);
  };

  // Keyboard controls for DVR player
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (!dvrMeta?.exists) return;

      if (e.key === ' ' || e.key.toLowerCase() === 'k') {
        e.preventDefault();
        const next = !dvrPlaying;
        setDvrPlaying(next);
        void loadDvrAt(dvrCursorTs, next);
      } else if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'j') {
        e.preventDefault();
        const next = Math.max(dvrMeta.oldestTs, dvrCursorTs - 10000);
        setDvrCursorTs(next);
        void loadDvrAt(next, dvrPlaying);
      } else if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'l') {
        e.preventDefault();
        const next = Math.min(dvrMeta.newestTs, dvrCursorTs + 10000);
        setDvrCursorTs(next);
        void loadDvrAt(next, dvrPlaying);
      } else if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        setDvrAudioMuted((m) => !m);
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        void toggleDvrFullscreen();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dvrMeta, dvrPlaying, dvrCursorTs, loadDvrAt]);

  // Load Replay Comments from persistent backend (with sequence guard + transient retry)
  const loadComments = useCallback(
    async (offset = 0, append = false, sortOverride?: SortMode, retryCount = 0) => {
      if (!liveClass.id) return;
      const reqSeq = ++commentsReqSeqRef.current;
      if (!append) setCommentsLoading(true);
      setCommentsError(null);
      try {
        const auth = await resolveAuthWithToken();
        const s = sortOverride || sortMode;
        const res = await fetch(
          `/api/replays/${encodeURIComponent(liveClass.id)}/comments?sort=${s}&limit=30&offset=${offset}&viewerId=${encodeURIComponent(currentUid)}`,
          { cache: 'no-store', headers: buildReplayHeaders(auth) }
        );
        if (!res.ok) {
          throw new Error(`Could not load comments (HTTP ${res.status})`);
        }
        const data = await res.json();
        if (reqSeq !== commentsReqSeqRef.current) return;
        const items: ReplayCommentItem[] = Array.isArray(data?.comments) ? data.comments : [];
        setComments((prev) => (append ? [...prev, ...items] : items));
        setTotalComments(Number(data?.totalWithReplies ?? data?.total ?? items.length));
        setHasMoreComments(Boolean(data?.hasMore));
        setCommentsError(null);
      } catch (err: any) {
        if (reqSeq !== commentsReqSeqRef.current) return;
        if (retryCount < 1 && !append) {
          window.setTimeout(() => {
            void loadComments(offset, append, sortOverride, retryCount + 1);
          }, 600);
          return;
        }
        setCommentsError(err?.message || 'Unable to load replay comments.');
      } finally {
        if (reqSeq === commentsReqSeqRef.current) {
          setCommentsLoading(false);
        }
      }
    },
    [liveClass.id, sortMode, currentUid, resolveAuthWithToken]
  );

  useEffect(() => {
    void loadComments(0, false, sortMode);
  }, [sortMode, liveClass.id, currentUid, role]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSubmitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = commentInput.trim();
    if (!clean) return;
    if (!currentUid) {
      setCommentFeedback('Please sign in to post a comment.');
      return;
    }

    const parentId = replyingTo?.id || null;
    const tempId = `temp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const nowIso = new Date().toISOString();
    const optimisticComment: ReplayCommentItem = {
      id: tempId,
      classId: liveClass.id,
      parentId,
      userId: currentUid,
      userName: currentName,
      userRole: role === 'admin' ? 'admin' : role === 'teacher' ? 'teacher' : 'student',
      userPhoto: currentPhoto || null,
      text: clean,
      likeCount: 0,
      likedByMe: false,
      reportCount: 0,
      reportedByMe: false,
      pinned: false,
      hidden: false,
      createdAt: nowIso,
      updatedAt: nowIso,
      replies: [],
    };

    const prevComments = comments;
    const prevTotal = totalComments;
    setCommentInput('');
    setReplyingTo(null);
    setCommentFeedback(null);
    setSubmittingComment(true);

    if (parentId) {
      setComments((prev) =>
        prev.map((c) =>
          c.id === parentId
            ? { ...c, replies: [...(c.replies || []), optimisticComment] }
            : c
        )
      );
    } else {
      setComments((prev) =>
        sortMode === 'oldest' ? [...prev, optimisticComment] : [optimisticComment, ...prev]
      );
      setTotalComments((t) => t + 1);
    }

    try {
      const auth = await resolveAuthWithToken();
      const res = await fetch(`/api/replays/${encodeURIComponent(liveClass.id)}/comments`, {
        method: 'POST',
        headers: buildReplayHeaders(auth, true),
        body: JSON.stringify({
          userId: currentUid,
          userName: currentName,
          userPhoto: currentPhoto,
          text: clean,
          parentId,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Could not save comment.');
      }
      const saved: ReplayCommentItem = {
        ...optimisticComment,
        ...(data?.comment || {}),
        id: data?.comment?.id || data?.id || tempId,
        replies: data?.comment?.replies || [],
      };
      setComments((prev) =>
        prev.map((c) => {
          if (c.id === tempId) return saved;
          if (parentId && c.id === parentId) {
            return {
              ...c,
              replies: (c.replies || []).map((r) => (r.id === tempId ? saved : r)),
            };
          }
          return c;
        })
      );
    } catch (err: any) {
      setComments(prevComments);
      setTotalComments(prevTotal);
      setCommentInput(clean);
      setCommentFeedback(err?.message || 'Failed to post comment.');
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleToggleLike = async (commentId: string) => {
    if (!currentUid) return;
    // Optimistic UI: toggle immediately before network call completes
    let snapshot: ReplayCommentItem[] = [];
    setComments((prev) => {
      snapshot = prev;
      return prev.map((c) => {
        if (c.id === commentId) {
          const nextLiked = !c.likedByMe;
          return {
            ...c,
            likedByMe: nextLiked,
            likeCount: Math.max(0, (c.likeCount || 0) + (nextLiked ? 1 : -1)),
          };
        }
        if (c.replies?.length) {
          return {
            ...c,
            replies: c.replies.map((r) => {
              if (r.id !== commentId) return r;
              const nextLiked = !r.likedByMe;
              return {
                ...r,
                likedByMe: nextLiked,
                likeCount: Math.max(0, (r.likeCount || 0) + (nextLiked ? 1 : -1)),
              };
            }),
          };
        }
        return c;
      });
    });

    try {
      const auth = await resolveAuthWithToken();
      const res = await fetch(
        `/api/replays/${encodeURIComponent(liveClass.id)}/comments/${encodeURIComponent(commentId)}/like`,
        {
          method: 'POST',
          headers: buildReplayHeaders(auth, true),
          body: JSON.stringify({ userId: currentUid }),
        }
      );
      if (!res.ok) {
        setComments(snapshot);
        return;
      }
      const data = await res.json();
      setComments((prev) =>
        prev.map((c) => {
          if (c.id === commentId) return { ...c, likeCount: data.likeCount, likedByMe: data.likedByMe };
          if (c.replies?.length) {
            return {
              ...c,
              replies: c.replies.map((r) =>
                r.id === commentId ? { ...r, likeCount: data.likeCount, likedByMe: data.likedByMe } : r
              ),
            };
          }
          return c;
        })
      );
    } catch {
      setComments(snapshot);
    }
  };

  const handleReportComment = async (commentId: string) => {
    if (!currentUid) return;
    try {
      const auth = await resolveAuthWithToken();
      const res = await fetch(
        `/api/replays/${encodeURIComponent(liveClass.id)}/comments/${encodeURIComponent(commentId)}/report`,
        {
          method: 'POST',
          headers: buildReplayHeaders(auth, true),
          body: JSON.stringify({ userId: currentUid }),
        }
      );
      if (res.ok) {
        setCommentFeedback('Comment reported for teacher review.');
        await loadComments(0, false, sortMode);
      }
    } catch {}
  };

  const handleModerate = async (commentId: string, action: 'pin' | 'unpin' | 'hide' | 'unhide' | 'delete') => {
    try {
      const auth = await resolveAuthWithToken();
      const res = await fetch(
        `/api/replays/${encodeURIComponent(liveClass.id)}/comments/${encodeURIComponent(commentId)}/moderate`,
        {
          method: 'POST',
          headers: buildReplayHeaders(auth, true),
          body: JSON.stringify({ action }),
        }
      );
      if (res.ok) {
        await loadComments(0, false, sortMode);
      }
    } catch {}
  };

  const handleDeleteComment = async (commentId: string) => {
    try {
      const auth = await resolveAuthWithToken();
      const res = await fetch(
        `/api/replays/${encodeURIComponent(liveClass.id)}/comments/${encodeURIComponent(commentId)}?userId=${encodeURIComponent(currentUid)}`,
        {
          method: 'DELETE',
          headers: buildReplayHeaders(auth),
        }
      );
      if (res.ok) {
        await loadComments(0, false, sortMode);
      }
    } catch {}
  };

  // Teacher real upload helpers (no Base64 fallback, honest error reporting)
  const handleTeacherAttach = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    setUploadPct(0);
    setUploadError(null);
    try {
      const url = await uploadMedia(file, `live_resources/${Date.now()}_${file.name}`, (p: number) => setUploadPct(p), { folder: 'materials' });
      const createdAt = new Date().toISOString();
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
      const isPdf = (file.type || '').toLowerCase().includes('pdf') || file.name.toLowerCase().endsWith('.pdf');
      const srvPromise = fetch('/api/library/materials', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          id: `mat-replay-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          title: file.name.replace(/\.pdf$/i, ''),
          subject: classDoc.subjectName || 'General',
          chapter: classDoc.chapterTitle || 'General',
          topic: classDoc.title,
          ...(classDoc.subjectFolderId ? { subjectFolderId: classDoc.subjectFolderId } : {}),
          ...(classDoc.chapterFolderId ? { chapterFolderId: classDoc.chapterFolderId } : {}),
          category: 'note',
          classLevels: classDoc.classLevel ? [classDoc.classLevel] : ['All Classes'],
          type: isPdf ? 'pdf' : 'note',
          content: `Attached to class replay: ${classDoc.title}`,
          fileUrl: url,
          fileName: file.name,
          fileSizeBytes: file.size,
          relatedClassId: liveClass.id,
          createdAt,
        }),
      })
        .then((r) => r.ok)
        .catch(() => false);

      let fsOk = false;
      if (auth.currentUser) {
        fsOk = await addDoc(collection(db, 'liveClasses', liveClass.id, 'resources'), {
          name: file.name,
          fileUrl: url,
          fileType: file.type || 'application/octet-stream',
          fileSizeBytes: file.size,
          uploadedBy: currentName,
          uploadedAt: createdAt,
        })
          .then(() => true)
          .catch(() => false);
      }

      const srvOk = await srvPromise;
      if (!fsOk && !srvOk) {
        throw new Error('Could not attach resource to this replay.');
      }
      if (!fsOk) {
        setResources((prev) => [
          ...prev,
          {
            id: `res_${Date.now()}`,
            classId: liveClass.id,
            name: file.name,
            fileUrl: url,
            fileType: file.type || 'application/octet-stream',
            uploadedBy: currentUid || 'teacher',
            uploadedByName: currentName,
            createdAt,
          },
        ]);
      }
    } catch (err: any) {
      setUploadError(err?.message || 'File upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleTeacherUploadVideo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 245 * 1024 * 1024) {
      setUploadError('Video file must be 245 MB or smaller.');
      return;
    }
    setUploading(true);
    setUploadPct(2);
    setUploadError(null);

    try {
      // Detect exact duration in parallel so seeking & timeline work immediately
      const durationPromise = new Promise<number>((resolve) => {
        try {
          const objUrl = URL.createObjectURL(file);
          const probe = document.createElement('video');
          probe.preload = 'metadata';
          const done = (val: number) => {
            try {
              URL.revokeObjectURL(objUrl);
            } catch {}
            resolve(Number.isFinite(val) && val > 0 ? Math.round(val) : 0);
          };
          const timer = window.setTimeout(() => done(0), 5000);
          probe.onloadedmetadata = () => {
            window.clearTimeout(timer);
            done(probe.duration);
          };
          probe.onerror = () => {
            window.clearTimeout(timer);
            done(0);
          };
          probe.src = objUrl;
        } catch {
          resolve(0);
        }
      });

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

      // Upload raw binary video directly (fast, zero Base64 overhead, supports MP4/MOV/WebM/MKV up to 250 MB)
      const uploadResp = await new Promise<{ ok: boolean; status: number; body: any }>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        const endpoint = `/api/upload/media-binary?folder=live_recordings&fileName=${encodeURIComponent(file.name)}`;
        xhr.open('POST', endpoint, true);
        xhr.withCredentials = true;
        xhr.setRequestHeader('Content-Type', file.type || 'video/mp4');
        if (role) xhr.setRequestHeader('x-edunova-role', role);
        if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
        xhr.timeout = 300_000;
        xhr.upload.onprogress = (evt) => {
          if (evt.lengthComputable) {
            const pct = Math.min(95, Math.max(5, Math.round((evt.loaded / evt.total) * 95)));
            setUploadPct(pct);
          }
        };
        xhr.onload = () => {
          let body: any = {};
          try {
            body = JSON.parse(xhr.responseText || '{}');
          } catch {}
          resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status, body });
        };
        xhr.onerror = () => reject(new Error('Network error while uploading video.'));
        xhr.ontimeout = () => reject(new Error('Video upload timed out. Please try a smaller file or stronger connection.'));
        xhr.send(file);
      });

      let url = '';
      if (uploadResp.ok && uploadResp.body?.url) {
        url = String(uploadResp.body.url);
      } else {
        throw new Error(
          uploadResp.body?.error || `Video upload failed (HTTP ${uploadResp.status}). Please make sure you are signed in as a teacher.`
        );
      }

      const detectedDurationSec = await durationPromise;
      setUploadPct(97);

      const nowIso = new Date().toISOString();
      const recRes = await fetch(`/api/classes/${encodeURIComponent(liveClass.id)}/recording`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'x-edunova-role': role || 'teacher',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          recordingUrl: url,
          recordingStatus: 'PUBLISHED',
          status: 'AVAILABLE',
          publishedAt: nowIso,
          ...(detectedDurationSec > 0
            ? { recordingDurationSeconds: detectedDurationSec, recordedDuration: detectedDurationSec }
            : {}),
          title: classDoc.title,
          classLevel: classDoc.classLevel,
          subjectId: classDoc.subjectId,
          subjectName: classDoc.subjectName,
          teacherId: classDoc.teacherId,
          teacherName: classDoc.teacherName,
          chapterTitle: classDoc.chapterTitle,
          subjectFolderId: classDoc.subjectFolderId,
          chapterFolderId: classDoc.chapterFolderId,
        }),
      });
      if (!recRes.ok) {
        const errData = await recRes.json().catch(() => ({}));
        if (!auth.currentUser) {
          throw new Error(errData?.error || 'Could not save uploaded recording.');
        }
      }

      if (auth.currentUser) {
        await updateDoc(doc(db, 'liveClasses', liveClass.id), {
          recordingUrl: url,
          videoUrl: url,
          recordingStatus: 'PUBLISHED',
          status: 'AVAILABLE',
          publishedAt: nowIso,
          updatedAt: nowIso,
          ...(detectedDurationSec > 0
            ? { recordingDurationSeconds: detectedDurationSec, recordedDuration: detectedDurationSec }
            : {}),
        }).catch(() => {});
      }

      setUploadPct(100);
      setClassDoc((prev) => ({
        ...prev,
        recordingUrl: url,
        videoUrl: url,
        recordingStatus: 'PUBLISHED',
        status: 'AVAILABLE',
        publishedAt: nowIso,
        updatedAt: nowIso,
        ...(detectedDurationSec > 0
          ? { recordingDurationSeconds: detectedDurationSec, recordedDuration: detectedDurationSec }
          : {}),
      }));
    } catch (err: any) {
      setUploadError(err?.message || 'Video upload failed.');
    } finally {
      setUploading(false);
    }
  };

  // Quiz dynamic state for the assigned quiz (if any)
  const myQuizAttempts = useMemo(
    () =>
      assignedQuiz
        ? quizAttempts
            .filter((a) => a.quizId === assignedQuiz.id && (!currentUid || a.userId === currentUid))
            .sort((a, b) => Date.parse(b.completedAt) - Date.parse(a.completedAt))
        : [],
    [assignedQuiz, quizAttempts, currentUid]
  );
  const latestAttempt = myQuizAttempts[0] || null;
  const hasQuizDraft = Boolean(assignedQuiz && quizDraft && quizDraft.quizId === assignedQuiz.id);

  const renderCommentNode = (c: ReplayCommentItem, isReply = false) => {
    const isOwner = Boolean(currentUid && c.userId === currentUid);
    const initials = (c.userName || 'S').slice(0, 1).toUpperCase();
    return (
      <div
        key={c.id}
        className={`${isReply ? 'ml-9 sm:ml-11 mt-3 pt-3 border-t border-slate-100 dark:border-slate-800/80' : 'py-4 border-b border-slate-200/70 dark:border-slate-800'} ${
          c.hidden ? 'opacity-60' : ''
        }`}
      >
        <div className="flex items-start gap-3">
          {c.userPhoto ? (
            <img
              src={c.userPhoto}
              alt={c.userName}
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-full object-cover shrink-0 bg-slate-200 dark:bg-slate-800"
            />
          ) : (
            <div className="w-8 h-8 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center justify-center shrink-0">
              {initials}
            </div>
          )}

          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
              <span className="font-bold text-slate-900 dark:text-white">{c.userName}</span>
              {(c.userRole === 'teacher' || c.userRole === 'admin') && (
                <span className="text-[11px] font-semibold text-blue-600 dark:text-sky-400">
                  Teacher
                </span>
              )}
              {c.pinned && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                  <Pin className="w-3 h-3" /> Pinned
                </span>
              )}
              {c.hidden && (
                <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">Hidden</span>
              )}
              <span className="text-slate-400">·</span>
              <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                {formatRelativeTime(c.createdAt)}
              </span>
            </div>

            <p className="mt-1 text-sm text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words leading-relaxed">
              {c.text}
            </p>

            <div className="mt-2 flex flex-wrap items-center gap-4 text-xs text-slate-500 dark:text-slate-400">
              <button
                type="button"
                onClick={() => void handleToggleLike(c.id)}
                className={`inline-flex items-center gap-1.5 font-semibold cursor-pointer transition-colors ${
                  c.likedByMe
                    ? 'text-blue-600 dark:text-sky-400'
                    : 'hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <ThumbsUp className={`w-3.5 h-3.5 ${c.likedByMe ? 'fill-current' : ''}`} />
                <span className="tabular-nums">{c.likeCount}</span>
              </button>

              {!isReply && (
                <button
                  type="button"
                  onClick={() => {
                    setReplyingTo(c);
                    setCommentInput('');
                  }}
                  className="inline-flex items-center gap-1 font-semibold hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  <Reply className="w-3.5 h-3.5" />
                  <span>Reply</span>
                </button>
              )}

              {!isOwner && !c.reportedByMe && (
                <button
                  type="button"
                  onClick={() => void handleReportComment(c.id)}
                  className="inline-flex items-center gap-1 hover:text-amber-600 dark:hover:text-amber-400 cursor-pointer"
                >
                  <Flag className="w-3.5 h-3.5" />
                  <span>Report</span>
                </button>
              )}

              {isModerator && !isReply && (
                <button
                  type="button"
                  onClick={() => void handleModerate(c.id, c.pinned ? 'unpin' : 'pin')}
                  className="inline-flex items-center gap-1 hover:text-amber-600 dark:hover:text-amber-400 cursor-pointer"
                >
                  <Pin className="w-3.5 h-3.5" />
                  <span>{c.pinned ? 'Unpin' : 'Pin'}</span>
                </button>
              )}

              {isModerator && (
                <button
                  type="button"
                  onClick={() => void handleModerate(c.id, c.hidden ? 'unhide' : 'hide')}
                  className="inline-flex items-center gap-1 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                >
                  {c.hidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  <span>{c.hidden ? 'Unhide' : 'Hide'}</span>
                </button>
              )}

              {(isOwner || isModerator) && (
                <button
                  type="button"
                  onClick={() => void handleDeleteComment(c.id)}
                  className="inline-flex items-center gap-1 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              )}
            </div>

            {c.replies && c.replies.length > 0 && (
              <div className="mt-1">{c.replies.map((r) => renderCommentNode(r, true))}</div>
            )}
          </div>
        </div>
      </div>
    );
  };

  const renderCommentComposer = (compactDark = false) => (
    <form
      onSubmit={handleSubmitComment}
      className={`space-y-2 ${
        compactDark
          ? 'pt-2.5 border-t border-white/10 bg-slate-950/95'
          : 'lg:pt-3 lg:border-t lg:border-slate-200 lg:dark:border-slate-800 lg:bg-transparent'
      }`}
    >
      {replyingTo && (
        <div
          className={`flex items-center justify-between text-xs px-3 py-1.5 rounded-lg ${
            compactDark
              ? 'bg-blue-950/60 text-sky-300'
              : 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-sky-300'
          }`}
        >
          <span>
            Replying to <strong>{replyingTo.userName}</strong>
          </span>
          <button
            type="button"
            onClick={() => setReplyingTo(null)}
            className="font-semibold hover:underline cursor-pointer"
          >
            Cancel
          </button>
        </div>
      )}
      <div className="flex items-center gap-2">
        {currentPhoto ? (
          <img
            src={currentPhoto}
            alt={currentName}
            referrerPolicy="no-referrer"
            className="w-8 h-8 rounded-full object-cover shrink-0 hidden sm:block"
          />
        ) : (
          <div className="w-8 h-8 rounded-full bg-blue-600 text-white text-xs font-bold items-center justify-center shrink-0 hidden sm:flex">
            {currentName.slice(0, 1).toUpperCase()}
          </div>
        )}
        <input
          type="text"
          value={commentInput}
          onChange={(e) => setCommentInput(e.target.value)}
          placeholder={
            replyingTo ? `Reply to ${replyingTo.userName}...` : 'Add a comment'
          }
          maxLength={2000}
          className={`flex-1 h-10 sm:h-11 px-4 rounded-xl border text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/40 ${
            compactDark
              ? 'bg-slate-900 border-white/15 text-white placeholder:text-slate-400'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white placeholder:text-slate-400'
          }`}
        />
        <button
          type="submit"
          disabled={submittingComment || !commentInput.trim()}
          aria-label="Send comment"
          className="h-10 sm:h-11 px-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-45 text-white text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
        >
          {submittingComment ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          <span className="hidden sm:inline">Send</span>
        </button>
      </div>
      {commentFeedback && (
        <p className="text-xs font-medium text-amber-600 dark:text-amber-400">{commentFeedback}</p>
      )}
    </form>
  );

  const renderCommentsSection = (compactDark = false) => (
    <section className={compactDark ? 'flex flex-col h-full min-h-0' : 'space-y-3'}>
      <div className="flex items-center justify-between gap-3 pb-2 shrink-0">
        <h2
          className={`text-sm sm:text-base font-bold flex items-center gap-2 ${
            compactDark ? 'text-white' : 'text-slate-900 dark:text-white'
          }`}
        >
          <MessageSquare className="w-4 h-4 text-blue-500" />
          <span>Comments</span>
          <span className="text-xs sm:text-sm font-medium text-slate-500 dark:text-slate-400 tabular-nums">
            ({totalComments})
          </span>
        </h2>

        <select
          value={sortMode}
          onChange={(e) => setSortMode(e.target.value as SortMode)}
          aria-label="Sort comments"
          className={`h-8 px-2.5 rounded-lg border text-xs font-semibold cursor-pointer ${
            compactDark
              ? 'bg-slate-900 border-white/15 text-slate-200'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
          }`}
        >
          <option value="newest">Newest</option>
          <option value="top">Top Liked</option>
          <option value="oldest">Oldest</option>
        </select>
      </div>

      {/* Scrollable comment list ABOVE bottom composer */}
      <div className={compactDark ? 'flex-1 min-h-0 overflow-y-auto pr-1' : 'space-y-1 pb-24 lg:pb-0'}>
        {commentsLoading ? (
          <div className="space-y-4 py-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="flex gap-3 animate-pulse">
                <div className="w-8 h-8 rounded-full bg-slate-200 dark:bg-slate-800 shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="h-3 w-32 bg-slate-200 dark:bg-slate-800 rounded" />
                  <div className="h-3.5 w-3/4 bg-slate-200 dark:bg-slate-800 rounded" />
                </div>
              </div>
            ))}
          </div>
        ) : commentsError ? (
          <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 flex items-center justify-between gap-3">
            <span className="text-xs font-semibold text-rose-700 dark:text-rose-300">{commentsError}</span>
            <button
              type="button"
              onClick={() => void loadComments(0, false, sortMode)}
              className="h-8 px-3 rounded-lg bg-rose-600 text-white text-xs font-bold cursor-pointer shrink-0"
            >
              Retry
            </button>
          </div>
        ) : comments.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400 py-8 text-center">
            No comments yet. Be the first to ask about this lecture.
          </p>
        ) : (
          <div>
            {comments.map((c) => renderCommentNode(c))}
            {hasMoreComments && (
              <button
                type="button"
                onClick={() => void loadComments(comments.length, true, sortMode)}
                className="mt-4 w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Load more comments
              </button>
            )}
          </div>
        )}
      </div>

      {/* Bottom-docked composer: flush to bottom edge on mobile (fixed) and sticky bottom on desktop */}
      <div
        className={
          compactDark
            ? 'shrink-0 mt-2'
            : 'fixed inset-x-0 bottom-0 z-30 px-4 sm:px-6 pt-2.5 pb-[max(env(safe-area-inset-bottom,0px),0.625rem)] bg-slate-50/95 dark:bg-slate-950/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 shadow-[0_-4px_16px_rgba(15,23,42,0.06)] lg:sticky lg:inset-x-auto lg:bottom-0 lg:px-0 lg:pt-2.5 lg:pb-3 lg:shadow-none lg:border-t-0'
        }
      >
        {renderCommentComposer(compactDark)}
      </div>
    </section>
  );

  const renderMaterialsSection = (compactDark = false) => (
    <section className="space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <h2 className={`text-sm font-bold ${compactDark ? 'text-white' : 'text-slate-900 dark:text-white'}`}>
          Class Materials &amp; Notes
        </h2>
        {isModerator && (
          <button
            type="button"
            onClick={() => attachInputRef.current?.click()}
            disabled={uploading}
            className="h-8 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
            <span>{uploading ? `${uploadPct}%` : 'Upload'}</span>
          </button>
        )}
      </div>

      {uploadError && (
        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 text-xs font-semibold text-rose-700 dark:text-rose-300">
          {uploadError}
        </div>
      )}

      {resources.length === 0 && relatedMaterials.length === 0 ? (
        <div
          className={`p-5 rounded-xl border border-dashed text-center text-xs ${
            compactDark
              ? 'border-white/20 text-slate-300 bg-white/5'
              : 'border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400'
          }`}
        >
          No notes or PDFs attached to this lecture yet.
        </div>
      ) : (
        <div
          className={`divide-y rounded-xl border overflow-hidden ${
            compactDark
              ? 'divide-white/10 border-white/15 bg-white/5'
              : 'divide-slate-200/80 dark:divide-slate-800 border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
          }`}
        >
          {resources.map((r) => (
            <div key={r.id} className="p-3 flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                    compactDark
                      ? 'bg-sky-500/20 text-sky-300'
                      : 'bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-sky-400'
                  }`}
                >
                  <FileText className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p
                    className={`text-xs sm:text-sm font-semibold truncate ${
                      compactDark ? 'text-white' : 'text-slate-900 dark:text-white'
                    }`}
                  >
                    {r.name}
                  </p>
                  <p className={`text-[11px] ${compactDark ? 'text-slate-400' : 'text-slate-500 dark:text-slate-400'}`}>
                    Class attachment
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <a
                  href={getSafeHref(r.fileUrl)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`h-8 px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 ${
                    compactDark
                      ? 'bg-white/10 hover:bg-white/20 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  Open <ExternalLink className="w-3 h-3" />
                </a>
                <a
                  href={getSafeHref(r.fileUrl)}
                  download={r.name}
                  aria-label={`Download ${r.name}`}
                  className={`h-8 w-8 rounded-lg border inline-flex items-center justify-center ${
                    compactDark
                      ? 'border-white/15 text-slate-200 hover:bg-white/15'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Download className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>
          ))}

          {relatedMaterials.map((m) => (
            <div key={m.id} className="p-3 flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                    compactDark
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  <FileText className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p
                    className={`text-xs sm:text-sm font-semibold truncate ${
                      compactDark ? 'text-white' : 'text-slate-900 dark:text-white'
                    }`}
                  >
                    {m.title}
                  </p>
                  <p className={`text-[11px] ${compactDark ? 'text-slate-400' : 'text-slate-500 dark:text-slate-400'}`}>
                    {m.chapter || m.subject} · {m.category === 'dpp' ? 'DPP' : m.type.toUpperCase()}
                  </p>
                </div>
              </div>
              {onOpenMaterial ? (
                <button
                  type="button"
                  onClick={() => onOpenMaterial(m)}
                  className={`h-8 px-2.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    compactDark
                      ? 'bg-white/10 hover:bg-white/20 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  Open
                </button>
              ) : m.fileUrl ? (
                <a
                  href={getSafeHref(m.fileUrl)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`h-8 px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 ${
                    compactDark
                      ? 'bg-white/10 hover:bg-white/20 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  Open <ExternalLink className="w-3 h-3" />
                </a>
              ) : null}
            </div>
          ))}
        </div>
      )}

      {/* Assigned Quiz Card (ONLY rendered if a real quiz exists!) */}
      {assignedQuiz && (
        <div
          className={`p-3.5 rounded-xl border space-y-3 ${
            compactDark
              ? 'border-white/15 bg-white/5'
              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
          }`}
        >
          <div className="flex items-start gap-3">
            <div
              className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                compactDark
                  ? 'bg-indigo-500/20 text-indigo-300'
                  : 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400'
              }`}
            >
              <ClipboardList className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0 flex-1">
              <h3 className={`text-sm font-bold truncate ${compactDark ? 'text-white' : 'text-slate-900 dark:text-white'}`}>
                {assignedQuiz.title}
              </h3>
              <p className={`text-xs mt-0.5 tabular-nums ${compactDark ? 'text-slate-300' : 'text-slate-500 dark:text-slate-400'}`}>
                {assignedQuiz.questions?.length || 0} questions · {assignedQuiz.durationMinutes || 20} min
                {latestAttempt && (
                  <>
                    {' '}
                    · Last score: {latestAttempt.score}/{latestAttempt.total} ({myQuizAttempts.length}{' '}
                    attempt{myQuizAttempts.length === 1 ? '' : 's'})
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onStartQuiz && (
              <button
                type="button"
                onClick={() => onStartQuiz(assignedQuiz)}
                className="flex-1 min-h-[38px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
              >
                {hasQuizDraft
                  ? 'Continue Quiz'
                  : latestAttempt
                  ? 'Re-Attempt Quiz'
                  : 'Attempt Quiz'}
              </button>
            )}
            {latestAttempt && onViewQuizResult && (
              <button
                type="button"
                onClick={() => onViewQuizResult(assignedQuiz, latestAttempt)}
                className={`min-h-[38px] px-4 rounded-xl border text-xs font-bold cursor-pointer ${
                  compactDark
                    ? 'border-white/20 text-slate-100 hover:bg-white/10'
                    : 'border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                View Result
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );

  const renderDetails = (compactDark = false) => (
    <div className={`space-y-3 text-sm ${compactDark ? 'text-slate-200' : 'text-slate-600 dark:text-slate-300'}`}>
      {classDoc.description ? (
        <p className="leading-relaxed whitespace-pre-wrap">{classDoc.description}</p>
      ) : (
        <p className={compactDark ? 'text-slate-300' : 'text-slate-500 dark:text-slate-400'}>
          {classDoc.subjectName}
          {classDoc.chapterTitle ? ` · ${classDoc.chapterTitle}` : ''} lecture delivered by{' '}
          {classDoc.teacherName}.
        </p>
      )}
      <div
        className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-xs pt-2 border-t ${
          compactDark
            ? 'text-slate-400 border-white/10'
            : 'text-slate-500 dark:text-slate-400 border-slate-200/70 dark:border-slate-800'
        }`}
      >
        <span>Class: {classDoc.classLevel}</span>
        <span>·</span>
        <span>Type: {classDoc.classType || 'Regular Lecture'}</span>
        <span>·</span>
        <span className="tabular-nums">Duration: {classDoc.expectedDurationMinutes} min</span>
      </div>
      {!compactDark ? (
        <div className="pt-2">
          <ReplayNotesAndChaptersPanel
            classId={classDoc.id}
            userId={currentUid}
            currentTimeSec={
              rawVideoUrl
                ? videoTimeSec
                : dvrMeta?.exists
                ? Math.max(0, Math.round((dvrCursorTs - dvrMeta.oldestTs) / 1000))
                : videoTimeSec
            }
            onJumpToSecond={(sec) => {
              if (!rawVideoUrl && dvrMeta?.exists) {
                const targetTs = Math.min(dvrMeta.newestTs, dvrMeta.oldestTs + sec * 1000);
                setDvrCursorTs(targetTs);
                void loadDvrAt(targetTs, dvrPlaying);
                return;
              }
              const vid = document.querySelector('video');
              if (vid) {
                try {
                  vid.currentTime = Math.max(0, sec);
                  void vid.play().catch(() => {});
                } catch {}
              }
            }}
          />
        </div>
      ) : null}
    </div>
  );

  const studentClassBlocked =
    role === 'student' &&
    !matchesStudentClass(classDoc.classLevel ? [classDoc.classLevel] : [], userProfile?.grade, {
      allowUnscoped: false,
      requireTargetClass: true,
    });

  if (studentClassBlocked) {
    return (
      <div className="fixed inset-0 z-[95] bg-slate-950 text-white flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-3xl bg-slate-900/90 backdrop-blur-xl border border-white/10 p-6 text-center space-y-4 shadow-2xl">
          <div className="w-12 h-12 rounded-2xl bg-rose-500/15 border border-rose-400/30 text-rose-400 flex items-center justify-center mx-auto">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-extrabold">Class Access Restricted</h2>
          <p className="text-sm text-slate-300 leading-relaxed">
            This lecture recording belongs to <strong>{classDoc.classLevel || 'another class'}</strong>. Your account is enrolled in{' '}
            <strong>{userProfile?.grade || 'a different class'}</strong>.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="w-full h-11 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm cursor-pointer"
          >
            Back to My Classes
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[95] bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col overflow-hidden">
      {/* Compact Frosted Glass Sticky Top Bar */}
      <header className="shrink-0 h-14 px-3 sm:px-6 bg-white/80 dark:bg-slate-900/75 backdrop-blur-xl border-b border-slate-200/80 dark:border-white/10 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Back to classes"
            className="min-h-[40px] min-w-[40px] -ml-1 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <span className="text-sm font-bold tracking-tight truncate">
            Edunova Replay
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {watchRecord?.status === 'watched' ? (
            <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
              <CheckCircle2 className="w-4 h-4" />
              <span className="hidden sm:inline">Watched</span>
            </span>
          ) : watchRecord?.status === 'in_progress' ? (
            <span className="text-xs font-semibold text-blue-600 dark:text-sky-400 tabular-nums shrink-0 hidden sm:inline">
              In Progress · {watchRecord.progressPct}%
            </span>
          ) : null}

          {isCacheApiSupported() && Boolean(rawVideoUrl) && (
            <button
              type="button"
              onClick={handleToggleOfflineReplay}
              disabled={savingOffline}
              title={savedOffline ? 'Saved offline (click to remove)' : 'Save replay for offline watching'}
              className={`h-8 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                savedOffline
                  ? 'bg-emerald-600 hover:bg-rose-600 text-white'
                  : 'border border-slate-200 dark:border-slate-700 bg-slate-100/90 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100'
              }`}
            >
              {savingOffline ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span className="tabular-nums">{offlineProgress}%</span>
                </>
              ) : savedOffline ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Saved Offline</span>
                </>
              ) : (
                <>
                  <HardDriveDownload className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Save Offline</span>
                </>
              )}
            </button>
          )}

          {isModerator && Boolean(classDoc.recordingUrl || classDoc.videoUrl) && onDeleteRecording && (
            <button
              type="button"
              onClick={() => onDeleteRecording(classDoc)}
              title="Delete recording video only"
              className="h-8 px-2.5 rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/40 hover:bg-amber-100 text-amber-800 dark:text-amber-300 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <VideoOff className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Remove Video</span>
            </button>
          )}
          {isModerator && onDeleteClass && (
            <button
              type="button"
              onClick={() => onDeleteClass(classDoc)}
              title="Delete entire class"
              className="h-8 px-2.5 rounded-lg border border-rose-200 dark:border-rose-800/70 bg-rose-50/80 dark:bg-rose-950/40 hover:bg-rose-100 text-rose-700 dark:text-rose-300 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Delete Class</span>
            </button>
          )}
        </div>
      </header>

      {/* Hidden teacher file inputs */}
      {isModerator && (
        <>
          <input
            ref={attachInputRef}
            type="file"
            accept="image/*,.pdf,.doc,.docx,.ppt,.pptx,.txt"
            className="hidden"
            onChange={handleTeacherAttach}
          />
          <input
            ref={videoUploadRef}
            type="file"
            accept="video/*"
            className="hidden"
            onChange={handleTeacherUploadVideo}
          />
        </>
      )}

      {/* Main Scrollable Replay Body */}
      <main className="flex-1 overflow-y-auto">
        <div className="max-w-7xl mx-auto lg:px-6 lg:py-6 grid grid-cols-1 lg:grid-cols-12 gap-0 lg:gap-7">
          {/* LEFT / TOP COLUMN: Video Player + Metadata + Comments */}
          <div className="lg:col-span-8 flex flex-col">
            {classDoc.recordingUrl || classDoc.videoUrl ? (
              <StudyVideoPlayer
                classId={classDoc.id}
                lectureId={classDoc.id}
                isLive={false}
                src={offlineVideoSrc || rawVideoUrl}
                title={classDoc.title}
                subtitle={[classDoc.teacherName, classDoc.subjectName, classDoc.chapterTitle].filter(Boolean).join(' · ')}
                studentInfo={{
                  userId: currentUid,
                  email: userProfile?.email || currentUser?.email || undefined,
                  name: currentName,
                }}
                fallbackDurationSec={
                  Number(classDoc.recordedDuration) > 0
                    ? Number(classDoc.recordedDuration)
                    : Number(classDoc.recordingDurationSeconds) > 0
                    ? Number(classDoc.recordingDurationSeconds)
                    : Number(classDoc.expectedDurationMinutes) > 0
                    ? Number(classDoc.expectedDurationMinutes) * 60
                    : dvrMeta?.exists
                    ? Math.round(dvrMeta.durationMs / 1000)
                    : 0
                }
                chapters={
                  dvrMeta?.exists && dvrChapters.length > 0
                    ? dvrChapters.map((ch) => ({
                        id: ch.id,
                        timeSec: Math.max(0, (ch.ts - dvrMeta.oldestTs) / 1000),
                        label: ch.label,
                        type: ch.type,
                      }))
                    : []
                }
                userId={currentUid}
                authContext={authCtx}
                onBack={onClose}
                onToggleComments={() => {
                  setMobileTab('comments');
                  setFullscreenDrawerTab((cur) => (cur === 'comments' ? null : 'comments'));
                }}
                onToggleNotes={() => {
                  setMobileTab('materials');
                  setFullscreenDrawerTab((cur) => (cur === 'materials' ? null : 'materials'));
                }}
                onToggleDetails={() => {
                  setMobileTab('details');
                  setFullscreenDrawerTab((cur) => (cur === 'details' ? null : 'details'));
                }}
                fullscreenDrawerTitle={
                  fullscreenDrawerTab === 'comments'
                    ? `Comments (${totalComments})`
                    : fullscreenDrawerTab === 'materials'
                    ? 'Notes & Materials'
                    : fullscreenDrawerTab === 'details'
                    ? 'Lecture Details'
                    : null
                }
                fullscreenDrawerContent={
                  fullscreenDrawerTab === 'comments' ? (
                    renderCommentsSection(true)
                  ) : fullscreenDrawerTab === 'materials' ? (
                    <div className="overflow-y-auto h-full">{renderMaterialsSection(true)}</div>
                  ) : fullscreenDrawerTab === 'details' ? (
                    <div className="overflow-y-auto h-full">{renderDetails(true)}</div>
                  ) : null
                }
                onCloseFullscreenDrawer={() => setFullscreenDrawerTab(null)}
                onTimeChange={(sec) => setVideoTimeSec(sec)}
                onProgressUpdate={(rec) => {
                  setWatchRecord(rec);
                  onWatchProgressUpdated?.(rec);
                }}
              />
            ) : dvrMeta?.exists ? (
              <div
                ref={dvrContainerRef}
                className={`relative w-full ${
                  isDvrFullscreen ? 'h-screen w-screen' : 'aspect-video sm:rounded-2xl'
                } bg-slate-950 overflow-hidden shadow-2xl select-none flex flex-row`}
              >
                {/* Main DVR Playback Stage (shrinks cleanly beside landscape drawer) */}
                <div
                  onClick={handleDvrStageTap}
                  onPointerMove={(e) => {
                    if (e.pointerType === 'mouse' && dvrPlaying && dvrChromeVisible) {
                      scheduleDvrAutoHide();
                    }
                  }}
                  className="relative flex-1 min-w-0 h-full bg-slate-950 overflow-hidden cursor-pointer"
                >
                  {/* Visual Canvas (Whiteboard Snapshot or Frame) */}
                  {dvrWbSnap && dvrWbSnap.pages?.length ? (
                    <HistoricalWhiteboardOverlay
                      snapshot={dvrWbSnap}
                      label="Session Board Replay"
                      bottomOffsetClass={dvrChromeVisible ? 'bottom-[88px] sm:bottom-[98px]' : 'bottom-3'}
                    />
                  ) : dvrFrameUrl ? (
                    <img
                      src={dvrFrameUrl}
                      alt="Recorded session frame"
                      className="w-full h-full object-contain bg-black"
                    />
                  ) : (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-slate-200 p-6 text-center">
                      <History className="w-10 h-10 text-amber-400 animate-pulse" />
                      <p className="text-sm font-bold">Session DVR Replay Ready</p>
                      <p className="text-xs text-slate-400 max-w-sm">
                        This lecture is saved as a server-backed session replay ({formatVideoTime(dvrMeta.durationMs / 1000)}).
                      </p>
                    </div>
                  )}

                  {/* Hideable Top Header Bar (slides completely out when hidden) */}
                  <div
                    data-dvr-control
                    onClick={(e) => e.stopPropagation()}
                    className={`absolute inset-x-0 top-0 z-20 px-3 sm:px-4 pt-2.5 pb-6 bg-gradient-to-b from-slate-950/90 via-slate-950/55 to-transparent flex items-center justify-between gap-2 transition-[transform,opacity,visibility] duration-250 ease-out ${
                      dvrChromeVisible
                        ? 'translate-y-0 opacity-100 visible pointer-events-auto'
                        : '-translate-y-[120%] opacity-0 invisible pointer-events-none'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0 text-white">
                      <button
                        type="button"
                        onClick={() => {
                          if (isDvrFullscreen) {
                            void exitLiveFullscreenAndLandscape();
                          } else {
                            onClose();
                          }
                        }}
                        aria-label={isDvrFullscreen ? 'Exit fullscreen' : 'Back'}
                        className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                      >
                        <ArrowLeft className="w-4 h-4" />
                      </button>
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-bold truncate leading-tight">
                          {classDoc.title}
                        </p>
                        <p className="text-[10.5px] text-slate-300 truncate">
                          {classDoc.subjectName}
                          {classDoc.chapterTitle ? ` · ${classDoc.chapterTitle}` : ''}
                        </p>
                      </div>
                    </div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-amber-300 bg-amber-500/15 border border-amber-400/25 px-2 py-0.5 rounded-md shrink-0">
                      Board Replay
                    </span>
                  </div>

                  {/* Tap to Unmute overlay when browser blocks DVR audio autoplay */}
                  {dvrAutoplayBlocked && (
                    <button
                      type="button"
                      data-dvr-control
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDvrTapToUnmute();
                      }}
                      className="absolute top-14 left-1/2 -translate-x-1/2 z-30 min-h-[40px] px-4 rounded-full bg-amber-400 hover:bg-amber-300 text-neutral-950 font-bold text-xs sm:text-sm inline-flex items-center gap-2 shadow-[0_10px_30px_rgba(0,0,0,0.6)] border border-white/40 cursor-pointer active:scale-95 transition-colors whitespace-nowrap"
                    >
                      <VolumeX className="w-4 h-4 shrink-0" />
                      <span>Tap to Unmute</span>
                    </button>
                  )}

                  {/* Buffering indicator */}
                  {dvrBuffering && !dvrError && (
                    <div className="pointer-events-none absolute top-4 right-4 z-20 p-2 rounded-full bg-black/65 border border-white/15">
                      <Loader2 className="w-4 h-4 text-white animate-spin" />
                    </div>
                  )}

                  {/* DVR Frame Error Recovery */}
                  {dvrError && (
                    <div
                      data-dvr-control
                      className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 p-6 text-center bg-slate-950/90 text-slate-100"
                    >
                      <AlertCircle className="w-9 h-9 text-rose-400" />
                      <p className="text-sm font-semibold max-w-xs">{dvrError}</p>
                      <button
                        type="button"
                        onClick={() => void loadDvrAt(dvrCursorTs, dvrPlaying)}
                        className="h-10 px-5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                      >
                        <RotateCw className="w-4 h-4" />
                        <span>Retry Frame</span>
                      </button>
                    </div>
                  )}

                  {/* Center Play / Replay Overlay when paused */}
                  {!dvrPlaying && !dvrError && (
                    <button
                      type="button"
                      data-dvr-control
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDvrTogglePlay();
                      }}
                      aria-label={dvrCursorTs >= dvrMeta.newestTs - 500 ? 'Replay session' : 'Play replay'}
                      className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 w-16 h-16 sm:w-18 sm:h-18 rounded-full bg-slate-950/65 hover:bg-blue-600/85 border border-white/25 text-white flex items-center justify-center shadow-[0_12px_40px_rgba(0,0,0,0.55)] transition-transform duration-150 active:scale-95 cursor-pointer backdrop-blur-xl"
                    >
                      {dvrCursorTs >= dvrMeta.newestTs - 500 ? (
                        <RotateCcw className="w-7 h-7 sm:w-8 sm:h-8" />
                      ) : (
                        <Play className="w-7 h-7 sm:w-8 sm:h-8 fill-current ml-0.5" />
                      )}
                    </button>
                  )}

                  {/* Hideable Bottom Controls Bar (collapses 100% off-screen for unobstructed viewing) */}
                  <div
                    data-dvr-control
                    onClick={(e) => e.stopPropagation()}
                    className={`absolute inset-x-0 bottom-0 z-20 p-2 sm:p-3 bg-gradient-to-t from-slate-950/88 via-slate-950/40 to-transparent transition-[transform,opacity,visibility] duration-250 ease-out ${
                      dvrChromeVisible
                        ? 'translate-y-0 opacity-100 visible pointer-events-auto'
                        : 'translate-y-[120%] opacity-0 invisible pointer-events-none'
                    }`}
                  >
                    <div className="rounded-2xl bg-slate-950/80 backdrop-blur-xl border border-white/15 shadow-[0_12px_40px_rgba(0,0,0,0.48)] px-3 sm:px-4 pt-2 pb-2 flex flex-col gap-1">
                      {/* Draggable & Keyboard-Accessible Timeline Scrubber with Chapter Ticks & Hover Tooltip */}
                      <div
                        role="slider"
                        aria-label="DVR replay timeline scrubber"
                        aria-valuemin={0}
                        aria-valuemax={Math.round(dvrMeta.durationMs / 1000)}
                        aria-valuenow={Math.round((dvrCursorTs - dvrMeta.oldestTs) / 1000)}
                        aria-valuetext={`${formatVideoTime((dvrCursorTs - dvrMeta.oldestTs) / 1000)} of ${formatVideoTime(dvrMeta.durationMs / 1000)}`}
                        tabIndex={0}
                        onKeyDown={handleDvrScrubKeyDown}
                        className="relative h-8 flex items-center cursor-pointer group/dvrseek touch-none focus:outline-none focus-visible:ring-1 focus-visible:ring-sky-400 rounded"
                        onPointerDown={handleDvrScrubDown}
                        onPointerMove={handleDvrScrubMove}
                        onPointerUp={handleDvrScrubUp}
                        onPointerCancel={handleDvrScrubUp}
                        onMouseLeave={() => {
                          if (!isDvrScrubbingRef.current) setDvrHoverTime(null);
                        }}
                      >
                        {dvrHoverTime !== null && (
                          <div
                            className="pointer-events-none absolute -top-9 -translate-x-1/2 px-2.5 py-1 rounded-xl bg-slate-950/92 backdrop-blur-xl border border-white/20 text-white shadow-2xl z-20 flex items-center gap-1.5 whitespace-nowrap max-w-[200px]"
                            style={{ left: `${Math.max(8, Math.min(92, dvrHoverPct))}%` }}
                          >
                            <span className="text-[11px] font-bold tabular-nums text-sky-300">
                              {formatVideoTime(dvrHoverTime)}
                            </span>
                            {(() => {
                              const targetTs = dvrMeta.oldestTs + dvrHoverTime * 1000;
                              let best: { label: string } | null = null;
                              for (const ch of dvrChapters) {
                                if (ch.ts <= targetTs + 1500) best = ch;
                              }
                              return best ? (
                                <span className="text-[10.5px] text-slate-200 truncate">{best.label}</span>
                              ) : null;
                            })()}
                          </div>
                        )}
                        <div className="w-full h-1.5 group-hover/dvrseek:h-2 rounded-full bg-white/20 overflow-hidden transition-[height] duration-150 relative">
                          <div
                            className="absolute inset-y-0 left-0 bg-gradient-to-r from-sky-400 via-blue-500 to-indigo-500 rounded-full"
                            style={{
                              width: `${Math.min(100, Math.max(0, ((dvrCursorTs - dvrMeta.oldestTs) / Math.max(1, dvrMeta.durationMs)) * 100))}%`,
                            }}
                          />
                          {dvrChapters.map((ch) => {
                            const pct = Math.max(
                              0,
                              Math.min(100, ((ch.ts - dvrMeta.oldestTs) / Math.max(1, dvrMeta.durationMs)) * 100)
                            );
                            return (
                              <span
                                key={ch.id}
                                className="absolute top-0 bottom-0 w-0.5 bg-slate-950/80"
                                style={{ left: `${pct}%` }}
                              />
                            );
                          })}
                        </div>
                        <div
                          className={`pointer-events-none absolute w-4 h-4 rounded-full bg-white border-2 border-sky-400 shadow-[0_0_12px_rgba(56,189,248,0.75)] -translate-x-1/2 transition-transform duration-150 ${
                            isDvrDragging ? 'scale-125' : 'scale-100'
                          }`}
                          style={{
                            left: `${Math.min(100, Math.max(0, ((dvrCursorTs - dvrMeta.oldestTs) / Math.max(1, dvrMeta.durationMs)) * 100))}%`,
                          }}
                        />
                      </div>

                      {/* Clean Control Bar Row */}
                      <div className="flex items-center justify-between gap-1 text-white">
                        {/* Left: Play/Pause, Chapters, -10s, +10s, Volume, Timecode */}
                        <div className="flex items-center gap-0.5 sm:gap-1 min-w-0">
                          <button
                            type="button"
                            onClick={handleDvrTogglePlay}
                            aria-label={dvrPlaying ? 'Pause replay' : dvrCursorTs >= dvrMeta.newestTs - 500 ? 'Replay session' : 'Play replay'}
                            title={dvrPlaying ? 'Pause (Space)' : 'Play (Space)'}
                            className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center rounded-xl hover:bg-white/15 active:scale-95 transition-transform duration-150 cursor-pointer shrink-0"
                          >
                            {dvrPlaying ? (
                              <Pause className="w-5 h-5 fill-current" />
                            ) : dvrCursorTs >= dvrMeta.newestTs - 500 ? (
                              <RotateCcw className="w-4.5 h-4.5" />
                            ) : (
                              <Play className="w-5 h-5 fill-current ml-0.5" />
                            )}
                          </button>

                          {dvrChapters.length > 0 && (
                            <>
                              <button
                                type="button"
                                onClick={() => jumpDvrChapter(-1)}
                                aria-label="Previous chapter"
                                title="Previous chapter"
                                className="hidden md:flex w-9 h-9 items-center justify-center rounded-xl hover:bg-white/15 active:scale-95 transition-transform cursor-pointer shrink-0"
                              >
                                <SkipBack className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => jumpDvrChapter(1)}
                                aria-label="Next chapter"
                                title="Next chapter"
                                className="hidden md:flex w-9 h-9 items-center justify-center rounded-xl hover:bg-white/15 active:scale-95 transition-transform cursor-pointer shrink-0"
                              >
                                <SkipForward className="w-4 h-4" />
                              </button>
                            </>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              const next = Math.max(dvrMeta.oldestTs, dvrCursorTs - 10000);
                              setDvrCursorTs(next);
                              void loadDvrAt(next, dvrPlaying);
                              scheduleDvrAutoHide();
                            }}
                            aria-label="Rewind 10 seconds"
                            title="Rewind 10s (J / ←)"
                            className="w-8 h-9 sm:w-9 flex items-center justify-center rounded-xl hover:bg-white/15 active:scale-95 transition-transform duration-150 cursor-pointer relative shrink-0"
                          >
                            <RotateCcw className="w-4 h-4 sm:w-4.5 sm:h-4.5" />
                            <span className="absolute text-[7px] font-black mt-0.5 tabular-nums">10</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              const next = Math.min(dvrMeta.newestTs, dvrCursorTs + 10000);
                              setDvrCursorTs(next);
                              void loadDvrAt(next, dvrPlaying);
                              scheduleDvrAutoHide();
                            }}
                            aria-label="Forward 10 seconds"
                            title="Forward 10s (L / →)"
                            className="w-8 h-9 sm:w-9 flex items-center justify-center rounded-xl hover:bg-white/15 active:scale-95 transition-transform duration-150 cursor-pointer relative shrink-0"
                          >
                            <RotateCw className="w-4 h-4 sm:w-4.5 sm:h-4.5" />
                            <span className="absolute text-[7px] font-black mt-0.5 tabular-nums">10</span>
                          </button>

                          <div className="relative flex items-center group/dvrvol shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setDvrAudioMuted((m) => {
                                  const next = !m;
                                  if (!next) setDvrAutoplayBlocked(false);
                                  return next;
                                });
                              }}
                              aria-label={dvrAudioMuted ? 'Unmute audio' : 'Mute audio'}
                              title={dvrAudioMuted ? 'Unmute (M)' : 'Mute (M)'}
                              className="w-8 h-9 sm:w-9 flex items-center justify-center rounded-xl hover:bg-white/15 active:scale-95 transition-transform duration-150 cursor-pointer"
                            >
                              {dvrAudioMuted || dvrAudioVolume === 0 ? (
                                <VolumeX className="w-4 h-4 sm:w-4.5 sm:h-4.5 text-rose-300" />
                              ) : dvrAudioVolume < 0.5 ? (
                                <Volume1 className="w-4 h-4 sm:w-4.5 sm:h-4.5" />
                              ) : (
                                <Volume2 className="w-4 h-4 sm:w-4.5 sm:h-4.5" />
                              )}
                            </button>
                            <div className="hidden sm:flex items-center gap-2 absolute bottom-11 left-1/2 -translate-x-1/2 px-3 py-2 rounded-xl bg-slate-950/96 border border-white/15 shadow-2xl opacity-0 pointer-events-none group-hover/dvrvol:opacity-100 group-hover/dvrvol:pointer-events-auto focus-within:opacity-100 focus-within:pointer-events-auto transition-opacity duration-150 z-40">
                              <input
                                type="range"
                                aria-label="Replay audio volume"
                                min={0}
                                max={1}
                                step={0.05}
                                value={dvrAudioMuted ? 0 : dvrAudioVolume}
                                onChange={(e) => handleDvrVolumeChange(Number(e.target.value))}
                                className="w-24 accent-sky-400 cursor-pointer"
                              />
                              <span className="text-[10.5px] font-semibold tabular-nums text-slate-200 w-8 text-right">
                                {dvrAudioMuted ? '0%' : `${Math.round(dvrAudioVolume * 100)}%`}
                              </span>
                            </div>
                          </div>

                          <span className="text-[10.5px] sm:text-xs font-semibold tabular-nums text-white/95 ml-0.5 whitespace-nowrap shrink-0">
                            {formatVideoTime((dvrCursorTs - dvrMeta.oldestTs) / 1000)}
                            <span className="hidden sm:inline text-white/50">
                              {' '}
                              / {formatVideoTime(dvrMeta.durationMs / 1000)}
                            </span>
                          </span>
                        </div>

                        {/* Right: Speed, Comments, Notes, Settings, Fullscreen */}
                        <div className="flex items-center gap-0.5 sm:gap-1 relative shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              const rates = [0.5, 0.75, 1, 1.25, 1.5, 2];
                              const next = rates[(rates.indexOf(dvrSpeed) + 1) % rates.length];
                              setDvrSpeed(next);
                              if (dvrAudioRef.current) dvrAudioRef.current.playbackRate = next;
                            }}
                            title="Playback speed (< / >)"
                            aria-label={`Playback speed ${dvrSpeed}x`}
                            className={`hidden sm:flex h-9 px-2.5 items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 active:scale-95 text-xs font-bold tabular-nums cursor-pointer whitespace-nowrap ${
                              dvrSpeed !== 1 ? 'text-sky-300' : 'text-white'
                            }`}
                          >
                            {dvrSpeed}x
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setMobileTab('comments');
                              setFullscreenDrawerTab((cur) => (cur === 'comments' ? null : 'comments'));
                            }}
                            title="Comments"
                            aria-label="Comments"
                            className={`flex w-8 h-8 sm:w-9 sm:h-9 items-center justify-center rounded-xl active:scale-95 transition-all cursor-pointer ${
                              fullscreenDrawerTab === 'comments' && (isDvrFullscreen || isDvrLandscape)
                                ? 'bg-sky-500 text-slate-950'
                                : 'bg-white/10 hover:bg-white/20 text-white'
                            }`}
                          >
                            <MessageSquare className="w-4 h-4" />
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setMobileTab('materials');
                              setFullscreenDrawerTab((cur) => (cur === 'materials' ? null : 'materials'));
                            }}
                            title="Notes & Materials"
                            aria-label="Notes and materials"
                            className={`flex w-8 h-8 sm:w-9 sm:h-9 items-center justify-center rounded-xl active:scale-95 transition-all cursor-pointer ${
                              fullscreenDrawerTab === 'materials' && (isDvrFullscreen || isDvrLandscape)
                                ? 'bg-sky-500 text-slate-950'
                                : 'bg-white/10 hover:bg-white/20 text-white'
                            }`}
                          >
                            <FileText className="w-4 h-4" />
                          </button>

                          <button
                            type="button"
                            onClick={() => setDvrSettingsOpen((cur) => (cur === 'none' ? 'main' : 'none'))}
                            title="Speed & Quality"
                            aria-label="Replay settings"
                            className={`w-8 h-8 sm:w-9 sm:h-9 flex items-center justify-center rounded-xl hover:bg-white/20 active:scale-95 transition-all cursor-pointer ${
                              dvrSettingsOpen !== 'none' ? 'bg-white/25 text-sky-300' : 'bg-white/10'
                            }`}
                          >
                            <Settings className="w-4 h-4" />
                          </button>

                          <button
                            type="button"
                            onClick={() => void toggleDvrFullscreen()}
                            title={isDvrFullscreen ? 'Exit fullscreen (F)' : 'Fullscreen (F)'}
                            aria-label={isDvrFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                            className="w-8 h-8 sm:w-9 sm:h-9 flex items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 active:scale-95 transition-all cursor-pointer"
                          >
                            {isDvrFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                          </button>

                          {/* Frosted Glass Settings Popover */}
                          {dvrSettingsOpen !== 'none' && (
                            <div className="absolute bottom-12 right-0 w-60 max-h-[min(62dvh,280px)] overflow-y-auto overscroll-contain rounded-2xl bg-[#14141d]/96 backdrop-blur-md border border-white/12 shadow-2xl text-xs text-slate-100 z-40">
                              {dvrSettingsOpen === 'main' && (
                                <div className="p-2 space-y-1">
                                  <button
                                    type="button"
                                    onClick={() => setDvrSettingsOpen('speed')}
                                    className="w-full px-3 py-2.5 rounded-xl flex items-center justify-between hover:bg-white/10 cursor-pointer"
                                  >
                                    <span className="font-medium text-slate-200">Speed</span>
                                    <span className="px-2.5 py-1 rounded-lg bg-white/10 font-bold tabular-nums inline-flex items-center gap-1">
                                      {dvrSpeed}x <ChevronRight className="w-3 h-3" />
                                    </span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setDvrSettingsOpen('quality')}
                                    className="w-full px-3 py-2.5 rounded-xl flex items-center justify-between hover:bg-white/10 cursor-pointer"
                                  >
                                    <span className="font-medium text-slate-200">Quality</span>
                                    <span className="px-2.5 py-1 rounded-lg bg-white/10 font-bold inline-flex items-center gap-1">
                                      {dvrQuality} <ChevronRight className="w-3 h-3" />
                                    </span>
                                  </button>
                                </div>
                              )}

                              {dvrSettingsOpen === 'speed' && (
                                <div className="py-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setDvrSettingsOpen('main')}
                                    className="w-full px-3.5 py-2 text-left text-[11px] font-bold text-slate-400 border-b border-white/10 hover:bg-white/5 cursor-pointer"
                                  >
                                    ← Speed
                                  </button>
                                  {[0.5, 0.75, 1, 1.25, 1.5, 2].map((r) => (
                                    <button
                                      key={r}
                                      type="button"
                                      onClick={() => {
                                        setDvrSpeed(r);
                                        if (dvrAudioRef.current) dvrAudioRef.current.playbackRate = r;
                                        setDvrSettingsOpen('none');
                                      }}
                                      className="w-full px-3.5 py-2 flex items-center justify-between hover:bg-white/10 cursor-pointer"
                                    >
                                      <span className="tabular-nums">{r === 1 ? '1x (Normal)' : `${r}x`}</span>
                                      {dvrSpeed === r && <Check className="w-3.5 h-3.5 text-blue-400" />}
                                    </button>
                                  ))}
                                </div>
                              )}

                              {dvrSettingsOpen === 'quality' && (
                                <div className="py-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setDvrSettingsOpen('main')}
                                    className="w-full px-3.5 py-2 text-left text-[11px] font-bold text-slate-400 border-b border-white/10 hover:bg-white/5 cursor-pointer"
                                  >
                                    ← Quality
                                  </button>
                                  {(['auto', '720p', '480p', '360p', '240p'] as const).map((ql) => (
                                    <button
                                      key={ql}
                                      type="button"
                                      onClick={() => handleDvrQualityChange(ql)}
                                      className="w-full px-3.5 py-2 flex items-center justify-between hover:bg-white/10 cursor-pointer"
                                    >
                                      <span className="capitalize">{ql === 'auto' ? 'Auto (Source)' : ql}</span>
                                      {dvrQuality === ql && <Check className="w-3.5 h-3.5 text-blue-400" />}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Landscape / Fullscreen Side-by-Side Comments, Notes & Details Drawer */}
                {(isDvrFullscreen || isDvrLandscape) && fullscreenDrawerTab && (
                  <aside
                    data-dvr-control
                    onClick={(e) => e.stopPropagation()}
                    className="relative z-[45] h-full w-[clamp(245px,36vw,360px)] shrink-0 bg-neutral-950/98 border-l border-white/15 text-slate-100 flex flex-col shadow-2xl"
                  >
                    <div className="h-11 px-3 border-b border-white/12 flex items-center justify-between gap-2 shrink-0">
                      <div className="flex items-center gap-1 p-0.5 rounded-lg bg-white/10 min-w-0">
                        <button
                          type="button"
                          onClick={() => setFullscreenDrawerTab('comments')}
                          className={`px-2 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                            fullscreenDrawerTab === 'comments' ? 'bg-sky-500 text-slate-950' : 'text-slate-300 hover:text-white'
                          }`}
                        >
                          Comments
                        </button>
                        <button
                          type="button"
                          onClick={() => setFullscreenDrawerTab('materials')}
                          className={`px-2 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                            fullscreenDrawerTab === 'materials' ? 'bg-sky-500 text-slate-950' : 'text-slate-300 hover:text-white'
                          }`}
                        >
                          Notes
                        </button>
                        <button
                          type="button"
                          onClick={() => setFullscreenDrawerTab('details')}
                          className={`px-2 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                            fullscreenDrawerTab === 'details' ? 'bg-sky-500 text-slate-950' : 'text-slate-300 hover:text-white'
                          }`}
                        >
                          Info
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => setFullscreenDrawerTab(null)}
                        aria-label="Close panel"
                        className="w-8 h-8 rounded-full hover:bg-white/15 flex items-center justify-center cursor-pointer shrink-0"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="flex-1 min-h-0 overflow-hidden">
                      {fullscreenDrawerTab === 'comments' ? (
                        renderCommentsSection(true)
                      ) : fullscreenDrawerTab === 'materials' ? (
                        <div className="overflow-y-auto h-full">{renderMaterialsSection(true)}</div>
                      ) : (
                        <div className="overflow-y-auto h-full">{renderDetails(true)}</div>
                      )}
                    </div>
                  </aside>
                )}
              </div>
            ) : (
              <div className="w-full aspect-video bg-slate-900 sm:rounded-2xl flex flex-col items-center justify-center gap-3 p-6 text-center text-slate-200">
                <Video className="w-10 h-10 text-slate-500" />
                <p className="text-sm font-bold">
                  {classDoc.recordingStatus === 'FAILED'
                    ? 'Recording upload needs retry'
                    : 'Recording is not available yet'}
                </p>
                <p className="text-xs text-slate-400 max-w-sm">
                  {isModerator
                    ? 'Upload the finished video file to publish this replay to students immediately.'
                    : 'Your teacher has not published the video recording for this session yet.'}
                </p>
                {isModerator && (
                  <button
                    type="button"
                    onClick={() => videoUploadRef.current?.click()}
                    disabled={uploading}
                    className="h-10 px-5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                  >
                    {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                    <span>{uploading ? `Uploading ${uploadPct}%` : 'Upload Recording'}</span>
                  </button>
                )}
              </div>
            )}

            {/* Lecture Title & Clean Unboxed Metadata */}
            <div className="px-4 sm:px-6 lg:px-0 py-4 space-y-2 border-b border-slate-200 dark:border-slate-800">
              <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white leading-snug">
                {classDoc.title}
              </h1>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {classDoc.teacherName}
                </span>
                <span aria-hidden="true">·</span>
                <span>{classDoc.subjectName}</span>
                {classDoc.chapterTitle && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{classDoc.chapterTitle}</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <Calendar className="w-3.5 h-3.5" />
                  {classDoc.scheduledDate}
                </span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <Clock className="w-3.5 h-3.5" />
                  {classDoc.recordedDuration || classDoc.recordingDurationSeconds
                    ? formatVideoTime(Number(classDoc.recordedDuration || classDoc.recordingDurationSeconds))
                    : `${classDoc.expectedDurationMinutes} min`}
                </span>
                {dvrMeta?.exists && (
                  <button
                    type="button"
                    onClick={() => void handleExportBoardPdf()}
                    disabled={exportingBoardPdf}
                    className="ml-auto h-8 px-3 rounded-lg bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-sky-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {exportingBoardPdf ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5" />
                    )}
                    Board PDF
                  </button>
                )}
              </div>

              {/* Timestamped Chapters from recorded session */}
              {dvrMeta?.exists && dvrChapters.length > 0 && (
                <div className="pt-2 flex items-center gap-1.5 overflow-x-auto scrollbar-none">
                  {dvrChapters.map((ch) => (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => {
                        setDvrCursorTs(ch.ts);
                        void loadDvrAt(ch.ts, dvrPlaying);
                      }}
                      className="shrink-0 h-7 px-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-blue-600 hover:text-white border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <span className="tabular-nums text-blue-600 dark:text-sky-400 font-bold">
                        {formatVideoTime((ch.ts - dvrMeta.oldestTs) / 1000)}
                      </span>
                      <span className="truncate max-w-[140px]">{ch.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Mobile Tab Switcher */}
            <div className="lg:hidden flex border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              {(
                [
                  { id: 'comments', label: `Comments (${totalComments})` },
                  { id: 'materials', label: `Materials (${resources.length + relatedMaterials.length})` },
                  { id: 'details', label: 'Details' },
                ] as Array<{ id: MobileTab; label: string }>
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setMobileTab(t.id)}
                  className={`flex-1 h-11 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
                    mobileTab === t.id
                      ? 'border-blue-600 text-blue-600 dark:text-sky-400'
                      : 'border-transparent text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* Mobile Active Tab Body */}
            <div className={`lg:hidden px-4 sm:px-6 ${mobileTab === 'comments' ? 'py-4 pb-2' : 'py-5 pb-8'}`}>
              {mobileTab === 'comments' && renderCommentsSection()}
              {mobileTab === 'materials' && renderMaterialsSection()}
              {mobileTab === 'details' && renderDetails()}
            </div>

            {/* Desktop Comments Always Visible Below Video */}
            <div className="hidden lg:block py-6 space-y-6">
              {renderDetails()}
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
                {renderCommentsSection()}
              </div>
            </div>
          </div>

          {/* RIGHT SIDEBAR (Desktop & Tablet): Materials + Quiz */}
          <aside className="hidden lg:block lg:col-span-4 space-y-6">
            {renderMaterialsSection()}
            {classDoc.recordingStatus === 'FAILED' && isModerator && (
              <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>Recording failed to upload automatically. Use Upload Recording above to attach it.</span>
              </div>
            )}
          </aside>
        </div>
      </main>
    </div>
  );
};
