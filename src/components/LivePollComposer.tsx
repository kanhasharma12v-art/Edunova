import React, { useState, useCallback, useRef, useEffect } from 'react';
import {
  BarChart2,
  Plus,
  Trash2,
  CheckCircle2,
  Clock,
  Send,
  Loader2,
  X,
  ArrowUp,
  ArrowDown,
  Save,
} from 'lucide-react';
import type { LivePollType } from '../types';

export interface LaunchPollPayload {
  editPollId?: string | null;
  question: string;
  pollType: LivePollType;
  options: string[];
  correctIdx: number | null;
  correctIdxs?: number[];
  durationSec: number;
}

export interface EditablePollData {
  id: string;
  question: string;
  pollType: LivePollType;
  options: string[];
  correctIdx: number | null;
  correctIdxs?: number[];
  durationSec: number;
}

interface LivePollComposerProps {
  onLaunch: (payload: LaunchPollPayload) => Promise<void> | void;
  onCancel?: () => void;
  disabled?: boolean;
  initialPoll?: EditablePollData | null;
}

interface QuickPreset {
  id: string;
  label: string;
  pollType: LivePollType;
  options: string[];
}

const QUICK_PRESETS: QuickPreset[] = [
  { id: 'mcq', label: 'MCQ', pollType: 'single', options: ['', '', '', ''] },
  { id: 'multi', label: 'Multi', pollType: 'multiple', options: ['', '', '', ''] },
  { id: 'tf', label: 'T / F', pollType: 'boolean', options: ['True', 'False'] },
  { id: 'yn', label: 'Yes / No', pollType: 'boolean', options: ['Yes', 'No'] },
  {
    id: 'gotit',
    label: 'Got it?',
    pollType: 'understanding',
    options: ['Clear ✓', 'Somewhat', 'Need Recap'],
  },
];

const TIMER_OPTIONS = [
  { value: 0, label: 'Off' },
  { value: 30, label: '30s' },
  { value: 60, label: '60s' },
  { value: 120, label: '2m' },
  { value: 300, label: '5m' },
];

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

const LTR_TEXT_STYLE: React.CSSProperties = {
  direction: 'ltr',
  unicodeBidi: 'plaintext',
  textAlign: 'left',
};

function inferPresetId(pollType: LivePollType, options: string[]): string {
  if (pollType === 'multiple') return 'multi';
  if (pollType === 'understanding') return 'gotit';
  if (pollType === 'boolean') {
    const first = (options[0] || '').toLowerCase();
    return first.startsWith('yes') ? 'yn' : 'tf';
  }
  return 'mcq';
}

/**
 * High-performance, solid-surface poll composer isolated from classroom timers.
 * Enforces explicit LTR + IME composition guards so Hindi/Devanagari & math symbols
 * never reverse or drop characters while typing.
 */
export const LivePollComposer = React.memo<LivePollComposerProps>(
  ({ onLaunch, onCancel, disabled = false, initialPoll = null }) => {
    const [question, setQuestion] = useState(initialPoll?.question || '');
    const [pollType, setPollType] = useState<LivePollType>(initialPoll?.pollType || 'single');
    const [activePreset, setActivePreset] = useState<string>(
      initialPoll ? inferPresetId(initialPoll.pollType, initialPoll.options) : 'mcq'
    );
    const [options, setOptions] = useState<string[]>(
      initialPoll && initialPoll.options.length >= 2 ? [...initialPoll.options] : ['', '', '', '']
    );
    const [correctIdx, setCorrectIdx] = useState<number | null>(
      initialPoll?.correctIdx ?? null
    );
    const [correctIdxs, setCorrectIdxs] = useState<number[]>(
      initialPoll?.correctIdxs
        ? [...initialPoll.correctIdxs]
        : initialPoll?.correctIdx !== null && initialPoll?.correctIdx !== undefined
        ? [initialPoll.correctIdx]
        : []
    );
    const [durationSec, setDurationSec] = useState<number>(initialPoll?.durationSec ?? 60);
    const [submitting, setSubmitting] = useState(false);
    const [formError, setFormError] = useState<string | null>(null);

    // Track active IME composition (Devanagari, Indic, CJK, accented input)
    const isComposingRef = useRef(false);

    useEffect(() => {
      if (initialPoll) {
        setQuestion(initialPoll.question);
        setPollType(initialPoll.pollType);
        setActivePreset(inferPresetId(initialPoll.pollType, initialPoll.options));
        setOptions(initialPoll.options.length >= 2 ? [...initialPoll.options] : ['', '']);
        setCorrectIdx(initialPoll.correctIdx ?? null);
        setCorrectIdxs(
          initialPoll.correctIdxs
            ? [...initialPoll.correctIdxs]
            : initialPoll.correctIdx !== null && initialPoll.correctIdx !== undefined
            ? [initialPoll.correctIdx]
            : []
        );
        setDurationSec(initialPoll.durationSec ?? 60);
        setFormError(null);
      }
    }, [initialPoll]);

    const stopParentEvent = useCallback((e: React.SyntheticEvent) => {
      e.stopPropagation();
    }, []);

    const handlePresetClick = useCallback((preset: QuickPreset) => {
      setActivePreset(preset.id);
      setPollType(preset.pollType);
      setOptions((prev) => {
        if (
          (preset.pollType === 'single' || preset.pollType === 'multiple') &&
          prev.some((o) => o.trim().length > 0) &&
          preset.id !== 'tf' &&
          preset.id !== 'yn' &&
          preset.id !== 'gotit'
        ) {
          return prev;
        }
        return [...preset.options];
      });
      if (preset.pollType !== 'multiple') {
        setCorrectIdxs((prev) => {
          if (prev.length > 0) setCorrectIdx(prev[0]);
          return prev.slice(0, 1);
        });
      }
      setFormError(null);
    }, []);

    const handleOptionChange = useCallback((idx: number, value: string) => {
      setOptions((prev) => prev.map((item, i) => (i === idx ? value : item)));
      setFormError(null);
    }, []);

    const handleToggleCorrect = useCallback(
      (idx: number) => {
        if (pollType === 'multiple') {
          setCorrectIdxs((prev) => {
            const exists = prev.includes(idx);
            const next = exists ? prev.filter((i) => i !== idx) : [...prev, idx].sort((a, b) => a - b);
            setCorrectIdx(next.length > 0 ? next[0] : null);
            return next;
          });
        } else {
          setCorrectIdx((prev) => {
            const next = prev === idx ? null : idx;
            setCorrectIdxs(next !== null ? [next] : []);
            return next;
          });
        }
      },
      [pollType]
    );

    const handleAddOption = useCallback(() => {
      setOptions((prev) => (prev.length >= 6 ? prev : [...prev, '']));
    }, []);

    const handleRemoveOption = useCallback((idx: number) => {
      setOptions((prev) => {
        if (prev.length <= 2) return prev;
        return prev.filter((_, i) => i !== idx);
      });
      setCorrectIdx((prev) => {
        if (prev === null) return null;
        if (prev === idx) return null;
        return prev > idx ? prev - 1 : prev;
      });
      setCorrectIdxs((prev) =>
        prev
          .filter((i) => i !== idx)
          .map((i) => (i > idx ? i - 1 : i))
      );
    }, []);

    const handleMoveOption = useCallback((idx: number, delta: -1 | 1) => {
      const target = idx + delta;
      setOptions((prev) => {
        if (target < 0 || target >= prev.length) return prev;
        const copy = [...prev];
        const tmp = copy[idx];
        copy[idx] = copy[target];
        copy[target] = tmp;
        return copy;
      });
      setCorrectIdx((prev) => {
        if (prev === idx) return target;
        if (prev === target) return idx;
        return prev;
      });
      setCorrectIdxs((prev) =>
        prev
          .map((i) => (i === idx ? target : i === target ? idx : i))
          .sort((a, b) => a - b)
      );
    }, []);

    const handleSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (submitting || disabled || isComposingRef.current) return;

      const trimmedQ = question.trim();
      if (!trimmedQ) {
        setFormError('Please type your poll question first.');
        return;
      }

      const cleanPairs = options
        .map((text, idx) => ({ text: text.trim(), origIdx: idx }))
        .filter((item) => item.text.length > 0);

      if (cleanPairs.length < 2) {
        setFormError('Please enter at least 2 answer options.');
        return;
      }

      const mappedCorrectIdxs = cleanPairs
        .map((item, newIdx) =>
          (pollType === 'multiple'
            ? correctIdxs.includes(item.origIdx)
            : correctIdx === item.origIdx)
            ? newIdx
            : -1
        )
        .filter((i) => i >= 0);

      const mappedCorrectIdx = mappedCorrectIdxs.length > 0 ? mappedCorrectIdxs[0] : null;

      setSubmitting(true);
      setFormError(null);
      try {
        await onLaunch({
          editPollId: initialPoll?.id || null,
          question: trimmedQ,
          pollType,
          options: cleanPairs.map((item) => item.text),
          correctIdx: mappedCorrectIdx,
          correctIdxs: mappedCorrectIdxs,
          durationSec,
        });
        if (!initialPoll) {
          setQuestion('');
          setCorrectIdx(null);
          setCorrectIdxs([]);
          setOptions(
            activePreset === 'tf'
              ? ['True', 'False']
              : activePreset === 'yn'
              ? ['Yes', 'No']
              : activePreset === 'gotit'
              ? ['Clear ✓', 'Somewhat', 'Need Recap']
              : ['', '', '', '']
          );
        }
      } catch (err: any) {
        setFormError(err?.message || 'Could not launch poll. Please try again.');
      } finally {
        setSubmitting(false);
      }
    };

    const isFixedOptions = pollType === 'boolean' || pollType === 'understanding';
    const isEditing = Boolean(initialPoll);

    return (
      <form
        onSubmit={handleSubmit}
        onPointerDown={stopParentEvent}
        onMouseDown={stopParentEvent}
        onClick={stopParentEvent}
        onKeyDown={stopParentEvent}
        onKeyUp={stopParentEvent}
        dir="ltr"
        style={LTR_TEXT_STYLE}
        data-no-autohide
        className="select-text p-3.5 rounded-2xl bg-[#0d1526] border border-white/15 shadow-lg space-y-3 text-left"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-white">
            <span className="w-6 h-6 rounded-lg bg-blue-600/25 border border-blue-400/35 flex items-center justify-center">
              <BarChart2 className="w-3.5 h-3.5 text-blue-300" />
            </span>
            <span>{isEditing ? 'Edit Poll' : 'New Live Poll'}</span>
          </div>
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              aria-label="Cancel poll"
              className="w-7 h-7 rounded-lg bg-white/8 hover:bg-white/15 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* 1-Tap Preset Chips */}
        <div className="grid grid-cols-5 gap-1 p-1 rounded-xl bg-[#070d19] border border-white/8">
          {QUICK_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => handlePresetClick(preset)}
              className={`py-1.5 px-1 rounded-lg text-[10px] font-bold transition cursor-pointer whitespace-nowrap ${
                activePreset === preset.id
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white hover:bg-white/5'
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>

        {/* Question Input — explicit LTR + IME safe (Hindi & English & Math) */}
        <div className="space-y-1">
          <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Question
          </label>
          <textarea
            dir="ltr"
            lang="en"
            style={LTR_TEXT_STYLE}
            rows={2}
            value={question}
            onCompositionStart={() => {
              isComposingRef.current = true;
            }}
            onCompositionEnd={(e) => {
              isComposingRef.current = false;
              setQuestion((e.target as HTMLTextAreaElement).value);
            }}
            onChange={(e) => {
              setQuestion(e.target.value);
              if (formError) setFormError(null);
            }}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (isComposingRef.current) return;
            }}
            placeholder="Write your question in Hindi or English..."
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            className="w-full px-3 py-2 rounded-xl bg-[#070d19] border border-white/15 focus:border-blue-500 outline-none text-xs leading-relaxed text-white placeholder:text-slate-500 resize-none text-left select-text"
          />
        </div>

        {/* Options List */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              {pollType === 'multiple'
                ? 'Options (tick all correct)'
                : 'Options (tap ✓ for correct)'}
            </label>
            {!isFixedOptions && options.length < 6 && (
              <button
                type="button"
                onClick={handleAddOption}
                className="text-[10px] font-bold text-blue-400 hover:text-blue-300 flex items-center gap-0.5 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3 h-3" /> Add
              </button>
            )}
          </div>

          <div className="space-y-1.5">
            {options.map((opt, idx) => {
              const isCorrect =
                pollType === 'multiple' ? correctIdxs.includes(idx) : correctIdx === idx;
              return (
                <div key={idx} className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleToggleCorrect(idx)}
                    title={isCorrect ? 'Unmark correct answer' : 'Mark as correct answer'}
                    className={`w-7 h-8 rounded-lg flex items-center justify-center shrink-0 border transition cursor-pointer ${
                      isCorrect
                        ? 'bg-emerald-600 border-emerald-400 text-white'
                        : 'bg-[#070d19] border-white/15 text-slate-500 hover:text-emerald-400'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  </button>
                  <input
                    type="text"
                    dir="ltr"
                    style={LTR_TEXT_STYLE}
                    value={opt}
                    readOnly={isFixedOptions}
                    onCompositionStart={() => {
                      isComposingRef.current = true;
                    }}
                    onCompositionEnd={(e) => {
                      isComposingRef.current = false;
                      handleOptionChange(idx, (e.target as HTMLInputElement).value);
                    }}
                    onChange={(e) => handleOptionChange(idx, e.target.value)}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Enter' && isComposingRef.current) {
                        e.preventDefault();
                      }
                    }}
                    placeholder={`Option ${OPTION_LETTERS[idx] || idx + 1}`}
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck={false}
                    className={`flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-[#070d19] border outline-none text-xs text-white placeholder:text-slate-500 text-left select-text ${
                      isCorrect
                        ? 'border-emerald-500/75'
                        : 'border-white/15 focus:border-blue-500'
                    } ${isFixedOptions ? 'opacity-85 cursor-default' : ''}`}
                  />
                  {!isFixedOptions && (
                    <div className="flex flex-col gap-0.5 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => handleMoveOption(idx, -1)}
                        title="Move option up"
                        className="w-5 h-3.5 rounded bg-[#070d19] border border-white/10 text-slate-400 hover:text-white disabled:opacity-25 flex items-center justify-center cursor-pointer"
                      >
                        <ArrowUp className="w-2.5 h-2.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === options.length - 1}
                        onClick={() => handleMoveOption(idx, 1)}
                        title="Move option down"
                        className="w-5 h-3.5 rounded bg-[#070d19] border border-white/10 text-slate-400 hover:text-white disabled:opacity-25 flex items-center justify-center cursor-pointer"
                      >
                        <ArrowDown className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  )}
                  {!isFixedOptions && options.length > 2 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveOption(idx)}
                      title="Remove option"
                      className="w-7 h-8 rounded-lg bg-[#070d19] border border-white/12 text-slate-400 hover:text-rose-400 hover:border-rose-500/40 flex items-center justify-center shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Inline Timer Pill Buttons */}
        <div className="space-y-1">
          <label className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
            <Clock className="w-3 h-3" /> Timer
          </label>
          <div className="grid grid-cols-5 gap-1">
            {TIMER_OPTIONS.map((t) => (
              <button
                key={t.value}
                type="button"
                onClick={() => setDurationSec(t.value)}
                className={`h-7 rounded-lg text-[10px] font-bold border transition cursor-pointer tabular-nums ${
                  durationSec === t.value
                    ? 'bg-blue-600/30 border-blue-400 text-blue-100'
                    : 'bg-[#070d19] border-white/10 text-slate-400 hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* Inline Error Banner */}
        {formError && (
          <div className="px-2.5 py-2 rounded-xl bg-rose-950/80 border border-rose-500/40 text-[11px] font-semibold text-rose-200 leading-snug">
            {formError}
          </div>
        )}

        {/* Submit Button */}
        <button
          type="submit"
          disabled={submitting || disabled}
          className="w-full h-10 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 active:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-md shadow-blue-600/25 transition cursor-pointer"
        >
          {submitting ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>{isEditing ? 'Saving Poll...' : 'Launching Poll...'}</span>
            </>
          ) : isEditing ? (
            <>
              <Save className="w-3.5 h-3.5" />
              <span>Save Poll Changes</span>
            </>
          ) : (
            <>
              <Send className="w-3.5 h-3.5" />
              <span>Launch Poll to Class</span>
            </>
          )}
        </button>
      </form>
    );
  }
);

LivePollComposer.displayName = 'LivePollComposer';
