import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Flame,
  Trophy,
  Target,
  Bell,
  BellOff,
  Share2,
  Copy,
  Check,
  HardDriveDownload,
  FileText,
  Video,
  Trash2,
  Download,
  Users,
  BarChart3,
  Loader2,
  ExternalLink,
  Clock,
  Sparkles,
  FileDown,
} from 'lucide-react';
import {
  buildParentReportSummaryText,
  createParentShareLink,
  exportAttendanceCsv,
  fetchAttendanceSummary,
  fetchEngagement,
  fetchParentProgressReport,
  fetchStudentDirectory,
  updateDailyGoal,
  type AttendanceSummaryItem,
  type EngagementSnapshot,
  type ParentProgressReport,
  type StudentReportDirectoryItem,
} from '../lib/engagementClient';
import { emitStreakCelebration } from '../lib/streakCelebration';
import {
  clearAllOfflineItems,
  formatBytes,
  getOfflineBlobUrl,
  getTotalOfflineBytes,
  listOfflineItems,
  removeOfflineItem,
  type OfflineVaultItem,
} from '../lib/offlineVault';
import { isClassRemindersEnabled, setClassRemindersEnabled } from '../hooks/useClassReminders';
import { useAuth } from '../context/AuthContext';
import { saveParentReportRemark } from '../lib/instituteOpsClient';
import { exportParentReportPdf } from '../lib/pdfReportExporter';

interface EngagementAnalyticsPanelProps {
  userId: string;
  userName: string;
  classLevel?: string;
  role: 'student' | 'teacher' | 'admin';
  defaultSection?: 'progress' | 'offline' | 'parent' | 'reports';
  compact?: boolean;
}

const GOAL_PRESETS = [15, 30, 45, 60, 90, 120];

export const EngagementAnalyticsPanel: React.FC<EngagementAnalyticsPanelProps> = ({
  userId,
  userName,
  classLevel,
  role,
  defaultSection,
}) => {
  const { sessionToken, currentUser } = useAuth();
  const isStaff = role === 'teacher' || role === 'admin';
  const initialSection: 'progress' | 'offline' | 'parent' | 'reports' =
    defaultSection && (isStaff || defaultSection !== 'parent')
      ? defaultSection
      : isStaff
        ? 'reports'
        : 'progress';
  const [section, setSection] = useState<'progress' | 'offline' | 'parent' | 'reports'>(initialSection);

  useEffect(() => {
    if (!isStaff && (section === 'parent' || section === 'reports')) {
      setSection('progress');
    }
  }, [isStaff, section]);

  const [engagement, setEngagement] = useState<EngagementSnapshot | null>(null);
  const [report, setReport] = useState<ParentProgressReport | null>(null);
  const [studentDirectory, setStudentDirectory] = useState<StudentReportDirectoryItem[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [studentSearch, setStudentSearch] = useState<string>('');
  const [loadingStudentReport, setLoadingStudentReport] = useState(false);
  const [attendanceList, setAttendanceList] = useState<AttendanceSummaryItem[]>([]);
  const [offlineItems, setOfflineItems] = useState<OfflineVaultItem[]>([]);
  const [loading, setLoading] = useState(false);

  const [remindersOn, setRemindersOn] = useState<boolean>(() => isClassRemindersEnabled());
  const [notifPerm, setNotifPerm] = useState<string>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );
  const [shareUrl, setShareUrl] = useState<string>('');
  const [sharing, setSharing] = useState(false);
  const [copiedKey, setCopiedKey] = useState<'link' | 'summary' | null>(null);
  const [previewOffline, setPreviewOffline] = useState<{ item: OfflineVaultItem; blobUrl: string } | null>(null);
  const [savingGoal, setSavingGoal] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [remarkDraft, setRemarkDraft] = useState('');
  const [savingRemark, setSavingRemark] = useState(false);

  const resolveStaffAuthToken = useCallback(async (): Promise<string | null> => {
    if (sessionToken) return sessionToken;
    if (currentUser) {
      try {
        return await currentUser.getIdToken();
      } catch {
        return null;
      }
    }
    return null;
  }, [sessionToken, currentUser]);

  const flashNotice = (msg: string) => {
    setStatusNotice(msg);
    window.setTimeout(() => setStatusNotice(null), 2600);
  };

  const refreshOffline = useCallback(() => {
    setOfflineItems(listOfflineItems());
  }, []);

  const refreshData = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    try {
      const authToken = isStaff ? await resolveStaffAuthToken() : null;
      const [eng, rep, att, students] = await Promise.all([
        fetchEngagement(userId, userName),
        fetchParentProgressReport(userId, userName, classLevel),
        isStaff ? fetchAttendanceSummary() : Promise.resolve([]),
        isStaff ? fetchStudentDirectory(authToken) : Promise.resolve([]),
      ]);
      if (eng) setEngagement(eng);
      if (!isStaff && rep) setReport(rep);
      if (isStaff) {
        setAttendanceList(att);
        setStudentDirectory(students);
        if (students.length > 0 && !selectedStudentId) {
          setSelectedStudentId(students[0].userId);
        } else if (students.length === 0 && rep) {
          setReport(rep);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [userId, userName, classLevel, isStaff, resolveStaffAuthToken, selectedStudentId]);

  useEffect(() => {
    if (!isStaff || !selectedStudentId) return;
    const match = studentDirectory.find((s) => s.userId === selectedStudentId);
    let active = true;
    setLoadingStudentReport(true);
    setShareUrl(
      match?.shareToken
        ? `${window.location.origin}${window.location.pathname}?parentReport=${encodeURIComponent(match.shareToken)}`
        : ''
    );
    fetchParentProgressReport(selectedStudentId, match?.studentName, match?.classLevel)
      .then((rep) => {
        if (active && rep) setReport(rep);
      })
      .finally(() => {
        if (active) setLoadingStudentReport(false);
      });
    return () => {
      active = false;
    };
  }, [isStaff, selectedStudentId, studentDirectory]);

  useEffect(() => {
    refreshOffline();
    void refreshData();

    const onOfflineUpdate = () => refreshOffline();
    const onEngUpdate = (e: Event) => {
      const custom = e as CustomEvent<EngagementSnapshot>;
      if (custom.detail) setEngagement(custom.detail);
    };
    window.addEventListener('edunova-offline-updated', onOfflineUpdate);
    window.addEventListener('edunova-engagement-updated', onEngUpdate);
    return () => {
      window.removeEventListener('edunova-offline-updated', onOfflineUpdate);
      window.removeEventListener('edunova-engagement-updated', onEngUpdate);
    };
  }, [refreshData, refreshOffline]);

  useEffect(() => {
    return () => {
      if (previewOffline?.blobUrl) {
        URL.revokeObjectURL(previewOffline.blobUrl);
      }
    };
  }, [previewOffline]);

  const totalOfflineBytes = useMemo(() => getTotalOfflineBytes(), [offlineItems]);

  const handleSelectGoal = async (mins: number) => {
    if (!userId || savingGoal) return;
    setSavingGoal(true);
    try {
      const updated = await updateDailyGoal(userId, mins);
      if (updated) {
        setEngagement(updated);
        flashNotice(`Daily goal set to ${mins} min.`);
      }
    } finally {
      setSavingGoal(false);
    }
  };

  const handleToggleReminders = async () => {
    const next = !remindersOn;
    setRemindersOn(next);
    setClassRemindersEnabled(next);
    if (next && typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
      try {
        const perm = await Notification.requestPermission();
        setNotifPerm(perm);
      } catch {
        // ignore
      }
    }
    flashNotice(next ? 'Class reminders enabled.' : 'Class reminders paused.');
  };

  const handleGenerateShareLink = async () => {
    if (!isStaff || sharing) return;
    const targetUserId = selectedStudentId || report?.userId || '';
    const targetStudent = studentDirectory.find((s) => s.userId === targetUserId);
    if (!targetUserId) {
      flashNotice('Select a student to share their report.');
      return;
    }
    setSharing(true);
    try {
      const authToken = await resolveStaffAuthToken();
      const res = await createParentShareLink(
        {
          userId: targetUserId,
          studentName: targetStudent?.studentName || report?.studentName || 'Student',
          classLevel: targetStudent?.classLevel || report?.classLevel,
        },
        authToken
      );
      if ('error' in res) {
        flashNotice(res.error);
        return;
      }
      setShareUrl(res.shareUrl);
      setReport(res.report);
      setStudentDirectory((prev) =>
        prev.map((s) =>
          s.userId === targetUserId ? { ...s, hasShareLink: true, shareToken: res.token } : s
        )
      );
      try {
        await navigator.clipboard.writeText(res.shareUrl);
        setCopiedKey('link');
        window.setTimeout(() => setCopiedKey(null), 2200);
        flashNotice('Parent report link copied.');
      } catch {
        flashNotice('Share link ready below.');
      }
    } finally {
      setSharing(false);
    }
  };

  const handleCopySummary = async () => {
    if (!isStaff || !report) return;
    const text = buildParentReportSummaryText(report, shareUrl || undefined);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey('summary');
      window.setTimeout(() => setCopiedKey(null), 2200);
      flashNotice('Progress summary copied for WhatsApp / SMS.');
    } catch {
      flashNotice('Could not copy automatically.');
    }
  };

  const handleOpenOfflineItem = async (item: OfflineVaultItem) => {
    const blobUrl = await getOfflineBlobUrl(item.url);
    if (!blobUrl) {
      flashNotice('Offline copy missing. Please re-download when online.');
      return;
    }
    if (previewOffline?.blobUrl) URL.revokeObjectURL(previewOffline.blobUrl);
    setPreviewOffline({ item, blobUrl });
  };

  const handleDeleteOffline = async (item: OfflineVaultItem) => {
    await removeOfflineItem(item.kind, item.url);
    refreshOffline();
    if (previewOffline?.item.id === item.id) {
      URL.revokeObjectURL(previewOffline.blobUrl);
      setPreviewOffline(null);
    }
    flashNotice('Removed from offline storage.');
  };

  const handleClearOffline = async () => {
    await clearAllOfflineItems();
    refreshOffline();
    if (previewOffline) {
      URL.revokeObjectURL(previewOffline.blobUrl);
      setPreviewOffline(null);
    }
    flashNotice('Offline vault cleared.');
  };

  const goalPct = engagement
    ? Math.min(100, Math.round((engagement.todayMinutes / Math.max(1, engagement.dailyGoalMinutes)) * 100))
    : 0;

  const tabs: Array<{ id: 'progress' | 'offline' | 'parent' | 'reports'; label: string; icon: React.ReactNode }> = [
    { id: 'progress', label: 'Streak & XP', icon: <Flame className="w-3.5 h-3.5" /> },
    { id: 'offline', label: `Offline (${offlineItems.length})`, icon: <HardDriveDownload className="w-3.5 h-3.5" /> },
    ...(isStaff
      ? [
          { id: 'parent' as const, label: 'Parent Report', icon: <Share2 className="w-3.5 h-3.5" /> },
          { id: 'reports' as const, label: 'Attendance', icon: <Users className="w-3.5 h-3.5" /> },
        ]
      : []),
  ];

  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    if (!q) return studentDirectory;
    return studentDirectory.filter(
      (s) =>
        s.studentName.toLowerCase().includes(q) ||
        (s.classLevel || '').toLowerCase().includes(q) ||
        s.userId.toLowerCase().includes(q)
    );
  }, [studentDirectory, studentSearch]);

  return (
    <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden">
      {/* Header + Tabs */}
      <div className="px-4 sm:px-5 pt-4 pb-3 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-2xl bg-violet-100 dark:bg-violet-950/60 text-violet-600 dark:text-violet-300 flex items-center justify-center shrink-0">
            <BarChart3 className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
              Engagement, Reports & Offline Vault
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              Streaks, daily goals, parent progress sharing & saved downloads
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {tabs.map((tab) => {
            const active = section === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSection(tab.id)}
                className={`h-8 px-3 rounded-xl text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  active
                    ? 'bg-violet-600 text-white shadow-sm'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {statusNotice && (
        <div className="px-4 py-2 bg-emerald-50 dark:bg-emerald-950/40 border-b border-emerald-200/70 dark:border-emerald-800/40 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
          {statusNotice}
        </div>
      )}

      <div className="p-4 sm:p-5">
        {loading && !engagement && section !== 'offline' ? (
          <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin text-violet-500" />
            <span>Loading real study metrics...</span>
          </div>
        ) : null}

        {/* 1. STREAKS, XP & DAILY GOALS */}
        {section === 'progress' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-2xl bg-gradient-to-br from-amber-50 to-orange-50 dark:from-amber-950/35 dark:to-orange-950/25 border border-amber-200/70 dark:border-amber-800/40 relative">
                <div className="flex items-center justify-between gap-1">
                  <div className="flex items-center gap-1.5 text-amber-600 dark:text-amber-400 text-[11px] font-bold">
                    <Flame className="w-3.5 h-3.5" />
                    <span>Study Streak</span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      emitStreakCelebration({
                        streakDays: Math.max(1, engagement?.streakDays ?? 1),
                        todayMinutes: engagement?.todayMinutes ?? 0,
                        dailyGoalMinutes: engagement?.dailyGoalMinutes ?? 45,
                        source: 'replay',
                      })
                    }
                    title="Play streak celebration particles and sound"
                    className="h-6 px-1.5 rounded-lg bg-amber-200/70 hover:bg-amber-300/80 dark:bg-amber-900/50 dark:hover:bg-amber-800/60 text-amber-800 dark:text-amber-200 text-[10px] font-extrabold inline-flex items-center gap-1 transition cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>Celebrate</span>
                  </button>
                </div>
                <p className="text-xl font-black text-slate-900 dark:text-white mt-1 tabular-nums">
                  {engagement?.streakDays ?? 0} <span className="text-xs font-bold text-slate-500">days</span>
                </p>
                <p className="text-[10px] text-slate-500 mt-0.5 tabular-nums">
                  Best: {engagement?.longestStreak ?? 0} days
                </p>
              </div>

              <div className="p-3.5 rounded-2xl bg-gradient-to-br from-violet-50 to-indigo-50 dark:from-violet-950/35 dark:to-indigo-950/25 border border-violet-200/70 dark:border-violet-800/40">
                <div className="flex items-center gap-1.5 text-violet-600 dark:text-violet-400 text-[11px] font-bold">
                  <Trophy className="w-3.5 h-3.5" />
                  <span>Level {engagement?.level ?? 1}</span>
                </div>
                <p className="text-xl font-black text-slate-900 dark:text-white mt-1 tabular-nums">
                  {engagement?.xp ?? 0} <span className="text-xs font-bold text-slate-500">XP</span>
                </p>
                <div className="mt-1.5 h-1.5 rounded-full bg-violet-200/70 dark:bg-violet-900/60 overflow-hidden">
                  <div
                    className="h-full bg-violet-600 rounded-full transition-all"
                    style={{ width: `${engagement?.levelProgressPct ?? 0}%` }}
                  />
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-gradient-to-br from-sky-50 to-cyan-50 dark:from-sky-950/35 dark:to-cyan-950/25 border border-sky-200/70 dark:border-sky-800/40">
                <div className="flex items-center gap-1.5 text-sky-600 dark:text-sky-400 text-[11px] font-bold">
                  <Target className="w-3.5 h-3.5" />
                  <span>Daily Goal</span>
                </div>
                <p className="text-xl font-black text-slate-900 dark:text-white mt-1 tabular-nums">
                  {engagement?.todayMinutes ?? 0}
                  <span className="text-xs font-bold text-slate-500">/{engagement?.dailyGoalMinutes ?? 45}m</span>
                </p>
                <div className="mt-1.5 h-1.5 rounded-full bg-sky-200/70 dark:bg-sky-900/60 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      goalPct >= 100
                        ? 'bg-gradient-to-r from-amber-400 via-orange-500 to-emerald-500'
                        : 'bg-sky-600'
                    }`}
                    style={{ width: `${goalPct}%` }}
                  />
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-gradient-to-br from-emerald-50 to-teal-50 dark:from-emerald-950/35 dark:to-teal-950/25 border border-emerald-200/70 dark:border-emerald-800/40">
                <div className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 text-[11px] font-bold">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Test Avg</span>
                </div>
                <p className="text-xl font-black text-slate-900 dark:text-white mt-1 tabular-nums">
                  {report?.tests.avgPercentage ?? 0}%
                </p>
                <p className="text-[10px] text-slate-500 mt-0.5 tabular-nums">
                  {report?.tests.testsTaken ?? 0} tests · {report?.attendance.attendancePct ?? 0}% att.
                </p>
              </div>
            </div>

            {/* Daily Goal Selector & Reminder Toggle */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70">
                <p className="text-xs font-bold text-slate-800 dark:text-slate-100 mb-2">
                  Set Daily Study Target
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {GOAL_PRESETS.map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      disabled={savingGoal}
                      onClick={() => handleSelectGoal(mins)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors border ${
                        (engagement?.dailyGoalMinutes ?? 45) === mins
                          ? 'bg-sky-600 text-white border-sky-600'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-sky-400'
                      }`}
                    >
                      {mins}m
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
                    Automated Class Reminders
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Alerts 30 min & 5 min before scheduled live classes
                    {notifPerm === 'granted' ? ' · Desktop active' : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleToggleReminders}
                  className={`h-9 px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors ${
                    remindersOn
                      ? 'bg-violet-600 text-white hover:bg-violet-700'
                      : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {remindersOn ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
                  <span>{remindersOn ? 'On' : 'Off'}</span>
                </button>
              </div>
            </div>

            {engagement && engagement.recentEvents.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
                  Recent XP Activity
                </p>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-2xl border border-slate-200/70 dark:border-slate-800 overflow-hidden">
                  {engagement.recentEvents.slice(0, 5).map((evt) => (
                    <div key={evt.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-700 dark:text-slate-200 truncate">{evt.label}</span>
                      <span className="font-extrabold text-violet-600 dark:text-violet-400 shrink-0 tabular-nums">
                        +{evt.xpDelta} XP
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {!isStaff && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70 rounded-xl px-3 py-2">
                Parent progress reports can only be sent or shared by your teacher or admin.
              </p>
            )}
          </div>
        )}

        {/* 2. OFFLINE DOWNLOADS VAULT */}
        {section === 'offline' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                {offlineItems.length} saved item{offlineItems.length === 1 ? '' : 's'} · {formatBytes(totalOfflineBytes)} cached locally
              </p>
              {offlineItems.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearOffline}
                  className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                >
                  Clear All
                </button>
              )}
            </div>

            {offlineItems.length === 0 ? (
              <div className="py-8 px-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-dashed border-slate-300 dark:border-slate-700 text-center">
                <HardDriveDownload className="w-7 h-7 text-slate-400 mx-auto mb-2" />
                <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  No offline downloads yet
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Tap &ldquo;Save Offline&rdquo; inside any PDF note or class replay to watch without internet.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {offlineItems.map((item) => (
                  <div
                    key={item.id}
                    className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                          item.kind === 'pdf'
                            ? 'bg-sky-100 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400'
                            : 'bg-violet-100 dark:bg-violet-950/60 text-violet-600 dark:text-violet-400'
                        }`}
                      >
                        {item.kind === 'pdf' ? <FileText className="w-4 h-4" /> : <Video className="w-4 h-4" />}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 dark:text-white truncate">{item.title}</p>
                        <p className="text-[11px] text-slate-500 truncate tabular-nums">
                          {item.kind === 'pdf' ? 'PDF Note' : 'Replay Video'} · {formatBytes(item.sizeBytes)}
                          {item.subtitle ? ` · ${item.subtitle}` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleOpenOfflineItem(item)}
                        className="h-8 px-3 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-[11px] font-bold cursor-pointer"
                      >
                        Open
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteOffline(item)}
                        className="h-8 w-8 rounded-lg border border-rose-200 dark:border-rose-900/50 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 inline-flex items-center justify-center cursor-pointer"
                        title="Remove offline copy"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {previewOffline && (
              <div className="fixed inset-0 z-[120] bg-slate-950/90 backdrop-blur-sm flex flex-col p-3 sm:p-6">
                <div className="flex items-center justify-between gap-3 pb-3 text-white">
                  <div className="min-w-0">
                    <p className="text-sm font-bold truncate">{previewOffline.item.title}</p>
                    <p className="text-[11px] text-slate-300">Playing from Offline Vault</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      URL.revokeObjectURL(previewOffline.blobUrl);
                      setPreviewOffline(null);
                    }}
                    className="h-9 px-3.5 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-bold cursor-pointer"
                  >
                    Close
                  </button>
                </div>
                <div className="flex-1 rounded-2xl overflow-hidden bg-black flex items-center justify-center">
                  {previewOffline.item.kind === 'video' ? (
                    <video src={previewOffline.blobUrl} controls autoPlay className="w-full h-full max-h-[82vh]" />
                  ) : (
                    <iframe
                      src={previewOffline.blobUrl}
                      title={previewOffline.item.title}
                      className="w-full h-full min-h-[75vh] bg-white"
                    />
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* 3. PARENT PROGRESS REPORT SHARING (TEACHER & ADMIN ONLY) */}
        {section === 'parent' && isStaff && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex-1 min-w-0">
                <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">
                  Select Student to Share Report With Parents
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={studentSearch}
                    onChange={(e) => setStudentSearch(e.target.value)}
                    placeholder="Filter by name or class..."
                    className="h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-100 outline-none focus:border-violet-400 sm:w-48"
                  />
                  <select
                    value={selectedStudentId}
                    onChange={(e) => setSelectedStudentId(e.target.value)}
                    className="flex-1 h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 outline-none focus:border-violet-400"
                  >
                    {filteredStudents.length === 0 ? (
                      <option value="">No student activity records yet</option>
                    ) : (
                      filteredStudents.map((s) => (
                        <option key={s.userId} value={s.userId}>
                          {s.studentName}
                          {s.classLevel ? ` (${s.classLevel})` : ''} · {s.classesJoined} classes · {s.testsTaken} tests
                          {s.hasShareLink ? ' · Shared' : ''}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              </div>
            </div>

            {loadingStudentReport ? (
              <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-500">
                <Loader2 className="w-4 h-4 animate-spin text-violet-500" />
                <span>Loading student report...</span>
              </div>
            ) : studentDirectory.length === 0 ? (
              <div className="py-8 px-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-dashed border-slate-300 dark:border-slate-700 text-center">
                <Share2 className="w-7 h-7 text-slate-400 mx-auto mb-2" />
                <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  No student reports available yet
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Once students join a live class or take a test, you can select them here and share their report with parents.
                </p>
              </div>
            ) : report ? (
              <>
                <div className="p-4 rounded-2xl bg-gradient-to-br from-slate-50 to-violet-50/60 dark:from-slate-800/70 dark:to-violet-950/30 border border-violet-200/70 dark:border-violet-800/40 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[10px] font-extrabold uppercase tracking-wider text-violet-600 dark:text-violet-400">
                        Live Parent Progress Card · Staff Only
                      </p>
                      <h4 className="text-base font-black text-slate-900 dark:text-white">
                        {report.studentName}
                        {report.classLevel ? ` · ${report.classLevel}` : ''}
                      </h4>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleGenerateShareLink}
                        disabled={sharing}
                        className="h-9 px-3.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        {sharing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : copiedKey === 'link' ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
                        <span>{copiedKey === 'link' ? 'Link Copied' : 'Create Share Link'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => exportParentReportPdf(report)}
                        className="h-9 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <FileDown className="w-3.5 h-3.5" />
                        <span>Export PDF</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleCopySummary}
                        className="h-9 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5 cursor-pointer hover:border-violet-400"
                      >
                        {copiedKey === 'summary' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>Copy Summary</span>
                      </button>
                    </div>
                  </div>

                  {shareUrl && (
                    <div className="flex items-center gap-2 p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-violet-200/70 dark:border-violet-800/40 text-xs">
                      <input
                        type="text"
                        readOnly
                        value={shareUrl}
                        className="flex-1 bg-transparent text-slate-700 dark:text-slate-200 text-[11px] font-medium outline-none min-w-0"
                      />
                      <a
                        href={shareUrl}
                        className="text-violet-600 dark:text-violet-400 inline-flex items-center gap-1 font-bold shrink-0"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>View</span>
                      </a>
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="p-2.5 rounded-xl bg-white/90 dark:bg-slate-900/70 border border-slate-200/60 dark:border-slate-800 text-center">
                      <p className="text-[10px] font-bold text-slate-500">Attendance</p>
                      <p className="text-sm font-black text-slate-900 dark:text-white tabular-nums mt-0.5">
                        {report.attendance.attendancePct}%
                      </p>
                      <p className="text-[10px] text-slate-400 tabular-nums">{report.attendance.classesJoined} classes</p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-white/90 dark:bg-slate-900/70 border border-slate-200/60 dark:border-slate-800 text-center">
                      <p className="text-[10px] font-bold text-slate-500">Test Avg</p>
                      <p className="text-sm font-black text-slate-900 dark:text-white tabular-nums mt-0.5">
                        {report.tests.avgPercentage}%
                      </p>
                      <p className="text-[10px] text-slate-400 tabular-nums">
                        {report.tests.testsTaken} tests
                        {typeof report.tests.overallClassAvgPercentage === 'number' && report.tests.testsTaken > 0
                          ? ` · Class ${report.tests.overallClassAvgPercentage}%`
                          : ''}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-white/90 dark:bg-slate-900/70 border border-slate-200/60 dark:border-slate-800 text-center">
                      <p className="text-[10px] font-bold text-slate-500">Streak / XP</p>
                      <p className="text-sm font-black text-slate-900 dark:text-white tabular-nums mt-0.5">
                        {report.engagement.streakDays}d
                      </p>
                      <p className="text-[10px] text-slate-400 tabular-nums">{report.engagement.xp} XP</p>
                    </div>
                  </div>

                  {/* Teacher-to-Parent Remarks */}
                  <div className="pt-2 space-y-1.5">
                    <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                      Remark for Parents
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={remarkDraft}
                        onChange={(e) => setRemarkDraft(e.target.value)}
                        placeholder={report.teacherRemark?.remark || 'Add a short note shown on the parent report...'}
                        className="flex-1 h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs"
                      />
                      <button
                        type="button"
                        disabled={savingRemark || !remarkDraft.trim()}
                        onClick={async () => {
                          setSavingRemark(true);
                          try {
                            const tok = await resolveStaffAuthToken();
                            const saved = await saveParentReportRemark(report.userId, remarkDraft.trim(), tok);
                            if (saved) {
                              setReport((prev) => (prev ? { ...prev, teacherRemark: saved } : prev));
                              setRemarkDraft('');
                              flashNotice('Parent remark saved!');
                            }
                          } finally {
                            setSavingRemark(false);
                          }
                        }}
                        className="h-9 px-3 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white text-[11px] font-bold cursor-pointer shrink-0"
                      >
                        {savingRemark ? 'Saving...' : 'Save Note'}
                      </button>
                    </div>
                    {report.teacherRemark && (
                      <p className="text-[11px] text-slate-600 dark:text-slate-300">
                        Current: <span className="font-semibold">{report.teacherRemark.remark}</span> — {report.teacherRemark.authorName}
                      </p>
                    )}
                  </div>
                </div>

                {report.tests.recentScores.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
                      Recent Test Results & Ranks
                    </p>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-2xl border border-slate-200/70 dark:border-slate-800 overflow-hidden">
                      {report.tests.recentScores.slice(0, 6).map((s) => (
                        <div key={s.quizId} className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                            {s.quizTitle}
                          </span>
                          <div className="flex items-center gap-2 shrink-0 tabular-nums">
                            {s.rank && (
                              <span className="px-2 py-0.5 rounded-md bg-violet-100 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300 text-[10px] font-bold">
                                #{s.rank}/{s.totalParticipants}
                              </span>
                            )}
                            <span className="font-extrabold text-slate-900 dark:text-white">
                              {s.score}/{s.total} ({s.percentage}%)
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : null}
          </div>
        )}

        {/* 4. TEACHER / ADMIN ATTENDANCE REPORT & CSV EXPORT */}
        {section === 'reports' && isStaff && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Real join & duration tracking across {attendanceList.length} live class{attendanceList.length === 1 ? '' : 'es'}
              </p>
              <button
                type="button"
                disabled={attendanceList.length === 0}
                onClick={() => exportAttendanceCsv(attendanceList)}
                className="h-8 px-3 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export CSV</span>
              </button>
            </div>

            {attendanceList.length === 0 ? (
              <div className="py-8 px-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-dashed border-slate-300 dark:border-slate-700 text-center">
                <Users className="w-7 h-7 text-slate-400 mx-auto mb-2" />
                <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  No live class attendance logged yet
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Attendance is recorded automatically whenever students join a live class.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {attendanceList.slice(0, 6).map((cls) => (
                  <div
                    key={cls.classId}
                    className="rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden"
                  >
                    <div className="px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800/70 flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                          {cls.classTitle}
                        </p>
                        <p className="text-[10px] text-slate-500 truncate">
                          {cls.subjectName} · {cls.teacherName}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 text-[11px] font-bold tabular-nums">
                        <span className="text-emerald-600 dark:text-emerald-400">
                          {cls.presentCount}/{cls.totalStudents} present
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                          <Clock className="w-3 h-3" />
                          {Math.round(cls.avgDurationSeconds / 60)}m avg
                        </span>
                      </div>
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-48 overflow-y-auto">
                      {cls.records.map((r) => (
                        <div key={r.userId} className="px-3.5 py-2 flex items-center justify-between gap-2 text-xs">
                          <span className="font-medium text-slate-800 dark:text-slate-200 truncate">{r.userName}</span>
                          <div className="flex items-center gap-2 shrink-0 tabular-nums">
                            <span className="text-[11px] text-slate-500">
                              {Math.max(1, Math.round((r.durationSeconds || 0) / 60))}m
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold capitalize ${
                                r.status === 'present'
                                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                  : r.status === 'partial'
                                    ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                              }`}
                            >
                              {r.status}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
