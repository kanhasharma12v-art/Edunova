import React, { useState } from 'react';
import {
  ArrowLeft,
  X,
  Plus,
  Trash2,
  Upload,
  FileText,
  Loader2,
  CheckCircle2,
  Sparkles,
  AlertCircle,
  Library,
  BookmarkPlus,
} from 'lucide-react';
import { Quiz, QuizQuestion } from '../types';
import { SUBJECTS } from '../lib/constants';
import { useAuth } from '../context/AuthContext';
import {
  deleteFromQuestionBank,
  fetchQuestionBank,
  saveToQuestionBank,
  type QuestionBankItem,
} from '../lib/instituteOpsClient';

interface CreateCustomTestModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaveQuiz: (quiz: Omit<Quiz, 'id' | 'createdAt'>) => Promise<Quiz>;
  defaultSubject?: string;
  defaultChapter?: string;
  defaultSubjectFolderId?: string;
  defaultChapterFolderId?: string;
  defaultCategory?: 'dpp' | 'test';
  defaultClassLevel?: string;
  createdBy?: string;
}

const CLASS_OPTIONS = ['Class 9', 'Class 10', 'Class 11', 'Class 12', 'All Classes'];

function createBlankQuestion(): QuizQuestion {
  return {
    question: '',
    options: ['', '', '', ''],
    correctOption: 0,
    explanation: '',
  };
}

function parseBulkQuestions(raw: string): QuizQuestion[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];

  // 1) Try JSON array format first
  if (trimmed.startsWith('[')) {
    const parsed = JSON.parse(trimmed);
    if (!Array.isArray(parsed)) throw new Error('JSON must be an array of questions.');
    return parsed
      .map((item: any) => {
        const opts = Array.isArray(item.options) ? item.options.map(String) : [];
        while (opts.length < 4) opts.push('');
        const correctIdx =
          typeof item.correctOption === 'number'
            ? item.correctOption
            : typeof item.answer === 'string'
            ? Math.max(0, ['A', 'B', 'C', 'D'].indexOf(item.answer.trim().toUpperCase()[0] || 'A'))
            : 0;
        return {
          question: String(item.question || '').trim(),
          options: opts.slice(0, 4),
          correctOption: Math.max(0, Math.min(3, correctIdx)),
          explanation: String(item.explanation || '').trim(),
        };
      })
      .filter((q) => q.question.length > 0);
  }

  // 2) Structured plain text parser:
  //    Q: ...
  //    A) ...  B) ...  C) ...  D) ...
  //    Ans: B
  //    Exp: ...
  const blocks = trimmed.split(/\n\s*\n+/).filter((b) => b.trim());
  const results: QuizQuestion[] = [];
  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    let qText = '';
    const opts: string[] = ['', '', '', ''];
    let correctOption = 0;
    let explanation = '';

    for (const line of lines) {
      const ansMatch = line.match(/^(?:ans(?:wer)?|correct)\s*[:=-]\s*([A-Da-d1-4])/i);
      const expMatch = line.match(/^(?:exp(?:lanation)?|sol(?:ution)?)\s*[:=-]\s*(.+)/i);
      const optMatch = line.match(/^([A-Da-d])[).:-]\s*(.+)/);
      const qMatch = line.match(/^(?:q(?:uestion)?\s*\d*\s*[:.)-]\s*|\d+[).]\s*)(.+)/i);

      if (ansMatch) {
        const ch = ansMatch[1].toUpperCase();
        const map: Record<string, number> = { A: 0, B: 1, C: 2, D: 3, '1': 0, '2': 1, '3': 2, '4': 3 };
        correctOption = map[ch] ?? 0;
      } else if (expMatch) {
        explanation = expMatch[1].trim();
      } else if (optMatch) {
        const idx = optMatch[1].toUpperCase().charCodeAt(0) - 65;
        if (idx >= 0 && idx < 4) opts[idx] = optMatch[2].trim();
      } else if (qMatch && !qText) {
        qText = qMatch[1].trim();
      } else if (!qText) {
        qText = line;
      }
    }

    if (qText && opts.some(Boolean)) {
      results.push({ question: qText, options: opts, correctOption, explanation });
    }
  }
  return results;
}

export const CreateCustomTestModal: React.FC<CreateCustomTestModalProps> = ({
  isOpen,
  onClose,
  onSaveQuiz,
  defaultSubject,
  defaultChapter,
  defaultSubjectFolderId,
  defaultChapterFolderId,
  defaultCategory = 'test',
  defaultClassLevel,
  createdBy,
}) => {
  const { sessionToken } = useAuth();
  const [mode, setMode] = useState<'builder' | 'bulk' | 'bank'>('builder');
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState(defaultSubject || SUBJECTS[0].name);
  const [chapter, setChapter] = useState(defaultChapter || '');
  const [classLevel, setClassLevel] = useState(defaultClassLevel || 'Class 11');
  const [durationMinutes, setDurationMinutes] = useState(15);
  const [availableFrom, setAvailableFrom] = useState('');
  const [availableUntil, setAvailableUntil] = useState('');
  const [maxAttempts, setMaxAttempts] = useState<number>(0); // 0 = unlimited
  const [positiveMarks, setPositiveMarks] = useState<number>(1);
  const [negativeMarks, setNegativeMarks] = useState<number>(0);
  const [gradingLabel, setGradingLabel] = useState('');
  const [passingPercentage, setPassingPercentage] = useState<number>(60);
  const [shuffleOptions, setShuffleOptions] = useState<boolean>(true);
  const [antiCheatTabWarnings, setAntiCheatTabWarnings] = useState<boolean>(true);
  const [description, setDescription] = useState('');
  const [questions, setQuestions] = useState<QuizQuestion[]>([createBlankQuestion()]);
  const [bulkText, setBulkText] = useState('');
  const [bankItems, setBankItems] = useState<QuestionBankItem[]>([]);
  const [loadingBank, setLoadingBank] = useState(false);

  const [attachmentUrl, setAttachmentUrl] = useState('');
  const [attachmentName, setAttachmentName] = useState('');
  const [uploadingPdf, setUploadingPdf] = useState(false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bulkNotice, setBulkNotice] = useState<string | null>(null);

  React.useEffect(() => {
    if (!isOpen || mode !== 'bank') return;
    setLoadingBank(true);
    void fetchQuestionBank(sessionToken)
      .then((items) => setBankItems(items))
      .finally(() => setLoadingBank(false));
  }, [isOpen, mode, sessionToken]);

  if (!isOpen) return null;

  const updateQuestion = (index: number, patch: Partial<QuizQuestion>) => {
    setQuestions((prev) => prev.map((q, i) => (i === index ? { ...q, ...patch } : q)));
  };

  const updateOption = (qIndex: number, optIndex: number, value: string) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIndex) return q;
        const nextOpts = [...q.options];
        nextOpts[optIndex] = value;
        return { ...q, options: nextOpts };
      })
    );
  };

  const handleUploadPdf = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setError('Please select a PDF file for the question paper.');
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setError('Question paper PDF must be smaller than 20 MB.');
      return;
    }
    setError(null);
    setUploadingPdf(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(reader.error || new Error('Read failed'));
        reader.readAsDataURL(file);
      });

      const res = await fetch('/api/upload/media', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dataUrl,
          fileName: file.name,
          mimeType: 'application/pdf',
          folder: 'materials',
          convertWebP: false,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.url) {
        throw new Error(data?.error || 'PDF upload failed.');
      }
      setAttachmentUrl(data.url);
      setAttachmentName(file.name);
    } catch (err: any) {
      setError(err?.message || 'Failed to upload question paper PDF.');
    } finally {
      setUploadingPdf(false);
    }
  };

  const handleParseBulk = () => {
    setError(null);
    setBulkNotice(null);
    try {
      const parsed = parseBulkQuestions(bulkText);
      if (parsed.length === 0) {
        setError('Could not find any questions. Please check the format and try again.');
        return;
      }
      setQuestions(parsed);
      setBulkNotice(`Imported ${parsed.length} question(s). Review them below and save!`);
      setMode('builder');
    } catch (err: any) {
      setError(err?.message || 'Invalid JSON or question format.');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!title.trim()) {
      setError('Please enter a test title.');
      return;
    }
    const validQuestions = questions
      .map((q) => ({
        ...q,
        question: q.question.trim(),
        options: q.options.map((o) => o.trim()),
        explanation: q.explanation.trim(),
      }))
      .filter((q) => q.question && q.options.filter(Boolean).length >= 2);

    if (validQuestions.length === 0) {
      setError('Add at least 1 complete question with 2 or more options.');
      return;
    }

    setSaving(true);
    try {
      if (availableFrom && availableUntil && new Date(availableUntil).getTime() <= new Date(availableFrom).getTime()) {
        setSaving(false);
        setError('Test close time must be after the open time.');
        return;
      }

      await onSaveQuiz({
        title: title.trim(),
        subject: subject.trim() || SUBJECTS[0].name,
        chapter: chapter.trim() || 'General',
        subjectFolderId: defaultSubjectFolderId,
        chapterFolderId: defaultChapterFolderId,
        category: defaultCategory,
        classLevel,
        durationMinutes: Math.max(1, Number(durationMinutes) || 15),
        availableFrom: availableFrom ? new Date(availableFrom).toISOString() : undefined,
        availableUntil: availableUntil ? new Date(availableUntil).toISOString() : undefined,
        maxAttempts: maxAttempts > 0 ? maxAttempts : undefined,
        positiveMarks: Math.max(0.25, Number(positiveMarks) || 1),
        negativeMarks: Math.max(0, Number(negativeMarks) || 0),
        gradingLabel: gradingLabel.trim() || undefined,
        passingPercentage: Math.max(10, Math.min(100, Math.round(Number(passingPercentage) || 60))),
        shuffleOptions,
        antiCheatTabWarnings,
        description: description.trim() || undefined,
        source: 'teacher',
        createdBy: createdBy || 'Faculty',
        attachmentUrl: attachmentUrl || undefined,
        attachmentName: attachmentName || undefined,
        questions: validQuestions,
      });

      // Reset form cleanly
      setTitle('');
      setChapter('');
      setDescription('');
      setAvailableFrom('');
      setAvailableUntil('');
      setMaxAttempts(0);
      setPositiveMarks(1);
      setNegativeMarks(0);
      setGradingLabel('');
      setPassingPercentage(60);
      setQuestions([createBlankQuestion()]);
      setBulkText('');
      setAttachmentUrl('');
      setAttachmentName('');
      setBulkNotice(null);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Could not publish custom test.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[90] edunova-canvas text-slate-900 dark:text-slate-100 overflow-y-auto animate-page-enter">
      {/* Sticky Dedicated Page Header */}
      <header className="sticky top-0 z-20 glass-bar pt-safe">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3">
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
              <h1 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white truncate">
                Upload Custom Test
              </h1>
              <p className="text-[11px] font-medium text-slate-500 dark:text-violet-200/70 truncate">
                Create MCQ tests or bulk-import questions for full-page exam mode
              </p>
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-5 sm:py-8 pb-16">
        <form onSubmit={handleSave} className="glass-panel rounded-[26px] p-5 sm:p-7 space-y-5">
          {/* Test Metadata */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                Test Title *
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Chapter 4 Weekly Physics Test"
                className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">Subject</label>
              <input
                type="text"
                list="edunova-test-subjects"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Type or select subject"
                className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-xs font-semibold text-slate-900 dark:text-white"
              />
              <datalist id="edunova-test-subjects">
                {SUBJECTS.map((s) => (
                  <option key={s.id} value={s.name} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">Chapter / Topic</label>
              <input
                type="text"
                value={chapter}
                onChange={(e) => setChapter(e.target.value)}
                placeholder="e.g. Laws of Motion"
                className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 text-xs text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">Class</label>
              <select
                value={classLevel}
                onChange={(e) => setClassLevel(e.target.value)}
                className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-xs font-semibold text-slate-900 dark:text-white"
              >
                {CLASS_OPTIONS.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                Duration (Minutes)
              </label>
              <input
                type="number"
                min={1}
                max={240}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 text-xs font-bold text-slate-900 dark:text-white tabular-nums"
              />
              <div className="flex flex-wrap gap-1 mt-1.5">
                {[5, 10, 15, 30, 45, 60].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setDurationMinutes(m)}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-colors cursor-pointer ${
                      Number(durationMinutes) === m
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/50'
                    }`}
                  >
                    {m}m
                  </button>
                ))}
              </div>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                Instructions / Description (Optional)
              </label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="e.g. Attempt all questions. No negative marking."
                className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 text-xs text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                Window Opens (Optional)
              </label>
              <input
                type="datetime-local"
                value={availableFrom}
                onChange={(e) => setAvailableFrom(e.target.value)}
                className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-xs text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                Window Closes (Optional)
              </label>
              <input
                type="datetime-local"
                value={availableUntil}
                onChange={(e) => setAvailableUntil(e.target.value)}
                className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-xs text-slate-900 dark:text-white"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                Student Attempt Limit
              </label>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { value: 0, label: 'Unlimited' },
                  { value: 1, label: '1 Attempt' },
                  { value: 2, label: '2 Attempts' },
                  { value: 3, label: '3 Attempts' },
                  { value: 5, label: '5 Attempts' },
                ].map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setMaxAttempts(opt.value)}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer border ${
                      maxAttempts === opt.value
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Marking Scheme & Custom Grading */}
            <div className="sm:col-span-2 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  Marking Scheme &amp; Grading
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { label: '+1 / 0 Standard', pos: 1, neg: 0, pass: 60 },
                    { label: '+4 / -1 JEE/NEET', pos: 4, neg: 1, pass: 50 },
                    { label: '+4 / 0 No Neg', pos: 4, neg: 0, pass: 60 },
                  ].map((preset) => {
                    const active = positiveMarks === preset.pos && negativeMarks === preset.neg;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          setPositiveMarks(preset.pos);
                          setNegativeMarks(preset.neg);
                          setPassingPercentage(preset.pass);
                          setGradingLabel(preset.label);
                        }}
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-bold cursor-pointer border transition ${
                          active
                            ? 'bg-violet-600 text-white border-violet-600'
                            : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 mb-1">Correct (+)</label>
                  <input
                    type="number"
                    min={0.25}
                    step={0.25}
                    value={positiveMarks}
                    onChange={(e) => setPositiveMarks(Math.max(0.25, Number(e.target.value) || 1))}
                    className="w-full h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs font-bold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 mb-1">Wrong (−)</label>
                  <input
                    type="number"
                    min={0}
                    step={0.25}
                    value={negativeMarks}
                    onChange={(e) => setNegativeMarks(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs font-bold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 mb-1">Pass %</label>
                  <input
                    type="number"
                    min={10}
                    max={100}
                    value={passingPercentage}
                    onChange={(e) => setPassingPercentage(Math.max(10, Math.min(100, Number(e.target.value) || 60)))}
                    className="w-full h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs font-bold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 mb-1">Scale Label</label>
                  <input
                    type="text"
                    value={gradingLabel}
                    onChange={(e) => setGradingLabel(e.target.value)}
                    placeholder="e.g. NEET Pattern"
                    className="w-full h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-4 pt-1 border-t border-slate-200/70 dark:border-slate-700/70">
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={shuffleOptions}
                    onChange={(e) => setShuffleOptions(e.target.checked)}
                    className="rounded"
                  />
                  Shuffle options per student
                </label>
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={antiCheatTabWarnings}
                    onChange={(e) => setAntiCheatTabWarnings(e.target.checked)}
                    className="rounded"
                  />
                  Warn on tab switch during exam
                </label>
              </div>
            </div>
          </div>

          {/* Optional Question Paper PDF Attachment */}
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-dashed border-slate-300 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-sky-100 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                  {attachmentName || 'Attach Question Paper PDF (Optional)'}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Students can open it in the full-page PDF viewer during the test.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <label className="h-8 px-3 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:opacity-90">
                {uploadingPdf ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                <span>{uploadingPdf ? 'Uploading...' : attachmentUrl ? 'Replace PDF' : 'Upload PDF'}</span>
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  onChange={handleUploadPdf}
                  className="hidden"
                  disabled={uploadingPdf}
                />
              </label>
              {attachmentUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setAttachmentUrl('');
                    setAttachmentName('');
                  }}
                  className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                  title="Remove PDF"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {/* Mode Toggle */}
          <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
            <button
              type="button"
              onClick={() => setMode('builder')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition ${
                mode === 'builder'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              Question Builder ({questions.length})
            </button>
            <button
              type="button"
              onClick={() => setMode('bulk')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition inline-flex items-center gap-1 ${
                mode === 'bulk'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Quick Bulk Import</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('bank')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition inline-flex items-center gap-1 ${
                mode === 'bank'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Library className="w-3.5 h-3.5" />
              <span>Question Bank</span>
            </button>
          </div>

          {bulkNotice && (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{bulkNotice}</span>
            </div>
          )}

          {mode === 'bank' ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Import saved MCQs into this test with one tap.
                </p>
                <span className="text-[11px] font-bold text-slate-500 tabular-nums">
                  {bankItems.length} saved
                </span>
              </div>
              {loadingBank ? (
                <p className="text-xs text-slate-500 py-4 text-center">Loading Question Bank...</p>
              ) : bankItems.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center rounded-2xl border border-dashed border-slate-300 dark:border-slate-700">
                  No saved questions yet. In Question Builder, click &ldquo;Save to Bank&rdquo; on any question to reuse it later.
                </p>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                  {bankItems.map((item) => (
                    <div
                      key={item.id}
                      className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-start justify-between gap-2.5"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-[10px] font-bold uppercase tracking-wide text-indigo-600 dark:text-indigo-400">
                          {item.subject} · {item.chapter} · {item.difficulty}
                        </p>
                        <p className="text-xs font-semibold text-slate-900 dark:text-white line-clamp-2">
                          {item.question}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setQuestions((prev) => [
                              ...prev.filter((q) => q.question.trim().length > 0),
                              {
                                question: item.question,
                                options: item.options,
                                correctOption: item.correctOption,
                                explanation: item.explanation,
                                section: item.section,
                              },
                            ]);
                            setBulkNotice('Question imported from Question Bank!');
                          }}
                          className="h-7 px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-bold cursor-pointer"
                        >
                          Add
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void deleteFromQuestionBank(item.id, sessionToken).then((ok) => {
                              if (ok) setBankItems((prev) => prev.filter((b) => b.id !== item.id));
                            })
                          }
                          className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                          title="Delete from bank"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : mode === 'bulk' ? (
            <div className="space-y-3">
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Paste questions in plain text (blank line between questions) or as a JSON array:
              </p>
              <textarea
                rows={9}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={`1. What is the SI unit of force?\nA) Joule\nB) Newton\nC) Watt\nD) Pascal\nAns: B\nExp: Force = mass × acceleration (kg·m/s² = Newton).`}
                className="w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-3.5 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
              />
              <button
                type="button"
                onClick={handleParseBulk}
                className="h-9 px-4 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold cursor-pointer"
              >
                Import into Question Builder
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {questions.map((q, qIdx) => (
                <div
                  key={qIdx}
                  className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-indigo-600 dark:text-indigo-400">
                      Question {qIdx + 1}
                    </span>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={q.section || ''}
                        onChange={(e) => updateQuestion(qIdx, { section: e.target.value })}
                        placeholder="Section (e.g. Physics)"
                        className="h-7 w-32 sm:w-40 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-[11px] text-slate-700 dark:text-slate-200"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          if (!q.question.trim() || q.options.filter(Boolean).length < 2) {
                            setError('Fill in the question and at least 2 options before saving to bank.');
                            return;
                          }
                          const saved = await saveToQuestionBank(
                            {
                              subject: subject.trim() || 'General',
                              chapter: chapter.trim() || 'General',
                              section: q.section?.trim() || undefined,
                              difficulty: 'Medium',
                              question: q.question.trim(),
                              options: q.options,
                              correctOption: q.correctOption,
                              explanation: q.explanation,
                            },
                            sessionToken
                          );
                          if (saved) {
                            setBulkNotice(`Saved Q${qIdx + 1} to Question Bank.`);
                          }
                        }}
                        className="h-7 px-2 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                        title="Save question for reuse in other tests"
                      >
                        <BookmarkPlus className="w-3 h-3" /> Save to Bank
                      </button>
                      {questions.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setQuestions((prev) => prev.filter((_, i) => i !== qIdx))}
                          className="text-xs text-slate-400 hover:text-rose-600 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Remove
                        </button>
                      )}
                    </div>
                  </div>

                  <textarea
                    rows={2}
                    value={q.question}
                    onChange={(e) => updateQuestion(qIdx, { question: e.target.value })}
                    placeholder="Enter question statement..."
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 text-xs font-medium text-slate-900 dark:text-white resize-none"
                  />

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {q.options.map((opt, optIdx) => {
                      const isCorrect = q.correctOption === optIdx;
                      return (
                        <div key={optIdx} className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => updateQuestion(qIdx, { correctOption: optIdx })}
                            title="Mark as correct option"
                            className={`w-7 h-7 rounded-lg text-xs font-black shrink-0 border cursor-pointer transition ${
                              isCorrect
                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-600 text-slate-500'
                            }`}
                          >
                            {String.fromCharCode(65 + optIdx)}
                          </button>
                          <input
                            type="text"
                            value={opt}
                            onChange={(e) => updateOption(qIdx, optIdx, e.target.value)}
                            placeholder={`Option ${String.fromCharCode(65 + optIdx)}`}
                            className="flex-1 h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs text-slate-900 dark:text-white"
                          />
                        </div>
                      );
                    })}
                  </div>

                  <input
                    type="text"
                    value={q.explanation}
                    onChange={(e) => updateQuestion(qIdx, { explanation: e.target.value })}
                    placeholder="Explanation (optional, shown after submission)"
                    className="w-full h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs text-slate-900 dark:text-white"
                  />
                </div>
              ))}

              <button
                type="button"
                onClick={() => setQuestions((prev) => [...prev, createBlankQuestion()])}
                className="w-full h-10 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:border-indigo-500 hover:text-indigo-600 inline-flex items-center justify-center gap-1.5 cursor-pointer transition"
              >
                <Plus className="w-4 h-4" />
                <span>Add Another Question</span>
              </button>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="h-10 px-4 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || uploadingPdf}
              className="h-10 px-6 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-sm"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>Publish Custom Test</span>
            </button>
          </div>
        </form>
      </main>
    </div>
  );
};
