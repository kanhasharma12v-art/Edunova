import React, { useState, useRef, useEffect } from 'react';
import {
  Sparkles,
  Bot,
  Send,
  Camera,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Layers,
  BookOpen,
  CheckCircle2,
  AlertTriangle,
  HelpCircle,
  RotateCcw,
  Plus,
  Trash2,
  Download,
  Share2,
  Bookmark,
  ExternalLink,
  ChevronRight,
  PenTool,
  Eraser,
  Copy,
  Check,
  FileQuestion,
  GraduationCap,
  ArrowRight,
  Loader2,
  Lightbulb,
} from 'lucide-react';
import { askAITutor, speakText, stopSpeaking, generateAIQuiz } from '../lib/ai';
import { startVoiceToTextSession, type VoiceSessionController } from '../lib/speechToText';
import { humanizeAIText } from '../lib/humanizeText';
import { RichStudyRenderer } from './RichStudyRenderer';
import { SUBJECTS } from '../lib/constants';
import { Doubt, StudyMaterial, Quiz, TopicItem } from '../types';
import { useAuth } from '../context/AuthContext';

interface AIDoubtSolverPageProps {
  initialSubjectId?: string;
  initialQuery?: string;
  topics?: TopicItem[];
  onSaveToMaterials?: (mat: Omit<StudyMaterial, 'id' | 'createdAt'>) => Promise<void>;
  onEscalateToFaculty?: (doubtData: {
    subjectId: string;
    subjectName: string;
    chapterTitle: string;
    topicTitle: string;
    questionText: string;
    questionImageUrl: string | null;
  }) => Promise<void>;
  onOpenQuiz?: (quiz: Quiz) => void;
}

type SolverMode = 'steps' | 'table' | 'trick' | 'simple' | 'mistakes' | 'example' | 'summarize';

interface SolvedSession {
  id: string;
  question: string;
  imageUrl?: string | null;
  subject: string;
  chapter: string;
  topic?: string;
  solutionText: string;
  timestamp: string;
  mode: SolverMode;
}

export const AIDoubtSolverPage: React.FC<AIDoubtSolverPageProps> = ({
  initialSubjectId,
  initialQuery = '',
  topics = [],
  onSaveToMaterials,
  onEscalateToFaculty,
  onOpenQuiz,
}) => {
  const { userProfile } = useAuth();

  // Selected Context
  const initialSubject = initialSubjectId
    ? SUBJECTS.find((s) => s.id === initialSubjectId || s.name.toLowerCase() === initialSubjectId.toLowerCase()) || SUBJECTS[0]
    : SUBJECTS[0];

  const [selectedSubject, setSelectedSubject] = useState<string>(initialSubject.name);
  const [selectedChapter, setSelectedChapter] = useState<string>(initialSubject.chapters[0] || 'Core Syllabus');
  const [solverMode, setSolverMode] = useState<SolverMode>('steps');

  // Input states
  const [promptText, setPromptText] = useState<string>(initialQuery);
  const [attachedImage, setAttachedImage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Audio recording
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [recordingSeconds, setRecordingSeconds] = useState<number>(0);
  const voiceControllerRef = useRef<VoiceSessionController | null>(null);
  const recordingTimerRef = useRef<any>(null);

  // Audio Playback TTS
  const [isPlayingAudio, setIsPlayingAudio] = useState<boolean>(false);

  useEffect(() => {
    return () => {
      stopSpeaking();
    };
  }, []);

  // Interactive Drawing Canvas
  const [showCanvas, setShowCanvas] = useState<boolean>(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isDrawing, setIsDrawing] = useState<boolean>(false);
  const [penColor, setPenColor] = useState<string>('#4f46e5');
  const [penWidth, setPenWidth] = useState<number>(3);

  // Saved / Active Sessions
  const [sessions, setSessions] = useState<SolvedSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [copiedState, setCopiedState] = useState<boolean>(false);
  const [savedToNotesState, setSavedToNotesState] = useState<boolean>(false);
  const [escalatedState, setEscalatedState] = useState<boolean>(false);
  const [generatingQuiz, setGeneratingQuiz] = useState<boolean>(false);

  const activeSession = sessions.find((s) => s.id === activeSessionId) || sessions[0] || null;

  // Sync initial query
  useEffect(() => {
    if (initialQuery) {
      setPromptText(initialQuery);
    }
  }, [initialQuery]);

  // Canvas drawing handlers
  useEffect(() => {
    if (showCanvas && canvasRef.current) {
      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
    }
  }, [showCanvas]);

  const startDrawing = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    setIsDrawing(true);
    const rect = canvas.getBoundingClientRect();
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;
    const x = clientX - rect.left;
    const y = clientY - rect.top;

    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.strokeStyle = penColor;
    ctx.lineWidth = penWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  };

  const draw = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    if (!isDrawing) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;
    const x = clientX - rect.left;
    const y = clientY - rect.top;

    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const stopDrawing = () => {
    setIsDrawing(false);
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
  };

  const saveCanvasAsAttachment = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL('image/png');
    setAttachedImage(dataUrl);
    setShowCanvas(false);
  };

  // Image Upload Handler
  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setAttachedImage(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  // Audio Recording Handlers (dual-engine: instant browser SpeechRecognition + Gemini fallback)
  const handleToggleRecord = async () => {
    if (isRecording) {
      voiceControllerRef.current?.stop();
      voiceControllerRef.current = null;
      setIsRecording(false);
      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
      return;
    }

    setErrorMessage(null);
    const controller = await startVoiceToTextSession({
      locale: 'hi-IN',
      onStatusChange: (status) => {
        if (status === 'listening') {
          setIsRecording(true);
          setRecordingSeconds(0);
          if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
          recordingTimerRef.current = setInterval(() => {
            setRecordingSeconds((prev) => prev + 1);
          }, 1000);
        } else if (status === 'transcribing') {
          setIsRecording(false);
          setIsSubmitting(true);
          if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
        } else {
          setIsRecording(false);
          setIsSubmitting(false);
          if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
        }
      },
      onFinal: (text) => {
        if (text) {
          setPromptText((prev) => (prev ? `${prev} ${text}` : text));
        }
      },
      onError: (msg) => {
        setErrorMessage(msg);
      },
    });
    voiceControllerRef.current = controller;
  };

  // Solve Doubt Handler
  const handleSolveDoubt = async (overridePrompt?: string, modeToUse: SolverMode = solverMode) => {
    const queryToSolve = (overridePrompt || promptText).trim();
    if (!queryToSolve && !attachedImage) {
      setErrorMessage('Please enter your doubt question or attach a diagram.');
      return;
    }

    try {
      setIsSubmitting(true);
      setErrorMessage(null);
      setSavedToNotesState(false);
      setEscalatedState(false);

      const solution = await askAITutor({
        prompt: queryToSolve || 'Analyze this attached diagram or problem equation in thorough step-by-step detail.',
        mode: modeToUse,
        subject: selectedSubject,
        chapter: selectedChapter,
        imageBase64: attachedImage || undefined,
        mimeType: attachedImage ? 'image/png' : undefined,
      });

      const newSession: SolvedSession = {
        id: `doubt-ai-${Date.now()}`,
        question: queryToSolve || 'Question with attached diagram',
        imageUrl: attachedImage,
        subject: selectedSubject,
        chapter: selectedChapter,
        solutionText: solution,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        mode: modeToUse,
      };

      setSessions((prev) => [newSession, ...prev]);
      setActiveSessionId(newSession.id);
      setPromptText('');
      setAttachedImage(null);
    } catch (err: any) {
      console.error('Solve doubt error:', err);
      setErrorMessage(err?.message || 'Unable to solve doubt right now. Please retry.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Audio Playback (instant start, gap-free chunks, immediate stop)
  const handlePlayAudio = (text: string) => {
    if (isPlayingAudio) {
      stopSpeaking();
      setIsPlayingAudio(false);
      return;
    }

    setIsPlayingAudio(true);
    speakText(text, {
      onEnd: () => setIsPlayingAudio(false),
      onError: () => setIsPlayingAudio(false),
    });
  };

  // Save to Study Notes
  const handleSaveToNotes = async () => {
    if (!activeSession || !onSaveToMaterials) return;
    try {
      await onSaveToMaterials({
        title: `AI Solution: ${activeSession.question.slice(0, 45)}...`,
        subject: activeSession.subject,
        chapter: activeSession.chapter,
        topic: activeSession.topic || 'AI Verified Solution',
        type: 'note',
        content: `Academic Doubt Resolution\n\nQuestion:\n${activeSession.question}\n\nAI Faculty Solution:\n${humanizeAIText(activeSession.solutionText)}`,
        summary: humanizeAIText(activeSession.solutionText).slice(0, 120) + '...',
        tags: [activeSession.subject, 'AI-Solved', 'Revision'],
      });
      setSavedToNotesState(true);
    } catch (err) {
      console.error('Error saving to notes:', err);
    }
  };

  // Escalate / Send to Human Teacher
  const handleEscalateDoubt = async () => {
    if (!activeSession || !onEscalateToFaculty) return;
    try {
      await onEscalateToFaculty({
        subjectId: selectedSubject.toLowerCase().replace(/\s+/g, '-'),
        subjectName: activeSession.subject,
        chapterTitle: activeSession.chapter,
        topicTitle: activeSession.topic || 'Human Faculty Review Requested',
        questionText: `[Student requested faculty video breakdown after AI session]\n\nProblem:\n${activeSession.question}\n\nAI generated preliminary answer, but I want a teacher's personal video clarification.`,
        questionImageUrl: activeSession.imageUrl || null,
      });
      setEscalatedState(true);
    } catch (err) {
      console.error('Error escalating to faculty:', err);
    }
  };

  // Generate 3 Quick MCQ questions on this concept
  const handleGeneratePractice = async () => {
    if (!activeSession) return;
    try {
      setGeneratingQuiz(true);
      const questions = await generateAIQuiz({
        subject: activeSession.subject,
        topic: activeSession.question.slice(0, 50),
        count: 3,
      });

      if (questions && questions.length > 0 && onOpenQuiz) {
        onOpenQuiz({
          id: `quiz-gen-${Date.now()}`,
          title: `Practice: ${activeSession.question.slice(0, 35)}...`,
          subject: activeSession.subject,
          chapter: activeSession.chapter,
          questions,
          createdAt: new Date().toISOString(),
        });
      }
    } catch (err) {
      console.error('Practice quiz generation error:', err);
    } finally {
      setGeneratingQuiz(false);
    }
  };

  // Copy Solution Text
  const handleCopy = () => {
    if (!activeSession) return;
    navigator.clipboard.writeText(humanizeAIText(activeSession.solutionText));
    setCopiedState(true);
    setTimeout(() => setCopiedState(false), 2000);
  };

  return (
    <div className="space-y-6 pb-28 w-full max-w-5xl mx-auto">
      {/* 1. Header Banner */}
      <section className="bg-gradient-to-r from-indigo-900 via-indigo-950 to-slate-900 text-white rounded-3xl p-6 sm:p-7 shadow-xl border border-indigo-800/40 relative overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 relative z-10">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-500/20 text-indigo-300 text-xs font-bold border border-indigo-500/30">
              <Sparkles className="w-3.5 h-3.5 text-indigo-300 animate-pulse" />
              <span>Dedicated AI Doubt Solver</span>
              <span className="text-white/40">·</span>
              <span className="text-emerald-400 font-mono text-[11px]">Instant Reasoning</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
              Instant Academic Doubt Resolution
            </h1>
            <p className="text-xs sm:text-sm text-indigo-200 max-w-xl">
              Type formulas, upload problem photos, speak aloud, or sketch diagrams. Receive certified step-by-step derivations, key formulas, and audio explanations.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {sessions.length > 0 && (
              <button
                onClick={() => {
                  setActiveSessionId(null);
                  setPromptText('');
                  setAttachedImage(null);
                }}
                className="px-4 py-2 rounded-2xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold border border-white/20 transition flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Question</span>
              </button>
            )}
          </div>
        </div>

        {/* Mode Selector Ribbon */}
        <div className="mt-5 pt-4 border-t border-white/10 flex flex-wrap items-center gap-2 text-xs">
          <span className="text-indigo-300 font-semibold mr-1 text-[11px]">Explanation Mode:</span>
          {[
            { id: 'steps' as SolverMode, label: 'Step-by-Step Derivation' },
            { id: 'table' as SolverMode, label: 'Comparison Table' },
            { id: 'trick' as SolverMode, label: 'Memory Trick' },
            { id: 'simple' as SolverMode, label: 'Explain Simply (Analogy)' },
            { id: 'mistakes' as SolverMode, label: 'Common Exam Traps' },
            { id: 'example' as SolverMode, label: 'Solved Examples' },
            { id: 'summarize' as SolverMode, label: 'High-Yield Formula Sheet' },
          ].map((m) => (
            <button
              key={m.id}
              onClick={() => {
                setSolverMode(m.id);
                if (activeSession) {
                  handleSolveDoubt(activeSession.question, m.id);
                }
              }}
              className={`px-3 py-1.5 rounded-xl font-bold transition cursor-pointer ${
                solverMode === m.id
                  ? 'bg-indigo-500 text-white shadow-sm'
                  : 'bg-white/10 text-indigo-200 hover:bg-white/15'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </section>

      {/* 2. Main 2-Column Split: Input Studio & Realtime Solution View */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column (5 Cols): Dedicated Multi-Modal Problem Studio */}
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-white rounded-3xl p-5 border border-slate-200/90 shadow-sm space-y-4">
            {/* Subject & Chapter Pickers */}
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block mb-1">
                  Subject
                </label>
                <select
                  value={selectedSubject}
                  onChange={(e) => {
                    setSelectedSubject(e.target.value);
                    const matched = SUBJECTS.find((s) => s.name === e.target.value);
                    if (matched && matched.chapters.length > 0) {
                      setSelectedChapter(matched.chapters[0]);
                    }
                  }}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {SUBJECTS.map((s) => (
                    <option key={s.id} value={s.name}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block mb-1">
                  Chapter
                </label>
                {((SUBJECTS.find((s) => s.name === selectedSubject)?.chapters || []).length > 0) ? (
                  <select
                    value={selectedChapter}
                    onChange={(e) => setSelectedChapter(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 truncate"
                  >
                    {(SUBJECTS.find((s) => s.name === selectedSubject)?.chapters || []).map((ch) => (
                      <option key={ch} value={ch}>
                        {ch}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={selectedChapter}
                    onChange={(e) => setSelectedChapter(e.target.value)}
                    placeholder="Enter chapter title..."
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                )}
              </div>
            </div>

            {/* Problem Statement Textarea */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  Doubt / Problem Question
                </label>
                <span className="text-[10px] text-indigo-600 font-semibold">Supports Math & Equations</span>
              </div>
              <textarea
                rows={4}
                value={promptText}
                onChange={(e) => setPromptText(e.target.value)}
                placeholder="Type your question statement, formula, or problem here (e.g., 'In a potentiometer wire of 10m length, balance point is obtained at 4m...')"
                className="w-full bg-slate-50 border border-slate-200 rounded-2xl p-3.5 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 leading-relaxed resize-none"
              />
            </div>

            {/* Attached Image Preview if any */}
            {attachedImage && (
              <div className="relative rounded-2xl overflow-hidden border border-slate-200 bg-slate-50 p-2">
                <div className="flex items-center justify-between pb-1.5 px-1 text-[11px] font-bold text-slate-600">
                  <span>Attached Diagram / Sketch</span>
                  <button
                    onClick={() => setAttachedImage(null)}
                    className="text-rose-600 hover:text-rose-800 p-1 rounded-md cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <img
                  src={attachedImage}
                  alt="Doubt diagram"
                  className="w-full max-h-48 object-contain rounded-xl bg-white border border-slate-200"
                />
              </div>
            )}

            {/* Input Modality Tools: Voice, Camera, Whiteboard Sketch */}
            <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
              <div className="flex items-center gap-1.5">
                {/* Voice Input */}
                <button
                  type="button"
                  onClick={handleToggleRecord}
                  disabled={isSubmitting}
                  className={`p-2.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                    isRecording
                      ? 'bg-rose-500 text-white animate-pulse'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                  }`}
                  title={isRecording ? 'Stop Recording' : 'Speak your doubt with microphone'}
                >
                  {isRecording ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  {isRecording && <span className="text-[10px]">{recordingSeconds}s</span>}
                </button>

                {/* Photo Upload */}
                <label className="p-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer">
                  <Camera className="w-4 h-4" />
                  <span className="hidden sm:inline">Attach Photo</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleImageUpload}
                    className="hidden"
                  />
                </label>

                {/* Whiteboard / Sketch Canvas Trigger */}
                <button
                  type="button"
                  onClick={() => setShowCanvas(!showCanvas)}
                  className={`p-2.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                    showCanvas
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                  }`}
                  title="Draw circuit diagram or equation on whiteboard"
                >
                  <PenTool className="w-4 h-4" />
                  <span className="hidden sm:inline">Draw</span>
                </button>
              </div>

              {/* Solve Button */}
              <button
                type="button"
                onClick={() => handleSolveDoubt()}
                disabled={isSubmitting || (!promptText.trim() && !attachedImage)}
                className="px-5 py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold text-xs shadow-md shadow-indigo-600/20 transition flex items-center gap-1.5 cursor-pointer"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Analyzing...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4 text-indigo-200" />
                    <span>Solve Doubt</span>
                  </>
                )}
              </button>
            </div>

            {/* Error Message */}
            {errorMessage && (
              <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
                <span>{errorMessage}</span>
              </div>
            )}

            {/* Whiteboard Canvas Drawer */}
            {showCanvas && (
              <div className="p-3 bg-slate-100 rounded-2xl border border-slate-300 space-y-2 animate-in fade-in">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-800 flex items-center gap-1">
                    <PenTool className="w-3.5 h-3.5 text-indigo-600" />
                    Interactive Sketchpad
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={clearCanvas}
                      className="px-2 py-1 rounded-lg bg-white text-slate-600 border border-slate-200 hover:bg-slate-50 text-[11px] font-semibold cursor-pointer"
                    >
                      Clear
                    </button>
                    <button
                      onClick={saveCanvasAsAttachment}
                      className="px-3 py-1 rounded-lg bg-indigo-600 text-white text-[11px] font-bold hover:bg-indigo-700 cursor-pointer shadow-xs"
                    >
                      Use Drawing
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2 text-xs pb-1">
                  <span className="text-[11px] text-slate-500 font-semibold">Pen:</span>
                  {['#4f46e5', '#0f172a', '#dc2626', '#059669'].map((c) => (
                    <button
                      key={c}
                      onClick={() => setPenColor(c)}
                      className={`w-5 h-5 rounded-full border-2 transition ${
                        penColor === c ? 'border-slate-900 scale-110' : 'border-white'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                  <div className="flex items-center gap-1 ml-auto">
                    <span className="text-[11px] text-slate-500">Width:</span>
                    <button
                      onClick={() => setPenWidth(2)}
                      className={`px-1.5 py-0.5 rounded text-[10px] ${penWidth === 2 ? 'bg-indigo-600 text-white' : 'bg-white'}`}
                    >
                      Thin
                    </button>
                    <button
                      onClick={() => setPenWidth(4)}
                      className={`px-1.5 py-0.5 rounded text-[10px] ${penWidth === 4 ? 'bg-indigo-600 text-white' : 'bg-white'}`}
                    >
                      Thick
                    </button>
                  </div>
                </div>

                <div className="bg-white rounded-xl border border-slate-300 overflow-hidden shadow-inner">
                  <canvas
                    ref={canvasRef}
                    width={380}
                    height={190}
                    onMouseDown={startDrawing}
                    onMouseMove={draw}
                    onMouseUp={stopDrawing}
                    onMouseLeave={stopDrawing}
                    onTouchStart={startDrawing}
                    onTouchMove={draw}
                    onTouchEnd={stopDrawing}
                    className="w-full h-[190px] touch-none cursor-crosshair"
                  />
                </div>
              </div>
            )}
          </div>

          {/* History of Solved Doubts this session */}
          {sessions.length > 0 && (
            <div className="bg-white rounded-3xl p-5 border border-slate-200/90 shadow-sm space-y-3">
              <div className="flex items-center justify-between text-xs font-bold text-slate-900">
                <span className="flex items-center gap-1.5">
                  <Bot className="w-4 h-4 text-indigo-600" />
                  <span>Session History ({sessions.length})</span>
                </span>
                <button
                  onClick={() => setSessions([])}
                  className="text-[11px] text-slate-400 hover:text-rose-600 cursor-pointer"
                >
                  Clear All
                </button>
              </div>
              <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                {sessions.map((s) => (
                  <button
                    key={s.id}
                    onClick={() => setActiveSessionId(s.id)}
                    className={`w-full text-left p-2.5 rounded-xl text-xs transition cursor-pointer flex items-center justify-between ${
                      activeSessionId === s.id
                        ? 'bg-indigo-50 border border-indigo-300 font-bold text-indigo-950'
                        : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200'
                    }`}
                  >
                    <span className="truncate pr-2">{s.question}</span>
                    <span className="text-[10px] text-slate-400 shrink-0 font-mono">{s.timestamp}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right Column (7 Cols): The Dedicated Full-Resolution Solution Viewport */}
        <div className="lg:col-span-7 space-y-4">
          {!activeSession && !isSubmitting ? (
            <div className="bg-white rounded-3xl p-8 sm:p-12 text-center border border-slate-200/90 shadow-sm space-y-4">
              <div className="w-16 h-16 rounded-3xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto shadow-inner">
                <Bot className="w-8 h-8" />
              </div>
              <div className="space-y-1 max-w-md mx-auto">
                <h3 className="text-lg font-black text-slate-900">Dedicated AI Doubt Solver Viewport</h3>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Enter your question on the left, attach diagrams or equations to experience deep step-by-step reasoning.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-lg mx-auto pt-3 text-left">
                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
                  <span className="text-xs font-bold text-indigo-600 block mb-0.5">1. Formula Card</span>
                  <p className="text-[11px] text-slate-500">Highlighted equations and conservation laws.</p>
                </div>
                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
                  <span className="text-xs font-bold text-emerald-600 block mb-0.5">2. Step Breakdown</span>
                  <p className="text-[11px] text-slate-500">Numbered derivations with math reasoning.</p>
                </div>
                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
                  <span className="text-xs font-bold text-amber-600 block mb-0.5">3. Audio Readout</span>
                  <p className="text-[11px] text-slate-500">Listen out loud with crystal clear voice TTS.</p>
                </div>
              </div>
            </div>
          ) : isSubmitting ? (
            <div className="bg-white rounded-3xl p-12 text-center border border-slate-200/90 shadow-sm space-y-4">
              <div className="w-14 h-14 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto">
                <Loader2 className="w-7 h-7 animate-spin" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Deriving Step-by-Step Solution...</h3>
                <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                  Applying academic knowledge base, extracting core formulas, and assembling conceptual breakdown.
                </p>
              </div>
            </div>
          ) : activeSession ? (
            <div className="bg-white rounded-3xl p-6 sm:p-7 border border-slate-200/90 shadow-sm space-y-5 animate-in fade-in">
              {/* Solution Card Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                      AI Verified Solution
                    </span>
                    <span className="text-xs font-bold text-slate-600">
                      {activeSession.subject} · {activeSession.chapter}
                    </span>
                  </div>
                  <h2 className="text-base sm:text-lg font-black text-slate-900 leading-snug">
                    {activeSession.question}
                  </h2>
                </div>

                {/* Top Action Buttons: Audio, Copy */}
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={() => handlePlayAudio(humanizeAIText(activeSession.solutionText))}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                      isPlayingAudio
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                    }`}
                    title="Listen to solution with clear voice"
                  >
                    {isPlayingAudio ? (
                      <>
                        <VolumeX className="w-3.5 h-3.5" />
                        <span>Stop Voice</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-3.5 h-3.5 text-indigo-600" />
                        <span>Listen Aloud</span>
                      </>
                    )}
                  </button>

                  <button
                    onClick={handleCopy}
                    className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 transition cursor-pointer"
                    title="Copy Solution"
                  >
                    {copiedState ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {/* Attached Problem Image if user supplied one */}
              {activeSession.imageUrl && (
                <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200 space-y-1">
                  <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
                    Referenced Problem Diagram
                  </span>
                  <img
                    src={activeSession.imageUrl}
                    alt="Problem attachment"
                    className="max-h-56 rounded-xl object-contain bg-white border border-slate-200"
                  />
                </div>
              )}

              {/* Solution Body */}
              <div className="bg-slate-50/70 p-5 rounded-2xl border border-slate-200/80 text-slate-800">
                <RichStudyRenderer text={activeSession.solutionText} className="text-xs sm:text-sm" />
              </div>

              {/* Action Toolbar: Save to Notes, Practice MCQ, Ask Faculty */}
              <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-2">
                  {onSaveToMaterials && (
                    <button
                      onClick={handleSaveToNotes}
                      disabled={savedToNotesState}
                      className={`px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                        savedToNotesState
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-300'
                          : 'bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 shadow-xs'
                      }`}
                    >
                      {savedToNotesState ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Saved to My Study Notes!</span>
                        </>
                      ) : (
                        <>
                          <BookOpen className="w-3.5 h-3.5 text-indigo-600" />
                          <span>Save to Study Notes</span>
                        </>
                      )}
                    </button>
                  )}

                  <button
                    onClick={handleGeneratePractice}
                    disabled={generatingQuiz}
                    className="px-3.5 py-2 rounded-xl text-xs font-bold bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 shadow-xs transition flex items-center gap-1.5 cursor-pointer"
                  >
                    {generatingQuiz ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Creating Quiz...</span>
                      </>
                    ) : (
                      <>
                        <FileQuestion className="w-3.5 h-3.5 text-purple-600" />
                        <span>Practice This Concept</span>
                      </>
                    )}
                  </button>
                </div>

                {onEscalateToFaculty && (
                  <button
                    onClick={handleEscalateDoubt}
                    disabled={escalatedState}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                      escalatedState
                        ? 'bg-amber-50 text-amber-900 border border-amber-300'
                        : 'bg-slate-900 hover:bg-slate-800 text-white shadow-sm'
                    }`}
                    title="Send this question to certified human teacher for a video solution"
                  >
                    {escalatedState ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Assigned to Faculty!</span>
                      </>
                    ) : (
                      <>
                        <GraduationCap className="w-3.5 h-3.5 text-amber-300" />
                        <span>Ask Human Teacher (Video)</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
};
