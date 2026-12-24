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
  const locale: SpeechLocale = callbacks.locale || 'hi-IN';
  const SpeechRecognitionCtor = getSpeechRecognitionConstructor();

  // Engine 1: Instant Browser Web Speech Recognition
  if (SpeechRecognitionCtor) {
    let cancelled = false;
    let finalBuffer = '';
    const recognition = new SpeechRecognitionCtor();
    recognition.lang = locale;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      callbacks.onStatusChange?.('listening');
    };

    recognition.onresult = (event: any) => {
      if (cancelled) return;
      let interim = '';
      let newFinal = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0]?.transcript || '';
        if (event.results[i].isFinal) {
          newFinal += `${transcript} `;
        } else {
          interim += transcript;
        }
      }
      if (newFinal.trim()) {
        finalBuffer = `${finalBuffer} ${newFinal.trim()}`.trim();
        callbacks.onFinal(newFinal.trim());
      }
      callbacks.onInterim?.(interim.trim());
    };

    recognition.onerror = (event: any) => {
      if (cancelled) return;
      const code = event?.error;
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        callbacks.onError('माइक्रोफ़ोन की अनुमति दें (Allow microphone access) ताकि आवाज़ से लिख सकें।');
      } else if (code === 'no-speech') {
        callbacks.onError('कोई आवाज़ नहीं सुनी गई — दोबारा बोलकर कोशिश करें।');
      } else if (code === 'network') {
        callbacks.onError('वॉइस पहचान के लिए इंटरनेट कनेक्शन जाँचें।');
      } else if (code !== 'aborted') {
        callbacks.onError('आवाज़ समझने में दिक्कत आई — कृपया दोबारा कोशिश करें या टाइप करें।');
      }
      callbacks.onStatusChange?.('idle');
    };

    recognition.onend = () => {
      callbacks.onInterim?.('');
      callbacks.onStatusChange?.('idle');
    };

    try {
      recognition.start();
      return {
        engine: 'browser',
        stop: () => {
          try {
            recognition.stop();
          } catch {
            callbacks.onStatusChange?.('idle');
          }
        },
        cancel: () => {
          cancelled = true;
          try {
            recognition.abort();
          } catch {
            // ignore
          }
          callbacks.onInterim?.('');
          callbacks.onStatusChange?.('idle');
        },
      };
    } catch {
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
