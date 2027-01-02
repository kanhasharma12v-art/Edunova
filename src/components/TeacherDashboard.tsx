import React, { useState } from 'react';
import {
  CheckCircle,
  Video,
  FileText,
  AlertCircle,
  TrendingUp,
  Calendar,
  Check,
  Radio,
  Bell,
  Users,
  BookOpen,
  BarChart3,
  User,
  LogOut,
  Play,
  HelpCircle,
  LayoutGrid,
} from 'lucide-react';
import {
  Doubt,
  LiveClass,
  StudyMaterial,
  NotificationItem,
  TeacherAssignment,
} from '../types';
import { useAuth } from '../context/AuthContext';
import { EmptyState } from '../design-system';
import { normalizeClassLevel } from '../lib/constants';
import { EngagementAnalyticsPanel } from './EngagementAnalyticsPanel';
import { StudyOpsHub } from './StudyOpsHub';
import { InstituteAndPlannerHub } from './InstituteAndPlannerHub';

type TeacherSection =
  | 'overview'
  | 'doubts'
  | 'live'
  | 'schedule'
  | 'recordings'
  | 'attendance'
  | 'materials'
  | 'progress'
  | 'notifications'
  | 'profile';

interface TeacherDashboardProps {
  doubts: Doubt[];
  liveClasses?: LiveClass[];
  materials?: StudyMaterial[];
  notifications?: NotificationItem[];
  activeAssignment: TeacherAssignment;
  onOpenDoubt: (doubt: Doubt) => void;
  onSolveDoubt: (doubt: Doubt) => void;
  onAcceptDoubt?: (doubt: Doubt) => Promise<void>;
  onNavigateTab: (tab: 'home' | 'learn' | 'live' | 'doubts' | 'ai' | 'profile') => void;
  onOpenNotifications?: () => void;
}

export const TeacherDashboard: React.FC<TeacherDashboardProps> = ({
  doubts,
  liveClasses = [],
  materials = [],
  notifications = [],
  activeAssignment,
  onOpenDoubt,
  onSolveDoubt,
  onAcceptDoubt,
  onNavigateTab,
  onOpenNotifications,
}) => {
  const { currentUser, userProfile, teacherAssignments, selectAssignment, openClassPicker, signOut, sessionToken } = useAuth();
  const [section, setSection] = useState<TeacherSection>('overview');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'solving' | 'solved'>('all');
  const [switching, setSwitching] = useState(false);

  const rawPerms = activeAssignment?.permissions;
  const perms = {
    canManageDoubts: rawPerms?.canManageDoubts ?? true,
    canScheduleClasses: rawPerms?.canScheduleClasses ?? true,
    canStartLive: rawPerms?.canStartLive ?? true,
    canManageMaterials: rawPerms?.canManageMaterials ?? true,
    canViewAttendance: rawPerms?.canViewAttendance ?? true,
    canViewProgress: rawPerms?.canViewProgress ?? true,
    canManageRecordings: rawPerms?.canManageRecordings ?? true,
  };
  const subjectName = activeAssignment?.subjectName || 'Subject';
  const subjectIdLower = (activeAssignment?.subjectId || '').toLowerCase();
  const subjectNameLower = subjectName.toLowerCase();
  const classLevel = activeAssignment?.classLevel || '';
  const classLevelNorm = normalizeClassLevel(classLevel);
  const stream = activeAssignment?.stream || '';
  const batchId = activeAssignment?.batchId || '';

  // Defensive UI scoping (backend strictly enforces authorization)
  const scopedDoubts = doubts.filter(
    (d) =>
      (d.subjectId || '').toLowerCase() === subjectIdLower &&
      (!d.classLevel || normalizeClassLevel(d.classLevel) === classLevelNorm)
  );
  const scopedClasses = liveClasses.filter(
    (c) =>
      (c.subjectId || '').toLowerCase() === subjectIdLower &&
      normalizeClassLevel(c.classLevel) === classLevelNorm
  );
  const scopedRecordings = scopedClasses.filter((c) => c.status === 'AVAILABLE' || Boolean(c.recordingUrl));
  const scopedMaterials = materials.filter(
    (m) => (m.subject || '').toLowerCase() === subjectNameLower
  );
  const todayStr = new Date().toISOString().split('T')[0];

  const pendingDoubts = scopedDoubts.filter((d) => d.status === 'pending');
  const solvedDoubts = scopedDoubts.filter((d) => d.status === 'solved');
  const todaysClasses = scopedClasses.filter((c) => c.scheduledDate === todayStr && c.status !== 'CANCELLED');
  const upcomingClasses = scopedClasses.filter((c) => c.status === 'SCHEDULED');
  const activeLiveClasses = scopedClasses.filter((c) => c.status === 'LIVE');
  const unreadNotifs = notifications.filter((n) => !n.read).length;

  const filteredDoubts = scopedDoubts.filter((d) => {
    if (statusFilter === 'pending') return d.status === 'pending';
    if (statusFilter === 'solving') return d.status === 'accepted' || d.status === 'solving';
    if (statusFilter === 'solved') return d.status === 'solved';
    return true;
  });

  const handleAssignmentSwitch = async (id: string) => {
    if (id === activeAssignment.id || switching) return;
    setSwitching(true);
    try {
      await selectAssignment(id);
      setSection('overview');
    } finally {
      setSwitching(false);
    }
  };

  const navItems: Array<{ id: TeacherSection; label: string; icon: React.ReactNode; show: boolean }> = [
    { id: 'overview', label: 'Overview', icon: <TrendingUp className="w-3.5 h-3.5" />, show: true },
    { id: 'doubts', label: 'Doubts', icon: <HelpCircle className="w-3.5 h-3.5" />, show: perms.canManageDoubts },
    { id: 'live', label: 'Live Classes', icon: <Radio className="w-3.5 h-3.5" />, show: perms.canStartLive || perms.canScheduleClasses },
    { id: 'schedule', label: 'Schedule', icon: <Calendar className="w-3.5 h-3.5" />, show: perms.canScheduleClasses },
    { id: 'recordings', label: 'Recordings', icon: <Video className="w-3.5 h-3.5" />, show: perms.canManageRecordings },
    { id: 'attendance', label: 'Attendance', icon: <Users className="w-3.5 h-3.5" />, show: perms.canViewAttendance },
    { id: 'materials', label: 'Materials', icon: <BookOpen className="w-3.5 h-3.5" />, show: perms.canManageMaterials },
    { id: 'progress', label: 'Progress', icon: <BarChart3 className="w-3.5 h-3.5" />, show: perms.canViewProgress },
    { id: 'notifications', label: `Alerts${unreadNotifs > 0 ? ` (${unreadNotifs})` : ''}`, icon: <Bell className="w-3.5 h-3.5" />, show: true },
    { id: 'profile', label: 'Assignment', icon: <User className="w-3.5 h-3.5" />, show: true },
  ];

  const resolutionRate =
    scopedDoubts.length > 0 ? Math.round((solvedDoubts.length / scopedDoubts.length) * 100) : 100;

  return (
    <div className="space-y-5 sm:space-y-6 pb-6 lg:pb-8 animate-slide-up">
      {/* Top-of-Home Quick Class Switcher Bar (when assigned multiple classes) */}
      {teacherAssignments.length > 1 && (
        <div className="glass-panel rounded-2xl px-3 py-2 flex items-center justify-between gap-2 overflow-x-auto no-scrollbar">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 px-1.5 whitespace-nowrap shrink-0">
              Switch Class
            </span>
            {teacherAssignments.map((a) => {
              const isCurrent = a.id === activeAssignment.id;
              return (
                <button
                  key={a.id}
                  type="button"
                  disabled={switching}
                  onClick={() => handleAssignmentSwitch(a.id)}
                  className={`h-8 px-3 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 press-spring ${
                    isCurrent
                      ? 'btn-edunova'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800/70'
                  }`}
                >
                  {a.classLevel}
                  {teacherAssignments.some((other) => other.classLevel === a.classLevel && other.id !== a.id)
                    ? ` · ${a.subjectName}`
                    : ''}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={openClassPicker}
            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800/70 transition-colors cursor-pointer whitespace-nowrap shrink-0 press-spring"
            title="Open full Class Picker"
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">All Classes</span>
          </button>
        </div>
      )}

      {/* Luminous Frosted Faculty Header + Connected Actions */}
      <section className="glass-panel rounded-3xl overflow-hidden">
        <div className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <p className="text-xs font-bold text-[#5b18e8] dark:text-violet-300">
              {classLevel} • {stream} • {batchId}
            </p>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white truncate">
              {subjectName} Workspace
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {activeAssignment.teacherName || userProfile?.displayName} · {activeAssignment.roleType}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {perms.canStartLive && (
              <button
                type="button"
                onClick={() => onNavigateTab('live')}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl btn-edunova text-xs font-semibold cursor-pointer whitespace-nowrap press-spring"
              >
                <Radio className="w-3.5 h-3.5" />
                <span>Start Live</span>
              </button>
            )}
            {perms.canScheduleClasses && (
              <button
                type="button"
                onClick={() => onNavigateTab('live')}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl glass-subtle text-slate-700 dark:text-violet-100 hover:border-violet-400/70 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap press-spring"
              >
                <Calendar className="w-3.5 h-3.5" />
                <span>Schedule</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => (onOpenNotifications ? onOpenNotifications() : setSection('notifications'))}
              className="relative w-9 h-9 flex items-center justify-center rounded-xl glass-subtle text-slate-600 dark:text-violet-100 hover:text-[#5b18e8] dark:hover:text-violet-300 transition-colors cursor-pointer press-spring"
              title="Alerts"
              aria-label="Open faculty alerts"
            >
              <Bell className="w-4 h-4" />
              {unreadNotifs > 0 && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-rose-500" />
              )}
            </button>
          </div>
        </div>

        {/* Hairline-divided KPI Strip */}
        <div className="border-t border-slate-200/60 dark:border-indigo-300/12 grid grid-cols-3 sm:grid-cols-6 divide-x divide-y sm:divide-y-0 divide-slate-200/60 dark:divide-indigo-300/12 tabular-nums">
          <div className="p-3.5 sm:p-4">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Pending</div>
            <div className="text-xl font-extrabold text-amber-700 dark:text-amber-400 mt-0.5">{pendingDoubts.length}</div>
          </div>
          <div className="p-3.5 sm:p-4">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Today</div>
            <div className="text-xl font-extrabold text-slate-900 dark:text-white mt-0.5">{todaysClasses.length}</div>
          </div>
          <div className="p-3.5 sm:p-4">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Upcoming</div>
            <div className="text-xl font-extrabold text-slate-900 dark:text-white mt-0.5">{upcomingClasses.length}</div>
          </div>
          <div className="p-3.5 sm:p-4">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Live Now</div>
            <div className="text-xl font-extrabold text-rose-600 dark:text-rose-400 mt-0.5">{activeLiveClasses.length}</div>
          </div>
          <div className="p-3.5 sm:p-4">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Solved</div>
            <div className="text-xl font-extrabold text-emerald-700 dark:text-emerald-400 mt-0.5">{solvedDoubts.length}</div>
          </div>
          <div className="p-3.5 sm:p-4">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Recordings</div>
            <div className="text-xl font-extrabold text-slate-900 dark:text-white mt-0.5">{scopedRecordings.length}</div>
          </div>
        </div>
      </section>

      {/* Clean Underline Navigation Tabs */}
      <nav className="flex items-center gap-4 overflow-x-auto no-scrollbar border-b border-slate-200/70 dark:border-indigo-300/15 px-1">
        {navItems
          .filter((item) => item.show)
          .map((item) => {
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`pb-2.5 pt-1 text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
                  active
                    ? 'border-blue-600 dark:border-sky-400 text-blue-700 dark:text-sky-300'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
      </nav>

      {/* Section: Overview / Doubts */}
      {(section === 'overview' || section === 'doubts') && perms.canManageDoubts && (
        <section className="space-y-4">
          {pendingDoubts.length > 0 && section === 'overview' && (
            <div className="rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/20 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <AlertCircle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
                <div>
                  <h3 className="text-xs font-bold text-amber-950 dark:text-amber-200 tabular-nums">
                    {pendingDoubts.length} {subjectName} doubt{pendingDoubts.length === 1 ? '' : 's'} awaiting response
                  </h3>
                  <p className="text-xs text-amber-800 dark:text-amber-300/80">
                    Latest from {pendingDoubts[0].studentName} · {pendingDoubts[0].chapterTitle}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onSolveDoubt(pendingDoubts[0])}
                className="inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <Video className="w-3.5 h-3.5" />
                <span>Solve Latest</span>
              </button>
            </div>
          )}

          <div className="flex items-center justify-between flex-wrap gap-2">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white tabular-nums">
              {subjectName} Student Doubts ({filteredDoubts.length})
            </h2>

            <div className="flex items-center gap-1 text-xs">
              {(['all', 'pending', 'solving', 'solved'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1.5 rounded-lg font-semibold capitalize cursor-pointer transition ${
                    statusFilter === st
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {filteredDoubts.length === 0 ? (
            <EmptyState
              icon={<CheckCircle className="w-7 h-7 text-emerald-600" />}
              title={`No ${subjectName} doubts here`}
              description={`Questions from ${classLevel} (${batchId}) students in ${subjectName} will appear automatically.`}
            />
          ) : (
            <div className="glass-panel rounded-2xl overflow-hidden divide-y divide-slate-200/60 dark:divide-indigo-300/12">
              {filteredDoubts.map((doubt) => {
                const isPending = doubt.status === 'pending';
                const isSolved = doubt.status === 'solved';
                return (
                  <div key={doubt.id} className="p-4 sm:p-5 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">{doubt.studentName}</span>
                          {' · '}
                          {doubt.classLevel || classLevel}
                          {' · '}
                          {doubt.chapterTitle}
                        </div>
                      </div>
                      <span
                        className={`text-[11px] font-semibold capitalize shrink-0 ${
                          isSolved
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : isPending
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-sky-700 dark:text-sky-400'
                        }`}
                      >
                        {doubt.status}
                      </span>
                    </div>

                    <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
                      {doubt.questionText}
                    </p>

                    <div className="flex items-center justify-between gap-3 pt-1 flex-wrap">
                      <span className="text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                        {new Date(doubt.createdAt).toLocaleString()}
                      </span>
                      <div className="flex items-center gap-2">
                        {isPending && onAcceptDoubt && (
                          <button
                            type="button"
                            onClick={() => onAcceptDoubt(doubt)}
                            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-xs font-semibold hover:bg-amber-50 dark:hover:bg-amber-950/30 transition cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Accept</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenDoubt(doubt)}
                          className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
                        >
                          Inspect
                        </button>
                        <button
                          type="button"
                          onClick={() => onSolveDoubt(doubt)}
                          className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-semibold transition cursor-pointer"
                        >
                          {isSolved ? <CheckCircle className="w-3.5 h-3.5" /> : <Video className="w-3.5 h-3.5" />}
                          <span>{isSolved ? 'Edit Solution' : 'Solve'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Section: Live / Schedule */}
      {(section === 'live' || section === 'schedule') && (
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              {subjectName} {section === 'live' ? 'Live Classes' : 'Schedule'} · {classLevel}
            </h2>
            <button
              type="button"
              onClick={() => onNavigateTab('live')}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>Manage & Schedule</span>
            </button>
          </div>
          {scopedClasses.length === 0 ? (
            <EmptyState
              icon={<Radio className="w-7 h-7 text-slate-400" />}
              title={`No ${subjectName} classes scheduled`}
              description={`Schedule a class for ${classLevel} (${stream}) · ${batchId}.`}
            />
          ) : (
            <div className="glass-panel rounded-2xl overflow-hidden divide-y divide-slate-200/60 dark:divide-indigo-300/12">
              {scopedClasses.map((cls) => (
                <div key={cls.id} className="p-4 flex items-center justify-between gap-3">
                  <div>
                    <h4 className="font-semibold text-sm text-slate-900 dark:text-white">{cls.title}</h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                      {cls.scheduledDate} · {cls.expectedDurationMinutes} mins · {cls.classLevel} ({cls.batchId})
                    </p>
                  </div>
                  <span
                    className={`text-xs font-semibold capitalize ${
                      cls.status === 'LIVE'
                        ? 'text-rose-600 dark:text-rose-400'
                        : cls.status === 'SCHEDULED'
                        ? 'text-sky-700 dark:text-sky-400'
                        : 'text-emerald-700 dark:text-emerald-400'
                    }`}
                  >
                    {(cls.status || '').toLowerCase()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Section: Recordings */}
      {section === 'recordings' && perms.canManageRecordings && (
        <section className="space-y-3">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">{subjectName} Recordings</h2>
          {scopedRecordings.length === 0 ? (
            <EmptyState
              icon={<Video className="w-7 h-7 text-slate-400" />}
              title={`No ${subjectName} recordings yet`}
              description="Finished live class recordings and AI notes appear here automatically."
            />
          ) : (
            <div className="glass-panel rounded-2xl overflow-hidden divide-y divide-slate-200/60 dark:divide-indigo-300/12">
              {scopedRecordings.map((rec) => (
                <div key={rec.id} className="p-4 flex items-center justify-between gap-3">
                  <div>
                    <h4 className="font-semibold text-sm text-slate-900 dark:text-white">{rec.title}</h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                      {rec.scheduledDate} · {rec.classLevel}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigateTab('live')}
                    className="inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Open Replay</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Section: Attendance */}
      {section === 'attendance' && perms.canViewAttendance && (
        <div className="glass-panel rounded-2xl p-5 space-y-2">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">{subjectName} Attendance</h2>
          <p className="text-xs text-slate-600 dark:text-slate-300 tabular-nums">
            Cohort: <strong>{classLevel} ({stream}) · {batchId}</strong> · Sessions tracked:{' '}
            <strong>{scopedClasses.length}</strong>
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Student join times and attendance logs are captured automatically inside each live session.
          </p>
        </div>
      )}

      {/* Section: Materials */}
      {section === 'materials' && perms.canManageMaterials && (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">{subjectName} Teaching Materials</h2>
            <button
              type="button"
              onClick={() => onNavigateTab('learn')}
              className="h-8 px-3 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
            >
              Open Materials
            </button>
          </div>
          {scopedMaterials.length === 0 ? (
            <EmptyState
              icon={<FileText className="w-7 h-7 text-slate-400" />}
              title={`No ${subjectName} materials uploaded`}
              description="Upload notes, formulas, or diagrams for your students."
            />
          ) : (
            <div className="glass-panel rounded-2xl overflow-hidden divide-y divide-slate-200/60 dark:divide-indigo-300/12">
              {scopedMaterials.map((m) => (
                <div key={m.id} className="p-4 flex items-center justify-between gap-3">
                  <div>
                    <h4 className="font-semibold text-sm text-slate-900 dark:text-white">{m.title}</h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {m.chapter} · <span className="capitalize">{m.type}</span>
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Section: Progress */}
      {section === 'progress' && perms.canViewProgress && (
        <div className="glass-panel rounded-2xl grid grid-cols-3 divide-x divide-slate-200/60 dark:divide-indigo-300/12 tabular-nums">
          <div className="p-5">
            <div className="text-xs text-slate-500 dark:text-slate-400">Total Doubts</div>
            <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1">{scopedDoubts.length}</div>
          </div>
          <div className="p-5">
            <div className="text-xs text-slate-500 dark:text-slate-400">Resolved Rate</div>
            <div className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 mt-1">{resolutionRate}%</div>
          </div>
          <div className="p-5">
            <div className="text-xs text-slate-500 dark:text-slate-400">Live Sessions</div>
            <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1">{scopedClasses.length}</div>
          </div>
        </div>
      )}

      {/* Section: Notifications */}
      {section === 'notifications' && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">{subjectName} Alerts</h2>
            {onOpenNotifications && (
              <button
                type="button"
                onClick={onOpenNotifications}
                className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
              >
                Open Alerts Panel
              </button>
            )}
          </div>
          {notifications.length === 0 ? (
            <EmptyState
              icon={<Bell className="w-7 h-7 text-slate-400" />}
              title="No notifications yet"
              description="Targeted updates for your assigned class will appear here."
            />
          ) : (
            <div className="glass-panel rounded-2xl overflow-hidden divide-y divide-slate-200/60 dark:divide-indigo-300/12">
              {notifications.slice(0, 20).map((n) => (
                <div key={n.id} className="p-4 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900 dark:text-white">{n.title}</span>
                    <span className="text-[11px] text-slate-400 tabular-nums">
                      {new Date(n.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-400">{n.message}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Section: Profile & Class Switch */}
      {section === 'profile' && (
        <div className="glass-panel rounded-2xl p-5 space-y-4 text-xs">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">Active Assignment</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 dark:divide-slate-800 border-y border-slate-100 dark:border-slate-800">
            <div className="py-3 sm:pr-4 space-y-1">
              <span className="text-slate-500 dark:text-slate-400">Faculty Name</span>
              <p className="font-semibold text-sm text-slate-900 dark:text-white">{activeAssignment.teacherName}</p>
              <p className="text-slate-500 dark:text-slate-400">{activeAssignment.teacherEmail}</p>
            </div>
            <div className="py-3 sm:pl-4 space-y-1">
              <span className="text-slate-500 dark:text-slate-400">Assigned Scope</span>
              <p className="font-semibold text-sm text-emerald-700 dark:text-emerald-400">{subjectName}</p>
              <p className="text-slate-600 dark:text-slate-300">
                {classLevel} · {stream} · {batchId}
              </p>
            </div>
          </div>

          {teacherAssignments.length > 1 && (
            <div className="space-y-2">
              <p className="font-semibold text-slate-700 dark:text-slate-300">Switch Class</p>
              <div className="flex flex-wrap gap-2">
                {teacherAssignments.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => handleAssignmentSwitch(a.id)}
                    className={`h-8 px-3 rounded-lg font-semibold transition cursor-pointer ${
                      a.id === activeAssignment.id
                        ? 'bg-emerald-700 text-white'
                        : 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {a.classLevel} ({a.subjectName})
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="pt-1 flex items-center gap-2">
            {teacherAssignments.length > 1 && (
              <button
                type="button"
                onClick={openClassPicker}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-semibold cursor-pointer"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>Open Class Picker</span>
              </button>
            )}
            <button
              type="button"
              onClick={signOut}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 font-semibold hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      )}

      {/* Teacher Attendance Reports, Test Analytics & Offline Vault */}
      <EngagementAnalyticsPanel
        userId={currentUser?.uid || userProfile?.id || activeAssignment.teacherName || 'teacher'}
        userName={activeAssignment.teacherName || userProfile?.displayName || 'Faculty'}
        classLevel={classLevel}
        role="teacher"
        defaultSection="reports"
      />

      <StudyOpsHub
        userId={currentUser?.uid || userProfile?.id || 'teacher'}
        role="teacher"
        classLevel={classLevel}
        sessionToken={sessionToken}
      />

      <InstituteAndPlannerHub
        userId={currentUser?.uid || userProfile?.id || 'teacher'}
        role="teacher"
        sessionToken={sessionToken}
      />
    </div>
  );
};
