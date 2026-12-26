import React, { useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  GraduationCap,
  HelpCircle,
  Lock,
  LogOut,
  Radio,
  Sun,
  Moon,
  Loader2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { Doubt, LiveClass, TeacherAssignment } from '../types';
import { normalizeClassLevel } from '../lib/constants';

const ALL_CLASSES = ['Class 9', 'Class 10', 'Class 11', 'Class 12'] as const;

interface TeacherClassPickerPageProps {
  doubts?: Doubt[];
  liveClasses?: LiveClass[];
  onPicked?: () => void;
}

export const TeacherClassPickerPage: React.FC<TeacherClassPickerPageProps> = ({
  doubts = [],
  liveClasses = [],
  onPicked,
}) => {
  const { userProfile, teacherAssignments, activeAssignment, selectAssignment, signOut } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const [selectingId, setSelectingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleChoose = async (assignment: TeacherAssignment) => {
    setErrorMsg(null);
    setSelectingId(assignment.id);
    try {
      const res = await selectAssignment(assignment.id);
      if (res.success) {
        onPicked?.();
      } else {
        setErrorMsg(res.error || 'Could not open this class portal.');
      }
    } finally {
      setSelectingId(null);
    }
  };

  // Group assignments by classLevel (supporting multiple subjects/batches per class cleanly)
  const assignmentsByClass = new Map<string, TeacherAssignment[]>();
  for (const cls of ALL_CLASSES) {
    assignmentsByClass.set(
      cls,
      teacherAssignments.filter((a) => (a.classLevel || '').toLowerCase() === cls.toLowerCase())
    );
  }
  const extraAssignments = teacherAssignments.filter(
    (a) => !ALL_CLASSES.some((c) => c.toLowerCase() === (a.classLevel || '').toLowerCase())
  );

  const teacherName =
    activeAssignment?.teacherName || teacherAssignments[0]?.teacherName || userProfile?.displayName || 'Educator';
  const assignedSubjects = Array.from(new Set(teacherAssignments.map((a) => a.subjectName))).join(', ');

  return (
    <div className="min-h-screen edunova-canvas text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Frosted Glass Top Bar */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#080f20]/95 backdrop-blur-md border-b border-slate-200/80 dark:border-indigo-300/18 shadow-xs">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl hero-edunova text-white flex items-center justify-center">
              <GraduationCap className="w-5 h-5" />
            </div>
            <span className="font-extrabold text-[17px] tracking-tight bg-gradient-to-r from-slate-900 via-blue-900 to-indigo-800 dark:from-white dark:via-sky-200 dark:to-violet-200 bg-clip-text text-transparent whitespace-nowrap">
              EduNova
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={toggleTheme}
              className="w-9 h-9 flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
              title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={signOut}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
        <div className="space-y-2 mb-8">
          <p className="text-xs font-semibold uppercase tracking-widest text-emerald-700 dark:text-emerald-400">
            Faculty Workspace · {assignedSubjects || 'Assigned Classes'}
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
            Welcome, {teacherName}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-xl">
            Select a class below to open its dedicated doubts, live classes, schedule, recordings, and teaching materials. You can switch classes anytime from the top of your dashboard or inside Profile.
          </p>
        </div>

        {errorMsg && (
          <div className="mb-6 p-3.5 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-xs font-medium text-rose-800 dark:text-rose-200">
            {errorMsg}
          </div>
        )}

        {/* Class 9, 10, 11, 12 Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {ALL_CLASSES.map((classLabel) => {
            const list = assignmentsByClass.get(classLabel) || [];
            const isAssigned = list.length > 0;
            const primary = list[0];
            const classNumber = classLabel.replace('Class ', '');

            if (!isAssigned) {
              return (
                <div
                  key={classLabel}
                  className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-5 flex items-center justify-between opacity-70"
                >
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center font-bold text-lg tabular-nums">
                      {classNumber}
                    </div>
                    <div>
                      <h2 className="text-base font-semibold text-slate-500 dark:text-slate-400">{classLabel}</h2>
                      <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">Not assigned to your code</p>
                    </div>
                  </div>
                  <Lock className="w-4 h-4 text-slate-400 shrink-0" />
                </div>
              );
            }

            // If multiple subjects/batches exist for this same class, render each as selectable action inside one clean card
            const pendingCount = doubts.filter(
              (d) =>
                d.status === 'pending' &&
                (!d.classLevel || normalizeClassLevel(d.classLevel) === normalizeClassLevel(classLabel)) &&
                list.some((a) => (a.subjectId || '').toLowerCase() === (d.subjectId || '').toLowerCase())
            ).length;
            const activeClassesCount = liveClasses.filter(
              (c) =>
                (c.status === 'SCHEDULED' || c.status === 'LIVE') &&
                normalizeClassLevel(c.classLevel) === normalizeClassLevel(classLabel) &&
                list.some((a) => (a.subjectId || '').toLowerCase() === (c.subjectId || '').toLowerCase())
            ).length;

            if (list.length === 1 && primary) {
              const isBusy = selectingId === primary.id;
              return (
                <button
                  key={classLabel}
                  type="button"
                  disabled={Boolean(selectingId)}
                  onClick={() => handleChoose(primary)}
                  className="group glass-panel card-3d-hover text-left rounded-[26px] p-5 transition cursor-pointer disabled:opacity-60 flex flex-col justify-between gap-5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-4">
                      <div className="w-13 h-13 rounded-2xl hero-edunova text-white flex items-center justify-center font-extrabold text-xl tabular-nums shrink-0 group-hover:scale-105 transition-transform">
                        {classNumber}
                      </div>
                      <div>
                        <h2 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight">
                          {classLabel}
                        </h2>
                        <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mt-0.5">
                          {primary.subjectName} · {primary.stream} · {primary.batchId}
                        </p>
                      </div>
                    </div>

                    <div className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition shrink-0">
                      {isBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowRight className="w-4 h-4" />}
                    </div>
                  </div>

                  <div className="pt-3.5 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    <span className="inline-flex items-center gap-1.5">
                      <HelpCircle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                      <strong className="text-slate-900 dark:text-slate-200 font-semibold">{pendingCount}</strong> pending doubts
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Radio className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      <strong className="text-slate-900 dark:text-slate-200 font-semibold">{activeClassesCount}</strong> scheduled
                    </span>
                  </div>
                </button>
              );
            }

            return (
              <div
                key={classLabel}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f172a] p-5 space-y-3"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/70 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-300 flex items-center justify-center font-bold text-lg tabular-nums">
                    {classNumber}
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">{classLabel}</h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {list.length} assigned portals
                    </p>
                  </div>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {list.map((asgn) => {
                    const isBusy = selectingId === asgn.id;
                    return (
                      <button
                        key={asgn.id}
                        type="button"
                        disabled={Boolean(selectingId)}
                        onClick={() => handleChoose(asgn)}
                        className="w-full py-2.5 flex items-center justify-between text-left hover:text-emerald-700 dark:hover:text-emerald-400 transition cursor-pointer"
                      >
                        <div className="flex items-center gap-2 text-xs font-medium">
                          <BookOpen className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          <span className="font-semibold text-slate-900 dark:text-slate-100">{asgn.subjectName}</span>
                          <span className="text-slate-400">·</span>
                          <span className="text-slate-500 dark:text-slate-400">{asgn.stream} · {asgn.batchId}</span>
                        </div>
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600" />
                        ) : (
                          <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {extraAssignments.map((asgn) => (
            <button
              key={asgn.id}
              type="button"
              disabled={Boolean(selectingId)}
              onClick={() => handleChoose(asgn)}
              className="group text-left rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f172a] hover:border-emerald-600 p-5 transition cursor-pointer flex items-center justify-between"
            >
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">{asgn.classLevel}</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {asgn.subjectName} · {asgn.stream} · {asgn.batchId}
                </p>
              </div>
              <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-emerald-600" />
            </button>
          ))}
        </div>
      </main>
    </div>
  );
};
