import { humanizeAIText, humanizeAIRichText } from './humanizeText';

export type TutorMode =
  | 'general'
  | 'fast'
  | 'detailed'
  | 'summary'
  | 'summarize'
  | 'steps'
  | 'stepwise'
  | 'calculation'
  | 'human_calc'
  | 'explain'
  | 'simple'
  | 'example'
  | 'mistakes'
  | 'diagnosis'
  | 'misconception'
  | 'table'
  | 'compare'
  | 'trick'
  | 'mnemonic';

export interface TutorRequest {
  prompt: string;
  mode?: TutorMode;
  subject?: string;
  chapter?: string;
  imageBase64?: string;
  mimeType?: string;
  language?: 'auto' | 'en' | 'hi' | 'hinglish';
  history?: Array<{ role: 'user' | 'assistant'; text: string }>;
}

export interface FlashcardGenerationRequest {
  topic: string;
  subject: string;
  chapter?: string;
  count?: number;
  notesText?: string;
  type?: 'concept' | 'calculation';
  isCalculation?: boolean;
}

export interface GeneratedFlashcard {
  question: string;
  answer: string;
  concept: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  stepByStepCalculation?: string[];
}

export interface QuizGenerationRequest {
  topic: string;
  subject: string;
  chapter?: string;
  count?: number;
  notesText?: string;
  type?: 'concept' | 'calculation';
  isCalculation?: boolean;
}

export interface GeneratedQuizQuestion {
  question: string;
  options: string[];
  correctOption: number;
  explanation: string;
}

export async function askAITutor(params: TutorRequest, signal?: AbortSignal): Promise<string> {
  try {
    const res = await fetch('/api/ai/tutor', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
      signal,
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `Server responded with status ${res.status}`);
    }

    const data = await res.json();
    return humanizeAIRichText(data.text || 'No response returned from AI Tutor.');
  } catch (error: any) {
    if (error?.name === 'AbortError') {
      throw error;
    }
    console.error('Error calling AI Tutor:', error);
    throw error;
  }
}

export async function generateAIFlashcards(params: FlashcardGenerationRequest): Promise<GeneratedFlashcard[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45_000);
  try {
    const res = await fetch('/api/ai/flashcards', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
      signal: controller.signal,
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `Server responded with status ${res.status}`);
    }

    const data = await res.json();
    const cards: GeneratedFlashcard[] = Array.isArray(data.flashcards) ? data.flashcards : [];
    return cards.map(({ stepByStepCalculation, ...card }) => {
      const steps = Array.isArray(stepByStepCalculation)
        ? stepByStepCalculation
            .filter((s) => typeof s === 'string' && s.trim().length > 0)
            .map((s) => humanizeAIText(s))
        : [];
      return {
        ...card,
        question: humanizeAIText(card.question),
        answer: humanizeAIText(card.answer),
        concept: humanizeAIText(card.concept),
        ...(steps.length > 0 ? { stepByStepCalculation: steps } : {}),
      };
    });
  } catch (error: any) {
    if (error?.name === 'AbortError') {
      throw new Error('Flashcard request timed out. Please try again.');
    }
    console.error('Error generating flashcards:', error);
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

export async function generateAIQuiz(params: QuizGenerationRequest): Promise<GeneratedQuizQuestion[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 65_000);
  try {
    const res = await fetch('/api/ai/quiz', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
      signal: controller.signal,
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `Server responded with status ${res.status}`);
    }

    const data = await res.json();
    const qs: GeneratedQuizQuestion[] = Array.isArray(data.questions) ? data.questions : [];
    return qs.map((q) => ({
      ...q,
      question: humanizeAIText(q.question),
      options: Array.isArray(q.options) ? q.options.map((o) => humanizeAIText(o)) : [],
      explanation: humanizeAIText(q.explanation),
    }));
  } catch (error: any) {
    if (error?.name === 'AbortError') {
      throw new Error('Quiz request timed out. Please try again.');
    }
    console.error('Error generating quiz:', error);
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

export async function transcribeAudio(audioBase64: string, mimeType = 'audio/webm'): Promise<string> {
  try {
    const res = await fetch('/api/ai/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ audioBase64, mimeType }),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `Server responded with status ${res.status}`);
    }

    const data = await res.json();
    return data.transcription || '';
  } catch (error: any) {
    console.error('Error transcribing audio:', error);
    throw error;
  }
}

// ============================================================================
// RELIABLE, CHUNKED, ZERO-CUTOFF SPEECH PLAYER (Android/Chrome/Safari safe)
// ============================================================================

let activeSpeechToken = 0;
let activeAudioEl: HTMLAudioElement | null = null;
let activeAbortCtrl: AbortController | null = null;
// Keep a strong module-level reference so Chrome never garbage-collects active utterances
let activeUtteranceRef: SpeechSynthesisUtterance | null = null;
let activeSpeakTimer: ReturnType<typeof setTimeout> | null = null;
let voicesCacheReady = false;

function cleanTextForSpeech(raw: string): string {
  return humanizeAIText(raw)
    // Remove decorative emojis that make TTS stutter or read long names
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, ' ')
    // Make common math symbols spoken naturally
    .replace(/×/g, ' times ')
    .replace(/÷/g, ' divided by ')
    .replace(/²/g, ' squared ')
    .replace(/³/g, ' cubed ')
    .replace(/√/g, ' square root of ')
    .replace(/→|⇒/g, ' gives ')
    .replace(/∴/g, ' therefore ')
    .replace(/∵/g, ' because ')
    .replace(/•/g, '. ')
    .replace(/[|]/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitIntoSpeechChunks(text: string, maxLen = 140): string[] {
  if (!text) return [];
  const rawParts = text
    .split(/(?<=[.!?।\n])\s+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let buffer = '';

  for (const part of rawParts) {
    if (part.length > maxLen) {
      if (buffer) {
        chunks.push(buffer);
        buffer = '';
      }
      const words = part.split(/\s+/);
      let piece = '';
      for (const word of words) {
        if ((piece + ' ' + word).trim().length > maxLen) {
          if (piece) chunks.push(piece.trim());
          piece = word;
        } else {
          piece = piece ? `${piece} ${word}` : word;
        }
      }
      if (piece) chunks.push(piece.trim());
      continue;
    }

    if ((buffer + ' ' + part).trim().length > maxLen) {
      if (buffer) chunks.push(buffer);
      buffer = part;
    } else {
      buffer = buffer ? `${buffer} ${part}` : part;
    }
  }
  if (buffer) chunks.push(buffer);
  return chunks;
}

function detectSpeechLang(text: string, langHint?: 'hi-IN' | 'en-IN' | 'auto'): 'hi-IN' | 'en-IN' {
  if (langHint === 'hi-IN' || langHint === 'en-IN') {
    // Still honor Devanagari text directly if present
    if (/[\u0900-\u097F]/.test(text)) return 'hi-IN';
    return langHint;
  }
  // If Devanagari characters are present, use Hindi voice
  if (/[\u0900-\u097F]/.test(text)) return 'hi-IN';
  // Only switch to hi-IN for strong Hinglish density (so English answers stay crisp English!)
  const hinglishHints = /\b(hai|hain|mein|nahi|kya|kaise|kyun|matlab|samjhao|hoti|hota|liye|toh|bhi|apna|aap|yaani)\b/gi;
  const matches = text.match(hinglishHints);
  const wordsCount = Math.max(1, text.split(/\s+/).length);
  if (matches && matches.length >= 4 && matches.length / wordsCount > 0.08) return 'hi-IN';
  return 'en-IN';
}

function waitForVoices(synth: SpeechSynthesis, maxWaitMs = 300): Promise<SpeechSynthesisVoice[]> {
  const existing = synth.getVoices();
  if (existing && existing.length > 0) {
    voicesCacheReady = true;
    return Promise.resolve(existing);
  }
  if (voicesCacheReady) return Promise.resolve([]);

  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      synth.onvoiceschanged = null;
      const list = synth.getVoices() || [];
      if (list.length > 0) voicesCacheReady = true;
      resolve(list);
    };
    const timer = setTimeout(finish, maxWaitMs);
    const prevHandler = synth.onvoiceschanged;
    synth.onvoiceschanged = (ev) => {
      clearTimeout(timer);
      if (typeof prevHandler === 'function') {
        try {
          prevHandler.call(synth, ev);
        } catch {}
      }
      finish();
    };
  });
}

function pickBestVoice(voices: SpeechSynthesisVoice[], lang: 'hi-IN' | 'en-IN'): SpeechSynthesisVoice | null {
  if (!voices.length) return null;
  const target = lang.toLowerCase();
  const prefix = target.split('-')[0];

  // Prefer local/offline voices first on Android/Chrome because remote voices frequently stall/stop
  const localExact = voices.find((v) => v.localService && v.lang.toLowerCase() === target);
  if (localExact) return localExact;
  const anyExact = voices.find((v) => v.lang.toLowerCase() === target);
  if (anyExact) return anyExact;

  const localPrefix = voices.find((v) => v.localService && v.lang.toLowerCase().startsWith(prefix));
  if (localPrefix) return localPrefix;
  const anyPrefix = voices.find((v) => v.lang.toLowerCase().startsWith(prefix));
  if (anyPrefix) return anyPrefix;

  if (lang === 'en-IN') {
    const localEn = voices.find((v) => v.localService && v.lang.toLowerCase().startsWith('en'));
    if (localEn) return localEn;
    const anyEn = voices.find((v) => v.lang.toLowerCase().startsWith('en'));
    if (anyEn) return anyEn;
  }

  return null; // Let the browser pick its reliable default voice rather than forcing an incompatible one
}

export function stopSpeaking(): void {
  activeSpeechToken += 1;
  if (activeSpeakTimer) {
    clearTimeout(activeSpeakTimer);
    activeSpeakTimer = null;
  }
  activeUtteranceRef = null;
  if (activeAbortCtrl) {
    activeAbortCtrl.abort();
    activeAbortCtrl = null;
  }
  if (activeAudioEl) {
    try {
      activeAudioEl.pause();
      activeAudioEl.currentTime = 0;
      activeAudioEl.onended = null;
      activeAudioEl.onerror = null;
      activeAudioEl.src = '';
    } catch {}
    activeAudioEl = null;
  }
  if (typeof window !== 'undefined' && window.speechSynthesis) {
    try {
      window.speechSynthesis.cancel();
    } catch {}
  }
}

export interface SpeechCallbacks {
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (reason?: string) => void;
  langHint?: 'hi-IN' | 'en-IN' | 'auto';
}

/**
 * Starts instant, reliable, full-length speech readout using chunked Web Speech Synthesis.
 * Fixes Chrome GC cutoff, Android pause/resume kill bug, and remote-voice instant-stop failures.
 */
export function speakText(rawText: string, callbacks: SpeechCallbacks = {}): { stop: () => void } {
  const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
  const wasBusy = Boolean(synth && (synth.speaking || synth.pending));
  stopSpeaking();
  const myToken = activeSpeechToken;

  const cleaned = cleanTextForSpeech(rawText);
  if (!cleaned) {
    callbacks.onEnd?.();
    return { stop: stopSpeaking };
  }

  if (!synth || typeof SpeechSynthesisUtterance === 'undefined') {
    callbacks.onError?.('Speech playback is not supported in this browser.');
    return { stop: stopSpeaking };
  }

  const chunks = splitIntoSpeechChunks(cleaned, 140);
  const lang = detectSpeechLang(cleaned, callbacks.langHint);
  let idx = 0;
  let started = false;
  let triedDefaultVoiceFallback = false;

  const finish = (errored = false, reason?: string) => {
    if (myToken !== activeSpeechToken) return;
    if (activeSpeakTimer) {
      clearTimeout(activeSpeakTimer);
      activeSpeakTimer = null;
    }
    activeUtteranceRef = null;
    if (errored) callbacks.onError?.(reason);
    else callbacks.onEnd?.();
  };

  const startPlayback = async () => {
    if (myToken !== activeSpeechToken) return;
    const voices = await waitForVoices(synth, 300);
    if (myToken !== activeSpeechToken) return;
    const preferredVoice = pickBestVoice(voices, lang);

    try {
      if (synth.paused) synth.resume();
    } catch {}

    const speakChunk = (useVoice: SpeechSynthesisVoice | null) => {
      if (myToken !== activeSpeechToken) return;
      if (idx >= chunks.length) {
        finish(false);
        return;
      }

      const chunkText = chunks[idx];
      const utterance = new SpeechSynthesisUtterance(chunkText);
      activeUtteranceRef = utterance;
      utterance.lang = useVoice?.lang || lang;
      if (useVoice) utterance.voice = useVoice;
      utterance.rate = lang === 'hi-IN' ? 0.96 : 1.0;
      utterance.pitch = 1.0;
      utterance.volume = 1.0;

      let chunkStartedAt = 0;
      let chunkSettled = false;

      utterance.onstart = () => {
        if (myToken !== activeSpeechToken || chunkSettled) return;
        chunkStartedAt = Date.now();
        if (!started) {
          started = true;
          callbacks.onStart?.();
        }
      };

      utterance.onend = () => {
        if (myToken !== activeSpeechToken || chunkSettled) return;
        chunkSettled = true;
        // Guard against voices that fire onend instantaneously (<80ms) without speaking
        if (!chunkStartedAt && !triedDefaultVoiceFallback && useVoice !== null && chunkText.length > 8) {
          triedDefaultVoiceFallback = true;
          activeSpeakTimer = setTimeout(() => speakChunk(null), 60);
          return;
        }
        idx += 1;
        activeSpeakTimer = setTimeout(() => speakChunk(useVoice), 60);
      };

      utterance.onerror = (ev) => {
        if (myToken !== activeSpeechToken || chunkSettled) return;
        chunkSettled = true;
        if (ev.error === 'canceled' || ev.error === 'interrupted') return;
        // If custom voice failed, immediately retry the same chunk with browser default voice
        if (!triedDefaultVoiceFallback && useVoice !== null) {
          triedDefaultVoiceFallback = true;
          activeSpeakTimer = setTimeout(() => speakChunk(null), 80);
          return;
        }
        idx += 1;
        if (idx < chunks.length) {
          activeSpeakTimer = setTimeout(() => speakChunk(null), 80);
        } else {
          finish(true, 'Unable to play voice on this device. Check system TTS / media volume.');
        }
      };

      try {
        synth.speak(utterance);
      } catch {
        if (!triedDefaultVoiceFallback && useVoice !== null) {
          triedDefaultVoiceFallback = true;
          activeSpeakTimer = setTimeout(() => speakChunk(null), 80);
        } else {
          finish(true, 'Unable to play voice on this device.');
        }
      }
    };

    speakChunk(preferredVoice);
  };

  // Delay slightly longer only if we just cancelled active speech (prevents Android instant-abort race)
  activeSpeakTimer = setTimeout(() => {
    void startPlayback();
  }, wasBusy ? 140 : 20);

  return {
    stop: () => {
      if (myToken === activeSpeechToken) {
        stopSpeaking();
      }
    },
  };
}

/**
 * Legacy-compatible wrapper that starts instant reliable speech and returns a stoppable handle.
 */
export async function playTTS(text: string, _voice = 'Kore'): Promise<HTMLAudioElement> {
  const dummy = new Audio();
  let endedCalled = false;
  speakText(text, {
    onEnd: () => {
      if (!endedCalled) {
        endedCalled = true;
        dummy.onended?.(new Event('ended'));
      }
    },
    onError: () => {
      if (!endedCalled) {
        endedCalled = true;
        dummy.onended?.(new Event('ended'));
      }
    },
  });
  dummy.pause = () => {
    stopSpeaking();
    if (!endedCalled) {
      endedCalled = true;
      dummy.onended?.(new Event('ended'));
    }
  };
  return dummy;
}

