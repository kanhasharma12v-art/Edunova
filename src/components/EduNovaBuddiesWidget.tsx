import React, { useState } from 'react';
import { Sparkles } from 'lucide-react';

interface EduNovaBuddiesWidgetProps {
  /** Compact perched mode for tight mobile hero corner */
  compact?: boolean;
  /** Optional quick callback when student taps the buddies to start studying */
  onTapStudy?: () => void;
}

/**
 * Real-time animated EduNova duo sitting calmly together on their glowing
 * purple paper airplane, looking down at an open book and steadily flipping
 * pages as they study side-by-side on the Home Screen.
 */
export const EduNovaBuddiesWidget: React.FC<EduNovaBuddiesWidgetProps> = ({
  compact = false,
  onTapStudy,
}) => {
  const [bouncing, setBouncing] = useState(false);
  const [fastFlip, setFastFlip] = useState(false);

  const handleTap = () => {
    setBouncing(true);
    setFastFlip(true);
    window.setTimeout(() => setBouncing(false), 500);
    window.setTimeout(() => setFastFlip(false), 1600);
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
      aria-label="EduNova buddies sitting and reading together"
      className={`group relative select-none cursor-pointer focus:outline-none ${
        compact ? 'w-[138px] h-[118px]' : 'w-[228px] h-[196px] lg:w-[264px] lg:h-[224px]'
      }`}
    >
      {/* Gentle ambient sparkles */}
      <Sparkles
        aria-hidden="true"
        className="pointer-events-none absolute top-5 right-3 w-3.5 h-3.5 text-[#ffd426] animate-sparkle-twinkle"
      />
      <Sparkles
        aria-hidden="true"
        className="pointer-events-none absolute bottom-11 left-2.5 w-3 h-3 text-sky-300 animate-sparkle-twinkle"
        style={{ animationDelay: '0.9s' }}
      />

      {/* Animated sitting buddies container */}
      <div
        className={`relative w-full h-full flex items-end justify-center animate-buddy-bob will-change-transform ${
          bouncing ? 'scale-105 -translate-y-1.5' : 'group-hover:scale-[1.03]'
        } transition-transform duration-300 ease-out`}
      >
        <svg
          viewBox="0 0 260 218"
          className="w-full h-full drop-shadow-[0_14px_24px_rgba(12,6,52,0.48)] overflow-visible"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="enPlaneTop" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#c4b5fd" />
              <stop offset="52%" stopColor="#8b5cf6" />
              <stop offset="100%" stopColor="#38bdf8" />
            </linearGradient>
            <linearGradient id="enPlaneSide" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#4c1d95" />
              <stop offset="100%" stopColor="#6d28d9" />
            </linearGradient>
            <linearGradient id="enSkin" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ffe4cf" />
              <stop offset="100%" stopColor="#f5be9a" />
            </linearGradient>
            <linearGradient id="enJacket" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#38bdf8" />
              <stop offset="55%" stopColor="#4f46e5" />
              <stop offset="100%" stopColor="#7c3aed" />
            </linearGradient>
            <linearGradient id="enHair" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#2e293d" />
              <stop offset="100%" stopColor="#120f1c" />
            </linearGradient>
            <radialGradient id="enPlaneGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.52" />
              <stop offset="100%" stopColor="#7c3aed" stopOpacity="0" />
            </radialGradient>
          </defs>

          {/* Soft glow under paper plane */}
          <ellipse cx="132" cy="186" rx="108" ry="18" fill="url(#enPlaneGlow)" />

          {/* Glowing paper airplane */}
          <g>
            <polygon points="18,170 248,148 138,184" fill="url(#enPlaneTop)" stroke="#e0e7ff" strokeWidth="1" />
            <polygon points="18,170 248,148 138,166" fill="#ede9fe" opacity="0.5" />
            <polygon points="62,175 248,148 138,196" fill="url(#enPlaneSide)" />
          </g>

          {/* ================= BUDDY 1 (LEFT — School Student reading calmly) ================= */}
          <g transform="translate(88, 98)">
            {/* Gently swaying seated legs */}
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

            {/* Head tilted gently downward toward the open book */}
            <g className="animate-buddy-head-l">
              <ellipse cx="-2" cy="-5" rx="28" ry="26" fill="url(#enSkin)" />
              <ellipse cx="-16" cy="4" rx="5" ry="3" fill="#fda4af" opacity="0.42" />
              <ellipse cx="12" cy="4" rx="5" ry="3" fill="#fda4af" opacity="0.42" />
              {/* Cute black hair */}
              <path
                d="M-30 -9 C-30 -35, 26 -37, 26 -9 C22 -19, 14 -22, 6 -15 C0 -23, -10 -21, -16 -13 C-22 -19, -28 -15, -30 -9 Z"
                fill="url(#enHair)"
              />
              {/* Eyes looking down & right toward the book, blinking naturally */}
              <g className="animate-buddy-blink" style={{ transformOrigin: '-2px -2px' }}>
                <ellipse cx="-10" cy="-1.5" rx="4.1" ry="4.6" fill="#1e1b2e" />
                <circle cx="-8.2" cy="-2.8" r="1.5" fill="#fff" />
                <ellipse cx="9" cy="-1.5" rx="4.1" ry="4.6" fill="#1e1b2e" />
                <circle cx="10.8" cy="-2.8" r="1.5" fill="#fff" />
              </g>
              {/* Soft attentive eyebrows */}
              <path d="M-16 -10 Q-10 -12.5 -5 -10" fill="none" stroke="#1f1b2e" strokeWidth="1.7" strokeLinecap="round" />
              <path d="M3 -10 Q9 -12.5 14 -10" fill="none" stroke="#1f1b2e" strokeWidth="1.7" strokeLinecap="round" />
              {/* Gentle focused smile */}
              <path d="M-6 8 Q0 13 6 8" fill="none" stroke="#7c2d12" strokeWidth="1.9" strokeLinecap="round" />
            </g>

            {/* Both arms curled softly in, holding the left edge of the book */}
            <rect x="-26" y="30" width="22" height="10.5" rx="5.2" transform="rotate(22 -26 30)" fill="#f1f5f9" />
            <rect x="8" y="30" width="22" height="10.5" rx="5.2" transform="rotate(22 8 30)" fill="#f1f5f9" />
          </g>

          {/* ================= BUDDY 2 (RIGHT — EduNova Guide reading calmly) ================= */}
          <g transform="translate(166, 94)">
            {/* Gently swaying seated legs */}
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
            <path d="M-2 22 L-2 58" stroke="#e879f9" strokeWidth="2" opacity="0.8" />
            <circle cx="11" cy="34" r="7" fill="#0ea5e9" stroke="#e0f2fe" strokeWidth="1" />
            <polygon points="12,29 8.5,34.5 11,34.5 9.8,39 13.8,33.5 11.2,33.5" fill="#fde047" />

            {/* Head tilted gently down & left toward the open book */}
            <g className="animate-buddy-head-r">
              <ellipse cx="3" cy="-7" rx="28" ry="26" fill="url(#enSkin)" />
              <ellipse cx="-11" cy="2" rx="5" ry="3" fill="#fda4af" opacity="0.4" />
              <ellipse cx="17" cy="2" rx="5" ry="3" fill="#fda4af" opacity="0.4" />
              {/* Stylish swoop dark hair */}
              <path
                d="M-26 -13 C-24 -39, 28 -43, 31 -11 C25 -21, 16 -23, 9 -17 C2 -25, -12 -23, -18 -15 C-22 -19, -25 -15, -26 -13 Z"
                fill="url(#enHair)"
              />
              {/* Eyes looking down & left toward the book, blinking naturally */}
              <g className="animate-buddy-blink" style={{ transformOrigin: '3px -4px', animationDelay: '1.9s' }}>
                <ellipse cx="-7" cy="-3.5" rx="4.1" ry="4.6" fill="#1e1b2e" />
                <circle cx="-8.2" cy="-4.8" r="1.5" fill="#fff" />
                <ellipse cx="12" cy="-3.5" rx="4.1" ry="4.6" fill="#1e1b2e" />
                <circle cx="10.8" cy="-4.8" r="1.5" fill="#fff" />
              </g>
              <path d="M-13 -12 Q-7 -14.5 -1 -12" fill="none" stroke="#1f1b2e" strokeWidth="1.7" strokeLinecap="round" />
              <path d="M6 -12 Q12 -14.5 18 -12" fill="none" stroke="#1f1b2e" strokeWidth="1.7" strokeLinecap="round" />
              <path d="M-2 7 Q4 12 10 7" fill="none" stroke="#7c2d12" strokeWidth="1.9" strokeLinecap="round" />
            </g>

            {/* Arms curled softly in, holding the book together */}
            <rect x="-32" y="30" width="22" height="10.5" rx="5.2" transform="rotate(-22 -12 32)" fill="#4338ca" />
            <rect x="18" y="30" width="18" height="10.5" rx="5.2" transform="rotate(24 18 30)" fill="#4f46e5" />
          </g>

          {/* Little hands resting gently on either side of the open book */}
          <circle cx="105" cy="144" r="5.5" fill="url(#enSkin)" />
          <circle cx="155" cy="144" r="5.5" fill="url(#enSkin)" />
        </svg>

        {/* TRUE 3D REAL-TIME FLIPPING MINI BOOK IN THEIR HANDS */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute left-1/2 -translate-x-1/2 ${
            compact ? 'bottom-[32px] w-[42px] h-[28px]' : 'bottom-[59px] lg:bottom-[67px] w-[66px] h-[44px]'
          } perspective-1000`}
        >
          <div className="relative w-full h-full flex items-center justify-center">
            {/* Book cover base */}
            <div className="absolute inset-0 rounded-[5px] bg-gradient-to-br from-[#6d28d9] to-[#1e1b4b] shadow-md border border-violet-300/60" />

            {/* Static left page */}
            <div className="absolute left-[2px] top-[2px] bottom-[2px] w-[calc(50%-2px)] bg-[#fffdf7] rounded-l-[3px] border-r border-slate-300 p-1 flex flex-col justify-evenly">
              <div className="h-[2px] w-4/5 rounded bg-violet-400/75" />
              <div className="h-[2px] w-3/5 rounded bg-slate-300" />
              <div className="h-[2px] w-4/5 rounded bg-sky-400/75" />
            </div>

            {/* Static right page */}
            <div className="absolute right-[2px] top-[2px] bottom-[2px] w-[calc(50%-2px)] bg-[#fffaf0] rounded-r-[3px] border-l border-slate-200 p-1 flex flex-col justify-evenly">
              <div className="h-[2px] w-3/5 rounded bg-amber-400/80" />
              <div className="h-[2px] w-4/5 rounded bg-slate-300" />
              <div className="h-[2px] w-2/3 rounded bg-violet-400/75" />
            </div>

            {/* Spine shadow */}
            <div className="absolute top-[2px] bottom-[2px] left-1/2 -translate-x-1/2 w-[2px] bg-violet-900/45 z-10" />

            {/* Continuously flipping 3D page 1 */}
            <div
              className="absolute right-[2px] top-[2px] bottom-[2px] w-[calc(50%-2px)] origin-left rounded-r-[3px] bg-white border border-slate-200 shadow-sm z-20 flex flex-col justify-evenly p-1 animate-page-flip will-change-transform"
              style={{ animationDuration: fastFlip ? '0.65s' : '2.8s' }}
            >
              <div className="h-[2px] w-4/5 rounded bg-violet-500/75" />
              <div className="h-[2px] w-3/5 rounded bg-slate-300" />
              <div className="h-[2px] w-4/5 rounded bg-sky-400/75" />
            </div>

            {/* Delayed flipping 3D page 2 for calm continuous reading */}
            <div
              className="absolute right-[2px] top-[2px] bottom-[2px] w-[calc(50%-2px)] origin-left rounded-r-[3px] bg-[#fefce8] border border-amber-200/70 shadow-sm z-10 flex flex-col justify-evenly p-1 animate-page-flip will-change-transform"
              style={{
                animationDuration: fastFlip ? '0.65s' : '2.8s',
                animationDelay: fastFlip ? '0.32s' : '1.4s',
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
