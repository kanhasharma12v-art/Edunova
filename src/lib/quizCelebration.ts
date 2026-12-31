import confetti from 'canvas-confetti';

export const PASSING_SCORE_RATIO = 0.6;
const QUIZ_SFX_MUTED_KEY = 'edunova_quiz_sfx_muted';

let sharedAudioCtx: AudioContext | null = null;

export function isPassingQuizScore(
  score: number,
  total: number,
  threshold: number = PASSING_SCORE_RATIO
): boolean {
  if (!Number.isFinite(score) || !Number.isFinite(total) || total <= 0) {
    return false;
  }
  return score / total >= threshold;
}

export function getQuizSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(QUIZ_SFX_MUTED_KEY) !== '1';
  } catch {
    return true;
  }
}

export function setQuizSoundEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (enabled) {
      window.localStorage.removeItem(QUIZ_SFX_MUTED_KEY);
    } else {
      window.localStorage.setItem(QUIZ_SFX_MUTED_KEY, '1');
    }
  } catch {
    // ignore storage errors in restricted contexts
  }
}

function getOrCreateAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    try {
      sharedAudioCtx = new AudioCtx();
    } catch {
      return null;
    }
  }

  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {
      // Ignore autoplay resume rejections outside user gesture
    });
  }

  return sharedAudioCtx;
}

/**
 * Call synchronously inside a submit/action click handler before any async work
 * so the browser keeps the AudioContext unlocked for the post-await fanfare.
 */
export function primeQuizAudio(): void {
  if (!getQuizSoundEnabled()) return;
  getOrCreateAudioContext();
}

export function playQuizSuccessSound(scoreRatio: number = 0.8): void {
  if (!getQuizSoundEnabled()) return;
  const ctx = getOrCreateAudioContext();
  if (!ctx) return;

  try {
    const startBase = ctx.currentTime + 0.015;
    const isHighScore = scoreRatio >= 0.85;

    // Bright ascending major arpeggio fanfare (C5 - E5 - G5 - C6, plus E6 for 85%+)
    const melody: Array<{ freq: number; offset: number; duration: number; peak: number }> = [
      { freq: 523.25, offset: 0.0, duration: 0.22, peak: 0.11 },
      { freq: 659.25, offset: 0.085, duration: 0.24, peak: 0.11 },
      { freq: 783.99, offset: 0.17, duration: 0.28, peak: 0.12 },
      { freq: 1046.5, offset: 0.26, duration: 0.56, peak: 0.14 },
    ];

    if (isHighScore) {
      melody.push({ freq: 1318.51, offset: 0.36, duration: 0.62, peak: 0.12 });
    }

    for (const note of melody) {
      const t = startBase + note.offset;

      // Warm primary triangle tone
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(note.freq, t);

      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(note.peak, t + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + note.duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + note.duration + 0.03);

      // Gentle octave sine shimmer on final resolve notes
      if (note.freq >= 1046) {
        const shimmer = ctx.createOscillator();
        const shimmerGain = ctx.createGain();
        shimmer.type = 'sine';
        shimmer.frequency.setValueAtTime(note.freq * 1.5, t + 0.02);

        shimmerGain.gain.setValueAtTime(0.0001, t + 0.02);
        shimmerGain.gain.linearRampToValueAtTime(0.035, t + 0.05);
        shimmerGain.gain.exponentialRampToValueAtTime(0.0001, t + note.duration);

        shimmer.connect(shimmerGain);
        shimmerGain.connect(ctx.destination);
        shimmer.start(t + 0.02);
        shimmer.stop(t + note.duration + 0.03);
      }
    }
  } catch {
    // Web Audio feedback is best-effort
  }
}

export function fireQuizPassConfetti(scoreRatio: number = 0.8): () => void {
  if (typeof window === 'undefined') return () => {};

  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (reducedMotion) return () => {};

  const timeouts: number[] = [];
  const palette = ['#10b981', '#3b82f6', '#f59e0b', '#6366f1', '#ec4899'];
  const isHighScore = scoreRatio >= 0.85;

  const fire = (opts: confetti.Options) => {
    try {
      void confetti({
        zIndex: 200,
        disableForReducedMotion: true,
        colors: palette,
        ...opts,
      });
    } catch {
      // Ignore canvas-confetti failures in headless/non-canvas environments
    }
  };

  // Immediate center burst
  fire({
    particleCount: isHighScore ? 80 : 60,
    spread: 74,
    startVelocity: 40,
    origin: { x: 0.5, y: 0.58 },
  });

  // Left & right side cannons
  timeouts.push(
    window.setTimeout(() => {
      fire({
        particleCount: 42,
        angle: 60,
        spread: 58,
        startVelocity: 42,
        origin: { x: 0.12, y: 0.68 },
      });
      fire({
        particleCount: 42,
        angle: 120,
        spread: 58,
        startVelocity: 42,
        origin: { x: 0.88, y: 0.68 },
      });
    }, 150)
  );

  // Extra starburst for standout scores (85%+)
  if (isHighScore) {
    timeouts.push(
      window.setTimeout(() => {
        fire({
          particleCount: 55,
          spread: 100,
          startVelocity: 34,
          scalar: 1.05,
          origin: { x: 0.5, y: 0.42 },
        });
      }, 340)
    );
  }

  return () => {
    timeouts.forEach((id) => window.clearTimeout(id));
  };
}

export function celebrateQuizPass(
  score: number,
  total: number
): { passed: boolean; cleanup: () => void } {
  const passed = isPassingQuizScore(score, total);
  if (!passed) {
    return { passed: false, cleanup: () => {} };
  }

  const ratio = total > 0 ? score / total : 0;
  playQuizSuccessSound(ratio);
  const cleanup = fireQuizPassConfetti(ratio);

  return { passed: true, cleanup };
}
