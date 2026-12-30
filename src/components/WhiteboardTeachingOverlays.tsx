import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  X,
  RotateCw,
  Play,
  Pause,
  RotateCcw,
  Plus,
  Minus,
  Sun,
  Square,
  Circle,
  GripHorizontal,
  ArrowUpDown,
  Sigma,
  Sparkles,
  Loader2,
  Send,
  Trash2,
} from 'lucide-react';

export interface RulerState {
  x: number;
  y: number;
  angle: number; // degrees
  length: number; // px
}

export interface ProtractorState {
  x: number;
  y: number;
  angle: number;
  radius: number;
}

export interface SetSquareState {
  x: number;
  y: number;
  angle: number;
  size: number;
}

export interface SpotlightState {
  x: number; // percentage 0..100
  y: number; // percentage 0..100
  radius: number;
  shape: 'circle' | 'band';
}

export interface CurtainState {
  revealPct: number;
  fromTop: boolean;
}

export interface TimerSyncState {
  mode: 'countdown' | 'stopwatch';
  secondsVal: number;
  configuredSeconds: number;
  running: boolean;
  alarmActive?: boolean;
  x?: number;
  y?: number;
  xPct?: number;
  yPct?: number;
}

/** Converts screen pointer delta into local container delta when CSS-rotated 90deg clockwise. */
export function mapRotatedDelta(
  screenDx: number,
  screenDy: number,
  forceRotated?: boolean
): { dx: number; dy: number } {
  if (!forceRotated) return { dx: screenDx, dy: screenDy };
  // For CSS rotate(90deg): local +X points to screen +Y, local +Y points to screen -X
  return { dx: screenDy, dy: -screenDx };
}

/** Converts viewport clientX/clientY to local element coords respecting optional 90deg clockwise rotation. */
export function clientToLocalCoords(
  clientX: number,
  clientY: number,
  rect: DOMRect,
  forceRotated?: boolean
): { x: number; y: number } {
  if (!forceRotated) {
    return { x: clientX - rect.left, y: clientY - rect.top };
  }
  // When rotated 90deg clockwise around center:
  // rect.width is local height, rect.height is local width
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const sx = clientX - cx;
  const sy = clientY - cy;
  const localW = rect.height;
  const localH = rect.width;
  return {
    x: sy + localW / 2,
    y: -sx + localH / 2,
  };
}

/**
 * Snaps a local viewport point onto the top or bottom straight edge of the ruler
 * if it lies within `threshold` pixels of the edge segment.
 */
export function snapLocalPointToRuler(
  pt: { x: number; y: number },
  ruler: RulerState,
  threshold = 24
): { x: number; y: number; snapped: boolean } {
  const rad = (ruler.angle * Math.PI) / 180;
  const ux = Math.cos(rad);
  const uy = Math.sin(rad);
  const nx = -uy;
  const ny = ux;
  const rulerHeight = 54;

  // Check top edge (offset 0) and bottom edge (offset rulerHeight)
  const edges = [0, rulerHeight];
  let bestDist = threshold;
  let bestPt: { x: number; y: number } | null = null;

  for (const offset of edges) {
    const ox = ruler.x + nx * offset;
    const oy = ruler.y + ny * offset;
    const rx = pt.x - ox;
    const ry = pt.y - oy;
    const proj = rx * ux + ry * uy;
    if (proj < -18 || proj > ruler.length + 18) continue;
    const clampedProj = Math.max(0, Math.min(ruler.length, proj));
    const perp = Math.abs(rx * nx + ry * ny);
    if (perp < bestDist) {
      bestDist = perp;
      bestPt = {
        x: ox + ux * clampedProj,
        y: oy + uy * clampedProj,
      };
    }
  }

  return bestPt ? { ...bestPt, snapped: true } : { ...pt, snapped: false };
}

/* ─────────────────────────── Interactive Ruler ─────────────────────────── */
interface InteractiveRulerProps {
  state: RulerState;
  onChange: (next: RulerState) => void;
  onClose: () => void;
  forceRotated?: boolean;
  readOnly?: boolean;
}

export const InteractiveRuler: React.FC<InteractiveRulerProps> = ({
  state,
  onChange,
  onClose,
  forceRotated,
  readOnly = false,
}) => {
  const dragRef = useRef<{
    mode: 'move' | 'rotate' | 'resize';
    startX: number;
    startY: number;
    orig: RulerState;
  } | null>(null);

  const handlePointerDown = (
    e: React.PointerEvent,
    mode: 'move' | 'rotate' | 'resize'
  ) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = {
      mode,
      startX: e.clientX,
      startY: e.clientY,
      orig: { ...state },
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    e.stopPropagation();
    const { mode, startX, startY, orig } = dragRef.current;
    const { dx, dy } = mapRotatedDelta(
      e.clientX - startX,
      e.clientY - startY,
      forceRotated
    );

    if (mode === 'move') {
      onChange({ ...orig, x: orig.x + dx, y: orig.y + dy });
    } else if (mode === 'rotate') {
      const rad = (orig.angle * Math.PI) / 180;
      const tipX = orig.x + Math.cos(rad) * orig.length + dx;
      const tipY = orig.y + Math.sin(rad) * orig.length + dy;
      let nextAngle = (Math.atan2(tipY - orig.y, tipX - orig.x) * 180) / Math.PI;
      // Soft snap to 0, ±15, ±30, ±45, ±60, ±90, ±180
      const snapTargets = [-180, -135, -90, -60, -45, -30, 0, 30, 45, 60, 90, 135, 180];
      for (const target of snapTargets) {
        if (Math.abs(nextAngle - target) < 2.8) {
          nextAngle = target;
          break;
        }
      }
      onChange({ ...orig, angle: Math.round(nextAngle * 10) / 10 });
    } else if (mode === 'resize') {
      const rad = (orig.angle * Math.PI) / 180;
      const deltaLen = dx * Math.cos(rad) + dy * Math.sin(rad);
      onChange({
        ...orig,
        length: Math.max(180, Math.min(900, Math.round(orig.length + deltaLen))),
      });
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    e.stopPropagation();
    dragRef.current = null;
  };

  const cmPx = 38; // 1cm visual tick spacing
  const totalCm = Math.floor(state.length / cmPx);
  const displayAngle = ((Math.round(state.angle) % 360) + 360) % 360;
  const shownAngle = displayAngle > 180 ? displayAngle - 360 : displayAngle;

  return (
    <div
      style={{
        position: 'absolute',
        left: `${state.x}px`,
        top: `${state.y}px`,
        width: `${state.length}px`,
        height: '54px',
        transformOrigin: '0 0',
        transform: `rotate(${state.angle}deg)`,
        touchAction: 'none',
      }}
      className={`z-30 select-none ${readOnly ? 'pointer-events-none opacity-95' : 'pointer-events-auto'}`}
      onPointerMove={readOnly ? undefined : handlePointerMove}
      onPointerUp={readOnly ? undefined : handlePointerUp}
      onPointerCancel={readOnly ? undefined : handlePointerUp}
    >
      <div
        onPointerDown={readOnly ? undefined : (e) => handlePointerDown(e, 'move')}
        className={`w-full h-full rounded-md border border-amber-500/70 bg-amber-50/90 shadow-xl ${readOnly ? '' : 'cursor-grab active:cursor-grabbing'} relative overflow-hidden`}
      >
        {/* Top cm/mm ticks */}
        <svg
          width="100%"
          height="100%"
          className="absolute inset-0 pointer-events-none"
        >
          {Array.from({ length: totalCm * 10 + 1 }).map((_, i) => {
            const x = i * (cmPx / 10);
            if (x > state.length - 4) return null;
            const isCm = i % 10 === 0;
            const isHalf = i % 5 === 0 && !isCm;
            const h = isCm ? 14 : isHalf ? 9 : 5;
            return (
              <g key={i}>
                <line
                  x1={x}
                  y1={0}
                  x2={x}
                  y2={h}
                  stroke="#78350f"
                  strokeWidth={isCm ? 1.4 : 0.8}
                  opacity={isCm ? 0.9 : 0.55}
                />
                {isCm && (
                  <text
                    x={x + 2}
                    y={24}
                    fontSize="9"
                    fontWeight="700"
                    fill="#78350f"
                    fontFamily="ui-monospace, monospace"
                  >
                    {i / 10}
                  </text>
                )}
              </g>
            );
          })}
          {/* Bottom subtle edge ticks */}
          {Array.from({ length: totalCm * 2 + 1 }).map((_, i) => {
            const x = i * (cmPx / 2);
            if (x > state.length - 4) return null;
            const isCm = i % 2 === 0;
            return (
              <line
                key={`b-${i}`}
                x1={x}
                y1={54}
                x2={x}
                y2={isCm ? 46 : 49}
                stroke="#92400e"
                strokeWidth={isCm ? 1.1 : 0.7}
                opacity={0.45}
              />
            );
          })}
        </svg>

        {/* Center angle badge & controls */}
        <div className="absolute inset-x-0 bottom-1 flex items-center justify-center gap-1.5 pointer-events-none">
          <span className="px-1.5 py-0.5 rounded bg-amber-900/85 text-amber-50 text-[9px] font-bold font-mono tracking-tight">
            {shownAngle}° • Snap Edge
          </span>
        </div>

        {/* Close & Resize (Teacher only) */}
        {!readOnly && (
          <>
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onClose();
              }}
              className="absolute right-1 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-rose-600 text-white flex items-center justify-center shadow hover:bg-rose-700 cursor-pointer"
              title="Close Ruler"
            >
              <X className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onPointerDown={(e) => handlePointerDown(e, 'resize')}
              className="absolute right-8 top-1/2 -translate-y-1/2 w-5 h-6 rounded bg-amber-600/80 text-white flex items-center justify-center cursor-ew-resize hover:bg-amber-700"
              title="Resize Ruler Length"
            >
              <GripHorizontal className="w-3 h-3" />
            </button>
          </>
        )}
      </div>

      {/* Rotate Handle floating past the right edge (Teacher only) */}
      {!readOnly && (
        <button
          type="button"
          onPointerDown={(e) => handlePointerDown(e, 'rotate')}
          className="w-7 h-7 rounded-full bg-indigo-600 border-2 border-white text-white shadow-lg flex items-center justify-center cursor-grab active:cursor-grabbing hover:bg-indigo-700"
          style={{
            position: 'absolute',
            right: '-34px',
            top: '50%',
            transform: 'translateY(-50%)',
          }}
          title="Rotate Ruler (snaps to 30°/45°/60°/90°)"
        >
          <RotateCw className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
};

/* ─────────────────────────── Interactive Protractor ─────────────────────────── */
interface InteractiveProtractorProps {
  state: ProtractorState;
  onChange: (next: ProtractorState) => void;
  onClose: () => void;
  forceRotated?: boolean;
  readOnly?: boolean;
}

export const InteractiveProtractor: React.FC<InteractiveProtractorProps> = ({
  state,
  onChange,
  onClose,
  forceRotated,
  readOnly = false,
}) => {
  const dragRef = useRef<{
    mode: 'move' | 'rotate';
    startX: number;
    startY: number;
    orig: ProtractorState;
  } | null>(null);

  const handlePointerDown = (e: React.PointerEvent, mode: 'move' | 'rotate') => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = { mode, startX: e.clientX, startY: e.clientY, orig: { ...state } };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    e.stopPropagation();
    const { mode, startX, startY, orig } = dragRef.current;
    const { dx, dy } = mapRotatedDelta(e.clientX - startX, e.clientY - startY, forceRotated);
    if (mode === 'move') {
      onChange({ ...orig, x: orig.x + dx, y: orig.y + dy });
    } else {
      const cx = orig.x + orig.radius;
      const cy = orig.y + orig.radius;
      const rad = (orig.angle * Math.PI) / 180;
      const hx = cx + Math.cos(rad) * orig.radius + dx;
      const hy = cy + Math.sin(rad) * orig.radius + dy;
      const nextAngle = (Math.atan2(hy - cy, hx - cx) * 180) / Math.PI;
      onChange({ ...orig, angle: Math.round(nextAngle) });
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    e.stopPropagation();
    dragRef.current = null;
  };

  const r = state.radius;
  const w = r * 2;
  const h = r + 18;

  return (
    <div
      style={{
        position: 'absolute',
        left: `${state.x}px`,
        top: `${state.y}px`,
        width: `${w}px`,
        height: `${h}px`,
        transformOrigin: `${r}px ${r}px`,
        transform: `rotate(${state.angle}deg)`,
        touchAction: 'none',
      }}
      className="z-30 select-none pointer-events-auto"
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      <svg
        width={w}
        height={h}
        viewBox={`0 0 ${w} ${h}`}
        className="cursor-grab active:cursor-grabbing drop-shadow-xl"
        onPointerDown={(e) => handlePointerDown(e, 'move')}
      >
        {/* Outer Semi-circle */}
        <path
          d={`M 0,${r} A ${r},${r} 0 0,1 ${w},${r} L ${w},${r + 12} L 0,${r + 12} Z`}
          fill="rgba(224, 242, 254, 0.68)"
          stroke="#0284c7"
          strokeWidth="2"
        />
        {/* Inner cutout arc */}
        <path
          d={`M ${r * 0.45},${r} A ${r * 0.55},${r * 0.55} 0 0,1 ${r * 1.55},${r}`}
          fill="rgba(255,255,255,0.22)"
          stroke="#0284c7"
          strokeWidth="1"
          strokeDasharray="4 3"
        />
        {/* Center crosshair */}
        <line x1={r - 10} y1={r} x2={r + 10} y2={r} stroke="#dc2626" strokeWidth="1.5" />
        <line x1={r} y1={r - 10} x2={r} y2={r + 10} stroke="#dc2626" strokeWidth="1.5" />
        <circle cx={r} cy={r} r={3} fill="#dc2626" />

        {/* Degree Ticks */}
        {Array.from({ length: 181 }).map((_, deg) => {
          if (deg % 2 !== 0 && deg % 5 !== 0) return null;
          const rad = ((180 - deg) * Math.PI) / 180;
          const isTen = deg % 10 === 0;
          const isFive = deg % 5 === 0 && !isTen;
          const innerR = r - (isTen ? 16 : isFive ? 11 : 6);
          const x1 = r + Math.cos(rad) * r;
          const y1 = r - Math.sin(rad) * r;
          const x2 = r + Math.cos(rad) * innerR;
          const y2 = r - Math.sin(rad) * innerR;
          return (
            <g key={deg}>
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={isTen ? '#0c4a6e' : '#0369a1'}
                strokeWidth={isTen ? 1.4 : 0.8}
              />
              {isTen && deg % 20 === 0 && (
                <text
                  x={r + Math.cos(rad) * (r - 27)}
                  y={r - Math.sin(rad) * (r - 27) + 3}
                  textAnchor="middle"
                  fontSize="9"
                  fontWeight="700"
                  fill="#0c4a6e"
                  fontFamily="ui-monospace, monospace"
                >
                  {deg}°
                </text>
              )}
            </g>
          );
        })}
        <text
          x={r}
          y={r - r * 0.28}
          textAnchor="middle"
          fontSize="10"
          fontWeight="700"
          fill="#0369a1"
        >
          {state.angle}°
        </text>
      </svg>

      {/* Close & Rotate (Teacher only) */}
      {!readOnly && (
        <>
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            className="absolute left-1/2 -translate-x-1/2 top-1/2 w-6 h-6 rounded-full bg-rose-600 text-white flex items-center justify-center shadow hover:bg-rose-700 cursor-pointer"
            title="Close Protractor"
          >
            <X className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onPointerDown={(e) => handlePointerDown(e, 'rotate')}
            className="w-7 h-7 rounded-full bg-sky-600 border-2 border-white text-white shadow-lg flex items-center justify-center cursor-grab active:cursor-grabbing hover:bg-sky-700"
            style={{ position: 'absolute', right: '-14px', top: `${r - 14}px` }}
            title="Rotate Protractor"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
        </>
      )}
    </div>
  );
};

/* ─────────────────────────── Interactive Set Square ─────────────────────────── */
interface InteractiveSetSquareProps {
  state: SetSquareState;
  onChange: (next: SetSquareState) => void;
  onClose: () => void;
  forceRotated?: boolean;
  readOnly?: boolean;
}

export const InteractiveSetSquare: React.FC<InteractiveSetSquareProps> = ({
  state,
  onChange,
  onClose,
  forceRotated,
  readOnly = false,
}) => {
  const dragRef = useRef<{
    mode: 'move' | 'rotate';
    startX: number;
    startY: number;
    orig: SetSquareState;
  } | null>(null);

  const handlePointerDown = (e: React.PointerEvent, mode: 'move' | 'rotate') => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = { mode, startX: e.clientX, startY: e.clientY, orig: { ...state } };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    e.stopPropagation();
    const { mode, startX, startY, orig } = dragRef.current;
    const { dx, dy } = mapRotatedDelta(e.clientX - startX, e.clientY - startY, forceRotated);
    if (mode === 'move') {
      onChange({ ...orig, x: orig.x + dx, y: orig.y + dy });
    } else {
      const nextAngle = orig.angle + dx * 0.45 - dy * 0.25;
      onChange({ ...orig, angle: Math.round(nextAngle) });
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    e.stopPropagation();
    dragRef.current = null;
  };

  const s = state.size;
  return (
    <div
      style={{
        position: 'absolute',
        left: `${state.x}px`,
        top: `${state.y}px`,
        width: `${s}px`,
        height: `${s}px`,
        transformOrigin: `0 ${s}px`,
        transform: `rotate(${state.angle}deg)`,
        touchAction: 'none',
      }}
      className="z-30 select-none pointer-events-auto"
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      <svg
        width={s}
        height={s}
        viewBox={`0 0 ${s} ${s}`}
        className="cursor-grab active:cursor-grabbing drop-shadow-xl"
        onPointerDown={(e) => handlePointerDown(e, 'move')}
      >
        <polygon
          points={`0,0 0,${s} ${s},${s}`}
          fill="rgba(220, 252, 231, 0.62)"
          stroke="#059669"
          strokeWidth="2"
        />
        <polygon
          points={`${s * 0.16},${s * 0.42} ${s * 0.16},${s * 0.84} ${s * 0.58},${s * 0.84}`}
          fill="rgba(255,255,255,0.28)"
          stroke="#059669"
          strokeWidth="1.2"
        />
        {/* 90 deg square symbol */}
        <rect
          x={0}
          y={s - 18}
          width={18}
          height={18}
          fill="none"
          stroke="#065f46"
          strokeWidth="1.4"
        />
        <text x={24} y={s - 8} fontSize="10" fontWeight="700" fill="#065f46">90°</text>
        <text x={8} y={38} fontSize="9" fontWeight="700" fill="#065f46">45°</text>
        <text x={s - 38} y={s - 8} fontSize="9" fontWeight="700" fill="#065f46">45°</text>
      </svg>

      {!readOnly && (
        <>
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            className="w-6 h-6 rounded-full bg-rose-600 text-white flex items-center justify-center shadow hover:bg-rose-700 cursor-pointer"
            style={{ position: 'absolute', left: `${s * 0.28}px`, bottom: `${s * 0.22}px` }}
            title="Close Set Square"
          >
            <X className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onPointerDown={(e) => handlePointerDown(e, 'rotate')}
            className="w-7 h-7 rounded-full bg-emerald-600 border-2 border-white text-white shadow-lg flex items-center justify-center cursor-grab active:cursor-grabbing hover:bg-emerald-700"
            style={{ position: 'absolute', right: '-10px', bottom: '-10px' }}
            title="Rotate Set Square"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
        </>
      )}
    </div>
  );
};

/* ─────────────────────────── Spotlight / Focus Mask ─────────────────────────── */
interface SpotlightMaskProps {
  onClose: () => void;
  forceRotated?: boolean;
  readOnly?: boolean;
  state?: SpotlightState;
  onChange?: (next: SpotlightState) => void;
}

export const SpotlightMask: React.FC<SpotlightMaskProps> = ({
  onClose,
  forceRotated,
  readOnly = false,
  state,
  onChange,
}) => {
  const [localPos, setLocalPos] = useState({ x: state?.x ?? 50, y: state?.y ?? 50 }); // percentage
  const [localRadius, setLocalRadius] = useState(state?.radius ?? 115);
  const [localShape, setLocalShape] = useState<'circle' | 'band'>(state?.shape ?? 'circle');
  const pos = readOnly && state ? { x: state.x, y: state.y } : localPos;
  const radius = readOnly && state ? state.radius : localRadius;
  const shape = readOnly && state ? state.shape : localShape;
  const containerRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  const emit = useCallback(
    (next: SpotlightState) => {
      setLocalPos({ x: next.x, y: next.y });
      setLocalRadius(next.radius);
      setLocalShape(next.shape);
      onChange?.(next);
    },
    [onChange]
  );

  const updateFromClient = useCallback(
    (clientX: number, clientY: number) => {
      if (readOnly) return;
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const local = clientToLocalCoords(clientX, clientY, rect, forceRotated);
      const localW = forceRotated ? rect.height : rect.width;
      const localH = forceRotated ? rect.width : rect.height;
      const nx = Math.max(5, Math.min(95, (local.x / Math.max(1, localW)) * 100));
      const ny = Math.max(5, Math.min(95, (local.y / Math.max(1, localH)) * 100));
      emit({ x: Math.round(nx * 10) / 10, y: Math.round(ny * 10) / 10, radius: localRadius, shape: localShape });
    },
    [forceRotated, readOnly, emit, localRadius, localShape]
  );

  return (
    <div
      ref={containerRef}
      className={`absolute inset-0 z-25 touch-none ${readOnly ? 'pointer-events-none' : 'cursor-move'}`}
      style={{
        background:
          shape === 'circle'
            ? `radial-gradient(circle ${radius}px at ${pos.x}% ${pos.y}%, transparent 0%, transparent 94%, rgba(2, 6, 23, 0.78) 100%)`
            : `linear-gradient(to bottom, rgba(2, 6, 23, 0.8) 0%, rgba(2, 6, 23, 0.8) calc(${pos.y}% - ${radius * 0.55}px), transparent calc(${pos.y}% - ${radius * 0.55}px), transparent calc(${pos.y}% + ${radius * 0.55}px), rgba(2, 6, 23, 0.8) calc(${pos.y}% + ${radius * 0.55}px), rgba(2, 6, 23, 0.8) 100%)`,
      }}
      onPointerDown={
        readOnly
          ? undefined
          : (e) => {
              e.stopPropagation();
              draggingRef.current = true;
              (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
              updateFromClient(e.clientX, e.clientY);
            }
      }
      onPointerMove={
        readOnly
          ? undefined
          : (e) => {
              if (!draggingRef.current) return;
              e.stopPropagation();
              updateFromClient(e.clientX, e.clientY);
            }
      }
      onPointerUp={
        readOnly
          ? undefined
          : (e) => {
              draggingRef.current = false;
              e.stopPropagation();
            }
      }
    >
      {!readOnly && (
        <div
          className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-2 bg-slate-900/95 border border-white/15 rounded-full px-3 py-1.5 shadow-2xl text-white"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <Sun className="w-3.5 h-3.5 text-amber-400" />
          <button
            type="button"
            onClick={() => emit({ x: localPos.x, y: localPos.y, radius: localRadius, shape: localShape === 'circle' ? 'band' : 'circle' })}
            className="p-1 rounded-full bg-white/10 hover:bg-white/20 text-[10px] font-bold flex items-center gap-1 cursor-pointer"
            title="Toggle Circle / Reading Band"
          >
            {shape === 'circle' ? <Circle className="w-3 h-3" /> : <Square className="w-3 h-3" />}
            {shape === 'circle' ? 'Circle' : 'Band'}
          </button>
          <button
            type="button"
            onClick={() => emit({ x: localPos.x, y: localPos.y, radius: Math.max(55, localRadius - 20), shape: localShape })}
            className="p-1 rounded-full bg-white/10 hover:bg-white/20 cursor-pointer"
          >
            <Minus className="w-3 h-3" />
          </button>
          <span className="text-[10px] font-mono w-8 text-center">{radius}</span>
          <button
            type="button"
            onClick={() => emit({ x: localPos.x, y: localPos.y, radius: Math.min(260, localRadius + 20), shape: localShape })}
            className="p-1 rounded-full bg-white/10 hover:bg-white/20 cursor-pointer"
          >
            <Plus className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-full bg-rose-600 hover:bg-rose-500 text-white cursor-pointer"
            title="Close Spotlight"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}
    </div>
  );
};

/* ─────────────────────────── Curtain / Screen Shade ─────────────────────────── */
interface ScreenShadeCurtainProps {
  onClose: () => void;
  forceRotated?: boolean;
  readOnly?: boolean;
  state?: CurtainState;
  onChange?: (next: CurtainState) => void;
}

export const ScreenShadeCurtain: React.FC<ScreenShadeCurtainProps> = ({
  onClose,
  forceRotated,
  readOnly = false,
  state,
  onChange,
}) => {
  const [localRevealPct, setLocalRevealPct] = useState(state?.revealPct ?? 45);
  const [localFromTop, setLocalFromTop] = useState(state?.fromTop ?? false);
  const revealPct = readOnly && state ? state.revealPct : localRevealPct;
  const fromTop = readOnly && state ? state.fromTop : localFromTop;
  const containerRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  const handleDrag = (clientX: number, clientY: number) => {
    if (readOnly) return;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const local = clientToLocalCoords(clientX, clientY, rect, forceRotated);
    const localH = forceRotated ? rect.width : rect.height;
    const yPct = Math.max(8, Math.min(92, (local.y / Math.max(1, localH)) * 100));
    const nextPct = Math.round((localFromTop ? yPct : 100 - yPct) * 10) / 10;
    setLocalRevealPct(nextPct);
    onChange?.({ revealPct: nextPct, fromTop: localFromTop });
  };

  return (
    <div ref={containerRef} className="absolute inset-0 z-25 pointer-events-none">
      <div
        className={`absolute inset-x-0 ${fromTop ? 'top-0' : 'bottom-0'} bg-gradient-to-b from-slate-900 to-slate-950/98 border-indigo-400/70 ${fromTop ? 'border-b-4' : 'border-t-4'} ${readOnly ? 'pointer-events-none' : 'pointer-events-auto'} shadow-2xl flex items-center justify-center`}
        style={{ height: `${revealPct}%` }}
      >
        {!readOnly && (
          <div
            onPointerDown={(e) => {
              e.stopPropagation();
              draggingRef.current = true;
              (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (!draggingRef.current) return;
              e.stopPropagation();
              handleDrag(e.clientX, e.clientY);
            }}
            onPointerUp={(e) => {
              draggingRef.current = false;
              e.stopPropagation();
            }}
            className={`absolute ${fromTop ? 'bottom-0 translate-y-1/2' : 'top-0 -translate-y-1/2'} left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-indigo-600 text-white shadow-xl border border-indigo-300/60 cursor-ns-resize touch-none`}
          >
            <GripHorizontal className="w-4 h-4" />
            <span className="text-[10px] font-bold">Drag Reveal</span>
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => {
                const next = !localFromTop;
                setLocalFromTop(next);
                onChange?.({ revealPct: localRevealPct, fromTop: next });
              }}
              className="p-0.5 rounded bg-white/15 hover:bg-white/25 cursor-pointer"
              title="Flip Curtain Side"
            >
              <ArrowUpDown className="w-3 h-3" />
            </button>
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={onClose}
              className="p-0.5 rounded bg-rose-500 hover:bg-rose-600 cursor-pointer"
              title="Close Screen Shade"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}
        <span className="text-[11px] font-bold text-slate-400 tracking-wide uppercase select-none">
          Answer Hidden — {readOnly ? 'Teacher Screen Shade' : 'Slide Curtain to Reveal'}
        </span>
      </div>
    </div>
  );
};

/* ─────────────────────────── Teaching Countdown Timer ─────────────────────────── */
interface TeachingTimerProps {
  onClose: () => void;
  forceRotated?: boolean;
  readOnly?: boolean;
  state?: TimerSyncState;
  onSyncChange?: (next: TimerSyncState) => void;
}

let sharedTimerAudioCtx: AudioContext | null = null;

function getOrUnlockTimerAudioCtx(): AudioContext | null {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedTimerAudioCtx || sharedTimerAudioCtx.state === 'closed') {
      sharedTimerAudioCtx = new AudioCtx();
    }
    if (sharedTimerAudioCtx.state === 'suspended') {
      sharedTimerAudioCtx.resume().catch(() => {});
    }
    return sharedTimerAudioCtx;
  } catch {
    return null;
  }
}

function playTimerTick(muted: boolean, isFinal = false) {
  if (muted) return;
  try {
    const ctx = getOrUnlockTimerAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isFinal ? 980 : 660, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  } catch {
    // Audio unavailable
  }
}

function playToonToonAlarm(muted: boolean) {
  if (muted) return;
  try {
    const ctx = getOrUnlockTimerAudioCtx();
    if (!ctx) return;
    // Playful "toon - toon - toon - toon" chime melody (2 bars × 4 notes)
    const pattern = [
      { freq: 880, offset: 0.0, dur: 0.18 },
      { freq: 659.25, offset: 0.22, dur: 0.18 },
      { freq: 880, offset: 0.44, dur: 0.18 },
      { freq: 1046.5, offset: 0.66, dur: 0.3 },
      { freq: 880, offset: 1.12, dur: 0.18 },
      { freq: 659.25, offset: 1.34, dur: 0.18 },
      { freq: 880, offset: 1.56, dur: 0.18 },
      { freq: 1046.5, offset: 1.78, dur: 0.38 },
    ];
    const now = ctx.currentTime;
    pattern.forEach(({ freq, offset, dur }) => {
      const osc = ctx.createOscillator();
      const overtone = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + offset);
      overtone.type = 'sine';
      overtone.frequency.setValueAtTime(freq * 2, now + offset);

      const overtoneGain = ctx.createGain();
      overtoneGain.gain.setValueAtTime(0.05, now + offset);

      gain.gain.setValueAtTime(0.001, now + offset);
      gain.gain.linearRampToValueAtTime(0.28, now + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + dur);

      osc.connect(gain);
      overtone.connect(overtoneGain);
      overtoneGain.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now + offset);
      overtone.start(now + offset);
      osc.stop(now + offset + dur + 0.03);
      overtone.stop(now + offset + dur + 0.03);
    });
  } catch {
    // Audio unavailable
  }
}

export const TeachingTimer: React.FC<TeachingTimerProps> = ({
  onClose,
  forceRotated,
  readOnly = false,
  state,
  onSyncChange,
}) => {
  const [mode, setMode] = useState<'countdown' | 'stopwatch'>(state?.mode || 'countdown');
  const [configuredSeconds, setConfiguredSeconds] = useState(state?.configuredSeconds ?? 120);
  const [secondsVal, setSecondsVal] = useState(state?.secondsVal ?? 120);
  const [running, setRunning] = useState(Boolean(state?.running));
  const [alarmActive, setAlarmActive] = useState(Boolean(state?.alarmActive));
  const [muted, setMuted] = useState(false);
  const [editing, setEditing] = useState(false);
  const [minInput, setMinInput] = useState('2');
  const [secInput, setSecInput] = useState('0');
  const [pos, setPos] = useState({ x: state?.x ?? 12, y: state?.y ?? 54 });
  const rootRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const alarmIntervalRef = useRef<number | null>(null);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  const clampTimerPos = useCallback(
    (nextX: number, nextY: number) => {
      const el = rootRef.current;
      const parent = el?.parentElement;
      if (!el || !parent) return { x: Math.max(8, nextX), y: Math.max(48, nextY) };
      const pW = forceRotated ? parent.clientHeight : parent.clientWidth;
      const pH = forceRotated ? parent.clientWidth : parent.clientHeight;
      const w = el.offsetWidth || 216;
      const h = el.offsetHeight || 160;
      return {
        x: Math.max(8, Math.min(Math.max(8, pW - w - 8), nextX)),
        y: Math.max(48, Math.min(Math.max(48, pH - h - 56), nextY)),
      };
    },
    [forceRotated]
  );

  // Broadcast live timer state from teacher to students/replays with responsive percentage position
  useEffect(() => {
    if (readOnly || !onSyncChange) return;
    const parent = rootRef.current?.parentElement;
    const pW = Math.max(1, forceRotated ? parent?.clientHeight || window.innerHeight : parent?.clientWidth || window.innerWidth);
    const pH = Math.max(1, forceRotated ? parent?.clientWidth || window.innerWidth : parent?.clientHeight || window.innerHeight);
    onSyncChange({
      mode,
      secondsVal,
      configuredSeconds,
      running,
      alarmActive,
      x: Math.round(pos.x),
      y: Math.round(pos.y),
      xPct: Math.max(2, Math.min(82, Math.round((pos.x / pW) * 100))),
      yPct: Math.max(8, Math.min(78, Math.round((pos.y / pH) * 100))),
    });
  }, [readOnly, onSyncChange, mode, secondsVal, configuredSeconds, running, alarmActive, pos.x, pos.y, forceRotated]);

  const stopAlarm = useCallback(() => {
    setAlarmActive(false);
    if (alarmIntervalRef.current) {
      window.clearInterval(alarmIntervalRef.current);
      alarmIntervalRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      if (alarmIntervalRef.current) window.clearInterval(alarmIntervalRef.current);
    };
  }, []);

  useEffect(() => {
    if (readOnly || !running) return;
    const id = window.setInterval(() => {
      setSecondsVal((prev) => {
        if (mode === 'stopwatch') {
          return prev + 1;
        }
        if (prev <= 1) {
          setRunning(false);
          setAlarmActive(true);
          playToonToonAlarm(mutedRef.current);
          if (alarmIntervalRef.current) window.clearInterval(alarmIntervalRef.current);
          let repeats = 0;
          alarmIntervalRef.current = window.setInterval(() => {
            repeats += 1;
            if (repeats >= 3) {
              if (alarmIntervalRef.current) {
                window.clearInterval(alarmIntervalRef.current);
                alarmIntervalRef.current = null;
              }
              return;
            }
            playToonToonAlarm(mutedRef.current);
          }, 2600);
          return 0;
        }
        const nextVal = prev - 1;
        if (nextVal > 0 && nextVal <= 3) {
          playTimerTick(mutedRef.current, nextVal === 1);
        }
        return nextVal;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [readOnly, running, mode]);

  // Read-only student/replay view mirrors teacher's exact timer safely clamped inside viewport
  if (readOnly && state) {
    const rm = Math.floor(Math.max(0, state.secondsVal || 0) / 60);
    const rs = Math.max(0, state.secondsVal || 0) % 60;
    const rDone = state.mode === 'countdown' && (state.secondsVal || 0) === 0;
    const rPct =
      state.mode === 'countdown' && state.configuredSeconds > 0
        ? Math.max(0, Math.min(100, (state.secondsVal / state.configuredSeconds) * 100))
        : 100;
    return (
      <div
        style={{
          position: 'absolute',
          left: `clamp(8px, ${state.xPct ?? 4}%, calc(100% - 156px))`,
          top: `clamp(50px, ${state.yPct ?? 12}%, calc(100% - 92px))`,
        }}
        className={`pointer-events-none z-30 rounded-2xl border backdrop-blur-xl shadow-2xl px-3 py-2 select-none min-w-[132px] max-w-[152px] ${
          state.alarmActive || rDone
            ? 'bg-rose-950/90 border-rose-400/70'
            : 'bg-slate-950/85 border-white/15'
        } text-white`}
      >
        <div className="flex items-center justify-between gap-2 text-[9px] font-bold uppercase tracking-wider text-sky-300/90">
          <span>{state.mode === 'stopwatch' ? 'Stopwatch' : 'Timer'}</span>
          <span className={state.running ? 'text-emerald-400' : 'text-amber-300'}>
            {rDone ? 'Done' : state.running ? 'Live' : 'Paused'}
          </span>
        </div>
        <div className="text-xl sm:text-2xl font-black font-mono tabular-nums tracking-tight leading-tight mt-0.5">
          {String(rm).padStart(2, '0')}:{String(rs).padStart(2, '0')}
        </div>
        {state.mode === 'countdown' && (
          <div className="mt-1.5 h-1 w-full rounded-full bg-white/15 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                rDone ? 'bg-rose-400' : rPct <= 20 ? 'bg-amber-400' : 'bg-sky-400'
              }`}
              style={{ width: `${rPct}%` }}
            />
          </div>
        )}
      </div>
    );
  }

  const applyCustomDuration = () => {
    const rawM = Math.max(0, parseInt(minInput || '0', 10) || 0);
    const rawS = Math.max(0, parseInt(secInput || '0', 10) || 0);
    const total = Math.max(1, Math.min(99 * 60 + 59, rawM * 60 + rawS));
    setConfiguredSeconds(total);
    setSecondsVal(total);
    setRunning(false);
    stopAlarm();
    setEditing(false);
    setMode('countdown');
  };

  const openEditor = () => {
    if (mode !== 'countdown') setMode('countdown');
    stopAlarm();
    setRunning(false);
    setMinInput(String(Math.floor(secondsVal / 60)));
    setSecInput(String(secondsVal % 60));
    setEditing(true);
  };

  const selectPreset = (preset: number) => {
    getOrUnlockTimerAudioCtx();
    stopAlarm();
    setRunning(false);
    setMode('countdown');
    setConfiguredSeconds(preset);
    setSecondsVal(preset);
    setEditing(false);
  };

  const mins = Math.floor(secondsVal / 60);
  const secs = secondsVal % 60;
  const isDone = mode === 'countdown' && secondsVal === 0;
  const progressPct =
    mode === 'countdown' && configuredSeconds > 0
      ? Math.max(0, Math.min(100, (secondsVal / configuredSeconds) * 100))
      : 100;

  return (
    <div
      ref={rootRef}
      style={{ position: 'absolute', left: `${pos.x}px`, top: `${pos.y}px`, maxHeight: 'calc(100% - 76px)', touchAction: 'none' }}
      className={`z-35 overflow-y-auto rounded-2xl border shadow-2xl p-2.5 select-none w-[min(216px,calc(100vw-16px))] ${
        alarmActive || isDone
          ? 'bg-rose-950 border-rose-400'
          : 'bg-slate-900 border-white/15'
      } text-white`}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {/* Header drag bar */}
      <div
        className="flex items-center justify-between gap-1.5 pb-1.5 border-b border-white/10 cursor-grab active:cursor-grabbing"
        onPointerDown={(e) => {
          e.stopPropagation();
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          dragRef.current = { startX: e.clientX, startY: e.clientY, origX: pos.x, origY: pos.y };
        }}
        onPointerMove={(e) => {
          if (!dragRef.current) return;
          e.stopPropagation();
          const { dx, dy } = mapRotatedDelta(
            e.clientX - dragRef.current.startX,
            e.clientY - dragRef.current.startY,
            forceRotated
          );
          setPos(clampTimerPos(dragRef.current.origX + dx, dragRef.current.origY + dy));
        }}
        onPointerUp={() => {
          dragRef.current = null;
        }}
      >
        <div className="flex items-center gap-1">
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => {
              stopAlarm();
              setRunning(false);
              setMode('countdown');
              setSecondsVal(configuredSeconds || 120);
            }}
            className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase cursor-pointer ${
              mode === 'countdown' ? 'bg-indigo-600 text-white' : 'bg-white/10 text-slate-300 hover:bg-white/20'
            }`}
          >
            Timer
          </button>
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => {
              stopAlarm();
              setRunning(false);
              setEditing(false);
              setMode('stopwatch');
              setSecondsVal(0);
            }}
            className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase cursor-pointer ${
              mode === 'stopwatch' ? 'bg-indigo-600 text-white' : 'bg-white/10 text-slate-300 hover:bg-white/20'
            }`}
          >
            Watch
          </button>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => playToonToonAlarm(false)}
            className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[9px] font-bold cursor-pointer"
            title="Test Toon-Toon Alarm Sound"
          >
            ♪
          </button>
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => setMuted((m) => !m)}
            className={`px-1.5 py-0.5 rounded text-[9px] font-bold cursor-pointer ${
              muted ? 'bg-rose-500/30 text-rose-200' : 'bg-white/10 hover:bg-white/20 text-emerald-200'
            }`}
            title={muted ? 'Unmute Alarm' : 'Mute Alarm'}
          >
            {muted ? 'Off' : 'On'}
          </button>
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => {
              stopAlarm();
              onClose();
            }}
            className="w-5 h-5 rounded-full bg-white/10 hover:bg-rose-500 flex items-center justify-center cursor-pointer"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Main Display or Click-to-Edit Custom Inputs */}
      {editing ? (
        <div className="py-2 space-y-1.5">
          <div className="flex items-center justify-center gap-1.5">
            <label className="flex flex-col items-center">
              <span className="text-[9px] uppercase text-slate-400 font-bold">Min</span>
              <input
                type="number"
                min={0}
                max={99}
                value={minInput}
                onChange={(e) => setMinInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && applyCustomDuration()}
                className="w-14 text-center font-mono text-base font-black rounded-lg bg-slate-800 border border-indigo-400/60 py-1 text-white focus:outline-none focus:ring-2 focus:ring-indigo-400"
              />
            </label>
            <span className="text-xl font-black mt-3">:</span>
            <label className="flex flex-col items-center">
              <span className="text-[9px] uppercase text-slate-400 font-bold">Sec</span>
              <input
                type="number"
                min={0}
                max={5999}
                value={secInput}
                onChange={(e) => setSecInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && applyCustomDuration()}
                autoFocus
                className="w-14 text-center font-mono text-base font-black rounded-lg bg-slate-800 border border-indigo-400/60 py-1 text-white focus:outline-none focus:ring-2 focus:ring-indigo-400"
              />
            </label>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={applyCustomDuration}
              className="flex-1 py-1 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-[10px] font-bold cursor-pointer"
            >
              Set Timer
            </button>
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] font-bold cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={openEditor}
          title="Click to enter custom minutes / seconds"
          className="w-full text-center font-mono text-3xl font-black tracking-wider py-1.5 text-white hover:text-indigo-200 transition cursor-pointer"
        >
          {String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}
          <span className="block text-[9px] font-sans font-semibold tracking-normal text-indigo-300/80 -mt-0.5">
            {alarmActive ? 'Time Up! Toon-Toon!' : 'Tap time to customize'}
          </span>
        </button>
      )}

      {/* Visual Progress Bar */}
      {mode === 'countdown' && (
        <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden mb-2">
          <div
            className={`h-full transition-all duration-300 ${
              isDone || secondsVal <= 10 ? 'bg-rose-400' : 'bg-emerald-400'
            }`}
            style={{ width: `${progressPct}%` }}
          />
        </div>
      )}

      {/* Presets & Quick Adjust */}
      {mode === 'countdown' && (
        <div className="flex flex-wrap items-center justify-center gap-1 mb-2">
          {[
            { label: '15s', val: 15 },
            { label: '30s', val: 30 },
            { label: '1m', val: 60 },
            { label: '2m', val: 120 },
            { label: '5m', val: 300 },
            { label: '10m', val: 600 },
          ].map((p) => (
            <button
              key={p.val}
              type="button"
              onClick={() => selectPreset(p.val)}
              className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-indigo-500 text-[10px] font-bold cursor-pointer"
            >
              {p.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setSecondsVal((s) => Math.max(0, s - 10))}
            className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[10px] font-bold cursor-pointer"
          >
            -10s
          </button>
          <button
            type="button"
            onClick={() => {
              stopAlarm();
              setSecondsVal((s) => s + 30);
            }}
            className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[10px] font-bold cursor-pointer"
          >
            +30s
          </button>
        </div>
      )}

      {/* Actions */}
      <div className="flex items-center justify-center gap-1.5">
        {alarmActive ? (
          <button
            type="button"
            onClick={stopAlarm}
            className="flex-1 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-600 text-[11px] font-black text-white cursor-pointer"
          >
            Stop Alarm
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              getOrUnlockTimerAudioCtx();
              stopAlarm();
              if (mode === 'countdown' && secondsVal === 0) setSecondsVal(configuredSeconds || 60);
              setRunning((r) => !r);
            }}
            className={`flex-1 py-1.5 rounded-lg text-[10px] font-bold flex items-center justify-center gap-1 cursor-pointer ${
              running ? 'bg-amber-500 hover:bg-amber-600 text-slate-950' : 'bg-emerald-500 hover:bg-emerald-600 text-white'
            }`}
          >
            {running ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            {running ? 'Pause' : 'Start'}
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            stopAlarm();
            setRunning(false);
            setSecondsVal(mode === 'stopwatch' ? 0 : configuredSeconds || 120);
          }}
          className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"
          title="Reset Timer"
        >
          <RotateCcw className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
};

/* ─────────────────────────── Formula & Symbol Stamps ─────────────────────────── */
export const FORMULA_STAMPS: { label: string; text: string; category: string }[] = [
  { label: 'Quadratic', text: 'x = (−b ± √(b² − 4ac)) / 2a', category: 'Math' },
  { label: 'Pythagoras', text: 'a² + b² = c²', category: 'Math' },
  { label: 'Circle Area', text: 'A = πr²   |   C = 2πr', category: 'Math' },
  { label: 'Trig Identity', text: 'sin²θ + cos²θ = 1', category: 'Math' },
  { label: 'Slope', text: 'm = (y₂ − y₁) / (x₂ − x₁)', category: 'Math' },
  { label: 'Derivative', text: 'd/dx [xⁿ] = n·xⁿ⁻¹', category: 'Calc' },
  { label: 'Integral', text: '∫ xⁿ dx = xⁿ⁺¹/(n+1) + C', category: 'Calc' },
  { label: 'Force', text: 'F = m · a', category: 'Physics' },
  { label: 'Energy', text: 'E = mc²   |   KE = ½mv²', category: 'Physics' },
  { label: 'Ohm Law', text: 'V = I · R', category: 'Physics' },
  { label: 'Ideal Gas', text: 'PV = nRT', category: 'Chem' },
  { label: 'Correct', text: '✓ Correct Answer', category: 'Quick' },
  { label: 'Important', text: '★ Key Formula — Exam Imp!', category: 'Quick' },
  { label: 'Hint', text: '💡 Think step by step...', category: 'Quick' },
];

const AI_FORMULA_QUICK_TOPICS = [
  'Kinematics',
  'Quadratic',
  'Trigonometry',
  'Thermodynamics',
  'Electrostatics',
  'Organic Basics',
];

interface FormulaStampItem {
  label: string;
  text: string;
  category: string;
}

interface FormulaStampPickerProps {
  onInsert: (text: string) => void;
  onClose: () => void;
  subject?: string;
}

export const FormulaStampPicker: React.FC<FormulaStampPickerProps> = ({
  onInsert,
  onClose,
  subject,
}) => {
  const [aiQuery, setAiQuery] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiStamps, setAiStamps] = useState<FormulaStampItem[]>([]);

  const handleGenerate = useCallback(
    async (topicOverride?: string) => {
      const q = (topicOverride ?? aiQuery).trim();
      if (!q || aiLoading) return;
      if (topicOverride) setAiQuery(topicOverride);
      setAiLoading(true);
      setAiError(null);
      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          'x-edunova-role': 'teacher',
        };
        try {
          const token =
            window.localStorage.getItem('edunova_token') ||
            window.localStorage.getItem('token');
          if (token) headers.Authorization = `Bearer ${token}`;
        } catch {
          // ignore storage errors
        }
        const res = await fetch('/api/notes/formula-ai', {
          method: 'POST',
          headers,
          body: JSON.stringify({ query: q, subject: subject || 'Science & Math' }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data?.error || `Could not generate formulas (${res.status}).`);
        }
        if (!Array.isArray(data?.formulas) || data.formulas.length === 0) {
          throw new Error('No formulas returned for this topic. Try another prompt.');
        }
        setAiStamps(data.formulas);
      } catch (err: any) {
        setAiError(err?.message || 'AI formula generation failed. Please try again.');
      } finally {
        setAiLoading(false);
      }
    },
    [aiQuery, aiLoading, subject]
  );

  return (
    <div
      data-no-autohide
      className="absolute left-14 top-12 z-40 w-[290px] max-w-[82vw] max-h-[78%] flex flex-col rounded-2xl bg-[#0d1526] border border-white/15 shadow-2xl p-3 text-white select-text"
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between mb-2 shrink-0">
        <div className="flex items-center gap-1.5">
          <Sigma className="w-3.5 h-3.5 text-indigo-400" />
          <span className="text-[11px] font-bold">Formula & AI Stamps</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="w-6 h-6 rounded-full bg-white/10 hover:bg-rose-500 flex items-center justify-center cursor-pointer"
          aria-label="Close formula picker"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* AI Formula Generator Box */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleGenerate();
        }}
        className="mb-2.5 p-2 rounded-xl bg-indigo-950/60 border border-indigo-400/25 space-y-1.5 shrink-0"
      >
        <div className="flex items-center gap-1 text-[10px] font-bold text-indigo-200">
          <Sparkles className="w-3 h-3 text-amber-400" />
          <span>AI Generate Formula (Hindi / English)</span>
        </div>
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            dir="ltr"
            value={aiQuery}
            onChange={(e) => {
              setAiQuery(e.target.value);
              if (aiError) setAiError(null);
            }}
            placeholder="e.g. Newton laws, Lens formula..."
            autoComplete="off"
            className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-[#080e1b] border border-white/15 focus:border-indigo-400 outline-none text-[11px] text-white placeholder:text-slate-500 select-text"
          />
          <button
            type="submit"
            disabled={aiLoading || !aiQuery.trim()}
            className="h-8 px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 text-white text-[10px] font-bold flex items-center justify-center gap-1 shrink-0 cursor-pointer"
            title="Generate formulas with AI"
          >
            {aiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3 h-3" />}
          </button>
        </div>
        <div className="flex flex-wrap gap-1">
          {AI_FORMULA_QUICK_TOPICS.map((chip) => (
            <button
              key={chip}
              type="button"
              disabled={aiLoading}
              onClick={() => void handleGenerate(chip)}
              className="px-1.5 py-0.5 rounded-md bg-white/8 hover:bg-indigo-500/40 text-[9px] font-semibold text-indigo-100 border border-white/10 disabled:opacity-40 cursor-pointer"
            >
              {chip}
            </button>
          ))}
        </div>
        {aiError && (
          <p className="text-[10px] font-semibold text-rose-300 leading-snug">{aiError}</p>
        )}
      </form>

      {/* Scrollable Stamps List */}
      <div className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-0.5">
        {aiStamps.length > 0 && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[9px] font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1">
                <Sparkles className="w-2.5 h-2.5" /> AI Generated ({aiStamps.length})
              </span>
              <button
                type="button"
                onClick={() => setAiStamps([])}
                className="text-[9px] text-slate-400 hover:text-rose-300 flex items-center gap-0.5 cursor-pointer"
              >
                <Trash2 className="w-2.5 h-2.5" /> Clear
              </button>
            </div>
            {aiStamps.map((stamp, idx) => (
              <button
                key={`ai-${stamp.label}-${idx}`}
                type="button"
                onClick={() => {
                  onInsert(stamp.text);
                  onClose();
                }}
                className="w-full text-left px-2.5 py-1.5 rounded-xl bg-amber-500/12 hover:bg-amber-500/25 border border-amber-400/30 transition cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold text-amber-200 truncate">{stamp.label}</span>
                  <span className="text-[8px] font-semibold uppercase text-amber-300/80 shrink-0">
                    {stamp.category}
                  </span>
                </div>
                <div className="text-[11px] font-mono text-white break-words">{stamp.text}</div>
              </button>
            ))}
          </div>
        )}

        <div className="space-y-1.5">
          {aiStamps.length > 0 && (
            <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-400 pt-1">
              Quick Built-in Formulas
            </span>
          )}
          {FORMULA_STAMPS.map((stamp) => (
            <button
              key={stamp.label}
              type="button"
              onClick={() => {
                onInsert(stamp.text);
                onClose();
              }}
              className="w-full text-left px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-indigo-600/40 border border-white/10 hover:border-indigo-400/50 transition cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold text-indigo-300">{stamp.label}</span>
                <span className="text-[8px] font-semibold uppercase text-slate-400">{stamp.category}</span>
              </div>
              <div className="text-[11px] font-mono text-white/95 truncate">{stamp.text}</div>
            </button>
          ))}
        </div>
      </div>

      <div className="mt-2 pt-1.5 border-t border-white/10 flex items-center gap-1 text-[9px] text-slate-400 shrink-0">
        <Sparkles className="w-3 h-3 text-amber-400" />
        Tap any formula to stamp on the current board page
      </div>
    </div>
  );
};

