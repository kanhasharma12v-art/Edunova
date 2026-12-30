import React, { useEffect, useRef, useState } from 'react';
import tutorBot3d from '../assets/images/edunova_tutor_bot_3d_1797853635708.jpg';

interface FloatingAITutorOrbProps {
  onClick: () => void;
}

const STORAGE_KEY = 'edunova_ai_orb_pos_v2';
const ORB_WIDTH = 60;
const ORB_HEIGHT = 72;
const MARGIN = 10;

interface Pos {
  x: number;
  y: number;
}

function clampPos(x: number, y: number): Pos {
  if (typeof window === 'undefined') return { x: 280, y: 580 };
  const isDesktop = window.innerWidth >= 1024;
  const minX = isDesktop ? 232 + MARGIN : MARGIN;
  const bottomReserve = isDesktop ? 20 : 72;
  const maxX = Math.max(minX, window.innerWidth - ORB_WIDTH - MARGIN);
  const maxY = Math.max(MARGIN + 56, window.innerHeight - ORB_HEIGHT - bottomReserve);
  return {
    x: Math.min(Math.max(minX, x), maxX),
    y: Math.min(Math.max(MARGIN + 56, y), maxY),
  };
}

function getInitialPos(): Pos {
  if (typeof window === 'undefined') return { x: 280, y: 580 };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (typeof parsed?.x === 'number' && typeof parsed?.y === 'number') {
        return clampPos(parsed.x, parsed.y);
      }
    }
  } catch {
    // ignore storage errors
  }
  return clampPos(window.innerWidth - ORB_WIDTH - 12, window.innerHeight - ORB_HEIGHT - 74);
}

/**
 * Viewport-fixed, freely draggable floating AI Tutor circle.
 * Always stays visible on screen (never trapped inside scroll/transform containers)
 * and cleanly distinguishes dragging from tapping.
 */
export const FloatingAITutorOrb: React.FC<FloatingAITutorOrbProps> = ({ onClick }) => {
  const [pos, setPos] = useState<Pos>(getInitialPos);
  const [isDragging, setIsDragging] = useState(false);

  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);

  // Keep inside viewport on resize / rotation
  useEffect(() => {
    const handleResize = () => {
      setPos((prev) => clampPos(prev.x, prev.y));
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origX: pos.x,
      origY: pos.y,
      moved: false,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = dragStateRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;
    if (Math.hypot(dx, dy) > 6) {
      st.moved = true;
    }
    setPos(clampPos(st.origX + dx, st.origY + dy));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = dragStateRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if already released
    }
    const wasMoved = st.moved;
    dragStateRef.current = null;
    setIsDragging(false);

    if (wasMoved) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(pos));
      } catch {
        // ignore storage errors
      }
    } else {
      onClick();
    }
  };

  const handlePointerCancel = () => {
    dragStateRef.current = null;
    setIsDragging(false);
  };

  return (
    <button
      type="button"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick();
        }
      }}
      aria-label="Open AI Tutor (drag to move anywhere)"
      title="Tap to open AI Tutor • Drag to move"
      style={{
        position: 'fixed',
        left: `${pos.x}px`,
        top: `${pos.y}px`,
        width: `${ORB_WIDTH}px`,
        touchAction: 'none',
        zIndex: 45,
      }}
      className={`app-chrome-nav flex flex-col items-center select-none group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 rounded-full ${
        isDragging ? 'cursor-grabbing scale-105' : 'cursor-grab transition-transform duration-150 hover:scale-105'
      }`}
    >
      <div className="ai-orb-glow w-14 h-14 rounded-full p-[2.5px] bg-gradient-to-tr from-[#3b82f6] via-[#6d1cf5] to-[#a855f7] shadow-[0_12px_28px_-8px_rgba(91,24,232,0.58)] pointer-events-none">
        <div className="w-full h-full rounded-full overflow-hidden bg-white ring-2 ring-white/95">
          <img
            src={tutorBot3d}
            alt="AI Tutor"
            draggable={false}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover pointer-events-none"
          />
        </div>
      </div>
      <span className="-mt-1.5 px-2 py-0.5 rounded-full bg-[#1a104f] text-white text-[9.5px] font-extrabold tracking-wide shadow-md ring-1 ring-white/25 whitespace-nowrap pointer-events-none">
        AI Tutor
      </span>
    </button>
  );
};
