import React, { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';

interface EduNovaBuddiesWidgetProps {
  /** Compact perched mode for tight mobile hero corner */
  compact?: boolean;
  /** Optional quick callback when student taps the buddies to start studying */
  onTapStudy?: () => void;
}

const BUDDY_LINES = [
  'Page palat raha hoon… 📖',
  'Chalo aaj revise karein!',
  'Ek doubt poochh le? ✨',
  'Tu kar lega, champ!',
  'Formula yaad kar lein? 🚀',
];

/**
 * Real-time animated EduNova duo (the school student & EduNova buddy from the
 * intro video) sitting together on their glowing purple paper airplane on the
 * Home Screen, continuously blinking, breathing, and flipping pages of a little
 * open book in their hands.
 */
export const EduNovaBuddiesWidget: React.FC<EduNovaBuddiesWidgetProps> = ({
  compact = false,
  onTapStudy,
}) => {
  const [lineIdx, setLineIdx] = useState(0);
  const [bouncing, setBouncing] = useState(false);
  const [showBubble, setShowBubble] = useState(true);
  const [fastFlip, setFastFlip] = useState(false);

  // Rotate friendly study whisper periodically
  useEffect(() => {
    const id = window.setInterval(() => {
      setLineIdx((prev) => (prev + 1) % BUDDY_LINES.length);
      setShowBubble(true);
    }, 5200);
    return () => window.clearInterval(id);
  }, []);

  const handleTap = () => {
    setBouncing(true);
    setFastFlip(true);
    setLineIdx((prev) => (prev + 1) % BUDDY_LINES.length);
    setShowBubble(true);
    window.setTimeout(() => setBouncing(false), 550);
    window.setTimeout(() => setFastFlip(false), 1800);
    onTapStudy?.();
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={handleTap}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleTap();
        }
      }}
      aria-label="EduNova study buddies reading together"
      className={`group relative select-none cursor-pointer focus:outline-none ${
        compact ? 'w-[144px] h-[126px]' : 'w-[228px] h-[196px] lg:w-[264px] lg:h-[224px]'
      }`}
    >
      {/* Friendly live speech bubble */}
      {showBubble && (
        <div
          className={`pointer-events-none absolute z-30 left-1/2 -translate-x-1/2 rounded-full bg-white/96 text-[#2510a3] font-extrabold shadow-[0_10px_24px_-6px_rgba(14,7,64,0.45)] border border-violet-200/80 whitespace-nowrap transition-all duration-300 ${
            compact
              ? '-top-3 px-2.5 py-0.5 text-[9.5px]'
              : '-top-2 px-3 py-1 text-[11px]'
          }`}
        >
          <span>{BUDDY_LINES[lineIdx]}</span>
          <span
            aria-hidden="true"
            className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-2 h-2 bg-white rotate-45 border-r border-b border-violet-200/80"
          />
        </div>
      )}

      {/* Ambient sparkle dust */}
      <Sparkles
        aria-hidden="true"
        className="pointer-events-none absolute top-4 right-3 w-4 h-4 text-[#ffd426] animate-sparkle-twinkle"
      />
      <Sparkles
        aria-hidden="true"
        className="pointer-events-none absolute bottom-10 left-2 w-3.5 h-3.5 text-sky-300 animate-sparkle-twinkle"
        style={{ animationDelay: '0.8s' }}
      />

      {/* Animated sitting buddies container */}
      <div
        className={`relative w-full h-full flex items-end justify-center animate-buddy-bob ${
          bouncing ? 'scale-105 -translate-y-2' : 'group-hover:scale-[1.03]'
        } transition-transform duration-300`}
      >
        <svg
          viewBox="0 0 260 220"
          className="w-full h-full drop-shadow-[0_16px_28px_rgba(12,6,52,0.52)] overflow-visible"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="enPlaneTop" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#c4b5fd" />
              <stop offset="50%" stopColor="#8b5cf6" />
              <stop offset="100%" stopColor="#38bdf8" />
            </linearGradient>
            <linearGradient id="enPlaneSide" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#4c1d95" />
              <stop offset="100%" stopColor="#6d28d9" />
            </linearGradient>
            <linearGradient id="enSkin" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ffe1c9" />
              <stop offset="100%" stopColor="#f5c09e" />
            </linearGradient>
            <linearGradient id="enJacket" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#38bdf8" />
              <stop offset="55%" stopColor="#4f46e5" />
              <stop offset="100%" stopColor="#7c3aed" />
            </linearGradient>
            <linearGradient id="enBookCover" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#7c3aed" />
              <stop offset="100%" stopColor="#312e81" />
            </linearGradient>
            <linearGradient id="enHair" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#2e293d" />
              <stop offset="100%" stopColor="#14111f" />
            </linearGradient>
            <radialGradient id="enPlaneGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.6" />
              <stop offset="100%" stopColor="#7c3aed" stopOpacity="0" />
            </radialGradient>
          </defs>

          {/* Soft glow under paper plane */}
          <ellipse cx="132" cy="186" rx="108" ry="20" fill="url(#enPlaneGlow)" />

          {/* Glowing paper airplane */}
          <g>
            {/* Left wing */}
            <polygon points="18,170 248,148 138,184" fill="url(#enPlaneTop)" stroke="#e0e7ff" strokeWidth="1" />
            {/* Fold shadow */}
            <polygon points="18,170 248,148 138,166" fill="#ede9fe" opacity="0.52" />
            {/* Lower fuselage */}
            <polygon points="62,175 248,148 138,196" fill="url(#enPlaneSide)" />
          </g>

          {/* ================= BUDDY 1 (LEFT — School Student) ================= */}
          <g transform="translate(86, 98)">
            {/* Legs sitting gently over plane */}
            <g className="animate-buddy-foot-l">
              <rect x="-24" y="54" width="16" height="24" rx="7" fill="#334155" />
              <rect x="-28" y="74" width="22" height="9" rx="4.5" fill="#f8fafc" stroke="#94a3b8" strokeWidth="1" />
            </g>
            <g className="animate-buddy-foot-r">
              <rect x="-2" y="54" width="16" height="24" rx="7" fill="#3b4c63" />
              <rect x="-4" y="74" width="22" height="9" rx="4.5" fill="#f8fafc" stroke="#94a3b8" strokeWidth="1" />
            </g>

            {/* Backpack peek */}
            <rect x="-33" y="16" width="14" height="32" rx="6" fill="#1e293b" />
            {/* White school shirt torso */}
            <rect x="-24" y="18" width="44" height="40" rx="14" fill="#f8fafc" stroke="#cbd5e1" strokeWidth="1.2" />
            <path d="M-8 18 L-2 29 L4 18" fill="none" stroke="#94a3b8" strokeWidth="1.4" />

            {/* Head with subtle reading nod */}
            <g className="animate-buddy-head-l">
              <ellipse cx="-2" cy="-6" rx="28" ry="26" fill="url(#enSkin)" />
              {/* Rosy cheeks */}
              <ellipse cx="-16" cy="2" rx="5" ry="3" fill="#fda4af" opacity="0.45" />
              <ellipse cx="12" cy="2" rx="5" ry="3" fill="#fda4af" opacity="0.45" />
              {/* Short cute black hair */}
              <path
                d="M-30 -10 C-30 -36, 26 -38, 26 -10 C22 -20, 14 -23, 6 -16 C0 -24, -10 -22, -16 -14 C-22 -20, -28 -16, -30 -10 Z"
                fill="url(#enHair)"
              />
              {/* Eyes with real-time blink */}
              <g className="animate-buddy-blink" style={{ transformOrigin: '-2px -4px' }}>
                <ellipse cx="-11" cy="-4" rx="4.2" ry="5" fill="#1e1b2e" />
                <circle cx="-9.5" cy="-6" r="1.7" fill="#fff" />
                <ellipse cx="8" cy="-4" rx="4.2" ry="5" fill="#1e1b2e" />
                <circle cx="9.5" cy="-6" r="1.7" fill="#fff" />
              </g>
              {/* Happy eyebrows */}
              <path d="M-17 -13 Q-11 -16 -6 -13" fill="none" stroke="#1f1b2e" strokeWidth="1.8" strokeLinecap="round" />
              <path d="M2 -13 Q8 -16 14 -13" fill="none" stroke="#1f1b2e" strokeWidth="1.8" strokeLinecap="round" />
              {/* Cute happy smile */}
              <path d="M-8 6 Q-1 13 6 6" fill="none" stroke="#7c2d12" strokeWidth="2.1" strokeLinecap="round" />
            </g>

            {/* Left waving hand */}
            <g className="animate-buddy-wave" style={{ transformOrigin: '-24px 28px' }}>
              <rect x="-40" y="20" width="18" height="11" rx="5.5" transform="rotate(-24 -24 28)" fill="#f1f5f9" />
              <circle cx="-41" cy="14" r="6" fill="url(#enSkin)" />
            </g>

            {/* Right arm reaching toward open book */}
            <rect x="12" y="28" width="22" height="11" rx="5.5" transform="rotate(24 12 28)" fill="#f1f5f9" />
          </g>

          {/* ================= BUDDY 2 (RIGHT — EduNova Guide) ================= */}
          <g transform="translate(166, 94)">
            {/* Sitting legs */}
            <g className="animate-buddy-foot-r">
              <rect x="-14" y="56" width="16" height="25" rx="7" fill="#1e3a8a" />
              <rect x="-16" y="77" width="22" height="9" rx="4.5" fill="#e0e7ff" stroke="#7c3aed" strokeWidth="1" />
            </g>
            <g className="animate-buddy-foot-l">
              <rect x="8" y="56" width="16" height="25" rx="7" fill="#312e81" />
              <rect x="8" y="77" width="22" height="9" rx="4.5" fill="#e0e7ff" stroke="#7c3aed" strokeWidth="1" />
            </g>

            {/* Futuristic EduNova jacket torso */}
            <rect x="-20" y="18" width="46" height="42" rx="14" fill="url(#enJacket)" stroke="#a5b4fc" strokeWidth="1.2" />
            {/* Neon jacket stripe + lightning badge */}
            <path d="M-2 22 L-2 58" stroke="#e879f9" strokeWidth="2" opacity="0.8" />
            <circle cx="11" cy="34" r="7" fill="#0ea5e9" stroke="#e0f2fe" strokeWidth="1" />
            <polygon points="12,29 8.5,34.5 11,34.5 9.8,39 13.8,33.5 11.2,33.5" fill="#fde047" />

            {/* Head */}
            <g className="animate-buddy-head-r">
              <ellipse cx="3" cy="-8" rx="28" ry="26" fill="url(#enSkin)" />
              <ellipse cx="-11" cy="0" rx="5" ry="3" fill="#fda4af" opacity="0.4" />
              <ellipse cx="17" cy="0" rx="5" ry="3" fill="#fda4af" opacity="0.4" />
              {/* Stylish swoop dark hair */}
              <path
                d="M-26 -14 C-24 -40, 28 -44, 31 -12 C25 -22, 16 -24, 9 -18 C2 -26, -12 -24, -18 -16 C-22 -20, -25 -16, -26 -14 Z"
                fill="url(#enHair)"
              />
              {/* Eyes with blink */}
              <g className="animate-buddy-blink" style={{ transformOrigin: '3px -6px', animationDelay: '1.7s' }}>
                <ellipse cx="-6" cy="-6" rx="4.2" ry="5" fill="#1e1b2e" />
                <circle cx="-4.5" cy="-8" r="1.7" fill="#fff" />
                <ellipse cx="13" cy="-6" rx="4.2" ry="5" fill="#1e1b2e" />
                <circle cx="14.5" cy="-8" r="1.7" fill="#fff" />
              </g>
              <path d="M-12 -15 Q-6 -18 0 -15" fill="none" stroke="#1f1b2e" strokeWidth="1.8" strokeLinecap="round" />
              <path d="M7 -15 Q13 -18 19 -15" fill="none" stroke="#1f1b2e" strokeWidth="1.8" strokeLinecap="round" />
              <path d="M-2 5 Q4 11 10 5" fill="none" stroke="#7c2d12" strokeWidth="2.1" strokeLinecap="round" />
            </g>

            {/* Left arm holding book */}
            <rect x="-32" y="30" width="22" height="11" rx="5.5" transform="rotate(-22 -12 32)" fill="#4338ca" />
            {/* Right arm cheerful thumbs up */}
            <rect x="20" y="26" width="18" height="11" rx="5.5" transform="rotate(-18 20 26)" fill="#4f46e5" />
            <circle cx="40" cy="24" r="6" fill="url(#enSkin)" />
          </g>

          {/* Little glowing animated hands holding the open book */}
          <circle cx="108" cy="144" r="5.5" fill="url(#enSkin)" />
          <circle cx="152" cy="144" r="5.5" fill="url(#enSkin)" />
        </svg>

        {/* TRUE 3D REAL-TIME FLIPPING MINI BOOK IN THEIR HANDS */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute left-1/2 -translate-x-1/2 ${
            compact ? 'bottom-[34px] w-[42px] h-[28px]' : 'bottom-[60px] lg:bottom-[68px] w-[64px] h-[42px]'
          } perspective-1000`}
        >
          <div className="relative w-full h-full flex items-center justify-center">
            {/* Book cover base */}
            <div className="absolute inset-0 rounded-[4px] bg-gradient-to-br from-[#6d28d9] to-[#1e1b4b] shadow-md border border-violet-300/60" />

            {/* Static left page */}
            <div className="absolute left-[2px] top-[2px] bottom-[2px] w-[calc(50%-2px)] bg-[#fffdf7] rounded-l-[3px] border-r border-slate-300 p-1 flex flex-col justify-evenly">
              <div className="h-[2px] w-4/5 rounded bg-violet-400/70" />
              <div className="h-[2px] w-3/5 rounded bg-slate-300" />
              <div className="h-[2px] w-4/5 rounded bg-sky-400/70" />
            </div>

            {/* Static right page */}
            <div className="absolute right-[2px] top-[2px] bottom-[2px] w-[calc(50%-2px)] bg-[#fffaf0] rounded-r-[3px] border-l border-slate-200 p-1 flex flex-col justify-evenly">
              <div className="h-[2px] w-3/5 rounded bg-amber-400/80" />
              <div className="h-[2px] w-4/5 rounded bg-slate-300" />
              <div className="h-[2px] w-2/3 rounded bg-violet-400/70" />
            </div>

            {/* Spine shadow */}
            <div className="absolute top-[2px] bottom-[2px] left-1/2 -translate-x-1/2 w-[2px] bg-violet-900/45 z-10" />

            {/* Continuously flipping 3D page 1 */}
            <div
              className="absolute right-[2px] top-[2px] bottom-[2px] w-[calc(50%-2px)] origin-left rounded-r-[3px] bg-white border border-slate-200 shadow-sm z-20 flex flex-col justify-evenly p-1 animate-page-flip"
              style={{ animationDuration: fastFlip ? '0.65s' : '2.4s' }}
            >
              <div className="h-[2px] w-4/5 rounded bg-violet-500/75" />
              <div className="h-[2px] w-3/5 rounded bg-slate-300" />
              <div className="h-[2px] w-4/5 rounded bg-sky-400/75" />
            </div>

            {/* Delayed flipping 3D page 2 for realistic continuous book reading */}
            <div
              className="absolute right-[2px] top-[2px] bottom-[2px] w-[calc(50%-2px)] origin-left rounded-r-[3px] bg-[#fefce8] border border-amber-200/70 shadow-sm z-10 flex flex-col justify-evenly p-1 animate-page-flip"
              style={{
                animationDuration: fastFlip ? '0.65s' : '2.4s',
                animationDelay: fastFlip ? '0.32s' : '1.2s',
              }}
            >
              <div className="h-[2px] w-3/5 rounded bg-amber-400/80" />
              <div className="h-[2px] w-4/5 rounded bg-violet-300/80" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
