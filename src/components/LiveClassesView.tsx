import React, { useState, useEffect, useRef, lazy, Suspense } from 'react';
import {
  Radio,
  Calendar,
  Clock,
  Plus,
  CheckCircle2,
  Users,
  Search,
  ArrowRight,
  FileText,
  AlertCircle,
  Loader2,
  RefreshCw,
  Square,
  Trash2,
  Video,
  VideoOff,
  Upload,
} from 'lucide-react';
import {
  collection,
  onSnapshot,
  setDoc,
  updateDoc,
  deleteDoc,
  addDoc,
  doc,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { LiveClass, SubjectFolder, ChapterFolder, StudyMaterial, Quiz, QuizAttempt, MistakeItem } from '../types';
import { useAuth } from '../context/AuthContext';
import { useDebounce } from '../hooks/useDebounce';
import { matchesStudentClass, mergeLiveClassLists, normalizeClassLevel } from '../lib/constants';
import { PaginationControls } from './ui/ProductionUI';
import type { PreClassAttachmentDraft } from './CreateLiveClassModal';
import type { TestCompletionResult } from './TestRunnerPage';
import { getTestAccessStatus } from '../lib/testAvailability';
import { recordEngagementEvent } from '../lib/engagementClient';

const CreateLiveClassModal = lazy(() =>
  import('./CreateLiveClassModal').then((m) => ({ default: m.CreateLiveClassModal }))
);
const UploadRecordingModal = lazy(() =>
  import('./UploadRecordingModal').then((m) => ({ default: m.UploadRecordingModal }))
);
const LiveWaitingRoomModal = lazy(() =>
  import('./LiveWaitingRoomModal').then((m) => ({ default: m.LiveWaitingRoomModal }))
);
const LiveClassroomModal = lazy(() =>
  import('./LiveClassroomModal').then((m) => ({ default: m.LiveClassroomModal }))
);
const ReplayClassPage = lazy(() =>
  import('./ReplayClassPage').then((m) => ({ default: m.ReplayClassPage }))
);
const TestRunnerPage = lazy(() =>
  import('./TestRunnerPage').then((m) => ({ default: m.TestRunnerPage }))
);
const PdfViewerPage = lazy(() =>
  import('./PdfViewerPage').then((m) => ({ default: m.PdfViewerPage }))
);

const ModalLazyFallback: React.FC = () => (
  <div className="fixed inset-0 z-[140] bg-slate-950/60 backdrop-blur-sm flex items-center justify-center">
    <div className="px-5 py-3.5 rounded-2xl bg-slate-900 border border-white/10 text-white text-xs font-bold flex items-center gap-2.5 shadow-2xl">
      <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
      <span>Loading view...</span>
    </div>
  </div>
);
import {
  LectureCard,
  QuizResultModal,
  groupLecturesByDate,
  matchAssignedQuiz,
  matchLectureMaterials,
} from './LectureCard';
import {
  fetchAllWatchProgress,
  type QuizDraftRecord,
  type WatchProgressRecord,
} from '../lib/replayClient';
import {
  enterLiveFullscreenAndLandscape,
  exitLiveFullscreenAndLandscape,
} from '../lib/liveFullscreen';
import { resolveLiveClassPoster } from '../lib/subjectPosters';

interface LiveClassesViewProps {
  onLiveSessionChange?: (isActive: boolean) => void;
  onLiveClassesSync?: (classes: LiveClass[]) => void;
  initialJoinClass?: LiveClass | null;
  onInitialJoinConsumed?: () => void;
  subjectFolders?: SubjectFolder[];
  chapterFolders?: ChapterFolder[];
  materials?: StudyMaterial[];
  quizzes?: Quiz[];
  quizAttempts?: QuizAttempt[];
  quizDrafts?: Record<string, QuizDraftRecord>;
  onSaveAttempt?: (attempt: Omit<QuizAttempt, 'id' | 'completedAt'>) => Promise<void>;
  onSaveQuizDraft?: (quizId: string, answers: number[], currentIndex: number) => void;
  onRecordMistake?: (mistake: Omit<MistakeItem, 'id' | 'createdAt'>) => Promise<void>;
  onAddMaterial?: (mat: Omit<StudyMaterial, 'id' | 'createdAt'>) => Promise<void>;
}

const LIVE_CLASSES_CACHE_KEY = 'edunova_live_classes_v1';

function readCachedLiveClasses(): LiveClass[] {
  try {
    const raw = localStorage.getItem(LIVE_CLASSES_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeCachedLiveClasses(list: LiveClass[]) {
  try {
    localStorage.setItem(LIVE_CLASSES_CACHE_KEY, JSON.stringify(list.slice(0, 150)));
  } catch {}
}

export const LiveClassesView: React.FC<LiveClassesViewProps> = ({
  onLiveSessionChange,
  onLiveClassesSync,
  initialJoinClass = null,
  onInitialJoinConsumed,
  subjectFolders = [],
  chapterFolders = [],
  materials = [],
  quizzes = [],
  quizAttempts = [],
  quizDrafts = {},
  onSaveAttempt,
  onSaveQuizDraft,
  onRecordMistake,
  onAddMaterial,
}) => {
  const { userProfile, currentUser, role, activeAssignment, teacherAssignments, sessionToken } = useAuth();
  const isTeacher = role === 'teacher' || role === 'admin';
  const currentUid = currentUser?.uid || userProfile?.id || '';
  const lockedAssignment = role === 'teacher' ? activeAssignment : null;
  const canSchedule = role === 'admin' || (role === 'teacher' && Boolean(activeAssignment?.permissions.canScheduleClasses));

  // Live classes list merged from local cache, server store, and Firestore
  const [liveClasses, setLiveClasses] = useState<LiveClass[]>(() => readCachedLiveClasses());
  const [loadingClasses, setLoadingClasses] = useState<boolean>(() => readCachedLiveClasses().length === 0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const [filterTab, setFilterTab] = useState<'all' | 'live' | 'upcoming' | 'recordings' | 'analytics'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearch = useDebounce(searchQuery, 350);
  const [currentPage, setCurrentPage] = useState(1);
  const PAGE_SIZE = 9;

  // Modals / Full-page viewers state
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isUploadRecordingOpen, setIsUploadRecordingOpen] = useState(false);
  const [selectedClassForWaiting, setSelectedClassForWaiting] = useState<LiveClass | null>(null);
  const [selectedClassForRoom, setSelectedClassForRoom] = useState<LiveClass | null>(null);
  const [selectedClassForReplay, setSelectedClassForReplay] = useState<LiveClass | null>(null);
  const [runningQuiz, setRunningQuiz] = useState<Quiz | null>(null);
  const [resultQuiz, setResultQuiz] = useState<Quiz | null>(null);
  const [viewingMaterial, setViewingMaterial] = useState<StudyMaterial | null>(null);
  const [watchProgressMap, setWatchProgressMap] = useState<Record<string, WatchProgressRecord>>({});
  const [initialAudioState, setInitialAudioState] = useState(true);
  const [initialVideoState, setInitialVideoState] = useState(true);

  const [successToast, setSuccessToast] = useState<string | null>(null);
  const [confirmEndClassId, setConfirmEndClassId] = useState<string | null>(null);
  const [endingClassId, setEndingClassId] = useState<string | null>(null);
  const [pendingDeleteAction, setPendingDeleteAction] = useState<{
    mode: 'class' | 'recording';
    cls: LiveClass;
  } | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);
  const deletedClassIdsRef = useRef<Set<string>>((() => {
    try {
      const raw = localStorage.getItem('edunova_deleted_live_classes_v1');
      const parsed = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : []);
    } catch {
      return new Set();
    }
  })());
  const replayRestoredRef = useRef(false);

  const persistDeletedClassIds = () => {
    try {
      localStorage.setItem(
        'edunova_deleted_live_classes_v1',
        JSON.stringify(Array.from(deletedClassIdsRef.current).slice(-250))
      );
    } catch {}
  };

  const openReplayWithUrl = (target: LiveClass) => {
    setSelectedClassForReplay(target);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('replay', target.id);
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    } catch {}
  };

  const closeReplayWithUrl = () => {
    setSelectedClassForReplay(null);
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('replay')) {
        url.searchParams.delete('replay');
        window.history.replaceState({}, '', url.pathname + url.search + url.hash);
      }
    } catch {}
  };

  // Restore open replay lecture across page refreshes using ?replay=<id>
  useEffect(() => {
    if (replayRestoredRef.current || selectedClassForReplay || liveClasses.length === 0) return;
    try {
      const params = new URLSearchParams(window.location.search);
      const rid = params.get('replay');
      if (!rid) {
        replayRestoredRef.current = true;
        return;
      }
      const match = liveClasses.find((c) => c.id === rid && !deletedClassIdsRef.current.has(c.id));
      if (match) {
        setSelectedClassForReplay(match);
        replayRestoredRef.current = true;
      }
    } catch {}
  }, [liveClasses, selectedClassForReplay]);

  // Load persistent per-student Watch Progress across page reloads & devices
  useEffect(() => {
    if (!currentUid) return;
    let active = true;
    void fetchAllWatchProgress(currentUid, {
      userId: currentUid,
      userName: userProfile?.displayName || currentUser?.displayName || undefined,
      userRole: role || 'student',
      sessionToken,
    }).then((map) => {
      if (active) setWatchProgressMap(map);
    });
    return () => {
      active = false;
    };
  }, [currentUid, userProfile?.displayName, currentUser?.displayName, role, sessionToken]);

  const handleWatchProgressUpdated = (record: WatchProgressRecord) => {
    if (!record?.classId) return;
    setWatchProgressMap((prev) => ({
      ...prev,
      [record.classId]: record,
    }));
  };

  const handleQuizComplete = async (result: TestCompletionResult) => {
    if (!runningQuiz) return;
    if (onSaveAttempt) {
      await onSaveAttempt({
        quizId: runningQuiz.id,
        quizTitle: runningQuiz.title,
        userId: currentUid || 'student-user',
        score: result.score,
        total: result.total,
        answers: result.answers,
      });
    }
    if (onRecordMistake) {
      for (const wrong of result.mistakes) {
        await onRecordMistake({
          userId: currentUid || 'student-user',
          subject: runningQuiz.subject,
          topic: runningQuiz.chapter,
          question: wrong.question,
          studentAnswer: wrong.selectedAnswer,
          correctAnswer: wrong.correctAnswer,
          explanation: wrong.explanation,
        });
      }
    }
    if (currentUid) {
      const pct = result.total > 0 ? Math.round((result.score / result.total) * 100) : 0;
      void recordEngagementEvent({
        userId: currentUid,
        userName: userProfile?.displayName || currentUser?.displayName || 'Student',
        type: 'test_complete',
        label: `Completed ${runningQuiz.title} (${pct}%)`,
        xpDelta: 50 + Math.round(pct / 5),
        minutesDelta: Math.max(2, runningQuiz.durationMinutes || 10),
        refId: `${runningQuiz.id}:${Date.now()}`,
      });
    }
  };

  // Inform App shell to hide Navbar + BottomNav while inside live classroom, full-screen Schedule/Upload, replay, or quiz
  useEffect(() => {
    onLiveSessionChange?.(
      Boolean(
        selectedClassForRoom ||
          selectedClassForReplay ||
          runningQuiz ||
          viewingMaterial ||
          isCreateOpen ||
          isUploadRecordingOpen
      )
    );
  }, [
    selectedClassForRoom,
    selectedClassForReplay,
    runningQuiz,
    viewingMaterial,
    isCreateOpen,
    isUploadRecordingOpen,
    onLiveSessionChange,
  ]);

  // Safety cleanup when leaving the Live tab
  useEffect(() => {
    return () => {
      onLiveSessionChange?.(false);
    };
  }, [onLiveSessionChange]);

  // Keep parent MainApp liveClasses state synchronized after render (never inside setState updaters)
  useEffect(() => {
    writeCachedLiveClasses(liveClasses);
    onLiveClassesSync?.(liveClasses);
  }, [liveClasses, onLiveClassesSync]);

  // Terminal status priority so stale snapshots never downgrade ENDED/AVAILABLE/CANCELLED back to LIVE
  const mergeClassLists = (firestoreList: LiveClass[], serverList: LiveClass[]): LiveClass[] =>
    mergeLiveClassLists(firestoreList, serverList);

  // Real-time Firestore subscription to liveClasses + Server sync (no stale HTTP cache)
  useEffect(() => {
    let isSubscribed = true;
    let latestFirestore: LiveClass[] = [];
    let latestServer: LiveClass[] = [];

    const commitMerged = (fsList: LiveClass[], srvList: LiveClass[]) => {
      if (!isSubscribed) return;
      let endedSet = new Set<string>();
      try {
        const rawEnded = localStorage.getItem('edunova_ended_class_ids_v1');
        if (rawEnded) {
          const parsed = JSON.parse(rawEnded);
          if (Array.isArray(parsed)) endedSet = new Set(parsed.map(String));
        }
      } catch {}
      const merged = mergeClassLists(fsList, srvList)
        .filter((c) => c?.id && !deletedClassIdsRef.current.has(c.id))
        .map((c) => {
          if (endedSet.has(String(c.id)) && (c.status === 'LIVE' || c.status === 'SCHEDULED')) {
            return {
              ...c,
              status: (c.recordingUrl ? 'AVAILABLE' : 'ENDED') as LiveClass['status'],
            };
          }
          return c;
        });
      setLiveClasses(merged);
    };

    const backfilledToFirestore = new Set<string>();
    const backfilledToServer = new Set<string>();
    let fsSnapshotReceived = false;
    let srvSnapshotReceived = false;

    const reconcileBidirectional = () => {
      if (!isSubscribed || !fsSnapshotReceived || !srvSnapshotReceived) return;
      if (role !== 'teacher' && role !== 'admin') return;
      const fsIds = new Set(latestFirestore.map((c) => c.id));
      const srvIds = new Set(latestServer.map((c) => c.id));

      // Push any server-only classes (e.g., recovered from backups) into Firestore so students everywhere see them
      const missingInFs = latestServer.filter(
        (c) => c?.id && !deletedClassIdsRef.current.has(c.id) && !fsIds.has(c.id) && !backfilledToFirestore.has(c.id)
      );
      if (missingInFs.length > 0) {
        missingInFs.slice(0, 25).forEach((cls) => {
          backfilledToFirestore.add(cls.id);
          const clean: Record<string, any> = {};
          for (const [k, v] of Object.entries(cls)) {
            if (v !== undefined) clean[k] = v;
          }
          setDoc(doc(db, 'liveClasses', cls.id), clean, { merge: true }).catch(() => {});
        });
      }

      // Push any Firestore-only classes into the persistent server store
      const missingOnServer = latestFirestore.filter(
        (c) => c?.id && !deletedClassIdsRef.current.has(c.id) && !srvIds.has(c.id) && !backfilledToServer.has(c.id)
      );
      if (missingOnServer.length > 0) {
        const batch = missingOnServer.slice(0, 25);
        batch.forEach((c) => backfilledToServer.add(c.id));
        const token = sessionToken || localStorage.getItem('edunova_session_token') || '';
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'x-edunova-role': role,
          'x-edunova-uid': currentUid || '',
        };
        if (token) headers.Authorization = `Bearer ${token}`;
        void fetch('/api/live/classes/sync', {
          method: 'POST',
          headers,
          body: JSON.stringify({ liveClasses: batch }),
        }).catch(() => {});
      }
    };

    const safeFetchServerClasses = async () => {
      try {
        const res = await fetch('/api/live/classes', {
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        });
        const ct = res.headers.get('content-type') || '';
        if (!res.ok || !ct.includes('application/json')) {
          if (isSubscribed && latestFirestore.length === 0) {
            setLoadError(`Could not load live classes from server (HTTP ${res.status}).`);
          }
          return;
        }
        const data = await res.json();
        if (!isSubscribed) return;
        if (Array.isArray(data?.deletedIds)) {
          data.deletedIds.forEach((id: unknown) => {
            if (typeof id === 'string' && id) deletedClassIdsRef.current.add(id);
          });
          persistDeletedClassIds();
        }
        latestServer = Array.isArray(data?.liveClasses) ? data.liveClasses : [];
        srvSnapshotReceived = true;
        setLoadError(null);
        setLoadingClasses(false);
        commitMerged(latestFirestore, latestServer);
        reconcileBidirectional();
      } catch (err: any) {
        if (isSubscribed && latestFirestore.length === 0) {
          setLoadError(err?.message || 'Unable to reach class schedule server.');
          setLoadingClasses(false);
        }
      }
    };

    // Fetch persisted server list immediately on mount so scheduled & LIVE classes appear right after refresh
    void safeFetchServerClasses();

    const unsub = onSnapshot(
      collection(db, 'liveClasses'),
      (snapshot) => {
        const loaded: LiveClass[] = [];
        snapshot.forEach((snap) => {
          loaded.push({ id: snap.id, ...(snap.data() as any) });
        });
        latestFirestore = loaded;
        fsSnapshotReceived = true;
        setLoadError(null);
        setLoadingClasses(false);
        commitMerged(latestFirestore, latestServer);
        reconcileBidirectional();
      },
      () => {
        void safeFetchServerClasses();
      }
    );

    const refreshTimer = window.setInterval(() => {
      void safeFetchServerClasses();
    }, 20000);

    return () => {
      isSubscribed = false;
      window.clearInterval(refreshTimer);
      unsub();
    };
  }, [retryTick, role, currentUid, sessionToken]);

  // Strict class-level filtering:
  // - Teachers see ONLY their active assigned subject & normalized classLevel
  // - Students see ONLY classes matching their enrolled class (Class 11 never sees Class 12 and vice versa)
  // - Admins see all classes
  const visibleClasses = lockedAssignment
    ? liveClasses.filter(
        (c) =>
          (c.subjectId || '').toLowerCase() === (lockedAssignment.subjectId || '').toLowerCase() &&
          normalizeClassLevel(c.classLevel) === normalizeClassLevel(lockedAssignment.classLevel)
      )
    : role === 'student'
    ? liveClasses.filter((c) => {
        if (!c.classLevel || c.classLevel.trim().toLowerCase() === 'all classes') return false;
        return matchesStudentClass([c.classLevel], userProfile?.grade, {
          allowUnscoped: false,
          requireTargetClass: true,
        });
      })
    : liveClasses;

  const filteredClasses = visibleClasses.filter((c) => {
    const q = debouncedSearch.trim().toLowerCase();
    const matchesSearch =
      !q ||
      (c.title || '').toLowerCase().includes(q) ||
      (c.subjectName || '').toLowerCase().includes(q) ||
      (c.teacherName || '').toLowerCase().includes(q) ||
      (c.classLevel || '').toLowerCase().includes(q);

    if (!matchesSearch) return false;

    if (filterTab === 'live') return c.status === 'LIVE';
    if (filterTab === 'upcoming') return c.status === 'SCHEDULED';
    if (filterTab === 'recordings') return c.status === 'AVAILABLE' || c.status === 'ENDED' || !!c.recordingUrl;
    return true;
  });

  const safePage = Math.min(currentPage, Math.max(1, Math.ceil(filteredClasses.length / PAGE_SIZE)));
  const paginatedClasses = filteredClasses.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

    // Schedule class submission (STRICTLY teacher/admin only; enforces server-side assignment lock & conflict checks)
  const handleScheduleClass = async (
    classData: Omit<LiveClass, 'id' | 'createdAt' | 'updatedAt' | 'recordingStatus'> & {
      assignmentId?: string;
      preClassResources?: PreClassAttachmentDraft[];
    }
  ) => {
    if (!canSchedule) {
      throw new Error('You do not have permission to schedule live classes for this assignment.');
    }
    const { preClassResources = [], ...classCore } = classData;
    const nowIso = new Date().toISOString();
    const chosenAssignment =
      role === 'teacher'
        ? (classCore.assignmentId
            ? teacherAssignments.find((a) => a.id === classCore.assignmentId)
            : null) || lockedAssignment
        : null;
    const rawPayload: any = {
      ...classCore,
      teacherId: chosenAssignment?.teacherId || currentUser?.uid || userProfile?.id || classCore.teacherId,
      teacherName: chosenAssignment?.teacherName || userProfile?.displayName || classCore.teacherName,
      ...(chosenAssignment
        ? {
            subjectId: chosenAssignment.subjectId,
            subjectName: chosenAssignment.subjectName,
            classLevel: chosenAssignment.classLevel,
            stream: chosenAssignment.stream,
            batchId: chosenAssignment.batchId,
            assignmentId: chosenAssignment.id,
          }
        : {}),
      recordingStatus: 'NOT_STARTED',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const cleanPayload: Record<string, any> = {};
    for (const [k, v] of Object.entries(rawPayload)) {
      if (v !== undefined) cleanPayload[k] = v;
    }

    // Always validate through backend first when /api is live; fall back cleanly to Firestore if static preview
    const token = sessionToken || localStorage.getItem('edunova_session_token') || '';
    let authoritativeClass: LiveClass | null = null;
    try {
      const serverRes = await fetch('/api/live/classes/schedule', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'x-edunova-role': role || 'student',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(cleanPayload),
      });
      const ct = serverRes.headers.get('content-type') || '';
      if (ct.includes('application/json')) {
        const serverData = await serverRes.json().catch(() => ({}));
        if (!serverRes.ok) {
          throw new Error(serverData.error || 'Failed to schedule live class.');
        }
        authoritativeClass = serverData.liveClass || (cleanPayload as LiveClass);
      } else if (role !== 'admin') {
        throw new Error('Could not reach scheduling server. Open the full-stack app URL to schedule.');
      }
    } catch (err: any) {
      if (role !== 'admin' || (err?.message && err.message.includes('permission'))) {
        throw err;
      }
    }

    if (!authoritativeClass) {
      authoritativeClass = {
        id: `class_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        ...(cleanPayload as any),
      } as LiveClass;
    }

    const sanitizedForFirestore: Record<string, any> = {};
    for (const [k, v] of Object.entries(authoritativeClass)) {
      if (v !== undefined) sanitizedForFirestore[k] = v;
    }

    setLiveClasses((prev) => [
      authoritativeClass!,
      ...prev.filter((c) => c.id !== authoritativeClass!.id),
    ]);

    // AWAIT Firestore write so joined users always find the class immediately
    if (authoritativeClass.id) {
      await setDoc(doc(db, 'liveClasses', authoritativeClass.id), sanitizedForFirestore, { merge: true }).catch(
        (err) => {
          console.warn('Firestore mirror warning on schedule:', err);
        }
      );

      // Save any pre-class notes/slides into the class resources subcollection
      if (preClassResources.length > 0) {
        const uploaderUid = currentUser?.uid || userProfile?.id || authoritativeClass.teacherId;
        const uploaderName = userProfile?.displayName || authoritativeClass.teacherName || 'Teacher';
        await Promise.all(
          preClassResources.map((item) =>
            addDoc(collection(db, 'liveClasses', authoritativeClass!.id, 'resources'), {
              classId: authoritativeClass!.id,
              name: item.name,
              fileUrl: item.fileUrl,
              fileType: item.fileType,
              ...(item.fileSize ? { fileSize: item.fileSize } : {}),
              uploadedBy: uploaderUid,
              uploadedByName: uploaderName,
              preClass: true,
              createdAt: nowIso,
            }).catch(() => {})
          )
        );
        // Mirror pre-class notes/PDFs into the Study Library so students joining later always see them
        if (onAddMaterial) {
          for (const item of preClassResources) {
            const isPdf =
              (item.fileType || '').toLowerCase().includes('pdf') ||
              item.name.toLowerCase().endsWith('.pdf') ||
              item.fileUrl.toLowerCase().endsWith('.pdf');
            await onAddMaterial({
              title: item.name.replace(/\.pdf$/i, ''),
              subject: authoritativeClass.subjectName || 'General',
              chapter: authoritativeClass.chapterTitle || 'General',
              topic: authoritativeClass.title,
              ...(authoritativeClass.subjectFolderId ? { subjectFolderId: authoritativeClass.subjectFolderId } : {}),
              ...(authoritativeClass.chapterFolderId ? { chapterFolderId: authoritativeClass.chapterFolderId } : {}),
              category: 'note',
              classLevels: authoritativeClass.classLevel ? [authoritativeClass.classLevel] : ['All Classes'],
              type: isPdf ? 'pdf' : 'note',
              content: item.fileType === 'link' ? `Reference link: ${item.fileUrl}` : `Pre-class note for ${authoritativeClass.title}`,
              ...(isPdf || item.fileUrl.startsWith('/uploads/') ? { fileUrl: item.fileUrl, fileName: item.name } : {}),
              ...(item.fileSize ? { fileSizeBytes: item.fileSize } : {}),
            }).catch(() => {});
          }
        }
      }
    }

    setSuccessToast(
      preClassResources.length > 0
        ? `Live Class "${authoritativeClass.title}" scheduled with ${preClassResources.length} pre-class note(s)!`
        : `Live Class "${authoritativeClass.title}" has been scheduled!`
    );
    setTimeout(() => setSuccessToast(null), 5000);
  };

  // Helper: request fullscreen + landscape lock synchronously during the user tap gesture
  const enterFullscreenNow = () => {
    void enterLiveFullscreenAndLandscape();
  };

  // Direct 1-tap join into LiveClassroomModal (no second "Enter Live Class" screen!)
  const handleJoinLiveDirect = (cls: LiveClass) => {
    enterFullscreenNow();
    setInitialAudioState(isTeacher);
    setInitialVideoState(isTeacher);
    setSelectedClassForWaiting(null);
    setSelectedClassForRoom(cls);
  };

  // If navigated from Dashboard "Join Live", open classroom directly in 1 tap
  useEffect(() => {
    if (!initialJoinClass) return;
    if (initialJoinClass.status === 'LIVE') {
      handleJoinLiveDirect(initialJoinClass);
    } else if (initialJoinClass.status === 'SCHEDULED') {
      setSelectedClassForWaiting(initialJoinClass);
    } else if (initialJoinClass.recordingUrl) {
      openReplayWithUrl(initialJoinClass);
    }
    onInitialJoinConsumed?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialJoinClass]);

  // Launch Waiting Room (only for scheduled / not-yet-started classes)
  const handleOpenWaitingRoom = (cls: LiveClass) => {
    if (cls.status === 'LIVE') {
      handleJoinLiveDirect(cls);
      return;
    }
    setSelectedClassForWaiting(cls);
  };

  // Transition from Waiting Room to Live Classroom (Auto Fullscreen + Landscape!)
  const handleEnterClassroomFromWaiting = (initial: { audioEnabled: boolean; videoEnabled: boolean }) => {
    if (selectedClassForWaiting) {
      enterFullscreenNow();
      setInitialAudioState(initial.audioEnabled);
      setInitialVideoState(initial.videoEnabled);
      setSelectedClassForRoom(selectedClassForWaiting);
      setSelectedClassForWaiting(null);
    }
  };

  // Direct Teacher Start (STRICTLY teacher/admin only, Auto Fullscreen + Landscape!)
  const handleTeacherDirectStart = async (cls: LiveClass) => {
    if (!isTeacher) return;
    // Trigger fullscreen + landscape IMMEDIATELY inside the tap gesture before any async awaits
    enterFullscreenNow();
    const nowIso = new Date().toISOString();
    const updatedCls: LiveClass = {
      ...cls,
      status: 'LIVE',
      actualStartedAt: nowIso,
      updatedAt: nowIso,
    };
    const payload: Record<string, any> = {};
    for (const [k, v] of Object.entries(updatedCls)) {
      if (v !== undefined) payload[k] = v;
    }

    // Open classroom immediately so user experiences instant fullscreen landscape transition
    setLiveClasses((prev) => prev.map((c) => (c.id === cls.id ? updatedCls : c)));
    setSelectedClassForRoom(updatedCls);

    try {
      // Use merge setDoc so server-only classes created without a matching Firestore doc upsert cleanly
      await setDoc(doc(db, 'liveClasses', cls.id), payload, { merge: true });
    } catch (err) {
      console.warn('Firestore live class start sync warning:', err);
    }

    const token = sessionToken || localStorage.getItem('edunova_session_token') || '';
    fetch(`/api/classes/${encodeURIComponent(cls.id)}/start`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-edunova-role': role || 'teacher',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        role: role || 'teacher',
        userId: currentUser?.uid || userProfile?.id || '',
        userName: userProfile?.displayName || cls.teacherName || 'Teacher',
        title: cls.title,
        subjectName: cls.subjectName,
        subjectId: cls.subjectId,
        ...(cls.subjectFolderId ? { subjectFolderId: cls.subjectFolderId } : {}),
        ...(cls.chapterFolderId ? { chapterFolderId: cls.chapterFolderId } : {}),
        ...(cls.chapterTitle ? { chapterTitle: cls.chapterTitle } : {}),
        classLevel: cls.classLevel,
        batchId: cls.batchId,
        expectedDurationMinutes: cls.expectedDurationMinutes,
        scheduledDate: cls.scheduledDate,
        scheduledStartAt: cls.scheduledStartAt,
      }),
    }).catch(() => {});
  };

  // Mark a class as ENDED in local state + cache + Firestore + persisted server store
  const markClassEndedLocally = (cls: LiveClass): LiveClass => {
    const endedAtIso = new Date().toISOString();
    const endedStatus: LiveClass['status'] = cls.recordingUrl ? 'AVAILABLE' : 'ENDED';
    const resolvedEndedAt = cls.actualEndedAt || endedAtIso;
    const endedObj: LiveClass = {
      ...cls,
      status: endedStatus,
      actualEndedAt: resolvedEndedAt,
      updatedAt: endedAtIso,
    };
    try {
      const rawEnded = localStorage.getItem('edunova_ended_class_ids_v1');
      const set = new Set<string>(rawEnded ? JSON.parse(rawEnded) : []);
      set.add(String(cls.id));
      localStorage.setItem('edunova_ended_class_ids_v1', JSON.stringify(Array.from(set).slice(-300)));
    } catch {}
    window.dispatchEvent(
      new CustomEvent('edunova:live_class_mutated', {
        detail: { action: 'ended', classId: cls.id, status: endedStatus, actualEndedAt: resolvedEndedAt },
      })
    );
    setLiveClasses((prev) => prev.map((c) => (c.id === cls.id ? endedObj : c)));
    return endedObj;
  };

  // Allow teachers/admins to permanently end a LIVE class straight from the card list
  const handleQuickEndClass = async (cls: LiveClass) => {
    if (!isTeacher || endingClassId) return;
    setEndingClassId(cls.id);
    setConfirmEndClassId(null);
    const endedAtIso = new Date().toISOString();
    const endedStatus: LiveClass['status'] = cls.recordingUrl ? 'AVAILABLE' : 'ENDED';
    const token = sessionToken || localStorage.getItem('edunova_session_token') || '';
    try {
      const [srvRes] = await Promise.allSettled([
        fetch(`/api/classes/${encodeURIComponent(cls.id)}/end`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-edunova-role': role || 'teacher',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            role: role || 'teacher',
            userId: currentUser?.uid || userProfile?.id || '',
            userName: userProfile?.displayName || cls.teacherName || 'Teacher',
            title: cls.title,
            classLevel: cls.classLevel,
            subjectId: cls.subjectId,
            subjectName: cls.subjectName,
            teacherId: cls.teacherId,
            teacherName: cls.teacherName,
            chapterTitle: cls.chapterTitle,
            subjectFolderId: cls.subjectFolderId,
            chapterFolderId: cls.chapterFolderId,
            scheduledDate: cls.scheduledDate,
            scheduledStartAt: cls.scheduledStartAt,
            actualStartedAt: cls.actualStartedAt,
          }),
        }),
        setDoc(
          doc(db, 'liveClasses', cls.id),
          {
            status: endedStatus,
            actualEndedAt: cls.actualEndedAt || endedAtIso,
            updatedAt: endedAtIso,
          },
          { merge: true }
        ),
      ]);
      const srvOk = srvRes.status === 'fulfilled' && srvRes.value.ok;
      markClassEndedLocally(cls);
      setSuccessToast(
        srvOk
          ? `"${cls.title}" has been permanently ended.`
          : `"${cls.title}" ended in database. Refresh if server was restarting.`
      );
      setTimeout(() => setSuccessToast(null), 4000);
    } catch (err: any) {
      setLoadError(err?.message || 'Could not end live class. Please try again.');
    } finally {
      setEndingClassId(null);
    }
  };

  const handleConfirmDeleteAction = async () => {
    if (!pendingDeleteAction || deletingBusy) return;
    const { mode, cls } = pendingDeleteAction;
    setDeletingBusy(true);
    try {
      // Use EduNova server sessionToken (NOT Firebase idToken) so resolveRequesterRole() recognizes admin/teacher
      const serverToken =
        sessionToken ||
        (() => {
          try {
            return localStorage.getItem('edunova_session_token') || '';
          } catch {
            return '';
          }
        })();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (serverToken) headers.Authorization = `Bearer ${serverToken}`;
      headers['x-edunova-role'] = role || 'teacher';
      headers['x-edunova-uid'] = currentUid;
      headers['x-edunova-name'] = encodeURIComponent(userProfile?.displayName || currentUser?.displayName || 'Instructor');

      if (mode === 'recording') {
        const [srvRes] = await Promise.allSettled([
          fetch(`/api/classes/${encodeURIComponent(cls.id)}/recording`, {
            method: 'DELETE',
            headers,
          }),
          updateDoc(doc(db, 'liveClasses', cls.id), {
            recordingUrl: '',
            recordingStatus: 'NOT_STARTED',
            recordingDurationSeconds: 0,
            status: cls.status === 'AVAILABLE' ? 'ENDED' : cls.status,
            updatedAt: new Date().toISOString(),
          }).catch(() => {}),
        ]);
        if (srvRes.status === 'fulfilled' && !srvRes.value.ok) {
          const errJson = await srvRes.value.json().catch(() => ({}));
          throw new Error(errJson?.error || 'Could not remove recording.');
        }
        setLiveClasses((prev) =>
          prev.map((c) =>
            c.id === cls.id
              ? {
                  ...c,
                  recordingUrl: '',
                  recordingStatus: 'NOT_STARTED',
                  recordingDurationSeconds: 0,
                  status: c.status === 'AVAILABLE' ? 'ENDED' : c.status,
                }
              : c
          )
        );
        if (selectedClassForReplay?.id === cls.id) {
          setSelectedClassForReplay((prev) =>
            prev
              ? {
                  ...prev,
                  recordingUrl: '',
                  recordingStatus: 'NOT_STARTED',
                  recordingDurationSeconds: 0,
                  status: prev.status === 'AVAILABLE' ? 'ENDED' : prev.status,
                }
              : null
          );
        }
        setSuccessToast(`Recording video removed from "${cls.title}".`);
      } else {
        const [srvRes, fsRes] = await Promise.allSettled([
          fetch(`/api/live/classes/${encodeURIComponent(cls.id)}`, {
            method: 'DELETE',
            headers,
          }),
          deleteDoc(doc(db, 'liveClasses', cls.id)),
        ]);
        const srvOk =
          srvRes.status === 'fulfilled' && (srvRes.value.ok || srvRes.value.status === 404);
        const fsOk = fsRes.status === 'fulfilled';
        if (!srvOk && !fsOk) {
          const errJson =
            srvRes.status === 'fulfilled'
              ? await srvRes.value.json().catch(() => ({}))
              : {};
          throw new Error(errJson?.error || 'Could not delete class.');
        }
        deletedClassIdsRef.current.add(cls.id);
        persistDeletedClassIds();
        window.dispatchEvent(
          new CustomEvent('edunova:live_class_mutated', {
            detail: { action: 'deleted', classId: cls.id },
          })
        );
        setLiveClasses((prev) => prev.filter((c) => c.id !== cls.id));
        if (selectedClassForReplay?.id === cls.id) {
          closeReplayWithUrl();
        }
        setSuccessToast(`"${cls.title}" was deleted permanently.`);
      }
      setPendingDeleteAction(null);
      setTimeout(() => setSuccessToast(null), 4000);
    } catch (err: any) {
      setLoadError(err?.message || 'Delete action failed. Please try again.');
    } finally {
      setDeletingBusy(false);
    }
  };

  // Counts (scoped strictly to visibleClasses for teachers)
  const liveCount = visibleClasses.filter((c) => c.status === 'LIVE').length;
  const upcomingCount = visibleClasses.filter((c) => c.status === 'SCHEDULED').length;
  const recordedCount = visibleClasses.filter((c) => c.status === 'AVAILABLE' || !!c.recordingUrl).length;

  return (
    <div className="w-full py-1 pb-6 lg:pb-8 space-y-5 sm:space-y-6 animate-slide-up">
      {/* 1. Modern Luminous Header Banner */}
      <section className="hero-edunova rounded-3xl text-white p-5 sm:p-7 overflow-hidden relative">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="space-y-1.5 min-w-0">
            <p className="text-xs font-semibold uppercase tracking-widest text-white/85">
              {lockedAssignment
                ? `${lockedAssignment.subjectName} · ${lockedAssignment.classLevel}`
                : 'Live Classrooms'}
            </p>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
              {isTeacher ? 'Instructor Live Sessions' : 'Interactive Live Classes'}
            </h1>
            <p className="text-white/90 text-xs sm:text-sm max-w-xl leading-relaxed">
              HD audio/video lectures, live whiteboard, instant polls, and saved class replays.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {canSchedule && (
              <>
                <button
                  type="button"
                  onClick={() => setIsUploadRecordingOpen(true)}
                  className="h-11 px-4 rounded-xl bg-white/18 hover:bg-white/28 border border-white/35 text-white font-bold text-xs sm:text-sm flex items-center gap-2 transition cursor-pointer shrink-0 active:scale-95 backdrop-blur-sm"
                  title="Upload a standalone recorded video lecture"
                >
                  <Upload className="w-4 h-4 stroke-[2.2]" />
                  <span>Upload Video</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(true)}
                  className="h-11 px-5 rounded-xl bg-white text-blue-700 hover:bg-sky-50 font-bold text-xs sm:text-sm flex items-center gap-2 shadow-lg transition cursor-pointer shrink-0 active:scale-95"
                  title="Schedule a new live lecture"
                >
                  <Plus className="w-4 h-4 stroke-[2.5]" />
                  <span>Schedule Class</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Clean Translucent KPI Row */}
        <div className="mt-5 grid grid-cols-3 gap-2.5 sm:gap-4 tabular-nums">
          <div className="rounded-2xl bg-white/18 border border-white/25 px-3.5 py-3">
            <div className="text-xs font-medium text-white/85 flex items-center gap-1.5">
              {liveCount > 0 && <span className="w-2 h-2 rounded-full bg-rose-400 animate-pulse" />}
              <span>Live Now</span>
            </div>
            <div className="text-xl sm:text-2xl font-extrabold text-white mt-0.5">{liveCount}</div>
          </div>
          <div className="rounded-2xl bg-white/18 border border-white/25 px-3.5 py-3">
            <div className="text-xs font-medium text-white/85">Upcoming</div>
            <div className="text-xl sm:text-2xl font-extrabold text-white mt-0.5">{upcomingCount}</div>
          </div>
          <div className="rounded-2xl bg-white/18 border border-white/25 px-3.5 py-3">
            <div className="text-xs font-medium text-white/85">Recordings</div>
            <div className="text-xl sm:text-2xl font-extrabold text-white mt-0.5">{recordedCount}</div>
          </div>
        </div>
      </section>

      {/* Success Toast Banner */}
      {successToast && (
        <div className="p-4 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 rounded-xl text-xs sm:text-sm flex items-center justify-between gap-3 animate-in slide-in-from-top duration-300">
          <div className="flex items-center gap-2 font-semibold">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>{successToast}</span>
          </div>
          <button
            onClick={() => setSuccessToast(null)}
            className="text-emerald-700 dark:text-emerald-300 hover:underline font-semibold cursor-pointer text-xs"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 2. Modern Glass Filter Tabs & Search */}
      <div className="glass-panel rounded-2xl p-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-1 overflow-x-auto scrollbar-none text-xs sm:text-sm font-semibold tabular-nums">
          {(
            [
              { id: 'all', label: `All (${visibleClasses.length})` },
              { id: 'live', label: `Live (${liveCount})`, dot: liveCount > 0 },
              { id: 'upcoming', label: `Upcoming (${upcomingCount})` },
              { id: 'recordings', label: `Replays (${recordedCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterTab(tab.id)}
              className={`min-h-[38px] px-3.5 rounded-xl transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                filterTab === tab.id
                  ? tab.id === 'live'
                    ? 'bg-rose-600 text-white shadow-xs'
                    : 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-slate-800/80'
              }`}
            >
              {'dot' in tab && tab.dot && (
                <span className={`w-2 h-2 rounded-full animate-pulse ${filterTab === 'live' ? 'bg-white' : 'bg-rose-500'}`} />
              )}
              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64 shrink-0">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search topic, teacher..."
            className="w-full h-10 pl-9 pr-3 bg-white/90 dark:bg-slate-900/90 border border-slate-200/80 dark:border-slate-700/80 rounded-xl text-xs sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
          />
        </div>
      </div>

      {/* 3. Live Now Banner (Strictly scoped to visibleClasses so Class 11 never sees Class 12) */}
      {visibleClasses.some((c) => c.status === 'LIVE') && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-xs font-black text-rose-600 uppercase tracking-wider">
            <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping" />
            <span>Classroom Active In Session</span>
          </div>

          {visibleClasses
            .filter((c) => c.status === 'LIVE')
            .map((cls) => (
              <div
                key={cls.id}
                className="p-4 sm:p-5 rounded-3xl bg-gradient-to-r from-rose-500/10 via-indigo-500/10 to-blue-500/10 border-2 border-rose-500/40 shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-center gap-3.5 min-w-0">
                  <div className="relative w-full sm:w-40 h-24 rounded-2xl overflow-hidden shrink-0 border border-white/20 shadow-md bg-slate-900">
                    <img
                      src={resolveLiveClassPoster(cls)}
                      alt={`${cls.subjectName || 'Live'} poster`}
                      className="w-full h-full object-cover"
                    />
                    <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-rose-600 text-white font-black text-[9.5px] uppercase animate-pulse shadow">
                      LIVE
                    </span>
                  </div>
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex items-center flex-wrap gap-2">
                      <span className="px-2.5 py-0.5 rounded-full bg-rose-600 text-white font-black text-[10px] uppercase">
                        Live Broadcast
                      </span>
                      <span className="text-xs font-bold text-slate-600 dark:text-slate-300">{cls.subjectName}</span>
                      <span className="text-xs text-slate-400">•</span>
                      <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                        {cls.classLevel}
                      </span>
                    </div>
                    <h3 className="text-base sm:text-lg font-black text-[#0a192f] dark:text-white truncate">
                      {cls.title}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Conducted by <strong className="text-slate-700 dark:text-slate-200">{cls.teacherName}</strong> • {cls.expectedDurationMinutes} Minutes
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {isTeacher &&
                    (confirmEndClassId === cls.id ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={endingClassId === cls.id}
                          onClick={() => void handleQuickEndClass(cls)}
                          className="px-3.5 py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-bold text-xs cursor-pointer disabled:opacity-60"
                        >
                          {endingClassId === cls.id ? 'Ending...' : 'Confirm End'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmEndClassId(null)}
                          className="px-3 py-2.5 rounded-xl bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmEndClassId(cls.id)}
                        className="px-4 py-3 rounded-2xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-700 dark:hover:bg-slate-600 text-white font-bold text-xs sm:text-sm flex items-center gap-1.5 transition cursor-pointer"
                        title="End this live class permanently"
                      >
                        <Square className="w-3.5 h-3.5 fill-current" />
                        <span>End Class</span>
                      </button>
                    ))}
                  <button
                    onClick={() => handleJoinLiveDirect(cls)}
                    className="px-6 py-3 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs sm:text-sm flex items-center gap-2 shadow-lg shadow-rose-600/30 transition cursor-pointer"
                  >
                    <Radio className="w-4 h-4 animate-pulse" />
                    <span>{isTeacher ? 'Enter Classroom' : 'Join Live'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
        </div>
      )}

      {/* 4. Classes Grid */}
      <div className="space-y-3">
        <h3 className="text-sm font-black text-[#0a192f] dark:text-white uppercase tracking-wider">
          Class Schedule & Sessions ({filteredClasses.length})
        </h3>

        {loadingClasses && filteredClasses.length === 0 ? (
          <div className="text-center py-16 bg-slate-50 dark:bg-slate-800/40 rounded-3xl border border-slate-200 dark:border-slate-800 space-y-3 p-6">
            <Loader2 className="w-7 h-7 animate-spin text-blue-600 mx-auto" />
            <h4 className="font-bold text-slate-800 dark:text-slate-200 text-sm">
              Loading classes &amp; recordings...
            </h4>
            <p className="text-xs text-slate-500">Fetching the latest schedule from server and cloud database.</p>
          </div>
        ) : loadError && filteredClasses.length === 0 ? (
          <div className="text-center py-14 bg-rose-50 dark:bg-rose-950/30 rounded-3xl border border-rose-200 dark:border-rose-800/60 space-y-3 p-6">
            <AlertCircle className="w-7 h-7 text-rose-500 mx-auto" />
            <h4 className="font-bold text-rose-800 dark:text-rose-200 text-sm">
              Could not load live classes
            </h4>
            <p className="text-xs text-rose-700/90 dark:text-rose-300 max-w-sm mx-auto">{loadError}</p>
            <button
              type="button"
              onClick={() => {
                setLoadingClasses(true);
                setLoadError(null);
                setRetryTick((t) => t + 1);
              }}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </button>
          </div>
        ) : filteredClasses.length === 0 ? (
          <div className="text-center py-16 bg-slate-50 dark:bg-slate-800/40 rounded-3xl border border-slate-200 dark:border-slate-800 space-y-3 p-6">
            <div className="w-12 h-12 rounded-full bg-slate-200 dark:bg-slate-700 flex items-center justify-center mx-auto text-slate-400">
              <Calendar className="w-6 h-6" />
            </div>
            <h4 className="font-bold text-slate-800 dark:text-slate-200 text-sm">
              No live classes match your filter
            </h4>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              {isTeacher
                ? 'Click "Schedule Class" above to set up an interactive virtual lecture for your students.'
                : 'Your instructors will post upcoming masterclasses here. Check back soon!'}
            </p>
          </div>
        ) : (() => {
          const isRecordingsOnly = filterTab === 'recordings';
          // Exclude LIVE classes here because they are already shown ONCE in the Live Now Banner above!
          const activeItems = paginatedClasses.filter(
            (c) => c.status === 'SCHEDULED'
          );
          const completedItems = paginatedClasses.filter(
            (c) => c.status === 'ENDED' || c.status === 'AVAILABLE' || Boolean(c.recordingUrl)
          );
          const completedGroups = groupLecturesByDate(completedItems);

          const renderLectureCard = (cls: LiveClass) => {
            const matchedMats = matchLectureMaterials(cls, materials);
            const matchedQuiz = matchAssignedQuiz(cls, quizzes);
            const matchedAttempts = matchedQuiz
              ? quizAttempts.filter((a) => a.quizId === matchedQuiz.id)
              : [];
            const matchedDraft = matchedQuiz ? quizDrafts[matchedQuiz.id] || null : null;
            return (
              <LectureCard
                key={cls.id}
                liveClass={cls}
                watchProgress={watchProgressMap[cls.id] || null}
                materials={matchedMats}
                assignedQuiz={matchedQuiz}
                quizAttempts={matchedAttempts}
                quizDraft={matchedDraft}
                onWatch={(target) => openReplayWithUrl(target)}
                onOpenMaterial={(mat) => setViewingMaterial(mat)}
                onStartQuiz={(quiz) => {
                  const access = getTestAccessStatus(quiz, quizAttempts, currentUid, Date.now(), isTeacher);
                  if (!access.allowed) return;
                  setRunningQuiz(quiz);
                }}
                onViewQuizResult={(quiz) => setResultQuiz(quiz)}
                isTeacher={isTeacher}
                canManage={isTeacher}
                onDeleteRecording={
                  isTeacher
                    ? (target) => setPendingDeleteAction({ mode: 'recording', cls: target })
                    : undefined
                }
                onDeleteClass={
                  isTeacher
                    ? (target) => setPendingDeleteAction({ mode: 'class', cls: target })
                    : undefined
                }
              />
            );
          };

          return (
            <div className="space-y-6">
              {!isRecordingsOnly && activeItems.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {activeItems.map((cls) => {
                    const isLive = cls.status === 'LIVE';
                    const isScheduled = cls.status === 'SCHEDULED';

                    return (
                      <div
                        key={cls.id}
                        className="glass-panel card-3d-hover rounded-3xl p-5 flex flex-col justify-between gap-4"
                      >
                        <div className="space-y-3">
                          <div className="relative -mx-5 -mt-5 h-32 overflow-hidden rounded-t-3xl bg-slate-900">
                            <img
                              src={resolveLiveClassPoster(cls)}
                              alt={`${cls.subjectName || 'Live'} poster`}
                              loading="lazy"
                              className="w-full h-full object-cover"
                            />
                            <span
                              className={`absolute top-3 right-3 text-[10px] font-bold px-2.5 py-0.5 rounded-full uppercase shrink-0 shadow ${
                                isLive
                                  ? 'bg-rose-500 text-white'
                                  : 'bg-white/95 text-[#5b18e8]'
                              }`}
                            >
                              {isLive ? 'LIVE' : cls.status}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 pt-0.5">
                            <span className="text-xs font-extrabold text-[#5b18e8] dark:text-violet-300 uppercase tracking-wider truncate">
                              {cls.subjectName}
                            </span>
                          </div>

                          <h4 className="font-bold text-slate-900 dark:text-white text-base line-clamp-2 leading-snug">
                            {cls.title}
                          </h4>

                          <div className="space-y-1.5 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Calendar className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                              <span>{cls.scheduledDate}</span>
                              <span>·</span>
                              <Clock className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                              <span>{cls.expectedDurationMinutes} mins</span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <Users className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                              <span className="truncate">
                                Faculty: <strong className="text-slate-800 dark:text-slate-200">{cls.teacherName}</strong>
                              </span>
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                              {cls.classLevel} {cls.chapterTitle ? `· ${cls.chapterTitle}` : ''}
                            </div>
                          </div>
                        </div>

                        <div className="pt-3 border-t border-slate-200/60 dark:border-slate-800 flex items-center gap-2">
                          {isLive && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleJoinLiveDirect(cls)}
                                className="flex-1 min-h-[42px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 shadow-md shadow-rose-600/25 cursor-pointer"
                              >
                                <Radio className="w-4 h-4" />
                                <span>{isTeacher ? 'Enter Classroom' : 'Join Live'}</span>
                              </button>
                              {isTeacher &&
                                (confirmEndClassId === cls.id ? (
                                  <button
                                    type="button"
                                    disabled={endingClassId === cls.id}
                                    onClick={() => void handleQuickEndClass(cls)}
                                    className="min-h-[42px] px-3 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-bold text-xs cursor-pointer whitespace-nowrap disabled:opacity-60"
                                  >
                                    {endingClassId === cls.id ? 'Ending...' : 'Confirm'}
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmEndClassId(cls.id)}
                                    className="min-h-[42px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-bold text-xs flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                    title="End live class permanently"
                                  >
                                    <Square className="w-3.5 h-3.5 fill-current" />
                                    <span>End</span>
                                  </button>
                                ))}
                            </>
                          )}

                          {isScheduled && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleOpenWaitingRoom(cls)}
                                className="flex-1 min-h-[42px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-bold text-xs sm:text-sm transition cursor-pointer text-center"
                              >
                                Waiting Room
                              </button>
                              {isTeacher && (
                                <button
                                  type="button"
                                  onClick={() => handleTeacherDirectStart(cls)}
                                  className="min-h-[42px] px-3.5 rounded-xl btn-edunova text-white font-bold text-xs sm:text-sm cursor-pointer whitespace-nowrap"
                                >
                                  Go Live
                                </button>
                              )}
                            </>
                          )}
                          {isTeacher && (
                            <button
                              type="button"
                              onClick={() => setPendingDeleteAction({ mode: 'class', cls })}
                              title="Delete this class"
                              aria-label={`Delete ${cls.title}`}
                              className="min-h-[42px] w-[42px] rounded-xl border border-rose-200 dark:border-rose-900/70 bg-rose-50/70 dark:bg-rose-950/35 hover:bg-rose-100 dark:hover:bg-rose-900/50 text-rose-600 dark:text-rose-300 flex items-center justify-center cursor-pointer shrink-0"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {completedGroups.length > 0 && (
                <div className="space-y-5">
                  {completedGroups.map((group) => (
                    <section key={group.dateKey} className="space-y-3">
                      <div className="flex items-center gap-2">
                        <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          {group.label}
                        </h4>
                        <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                        <span className="text-[11px] font-semibold text-slate-400 tabular-nums">
                          {group.items.length} {group.items.length === 1 ? 'lecture' : 'lectures'}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                        {group.items.map(renderLectureCard)}
                      </div>
                    </section>
                  ))}
                </div>
              )}
            </div>
          );
        })()}
        <PaginationControls
          page={safePage}
          totalItems={filteredClasses.length}
          pageSize={PAGE_SIZE}
          onPageChange={setCurrentPage}
          itemLabel="classes"
        />
      </div>

      {/* MODALS (Lazy-loaded so each screen stays lightweight under high traffic) */}
      {/* 1. Full-Screen Schedule Live Class Page (Teacher/Admin ONLY) */}
      {canSchedule && isCreateOpen && (
        <Suspense fallback={<ModalLazyFallback />}>
          <CreateLiveClassModal
            isOpen={isCreateOpen}
            onClose={() => setIsCreateOpen(false)}
            onSubmit={handleScheduleClass}
            lockedAssignment={lockedAssignment}
            teacherAssignments={role === 'teacher' ? teacherAssignments : []}
            subjectFolders={subjectFolders}
            chapterFolders={chapterFolders}
          />
        </Suspense>
      )}

      {/* 1b. Full-Screen Upload Recorded Video Page (Teacher/Admin ONLY) */}
      {canSchedule && isUploadRecordingOpen && (
        <Suspense fallback={<ModalLazyFallback />}>
          <UploadRecordingModal
            isOpen={isUploadRecordingOpen}
            onClose={() => setIsUploadRecordingOpen(false)}
            onUploaded={(created) => {
              setLiveClasses((prev) => [created, ...prev.filter((c) => c.id !== created.id)]);
              setSuccessToast(`"${created.title}" published to ${created.classLevel} recordings!`);
              setTimeout(() => setSuccessToast(null), 4000);
            }}
            lockedAssignment={lockedAssignment}
            teacherAssignments={role === 'teacher' ? teacherAssignments : []}
            subjectFolders={subjectFolders}
            chapterFolders={chapterFolders}
          />
        </Suspense>
      )}

      {/* 2. Device Testing Waiting Room */}
      {selectedClassForWaiting && (
        <Suspense fallback={<ModalLazyFallback />}>
          <LiveWaitingRoomModal
            isOpen={true}
            liveClass={selectedClassForWaiting}
            onClose={() => setSelectedClassForWaiting(null)}
            onEnterClassroom={handleEnterClassroomFromWaiting}
          />
        </Suspense>
      )}

      {/* 3. Live Video Classroom Modal */}
      {selectedClassForRoom && (
        <Suspense fallback={<ModalLazyFallback />}>
          <LiveClassroomModal
            isOpen={true}
            liveClass={selectedClassForRoom}
            initialAudioEnabled={initialAudioState}
            initialVideoEnabled={initialVideoState}
            onClose={() => {
              void exitLiveFullscreenAndLandscape();
              setSelectedClassForRoom(null);
            }}
            onClassEnded={() => {
              void exitLiveFullscreenAndLandscape();
              const endedCls = markClassEndedLocally(selectedClassForRoom);
              openReplayWithUrl(endedCls);
              setSelectedClassForRoom(null);
            }}
          />
        </Suspense>
      )}

      {/* 4. Dedicated Full-Page Replay Class Experience */}
      {selectedClassForReplay && !runningQuiz && !viewingMaterial && (
        <Suspense fallback={<ModalLazyFallback />}>
          <ReplayClassPage
            liveClass={selectedClassForReplay}
            relatedMaterials={matchLectureMaterials(selectedClassForReplay, materials)}
            assignedQuiz={matchAssignedQuiz(selectedClassForReplay, quizzes)}
            quizAttempts={(() => {
              const q = matchAssignedQuiz(selectedClassForReplay, quizzes);
              return q ? quizAttempts.filter((a) => a.quizId === q.id) : [];
            })()}
            quizDraft={(() => {
              const q = matchAssignedQuiz(selectedClassForReplay, quizzes);
              return q ? quizDrafts[q.id] || null : null;
            })()}
            onStartQuiz={(quiz) => {
              const access = getTestAccessStatus(quiz, quizAttempts, currentUid, Date.now(), isTeacher);
              if (!access.allowed) return;
              setRunningQuiz(quiz);
            }}
            onViewQuizResult={(quiz) => setResultQuiz(quiz)}
            onOpenMaterial={(mat) => setViewingMaterial(mat)}
            onWatchProgressUpdated={handleWatchProgressUpdated}
            onDeleteRecording={
              isTeacher
                ? (target) => setPendingDeleteAction({ mode: 'recording', cls: target })
                : undefined
            }
            onDeleteClass={
              isTeacher
                ? (target) => setPendingDeleteAction({ mode: 'class', cls: target })
                : undefined
            }
            onClose={closeReplayWithUrl}
          />
        </Suspense>
      )}

      {/* 5. Full-Page Assigned Quiz Runner */}
      {runningQuiz && (
        <Suspense fallback={<ModalLazyFallback />}>
          <TestRunnerPage
            quiz={runningQuiz}
            initialAnswers={quizDrafts[runningQuiz.id]?.answers}
            initialIndex={quizDrafts[runningQuiz.id]?.currentIndex}
            onDraftChange={
              onSaveQuizDraft
                ? (answers, idx) => onSaveQuizDraft(runningQuiz.id, answers, idx)
                : undefined
            }
            onClose={() => setRunningQuiz(null)}
            onComplete={handleQuizComplete}
            userId={currentUid || undefined}
            userName={userProfile?.displayName || currentUser?.displayName || 'Student'}
          />
        </Suspense>
      )}

      {/* 6. Quiz Result History Modal */}
      {resultQuiz && (
        <QuizResultModal
          quiz={resultQuiz}
          attempts={quizAttempts.filter((a) => a.quizId === resultQuiz.id)}
          onClose={() => setResultQuiz(null)}
          onReattempt={() => setRunningQuiz(resultQuiz)}
        />
      )}

      {/* 7. Full-Screen PDF Material Viewer */}
      {viewingMaterial && viewingMaterial.fileUrl && (
        <Suspense fallback={<ModalLazyFallback />}>
          <PdfViewerPage
            url={viewingMaterial.fileUrl}
            title={viewingMaterial.title}
            subtitle={`${viewingMaterial.subject} · ${viewingMaterial.chapter}`}
            fileName={viewingMaterial.fileName}
            onClose={() => setViewingMaterial(null)}
          />
        </Suspense>
      )}

      {/* 8. In-App Confirmation Modal for Delete Recording / Delete Class */}
      {pendingDeleteAction && (
        <div
          className="fixed inset-0 z-[150] bg-slate-950/65 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => !deletingBusy && setPendingDeleteAction(null)}
        >
          <div
            className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3.5">
              <div
                className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
                  pendingDeleteAction.mode === 'recording'
                    ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                    : 'bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-300'
                }`}
              >
                {pendingDeleteAction.mode === 'recording' ? (
                  <VideoOff className="w-5 h-5" />
                ) : (
                  <Trash2 className="w-5 h-5" />
                )}
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  {pendingDeleteAction.mode === 'recording'
                    ? 'Delete recording video?'
                    : 'Delete entire class?'}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                  {pendingDeleteAction.mode === 'recording'
                    ? `This will permanently remove the video file from "${pendingDeleteAction.cls.title}". The lecture card and notes remain saved.`
                    : `This will permanently delete "${pendingDeleteAction.cls.title}" and its recording file for everyone. This cannot be undone.`}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={deletingBusy}
                onClick={() => setPendingDeleteAction(null)}
                className="h-10 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingBusy}
                onClick={() => void handleConfirmDeleteAction()}
                className={`h-10 px-4 rounded-xl text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                  pendingDeleteAction.mode === 'recording'
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-rose-600 hover:bg-rose-700'
                }`}
              >
                {deletingBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>
                  {deletingBusy
                    ? 'Deleting...'
                    : pendingDeleteAction.mode === 'recording'
                    ? 'Remove Video'
                    : 'Delete Class'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
