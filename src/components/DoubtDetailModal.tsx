import React, { useState } from 'react';
import {
  X,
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
} from 'lucide-react';
import { Doubt, Solution } from '../types';
import { useAuth } from '../context/AuthContext';

interface DoubtDetailModalProps {
  doubt: Doubt | null;
  solution: Solution | null;
  isOpen: boolean;
  onClose: () => void;
  onDeleteDoubt?: (doubtId: string) => Promise<void> | void;
  onMarkHelpful?: (doubtId: string, helpful: boolean) => Promise<void>;
  onToggleBookmark?: (doubt: Doubt) => void;
  isBookmarked?: boolean;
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
}) => {
  const { role, userProfile } = useAuth();
  const [feedbackGiven, setFeedbackGiven] = useState<boolean | null>(doubt?.helpful ?? null);
  const [feedbackLoading, setFeedbackLoading] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  if (!isOpen || !doubt) return null;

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
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm animate-in fade-in">
      <div className="bg-white rounded-3xl w-full max-w-2xl max-h-[92vh] overflow-y-auto shadow-2xl border border-slate-200 p-5 sm:p-7 space-y-5">
        {/* Header with status pill and actions */}
        <div className="flex items-center justify-between pb-3.5 border-b border-slate-100">
          <div className="flex items-center space-x-2.5">
            <span
              className={`text-[11px] font-bold uppercase tracking-wider px-3 py-1 rounded-full ${
                doubt.status === 'solved'
                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                  : doubt.status === 'solving'
                  ? 'bg-indigo-100 text-indigo-800 border border-indigo-200'
                  : 'bg-amber-100 text-amber-800 border border-amber-200'
              }`}
            >
              {doubt.status}
            </span>
            <span className="text-xs font-semibold text-slate-500">
              {doubt.subjectName} · {doubt.chapterTitle}
            </span>
          </div>

          <div className="flex items-center space-x-1.5">
            {onDeleteDoubt && (role === 'admin' || (role === 'student' && (doubt.studentId === userProfile?.id || doubt.studentId === 'student-demo-101'))) && (
              <button
                onClick={() => setShowDeleteConfirm(true)}
                className="p-2 text-rose-500 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-xl transition cursor-pointer"
                title={role === 'student' ? 'Remove from my study dashboard' : 'Delete this doubt'}
              >
                <Trash2 className="w-5 h-5" />
              </button>
            )}
            {onToggleBookmark && (
              <button
                onClick={() => onToggleBookmark(doubt)}
                className={`p-2 rounded-xl transition cursor-pointer ${
                  isBookmarked
                    ? 'text-amber-500 bg-amber-50 dark:bg-amber-950/60'
                    : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
                title={isBookmarked ? 'Bookmarked' : 'Save to bookmarks'}
              >
                {isBookmarked ? <BookmarkCheck className="w-5 h-5 fill-current" /> : <Bookmark className="w-5 h-5" />}
              </button>
            )}
            <button
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Delete Confirmation Alert Banner */}
        {showDeleteConfirm && (
          <div className="bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded-2xl p-4 space-y-3 animate-in fade-in">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-rose-100 dark:bg-rose-900/60 text-rose-600 dark:text-rose-300 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-rose-950 dark:text-rose-200">
                  {role === 'student' ? 'Remove question from your dashboard?' : 'Permanently delete this doubt?'}
                </h4>
                <p className="text-xs text-rose-700 dark:text-rose-300 mt-0.5">
                  {role === 'student'
                    ? 'This will remove the question from your personal study view. The discussion and faculty answer will remain safely stored for educators in the teacher and admin portal.'
                    : 'This action will permanently delete this doubt question, student submission, and any faculty solution from the entire platform.'}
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
                {isDeleting ? 'Processing...' : (role === 'student' ? 'Remove from View' : 'Yes, Delete Permanently')}
              </button>
            </div>
          </div>
        )}

        {/* 1. Student Doubt Question Context */}
        <div className="space-y-3">
          <div className="flex items-center space-x-3">
            <div className="w-9 h-9 rounded-2xl bg-indigo-50 text-indigo-700 flex items-center justify-center font-bold text-sm">
              {doubt.studentName.charAt(0)}
            </div>
            <div>
              <p className="text-xs font-bold text-slate-900">{doubt.studentName}</p>
              <p className="text-[11px] text-slate-400">
                Submitted on {new Date(doubt.createdAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
              </p>
            </div>
          </div>

          <div className="bg-slate-50 p-4 sm:p-5 rounded-3xl border border-slate-200 space-y-3">
            <p className="text-xs sm:text-sm font-semibold text-slate-900 leading-relaxed whitespace-pre-wrap">
              {doubt.questionText}
            </p>

            {doubt.questionImageUrl && (
              <div className="pt-2">
                <span className="text-[11px] font-bold text-slate-500 block mb-1.5">Attached Question Diagram:</span>
                <div className="relative group rounded-2xl overflow-hidden border border-slate-300 max-h-80 bg-black/5">
                  <img
                    src={doubt.questionImageUrl}
                    alt="Question problem"
                    className="w-full h-auto max-h-80 object-contain"
                  />
                  <a
                    href={doubt.questionImageUrl}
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
        <div className="pt-5 border-t border-slate-100 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-extrabold text-slate-900 text-base flex items-center gap-2">
              <School className="w-5 h-5 text-indigo-600" />
              <span>Certified Faculty Solution</span>
            </h3>
            {isSolved && (
              <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-0.5 rounded-full flex items-center gap-1">
                <CheckCircle className="w-3.5 h-3.5" />
                <span>Verified Solution</span>
              </span>
            )}
          </div>

          {!isSolved ? (
            <div className="bg-amber-50/70 rounded-3xl p-7 text-center border border-amber-200/80 space-y-2">
              <Clock className="w-9 h-9 text-amber-600 mx-auto animate-spin" style={{ animationDuration: '8s' }} />
              <h4 className="font-bold text-xs sm:text-sm text-amber-950">Awaiting Teacher Solution</h4>
              <p className="text-xs text-amber-800 max-w-sm mx-auto">
                A certified faculty member has been notified and is currently preparing a detailed text and video solution.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Teacher metadata badge */}
              <div className="flex items-center space-x-3 bg-emerald-50/60 p-3 rounded-2xl border border-emerald-100">
                <div className="w-9 h-9 rounded-2xl bg-emerald-600 text-white flex items-center justify-center font-bold text-sm shadow-sm">
                  {solution?.teacherName ? solution.teacherName.charAt(0) : 'T'}
                </div>
                <div>
                  <p className="text-xs font-bold text-slate-900">
                    Solved by {solution?.teacherName || 'Faculty Educator'}
                  </p>
                  <p className="text-[10px] text-emerald-700 font-semibold">
                    Published {solution?.createdAt ? new Date(solution.createdAt).toLocaleDateString() : 'Recently'}
                  </p>
                </div>
              </div>

              {/* Text solution body */}
              <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">Step-by-Step Breakdown</h4>
                <div className="text-xs sm:text-sm text-slate-800 leading-relaxed whitespace-pre-wrap font-sans">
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
              <div className="flex items-center justify-between pt-4 border-t border-slate-100">
                <span className="text-xs font-semibold text-slate-700">Was this teacher solution helpful?</span>
                <div className="flex items-center space-x-2">
                  <button
                    onClick={() => handleFeedback(true)}
                    disabled={feedbackLoading}
                    className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold border transition ${
                      feedbackGiven === true
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <ThumbsUp className="w-3.5 h-3.5" />
                    <span>Helpful</span>
                  </button>
                  <button
                    onClick={() => handleFeedback(false)}
                    disabled={feedbackLoading}
                    className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold border transition ${
                      feedbackGiven === false
                        ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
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
    </div>
  );
};
