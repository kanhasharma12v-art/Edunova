import React, { useMemo, useState } from 'react';
import {
  HelpCircle,
  ThumbsUp,
  Presentation,
  Pin,
  Bookmark,
  CheckCircle2,
  XCircle,
  MessageSquare,
  ChevronLeft,
  ChevronRight,
  X,
  RotateCcw,
  ArrowUp,
  Merge,
  EyeOff,
  Eye,
  Send,
  AlertTriangle,
} from 'lucide-react';
import type { LiveQuestion, LiveQuestionCategory, LiveQuestionStatus } from '../types';

export interface LiveDoubtManagerProps {
  questions: LiveQuestion[];
  isTeacher: boolean;
  currentUid: string;
  subjectName?: string;
  classLevel?: string;
  chapterTitle?: string;
  questionsEnabled: boolean;
  hideStudentName: boolean;
  presentedQuestionId?: string | null;
  onToggleQuestionsEnabled: () => void;
  onToggleHideStudentName: () => void;
  onSubmitQuestion: (text: string, chapter?: string) => Promise<{ ok: boolean; error?: string; warning?: string }>;
  onUpvoteQuestion: (q: LiveQuestion) => void;
  onUpdateQuestionStatus: (
    q: LiveQuestion,
    status: LiveQuestionStatus,
    extra?: Partial<LiveQuestion>
  ) => void;
  onPresentQuestion: (q: LiveQuestion | null) => void;
  onMergeDuplicate: (dup: LiveQuestion, targetId: string) => void;
}

const CATEGORY_META: Record<LiveQuestionCategory, { label: string; className: string }> = {
  current_topic: { label: 'Current Topic', className: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/35' },
  previous_topic: { label: 'Prev Topic', className: 'bg-sky-500/20 text-sky-200 border-sky-400/35' },
  conceptual: { label: 'Conceptual', className: 'bg-indigo-500/20 text-indigo-200 border-indigo-400/35' },
  numerical: { label: 'Numerical', className: 'bg-blue-500/20 text-blue-200 border-blue-400/35' },
  homework: { label: 'Homework', className: 'bg-violet-500/20 text-violet-200 border-violet-400/35' },
  exam: { label: 'Exam', className: 'bg-amber-500/20 text-amber-200 border-amber-400/35' },
  technical: { label: 'Tech Issue', className: 'bg-slate-500/25 text-slate-200 border-slate-400/35' },
  duplicate: { label: 'Duplicate', className: 'bg-orange-500/20 text-orange-200 border-orange-400/35' },
  potential_spam: { label: 'Flagged', className: 'bg-rose-500/20 text-rose-200 border-rose-400/35' },
};

const STATUS_META: Record<string, { label: string; className: string }> = {
  PENDING: { label: 'Pending', className: 'bg-amber-500/20 text-amber-200' },
  SUBMITTED: { label: 'Pending', className: 'bg-amber-500/20 text-amber-200' },
  UNDER_REVIEW: { label: 'Under Review', className: 'bg-sky-500/20 text-sky-200' },
  ACCEPTED: { label: 'Accepted', className: 'bg-emerald-500/20 text-emerald-200' },
  BEING_ANSWERED: { label: 'Answering', className: 'bg-blue-500/25 text-blue-100 border border-blue-400/40' },
  ANSWERED: { label: 'Answered', className: 'bg-sky-600/25 text-sky-200 border border-sky-400/35' },
  RESOLVED: { label: 'Resolved', className: 'bg-emerald-600/25 text-emerald-200 border border-emerald-400/35' },
  REJECTED: { label: 'Skipped', className: 'bg-rose-500/20 text-rose-200' },
  DISMISSED: { label: 'Skipped', className: 'bg-slate-600/30 text-slate-300' },
};

function isPendingStatus(s?: string) {
  return ['PENDING', 'SUBMITTED', 'UNDER_REVIEW', 'ACCEPTED', 'BEING_ANSWERED'].includes(
    String(s || '').toUpperCase()
  );
}

function isAnsweredOnlyStatus(s?: string) {
  return String(s || '').toUpperCase() === 'ANSWERED';
}

function isResolvedOnlyStatus(s?: string) {
  return String(s || '').toUpperCase() === 'RESOLVED';
}

function isDoneStatus(s?: string) {
  return ['ANSWERED', 'RESOLVED'].includes(String(s || '').toUpperCase());
}

export const LiveDoubtManager: React.FC<LiveDoubtManagerProps> = ({
  questions,
  isTeacher,
  currentUid,
  chapterTitle,
  questionsEnabled,
  hideStudentName,
  presentedQuestionId,
  onToggleQuestionsEnabled,
  onToggleHideStudentName,
  onSubmitQuestion,
  onUpvoteQuestion,
  onUpdateQuestionStatus,
  onPresentQuestion,
  onMergeDuplicate,
}) => {
  const [questionText, setQuestionText] = useState('');
  const [chapterInput, setChapterInput] = useState(chapterTitle || '');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);

  const [filter, setFilter] = useState<
    'all' | 'pending' | 'answered' | 'resolved' | 'relevant' | 'duplicates' | 'flagged' | 'saved' | 'mine'
  >(isTeacher ? 'pending' : 'all');
  const [sortBy, setSortBy] = useState<'relevance' | 'oldest'>('relevance');

  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [replyingId, setReplyingId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');

  // Keep raised-hand placeholders out of academic doubt queue
  const doubts = useMemo(
    () => questions.filter((q) => q.question && q.question !== 'Raised hand to speak'),
    [questions]
  );

  const stats = useMemo(() => {
    const pending = doubts.filter((q) => isPendingStatus(q.status)).length;
    const relevant = doubts.filter(
      (q) =>
        isPendingStatus(q.status) &&
        !q.isFlagged &&
        !q.isDuplicate &&
        (q.relevanceScore ?? 60) >= 65
    ).length;
    const duplicates = doubts.filter((q) => q.isDuplicate || q.category === 'duplicate').length;
    const flagged = doubts.filter((q) => q.isFlagged || q.category === 'potential_spam').length;
    const answered = doubts.filter((q) => isAnsweredOnlyStatus(q.status)).length;
    const resolved = doubts.filter((q) => isResolvedOnlyStatus(q.status)).length;
    const unresolved = doubts.filter(
      (q) => isPendingStatus(q.status) || q.savedForLater
    ).length;
    return { total: doubts.length, pending, relevant, duplicates, flagged, answered, resolved, unresolved };
  }, [doubts]);

  const filteredDoubts = useMemo(() => {
    const base = doubts.filter((q) => {
      if (filter === 'mine') return q.studentId === currentUid;
      if (filter === 'pending') return isPendingStatus(q.status);
      if (filter === 'answered') return isAnsweredOnlyStatus(q.status);
      if (filter === 'resolved') return isResolvedOnlyStatus(q.status);
      if (filter === 'relevant') {
        return !q.isFlagged && !q.isDuplicate && (q.relevanceScore ?? 60) >= 65;
      }
      if (filter === 'duplicates') return Boolean(q.isDuplicate || q.category === 'duplicate');
      if (filter === 'flagged') return Boolean(q.isFlagged || q.category === 'potential_spam');
      if (filter === 'saved') return Boolean(q.savedForLater);
      // Students don't see other students' spam-flagged questions unless it's their own
      if (!isTeacher && q.isFlagged && q.studentId !== currentUid) return false;
      return true;
    });

    return [...base].sort((a, b) => {
      if (Boolean(b.isPinned) !== Boolean(a.isPinned)) return b.isPinned ? 1 : -1;
      if (sortBy === 'oldest') {
        return new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime();
      }
      const scoreA =
        (a.relevanceScore ?? 60) + (a.priorityBoost || 0) * 15 + (a.upvotes?.length || 0) * 8;
      const scoreB =
        (b.relevanceScore ?? 60) + (b.priorityBoost || 0) * 15 + (b.upvotes?.length || 0) * 8;
      if (scoreB !== scoreA) return scoreB - scoreA;
      return new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime();
    });
  }, [doubts, filter, sortBy, currentUid, isTeacher]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = questionText.trim();
    if (!cleaned || submitting) return;
    setSubmitError(null);
    setSubmitSuccess(null);
    setSubmitting(true);
    try {
      const res = await onSubmitQuestion(cleaned, chapterInput.trim() || undefined);
      if (!res.ok) {
        setSubmitError(res.error || 'Could not submit question.');
      } else {
        setQuestionText('');
        setSubmitSuccess(
          res.warning || 'Doubt submitted! You can track its live status below.'
        );
        setTimeout(() => setSubmitSuccess(null), 4000);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col h-full min-h-0 overflow-hidden">
      {/* Teacher top controls + live queue counters */}
      {isTeacher ? (
        <div className="px-3 py-2 border-b border-white/[0.08] space-y-2 shrink-0 bg-white/[0.02]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onToggleQuestionsEnabled}
                className={`h-7 px-2.5 rounded-full text-[10px] font-bold border transition-colors ${
                  questionsEnabled
                    ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                    : 'bg-rose-500/20 border-rose-400/40 text-rose-200'
                }`}
              >
                {questionsEnabled ? 'Doubts On' : 'Doubts Paused'}
              </button>
              <button
                type="button"
                onClick={onToggleHideStudentName}
                className="h-7 px-2 rounded-full text-[10px] font-semibold border border-white/15 bg-white/[0.06] text-slate-200 flex items-center gap-1"
                title="Toggle student name visibility when presenting a question"
              >
                {hideStudentName ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                {hideStudentName ? 'Names Hidden' : 'Show Names'}
              </button>
            </div>
            <button
              type="button"
              onClick={() => setSortBy((s) => (s === 'relevance' ? 'oldest' : 'relevance'))}
              className="h-7 px-2 rounded-full text-[10px] font-semibold border border-white/15 bg-white/[0.06] text-blue-200"
            >
              {sortBy === 'relevance' ? 'Sort: Smart' : 'Sort: Oldest'}
            </button>
          </div>

          <div className="grid grid-cols-4 gap-1 text-center tabular-nums">
            <div className="rounded-lg bg-white/[0.05] py-1">
              <div className="text-xs font-bold text-white">{stats.total}</div>
              <div className="text-[9px] text-slate-400">Total</div>
            </div>
            <div className="rounded-lg bg-amber-500/15 py-1">
              <div className="text-xs font-bold text-amber-200">{stats.pending}</div>
              <div className="text-[9px] text-amber-200/80">Pending</div>
            </div>
            <div className="rounded-lg bg-sky-500/15 py-1">
              <div className="text-xs font-bold text-sky-200">{stats.answered}</div>
              <div className="text-[9px] text-sky-200/80">Answered</div>
            </div>
            <div className="rounded-lg bg-emerald-500/15 py-1">
              <div className="text-xs font-bold text-emerald-200">{stats.resolved}</div>
              <div className="text-[9px] text-emerald-200/80">Resolved</div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Filter strip */}
      <div className="px-2.5 py-1.5 border-b border-white/[0.07] flex items-center gap-1 overflow-x-auto scrollbar-none shrink-0">
        {(isTeacher
          ? [
              { id: 'pending', label: `Pending (${stats.pending})` },
              { id: 'answered', label: `Answered (${stats.answered})` },
              { id: 'resolved', label: `Resolved (${stats.resolved})` },
              { id: 'all', label: `All (${stats.total})` },
              { id: 'duplicates', label: `Dup (${stats.duplicates})` },
              { id: 'flagged', label: `Flagged (${stats.flagged})` },
              { id: 'saved', label: 'Saved' },
            ]
          : [
              { id: 'all', label: `All (${doubts.length})` },
              { id: 'mine', label: 'My Doubts' },
              { id: 'pending', label: 'Pending' },
              { id: 'answered', label: 'Answered' },
              { id: 'resolved', label: 'Resolved' },
            ]
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id as any)}
            className={`shrink-0 h-7 px-2.5 rounded-full text-[10px] font-semibold border transition-colors ${
              filter === tab.id
                ? 'bg-blue-600 border-blue-400 text-white'
                : 'bg-white/[0.05] border-white/10 text-slate-300 hover:bg-white/[0.1]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Doubt list */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3 py-2.5 space-y-2.5 overscroll-contain">
        {filteredDoubts.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center text-slate-400 py-8">
            <HelpCircle className="w-7 h-7 mb-1.5 opacity-40" />
            <p className="text-xs font-semibold text-slate-300">No doubts in this view</p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {isTeacher
                ? 'New student doubts will appear here with automatic relevance sorting.'
                : 'Ask your academic doubt below — upvote similar questions to help prioritize them.'}
            </p>
          </div>
        ) : (
          filteredDoubts.map((q) => {
            const upvoted = Boolean(q.upvotes?.includes(currentUid));
            const upvoteCount = q.upvotes?.length || 0;
            const cat = q.category ? CATEGORY_META[q.category] : null;
            const st = STATUS_META[q.status] || STATUS_META.SUBMITTED;
            const isPresenting = presentedQuestionId === q.id;
            const canMerge = Boolean(q.duplicateOfId && doubts.some((d) => d.id === q.duplicateOfId));

            return (
              <div
                key={q.id}
                className={`rounded-2xl p-3 border space-y-2 transition-colors ${
                  isPresenting
                    ? 'bg-blue-600/20 border-blue-400/60'
                    : q.isPinned
                    ? 'bg-amber-500/12 border-amber-400/40'
                    : 'bg-white/[0.05] border-white/[0.08]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center flex-wrap gap-1.5 mb-0.5">
                      <span className="text-[11px] font-bold text-slate-200 truncate">
                        {q.studentName}
                      </span>
                      <span className="text-[9px] text-slate-500 font-mono">
                        #{q.id.slice(-4)}
                      </span>
                      {cat ? (
                        <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold border ${cat.className}`}>
                          {cat.label}
                        </span>
                      ) : null}
                      {q.mergedCount && q.mergedCount > 0 ? (
                        <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-blue-500/20 text-blue-200">
                          +{q.mergedCount} same
                        </span>
                      ) : null}
                    </div>
                    <p className="text-[13px] text-white break-words leading-snug">{q.question}</p>
                    <p className="text-[10px] text-slate-400 mt-1 flex items-center gap-1.5">
                      {q.chapter ? <span>{q.chapter}</span> : null}
                      {q.createdAt ? (
                        <span>
                          {new Date(q.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      ) : null}
                    </p>
                  </div>
                  <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase shrink-0 ${st.className}`}>
                    {st.label}
                  </span>
                </div>

                {/* Rejection reason / teacher written answer */}
                {q.rejectionReason ? (
                  <div className="px-2.5 py-1.5 rounded-xl bg-rose-500/15 border border-rose-400/25 text-[11px] text-rose-200">
                    <strong>Reason:</strong> {q.rejectionReason}
                  </div>
                ) : null}
                {q.teacherResponse ? (
                  <div className="px-2.5 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-400/25 text-[11px] text-emerald-100">
                    <strong>Answer:</strong> {q.teacherResponse}
                  </div>
                ) : null}

                {/* Student / Shared upvote action */}
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => onUpvoteQuestion(q)}
                    className={`h-7 px-2.5 rounded-full text-[11px] font-semibold border flex items-center gap-1 transition-colors ${
                      upvoted
                        ? 'bg-blue-600/35 border-blue-400/50 text-blue-100'
                        : 'bg-white/[0.06] border-white/10 text-slate-300 hover:bg-white/[0.12]'
                    }`}
                  >
                    <ThumbsUp className="w-3 h-3" />
                    <span className="tabular-nums">{upvoteCount > 0 ? `${upvoteCount} Same` : 'Same doubt'}</span>
                  </button>

                  {isTeacher ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onPresentQuestion(isPresenting ? null : q)}
                        title={isPresenting ? 'Hide from screen' : 'Present on live board'}
                        className={`h-7 px-2 rounded-lg text-[10px] font-bold flex items-center gap-1 border ${
                          isPresenting
                            ? 'bg-blue-600 border-blue-300 text-white'
                            : 'bg-white/[0.08] border-white/10 text-blue-200 hover:bg-blue-600/30'
                        }`}
                      >
                        <Presentation className="w-3 h-3" />
                        {isPresenting ? 'Live' : 'Show'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateQuestionStatus(q, q.status, { isPinned: !q.isPinned })
                        }
                        className={`h-7 w-7 rounded-lg flex items-center justify-center border ${
                          q.isPinned
                            ? 'bg-amber-500/25 border-amber-400/50 text-amber-200'
                            : 'bg-white/[0.06] border-white/10 text-slate-300'
                        }`}
                        title="Pin question"
                      >
                        <Pin className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateQuestionStatus(q, q.status, {
                            savedForLater: !q.savedForLater,
                          })
                        }
                        className={`h-7 w-7 rounded-lg flex items-center justify-center border ${
                          q.savedForLater
                            ? 'bg-violet-500/25 border-violet-400/50 text-violet-200'
                            : 'bg-white/[0.06] border-white/10 text-slate-300'
                        }`}
                        title="Save for later"
                      >
                        <Bookmark className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateQuestionStatus(q, q.status, {
                            priorityBoost: (q.priorityBoost || 0) + 1,
                          })
                        }
                        className="h-7 w-7 rounded-lg bg-white/[0.06] border border-white/10 text-slate-300 hover:text-emerald-200 flex items-center justify-center"
                        title="Boost priority"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                    </div>
                  ) : null}
                </div>

                {/* Teacher status action row */}
                {isTeacher ? (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-white/[0.07]">
                    {isPendingStatus(q.status) ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            onUpdateQuestionStatus(q, 'BEING_ANSWERED');
                            onPresentQuestion(q);
                          }}
                          className="h-7 px-2.5 rounded-lg bg-blue-600/30 border border-blue-400/40 text-blue-100 text-[10px] font-semibold"
                        >
                          Answer Now
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateQuestionStatus(q, 'RESOLVED', {
                              answeredAt: new Date().toISOString(),
                            })
                          }
                          className="h-7 px-2.5 rounded-lg bg-emerald-600/35 border border-emerald-400/50 text-emerald-100 text-[10px] font-bold flex items-center gap-1 cursor-pointer hover:bg-emerald-600/50"
                        >
                          <CheckCircle2 className="w-3 h-3" /> Solved
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setReplyingId(replyingId === q.id ? null : q.id);
                            setReplyText(q.teacherResponse || '');
                          }}
                          className="h-7 px-2 rounded-lg bg-white/[0.07] border border-white/10 text-slate-200 text-[10px] font-semibold flex items-center gap-1"
                        >
                          <MessageSquare className="w-3 h-3" /> Reply
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRejectingId(rejectingId === q.id ? null : q.id);
                            setRejectReason('');
                          }}
                          className="h-7 px-2 rounded-lg bg-rose-500/15 border border-rose-400/30 text-rose-200 text-[10px] font-semibold flex items-center gap-1"
                        >
                          <XCircle className="w-3 h-3" /> Skip
                        </button>
                        {canMerge && q.duplicateOfId ? (
                          <button
                            type="button"
                            onClick={() => onMergeDuplicate(q, q.duplicateOfId!)}
                            className="h-7 px-2 rounded-lg bg-orange-500/20 border border-orange-400/35 text-orange-200 text-[10px] font-semibold flex items-center gap-1"
                          >
                            <Merge className="w-3 h-3" /> Merge
                          </button>
                        ) : null}
                      </>
                    ) : (
                      <>
                        {isAnsweredOnlyStatus(q.status) ? (
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateQuestionStatus(q, 'RESOLVED', {
                                answeredAt: q.answeredAt || new Date().toISOString(),
                              })
                            }
                            className="h-7 px-2.5 rounded-lg bg-emerald-600/35 border border-emerald-400/50 text-emerald-100 text-[10px] font-bold flex items-center gap-1 cursor-pointer hover:bg-emerald-600/50"
                          >
                            <CheckCircle2 className="w-3 h-3" /> Mark Resolved
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateQuestionStatus(q, 'UNDER_REVIEW', { rejectionReason: '' })
                          }
                          className="h-7 px-2.5 rounded-lg bg-white/[0.08] border border-white/10 text-slate-200 text-[10px] font-semibold flex items-center gap-1"
                        >
                          <RotateCcw className="w-3 h-3" /> Reopen
                        </button>
                      </>
                    )}
                  </div>
                ) : null}

                {/* Inline reply box (marks as ANSWERED so teacher can distinguish Answered vs Resolved) */}
                {isTeacher && replyingId === q.id ? (
                  <div className="flex items-center gap-1.5 pt-1">
                    <input
                      type="text"
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder="Write answer..."
                      className="flex-1 h-8 px-2.5 rounded-lg bg-black/40 border border-white/15 text-xs text-white focus:outline-none focus:border-sky-400"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!replyText.trim()) return;
                        onUpdateQuestionStatus(q, 'ANSWERED', {
                          teacherResponse: replyText.trim(),
                          answeredAt: new Date().toISOString(),
                        });
                        setReplyingId(null);
                        setReplyText('');
                      }}
                      className="h-8 px-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[10px] font-bold cursor-pointer"
                    >
                      Answer
                    </button>
                  </div>
                ) : null}

                {/* Inline skip/reject reason box */}
                {isTeacher && rejectingId === q.id ? (
                  <div className="flex items-center gap-1.5 pt-1">
                    <input
                      type="text"
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      placeholder="Reason (e.g. Off-topic / Covered earlier)"
                      className="flex-1 h-8 px-2.5 rounded-lg bg-black/40 border border-rose-400/35 text-xs text-white focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateQuestionStatus(q, 'REJECTED', {
                          rejectionReason: rejectReason.trim() || 'Skipped by instructor.',
                        });
                        setRejectingId(null);
                        setRejectReason('');
                      }}
                      className="h-8 px-2.5 rounded-lg bg-rose-600 text-white text-[10px] font-bold"
                    >
                      Confirm
                    </button>
                  </div>
                ) : null}
              </div>
            );
          })
        )}
      </div>

      {/* Student Ask a Question form */}
      {!isTeacher ? (
        <form
          onSubmit={handleSubmit}
          className="px-3 py-2.5 pb-safe border-t border-white/[0.08] space-y-1.5 shrink-0 bg-white/[0.02]"
        >
          {submitError ? (
            <div className="px-2.5 py-1.5 rounded-xl bg-rose-500/20 border border-rose-400/35 text-[11px] text-rose-100 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>{submitError}</span>
            </div>
          ) : null}
          {submitSuccess ? (
            <div className="px-2.5 py-1.5 rounded-xl bg-emerald-500/20 border border-emerald-400/35 text-[11px] text-emerald-100 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>{submitSuccess}</span>
            </div>
          ) : null}
          <input
            type="text"
            value={chapterInput}
            onChange={(e) => setChapterInput(e.target.value)}
            disabled={!questionsEnabled}
            placeholder="Topic (optional)"
            className="w-full h-7 px-2.5 rounded-lg bg-white/[0.05] border border-white/10 text-[10.5px] text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-blue-400"
          />
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={questionText}
              onChange={(e) => setQuestionText(e.target.value)}
              disabled={!questionsEnabled || submitting}
              placeholder={
                questionsEnabled ? 'Ask your doubt...' : 'Questions paused by teacher'
              }
              className="flex-1 h-9 px-3 rounded-xl bg-white/[0.07] border border-white/10 text-[11.5px] text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-400"
            />
            <button
              type="submit"
              disabled={!questionsEnabled || submitting || !questionText.trim()}
              className="w-9 h-9 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white flex items-center justify-center shrink-0 cursor-pointer"
              aria-label="Submit doubt"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
};

interface PresentedQuestionOverlayProps {
  question: LiveQuestion;
  isTeacher: boolean;
  hideStudentName: boolean;
  onPrev?: () => void;
  onNext?: () => void;
  onMarkAnswered: () => void;
  onHide: () => void;
}

export const PresentedQuestionOverlay: React.FC<PresentedQuestionOverlayProps> = ({
  question,
  isTeacher,
  hideStudentName,
  onPrev,
  onNext,
  onMarkAnswered,
  onHide,
}) => {
  return (
    <div className="pointer-events-auto absolute top-14 left-1/2 -translate-x-1/2 z-30 w-[min(92vw,560px)] rounded-2xl bg-[#0b1325]/96 border border-blue-400/45 shadow-2xl p-3 sm:p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 mb-1">
            <span className="px-2 py-0.5 rounded-full bg-blue-500/25 border border-blue-400/40 text-blue-200 text-[10px] font-bold uppercase tracking-wider">
              Live Doubt
            </span>
            {!hideStudentName || isTeacher ? (
              <span className="text-[11px] font-semibold text-slate-300 truncate">
                {question.studentName}
              </span>
            ) : (
              <span className="text-[11px] text-slate-400">Anonymous Student</span>
            )}
            {question.chapter ? (
              <span className="text-[10px] text-slate-400 truncate">· {question.chapter}</span>
            ) : null}
          </div>
          <p className="text-sm sm:text-base font-semibold text-white leading-snug break-words">
            {question.question}
          </p>
        </div>
        {isTeacher ? (
          <button
            type="button"
            onClick={onHide}
            aria-label="Hide presented question"
            className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        ) : null}
      </div>

      {isTeacher ? (
        <div className="mt-2.5 pt-2 border-t border-white/10 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onPrev}
              disabled={!onPrev}
              className="h-7 px-2 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-35 text-[11px] font-semibold flex items-center gap-1"
            >
              <ChevronLeft className="w-3.5 h-3.5" /> Prev
            </button>
            <button
              type="button"
              onClick={onNext}
              disabled={!onNext}
              className="h-7 px-2 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-35 text-[11px] font-semibold flex items-center gap-1"
            >
              Next <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <button
            type="button"
            onClick={onMarkAnswered}
            className="h-7 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold flex items-center gap-1"
          >
            <CheckCircle2 className="w-3.5 h-3.5" /> Mark Answered
          </button>
        </div>
      ) : null}
    </div>
  );
};
