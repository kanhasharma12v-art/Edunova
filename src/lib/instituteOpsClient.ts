export interface QuestionBankItem {
  id: string;
  subject: string;
  chapter: string;
  section?: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  question: string;
  options: string[];
  correctOption: number;
  explanation: string;
  createdBy: string;
  createdAt: string;
}

export interface FeeRecordItem {
  id: string;
  studentName: string;
  classLevel: string;
  amount: number;
  dueDate: string;
  status: 'pending' | 'paid';
  note?: string;
  paidAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PlannerEventItem {
  id: string;
  kind: 'exam' | 'slot';
  title: string;
  subject: string;
  dateOrDay: string;
  targetTime?: string;
  createdAt: string;
}

export interface WeeklyLeaderItem {
  userId: string;
  userName: string;
  xp: number;
  weeklyXp: number;
  streakDays: number;
  avgScorePct: number;
  testsCount: number;
}

function buildHeaders(sessionToken?: string | null): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (sessionToken) headers.Authorization = `Bearer ${sessionToken}`;
  return headers;
}

export async function fetchQuestionBank(
  sessionToken?: string | null,
  subject?: string
): Promise<QuestionBankItem[]> {
  try {
    const qs = subject && subject !== 'All' ? `?subject=${encodeURIComponent(subject)}` : '';
    const res = await fetch(`/api/question-bank${qs}`, {
      credentials: 'same-origin',
      headers: buildHeaders(sessionToken),
    });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.items) ? data.items : [];
  } catch {
    return [];
  }
}

export async function saveToQuestionBank(
  payload: {
    subject: string;
    chapter: string;
    section?: string;
    difficulty?: 'Easy' | 'Medium' | 'Hard';
    question: string;
    options: string[];
    correctOption: number;
    explanation: string;
  },
  sessionToken?: string | null
): Promise<QuestionBankItem | null> {
  try {
    const res = await fetch('/api/question-bank', {
      method: 'POST',
      credentials: 'same-origin',
      headers: buildHeaders(sessionToken),
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.item || null;
  } catch {
    return null;
  }
}

export async function deleteFromQuestionBank(
  id: string,
  sessionToken?: string | null
): Promise<boolean> {
  try {
    const res = await fetch(`/api/question-bank/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      credentials: 'same-origin',
      headers: buildHeaders(sessionToken),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function fetchFeeRecords(sessionToken?: string | null): Promise<FeeRecordItem[]> {
  try {
    const res = await fetch('/api/admin/fees', {
      credentials: 'same-origin',
      headers: buildHeaders(sessionToken),
    });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.items) ? data.items : [];
  } catch {
    return [];
  }
}

export async function createFeeRecord(
  payload: {
    studentName: string;
    classLevel: string;
    amount: number;
    dueDate: string;
    note?: string;
  },
  sessionToken?: string | null
): Promise<FeeRecordItem | null> {
  try {
    const res = await fetch('/api/admin/fees', {
      method: 'POST',
      credentials: 'same-origin',
      headers: buildHeaders(sessionToken),
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.item || null;
  } catch {
    return null;
  }
}

export async function toggleFeeStatus(
  id: string,
  status: 'pending' | 'paid',
  sessionToken?: string | null
): Promise<FeeRecordItem | null> {
  try {
    const res = await fetch(`/api/admin/fees/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: buildHeaders(sessionToken),
      body: JSON.stringify({ status }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.item || null;
  } catch {
    return null;
  }
}

export async function deleteFeeRecord(id: string, sessionToken?: string | null): Promise<boolean> {
  try {
    const res = await fetch(`/api/admin/fees/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      credentials: 'same-origin',
      headers: buildHeaders(sessionToken),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function fetchPlannerEvents(userId: string): Promise<PlannerEventItem[]> {
  if (!userId) return [];
  try {
    const res = await fetch(`/api/planner/events?userId=${encodeURIComponent(userId)}`);
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.items) ? data.items : [];
  } catch {
    return [];
  }
}

export async function createPlannerEvent(payload: {
  userId: string;
  kind: 'exam' | 'slot';
  title: string;
  subject: string;
  dateOrDay: string;
  targetTime?: string;
}): Promise<PlannerEventItem | null> {
  try {
    const res = await fetch('/api/planner/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.item || null;
  } catch {
    return null;
  }
}

export async function deletePlannerEvent(userId: string, id: string): Promise<boolean> {
  try {
    const res = await fetch(
      `/api/planner/events/${encodeURIComponent(id)}?userId=${encodeURIComponent(userId)}`,
      { method: 'DELETE' }
    );
    return res.ok;
  } catch {
    return false;
  }
}

export async function fetchWeeklyLeaderboard(): Promise<WeeklyLeaderItem[]> {
  try {
    const res = await fetch('/api/leaderboard/weekly');
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.leaders) ? data.leaders : [];
  } catch {
    return [];
  }
}

export async function saveParentReportRemark(
  userId: string,
  remark: string,
  sessionToken?: string | null
): Promise<{ remark: string; authorName: string; authorRole: 'teacher' | 'admin'; updatedAt: string } | null> {
  try {
    const res = await fetch('/api/progress/remarks', {
      method: 'POST',
      credentials: 'same-origin',
      headers: buildHeaders(sessionToken),
      body: JSON.stringify({ userId, remark }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.teacherRemark || null;
  } catch {
    return null;
  }
}
