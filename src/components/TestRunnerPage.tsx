import React, { useEffect, useState, useRef } from 'react';
import {
  ArrowLeft,
  Clock,
  CheckCircle2,
  Flag,
  ChevronLeft,
  ChevronRight,
  Award,
  AlertCircle,
  Loader2,
  Lightbulb,
  Plus,
  Check,
  RotateCcw,
  FileText,
  X,
  LayoutGrid,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Quiz, QuizQuestion } from '../types';
import { humanizeAIText } from '../lib/humanizeText';
import {
  celebrateQuizPass,
  getQuizSoundEnabled,
  isPassingQuizScore,
  primeQuizAudio,
  setQuizSoundEnabled,
} from '../lib/quizCelebration';
import { RichStudyRenderer } from './RichStudyRenderer';
import { PdfViewerPage } from './PdfViewerPage';

export interface TestMistakePayload {
  questionIndex: number;
  question: string;
  selectedAnswer: string;
  correctAnswer: string;
  explanation: string;
}

export interface TestCompletionResult {
  score: number;
  total: number;
  answers: number[];
  timeTakenSeconds: number;
  mistakes: TestMistakePayload[];
}

interface TestRunnerPageProps {
  quiz: Quiz;
  onClose: () => void;
  onComplete: (result: TestCompletionResult) => Promise<void> | void;
  onDiagnoseMistake?: (
    questionIndex: number,
    question: QuizQuestion,
    selectedOptionIdx: number | undefined
  ) => Promise<string>;
  onConvertToFlashcard?: (questionIndex: number, question: QuizQuestion) => Promise<void>;
  onOpenMistakesTab?: () => void;
  initialAnswers?: number[];
  initialIndex?: number;
  onDraftChange?: (answers: number[], currentIndex: number) => void;
}

function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const TestRunnerPage: React.FC<TestRunnerPageProps> = ({
  quiz,
  onClose,
  onComplete,
  onDiagnoseMistake,
  onConvertToFlashcard,
  onOpenMistakesTab,
  initialAnswers,
  initialIndex = 0,
  onDraftChange,
}) => {
  const totalQuestions = quiz.questions.length;
  const totalDurationSec = Math.max(60, (quiz.durationMinutes || Math.max(5, totalQuestions * 2)) * 60);

  const [currentIndex, setCurrentIndex] = useState(() =>
    Math.max(0, Math.min(Math.max(0, totalQuestions - 1), initialIndex || 0))
  );
  const [answers, setAnswers] = useState<Record<number, number>>(() => {
    const map: Record<number, number> = {};
    if (Array.isArray(initialAnswers)) {
      initialAnswers.forEach((v, idx) => {
        if (typeof v === 'number' && v >= 0 && idx < totalQuestions) {
          map[idx] = v;
        }
      });
    }
    return map;
  });
  const [markedForReview, setMarkedForReview] = useState<Record<number, boolean>>({});
  const [secondsLeft, setSecondsLeft] = useState(totalDurationSec);
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmExit, setConfirmExit] = useState(false);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [showPdfPaper, setShowPdfPaper] = useState(false);
  const [showPaletteDrawer, setShowPaletteDrawer] = useState(false);
  const [resultSummary, setResultSummary] = useState<TestCompletionResult | null>(null);

  const [diagnoses, setDiagnoses] = useState<Record<number, string>>({});
  const [diagnosingIdx, setDiagnosingIdx] = useState<number | null>(null);
  const [convertedMap, setConvertedMap] = useState<Record<number, boolean>>({});
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => getQuizSoundEnabled());

  const autoSubmittedRef = useRef(false);
  const startedAtRef = useRef<number>(Date.now());
  const celebrationCleanupRef = useRef<(() => void) | null>(null);

  // Lock body scroll for immersive full-page exam mode
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
      celebrationCleanupRef.current?.();
      celebrationCleanupRef.current = null;
    };
  }, []);

  // Persist draft answers & question position so "Continue Quiz" resumes seamlessly
  const hasMountedDraftRef = useRef(false);
  useEffect(() => {
    if (!onDraftChange || submitted) return;
    if (!hasMountedDraftRef.current) {
      hasMountedDraftRef.current = true;
      return;
    }
    const timer = window.setTimeout(() => {
      const arr = Array.from({ length: totalQuestions }, (_, idx) =>
        answers[idx] !== undefined ? answers[idx] : -1
      );
      onDraftChange(arr, currentIndex);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [answers, currentIndex, submitted, onDraftChange, totalQuestions]);

  const handleSubmitTest = async () => {
    if (submitted || submitting) return;
    primeQuizAudio();
    setSubmitting(true);
    setConfirmSubmit(false);
    try {
      let score = 0;
      const answersArr: number[] = [];
      const mistakes: TestMistakePayload[] = [];

      quiz.questions.forEach((q, idx) => {
        const picked = answers[idx];
        answersArr.push(picked ?? -1);
        if (picked === q.correctOption) {
          score++;
        } else {
          mistakes.push({
            questionIndex: idx,
            question: q.question,
            selectedAnswer: picked !== undefined && picked >= 0 ? q.options[picked] : 'Not answered',
            correctAnswer: q.options[q.correctOption],
            explanation: q.explanation,
          });
        }
      });

      const timeTakenSeconds = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
      const summary: TestCompletionResult = {
        score,
        total: totalQuestions,
        answers: answersArr,
        timeTakenSeconds,
        mistakes,
      };
      setResultSummary(summary);
      setSubmitted(true);
      await onComplete(summary);

      celebrationCleanupRef.current?.();
      celebrationCleanupRef.current = celebrateQuizPass(score, totalQuestions).cleanup;
    } finally {
      setSubmitting(false);
    }
  };

  // Countdown timer
  useEffect(() => {
    if (submitted) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          if (!autoSubmittedRef.current) {
            autoSubmittedRef.current = true;
            void handleSubmitTest();
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [submitted, answers]);

  const handleRetry = () => {
    celebrationCleanupRef.current?.();
    celebrationCleanupRef.current = null;
    setAnswers({});
    setMarkedForReview({});
    setCurrentIndex(0);
    setSecondsLeft(totalDurationSec);
    setSubmitted(false);
    setResultSummary(null);
    setDiagnoses({});
    setConvertedMap({});
    autoSubmittedRef.current = false;
    startedAtRef.current = Date.now();
  };

  const toggleQuizSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    setQuizSoundEnabled(next);
    if (next) {
      primeQuizAudio();
    }
  };

  const handleDiagnose = async (idx: number, q: QuizQuestion) => {
    if (!onDiagnoseMistake) return;
    setDiagnosingIdx(idx);
    try {
      const res = await onDiagnoseMistake(idx, q, answers[idx]);
      if (res) {
        setDiagnoses((prev) => ({ ...prev, [idx]: res }));
      }
    } finally {
      setDiagnosingIdx(null);
    }
  };

  const handleFlashcard = async (idx: number, q: QuizQuestion) => {
    if (!onConvertToFlashcard) return;
    await onConvertToFlashcard(idx, q);
    setConvertedMap((prev) => ({ ...prev, [idx]: true }));
  };

  const answeredCount = Object.keys(answers).length;
  const markedCount = Object.values(markedForReview).filter(Boolean).length;
  const unansweredCount = Math.max(0, totalQuestions - answeredCount);
  const currentQ = quiz.questions[currentIndex];
  const lowTime = secondsLeft <= 60 && !submitted;

  return (
    <div className="fixed inset-0 z-[95] bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Top Exam Header */}
      <header className="h-16 px-4 sm:px-6 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0 shadow-xs">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => (submitted ? onClose() : setConfirmExit(true))}
            className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="hidden sm:inline">{submitted ? 'Back' : 'Exit'}</span>
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 shrink-0">
                {quiz.subject}
              </span>
              {quiz.source === 'teacher' && (
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 shrink-0">
                  Teacher Test
                </span>
              )}
            </div>
            <h1 className="text-sm sm:text-base font-extrabold truncate">{quiz.title}</h1>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {quiz.attachmentUrl && (
            <button
              type="button"
              onClick={() => setShowPdfPaper(true)}
              className="h-9 px-3 rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Paper PDF</span>
            </button>
          )}

          {!submitted && (
            <>
              <div
                className={`h-9 px-3 rounded-xl border font-bold text-xs sm:text-sm inline-flex items-center gap-1.5 tabular-nums ${
                  lowTime
                    ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-300 dark:border-rose-800 text-rose-600 dark:text-rose-400 animate-pulse'
                    : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100'
                }`}
              >
                <Clock className="w-4 h-4" />
                <span>{formatClock(secondsLeft)}</span>
              </div>

              <button
                type="button"
                onClick={() => setShowPaletteDrawer(true)}
                aria-label="Open question navigator"
                title="Question Navigator"
                className="h-9 px-2.5 sm:px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 tabular-nums"
              >
                <LayoutGrid className="w-4 h-4" />
                <span>
                  {answeredCount}/{totalQuestions}
                </span>
              </button>

              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmSubmit(true)}
                className="h-9 px-3.5 sm:px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer shrink-0 hidden sm:inline-flex items-center"
              >
                Submit Test
              </button>
            </>
          )}
        </div>
      </header>

      {/* Main Content */}
      {submitted && resultSummary ? (
        <main className="flex-1 overflow-y-auto p-4 sm:p-8">
          <div className="max-w-4xl mx-auto space-y-6 pb-12">
            {/* Scorecard Hero */}
            {(() => {
              const scorePct =
                resultSummary.total > 0
                  ? Math.round((resultSummary.score / resultSummary.total) * 100)
                  : 0;
              const passed = isPassingQuizScore(resultSummary.score, resultSummary.total);

              return (
                <section className="bg-white dark:bg-slate-900 rounded-3xl p-6 sm:p-8 border border-slate-200 dark:border-slate-800 shadow-sm text-center space-y-4">
                  <div
                    className={`w-16 h-16 rounded-2xl flex items-center justify-center mx-auto ${
                      passed
                        ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400'
                        : 'bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {passed ? <Award className="w-9 h-9" /> : <RotateCcw className="w-8 h-8" />}
                  </div>

                  <div className="space-y-1.5">
                    <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">
                      {passed ? 'Passed! Great Work' : 'Test Completed — Keep Practicing'}
                    </h2>
                    <p
                      className={`text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 ${
                        passed
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {passed ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                      ) : (
                        <AlertCircle className="w-4 h-4 shrink-0" />
                      )}
                      <span>
                        {passed
                          ? `Passed with ${scorePct}% (60% required)`
                          : `Scored ${scorePct}% — 60% needed to pass`}
                      </span>
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {quiz.title} · Completed in {formatClock(resultSummary.timeTakenSeconds)}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 max-w-2xl mx-auto">
                    <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70">
                      <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Score</p>
                      <p className="text-2xl font-black text-slate-900 dark:text-white tabular-nums">
                        {resultSummary.score}/{resultSummary.total}
                      </p>
                    </div>
                    <div
                      className={`p-3.5 rounded-2xl ${
                        passed
                          ? 'bg-emerald-50 dark:bg-emerald-950/40'
                          : 'bg-amber-50 dark:bg-amber-950/40'
                      }`}
                    >
                      <p
                        className={`text-[11px] font-semibold ${
                          passed
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        Percentage
                      </p>
                      <p
                        className={`text-2xl font-black tabular-nums ${
                          passed
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {scorePct}%
                      </p>
                    </div>
                    <div className="p-3.5 rounded-2xl bg-sky-50 dark:bg-sky-950/40">
                      <p className="text-[11px] font-semibold text-sky-700 dark:text-sky-400">Attempted</p>
                      <p className="text-2xl font-black text-sky-700 dark:text-sky-400 tabular-nums">
                        {answeredCount}/{resultSummary.total}
                      </p>
                    </div>
                    <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40">
                      <p className="text-[11px] font-semibold text-rose-700 dark:text-rose-400">
                        Incorrect / Missed
                      </p>
                      <p className="text-2xl font-black text-rose-700 dark:text-rose-400 tabular-nums">
                        {resultSummary.mistakes.length}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-center gap-2.5 flex-wrap pt-2">
                    <button
                      type="button"
                      onClick={toggleQuizSound}
                      aria-label={soundEnabled ? 'Mute celebration sound' : 'Unmute celebration sound'}
                      className="h-10 px-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 text-slate-700 dark:text-slate-200"
                    >
                      {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                      <span>{soundEnabled ? 'Sound On' : 'Sound Muted'}</span>
                    </button>
                    {passed && (
                      <button
                        type="button"
                        onClick={() => {
                          primeQuizAudio();
                          celebrationCleanupRef.current?.();
                          celebrationCleanupRef.current = celebrateQuizPass(
                            resultSummary.score,
                            resultSummary.total
                          ).cleanup;
                        }}
                        className="h-10 px-4 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Replay Celebration</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleRetry}
                      className="h-10 px-5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Retry Test</span>
                    </button>
                    {onOpenMistakesTab && resultSummary.mistakes.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenMistakesTab();
                        }}
                        className="h-10 px-5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <AlertCircle className="w-3.5 h-3.5" />
                        <span>Review Mistake Notebook</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onClose}
                      className="h-10 px-5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Done
                    </button>
                  </div>
                </section>
              );
            })()}

            {/* Detailed Question Review */}
            <section className="space-y-3">
              <h3 className="text-sm font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 px-1">
                Answer Key & Explanations
              </h3>
              {quiz.questions.map((q, idx) => {
                const userPick = answers[idx];
                const isCorrect = userPick === q.correctOption;
                return (
                  <div
                    key={idx}
                    className={`p-5 rounded-2xl border space-y-3 ${
                      isCorrect
                        ? 'bg-white dark:bg-slate-900 border-emerald-200 dark:border-emerald-800/60'
                        : 'bg-white dark:bg-slate-900 border-rose-200 dark:border-rose-900/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-sm font-bold leading-relaxed">
                        {idx + 1}. {q.question}
                      </p>
                      <span
                        className={`text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full shrink-0 ${
                          isCorrect ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
                        }`}
                      >
                        {isCorrect ? 'Correct' : userPick === undefined ? 'Skipped' : 'Incorrect'}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      {q.options.map((opt, optIdx) => {
                        const isAns = optIdx === q.correctOption;
                        const isUser = optIdx === userPick;
                        return (
                          <div
                            key={optIdx}
                            className={`px-3 py-2 rounded-xl border font-medium flex items-center gap-2 ${
                              isAns
                                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-400 text-emerald-900 dark:text-emerald-200'
                                : isUser
                                ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-400 text-rose-900 dark:text-rose-200'
                                : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700/60 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            <span className="font-bold">{String.fromCharCode(65 + optIdx)}.</span>
                            <span>{opt}</span>
                          </div>
                        );
                      })}
                    </div>

                    {q.explanation && (
                      <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                        <strong className="text-indigo-600 dark:text-indigo-400 block mb-1">Explanation:</strong>
                        <RichStudyRenderer text={q.explanation} className="text-xs" />
                      </div>
                    )}

                    {!isCorrect && (onDiagnoseMistake || onConvertToFlashcard) && (
                      <div className="space-y-2 pt-1">
                        {diagnoses[idx] && (
                          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
                            <strong className="inline-flex items-center gap-1 mb-1">
                              <Lightbulb className="w-3.5 h-3.5" /> Concept Diagnosis:
                            </strong>
                            <RichStudyRenderer text={diagnoses[idx]} className="text-xs" />
                          </div>
                        )}
                        <div className="flex flex-wrap gap-2">
                          {onDiagnoseMistake && !diagnoses[idx] && (
                            <button
                              type="button"
                              disabled={diagnosingIdx === idx}
                              onClick={() => handleDiagnose(idx, q)}
                              className="h-8 px-3 rounded-lg bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              {diagnosingIdx === idx ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Lightbulb className="w-3.5 h-3.5" />
                              )}
                              <span>Explain Why I Missed This</span>
                            </button>
                          )}
                          {onConvertToFlashcard && (
                            <button
                              type="button"
                              disabled={Boolean(convertedMap[idx])}
                              onClick={() => handleFlashcard(idx, q)}
                              className={`h-8 px-3 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                                convertedMap[idx]
                                  ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800'
                              }`}
                            >
                              {convertedMap[idx] ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                              <span>{convertedMap[idx] ? 'Saved to Flashcards' : 'Save as Flashcard'}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </section>
          </div>
        </main>
      ) : (
        <main className="flex-1 overflow-hidden flex flex-col">
          {/* Full-width Question Workspace */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-8">
            <div className="max-w-3xl w-full mx-auto pb-6">
              {currentQ ? (
                <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-8 border border-slate-200 dark:border-slate-800 shadow-xs space-y-6">
                  <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                    <span className="text-xs font-extrabold uppercase tracking-wider text-blue-600 dark:text-sky-400 tabular-nums">
                      Question {currentIndex + 1} of {totalQuestions}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setMarkedForReview((prev) => ({
                          ...prev,
                          [currentIndex]: !prev[currentIndex],
                        }))
                      }
                      className={`h-8 px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 border transition cursor-pointer ${
                        markedForReview[currentIndex]
                          ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-400 text-amber-700 dark:text-amber-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Flag className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">
                        {markedForReview[currentIndex] ? 'Marked for Review' : 'Mark for Review'}
                      </span>
                      <span className="sm:hidden">
                        {markedForReview[currentIndex] ? 'Marked' : 'Mark'}
                      </span>
                    </button>
                  </div>

                  <h2 className="text-base sm:text-lg font-bold leading-relaxed whitespace-pre-wrap">
                    {currentQ.question}
                  </h2>

                  <div className="space-y-2.5">
                    {currentQ.options.map((opt, optIdx) => {
                      const isSelected = answers[currentIndex] === optIdx;
                      return (
                        <button
                          key={optIdx}
                          type="button"
                          onClick={() => setAnswers((prev) => ({ ...prev, [currentIndex]: optIdx }))}
                          className={`w-full p-4 rounded-2xl text-left text-sm font-medium border-2 transition flex items-center gap-3.5 cursor-pointer ${
                            isSelected
                              ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-600 dark:border-sky-500 text-blue-950 dark:text-sky-100'
                              : 'bg-slate-50 dark:bg-slate-800/60 border-transparent hover:border-slate-300 dark:hover:border-slate-600 text-slate-800 dark:text-slate-100'
                          }`}
                        >
                          <span
                            className={`w-8 h-8 rounded-xl flex items-center justify-center font-extrabold text-xs shrink-0 ${
                              isSelected
                                ? 'bg-blue-600 text-white'
                                : 'bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 text-slate-700 dark:text-slate-200'
                            }`}
                          >
                            {String.fromCharCode(65 + optIdx)}
                          </span>
                          <span className="leading-snug">{opt}</span>
                        </button>
                      );
                    })}
                  </div>

                  {answers[currentIndex] !== undefined && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() =>
                          setAnswers((prev) => {
                            const next = { ...prev };
                            delete next[currentIndex];
                            return next;
                          })
                        }
                        className="text-xs font-semibold text-slate-500 hover:text-rose-600 cursor-pointer"
                      >
                        Clear Response
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="bg-white dark:bg-slate-900 rounded-3xl p-8 text-center border border-slate-200 dark:border-slate-800">
                  <p className="text-sm text-slate-500">No questions available in this test.</p>
                </div>
              )}
            </div>
          </div>

          {/* Clean Sticky Bottom Navigation Bar (Unobstructed) */}
          <footer className="bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 px-4 sm:px-6 py-3 shrink-0 shadow-[0_-2px_10px_rgba(15,23,42,0.04)]">
            <div className="max-w-3xl mx-auto flex items-center justify-between gap-2.5">
              <button
                type="button"
                disabled={currentIndex === 0}
                onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                className="h-11 px-4 sm:px-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 disabled:opacity-40 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>Previous</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setMarkedForReview((prev) => ({
                    ...prev,
                    [currentIndex]: !prev[currentIndex],
                  }))
                }
                className={`h-11 px-3.5 sm:px-4 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 ${
                  markedForReview[currentIndex]
                    ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-400 text-amber-700 dark:text-amber-300'
                    : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                }`}
              >
                <Flag className="w-3.5 h-3.5" />
                <span>{markedForReview[currentIndex] ? 'Marked' : 'Mark'}</span>
              </button>

              {currentIndex < totalQuestions - 1 ? (
                <button
                  type="button"
                  onClick={() => setCurrentIndex((i) => Math.min(totalQuestions - 1, i + 1))}
                  className="h-11 px-5 sm:px-6 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-sm shrink-0"
                >
                  <span>Next</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmSubmit(true)}
                  className="h-11 px-5 sm:px-6 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-sm shrink-0"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Finish & Submit</span>
                </button>
              )}
            </div>
          </footer>
        </main>
      )}

      {/* Full-Height Slide-Over Question Navigator Drawer */}
      {!submitted && showPaletteDrawer && (
        <div
          className="fixed inset-0 z-[105] bg-slate-950/55 backdrop-blur-xs flex justify-end"
          onClick={() => setShowPaletteDrawer(false)}
        >
          <div
            className="w-full max-w-sm h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  Question Navigator
                </h3>
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Tap any question number to jump directly
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPaletteDrawer(false)}
                aria-label="Close question navigator"
                className="w-9 h-9 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Stats & Legend */}
            <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 grid grid-cols-3 gap-2 shrink-0">
              <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-2 text-center">
                <p className="text-lg font-black text-emerald-700 dark:text-emerald-400 tabular-nums">
                  {answeredCount}
                </p>
                <p className="text-[10px] font-bold uppercase tracking-wide text-emerald-700/80 dark:text-emerald-400/80">
                  Answered
                </p>
              </div>
              <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 px-2.5 py-2 text-center">
                <p className="text-lg font-black text-amber-700 dark:text-amber-400 tabular-nums">
                  {markedCount}
                </p>
                <p className="text-[10px] font-bold uppercase tracking-wide text-amber-700/80 dark:text-amber-400/80">
                  Marked
                </p>
              </div>
              <div className="rounded-xl bg-slate-100 dark:bg-slate-800 px-2.5 py-2 text-center">
                <p className="text-lg font-black text-slate-700 dark:text-slate-200 tabular-nums">
                  {unansweredCount}
                </p>
                <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Left
                </p>
              </div>
            </div>

            {/* Question Grid */}
            <div className="flex-1 overflow-y-auto p-5">
              <div className="grid grid-cols-5 gap-2.5">
                {quiz.questions.map((_, idx) => {
                  const isCurrent = idx === currentIndex;
                  const isAnswered = answers[idx] !== undefined;
                  const isMarked = Boolean(markedForReview[idx]);
                  let cls =
                    'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700';
                  if (isMarked) cls = 'bg-amber-500 text-white border-amber-500';
                  else if (isAnswered) cls = 'bg-emerald-600 text-white border-emerald-600';
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setCurrentIndex(idx);
                        setShowPaletteDrawer(false);
                      }}
                      className={`h-11 rounded-xl text-xs font-extrabold border transition cursor-pointer tabular-nums ${cls} ${
                        isCurrent ? 'ring-2 ring-blue-500 ring-offset-2 dark:ring-offset-slate-900' : ''
                      }`}
                    >
                      {idx + 1}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Drawer Footer Submit */}
            <div className="p-5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0 space-y-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setShowPaletteDrawer(false);
                  setConfirmSubmit(true);
                }}
                className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer shadow-sm"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Submit Test ({answeredCount}/{totalQuestions})</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Submit Modal */}
      {confirmSubmit && (
        <div className="fixed inset-0 z-[110] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-sm w-full p-6 border border-slate-200 dark:border-slate-800 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold">Submit this test?</h3>
              <button type="button" onClick={() => setConfirmSubmit(false)} className="text-slate-400 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed tabular-nums">
              You have answered <strong>{answeredCount}</strong> of <strong>{totalQuestions}</strong> questions
              {unansweredCount > 0 ? ` (${unansweredCount} unanswered)` : ''}. Once submitted, you will see your score and detailed explanations.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmSubmit(false)}
                className="h-9 px-4 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Keep Solving
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleSubmitTest}
                className="h-9 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Submit Now</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Exit Modal */}
      {confirmExit && (
        <div className="fixed inset-0 z-[110] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-sm w-full p-6 border border-slate-200 dark:border-slate-800 shadow-2xl space-y-4">
            <h3 className="text-base font-extrabold">Exit test without submitting?</h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Your current answers for this attempt will be discarded.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmExit(false)}
                className="h-9 px-4 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Continue Test
              </button>
              <button
                type="button"
                onClick={onClose}
                className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                Exit Test
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Optional attached Question Paper PDF viewer */}
      {showPdfPaper && quiz.attachmentUrl && (
        <PdfViewerPage
          url={quiz.attachmentUrl}
          title={`${quiz.title} — Question Paper`}
          subtitle={`${quiz.subject} · ${quiz.chapter}`}
          fileName={quiz.attachmentName}
          onClose={() => setShowPdfPaper(false)}
        />
      )}
    </div>
  );
};
