import React, { Suspense, lazy, useState, useEffect, useRef } from 'react';
import {
  collection,
  onSnapshot,
  setDoc,
  updateDoc,
  deleteDoc,
  doc,
  getDocs,
  query,
  where,
  limit,
} from 'firebase/firestore';
import { db } from './lib/firebase';
import { matchesStudentClass, mergeLiveClassLists, normalizeClassLevel, SUBJECTS } from './lib/constants';
import { startAutomaticBackupLoop } from './lib/autoBackup';
import { isItemVisibleForRole, useVisibilityRegistry } from './lib/visibilityVault';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider, useTheme } from './context/ThemeContext';
import { Navbar } from './components/Navbar';
import { BottomNav, TabType } from './components/BottomNav';
import { DesktopNavRail } from './components/DesktopNavRail';
import { QuickJumpPalette } from './components/QuickJumpPalette';
import { AuthEntryScreen } from './components/AuthEntryScreen';
import { StudentOnboardingModal } from './components/StudentOnboardingModal';
import { OfflineBanner } from './components/OfflineBanner';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AnimatedSplashScreen } from './components/AnimatedSplashScreen';
import { FloatingAITutorOrb } from './components/FloatingAITutorOrb';
import { LiveClassPopup } from './components/LiveClassPopup';
import { StreakCelebrationOverlay } from './components/StreakCelebrationOverlay';
import {
  Doubt,
  Solution,
  Flashcard,
  Quiz,
  QuizAttempt,
  MistakeItem,
  StudyMaterial,
  NotificationItem,
  BookmarkItem,
  TopicItem,
  LiveClass,
  SubjectFolder,
  ChapterFolder,
} from './types';
import {
  fetchQuizState,
  saveQuizDraft,
  submitQuizStateAttempt,
  type QuizDraftRecord,
} from './lib/replayClient';

// Route-level & modal-level code splitting so each page loads on demand under heavy traffic
const StudentDashboard = lazy(() =>
  import('./components/StudentDashboard').then((m) => ({ default: m.StudentDashboard }))
);
const TeacherDashboard = lazy(() =>
  import('./components/TeacherDashboard').then((m) => ({ default: m.TeacherDashboard }))
);
const TeacherAccessGatePage = lazy(() =>
  import('./components/TeacherAccessGatePage').then((m) => ({ default: m.TeacherAccessGatePage }))
);
const TeacherClassPickerPage = lazy(() =>
  import('./components/TeacherClassPickerPage').then((m) => ({ default: m.TeacherClassPickerPage }))
);
const AdminDashboard = lazy(() =>
  import('./components/AdminDashboard').then((m) => ({ default: m.AdminDashboard }))
);
const DoubtsView = lazy(() =>
  import('./components/DoubtsView').then((m) => ({ default: m.DoubtsView }))
);
const CommunityChatView = lazy(() =>
  import('./components/CommunityChatView').then((m) => ({ default: m.CommunityChatView }))
);
const AITutorView = lazy(() =>
  import('./components/AITutorView').then((m) => ({ default: m.AITutorView }))
);
const MaterialsView = lazy(() =>
  import('./components/MaterialsView').then((m) => ({ default: m.MaterialsView }))
);
const ProfileView = lazy(() =>
  import('./components/ProfileView').then((m) => ({ default: m.ProfileView }))
);
const LiveClassesView = lazy(() =>
  import('./components/LiveClassesView').then((m) => ({ default: m.LiveClassesView }))
);
const AskDoubtModal = lazy(() =>
  import('./components/AskDoubtModal').then((m) => ({ default: m.AskDoubtModal }))
);
const TeacherSolutionModal = lazy(() =>
  import('./components/TeacherSolutionModal').then((m) => ({ default: m.TeacherSolutionModal }))
);
const DoubtDetailModal = lazy(() =>
  import('./components/DoubtDetailModal').then((m) => ({ default: m.DoubtDetailModal }))
);
const NotificationsModal = lazy(() =>
  import('./components/NotificationsModal').then((m) => ({ default: m.NotificationsModal }))
);
const SharedParentReportView = lazy(() =>
  import('./components/SharedParentReportView').then((m) => ({ default: m.SharedParentReportView }))
);
import { useClassReminders } from './hooks/useClassReminders';

const TAB_PREFETCHERS: Partial<Record<TabType, () => Promise<unknown>>> = {
  live: () => import('./components/LiveClassesView'),
  learn: () => import('./components/MaterialsView'),
  doubts: () => import('./components/DoubtsView'),
  community: () => import('./components/CommunityChatView'),
  ai: () => import('./components/AITutorView'),
  profile: () => import('./components/ProfileView'),
};

function prefetchTabChunk(tab: TabType) {
  const loader = TAB_PREFETCHERS[tab];
  if (loader) {
    loader().catch(() => {});
  }
}

const DELETED_LIVE_CLASSES_STORAGE_KEY = 'edunova_deleted_live_classes_v1';

const DISMISSED_LIVE_POPUP_KEY = 'edunova_dismissed_live_v1';

/**
 * Recursively strips `undefined` properties and array entries so Firestore
 * setDoc/updateDoc calls never fail with "Unsupported field value: undefined".
 */
function sanitizeForFirestore<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => sanitizeForFirestore(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object' && !(value instanceof Date)) {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value as Record<string, any>)) {
      if (v !== undefined) {
        out[k] = sanitizeForFirestore(v);
      }
    }
    return out as T;
  }
  return value;
}

const PageLoader: React.FC = () => (
  <div className="space-y-4 sm:space-y-6 pb-20 animate-in fade-in duration-200" aria-busy="true" aria-label="Loading EduNova">
    {/* Hero banner shimmer skeleton */}
    <div className="rounded-[28px] h-[212px] sm:h-[236px] bg-gradient-to-r from-[#2c15a8]/20 via-[#7619f5]/20 to-[#4517d9]/20 dark:from-violet-950/60 dark:via-indigo-900/50 dark:to-violet-950/60 p-6 sm:p-8 flex flex-col justify-between relative overflow-hidden">
      <div className="absolute inset-0 shimmer-effect opacity-60 pointer-events-none" />
      <div className="space-y-3 max-w-md relative z-10">
        <div className="h-4 w-32 rounded-full bg-white/55 dark:bg-white/10" />
        <div className="h-9 w-72 max-w-full rounded-2xl bg-white/65 dark:bg-white/12" />
        <div className="h-4 w-56 max-w-full rounded-full bg-white/45 dark:bg-white/8" />
      </div>
      <div className="flex gap-2.5 relative z-10">
        <div className="h-10 w-36 rounded-full bg-white/70 dark:bg-white/15" />
        <div className="h-10 w-28 rounded-full bg-white/40 dark:bg-white/10" />
      </div>
    </div>

    {/* 5 quick pastel action tiles skeleton */}
    <div className="glass-panel rounded-[26px] p-3 grid grid-cols-5 gap-2 sm:gap-3">
      {[0, 1, 2, 3, 4].map((idx) => (
        <div
          key={idx}
          className="h-[80px] sm:h-[96px] rounded-2xl bg-violet-100/70 dark:bg-violet-950/40 relative overflow-hidden"
        >
          <div className="absolute inset-0 shimmer-effect opacity-75 pointer-events-none" />
        </div>
      ))}
    </div>

    {/* Content card skeletons */}
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {[0, 1].map((idx) => (
        <div
          key={idx}
          className="glass-panel rounded-[24px] p-5 space-y-3 relative overflow-hidden"
        >
          <div className="absolute inset-0 shimmer-effect opacity-50 pointer-events-none" />
          <div className="flex items-center gap-3 relative z-10">
            <div className="w-12 h-12 rounded-2xl bg-violet-200/60 dark:bg-violet-900/40 shrink-0" />
            <div className="space-y-2 flex-1">
              <div className="h-4 w-3/4 rounded-full bg-violet-200/70 dark:bg-violet-900/40" />
              <div className="h-3 w-1/2 rounded-full bg-violet-100/80 dark:bg-violet-900/30" />
            </div>
          </div>
          <div className="h-2.5 w-full rounded-full bg-violet-100/80 dark:bg-violet-900/30 relative z-10" />
        </div>
      ))}
    </div>
  </div>
);

function MainApp() {
  const { isDark, toggleTheme } = useTheme();
  const {
    userProfile,
    role,
    currentUser,
    loading,
    isAuthenticated,
    needsOnboarding,
    teacherAssignments,
    activeAssignment,
    hasSelectedClass,
    sessionToken,
    selectAssignment,
  } = useAuth();
  const visibilityRegistry = useVisibilityRegistry();

  // Navigation & Cinematic Intro Splash (plays once per session)
  const [currentTab, setCurrentTab] = useState<TabType>('home');
  const [showSplashIntro, setShowSplashIntro] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('edunova_intro_seen_v4') !== '1';
    } catch {
      return true;
    }
  });
  const handleSplashComplete = () => {
    try {
      sessionStorage.setItem('edunova_intro_seen_v4', '1');
    } catch {
      // ignore storage errors
    }
    setShowSplashIntro(false);
  };

  // Persistent Collections (Clean initial state for new users, persisted in Firestore)
  const [doubts, setDoubts] = useState<Doubt[]>([]);
  const [activeSubjectId, setActiveSubjectId] = useState<string>('physics');
  const [aiInitialQuery, setAiInitialQuery] = useState<string>('');
  const [aiInitialTab, setAiInitialTab] = useState<'doubt' | 'flashcards' | 'quiz' | 'mistakes'>('doubt');
  const [solutions, setSolutions] = useState<Solution[]>([]);
  const [flashcards, setFlashcards] = useState<Flashcard[]>([]);
  const [quizzes, setQuizzes] = useState<Quiz[]>(() => {
    try {
      const raw = localStorage.getItem('edunova_quizzes_v1');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [quizAttempts, setQuizAttempts] = useState<QuizAttempt[]>([]);
  const [quizDrafts, setQuizDrafts] = useState<Record<string, QuizDraftRecord>>({});
  const [mistakes, setMistakes] = useState<MistakeItem[]>([]);
  const [materials, setMaterials] = useState<StudyMaterial[]>(() => {
    try {
      const raw = localStorage.getItem('edunova_materials_v1');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [topics, setTopics] = useState<TopicItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>([]);
  const [liveClasses, setLiveClasses] = useState<LiveClass[]>([]);
  const { activeReminder, dismissReminder } = useClassReminders(liveClasses);
  const [subjectFolders, setSubjectFolders] = useState<SubjectFolder[]>(() => {
    try {
      const raw = localStorage.getItem('edunova_subject_folders_v1');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [chapterFolders, setChapterFolders] = useState<ChapterFolder[]>(() => {
    try {
      const raw = localStorage.getItem('edunova_chapter_folders_v1');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const deletedLibraryIdsRef = useRef<Set<string>>((() => {
    try {
      const raw = localStorage.getItem('edunova_library_deleted_ids_v1');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
    } catch {
      return new Set();
    }
  })());
  const deletedLiveClassIdsRef = useRef<Set<string>>((() => {
    try {
      const raw = localStorage.getItem(DELETED_LIVE_CLASSES_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
    } catch {
      return new Set();
    }
  })());

  // Modals
  const [isAskDoubtOpen, setIsAskDoubtOpen] = useState(false);
  const [askDoubtMode, setAskDoubtMode] = useState<'type' | 'upload'>('type');
  const [selectedDoubtForSolution, setSelectedDoubtForSolution] = useState<Doubt | null>(null);
  const [isSolutionModalOpen, setIsSolutionModalOpen] = useState(false);
  const [selectedDoubtDetail, setSelectedDoubtDetail] = useState<Doubt | null>(null);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [autoOpenEditSubject, setAutoOpenEditSubject] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isQuickJumpOpen, setIsQuickJumpOpen] = useState(false);
  const [isLiveClassroomOpen, setIsLiveClassroomOpen] = useState(false);
  const [pendingJoinLiveClass, setPendingJoinLiveClass] = useState<LiveClass | null>(null);
  const [reconnectTick, setReconnectTick] = useState(0);
  const [isLibraryFullScreen, setIsLibraryFullScreen] = useState(false);
  const [focusedMaterialId, setFocusedMaterialId] = useState<string | null>(null);
  const [dismissedLiveIds, setDismissedLiveIds] = useState<Set<string>>(() => {
    try {
      const raw = sessionStorage.getItem(DISMISSED_LIVE_POPUP_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return new Set(parsed.filter((x) => typeof x === 'string'));
      }
    } catch {}
    return new Set();
  });

  const dismissLivePopup = (classId: string) => {
    setDismissedLiveIds((prev) => {
      const next = new Set(prev);
      next.add(classId);
      try {
        sessionStorage.setItem(DISMISSED_LIVE_POPUP_KEY, JSON.stringify(Array.from(next)));
      } catch {}
      return next;
    });
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsQuickJumpOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!isAuthenticated) return;
    const warm = () => {
      prefetchTabChunk('live');
      prefetchTabChunk('learn');
      prefetchTabChunk('doubts');
      prefetchTabChunk('community');
      prefetchTabChunk('ai');
      prefetchTabChunk('profile');
    };
    const idleWindow = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof idleWindow.requestIdleCallback === 'function') {
      const id = idleWindow.requestIdleCallback(warm, { timeout: 2200 });
      return () => {
        if (typeof idleWindow.cancelIdleCallback === 'function') {
          idleWindow.cancelIdleCallback(id);
        }
      };
    }
    const timer = globalThis.setTimeout(warm, 900);
    return () => globalThis.clearTimeout(timer);
  }, [isAuthenticated]);
  const [saveNotice, setSaveNotice] = useState<{ type: 'error' | 'info'; message: string } | null>(null);
  const saveNoticeTimerRef = useRef<number | null>(null);

  const showSaveNotice = (message: string, type: 'error' | 'info' = 'error') => {
    setSaveNotice({ type, message });
    if (saveNoticeTimerRef.current) window.clearTimeout(saveNoticeTimerRef.current);
    saveNoticeTimerRef.current = window.setTimeout(() => {
      setSaveNotice(null);
      saveNoticeTimerRef.current = null;
    }, 6000);
  };

  // Persistent Notification Read Tracking (localStorage + Firestore + Backend)
  const getReadStorageKey = () => `edunova_read_notif_ids_${userProfile?.id || role || 'anon'}`;

  const getStoredReadIds = (): Set<string> => {
    try {
      const raw = localStorage.getItem(getReadStorageKey());
      if (!raw) return new Set();
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
    } catch {
      return new Set();
    }
  };

  const persistReadIdsLocally = (ids: string[]) => {
    try {
      const existing = getStoredReadIds();
      for (const id of ids) existing.add(String(id));
      // Keep bounded to most recent 500 IDs
      const bounded = Array.from(existing).slice(-500);
      localStorage.setItem(getReadStorageKey(), JSON.stringify(bounded));
    } catch {
      // ignore restricted storage
    }
  };

  const applyStoredReadState = (items: NotificationItem[]): NotificationItem[] => {
    const readSet = getStoredReadIds();
    if (readSet.size === 0) return items;
    return items.map((n) => (readSet.has(n.id) ? { ...n, read: true } : n));
  };

  const persistNotificationsRead = async (ids?: string[]) => {
    const targetList =
      Array.isArray(ids) && ids.length > 0
        ? notifications.filter((n) => ids.includes(n.id))
        : notifications;
    const targetIds = targetList.map((n) => n.id);
    if (targetIds.length === 0) return;

    // 1. Update local React state immediately
    const idSet = new Set(targetIds);
    setNotifications((prev) => prev.map((n) => (idSet.has(n.id) ? { ...n, read: true } : n)));

    // 2. Persist in localStorage so reloads NEVER bring the red dot back
    persistReadIdsLocally(targetIds);

    // 3. Persist to Firestore for each unread doc (graceful fallback if rule blocks role)
    const unreadDocs = targetList.filter((n) => !n.read);
    await Promise.allSettled(
      unreadDocs.map((n) => updateDoc(doc(db, 'notifications', n.id), { read: true }))
    );

    // 4. Persist to backend store
    try {
      const token = sessionToken || localStorage.getItem('edunova_session_token') || '';
      const endpoint = Array.isArray(ids) && ids.length > 0 ? '/api/notifications/read' : '/api/notifications/read-all';
      await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          userId: userProfile?.id || '',
          ...(Array.isArray(ids) && ids.length > 0 ? { ids: targetIds } : {}),
        }),
      });
    } catch {
      // localStorage already guaranteed persistence on this device
    }
  };

  // Authoritative doubt/solution status cache (prevents solved doubts reverting to pending on refresh)
  const DOUBT_STATUS_CACHE_KEY = 'edunova_doubt_status_cache_v1';
  const SOLUTIONS_CACHE_KEY = 'edunova_solutions_cache_v1';

  const statusRank = (s?: string) => {
    if (s === 'solved') return 3;
    if (s === 'accepted' || s === 'solving') return 2;
    return 1;
  };

  const readDoubtStatusCache = (): Record<string, Partial<Doubt>> => {
    try {
      const raw = localStorage.getItem(DOUBT_STATUS_CACHE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  };

  const writeDoubtStatusCache = (doubtId: string, patch: Partial<Doubt>) => {
    try {
      const cache = readDoubtStatusCache();
      cache[doubtId] = { ...(cache[doubtId] || {}), ...patch };
      localStorage.setItem(DOUBT_STATUS_CACHE_KEY, JSON.stringify(cache));
    } catch {}
  };

  const readSolutionsCache = (): Solution[] => {
    try {
      const raw = localStorage.getItem(SOLUTIONS_CACHE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };

  const writeSolutionCache = (sol: Solution) => {
    try {
      const existing = readSolutionsCache().filter((s) => s.doubtId !== sol.doubtId);
      localStorage.setItem(SOLUTIONS_CACHE_KEY, JSON.stringify([sol, ...existing].slice(0, 200)));
    } catch {}
  };

  const mergeDoubtsByPrecedence = (base: Doubt[], incoming: Doubt[]): Doubt[] => {
    const cache = readDoubtStatusCache();
    const byId = new Map<string, Doubt>();
    const applyItem = (item: Doubt) => {
      const prev = byId.get(item.id);
      if (!prev) {
        byId.set(item.id, item);
        return;
      }
      const prevRank = statusRank(prev.status);
      const nextRank = statusRank(item.status);
      const mergedDeleteFlags = {
        studentDeleted: Boolean(prev.studentDeleted || item.studentDeleted),
        studentDeletedAt: item.studentDeletedAt || prev.studentDeletedAt || null,
        teacherDeleted: Boolean(prev.teacherDeleted || item.teacherDeleted),
        teacherDeletedAt: item.teacherDeletedAt || prev.teacherDeletedAt || null,
        adminDeleted: Boolean(prev.adminDeleted || item.adminDeleted),
        deletedAt: item.deletedAt || prev.deletedAt || null,
        fullyDeletedAt: item.fullyDeletedAt || prev.fullyDeletedAt || null,
      };
      if (nextRank > prevRank) {
        byId.set(item.id, { ...prev, ...item, ...mergedDeleteFlags });
      } else if (nextRank === prevRank) {
        byId.set(item.id, {
          ...item,
          ...prev,
          status: nextRank >= prevRank ? item.status : prev.status,
          solvedAt: item.solvedAt || prev.solvedAt,
          acceptedAt: item.acceptedAt || prev.acceptedAt,
          teacherId: item.teacherId || prev.teacherId,
          teacherName: item.teacherName || prev.teacherName,
          helpful: item.helpful ?? prev.helpful,
          ...mergedDeleteFlags,
        });
      } else {
        // Keep higher-ranked status (e.g. solved never overwritten by stale pending)
        byId.set(item.id, {
          ...item,
          status: prev.status,
          solvedAt: prev.solvedAt,
          acceptedAt: prev.acceptedAt,
          teacherId: prev.teacherId || item.teacherId,
          teacherName: prev.teacherName || item.teacherName,
          helpful: item.helpful ?? prev.helpful,
          ...mergedDeleteFlags,
        });
      }
    };
    for (const d of base) applyItem(d);
    for (const d of incoming) applyItem(d);
    for (const [id, d] of byId.entries()) {
      const cached = cache[id];
      if (cached) {
        const useCachedStatus = statusRank(cached.status) >= statusRank(d.status);
        byId.set(id, {
          ...d,
          ...(useCachedStatus ? cached : {}),
          // Always preserve sticky deletion flags from local cache
          studentDeleted: Boolean(d.studentDeleted || cached.studentDeleted),
          studentDeletedAt: d.studentDeletedAt || cached.studentDeletedAt || null,
          teacherDeleted: Boolean(d.teacherDeleted || cached.teacherDeleted),
          teacherDeletedAt: d.teacherDeletedAt || cached.teacherDeletedAt || null,
          adminDeleted: Boolean(d.adminDeleted || cached.adminDeleted),
          deletedAt: d.deletedAt || cached.deletedAt || null,
          fullyDeletedAt: d.fullyDeletedAt || cached.fullyDeletedAt || null,
        });
      }
    }
    return Array.from(byId.values())
      .filter((d) => !d.adminDeleted && !d.fullyDeletedAt)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  };

  const mergeSolutions = (base: Solution[], incoming: Solution[]): Solution[] => {
    const byDoubt = new Map<string, Solution>();
    for (const s of [...readSolutionsCache(), ...base, ...incoming]) {
      const existing = byDoubt.get(s.doubtId);
      if (!existing || new Date(s.createdAt).getTime() >= new Date(existing.createdAt).getTime()) {
        byDoubt.set(s.doubtId, s);
      }
    }
    return Array.from(byDoubt.values());
  };

  const persistLibraryDeletedIds = () => {
    try {
      const bounded = Array.from(deletedLibraryIdsRef.current).slice(-500);
      localStorage.setItem('edunova_library_deleted_ids_v1', JSON.stringify(bounded));
    } catch {}
  };

  const mergeLibraryById = <T extends { id: string; createdAt?: string; updatedAt?: string }>(
    prev: T[],
    incoming: T[],
    storageKey: string,
    sortNewest = false
  ): T[] => {
    const deleted = deletedLibraryIdsRef.current;
    const byId = new Map<string, T>();
    for (const item of prev) {
      if (item?.id && !deleted.has(item.id)) byId.set(item.id, item);
    }
    for (const item of incoming) {
      if (!item?.id || deleted.has(item.id)) continue;
      const existing = byId.get(item.id);
      if (!existing) {
        byId.set(item.id, item);
      } else {
        const prevTs = new Date(existing.updatedAt || existing.createdAt || 0).getTime();
        const nextTs = new Date(item.updatedAt || item.createdAt || 0).getTime();
        byId.set(item.id, nextTs >= prevTs ? { ...existing, ...item } : { ...item, ...existing });
      }
    }
    const next = Array.from(byId.values());
    if (sortNewest) {
      next.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
    }
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch {}
    return next;
  };

  // Authoritative Server Sync + Public Live Classes listener (re-runs on sign-in, role switch, or class change)
  useEffect(() => {
    let cancelledSync = false;
    let doubtsInFlight = false;
    let libraryInFlight = false;
    let liveInFlight = false;

    const syncDoubtsFromServer = async () => {
      if (doubtsInFlight || (typeof document !== 'undefined' && document.hidden)) return;
      doubtsInFlight = true;
      try {
        const res = await fetch('/api/doubts/sync', {
          cache: 'no-store',
          headers: {
            Accept: 'application/json',
            ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
          },
        });
        const ct = res.headers.get('content-type') || '';
        if (!res.ok || !ct.includes('application/json') || cancelledSync) return;
        const data = await res.json();
        if (cancelledSync) return;
        if (Array.isArray(data.deletedDoubtIds) && data.deletedDoubtIds.length > 0) {
          const delSet = new Set<string>(data.deletedDoubtIds.map(String));
          for (const id of delSet) {
            writeDoubtStatusCache(id, { adminDeleted: true, fullyDeletedAt: new Date().toISOString() });
          }
          setDoubts((prev) => prev.filter((d) => !delSet.has(d.id)));
        }
        if (Array.isArray(data.solutions) && data.solutions.length > 0) {
          setSolutions((prev) => mergeSolutions(prev, data.solutions));
        }
        if (Array.isArray(data.doubts) && data.doubts.length > 0) {
          setDoubts((prev) => mergeDoubtsByPrecedence(prev, data.doubts));
        }
      } catch {} finally {
        doubtsInFlight = false;
      }
    };

    const syncLibraryFromServer = async () => {
      if (libraryInFlight || (typeof document !== 'undefined' && document.hidden)) return;
      libraryInFlight = true;
      try {
        const res = await fetch('/api/library/sync', { headers: { Accept: 'application/json' }, cache: 'no-store' });
        const ct = res.headers.get('content-type') || '';
        if (!res.ok || !ct.includes('application/json') || cancelledSync) return;
        const data = await res.json();
        if (cancelledSync) return;
        if (Array.isArray(data.deletedIds) && data.deletedIds.length > 0) {
          for (const id of data.deletedIds) deletedLibraryIdsRef.current.add(String(id));
          persistLibraryDeletedIds();
        }
        if (Array.isArray(data.subjectFolders)) {
          setSubjectFolders((prev) =>
            mergeLibraryById(prev, data.subjectFolders, 'edunova_subject_folders_v1', false)
          );
        }
        if (Array.isArray(data.chapterFolders)) {
          setChapterFolders((prev) =>
            mergeLibraryById(prev, data.chapterFolders, 'edunova_chapter_folders_v1', false)
          );
        }
        if (Array.isArray(data.materials)) {
          setMaterials((prev) =>
            mergeLibraryById(prev, data.materials, 'edunova_materials_v1', true)
          );
        }
        if (Array.isArray(data.quizzes)) {
          setQuizzes((prev) =>
            mergeLibraryById(prev, data.quizzes, 'edunova_quizzes_v1', true)
          );
        }
      } catch {} finally {
        libraryInFlight = false;
      }
    };

    // Live Classes listener merged with persisted server store & tombstones (prevents resurrection & clears last deleted class)
    let latestFsLive: LiveClass[] = [];
    let latestSrvLive: LiveClass[] = [];
    const persistDeletedLiveIds = () => {
      try {
        localStorage.setItem(
          DELETED_LIVE_CLASSES_STORAGE_KEY,
          JSON.stringify(Array.from(deletedLiveClassIdsRef.current).slice(-500))
        );
      } catch {}
    };
    const mergeLiveLists = (fsList: LiveClass[], srvList: LiveClass[]): LiveClass[] => {
      let endedSet = new Set<string>();
      try {
        const rawEnded = localStorage.getItem('edunova_ended_class_ids_v1');
        if (rawEnded) {
          const parsed = JSON.parse(rawEnded);
          if (Array.isArray(parsed)) endedSet = new Set(parsed.map(String));
        }
      } catch {}
      return mergeLiveClassLists(fsList, srvList)
        .filter((item) => !deletedLiveClassIdsRef.current.has(String(item.id)))
        .map((item) => {
          if (
            endedSet.has(String(item.id)) &&
            (item.status === 'LIVE' || item.status === 'SCHEDULED')
          ) {
            return {
              ...item,
              status: (item.recordingUrl ? 'AVAILABLE' : 'ENDED') as LiveClass['status'],
            };
          }
          return item;
        });
    };

    const syncLiveClassesFromServer = async () => {
      if (liveInFlight || (typeof document !== 'undefined' && document.hidden)) return;
      liveInFlight = true;
      try {
        const res = await fetch('/api/live/classes', {
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        });
        const ct = res.headers.get('content-type') || '';
        if (!res.ok || !ct.includes('application/json')) return;
        const data = await res.json();
        if (cancelledSync) return;
        if (Array.isArray(data?.deletedIds)) {
          let changed = false;
          for (const rawId of data.deletedIds) {
            const id = String(rawId || '').trim();
            if (id && !deletedLiveClassIdsRef.current.has(id)) {
              deletedLiveClassIdsRef.current.add(id);
              changed = true;
            }
          }
          if (changed) persistDeletedLiveIds();
        }
        latestSrvLive = Array.isArray(data?.liveClasses) ? data.liveClasses : [];
        setLiveClasses(mergeLiveLists(latestFsLive, latestSrvLive));
      } catch {} finally {
        liveInFlight = false;
      }
    };

    void syncDoubtsFromServer();
    void syncLibraryFromServer();
    void syncLiveClassesFromServer();

    const stopAutoBackup = startAutomaticBackupLoop();
    const syncTimer = setInterval(syncDoubtsFromServer, 20000);
    const libSyncTimer = setInterval(syncLibraryFromServer, 20000);
    const liveSyncTimer = setInterval(syncLiveClassesFromServer, 15000);

    const liveUnsub = onSnapshot(
      query(collection(db, 'liveClasses'), limit(250)),
      (snapshot) => {
        const loaded: LiveClass[] = [];
        snapshot.forEach((docSnap) => {
          loaded.push({ id: docSnap.id, ...(docSnap.data() as any) });
        });
        latestFsLive = loaded;
        setLiveClasses(mergeLiveLists(latestFsLive, latestSrvLive));
      },
      () => {
        void syncLiveClassesFromServer();
      }
    );

    const onLiveClassMutated = (evt: Event) => {
      const detail = (evt as CustomEvent<{
        action?: 'ended' | 'deleted';
        classId?: string;
        status?: LiveClass['status'];
        actualEndedAt?: string;
      }>).detail;
      const cid = String(detail?.classId || '').trim();
      if (!cid) return;
      if (detail?.action === 'deleted') {
        deletedLiveClassIdsRef.current.add(cid);
        persistDeletedLiveIds();
        latestFsLive = latestFsLive.filter((c) => c.id !== cid);
        latestSrvLive = latestSrvLive.filter((c) => c.id !== cid);
        setLiveClasses(mergeLiveLists(latestFsLive, latestSrvLive));
      } else if (detail?.action === 'ended') {
        const nextStatus: LiveClass['status'] = detail.status || 'ENDED';
        const endedAt = detail.actualEndedAt || new Date().toISOString();
        const patchList = (list: LiveClass[]) =>
          list.map((c) =>
            c.id === cid
              ? { ...c, status: c.recordingUrl ? 'AVAILABLE' : nextStatus, actualEndedAt: c.actualEndedAt || endedAt }
              : c
          );
        latestFsLive = patchList(latestFsLive);
        latestSrvLive = patchList(latestSrvLive);
        setLiveClasses(mergeLiveLists(latestFsLive, latestSrvLive));
      }
    };
    window.addEventListener('edunova:live_class_mutated', onLiveClassMutated);

    return () => {
      cancelledSync = true;
      stopAutoBackup();
      clearInterval(syncTimer);
      clearInterval(libSyncTimer);
      clearInterval(liveSyncTimer);
      window.removeEventListener('edunova:live_class_mutated', onLiveClassMutated);
      liveUnsub();
    };
  }, [currentUser?.uid, role, sessionToken, userProfile?.grade, reconnectTick]);

  // Auto-replicate Firestore/local library data from teacher/admin sessions into the server store
  // so newly assigned access-code students (without Firebase Auth) ALWAYS see all subjects, chapters, materials & tests.
  const lastLibraryBulkSyncSigRef = useRef<string>('');
  useEffect(() => {
    if (role !== 'admin' && role !== 'teacher') return;
    const token =
      sessionToken ||
      (() => {
        try {
          return localStorage.getItem('edunova_session_token') || '';
        } catch {
          return '';
        }
      })();
    if (!token) return;
    const totalCount =
      subjectFolders.length + chapterFolders.length + materials.length + quizzes.length;
    if (totalCount === 0) return;

    const sig = [
      subjectFolders.map((x) => `${x.id}:${x.updatedAt || x.createdAt || ''}`).join(','),
      chapterFolders.map((x) => `${x.id}:${x.updatedAt || x.createdAt || ''}`).join(','),
      materials.map((x) => `${x.id}:${(x as { updatedAt?: string }).updatedAt || x.createdAt || ''}`).join(','),
      quizzes.map((x) => `${x.id}:${(x as any).updatedAt || x.createdAt || ''}`).join(','),
    ].join('|');
    if (sig === lastLibraryBulkSyncSigRef.current) return;

    const timer = window.setTimeout(() => {
      void fetch('/api/library/bulk-sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          subjectFolders,
          chapterFolders,
          materials,
          quizzes,
        }),
      })
        .then((res) => {
          if (res.ok) lastLibraryBulkSyncSigRef.current = sig;
        })
        .catch(() => {});
    }, 1500);

    return () => window.clearTimeout(timer);
  }, [role, sessionToken, subjectFolders, chapterFolders, materials, quizzes]);

  // Authenticated Firestore Realtime Listeners (ONLY subscribe after Firebase sign-in to prevent permanent PERMISSION_DENIED death for new users)
  useEffect(() => {
    if (!currentUser?.uid) return;

    // 1. Doubts listener (scoped to own doubts for students to match private Firestore rules)
    const doubtsQuery =
      role === 'admin' || role === 'teacher'
        ? query(collection(db, 'doubts'), limit(500))
        : query(collection(db, 'doubts'), where('studentId', '==', currentUser.uid), limit(500));
    const doubtsUnsub = onSnapshot(
      doubtsQuery,
      (snapshot) => {
        const loaded: Doubt[] = [];
        snapshot.forEach((docSnap) => {
          loaded.push({ id: docSnap.id, ...(docSnap.data() as any) });
        });
        setDoubts((prev) => mergeDoubtsByPrecedence(prev, loaded));
      },
      () => {}
    );

    // 2. Solutions listener
    const solUnsub = onSnapshot(
      query(collection(db, 'solutions'), limit(500)),
      (snapshot) => {
        const loaded: Solution[] = [];
        snapshot.forEach((docSnap) => {
          loaded.push({ id: docSnap.id, ...(docSnap.data() as any) });
        });
        setSolutions((prev) => mergeSolutions(prev, loaded));
        const solvedIds = new Set(loaded.map((s) => s.doubtId).filter(Boolean));
        if (solvedIds.size > 0) {
          setDoubts((curr) =>
            curr.some((d) => solvedIds.has(d.id) && d.status !== 'solved')
              ? curr.map((d) => (solvedIds.has(d.id) && d.status !== 'solved' ? { ...d, status: 'solved' } : d))
              : curr
          );
        }
      },
      () => {}
    );

    // 3. Flashcards listener (owner-scoped for non-admins to satisfy Firestore rules)
    const fcQuery =
      role === 'admin'
        ? query(collection(db, 'flashcards'), limit(500))
        : query(collection(db, 'flashcards'), where('userId', '==', currentUser.uid), limit(500));
    const fcUnsub = onSnapshot(
      fcQuery,
      (snapshot) => {
        const loaded: Flashcard[] = [];
        snapshot.forEach((docSnap) => {
          loaded.push({ id: docSnap.id, ...(docSnap.data() as any) });
        });
        setFlashcards(loaded);
      },
      () => {}
    );

    // 4. Topics listener
    const topicsUnsub = onSnapshot(
      query(collection(db, 'topics'), limit(500)),
      (snapshot) => {
        const loaded: TopicItem[] = [];
        snapshot.forEach((docSnap) => {
          loaded.push({ id: docSnap.id, ...(docSnap.data() as any) });
        });
        setTopics(loaded);
      },
      () => {}
    );

    // 5. Materials listener (merged so passcode-auth writes or server items are never wiped)
    const materialsUnsub = onSnapshot(
      query(collection(db, 'materials'), limit(500)),
      (snapshot) => {
        const loaded: StudyMaterial[] = [];
        snapshot.forEach((docSnap) => {
          loaded.push({ id: docSnap.id, ...(docSnap.data() as any) });
        });
        if (loaded.length > 0) {
          setMaterials((prev) => mergeLibraryById(prev, loaded, 'edunova_materials_v1', true));
        }
      },
      () => {}
    );

    // 5b. Quizzes listener
    const quizzesUnsub = onSnapshot(
      query(collection(db, 'quizzes'), limit(250)),
      (snapshot) => {
        const loaded: Quiz[] = [];
        snapshot.forEach((docSnap) => {
          loaded.push({ id: docSnap.id, ...(docSnap.data() as any) });
        });
        if (loaded.length > 0) {
          setQuizzes((prev) => mergeLibraryById(prev, loaded, 'edunova_quizzes_v1', true));
        }
      },
      () => {}
    );

    // 6. Notifications listener (owner-scoped for non-admins to satisfy Firestore rules)
    const notifQuery =
      role === 'admin'
        ? query(collection(db, 'notifications'), limit(200))
        : query(collection(db, 'notifications'), where('userId', '==', currentUser.uid), limit(200));
    const notifUnsub = onSnapshot(
      notifQuery,
      (snapshot) => {
        const loaded: NotificationItem[] = [];
        snapshot.forEach((docSnap) => {
          loaded.push({ id: docSnap.id, ...(docSnap.data() as any) });
        });
        loaded.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        setNotifications(applyStoredReadState(loaded));
      },
      () => {}
    );

    // 7. Hierarchical Subject & Chapter Folders listeners (merged with server + local cache)
    const subjFoldersUnsub = onSnapshot(
      query(collection(db, 'subjectFolders'), limit(200)),
      (snapshot) => {
        const loaded: SubjectFolder[] = [];
        snapshot.forEach((docSnap) => {
          loaded.push({ id: docSnap.id, ...(docSnap.data() as any) });
        });
        if (loaded.length > 0) {
          setSubjectFolders((prev) =>
            mergeLibraryById(prev, loaded, 'edunova_subject_folders_v1', false)
          );
        }
      },
      () => {}
    );

    const chapFoldersUnsub = onSnapshot(
      query(collection(db, 'chapterFolders'), limit(500)),
      (snapshot) => {
        const loaded: ChapterFolder[] = [];
        snapshot.forEach((docSnap) => {
          loaded.push({ id: docSnap.id, ...(docSnap.data() as any) });
        });
        if (loaded.length > 0) {
          setChapterFolders((prev) =>
            mergeLibraryById(prev, loaded, 'edunova_chapter_folders_v1', false)
          );
        }
      },
      () => {}
    );

    // 8. Per-user Mistakes listener
    const mistakesQuery =
      role === 'admin'
        ? query(collection(db, 'mistakes'), limit(500))
        : query(collection(db, 'mistakes'), where('userId', '==', currentUser.uid), limit(500));
    const mistakesUnsub = onSnapshot(
      mistakesQuery,
      (snapshot) => {
        const loaded: MistakeItem[] = [];
        snapshot.forEach((docSnap) => {
          loaded.push({ id: docSnap.id, ...(docSnap.data() as any) });
        });
        loaded.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
        setMistakes((prev) => {
          const map = new Map<string, MistakeItem>();
          for (const item of loaded) map.set(item.id, item);
          for (const item of prev) {
            if (!map.has(item.id) && (!item.userId || item.userId === currentUser.uid)) {
              map.set(item.id, item);
            }
          }
          const merged = Array.from(map.values()).sort(
            (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
          );
          try {
            localStorage.setItem(`edunova_mistakes_v1_${currentUser.uid}`, JSON.stringify(merged.slice(0, 300)));
          } catch {}
          return merged;
        });
      },
      () => {}
    );

    return () => {
      doubtsUnsub();
      solUnsub();
      fcUnsub();
      topicsUnsub();
      materialsUnsub();
      quizzesUnsub();
      notifUnsub();
      subjFoldersUnsub();
      chapFoldersUnsub();
      mistakesUnsub();
    };
  }, [currentUser?.uid, role]);

  // Keep active subject synced with teacher's active verified assignment
  useEffect(() => {
    if (role === 'teacher' && activeAssignment?.subjectId) {
      setActiveSubjectId(activeAssignment.subjectId);
    }
  }, [role, activeAssignment?.id, activeAssignment?.subjectId]);

  // Fetch authoritative server-routed doubts & targeted notifications for active teacher assignment
  useEffect(() => {
    if (role !== 'teacher' || !activeAssignment || !sessionToken) return;
    let cancelled = false;
    const syncTeacherData = async () => {
      try {
        const res = await fetch(
          `/api/teacher/dashboard-data?assignmentId=${encodeURIComponent(activeAssignment.id)}`,
          { headers: { Authorization: `Bearer ${sessionToken}` } }
        );
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (cancelled) return;
        if (Array.isArray(data.doubts)) {
          setDoubts((prev) => mergeDoubtsByPrecedence(prev, data.doubts));
        }
        if (Array.isArray(data.notifications)) {
          setNotifications(applyStoredReadState(data.notifications));
        }
      } catch {
        // non-blocking sync
      }
    };
    syncTeacherData();
    const timer = setInterval(syncTeacherData, 10000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [role, activeAssignment?.id, activeAssignment?.version, sessionToken]);

  // Handler: Student Submits Doubt (routed strictly via backend to matching assigned teachers)
  const handleSubmitDoubt = async (data: {
    subjectId: string;
    subjectName: string;
    classLevel: string;
    stream: string;
    batchId: string;
    chapterTitle: string;
    topicTitle: string;
    questionText: string;
    questionImageUrl: string | null;
  }) => {
    const effectiveStudentId = currentUser?.uid || userProfile?.id || 'student-demo-101';
    const resolvedClass = data.classLevel || userProfile?.grade || 'Class 11';
    const draftDoubt: Doubt = {
      id: `doubt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      studentId: effectiveStudentId,
      studentName: userProfile?.displayName || currentUser?.displayName || 'Student',
      subjectId: data.subjectId,
      subjectName: data.subjectName,
      classLevel: resolvedClass,
      classLevels: [resolvedClass],
      stream: data.stream || (userProfile?.stream as string) || 'PCM',
      batchId: data.batchId || 'All',
      chapterTitle: data.chapterTitle,
      topicTitle: data.topicTitle,
      title: (data.topicTitle || data.chapterTitle || data.questionText || 'Academic Doubt').trim().slice(0, 200),
      questionText: data.questionText,
      questionImageUrl: data.questionImageUrl,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };

    let routedDoubt: Doubt = draftDoubt;
    let routedNotifs: NotificationItem[] = [];

    try {
      const routeRes = await fetch('/api/doubts/route', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draftDoubt),
      });
      if (routeRes.ok) {
        const routeJson = await routeRes.json();
        if (routeJson.doubt) routedDoubt = routeJson.doubt;
        if (Array.isArray(routeJson.notifications)) routedNotifs = routeJson.notifications;
      }
    } catch (err) {
      console.warn('Doubt routing fallback:', err);
    }

    setDoubts((prev) => [routedDoubt, ...prev]);
    if (routedNotifs.length > 0) {
      setNotifications((prev) => [...routedNotifs, ...prev]);
    }

    // Persist to Firestore
    if (currentUser?.uid) {
      try {
        await setDoc(doc(db, 'doubts', routedDoubt.id), sanitizeForFirestore(routedDoubt));
        for (const n of routedNotifs) {
          await setDoc(doc(db, 'notifications', n.id), sanitizeForFirestore(n));
        }
      } catch (err) {
        console.warn('Firestore write notice:', err);
      }
    }
  };

  // Handler: Teacher Accepts Doubt (Phase 5)
  const handleAcceptDoubt = async (doubt: Doubt) => {
    const updated = doubts.map((d) =>
      d.id === doubt.id
        ? {
            ...d,
            status: 'accepted' as const,
            teacherId: userProfile?.id || 'teacher-demo-202',
            teacherName: userProfile?.displayName || 'Dr. Sarah Mukherjee',
            acceptedAt: new Date().toISOString(),
          }
        : d
    );
    setDoubts(updated);

    // Notify student that teacher accepted
    const studentNotif: NotificationItem = {
      id: `notif-${Date.now()}`,
      userId: doubt.studentId,
      type: 'doubt_accepted',
      title: 'Teacher Accepted Your Doubt!',
      message: `${userProfile?.displayName || 'Dr. Sarah Mukherjee'} accepted your doubt on ${doubt.chapterTitle} and is solving it now.`,
      relatedId: doubt.id,
      read: false,
      createdAt: new Date().toISOString(),
    };
    setNotifications((prev) => [studentNotif, ...prev]);

    const acceptedAt = new Date().toISOString();
    writeDoubtStatusCache(doubt.id, {
      status: 'accepted',
      teacherId: userProfile?.id || 'teacher-demo-202',
      teacherName: userProfile?.displayName || 'Dr. Sarah Mukherjee',
      acceptedAt,
    });

    try {
      if ((role === 'teacher' || role === 'admin') && sessionToken) {
        await fetch(`/api/teacher/doubts/${encodeURIComponent(doubt.id)}/action`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${sessionToken}`,
          },
          body: JSON.stringify({
            action: 'accept',
            assignmentId: activeAssignment?.id,
            doubt,
          }),
        }).catch(() => {});
      }
      await updateDoc(doc(db, 'doubts', doubt.id), {
        status: 'accepted',
        teacherId: userProfile?.id || 'teacher-demo-202',
        teacherName: userProfile?.displayName || 'Dr. Sarah Mukherjee',
        acceptedAt,
      });
      await setDoc(doc(db, 'notifications', studentNotif.id), studentNotif);
    } catch (err) {
      console.warn('Firestore accept notice:', err);
    }
  };

  // Handler: Teacher Submits Solution (Phase 6 & 7)
  const handleSubmitSolution = async (solutionData: {
    doubtId: string;
    text: string;
    videoUrl: string | null;
  }) => {
    const targetDoubt = doubts.find((d) => d.id === solutionData.doubtId);
    const newSolution: Solution = {
      id: `sol-${Date.now()}`,
      doubtId: solutionData.doubtId,
      teacherId: userProfile?.id || 'teacher-demo-202',
      teacherName: userProfile?.displayName || 'Dr. Sarah Mukherjee',
      text: solutionData.text,
      videoUrl: solutionData.videoUrl,
      createdAt: new Date().toISOString(),
    };

    const updatedDoubts = doubts.map((d) =>
      d.id === solutionData.doubtId
        ? {
            ...d,
            status: 'solved' as const,
            teacherId: newSolution.teacherId,
            teacherName: newSolution.teacherName,
            solvedAt: new Date().toISOString(),
          }
        : d
    );

    setDoubts(updatedDoubts);
    setSolutions((prev) => [newSolution, ...prev.filter((s) => s.doubtId !== solutionData.doubtId)]);

    if (targetDoubt) {
      const studentNotif: NotificationItem = {
        id: `notif-${Date.now()}`,
        userId: targetDoubt.studentId,
        type: 'doubt_solved',
        title: 'Solution Published with Video!',
        message: `${newSolution.teacherName} solved your doubt in ${targetDoubt.subjectName}! Read the steps and watch the video explanation.`,
        relatedId: targetDoubt.id,
        read: false,
        createdAt: new Date().toISOString(),
      };
      setNotifications((prev) => [studentNotif, ...prev]);

      const solvedAt = new Date().toISOString();
      writeDoubtStatusCache(solutionData.doubtId, {
        status: 'solved',
        teacherId: newSolution.teacherId,
        teacherName: newSolution.teacherName,
        solvedAt,
      });
      writeSolutionCache(newSolution);

      try {
        if ((role === 'teacher' || role === 'admin') && sessionToken) {
          await fetch(`/api/teacher/doubts/${encodeURIComponent(solutionData.doubtId)}/action`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${sessionToken}`,
            },
            body: JSON.stringify({
              action: 'solve',
              assignmentId: activeAssignment?.id,
              doubt: targetDoubt,
              solution: newSolution,
            }),
          }).catch(() => {});
        }
        await setDoc(doc(db, 'solutions', newSolution.id), newSolution);
        await updateDoc(doc(db, 'doubts', solutionData.doubtId), {
          status: 'solved',
          teacherId: newSolution.teacherId,
          teacherName: newSolution.teacherName,
          solvedAt,
        });
        await setDoc(doc(db, 'notifications', studentNotif.id), studentNotif);
      } catch (err) {
        console.warn('Firestore solution write notice:', err);
      }
    }
  };

  // Handler: Mark helpful (Optimistic UI with rollback on failure)
  const handleMarkHelpful = async (doubtId: string, helpful: boolean) => {
    const previousDoubt = doubts.find((d) => d.id === doubtId);
    setDoubts((prev) => prev.map((d) => (d.id === doubtId ? { ...d, helpful } : d)));
    try {
      await updateDoc(doc(db, 'doubts', doubtId), { helpful });
    } catch {
      if (previousDoubt) {
        setDoubts((prev) =>
          prev.map((d) => (d.id === doubtId ? { ...d, helpful: previousDoubt.helpful } : d))
        );
      }
    }
  };

  // Handler: Delete / Remove Doubt
  // Persists per-end soft deletion locally + server + Firestore so refreshes NEVER bring deleted items back.
  // When deleted from all ends (or by admin), server sets fullyDeletedAt for permanent purge within 24h.
  const handleDeleteDoubt = async (doubtId: string) => {
    const targetDoubt = doubts.find((d) => d.id === doubtId);
    if (!targetDoubt) return;
    const nowIso = new Date().toISOString();

    if (role === 'student') {
      const effectiveStudentId = currentUser?.uid || userProfile?.id || '';
      const isOwner = effectiveStudentId
        ? targetDoubt.studentId === effectiveStudentId ||
          (Boolean(userProfile?.id) && targetDoubt.studentId === userProfile?.id)
        : targetDoubt.studentId === 'student-demo-101' || targetDoubt.studentId === 'student-user';
      if (!isOwner) return;

      writeDoubtStatusCache(doubtId, { studentDeleted: true, studentDeletedAt: nowIso });
      setDoubts((prev) =>
        prev.map((d) => (d.id === doubtId ? { ...d, studentDeleted: true, studentDeletedAt: nowIso } : d))
      );

      const deleteToken = currentUser
        ? await currentUser.getIdToken().catch(() => sessionToken || '')
        : sessionToken || '';
      await Promise.allSettled([
        fetch(`/api/doubts/${encodeURIComponent(doubtId)}/delete`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(deleteToken ? { Authorization: `Bearer ${deleteToken}` } : {}),
          },
          body: JSON.stringify({
            role: 'student',
            studentId: targetDoubt.studentId,
            subjectId: targetDoubt.subjectId,
            subjectName: targetDoubt.subjectName,
          }),
        }).catch(() => {}),
        updateDoc(doc(db, 'doubts', doubtId), {
          studentDeleted: true,
          studentDeletedAt: nowIso,
        }).catch((err) => console.warn('Firestore doubt soft-delete notice:', err)),
      ]);
      return;
    }

    if (role === 'teacher') {
      writeDoubtStatusCache(doubtId, { teacherDeleted: true, teacherDeletedAt: nowIso });
      setDoubts((prev) =>
        prev.map((d) => (d.id === doubtId ? { ...d, teacherDeleted: true, teacherDeletedAt: nowIso } : d))
      );
      await Promise.allSettled([
        fetch(`/api/doubts/${encodeURIComponent(doubtId)}/delete`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
          },
          body: JSON.stringify({
            role: 'teacher',
            studentId: targetDoubt.studentId,
            subjectId: targetDoubt.subjectId,
            subjectName: targetDoubt.subjectName,
          }),
        }).catch(() => {}),
        updateDoc(doc(db, 'doubts', doubtId), {
          teacherDeleted: true,
          teacherDeletedAt: nowIso,
        }).catch((err) => console.warn('Firestore teacher doubt soft-delete notice:', err)),
      ]);
      return;
    }

    // Admin delete: hides from all ends immediately and marks fullyDeletedAt for 24h auto-purge
    writeDoubtStatusCache(doubtId, {
      adminDeleted: true,
      teacherDeleted: true,
      deletedAt: nowIso,
      fullyDeletedAt: nowIso,
    });
    setDoubts((prev) => prev.filter((d) => d.id !== doubtId));
    setSolutions((prev) => prev.filter((s) => s.doubtId !== doubtId));
    await Promise.allSettled([
      fetch(`/api/doubts/${encodeURIComponent(doubtId)}/delete`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
        },
        body: JSON.stringify({
          role: 'admin',
          studentId: targetDoubt.studentId,
          subjectId: targetDoubt.subjectId,
          subjectName: targetDoubt.subjectName,
        }),
      }).catch(() => {}),
      deleteDoc(doc(db, 'doubts', doubtId)).catch((err) =>
        console.warn('Firestore doubt delete notice:', err)
      ),
    ]);
  };

  // Handler: Clean Slate / Purge All Seed & Uploaded Data from Backend Firestore
  const handlePurgeAllData = async () => {
    try {
      const collectionsToPurge = [
        'doubts',
        'solutions',
        'materials',
        'topics',
        'flashcards',
        'quizzes',
        'notifications',
      ];
      for (const colName of collectionsToPurge) {
        const snap = await getDocs(collection(db, colName));
        const deletePromises = snap.docs.map((docSnap) => deleteDoc(doc(db, colName, docSnap.id)));
        await Promise.all(deletePromises);
      }
      setDoubts([]);
      setSolutions([]);
      setMaterials([]);
      setTopics([]);
      setFlashcards([]);
      setQuizzes([]);
      setNotifications([]);
      setBookmarks([]);
    } catch (err) {
      console.warn('Purge data error:', err);
    }
  };

  // Helpers for Study Library multi-layer persistence (state + localStorage + server store + Firestore)
  const getLibraryAuthHeaders = () => {
    const token = sessionToken || (() => {
      try { return localStorage.getItem('edunova_session_token') || ''; } catch { return ''; }
    })();
    return {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  };

  const persistMaterialsLocal = (next: StudyMaterial[]) => {
    try { localStorage.setItem('edunova_materials_v1', JSON.stringify(next)); } catch {}
  };

  const persistQuizzesLocal = (next: Quiz[]) => {
    try { localStorage.setItem('edunova_quizzes_v1', JSON.stringify(next)); } catch {}
  };

  const recordLibraryDeleted = (id: string) => {
    deletedLibraryIdsRef.current.add(id);
    try {
      const bounded = Array.from(deletedLibraryIdsRef.current).slice(-500);
      localStorage.setItem('edunova_library_deleted_ids_v1', JSON.stringify(bounded));
    } catch {}
  };

  const unrecordLibraryDeleted = (id: string) => {
    deletedLibraryIdsRef.current.delete(id);
    try {
      const bounded = Array.from(deletedLibraryIdsRef.current).slice(-500);
      localStorage.setItem('edunova_library_deleted_ids_v1', JSON.stringify(bounded));
    } catch {}
  };

  const executeServerRequest = async (url: string, init: RequestInit): Promise<{ ok: boolean; status?: number; error?: string }> => {
    try {
      const res = await fetch(url, init);
      if (res.ok) return { ok: true, status: res.status };
      let serverMsg = '';
      try {
        const data = await res.json();
        serverMsg = typeof data?.error === 'string' ? data.error : '';
      } catch {}
      if (res.status === 401 || res.status === 403) {
        return { ok: false, status: res.status, error: serverMsg || 'Session expired — please sign in again to save changes.' };
      }
      return { ok: false, status: res.status, error: serverMsg || `Server save failed (${res.status}).` };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Could not reach server.' };
    }
  };

  const executeDualLibraryWrite = async (
    label: string,
    serverReq: (() => Promise<{ ok: boolean; status?: number; error?: string }>) | null,
    firestoreOp: () => Promise<void>,
    onRollback?: () => void
  ): Promise<boolean> => {
    const [srvRes, fsRes] = await Promise.allSettled([
      serverReq ? serverReq() : Promise.resolve({ ok: false, status: 0, error: '' }),
      firestoreOp(),
    ]);
    const srvVal = srvRes.status === 'fulfilled' ? srvRes.value : { ok: false, error: 'Server error' };
    const fsOk = fsRes.status === 'fulfilled';
    const srvOk = Boolean(serverReq && srvVal.ok);

    if (!srvOk && !fsOk) {
      onRollback?.();
      showSaveNotice(srvVal.error || `Failed to save ${label}. Please check your connection and sign in again.`);
      return false;
    }
    if (serverReq && !srvOk && (srvVal.status === 401 || srvVal.status === 403)) {
      showSaveNotice(`Saved locally, but server rejected ${label}: ${srvVal.error || 'session expired'}`);
    }
    return true;
  };

  // Handler: Add Material
  const handleAddMaterial = async (newMat: Omit<StudyMaterial, 'id' | 'createdAt'>) => {
    const cleanMat = Object.fromEntries(
      Object.entries(newMat).filter(([, v]) => v !== undefined)
    ) as Omit<StudyMaterial, 'id' | 'createdAt'>;
    const full: StudyMaterial = {
      id: `mat-${Date.now()}`,
      ...cleanMat,
      createdAt: new Date().toISOString(),
    };
    const prevSnapshot = materials;
    unrecordLibraryDeleted(full.id);
    setMaterials((prev) => {
      const next = [full, ...prev.filter((m) => m.id !== full.id)];
      persistMaterialsLocal(next);
      return next;
    });
    const savedOk = await executeDualLibraryWrite(
      'material',
      () =>
        executeServerRequest('/api/library/materials', {
          method: 'POST',
          headers: getLibraryAuthHeaders(),
          body: JSON.stringify(full),
        }),
      () => setDoc(doc(db, 'materials', full.id), full),
      () => {
        setMaterials(prevSnapshot);
        persistMaterialsLocal(prevSnapshot);
      }
    );
    if (!savedOk) {
      throw new Error('Could not save material to the server or database. Please sign in again and retry.');
    }
  };

  // Handler: Update Material (so errors/mistakes can be corrected)
  const handleUpdateMaterial = async (materialId: string, updates: Partial<StudyMaterial>) => {
    const cleanUpdates = Object.fromEntries(
      Object.entries(updates).filter(([, v]) => v !== undefined)
    ) as Partial<StudyMaterial>;
    const prevSnapshot = materials;
    unrecordLibraryDeleted(materialId);
    setMaterials((prev) => {
      const next = prev.map((m) => (m.id === materialId ? { ...m, ...cleanUpdates } : m));
      persistMaterialsLocal(next);
      return next;
    });
    const savedOk = await executeDualLibraryWrite(
      'material update',
      () =>
        executeServerRequest(`/api/library/materials/${encodeURIComponent(materialId)}`, {
          method: 'PATCH',
          headers: getLibraryAuthHeaders(),
          body: JSON.stringify(cleanUpdates),
        }),
      () => updateDoc(doc(db, 'materials', materialId), cleanUpdates),
      () => {
        setMaterials(prevSnapshot);
        persistMaterialsLocal(prevSnapshot);
      }
    );
    if (!savedOk) {
      throw new Error('Could not update material. Please sign in again and retry.');
    }
  };

  // Handler: Delete Material (so mistakes can be deleted)
  const handleDeleteMaterial = async (materialId: string) => {
    const prevSnapshot = materials;
    recordLibraryDeleted(materialId);
    setMaterials((prev) => {
      const next = prev.filter((m) => m.id !== materialId);
      persistMaterialsLocal(next);
      return next;
    });
    await executeDualLibraryWrite(
      'material deletion',
      () =>
        executeServerRequest(`/api/library/materials/${encodeURIComponent(materialId)}`, {
          method: 'DELETE',
          headers: getLibraryAuthHeaders(),
        }),
      () => deleteDoc(doc(db, 'materials', materialId)),
      () => {
        unrecordLibraryDeleted(materialId);
        setMaterials(prevSnapshot);
        persistMaterialsLocal(prevSnapshot);
      }
    );
  };

  // Handler: Topic Add / Change / Delete (so unused/wrong topics can be removed or corrected)
  const handleAddTopic = async (topicData: Omit<TopicItem, 'id' | 'createdAt'>) => {
    const newTopic: TopicItem = {
      id: `top-${Date.now()}`,
      ...topicData,
      createdAt: new Date().toISOString(),
    };
    setTopics((prev) => [newTopic, ...prev]);
    try {
      await setDoc(doc(db, 'topics', newTopic.id), newTopic);
    } catch (err) {
      console.warn('Firestore topic write notice:', err);
    }
  };

  const handleUpdateTopic = async (topicId: string, updates: Partial<TopicItem>) => {
    setTopics((prev) => prev.map((t) => (t.id === topicId ? { ...t, ...updates } : t)));
    try {
      await updateDoc(doc(db, 'topics', topicId), updates);
    } catch (err) {
      console.warn('Firestore topic update notice:', err);
    }
  };

  const handleDeleteTopic = async (topicId: string) => {
    setTopics((prev) => prev.filter((t) => t.id !== topicId));
    try {
      await deleteDoc(doc(db, 'topics', topicId));
    } catch (err) {
      console.warn('Firestore topic delete notice:', err);
    }
  };

  // Handler: Delete Flashcard & Quiz
  const handleDeleteFlashcard = async (cardId: string) => {
    setFlashcards((prev) => prev.filter((c) => c.id !== cardId));
    try {
      await deleteDoc(doc(db, 'flashcards', cardId));
    } catch (err) {
      console.warn('Firestore flashcard delete notice:', err);
    }
  };

  const handleDeleteQuiz = async (quizId: string) => {
    const prevSnapshot = quizzes;
    recordLibraryDeleted(quizId);
    setQuizzes((prev) => {
      const next = prev.filter((q) => q.id !== quizId);
      persistQuizzesLocal(next);
      return next;
    });
    await executeDualLibraryWrite(
      'quiz deletion',
      role === 'teacher' || role === 'admin'
        ? () =>
            executeServerRequest(`/api/library/quizzes/${encodeURIComponent(quizId)}`, {
              method: 'DELETE',
              headers: getLibraryAuthHeaders(),
            })
        : null,
      () => deleteDoc(doc(db, 'quizzes', quizId)),
      () => {
        unrecordLibraryDeleted(quizId);
        setQuizzes(prevSnapshot);
        persistQuizzesLocal(prevSnapshot);
      }
    );
  };

  // Strictly per-user private Bookmarks (scoped by UID in localStorage + Firestore users/{uid}/bookmarks)
  const activeBookmarkOwnerId = isAuthenticated ? (currentUser?.uid || userProfile?.id || '') : '';
  const getBookmarksStorageKey = (ownerId: string) => `edunova_bookmarks_v1_${ownerId}`;

  const persistBookmarksLocal = (ownerId: string, next: BookmarkItem[]) => {
    if (!ownerId) return;
    try {
      localStorage.setItem(getBookmarksStorageKey(ownerId), JSON.stringify(next.slice(0, 200)));
    } catch {}
  };

  useEffect(() => {
    if (!activeBookmarkOwnerId) {
      setBookmarks([]);
      return;
    }

    // Load immediately from this user's private localStorage bucket (never bleeds between accounts)
    try {
      const raw = localStorage.getItem(getBookmarksStorageKey(activeBookmarkOwnerId));
      const parsed = raw ? JSON.parse(raw) : [];
      setBookmarks(
        Array.isArray(parsed)
          ? parsed.filter((b: any) => b && b.userId === activeBookmarkOwnerId)
          : []
      );
    } catch {
      setBookmarks([]);
    }

    // Sync from strictly owner-scoped Firestore subcollection when signed in via Firebase Auth
    if (!currentUser?.uid || currentUser.uid !== activeBookmarkOwnerId) return;
    const bmCol = collection(db, 'users', currentUser.uid, 'bookmarks');
    const unsub = onSnapshot(
      query(bmCol, where('userId', '==', currentUser.uid), limit(200)),
      (snapshot) => {
        const loaded: BookmarkItem[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as BookmarkItem;
          if (data && data.userId === currentUser.uid) {
            loaded.push({ ...data, id: docSnap.id });
          }
        });
        loaded.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        setBookmarks(loaded);
        persistBookmarksLocal(currentUser.uid, loaded);
      },
      (err) => console.warn('Bookmarks sync notice:', err)
    );
    return () => unsub();
  }, [activeBookmarkOwnerId, currentUser?.uid]);

  // Handler: Bookmarks (strictly private to current authenticated account)
  const handleToggleBookmark = (item: Doubt | StudyMaterial) => {
    if (!activeBookmarkOwnerId) return;
    const isMaterial = 'content' in item;
    const itemId = item.id;
    const existing = bookmarks.find((b) => b.itemId === itemId && b.userId === activeBookmarkOwnerId);

    if (existing) {
      const next = bookmarks.filter((b) => b.id !== existing.id);
      setBookmarks(next);
      persistBookmarksLocal(activeBookmarkOwnerId, next);
      if (currentUser?.uid && currentUser.uid === activeBookmarkOwnerId) {
        deleteDoc(doc(db, 'users', currentUser.uid, 'bookmarks', existing.id)).catch(() => {});
      }
    } else {
      const newBm: BookmarkItem = {
        id: `bm_${itemId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80)}`,
        userId: activeBookmarkOwnerId,
        itemType: isMaterial ? 'material' : 'doubt',
        itemId,
        title: isMaterial ? (item as StudyMaterial).title : (item as Doubt).questionText.slice(0, 50),
        snippet: isMaterial
          ? (item as StudyMaterial).summary || (item as StudyMaterial).content.slice(0, 100)
          : (item as Doubt).chapterTitle,
        createdAt: new Date().toISOString(),
      };
      const next = [newBm, ...bookmarks.filter((b) => b.id !== newBm.id)];
      setBookmarks(next);
      persistBookmarksLocal(activeBookmarkOwnerId, next);
      if (currentUser?.uid && currentUser.uid === activeBookmarkOwnerId) {
        setDoc(doc(db, 'users', currentUser.uid, 'bookmarks', newBm.id), sanitizeForFirestore(newBm)).catch(() => {});
      }
    }
  };

  const handleRemoveBookmark = (bmId: string) => {
    if (!activeBookmarkOwnerId) return;
    const next = bookmarks.filter((b) => b.id !== bmId);
    setBookmarks(next);
    persistBookmarksLocal(activeBookmarkOwnerId, next);
    if (currentUser?.uid && currentUser.uid === activeBookmarkOwnerId) {
      deleteDoc(doc(db, 'users', currentUser.uid, 'bookmarks', bmId)).catch(() => {});
    }
  };

  // Handler: Create Flashcard
  const handleCreateFlashcard = async (cardData: Omit<Flashcard, 'id' | 'createdAt'>) => {
    const ownerUid = currentUser?.uid || userProfile?.id || cardData.userId || 'student-user';
    const cleanCard = sanitizeForFirestore<Flashcard>({
      ...cardData,
      id: `fc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      userId: ownerUid,
      question: String(cardData.question || '').trim(),
      answer: String(cardData.answer || '').trim(),
      subject: String(cardData.subject || 'General').trim(),
      status: cardData.status || 'review',
      createdAt: new Date().toISOString(),
    });
    setFlashcards((prev) => [cleanCard, ...prev]);
    if (!currentUser?.uid) return;
    try {
      await setDoc(doc(db, 'flashcards', cleanCard.id), cleanCard);
    } catch (err) {
      console.warn('Flashcard sync skipped:', err);
    }
  };

  // Handler: Flashcard status
  const handleUpdateFlashcardStatus = async (
    cardId: string,
    status: 'known' | 'review' | 'bookmarked'
  ) => {
    setFlashcards((prev) => prev.map((c) => (c.id === cardId ? { ...c, status } : c)));
    if (!currentUser?.uid) return;
    try {
      await updateDoc(doc(db, 'flashcards', cardId), { status });
    } catch {
      // ignore
    }
  };

  // Handler: Quiz & Attempts
  const handleSaveQuiz = async (quizData: Omit<Quiz, 'id' | 'createdAt'>): Promise<Quiz> => {
    const cleanQuiz = Object.fromEntries(
      Object.entries(quizData).filter(([, v]) => v !== undefined)
    ) as Omit<Quiz, 'id' | 'createdAt'>;
    const newQuiz: Quiz = {
      id: `quiz-${Date.now()}`,
      ...cleanQuiz,
      createdBy: cleanQuiz.createdBy || currentUser?.uid || userProfile?.id || '',
      createdAt: new Date().toISOString(),
    };
    // AI-generated quizzes stay purely ephemeral (never saved into Subject/Chapter Tests library)
    if (cleanQuiz.source === 'ai') {
      return newQuiz;
    }
    const prevSnapshot = quizzes;
    unrecordLibraryDeleted(newQuiz.id);
    setQuizzes((prev) => {
      const next = [newQuiz, ...prev.filter((q) => q.id !== newQuiz.id)];
      persistQuizzesLocal(next);
      return next;
    });
    const savedOk = await executeDualLibraryWrite(
      'quiz',
      role === 'teacher' || role === 'admin'
        ? () =>
            executeServerRequest('/api/library/quizzes', {
              method: 'POST',
              headers: getLibraryAuthHeaders(),
              body: JSON.stringify(newQuiz),
            })
        : null,
      () => setDoc(doc(db, 'quizzes', newQuiz.id), newQuiz),
      () => {
        setQuizzes(prevSnapshot);
        persistQuizzesLocal(prevSnapshot);
      }
    );
    if (!savedOk) {
      throw new Error('Could not save quiz/test. Please sign in again and retry.');
    }
    return newQuiz;
  };

  // Handlers: Hierarchical Study Library Folders (state + localStorage + server store + Firestore)
  const stripUndefined = <T extends Record<string, any>>(obj: T): T =>
    Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as T;

  const saveSubjectFoldersLocal = (next: SubjectFolder[]) => {
    try { localStorage.setItem('edunova_subject_folders_v1', JSON.stringify(next)); } catch {}
  };

  const saveChapterFoldersLocal = (next: ChapterFolder[]) => {
    try { localStorage.setItem('edunova_chapter_folders_v1', JSON.stringify(next)); } catch {}
  };

  const handleAddSubjectFolder = async (folderData: Omit<SubjectFolder, 'id' | 'createdAt'>): Promise<SubjectFolder> => {
    const newFolder: SubjectFolder = {
      id: `subj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ...stripUndefined(folderData),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const prevSnapshot = subjectFolders;
    unrecordLibraryDeleted(newFolder.id);
    setSubjectFolders((prev) => {
      const next = [...prev.filter((f) => f.id !== newFolder.id), newFolder];
      saveSubjectFoldersLocal(next);
      return next;
    });
    const savedOk = await executeDualLibraryWrite(
      'subject folder',
      () =>
        executeServerRequest('/api/library/folders/subject', {
          method: 'POST',
          headers: getLibraryAuthHeaders(),
          body: JSON.stringify(newFolder),
        }),
      () => setDoc(doc(db, 'subjectFolders', newFolder.id), newFolder),
      () => {
        setSubjectFolders(prevSnapshot);
        saveSubjectFoldersLocal(prevSnapshot);
      }
    );
    if (!savedOk) {
      throw new Error('Could not save subject folder. Please sign in again and retry.');
    }
    return newFolder;
  };

  const handleUpdateSubjectFolder = async (folderId: string, updates: Partial<SubjectFolder>) => {
    const clean = stripUndefined({ ...updates, updatedAt: new Date().toISOString() });
    const prevSnapshot = subjectFolders;
    unrecordLibraryDeleted(folderId);
    setSubjectFolders((prev) => {
      const next = prev.map((f) => (f.id === folderId ? { ...f, ...clean } : f));
      saveSubjectFoldersLocal(next);
      return next;
    });
    await executeDualLibraryWrite(
      'subject folder update',
      () =>
        executeServerRequest(`/api/library/folders/subject/${encodeURIComponent(folderId)}`, {
          method: 'PATCH',
          headers: getLibraryAuthHeaders(),
          body: JSON.stringify(clean),
        }),
      () => updateDoc(doc(db, 'subjectFolders', folderId), clean),
      () => {
        setSubjectFolders(prevSnapshot);
        saveSubjectFoldersLocal(prevSnapshot);
      }
    );
  };

  const handleDeleteSubjectFolder = async (folderId: string) => {
    const prevSubjects = subjectFolders;
    const prevChapters = chapterFolders;
    recordLibraryDeleted(folderId);
    const childIds = chapterFolders.filter((c) => c.subjectFolderId === folderId).map((c) => c.id);
    childIds.forEach(recordLibraryDeleted);
    setSubjectFolders((prev) => {
      const next = prev.filter((f) => f.id !== folderId);
      saveSubjectFoldersLocal(next);
      return next;
    });
    setChapterFolders((prev) => {
      const next = prev.filter((c) => c.subjectFolderId !== folderId);
      saveChapterFoldersLocal(next);
      return next;
    });
    await executeDualLibraryWrite(
      'subject folder deletion',
      () =>
        executeServerRequest(`/api/library/folders/subject/${encodeURIComponent(folderId)}`, {
          method: 'DELETE',
          headers: getLibraryAuthHeaders(),
        }),
      () => deleteDoc(doc(db, 'subjectFolders', folderId)),
      () => {
        unrecordLibraryDeleted(folderId);
        childIds.forEach(unrecordLibraryDeleted);
        setSubjectFolders(prevSubjects);
        saveSubjectFoldersLocal(prevSubjects);
        setChapterFolders(prevChapters);
        saveChapterFoldersLocal(prevChapters);
      }
    );
  };

  const handleAddChapterFolder = async (folderData: Omit<ChapterFolder, 'id' | 'createdAt'>): Promise<ChapterFolder> => {
    const newFolder: ChapterFolder = {
      id: `chap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ...stripUndefined(folderData),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const prevSnapshot = chapterFolders;
    unrecordLibraryDeleted(newFolder.id);
    setChapterFolders((prev) => {
      const next = [...prev.filter((c) => c.id !== newFolder.id), newFolder];
      saveChapterFoldersLocal(next);
      return next;
    });
    const savedOk = await executeDualLibraryWrite(
      'chapter folder',
      () =>
        executeServerRequest('/api/library/folders/chapter', {
          method: 'POST',
          headers: getLibraryAuthHeaders(),
          body: JSON.stringify(newFolder),
        }),
      () => setDoc(doc(db, 'chapterFolders', newFolder.id), newFolder),
      () => {
        setChapterFolders(prevSnapshot);
        saveChapterFoldersLocal(prevSnapshot);
      }
    );
    if (!savedOk) {
      throw new Error('Could not save chapter folder. Please sign in again and retry.');
    }
    return newFolder;
  };

  const handleUpdateChapterFolder = async (folderId: string, updates: Partial<ChapterFolder>) => {
    const clean = stripUndefined({ ...updates, updatedAt: new Date().toISOString() });
    const prevSnapshot = chapterFolders;
    unrecordLibraryDeleted(folderId);
    setChapterFolders((prev) => {
      const next = prev.map((c) => (c.id === folderId ? { ...c, ...clean } : c));
      saveChapterFoldersLocal(next);
      return next;
    });
    await executeDualLibraryWrite(
      'chapter folder update',
      () =>
        executeServerRequest(`/api/library/folders/chapter/${encodeURIComponent(folderId)}`, {
          method: 'PATCH',
          headers: getLibraryAuthHeaders(),
          body: JSON.stringify(clean),
        }),
      () => updateDoc(doc(db, 'chapterFolders', folderId), clean),
      () => {
        setChapterFolders(prevSnapshot);
        saveChapterFoldersLocal(prevSnapshot);
      }
    );
  };

  const handleDeleteChapterFolder = async (folderId: string) => {
    const prevSnapshot = chapterFolders;
    recordLibraryDeleted(folderId);
    setChapterFolders((prev) => {
      const next = prev.filter((c) => c.id !== folderId);
      saveChapterFoldersLocal(next);
      return next;
    });
    await executeDualLibraryWrite(
      'chapter folder deletion',
      () =>
        executeServerRequest(`/api/library/folders/chapter/${encodeURIComponent(folderId)}`, {
          method: 'DELETE',
          headers: getLibraryAuthHeaders(),
        }),
      () => deleteDoc(doc(db, 'chapterFolders', folderId)),
      () => {
        unrecordLibraryDeleted(folderId);
        setChapterFolders(prevSnapshot);
        saveChapterFoldersLocal(prevSnapshot);
      }
    );
  };

  const activeMistakeOwnerId = isAuthenticated ? (currentUser?.uid || userProfile?.id || '') : '';

  const persistMistakesLocal = (next: MistakeItem[], ownerId = activeMistakeOwnerId) => {
    if (!ownerId) return;
    try {
      localStorage.setItem(`edunova_mistakes_v1_${ownerId}`, JSON.stringify(next.slice(0, 300)));
    } catch {}
  };

  useEffect(() => {
    if (!activeMistakeOwnerId) {
      setMistakes([]);
      return;
    }
    try {
      const raw = localStorage.getItem(`edunova_mistakes_v1_${activeMistakeOwnerId}`);
      const parsed = raw ? JSON.parse(raw) : [];
      setMistakes(
        Array.isArray(parsed)
          ? parsed.filter((m: any) => m && (!m.userId || m.userId === activeMistakeOwnerId))
          : []
      );
    } catch {
      setMistakes([]);
    }
  }, [activeMistakeOwnerId]);

  const handleRecordMistake = async (mistakeData: Omit<MistakeItem, 'id' | 'createdAt'>) => {
    const ownerId = currentUser?.uid || userProfile?.id || mistakeData.userId || '';
    const normalizedQ = mistakeData.question.trim().toLowerCase();
    const existing = mistakes.find(
      (m) => m.question.trim().toLowerCase() === normalizedQ && m.quizId === mistakeData.quizId
    );
    const targetId = existing?.id || `mst-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const nowIso = new Date().toISOString();
    const targetItem: MistakeItem = existing
      ? { ...existing, ...mistakeData, userId: ownerId, resolved: false, id: existing.id }
      : {
          id: targetId,
          ...mistakeData,
          userId: ownerId,
          resolved: false,
          createdAt: nowIso,
        };

    setMistakes((prev) => {
      const existsIdx = prev.findIndex((m) => m.id === targetId);
      const next =
        existsIdx >= 0
          ? prev.map((m, i) => (i === existsIdx ? targetItem : m))
          : [targetItem, ...prev];
      persistMistakesLocal(next, ownerId);
      return next;
    });

    if (!currentUser?.uid) return;
    try {
      await setDoc(doc(db, 'mistakes', targetId), sanitizeForFirestore(targetItem), { merge: true });
    } catch (err) {
      console.warn('Mistake sync notice:', err);
    }
  };

  const handleResolveMistake = async (mistakeId: string) => {
    const currentItem = mistakes.find((m) => m.id === mistakeId);
    const nextResolved = currentItem ? !currentItem.resolved : true;
    setMistakes((prev) => {
      const next = prev.map((m) => (m.id === mistakeId ? { ...m, resolved: nextResolved } : m));
      persistMistakesLocal(next);
      return next;
    });
    try {
      await updateDoc(doc(db, 'mistakes', mistakeId), { resolved: nextResolved });
    } catch {
      // localStorage already updated
    }
  };

  const handleUpdateMistakeDiagnosis = async (mistakeId: string, diagnosis: string) => {
    setMistakes((prev) => {
      const next = prev.map((m) => (m.id === mistakeId ? { ...m, diagnosis } : m));
      persistMistakesLocal(next);
      return next;
    });
    try {
      await updateDoc(doc(db, 'mistakes', mistakeId), { diagnosis });
    } catch {
      // localStorage already updated
    }
  };

  const handleDeleteMistake = async (mistakeId: string) => {
    setMistakes((prev) => {
      const next = prev.filter((m) => m.id !== mistakeId);
      persistMistakesLocal(next);
      return next;
    });
    try {
      await deleteDoc(doc(db, 'mistakes', mistakeId));
    } catch {
      // localStorage already updated
    }
  };

  // Load persisted quiz drafts and attempt history from server + Firestore
  useEffect(() => {
    const uid = currentUser?.uid || userProfile?.id;
    if (!uid) return;
    let active = true;
    const authCtx = {
      userId: uid,
      userName: userProfile?.displayName || currentUser?.displayName || undefined,
      userRole: role || 'student',
      sessionToken,
    };

    (async () => {
      const serverState = await fetchQuizState(uid, authCtx);
      if (!active) return;
      if (serverState.drafts) {
        setQuizDrafts(serverState.drafts);
      }
      if (Array.isArray(serverState.attempts) && serverState.attempts.length > 0) {
        setQuizAttempts((prev) => {
          const map = new Map<string, QuizAttempt>();
          for (const a of prev) if (a?.id) map.set(a.id, a);
          for (const a of serverState.attempts) if (a?.id) map.set(a.id, a);
          return Array.from(map.values()).sort(
            (x, y) => new Date(y.completedAt || 0).getTime() - new Date(x.completedAt || 0).getTime()
          );
        });
      }
    })();

    return () => {
      active = false;
    };
  }, [currentUser?.uid, userProfile?.id, userProfile?.displayName, currentUser?.displayName, role, sessionToken]);

  const handleSaveQuizDraft = (quizId: string, answers: number[], currentIndex: number) => {
    const uid = currentUser?.uid || userProfile?.id;
    if (!uid || !quizId) return;
    const now = new Date().toISOString();
    setQuizDrafts((prev) => ({
      ...prev,
      [quizId]: {
        userId: uid,
        quizId,
        answers,
        currentIndex,
        startedAt: prev[quizId]?.startedAt || now,
        updatedAt: now,
      },
    }));
    void saveQuizDraft(
      quizId,
      { userId: uid, answers, currentIndex },
      {
        userId: uid,
        userName: userProfile?.displayName || currentUser?.displayName || undefined,
        userRole: role || 'student',
        sessionToken,
      }
    );
  };

  const handleSaveQuizAttempt = async (attemptData: Omit<QuizAttempt, 'id' | 'completedAt'>) => {
    const uid = currentUser?.uid || userProfile?.id || attemptData.userId;
    const newAttempt: QuizAttempt = {
      id: `att-${Date.now()}`,
      ...attemptData,
      userId: uid,
      completedAt: new Date().toISOString(),
    };
    setQuizAttempts((prev) => [newAttempt, ...prev]);
    setQuizDrafts((prev) => {
      if (!prev[newAttempt.quizId]) return prev;
      const next = { ...prev };
      delete next[newAttempt.quizId];
      return next;
    });
    void submitQuizStateAttempt(newAttempt, {
      userId: uid,
      userName: userProfile?.displayName || currentUser?.displayName || undefined,
      userRole: role || 'student',
      sessionToken,
    });
    if (!currentUser?.uid) return;
    try {
      await setDoc(doc(db, 'quizAttempts', newAttempt.id), sanitizeForFirestore(newAttempt));
    } catch (err) {
      console.warn('Quiz attempt write notice:', err);
    }
  };

  const activeStudentStatsId = currentUser?.uid || userProfile?.id || '';
  const isMyStudentDoubt = (d: Doubt) =>
    !d.studentDeleted &&
    (activeStudentStatsId
      ? d.studentId === activeStudentStatsId || (Boolean(userProfile?.id) && d.studentId === userProfile?.id)
      : d.studentId === 'student-user' || d.studentId === 'student-demo-101');
  const doubtsAskedCount = doubts.filter(isMyStudentDoubt).length;
  const doubtsSolvedCount = doubts.filter((d) => isMyStudentDoubt(d) && d.status === 'solved').length;
  const flashcardsReviewedCount = flashcards.filter((c) => c.status === 'known').length;
  const quizzesAttemptedCount = quizAttempts.length;

  const stats = {
    doubtsAsked: doubtsAskedCount,
    doubtsSolved: doubtsSolvedCount,
    flashcardsReviewed: flashcardsReviewedCount,
    quizzesAttempted: quizzesAttemptedCount,
  };

  // Role-based strict scoping for Teachers & Students (zero cross-class or deleted data leaks)
  const activeSubjectIdLower = (activeAssignment?.subjectId || '').toLowerCase();
  const activeSubjectNameLower = (activeAssignment?.subjectName || '').toLowerCase();
  const activeClassLevelLower = (activeAssignment?.classLevel || '').toLowerCase();
  const studentGrade = userProfile?.grade || 'Class 11';

  const getDoubtClasses = (d: Doubt): string[] => {
    if (Array.isArray(d.classLevels) && d.classLevels.length > 0) return d.classLevels;
    if (d.classLevel && String(d.classLevel).trim()) return [String(d.classLevel).trim()];
    return [];
  };

  const subjectFolderById = new Map(subjectFolders.map((f) => [f.id, f]));

  const effectiveClassLevel = role === 'teacher' ? activeAssignment?.classLevel || '' : studentGrade;

  const scopedDoubtsForRole = (
    role === 'teacher' && activeAssignment
      ? doubts.filter((d) => {
          if (d.teacherDeleted || d.adminDeleted || d.fullyDeletedAt) return false;
          const dSubjId = (d.subjectId || '').toLowerCase();
          const dSubjName = (d.subjectName || '').toLowerCase();
          const subjectMatches =
            dSubjId === activeSubjectIdLower ||
            (Boolean(activeSubjectNameLower) && dSubjName === activeSubjectNameLower);
          if (!subjectMatches) return false;
          return matchesStudentClass(getDoubtClasses(d), activeClassLevelLower, {
            allowUnscoped: false,
            requireTargetClass: true,
          });
        })
      : role === 'student'
      ? doubts.filter((d) => {
          if (d.studentDeleted || d.adminDeleted || d.fullyDeletedAt) return false;
          return matchesStudentClass(getDoubtClasses(d), studentGrade, {
            allowUnscoped: false,
            requireTargetClass: true,
          });
        })
      : doubts.filter((d) => !d.adminDeleted && !d.fullyDeletedAt)
  ).filter((d) => isItemVisibleForRole(visibilityRegistry, 'doubts', d.id, role, effectiveClassLevel));

  const scopedLiveClassesForRole = (
    role === 'teacher' && activeAssignment
      ? liveClasses.filter(
          (c) =>
            (c.subjectId || '').toLowerCase() === activeSubjectIdLower &&
            normalizeClassLevel(c.classLevel) === normalizeClassLevel(activeClassLevelLower)
        )
      : role === 'student'
      ? liveClasses.filter((c) =>
          matchesStudentClass(c.classLevel ? [c.classLevel] : [], studentGrade, {
            allowUnscoped: false,
            requireTargetClass: true,
          })
        )
      : liveClasses
  ).filter((c) => isItemVisibleForRole(visibilityRegistry, 'liveClasses', c.id, role, effectiveClassLevel));

  const matchesTeacherSubjectFolder = (folder: { name?: string; subjectId?: string }, assignmentSubjectName: string, assignmentSubjectId: string) => {
    const clean = (val: string) =>
      val.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const canonical = (val: string) => {
      const c = clean(val);
      if (/\b(math|maths|mathematics)\b/.test(c)) return 'mathematics';
      if (/\b(phy|physics)\b/.test(c)) return 'physics';
      if (/\b(chem|chemistry)\b/.test(c)) return 'chemistry';
      if (/\b(bio|biology)\b/.test(c)) return 'biology';
      if (/\b(eng|english)\b/.test(c)) return 'english';
      if (/\b(hin|hindi)\b/.test(c)) return 'hindi';
      if (/\b(cs|comp|computer science|computer)\b/.test(c)) return 'computer science';
      if (/\b(sst|social science|social studies)\b/.test(c)) return 'social science';
      if (/\b(sci|science)\b/.test(c)) return 'science';
      return c;
    };
    const fName = clean(folder.name || '');
    const tName = clean(assignmentSubjectName || '');
    const fId = clean(folder.subjectId || '');
    const tId = clean(assignmentSubjectId || '');
    if (!tName && !tId) return true;
    if (fId && tId && fId === tId) return true;
    const cf = canonical(fName);
    const ct = canonical(tName || tId);
    if (cf && ct && cf === ct) return true;
    if (fName && tName && (fName === tName || fName.includes(tName) || tName.includes(fName))) {
      return true;
    }
    return false;
  };

  const scopedSubjectFoldersForRole = (
    role === 'student'
      ? subjectFolders.filter((f) => matchesStudentClass(f.classLevels, studentGrade, { allowUnscoped: false }))
      : role === 'teacher' && activeAssignment
      ? subjectFolders.filter((f) => {
          const classOk = matchesStudentClass(f.classLevels, activeClassLevelLower, {
            allowUnscoped: false,
            requireTargetClass: true,
          });
          if (!classOk) return false;
          return matchesTeacherSubjectFolder(
            f as { name?: string; subjectId?: string },
            activeAssignment.subjectName || '',
            activeAssignment.subjectId || ''
          );
        })
      : subjectFolders
  ).filter((f) => isItemVisibleForRole(visibilityRegistry, 'subjectFolders', f.id, role, effectiveClassLevel));

  const scopedSubjectFolderIds = new Set(scopedSubjectFoldersForRole.map((f) => f.id));
  const scopedChapterFoldersForRole = (
    role === 'student' || (role === 'teacher' && activeAssignment)
      ? chapterFolders.filter((c) => scopedSubjectFolderIds.has(c.subjectFolderId))
      : chapterFolders
  ).filter((c) => isItemVisibleForRole(visibilityRegistry, 'chapterFolders', c.id, role, effectiveClassLevel));

  // All assigned classes' folders for multi-class teachers (used in full-screen Schedule & Upload pages)
  const teacherMultiSubjectFolders = (
    role === 'teacher' && teacherAssignments.length > 0
      ? subjectFolders.filter((f) =>
          teacherAssignments.some((a) => {
            const classOk = matchesStudentClass(f.classLevels, (a.classLevel || '').toLowerCase(), {
              allowUnscoped: false,
              requireTargetClass: true,
            });
            if (!classOk) return false;
            return matchesTeacherSubjectFolder(
              f as { name?: string; subjectId?: string },
              a.subjectName || '',
              a.subjectId || ''
            );
          })
        )
      : scopedSubjectFoldersForRole
  ).filter((f) => isItemVisibleForRole(visibilityRegistry, 'subjectFolders', f.id, role, effectiveClassLevel));
  const teacherMultiSubjectFolderIds = new Set(teacherMultiSubjectFolders.map((f) => f.id));
  const teacherMultiChapterFolders = (
    role === 'teacher' && teacherAssignments.length > 0
      ? chapterFolders.filter((c) => teacherMultiSubjectFolderIds.has(c.subjectFolderId))
      : scopedChapterFoldersForRole
  ).filter((c) => isItemVisibleForRole(visibilityRegistry, 'chapterFolders', c.id, role, effectiveClassLevel));

  const scopedMaterialsForRole = (
    role === 'teacher' && activeAssignment
      ? materials.filter((m) => {
          const folder = m.subjectFolderId ? subjectFolderById.get(m.subjectFolderId) : undefined;
          if (m.subjectFolderId && scopedSubjectFolderIds.has(m.subjectFolderId)) {
            const mSubj = (m.subject || folder?.name || '').trim().toLowerCase();
            if (!mSubj || !activeSubjectNameLower) return true;
            if (
              mSubj === activeSubjectNameLower ||
              mSubj.includes(activeSubjectNameLower) ||
              activeSubjectNameLower.includes(mSubj)
            ) {
              return true;
            }
          }
          const mClasses =
            Array.isArray(m.classLevels) && m.classLevels.length > 0
              ? m.classLevels
              : folder?.classLevels || [];
          const classOk = matchesStudentClass(mClasses, activeClassLevelLower, {
            allowUnscoped: false,
            requireTargetClass: true,
          });
          if (!classOk) return false;
          const mSubj = (m.subject || folder?.name || '').trim().toLowerCase();
          if (!mSubj || !activeSubjectNameLower) return true;
          return (
            mSubj === activeSubjectNameLower ||
            mSubj.includes(activeSubjectNameLower) ||
            activeSubjectNameLower.includes(mSubj)
          );
        })
      : role === 'student'
      ? materials.filter((m) => {
          if (m.subjectFolderId && scopedSubjectFolderIds.has(m.subjectFolderId)) return true;
          return matchesStudentClass(m.classLevels, studentGrade, { allowUnscoped: false });
        })
      : materials
  ).filter((m) => isItemVisibleForRole(visibilityRegistry, 'materials', m.id, role, effectiveClassLevel));

  const scopedQuizzesForRole = (
    role === 'student'
      ? quizzes.filter((q) => {
          if (q.subjectFolderId && scopedSubjectFolderIds.has(q.subjectFolderId)) return true;
          return matchesStudentClass(q.classLevel ? [q.classLevel] : [], studentGrade, { allowUnscoped: false });
        })
      : role === 'teacher' && activeAssignment
      ? quizzes.filter((q) => {
          if (q.subjectFolderId && scopedSubjectFolderIds.has(q.subjectFolderId)) return true;
          return matchesStudentClass(q.classLevel ? [q.classLevel] : [], activeClassLevelLower, {
            allowUnscoped: false,
            requireTargetClass: true,
          });
        })
      : quizzes
  ).filter((q) => isItemVisibleForRole(visibilityRegistry, 'quizzes', q.id, role, effectiveClassLevel));

  const scopedNotificationsForRole =
    role === 'teacher' && activeAssignment
      ? notifications.filter((n) => {
          if (n.userId === userProfile?.id) return true;
          if (!n.subjectId || n.subjectId.toLowerCase() !== activeSubjectIdLower) return false;
          if (n.relatedId) {
            const matched = doubts.find((d) => d.id === n.relatedId);
            if (matched) {
              return matchesStudentClass(getDoubtClasses(matched), activeClassLevelLower, {
                allowUnscoped: false,
                requireTargetClass: true,
              });
            }
          }
          return true;
        })
      : role === 'student'
      ? notifications.filter((n) => {
          if (n.userId && userProfile?.id && n.userId === userProfile.id) return true;
          if (n.relatedId) {
            const matched = doubts.find((d) => d.id === n.relatedId);
            if (matched) {
              return matchesStudentClass(getDoubtClasses(matched), studentGrade, {
                allowUnscoped: false,
                requireTargetClass: true,
              });
            }
          }
          return Boolean(
            (n as NotificationItem & { classLevel?: string }).classLevel &&
              matchesStudentClass(
                [(n as NotificationItem & { classLevel?: string }).classLevel as string],
                studentGrade,
                { allowUnscoped: false, requireTargetClass: true }
              )
          );
        })
      : notifications;

  const unreadNotificationsCount = scopedNotificationsForRole.filter((n) => !n.read).length;
  const pendingDoubtsCount = scopedDoubtsForRole.filter((d) => d.status === 'pending').length;

  const availableSubjects = Array.from(
    new Map(
      [
        ...subjectFolders.map((f) => ({ id: f.id, name: f.name })),
        ...SUBJECTS.map((s) => ({ id: s.id, name: s.name })),
      ].map((s) => [s.name.trim().toLowerCase(), s])
    ).values()
  );

  // Admin-only: Edit a doubt's subject & target classes (server + Firestore + rollback)
  const handleUpdateDoubtSubject = async (
    doubtId: string,
    updates: {
      subjectId: string;
      subjectName: string;
      classLevels: string[];
      chapterTitle?: string;
    }
  ): Promise<{ ok: boolean; error?: string }> => {
    if (role !== 'admin') {
      const error = 'Only admins can edit a doubt subject or change its target classes.';
      showSaveNotice(error);
      return { ok: false, error };
    }
    const existing = doubts.find((d) => d.id === doubtId);
    if (!existing) {
      return { ok: false, error: 'Doubt not found.' };
    }
    const cleanClasses = Array.from(new Set(updates.classLevels.map((c) => c.trim()).filter(Boolean)));
    if (cleanClasses.length === 0) {
      return { ok: false, error: 'Please select at least one target class.' };
    }

    const patch: Partial<Doubt> = {
      subjectId: updates.subjectId,
      subjectName: updates.subjectName,
      classLevel: cleanClasses[0],
      classLevels: cleanClasses,
      ...(updates.chapterTitle ? { chapterTitle: updates.chapterTitle } : {}),
    };

    const prevDoubts = doubts;
    const prevSelected = selectedDoubtDetail;
    const optimistic: Doubt = { ...existing, ...patch };

    setDoubts((prev) => prev.map((d) => (d.id === doubtId ? optimistic : d)));
    if (selectedDoubtDetail?.id === doubtId) {
      setSelectedDoubtDetail(optimistic);
    }

    let serverError = '';
    const ok = await executeDualLibraryWrite(
      'doubt subject',
      async () => {
        const res = await fetch(`/api/doubts/${encodeURIComponent(doubtId)}/subject`, {
          method: 'PATCH',
          headers: getLibraryAuthHeaders(),
          body: JSON.stringify({
            ...patch,
            doubt: existing,
          }),
        });
        if (res.ok) {
          try {
            const data = await res.json();
            if (data?.doubt) {
              setDoubts((prev) => prev.map((d) => (d.id === doubtId ? { ...d, ...data.doubt } : d)));
              setSelectedDoubtDetail((prev) => (prev?.id === doubtId ? { ...prev, ...data.doubt } : prev));
            }
          } catch {}
          return { ok: true, status: res.status };
        }
        try {
          const data = await res.json();
          serverError = typeof data?.error === 'string' ? data.error : '';
        } catch {}
        return {
          ok: false,
          status: res.status,
          error: serverError || `Failed to update doubt subject (${res.status}).`,
        };
      },
      () => updateDoc(doc(db, 'doubts', doubtId), patch),
      () => {
        setDoubts(prevDoubts);
        setSelectedDoubtDetail(prevSelected);
      }
    );

    if (!ok) {
      return { ok: false, error: serverError || 'Failed to update doubt subject.' };
    }
    showSaveNotice(`Doubt updated to ${updates.subjectName} (${cleanClasses.join(', ')}).`, 'info');
    return { ok: true };
  };

  // Open Modals
  const handleOpenAskDoubt = (mode: 'type' | 'upload' = 'type') => {
    setAskDoubtMode(mode);
    setIsAskDoubtOpen(true);
  };

  const handleOpenDoubtDetail = (doubt: Doubt) => {
    setAutoOpenEditSubject(false);
    setSelectedDoubtDetail(doubt);
    setIsDetailModalOpen(true);
  };

  const handleOpenEditDoubtSubject = (doubt: Doubt) => {
    if (role !== 'admin') {
      handleOpenDoubtDetail(doubt);
      return;
    }
    setSelectedDoubtDetail(doubt);
    setAutoOpenEditSubject(true);
    setIsDetailModalOpen(true);
  };

  const handleSolveDoubt = (doubt: Doubt) => {
    setSelectedDoubtForSolution(doubt);
    setIsSolutionModalOpen(true);
  };

  const activeSolution = selectedDoubtDetail
    ? solutions.find((s) => s.doubtId === selectedDoubtDetail.id) || null
    : null;

  // 1. Initial Authentication & Cinematic Motion-Graphic Splash Intro
  if (loading || showSplashIntro) {
    return (
      <AnimatedSplashScreen
        holdOpen={loading}
        allowSkip={!loading}
        onComplete={handleSplashComplete}
      />
    );
  }

  // 2. Unauthenticated Gate: Show EduNova Main Authentication Screen
  if (!isAuthenticated || !role || !userProfile) {
    return (
      <AuthEntryScreen
        onSuccess={() => {
          setCurrentTab('home');
        }}
      />
    );
  }

  // 3. Student First-Time Profile Onboarding Gate
  if (role === 'student' && needsOnboarding) {
    return (
      <StudentOnboardingModal
        onComplete={() => {
          setCurrentTab('home');
        }}
      />
    );
  }

  // 4. Teacher Assignment Verification Gate (unassigned / suspended / revoked / expired)
  if (role === 'teacher' && !activeAssignment) {
    return (
      <Suspense fallback={<PageLoader />}>
        <TeacherAccessGatePage />
      </Suspense>
    );
  }

  // 4b. Multi-Class Teacher Entry Picker (Class 9 / Class 10 / Class 11 / Class 12)
  if (role === 'teacher' && teacherAssignments.length > 1 && !hasSelectedClass) {
    return (
      <Suspense fallback={<PageLoader />}>
        <TeacherClassPickerPage
          doubts={doubts}
          liveClasses={liveClasses}
          onPicked={() => setCurrentTab('home')}
        />
      </Suspense>
    );
  }

  const hideAppChrome =
    (isLiveClassroomOpen && currentTab === 'live') ||
    currentTab === 'ai' ||
    currentTab === 'community' ||
    (isLibraryFullScreen && currentTab === 'learn');

  const activeLiveCount = scopedLiveClassesForRole.filter(
    (c) => c.status === 'LIVE' || (c.status as string) === 'live' || Boolean((c as any).isLive)
  ).length;

  const handleSelectNavTab = (tab: TabType) => {
    if (tab !== 'live') setIsLiveClassroomOpen(false);
    if (tab !== 'learn') setIsLibraryFullScreen(false);
    if (tab === 'ai') {
      setAiInitialQuery('');
      setAiInitialTab('doubt');
    }
    setCurrentTab(tab);
  };

  return (
    <div
      className={`min-h-dvh edunova-canvas text-slate-900 dark:text-slate-100 flex flex-col font-sans transition-colors duration-200 overflow-x-clip ${
        !hideAppChrome ? 'lg:pl-[232px]' : ''
      }`}
    >
      <OfflineBanner onReconnect={() => setReconnectTick((t) => t + 1)} />
      {/* 0. Persistent Desktop Left Navigation Rail (lg+) */}
      {!hideAppChrome && (
        <DesktopNavRail
          currentTab={currentTab}
          onSelectTab={handleSelectNavTab}
          onPrefetchTab={prefetchTabChunk}
          onOpenQuickJump={() => setIsQuickJumpOpen(true)}
          pendingDoubtsCount={pendingDoubtsCount}
          liveClassesCount={activeLiveCount}
        />
      )}

      {/* 1. Header Navbar (hidden in fullscreen live classroom, library chapter, schedule/upload pages) */}
      {!hideAppChrome && (
        <Navbar
          onOpenNotifications={() => setIsNotificationsOpen(true)}
          onOpenQuickJump={() => setIsQuickJumpOpen(true)}
          onOpenProfile={() => setCurrentTab('profile')}
          unreadNotificationsCount={unreadNotificationsCount}
        />
      )}

      {/* 2. Main Page Content Viewport */}
      <main
        className={
          hideAppChrome
            ? 'flex-1 w-full p-0 min-w-0'
            : 'flex-1 max-w-7xl w-full mx-auto px-3 min-[390px]:px-4 sm:px-6 lg:px-8 pt-3.5 sm:pt-6 pb-24 lg:pb-10 min-w-0'
        }
      >
        <div key={currentTab} className={hideAppChrome ? '' : 'animate-page-enter'}>
        <Suspense fallback={<PageLoader />}>
        {currentTab === 'home' &&
          (role === 'admin' ? (
            <AdminDashboard
              doubts={doubts}
              solutions={solutions}
              flashcards={flashcards}
              quizzes={quizzes}
              materials={materials}
              topics={topics}
              onOpenDoubt={handleOpenDoubtDetail}
              onEditDoubtSubject={handleOpenEditDoubtSubject}
              onNavigateTab={(tab) => setCurrentTab(tab)}
              onDeleteDoubt={handleDeleteDoubt}
              onSwitchPersona={() => {}}
              onAddTopic={handleAddTopic}
              onUpdateTopic={handleUpdateTopic}
              onDeleteTopic={handleDeleteTopic}
              onUpdateMaterial={handleUpdateMaterial}
              onDeleteMaterial={handleDeleteMaterial}
              onDeleteFlashcard={handleDeleteFlashcard}
              onDeleteQuiz={handleDeleteQuiz}
              onPurgeAllData={handlePurgeAllData}
              liveClasses={liveClasses}
              subjectFolders={subjectFolders}
              chapterFolders={chapterFolders}
            />
          ) : role === 'teacher' && activeAssignment ? (
            <TeacherDashboard
              doubts={scopedDoubtsForRole}
              liveClasses={scopedLiveClassesForRole}
              materials={scopedMaterialsForRole}
              notifications={scopedNotificationsForRole}
              activeAssignment={activeAssignment}
              onOpenDoubt={handleOpenDoubtDetail}
              onSolveDoubt={handleSolveDoubt}
              onAcceptDoubt={handleAcceptDoubt}
              onNavigateTab={(tab) => setCurrentTab(tab)}
              onOpenNotifications={() => setIsNotificationsOpen(true)}
            />
          ) : (
            <StudentDashboard
              onOpenAskDoubt={handleOpenAskDoubt}
              onOpenAITutor={(q, tab) => {
                setAiInitialQuery(q || '');
                setAiInitialTab(tab || 'doubt');
                setCurrentTab('ai');
              }}
              onNavigateTab={(tab) => setCurrentTab(tab)}
              onOpenDoubt={handleOpenDoubtDetail}
              onOpenNotifications={() => setIsNotificationsOpen(true)}
              onOpenLiveClass={(cls) => {
                setPendingJoinLiveClass(cls);
                setCurrentTab('live');
              }}
              doubts={scopedDoubtsForRole}
              liveClasses={scopedLiveClassesForRole}
              mistakes={mistakes}
              quizzes={scopedQuizzesForRole}
              quizAttempts={quizAttempts}
              onResolveMistake={handleResolveMistake}
              subjectFoldersCount={scopedSubjectFoldersForRole.length}
              materialsCount={scopedMaterialsForRole.length}
              stats={stats}
            />
          ))}

        {currentTab === 'live' && (
          <LiveClassesView
            onLiveSessionChange={setIsLiveClassroomOpen}
            onLiveClassesSync={setLiveClasses}
            initialJoinClass={pendingJoinLiveClass}
            onInitialJoinConsumed={() => setPendingJoinLiveClass(null)}
            subjectFolders={role === 'teacher' ? teacherMultiSubjectFolders : scopedSubjectFoldersForRole}
            chapterFolders={role === 'teacher' ? teacherMultiChapterFolders : scopedChapterFoldersForRole}
            materials={scopedMaterialsForRole}
            quizzes={scopedQuizzesForRole}
            quizAttempts={quizAttempts}
            quizDrafts={quizDrafts}
            onSaveAttempt={handleSaveQuizAttempt}
            onSaveQuizDraft={handleSaveQuizDraft}
            onRecordMistake={handleRecordMistake}
            onAddMaterial={handleAddMaterial}
          />
        )}

        {currentTab === 'learn' && (
          <MaterialsView
            materials={scopedMaterialsForRole}
            subjectFolders={scopedSubjectFoldersForRole}
            chapterFolders={scopedChapterFoldersForRole}
            liveClasses={scopedLiveClassesForRole}
            selectedSubjectId={activeSubjectId}
            onSelectSubjectId={setActiveSubjectId}
            onToggleBookmark={handleToggleBookmark}
            isBookmarked={(id) => bookmarks.some((b) => b.itemId === id)}
            onAddMaterial={handleAddMaterial}
            onUpdateMaterial={handleUpdateMaterial}
            onDeleteMaterial={handleDeleteMaterial}
            onAddSubjectFolder={handleAddSubjectFolder}
            onUpdateSubjectFolder={handleUpdateSubjectFolder}
            onDeleteSubjectFolder={handleDeleteSubjectFolder}
            onAddChapterFolder={handleAddChapterFolder}
            onUpdateChapterFolder={handleUpdateChapterFolder}
            onDeleteChapterFolder={handleDeleteChapterFolder}
            quizzes={scopedQuizzesForRole}
            quizAttempts={quizAttempts}
            quizDrafts={quizDrafts}
            onSaveQuiz={handleSaveQuiz}
            onSaveAttempt={handleSaveQuizAttempt}
            onSaveQuizDraft={handleSaveQuizDraft}
            onRecordMistake={handleRecordMistake}
            onDeleteQuiz={handleDeleteQuiz}
            onFullScreenChange={setIsLibraryFullScreen}
            initialMaterialId={focusedMaterialId}
            onClearInitialMaterial={() => setFocusedMaterialId(null)}
          />
        )}

        {currentTab === 'doubts' && (
          <DoubtsView
            doubts={scopedDoubtsForRole}
            onOpenAskDoubt={() => handleOpenAskDoubt('type')}
            onOpenDoubt={handleOpenDoubtDetail}
            onSolveDoubt={handleSolveDoubt}
            onDeleteDoubt={handleDeleteDoubt}
          />
        )}

        {currentTab === 'community' && (
          <CommunityChatView onClose={() => setCurrentTab('home')} />
        )}

        {/* Dedicated Full Page AI Tutor matching reference design */}
        {currentTab === 'ai' && (
          <AITutorView
            flashcards={flashcards}
            onCreateFlashcard={handleCreateFlashcard}
            onUpdateFlashcardStatus={handleUpdateFlashcardStatus}
            onDeleteFlashcard={handleDeleteFlashcard}
            quizzes={scopedQuizzesForRole}
            attempts={quizAttempts}
            onSaveQuiz={handleSaveQuiz}
            onSaveAttempt={handleSaveQuizAttempt}
            mistakes={mistakes}
            onRecordMistake={handleRecordMistake}
            onResolveMistake={handleResolveMistake}
            onDeleteMistake={handleDeleteMistake}
            onUpdateMistakeDiagnosis={handleUpdateMistakeDiagnosis}
            currentUserId={userProfile?.id || currentUser?.uid || 'student-user'}
            initialTab={aiInitialTab}
            initialQuery={aiInitialQuery}
            initialSubjectId={activeSubjectId}
            onBack={() => {
              setAiInitialQuery('');
              setCurrentTab('home');
            }}
          />
        )}

        {currentTab === 'profile' && (
          <ProfileView
            stats={stats}
            bookmarks={bookmarks}
            onOpenBookmark={(bm) => {
              if (bm.itemType === 'doubt') {
                const found = scopedDoubtsForRole.find((d) => d.id === bm.itemId);
                if (found) handleOpenDoubtDetail(found);
              } else if (bm.itemType === 'material') {
                setFocusedMaterialId(bm.itemId);
                setCurrentTab('learn');
              } else if (bm.itemType === 'flashcard') {
                setAiInitialQuery('');
                setAiInitialTab('flashcards');
                setCurrentTab('ai');
              } else if (bm.itemType === 'quiz') {
                setAiInitialQuery('');
                setAiInitialTab('quiz');
                setCurrentTab('ai');
              }
            }}
            onRemoveBookmark={handleRemoveBookmark}
          />
        )}
        </Suspense>
        </div>
      </main>

      {/* 3. Mobile-First Bottom Navigation (hidden on lg+ and in fullscreen workspaces) */}
      {!hideAppChrome && (
        <BottomNav
          currentTab={currentTab}
          onSelectTab={handleSelectNavTab}
          onPrefetchTab={prefetchTabChunk}
          pendingDoubtsCount={pendingDoubtsCount}
          liveClassesCount={activeLiveCount}
        />
      )}

      {/* 3b. Viewport-fixed, freely draggable AI Tutor floating circle */}
      {!hideAppChrome && role === 'student' && (
        <FloatingAITutorOrb
          onClick={() => {
            setAiInitialQuery('');
            setAiInitialTab('doubt');
            setCurrentTab('ai');
          }}
        />
      )}

      {/* 3c. Real-time floating Live Class pop-up alert for students */}
      {!hideAppChrome &&
        role === 'student' &&
        !isLiveClassroomOpen &&
        (() => {
          const activeLive = scopedLiveClassesForRole.find(
            (c) =>
              (c.status === 'LIVE' || (c.status as string) === 'live' || Boolean((c as any).isLive)) &&
              !dismissedLiveIds.has(c.id)
          );
          if (!activeLive) return null;
          return (
            <LiveClassPopup
              liveClass={activeLive}
              onJoin={(cls) => {
                dismissLivePopup(cls.id);
                setCurrentTab('live');
              }}
              onDismiss={dismissLivePopup}
            />
          );
        })()}

      <QuickJumpPalette
        isOpen={isQuickJumpOpen}
        onClose={() => setIsQuickJumpOpen(false)}
        role={role}
        subjectFolders={role === 'teacher' ? teacherMultiSubjectFolders : scopedSubjectFoldersForRole}
        chapterFolders={role === 'teacher' ? teacherMultiChapterFolders : scopedChapterFoldersForRole}
        liveClasses={scopedLiveClassesForRole}
        doubts={scopedDoubtsForRole}
        teacherAssignments={role === 'teacher' ? teacherAssignments : []}
        activeAssignmentId={activeAssignment?.id || null}
        isDark={isDark}
        onNavigateTab={(tab) => {
          if (tab !== 'live') setIsLiveClassroomOpen(false);
          if (tab !== 'learn') setIsLibraryFullScreen(false);
          if (tab === 'ai') {
            setAiInitialQuery('');
            setAiInitialTab('doubt');
          }
          setCurrentTab(tab);
        }}
        onOpenAskDoubt={handleOpenAskDoubt}
        onOpenAITutor={(q, tab) => {
          setAiInitialQuery(q || '');
          setAiInitialTab(tab || 'doubt');
          setCurrentTab('ai');
        }}
        onOpenDoubt={handleOpenDoubtDetail}
        onOpenNotifications={() => setIsNotificationsOpen(true)}
        onToggleTheme={toggleTheme}
        onSwitchAssignment={role === 'teacher' ? selectAssignment : undefined}
      />

      {/* 4. Global Modals (loaded on demand when opened) */}
      {isAskDoubtOpen && (
        <Suspense fallback={null}>
          <AskDoubtModal
            isOpen={isAskDoubtOpen}
            onClose={() => setIsAskDoubtOpen(false)}
            onSubmitDoubt={handleSubmitDoubt}
            subjectFolders={scopedSubjectFoldersForRole}
            chapterFolders={scopedChapterFoldersForRole}
            initialMode={askDoubtMode}
          />
        </Suspense>
      )}

      {isSolutionModalOpen && (
        <Suspense fallback={null}>
          <TeacherSolutionModal
            isOpen={isSolutionModalOpen}
            doubt={selectedDoubtForSolution}
            existingSolution={
              selectedDoubtForSolution
                ? solutions.find((s) => s.doubtId === selectedDoubtForSolution.id) || null
                : null
            }
            onClose={() => {
              setIsSolutionModalOpen(false);
              setSelectedDoubtForSolution(null);
            }}
            onSubmitSolution={handleSubmitSolution}
          />
        </Suspense>
      )}

      {isDetailModalOpen && (
        <Suspense fallback={null}>
          <DoubtDetailModal
            isOpen={isDetailModalOpen}
            doubt={selectedDoubtDetail}
            solution={activeSolution}
            onClose={() => {
              setIsDetailModalOpen(false);
              setSelectedDoubtDetail(null);
              setAutoOpenEditSubject(false);
            }}
            onDeleteDoubt={handleDeleteDoubt}
            onMarkHelpful={handleMarkHelpful}
            onToggleBookmark={handleToggleBookmark}
            isBookmarked={bookmarks.some((b) => b.itemId === selectedDoubtDetail?.id)}
            onUpdateDoubtSubject={role === 'admin' ? handleUpdateDoubtSubject : undefined}
            availableSubjects={availableSubjects}
            autoOpenEditSubject={autoOpenEditSubject}
          />
        </Suspense>
      )}

      {isNotificationsOpen && (
        <Suspense fallback={null}>
          <NotificationsModal
            isOpen={isNotificationsOpen}
            onClose={() => setIsNotificationsOpen(false)}
            notifications={scopedNotificationsForRole}
            onMarkAllRead={(ids) => {
              void persistNotificationsRead(ids);
            }}
            onSelectNotification={(notif) => {
              if (!notif.read) {
                void persistNotificationsRead([notif.id]);
              }
              setIsNotificationsOpen(false);
              if (notif.relatedId) {
                const matchedDoubt = scopedDoubtsForRole.find((d) => d.id === notif.relatedId);
                if (matchedDoubt) {
                  if (role === 'teacher' && matchedDoubt.status === 'pending') {
                    handleSolveDoubt(matchedDoubt);
                  } else {
                    handleOpenDoubtDetail(matchedDoubt);
                  }
                }
              }
            }}
          />
        </Suspense>
      )}
      {saveNotice && (
        <div
          role="alert"
          className={`fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 ${
            !hideAppChrome ? 'lg:left-[calc(50%+116px)]' : ''
          } z-[120] max-w-md w-[calc(100%-2rem)] px-4 py-3 rounded-xl shadow-lg border text-sm font-medium flex items-start justify-between gap-3 ${
            saveNotice.type === 'error'
              ? 'bg-red-50 dark:bg-red-950/90 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
              : 'bg-sky-50 dark:bg-sky-950/90 border-sky-200 dark:border-sky-800 text-sky-800 dark:text-sky-200'
          }`}
        >
          <span>{saveNotice.message}</span>
          <button
            type="button"
            onClick={() => setSaveNotice(null)}
            className="text-xs font-bold opacity-75 hover:opacity-100 shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}
      {activeReminder && !hideAppChrome && (
        <div
          role="status"
          className="fixed top-16 right-4 z-[125] max-w-sm w-[calc(100%-2rem)] bg-white dark:bg-slate-900 border border-violet-300/80 dark:border-violet-700/70 rounded-2xl shadow-2xl p-4 flex flex-col gap-2.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-violet-600 dark:text-violet-400">
                Class Reminder · {activeReminder.minutesAway <= 1 ? 'Starting Now' : `In ${activeReminder.minutesAway} min`}
              </p>
              <p className="text-sm font-extrabold text-slate-900 dark:text-white truncate mt-0.5">
                {activeReminder.title}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {activeReminder.subjectName} · {activeReminder.teacherName}
              </p>
            </div>
            <button
              type="button"
              onClick={dismissReminder}
              className="text-xs font-bold text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            >
              ×
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setPendingJoinLiveClass(activeReminder.liveClass);
                setCurrentTab('live');
                dismissReminder();
              }}
              className="h-8 px-3.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold cursor-pointer"
            >
              Open Class
            </button>
            <button
              type="button"
              onClick={dismissReminder}
              className="h-8 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-bold cursor-pointer"
            >
              Later
            </button>
          </div>
        </div>
      )}
      <StreakCelebrationOverlay />
    </div>
  );
}

export default function App() {
  const [sharedReportToken, setSharedReportToken] = useState<string | null>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get('parentReport');
    } catch {
      return null;
    }
  });

  if (sharedReportToken) {
    return (
      <ThemeProvider>
        <ErrorBoundary>
          <Suspense fallback={<PageLoader />}>
            <SharedParentReportView
              token={sharedReportToken}
              onExit={() => {
                try {
                  const url = new URL(window.location.href);
                  url.searchParams.delete('parentReport');
                  window.history.replaceState({}, '', url.toString());
                } catch {
                  // ignore
                }
                setSharedReportToken(null);
              }}
            />
          </Suspense>
        </ErrorBoundary>
      </ThemeProvider>
    );
  }

  return (
    <ThemeProvider>
      <ErrorBoundary>
        <AuthProvider>
          <MainApp />
        </AuthProvider>
      </ErrorBoundary>
    </ThemeProvider>
  );
}
