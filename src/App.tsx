import React, { useState, useEffect } from 'react';
import {
  collection,
  onSnapshot,
  setDoc,
  updateDoc,
  deleteDoc,
  doc,
  getDocs,
} from 'firebase/firestore';
import { db } from './lib/firebase';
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
import { AITutorView } from './components/AITutorView';
import { MaterialsView } from './components/MaterialsView';
import { ProfileView } from './components/ProfileView';
import { AskDoubtModal } from './components/AskDoubtModal';
import { TeacherSolutionModal } from './components/TeacherSolutionModal';
import { DoubtDetailModal } from './components/DoubtDetailModal';
import { GlobalSearchModal } from './components/GlobalSearchModal';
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
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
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
  const [materials, setMaterials] = useState<StudyMaterial[]>([]);
  const [topics, setTopics] = useState<TopicItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>([]);
  const [liveClasses, setLiveClasses] = useState<LiveClass[]>([]);

  // Modals
  const [isAskDoubtOpen, setIsAskDoubtOpen] = useState(false);
  const [askDoubtMode, setAskDoubtMode] = useState<'type' | 'upload'>('type');
  const [selectedDoubtForSolution, setSelectedDoubtForSolution] = useState<Doubt | null>(null);
  const [isSolutionModalOpen, setIsSolutionModalOpen] = useState(false);
  const [selectedDoubtDetail, setSelectedDoubtDetail] = useState<Doubt | null>(null);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isLiveClassroomOpen, setIsLiveClassroomOpen] = useState(false);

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
      if (nextRank > prevRank) {
        byId.set(item.id, { ...prev, ...item });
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
          studentDeleted: Boolean(prev.studentDeleted || item.studentDeleted),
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
          studentDeleted: Boolean(prev.studentDeleted || item.studentDeleted),
        });
      }
    };
    for (const d of base) applyItem(d);
    for (const d of incoming) applyItem(d);
    for (const [id, d] of byId.entries()) {
      const cached = cache[id];
      if (cached && statusRank(cached.status) >= statusRank(d.status)) {
        byId.set(id, { ...d, ...cached });
      }
    }
    return Array.from(byId.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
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

    // 5. Materials listener
    const materialsUnsub = onSnapshot(
      collection(db, 'materials'),
      (snapshot) => {
        const loaded: StudyMaterial[] = [];
        snapshot.forEach((docSnap) => {
          loaded.push({ id: docSnap.id, ...(docSnap.data() as any) });
        });
        setMaterials(loaded);
      },
      (err) => console.warn('Materials realtime notice:', err)
    );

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

    // 7. Live Classes listener
    const liveUnsub = onSnapshot(
      collection(db, 'liveClasses'),
      (snapshot) => {
        const loaded: LiveClass[] = [];
        snapshot.forEach((docSnap) => {
          loaded.push({ id: docSnap.id, ...(docSnap.data() as any) });
        });
        setLiveClasses(loaded);
      },
      (err) => console.warn('LiveClasses realtime notice:', err)
    );

    return () => {
      cancelledSync = true;
      clearInterval(syncTimer);
      doubtsUnsub();
      solUnsub();
      fcUnsub();
      topicsUnsub();
      materialsUnsub();
      notifUnsub();
      liveUnsub();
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
          setDoubts((prev) => {
            const byId = new Map<string, Doubt>();
            for (const d of prev) byId.set(d.id, d);
            for (const d of data.doubts) byId.set(d.id, d);
            return Array.from(byId.values()).sort(
              (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
            );
          });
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

  // Handler: Mark helpful
  const handleMarkHelpful = async (doubtId: string, helpful: boolean) => {
    setDoubts((prev) => prev.map((d) => (d.id === doubtId ? { ...d, helpful } : d)));
    try {
      await updateDoc(doc(db, 'doubts', doubtId), { helpful });
    } catch {
      // ignore
    }
  };

  // Handler: Delete / Remove Doubt
  // Students can ONLY remove their own doubts (soft-deleted from personal view, preserved for Teacher & Admin)
  // Teachers and Admins can hard delete from the portal
  const handleDeleteDoubt = async (doubtId: string) => {
    const targetDoubt = doubts.find((d) => d.id === doubtId);
    if (!targetDoubt) return;

    if (role === 'student') {
      const isOwner =
        targetDoubt.studentId === (userProfile?.id || 'student-demo-101') ||
        targetDoubt.studentId === 'student-demo-101';
      if (!isOwner) {
        return;
      }
      // Soft delete: marks studentDeleted so question disappears from student view but remains in teacher/admin tabs
      setDoubts((prev) =>
        prev.map((d) => (d.id === doubtId ? { ...d, studentDeleted: true } : d))
      );
      try {
        await updateDoc(doc(db, 'doubts', doubtId), { studentDeleted: true });
      } catch (err) {
        console.warn('Firestore doubt soft-delete notice:', err);
      }
    } else {
      setDoubts((prev) => prev.filter((d) => d.id !== doubtId));
      setSolutions((prev) => prev.filter((s) => s.doubtId !== doubtId));
      try {
        await deleteDoc(doc(db, 'doubts', doubtId));
      } catch (err) {
        console.warn('Firestore doubt delete notice:', err);
      }
    }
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

  // Handler: Add Material
  const handleAddMaterial = async (newMat: Omit<StudyMaterial, 'id' | 'createdAt'>) => {
    const full: StudyMaterial = {
      id: `mat-${Date.now()}`,
      ...newMat,
      createdAt: new Date().toISOString(),
    };
    setMaterials((prev) => [full, ...prev]);
    try {
      await setDoc(doc(db, 'materials', full.id), full);
    } catch (err) {
      console.warn('Firestore material write notice:', err);
    }
  };

  // Handler: Update Material (so errors/mistakes can be corrected)
  const handleUpdateMaterial = async (materialId: string, updates: Partial<StudyMaterial>) => {
    setMaterials((prev) => prev.map((m) => (m.id === materialId ? { ...m, ...updates } : m)));
    try {
      await updateDoc(doc(db, 'materials', materialId), updates);
    } catch (err) {
      console.warn('Firestore material update notice:', err);
    }
  };

  // Handler: Delete Material (so mistakes can be deleted)
  const handleDeleteMaterial = async (materialId: string) => {
    setMaterials((prev) => prev.filter((m) => m.id !== materialId));
    try {
      await deleteDoc(doc(db, 'materials', materialId));
    } catch (err) {
      console.warn('Firestore material delete notice:', err);
    }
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
    setQuizzes((prev) => prev.filter((q) => q.id !== quizId));
    try {
      await deleteDoc(doc(db, 'quizzes', quizId));
    } catch (err) {
      console.warn('Firestore quiz delete notice:', err);
    }
  };

  // Handler: Bookmarks
  const handleToggleBookmark = (item: Doubt | StudyMaterial) => {
    const isMaterial = 'content' in item;
    const itemId = item.id;
    const exists = bookmarks.some((b) => b.itemId === itemId);

    if (exists) {
      setBookmarks((prev) => prev.filter((b) => b.itemId !== itemId));
    } else {
      const newBm: BookmarkItem = {
        id: `bm-${Date.now()}`,
        userId: userProfile?.id || 'student-demo-101',
        itemType: isMaterial ? 'material' : 'doubt',
        itemId,
        title: isMaterial ? (item as StudyMaterial).title : (item as Doubt).questionText.slice(0, 50),
        snippet: isMaterial
          ? (item as StudyMaterial).summary || (item as StudyMaterial).content.slice(0, 100)
          : (item as Doubt).chapterTitle,
        createdAt: new Date().toISOString(),
      };
      setBookmarks((prev) => [newBm, ...prev]);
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
    const newQuiz: Quiz = {
      id: `quiz-${Date.now()}`,
      ...quizData,
      createdAt: new Date().toISOString(),
    };
    setQuizzes((prev) => [newQuiz, ...prev]);
    try {
      await setDoc(doc(db, 'quizzes', newQuiz.id), newQuiz);
    } catch (err) {
      console.warn('Quiz write notice:', err);
    }
    return newQuiz;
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

  // Role-based strict scoping for Teachers (zero access to other subjects)
  const activeSubjectIdLower = (activeAssignment?.subjectId || '').toLowerCase();
  const activeSubjectNameLower = (activeAssignment?.subjectName || '').toLowerCase();
  const activeClassLevelLower = (activeAssignment?.classLevel || '').toLowerCase();

  const scopedDoubtsForRole =
    role === 'teacher' && activeAssignment
      ? doubts.filter(
          (d) =>
            (d.subjectId || '').toLowerCase() === activeSubjectIdLower &&
            (!d.classLevel || d.classLevel.toLowerCase() === activeClassLevelLower)
        )
      : doubts;

  const scopedLiveClassesForRole =
    role === 'teacher' && activeAssignment
      ? liveClasses.filter(
          (c) =>
            (c.subjectId || '').toLowerCase() === activeSubjectIdLower &&
            (c.classLevel || '').toLowerCase() === activeClassLevelLower
        )
      : liveClasses;

  const scopedMaterialsForRole =
    role === 'teacher' && activeAssignment
      ? materials.filter((m) => (m.subject || '').toLowerCase() === activeSubjectNameLower)
      : materials;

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

  const hideAppChrome = isLiveClassroomOpen && currentTab === 'live';

  return (
    <div className="min-h-screen edunova-canvas text-slate-900 dark:text-slate-100 flex flex-col font-sans transition-colors duration-200">
      {/* 1. Header Navbar (hidden in fullscreen live classroom) */}
      {!hideAppChrome && (
        <Navbar
          onOpenSearch={() => setIsSearchOpen(true)}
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
              onSelectSubject={(subjId) => {
                setActiveSubjectId(subjId);
                setCurrentTab('learn');
              }}
              onNavigateTab={(tab) => setCurrentTab(tab)}
              onOpenDoubt={handleOpenDoubtDetail}
              onOpenNotifications={() => setIsNotificationsOpen(true)}
              onOpenLiveClass={() => setCurrentTab('live')}
              doubts={doubts}
              liveClasses={liveClasses}
              stats={stats}
            />
          ))}

        {currentTab === 'live' && (
          <LiveClassesView onLiveSessionChange={setIsLiveClassroomOpen} />
        )}

        {currentTab === 'learn' && (
          <MaterialsView
            materials={scopedMaterialsForRole}
            selectedSubjectId={activeSubjectId}
            onSelectSubjectId={setActiveSubjectId}
            onToggleBookmark={handleToggleBookmark}
            isBookmarked={(id) => bookmarks.some((b) => b.itemId === id)}
            onAddMaterial={handleAddMaterial}
            onUpdateMaterial={handleUpdateMaterial}
            onDeleteMaterial={handleDeleteMaterial}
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
                setCurrentTab('learn');
              }
            }}
            onRemoveBookmark={(bmId) => setBookmarks((prev) => prev.filter((b) => b.id !== bmId))}
          />
        )}
      </main>

      {/* 3. Mobile-First Bottom Navigation (hidden in fullscreen live classroom) */}
      {!hideAppChrome && (
        <BottomNav
          currentTab={currentTab}
          onSelectTab={(tab) => {
            if (tab !== 'live') setIsLiveClassroomOpen(false);
            setCurrentTab(tab);
          }}
          pendingDoubtsCount={pendingDoubtsCount}
          liveClassesCount={liveClasses.filter((c) => c.status === 'LIVE' || (c.status as string) === 'live' || Boolean((c as any).isLive)).length}
        />
      )}

      {/* 4. Global Modals */}
      <AskDoubtModal
        isOpen={isAskDoubtOpen}
        onClose={() => setIsAskDoubtOpen(false)}
        onSubmitDoubt={handleSubmitDoubt}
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

      <GlobalSearchModal
        isOpen={isSearchOpen}
        onClose={() => setIsSearchOpen(false)}
        doubts={scopedDoubtsForRole}
        materials={scopedMaterialsForRole}
        flashcards={flashcards}
        onSelectDoubt={handleOpenDoubtDetail}
        onSelectMaterial={() => setCurrentTab('learn')}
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
