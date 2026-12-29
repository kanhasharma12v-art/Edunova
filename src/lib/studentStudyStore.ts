export interface RevisionSheet {
  id: string;
  title: string;
  subject: string;
  mode: string;
  content: string;
  createdAt: string;
}

export interface StudyGoalItem {
  id: string;
  text: string;
  subject?: string;
  completed: boolean;
  createdAt: string;
}

export interface StudyFocusStats {
  todayDate: string;
  completedSessions: number;
  totalFocusMinutes: number;
  streakDays: number;
  lastActiveDate: string;
}

export const STUDY_STORAGE_UPDATED_EVENT = 'edunova:study-store-updated';

function getTodayDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getYesterdayDateKey(): string {
  const d = new Date(Date.now() - 86_400_000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function notifyUpdated() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(STUDY_STORAGE_UPDATED_EVENT));
  }
}

export function getRevisionSheets(userId: string): RevisionSheet[] {
  try {
    const raw = localStorage.getItem(`edunova_revision_sheets_v1_${userId || 'student-user'}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveRevisionSheet(
  userId: string,
  sheet: Omit<RevisionSheet, 'id' | 'createdAt'>
): RevisionSheet[] {
  const existing = getRevisionSheets(userId);
  const deduped = existing.filter(
    (s) => s.content.trim() !== sheet.content.trim()
  );
  const newSheet: RevisionSheet = {
    ...sheet,
    id: `sheet_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date().toISOString(),
  };
  const next = [newSheet, ...deduped].slice(0, 40);
  try {
    localStorage.setItem(`edunova_revision_sheets_v1_${userId || 'student-user'}`, JSON.stringify(next));
  } catch {}
  notifyUpdated();
  return next;
}

export function deleteRevisionSheet(userId: string, sheetId: string): RevisionSheet[] {
  const next = getRevisionSheets(userId).filter((s) => s.id !== sheetId);
  try {
    localStorage.setItem(`edunova_revision_sheets_v1_${userId || 'student-user'}`, JSON.stringify(next));
  } catch {}
  notifyUpdated();
  return next;
}

export function getStudyGoals(userId: string): StudyGoalItem[] {
  try {
    const raw = localStorage.getItem(`edunova_study_goals_v1_${userId || 'student-user'}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveStudyGoals(userId: string, goals: StudyGoalItem[]): StudyGoalItem[] {
  const next = goals.slice(0, 25);
  try {
    localStorage.setItem(`edunova_study_goals_v1_${userId || 'student-user'}`, JSON.stringify(next));
  } catch {}
  notifyUpdated();
  return next;
}

export function getStudyFocusStats(userId: string): StudyFocusStats {
  const today = getTodayDateKey();
  const yesterday = getYesterdayDateKey();
  const fallback: StudyFocusStats = {
    todayDate: today,
    completedSessions: 0,
    totalFocusMinutes: 0,
    streakDays: 0,
    lastActiveDate: '',
  };
  try {
    const raw = localStorage.getItem(`edunova_focus_stats_v1_${userId || 'student-user'}`);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<StudyFocusStats>;
    const sameDay = parsed.todayDate === today;
    const streakValid =
      parsed.lastActiveDate === today || parsed.lastActiveDate === yesterday;
    return {
      todayDate: today,
      completedSessions: sameDay ? Number(parsed.completedSessions || 0) : 0,
      totalFocusMinutes: sameDay ? Number(parsed.totalFocusMinutes || 0) : 0,
      streakDays: streakValid ? Number(parsed.streakDays || 0) : 0,
      lastActiveDate: String(parsed.lastActiveDate || ''),
    };
  } catch {
    return fallback;
  }
}

export function recordFocusSessionCompletion(userId: string, minutes: number): StudyFocusStats {
  const today = getTodayDateKey();
  const yesterday = getYesterdayDateKey();
  const current = getStudyFocusStats(userId);
  let nextStreak = current.streakDays;
  if (current.lastActiveDate === today) {
    nextStreak = Math.max(1, current.streakDays);
  } else if (current.lastActiveDate === yesterday) {
    nextStreak = current.streakDays + 1;
  } else {
    nextStreak = 1;
  }
  const next: StudyFocusStats = {
    todayDate: today,
    completedSessions: current.completedSessions + 1,
    totalFocusMinutes: current.totalFocusMinutes + Math.max(1, Math.round(minutes)),
    streakDays: nextStreak,
    lastActiveDate: today,
  };
  try {
    localStorage.setItem(`edunova_focus_stats_v1_${userId || 'student-user'}`, JSON.stringify(next));
  } catch {}
  notifyUpdated();
  return next;
}
