import { transcribeAudio } from './ai';

export type SpeechLocale = 'hi-IN' | 'en-IN';

export interface VoiceSessionCallbacks {
  onInterim?: (text: string) => void;
  onFinal: (text: string) => void;
  onError: (message: string) => void;
  onStatusChange?: (status: 'idle' | 'listening' | 'transcribing') => void;
  locale?: SpeechLocale;
}

export interface VoiceSessionController {
  stop: () => void;
  cancel: () => void;
  engine: 'browser' | 'server';
}

function getSpeechRecognitionConstructor(): any | null {
  if (typeof window === 'undefined') return null;
  return (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition || null;
}

function pickSupportedAudioMime(): string {
  if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) {
    return 'audio/webm';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  return candidates.find((c) => MediaRecorder.isTypeSupported(c)) || '';
}

export function hasBrowserSpeechRecognition(): boolean {
  return Boolean(getSpeechRecognitionConstructor());
}

/**
 * Starts a resilient dual-engine voice-to-text session:
 * 1. Primary: Browser Web Speech API (instant, live Hindi/Hinglish/English, works even without Gemini key).
 * 2. Fallback: MediaRecorder -> backend /api/ai/transcribe (Gemini 3.5 Transcribe).
 */
export async function startVoiceToTextSession(
  callbacks: VoiceSessionCallbacks
): Promise<VoiceSessionController> {
  const locale: SpeechLocale = callbacks.locale || 'en-IN';
  const SpeechRecognitionCtor = getSpeechRecognitionConstructor();

  // Engine 1: Instant Browser Web Speech Recognition (resilient continuous mode for Android/iOS/Desktop)
  if (SpeechRecognitionCtor) {
    let cancelled = false;
    let userStopped = false;
    let restartTimer: ReturnType<typeof setTimeout> | null = null;
    let restartCount = 0;
    let lastEmittedFinal = '';
    let activeRecognition: any = null;
    let hadFatalError = false;

    const clearRestart = () => {
      if (restartTimer) {
        clearTimeout(restartTimer);
        restartTimer = null;
      }
    };

    const createAndStart = () => {
      if (cancelled || userStopped || hadFatalError) return;
      const recognition = new SpeechRecognitionCtor();
      activeRecognition = recognition;
      recognition.lang = locale;
      // Single-shot + clean auto-restart is far more reliable on Android Chrome than continuous=true
      // which frequently repeats phrases or stops mid-sentence.
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      let sessionFinalSent = false;

      recognition.onstart = () => {
        if (cancelled || userStopped) return;
        callbacks.onStatusChange?.('listening');
      };

      recognition.onresult = (event: any) => {
        if (cancelled || userStopped) return;
        let interim = '';
        let finalChunk = '';

        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          const transcript = String(result?.[0]?.transcript || '').trim();
          if (!transcript) continue;
          if (result.isFinal) {
            finalChunk = finalChunk ? `${finalChunk} ${transcript}` : transcript;
          } else {
            interim = interim ? `${interim} ${transcript}` : transcript;
          }
        }

        if (finalChunk && finalChunk !== lastEmittedFinal) {
          lastEmittedFinal = finalChunk;
          sessionFinalSent = true;
          restartCount = 0; // Reset restart budget on successful speech
          callbacks.onFinal(finalChunk);
          callbacks.onInterim?.('');
        } else if (interim) {
          callbacks.onInterim?.(interim);
        }
      };

      recognition.onerror = (event: any) => {
        if (cancelled || userStopped) return;
        const code = event?.error;
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          hadFatalError = true;
          callbacks.onError(
            locale === 'hi-IN'
              ? 'माइक्रोफ़ोन की अनुमति दें (Allow microphone access) ताकि आवाज़ से लिख सकें।'
              : 'Please allow microphone access to use voice input.'
          );
          callbacks.onStatusChange?.('idle');
        } else if (code === 'network') {
          hadFatalError = true;
          callbacks.onError(
            locale === 'hi-IN'
              ? 'वॉइस पहचान के लिए इंटरनेट कनेक्शन जाँचें।'
              : 'Check your internet connection for voice recognition.'
          );
          callbacks.onStatusChange?.('idle');
        } else if (code === 'no-speech') {
          // Benign pause — let onend restart silently unless we retried too many times
          if (restartCount >= 3) {
            hadFatalError = true;
            callbacks.onError(
              locale === 'hi-IN'
                ? 'कोई आवाज़ नहीं सुनी गई — दोबारा माइक दबाकर बोलें।'
                : 'No speech detected — tap the mic and try again.'
            );
            callbacks.onStatusChange?.('idle');
          }
        } else if (code !== 'aborted') {
          hadFatalError = true;
          callbacks.onError(
            locale === 'hi-IN'
              ? 'आवाज़ समझने में दिक्कत आई — कृपया दोबारा कोशिश करें।'
              : 'Could not recognize speech — please try again.'
          );
          callbacks.onStatusChange?.('idle');
        }
      };

      recognition.onend = () => {
        callbacks.onInterim?.('');
        if (cancelled || userStopped || hadFatalError) {
          callbacks.onStatusChange?.('idle');
          return;
        }
        // Automatically resume listening smoothly so users don't get cut off mid-sentence
        if (restartCount < 8) {
          restartCount += sessionFinalSent ? 0 : 1;
          clearRestart();
          restartTimer = setTimeout(() => {
            try {
              createAndStart();
            } catch {
              callbacks.onStatusChange?.('idle');
            }
          }, 160);
        } else {
          callbacks.onStatusChange?.('idle');
        }
      };

      recognition.start();
    };

    try {
      createAndStart();
      return {
        engine: 'browser',
        stop: () => {
          userStopped = true;
          clearRestart();
          try {
            activeRecognition?.stop();
          } catch {
            callbacks.onStatusChange?.('idle');
          }
          callbacks.onInterim?.('');
          callbacks.onStatusChange?.('idle');
        },
        cancel: () => {
          cancelled = true;
          userStopped = true;
          clearRestart();
          try {
            activeRecognition?.abort();
          } catch {
            // ignore
          }
          callbacks.onInterim?.('');
          callbacks.onStatusChange?.('idle');
        },
      };
    } catch {
      clearRestart();
      // Fall through to MediaRecorder fallback
    }
  }

  // Engine 2: MediaRecorder -> Server /api/ai/transcribe (Gemini)
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    callbacks.onError('माइक्रोफ़ोन की अनुमति दें (Allow microphone access) ताकि आवाज़ रिकॉर्ड हो सके।');
    callbacks.onStatusChange?.('idle');
    return {
      engine: 'server',
      stop: () => {},
      cancel: () => {},
    };
  }

  const chosenMime = pickSupportedAudioMime();
  const baseMime = (chosenMime || 'audio/webm').split(';')[0].trim();
  const recorder = chosenMime
    ? new MediaRecorder(stream, { mimeType: chosenMime })
    : new MediaRecorder(stream);

  const chunks: Blob[] = [];
  let cancelled = false;

  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  recorder.onstop = () => {
    stream.getTracks().forEach((t) => t.stop());
    if (cancelled || chunks.length === 0) {
      callbacks.onStatusChange?.('idle');
      return;
    }

    const blob = new Blob(chunks, { type: baseMime });
    const reader = new FileReader();
    callbacks.onStatusChange?.('transcribing');
    reader.onloadend = async () => {
      try {
        const dataUrl = String(reader.result || '');
        const text = await transcribeAudio(dataUrl, baseMime);
        if (text && text.trim()) {
          callbacks.onFinal(text.trim());
        } else {
          callbacks.onError('आवाज़ स्पष्ट नहीं थी — कृपया दोबारा बोलें या टाइप करें।');
        }
      } catch (err: any) {
        callbacks.onError(
          err?.message || 'वॉइस-टू-टेक्स्ट अभी उपलब्ध नहीं है। कृपया Chrome ब्राउज़र यूज़ करें या टाइप करें।'
        );
      } finally {
        callbacks.onStatusChange?.('idle');
      }
    };
    reader.onerror = () => {
      callbacks.onError('ऑडियो पढ़ने में समस्या आई।');
      callbacks.onStatusChange?.('idle');
    };
    reader.readAsDataURL(blob);
  };

  recorder.start();
  callbacks.onStatusChange?.('listening');

  return {
    engine: 'server',
    stop: () => {
      if (recorder.state !== 'inactive') {
        recorder.stop();
      }
    },
    cancel: () => {
      cancelled = true;
      if (recorder.state !== 'inactive') {
        recorder.stop();
      } else {
        stream.getTracks().forEach((t) => t.stop());
      }
      callbacks.onStatusChange?.('idle');
    },
  };
}
