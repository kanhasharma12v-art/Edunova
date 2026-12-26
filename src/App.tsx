import React, { useState, useEffect, useRef } from 'react';
import {
  collection,
  onSnapshot,
  setDoc,
  updateDoc,
  deleteDoc,
  doc,
  getDocs,
  query,
  limit,
} from 'firebase/firestore';
import { db } from './lib/firebase';
import { matchesStudentClass, normalizeClassLevel } from './lib/constants';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { Navbar } from './components/Navbar';
import { BottomNav, TabType } from './components/BottomNav';
import { AuthEntryScreen } from './components/AuthEntryScreen';
import { StudentOnboardingModal } from './components/StudentOnboardingModal';
import { StudentDashboard } from './components/StudentDashboard';
import { TeacherDashboard } from './components/TeacherDashboard';
import { TeacherAccessGatePage } from './components/TeacherAccessGatePage';
import { TeacherClassPickerPage } from './components/TeacherClassPickerPage';
import { AdminDashboard } from './components/AdminDashboard';
import { DoubtsView } from './components/DoubtsView';
import { CommunityChatView } from './components/CommunityChatView';
import { GoToAppBanner } from './components/GoToAppBanner';
import { AITutorView } from './components/AITutorView';
import { MaterialsView } from './components/MaterialsView';
import { ProfileView } from './components/ProfileView';
import { AskDoubtModal } from './components/AskDoubtModal';
import { TeacherSolutionModal } from './components/TeacherSolutionModal';
import { DoubtDetailModal } from './components/DoubtDetailModal';
import { NotificationsModal } from './components/NotificationsModal';
import { LiveClassesView } from './components/LiveClassesView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GraduationCap } from 'lucide-react';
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

function MainApp() {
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
  } = useAuth();

  // Navigation
  const [currentTab, setCurrentTab] = useState<TabType>('home');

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
  const [mistakes, setMistakes] = useState<MistakeItem[]>(() => {
    try {
      const raw = localStorage.getItem('edunova_mistakes_v1');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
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

  // Modals
  const [isAskDoubtOpen, setIsAskDoubtOpen] = useState(false);
  const [askDoubtMode, setAskDoubtMode] = useState<'type' | 'upload'>('type');
  const [selectedDoubtForSolution, setSelectedDoubtForSolution] = useState<Doubt | null>(null);
  const [isSolutionModalOpen, setIsSolutionModalOpen] = useState(false);
  const [selectedDoubtDetail, setSelectedDoubtDetail] = useState<Doubt | null>(null);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isLiveClassroomOpen, setIsLiveClassroomOpen] = useState(false);
  const [isLibraryFullScreen, setIsLibraryFullScreen] = useState(false);
  const [focusedMaterialId, setFocusedMaterialId] = useState<string | null>(null);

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

  // Firestore Realtime Synchronization + Authoritative Server Sync
  useEffect(() => {
    // 1. Doubts listener (never lets stale pending overwrite solved!)
    const doubtsUnsub = onSnapshot(
      collection(db, 'doubts'),
      (snapshot) => {
        const loaded: Doubt[] = [];
        snapshot.forEach((docSnap) => {
          loaded.push({ id: docSnap.id, ...(docSnap.data() as any) });
        });
        setDoubts((prev) => mergeDoubtsByPrecedence(prev, loaded));
      },
      (err) => console.warn('Doubts realtime notice:', err)
    );

    // 2. Solutions listener
    const solUnsub = onSnapshot(
      collection(db, 'solutions'),
      (snapshot) => {
        const loaded: Solution[] = [];
        snapshot.forEach((docSnap) => {
          loaded.push({ id: docSnap.id, ...(docSnap.data() as any) });
        });
        setSolutions((prev) => {
          const merged = mergeSolutions(prev, loaded);
          // Also ensure any doubt that already has a published solution is displayed as solved
          const solvedIds = new Set(merged.map((s) => s.doubtId));
          if (solvedIds.size > 0) {
            setDoubts((curr) =>
              curr.map((d) => (solvedIds.has(d.id) && d.status !== 'solved' ? { ...d, status: 'solved' } : d))
            );
          }
          return merged;
        });
      },
      (err) => console.warn('Solutions realtime notice:', err)
    );

    // 2b. Authoritative backend doubt/solution sync on mount + every 12s (survives refresh even when Firestore rules reject code-auth teachers)
    let cancelledSync = false;
    const syncDoubtsFromServer = async () => {
      try {
        const res = await fetch('/api/doubts/sync', { headers: { Accept: 'application/json' } });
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
      } catch {}
    };
    syncDoubtsFromServer();
    const syncTimer = setInterval(syncDoubtsFromServer, 12000);

    // 3. Flashcards listener
    const fcUnsub = onSnapshot(
      collection(db, 'flashcards'),
      (snapshot) => {
        const loaded: Flashcard[] = [];
        snapshot.forEach((docSnap) => {
          loaded.push({ id: docSnap.id, ...(docSnap.data() as any) });
        });
        setFlashcards(loaded);
      },
      (err) => console.warn('Flashcards realtime notice:', err)
    );

    // 4. Topics listener
    const topicsUnsub = onSnapshot(
      collection(db, 'topics'),
      (snapshot) => {
        const loaded: TopicItem[] = [];
        snapshot.forEach((docSnap) => {
          loaded.push({ id: docSnap.id, ...(docSnap.data() as any) });
        });
        setTopics(loaded);
      },
      (err) => console.warn('Topics realtime notice:', err)
    );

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

    // 5. Materials listener (merged so passcode-auth writes or server items are never wiped)
    const materialsUnsub = onSnapshot(
      collection(db, 'materials'),
      (snapshot) => {
        const loaded: StudyMaterial[] = [];
        snapshot.forEach((docSnap) => {
          loaded.push({ id: docSnap.id, ...(docSnap.data() as any) });
        });
        if (loaded.length > 0) {
          setMaterials((prev) => mergeLibraryById(prev, loaded, 'edunova_materials_v1', true));
        }
      },
      (err) => console.warn('Materials realtime notice:', err)
    );

    // 5b. Quizzes listener
    const quizzesUnsub = onSnapshot(
      collection(db, 'quizzes'),
      (snapshot) => {
        const loaded: Quiz[] = [];
        snapshot.forEach((docSnap) => {
          loaded.push({ id: docSnap.id, ...(docSnap.data() as any) });
        });
        if (loaded.length > 0) {
          setQuizzes((prev) => mergeLibraryById(prev, loaded, 'edunova_quizzes_v1', true));
        }
      },
      (err) => console.warn('Quizzes realtime notice:', err)
    );

    // 5c. Authoritative backend Study Library sync (makes uploaded PDFs, folders, and teacher tests visible to everyone)
    const syncLibraryFromServer = async () => {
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
      } catch {}
    };
    syncLibraryFromServer();
    const libSyncTimer = setInterval(syncLibraryFromServer, 15000);

    // 6. Notifications listener
    const notifUnsub = onSnapshot(
      collection(db, 'notifications'),
      (snapshot) => {
        const loaded: NotificationItem[] = [];
        snapshot.forEach((docSnap) => {
          loaded.push({ id: docSnap.id, ...(docSnap.data() as any) });
        });
        loaded.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        setNotifications(applyStoredReadState(loaded));
      },
      (err) => console.warn('Notifications realtime notice:', err)
    );

    // 7. Live Classes listener merged with persisted server store (prevents disappearing scheduled classes on refresh)
    let latestFsLive: LiveClass[] = [];
    let latestSrvLive: LiveClass[] = [];
    const mergeLiveLists = (fsList: LiveClass[], srvList: LiveClass[]): LiveClass[] => {
      const rank = (s?: string) => {
        switch (s) {
          case 'CANCELLED': return 5;
          case 'AVAILABLE': return 4;
          case 'ENDED':
          case 'PROCESSING': return 3;
          case 'LIVE': return 2;
          default: return 1;
        }
      };
      const map = new Map<string, LiveClass>();
      for (const item of srvList) {
        if (item?.id) map.set(item.id, item);
      }
      for (const item of fsList) {
        if (!item?.id) continue;
        const prev = map.get(item.id);
        if (!prev) {
          map.set(item.id, item);
        } else {
          const tA = new Date(prev.updatedAt || prev.actualEndedAt || prev.actualStartedAt || prev.createdAt || 0).getTime();
          const tB = new Date(item.updatedAt || item.actualEndedAt || item.actualStartedAt || item.createdAt || 0).getTime();
          const rA = rank(prev.status);
          const rB = rank(item.status);
          if (rA !== rB && Math.abs(tA - tB) < 10 * 60 * 1000) {
            map.set(item.id, rA > rB ? { ...item, ...prev } : { ...prev, ...item });
          } else {
            map.set(item.id, tB >= tA ? { ...prev, ...item } : { ...item, ...prev });
          }
        }
      }
      const merged = Array.from(map.values());
      merged.sort((a, b) => {
        if (a.status === 'LIVE' && b.status !== 'LIVE') return -1;
        if (b.status === 'LIVE' && a.status !== 'LIVE') return 1;
        return new Date(b.scheduledStartAt || b.createdAt || 0).getTime() - new Date(a.scheduledStartAt || a.createdAt || 0).getTime();
      });
      return merged;
    };

    const syncLiveClassesFromServer = async () => {
      try {
        const res = await fetch('/api/live/classes', {
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        });
        const ct = res.headers.get('content-type') || '';
        if (!res.ok || !ct.includes('application/json')) return;
        const data = await res.json();
        if (cancelledSync) return;
        latestSrvLive = Array.isArray(data?.liveClasses) ? data.liveClasses : [];
        if (latestFsLive.length > 0 || latestSrvLive.length > 0) {
          setLiveClasses(mergeLiveLists(latestFsLive, latestSrvLive));
        }
      } catch {}
    };
    void syncLiveClassesFromServer();
    const liveSyncTimer = setInterval(syncLiveClassesFromServer, 20000);

    const liveUnsub = onSnapshot(
      collection(db, 'liveClasses'),
      (snapshot) => {
        const loaded: LiveClass[] = [];
        snapshot.forEach((docSnap) => {
          loaded.push({ id: docSnap.id, ...(docSnap.data() as any) });
        });
        latestFsLive = loaded;
        if (latestFsLive.length > 0 || latestSrvLive.length > 0) {
          setLiveClasses(mergeLiveLists(latestFsLive, latestSrvLive));
        }
      },
      (err) => {
        console.warn('LiveClasses realtime notice:', err);
        void syncLiveClassesFromServer();
      }
    );

    // 8. Hierarchical Subject & Chapter Folders listeners (merged with server + local cache)
    const subjFoldersUnsub = onSnapshot(
      collection(db, 'subjectFolders'),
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
      (err) => console.warn('SubjectFolders realtime notice:', err)
    );

    const chapFoldersUnsub = onSnapshot(
      collection(db, 'chapterFolders'),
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
      (err) => console.warn('ChapterFolders realtime notice:', err)
    );

    return () => {
      cancelledSync = true;
      clearInterval(syncTimer);
      clearInterval(libSyncTimer);
      clearInterval(liveSyncTimer);
      doubtsUnsub();
      solUnsub();
      fcUnsub();
      topicsUnsub();
      materialsUnsub();
      quizzesUnsub();
      notifUnsub();
      liveUnsub();
      subjFoldersUnsub();
      chapFoldersUnsub();
    };
  }, []);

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
    const draftDoubt: Doubt = {
      id: `doubt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      studentId: effectiveStudentId,
      studentName: userProfile?.displayName || currentUser?.displayName || 'Student',
      subjectId: data.subjectId,
      subjectName: data.subjectName,
      classLevel: data.classLevel || userProfile?.grade || 'Class 11',
      stream: data.stream || (userProfile?.stream as string) || 'PCM',
      batchId: data.batchId || 'All',
      chapterTitle: data.chapterTitle,
      topicTitle: data.topicTitle,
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
    try {
      await setDoc(doc(db, 'doubts', routedDoubt.id), routedDoubt);
      for (const n of routedNotifs) {
        await setDoc(doc(db, 'notifications', n.id), n);
      }
    } catch (err) {
      console.warn('Firestore write notice:', err);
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
      const effectiveStudentId = currentUser?.uid || userProfile?.id || 'student-demo-101';
      const isOwner =
        targetDoubt.studentId === effectiveStudentId ||
        targetDoubt.studentId === userProfile?.id ||
        targetDoubt.studentId === 'student-demo-101' ||
        targetDoubt.studentId === 'student-user';
      if (!isOwner) return;

      writeDoubtStatusCache(doubtId, { studentDeleted: true, studentDeletedAt: nowIso });
      setDoubts((prev) =>
        prev.map((d) => (d.id === doubtId ? { ...d, studentDeleted: true, studentDeletedAt: nowIso } : d))
      );

      await Promise.allSettled([
        fetch(`/api/doubts/${encodeURIComponent(doubtId)}/delete`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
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
    unrecordLibraryDeleted(full.id);
    setMaterials((prev) => {
      const next = [full, ...prev.filter((m) => m.id !== full.id)];
      persistMaterialsLocal(next);
      return next;
    });
    const serverTask = fetch('/api/library/materials', {
      method: 'POST',
      headers: getLibraryAuthHeaders(),
      body: JSON.stringify(full),
    }).catch((err) => console.warn('Server material write notice:', err));
    const firestoreTask = setDoc(doc(db, 'materials', full.id), full).catch((err) =>
      console.warn('Firestore material write notice:', err)
    );
    await Promise.allSettled([serverTask, firestoreTask]);
  };

  // Handler: Update Material (so errors/mistakes can be corrected)
  const handleUpdateMaterial = async (materialId: string, updates: Partial<StudyMaterial>) => {
    const cleanUpdates = Object.fromEntries(
      Object.entries(updates).filter(([, v]) => v !== undefined)
    ) as Partial<StudyMaterial>;
    unrecordLibraryDeleted(materialId);
    setMaterials((prev) => {
      const next = prev.map((m) => (m.id === materialId ? { ...m, ...cleanUpdates } : m));
      persistMaterialsLocal(next);
      return next;
    });
    const serverTask = fetch(`/api/library/materials/${encodeURIComponent(materialId)}`, {
      method: 'PATCH',
      headers: getLibraryAuthHeaders(),
      body: JSON.stringify(cleanUpdates),
    }).catch((err) => console.warn('Server material update notice:', err));
    const firestoreTask = updateDoc(doc(db, 'materials', materialId), cleanUpdates).catch((err) =>
      console.warn('Firestore material update notice:', err)
    );
    await Promise.allSettled([serverTask, firestoreTask]);
  };

  // Handler: Delete Material (so mistakes can be deleted)
  const handleDeleteMaterial = async (materialId: string) => {
    recordLibraryDeleted(materialId);
    setMaterials((prev) => {
      const next = prev.filter((m) => m.id !== materialId);
      persistMaterialsLocal(next);
      return next;
    });
    const serverTask = fetch(`/api/library/materials/${encodeURIComponent(materialId)}`, {
      method: 'DELETE',
      headers: getLibraryAuthHeaders(),
    }).catch((err) => console.warn('Server material delete notice:', err));
    const firestoreTask = deleteDoc(doc(db, 'materials', materialId)).catch((err) =>
      console.warn('Firestore material delete notice:', err)
    );
    await Promise.allSettled([serverTask, firestoreTask]);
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
    recordLibraryDeleted(quizId);
    setQuizzes((prev) => {
      const next = prev.filter((q) => q.id !== quizId);
      persistQuizzesLocal(next);
      return next;
    });
    const serverTask =
      role === 'teacher' || role === 'admin'
        ? fetch(`/api/library/quizzes/${encodeURIComponent(quizId)}`, {
            method: 'DELETE',
            headers: getLibraryAuthHeaders(),
          }).catch((err) => console.warn('Server quiz delete notice:', err))
        : Promise.resolve();
    const firestoreTask = deleteDoc(doc(db, 'quizzes', quizId)).catch((err) =>
      console.warn('Firestore quiz delete notice:', err)
    );
    await Promise.allSettled([serverTask, firestoreTask]);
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
      query(bmCol, limit(200)),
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
        setDoc(doc(db, 'users', currentUser.uid, 'bookmarks', newBm.id), newBm).catch(() => {});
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
    const newCard: Flashcard = {
      id: `fc-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      ...cardData,
      createdAt: new Date().toISOString(),
    };
    setFlashcards((prev) => [newCard, ...prev]);
    try {
      await setDoc(doc(db, 'flashcards', newCard.id), newCard);
    } catch (err) {
      console.warn('Flashcard write notice:', err);
    }
  };

  // Handler: Flashcard status
  const handleUpdateFlashcardStatus = async (
    cardId: string,
    status: 'known' | 'review' | 'bookmarked'
  ) => {
    setFlashcards((prev) => prev.map((c) => (c.id === cardId ? { ...c, status } : c)));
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
      createdAt: new Date().toISOString(),
    };
    unrecordLibraryDeleted(newQuiz.id);
    setQuizzes((prev) => {
      const next = [newQuiz, ...prev.filter((q) => q.id !== newQuiz.id)];
      persistQuizzesLocal(next);
      return next;
    });
    const serverTask =
      role === 'teacher' || role === 'admin'
        ? fetch('/api/library/quizzes', {
            method: 'POST',
            headers: getLibraryAuthHeaders(),
            body: JSON.stringify(newQuiz),
          }).catch((err) => console.warn('Server quiz write notice:', err))
        : Promise.resolve();
    const firestoreTask = setDoc(doc(db, 'quizzes', newQuiz.id), newQuiz).catch((err) =>
      console.warn('Quiz write notice:', err)
    );
    await Promise.allSettled([serverTask, firestoreTask]);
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
    unrecordLibraryDeleted(newFolder.id);
    setSubjectFolders((prev) => {
      const next = [...prev.filter((f) => f.id !== newFolder.id), newFolder];
      saveSubjectFoldersLocal(next);
      return next;
    });
    const serverTask = fetch('/api/library/folders/subject', {
      method: 'POST',
      headers: getLibraryAuthHeaders(),
      body: JSON.stringify(newFolder),
    }).catch((err) => console.warn('Server SubjectFolder write notice:', err));
    const firestoreTask = setDoc(doc(db, 'subjectFolders', newFolder.id), newFolder).catch((err) =>
      console.warn('SubjectFolder write notice:', err)
    );
    await Promise.allSettled([serverTask, firestoreTask]);
    return newFolder;
  };

  const handleUpdateSubjectFolder = async (folderId: string, updates: Partial<SubjectFolder>) => {
    const clean = stripUndefined({ ...updates, updatedAt: new Date().toISOString() });
    unrecordLibraryDeleted(folderId);
    setSubjectFolders((prev) => {
      const next = prev.map((f) => (f.id === folderId ? { ...f, ...clean } : f));
      saveSubjectFoldersLocal(next);
      return next;
    });
    const serverTask = fetch(`/api/library/folders/subject/${encodeURIComponent(folderId)}`, {
      method: 'PATCH',
      headers: getLibraryAuthHeaders(),
      body: JSON.stringify(clean),
    }).catch((err) => console.warn('Server SubjectFolder update notice:', err));
    const firestoreTask = updateDoc(doc(db, 'subjectFolders', folderId), clean).catch((err) =>
      console.warn('SubjectFolder update notice:', err)
    );
    await Promise.allSettled([serverTask, firestoreTask]);
  };

  const handleDeleteSubjectFolder = async (folderId: string) => {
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
    const serverTask = fetch(`/api/library/folders/subject/${encodeURIComponent(folderId)}`, {
      method: 'DELETE',
      headers: getLibraryAuthHeaders(),
    }).catch((err) => console.warn('Server SubjectFolder delete notice:', err));
    const firestoreTask = deleteDoc(doc(db, 'subjectFolders', folderId)).catch((err) =>
      console.warn('SubjectFolder delete notice:', err)
    );
    await Promise.allSettled([serverTask, firestoreTask]);
  };

  const handleAddChapterFolder = async (folderData: Omit<ChapterFolder, 'id' | 'createdAt'>): Promise<ChapterFolder> => {
    const newFolder: ChapterFolder = {
      id: `chap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ...stripUndefined(folderData),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    unrecordLibraryDeleted(newFolder.id);
    setChapterFolders((prev) => {
      const next = [...prev.filter((c) => c.id !== newFolder.id), newFolder];
      saveChapterFoldersLocal(next);
      return next;
    });
    const serverTask = fetch('/api/library/folders/chapter', {
      method: 'POST',
      headers: getLibraryAuthHeaders(),
      body: JSON.stringify(newFolder),
    }).catch((err) => console.warn('Server ChapterFolder write notice:', err));
    const firestoreTask = setDoc(doc(db, 'chapterFolders', newFolder.id), newFolder).catch((err) =>
      console.warn('ChapterFolder write notice:', err)
    );
    await Promise.allSettled([serverTask, firestoreTask]);
    return newFolder;
  };

  const handleUpdateChapterFolder = async (folderId: string, updates: Partial<ChapterFolder>) => {
    const clean = stripUndefined({ ...updates, updatedAt: new Date().toISOString() });
    unrecordLibraryDeleted(folderId);
    setChapterFolders((prev) => {
      const next = prev.map((c) => (c.id === folderId ? { ...c, ...clean } : c));
      saveChapterFoldersLocal(next);
      return next;
    });
    const serverTask = fetch(`/api/library/folders/chapter/${encodeURIComponent(folderId)}`, {
      method: 'PATCH',
      headers: getLibraryAuthHeaders(),
      body: JSON.stringify(clean),
    }).catch((err) => console.warn('Server ChapterFolder update notice:', err));
    const firestoreTask = updateDoc(doc(db, 'chapterFolders', folderId), clean).catch((err) =>
      console.warn('ChapterFolder update notice:', err)
    );
    await Promise.allSettled([serverTask, firestoreTask]);
  };

  const handleDeleteChapterFolder = async (folderId: string) => {
    recordLibraryDeleted(folderId);
    setChapterFolders((prev) => {
      const next = prev.filter((c) => c.id !== folderId);
      saveChapterFoldersLocal(next);
      return next;
    });
    const serverTask = fetch(`/api/library/folders/chapter/${encodeURIComponent(folderId)}`, {
      method: 'DELETE',
      headers: getLibraryAuthHeaders(),
    }).catch((err) => console.warn('Server ChapterFolder delete notice:', err));
    const firestoreTask = deleteDoc(doc(db, 'chapterFolders', folderId)).catch((err) =>
      console.warn('ChapterFolder delete notice:', err)
    );
    await Promise.allSettled([serverTask, firestoreTask]);
  };

  const persistMistakesLocal = (next: MistakeItem[]) => {
    try {
      localStorage.setItem('edunova_mistakes_v1', JSON.stringify(next.slice(0, 300)));
    } catch {}
  };

  const handleRecordMistake = async (mistakeData: Omit<MistakeItem, 'id' | 'createdAt'>) => {
    const normalizedQ = mistakeData.question.trim().toLowerCase();
    const newId = `mst-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const newItem: MistakeItem = {
      id: newId,
      ...mistakeData,
      resolved: false,
      createdAt: new Date().toISOString(),
    };

    setMistakes((prev) => {
      const existsIdx = prev.findIndex(
        (m) =>
          m.question.trim().toLowerCase() === normalizedQ &&
          m.quizId === mistakeData.quizId
      );
      let next: MistakeItem[];
      if (existsIdx >= 0) {
        next = prev.map((m, i) =>
          i === existsIdx ? { ...m, ...mistakeData, resolved: false, id: m.id } : m
        );
      } else {
        next = [newItem, ...prev];
      }
      persistMistakesLocal(next);
      return next;
    });

    try {
      await setDoc(doc(db, 'mistakes', newId), newItem);
    } catch (err) {
      console.warn('Mistake sync notice:', err);
    }
  };

  const handleResolveMistake = async (mistakeId: string) => {
    setMistakes((prev) => {
      const next = prev.map((m) => (m.id === mistakeId ? { ...m, resolved: !m.resolved } : m));
      persistMistakesLocal(next);
      return next;
    });
    try {
      await updateDoc(doc(db, 'mistakes', mistakeId), { resolved: true });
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

  const handleSaveQuizAttempt = async (attemptData: Omit<QuizAttempt, 'id' | 'completedAt'>) => {
    const newAttempt: QuizAttempt = {
      id: `att-${Date.now()}`,
      ...attemptData,
      completedAt: new Date().toISOString(),
    };
    setQuizAttempts((prev) => [newAttempt, ...prev]);
    try {
      await setDoc(doc(db, 'quizAttempts', newAttempt.id), newAttempt);
    } catch (err) {
      console.warn('Quiz attempt write notice:', err);
    }
  };

  // Stats calculation (consistent across Home & Profile)
  const isMyStudentDoubt = (d: Doubt) =>
    !d.studentDeleted &&
    (d.studentId === (userProfile?.id || 'student-demo-101') ||
      d.studentId === 'student-user' ||
      d.studentId === 'student-demo-101');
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

  const scopedDoubtsForRole =
    role === 'teacher' && activeAssignment
      ? doubts.filter(
          (d) =>
            !d.teacherDeleted &&
            !d.adminDeleted &&
            !d.fullyDeletedAt &&
            (d.subjectId || '').toLowerCase() === activeSubjectIdLower &&
            (!d.classLevel || normalizeClassLevel(d.classLevel) === normalizeClassLevel(activeClassLevelLower))
        )
      : role === 'student'
      ? doubts.filter((d) => !d.studentDeleted && !d.adminDeleted && !d.fullyDeletedAt)
      : doubts.filter((d) => !d.adminDeleted && !d.fullyDeletedAt);

  const scopedLiveClassesForRole =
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
      : liveClasses;

  const scopedSubjectFoldersForRole =
    role === 'student'
      ? subjectFolders.filter((f) => matchesStudentClass(f.classLevels, studentGrade, { allowUnscoped: false }))
      : subjectFolders;

  const scopedSubjectFolderIds = new Set(scopedSubjectFoldersForRole.map((f) => f.id));
  const scopedChapterFoldersForRole =
    role === 'student'
      ? chapterFolders.filter((c) => scopedSubjectFolderIds.has(c.subjectFolderId))
      : chapterFolders;

  const scopedMaterialsForRole =
    role === 'teacher' && activeAssignment
      ? materials.filter((m) => {
          if (m.subjectFolderId) return true;
          const mSubj = (m.subject || '').trim().toLowerCase();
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
      : materials;

  const scopedQuizzesForRole =
    role === 'student'
      ? quizzes.filter((q) => {
          if (q.subjectFolderId && scopedSubjectFolderIds.has(q.subjectFolderId)) return true;
          return matchesStudentClass(q.classLevel ? [q.classLevel] : [], studentGrade, { allowUnscoped: false });
        })
      : quizzes;

  const scopedNotificationsForRole =
    role === 'teacher' && activeAssignment
      ? notifications.filter(
          (n) =>
            n.userId === userProfile?.id ||
            (n.subjectId && n.subjectId.toLowerCase() === activeSubjectIdLower)
        )
      : notifications;

  const unreadNotificationsCount = scopedNotificationsForRole.filter((n) => !n.read).length;
  const pendingDoubtsCount = scopedDoubtsForRole.filter((d) => d.status === 'pending').length;

  // Open Modals
  const handleOpenAskDoubt = (mode: 'type' | 'upload' = 'type') => {
    setAskDoubtMode(mode);
    setIsAskDoubtOpen(true);
  };

  const handleOpenDoubtDetail = (doubt: Doubt) => {
    setSelectedDoubtDetail(doubt);
    setIsDetailModalOpen(true);
  };

  const handleSolveDoubt = (doubt: Doubt) => {
    setSelectedDoubtForSolution(doubt);
    setIsSolutionModalOpen(true);
  };

  const activeSolution = selectedDoubtDetail
    ? solutions.find((s) => s.doubtId === selectedDoubtDetail.id) || null
    : null;

  // 1. Initial Authentication & Session Loading State
  if (loading) {
    return (
      <div className="min-h-screen edunova-canvas text-slate-900 dark:text-slate-100 flex flex-col items-center justify-center p-6 space-y-6 transition-colors">
        <div className="relative">
          <div
            aria-hidden="true"
            className="absolute -inset-4 rounded-3xl bg-gradient-to-tr from-sky-400/35 via-blue-500/30 to-violet-500/35 blur-2xl animate-pulse"
          />
          <div className="relative w-16 h-16 rounded-2xl hero-edunova text-white flex items-center justify-center shadow-lg">
            <GraduationCap className="w-8 h-8" />
          </div>
        </div>
        <div className="text-center space-y-1.5">
          <h2 className="text-2xl font-extrabold tracking-tight bg-gradient-to-r from-sky-600 via-blue-600 to-violet-600 dark:from-sky-300 dark:via-blue-300 dark:to-violet-300 bg-clip-text text-transparent">
            EduNova
          </h2>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Learn · Solve · Grow
          </p>
        </div>
        <div className="w-44 h-1.5 rounded-full bg-slate-200/80 dark:bg-slate-800/80 overflow-hidden">
          <div className="h-full w-2/3 rounded-full progress-shimmer" />
        </div>
      </div>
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
    return <TeacherAccessGatePage />;
  }

  // 4b. Multi-Class Teacher Entry Picker (Class 9 / Class 10 / Class 11 / Class 12)
  if (role === 'teacher' && teacherAssignments.length > 1 && !hasSelectedClass) {
    return (
      <TeacherClassPickerPage
        doubts={doubts}
        liveClasses={liveClasses}
        onPicked={() => setCurrentTab('home')}
      />
    );
  }

  const hideAppChrome =
    (isLiveClassroomOpen && currentTab === 'live') ||
    currentTab === 'ai' ||
    currentTab === 'community' ||
    (isLibraryFullScreen && currentTab === 'learn');

  return (
    <div className="min-h-dvh edunova-canvas text-slate-900 dark:text-slate-100 flex flex-col font-sans transition-colors duration-200">
      <GoToAppBanner />
      {/* 1. Header Navbar (hidden in fullscreen live classroom) */}
      {!hideAppChrome && (
        <Navbar
          onOpenNotifications={() => setIsNotificationsOpen(true)}
          unreadNotificationsCount={unreadNotificationsCount}
        />
      )}

      {/* 2. Main Page Content Viewport */}
      <main
        className={
          hideAppChrome
            ? 'flex-1 w-full p-0'
            : 'flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-7'
        }
      >
        <div key={currentTab} className={hideAppChrome ? '' : 'animate-page-enter'}>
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
                if (q) setAiInitialQuery(q);
                setAiInitialTab(tab || 'doubt');
                setCurrentTab('ai');
              }}
              onNavigateTab={(tab) => setCurrentTab(tab)}
              onOpenDoubt={handleOpenDoubtDetail}
              onOpenNotifications={() => setIsNotificationsOpen(true)}
              onOpenLiveClass={() => setCurrentTab('live')}
              doubts={doubts}
              liveClasses={scopedLiveClassesForRole}
              stats={stats}
            />
          ))}

        {currentTab === 'live' && (
          <LiveClassesView
            onLiveSessionChange={setIsLiveClassroomOpen}
            onLiveClassesSync={setLiveClasses}
            subjectFolders={subjectFolders}
            chapterFolders={chapterFolders}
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
            onSaveQuiz={handleSaveQuiz}
            onSaveAttempt={handleSaveQuizAttempt}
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
            quizzes={quizzes}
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
            onBack={() => setCurrentTab('home')}
          />
        )}

        {currentTab === 'profile' && (
          <ProfileView
            stats={stats}
            bookmarks={bookmarks}
            onOpenBookmark={(bm) => {
              if (bm.itemType === 'doubt') {
                const found = doubts.find((d) => d.id === bm.itemId);
                if (found) handleOpenDoubtDetail(found);
              } else if (bm.itemType === 'material') {
                setFocusedMaterialId(bm.itemId);
                setCurrentTab('learn');
              } else if (bm.itemType === 'flashcard') {
                setAiInitialTab('flashcards');
                setCurrentTab('ai');
              } else if (bm.itemType === 'quiz') {
                setAiInitialTab('quiz');
                setCurrentTab('ai');
              }
            }}
            onRemoveBookmark={handleRemoveBookmark}
          />
        )}
        </div>
      </main>

      {/* 3. Mobile-First Bottom Navigation (hidden in fullscreen workspaces) */}
      {!hideAppChrome && (
        <BottomNav
          currentTab={currentTab}
          onSelectTab={(tab) => {
            if (tab !== 'live') setIsLiveClassroomOpen(false);
            if (tab !== 'learn') setIsLibraryFullScreen(false);
            setCurrentTab(tab);
          }}
          pendingDoubtsCount={pendingDoubtsCount}
          liveClassesCount={scopedLiveClassesForRole.filter((c) => c.status === 'LIVE' || (c.status as string) === 'live' || Boolean((c as any).isLive)).length}
        />
      )}

      {/* 4. Global Modals */}
      <AskDoubtModal
        isOpen={isAskDoubtOpen}
        onClose={() => setIsAskDoubtOpen(false)}
        onSubmitDoubt={handleSubmitDoubt}
        subjectFolders={scopedSubjectFoldersForRole}
        chapterFolders={scopedChapterFoldersForRole}
        initialMode={askDoubtMode}
      />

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

      <DoubtDetailModal
        isOpen={isDetailModalOpen}
        doubt={selectedDoubtDetail}
        solution={activeSolution}
        onClose={() => {
          setIsDetailModalOpen(false);
          setSelectedDoubtDetail(null);
        }}
        onDeleteDoubt={handleDeleteDoubt}
        onMarkHelpful={handleMarkHelpful}
        onToggleBookmark={handleToggleBookmark}
        isBookmarked={bookmarks.some((b) => b.itemId === selectedDoubtDetail?.id)}
      />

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
            const matchedDoubt = doubts.find((d) => d.id === notif.relatedId);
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
    </div>
  );
}

export default function App() {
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
