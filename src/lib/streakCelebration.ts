import confetti from 'canvas-confetti';

export const STREAK_CELEBRATION_EVENT = 'edunova-streak-celebrated';
const STREAK_SFX_MUTED_KEY = 'edunova_streak_sfx_muted';
const STREAK_CELEBRATED_PREFIX = 'edunova_streak_celebrated_v1_';

export interface StreakCelebrationDetail {
  id: string;
  streakDays: number;
  todayMinutes: number;
  dailyGoalMinutes: number;
  xpEarned?: number;
  milestoneLabel: string;
  source: 'daily_goal' | 'focus_session' | 'replay';
}

let sharedAudioCtx: AudioContext | null = null;

export function getStreakSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(STREAK_SFX_MUTED_KEY) !== '1';
  } catch {
    return true;
  }
}

export function setStreakSoundEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (enabled) {
      window.localStorage.removeItem(STREAK_SFX_MUTED_KEY);
    } else {
      window.localStorage.setItem(STREAK_SFX_MUTED_KEY, '1');
    }
  } catch {
    // Ignore storage errors in restricted contexts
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
      // Ignore autoplay rejections outside user gesture
    });
  }

  return sharedAudioCtx;
}

export function getStreakMilestoneLabel(streakDays: number): string {
  if (streakDays >= 100) return '100-Day Grandmaster!';
  if (streakDays >= 50) return '50-Day Powerhouse!';
  if (streakDays >= 30) return '30-Day Study Legend!';
  if (streakDays >= 14) return '14-Day Champion!';
  if (streakDays >= 7) return '7-Day Unstoppable!';
  if (streakDays >= 3) return '3-Day Momentum!';
  if (streakDays === 1) return 'First Flame Lit!';
  return 'Daily Streak Complete!';
}

/**
 * Plays a warm ascending chime fanfare + shimmer bells via Web Audio API.
 * Scales up with extra resolve notes on milestone streaks (7+ days).
 */
export function playStreakFanfareSound(streakDays: number = 1): void {
  if (!getStreakSoundEnabled()) return;
  const ctx = getOrCreateAudioContext();
  if (!ctx) return;

  try {
    const t0 = ctx.currentTime + 0.02;
    const isMilestone = streakDays >= 7;

    // Warm flame ignition whoosh (subtle filtered noise burst)
    const noiseLen = Math.floor(ctx.sampleRate * 0.16);
    const noiseBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    const ch = noiseBuf.getChannelData(0);
    for (let i = 0; i < noiseLen; i++) {
      ch[i] = (Math.random() * 2 - 1) * (1 - i / noiseLen);
    }
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(900, t0);
    filter.frequency.exponentialRampToValueAtTime(2600, t0 + 0.14);
    filter.Q.value = 1.4;
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.0001, t0);
    noiseGain.gain.linearRampToValueAtTime(0.04, t0 + 0.03);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.16);
    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(ctx.destination);
    noise.start(t0);
    noise.stop(t0 + 0.17);

    // Ascending pentatonic celebration arpeggio (D5 - F#5 - A5 - D6, plus F#6/A6 on milestones)
    const notes: Array<{ freq: number; offset: number; duration: number; peak: number; type: OscillatorType }> = [
      { freq: 587.33, offset: 0.02, duration: 0.28, peak: 0.1, type: 'triangle' },
      { freq: 739.99, offset: 0.1, duration: 0.3, peak: 0.11, type: 'triangle' },
      { freq: 880.0, offset: 0.18, duration: 0.34, peak: 0.12, type: 'triangle' },
      { freq: 1174.66, offset: 0.27, duration: 0.65, peak: 0.14, type: 'triangle' },
    ];

    if (isMilestone) {
      notes.push(
        { freq: 1479.98, offset: 0.36, duration: 0.68, peak: 0.11, type: 'sine' },
        { freq: 1760.0, offset: 0.44, duration: 0.78, peak: 0.09, type: 'sine' }
      );
    }

    for (const note of notes) {
      const start = t0 + note.offset;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = note.type;
      osc.frequency.setValueAtTime(note.freq, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(note.peak, start + 0.016);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + note.duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + note.duration + 0.04);

      if (note.freq >= 1174) {
        const bell = ctx.createOscillator();
        const bellGain = ctx.createGain();
        bell.type = 'sine';
        bell.frequency.setValueAtTime(note.freq * 1.5, start + 0.018);
        bellGain.gain.setValueAtTime(0.0001, start + 0.018);
        bellGain.gain.linearRampToValueAtTime(0.032, start + 0.045);
        bellGain.gain.exponentialRampToValueAtTime(0.0001, start + note.duration);
        bell.connect(bellGain);
        bellGain.connect(ctx.destination);
        bell.start(start + 0.018);
        bell.stop(start + note.duration + 0.04);
      }
    }
  } catch {
    // Best-effort Web Audio feedback
  }
}

/**
 * Playful tactile pop chime when a student taps/clicks to launch extra spark bursts.
 */
export function playSparkPopSound(): void {
  if (!getStreakSoundEnabled()) return;
  const ctx = getOrCreateAudioContext();
  if (!ctx) return;

  try {
    const t = ctx.currentTime + 0.005;
    const baseFreq = 620 + Math.random() * 260;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(baseFreq, t);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.9, t + 0.11);

    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.08, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.15);
  } catch {
    // Ignore audio errors
  }
}

/**
 * Fires layered flame/gold/violet confetti cannons.
 */
export function fireStreakConfettiBurst(
  streakDays: number = 1,
  origin?: { x: number; y: number }
): () => void {
  if (typeof window === 'undefined') return () => {};
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (reducedMotion) return () => {};

  const timeouts: number[] = [];
  const palette = ['#f59e0b', '#f97316', '#facc15', '#8b5cf6', '#ec4899', '#10b981'];
  const isMilestone = streakDays >= 7;

  const fire = (opts: confetti.Options) => {
    try {
      void confetti({
        zIndex: 230,
        disableForReducedMotion: true,
        colors: palette,
        ...opts,
      });
    } catch {
      // Ignore in headless environments without canvas support
    }
  };

  if (origin) {
    fire({
      particleCount: 38,
      spread: 85,
      startVelocity: 32,
      scalar: 0.95,
      shapes: ['star', 'circle'],
      origin,
    });
    return () => {};
  }

  // Center starburst
  fire({
    particleCount: isMilestone ? 85 : 65,
    spread: 78,
    startVelocity: 42,
    shapes: ['star', 'circle'],
    origin: { x: 0.5, y: 0.55 },
  });

  // Left & right golden flame cannons
  timeouts.push(
    window.setTimeout(() => {
      fire({
        particleCount: 44,
        angle: 58,
        spread: 60,
        startVelocity: 44,
        origin: { x: 0.08, y: 0.72 },
      });
      fire({
        particleCount: 44,
        angle: 122,
        spread: 60,
        startVelocity: 44,
        origin: { x: 0.92, y: 0.72 },
      });
    }, 160)
  );

  if (isMilestone) {
    timeouts.push(
      window.setTimeout(() => {
        fire({
          particleCount: 60,
          spread: 110,
          startVelocity: 36,
          scalar: 1.1,
          shapes: ['star'],
          origin: { x: 0.5, y: 0.38 },
        });
      }, 360)
    );
  }

  return () => {
    timeouts.forEach((id) => window.clearTimeout(id));
  };
}

/**
 * Checks whether today's daily study goal completion celebration has already been shown
 * for this user on the given calendar date (prevents repeat spam across refreshes).
 */
export function markAndCheckDailyStreakCelebrated(
  userId: string,
  dateKey: string,
  todayMinutes: number,
  dailyGoalMinutes: number,
  streakDays: number
): boolean {
  if (typeof window === 'undefined') return false;
  if (!userId || !dateKey) return false;
  if (dailyGoalMinutes <= 0 || todayMinutes < dailyGoalMinutes || streakDays < 1) {
    return false;
  }
  const storageKey = `${STREAK_CELEBRATED_PREFIX}${userId}`;
  try {
    const already = window.localStorage.getItem(storageKey);
    if (already === dateKey) return false;
    window.localStorage.setItem(storageKey, dateKey);
    return true;
  } catch {
    return false;
  }
}

export function emitStreakCelebration(input: {
  streakDays: number;
  todayMinutes: number;
  dailyGoalMinutes: number;
  xpEarned?: number;
  source: StreakCelebrationDetail['source'];
}): void {
  if (typeof window === 'undefined') return;
  const detail: StreakCelebrationDetail = {
    id: `streak-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    streakDays: Math.max(1, Math.round(input.streakDays || 1)),
    todayMinutes: Math.max(0, Math.round(input.todayMinutes || 0)),
    dailyGoalMinutes: Math.max(1, Math.round(input.dailyGoalMinutes || 1)),
    xpEarned: input.xpEarned,
    milestoneLabel: getStreakMilestoneLabel(Math.max(1, Math.round(input.streakDays || 1))),
    source: input.source,
  };
  window.dispatchEvent(new CustomEvent<StreakCelebrationDetail>(STREAK_CELEBRATION_EVENT, { detail }));
}
