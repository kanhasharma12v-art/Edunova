import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  Sparkles,
  RotateCcw,
  Award,
  ChevronRight,
  HelpCircle,
  Loader2,
  BookOpen,
  ArrowRight,
  X,
  Volume2,
  VolumeX,
  AlertCircle,
} from 'lucide-react';
import { Quiz, QuizAttempt, QuizQuestion } from '../types';
import { generateAIQuiz } from '../lib/ai';
import { SUBJECTS } from '../lib/constants';
import {
  celebrateQuizPass,
  getQuizSoundEnabled,
  isPassingQuizScore,
  primeQuizAudio,
  setQuizSoundEnabled,
} from '../lib/quizCelebration';
import { useAuth } from '../context/AuthContext';

interface QuizViewProps {
  quizzes: Quiz[];
  attempts: QuizAttempt[];
  onSaveQuiz: (quiz: Omit<Quiz, 'id' | 'createdAt'>) => Promise<Quiz>;
  onSaveAttempt: (attempt: Omit<QuizAttempt, 'id' | 'completedAt'>) => Promise<void>;
}

export const QuizView: React.FC<QuizViewProps> = ({
  quizzes,
  attempts,
  onSaveQuiz,
  onSaveAttempt,
}) => {
  const { currentUser, userProfile } = useAuth();
  const [activeQuiz, setActiveQuiz] = useState<Quiz | null>(null);
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState<number>(0);
  const [selectedAnswers, setSelectedAnswers] = useState<{ [qIndex: number]: number }>({});
  const [isSubmitted, setIsSubmitted] = useState<boolean>(false);
  const [showExplanation, setShowExplanation] = useState<{ [qIndex: number]: boolean }>({});
  const [showGeneratorModal, setShowGeneratorModal] = useState<boolean>(false);

  // Generator form
  const [genSubject, setGenSubject] = useState<string>(SUBJECTS[0].name);
  const [genTopic, setGenTopic] = useState<string>('');
  const [genCount, setGenCount] = useState<number>(5);
  const [genLoading, setGenLoading] = useState<boolean>(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => getQuizSoundEnabled());
  const celebrationCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      celebrationCleanupRef.current?.();
      celebrationCleanupRef.current = null;
    };
  }, []);

  const toggleQuizSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    setQuizSoundEnabled(next);
    if (next) {
      primeQuizAudio();
    }
  };

  const startQuiz = (quiz: Quiz) => {
    celebrationCleanupRef.current?.();
    celebrationCleanupRef.current = null;
    setActiveQuiz(quiz);
    setCurrentQuestionIndex(0);
    setSelectedAnswers({});
    setIsSubmitted(false);
    setShowExplanation({});
  };

  const handleSelectOption = (optionIndex: number) => {
    if (isSubmitted) return;
    setSelectedAnswers((prev) => ({
      ...prev,
      [currentQuestionIndex]: optionIndex,
    }));
  };

  const handleSubmitQuiz = async () => {
    if (!activeQuiz) return;
    primeQuizAudio();

    let score = 0;
    const total = activeQuiz.questions.length;
    const answersArr: number[] = [];

    activeQuiz.questions.forEach((q, idx) => {
      const selected = selectedAnswers[idx];
      answersArr.push(selected ?? -1);
      if (selected === q.correctOption) {
        score++;
      }
    });

    setIsSubmitted(true);

    // Save attempt record to Firestore using authenticated user ID
    await onSaveAttempt({
      quizId: activeQuiz.id,
      quizTitle: activeQuiz.title,
      userId: currentUser?.uid || userProfile?.id || 'anonymous',
      score,
      total,
      answers: answersArr,
    });

    celebrationCleanupRef.current?.();
    celebrationCleanupRef.current = celebrateQuizPass(score, total).cleanup;
  };

  const handleGenerateQuiz = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!genTopic.trim()) return;

    try {
      setGenLoading(true);
      setGenError(null);
      const questions = await generateAIQuiz({
        subject: genSubject,
        topic: genTopic.trim(),
        count: genCount,
      });

      if (questions && questions.length > 0) {
        const newQuiz = await onSaveQuiz({
          title: `${genTopic} MCQ Assessment`,
          subject: genSubject,
          chapter: genTopic,
          questions,
          source: 'ai',
        });

        setShowGeneratorModal(false);
        setGenTopic('');
        startQuiz(newQuiz);
      } else {
        setGenError('Could not generate valid questions for this topic. Please try a clearer topic name.');
      }
    } catch (err: any) {
      console.error('Error generating quiz:', err);
      setGenError(err?.message || 'Quiz generation failed. Please try again in a moment.');
    } finally {
      setGenLoading(false);
    }
  };

  // If a quiz is active and taking
  if (activeQuiz) {
    const q = activeQuiz.questions[currentQuestionIndex];
    const totalQuestions = activeQuiz.questions.length;
    const isAnswered = selectedAnswers[currentQuestionIndex] !== undefined;

    // Calculate score if submitted
    let finalScore = 0;
    if (isSubmitted) {
      activeQuiz.questions.forEach((question, idx) => {
        if (selectedAnswers[idx] === question.correctOption) finalScore++;
      });
    }

    const scorePct = totalQuestions > 0 ? Math.round((finalScore / totalQuestions) * 100) : 0;
    const passed = isPassingQuizScore(finalScore, totalQuestions);

    return (
      <div className="space-y-5 sm:space-y-6 pb-6 lg:pb-8">
        {/* Quiz Header Bar */}
        <div className="bg-white dark:bg-[#110e2b] rounded-2xl p-5 border border-slate-200 dark:border-violet-400/15 shadow-xs flex items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 px-2.5 py-0.5 rounded-full">
              {activeQuiz.subject} • {activeQuiz.chapter}
            </span>
            <h2 className="text-base font-black text-slate-900 dark:text-white mt-1 truncate">
              {activeQuiz.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              celebrationCleanupRef.current?.();
              celebrationCleanupRef.current = null;
              setActiveQuiz(null);
            }}
            aria-label="Close quiz"
            className="p-2 text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full transition cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Results Screen */}
        {isSubmitted ? (
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 sm:p-8 border border-slate-200 dark:border-slate-800 shadow-xl text-center space-y-6 animate-in fade-in">
            <div
              className={`w-16 h-16 rounded-2xl flex items-center justify-center mx-auto ${
                passed
                  ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400'
                  : 'bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400'
              }`}
            >
              {passed ? <Award className="w-8 h-8" /> : <RotateCcw className="w-7 h-7" />}
            </div>

            <div className="space-y-1.5">
              <h3 className="text-xl font-black text-slate-900 dark:text-white">
                {passed ? 'Passed! Great Job' : 'Quiz Completed — Keep Practicing'}
              </h3>
              <p
                className={`text-xs font-semibold inline-flex items-center justify-center gap-1.5 ${
                  passed
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                {passed ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>
                  {passed
                    ? `Passed with ${scorePct}% (60% required)`
                    : `Scored ${scorePct}% — 60% needed to pass`}
                </span>
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                You scored{' '}
                <span
                  className={`font-bold ${
                    passed ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {finalScore}
                </span>{' '}
                out of {totalQuestions} ({scorePct}%)
              </p>
            </div>

            {/* Answer Review list */}
            <div className="text-left space-y-4 pt-4 border-t border-slate-100 dark:border-slate-800 max-h-96 overflow-y-auto">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Question Review & Explanations
              </h4>
              {activeQuiz.questions.map((question, idx) => {
                const userChoice = selectedAnswers[idx];
                const isCorrect = userChoice === question.correctOption;
                return (
                  <div
                    key={idx}
                    className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/70 space-y-2 text-xs"
                  >
                    <div className="flex items-start gap-2">
                      {isCorrect ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                      ) : (
                        <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                      )}
                      <div>
                        <p className="font-bold text-slate-900 dark:text-white">
                          {idx + 1}. {question.question}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          Your choice: {userChoice !== undefined ? question.options[userChoice] : 'Unanswered'}
                        </p>
                        {!isCorrect && (
                          <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">
                            Correct: {question.options[question.correctOption]}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-[11px] leading-relaxed">
                      <span className="font-bold text-indigo-700 dark:text-indigo-400">Explanation: </span>
                      {question.explanation}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-center gap-2.5 flex-wrap pt-2">
              <button
                type="button"
                onClick={toggleQuizSound}
                aria-label={soundEnabled ? 'Mute celebration sound' : 'Unmute celebration sound'}
                className="h-10 px-4 rounded-2xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-xs transition inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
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
                    celebrationCleanupRef.current = celebrateQuizPass(finalScore, totalQuestions).cleanup;
                  }}
                  className="h-10 px-4 rounded-2xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 font-bold text-xs transition inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Replay Celebration</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => startQuiz(activeQuiz)}
                className="h-10 px-4 rounded-2xl bg-slate-900 dark:bg-slate-800 text-white font-bold text-xs hover:bg-black dark:hover:bg-slate-700 transition inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Retry Quiz</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  celebrationCleanupRef.current?.();
                  celebrationCleanupRef.current = null;
                  setActiveQuiz(null);
                }}
                className="h-10 px-4 rounded-2xl bg-indigo-600 text-white font-bold text-xs hover:bg-indigo-700 transition cursor-pointer whitespace-nowrap shrink-0"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          /* Active Question Card */
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 sm:p-7 border border-slate-200 dark:border-slate-800 shadow-md space-y-5">
            {/* Question Progress bar */}
            <div>
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-semibold mb-2 tabular-nums">
                <span>
                  Question {currentQuestionIndex + 1} of {totalQuestions}
                </span>
                <span>{Math.round(((currentQuestionIndex + 1) / totalQuestions) * 100)}%</span>
              </div>
              <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-indigo-600 rounded-full transition-all duration-300"
                  style={{ width: `${((currentQuestionIndex + 1) / totalQuestions) * 100}%` }}
                />
              </div>
            </div>

            {/* Question Text */}
            <div className="py-2">
              <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white leading-relaxed">
                {q.question}
              </h3>
            </div>

            {/* 4 MCQ Options */}
            <div className="space-y-2.5">
              {q.options.map((option, optIdx) => {
                const isSelected = selectedAnswers[currentQuestionIndex] === optIdx;
                const optionLetter = String.fromCharCode(65 + optIdx); // A, B, C, D

                return (
                  <button
                    key={optIdx}
                    type="button"
                    onClick={() => handleSelectOption(optIdx)}
                    className={`w-full p-3.5 rounded-2xl text-left text-xs font-semibold border transition flex items-center gap-3 cursor-pointer ${
                      isSelected
                        ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-500 text-indigo-950 dark:text-indigo-100 shadow-sm'
                        : 'bg-slate-50/60 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 hover:border-slate-300 dark:hover:border-slate-600'
                    }`}
                  >
                    <span
                      className={`w-7 h-7 rounded-xl flex items-center justify-center font-bold text-xs shrink-0 ${
                        isSelected
                          ? 'bg-indigo-600 text-white shadow-sm'
                          : 'bg-white dark:bg-slate-700 border border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-200'
                      }`}
                    >
                      {optionLetter}
                    </span>
                    <span className="flex-1">{option}</span>
                  </button>
                );
              })}
            </div>

            {/* Question Navigation Controls */}
            <div className="flex items-center justify-between pt-4 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setCurrentQuestionIndex((prev) => Math.max(0, prev - 1))}
                disabled={currentQuestionIndex === 0}
                className="px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer"
              >
                Previous
              </button>

              {currentQuestionIndex < totalQuestions - 1 ? (
                <button
                  onClick={() => setCurrentQuestionIndex((prev) => prev + 1)}
                  className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl shadow transition flex items-center gap-1.5"
                >
                  <span>Next Question</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button
                  onClick={handleSubmitQuiz}
                  className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-md shadow-emerald-600/20 transition flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Submit Quiz</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // Quizzes Hub View
  return (
    <div className="space-y-5 sm:space-y-6 pb-6 lg:pb-8">
      {/* 1. Header & Actions */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-black text-slate-900 tracking-tight flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-emerald-600" />
            <span>MCQ Practice Quizzes</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">Test concept mastery with instant scoring and explanations</p>
        </div>

        <button
          onClick={() => setShowGeneratorModal(true)}
          className="flex items-center gap-1.5 px-3.5 py-2 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-md shadow-emerald-600/20 transition"
        >
          <Sparkles className="w-4 h-4" />
          <span>Generate Quiz with AI</span>
        </button>
      </div>

      {/* 2. Quizzes List or Empty State */}
      {quizzes.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-3xl p-8 sm:p-10 border border-slate-200 dark:border-slate-800 text-center space-y-3.5 shadow-sm">
          <div className="w-12 h-12 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 rounded-2xl flex items-center justify-center mx-auto">
            <BookOpen className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="font-extrabold text-sm text-slate-900 dark:text-white">No quizzes available yet</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
              Generate an interactive practice quiz on any topic you provide to test your concept mastery.
            </p>
          </div>
          <button
            onClick={() => setShowGeneratorModal(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-sm transition cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Generate Quiz with AI</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {quizzes.map((quiz) => {
            const attempt = attempts.find((a) => a.quizId === quiz.id);

            return (
              <div
                key={quiz.id}
                className="bg-white dark:bg-slate-900 rounded-3xl p-5 border border-slate-200 dark:border-slate-800 hover:border-emerald-300 dark:hover:border-emerald-700 transition shadow-sm flex flex-col justify-between space-y-4"
              >
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 px-2.5 py-0.5 rounded-full border border-emerald-200 dark:border-emerald-800">
                      {quiz.subject}
                    </span>
                    <span className="text-[11px] text-slate-400 dark:text-slate-500 font-mono">
                      {quiz.questions.length} Questions
                    </span>
                  </div>

                  <h3 className="font-extrabold text-sm text-slate-900 dark:text-white">{quiz.title}</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{quiz.chapter}</p>
                </div>

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                  {attempt ? (
                    <span className="text-[11px] font-bold text-indigo-700 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/60 px-2 py-0.5 rounded-lg">
                      Best: {attempt.score}/{attempt.total} ({Math.round((attempt.score / attempt.total) * 100)}%)
                    </span>
                  ) : (
                    <span className="text-[11px] text-slate-400 dark:text-slate-500">Not attempted</span>
                  )}

                  <button
                    onClick={() => startQuiz(quiz)}
                    className="px-3.5 py-1.5 rounded-xl bg-slate-900 dark:bg-white hover:bg-black dark:hover:bg-slate-100 text-white dark:text-slate-900 font-bold text-xs flex items-center gap-1 transition cursor-pointer"
                  >
                    <span>{attempt ? 'Retake' : 'Start'}</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 3. AI Quiz Generator Modal */}
      {showGeneratorModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white rounded-3xl w-full max-w-md p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="font-extrabold text-slate-900 text-base flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-emerald-600" />
                <span>Create MCQ Quiz with Gemini</span>
              </h3>
              <button onClick={() => setShowGeneratorModal(false)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleGenerateQuiz} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Subject</label>
                <select
                  value={genSubject}
                  onChange={(e) => setGenSubject(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  {SUBJECTS.map((s) => (
                    <option key={s.id} value={s.name}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Topic or Syllabus Chapter
                </label>
                <input
                  type="text"
                  placeholder="e.g. Enter topic name..."
                  value={genTopic}
                  onChange={(e) => setGenTopic(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500 placeholder:text-slate-400"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Questions Count</label>
                <input
                  type="number"
                  min="3"
                  max="10"
                  value={genCount}
                  onChange={(e) => setGenCount(parseInt(e.target.value, 10) || 5)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              {genError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium leading-relaxed">
                  {genError}
                </div>
              )}

              <div className="flex items-center justify-end space-x-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowGeneratorModal(false)}
                  disabled={genLoading}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={genLoading || !genTopic.trim()}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white font-bold text-xs rounded-xl shadow-md transition flex items-center gap-1.5"
                >
                  {genLoading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Generating Quiz...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Generate Quiz</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
