import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Download,
  CheckCircle2,
  Users,
  BarChart2,
  HelpCircle,
  FolderDown,
  Share2,
  FileText,
  AlertCircle,
  Video,
  Loader2,
  Sparkles,
  Upload,
  ImagePlus,
  Trash2,
  ExternalLink,
  Paperclip,
  RotateCcw,
  RotateCw,
  BookmarkCheck,
} from 'lucide-react';
import {
  collection,
  doc,
  addDoc,
  deleteDoc,
  onSnapshot,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import {
  LiveClass,
  LiveResource,
  LiveQuestion,
  LivePoll,
  LiveAttendanceRecord,
  LectureNoteRecord,
} from '../types';
import { useAuth } from '../context/AuthContext';

interface PostClassHubModalProps {
  isOpen: boolean;
  liveClass: LiveClass;
  onClose: () => void;
}

type TabType = 'recording' | 'notes' | 'resources' | 'qa' | 'polls' | 'attendance';

export const PostClassHubModal: React.FC<PostClassHubModalProps> = ({
  isOpen,
  liveClass,
  onClose,
}) => {
  const { userProfile, currentUser, role } = useAuth();
  const isTeacher = role === 'teacher' || role === 'admin';
  const currentUid = currentUser?.uid || userProfile?.id || '';

  const [activeTab, setActiveTab] = useState<TabType>('recording');
  const [currentClass, setCurrentClass] = useState<LiveClass>(liveClass);

  // Subcollections data
  const [resources, setResources] = useState<LiveResource[]>([]);
  const [questions, setQuestions] = useState<LiveQuestion[]>([]);
  const [polls, setPolls] = useState<LivePoll[]>([]);
  const [attendance, setAttendance] = useState<LiveAttendanceRecord[]>([]);
  const [lectureNotes, setLectureNotes] = useState<LectureNoteRecord | null>(null);
  const [notesLoading, setNotesLoading] = useState(false);
  const [hubError, setHubError] = useState<string | null>(null);
  const [notesCopied, setNotesCopied] = useState(false);

  // Publishing recording & attachment upload state
  const [publishing, setPublishing] = useState(false);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [attachmentTitle, setAttachmentTitle] = useState('');
  const [attachmentLink, setAttachmentLink] = useState('');
  const [showLinkForm, setShowLinkForm] = useState(false);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const fileUploadInputRef = React.useRef<HTMLInputElement | null>(null);

  // Recorded lecture video player state (speed, skip, Resume Watching, error recovery, source resolution)
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const lastVideoProgressSaveRef = React.useRef<number>(0);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [sourceResolution, setSourceResolution] = useState<string | null>(null);
  const [savedResumeSec, setSavedResumeSec] = useState<number | null>(null);
  const [videoReloadKey, setVideoReloadKey] = useState<number>(0);

  const formatSec = (sec: number) => {
    const s = Math.max(0, Math.floor(sec));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    return h > 0
      ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
      : `${m}:${String(r).padStart(2, '0')}`;
  };

  // Load saved student playback progress for this recorded lecture
  useEffect(() => {
    if (!isOpen || !liveClass.id || !currentUid) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(
          `/api/live/dvr/${encodeURIComponent(liveClass.id)}/progress?userId=${encodeURIComponent(currentUid)}`,
          { cache: 'no-store' }
        );
        if (!res.ok || cancelled) return;
        const data = await res.json();
        const posMs = Number(data?.progress?.positionMs || 0);
        const durMs = Number(data?.progress?.durationMs || 0);
        if (posMs >= 5000 && (!durMs || posMs < durMs - 5000)) {
          setSavedResumeSec(posMs / 1000);
        }
      } catch {}
    })();
    return () => {
      cancelled = true;
    };
  }, [isOpen, liveClass.id, currentUid]);

  const persistVideoProgress = (currentTimeSec: number, durationSec: number, force = false) => {
    if (!currentUid || !liveClass.id) return;
    const now = Date.now();
    if (!force && now - lastVideoProgressSaveRef.current < 8000) return;
    lastVideoProgressSaveRef.current = now;
    void (async () => {
      try {
        const token = await currentUser?.getIdToken?.();
        await fetch(`/api/live/dvr/${encodeURIComponent(liveClass.id)}/progress`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            userId: currentUid,
            positionMs: Math.round(currentTimeSec * 1000),
            durationMs: Number.isFinite(durationSec) ? Math.round(durationSec * 1000) : 0,
            cursorTs: 0,
          }),
        });
      } catch {}
    })();
  };

  const applyPlaybackSpeed = (rate: number) => {
    setPlaybackSpeed(rate);
    if (videoRef.current) {
      videoRef.current.playbackRate = rate;
    }
  };

  const skipVideoBy = (deltaSec: number) => {
    const v = videoRef.current;
    if (!v) return;
    const next = Math.max(0, Math.min(Number.isFinite(v.duration) ? v.duration : Infinity, v.currentTime + deltaSec));
    v.currentTime = next;
    persistVideoProgress(next, v.duration, true);
  };

  // Real-time synchronization
  useEffect(() => {
    if (!isOpen || !liveClass.id) return;

    // 1. Live class document listener
    const unsubDoc = onSnapshot(doc(db, 'liveClasses', liveClass.id), (docSnap) => {
      if (docSnap.exists()) {
        setCurrentClass({ id: docSnap.id, ...(docSnap.data() as any) });
      }
    });

    // 2. Resources
    const unsubRes = onSnapshot(
      collection(db, 'liveClasses', liveClass.id, 'resources'),
      (snap) => {
        const items: LiveResource[] = [];
        snap.forEach((d) => items.push({ id: d.id, ...(d.data() as any) }));
        setResources(items);
      }
    );

    // 3. Questions
    const unsubQ = onSnapshot(
      collection(db, 'liveClasses', liveClass.id, 'questions'),
      (snap) => {
        const items: LiveQuestion[] = [];
        snap.forEach((d) => items.push({ id: d.id, ...(d.data() as any) }));
        setQuestions(items);
      }
    );

    // 4. Polls
    const unsubPolls = onSnapshot(
      collection(db, 'liveClasses', liveClass.id, 'polls'),
      (snap) => {
        const items: LivePoll[] = [];
        snap.forEach((d) => items.push({ id: d.id, ...(d.data() as any) }));
        setPolls(items);
      }
    );

    // 5. Attendance
    const unsubAtt = onSnapshot(
      collection(db, 'liveClasses', liveClass.id, 'attendance'),
      (snap) => {
        const items: LiveAttendanceRecord[] = [];
        snap.forEach((d) => items.push({ id: d.id, ...(d.data() as any) }));
        setAttendance(items);
      }
    );

    // 6. AI Lecture Notes
    const unsubNotes = onSnapshot(doc(db, 'lectureNotes', liveClass.id), (snap) => {
      if (snap.exists()) {
        setLectureNotes({ id: snap.id, ...(snap.data() as any) } as LectureNoteRecord);
      } else {
        setLectureNotes(null);
      }
    });

    return () => {
      unsubDoc();
      unsubRes();
      unsubQ();
      unsubPolls();
      unsubAtt();
      unsubNotes();
    };
  }, [isOpen, liveClass.id]);

  // Publish Recording to Students (Teacher)
  const handlePublishRecording = async () => {
    try {
      setPublishing(true);
      setHubError(null);
      const publishedAt = new Date().toISOString();
      await setDoc(
        doc(db, 'liveClasses', liveClass.id),
        {
          recordingStatus: 'PUBLISHED',
          status: 'AVAILABLE',
          publishedAt,
          updatedAt: publishedAt,
        },
        { merge: true }
      );
      const token = localStorage.getItem('edunova_session_token') || '';
      fetch(`/api/classes/${encodeURIComponent(liveClass.id)}/recording`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-edunova-role': role || 'teacher',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          recordingStatus: 'PUBLISHED',
          recordingUrl: currentClass.recordingUrl,
          recordingDurationSeconds: currentClass.recordingDurationSeconds,
          status: 'AVAILABLE',
          publishedAt,
        }),
      }).catch(() => {});
      setUploadSuccess('Recording published! Students can now watch the replay.');
      setTimeout(() => setUploadSuccess(null), 5000);
    } catch (err: any) {
      setHubError('Failed to publish recording: ' + (err?.message || 'Unknown error'));
    } finally {
      setPublishing(false);
    }
  };

  // Manual recording upload fallback (e.g. if browser recording was interrupted)
  const handleUploadRecordingFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !isTeacher) return;
    setUploadingFile(true);
    setHubError(null);
    setUploadSuccess(null);
    try {
      const token = localStorage.getItem('edunova_session_token') || '';
      const res = await fetch('/api/upload/media-binary?folder=live_recordings', {
        method: 'POST',
        headers: {
          'Content-Type': file.type || 'video/webm',
          'x-edunova-role': role || 'teacher',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: file,
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData?.error || `Upload failed (${res.status})`);
      }
      const data = await res.json();
      if (!data?.url) throw new Error('Server did not return a video URL.');
      const nowIso = new Date().toISOString();
      await setDoc(
        doc(db, 'liveClasses', liveClass.id),
        {
          recordingStatus: 'READY',
          recordingUrl: data.url,
          updatedAt: nowIso,
        },
        { merge: true }
      );
      fetch(`/api/classes/${encodeURIComponent(liveClass.id)}/recording`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-edunova-role': role || 'teacher',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          recordingStatus: 'READY',
          recordingUrl: data.url,
        }),
      }).catch(() => {});
      setUploadSuccess('Recording uploaded and ready to preview & publish!');
    } catch (err: any) {
      setHubError(err?.message || 'Could not upload recording file.');
    } finally {
      setUploadingFile(false);
    }
  };

  // Upload image/PDF/file attachment to Replay / Class Materials (Teacher/Admin)
  const handleUploadAttachment = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !isTeacher) return;
    if (file.size > 15 * 1024 * 1024) {
      setHubError('File must be smaller than 15 MB.');
      return;
    }
    setUploadingFile(true);
    setHubError(null);
    setUploadSuccess(null);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Could not read file.'));
        reader.readAsDataURL(file);
      });

      const res = await fetch('/api/upload/media', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileBase64: dataUrl,
          fileName: file.name,
          mimeType: file.type,
          folder: file.type.startsWith('image/') ? 'whiteboard_images' : 'materials',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.url) {
        throw new Error(data?.error || 'Upload failed.');
      }

      const displayName = attachmentTitle.trim() || file.name;
      await addDoc(collection(db, 'liveClasses', liveClass.id, 'resources'), {
        classId: liveClass.id,
        name: displayName,
        fileUrl: data.url,
        fileType: file.type || 'application/octet-stream',
        fileSize: file.size,
        uploadedBy: currentUid || 'teacher',
        uploadedByName: userProfile?.displayName || liveClass.teacherName || 'Teacher',
        createdAt: new Date().toISOString(),
      });
      setAttachmentTitle('');
      setUploadSuccess(`Added "${displayName}" to this class replay.`);
      setTimeout(() => setUploadSuccess(null), 4000);
    } catch (err: any) {
      setHubError(err?.message || 'Could not upload file.');
    } finally {
      setUploadingFile(false);
    }
  };

  const handleAddResourceLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = attachmentTitle.trim();
    const url = attachmentLink.trim();
    if (!name || !/^https?:\/\//i.test(url)) {
      setHubError('Please enter a valid title and http(s) link.');
      return;
    }
    try {
      await addDoc(collection(db, 'liveClasses', liveClass.id, 'resources'), {
        classId: liveClass.id,
        name,
        fileUrl: url,
        fileType: 'link',
        uploadedBy: currentUid || 'teacher',
        uploadedByName: userProfile?.displayName || liveClass.teacherName || 'Teacher',
        createdAt: new Date().toISOString(),
      });
      setAttachmentTitle('');
      setAttachmentLink('');
      setShowLinkForm(false);
      setUploadSuccess(`Added link "${name}".`);
      setTimeout(() => setUploadSuccess(null), 4000);
    } catch (err: any) {
      setHubError(err?.message || 'Could not add link.');
    }
  };

  const handleDeleteAttachment = async (resId: string) => {
    if (!isTeacher) return;
    try {
      await deleteDoc(doc(db, 'liveClasses', liveClass.id, 'resources', resId));
    } catch {
      setHubError('Could not remove attachment.');
    }
  };

  // Generate real Gemini AI Lecture Notes (Teacher/Admin)
  const handleGenerateAiNotes = async () => {
    if (!isTeacher) return;
    setNotesLoading(true);
    setHubError(null);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 50_000);
    try {
      const token = localStorage.getItem('edunova_session_token') || '';
      const chatHighlights = questions
        .slice(-12)
        .map((q) => `${q.studentName}: ${q.question}`)
        .join('\n');
      const res = await fetch('/api/notes/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          role: role || 'teacher',
          classId: liveClass.id,
          title: currentClass.title,
          subject: currentClass.subjectName,
          chapter: currentClass.chapterTitle,
          chatHighlights,
        }),
        signal: controller.signal,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Could not generate AI notes.');
      if (data?.notes) {
        await setDoc(doc(db, 'lectureNotes', liveClass.id), data.notes, { merge: true });
        setLectureNotes(data.notes as LectureNoteRecord);
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        setHubError('AI notes generation timed out. Please try again.');
      } else {
        setHubError(err?.message || 'Failed to generate AI notes.');
      }
    } finally {
      clearTimeout(timeoutId);
      setNotesLoading(false);
    }
  };

  const handleApproveNotes = async () => {
    if (!isTeacher || !lectureNotes) return;
    setHubError(null);
    try {
      await updateDoc(doc(db, 'lectureNotes', liveClass.id), {
        approvedByTeacher: true,
        teacherEditedBy: userProfile?.displayName || 'Instructor',
        updatedAt: new Date().toISOString(),
      });
    } catch (err: any) {
      setHubError(err?.message || 'Could not approve notes.');
    }
  };

  const handleCopyNotes = async () => {
    if (!lectureNotes) return;
    const text = [
      `${lectureNotes.title} (${lectureNotes.subject})`,
      '',
      `SUMMARY:\n${lectureNotes.summary}`,
      lectureNotes.keyConcepts.length ? `\nKEY CONCEPTS:\n- ${lectureNotes.keyConcepts.join('\n- ')}` : '',
      lectureNotes.formulas.length ? `\nFORMULAS:\n- ${lectureNotes.formulas.join('\n- ')}` : '',
      lectureNotes.revisionPoints.length ? `\nREVISION POINTS:\n- ${lectureNotes.revisionPoints.join('\n- ')}` : '',
      lectureNotes.practiceQuestions.length ? `\nPRACTICE QUESTIONS:\n- ${lectureNotes.practiceQuestions.join('\n- ')}` : '',
    ].filter(Boolean).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setNotesCopied(true);
      setTimeout(() => setNotesCopied(false), 2000);
    } catch {
      setHubError('Could not copy notes to clipboard.');
    }
  };

  if (!isOpen) return null;

  // Student specific attendance record
  const myAttendance = attendance.find((a) => a.studentId === currentUid);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div className="fixed inset-0 z-[110] flex items-center justify-center p-2.5 sm:p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in">
      <div className="bg-white dark:bg-slate-900 w-full max-w-4xl rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col max-h-[90dvh]">
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/50 dark:bg-slate-900/50 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] sm:text-xs font-bold tracking-wider uppercase text-blue-600 dark:text-blue-400">
                  EduNova Post-Class Hub
                </span>
                <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full uppercase bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                  {currentClass.status}
                </span>
              </div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate">
                {currentClass.title}
              </h2>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="px-3 sm:px-6 border-b border-slate-100 dark:border-slate-800 flex items-center gap-4 sm:gap-5 overflow-x-auto flex-nowrap text-xs font-bold text-slate-500 shrink-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <button
            onClick={() => setActiveTab('recording')}
            className={`py-3 border-b-2 flex items-center gap-1.5 transition whitespace-nowrap shrink-0 ${
              activeTab === 'recording'
                ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                : 'border-transparent hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Video className="w-3.5 h-3.5 shrink-0" />
            <span>Recording Replay</span>
          </button>

          <button
            onClick={() => setActiveTab('notes')}
            className={`py-3 border-b-2 flex items-center gap-1.5 transition whitespace-nowrap shrink-0 ${
              activeTab === 'notes'
                ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                : 'border-transparent hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <FileText className="w-3.5 h-3.5 shrink-0" />
            <span>AI Notes</span>
          </button>

          <button
            onClick={() => setActiveTab('resources')}
            className={`py-3 border-b-2 flex items-center gap-1.5 transition whitespace-nowrap shrink-0 ${
              activeTab === 'resources'
                ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                : 'border-transparent hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <FolderDown className="w-3.5 h-3.5 shrink-0" />
            <span>Class Materials ({resources.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('qa')}
            className={`py-3 border-b-2 flex items-center gap-1.5 transition whitespace-nowrap shrink-0 ${
              activeTab === 'qa'
                ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                : 'border-transparent hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <HelpCircle className="w-3.5 h-3.5 shrink-0" />
            <span>Q&A Summary ({questions.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('polls')}
            className={`py-3 border-b-2 flex items-center gap-1.5 transition whitespace-nowrap shrink-0 ${
              activeTab === 'polls'
                ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                : 'border-transparent hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <BarChart2 className="w-3.5 h-3.5 shrink-0" />
            <span>Poll Results ({polls.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('attendance')}
            className={`py-3 border-b-2 flex items-center gap-1.5 transition whitespace-nowrap shrink-0 ${
              activeTab === 'attendance'
                ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                : 'border-transparent hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Users className="w-3.5 h-3.5 shrink-0" />
            <span>Attendance & Stats</span>
          </button>
        </div>

        {/* Content Body */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1">
          {hubError ? (
            <div className="mb-4 p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-200 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{hubError}</span>
            </div>
          ) : null}

          {uploadSuccess && activeTab !== 'resources' ? (
            <div className="mb-4 p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{uploadSuccess}</span>
            </div>
          ) : null}

          {/* Prominent Publish Recording CTA immediately after a live class ends */}
          {isTeacher &&
            currentClass.recordingStatus !== 'PUBLISHED' &&
            (currentClass.recordingUrl ||
              currentClass.recordingStatus === 'READY' ||
              currentClass.recordingStatus === 'PROCESSING') && (
              <div className="mb-4 p-4 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
                    {currentClass.recordingStatus === 'PROCESSING' && !currentClass.recordingUrl ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : (
                      <Video className="w-5 h-5" />
                    )}
                  </div>
                  <div>
                    <h4 className="text-sm font-extrabold">
                      {currentClass.recordingUrl || currentClass.recordingStatus === 'READY'
                        ? 'Class Recording Ready to Publish!'
                        : 'Finalizing Auto-Recording...'}
                    </h4>
                    <p className="text-xs text-white/85">
                      {currentClass.recordingUrl || currentClass.recordingStatus === 'READY'
                        ? 'Publish now so students can watch this replay and revise anytime.'
                        : 'Your recording stopped automatically when the class ended. Publish unlocks in a moment.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handlePublishRecording}
                  disabled={publishing || (!currentClass.recordingUrl && currentClass.recordingStatus !== 'READY')}
                  className="px-4 py-2.5 rounded-xl bg-white text-blue-700 hover:bg-sky-50 disabled:opacity-60 font-bold text-xs flex items-center justify-center gap-2 shrink-0 cursor-pointer shadow-md"
                >
                  {publishing ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Publishing...</span>
                    </>
                  ) : (
                    <>
                      <Share2 className="w-3.5 h-3.5" />
                      <span>Publish Recording</span>
                    </>
                  )}
                </button>
              </div>
            )}

          {/* TAB: AI LECTURE NOTES */}
          {activeTab === 'notes' && (
            <div className="space-y-4">
              {!lectureNotes ? (
                <div className="p-8 text-center rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 space-y-3">
                  <Sparkles className="w-8 h-8 mx-auto text-blue-500" />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    No Lecture Notes Yet
                  </h3>
                  <p className="text-xs text-slate-500 max-w-sm mx-auto">
                    {isTeacher
                      ? 'Generate structured NCERT/JEE/NEET summary, formulas, revision points, and practice questions from this class.'
                      : 'Lecture notes will appear here once published by your instructor.'}
                  </p>
                  {isTeacher ? (
                    <button
                      type="button"
                      onClick={handleGenerateAiNotes}
                      disabled={notesLoading}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-50"
                    >
                      {notesLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                      Generate AI Lecture Notes
                    </button>
                  ) : null}
                </div>
              ) : !isTeacher && !lectureNotes.approvedByTeacher ? (
                <div className="p-6 text-center rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200">
                  AI-generated lecture notes are currently under review by your instructor and will appear here once approved.
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                    <div className="flex items-center gap-2">
                      <span
                        className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase ${
                          lectureNotes.approvedByTeacher
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                            : 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
                        }`}
                      >
                        {lectureNotes.approvedByTeacher
                          ? 'Teacher Approved'
                          : 'AI Generated • Pending Review'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleCopyNotes}
                        className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200"
                      >
                        {notesCopied ? 'Copied!' : 'Copy Notes'}
                      </button>
                      {isTeacher && !lectureNotes.approvedByTeacher ? (
                        <button
                          type="button"
                          onClick={handleApproveNotes}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Approve &amp; Publish
                        </button>
                      ) : null}
                      {isTeacher ? (
                        <button
                          type="button"
                          onClick={handleGenerateAiNotes}
                          disabled={notesLoading}
                          className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-50"
                        >
                          {notesLoading ? 'Regenerating...' : 'Regenerate'}
                        </button>
                      ) : null}
                    </div>
                  </div>

                  {(lectureNotes as any).boardSnapshotUrl ? (
                    <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
                      <div className="flex items-center justify-between">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                          Written Board Notes
                        </h4>
                        <a
                          href={(lectureNotes as any).boardSnapshotUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs font-semibold text-blue-600 hover:underline"
                        >
                          Open Full Size
                        </a>
                      </div>
                      <img
                        src={(lectureNotes as any).boardSnapshotUrl}
                        alt="Written whiteboard notes"
                        className="w-full max-h-64 object-contain rounded-xl bg-white border border-slate-200"
                      />
                    </div>
                  ) : null}

                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 space-y-1.5">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">Summary</h4>
                    <p className="text-sm text-slate-800 dark:text-slate-100 leading-relaxed">{lectureNotes.summary}</p>
                  </div>

                  {lectureNotes.formulas.length > 0 ? (
                    <div className="p-4 rounded-2xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900 space-y-2">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-blue-700 dark:text-blue-300">Key Formulas</h4>
                      <ul className="space-y-1 text-sm font-mono text-slate-800 dark:text-slate-100">
                        {lectureNotes.formulas.map((f, i) => (
                          <li key={i}>• {f}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  {lectureNotes.keyConcepts.length > 0 ? (
                    <div className="space-y-1.5">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">Key Concepts</h4>
                      <ul className="list-disc pl-5 space-y-1 text-sm text-slate-700 dark:text-slate-200">
                        {lectureNotes.keyConcepts.map((c, i) => (
                          <li key={i}>{c}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  {lectureNotes.revisionPoints.length > 0 ? (
                    <div className="space-y-1.5">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">Revision Points</h4>
                      <ul className="list-disc pl-5 space-y-1 text-sm text-slate-700 dark:text-slate-200">
                        {lectureNotes.revisionPoints.map((r, i) => (
                          <li key={i}>{r}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  {lectureNotes.practiceQuestions.length > 0 ? (
                    <div className="space-y-1.5">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">Practice Questions</h4>
                      <ol className="list-decimal pl-5 space-y-1 text-sm text-slate-700 dark:text-slate-200">
                        {lectureNotes.practiceQuestions.map((q, i) => (
                          <li key={i}>{q}</li>
                        ))}
                      </ol>
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          )}

          {/* TAB 1: RECORDING REPLAY */}
          {activeTab === 'recording' && (
            <div className="space-y-4">
              {currentClass.recordingUrl ? (
                <div className="space-y-4">
                  {savedResumeSec !== null && (
                    <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-semibold text-amber-900 dark:text-amber-200">
                        <BookmarkCheck className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                        <span>Resume where you left off ({formatSec(savedResumeSec)})</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            const v = videoRef.current;
                            if (v) {
                              v.currentTime = savedResumeSec;
                              v.play().catch(() => {});
                            }
                            setSavedResumeSec(null);
                          }}
                          className="px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-[11px] cursor-pointer"
                        >
                          Resume
                        </button>
                        <button
                          type="button"
                          onClick={() => setSavedResumeSec(null)}
                          className="px-2 py-1 rounded-lg text-amber-800 dark:text-amber-300 hover:bg-amber-200/40 text-[11px] font-semibold cursor-pointer"
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="relative aspect-video bg-black rounded-2xl overflow-hidden border border-slate-800 shadow-xl">
                    {videoError ? (
                      <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center bg-slate-950 text-slate-200">
                        <AlertCircle className="w-8 h-8 text-rose-400" />
                        <p className="text-sm font-bold">{videoError}</p>
                        <p className="text-xs text-slate-400 max-w-sm">
                          Check your internet connection and retry, or open the direct file link below.
                        </p>
                        <div className="flex flex-wrap items-center justify-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setVideoError(null);
                              setVideoReloadKey((k) => k + 1);
                            }}
                            className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                          >
                            Retry Playback
                          </button>
                          <a
                            href={currentClass.recordingUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold inline-flex items-center gap-1"
                          >
                            Open Video <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      </div>
                    ) : (
                      <video
                        key={videoReloadKey}
                        ref={videoRef}
                        controls
                        playsInline
                        preload="metadata"
                        src={currentClass.recordingUrl}
                        className="w-full h-full object-contain"
                        onLoadedMetadata={(e) => {
                          const v = e.currentTarget;
                          v.playbackRate = playbackSpeed;
                          if (v.videoWidth > 0 && v.videoHeight > 0) {
                            setSourceResolution(`${v.videoWidth}×${v.videoHeight}`);
                          }
                        }}
                        onTimeUpdate={(e) => {
                          const v = e.currentTarget;
                          if (!v.paused && v.currentTime > 1) {
                            persistVideoProgress(v.currentTime, v.duration, false);
                          }
                        }}
                        onPause={(e) => {
                          const v = e.currentTarget;
                          if (v.currentTime > 1) {
                            persistVideoProgress(v.currentTime, v.duration, true);
                          }
                        }}
                        onError={() => {
                          setVideoError('Could not load this recording stream.');
                        }}
                      />
                    )}
                  </div>

                  {/* Playback controls strip (honest single-source resolution + 0.5x–2x speed + skip) */}
                  {!videoError && (
                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => skipVideoBy(-10)}
                          className="h-8 px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold inline-flex items-center gap-1 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800"
                          title="Back 10 seconds"
                        >
                          <RotateCcw className="w-3.5 h-3.5" /> 10s
                        </button>
                        <button
                          type="button"
                          onClick={() => skipVideoBy(10)}
                          className="h-8 px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold inline-flex items-center gap-1 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800"
                          title="Forward 10 seconds"
                        >
                          10s <RotateCw className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="flex items-center gap-2">
                        {sourceResolution && (
                          <span className="text-[10.5px] font-semibold text-slate-500 dark:text-slate-400">
                            Source: {sourceResolution}
                          </span>
                        )}
                        <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                          <span>Speed</span>
                          <select
                            value={playbackSpeed}
                            onChange={(e) => applyPlaybackSpeed(Number(e.target.value))}
                            className="h-8 px-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer"
                          >
                            {[0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((r) => (
                              <option key={r} value={r}>
                                {r}x
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                    </div>
                  )}

                  {/* Teacher Publish Status & Controls */}
                  {isTeacher && currentClass.recordingStatus !== 'PUBLISHED' && (
                    <div className="p-4 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/60 rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-3">
                      <div>
                        <h4 className="font-bold text-blue-900 dark:text-blue-200 text-sm">
                          Review Complete Recording
                        </h4>
                        <p className="text-xs text-blue-700 dark:text-blue-400">
                          Verify video playback before releasing to enrolled students.
                        </p>
                      </div>
                      <button
                        onClick={handlePublishRecording}
                        disabled={publishing}
                        className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-md shadow-blue-500/20 flex items-center gap-2 cursor-pointer transition disabled:opacity-50"
                      >
                        {publishing ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Publishing...</span>
                          </>
                        ) : (
                          <>
                            <Share2 className="w-3.5 h-3.5" />
                            <span>Publish to Students</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}
                  {/* Teacher quick upload bar directly under Replay */}
                  {isTeacher && (
                    <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 font-semibold">
                        <Paperclip className="w-4 h-4 text-blue-500 shrink-0" />
                        <span>Attach notes, slides, PDFs, or images to this replay ({resources.length} attached)</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => fileUploadInputRef.current?.click()}
                        disabled={uploadingFile}
                        className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                      >
                        {uploadingFile ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImagePlus className="w-3.5 h-3.5" />}
                        <span>{uploadingFile ? 'Uploading...' : 'Add File / Image'}</span>
                      </button>
                    </div>
                  )}

                  {/* Inline replay attachment chips */}
                  {resources.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                        Replay Attachments ({resources.length})
                      </h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {resources.slice(0, 6).map((res) => {
                          const isImg =
                            res.fileType?.startsWith('image/') ||
                            /\.(png|jpe?g|webp|gif)(\?|$)/i.test(res.fileUrl || '');
                          return (
                            <div
                              key={res.id}
                              className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700 flex items-center gap-2.5"
                            >
                              {isImg ? (
                                <button
                                  type="button"
                                  onClick={() => setPreviewImageUrl(res.fileUrl)}
                                  className="w-11 h-11 rounded-lg overflow-hidden bg-black/10 shrink-0 cursor-pointer"
                                >
                                  <img src={res.fileUrl} alt={res.name} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                                </button>
                              ) : (
                                <div className="w-11 h-11 rounded-lg bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                                  <FileText className="w-5 h-5" />
                                </div>
                              )}
                              <div className="min-w-0 flex-1">
                                <p className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate">{res.name}</p>
                                <a
                                  href={res.fileUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
                                >
                                  Open <ExternalLink className="w-3 h-3" />
                                </a>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-center py-14 bg-slate-50 dark:bg-slate-800/40 rounded-3xl border border-slate-200/80 dark:border-slate-800 space-y-3 p-6">
                  <div className="w-14 h-14 rounded-full bg-slate-200 dark:bg-slate-700 flex items-center justify-center mx-auto text-slate-400">
                    <Video className="w-7 h-7" />
                  </div>
                  <h4 className="font-bold text-slate-800 dark:text-slate-200 text-base">
                    {currentClass.recordingStatus === 'FAILED'
                      ? 'Recording Upload Needs Retry'
                      : 'Recording In Processing'}
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                    {currentClass.recordingPreference === 'no_record'
                      ? 'This session was scheduled as a live-only lecture without automated recording.'
                      : currentClass.recordingStatus === 'FAILED'
                      ? 'Automatic recording could not finish uploading. You can upload a video recording manually below.'
                      : 'The video stream is finalizing. If it takes too long, you can also upload a recorded video file directly.'}
                  </p>
                  {isTeacher && (
                    <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
                      <label className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer">
                        <Upload className="w-3.5 h-3.5" />
                        <span>{uploadingFile ? 'Uploading...' : 'Upload Recording Video'}</span>
                        <input
                          type="file"
                          accept="video/*"
                          className="hidden"
                          disabled={uploadingFile}
                          onChange={handleUploadRecordingFile}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => fileUploadInputRef.current?.click()}
                        disabled={uploadingFile}
                        className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {uploadingFile ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImagePlus className="w-3.5 h-3.5" />}
                        <span>Attach Notes / Images</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

            </div>
          )}

          {/* Single shared hidden file input for teachers */}
          {isTeacher && (
            <input
              ref={fileUploadInputRef}
              type="file"
              accept="image/*,.pdf,.doc,.docx,.ppt,.pptx,.txt,.csv"
              className="hidden"
              onChange={handleUploadAttachment}
            />
          )}

          {/* TAB 2: RESOURCES & IMAGES */}
          {activeTab === 'resources' && (
            <div className="space-y-4">
              {uploadSuccess && (
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-semibold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{uploadSuccess}</span>
                </div>
              )}

              {isTeacher && (
                <div className="p-4 rounded-2xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/80 dark:border-blue-800/50 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                    <input
                      type="text"
                      value={attachmentTitle}
                      onChange={(e) => setAttachmentTitle(e.target.value)}
                      placeholder="Optional title (e.g. Ray Optics Diagram, HW Sheet)..."
                      className="flex-1 h-10 px-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
                    />
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => fileUploadInputRef.current?.click()}
                        disabled={uploadingFile}
                        className="h-10 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                      >
                        {uploadingFile ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                        <span>{uploadingFile ? 'Uploading...' : 'Upload File / Image'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowLinkForm((v) => !v)}
                        className="h-10 px-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs cursor-pointer"
                      >
                        + Link
                      </button>
                    </div>
                  </div>
                  {showLinkForm && (
                    <form onSubmit={handleAddResourceLink} className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="url"
                        value={attachmentLink}
                        onChange={(e) => setAttachmentLink(e.target.value)}
                        placeholder="https://..."
                        className="flex-1 h-9 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
                      />
                      <button
                        type="submit"
                        className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs cursor-pointer"
                      >
                        Save Link
                      </button>
                    </form>
                  )}
                </div>
              )}

              {resources.length === 0 ? (
                <div className="text-center py-14 text-slate-500 text-xs">
                  No lecture notes, images, or files were attached to this session yet.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {resources.map((res) => {
                    const isImg =
                      res.fileType?.startsWith('image/') ||
                      /\.(png|jpe?g|webp|gif)(\?|$)/i.test(res.fileUrl || '');
                    return (
                      <div
                        key={res.id}
                        className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 flex flex-col gap-3"
                      >
                        {isImg && (
                          <button
                            type="button"
                            onClick={() => setPreviewImageUrl(res.fileUrl)}
                            className="w-full h-36 rounded-xl overflow-hidden bg-slate-200 dark:bg-slate-900 cursor-pointer"
                          >
                            <img src={res.fileUrl} alt={res.name} loading="lazy" decoding="async" className="w-full h-full object-contain" />
                          </button>
                        )}
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            {!isImg && (
                              <div className="w-9 h-9 rounded-xl bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                                <FileText className="w-5 h-5" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <h4 className="font-bold text-slate-800 dark:text-slate-200 text-sm truncate">
                                {res.name}
                              </h4>
                              <span className="text-[11px] text-slate-400 block truncate">
                                By {res.uploadedByName}
                              </span>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <a
                              href={res.fileUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-sm"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>Open</span>
                            </a>
                            {isTeacher && (
                              <button
                                type="button"
                                onClick={() => handleDeleteAttachment(res.id)}
                                className="w-8 h-8 rounded-xl bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 text-rose-600 dark:text-rose-400 flex items-center justify-center cursor-pointer"
                                aria-label="Remove attachment"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Image Lightbox Preview */}
              {previewImageUrl && (
                <div
                  className="fixed inset-0 z-[100] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
                  onClick={() => setPreviewImageUrl(null)}
                >
                  <button
                    type="button"
                    onClick={() => setPreviewImageUrl(null)}
                    className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                  <img
                    src={previewImageUrl}
                    alt="Preview"
                    className="max-w-full max-h-[88vh] rounded-2xl object-contain shadow-2xl"
                    onClick={(e) => e.stopPropagation()}
                  />
                </div>
              )}
            </div>
          )}

          {/* TAB 3: Q&A */}
          {activeTab === 'qa' && (
            <div className="space-y-3">
              {questions.length === 0 ? (
                <div className="text-center py-16 text-slate-500 text-xs">
                  No questions were recorded during this classroom session.
                </div>
              ) : (
                questions.map((q) => (
                  <div
                    key={q.id}
                    className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-800 dark:text-slate-200 text-xs">
                        Student: {q.studentName}
                      </span>
                      <span
                        className={`text-[9px] font-bold px-2 py-0.5 rounded-full uppercase ${
                          q.status === 'ANSWERED'
                            ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-400'
                            : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {q.status}
                      </span>
                    </div>
                    <p className="text-xs text-slate-700 dark:text-slate-300">{q.question}</p>
                  </div>
                ))
              )}
            </div>
          )}

          {/* TAB 4: POLLS */}
          {activeTab === 'polls' && (
            <div className="space-y-4">
              {polls.length === 0 ? (
                <div className="text-center py-16 text-slate-500 text-xs">
                  No polls were conducted during this session.
                </div>
              ) : (
                polls.map((p) => {
                  const totalVotes = Object.keys(p.responses || {}).length;
                  return (
                    <div
                      key={p.id}
                      className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 space-y-3"
                    >
                      <h4 className="font-bold text-slate-800 dark:text-slate-200 text-sm">
                        {p.question}
                      </h4>
                      <div className="space-y-2">
                        {p.options.map((opt) => {
                          const votes = opt.votesCount || 0;
                          const pct = totalVotes > 0 ? Math.round((votes / totalVotes) * 100) : 0;
                          return (
                            <div
                              key={opt.id}
                              className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 relative overflow-hidden text-xs"
                            >
                              <div
                                className="absolute inset-y-0 left-0 bg-blue-100 dark:bg-blue-900/30 rounded-xl"
                                style={{ width: `${pct}%` }}
                              />
                              <div className="relative flex items-center justify-between z-10 font-medium">
                                <span className="text-slate-800 dark:text-slate-200">{opt.text}</span>
                                <span className="font-mono text-slate-500 font-bold">
                                  {pct}% ({votes} votes)
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* TAB 5: ATTENDANCE */}
          {activeTab === 'attendance' && (
            <div className="space-y-4">
              {/* Personal Student Summary */}
              {!isTeacher && myAttendance && (
                <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                    <div>
                      <h4 className="font-bold text-emerald-900 dark:text-emerald-200 text-xs">
                        Attendance Verified
                      </h4>
                      <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                        Status: Present • Total Active Learning: {Math.round(myAttendance.totalConnectedSeconds / 60)} minutes
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Full Roster for Teacher */}
              {isTeacher && (
                <div className="space-y-2">
                  <h4 className="font-bold text-slate-800 dark:text-slate-200 text-xs">
                    Verified Class Attendance Roster ({attendance.length} attendees)
                  </h4>
                  <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 text-[11px] font-bold uppercase border-b border-slate-200 dark:border-slate-800">
                        <tr>
                          <th className="p-3">Student Name</th>
                          <th className="p-3">Status</th>
                          <th className="p-3">Connected Time</th>
                          <th className="p-3">Rejoins</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {attendance.map((att) => (
                          <tr key={att.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                            <td className="p-3 font-semibold text-slate-800 dark:text-slate-200">
                              {att.studentName}
                            </td>
                            <td className="p-3">
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-400">
                                {att.status}
                              </span>
                            </td>
                            <td className="p-3 font-mono text-slate-600 dark:text-slate-400">
                              {Math.round(att.totalConnectedSeconds / 60)} mins
                            </td>
                            <td className="p-3 font-mono text-slate-600 dark:text-slate-400">
                              {att.rejoinCount}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
