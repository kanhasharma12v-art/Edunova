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


