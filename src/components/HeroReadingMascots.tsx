import React from 'react';

interface EyeBlinkConfig {
  id: string;
  left: string;
  top: string;
  width: string;
  height: string;
  rotate: string;
  lidTopColor: string;
  lidBottomColor: string;
  animationClass: string;
}

/**
 * Eyelid positions measured directly from the native transparent PNG cutout
 * (1361 × 1156, alpha verified) inside an aspect-locked wrapper so blinks stay
 * aligned at every mobile, tablet, and desktop width.
 */
const EYE_BLINKS: EyeBlinkConfig[] = [
  {
    id: 'l-left',
    left: '30.2%',
    top: '35.7%',
    width: '6.0%',
    height: '5.5%',
    rotate: '-8deg',
    lidTopColor: '#d08262',
    lidBottomColor: '#f6b894',
    animationClass: 'animate-mascot-blink-left',
  },
  {
    id: 'l-right',
    left: '41.1%',
    top: '32.9%',
    width: '5.1%',
    height: '5.6%',
    rotate: '-7deg',
    lidTopColor: '#da8c66',
    lidBottomColor: '#f8be98',
    animationClass: 'animate-mascot-blink-left',
  },
  {
    id: 'r-left',
    left: '56.9%',
    top: '34.2%',
    width: '4.7%',
    height: '4.5%',
    rotate: '6deg',
    lidTopColor: '#c97b5f',
    lidBottomColor: '#e89d7d',
    animationClass: 'animate-mascot-blink-right',
  },
  {
    id: 'r-right',
    left: '66.6%',
    top: '32.5%',
    width: '6.4%',
    height: '5.4%',
    rotate: '6deg',
    lidTopColor: '#d68864',
    lidBottomColor: '#f7b993',
    animationClass: 'animate-mascot-blink-right',
  },
];

interface HeroReadingMascotsProps {
  className?: string;
}

/**
 * Seamless, zero-background animated mascot stage built purely around the
 * user-supplied transparent PNG cutout. Uses matched hero lighting, a soft
 * CSS ambient floor glow (no stacked photos), and GPU-composited multi-motion
 * choreography respecting prefers-reduced-motion.
 */
export const HeroReadingMascots: React.FC<HeroReadingMascotsProps> = ({
  className = '',
}) => {
  const hasPositionClass = /\b(absolute|fixed|sticky|relative)\b/.test(className);
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none select-none ${hasPositionClass ? '' : 'relative'} ${className}`}
    >
      {/* 1. Ambient color-matched studio backlight aura blending into hero */}
      <div
        className="animate-mascot-aura absolute -inset-[12%] rounded-full blur-2xl will-change-[transform,opacity]"
        style={{
          background:
            'radial-gradient(ellipse 68% 62% at 52% 58%, rgba(56, 189, 248, 0.28) 0%, rgba(124, 58, 237, 0.34) 44%, transparent 76%)',
        }}
      />

      {/* 2. Soft seamless radial floor glow directly beneath seated posture (no hard border line) */}
      <div
        className="animate-mascot-ring absolute left-[8%] right-[8%] bottom-[-2%] h-[16%] rounded-full blur-[6px] will-change-[transform,opacity]"
        style={{
          background:
            'radial-gradient(ellipse at center, rgba(96, 165, 250, 0.28) 0%, rgba(124, 58, 237, 0.16) 56%, transparent 80%)',
        }}
      />

      {/* 3. Grounded elliptical contact shadow responding inversely to lift/sit motion */}
      <div
        className="animate-mascot-shadow absolute left-[12%] right-[12%] bottom-[0.5%] h-[10%] rounded-full blur-[8px] will-change-[transform,opacity]"
        style={{
          background:
            'radial-gradient(ellipse at center, rgba(12, 4, 48, 0.72) 0%, rgba(30, 11, 96, 0.38) 52%, transparent 80%)',
        }}
      />

      {/* 4. Playful periodic sit ↔ gentle rise buoyancy wrapper */}
      <div className="relative w-full aspect-[1361/1156] origin-[50%_95%] animate-mascot-sit-rise will-change-transform">
        {/* 5. Slow absorbed reading sway */}
        <div className="relative w-full h-full origin-[50%_92%] animate-mascot-sway will-change-transform">
          {/* 6. Soft reading head-nod bob cue */}
          <div className="relative w-full h-full origin-[50%_88%] animate-mascot-nod will-change-transform">
            {/* 7. Natural breathing expansion anchored flush at seated base */}
            <div className="relative w-full h-full origin-[50%_98%] animate-mascot-breathe will-change-transform">
              {/* Supplied transparent 3D PNG cutout — feathered radial edge blend, zero box outline */}
              <img
                src="/assets/aistudio/file_0000000047a89211b5e0879ef1a98f7a_b63a0a5c.png"
                alt="Two EduNova student mascots reading together"
                draggable={false}
                decoding="async"
                className="block w-full h-full object-contain object-bottom drop-shadow-[0_10px_22px_rgba(14,5,58,0.42)]"
                style={{
                  WebkitMaskImage: 'radial-gradient(ellipse 96% 94% at 50% 52%, #000 78%, transparent 100%)',
                  maskImage: 'radial-gradient(ellipse 96% 94% at 50% 52%, #000 78%, transparent 100%)',
                }}
              />

              {/* 8 & 9. Staggered natural blinking eyelids (hidden while eyes are open) */}
              {EYE_BLINKS.map((eye) => (
                <span
                  key={eye.id}
                  className={`absolute origin-top rounded-t-[48%] rounded-b-[44%] will-change-[transform,opacity] ${eye.animationClass}`}
                  style={
                    {
                      left: eye.left,
                      top: eye.top,
                      width: eye.width,
                      height: eye.height,
                      '--eye-rot': eye.rotate,
                      background: `linear-gradient(180deg, ${eye.lidTopColor} 0%, ${eye.lidBottomColor} 78%, #3c1c12 96%, #24100a 100%)`,
                      boxShadow: 'inset 0 1px 2px rgba(98, 46, 30, 0.25)',
                    } as React.CSSProperties
                  }
                />
              ))}

              {/* 10. Occasional 3D curved page-turn sheet on open Edunova book spine */}
              <div
                className="absolute"
                style={{
                  left: '44.8%',
                  top: '55.4%',
                  width: '18%',
                  height: '8.2%',
                  perspective: '240px',
                  transform: 'rotate(-2deg)',
                }}
              >
                <div
                  className="animate-mascot-page-turn absolute left-0 bottom-0 w-[92%] h-[92%] origin-left rounded-tr-[6px] rounded-tl-[2px] rounded-br-[2px] will-change-[transform,opacity]"
                  style={{
                    background:
                      'linear-gradient(108deg, rgba(226, 232, 240, 0.92) 0%, rgba(255, 255, 255, 0.98) 48%, rgba(241, 245, 249, 0.92) 100%)',
                    boxShadow: '0 2px 6px rgba(30, 27, 75, 0.28)',
                    borderTop: '1px solid rgba(255, 255, 255, 0.95)',
                  }}
                />
              </div>

              {/* 11. Soft reading highlight sweeping across open white pages */}
              <div
                className="animate-mascot-page-glow absolute rounded-full blur-[3px] will-change-[opacity,transform]"
                style={{
                  left: '36%',
                  top: '55.5%',
                  width: '22%',
                  height: '4.5%',
                  background:
                    'radial-gradient(ellipse at center, rgba(255, 255, 255, 0.88) 0%, rgba(186, 230, 253, 0.48) 55%, transparent 100%)',
                }}
              />

              {/* 12. Subtle cyan-blue pulse shimmer over the Edunova book emblem */}
              <div
                className="animate-mascot-book-pulse absolute rounded-full blur-[5px] will-change-[opacity,transform]"
                style={{
                  left: '48%',
                  top: '64%',
                  width: '19%',
                  height: '14%',
                  background:
                    'radial-gradient(ellipse at center, rgba(56, 189, 248, 0.42) 0%, rgba(139, 92, 246, 0.22) 60%, transparent 100%)',
                }}
              />

              {/* 13. Floating study sparkles & tiny ambient particles rising off the pages */}
              <span
                className="animate-mascot-sparkle-1 absolute w-[4.4%] aspect-square rounded-full will-change-[transform,opacity]"
                style={{
                  left: '44%',
                  top: '46%',
                  background:
                    'radial-gradient(circle, #fff9c4 0%, #ffd426 52%, transparent 78%)',
                  filter: 'drop-shadow(0 0 4px rgba(255, 212, 38, 0.88))',
                }}
              />
              <span
                className="animate-mascot-sparkle-2 absolute w-[3.4%] aspect-square rounded-full will-change-[transform,opacity]"
                style={{
                  left: '18%',
                  top: '49%',
                  background:
                    'radial-gradient(circle, #e0f2fe 0%, #38bdf8 55%, transparent 80%)',
                  filter: 'drop-shadow(0 0 4px rgba(56, 189, 248, 0.88))',
                }}
              />
              <span
                className="animate-mascot-sparkle-3 absolute w-[3.0%] aspect-square rounded-full will-change-[transform,opacity]"
                style={{
                  left: '76%',
                  top: '44%',
                  background:
                    'radial-gradient(circle, #f5d0fe 0%, #c084fc 56%, transparent 82%)',
                  filter: 'drop-shadow(0 0 4px rgba(192, 132, 252, 0.85))',
                }}
              />

              {/* 14. Tiny floating starlight glyph drifting gracefully above both friends */}
              <span
                className="animate-mascot-glyph absolute text-[#ffd426] text-[10px] sm:text-xs font-black leading-none will-change-[transform,opacity]"
                style={{
                  left: '49%',
                  top: '8%',
                  textShadow: '0 0 8px rgba(255, 212, 38, 0.85)',
                }}
              >
                ✦
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default HeroReadingMascots;
