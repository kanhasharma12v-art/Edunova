import { emitStreakCelebration, markAndCheckDailyStreakCelebrated } from './streakCelebration';

export interface EngagementEventRecord {
  id: string;
  type: 'class_join' | 'class_duration' | 'test_complete' | 'lecture_complete';
  label: string;
  xpDelta: number;
  minutesDelta: number;
  createdAt: string;
}

export interface EngagementSnapshot {
  userId: string;
  userName: string;
  xp: number;
  level: number;
  xpForNextLevel: number;
  levelProgressPct: number;
  streakDays: number;
  longestStreak: number;
  lastActiveDate: string | null;
  dailyGoalMinutes: number;
  todayMinutes: number;
  todayDate: string;
  classesAttended: number;
  testsCompleted: number;
  lecturesCompleted: number;
  recentEvents: EngagementEventRecord[];
}

export interface AttendanceRecord {
  classId: string;
  classTitle: string;
  subjectName: string;
  teacherName: string;
  classLevel?: string;
  userId: string;
  userName: string;
  joinedAt: string;
  lastSeenAt: string;
  leftAt?: string;
  durationSeconds: number;
  status: 'present' | 'partial' | 'brief';
}

export interface AttendanceSummaryItem {
  classId: string;
  classTitle: string;
  subjectName: string;
  teacherName: string;
  totalStudents: number;
  avgDurationSeconds: number;
  presentCount: number;
  lastUpdatedAt: string;
  records: AttendanceRecord[];
}

export interface ParentProgressReport {
  userId: string;
  studentName: string;
  classLevel?: string;
  generatedAt: string;
  sharedBy?: {
    name: string;
    role: 'teacher' | 'admin';
    sharedAt: string;
  };
  teacherRemark?: {
    remark: string;
    authorName: string;
    authorRole: 'teacher' | 'admin';
    updatedAt: string;
  } | null;
  engagement: EngagementSnapshot;
  attendance: {
    classesJoined: number;
    presentCount: number;
    attendancePct: number;
    totalMinutes: number;
    recentClasses: AttendanceRecord[];
  };
  tests: {
    testsTaken: number;
    avgPercentage: number;
    overallClassAvgPercentage?: number;
    bestPercentage: number;
    recentScores: Array<{
      quizId: string;
      quizTitle: string;
      score: number;
      total: number;
      percentage: number;
      classAvgPercentage?: number;
      rank: number | null;
      totalParticipants: number;
      updatedAt: string;
    }>;
  };
}

export async function fetchEngagement(userId: string, userName?: string): Promise<EngagementSnapshot | null> {
  if (!userId) return null;
  try {
    const qs = new URLSearchParams();
    if (userName) qs.set('userName', userName);
    const res = await fetch(`/api/engagement/${encodeURIComponent(userId)}?${qs.toString()}`);
    if (!res.ok) return null;
    const data = await res.json();
    return data?.engagement || null;
  } catch {
    return null;
  }
}

export async function recordEngagementEvent(payload: {
  userId: string;
  userName?: string;
  type: 'class_join' | 'class_duration' | 'test_complete' | 'lecture_complete';
  label: string;
  xpDelta?: number;
  minutesDelta?: number;
  refId?: string;
}): Promise<EngagementSnapshot | null> {
  if (!payload.userId) return null;
  try {
    const res = await fetch('/api/engagement/event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (data?.engagement) {
      const snap = data.engagement as EngagementSnapshot;
      window.dispatchEvent(new CustomEvent('edunova-engagement-updated', { detail: snap }));
      if (
        markAndCheckDailyStreakCelebrated(
          snap.userId || payload.userId,
          snap.todayDate,
          snap.todayMinutes,
          snap.dailyGoalMinutes,
          snap.streakDays
        )
      ) {
        emitStreakCelebration({
          streakDays: snap.streakDays,
          todayMinutes: snap.todayMinutes,
          dailyGoalMinutes: snap.dailyGoalMinutes,
          xpEarned: payload.xpDelta,
          source: 'daily_goal',
        });
      }
      return snap;
    }
    return null;
  } catch {
    return null;
  }
}

export async function updateDailyGoal(userId: string, dailyGoalMinutes: number): Promise<EngagementSnapshot | null> {
  if (!userId) return null;
  try {
    const res = await fetch('/api/engagement/goal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId, dailyGoalMinutes }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (data?.engagement) {
      const snap = data.engagement as EngagementSnapshot;
      window.dispatchEvent(new CustomEvent('edunova-engagement-updated', { detail: snap }));
      if (
        markAndCheckDailyStreakCelebrated(
          snap.userId || userId,
          snap.todayDate,
          snap.todayMinutes,
          snap.dailyGoalMinutes,
          snap.streakDays
        )
      ) {
        emitStreakCelebration({
          streakDays: snap.streakDays,
          todayMinutes: snap.todayMinutes,
          dailyGoalMinutes: snap.dailyGoalMinutes,
          source: 'daily_goal',
        });
      }
      return snap;
    }
    return null;
  } catch {
    return null;
  }
}

export async function logClassAttendance(
  classId: string,
  payload: {
    userId: string;
    userName: string;
    classTitle: string;
    subjectName?: string;
    teacherName?: string;
    classLevel?: string;
    durationSeconds: number;
    event: 'join' | 'heartbeat' | 'leave';
  }
): Promise<void> {
  if (!classId || !payload.userId) return;
  try {
    await fetch(`/api/live/classes/${encodeURIComponent(classId)}/attendance`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: payload.event === 'leave',
    });
  } catch {
    // non-blocking
  }
}

export async function fetchAttendanceSummary(classId?: string): Promise<AttendanceSummaryItem[]> {
  try {
    const qs = classId ? `?classId=${encodeURIComponent(classId)}` : '';
    const res = await fetch(`/api/attendance/summary${qs}`);
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.classes) ? data.classes : [];
  } catch {
    return [];
  }
}

export async function fetchParentProgressReport(
  userId: string,
  studentName?: string,
  classLevel?: string
): Promise<ParentProgressReport | null> {
  if (!userId) return null;
  try {
    const qs = new URLSearchParams();
    if (studentName) qs.set('studentName', studentName);
    if (classLevel) qs.set('classLevel', classLevel);
    const res = await fetch(`/api/progress/report/${encodeURIComponent(userId)}?${qs.toString()}`);
    if (!res.ok) return null;
    const data = await res.json();
    return data?.report || null;
  } catch {
    return null;
  }
}

export interface StudentReportDirectoryItem {
  userId: string;
  studentName: string;
  classLevel?: string;
  xp: number;
  streakDays: number;
  classesJoined: number;
  testsTaken: number;
  avgPercentage: number;
  hasShareLink: boolean;
  shareToken?: string;
}

export async function fetchStudentDirectory(authToken?: string | null): Promise<StudentReportDirectoryItem[]> {
  try {
    const headers: Record<string, string> = {};
    if (authToken) headers.Authorization = `Bearer ${authToken}`;
    const res = await fetch('/api/progress/students', {
      headers,
      credentials: 'same-origin',
    });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.students) ? data.students : [];
  } catch {
    return [];
  }
}

export async function createParentShareLink(
  payload: {
    userId: string;
    studentName: string;
    classLevel?: string;
  },
  authToken?: string | null
): Promise<{ token: string; shareUrl: string; report: ParentProgressReport } | { error: string }> {
  if (!payload.userId) return { error: 'Please select a student first.' };
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (authToken) headers.Authorization = `Bearer ${authToken}`;
    const res = await fetch('/api/progress/share', {
      method: 'POST',
      headers,
      credentials: 'same-origin',
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      return {
        error: data?.error || 'Only teachers and admins can share student progress reports with parents.',
      };
    }
    if (!data?.token || !data?.report) return { error: 'Could not generate report link.' };
    const shareUrl = `${window.location.origin}${window.location.pathname}?parentReport=${encodeURIComponent(data.token)}`;
    return { token: data.token, shareUrl, report: data.report };
  } catch {
    return { error: 'Network error while generating share link.' };
  }
}

export async function fetchSharedParentReport(token: string): Promise<ParentProgressReport | null> {
  if (!token) return null;
  try {
    const res = await fetch(`/api/progress/shared/${encodeURIComponent(token)}`);
    if (!res.ok) return null;
    const data = await res.json();
    return data?.report || null;
  } catch {
    return null;
  }
}

export function buildParentReportSummaryText(report: ParentProgressReport, shareUrl?: string): string {
  const lines = [
    `EduNova Student Progress Report`,
    `Student: ${report.studentName}${report.classLevel ? ` (${report.classLevel})` : ''}`,
    `Study Streak: ${report.engagement.streakDays} day${report.engagement.streakDays === 1 ? '' : 's'} (Best: ${report.engagement.longestStreak})`,
    `Total XP: ${report.engagement.xp} XP · Level ${report.engagement.level}`,
    `Daily Goal: ${report.engagement.todayMinutes}/${report.engagement.dailyGoalMinutes} min today`,
    `Live Attendance: ${report.attendance.classesJoined} classes (${report.attendance.attendancePct}% present · ${report.attendance.totalMinutes} min)`,
    `Tests: ${report.tests.testsTaken} taken · Avg ${report.tests.avgPercentage}% · Best ${report.tests.bestPercentage}%`,
  ];
  if (report.tests.recentScores.length > 0) {
    lines.push('Recent Tests:');
    for (const s of report.tests.recentScores.slice(0, 4)) {
      const rankPart = s.rank ? ` (Rank #${s.rank}/${s.totalParticipants})` : '';
      lines.push(`• ${s.quizTitle}: ${s.score}/${s.total} (${s.percentage}%)${rankPart}`);
    }
  }
  if (shareUrl) {
    lines.push(`Live Link: ${shareUrl}`);
  }
  return lines.join('\n');
}

export function exportAttendanceCsv(items: AttendanceSummaryItem[]): void {
  const headers = ['Class Title', 'Subject', 'Teacher', 'Student Name', 'Student ID', 'Joined At', 'Duration (min)', 'Status'];
  const rows: string[][] = [headers];
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;

  for (const cls of items) {
    for (const r of cls.records) {
      rows.push([
        cls.classTitle,
        cls.subjectName,
        cls.teacherName,
        r.userName,
        r.userId,
        r.joinedAt,
        String(Math.round((r.durationSeconds || 0) / 60 * 10) / 10),
        r.status,
      ]);
    }
  }

  const csv = rows.map((row) => row.map(esc).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `edunova-attendance-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
