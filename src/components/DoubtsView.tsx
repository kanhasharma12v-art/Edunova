import React, { useMemo, useState } from 'react';
import {
  HelpCircle,
  Plus,
  Search,
  Filter,
  CheckCircle,
  Clock,
  Video,
  FileText,
  ChevronRight,
  Sparkles,
  ArrowRight,
  Eye,
  Camera,
  Trash2,
  AlertTriangle,
} from 'lucide-react';
import { Doubt } from '../types';
import { useAuth } from '../context/AuthContext';
import { filterSubjectsForStudent, useManagedSubjects } from '../lib/subjectsStore';
import { useDebounce } from '../hooks/useDebounce';
import { PaginationControls } from './ui/ProductionUI';

interface DoubtsViewProps {
  doubts: Doubt[];
  onOpenAskDoubt: () => void;
  onOpenDoubt: (doubt: Doubt) => void;
  onSolveDoubt: (doubt: Doubt) => void;
  onDeleteDoubt?: (doubtId: string) => Promise<void> | void;
}

export const DoubtsView: React.FC<DoubtsViewProps> = ({
  doubts,
  onOpenAskDoubt,
  onOpenDoubt,
  onSolveDoubt,
  onDeleteDoubt,
}) => {
  const { role, userProfile, currentUser, activeAssignment } = useAuth();
  const isTeacher = role === 'teacher' || role === 'admin';
  const lockedSubjectId = role === 'teacher' ? activeAssignment?.subjectId || null : null;
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'solving' | 'solved'>('all');
  const [subjectFilter, setSubjectFilter] = useState<string>(lockedSubjectId || 'all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const debouncedSearch = useDebounce(searchQuery, 400);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const PAGE_SIZE = 10;
  const [deletingDoubtId, setDeletingDoubtId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const managedSubjects = useManagedSubjects();
  const visibleSubjects = useMemo(
    () =>
      isTeacher
        ? managedSubjects
        : filterSubjectsForStudent(managedSubjects, userProfile?.grade),
    [managedSubjects, isTeacher, userProfile?.grade]
  );

  const effectiveSubjectFilter = lockedSubjectId || subjectFilter;
  const activeStudentId = currentUser?.uid || userProfile?.id || '';

  const isMyDoubt = (d: Doubt) => {
    if (!activeStudentId) {
      return d.studentId === 'student-user' || d.studentId === 'student-demo-101';
    }
    return d.studentId === activeStudentId || (Boolean(userProfile?.id) && d.studentId === userProfile?.id);
  };

  const relevantDoubts = doubts.filter((d) => {
    if (d.adminDeleted || d.fullyDeletedAt) return false;
    // If student, do not show doubts they removed from their view
    if (!isTeacher && d.studentDeleted) {
      return false;
    }
    // If teacher (not admin), do not show doubts removed from teacher queue
    if (role === 'teacher' && d.teacherDeleted) {
      return false;
    }
    // Students can only view their own questions
    if (!isTeacher && !isMyDoubt(d)) {
      return false;
    }
    // Teachers strictly see ONLY doubts matching their assigned subject & class
    if (lockedSubjectId && d.subjectId.toLowerCase() !== lockedSubjectId.toLowerCase()) {
      return false;
    }
    if (statusFilter !== 'all') {
      if (statusFilter === 'solving') {
        if (d.status !== 'accepted' && d.status !== 'solving') return false;
      } else if (d.status !== statusFilter) {
        return false;
      }
    }
    if (effectiveSubjectFilter !== 'all' && d.subjectId !== effectiveSubjectFilter) {
      return false;
    }
    if (debouncedSearch.trim()) {
      const q = debouncedSearch.toLowerCase();
      return (
        d.questionText.toLowerCase().includes(q) ||
        d.chapterTitle.toLowerCase().includes(q) ||
        d.subjectName.toLowerCase().includes(q) ||
        (d.topicTitle && d.topicTitle.toLowerCase().includes(q))
      );
    }
    return true;
  });

  const totalPages = Math.max(1, Math.ceil(relevantDoubts.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedDoubts = relevantDoubts.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const ownDoubtsForCounts = doubts.filter((d) => {
    if (d.adminDeleted || d.fullyDeletedAt) return false;
    if (isTeacher) {
      if (role === 'teacher' && d.teacherDeleted) return false;
      return !lockedSubjectId || d.subjectId.toLowerCase() === lockedSubjectId.toLowerCase();
    }
    return !d.studentDeleted && isMyDoubt(d);
  });
  const pendingCount = ownDoubtsForCounts.filter((d) => d.status === 'pending').length;
  const solvedCount = ownDoubtsForCounts.filter((d) => d.status === 'solved').length;

  return (
    <div className="space-y-5 sm:space-y-6 pb-6 lg:pb-8 animate-slide-up">
      {/* Top Glass Header */}
      <section className="glass-panel rounded-3xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-[#5b18e8] dark:text-violet-300 mb-1">
              {lockedSubjectId ? `${activeAssignment?.subjectName} · ${activeAssignment?.classLevel}` : 'Doubt Desk'}
            </p>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              {isTeacher ? 'Faculty Doubt Queue' : 'Academic Doubts'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
              {isTeacher
                ? 'Questions waiting for step-by-step written or video explanations.'
                : 'Track your submitted doubts and watch verified teacher solutions.'}
            </p>
          </div>

          {!isTeacher && (
            <button
              type="button"
              onClick={onOpenAskDoubt}
              className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-xl btn-edunova text-white font-bold text-sm transition shrink-0 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
              <span>Ask Doubt</span>
            </button>
          )}
        </div>

        {/* Clean Real Summary Strip */}
        <div className="grid grid-cols-3 gap-2.5 sm:gap-3 tabular-nums">
          <div className="rounded-2xl bg-white/75 dark:bg-slate-900/60 border border-white/90 dark:border-slate-800 px-3.5 py-2.5">
            <div className="text-xs text-slate-500 dark:text-slate-400">Total</div>
            <div className="text-xl font-extrabold text-slate-900 dark:text-white">{ownDoubtsForCounts.length}</div>
          </div>
          <div className="rounded-2xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/40 px-3.5 py-2.5">
            <div className="text-xs text-amber-700 dark:text-amber-300">Pending</div>
            <div className="text-xl font-extrabold text-amber-700 dark:text-amber-300">{pendingCount}</div>
          </div>
          <div className="rounded-2xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800/40 px-3.5 py-2.5">
            <div className="text-xs text-emerald-700 dark:text-emerald-300">Solved</div>
            <div className="text-xl font-extrabold text-emerald-700 dark:text-emerald-300">{solvedCount}</div>
          </div>
        </div>
      </section>

      {/* Search & Filter Bar */}
      <div className="space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search doubts by question, chapter, or topic..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full h-11 bg-white dark:bg-[#151133] border border-violet-200/80 dark:border-violet-700/50 rounded-2xl pl-10 pr-4 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-violet-500/35 focus:border-[#6d1cf5] transition"
          />
        </div>

        <div className="flex items-center justify-between flex-wrap gap-2">
          {/* Status Filter */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none text-xs">
            {(['all', 'pending', 'solving', 'solved'] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`h-8 px-3 rounded-xl font-bold capitalize whitespace-nowrap transition cursor-pointer tabular-nums ${
                  statusFilter === status
                    ? 'btn-edunova text-white shadow-sm'
                    : 'bg-white/90 dark:bg-[#151133] text-slate-600 dark:text-slate-300 border border-violet-200/70 dark:border-violet-700/40 hover:text-[#5b18e8] dark:hover:text-violet-300'
                }`}
              >
                {status} (
                {
                  ownDoubtsForCounts.filter((d) => {
                    if (status === 'all') return true;
                    if (status === 'solving') return d.status === 'accepted' || d.status === 'solving';
                    return d.status === status;
                  }).length
                }
                )
              </button>
            ))}
          </div>

          {/* Subject Filter (Locked to assigned subject for teachers) */}
          <div className="flex items-center gap-1 overflow-x-auto pb-1 scrollbar-none text-xs">
            {lockedSubjectId ? (
              <span className="h-8 px-3 inline-flex items-center rounded-lg text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 whitespace-nowrap">
                {activeAssignment?.subjectName} Only
              </span>
            ) : (
              <>
                <button
                  onClick={() => setSubjectFilter('all')}
                  className={`h-8 px-3 rounded-xl text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                    subjectFilter === 'all'
                      ? 'btn-edunova text-white shadow-sm'
                      : 'bg-white dark:bg-[#151133] text-slate-600 dark:text-slate-300 border border-violet-200/70 dark:border-violet-700/40 hover:border-violet-400'
                  }`}
                >
                  All Subjects
                </button>
                {visibleSubjects.map((sub) => (
                  <button
                    key={sub.id}
                    onClick={() => setSubjectFilter(sub.id)}
                    className={`h-8 px-3 rounded-xl text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                      subjectFilter === sub.id
                        ? 'btn-edunova text-white shadow-sm'
                        : 'bg-white dark:bg-[#151133] text-slate-600 dark:text-slate-300 border border-violet-200/70 dark:border-violet-700/40 hover:border-violet-400'
                    }`}
                  >
                    {sub.name}
                  </button>
                ))}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Doubts Feed */}
      <div className="space-y-3.5">
        {relevantDoubts.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-12 text-center border border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mx-auto">
              <HelpCircle className="w-6 h-6" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900 dark:text-white text-sm">No doubts found</h3>
              <p className="text-xs text-slate-400 dark:text-slate-500 mt-1 max-w-sm mx-auto">
                {isTeacher
                  ? 'All doubts in this category are completely cleared!'
                  : 'You have not submitted any doubts matching this filter yet.'}
              </p>
            </div>
            {!isTeacher && (
              <button
                onClick={onOpenAskDoubt}
                className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 text-white font-bold text-xs hover:bg-indigo-700 transition shadow cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Ask your first doubt</span>
              </button>
            )}
          </div>
        ) : (
          paginatedDoubts.map((doubt) => {
            const isSolved = doubt.status === 'solved';
            return (
              <div
                key={doubt.id}
                className="glass-panel card-3d-hover rounded-2xl p-5 space-y-3.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-blue-700 dark:text-sky-300 bg-blue-50 dark:bg-blue-950/60 px-2.5 py-0.5 rounded-full">
                        {doubt.subjectName}
                      </span>
                      {doubt.classLevel && (
                        <span className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200/80 dark:border-indigo-800/60 px-2 py-0.5 rounded-full">
                          {doubt.classLevel}
                        </span>
                      )}
                      <span className="text-xs text-slate-500 dark:text-slate-400 font-medium truncate">{doubt.chapterTitle}</span>
                    </div>
                    {isTeacher && (
                      <p className="text-xs font-semibold text-slate-600 dark:text-slate-400 mt-1">
                        Student: {doubt.studentName}{doubt.classLevel ? ` · ${doubt.classLevel}` : ''}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {doubt.studentDeleted && (
                      <span className="text-xs font-bold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/70 px-2 py-0.5 rounded-full">
                        Archived
                      </span>
                    )}
                    <span
                      className={`text-xs font-bold uppercase tracking-wide px-2.5 py-0.5 rounded-full ${
                        doubt.status === 'solved'
                          ? 'bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300'
                          : doubt.status === 'solving' || doubt.status === 'accepted'
                          ? 'bg-blue-100 dark:bg-blue-950/80 text-blue-800 dark:text-sky-300'
                          : 'bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      {doubt.status}
                    </span>
                    {onDeleteDoubt && (role === 'admin' || (!isTeacher && isMyDoubt(doubt))) && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmDeleteId(doubt.id);
                        }}
                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-xl transition cursor-pointer"
                        title={!isTeacher ? 'Remove from my study dashboard' : 'Delete Doubt'}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {confirmDeleteId === doubt.id && (
                  <div className="bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 animate-in fade-in">
                    <div className="flex items-center gap-2 text-rose-900 dark:text-rose-200 text-xs font-semibold">
                      <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                      <span>
                        {!isTeacher
                          ? 'Remove this question from your study dashboard? The doubt and solution will remain saved for your teacher in the faculty portal, but removed from your view.'
                          : 'Permanently delete this doubt and all associated data from the system?'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => setConfirmDeleteId(null)}
                        disabled={deletingDoubtId === doubt.id}
                        className="px-3 py-1 rounded-xl bg-white dark:bg-slate-800 border border-rose-200 dark:border-rose-800 text-slate-700 dark:text-slate-300 text-xs font-semibold hover:bg-rose-100 dark:hover:bg-rose-900/40 transition cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={async () => {
                          try {
                            setDeletingDoubtId(doubt.id);
                            await onDeleteDoubt?.(doubt.id);
                            setConfirmDeleteId(null);
                          } finally {
                            setDeletingDoubtId(null);
                          }
                        }}
                        disabled={deletingDoubtId === doubt.id}
                        className="px-3 py-1 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition shadow-sm cursor-pointer disabled:opacity-50"
                      >
                        {deletingDoubtId === doubt.id ? 'Removing...' : (!isTeacher ? 'Remove from View' : 'Confirm Delete')}
                      </button>
                    </div>
                  </div>
                )}

                <p className="text-xs sm:text-sm text-slate-900 dark:text-white font-semibold leading-relaxed">
                  {doubt.questionText}
                </p>

                {doubt.questionImageUrl && (
                  <div className="flex items-center gap-3 p-2 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-800">
                    <img
                      src={doubt.questionImageUrl}
                      alt="Question preview"
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                      }}
                      className="h-14 w-14 rounded-xl object-cover border border-slate-300 dark:border-slate-700"
                    />
                    <span className="text-[11px] text-slate-600 dark:text-slate-400 font-medium">Question diagram attached for teacher review</span>
                  </div>
                )}

                <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
                  <span className="text-[11px] text-slate-400 dark:text-slate-500">
                    {new Date(doubt.createdAt).toLocaleDateString([], { month: 'short', day: 'numeric' })} at{' '}
                    {new Date(doubt.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>

                  <div className="flex items-center space-x-2">
                    {isTeacher ? (
                      <>
                        <button
                          onClick={() => onOpenDoubt(doubt)}
                          className="px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
                        >
                          Inspect
                        </button>
                        <button
                          onClick={() => onSolveDoubt(doubt)}
                          className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold transition flex items-center gap-1.5 shadow cursor-pointer"
                        >
                          <Video className="w-3.5 h-3.5" />
                          <span>{isSolved ? 'Review Video' : 'Solve Doubt'}</span>
                        </button>
                      </>
                    ) : (
                      <button
                        onClick={() => onOpenDoubt(doubt)}
                        className={`px-4 py-2 rounded-xl font-bold text-xs transition flex items-center gap-1.5 cursor-pointer ${
                          isSolved
                            ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm shadow-emerald-600/20'
                            : 'bg-slate-900 dark:bg-white hover:bg-slate-800 dark:hover:bg-slate-100 text-white dark:text-slate-900'
                        }`}
                      >
                        {isSolved ? (
                          <>
                            <CheckCircle className="w-3.5 h-3.5" />
                            <span>Watch Video Solution</span>
                          </>
                        ) : (
                          <>
                            <Clock className="w-3.5 h-3.5" />
                            <span>Track Status</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      <PaginationControls
        page={safePage}
        totalItems={relevantDoubts.length}
        pageSize={PAGE_SIZE}
        onPageChange={(next) => {
          setCurrentPage(next);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        itemLabel="doubts"
      />
    </div>
  );
};
