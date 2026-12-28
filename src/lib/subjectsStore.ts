import { useEffect, useState } from 'react';
import { SUBJECTS } from './constants';

export interface ManagedSubject {
  id: string;
  name: string;
  color?: string;
  icon?: string;
  code?: string;
  order?: number;
  chapters?: string[];
  createdAt?: string;
  updatedAt?: string;
}

const STORAGE_KEY = 'edunova_managed_subjects_v1';
const UPDATE_EVENT = 'edunova:managed_subjects_updated';

const FALLBACK_COLORS = ['#2563eb', '#059669', '#dc2626', '#d97706', '#7c3aed', '#0891b2', '#db2777'];

export const DEFAULT_MANAGED_SUBJECTS: ManagedSubject[] = SUBJECTS.map((s, idx) => ({
  id: s.id,
  name: s.name,
  icon: s.icon,
  color: s.color.includes('#') ? s.color : FALLBACK_COLORS[idx % FALLBACK_COLORS.length],
  order: idx + 1,
  chapters: s.chapters || [],
}));

let memoryCache: ManagedSubject[] | null = null;

function loadFromStorage(): ManagedSubject[] {
  if (memoryCache && memoryCache.length > 0) return memoryCache;
  if (typeof window === 'undefined') return DEFAULT_MANAGED_SUBJECTS;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        memoryCache = parsed;
        return parsed;
      }
    }
  } catch {
    // Ignore storage parse failures and fall back to defaults
  }
  memoryCache = DEFAULT_MANAGED_SUBJECTS;
  return DEFAULT_MANAGED_SUBJECTS;
}

export function publishManagedSubjects(subjects: ManagedSubject[]): void {
  if (!Array.isArray(subjects) || subjects.length === 0) return;
  memoryCache = subjects;
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(subjects));
    } catch {
      // Ignore quota errors
    }
    window.dispatchEvent(new CustomEvent(UPDATE_EVENT, { detail: subjects }));
  }
}

export async function fetchManagedSubjects(): Promise<ManagedSubject[]> {
  try {
    const res = await fetch('/api/subjects', { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      if (Array.isArray(data.subjects) && data.subjects.length > 0) {
        publishManagedSubjects(data.subjects);
        return data.subjects;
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
      if (active && Array.isArray(remote) && remote.length > 0) {
        setSubjects(remote);
      }
    });

    const handler = (e: Event) => {
      const detail = (e as CustomEvent<ManagedSubject[]>).detail;
      if (Array.isArray(detail)) {
        setSubjects(detail);
      }
    };

    window.addEventListener(UPDATE_EVENT, handler);
    return () => {
      active = false;
      window.removeEventListener(UPDATE_EVENT, handler);
    };
  }, []);

  return subjects;
}
