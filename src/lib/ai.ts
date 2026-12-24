import { humanizeAIText } from './humanizeText';

export interface TutorRequest {
  prompt: string;
  mode?:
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
    | 'misconception';
  subject?: string;
  chapter?: string;
  imageBase64?: string;
  mimeType?: string;
  language?: 'auto' | 'en' | 'hi' | 'hinglish';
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
    return humanizeAIText(data.text || 'No response returned from AI Tutor.');
  } catch (error: any) {
    if (error?.name === 'AbortError') {
      throw error;
    }
    console.error('Error calling AI Tutor:', error);
    throw error;
  }
}

export async function generateAIFlashcards(params: FlashcardGenerationRequest): Promise<GeneratedFlashcard[]> {
  try {
    const res = await fetch('/api/ai/flashcards', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `Server responded with status ${res.status}`);
    }

    const data = await res.json();
    const cards: GeneratedFlashcard[] = Array.isArray(data.flashcards) ? data.flashcards : [];
    return cards.map((card) => ({
      ...card,
      question: humanizeAIText(card.question),
      answer: humanizeAIText(card.answer),
      concept: humanizeAIText(card.concept),
      stepByStepCalculation: Array.isArray(card.stepByStepCalculation)
        ? card.stepByStepCalculation.map((s) => humanizeAIText(s))
        : undefined,
    }));
  } catch (error: any) {
    console.error('Error generating flashcards:', error);
    throw error;
  }
}

export async function generateAIQuiz(params: QuizGenerationRequest): Promise<GeneratedQuizQuestion[]> {
  try {
    const res = await fetch('/api/ai/quiz', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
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
    console.error('Error generating quiz:', error);
    throw error;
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
// INSTANT, CHUNKED, ZERO-STUTTER SPEECH PLAYER WITH RELIABLE STOP CONTROL
// ============================================================================

let activeSpeechToken = 0;
let activeAudioEl: HTMLAudioElement | null = null;
let activeAbortCtrl: AbortController | null = null;
let activeKeepaliveTimer: ReturnType<typeof setInterval> | null = null;

function cleanTextForSpeech(raw: string): string {
  return humanizeAIText(raw)
    // Remove decorative emojis that make TTS stutter or read long names
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ')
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

function splitIntoSpeechChunks(text: string, maxLen = 170): string[] {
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

function detectSpeechLang(text: string): 'hi-IN' | 'en-IN' {
  // If Devanagari characters are present, use Hindi voice
  if (/[\u0900-\u097F]/.test(text)) return 'hi-IN';
  // If common Hinglish words appear heavily, use hi-IN / en-IN voice smoothly
  const hinglishHints = /\b(hai|hain|ko|ke|ki|ka|mein|aur|nahi|kya|kaise|kyun|matlab|samjhao|hoti|hota|liye|se|par|toh|bhi)\b/gi;
  const matches = text.match(hinglishHints);
  if (matches && matches.length >= 2) return 'hi-IN';
  return 'en-IN';
}

function pickBestVoice(lang: 'hi-IN' | 'en-IN'): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !window.speechSynthesis) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;

  const exact = voices.find((v) => v.lang.toLowerCase() === lang.toLowerCase());
  if (exact) return exact;
  const prefix = lang.split('-')[0].toLowerCase();
  const sameLang = voices.find((v) => v.lang.toLowerCase().startsWith(prefix));
  if (sameLang) return sameLang;
  const enIndia = voices.find((v) => v.lang.toLowerCase().startsWith('en-in'));
  if (enIndia) return enIndia;
  return voices.find((v) => v.lang.toLowerCase().startsWith('en')) || voices[0] || null;
}

export function stopSpeaking(): void {
  activeSpeechToken += 1;
  if (activeAbortCtrl) {
    activeAbortCtrl.abort();
    activeAbortCtrl = null;
  }
  if (activeKeepaliveTimer) {
    clearInterval(activeKeepaliveTimer);
    activeKeepaliveTimer = null;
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
  onError?: () => void;
}

/**
 * Starts instant, gap-free, full-length speech readout using chunked Web Speech Synthesis
 * (starts in <150ms, never cuts off mid-sentence on Chrome/Android, stops instantaneously).
 */
export function speakText(rawText: string, callbacks: SpeechCallbacks = {}): { stop: () => void } {
  stopSpeaking();
  const myToken = activeSpeechToken;

  const cleaned = cleanTextForSpeech(rawText);
  if (!cleaned) {
    callbacks.onEnd?.();
    return { stop: stopSpeaking };
  }

  if (typeof window === 'undefined' || !window.speechSynthesis) {
    callbacks.onError?.();
    return { stop: stopSpeaking };
  }

  const synth = window.speechSynthesis;
  const chunks = splitIntoSpeechChunks(cleaned, 165);
  const lang = detectSpeechLang(cleaned);
  const voice = pickBestVoice(lang);
  let idx = 0;
  let started = false;

  // Keep Chrome/Android speech engine awake on long answers
  activeKeepaliveTimer = setInterval(() => {
    if (myToken !== activeSpeechToken) {
      if (activeKeepaliveTimer) clearInterval(activeKeepaliveTimer);
      return;
    }
    try {
      if (synth.speaking && !synth.paused) {
        synth.pause();
        synth.resume();
      }
    } catch {}
  }, 10000);

  const finish = (errored = false) => {
    if (myToken !== activeSpeechToken) return;
    if (activeKeepaliveTimer) {
      clearInterval(activeKeepaliveTimer);
      activeKeepaliveTimer = null;
    }
    if (errored) callbacks.onError?.();
    else callbacks.onEnd?.();
  };

  const speakNext = () => {
    if (myToken !== activeSpeechToken) return;
    if (idx >= chunks.length) {
      finish(false);
      return;
    }

    const utterance = new SpeechSynthesisUtterance(chunks[idx]);
    utterance.lang = voice?.lang || lang;
    if (voice) utterance.voice = voice;
    utterance.rate = lang === 'hi-IN' ? 0.98 : 1.02;
    utterance.pitch = 1.0;

    utterance.onstart = () => {
      if (myToken !== activeSpeechToken) return;
      if (!started) {
        started = true;
        callbacks.onStart?.();
      }
    };

    utterance.onend = () => {
      if (myToken !== activeSpeechToken) return;
      idx += 1;
      // Tiny gap prevents Chrome from swallowing the start of the next chunk
      setTimeout(speakNext, 40);
    };

    utterance.onerror = (ev) => {
      if (myToken !== activeSpeechToken) return;
      // Ignore intentional cancel/interrupted errors
      if (ev.error === 'canceled' || ev.error === 'interrupted') return;
      // Skip a bad chunk rather than dying silently mid-answer
      idx += 1;
      if (idx < chunks.length) {
        setTimeout(speakNext, 60);
      } else {
        finish(true);
      }
    };

    try {
      synth.speak(utterance);
    } catch {
      finish(true);
    }
  };

  // Start immediately (tiny tick after cancel() prevents silent first word on Chrome)
  setTimeout(speakNext, 25);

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

