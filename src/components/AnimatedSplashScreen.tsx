import React, { useEffect, useRef, useState } from 'react';
import { EduNovaLogo } from './EduNovaLogo';
import {
  PROMO_SCENES,
  PROMO_TOTAL_SECONDS,
  SceneAITutor,
  SceneAirplane,
  SceneCollision,
  SceneCommunity,
  SceneFlashcards,
  SceneHome,
  SceneIntro,
  SceneLiveClasses,
  SceneMontage,
  SceneNotes,
  SceneOutro,
  SceneQuizzes,
} from './promo/PromoScenes';
import { playSceneSfx, speakHindiNarration, stopNarration, unlockPromoAudio } from './promo/promoAudio';

interface AnimatedSplashScreenProps {
  /** Called once the linear video finishes or the user taps Skip. */
  onComplete?: () => void;
  /** Keep visible while initial auth state is still resolving. */
  holdOpen?: boolean;
  /** Allow skipping immediately. */
  allowSkip?: boolean;
}

/**
 * Seamless linear 60-second animated EduNova promotional splash video.
 * Plays continuously from start to finish with sound always enabled,
 * Hindi/Hinglish subtitles, smooth scene cross-fades, and only a Skip button.
 */
export const AnimatedSplashScreen: React.FC<AnimatedSplashScreenProps> = ({
  onComplete,
  holdOpen = false,
  allowSkip = true,
}) => {
  const [elapsed, setElapsed] = useState(0);
  const [exiting, setExiting] = useState(false);
  const lastSceneIdxRef = useRef(-1);
  const exitCalledRef = useRef(false);
  const activeSceneRef = useRef(PROMO_SCENES[0]);

  const rawIdx = PROMO_SCENES.findIndex((s) => elapsed >= s.startSec && elapsed < s.endSec);
  const sceneIdx = rawIdx >= 0 ? rawIdx : PROMO_SCENES.length - 1;
  const activeScene = PROMO_SCENES[sceneIdx];
  activeSceneRef.current = activeScene;

  const sceneSpan = Math.max(0.1, activeScene.endSec - activeScene.startSec);
  const sceneProgress = Math.max(0, Math.min(1, (elapsed - activeScene.startSec) / sceneSpan));
  const overallProgress = Math.max(0, Math.min(100, (elapsed / PROMO_TOTAL_SECONDS) * 100));

  const handleExit = () => {
    if (exitCalledRef.current || holdOpen || !onComplete) return;
    exitCalledRef.current = true;
    stopNarration();
    setExiting(true);
    window.setTimeout(() => onComplete(), 380);
  };

  // Continuous, non-stop linear playback (0 -> 60s), auto-entering EduNova on completion
  useEffect(() => {
    if (exiting) return;
    let raf = 0;
    let last = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      setElapsed((prev) => {
        const next = prev + dt;
        if (next >= PROMO_TOTAL_SECONDS) {
          return PROMO_TOTAL_SECONDS;
        }
        return next;
      });
      raf = window.requestAnimationFrame(tick);
    };

    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [exiting]);

  // Smoothly auto-enter app right after the final scene holds briefly
  useEffect(() => {
    if (elapsed >= PROMO_TOTAL_SECONDS && !holdOpen && onComplete) {
      const t = window.setTimeout(() => handleExit(), 900);
      return () => window.clearTimeout(t);
    }
  }, [elapsed, holdOpen, onComplete]);

  // Always-ON sound: attempt immediately and unlock silently on first user gesture if browser suspended audio
  useEffect(() => {
    unlockPromoAudio();
    const unlockOnce = () => {
      unlockPromoAudio();
      playSceneSfx(activeSceneRef.current.sfx);
      speakHindiNarration(activeSceneRef.current.speech);
      window.removeEventListener('pointerdown', unlockOnce);
      window.removeEventListener('keydown', unlockOnce);
    };
    window.addEventListener('pointerdown', unlockOnce, { passive: true, once: true });
    window.addEventListener('keydown', unlockOnce, { passive: true, once: true });
    return () => {
      window.removeEventListener('pointerdown', unlockOnce);
      window.removeEventListener('keydown', unlockOnce);
      stopNarration();
    };
  }, []);

  // Automatically trigger SFX & Hindi voice-over on every scene transition
  useEffect(() => {
    if (sceneIdx === lastSceneIdxRef.current) return;
    lastSceneIdxRef.current = sceneIdx;
    playSceneSfx(activeScene.sfx);
    speakHindiNarration(activeScene.speech);
  }, [sceneIdx, activeScene]);

  const renderScene = () => {
    switch (activeScene.id) {
      case 'airplane':
        return <SceneAirplane p={sceneProgress} />;
      case 'collision':
        return <SceneCollision p={sceneProgress} />;
      case 'intro':
        return <SceneIntro p={sceneProgress} />;
      case 'home':
        return <SceneHome p={sceneProgress} />;
      case 'ai':
        return <SceneAITutor p={sceneProgress} />;
      case 'live':
        return <SceneLiveClasses p={sceneProgress} />;
      case 'quizzes':
        return <SceneQuizzes p={sceneProgress} />;
      case 'notes':
        return <SceneNotes p={sceneProgress} />;
      case 'flashcards':
        return <SceneFlashcards p={sceneProgress} />;
      case 'community':
        return <SceneCommunity p={sceneProgress} />;
      case 'montage':
        return <SceneMontage p={sceneProgress} />;
      case 'outro':
      default:
        return <SceneOutro p={sceneProgress} onEnterApp={!holdOpen && onComplete ? handleExit : undefined} />;
    }
  };

  return (
    <div
      role="dialog"
      aria-label="EduNova promotional video intro"
      className={`fixed inset-0 z-[100] flex items-center justify-center overflow-hidden select-none transition-all duration-400 ${
        exiting ? 'opacity-0 scale-105 pointer-events-none' : 'opacity-100 scale-100'
      }`}
      style={{
        background:
          'radial-gradient(ellipse 75% 65% at 50% 45%, #371cd4 0%, #170a5c 52%, #07041c 100%)',
      }}
    >
      {/* Desktop ambient blurred glow orbs */}
      <div
        aria-hidden="true"
        className="pointer-events-none hidden sm:block absolute -top-28 -left-24 w-96 h-96 rounded-full bg-violet-500/28 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none hidden sm:block absolute -bottom-28 -right-24 w-96 h-96 rounded-full bg-sky-400/24 blur-3xl"
      />

      {/* 9:16 Vertical Promo Video Stage */}
      <div className="relative w-full h-full sm:w-auto sm:h-[92dvh] sm:max-h-[820px] sm:aspect-[9/16] sm:rounded-[34px] overflow-hidden shadow-[0_32px_90px_-14px_rgba(0,0,0,0.82)] sm:ring-2 sm:ring-white/25 bg-[#120842]">
        {/* Seamless Linear Scene Stream */}
        <div key={activeScene.id} className="w-full h-full animate-page-enter">
          {renderScene()}
        </div>

        {/* Clean Top Overlay: Linear progress line + brand badge + ONLY Skip button */}
        <div className="pointer-events-none absolute top-0 left-0 right-0 z-20 p-3 pt-safe bg-gradient-to-b from-black/52 via-black/18 to-transparent flex flex-col gap-2.5">
          {/* Single non-interactive continuous progress bar */}
          <div className="w-full h-1 rounded-full bg-white/28 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#38bdf8] via-[#c4b5fd] to-[#ffd426] transition-[width] duration-100 ease-linear"
              style={{ width: `${overallProgress}%` }}
            />
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-black/42 backdrop-blur-md border border-white/20 text-white">
              <EduNovaLogo className="w-5 h-5" />
              <span className="text-[11px] font-extrabold tracking-tight">EduNova</span>
            </div>

            {allowSkip && !holdOpen && onComplete && (
              <button
                type="button"
                onClick={handleExit}
                className="pointer-events-auto h-8 px-4 rounded-full bg-white/94 hover:bg-white text-[#1a104f] text-[11px] font-extrabold cursor-pointer shadow-md transition active:scale-95"
              >
                Skip →
              </button>
            )}
          </div>
        </div>

        {/* Clean Bottom Subtitle Strip (No play/pause/scrub buttons) */}
        <div className="pointer-events-none absolute bottom-0 left-0 right-0 z-20 p-4 pb-safe bg-gradient-to-t from-black/78 via-black/42 to-transparent flex justify-center">
          <div className="max-w-[96%] rounded-2xl bg-black/55 backdrop-blur-md border border-white/15 px-3.5 py-2 text-center shadow-lg">
            <p className="text-[11.5px] sm:text-xs font-bold text-white leading-snug">
              {activeScene.subtitle}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
