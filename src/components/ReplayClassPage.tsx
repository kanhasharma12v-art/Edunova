import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  History,
  MessageSquare,
} from 'lucide-react';
import { addDoc, collection, doc, onSnapshot, updateDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import type { LiveClass, LiveResource, Quiz, QuizAttempt, StudyMaterial } from '../types';
import { useAuth } from '../context/AuthContext';
import { uploadMedia } from '../lib/storage';
import { CustomVideoPlayer } from './CustomVideoPlayer';
import { HistoricalWhiteboardOverlay, type HistoricalWhiteboardSnapshot } from './HistoricalWhiteboardOverlay';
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
  onClose,
}) => {
  const { currentUser, userProfile, role, sessionToken } = useAuth();
  const isModerator = role === 'teacher' || role === 'admin';
  const currentUid = currentUser?.uid || userProfile?.id || '';
  const currentName = userProfile?.displayName || currentUser?.displayName || (isModerator ? 'Instructor' : 'Student');
  const currentPhoto = userProfile?.photoURL || currentUser?.photoURL || null;

  const [classDoc, setClassDoc] = useState<LiveClass>(liveClass);
  const [resources, setResources] = useState<LiveResource[]>([]);
  const [mobileTab, setMobileTab] = useState<MobileTab>('comments');
  const [fullscreenDrawerTab, setFullscreenDrawerTab] = useState<MobileTab | null>(null);
  const [dvrQuality, setDvrQuality] = useState<'auto' | '240p' | '360p' | '480p' | '720p'>('auto');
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

  const resolveAuthWithToken = useCallback(async (): Promise<ReplayAuthContext> => {
    let token: string | null = null;
    try {
      token = (await currentUser?.getIdToken?.()) || null;
    } catch {}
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
    if (!liveClass.id || classDoc.recordingUrl) return;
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
  }, [liveClass.id, classDoc.recordingUrl]);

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

  // DVR Replay fetcher when user watches server-persisted DVR session
  const loadDvrAt = useCallback(
    async (
      ts: number,
      autoAudio: boolean,
      quality: 'auto' | '240p' | '360p' | '480p' | '720p' = dvrQuality
    ) => {
      const cid = encodeURIComponent(liveClass.id);
      const qualityQuery = quality && quality !== 'auto' ? `&quality=${encodeURIComponent(quality)}` : '';
      try {
        const fr = await fetch(`/api/live/dvr/${cid}/frame?ts=${Math.round(ts)}${qualityQuery}`);
        if (fr.status === 200) {
          const blob = await fr.blob();
          const url = URL.createObjectURL(blob);
          const prev = dvrFrameUrlRef.current;
          dvrFrameUrlRef.current = url;
          setDvrFrameUrl(url);
          if (prev && prev !== url) setTimeout(() => URL.revokeObjectURL(prev), 300);
        }
      } catch {}
      try {
        const wr = await fetch(`/api/live/dvr/${cid}/whiteboard?ts=${Math.round(ts)}`);
        if (wr.ok) {
          const data = await wr.json();
          if (data?.exists && data?.snapshot?.pages?.length) {
            setDvrWbSnap(data.snapshot);
          } else {
            setDvrWbSnap(null);
          }
        }
      } catch {}
      if (autoAudio && dvrMeta?.hasAudio) {
        if (ts < dvrAudioBoundsRef.current.start || ts >= dvrAudioBoundsRef.current.end - 150) {
          try {
            const ar = await fetch(`/api/live/dvr/${cid}/audio?ts=${Math.round(ts)}`);
            if (ar.status === 200) {
              const s = Number(ar.headers.get('X-Dvr-Start-Ts') || ts);
              const e = Number(ar.headers.get('X-Dvr-End-Ts') || s + 3000);
              const blob = await ar.blob();
              const url = URL.createObjectURL(blob);
              if (!dvrAudioRef.current) dvrAudioRef.current = new Audio();
              dvrAudioRef.current.src = url;
              dvrAudioRef.current.playbackRate = dvrSpeed;
              dvrAudioRef.current.currentTime = Math.max(0, (ts - s) / 1000);
              dvrAudioRef.current.play().catch(() => {});
              dvrAudioBoundsRef.current = { start: s, end: e };
            }
          } catch {}
        }
      } else {
        dvrAudioRef.current?.pause();
      }
    },
    [liveClass.id, dvrMeta?.hasAudio, dvrSpeed, dvrQuality]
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
      dvrAudioRef.current?.pause();
      if (dvrFrameUrlRef.current) URL.revokeObjectURL(dvrFrameUrlRef.current);
    };
  }, []);

  // Load Replay Comments from persistent backend
  const loadComments = useCallback(
    async (offset = 0, append = false, sortOverride?: SortMode) => {
      if (!liveClass.id) return;
      if (!append) setCommentsLoading(true);
      setCommentsError(null);
      try {
        const auth = await resolveAuthWithToken();
        const s = sortOverride || sortMode;
        const res = await fetch(
          `/api/replays/${encodeURIComponent(liveClass.id)}/comments?sort=${s}&limit=20&offset=${offset}&viewerId=${encodeURIComponent(currentUid)}`,
          { cache: 'no-store', headers: buildReplayHeaders(auth) }
        );
        if (!res.ok) {
          throw new Error(`Could not load comments (HTTP ${res.status})`);
        }
        const data = await res.json();
        const items: ReplayCommentItem[] = Array.isArray(data?.comments) ? data.comments : [];
        setComments((prev) => (append ? [...prev, ...items] : items));
        setTotalComments(Number(data?.totalWithReplies ?? data?.total ?? items.length));
        setHasMoreComments(Boolean(data?.hasMore));
      } catch (err: any) {
        setCommentsError(err?.message || 'Unable to load replay comments.');
      } finally {
        setCommentsLoading(false);
      }
    },
    [liveClass.id, sortMode, currentUid, resolveAuthWithToken]
  );

  useEffect(() => {
    void loadComments(0, false, sortMode);
  }, [sortMode, liveClass.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSubmitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = commentInput.trim();
    if (!clean || submittingComment) return;
    if (!currentUid) {
      setCommentFeedback('Please sign in to post a comment.');
      return;
    }
    setSubmittingComment(true);
    setCommentFeedback(null);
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
          parentId: replyingTo?.id || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Could not save comment.');
      }
      setCommentInput('');
      setReplyingTo(null);
      await loadComments(0, false, sortMode);
    } catch (err: any) {
      setCommentFeedback(err?.message || 'Failed to post comment.');
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleToggleLike = async (commentId: string) => {
    if (!currentUid) return;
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
      if (!res.ok) return;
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
    } catch {}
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
      await addDoc(collection(db, 'liveClasses', liveClass.id, 'resources'), {
        name: file.name,
        fileUrl: url,
        fileType: file.type || 'application/octet-stream',
        fileSizeBytes: file.size,
        uploadedBy: currentName,
        uploadedAt: new Date().toISOString(),
      });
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
    setUploading(true);
    setUploadPct(0);
    setUploadError(null);
    try {
      const url = await uploadMedia(file, `live_recordings/${Date.now()}_${file.name}`, (p: number) => setUploadPct(p), { folder: 'live_recordings' });
      await updateDoc(doc(db, 'liveClasses', liveClass.id), {
        recordingUrl: url,
        recordingStatus: 'PUBLISHED',
        status: 'AVAILABLE',
        publishedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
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
          : 'pt-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/95 dark:bg-slate-950/95 backdrop-blur-md'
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

      {/* Scrollable comment list ABOVE sticky bottom composer */}
      <div className={compactDark ? 'flex-1 min-h-0 overflow-y-auto pr-1' : 'space-y-1'}>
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

      {/* STICKY BOTTOM composer (matching Screenshot 4!) */}
      <div className={compactDark ? 'shrink-0 mt-2' : 'sticky bottom-0 z-20 -mx-4 px-4 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0 pb-2'}>
        {renderCommentComposer(compactDark)}
      </div>
    </section>
  );

  const renderMaterialsSection = () => (
    <section className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-slate-900 dark:text-white">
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
        <div className="p-6 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-center text-xs text-slate-500 dark:text-slate-400">
          No notes or PDFs attached to this lecture yet.
        </div>
      ) : (
        <div className="divide-y divide-slate-200/80 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          {resources.map((r) => (
            <div key={r.id} className="p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                  <FileText className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {r.name}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Class attachment</p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <a
                  href={r.fileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-8 px-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1"
                >
                  Open <ExternalLink className="w-3 h-3" />
                </a>
                <a
                  href={r.fileUrl}
                  download={r.name}
                  aria-label={`Download ${r.name}`}
                  className="h-8 w-8 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 inline-flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Download className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>
          ))}

          {relatedMaterials.map((m) => (
            <div key={m.id} className="p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <FileText className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {m.title}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {m.chapter || m.subject} · {m.category === 'dpp' ? 'DPP' : m.type.toUpperCase()}
                  </p>
                </div>
              </div>
              {onOpenMaterial ? (
                <button
                  type="button"
                  onClick={() => onOpenMaterial(m)}
                  className="h-8 px-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
                >
                  Open
                </button>
              ) : m.fileUrl ? (
                <a
                  href={m.fileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-8 px-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1"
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
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <ClipboardList className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                {assignedQuiz.title}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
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
                className="flex-1 min-h-[40px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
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
                className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold cursor-pointer"
              >
                View Result
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );

  const renderDetails = () => (
    <div className="space-y-3 text-sm text-slate-600 dark:text-slate-300">
      {classDoc.description ? (
        <p className="leading-relaxed whitespace-pre-wrap">{classDoc.description}</p>
      ) : (
        <p className="text-slate-500 dark:text-slate-400">
          {classDoc.subjectName}
          {classDoc.chapterTitle ? ` · ${classDoc.chapterTitle}` : ''} lecture delivered by{' '}
          {classDoc.teacherName}.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-200/70 dark:border-slate-800">
        <span>Class: {classDoc.classLevel}</span>
        <span>·</span>
        <span>Type: {classDoc.classType || 'Regular Lecture'}</span>
        <span>·</span>
        <span className="tabular-nums">Duration: {classDoc.expectedDurationMinutes} min</span>
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 z-[95] bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col overflow-hidden">
      {/* Compact Sticky Top Bar */}
      <header className="shrink-0 h-14 px-3 sm:px-6 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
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

        {watchRecord?.status === 'watched' ? (
          <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
            <CheckCircle2 className="w-4 h-4" />
            <span>Watched</span>
          </span>
        ) : watchRecord?.status === 'in_progress' ? (
          <span className="text-xs font-semibold text-blue-600 dark:text-sky-400 tabular-nums shrink-0">
            In Progress · {watchRecord.progressPct}%
          </span>
        ) : null}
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
            {classDoc.recordingUrl ? (
              <CustomVideoPlayer
                classId={classDoc.id}
                src={classDoc.recordingUrl}
                title={classDoc.title}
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
                    <div className="overflow-y-auto h-full">{renderMaterialsSection()}</div>
                  ) : fullscreenDrawerTab === 'details' ? (
                    <div className="overflow-y-auto h-full">{renderDetails()}</div>
                  ) : null
                }
                onCloseFullscreenDrawer={() => setFullscreenDrawerTab(null)}
                onProgressUpdate={(rec) => {
                  setWatchRecord(rec);
                  onWatchProgressUpdated?.(rec);
                }}
              />
            ) : dvrMeta?.exists ? (
              <div className="relative w-full aspect-video bg-slate-950 overflow-hidden sm:rounded-2xl shadow-xl">
                {dvrWbSnap && dvrWbSnap.pages?.length ? (
                  <HistoricalWhiteboardOverlay snapshot={dvrWbSnap} label="Recorded Session Board" />
                ) : dvrFrameUrl ? (
                  <img
                    src={dvrFrameUrl}
                    alt="Recorded session frame"
                    className="w-full h-full object-contain bg-black"
                  />
                ) : (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-slate-200 p-6 text-center">
                    <History className="w-9 h-9 text-amber-400" />
                    <p className="text-sm font-bold">Session DVR Replay Ready</p>
                    <p className="text-xs text-slate-400 max-w-sm">
                      This lecture is saved as a server-backed session replay ({formatVideoTime(dvrMeta.durationMs / 1000)}).
                    </p>
                  </div>
                )}
                <div className="absolute inset-x-0 bottom-0 p-3 bg-gradient-to-t from-black/90 to-transparent flex flex-col gap-2">
                  <input
                    type="range"
                    min={dvrMeta.oldestTs}
                    max={Math.max(dvrMeta.oldestTs + 1, dvrMeta.newestTs)}
                    value={dvrCursorTs}
                    onChange={(e) => {
                      const ts = Number(e.target.value);
                      setDvrCursorTs(ts);
                      void loadDvrAt(ts, dvrPlaying);
                    }}
                    className="w-full accent-blue-500 cursor-pointer"
                  />
                  <div className="flex items-center justify-between text-white text-xs">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const next = !dvrPlaying;
                          setDvrPlaying(next);
                          void loadDvrAt(dvrCursorTs, next);
                        }}
                        className="px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 font-bold cursor-pointer"
                      >
                        {dvrPlaying ? 'Pause' : 'Play Replay'}
                      </button>
                      <span className="tabular-nums">
                        {formatVideoTime((dvrCursorTs - dvrMeta.oldestTs) / 1000)} /{' '}
                        {formatVideoTime(dvrMeta.durationMs / 1000)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        value={dvrQuality}
                        onChange={(e) => {
                          const q = e.target.value as 'auto' | '240p' | '360p' | '480p' | '720p';
                          setDvrQuality(q);
                          void loadDvrAt(dvrCursorTs, dvrPlaying, q);
                        }}
                        aria-label="Replay quality"
                        className="bg-slate-800 border border-white/20 rounded px-2 py-1 text-xs font-bold cursor-pointer"
                      >
                        <option value="auto">Auto</option>
                        <option value="240p">240p</option>
                        <option value="360p">360p</option>
                        <option value="480p">480p</option>
                        <option value="720p">720p</option>
                      </select>
                      <select
                        value={dvrSpeed}
                        onChange={(e) => setDvrSpeed(Number(e.target.value))}
                        aria-label="Replay speed"
                        className="bg-slate-800 border border-white/20 rounded px-2 py-1 text-xs font-bold cursor-pointer"
                      >
                        {[0.5, 1, 1.25, 1.5, 2].map((r) => (
                          <option key={r} value={r}>
                            {r}x
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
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
                  {classDoc.recordingDurationSeconds
                    ? formatVideoTime(classDoc.recordingDurationSeconds)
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
            <div className="lg:hidden px-4 sm:px-6 py-5 pb-20">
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
