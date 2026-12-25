import React, { useState, useCallback } from 'react';
import { BarChart2, Plus, Trash2, CheckCircle2, Clock, Send, Loader2, X } from 'lucide-react';
import type { LivePollType } from '../types';

export interface LaunchPollPayload {
  question: string;
  pollType: LivePollType;
  options: string[];
  correctIdx: number | null;
  durationSec: number;
}

interface LivePollComposerProps {
  onLaunch: (payload: LaunchPollPayload) => Promise<void> | void;
  onCancel?: () => void;
  disabled?: boolean;
}

interface QuickPreset {
  id: string;
  label: string;
  pollType: LivePollType;
  options: string[];
}

const QUICK_PRESETS: QuickPreset[] = [
  { id: 'mcq', label: 'MCQ A–D', pollType: 'single', options: ['', '', '', ''] },
  { id: 'tf', label: 'True / False', pollType: 'boolean', options: ['True', 'False'] },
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

/**
 * High-performance, solid-surface poll composer isolated from classroom timers.
 * Avoids native <select> popups and backdrop blurs that freeze rotated mobile layers.
 */
export const LivePollComposer = React.memo<LivePollComposerProps>(
  ({ onLaunch, onCancel, disabled = false }) => {
    const [question, setQuestion] = useState('');
    const [activePreset, setActivePreset] = useState<string>('mcq');
    const [pollType, setPollType] = useState<LivePollType>('single');
    const [options, setOptions] = useState<string[]>(['', '', '', '']);
    const [correctIdx, setCorrectIdx] = useState<number | null>(null);
    const [durationSec, setDurationSec] = useState<number>(60);
    const [submitting, setSubmitting] = useState(false);
    const [formError, setFormError] = useState<string | null>(null);

    const stopParentEvent = useCallback((e: React.SyntheticEvent) => {
      e.stopPropagation();
    }, []);

    const handlePresetClick = useCallback((preset: QuickPreset) => {
      setActivePreset(preset.id);
      setPollType(preset.pollType);
      setOptions([...preset.options]);
      setCorrectIdx(null);
      setFormError(null);
    }, []);

    const handleOptionChange = useCallback((idx: number, value: string) => {
      setOptions((prev) => prev.map((item, i) => (i === idx ? value : item)));
      setFormError(null);
    }, []);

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
    }, []);

    const handleSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (submitting || disabled) return;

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

      const mappedCorrectIdx =
        correctIdx !== null
          ? cleanPairs.findIndex((item) => item.origIdx === correctIdx)
          : -1;

      setSubmitting(true);
      setFormError(null);
      try {
        await onLaunch({
          question: trimmedQ,
          pollType,
          options: cleanPairs.map((item) => item.text),
          correctIdx: mappedCorrectIdx >= 0 ? mappedCorrectIdx : null,
          durationSec,
        });
        setQuestion('');
        setCorrectIdx(null);
        setOptions(
          activePreset === 'tf'
            ? ['True', 'False']
            : activePreset === 'yn'
            ? ['Yes', 'No']
            : activePreset === 'gotit'
            ? ['Clear ✓', 'Somewhat', 'Need Recap']
            : ['', '', '', '']
        );
      } catch (err: any) {
        setFormError(err?.message || 'Could not launch poll. Please try again.');
      } finally {
        setSubmitting(false);
      }
    };

    const isFixedOptions = pollType === 'boolean' || pollType === 'understanding';

    return (
      <form
        onSubmit={handleSubmit}
        onPointerDown={stopParentEvent}
        onMouseDown={stopParentEvent}
        onClick={stopParentEvent}
        onKeyDown={stopParentEvent}
        onKeyUp={stopParentEvent}
        dir="ltr"
        data-no-autohide
        className="select-text p-3.5 rounded-2xl bg-[#0d1526] border border-white/15 shadow-lg space-y-3 text-left"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-white">
            <span className="w-6 h-6 rounded-lg bg-blue-600/25 border border-blue-400/35 flex items-center justify-center">
              <BarChart2 className="w-3.5 h-3.5 text-blue-300" />
            </span>
            <span>New Live Poll</span>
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
        <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[#070d19] border border-white/8">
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

        {/* Question Input — standard LTR, native IME friendly (Hindi & English) */}
        <div className="space-y-1">
          <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Question
          </label>
          <textarea
            dir="ltr"
            rows={2}
            value={question}
            onChange={(e) => {
              setQuestion(e.target.value);
              if (formError) setFormError(null);
            }}
            onKeyDown={stopParentEvent}
            placeholder="Write your question in Hindi or English..."
            autoComplete="off"
            className="w-full px-3 py-2 rounded-xl bg-[#070d19] border border-white/15 focus:border-blue-500 outline-none text-xs leading-relaxed text-white placeholder:text-slate-500 resize-none text-left select-text"
          />
        </div>

        {/* Options List */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Options (tap ✓ for correct)
            </label>
            {!isFixedOptions && options.length < 6 && (
              <button
                type="button"
                onClick={handleAddOption}
                className="text-[10px] font-bold text-blue-400 hover:text-blue-300 flex items-center gap-0.5 cursor-pointer"
              >
                <Plus className="w-3 h-3" /> Add
              </button>
            )}
          </div>

          <div className="space-y-1.5">
            {options.map((opt, idx) => {
              const isCorrect = correctIdx === idx;
              return (
                <div key={idx} className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCorrectIdx(isCorrect ? null : idx)}
                    title={isCorrect ? 'Unmark correct answer' : 'Mark as correct answer'}
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border transition cursor-pointer ${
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
                    value={opt}
                    readOnly={isFixedOptions}
                    onChange={(e) => handleOptionChange(idx, e.target.value)}
                    onKeyDown={stopParentEvent}
                    placeholder={`Option ${OPTION_LETTERS[idx] || idx + 1}`}
                    autoComplete="off"
                    className={`flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-[#070d19] border outline-none text-xs text-white placeholder:text-slate-500 text-left select-text ${
                      isCorrect
                        ? 'border-emerald-500/75'
                        : 'border-white/15 focus:border-blue-500'
                    } ${isFixedOptions ? 'opacity-85 cursor-default' : ''}`}
                  />
                  {!isFixedOptions && options.length > 2 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveOption(idx)}
                      title="Remove option"
                      className="w-8 h-8 rounded-lg bg-[#070d19] border border-white/12 text-slate-400 hover:text-rose-400 hover:border-rose-500/40 flex items-center justify-center shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Inline Timer Pill Buttons (NO native <select> so rotated mobile browsers never freeze) */}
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
                className={`h-7 rounded-lg text-[10px] font-bold border transition cursor-pointer ${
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
              <span>Launching Poll...</span>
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
