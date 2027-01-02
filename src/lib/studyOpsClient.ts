export interface LectureChapterItem {
  id: string;
  tsSec: number;
  title: string;
  note?: string;
  createdAt: string;
}

export interface LectureSummaryPayload {
  classId: string;
  title?: string;
  subject?: string;
  chapters: LectureChapterItem[];
  summaryText: string;
  updatedAt: string;
}

export interface LiveFocusEntry {
  userId: string;
  userName: string;
  tabSwitches: number;
  awaySeconds: number;
  focusPct: number;
  updatedAt: string;
}

export interface LiveFocusReport {
  records: LiveFocusEntry[];
  avgFocusPct: number;
  totalSwitches: number;
}

export interface VideoNoteItem {
  id: string;
  tsSec: number;
  text: string;
  createdAt: string;
}

export interface HomeworkItem {
  id: string;
  title: string;
  subject: string;
  classLevel: string;
  dueDate: string;
  description: string;
  createdBy: string;
  createdAt: string;
  completedBy: string[];
}

export interface AnnouncementItem {
  id: string;
  title: string;
  body: string;
  pinned: boolean;
  classLevel: string;
  createdBy: string;
  createdAt: string;
  readBy: string[];
}

function buildAuthHeaders(sessionToken?: string | null): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (sessionToken) headers.Authorization = `Bearer ${sessionToken}`;
  return headers;
}

export async function fetchLectureSummary(classId: string): Promise<LectureSummaryPayload | null> {
  try {
    const res = await fetch(`/api/live/classes/${encodeURIComponent(classId)}/summary`);
    if (!res.ok) return null;
    const data = await res.json();
    return data?.summary || null;
  } catch {
    return null;
  }
}

export async function updateLectureSummary(
  classId: string,
  payload: {
    action?: 'add_chapter' | 'delete_chapter' | 'generate_summary' | 'set_summary';
    tsSec?: number;
    title?: string;
    note?: string;
    chapterId?: string;
    lectureTitle?: string;
    subject?: string;
    summaryText?: string;
  },
  sessionToken?: string | null
): Promise<LectureSummaryPayload | null> {
  try {
    const res = await fetch(`/api/live/classes/${encodeURIComponent(classId)}/summary`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: buildAuthHeaders(sessionToken),
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.summary || null;
  } catch {
    return null;
  }
}

export async function postLiveFocusMetric(
  classId: string,
  payload: {
    userId: string;
    userName: string;
    tabSwitches: number;
    awaySeconds: number;
    focusPct: number;
  }
): Promise<void> {
  try {
    await fetch(`/api/live/classes/${encodeURIComponent(classId)}/focus`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    });
  } catch {
    // ignore transient network failure
  }
}

export async function fetchLiveFocusReport(
  classId: string,
  sessionToken?: string | null
): Promise<LiveFocusReport | null> {
  try {
    const res = await fetch(`/api/live/classes/${encodeURIComponent(classId)}/focus`, {
      credentials: 'same-origin',
      headers: buildAuthHeaders(sessionToken),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return {
      records: Array.isArray(data?.records) ? data.records : [],
      avgFocusPct: Number(data?.avgFocusPct ?? 100),
      totalSwitches: Number(data?.totalSwitches ?? 0),
    };
  } catch {
    return null;
  }
}

export async function fetchReplayNotes(classId: string, userId: string): Promise<VideoNoteItem[]> {
  if (!classId || !userId) return [];
  try {
    const res = await fetch(
      `/api/replay/${encodeURIComponent(classId)}/notes?userId=${encodeURIComponent(userId)}`
    );
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.notes) ? data.notes : [];
  } catch {
    return [];
  }
}

export async function createReplayNote(
  classId: string,
  userId: string,
  tsSec: number,
  text: string
): Promise<VideoNoteItem[] | null> {
  try {
    const res = await fetch(`/api/replay/${encodeURIComponent(classId)}/notes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId, tsSec, text }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return Array.isArray(data?.notes) ? data.notes : null;
  } catch {
    return null;
  }
}

export async function deleteReplayNote(
  classId: string,
  userId: string,
  noteId: string
): Promise<VideoNoteItem[] | null> {
  try {
    const res = await fetch(
      `/api/replay/${encodeURIComponent(classId)}/notes/${encodeURIComponent(noteId)}?userId=${encodeURIComponent(userId)}`,
      { method: 'DELETE' }
    );
    if (!res.ok) return null;
    const data = await res.json();
    return Array.isArray(data?.notes) ? data.notes : null;
  } catch {
    return null;
  }
}

export async function fetchHomeworkList(classLevel?: string): Promise<HomeworkItem[]> {
  try {
    const qs = classLevel ? `?classLevel=${encodeURIComponent(classLevel)}` : '';
    const res = await fetch(`/api/homework${qs}`);
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.items) ? data.items : [];
  } catch {
    return [];
  }
}

export async function createHomeworkItem(
  payload: {
    title: string;
    subject: string;
    classLevel: string;
    dueDate: string;
    description: string;
  },
  sessionToken?: string | null
): Promise<HomeworkItem | null> {
  try {
    const res = await fetch('/api/homework', {
      method: 'POST',
      credentials: 'same-origin',
      headers: buildAuthHeaders(sessionToken),
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.item || null;
  } catch {
    return null;
  }
}

export async function toggleHomeworkComplete(
  id: string,
  userId: string
): Promise<HomeworkItem | null> {
  try {
    const res = await fetch(`/api/homework/${encodeURIComponent(id)}/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.item || null;
  } catch {
    return null;
  }
}

export async function deleteHomeworkItem(id: string, sessionToken?: string | null): Promise<boolean> {
  try {
    const res = await fetch(`/api/homework/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      credentials: 'same-origin',
      headers: buildAuthHeaders(sessionToken),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function fetchAnnouncementsList(classLevel?: string): Promise<AnnouncementItem[]> {
  try {
    const qs = classLevel ? `?classLevel=${encodeURIComponent(classLevel)}` : '';
    const res = await fetch(`/api/announcements${qs}`);
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.items) ? data.items : [];
  } catch {
    return [];
  }
}

export async function createAnnouncementItem(
  payload: {
    title: string;
    body: string;
    pinned: boolean;
    classLevel: string;
  },
  sessionToken?: string | null
): Promise<AnnouncementItem | null> {
  try {
    const res = await fetch('/api/announcements', {
      method: 'POST',
      credentials: 'same-origin',
      headers: buildAuthHeaders(sessionToken),
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.item || null;
  } catch {
    return null;
  }
}

export async function markAnnouncementRead(id: string, userId: string): Promise<AnnouncementItem | null> {
  try {
    const res = await fetch(`/api/announcements/${encodeURIComponent(id)}/read`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.item || null;
  } catch {
    return null;
  }
}

export async function togglePinAnnouncement(
  id: string,
  sessionToken?: string | null
): Promise<AnnouncementItem | null> {
  try {
    const res = await fetch(`/api/announcements/${encodeURIComponent(id)}/pin`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: buildAuthHeaders(sessionToken),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.item || null;
  } catch {
    return null;
  }
}

export async function deleteAnnouncementItem(
  id: string,
  sessionToken?: string | null
): Promise<boolean> {
  try {
    const res = await fetch(`/api/announcements/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      credentials: 'same-origin',
      headers: buildAuthHeaders(sessionToken),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export function formatShortTimestamp(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}
