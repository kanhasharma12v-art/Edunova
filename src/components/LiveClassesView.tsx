import React, { useState, useEffect } from 'react';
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
} from 'lucide-react';
import {
  collection,
  onSnapshot,
  setDoc,
  addDoc,
  doc,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { LiveClass, LiveClassStatus, SubjectFolder, ChapterFolder } from '../types';
import { useAuth } from '../context/AuthContext';
import { useDebounce } from '../hooks/useDebounce';
import { matchesStudentClass, normalizeClassLevel } from '../lib/constants';
import { PaginationControls } from './ui/ProductionUI';
import { CreateLiveClassModal, type PreClassAttachmentDraft } from './CreateLiveClassModal';
import { LiveWaitingRoomModal } from './LiveWaitingRoomModal';
import { LiveClassroomModal } from './LiveClassroomModal';
import { PostClassHubModal } from './PostClassHubModal';
import {
  enterLiveFullscreenAndLandscape,
  exitLiveFullscreenAndLandscape,
} from '../lib/liveFullscreen';

interface LiveClassesViewProps {
  onLiveSessionChange?: (isActive: boolean) => void;
  onLiveClassesSync?: (classes: LiveClass[]) => void;
  subjectFolders?: SubjectFolder[];
  chapterFolders?: ChapterFolder[];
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
  subjectFolders = [],
  chapterFolders = [],
}) => {
  const { userProfile, currentUser, role, activeAssignment, sessionToken } = useAuth();
  const isTeacher = role === 'teacher' || role === 'admin';
  const lockedAssignment = role === 'teacher' ? activeAssignment : null;
  const canSchedule = role === 'admin' || (role === 'teacher' && Boolean(activeAssignment?.permissions.canScheduleClasses));

  // Live classes list merged from local cache, server store, and Firestore
  const [liveClasses, setLiveClasses] = useState<LiveClass[]>(() => readCachedLiveClasses());
  const [filterTab, setFilterTab] = useState<'all' | 'live' | 'upcoming' | 'recordings' | 'analytics'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearch = useDebounce(searchQuery, 200);
  const [currentPage, setCurrentPage] = useState(1);
  const PAGE_SIZE = 9;

  // Modals state
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [selectedClassForWaiting, setSelectedClassForWaiting] = useState<LiveClass | null>(null);
  const [selectedClassForRoom, setSelectedClassForRoom] = useState<LiveClass | null>(null);
  const [selectedClassForHub, setSelectedClassForHub] = useState<LiveClass | null>(null);
  const [initialAudioState, setInitialAudioState] = useState(true);
  const [initialVideoState, setInitialVideoState] = useState(true);

  const [successToast, setSuccessToast] = useState<string | null>(null);

  // Inform App shell to hide Navbar + BottomNav while inside live classroom
  useEffect(() => {
    onLiveSessionChange?.(Boolean(selectedClassForRoom));
  }, [selectedClassForRoom, onLiveSessionChange]);

  // Safety cleanup when leaving the Live tab
  useEffect(() => {
    return () => {
      onLiveSessionChange?.(false);
    };
  }, [onLiveSessionChange]);

  // Status priority so stale snapshots never downgrade LIVE/ENDED/AVAILABLE back to SCHEDULED
  const mergeClassLists = (firestoreList: LiveClass[], serverList: LiveClass[]): LiveClass[] => {
    const rankStatus = (s?: LiveClassStatus) => {
      switch (s) {
        case 'AVAILABLE':
          return 4;
        case 'ENDED':
          return 3;
        case 'PROCESSING':
          return 3;
        case 'LIVE':
          return 2;
        case 'CANCELLED':
          return 5;
        default:
          return 1;
      }
    };
    const pickNewer = (a: LiveClass, b: LiveClass): LiveClass => {
      const tA = new Date(a.updatedAt || a.actualEndedAt || a.actualStartedAt || a.createdAt || 0).getTime();
      const tB = new Date(b.updatedAt || b.actualEndedAt || b.actualStartedAt || b.createdAt || 0).getTime();
      const rA = rankStatus(a.status);
      const rB = rankStatus(b.status);
      if (rA !== rB && Math.abs(tA - tB) < 10 * 60 * 1000) {
        return rA > rB ? { ...b, ...a } : { ...a, ...b };
      }
      return tB >= tA ? { ...a, ...b } : { ...b, ...a };
    };
    const combinedMap = new Map<string, LiveClass>();
    for (const c of serverList) {
      if (c?.id) combinedMap.set(c.id, c);
    }
    for (const c of firestoreList) {
      if (!c?.id) continue;
      const existing = combinedMap.get(c.id);
      combinedMap.set(c.id, existing ? pickNewer(existing, c) : c);
    }
    const merged = Array.from(combinedMap.values());
    merged.sort((a, b) => {
      if (a.status === 'LIVE' && b.status !== 'LIVE') return -1;
      if (b.status === 'LIVE' && a.status !== 'LIVE') return 1;
      return new Date(b.scheduledStartAt || b.createdAt).getTime() - new Date(a.scheduledStartAt || a.createdAt).getTime();
    });
    return merged;
  };

  // Real-time Firestore subscription to liveClasses + Server sync (no stale HTTP cache)
  useEffect(() => {
    let isSubscribed = true;
    let latestFirestore: LiveClass[] = [];
    let latestServer: LiveClass[] = [];

    const commitMerged = (fsList: LiveClass[], srvList: LiveClass[]) => {
      if (!isSubscribed) return;
      const merged = mergeClassLists(fsList, srvList);
      writeCachedLiveClasses(merged);
      setLiveClasses(merged);
      onLiveClassesSync?.(merged);
    };

    const safeFetchServerClasses = async () => {
      try {
        const res = await fetch('/api/live/classes', {
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        });
        const ct = res.headers.get('content-type') || '';
        if (!res.ok || !ct.includes('application/json')) return;
        const data = await res.json();
        if (!isSubscribed) return;
        latestServer = Array.isArray(data?.liveClasses) ? data.liveClasses : [];
        if (latestFirestore.length > 0 || latestServer.length > 0) {
          commitMerged(latestFirestore, latestServer);
        }
      } catch {
        // Safe when running on static preview hosts without /api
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
        if (latestFirestore.length > 0 || latestServer.length > 0) {
          commitMerged(latestFirestore, latestServer);
        }
      },
      (err) => {
        console.warn('liveClasses listener notice, falling back to server list:', err);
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
  }, [onLiveClassesSync]);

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
    ? liveClasses.filter((c) =>
        matchesStudentClass(c.classLevel ? [c.classLevel] : [], userProfile?.grade, {
          allowUnscoped: false,
          requireTargetClass: true,
        })
      )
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
    if (filterTab === 'recordings') return c.status === 'AVAILABLE' || !!c.recordingUrl;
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
    const rawPayload: any = {
      ...classCore,
      teacherId: lockedAssignment?.teacherId || currentUser?.uid || userProfile?.id || classCore.teacherId,
      teacherName: lockedAssignment?.teacherName || userProfile?.displayName || classCore.teacherName,
      ...(lockedAssignment
        ? {
            subjectId: lockedAssignment.subjectId,
            subjectName: lockedAssignment.subjectName,
            classLevel: lockedAssignment.classLevel,
            stream: lockedAssignment.stream,
            batchId: lockedAssignment.batchId,
            assignmentId: lockedAssignment.id,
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

    setLiveClasses((prev) => {
      const next = [authoritativeClass!, ...prev.filter((c) => c.id !== authoritativeClass!.id)];
      writeCachedLiveClasses(next);
      onLiveClassesSync?.(next);
      return next;
    });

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
            }).catch((err) => console.warn('Could not save pre-class note:', err))
          )
        );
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

  // Launch Waiting Room
  const handleOpenWaitingRoom = (cls: LiveClass) => {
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
    setLiveClasses((prev) => {
      const next = prev.map((c) => (c.id === cls.id ? updatedCls : c));
      writeCachedLiveClasses(next);
      onLiveClassesSync?.(next);
      return next;
    });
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
        classLevel: cls.classLevel,
        batchId: cls.batchId,
        expectedDurationMinutes: cls.expectedDurationMinutes,
        scheduledDate: cls.scheduledDate,
        scheduledStartAt: cls.scheduledStartAt,
      }),
    }).catch(() => {});
  };

  // Counts (scoped strictly to visibleClasses for teachers)
  const liveCount = visibleClasses.filter((c) => c.status === 'LIVE').length;
  const upcomingCount = visibleClasses.filter((c) => c.status === 'SCHEDULED').length;
  const recordedCount = visibleClasses.filter((c) => c.status === 'AVAILABLE' || !!c.recordingUrl).length;

  return (
    <div className="max-w-6xl mx-auto px-0 sm:px-1 py-2 pb-28 space-y-5 animate-slide-up">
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

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {canSchedule && (
              <button
                type="button"
                onClick={() => setIsCreateOpen(true)}
                className="h-11 px-5 rounded-xl bg-white text-blue-700 hover:bg-sky-50 font-bold text-xs sm:text-sm flex items-center gap-2 shadow-lg transition cursor-pointer shrink-0 active:scale-95"
                title="Schedule a new live lecture"
              >
                <Plus className="w-4 h-4 stroke-[2.5]" />
                <span>Schedule Class</span>
              </button>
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
                className="p-5 rounded-3xl bg-gradient-to-r from-rose-500/10 via-indigo-500/10 to-blue-500/10 border-2 border-rose-500/40 shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-full bg-rose-600 text-white font-black text-[10px] uppercase animate-pulse">
                      Live Broadcast
                    </span>
                    <span className="text-xs font-bold text-slate-500">{cls.subjectName}</span>
                    <span className="text-xs text-slate-400">•</span>
                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      {cls.classLevel}
                    </span>
                  </div>
                  <h3 className="text-base sm:text-lg font-black text-[#0a192f] dark:text-white">
                    {cls.title}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Conducted by <strong className="text-slate-700 dark:text-slate-200">{cls.teacherName}</strong> • {cls.expectedDurationMinutes} Minutes
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => handleOpenWaitingRoom(cls)}
                    className="px-6 py-3 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs sm:text-sm flex items-center gap-2 shadow-lg shadow-rose-600/30 transition cursor-pointer"
                  >
                    <Radio className="w-4 h-4 animate-pulse" />
                    <span>{isTeacher ? 'Enter Classroom' : 'Join Live Class'}</span>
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

        {filteredClasses.length === 0 ? (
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
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {paginatedClasses.map((cls) => {
              const isLive = cls.status === 'LIVE';
              const isEnded = cls.status === 'ENDED';
              const isAvailable = cls.status === 'AVAILABLE' || !!cls.recordingUrl;
              const isScheduled = cls.status === 'SCHEDULED';

              return (
                <div
                  key={cls.id}
                  className="glass-panel card-3d-hover rounded-3xl p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    {/* Status & Subject Row */}
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-blue-600 dark:text-sky-400 uppercase tracking-wider truncate">
                        {cls.subjectName}
                      </span>
                      <span
                        className={`text-xs font-bold px-2.5 py-0.5 rounded-full uppercase shrink-0 ${
                          isLive
                            ? 'bg-rose-500 text-white'
                            : isScheduled
                            ? 'bg-blue-50 dark:bg-blue-950/70 text-blue-700 dark:text-sky-300 border border-blue-200/80 dark:border-blue-800'
                            : isAvailable
                            ? 'bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {isLive ? 'LIVE' : cls.status}
                      </span>
                    </div>

                    {/* Title */}
                    <h4 className="font-bold text-slate-900 dark:text-white text-base line-clamp-2 leading-snug">
                      {cls.title}
                    </h4>

                    {/* Metadata details */}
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
                        {cls.classLevel} {cls.stream ? `· ${cls.stream}` : ''}
                      </div>
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div className="pt-3 border-t border-slate-200/60 dark:border-slate-800 flex items-center gap-2">
                    {isLive && (
                      <button
                        type="button"
                        onClick={() => handleOpenWaitingRoom(cls)}
                        className="flex-1 min-h-[42px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 shadow-md shadow-rose-600/25 cursor-pointer"
                      >
                        <Radio className="w-4 h-4" />
                        <span>{isTeacher ? 'Enter Classroom' : 'Join Live'}</span>
                      </button>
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

                    {(isEnded || isAvailable) && (
                      <button
                        type="button"
                        onClick={() => setSelectedClassForHub(cls)}
                        className="flex-1 min-h-[42px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-blue-950 text-slate-800 dark:text-slate-200 hover:text-blue-600 font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition cursor-pointer"
                      >
                        <FileText className="w-4 h-4" />
                        <span>{isAvailable ? 'Watch Replay' : 'Session Hub'}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <PaginationControls
          page={safePage}
          totalItems={filteredClasses.length}
          pageSize={PAGE_SIZE}
          onPageChange={setCurrentPage}
          itemLabel="classes"
        />
      </div>

      {/* MODALS */}
      {/* 1. Schedule New Live Class (Teacher/Admin ONLY) */}
      {canSchedule && (
        <CreateLiveClassModal
          isOpen={isCreateOpen}
          onClose={() => setIsCreateOpen(false)}
          onSubmit={handleScheduleClass}
          lockedAssignment={lockedAssignment}
          subjectFolders={subjectFolders}
          chapterFolders={chapterFolders}
        />
      )}

      {/* 2. Device Testing Waiting Room */}
      {selectedClassForWaiting && (
        <LiveWaitingRoomModal
          isOpen={true}
          liveClass={selectedClassForWaiting}
          onClose={() => setSelectedClassForWaiting(null)}
          onEnterClassroom={handleEnterClassroomFromWaiting}
        />
      )}

      {/* 3. Live Video Classroom Modal */}
      {selectedClassForRoom && (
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
            setSelectedClassForHub(selectedClassForRoom);
            setSelectedClassForRoom(null);
          }}
        />
      )}

      {/* 4. Post-Class Replay & Materials Hub Modal */}
      {selectedClassForHub && (
        <PostClassHubModal
          isOpen={true}
          liveClass={selectedClassForHub}
          onClose={() => setSelectedClassForHub(null)}
        />
      )}
    </div>
  );
};
