import { useEffect, useState } from 'react';
import { collection, getDocs, onSnapshot, query, limit } from 'firebase/firestore';
import { db, auth } from './firebase';
import { SUBJECTS, matchesStudentClass } from './constants';
import { getVisibilityRegistrySync, isItemVisibleForRole } from './visibilityVault';

export const ALL_CLASS_LEVELS = ['Class 9', 'Class 10', 'Class 11', 'Class 12'] as const;

export interface ManagedSubject {
  id: string;
  name: string;
  color?: string;
  icon?: string;
  code?: string;
  order?: number;
  visibleToStudents?: boolean;
  classLevels?: string[];
  assignedTeacherNames?: string[];
  chapters?: string[];
  createdAt?: string;
  updatedAt?: string;
}

const STORAGE_KEY = 'edunova_managed_subjects_v2';
const UPDATE_EVENT = 'edunova:managed_subjects_updated';

const FALLBACK_COLORS = ['#2563eb', '#059669', '#dc2626', '#d97706', '#7c3aed', '#0891b2', '#db2777'];

export const DEFAULT_MANAGED_SUBJECTS: ManagedSubject[] = SUBJECTS.map((s, idx) => ({
  id: s.id,
  name: s.name,
  icon: s.icon,
  color: s.color.includes('#') ? s.color : FALLBACK_COLORS[idx % FALLBACK_COLORS.length],
  order: idx + 1,
  visibleToStudents: true,
  classLevels: [...ALL_CLASS_LEVELS],
  chapters: s.chapters || [],
}));

let memoryCache: ManagedSubject[] | null = null;

function normalizeSubject(raw: any, fallbackIdx = 0): ManagedSubject | null {
  if (!raw || typeof raw.id !== 'string' || typeof raw.name !== 'string' || !raw.name.trim()) {
    return null;
  }
  const rawClasses = Array.isArray(raw.classLevels)
    ? raw.classLevels.map((c: unknown) => String(c || '').trim()).filter(Boolean)
    : undefined;
  return {
    id: raw.id.trim(),
    name: raw.name.trim(),
    icon: typeof raw.icon === 'string' ? raw.icon : 'BookOpen',
    color: typeof raw.color === 'string' ? raw.color : FALLBACK_COLORS[fallbackIdx % FALLBACK_COLORS.length],
    order: typeof raw.order === 'number' ? raw.order : fallbackIdx + 1,
    visibleToStudents: typeof raw.visibleToStudents === 'boolean' ? raw.visibleToStudents : true,
    classLevels: rawClasses && rawClasses.length > 0 ? rawClasses : [...ALL_CLASS_LEVELS],
    assignedTeacherNames: Array.isArray(raw.assignedTeacherNames)
      ? raw.assignedTeacherNames.map((t: unknown) => String(t || '').trim()).filter(Boolean)
      : undefined,
    chapters: Array.isArray(raw.chapters)
      ? raw.chapters.map((c: unknown) => String(c || '').trim()).filter(Boolean)
      : [],
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : undefined,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
  };
}

function sortSubjects(list: ManagedSubject[]): ManagedSubject[] {
  return [...list].sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || a.name.localeCompare(b.name));
}

function loadFromStorage(): ManagedSubject[] {
  if (memoryCache && memoryCache.length > 0) return memoryCache;
  if (typeof window === 'undefined') return DEFAULT_MANAGED_SUBJECTS;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const cleaned = parsed
          .map((item, idx) => normalizeSubject(item, idx))
          .filter((item): item is ManagedSubject => Boolean(item));
        if (cleaned.length > 0) {
          memoryCache = sortSubjects(cleaned);
          return memoryCache;
        }
      }
    }
  } catch {
    // Ignore storage parse failures
  }
  memoryCache = DEFAULT_MANAGED_SUBJECTS;
  return DEFAULT_MANAGED_SUBJECTS;
}

export function publishManagedSubjects(subjects: ManagedSubject[]): void {
  if (!Array.isArray(subjects)) return;
  const cleaned = sortSubjects(
    subjects
      .map((item, idx) => normalizeSubject(item, idx))
      .filter((item): item is ManagedSubject => Boolean(item))
  );
  memoryCache = cleaned;
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cleaned));
    } catch {
      // Ignore quota errors
    }
    window.dispatchEvent(new CustomEvent(UPDATE_EVENT, { detail: cleaned }));
  }
}

export function filterSubjectsForStudent(
  subjects: ManagedSubject[],
  studentClassLevel?: string | null
): ManagedSubject[] {
  return subjects.filter((sub) => {
    if (sub.visibleToStudents === false) return false;
    if (!isItemVisibleForRole(getVisibilityRegistrySync(), 'subjects', sub.id, 'student', studentClassLevel)) {
      return false;
    }
    if (!studentClassLevel) return true;
    const classes = sub.classLevels && sub.classLevels.length > 0 ? sub.classLevels : undefined;
    if (!classes) return true;
    return matchesStudentClass(classes, studentClassLevel, { allowUnscoped: true });
  });
}

export async function fetchManagedSubjectsFromCloud(): Promise<ManagedSubject[]> {
  if (!auth.currentUser) return [];
  try {
    const snap = await getDocs(query(collection(db, 'subjects'), limit(120)));
    if (snap.empty) return [];
    const list: ManagedSubject[] = [];
    snap.docs.forEach((d, idx) => {
      const normalized = normalizeSubject({ id: d.id, ...d.data() }, idx);
      if (normalized) list.push(normalized);
    });
    return sortSubjects(list);
  } catch {
    return [];
  }
}

export async function fetchManagedSubjects(): Promise<ManagedSubject[]> {
  // Prefer permanent Firestore cloud records whenever signed in so edits survive server restarts
  const cloud = await fetchManagedSubjectsFromCloud();
  if (cloud.length > 0) {
    publishManagedSubjects(cloud);
    return cloud;
  }
  try {
    const res = await fetch('/api/subjects', { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      if (Array.isArray(data.subjects) && data.subjects.length > 0) {
        publishManagedSubjects(data.subjects);
        return sortSubjects(
          data.subjects
            .map((item: any, idx: number) => normalizeSubject(item, idx))
            .filter((item: ManagedSubject | null): item is ManagedSubject => Boolean(item))
        );
      }
    }
  } catch {
    // Ignore network errors and use cached subjects
  }
  return loadFromStorage();
}

export function getManagedSubjectsSync(): ManagedSubject[] {
  return loadFromStorage();
}

export function useManagedSubjects(): ManagedSubject[] {
  const [subjects, setSubjects] = useState<ManagedSubject[]>(() => loadFromStorage());

  useEffect(() => {
    let active = true;
    void fetchManagedSubjects().then((remote) => {
      if (active && Array.isArray(remote)) {
        setSubjects(remote);
      }
    });

    // Real-time Firestore listener so admin subject edits/visibility/class toggles reflect instantly everywhere
    let unsubFirestore: (() => void) | null = null;
    if (auth.currentUser) {
      try {
        unsubFirestore = onSnapshot(
          query(collection(db, 'subjects'), limit(120)),
          (snap) => {
            if (!active || snap.empty) return;
            const list: ManagedSubject[] = [];
            snap.docs.forEach((d, idx) => {
              const normalized = normalizeSubject({ id: d.id, ...d.data() }, idx);
              if (normalized) list.push(normalized);
            });
            if (list.length > 0) {
              const sorted = sortSubjects(list);
              publishManagedSubjects(sorted);
              setSubjects(sorted);
            }
          },
          () => {
            // Silently ignore snapshot permission hiccups while signed out/switching accounts
          }
        );
      } catch {
        // ignore
      }
    }

    const handler = (e: Event) => {
      const detail = (e as CustomEvent<ManagedSubject[]>).detail;
      if (Array.isArray(detail)) {
        setSubjects(detail);
      }
    };

    const visibilityHandler = () => {
      setSubjects((prev) => [...prev]);
    };

    window.addEventListener(UPDATE_EVENT, handler);
    window.addEventListener('edunova:visibility_registry_updated', visibilityHandler);
    return () => {
      active = false;
      if (unsubFirestore) unsubFirestore();
      window.removeEventListener(UPDATE_EVENT, handler);
      window.removeEventListener('edunova:visibility_registry_updated', visibilityHandler);
    };
  }, []);

  return subjects;
}
