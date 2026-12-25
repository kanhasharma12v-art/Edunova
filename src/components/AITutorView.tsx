import React, { useState, useRef, useEffect } from 'react';
import {
  ArrowLeft,
  Bot,
  Send,
  Sparkles,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Layers,
  CheckCircle2,
  AlertCircle,
  FileQuestion,
  Loader2,
  X,
  BookOpen,
  ArrowRight,
  MessageSquare,
  HelpCircle,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  Bookmark,
  BookmarkCheck,
  Check,
  Plus,
  RotateCw,
  Award,
  Shuffle,
  Compass,
  Paperclip,
  Trash2,
  Zap,
  ListOrdered,
  FileText,
  Lightbulb,
  AlignLeft,
  Square,
  Copy,
  Globe,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { askAITutor, speakText, stopSpeaking, generateAIFlashcards, generateAIQuiz } from '../lib/ai';
import {
  startVoiceToTextSession,
  type VoiceSessionController,
  type SpeechLocale,
} from '../lib/speechToText';
import { humanizeAIText } from '../lib/humanizeText';
import { SUBJECTS } from '../lib/constants';
import { Flashcard, Quiz, QuizAttempt, MistakeItem } from '../types';
import tutorBot3d from '../assets/images/edunova_tutor_bot_3d_1797853635708.jpg';

interface Message {
  id: string;
  sender: 'user' | 'ai';
  text: string;
  imageUrl?: string;
  timestamp: string;
  subject?: string;
  chapter?: string;
  mode?: string;
  langHint?: 'hi-IN' | 'en-IN' | 'auto';
  isTransform?: boolean;
}

const MODE_LABELS: Record<string, string> = {
  fast: 'Quick',
  general: 'Quick',
  detailed: 'Detailed',
  summary: 'Summary',
  summarize: 'Summary',
  steps: 'Step-by-step',
  stepwise: 'Step-by-step',
  calculation: 'Calculation',
  human_calc: 'Calculation',
  explain: 'Simple',
  simple: 'Simple',
};

function detectClientLangOverride(text: string): 'auto' | 'en' | 'hi' | 'hinglish' {
  const lower = text.toLowerCase();
  if (
    /\b(in english|english mein|english me|english please|explain in english|answer in english|tell in english|reply in english|angrezi|angreji)\b/.test(
      lower
    ) ||
    /इंग्लिश\s*में|अंग्रेजी\s*में|english\s*में/i.test(text)
  ) {
    return 'en';
  }
  if (
    /\b(in hindi|hindi mein|hindi me|hindi please|reply in hindi|answer in hindi)\b/.test(lower) ||
    /हिंदी\s*में|हिन्दी\s*में/.test(text)
  ) {
    return 'hi';
  }
  if (/\b(in hinglish|hinglish mein|hinglish me)\b/.test(lower)) {
    return 'hinglish';
  }
  return 'auto';
}

function deriveShortTopic(rawText: string, fallback = 'Study Topic'): string {
  const clean = String(rawText || '')
    .replace(/["'“”`]+/g, '')
    .replace(/^(please|can you|explain|tell me|what is|how to|solve|rewrite this answer[^\n]*)/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return fallback;
  const firstLine = clean.split(/[\n.?!।]/)[0].trim();
  const base = firstLine || clean;
  return base.length > 52 ? `${base.slice(0, 49).trim()}…` : base;
}

function readSavedMessages(storageKey: string): Message[] {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((m) => m && typeof m.id === 'string' && typeof m.text === 'string' && (m.sender === 'user' || m.sender === 'ai'))
      .slice(-80);
  } catch {
    return [];
  }
}

function persistMessages(storageKey: string, list: Message[]): void {
  try {
    const trimmed = list.slice(-80).map((m) => {
      if (m.imageUrl && m.imageUrl.length > 60000) {
        return { ...m, imageUrl: undefined };
      }
      return m;
    });
    localStorage.setItem(storageKey, JSON.stringify(trimmed));
  } catch {
    // Fallback: save text-only if storage quota is tight
    try {
      const textOnly = list.slice(-40).map(({ imageUrl: _img, ...rest }) => rest);
      localStorage.setItem(storageKey, JSON.stringify(textOnly));
    } catch {}
  }
}

interface AITutorViewProps {
  flashcards: Flashcard[];
  onCreateFlashcard: (card: Omit<Flashcard, 'id' | 'createdAt'>) => Promise<void>;
  onUpdateFlashcardStatus: (cardId: string, status: 'known' | 'review' | 'bookmarked') => Promise<void>;
  quizzes: Quiz[];
  attempts: QuizAttempt[];
  onSaveQuiz: (quiz: Omit<Quiz, 'id' | 'createdAt'>) => Promise<Quiz>;
  onSaveAttempt: (attempt: Omit<QuizAttempt, 'id' | 'completedAt'>) => Promise<void>;
  mistakes?: MistakeItem[];
  onRecordMistake?: (mistake: Omit<MistakeItem, 'id' | 'createdAt'>) => Promise<void>;
  onResolveMistake?: (mistakeId: string) => Promise<void>;
  onDeleteMistake?: (mistakeId: string) => Promise<void>;
  onUpdateMistakeDiagnosis?: (mistakeId: string, diagnosis: string) => Promise<void>;
  currentUserId?: string;
  initialTab?: 'doubt' | 'flashcards' | 'quiz' | 'mistakes';
  initialQuery?: string;
  initialSubjectId?: string;
  onBack?: () => void;
}

export const AITutorView: React.FC<AITutorViewProps> = ({
  flashcards,
  onCreateFlashcard,
  onUpdateFlashcardStatus,
  quizzes,
  attempts,
  onSaveQuiz,
  onSaveAttempt,
  mistakes = [],
  onRecordMistake,
  onResolveMistake,
  onDeleteMistake,
  onUpdateMistakeDiagnosis,
  currentUserId = 'student-user',
  initialTab = 'doubt',
  initialQuery = '',
  initialSubjectId,
  onBack,
}) => {
  // Top Workspace Tabs: 'doubt' | 'flashcards' | 'quiz' | 'mistakes'
  const [activeTab, setActiveTab] = useState<'doubt' | 'flashcards' | 'quiz' | 'mistakes'>(initialTab);
  const [diagnoses, setDiagnoses] = useState<Record<number, string>>({});
  const [diagnosingIdx, setDiagnosingIdx] = useState<number | null>(null);
  const [convertedToFlashcard, setConvertedToFlashcard] = useState<Record<number, boolean>>({});
  const [mistakeDiagnosingId, setMistakeDiagnosingId] = useState<string | null>(null);
  const [mistakeCardAdded, setMistakeCardAdded] = useState<Record<string, boolean>>({});
  const [lastQuizMistakeCount, setLastQuizMistakeCount] = useState<number>(0);

  // ---------------------------------------------------------------------------
  // TAB 1: AI DOUBT (Persistent Conversational Workspace)
  // ---------------------------------------------------------------------------
  const chatStorageKey = `edunova_tutor_chat_v1_${currentUserId || 'student-user'}`;
  const [messages, setMessages] = useState<Message[]>(() => readSavedMessages(chatStorageKey));
  const [inputPrompt, setInputPrompt] = useState<string>(initialQuery);
  const [confirmClearChat, setConfirmClearChat] = useState<boolean>(false);

  const initialMatchingSub = initialSubjectId
    ? SUBJECTS.find(
        (s) => s.id === initialSubjectId || s.name.toLowerCase() === initialSubjectId.toLowerCase()
      )
    : null;

  const [selectedSubject, setSelectedSubject] = useState<string>(
    initialMatchingSub ? initialMatchingSub.name : SUBJECTS[0].name
  );
  const [selectedChapter, setSelectedChapter] = useState<string>(
    initialMatchingSub && initialMatchingSub.chapters.length > 0
      ? initialMatchingSub.chapters[0]
      : (SUBJECTS[0].chapters[0] || '')
  );
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [voiceStatus, setVoiceStatus] = useState<'idle' | 'listening' | 'transcribing'>('idle');
  const [voiceLocale, setVoiceLocale] = useState<SpeechLocale>(() => {
    try {
      const saved = localStorage.getItem('edunova_voice_locale');
      return saved === 'hi-IN' ? 'hi-IN' : 'en-IN';
    } catch {
      return 'en-IN';
    }
  });
  const [interimTranscript, setInterimTranscript] = useState<string>('');
  const [recordingSeconds, setRecordingSeconds] = useState<number>(0);
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastFailedRequest, setLastFailedRequest] = useState<{ mode: any; prompt: string; language?: 'auto' | 'hinglish' | 'hi' | 'en' } | null>(null);
  const [aiConfigured, setAiConfigured] = useState<boolean | null>(null);
  const [answerMode, setAnswerMode] = useState<'fast' | 'detailed' | 'steps' | 'summary' | 'calculation'>('fast');
  const [thinkingStage, setThinkingStage] = useState<number>(0);
  const [activeRequestMode, setActiveRequestMode] = useState<string>('fast');

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const voiceControllerRef = useRef<VoiceSessionController | null>(null);
  const recordingTimerRef = useRef<any>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const loadedKeyRef = useRef<string>(chatStorageKey);

  useEffect(() => {
    if (loadedKeyRef.current !== chatStorageKey) {
      loadedKeyRef.current = chatStorageKey;
      setMessages(readSavedMessages(chatStorageKey));
    }
  }, [chatStorageKey]);

  useEffect(() => {
    if (loadedKeyRef.current === chatStorageKey) {
      persistMessages(chatStorageKey, messages);
    }
  }, [messages, chatStorageKey]);

  useEffect(() => {
    try {
      localStorage.setItem('edunova_voice_locale', voiceLocale);
    } catch {}
  }, [voiceLocale]);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (!isLoading) {
      setThinkingStage(0);
      return;
    }
    const timer = setInterval(() => {
      setThinkingStage((prev) => (prev + 1) % 3);
    }, 1400);
    return () => clearInterval(timer);
  }, [isLoading]);

  useEffect(() => {
    let active = true;
    fetch('/api/health')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data && typeof data.aiConfigured === 'boolean') {
          setAiConfigured(data.aiConfigured);
        }
      })
      .catch(() => {
        // leave null
      });
    return () => {
      active = false;
      voiceControllerRef.current?.cancel();
      abortControllerRef.current?.abort();
      stopSpeaking();
      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (initialSubjectId) {
      const match = SUBJECTS.find(
        (s) => s.id === initialSubjectId || s.name.toLowerCase() === initialSubjectId.toLowerCase()
      );
      if (match) {
        setSelectedSubject(match.name);
        if (match.chapters.length > 0) setSelectedChapter(match.chapters[0]);
      }
    }
  }, [initialSubjectId]);

  useEffect(() => {
    if (initialQuery) {
      setInputPrompt(initialQuery);
    }
  }, [initialQuery]);

  useEffect(() => {
    if (activeTab === 'doubt' && messages.length > 0) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isLoading, activeTab]);

  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setImageFile(file);
      const reader = new FileReader();
      reader.onloadend = () => setImagePreview(reader.result as string);
      reader.readAsDataURL(file);
    }
  };

  // Dual-engine live Voice-to-Text (instant browser Hindi/Hinglish/English + Gemini server fallback)
  const startAudioRecording = async () => {
    setErrorMessage(null);
    setInterimTranscript('');
    const controller = await startVoiceToTextSession({
      locale: voiceLocale,
      onStatusChange: (status) => {
        setVoiceStatus(status);
        if (status === 'listening') {
          setIsRecording(true);
          setRecordingSeconds(0);
          if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
          recordingTimerRef.current = setInterval(() => {
            setRecordingSeconds((prev) => prev + 1);
          }, 1000);
        } else {
          setIsRecording(false);
          setInterimTranscript('');
          if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
        }
      },
      onInterim: (text) => {
        setInterimTranscript(text);
      },
      onFinal: (text) => {
        if (text) {
          setInputPrompt((prev) => (prev ? `${prev.trim()} ${text}` : text));
        }
      },
      onError: (msg) => {
        setErrorMessage(msg);
      },
    });
    voiceControllerRef.current = controller;
  };

  const stopAudioRecording = () => {
    voiceControllerRef.current?.stop();
    voiceControllerRef.current = null;
    setIsRecording(false);
    setVoiceStatus('idle');
    setInterimTranscript('');
    if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
  };

  // Instant, reliable Audio Readout (TTS) with guaranteed Stop & language-accurate voice
  const handlePlayTTS = (msg: Message) => {
    if (playingAudioId === msg.id) {
      stopSpeaking();
      setPlayingAudioId(null);
      return;
    }
    setErrorMessage(null);
    setPlayingAudioId(msg.id);
    speakText(msg.text, {
      langHint: msg.langHint || (voiceLocale === 'en-IN' ? 'auto' : 'hi-IN'),
      onEnd: () => setPlayingAudioId((curr) => (curr === msg.id ? null : curr)),
      onError: (reason) => {
        setPlayingAudioId((curr) => (curr === msg.id ? null : curr));
        if (reason) setErrorMessage(reason);
      },
    });
  };

  const handleCopyAnswer = (msgId: string, text: string) => {
    try {
      navigator.clipboard.writeText(humanizeAIText(text));
      setCopiedMsgId(msgId);
      setTimeout(() => setCopiedMsgId((curr) => (curr === msgId ? null : curr)), 1800);
    } catch {}
  };

  const handleStopGenerating = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsLoading(false);
  };

  // Submit Doubt Prompt (preserves conversation history & honors explicit language requests)
  const handleSendPrompt = async (
    mode: 'general' | 'fast' | 'detailed' | 'summary' | 'summarize' | 'steps' | 'stepwise' | 'calculation' | 'human_calc' | 'explain' | 'simple' | 'example' | 'mistakes' = 'fast',
    overridePrompt?: string,
    languageOverride: 'auto' | 'hinglish' | 'hi' | 'en' = 'auto',
    options?: { displayText?: string; isTransform?: boolean }
  ) => {
    const promptToSend = (overridePrompt ?? inputPrompt).trim();
    if (!promptToSend && !imagePreview) return;

    // Cancel any previous in-flight request cleanly
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    // Detect explicit language intent inside the typed/spoken prompt ("in English", "Hindi mein", etc.)
    const explicitLang = languageOverride !== 'auto' ? languageOverride : detectClientLangOverride(promptToSend);
    const effectiveLang = explicitLang;

    const recentHistory = messages
      .filter((m) => m.text && m.text.trim().length > 0 && !m.id.startsWith('ai-stop-'))
      .slice(-8)
      .map((m) => ({
        role: m.sender === 'user' ? ('user' as const) : ('assistant' as const),
        text: m.text.slice(0, 700),
      }));

    const userMsg: Message = {
      id: `user-${Date.now()}`,
      sender: 'user',
      text: options?.displayText || promptToSend || 'Please analyze this problem diagram in detail.',
      imageUrl: overridePrompt ? undefined : imagePreview || undefined,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      subject: selectedSubject,
      chapter: selectedChapter,
      mode,
      isTransform: Boolean(options?.isTransform),
    };

    const attachedImage = overridePrompt ? undefined : imagePreview || undefined;
    const attachedMime = imageFile?.type || 'image/jpeg';

    setMessages((prev) => [...prev, userMsg]);
    if (!overridePrompt) {
      setInputPrompt('');
      setImageFile(null);
      setImagePreview(null);
    }
    setActiveRequestMode(mode);
    setIsLoading(true);
    setErrorMessage(null);
    setConfirmClearChat(false);

    try {
      setLastFailedRequest(null);
      const responseText = await askAITutor(
        {
          prompt: promptToSend,
          mode,
          subject: selectedSubject,
          chapter: selectedChapter,
          imageBase64: attachedImage,
          mimeType: attachedMime,
          language: effectiveLang,
          history: recentHistory,
        },
        controller.signal
      );

      if (controller.signal.aborted) return;

      const resolvedLangHint: 'hi-IN' | 'en-IN' | 'auto' =
        effectiveLang === 'en'
          ? 'en-IN'
          : effectiveLang === 'hi'
          ? 'hi-IN'
          : /[\u0900-\u097F]/.test(responseText)
          ? 'hi-IN'
          : 'auto';

      const aiMsg: Message = {
        id: `ai-${Date.now()}`,
        sender: 'ai',
        text: responseText,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        subject: selectedSubject,
        chapter: selectedChapter,
        mode,
        langHint: resolvedLangHint,
      };

      setMessages((prev) => [...prev, aiMsg]);
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        setMessages((prev) => [
          ...prev,
          {
            id: `ai-stop-${Date.now()}`,
            sender: 'ai',
            text: 'Response stopped. You can ask a new question or try again.',
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            langHint: 'en-IN',
          },
        ]);
        return;
      }
      setLastFailedRequest({ mode, prompt: promptToSend, language: effectiveLang });
      setErrorMessage(
        err?.message || 'Could not get an answer right now. Please check your connection or GEMINI_API_KEY in Settings > Secrets.'
      );
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setIsLoading(false);
    }
  };

  // Find the real underlying student question behind any AI answer (skips previous transform meta-prompts)
  const findSourceUserQuestion = (targetAiMsg: Message): string => {
    const msgIdx = messages.findIndex((m) => m.id === targetAiMsg.id);
    if (msgIdx <= 0) return targetAiMsg.text.slice(0, 180);
    for (let i = msgIdx - 1; i >= 0; i--) {
      if (messages[i].sender === 'user' && !messages[i].isTransform) {
        return messages[i].text;
      }
    }
    return messages[msgIdx - 1]?.text || targetAiMsg.text.slice(0, 180);
  };

  // On-demand transformations: detailed, summary, step-wise, explain, calculation (syncs mode pill too!)
  const handleTransformDoubt = (
    mode: 'detailed' | 'summary' | 'steps' | 'explain' | 'calculation',
    targetAiMsg: Message
  ) => {
    const baseTopic = findSourceUserQuestion(targetAiMsg);
    // Sync the mode selector pill above the input so it matches what the user just clicked
    if (mode === 'detailed' || mode === 'summary' || mode === 'steps' || mode === 'calculation') {
      setAnswerMode(mode);
    }

    const targetLang: 'auto' | 'en' | 'hi' =
      targetAiMsg.langHint === 'en-IN' ? 'en' : targetAiMsg.langHint === 'hi-IN' ? 'hi' : 'auto';

    let promptQuery = '';
    let displayLabel = '';
    switch (mode) {
      case 'calculation':
        promptQuery = `Perform an authentic HUMAN-STYLE STEP-BY-STEP CALCULATION. 1) Given values & SI unit conversions, 2) Governing formula, 3) Detailed substitution with intermediate arithmetic and cancellations without skipping steps, 4) Highlighted final answer with units, 5) Quick sanity check & exam trap tip for: "${baseTopic}"`;
        displayLabel = `Step-by-step calculation: ${deriveShortTopic(baseTopic)}`;
        break;
      case 'detailed':
        promptQuery = `Give a genuinely DETAILED, comprehensive, in-depth explanation (NOT a quick summary!) covering definition, full theory, formula/mechanism, real-life example, exam traps, and key recap for: "${baseTopic}"`;
        displayLabel = `Detailed explanation: ${deriveShortTopic(baseTopic)}`;
        break;
      case 'summary':
        promptQuery = `Provide a concise, high-yield summary of key formulas, takeaways, and revision points for: "${baseTopic}"`;
        displayLabel = `Summary: ${deriveShortTopic(baseTopic)}`;
        break;
      case 'steps':
        promptQuery = `Show the complete, clear step-by-step calculation and logical working for: "${baseTopic}"`;
        displayLabel = `Step-by-step: ${deriveShortTopic(baseTopic)}`;
        break;
      case 'explain':
        promptQuery = `Explain this in simple, everyday language using an intuitive analogy: "${baseTopic}"`;
        displayLabel = `Simple explanation: ${deriveShortTopic(baseTopic)}`;
        break;
    }

    handleSendPrompt(mode, promptQuery, targetLang, { displayText: displayLabel, isTransform: true });
  };

  const handleRewriteInLanguage = (targetAiMsg: Message, lang: 'hi' | 'hinglish' | 'en') => {
    const label =
      lang === 'hi' ? 'सरल हिंदी (देवनागरी)' : lang === 'hinglish' ? 'simple Hinglish (Roman Hindi)' : 'clear, fluent English ONLY';
    const shortDisplay =
      lang === 'hi' ? 'हिंदी में दोबारा लिखो' : lang === 'hinglish' ? 'Hinglish mein likho' : 'Rewrite in English';
    const targetMode = (
      targetAiMsg.mode === 'detailed' ||
      targetAiMsg.mode === 'steps' ||
      targetAiMsg.mode === 'calculation' ||
      targetAiMsg.mode === 'summary'
        ? targetAiMsg.mode
        : answerMode
    ) as 'fast' | 'detailed' | 'steps' | 'calculation' | 'summary';
    handleSendPrompt(
      targetMode,
      `Rewrite this answer clearly in ${label} while keeping the exact same depth, all formulas, and full accuracy:\n\n${targetAiMsg.text.slice(0, 1600)}`,
      lang,
      { displayText: shortDisplay, isTransform: true }
    );
  };

  const handleClearChat = () => {
    handleStopGenerating();
    stopSpeaking();
    setPlayingAudioId(null);
    setMessages([]);
    setConfirmClearChat(false);
    try {
      localStorage.removeItem(chatStorageKey);
    } catch {}
  };

  // ---------------------------------------------------------------------------
  // TAB 2: FLASHCARD GENERATOR & 3D ACTIVE RECALL WORKSPACE
  // ---------------------------------------------------------------------------
  const [fcSubject, setFcSubject] = useState<string>(SUBJECTS[0].name);
  const [fcTopic, setFcTopic] = useState<string>('');
  const [fcNotesText, setFcNotesText] = useState<string>('');
  const [fcCount, setFcCount] = useState<number>(5);
  const [fcIsCalculation, setFcIsCalculation] = useState<boolean>(false);
  const [fcLoading, setFcLoading] = useState<boolean>(false);
  const [fcError, setFcError] = useState<string | null>(null);
  const [fcSuccess, setFcSuccess] = useState<string | null>(null);
  const [fcActiveIndex, setFcActiveIndex] = useState<number>(0);
  const [fcIsFlipped, setFcIsFlipped] = useState<boolean>(false);
  const [fcFilterSubject, setFcFilterSubject] = useState<string>('all');

  const filteredFlashcards = flashcards.filter((c) => {
    if (fcFilterSubject === 'all') return true;
    return c.subject === fcFilterSubject;
  });
  const activeCard = filteredFlashcards[fcActiveIndex] || filteredFlashcards[0];

  const [autoFcTopicLabel, setAutoFcTopicLabel] = useState<string>('');

  const runFlashcardSynthesis = async (params: {
    subject: string;
    topic: string;
    notesText: string;
    count: number;
    isCalculation: boolean;
  }) => {
    try {
      setFcLoading(true);
      setFcError(null);
      setFcSuccess(null);
      setAutoFcTopicLabel(params.topic);
      const generated = await generateAIFlashcards({
        subject: params.subject,
        topic: params.topic || (params.isCalculation ? 'Numerical Problem Solving' : 'Key Concepts'),
        notesText: params.notesText.trim(),
        count: params.count,
        type: params.isCalculation ? 'calculation' : 'concept',
        isCalculation: params.isCalculation,
      });

      if (!generated || generated.length === 0) {
        throw new Error('AI was unable to formulate flashcards. Please refine your topic or try again.');
      }

      for (const item of generated) {
        await onCreateFlashcard({
          userId: currentUserId || 'student-user',
          question: item.question,
          answer: item.answer,
          concept: item.concept,
          difficulty: item.difficulty,
          subject: params.subject,
          chapter: params.topic || (params.isCalculation ? 'Numerical Calculation' : 'General'),
          status: 'review',
          isCalculation: params.isCalculation,
          stepByStepCalculation: item.stepByStepCalculation,
        });
      }
      setFcSuccess(`Synthesized ${generated.length} flashcards for "${params.topic}"!`);
      setFcTopic('');
      setFcNotesText('');
      setFcFilterSubject('all');
      setFcActiveIndex(0);
      setFcIsFlipped(false);
    } catch (err: any) {
      console.error('Flashcard generation error:', err);
      setFcError(err?.message || 'Failed to synthesize flashcards. Please try again.');
    } finally {
      setFcLoading(false);
    }
  };

  const handleGenerateFlashcards = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fcTopic.trim() && !fcNotesText.trim()) return;
    await runFlashcardSynthesis({
      subject: fcSubject,
      topic: fcTopic.trim() || (fcIsCalculation ? 'Numerical Problem Solving' : 'Key Concepts'),
      notesText: fcNotesText.trim(),
      count: fcCount,
      isCalculation: fcIsCalculation,
    });
  };

  // 1-tap auto-synthesize flashcards from an AI Tutor answer and switch straight to Cards view
  const triggerAutoFlashcards = (msg: Message) => {
    const sourceQ = findSourceUserQuestion(msg);
    const derivedTopic = deriveShortTopic(sourceQ, msg.subject || selectedSubject);
    const isCalc = msg.mode === 'calculation' || msg.mode === 'steps';
    const targetSub = msg.subject || selectedSubject;
    setFcSubject(targetSub);
    setFcTopic(derivedTopic);
    setFcNotesText(msg.text);
    setFcIsCalculation(isCalc);
    setFcFilterSubject('all');
    setFcActiveIndex(0);
    setFcIsFlipped(false);
    setActiveTab('flashcards');
    void runFlashcardSynthesis({
      subject: targetSub,
      topic: derivedTopic,
      notesText: msg.text,
      count: fcCount,
      isCalculation: isCalc,
    });
  };

  const handleShuffleDeck = () => {
    setFcIsFlipped(false);
    if (filteredFlashcards.length > 1) {
      const nextIdx = Math.floor(Math.random() * filteredFlashcards.length);
      setFcActiveIndex(nextIdx);
    }
  };

  const handleRestartDeck = () => {
    setFcIsFlipped(false);
    setFcActiveIndex(0);
  };

  // ---------------------------------------------------------------------------
  // TAB 3: QUIZ WORKSPACE
  // ---------------------------------------------------------------------------
  const [qzSubject, setQzSubject] = useState<string>(SUBJECTS[0].name);
  const [qzTopic, setQzTopic] = useState<string>('');
  const [qzCount, setQzCount] = useState<number>(5);
  const [qzIsCalculation, setQzIsCalculation] = useState<boolean>(false);
  const [qzLoading, setQzLoading] = useState<boolean>(false);
  const [qzError, setQzError] = useState<string | null>(null);
  const [activeQuizSession, setActiveQuizSession] = useState<Quiz | null>(null);
  const [quizQuestionIndex, setQuizQuestionIndex] = useState<number>(0);
  const [quizAnswers, setQuizAnswers] = useState<{ [qIdx: number]: number }>({});
  const [quizSubmitted, setQuizSubmitted] = useState<boolean>(false);

  const [autoQzTopicLabel, setAutoQzTopicLabel] = useState<string>('');

  const runQuizSynthesis = async (params: {
    subject: string;
    topic: string;
    notesText?: string;
    count: number;
    isCalculation: boolean;
  }) => {
    try {
      setQzLoading(true);
      setQzError(null);
      setAutoQzTopicLabel(params.topic);
      const questions = await generateAIQuiz({
        subject: params.subject,
        topic: params.topic,
        notesText: params.notesText,
        count: params.count,
        type: params.isCalculation ? 'calculation' : 'concept',
        isCalculation: params.isCalculation,
      });

      if (!questions || questions.length === 0) {
        throw new Error('AI was unable to generate quiz questions. Please check the topic and try again.');
      }

      const newQuiz: Omit<Quiz, 'id' | 'createdAt'> = {
        title: `${params.topic} ${params.isCalculation ? 'Calculation Problem Set' : 'Practice Test'}`,
        subject: params.subject,
        chapter: params.topic,
        questions,
        isCalculation: params.isCalculation,
      };

      const saved = await onSaveQuiz(newQuiz);
      setActiveQuizSession(saved);
      setQuizQuestionIndex(0);
      setQuizAnswers({});
      setQuizSubmitted(false);
      setQzTopic('');
    } catch (err: any) {
      console.error('Quiz creation error:', err);
      setQzError(err?.message || 'Failed to generate quiz. Please try again.');
    } finally {
      setQzLoading(false);
    }
  };

  const handleGenerateAndStartQuiz = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!qzTopic.trim()) return;
    await runQuizSynthesis({
      subject: qzSubject,
      topic: qzTopic.trim(),
      count: qzCount,
      isCalculation: qzIsCalculation,
    });
  };

  // 1-tap auto-synthesize quiz directly from an AI Tutor answer and open Quiz view immediately
  const triggerAutoQuiz = (msg: Message) => {
    const sourceQ = findSourceUserQuestion(msg);
    const derivedTopic = deriveShortTopic(sourceQ, msg.subject || selectedSubject);
    const isCalc = msg.mode === 'calculation' || msg.mode === 'steps';
    const targetSub = msg.subject || selectedSubject;
    setQzSubject(targetSub);
    setQzTopic(derivedTopic);
    setQzIsCalculation(isCalc);
    setActiveQuizSession(null);
    setQuizSubmitted(false);
    setActiveTab('quiz');
    void runQuizSynthesis({
      subject: targetSub,
      topic: derivedTopic,
      notesText: msg.text,
      count: qzCount,
      isCalculation: isCalc,
    });
  };

  const handleQuizSubmit = async () => {
    if (!activeQuizSession) return;
    let score = 0;
    let wrongCount = 0;
    const total = activeQuizSession.questions.length;
    const answersArr: number[] = [];

    for (let idx = 0; idx < activeQuizSession.questions.length; idx++) {
      const q = activeQuizSession.questions[idx];
      const selected = quizAnswers[idx];
      answersArr.push(selected ?? -1);
      if (selected === q.correctOption) {
        score++;
      } else {
        wrongCount++;
        if (onRecordMistake) {
          const pickedText =
            selected !== undefined && selected >= 0 ? q.options[selected] : 'No answer selected';
          await onRecordMistake({
            userId: currentUserId,
            quizId: activeQuizSession.id,
            subject: activeQuizSession.subject || selectedSubject,
            chapter: activeQuizSession.chapter,
            topic: activeQuizSession.title,
            question: q.question,
            selectedAnswer: pickedText,
            correctAnswer: q.options[q.correctOption],
            explanation: q.explanation,
            resolved: false,
          });
        }
      }
    }

    setLastQuizMistakeCount(wrongCount);
    setQuizSubmitted(true);
    await onSaveAttempt({
      quizId: activeQuizSession.id,
      quizTitle: activeQuizSession.title,
      userId: currentUserId,
      score,
      total,
      answers: answersArr,
    });

    if (score / total >= 0.6) {
      try {
        confetti({ particleCount: 70, spread: 60, origin: { y: 0.6 } });
      } catch {}
    }
  };

  const handleDiagnoseMisconception = async (idx: number, q: any) => {
    setDiagnosingIdx(idx);
    try {
      const userPick = quizAnswers[idx];
      const pickedText =
        userPick !== undefined && userPick >= 0 ? q.options[userPick] : 'No answer selected';
      const prompt = `Student Question: ${q.question}
Student's Chosen Wrong Option: ${pickedText}
Correct Option: ${q.options[q.correctOption]}
Explanation: ${q.explanation}

Please diagnose the student misconception. Explain why picking "${pickedText}" is a common conceptual trap, state the direct truth, and give a 1-step rule to never miss this again.`;

      const res = await askAITutor({
        prompt,
        mode: 'diagnosis',
        subject: activeQuizSession?.subject,
        chapter: activeQuizSession?.chapter,
      });
      setDiagnoses((prev) => ({ ...prev, [idx]: res }));
      const matchingMistake = mistakes.find(
        (m) => m.question.trim().toLowerCase() === String(q.question || '').trim().toLowerCase()
      );
      if (matchingMistake && onUpdateMistakeDiagnosis) {
        await onUpdateMistakeDiagnosis(matchingMistake.id, res);
      }
    } catch (err) {
      console.warn('Diagnosis error:', err);
    } finally {
      setDiagnosingIdx(null);
    }
  };

  const handleDiagnoseStoredMistake = async (m: MistakeItem) => {
    setMistakeDiagnosingId(m.id);
    try {
      const prompt = `Student Question: ${m.question}
Student's Chosen Wrong Option: ${m.selectedAnswer || 'No answer selected'}
Correct Option: ${m.correctAnswer || ''}
Explanation: ${m.explanation || ''}

Please diagnose the student misconception clearly. Explain why this is a common trap, state the core truth, and give a 1-step rule to never miss this again.`;

      const res = await askAITutor({
        prompt,
        mode: 'diagnosis',
        subject: m.subject,
        chapter: m.chapter,
      });
      if (onUpdateMistakeDiagnosis) {
        await onUpdateMistakeDiagnosis(m.id, res);
      }
    } catch (err) {
      console.warn('Stored mistake diagnosis error:', err);
    } finally {
      setMistakeDiagnosingId(null);
    }
  };

  const handleConvertMistakeToFlashcard = async (idx: number, q: any) => {
    await onCreateFlashcard({
      userId: currentUserId,
      question: `[Mistake Review] ${q.question}`,
      answer: `${q.options[q.correctOption]}\n\nCore Principle: ${q.explanation}`,
      concept: activeQuizSession?.title || 'Concept Mastery',
      difficulty: 'Medium',
      subject: activeQuizSession?.subject || selectedSubject,
      chapter: activeQuizSession?.chapter || 'Active Recall',
      status: 'review',
    });
    setConvertedToFlashcard((prev) => ({ ...prev, [idx]: true }));
  };

  return (
    <div className="space-y-4 pb-56 max-w-4xl mx-auto min-h-[82vh] flex flex-col">
      {/* 1. CLEAN HEADER (no redundant subject dropdown) */}
      <header className="space-y-3 pt-1">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="w-10 h-10 rounded-xl bg-white/85 dark:bg-slate-800/85 border border-slate-200/80 dark:border-slate-700/70 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:text-blue-600 shadow-xs transition cursor-pointer shrink-0"
                title="Go back"
                aria-label="Go back"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <div className="min-w-0">
              <h1 className="text-2xl sm:text-[28px] font-extrabold text-slate-900 dark:text-white tracking-tight leading-tight">
                AI Tutor
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                Smart study companion · Auto-saved chat
              </p>
            </div>
          </div>
        </div>

        {/* 2. MODE SWITCHER TABS */}
        <div className="glass-panel rounded-2xl p-1 grid grid-cols-4 gap-1">
          <button
            type="button"
            onClick={() => setActiveTab('doubt')}
            className={`min-h-[40px] px-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
              activeTab === 'doubt'
                ? 'bg-white dark:bg-slate-800 text-blue-700 dark:text-sky-300 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <MessageSquare className="w-4 h-4 shrink-0" />
            <span>Doubt</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('flashcards')}
            className={`min-h-[40px] px-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
              activeTab === 'flashcards'
                ? 'bg-white dark:bg-slate-800 text-purple-700 dark:text-purple-300 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Layers className="w-4 h-4 shrink-0" />
            <span>Cards</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('quiz')}
            className={`min-h-[40px] px-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
              activeTab === 'quiz'
                ? 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-300 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>Quiz</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('mistakes')}
            className={`min-h-[40px] px-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
              activeTab === 'mistakes'
                ? 'bg-white dark:bg-slate-800 text-rose-700 dark:text-rose-300 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>Mistakes</span>
            {mistakes.filter((m) => !m.resolved).length > 0 && (
              <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[11px] font-bold flex items-center justify-center tabular-nums">
                {mistakes.filter((m) => !m.resolved).length}
              </span>
            )}
          </button>
        </div>

        {/* Helpful Gemini Key Notice (only shown if server reports aiConfigured === false) */}
        {aiConfigured === false && (
          <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 px-4 py-3 text-xs sm:text-sm text-amber-900 dark:text-amber-200 leading-relaxed">
            <strong className="font-bold">AI जवाब अभी बंद है:</strong>{' '}
            Gemini API key सेट नहीं है। कृपया <strong>Settings &gt; Secrets</strong> में{' '}
            <code className="font-mono text-xs bg-amber-100/80 dark:bg-amber-900/50 px-1 py-0.5 rounded">GEMINI_API_KEY</code>{' '}
            जोड़ें। तब तक लाइव माइक (Voice-to-Text) सीधे चलता रहेगा।
          </div>
        )}
      </header>

      {/* ===================================================================== */}
      {/* VIEW 1: AI DOUBT WORKSPACE                                            */}
      {/* ===================================================================== */}
      {activeTab === 'doubt' && (
        <div className="flex-1 flex flex-col">
          {/* Global inline error banner (always visible, even before first reply!) */}
          {errorMessage && (
            <div className="mb-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 px-4 py-3 flex items-center justify-between gap-3 text-xs sm:text-sm text-rose-800 dark:text-rose-200">
              <span className="leading-snug">{errorMessage}</span>
              <div className="flex items-center gap-2 shrink-0">
                {lastFailedRequest && (
                  <button
                    type="button"
                    onClick={() => handleSendPrompt(lastFailedRequest.mode, lastFailedRequest.prompt, lastFailedRequest.language || 'auto')}
                    className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold cursor-pointer hover:bg-rose-700 transition whitespace-nowrap"
                  >
                    Retry
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setErrorMessage(null)}
                  className="p-1 text-rose-500 hover:text-rose-700 cursor-pointer"
                  aria-label="Dismiss error"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* Clean Focused Empty State (single small companion icon + 3 starter prompts) */}
          {messages.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center py-8 sm:py-12 px-2 text-center animate-slide-up">
              <div className="w-20 h-20 rounded-2xl overflow-hidden shadow-md border border-white/85 dark:border-indigo-400/20 mb-4 select-none pointer-events-none">
                <img
                  src={tutorBot3d}
                  alt="AI Tutor"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
                What would you like to learn?
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-md leading-relaxed">
                Type a doubt, speak using the mic, or attach a question photo. Your conversation stays saved until you clear it.
              </p>

              {/* 3 clean starter prompts */}
              <div className="mt-6 grid sm:grid-cols-3 gap-2.5 w-full max-w-2xl">
                {[
                  {
                    title: 'Newton का 2nd Law',
                    prompt: 'Newton ka second law simple Hinglish me example ke sath samjhao',
                  },
                  {
                    title: 'Quadratic Formula Steps',
                    prompt: 'Solve x² − 5x + 6 = 0 step by step like a teacher on blackboard',
                  },
                  {
                    title: 'Photosynthesis Summary',
                    prompt: 'Photosynthesis ka short revision summary aur chemical equation batao',
                  },
                ].map((item) => (
                  <button
                    key={item.title}
                    type="button"
                    onClick={() => handleSendPrompt(answerMode, item.prompt)}
                    className="glass-panel rounded-2xl p-3.5 text-left hover:border-blue-300 dark:hover:border-sky-500/40 transition cursor-pointer"
                  >
                    <p className="text-xs font-bold text-slate-900 dark:text-white">{item.title}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">
                      {item.prompt}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            /* Active Conversation Area */
            <div className="space-y-4 pt-2 pb-24">
              <div className="flex items-center justify-between px-2 text-xs text-slate-500 dark:text-slate-400">
                <div className="flex items-center gap-1.5 font-semibold">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" />
                  <span>Saved Conversation ({messages.length})</span>
                </div>
                {confirmClearChat ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleClearChat}
                      className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer transition"
                    >
                      Delete All
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearChat(false)}
                      className="px-2 py-1 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-semibold cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClearChat(true)}
                    className="p-1 hover:text-rose-500 transition cursor-pointer flex items-center gap-1"
                    title="Clear saved conversation"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clear Chat</span>
                  </button>
                )}
              </div>

              {messages.map((msg) => {
                const isAi = msg.sender === 'ai';
                const modeLabel = isAi && msg.mode ? MODE_LABELS[msg.mode] : undefined;
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isAi ? 'items-start' : 'items-end'} animate-in fade-in duration-300`}
                  >
                    <div className="flex items-center gap-1.5 mb-1 px-1 text-xs text-slate-500 dark:text-slate-400 font-medium">
                      <span>{isAi ? 'AI Tutor' : 'You'}</span>
                      {modeLabel && (
                        <span className="px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-sky-300 text-[10px] font-bold">
                          {modeLabel}
                        </span>
                      )}
                      <span>·</span>
                      <span>{msg.timestamp}</span>
                    </div>

                    <div
                      className={`max-w-[92%] sm:max-w-[82%] rounded-2xl p-4 sm:p-5 text-sm sm:text-[15px] leading-relaxed ${
                        isAi
                          ? 'bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'bg-blue-600 text-white font-medium'
                      }`}
                    >
                      {msg.imageUrl && (
                        <div className="mb-3 rounded-xl overflow-hidden border border-black/10 max-h-60 bg-black/5">
                          <img
                            src={msg.imageUrl}
                            alt="Attached question"
                            className="w-full h-full object-contain"
                          />
                        </div>
                      )}
                      <div className="whitespace-pre-wrap font-sans">{isAi ? humanizeAIText(msg.text) : msg.text}</div>

                      {/* Clean Response Actions + Post-Answer Language Options */}
                      {isAi && (
                        <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleTransformDoubt('detailed', msg)}
                              disabled={isLoading}
                              className="min-h-[34px] px-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-blue-950/60 text-slate-700 dark:text-slate-200 font-semibold text-xs inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
                            >
                              <FileText className="w-3.5 h-3.5" />
                              <span>Detailed</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleTransformDoubt('summary', msg)}
                              disabled={isLoading}
                              className="min-h-[34px] px-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 hover:bg-amber-50 dark:hover:bg-amber-950/50 text-slate-700 dark:text-slate-200 font-semibold text-xs inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
                            >
                              <AlignLeft className="w-3.5 h-3.5" />
                              <span>Summary</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleTransformDoubt('calculation', msg)}
                              disabled={isLoading}
                              className="min-h-[34px] px-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 hover:bg-violet-50 dark:hover:bg-violet-950/50 text-slate-700 dark:text-slate-200 font-semibold text-xs inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
                            >
                              <ListOrdered className="w-3.5 h-3.5" />
                              <span>Steps</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleTransformDoubt('explain', msg)}
                              disabled={isLoading}
                              className="min-h-[34px] px-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 text-slate-700 dark:text-slate-200 font-semibold text-xs inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
                            >
                              <Lightbulb className="w-3.5 h-3.5" />
                              <span>Simple</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handlePlayTTS(msg)}
                              className={`min-h-[34px] px-2.5 rounded-lg font-semibold text-xs inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap ${
                                playingAudioId === msg.id
                                  ? 'bg-rose-500 text-white shadow-xs'
                                  : 'bg-slate-50 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200'
                              }`}
                            >
                              {playingAudioId === msg.id ? (
                                <>
                                  <VolumeX className="w-3.5 h-3.5" />
                                  <span>Stop Voice</span>
                                </>
                              ) : (
                                <>
                                  <Volume2 className="w-3.5 h-3.5 text-blue-600 dark:text-sky-400" />
                                  <span>Listen</span>
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopyAnswer(msg.id, msg.text)}
                              className="min-h-[34px] px-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold text-xs inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
                              title="Copy answer"
                            >
                              {copiedMsgId === msg.id ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                                  <span className="text-emerald-600">Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5" />
                                  <span>Copy</span>
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => triggerAutoFlashcards(msg)}
                              disabled={fcLoading}
                              className="min-h-[34px] px-2.5 rounded-lg bg-purple-50/80 dark:bg-purple-950/40 hover:bg-purple-100 dark:hover:bg-purple-950/70 disabled:opacity-50 text-purple-700 dark:text-purple-300 font-semibold text-xs inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap sm:ml-auto"
                            >
                              <Layers className="w-3.5 h-3.5" />
                              <span>Flashcards</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => triggerAutoQuiz(msg)}
                              disabled={qzLoading}
                              className="min-h-[34px] px-2.5 rounded-lg bg-emerald-50/80 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-950/70 disabled:opacity-50 text-emerald-700 dark:text-emerald-300 font-semibold text-xs inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Quiz</span>
                            </button>
                          </div>

                          {/* Optional post-answer language switcher (only when student wants a different language) */}
                          <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                            <span className="inline-flex items-center gap-1 font-medium mr-1">
                              <Globe className="w-3 h-3" />
                              Change language:
                            </span>
                            <button
                              type="button"
                              disabled={isLoading}
                              onClick={() => handleRewriteInLanguage(msg, 'hi')}
                              className="px-2 py-0.5 rounded-md border border-slate-200/80 dark:border-slate-700/80 hover:border-blue-400 hover:text-blue-600 dark:hover:text-sky-300 font-medium transition cursor-pointer"
                            >
                              हिंदी में
                            </button>
                            <button
                              type="button"
                              disabled={isLoading}
                              onClick={() => handleRewriteInLanguage(msg, 'hinglish')}
                              className="px-2 py-0.5 rounded-md border border-slate-200/80 dark:border-slate-700/80 hover:border-blue-400 hover:text-blue-600 dark:hover:text-sky-300 font-medium transition cursor-pointer"
                            >
                              Hinglish में
                            </button>
                            <button
                              type="button"
                              disabled={isLoading}
                              onClick={() => handleRewriteInLanguage(msg, 'en')}
                              className="px-2 py-0.5 rounded-md border border-slate-200/80 dark:border-slate-700/80 hover:border-blue-400 hover:text-blue-600 dark:hover:text-sky-300 font-medium transition cursor-pointer"
                            >
                              English
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {/* Interactive AI Thinking Indicator (replaces boring spinning circle!) */}
              {isLoading && (
                <div className="flex items-start gap-2.5 animate-in fade-in duration-200">
                  <div className="w-9 h-9 rounded-xl overflow-hidden border border-blue-200/80 dark:border-sky-500/30 ai-orb-glow shrink-0">
                    <img src={tutorBot3d} alt="AI Tutor" className="w-full h-full object-cover" />
                  </div>
                  <div className="glass-panel rounded-2xl px-4 py-3 flex items-center gap-3.5 max-w-sm">
                    <div className="flex items-center gap-1 h-5" aria-hidden="true">
                      <span className="w-1 h-3 rounded-full bg-sky-500 ai-wave-bar" style={{ animationDelay: '0ms' }} />
                      <span className="w-1 h-5 rounded-full bg-blue-600 ai-wave-bar" style={{ animationDelay: '160ms' }} />
                      <span className="w-1 h-4 rounded-full bg-violet-500 ai-wave-bar" style={{ animationDelay: '320ms' }} />
                      <span className="w-1 h-2.5 rounded-full bg-indigo-500 ai-wave-bar" style={{ animationDelay: '480ms' }} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white leading-tight">
                        {[
                          'Understanding your doubt…',
                          'Solving step by step…',
                          'Crafting a clear answer…',
                        ][thinkingStage]}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {MODE_LABELS[activeRequestMode] ? `${MODE_LABELS[activeRequestMode]} mode` : 'Fast answer mode'}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>
          )}

          {/* COMPACT DOCKED COMPOSER (cleanly positioned above BottomNav, zero overlap) */}
          <div className="fixed bottom-[74px] sm:bottom-[80px] left-2.5 right-2.5 max-w-4xl mx-auto z-30">
            {/* Compact Mode Row */}
            <div className="flex items-center gap-1.5 mb-1.5 px-1 overflow-x-auto scrollbar-none">
              {(
                [
                  { id: 'fast', label: 'Quick' },
                  { id: 'steps', label: 'Step-by-step' },
                  { id: 'calculation', label: 'Calculation' },
                  { id: 'detailed', label: 'Detailed' },
                  { id: 'summary', label: 'Summary' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setAnswerMode(m.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                    answerMode === m.id
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'bg-white/95 dark:bg-slate-900/95 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700/80 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {voiceStatus !== 'idle' && (
              <div className="mb-1.5 px-3 py-1.5 rounded-xl bg-blue-600 text-white text-xs font-medium flex items-center justify-between gap-2 shadow-sm">
                <span className="truncate">
                  {voiceStatus === 'listening'
                    ? interimTranscript ||
                      (voiceLocale === 'hi-IN'
                        ? `सुन रहा हूँ (हिंदी) · ${recordingSeconds}s`
                        : `Listening (English) · ${recordingSeconds}s`)
                    : voiceLocale === 'hi-IN'
                    ? 'आवाज़ को टेक्स्ट में बदल रहा हूँ...'
                    : 'Converting speech to text...'}
                </span>
                <button
                  type="button"
                  onClick={stopAudioRecording}
                  className="px-2 py-0.5 rounded bg-white/20 hover:bg-white/30 text-white text-xs font-semibold shrink-0 cursor-pointer"
                >
                  Done
                </button>
              </div>
            )}

            {imagePreview && (
              <div className="mb-1.5 p-1.5 bg-white dark:bg-slate-900 rounded-xl shadow-md border border-slate-200 dark:border-slate-700 flex items-center gap-2 w-fit">
                <img src={imagePreview} alt="Preview" className="w-9 h-9 object-cover rounded-lg" />
                <button
                  type="button"
                  onClick={() => {
                    setImageFile(null);
                    setImagePreview(null);
                  }}
                  className="p-1 text-slate-500 hover:text-rose-500 cursor-pointer"
                  aria-label="Remove attached image"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            <div className="glass-panel rounded-2xl p-1.5 flex items-center gap-1.5 shadow-[0_12px_32px_-10px_rgba(30,64,175,0.22)]">
              <label
                className="w-10 h-10 rounded-xl bg-slate-100/90 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0 cursor-pointer transition"
                title="Attach question photo"
              >
                <input type="file" accept="image/*" onChange={handleImageSelect} className="hidden" />
                <Paperclip className="w-4 h-4 -rotate-45" />
              </label>

              <input
                type="text"
                value={inputPrompt}
                onChange={(e) => setInputPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSendPrompt(answerMode);
                  }
                }}
                placeholder="Ask your doubt in Hindi, Hinglish, or English..."
                className="flex-1 min-w-0 bg-transparent border-0 px-2 text-sm text-slate-900 dark:text-white focus:outline-none placeholder:text-slate-400 dark:placeholder:text-slate-500"
              />

              <button
                type="button"
                onClick={() => setVoiceLocale((prev) => (prev === 'hi-IN' ? 'en-IN' : 'hi-IN'))}
                className="inline-flex h-8 px-2 rounded-lg text-[11px] font-bold bg-slate-100/90 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-slate-700 transition cursor-pointer shrink-0 whitespace-nowrap items-center"
                title={voiceLocale === 'en-IN' ? 'Voice language: English (tap for Hindi)' : 'Voice language: Hindi (tap for English)'}
                aria-label="Switch voice input language"
              >
                {voiceLocale === 'hi-IN' ? 'हिं' : 'EN'}
              </button>

              <button
                type="button"
                onClick={isRecording ? stopAudioRecording : startAudioRecording}
                className={`w-10 h-10 rounded-xl flex items-center justify-center transition cursor-pointer shrink-0 ${
                  isRecording
                    ? 'bg-rose-500 text-white'
                    : 'bg-slate-100/90 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-slate-700'
                }`}
                title={isRecording ? 'Stop voice input' : 'Speak doubt'}
                aria-label={isRecording ? 'Stop voice input' : 'Start voice input'}
              >
                {isRecording ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>

              {isLoading ? (
                <button
                  type="button"
                  onClick={handleStopGenerating}
                  className="w-10 h-10 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 ai-orb-glow flex items-center justify-center shrink-0 cursor-pointer hover:scale-105 active:scale-95 transition"
                  title="Stop generating"
                  aria-label="Stop generating"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleSendPrompt(answerMode)}
                  disabled={!inputPrompt.trim() && !imageFile}
                  className="w-10 h-10 rounded-xl btn-edunova disabled:opacity-40 text-white flex items-center justify-center shrink-0 cursor-pointer"
                  title="Send doubt"
                  aria-label="Send doubt"
                >
                  <Send className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* VIEW 2: FLASHCARD GENERATOR & 3D ACTIVE RECALL WORKSPACE              */}
      {/* ===================================================================== */}
      {activeTab === 'flashcards' && (
        <div className="space-y-5 animate-in fade-in duration-300">
          {/* Auto-Synthesis Status Banner */}
          {fcLoading && (
            <div className="rounded-2xl bg-purple-600 text-white px-4 py-3.5 shadow-md flex items-center gap-3 animate-in fade-in">
              <Loader2 className="w-5 h-5 animate-spin shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-extrabold leading-tight">Synthesizing your flashcards…</p>
                {autoFcTopicLabel && (
                  <p className="text-xs text-purple-100 truncate mt-0.5">{autoFcTopicLabel}</p>
                )}
              </div>
            </div>
          )}

          {/* Deck Generator Form */}
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border border-slate-200/90 dark:border-slate-800 shadow-xs space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-1 border-b border-slate-100 dark:border-slate-800">
              <h3 className="font-extrabold text-slate-900 dark:text-white text-sm flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-purple-600" />
                <span>AI Flashcard Synthesizer</span>
              </h3>

              {/* Mode Switcher: Concept vs Human Calculation */}
              <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setFcIsCalculation(false)}
                  className={`px-3 py-1 rounded-lg transition cursor-pointer ${
                    !fcIsCalculation
                      ? 'bg-white dark:bg-slate-900 text-purple-700 dark:text-purple-300 shadow-xs'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  🧠 Concept Deck
                </button>
                <button
                  type="button"
                  onClick={() => setFcIsCalculation(true)}
                  className={`px-3 py-1 rounded-lg transition cursor-pointer flex items-center gap-1 ${
                    fcIsCalculation
                      ? 'bg-purple-600 text-white shadow-xs'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Sparkles className="w-3 h-3 text-amber-300" />
                  <span>🔢 Human Calculation Deck</span>
                </button>
              </div>
            </div>

            {/* Quick Calculation Topic Presets */}
            {fcIsCalculation && (
              <div className="flex items-center gap-1.5 overflow-x-auto py-1 scrollbar-none">
                <span className="text-[10px] uppercase font-bold text-slate-400 shrink-0">Presets:</span>
                {[
                  'Kinematics: Velocity & Acceleration',
                  "Ohm's Law & Circuit Resistance",
                  'Projectile Motion & Flight Time',
                  'Work-Energy Theorem & Power',
                  'Mole Concept & Gas Laws',
                ].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setFcTopic(preset);
                      if (preset.includes('Mole')) setFcSubject('Chemistry');
                      else setFcSubject('Physics');
                    }}
                    className="px-2.5 py-1 rounded-lg bg-purple-50 dark:bg-purple-950/40 hover:bg-purple-100 dark:hover:bg-purple-900/40 text-purple-700 dark:text-purple-300 text-[10px] font-bold border border-purple-200/60 dark:border-purple-800/60 shrink-0 cursor-pointer transition"
                  >
                    + {preset}
                  </button>
                ))}
              </div>
            )}

            {fcError && (
              <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-xs border border-rose-200 dark:border-rose-900 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{fcError}</span>
              </div>
            )}

            {fcSuccess && (
              <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs border border-emerald-200 dark:border-emerald-900 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{fcSuccess}</span>
              </div>
            )}

            <form onSubmit={handleGenerateFlashcards} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Subject</label>
                <select
                  value={fcSubject}
                  onChange={(e) => setFcSubject(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-purple-500"
                >
                  {SUBJECTS.map((s) => (
                    <option key={s.id} value={s.name}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {fcIsCalculation ? 'Calculation Problem Topic' : 'Topic / Chapter'}
                </label>
                <input
                  type="text"
                  placeholder={fcIsCalculation ? 'e.g. Kinematics or Power...' : "e.g. Newton's Laws..."}
                  value={fcTopic}
                  onChange={(e) => setFcTopic(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-purple-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Cards</label>
                <select
                  value={fcCount}
                  onChange={(e) => setFcCount(Number(e.target.value))}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-purple-500"
                >
                  <option value={3}>3 Cards (Fast)</option>
                  <option value={5}>5 Cards (Standard)</option>
                  <option value={8}>8 Cards (Deep)</option>
                </select>
              </div>

              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={fcLoading || (!fcTopic.trim() && !fcNotesText.trim())}
                  className="w-full py-2 px-4 bg-purple-600 hover:bg-purple-700 disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white font-bold text-xs rounded-xl shadow-xs transition flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {fcLoading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Synthesizing...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Synthesize Cards</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>

          {/* Flashcard Study Workspace */}
          {filteredFlashcards.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 rounded-3xl p-10 text-center border border-slate-200 dark:border-slate-800 text-slate-500 space-y-3">
              <Layers className="w-12 h-12 text-purple-400 mx-auto" />
              <h4 className="font-bold text-slate-900 dark:text-white text-base">No flashcards in this deck yet</h4>
              <p className="text-xs text-slate-400 max-w-sm mx-auto">
                Type a topic above or ask your AI Tutor in the AI Doubt tab to convert your conversation into active-recall flashcards.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between text-xs font-semibold px-1">
                <span className="text-slate-500">
                  Card {fcActiveIndex + 1} of {filteredFlashcards.length}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={handleShuffleDeck}
                    className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white rounded-lg transition flex items-center gap-1 text-[11px] cursor-pointer"
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                    <span>Shuffle</span>
                  </button>
                  <button
                    onClick={handleRestartDeck}
                    className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white rounded-lg transition flex items-center gap-1 text-[11px] cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Restart</span>
                  </button>
                </div>
              </div>

              {/* 3D Flip Card */}
              {activeCard && (
                <div
                  onClick={() => setFcIsFlipped(!fcIsFlipped)}
                  className={`w-full min-h-[300px] cursor-pointer rounded-3xl p-6 sm:p-7 flex flex-col justify-between transition-all duration-500 shadow-md border ${
                    fcIsFlipped
                      ? 'bg-gradient-to-br from-slate-900 to-indigo-950 text-white border-slate-800'
                      : 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-purple-600 dark:text-purple-400 bg-purple-50 dark:bg-purple-950/60 px-2.5 py-0.5 rounded-full">
                      {activeCard.subject}
                    </span>
                    <span className="text-xs text-slate-400 font-mono">
                      {fcIsFlipped ? 'Answer' : 'Question (Click to Flip)'}
                    </span>
                  </div>

                  <div className="my-auto py-4 text-center">
                    {fcIsFlipped ? (
                      <div className="space-y-3 text-left">
                        <div className="text-sm sm:text-base font-bold leading-relaxed whitespace-pre-wrap">
                          {humanizeAIText(activeCard.answer)}
                        </div>
                        {activeCard.stepByStepCalculation && activeCard.stepByStepCalculation.length > 0 && (
                          <div className="p-3.5 bg-black/40 rounded-2xl border border-white/10 space-y-1.5 text-xs font-sans">
                            <div className="text-[10px] uppercase font-bold tracking-wider text-purple-300 flex items-center gap-1.5">
                              <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                              <span>Human Step-by-Step Working:</span>
                            </div>
                            {activeCard.stepByStepCalculation.map((step, sIdx) => (
                              <div key={sIdx} className="flex items-start gap-2 text-slate-200">
                                <span className="text-purple-400 font-bold">{sIdx + 1}.</span>
                                <span>{humanizeAIText(step)}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ) : (
                      <h3 className="text-base sm:text-lg font-bold leading-relaxed">
                        {humanizeAIText(activeCard.question)}
                      </h3>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setFcActiveIndex((prev) => Math.max(0, prev - 1));
                        setFcIsFlipped(false);
                      }}
                      disabled={fcActiveIndex === 0}
                      className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 disabled:opacity-40 transition cursor-pointer"
                    >
                      Previous
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setFcActiveIndex((prev) => Math.min(filteredFlashcards.length - 1, prev + 1));
                        setFcIsFlipped(false);
                      }}
                      disabled={fcActiveIndex === filteredFlashcards.length - 1}
                      className="px-4 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-700 disabled:opacity-40 text-white font-bold transition cursor-pointer"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* VIEW 3: PRACTICE QUIZ WORKSPACE                                       */}
      {/* ===================================================================== */}
      {activeTab === 'quiz' && (
        <div className="space-y-5 animate-in fade-in duration-300">
          {/* Auto-Synthesis Status Banner */}
          {qzLoading && (
            <div className="rounded-2xl bg-emerald-600 text-white px-4 py-3.5 shadow-md flex items-center gap-3 animate-in fade-in">
              <Loader2 className="w-5 h-5 animate-spin shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-extrabold leading-tight">Synthesizing your quiz…</p>
                {autoQzTopicLabel && (
                  <p className="text-xs text-emerald-100 truncate mt-0.5">{autoQzTopicLabel}</p>
                )}
              </div>
            </div>
          )}

          <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border border-slate-200/90 dark:border-slate-800 shadow-xs space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-1 border-b border-slate-100 dark:border-slate-800">
              <h3 className="font-extrabold text-slate-900 dark:text-white text-sm flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-emerald-600" />
                <span>AI Quiz Generator</span>
              </h3>

              {/* Mode Switcher: Conceptual vs Human Calculation */}
              <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setQzIsCalculation(false)}
                  className={`px-3 py-1 rounded-lg transition cursor-pointer ${
                    !qzIsCalculation
                      ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-xs'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  📚 Conceptual Quiz
                </button>
                <button
                  type="button"
                  onClick={() => setQzIsCalculation(true)}
                  className={`px-3 py-1 rounded-lg transition cursor-pointer flex items-center gap-1 ${
                    qzIsCalculation
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Sparkles className="w-3 h-3 text-amber-300" />
                  <span>📐 Human Calculation Quiz</span>
                </button>
              </div>
            </div>

            {/* Quick Calculation Exam Topic Presets */}
            {qzIsCalculation && (
              <div className="flex items-center gap-1.5 overflow-x-auto py-1 scrollbar-none">
                <span className="text-[10px] uppercase font-bold text-slate-400 shrink-0">Presets:</span>
                {[
                  'Electric Current, Resistance & Circuits',
                  "Newton's Second Law & Momentum Calculations",
                  'Kinematics: Velocity & Deceleration',
                  'Thermodynamics: Heat Transfer & Work',
                  'Mole Concept & Solution Molarity',
                ].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setQzTopic(preset);
                      if (preset.includes('Mole')) setQzSubject('Chemistry');
                      else setQzSubject('Physics');
                    }}
                    className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold border border-emerald-200/60 dark:border-emerald-800/60 shrink-0 cursor-pointer transition"
                  >
                    + {preset}
                  </button>
                ))}
              </div>
            )}

            {qzError && (
              <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-xs border border-rose-200 dark:border-rose-900 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{qzError}</span>
              </div>
            )}

            <form onSubmit={handleGenerateAndStartQuiz} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Subject</label>
                <select
                  value={qzSubject}
                  onChange={(e) => setQzSubject(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  {SUBJECTS.map((s) => (
                    <option key={s.id} value={s.name}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {qzIsCalculation ? 'Calculation Problem Topic' : 'Topic / Syllabus Chapter'}
                </label>
                <input
                  type="text"
                  placeholder={qzIsCalculation ? 'e.g. Electric Resistance or Force...' : 'e.g. Thermodynamics...'}
                  value={qzTopic}
                  onChange={(e) => setQzTopic(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Questions</label>
                <select
                  value={qzCount}
                  onChange={(e) => setQzCount(Number(e.target.value))}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  <option value={3}>3 Questions (Quick)</option>
                  <option value={5}>5 Questions (Standard)</option>
                  <option value={10}>10 Questions (Full Test)</option>
                </select>
              </div>

              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={qzLoading || !qzTopic.trim()}
                  className="w-full py-2 px-4 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white font-bold text-xs rounded-xl shadow-xs transition flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {qzLoading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Synthesizing Test...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Generate & Begin Quiz</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>

          {/* Active Quiz Viewport or Directory */}
          {activeQuizSession ? (
            <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 shadow-md space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 px-2.5 py-0.5 rounded-full">
                    {activeQuizSession.subject}
                  </span>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white mt-1">
                    {activeQuizSession.title}
                  </h3>
                </div>
                <button
                  onClick={() => setActiveQuizSession(null)}
                  className="text-xs text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 font-semibold cursor-pointer"
                >
                  Exit Quiz
                </button>
              </div>

              {quizSubmitted ? (
                <div className="text-center space-y-4 py-4 animate-in fade-in">
                  <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto shadow-inner">
                    <Award className="w-8 h-8" />
                  </div>
                  <div>
                    <h4 className="text-lg font-black text-slate-900 dark:text-white">Quiz Completed!</h4>
                    <p className="text-xs text-slate-500 mt-1">Review question explanations below.</p>
                  </div>

                  {lastQuizMistakeCount > 0 && (
                    <div className="mx-auto max-w-md px-4 py-2.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 flex items-center justify-between gap-3 text-left">
                      <span className="text-xs font-semibold text-rose-800 dark:text-rose-200">
                        {lastQuizMistakeCount} wrong {lastQuizMistakeCount === 1 ? 'question' : 'questions'} saved to Mistakes
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveTab('mistakes')}
                        className="px-3 py-1 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-[11px] shrink-0 cursor-pointer"
                      >
                        View Mistakes
                      </button>
                    </div>
                  )}

                  <div className="text-left space-y-3 pt-3 border-t border-slate-100 dark:border-slate-800 max-h-80 overflow-y-auto">
                    {activeQuizSession.questions.map((q, idx) => {
                      const userPick = quizAnswers[idx];
                      const isCorrect = userPick === q.correctOption;
                      return (
                        <div
                          key={idx}
                          className={`p-4 rounded-2xl border space-y-2 text-xs transition ${
                            isCorrect
                              ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800/40'
                              : 'bg-rose-50/40 dark:bg-rose-950/20 border-rose-200 dark:border-rose-900/40'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="font-bold text-slate-900 dark:text-white">
                              {idx + 1}. {q.question}
                            </p>
                            <span
                              className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full shrink-0 ${
                                isCorrect
                                  ? 'bg-emerald-500 text-white'
                                  : 'bg-rose-500 text-white'
                              }`}
                            >
                              {isCorrect ? 'Correct' : 'Missed'}
                            </span>
                          </div>

                          <p className={`font-semibold ${isCorrect ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}>
                            Your answer: {userPick !== undefined ? q.options[userPick] : 'None'} (
                            {isCorrect ? 'Correct ✓' : `Correct: ${q.options[q.correctOption]}`})
                          </p>

                          <div className="p-3 bg-white dark:bg-slate-900 rounded-xl border border-slate-200/80 dark:border-slate-800 text-slate-600 dark:text-slate-400 text-[11px] leading-relaxed whitespace-pre-wrap">
                            <strong className="text-indigo-600 dark:text-indigo-400">Explanation: </strong>{' '}
                            {humanizeAIText(q.explanation)}
                          </div>

                          {/* Misconception Diagnostic & Action Loop for Incorrect Answers */}
                          {!isCorrect && (
                            <div className="space-y-2 pt-2 border-t border-rose-200/60 dark:border-rose-900/40">
                              {diagnoses[idx] ? (
                                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs space-y-1 animate-in fade-in">
                                  <div className="flex items-center gap-1.5 font-bold text-amber-800 dark:text-amber-300">
                                    <Lightbulb className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                                    <span>AI Tutor Misconception Diagnosis:</span>
                                  </div>
                                  <p className="leading-relaxed text-[11px] whitespace-pre-wrap">
                                    {humanizeAIText(diagnoses[idx])}
                                  </p>
                                </div>
                              ) : null}

                              <div className="flex flex-wrap items-center gap-2">
                                {!diagnoses[idx] && (
                                  <button
                                    onClick={() => handleDiagnoseMisconception(idx, q)}
                                    disabled={diagnosingIdx === idx}
                                    className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white font-bold text-[11px] flex items-center gap-1.5 shadow-xs transition cursor-pointer"
                                  >
                                    {diagnosingIdx === idx ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                      <Lightbulb className="w-3.5 h-3.5" />
                                    )}
                                    <span>
                                      {diagnosingIdx === idx
                                        ? 'Diagnosing...'
                                        : 'AI Diagnose Misconception'}
                                    </span>
                                  </button>
                                )}

                                <button
                                  onClick={() => handleConvertMistakeToFlashcard(idx, q)}
                                  disabled={Boolean(convertedToFlashcard[idx])}
                                  className={`px-3 py-1.5 rounded-xl font-bold text-[11px] flex items-center gap-1.5 transition cursor-pointer ${
                                    convertedToFlashcard[idx]
                                      ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                                      : 'bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 text-indigo-700 dark:text-indigo-300 border border-indigo-200/60 dark:border-indigo-800/60'
                                  }`}
                                >
                                  {convertedToFlashcard[idx] ? (
                                    <>
                                      <Check className="w-3.5 h-3.5" />
                                      <span>Added to Flashcard Deck</span>
                                    </>
                                  ) : (
                                    <>
                                      <Plus className="w-3.5 h-3.5" />
                                      <span>Convert to Revision Flashcard</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <button
                    onClick={() => setActiveQuizSession(null)}
                    className="px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow transition cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              ) : (
                /* Question View */
                <div className="space-y-4">
                  {(() => {
                    const q = activeQuizSession.questions[quizQuestionIndex];
                    if (!q) return null;
                    return (
                      <>
                        <div className="flex items-center justify-between text-xs text-slate-400">
                          <span>
                            Question {quizQuestionIndex + 1} of {activeQuizSession.questions.length}
                          </span>
                        </div>
                        <h4 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                          {q.question}
                        </h4>
                        <div className="space-y-2">
                          {q.options.map((opt, optIdx) => {
                            const isPicked = quizAnswers[quizQuestionIndex] === optIdx;
                            return (
                              <button
                                key={optIdx}
                                onClick={() =>
                                  setQuizAnswers((prev) => ({ ...prev, [quizQuestionIndex]: optIdx }))
                                }
                                className={`w-full p-3 rounded-2xl text-left text-xs font-semibold border transition flex items-center gap-3 cursor-pointer ${
                                  isPicked
                                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-950 dark:text-emerald-200'
                                    : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100'
                                }`}
                              >
                                <span className="w-6 h-6 rounded-lg bg-white dark:bg-slate-700 border border-slate-300 dark:border-slate-600 flex items-center justify-center font-bold text-xs">
                                  {String.fromCharCode(65 + optIdx)}
                                </span>
                                <span>{opt}</span>
                              </button>
                            );
                          })}
                        </div>
                      </>
                    );
                  })()}

                  <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
                    <button
                      onClick={() => setQuizQuestionIndex((prev) => Math.max(0, prev - 1))}
                      disabled={quizQuestionIndex === 0}
                      className="px-4 py-2 text-xs font-bold text-slate-500 disabled:opacity-40 hover:bg-slate-100 rounded-xl transition cursor-pointer"
                    >
                      Previous
                    </button>
                    {quizQuestionIndex < activeQuizSession.questions.length - 1 ? (
                      <button
                        onClick={() => setQuizQuestionIndex((prev) => prev + 1)}
                        className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow transition cursor-pointer"
                      >
                        Next Question
                      </button>
                    ) : (
                      <button
                        onClick={handleQuizSubmit}
                        className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow transition cursor-pointer"
                      >
                        Submit Assessment
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : quizzes.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 rounded-3xl p-10 text-center border border-slate-200 dark:border-slate-800 text-slate-500 space-y-3">
              <FileQuestion className="w-10 h-10 text-emerald-500 mx-auto" />
              <h4 className="font-bold text-slate-900 dark:text-white text-sm">No quizzes generated yet</h4>
              <p className="text-xs text-slate-400 max-w-sm mx-auto">
                Enter any topic or chapter above to generate a practice quiz from your curriculum.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {quizzes.map((quiz) => (
                <div
                  key={quiz.id}
                  className="bg-white dark:bg-slate-900 rounded-3xl p-5 border border-slate-200 dark:border-slate-800 shadow-xs space-y-3"
                >
                  <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded-full">
                    {quiz.subject}
                  </span>
                  <h4 className="font-extrabold text-sm text-slate-900 dark:text-white">{quiz.title}</h4>
                  <p className="text-xs text-slate-500">{quiz.questions.length} MCQ Questions</p>
                  <button
                    onClick={() => {
                      setActiveQuizSession(quiz);
                      setQuizQuestionIndex(0);
                      setQuizAnswers({});
                      setQuizSubmitted(false);
                    }}
                    className="w-full py-2.5 bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:bg-black font-bold text-xs rounded-xl transition shadow cursor-pointer"
                  >
                    Start Practice Quiz
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* VIEW 4: MISTAKE BANK & DIAGNOSTIC REVIEW                              */}
      {/* ===================================================================== */}
      {activeTab === 'mistakes' && (
        <div className="space-y-4 animate-in fade-in duration-300">
          <div className="bg-gradient-to-r from-rose-950/80 via-slate-900 to-amber-950/80 rounded-3xl p-5 border border-rose-900/40 text-white space-y-1.5 shadow-md">
            <div className="flex items-center gap-2 text-rose-400 font-bold text-xs uppercase tracking-wider">
              <AlertCircle className="w-4 h-4 text-rose-400" />
              <span>Diagnostic Learning Loop</span>
            </div>
            <h3 className="text-lg font-black text-white">Active Mistake Bank</h3>
            <p className="text-xs text-slate-300 leading-relaxed max-w-lg">
              EduNova isolates concepts you missed during quizzes, explains the underlying misconception with AI, and routes them into your active-recall revision deck.
            </p>
          </div>

          {mistakes.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 rounded-3xl p-10 text-center border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="w-12 h-12 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <h4 className="font-extrabold text-sm text-slate-900 dark:text-white">
                Zero active misconceptions!
              </h4>
              <p className="text-xs text-slate-400 max-w-sm mx-auto">
                When you take practice quizzes, any questions you miss will be captured here with AI diagnosis and 1-click revision flashcard creation.
              </p>
              <button
                onClick={() => setActiveTab('quiz')}
                className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow transition cursor-pointer"
              >
                Take a Practice Quiz
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {mistakes.map((m) => {
                return (
                  <div
                    key={m.id}
                    className={`rounded-3xl p-5 border space-y-3 transition ${
                      m.resolved
                        ? 'bg-slate-50/60 dark:bg-slate-900/40 border-slate-200/60 dark:border-slate-800 opacity-75'
                        : 'bg-white dark:bg-slate-900 border-slate-200/90 dark:border-slate-800 shadow-xs'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/60 px-2.5 py-0.5 rounded-full border border-rose-200/60 dark:border-rose-900/40">
                          {m.subject}
                        </span>
                        {m.chapter && (
                          <span className="text-xs text-slate-400 font-medium">
                            · {m.chapter}
                          </span>
                        )}
                      </div>

                      {m.resolved ? (
                        <span className="flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Mastered</span>
                        </span>
                      ) : (
                        <span className="text-[10px] font-black uppercase tracking-wider text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/60 px-2 py-0.5 rounded-full border border-amber-200/60 dark:border-amber-900/40">
                          Needs Revision
                        </span>
                      )}
                    </div>

                    <h4 className="text-sm font-bold text-slate-900 dark:text-white leading-snug">
                      {m.question}
                    </h4>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200/60 dark:border-rose-900/40 text-rose-900 dark:text-rose-200">
                        <span className="font-bold text-[10px] uppercase block text-rose-600 dark:text-rose-400 mb-0.5">
                          Your Selected Answer:
                        </span>
                        <span>{m.selectedAnswer}</span>
                      </div>

                      <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/60 dark:border-emerald-900/40 text-emerald-900 dark:text-emerald-200">
                        <span className="font-bold text-[10px] uppercase block text-emerald-600 dark:text-emerald-400 mb-0.5">
                          Correct Answer:
                        </span>
                        <span>{m.correctAnswer}</span>
                      </div>
                    </div>

                    <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl text-slate-600 dark:text-slate-300 text-xs leading-relaxed border border-slate-200/60 dark:border-slate-800 whitespace-pre-wrap">
                      <strong className="text-indigo-600 dark:text-indigo-400">Principle: </strong>{' '}
                      {humanizeAIText(m.explanation)}
                    </div>

                    {m.diagnosis && (
                      <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300/80 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs space-y-1">
                        <div className="flex items-center gap-1.5 font-bold text-amber-800 dark:text-amber-300">
                          <Lightbulb className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                          <span>AI Tutor Misconception Diagnosis:</span>
                        </div>
                        <p className="leading-relaxed text-[11px] whitespace-pre-wrap">
                          {humanizeAIText(m.diagnosis)}
                        </p>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <div className="flex flex-wrap items-center gap-2">
                        {!m.diagnosis && (
                          <button
                            type="button"
                            onClick={() => handleDiagnoseStoredMistake(m)}
                            disabled={mistakeDiagnosingId === m.id}
                            className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white font-bold text-xs flex items-center gap-1.5 shadow-xs transition cursor-pointer"
                          >
                            {mistakeDiagnosingId === m.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Lightbulb className="w-3.5 h-3.5" />
                            )}
                            <span>{mistakeDiagnosingId === m.id ? 'Diagnosing...' : 'AI Diagnose'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            await onCreateFlashcard({
                              userId: currentUserId,
                              question: `[Mistake Review] ${m.question}`,
                              answer: `${m.correctAnswer}\n\nPrinciple: ${m.explanation}`,
                              concept: m.topic || m.subject || 'Core Concept',
                              difficulty: 'Medium',
                              subject: m.subject || 'General',
                              chapter: m.chapter || 'Revision',
                              status: 'review',
                            });
                            setMistakeCardAdded((prev) => ({ ...prev, [m.id]: true }));
                          }}
                          disabled={Boolean(mistakeCardAdded[m.id])}
                          className={`px-3 py-1.5 rounded-xl font-bold text-xs flex items-center gap-1.5 transition cursor-pointer ${
                            mistakeCardAdded[m.id]
                              ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                              : 'bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 text-indigo-700 dark:text-indigo-300 border border-indigo-200/60 dark:border-indigo-800/60'
                          }`}
                        >
                          {mistakeCardAdded[m.id] ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              <span>Added to Deck</span>
                            </>
                          ) : (
                            <>
                              <Plus className="w-3.5 h-3.5" />
                              <span>Add to Flashcards</span>
                            </>
                          )}
                        </button>
                      </div>

                      <div className="flex items-center gap-2">
                        {onResolveMistake && (
                          <button
                            type="button"
                            onClick={() => onResolveMistake(m.id)}
                            className={`px-3 py-1.5 rounded-xl font-bold text-xs flex items-center gap-1.5 transition cursor-pointer shadow-xs ${
                              m.resolved
                                ? 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                                : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                            }`}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{m.resolved ? 'Reopen' : 'Mark Mastered'}</span>
                          </button>
                        )}
                        {onDeleteMistake && (
                          <button
                            type="button"
                            onClick={() => onDeleteMistake(m.id)}
                            className="p-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 text-rose-600 dark:text-rose-400 transition cursor-pointer"
                            title="Remove mistake"
                            aria-label="Remove mistake"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

