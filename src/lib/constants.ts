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
