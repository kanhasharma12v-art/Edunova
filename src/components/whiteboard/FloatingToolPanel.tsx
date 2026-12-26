import React, { useEffect, useRef, useState } from 'react';
import {
  GripHorizontal,
  Pin,
  PinOff,
  Minus,
  Maximize2,
  X,
  PanelLeft,
  PanelRight,
  Move,
} from 'lucide-react';
import { mapRotatedDelta } from '../WhiteboardTeachingOverlays';
import { PANEL_PREFS_KEY } from './types';

export type PanelDockMode = 'float' | 'left' | 'right';

interface StoredPanelState {
  x: number;
  y: number;
  w: number;
  h: number;
  dock: PanelDockMode;
  pinned: boolean;
  minimized: boolean;
}

function loadPanelState(panelId: string, defaultPos: { x: number; y: number }, defaultSize: { w: number; h: number }): StoredPanelState {
  try {
    const raw = localStorage.getItem(PANEL_PREFS_KEY);
    if (raw) {
      const map = JSON.parse(raw);
      if (map && map[panelId]) {
        const s = map[panelId];
        return {
          x: typeof s.x === 'number' ? s.x : defaultPos.x,
          y: typeof s.y === 'number' ? s.y : defaultPos.y,
          w: typeof s.w === 'number' ? Math.max(240, Math.min(680, s.w)) : defaultSize.w,
          h: typeof s.h === 'number' ? Math.max(200, Math.min(720, s.h)) : defaultSize.h,
          dock: s.dock === 'left' || s.dock === 'right' ? s.dock : 'float',
          pinned: Boolean(s.pinned),
          minimized: false,
        };
      }
    }
  } catch {
    // ignore
  }
  return {
    x: defaultPos.x,
    y: defaultPos.y,
    w: defaultSize.w,
    h: defaultSize.h,
    dock: 'float',
    pinned: false,
    minimized: false,
  };
}

function persistPanelState(panelId: string, state: StoredPanelState) {
  try {
    const raw = localStorage.getItem(PANEL_PREFS_KEY);
    const map = raw ? JSON.parse(raw) : {};
    map[panelId] = { x: state.x, y: state.y, w: state.w, h: state.h, dock: state.dock, pinned: state.pinned };
    localStorage.setItem(PANEL_PREFS_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

interface FloatingToolPanelProps {
  panelId: string;
  title: string;
  icon: React.ReactNode;
  defaultPos?: { x: number; y: number };
  defaultSize?: { w: number; h: number };
  pinned?: boolean;
  onTogglePin?: () => void;
  onClose: () => void;
  forceRotated?: boolean;
  zIndex?: number;
  headerExtras?: React.ReactNode;
  children: React.ReactNode;
}

export const FloatingToolPanel: React.FC<FloatingToolPanelProps> = ({
  panelId,
  title,
  icon,
  defaultPos = { x: 16, y: 64 },
  defaultSize = { w: 316, h: 460 },
  pinned: pinnedProp,
  onTogglePin,
  onClose,
  forceRotated,
  zIndex = 36,
  headerExtras,
  children,
}) => {
  const [state, setState] = useState<StoredPanelState>(() =>
    loadPanelState(panelId, defaultPos, defaultSize)
  );
  const isPinned = pinnedProp !== undefined ? pinnedProp : state.pinned;
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const resizeRef = useRef<{ startX: number; startY: number; origW: number; origH: number } | null>(null);

  useEffect(() => {
    persistPanelState(panelId, { ...state, pinned: isPinned });
  }, [panelId, state, isPinned]);

  const clampPos = (x: number, y: number, w: number) => {
    const maxX = Math.max(8, (typeof window !== 'undefined' ? window.innerWidth : 1024) - Math.min(w, 260));
    const maxY = Math.max(48, (typeof window !== 'undefined' ? window.innerHeight : 768) - 90);
    return {
      x: Math.max(6, Math.min(maxX, x)),
      y: Math.max(50, Math.min(maxY, y)),
    };
  };

  const dockStyle: React.CSSProperties =
    state.dock === 'left'
      ? {
          position: 'absolute',
          left: '8px',
          top: '56px',
          bottom: '12px',
          width: `${Math.min(state.w, 340)}px`,
          maxWidth: 'calc(100% - 16px)',
          zIndex,
        }
      : state.dock === 'right'
        ? {
            position: 'absolute',
            right: '8px',
            top: '56px',
            bottom: '12px',
            width: `${Math.min(state.w, 340)}px`,
            maxWidth: 'calc(100% - 16px)',
            zIndex,
          }
        : {
            position: 'absolute',
            left: `${state.x}px`,
            top: `${state.y}px`,
            width: `${state.w}px`,
            maxWidth: 'calc(100% - 16px)',
            height: state.minimized ? 'auto' : `${state.h}px`,
            maxHeight: 'calc(100% - 70px)',
            zIndex,
          };

  return (
    <div
      data-no-autohide
      style={{ ...dockStyle, touchAction: 'auto' }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      className="flex flex-col rounded-2xl bg-slate-900/[0.97] backdrop-blur-md border border-white/15 shadow-2xl text-white overflow-hidden"
    >
      {/* Draggable Title Bar */}
      <div
        onPointerDown={(e) => {
          if (state.dock !== 'float') return;
          if ((e.target as HTMLElement).closest('button')) return;
          e.stopPropagation();
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          dragRef.current = { startX: e.clientX, startY: e.clientY, origX: state.x, origY: state.y };
        }}
        onPointerMove={(e) => {
          if (!dragRef.current) return;
          e.stopPropagation();
          const { dx, dy } = mapRotatedDelta(
            e.clientX - dragRef.current.startX,
            e.clientY - dragRef.current.startY,
            forceRotated
          );
          const next = clampPos(dragRef.current.origX + dx, dragRef.current.origY + dy, state.w);
          setState((prev) => ({ ...prev, ...next }));
        }}
        onPointerUp={() => {
          dragRef.current = null;
        }}
        className={`flex items-center justify-between gap-2 px-3 py-2 bg-slate-950/75 border-b border-white/10 shrink-0 select-none ${
          state.dock === 'float' ? 'cursor-grab active:cursor-grabbing' : ''
        }`}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          {state.dock === 'float' && <GripHorizontal className="w-3.5 h-3.5 text-slate-500 shrink-0" />}
          <span className="text-sky-300 shrink-0">{icon}</span>
          <h3 className="text-xs font-bold tracking-tight truncate">{title}</h3>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          {headerExtras}
          {/* Dock Left */}
          <button
            type="button"
            title={state.dock === 'left' ? 'Undock to Floating' : 'Dock Left'}
            onClick={() => setState((prev) => ({ ...prev, dock: prev.dock === 'left' ? 'float' : 'left', minimized: false }))}
            className={`w-6 h-6 rounded-lg flex items-center justify-center cursor-pointer transition ${
              state.dock === 'left' ? 'bg-blue-600 text-white' : 'hover:bg-white/10 text-slate-400 hover:text-white'
            }`}
          >
            {state.dock === 'left' ? <Move className="w-3 h-3" /> : <PanelLeft className="w-3 h-3" />}
          </button>
          {/* Dock Right */}
          <button
            type="button"
            title={state.dock === 'right' ? 'Undock to Floating' : 'Dock Right'}
            onClick={() => setState((prev) => ({ ...prev, dock: prev.dock === 'right' ? 'float' : 'right', minimized: false }))}
            className={`w-6 h-6 rounded-lg flex items-center justify-center cursor-pointer transition ${
              state.dock === 'right' ? 'bg-blue-600 text-white' : 'hover:bg-white/10 text-slate-400 hover:text-white'
            }`}
          >
            {state.dock === 'right' ? <Move className="w-3 h-3" /> : <PanelRight className="w-3 h-3" />}
          </button>
          {/* Pin / Unpin */}
          <button
            type="button"
            title={isPinned ? 'Unpin panel (auto-close when opening another)' : 'Pin panel open'}
            onClick={() => {
              if (onTogglePin) onTogglePin();
              else setState((prev) => ({ ...prev, pinned: !prev.pinned }));
            }}
            className={`w-6 h-6 rounded-lg flex items-center justify-center cursor-pointer transition ${
              isPinned ? 'bg-amber-500/25 text-amber-300' : 'hover:bg-white/10 text-slate-400 hover:text-white'
            }`}
          >
            {isPinned ? <Pin className="w-3 h-3" /> : <PinOff className="w-3 h-3" />}
          </button>
          {/* Minimize */}
          <button
            type="button"
            title={state.minimized ? 'Expand panel' : 'Minimize panel'}
            onClick={() => setState((prev) => ({ ...prev, minimized: !prev.minimized }))}
            className="w-6 h-6 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white flex items-center justify-center cursor-pointer transition"
          >
            {state.minimized ? <Maximize2 className="w-3 h-3" /> : <Minus className="w-3 h-3" />}
          </button>
          {/* Close */}
          <button
            type="button"
            title="Close panel"
            onClick={onClose}
            className="w-6 h-6 rounded-lg hover:bg-rose-500/80 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer transition"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Body */}
      {!state.minimized && (
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 space-y-3 scrollbar-thin">
          {children}
        </div>
      )}

      {/* Resize Handle (Float mode only) */}
      {!state.minimized && state.dock === 'float' && (
        <div
          title="Drag to resize panel"
          onPointerDown={(e) => {
            e.stopPropagation();
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            resizeRef.current = { startX: e.clientX, startY: e.clientY, origW: state.w, origH: state.h };
          }}
          onPointerMove={(e) => {
            if (!resizeRef.current) return;
            e.stopPropagation();
            const { dx, dy } = mapRotatedDelta(
              e.clientX - resizeRef.current.startX,
              e.clientY - resizeRef.current.startY,
              forceRotated
            );
            setState((prev) => ({
              ...prev,
              w: Math.max(252, Math.min(680, resizeRef.current!.origW + dx)),
              h: Math.max(220, Math.min(720, resizeRef.current!.origH + dy)),
            }));
          }}
          onPointerUp={() => {
            resizeRef.current = null;
          }}
          className="absolute bottom-0 right-0 w-4 h-4 cursor-nwse-resize flex items-end justify-end p-0.5 text-slate-500 hover:text-sky-300 select-none"
        >
          <svg viewBox="0 0 10 10" className="w-2.5 h-2.5" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d="M9 3L3 9M9 6.5L6.5 9" />
          </svg>
        </div>
      )}
    </div>
  );
};
