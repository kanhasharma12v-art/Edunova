import { SubjectInfo, TopicItem, StudyMaterial } from '../types';

export const SUBJECTS: SubjectInfo[] = [
  {
    id: 'physics',
    name: 'Physics',
    icon: 'Atom',
    color: 'from-blue-600 to-indigo-600',
    chapters: [],
  },
  {
    id: 'chemistry',
    name: 'Chemistry',
    icon: 'FlaskConical',
    color: 'from-emerald-600 to-teal-600',
    chapters: [],
  },
  {
    id: 'biology',
    name: 'Biology',
    icon: 'Dna',
    color: 'from-rose-600 to-pink-600',
    chapters: [],
  },
  {
    id: 'mathematics',
    name: 'Mathematics',
    icon: 'Calculator',
    color: 'from-amber-600 to-orange-600',
    chapters: [],
  },
  {
    id: 'computer-science',
    name: 'Computer Science',
    icon: 'Cpu',
    color: 'from-purple-600 to-violet-600',
    chapters: [],
  },
];

// Clean empty collections for production (user-provided and authorized-only data)
export const INITIAL_MATERIALS: StudyMaterial[] = [];

export const INITIAL_TOPICS: TopicItem[] = [];

/**
 * Normalizes varied class labels (e.g. "11", "Class 11", "class 11th", "GRADE 11")
 * into a canonical lowercase token ("class 11").
 */
export function normalizeClassLevel(value?: string | null): string {
  const raw = String(value || '').trim().toLowerCase();
  if (!raw) return '';
  if (raw === 'all' || raw === 'all classes' || raw === 'all class') return 'all';
  const numMatch = raw.match(/(?:class|grade|std)?\s*(\d{1,2})(?:st|nd|rd|th)?/i);
  if (numMatch && numMatch[1]) {
    return `class ${numMatch[1]}`;
  }
  return raw.replace(/\s+/g, ' ');
}

/**
 * Returns true if an item's assigned classLevels strictly include the student's class.
 * Empty/missing classLevels do NOT leak across classes when strict is true.
 */
export function matchesStudentClass(
  classLevels: string[] | undefined | null,
  studentClass: string | undefined | null,
  options?: { allowUnscoped?: boolean; requireTargetClass?: boolean }
): boolean {
  const target = normalizeClassLevel(studentClass);
  if (!target) return !options?.requireTargetClass;
  if (target === 'all') return true;
  if (!Array.isArray(classLevels) || classLevels.length === 0) {
    return Boolean(options?.allowUnscoped);
  }
  return classLevels.some((c) => {
    const norm = normalizeClassLevel(c);
    return norm === 'all' || norm === target;
  });
}

export const LIVE_CLASS_STATUS_RANK: Record<string, number> = {
  SCHEDULED: 1,
  LIVE: 2,
  PROCESSING: 3,
  ENDED: 4,
  AVAILABLE: 5,
  CANCELLED: 6,
};

/**
 * Merges live class lists from Firestore and the persisted server store.
 * Terminal statuses (PROCESSING/ENDED/AVAILABLE/CANCELLED) strictly win over
 * non-terminal statuses (SCHEDULED/LIVE) regardless of clock skew or age so an
 * ended class can never silently resurrect on refresh.
 */
export function mergeLiveClassLists<
  T extends {
    id: string;
    title?: string;
    classLevel?: string;
    subjectName?: string;
    subjectId?: string;
    teacherName?: string;
    teacherId?: string;
    chapterTitle?: string;
    status?: string;
    updatedAt?: string;
    actualEndedAt?: string;
    actualStartedAt?: string;
    scheduledDate?: string;
    scheduledStartAt?: string;
    createdAt?: string;
    recordingUrl?: string;
    mediaRoomId?: string;
    posterUrl?: string | null;
  }
>(firestoreList: T[], serverList: T[]): T[] {
  const rank = (s?: string) => LIVE_CLASS_STATUS_RANK[String(s || 'SCHEDULED')] || 1;
  const isStubTitle = (t?: string) => {
    const v = String(t || '').trim().toLowerCase();
    return !v || v === 'live class' || v === 'live lecture' || v === 'untitled' || v === 'untitled class';
  };
  const isSpecificClass = (c?: string) => {
    const v = String(c || '').trim().toLowerCase();
    return Boolean(v && v !== 'all' && v !== 'all classes' && v !== 'all class');
  };
  const preserveRealFields = (primary: T, secondary: T): T => {
    const out: T = { ...secondary, ...primary };
    if (isStubTitle(primary.title) && !isStubTitle(secondary.title)) {
      out.title = secondary.title;
    }
    if (!isSpecificClass(primary.classLevel) && isSpecificClass(secondary.classLevel)) {
      out.classLevel = secondary.classLevel;
    }
    if ((!primary.subjectName || primary.subjectName === 'General') && secondary.subjectName && secondary.subjectName !== 'General') {
      out.subjectName = secondary.subjectName;
    }
    if ((!primary.teacherName || primary.teacherName === 'Instructor') && secondary.teacherName && secondary.teacherName !== 'Instructor') {
      out.teacherName = secondary.teacherName;
    }
    if (!primary.actualStartedAt && secondary.actualStartedAt) out.actualStartedAt = secondary.actualStartedAt;
    if (!primary.actualEndedAt && secondary.actualEndedAt) out.actualEndedAt = secondary.actualEndedAt;
    if (!primary.recordingUrl && secondary.recordingUrl) out.recordingUrl = secondary.recordingUrl;
    if (!primary.chapterTitle && secondary.chapterTitle) out.chapterTitle = secondary.chapterTitle;
    if (!primary.posterUrl && secondary.posterUrl) out.posterUrl = secondary.posterUrl;
    return out;
  };
  const pickWinner = (a: T, b: T): T => {
    const rA = rank(a.status);
    const rB = rank(b.status);
    const aTerminal = rA >= 3;
    const bTerminal = rB >= 3;

    // Terminal ALWAYS beats non-terminal (never let a stale LIVE overwrite ENDED/AVAILABLE/CANCELLED)
    if (aTerminal && !bTerminal) {
      const m = preserveRealFields(a, b);
      return { ...m, status: m.recordingUrl ? (m.status === 'ENDED' ? 'AVAILABLE' : m.status) : m.status };
    }
    if (bTerminal && !aTerminal) {
      const m = preserveRealFields(b, a);
      return { ...m, status: m.recordingUrl ? (m.status === 'ENDED' ? 'AVAILABLE' : m.status) : m.status };
    }

    // Both terminal: highest terminal rank wins (CANCELLED > AVAILABLE > ENDED > PROCESSING)
    if (aTerminal && bTerminal && rA !== rB) {
      return rA > rB ? preserveRealFields(a, b) : preserveRealFields(b, a);
    }

    // Both non-terminal: LIVE beats SCHEDULED, otherwise newer timestamp wins
    if (!aTerminal && !bTerminal && rA !== rB) {
      return rA > rB ? preserveRealFields(a, b) : preserveRealFields(b, a);
    }

    const tA = new Date(a.updatedAt || a.actualEndedAt || a.actualStartedAt || a.createdAt || 0).getTime();
    const tB = new Date(b.updatedAt || b.actualEndedAt || b.actualStartedAt || b.createdAt || 0).getTime();
    return tB >= tA ? preserveRealFields(b, a) : preserveRealFields(a, b);
  };

  // Pass 1: Deduplicate strictly by document ID
  const byId = new Map<string, T>();
  for (const item of serverList) {
    if (item?.id) byId.set(item.id, item);
  }
  for (const item of firestoreList) {
    if (!item?.id) continue;
    const prev = byId.get(item.id);
    byId.set(item.id, prev ? pickWinner(prev, item) : item);
  }

  // Pass 2: Collapse accidental duplicates created under different IDs
  // (same non-empty mediaRoomId, OR identical title+classLevel+subject+scheduledStartAt)
  const semanticKey = (item: T): string | null => {
    const title = String(item.title || '').trim().toLowerCase();
    const cls = normalizeClassLevel(item.classLevel);
    const subj = String(item.subjectId || item.subjectName || '').trim().toLowerCase();
    const start = String(item.scheduledStartAt || '').trim();
    if (title && !isStubTitle(title) && cls && subj && start) {
      const startMs = Date.parse(start);
      const startKey = Number.isFinite(startMs) ? String(Math.floor(startMs / 60000)) : start;
      return `slot:${cls}|${subj}|${title}|${startKey}`;
    }
    return null;
  };
  const byRoom = new Map<string, T>();
  const bySlot = new Map<string, T>();
  const deduped: T[] = [];
  for (const item of byId.values()) {
    const room = String(item.mediaRoomId || '').trim();
    const slot = semanticKey(item);
    const existingByRoom = room ? byRoom.get(room) : undefined;
    const existingBySlot = slot ? bySlot.get(slot) : undefined;
    const existing = existingByRoom || existingBySlot;
    if (existing) {
      const winner = pickWinner(existing, item);
      const idx = deduped.indexOf(existing);
      if (idx >= 0) deduped[idx] = winner;
      if (room) byRoom.set(room, winner);
      if (slot) bySlot.set(slot, winner);
      if (existing.mediaRoomId) byRoom.set(existing.mediaRoomId, winner);
      continue;
    }
    deduped.push(item);
    if (room) byRoom.set(room, item);
    if (slot) bySlot.set(slot, item);
  }

  deduped.sort((a, b) => {
    if (a.status === 'LIVE' && b.status !== 'LIVE') return -1;
    if (b.status === 'LIVE' && a.status !== 'LIVE') return 1;
    const aTime = new Date(a.actualStartedAt || a.scheduledStartAt || a.createdAt || 0).getTime();
    const bTime = new Date(b.actualStartedAt || b.scheduledStartAt || b.createdAt || 0).getTime();
    return bTime - aTime;
  });
  return deduped;
}
