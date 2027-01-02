import React, { useEffect, useState } from 'react';
import { Bookmark, NotebookPen, Plus, Trash2, Play } from 'lucide-react';
import {
  createReplayNote,
  deleteReplayNote,
  fetchLectureSummary,
  fetchReplayNotes,
  formatShortTimestamp,
  type LectureSummaryPayload,
  type VideoNoteItem,
} from '../lib/studyOpsClient';

interface ReplayNotesAndChaptersPanelProps {
  classId: string;
  userId: string;
  currentTimeSec: number;
  onJumpToSecond?: (sec: number) => void;
}

export const ReplayNotesAndChaptersPanel: React.FC<ReplayNotesAndChaptersPanelProps> = ({
  classId,
  userId,
  currentTimeSec,
  onJumpToSecond,
}) => {
  const [summary, setSummary] = useState<LectureSummaryPayload | null>(null);
  const [notes, setNotes] = useState<VideoNoteItem[]>([]);
  const [noteText, setNoteText] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    void fetchLectureSummary(classId).then((res) => {
      if (active) setSummary(res);
    });
    if (userId) {
      void fetchReplayNotes(classId, userId).then((res) => {
        if (active) setNotes(res);
      });
    }
    return () => {
      active = false;
    };
  }, [classId, userId]);

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = noteText.trim();
    if (!clean || !userId || saving) return;
    setSaving(true);
    try {
      const updated = await createReplayNote(classId, userId, Math.max(0, Math.floor(currentTimeSec)), clean);
      if (updated) {
        setNotes(updated);
        setNoteText('');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* Auto-generated Lecture Chapters & Summary */}
      {summary && (summary.chapters.length > 0 || summary.summaryText) ? (
        <div className="rounded-2xl bg-violet-50/70 dark:bg-violet-950/25 border border-violet-200/80 dark:border-violet-800/60 p-3.5 space-y-2.5">
          <div className="flex items-center gap-1.5 text-xs font-extrabold text-violet-800 dark:text-violet-200">
            <Bookmark className="w-3.5 h-3.5" />
            <span>Lecture Chapters &amp; Summary</span>
          </div>
          {summary.chapters.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {summary.chapters.map((ch) => (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => onJumpToSecond?.(ch.tsSec)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white dark:bg-slate-900 border border-violet-200 dark:border-violet-700 text-[11px] font-semibold text-slate-800 dark:text-slate-100 hover:border-violet-500 cursor-pointer transition"
                >
                  <Play className="w-2.5 h-2.5 text-violet-600 fill-violet-600" />
                  <span className="font-mono font-bold text-violet-700 dark:text-violet-300 tabular-nums">
                    {formatShortTimestamp(ch.tsSec)}
                  </span>
                  <span className="truncate max-w-[180px]">{ch.title}</span>
                </button>
              ))}
            </div>
          ) : null}
          {summary.summaryText ? (
            <p className="text-[11px] leading-relaxed text-slate-700 dark:text-slate-300 whitespace-pre-line">
              {summary.summaryText}
            </p>
          ) : null}
        </div>
      ) : null}

      {/* Personal Timestamped Notes */}
      {userId ? (
        <div className="rounded-2xl bg-white/90 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-800 dark:text-slate-100">
              <NotebookPen className="w-3.5 h-3.5 text-sky-600" />
              My Timestamped Notes
            </span>
            <span className="text-[10px] font-mono font-bold text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/60 px-2 py-0.5 rounded-full tabular-nums">
              @{formatShortTimestamp(currentTimeSec)}
            </span>
          </div>
          <form onSubmit={handleAddNote} className="flex items-center gap-1.5">
            <input
              type="text"
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              placeholder={`Save a note at ${formatShortTimestamp(currentTimeSec)}...`}
              className="flex-1 h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-sky-500"
            />
            <button
              type="submit"
              disabled={saving || !noteText.trim()}
              className="h-9 px-3 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" /> Add
            </button>
          </form>
          {notes.length > 0 ? (
            <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
              {notes.map((n) => (
                <div
                  key={n.id}
                  className="flex items-start justify-between gap-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 px-2.5 py-2 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => onJumpToSecond?.(n.tsSec)}
                    className="flex items-start gap-2 min-w-0 text-left cursor-pointer group"
                  >
                    <span className="font-mono font-bold text-sky-700 dark:text-sky-300 group-hover:underline shrink-0 tabular-nums">
                      {formatShortTimestamp(n.tsSec)}
                    </span>
                    <span className="text-slate-700 dark:text-slate-200 break-words">{n.text}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void deleteReplayNote(classId, userId, n.id).then((res) => {
                        if (res) setNotes(res);
                      })
                    }
                    className="text-slate-400 hover:text-rose-600 shrink-0 cursor-pointer p-0.5"
                    aria-label="Delete note"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[11px] text-slate-400">
              Capture key formulas or doubts tied to exact video timestamps.
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
};
