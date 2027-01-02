import React, { useState, useEffect } from 'react';
import { getSafeHref } from '../lib/safeUrl';
import {
  ArrowLeft,
  CheckCircle,
  Clock,
  Video,
  Bookmark,
  BookmarkCheck,
  ThumbsUp,
  ThumbsDown,
  User,
  GraduationCap,
  Sparkles,
  ExternalLink,
  School,
  Share2,
  Trash2,
  AlertTriangle,
  Pencil,
  Check,
} from 'lucide-react';
import { Doubt, Solution } from '../types';
import { useAuth } from '../context/AuthContext';
import { normalizeClassLevel } from '../lib/constants';

const CLASS_OPTIONS = ['Class 9', 'Class 10', 'Class 11', 'Class 12'];

function toCanonicalClassOption(value: string): string {
  const norm = normalizeClassLevel(value);
  const m = norm.match(/^class (\d{1,2})$/);
  if (m && m[1]) return `Class ${m[1]}`;
  return norm === 'all' ? 'All Classes' : value.trim();
}

interface DoubtDetailModalProps {
  doubt: Doubt | null;
  solution: Solution | null;
  isOpen: boolean;
  onClose: () => void;
  onDeleteDoubt?: (doubtId: string) => Promise<void> | void;
  onMarkHelpful?: (doubtId: string, helpful: boolean) => Promise<void>;
  onToggleBookmark?: (doubt: Doubt) => void;
  isBookmarked?: boolean;
  onUpdateDoubtSubject?: (
    doubtId: string,
    updates: {
      subjectId: string;
      subjectName: string;
      classLevels: string[];
      chapterTitle?: string;
    }
  ) => Promise<{ ok: boolean; error?: string }>;
  availableSubjects?: Array<{ id: string; name: string }>;
  autoOpenEditSubject?: boolean;
}

export const DoubtDetailModal: React.FC<DoubtDetailModalProps> = ({
  doubt,
  solution,
  isOpen,
  onClose,
  onDeleteDoubt,
  onMarkHelpful,
  onToggleBookmark,
  isBookmarked = false,
  onUpdateDoubtSubject,
  availableSubjects = [],
  autoOpenEditSubject = false,
}) => {
  const { role, userProfile, currentUser } = useAuth();
  const activeStudentId = currentUser?.uid || userProfile?.id || '';
  const [feedbackGiven, setFeedbackGiven] = useState<boolean | null>(doubt?.helpful ?? null);
  const [feedbackLoading, setFeedbackLoading] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  // Admin-only subject & class editor state
  const [isEditingSubject, setIsEditingSubject] = useState(false);
  const [selectedSubjectValue, setSelectedSubjectValue] = useState('');
  const [customSubjectName, setCustomSubjectName] = useState('');
  const [selectedClasses, setSelectedClasses] = useState<string[]>([]);
  const [editChapterTitle, setEditChapterTitle] = useState('');
  const [editError, setEditError] = useState('');
  const [isSavingSubject, setIsSavingSubject] = useState(false);

  useEffect(() => {
    setFeedbackGiven(doubt?.helpful ?? null);
    setShowDeleteConfirm(false);
    setEditError('');
    if (!isOpen || !doubt) {
      setIsEditingSubject(false);
      return;
    }
    const initialClasses = Array.from(
      new Set(
        (doubt.classLevels && doubt.classLevels.length > 0
          ? doubt.classLevels
          : doubt.classLevel
          ? [doubt.classLevel]
          : []
        )
          .map(toCanonicalClassOption)
          .filter(Boolean)
      )
    );
    setSelectedClasses(initialClasses);
    setEditChapterTitle(doubt.chapterTitle || '');

    const matched = availableSubjects.find(
      (s) =>
        s.id.toLowerCase() === (doubt.subjectId || '').toLowerCase() ||
        s.name.toLowerCase() === (doubt.subjectName || '').toLowerCase()
    );
    if (matched) {
      setSelectedSubjectValue(matched.id);
      setCustomSubjectName('');
    } else if (doubt.subjectName) {
      setSelectedSubjectValue('__custom__');
      setCustomSubjectName(doubt.subjectName);
    } else {
      setSelectedSubjectValue(availableSubjects[0]?.id || '__custom__');
      setCustomSubjectName('');
    }

    setIsEditingSubject(Boolean(role === 'admin' && onUpdateDoubtSubject && autoOpenEditSubject));
  }, [isOpen, doubt?.id, autoOpenEditSubject, role]);

  if (!isOpen || !doubt) return null;

  const canEditSubject = role === 'admin' && Boolean(onUpdateDoubtSubject);
  const displayClasses =
    doubt.classLevels && doubt.classLevels.length > 0
      ? doubt.classLevels.join(', ')
      : doubt.classLevel || 'Unassigned';

  const toggleClassOption = (cls: string) => {
    setSelectedClasses((prev) =>
      prev.includes(cls) ? prev.filter((c) => c !== cls) : [...prev, cls]
    );
  };

  const handleSaveSubjectEdit = async () => {
    if (!canEditSubject || !onUpdateDoubtSubject) return;
    setEditError('');

    const isCustom = selectedSubjectValue === '__custom__';
    const picked = !isCustom
      ? availableSubjects.find((s) => s.id === selectedSubjectValue)
      : undefined;
    const subjectName = (isCustom ? customSubjectName : picked?.name || '').trim();
    if (!subjectName) {
      setEditError('Please choose a subject or enter a custom subject name.');
      return;
    }
    const subjectId =
      picked?.id ||
      subjectName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');

    if (selectedClasses.length === 0) {
      setEditError('Please select at least one target class.');
      return;
    }

    try {
      setIsSavingSubject(true);
      const res = await onUpdateDoubtSubject(doubt.id, {
        subjectId,
        subjectName,
        classLevels: selectedClasses,
        chapterTitle: editChapterTitle.trim() || undefined,
      });
      if (!res.ok) {
        setEditError(res.error || 'Could not update doubt subject.');
        return;
      }
      setIsEditingSubject(false);
    } finally {
      setIsSavingSubject(false);
    }
  };

  const handleFeedback = async (helpful: boolean) => {
    if (!onMarkHelpful) return;
    try {
      setFeedbackLoading(true);
      setFeedbackGiven(helpful);
      await onMarkHelpful(doubt.id, helpful);
    } catch (err) {
      console.error('Error recording helpfulness:', err);
    } finally {
      setFeedbackLoading(false);
    }
  };

  const isSolved = doubt.status === 'solved';

  return (
    <div className="fixed inset-0 z-[70] edunova-canvas text-slate-900 dark:text-slate-100 overflow-y-auto animate-page-enter">
      {/* Sticky Dedicated Page Header */}
      <header className="sticky top-0 z-20 glass-bar pt-safe">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="Back"
              className="w-10 h-10 rounded-2xl bg-white/95 dark:bg-[#171336]/85 border border-white dark:border-violet-400/20 shadow-[0_6px_16px_-8px_rgba(76,29,149,0.24)] flex items-center justify-center text-slate-700 dark:text-violet-100 hover:text-[#5b18e8] transition cursor-pointer shrink-0 press-spring"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white tracking-tight truncate">
                {doubt.subjectName} · {doubt.chapterTitle}
              </h1>
              <p className="text-[11px] font-medium text-slate-500 dark:text-violet-200/70 truncate">
                <span className="capitalize">{doubt.status}</span> · {displayClasses}
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-1.5 shrink-0">
            {canEditSubject && (
              <button
                type="button"
                onClick={() => {
                  setEditError('');
                  setIsEditingSubject((prev) => !prev);
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                  isEditingSubject
                    ? 'btn-edunova text-white'
                    : 'bg-white/95 dark:bg-[#171336]/85 text-[#5b18e8] dark:text-violet-200 border border-white dark:border-violet-400/20 shadow-xs'
                }`}
                title="Edit doubt subject and target classes"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Edit Subject</span>
              </button>
            )}
            {onDeleteDoubt && (
              role === 'admin' ||
              role === 'teacher' ||
              (role === 'student' && (
                activeStudentId
                  ? (doubt.studentId === activeStudentId || (Boolean(userProfile?.id) && doubt.studentId === userProfile?.id))
                  : (doubt.studentId === 'student-demo-101' || doubt.studentId === 'student-user')
              ))
            ) && (
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(true)}
                className="w-9 h-9 flex items-center justify-center text-rose-500 hover:text-rose-700 bg-white/95 dark:bg-[#171336]/85 hover:bg-rose-50 dark:hover:bg-rose-950/40 border border-white dark:border-violet-400/20 rounded-xl shadow-xs transition cursor-pointer"
                title={role === 'admin' ? 'Delete this doubt' : 'Remove from my view'}
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            {onToggleBookmark && (
              <button
                type="button"
                onClick={() => onToggleBookmark(doubt)}
                className={`w-9 h-9 flex items-center justify-center rounded-xl border border-white dark:border-violet-400/20 shadow-xs transition cursor-pointer ${
                  isBookmarked
                    ? 'text-amber-500 bg-amber-50 dark:bg-amber-950/60'
                    : 'text-slate-600 dark:text-violet-200 bg-white/95 dark:bg-[#171336]/85 hover:text-[#5b18e8]'
                }`}
                title={isBookmarked ? 'Bookmarked' : 'Save to bookmarks'}
              >
                {isBookmarked ? <BookmarkCheck className="w-4 h-4 fill-current" /> : <Bookmark className="w-4 h-4" />}
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-5 sm:py-8 pb-16 space-y-5">
        <div className="glass-panel rounded-[26px] p-5 sm:p-7 space-y-5">

        {/* Admin-Only Inline Subject & Target Classes Editor */}
        {canEditSubject && isEditingSubject && (
          <div className="bg-indigo-50/70 dark:bg-indigo-950/35 border border-indigo-200 dark:border-indigo-800 rounded-2xl p-4 space-y-3.5 animate-in fade-in">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-indigo-900 dark:text-indigo-200">
                  Edit Subject & Target Classes (Admin Only)
                </h4>
                <p className="text-[11px] text-indigo-700 dark:text-indigo-300 mt-0.5">
                  This doubt will only be visible to students and teachers of the selected classes.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">Subject</label>
                <select
                  value={selectedSubjectValue}
                  onChange={(e) => setSelectedSubjectValue(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {availableSubjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                  <option value="__custom__">Custom subject name...</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">Chapter (optional)</label>
                <input
                  type="text"
                  value={editChapterTitle}
                  onChange={(e) => setEditChapterTitle(e.target.value)}
                  placeholder="e.g., Electrostatics"
                  maxLength={120}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            {selectedSubjectValue === '__custom__' && (
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">Custom Subject Name</label>
                <input
                  type="text"
                  value={customSubjectName}
                  onChange={(e) => setCustomSubjectName(e.target.value)}
                  placeholder="Enter subject name"
                  maxLength={60}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block">
                Visible To Classes
              </label>
              <div className="flex flex-wrap gap-2">
                {CLASS_OPTIONS.map((cls) => {
                  const checked = selectedClasses.includes(cls);
                  return (
                    <button
                      key={cls}
                      type="button"
                      onClick={() => toggleClassOption(cls)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition flex items-center gap-1.5 cursor-pointer ${
                        checked
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {checked && <Check className="w-3.5 h-3.5" />}
                      <span>{cls}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {editError && (
              <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">{editError}</p>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-indigo-200/60 dark:border-indigo-800/60">
              <button
                type="button"
                onClick={() => {
                  setEditError('');
                  setIsEditingSubject(false);
                }}
                disabled={isSavingSubject}
                className="px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveSubjectEdit}
                disabled={isSavingSubject}
                className="px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition shadow-sm cursor-pointer disabled:opacity-50"
              >
                {isSavingSubject ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </div>
        )}

        {/* Delete Confirmation Alert Banner */}
        {showDeleteConfirm && (
          <div className="bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded-2xl p-4 space-y-3 animate-in fade-in">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-rose-100 dark:bg-rose-900/60 text-rose-600 dark:text-rose-300 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-rose-950 dark:text-rose-200">
                  {role === 'admin' ? 'Permanently delete this doubt?' : 'Remove question from your view?'}
                </h4>
                <p className="text-xs text-rose-700 dark:text-rose-300 mt-0.5">
                  {role === 'admin'
                    ? 'This will remove the doubt and solution from all portals and permanently purge it within 24 hours.'
                    : 'This removes the question from your view and stays deleted across refreshes. Once removed from all ends, it is automatically purged within 24 hours.'}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-rose-200/60 dark:border-rose-900/60">
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(false)}
                disabled={isDeleting}
                className="px-3.5 py-1.5 rounded-xl border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 bg-white dark:bg-slate-800 hover:bg-rose-100 dark:hover:bg-rose-900/40 text-xs font-semibold transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (!onDeleteDoubt) return;
                  try {
                    setIsDeleting(true);
                    await onDeleteDoubt(doubt.id);
                    setShowDeleteConfirm(false);
                    onClose();
                  } finally {
                    setIsDeleting(false);
                  }
                }}
                disabled={isDeleting}
                className="px-4 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition shadow-sm cursor-pointer disabled:opacity-50"
              >
                {isDeleting ? 'Processing...' : (role === 'admin' ? 'Yes, Delete Permanently' : 'Remove from View')}
              </button>
            </div>
          </div>
        )}

        {/* 1. Student Doubt Question Context */}
        <div className="space-y-3">
          <div className="flex items-center space-x-3">
            <div className="w-9 h-9 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 flex items-center justify-center font-bold text-sm">
              {doubt.studentName.charAt(0)}
            </div>
            <div>
              <p className="text-xs font-bold text-slate-900 dark:text-white">{doubt.studentName}</p>
              <p className="text-[11px] text-slate-400">
                Submitted on {new Date(doubt.createdAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
              </p>
            </div>
          </div>

          <div className="bg-slate-50 dark:bg-slate-800/70 p-4 sm:p-5 rounded-3xl border border-slate-200 dark:border-slate-700 space-y-3">
            <p className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 leading-relaxed whitespace-pre-wrap">
              {doubt.questionText}
            </p>

            {doubt.questionImageUrl && (
              <div className="pt-2">
                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block mb-1.5">Attached Question Diagram:</span>
                <div className="relative group rounded-2xl overflow-hidden border border-slate-300 dark:border-slate-700 max-h-80 bg-black/5 dark:bg-black/30">
                  <img
                    src={doubt.questionImageUrl}
                    alt="Question problem"
                    className="w-full h-auto max-h-80 object-contain"
                  />
                  <a
                    href={getSafeHref(doubt.questionImageUrl)}
                    target="_blank"
                    rel="noreferrer"
                    className="absolute top-2 right-2 bg-slate-900/80 hover:bg-black text-white px-2.5 py-1 rounded-xl text-[11px] font-bold flex items-center gap-1.5 shadow"
                  >
                    <span>Full Resolution</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* 2. Teacher Solution Section */}
        <div className="pt-5 border-t border-slate-100 dark:border-slate-800 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-extrabold text-slate-900 dark:text-white text-base flex items-center gap-2">
              <School className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
              <span>Certified Faculty Solution</span>
            </h3>
            {isSolved && (
              <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-2.5 py-0.5 rounded-md flex items-center gap-1">
                <CheckCircle className="w-3.5 h-3.5" />
                <span>Verified</span>
              </span>
            )}
          </div>

          {!isSolved ? (
            <div className="bg-amber-50/70 dark:bg-amber-950/30 rounded-3xl p-7 text-center border border-amber-200/80 dark:border-amber-900/60 space-y-2">
              <Clock className="w-9 h-9 text-amber-600 dark:text-amber-400 mx-auto animate-spin" style={{ animationDuration: '8s' }} />
              <h4 className="font-bold text-xs sm:text-sm text-amber-950 dark:text-amber-200">Awaiting Teacher Solution</h4>
              <p className="text-xs text-amber-800 dark:text-amber-300/90 max-w-sm mx-auto">
                A certified faculty member has been notified and is currently preparing a detailed text and video solution.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Teacher metadata */}
              <div className="flex items-center space-x-3 bg-emerald-50/60 dark:bg-emerald-950/30 p-3 rounded-2xl border border-emerald-100 dark:border-emerald-900/60">
                <div className="w-9 h-9 rounded-2xl bg-emerald-600 text-white flex items-center justify-center font-bold text-sm shadow-sm">
                  {solution?.teacherName ? solution.teacherName.charAt(0) : 'T'}
                </div>
                <div>
                  <p className="text-xs font-bold text-slate-900 dark:text-white">
                    Solved by {solution?.teacherName || 'Faculty Educator'}
                  </p>
                  <p className="text-[10px] text-emerald-700 dark:text-emerald-400 font-semibold">
                    Published {solution?.createdAt ? new Date(solution.createdAt).toLocaleDateString() : 'Recently'}
                  </p>
                </div>
              </div>

              {/* Text solution body */}
              <div className="bg-white dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-3xl p-5 shadow-sm space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">Step-by-Step Breakdown</h4>
                <div className="text-xs sm:text-sm text-slate-800 dark:text-slate-100 leading-relaxed whitespace-pre-wrap font-sans">
                  {solution?.text || 'See detailed video explanation below.'}
                </div>
              </div>

              {/* Video solution player */}
              {solution?.videoUrl && (
                <div className="bg-slate-950 rounded-3xl overflow-hidden p-4 shadow-xl border border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between text-xs text-slate-300 px-1">
                    <span className="font-bold flex items-center gap-1.5 text-cyan-400">
                      <Video className="w-4 h-4" /> Teacher Video Solution
                    </span>
                    <span className="text-[10px] text-slate-400 font-mono">HD 1080p Stream</span>
                  </div>
                  <div className="rounded-2xl overflow-hidden bg-black aspect-video max-h-80 mx-auto">
                    <video
                      src={solution.videoUrl}
                      controls
                      playsInline
                      className="w-full h-full object-contain"
                    />
                  </div>
                </div>
              )}

              {/* Helpful feedback affordance per PRD Section 5 */}
              <div className="flex items-center justify-between pt-4 border-t border-slate-100 dark:border-slate-800">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Was this teacher solution helpful?</span>
                <div className="flex items-center space-x-2">
                  <button
                    onClick={() => handleFeedback(true)}
                    disabled={feedbackLoading}
                    className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                      feedbackGiven === true
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                        : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
                    }`}
                  >
                    <ThumbsUp className="w-3.5 h-3.5" />
                    <span>Helpful</span>
                  </button>
                  <button
                    onClick={() => handleFeedback(false)}
                    disabled={feedbackLoading}
                    className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                      feedbackGiven === false
                        ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                        : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
                    }`}
                  >
                    <ThumbsDown className="w-3.5 h-3.5" />
                    <span>Need More</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
        </div>
      </main>
    </div>
  );
};
