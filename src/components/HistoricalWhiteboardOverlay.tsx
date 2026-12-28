import React, { useEffect, useRef } from 'react';
import {
  Calculator,
  Eraser,
  Eye,
  History,
  Layers,
  MousePointer2,
  Pen,
  Plus,
  Redo2,
  Search,
  Shapes,
  Sigma,
  SlidersHorizontal,
  Sparkles,
  Type,
  Undo2,
  Wand2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { WhiteboardPage } from '../types';
import {
  drawBackgroundOnContext,
  drawElement,
  getActiveToolLabel,
  type TeacherPresencePayload,
} from './LiveWhiteboard';
import {
  InteractiveRuler,
  InteractiveProtractor,
  InteractiveSetSquare,
  SpotlightMask,
  ScreenShadeCurtain,
  TeachingTimer,
} from './WhiteboardTeachingOverlays';

export interface HistoricalWhiteboardSnapshot {
  pages: WhiteboardPage[];
  activePageIndex: number;
  zoom?: number;
  pan?: { x: number; y: number };
  ts?: number;
  offsetMs?: number;
  teacherPresence?: TeacherPresencePayload;
}

interface HistoricalWhiteboardOverlayProps {
  snapshot: HistoricalWhiteboardSnapshot;
  label?: string;
}

/**
 * Read-only historical whiteboard renderer for Live DVR & session replays.
 * Mirrors the teacher's exact board canvas, top Page/Zoom pills, read-only teaching
 * overlays (Ruler, Protractor, Set Square, Spotlight, Curtain, Timer), dark-glass
 * icon toolbar, and live pointer/laser/eraser ring from the recorded timestamp.
 */
export const HistoricalWhiteboardOverlay: React.FC<HistoricalWhiteboardOverlayProps> = ({
  snapshot,
  label,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const inkCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const safeIdx = Math.min(
    Math.max(0, snapshot.pages.length - 1),
    Math.max(0, Number(snapshot.activePageIndex) || 0)
  );
  const activePage = snapshot.pages[safeIdx] || snapshot.pages[0];
  const zoom = typeof snapshot.zoom === 'number' && snapshot.zoom > 0.2 ? snapshot.zoom : 1;
  const pan = snapshot.pan && typeof snapshot.pan.x === 'number' ? snapshot.pan : { x: 0, y: 0 };
  const tp = snapshot.teacherPresence;
  const activeTool = tp?.activeTool || 'pen';
  const activeToolLabel = tp?.activeToolLabel || getActiveToolLabel(activeTool, tp?.eraserMode);
  const activeColor = tp?.activeColor || '#2563eb';
  const ov = tp?.overlays;
  const tRaw = (activeTool || 'pen').toLowerCase();
  const pRaw = (tp?.activePanel || '').toLowerCase();

  useEffect(() => {
    const draw = () => {
      const container = containerRef.current;
      const bgCanvas = bgCanvasRef.current;
      const inkCanvas = inkCanvasRef.current;
      if (!container || !bgCanvas || !inkCanvas || !activePage) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = container.clientWidth;
      const height = container.clientHeight;
      if (width === 0 || height === 0) return;

      const targetW = Math.round(width * dpr);
      const targetH = Math.round(height * dpr);
      if (bgCanvas.width !== targetW || bgCanvas.height !== targetH) {
        bgCanvas.width = targetW;
        bgCanvas.height = targetH;
      }
      if (inkCanvas.width !== targetW || inkCanvas.height !== targetH) {
        inkCanvas.width = targetW;
        inkCanvas.height = targetH;
      }

      const bgCtx = bgCanvas.getContext('2d');
      if (bgCtx) {
        bgCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        bgCtx.clearRect(0, 0, width, height);
        drawBackgroundOnContext(bgCtx, width, height, activePage.background || 'blank', activePage.customBgColor);
      }

      const inkCtx = inkCanvas.getContext('2d');
      if (inkCtx) {
        inkCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        inkCtx.clearRect(0, 0, width, height);
        inkCtx.save();
        inkCtx.translate(pan.x, pan.y);
        inkCtx.scale(zoom, zoom);
        const hiddenLayerIds = new Set(
          (activePage.layers || []).filter((l) => !l.visible).map((l) => l.id)
        );
        for (const el of activePage.elements || []) {
          if (el.hidden) continue;
          if (el.layerId && hiddenLayerIds.has(el.layerId)) continue;
          if (el.tool !== 'image') {
            drawElement(inkCtx, el);
          }
        }
        inkCtx.restore();
      }
    };

    draw();
    const el = containerRef.current;
    let ro: ResizeObserver | null = null;
    if (el && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => requestAnimationFrame(draw));
      ro.observe(el);
    }
    window.addEventListener('resize', draw);
    return () => {
      window.removeEventListener('resize', draw);
      ro?.disconnect();
    };
  }, [activePage, zoom, pan.x, pan.y]);

  const imageElements = (activePage?.elements || []).filter(
    (el) => el.tool === 'image' && el.imageUrl && !el.hidden
  );

  const isSelectActive = tRaw === 'select';
  const isDrawingActive =
    pRaw === 'drawing' ||
    ['pen', 'pencil', 'calligraphy', 'marker', 'brush', 'finepen', 'thickpen', 'highlighter', 'laser'].includes(tRaw);
  const isEraserActive = pRaw === 'eraser' || tRaw === 'eraser' || tRaw === 'areaeraser';
  const isGeometryActive =
    pRaw === 'geometry' ||
    pRaw === 'shapes' ||
    ['line', 'dashedline', 'arrow', 'doublearrow', 'rect', 'circle', 'triangle', 'ellipse', 'polygon', 'compass'].includes(tRaw) ||
    Boolean(ov?.ruler || ov?.protractor || ov?.setSquare);
  const isMathActive = pRaw === 'math' || pRaw === 'equation' || Boolean(ov?.tableOpen);
  const isCalcActive = Boolean(ov?.calculatorOpen || pRaw.includes('calc'));
  const isTextActive = tRaw === 'text';
  const isInsertActive = pRaw === 'insert';
  const isEnhancerActive = pRaw === 'enhancer';
  const isMoreActive = pRaw === 'more';
  const isLayersActive = pRaw === 'layers';

  const iconBtn = 'h-8 w-8 sm:h-9 sm:w-9 rounded-xl flex items-center justify-center shrink-0 transition-colors';

  const specialBanner =
    tp?.activePanel === 'poll'
      ? 'Teacher ran a poll'
      : ov?.calculatorOpen
      ? 'Teacher used Calculator'
      : ov?.graphOpen
      ? 'Teacher used Graph Plotter'
      : ov?.tableOpen
      ? 'Teacher inserted a Table'
      : ov?.stickersOpen
      ? 'Teacher opened Diagrams'
      : null;

  return (
    <div ref={containerRef} className="relative w-full h-full overflow-hidden bg-white select-none">
      <canvas ref={bgCanvasRef} className="absolute inset-0 w-full h-full pointer-events-none" />
      <div
        className="absolute inset-0 pointer-events-none origin-top-left"
        style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
      >
        {imageElements.map((el) => {
          const x = Math.min(el.x1 || 0, el.x2 || 0);
          const y = Math.min(el.y1 || 0, el.y2 || 0);
          const w = Math.max(20, Math.abs((el.x2 || 0) - (el.x1 || 0)));
          const h = Math.max(20, Math.abs((el.y2 || 0) - (el.y1 || 0)));
          return (
            <img
              key={el.id}
              src={el.imageUrl}
              alt={el.text || 'Board diagram'}
              className="absolute object-contain pointer-events-none"
              style={{ left: x, top: y, width: w, height: h }}
            />
          );
        })}
      </div>
      <canvas ref={inkCanvasRef} className="absolute inset-0 w-full h-full pointer-events-none" />

      {/* Top-left exact teacher-style Page pill */}
      <div className="pointer-events-none absolute top-2.5 left-2.5 z-20 flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-slate-900/[0.92] text-white border border-white/15 shadow-lg text-[11px] font-bold tabular-nums">
        <Layers className="w-3.5 h-3.5 text-sky-400" />
        <span>
          Page {safeIdx + 1} / {Math.max(1, snapshot.pages.length)}
        </span>
      </div>

      {/* Top-right exact teacher-style Zoom % pill + compact replay indicator */}
      <div className="pointer-events-none absolute top-2.5 right-2.5 z-20 flex items-center gap-1.5">
        <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-slate-900/[0.92] text-white border border-white/15 shadow-lg text-[11px] font-bold tabular-nums">
          <ZoomOut className="w-3 h-3 text-slate-300" />
          <span>{Math.round(zoom * 100)}%</span>
          <ZoomIn className="w-3 h-3 text-slate-300" />
        </div>
        {label ? (
          <div className="px-2.5 py-1.5 rounded-full bg-slate-900/[0.86] border border-amber-300/35 text-amber-200 text-[10px] font-semibold flex items-center gap-1 shadow-lg">
            <History className="w-3 h-3" />
            <span className="tabular-nums">{label}</span>
          </div>
        ) : null}
      </div>

      {/* Replayed read-only teaching instruments & masks */}
      {ov?.ruler && (
        <InteractiveRuler state={ov.ruler} onChange={() => {}} onClose={() => {}} readOnly />
      )}
      {ov?.protractor && (
        <InteractiveProtractor state={ov.protractor} onChange={() => {}} onClose={() => {}} readOnly />
      )}
      {ov?.setSquare && (
        <InteractiveSetSquare state={ov.setSquare} onChange={() => {}} onClose={() => {}} readOnly />
      )}
      {ov?.spotlight && (
        <SpotlightMask state={ov.spotlight} onClose={() => {}} readOnly />
      )}
      {ov?.curtain && (
        <ScreenShadeCurtain state={ov.curtain} onClose={() => {}} readOnly />
      )}
      {ov?.timer && (
        <TeachingTimer state={ov.timer} onClose={() => {}} readOnly />
      )}

      {/* Replayed teacher pointer / glowing laser / red eraser ring */}
      {tp && typeof tp.cursorX === 'number' && typeof tp.cursorY === 'number' && (
        <div
          className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-1/2 transition-all duration-100 ease-out"
          style={{
            left: `${tp.cursorX * 100}%`,
            top: `${tp.cursorY * 100}%`,
          }}
        >
          {tRaw === 'laser' ? (
            <div className="relative flex flex-col items-center">
              <div className="relative flex items-center justify-center">
                <span className="absolute w-7 h-7 rounded-full bg-rose-500/35 blur-[2px] animate-ping" />
                <span className="w-3.5 h-3.5 rounded-full bg-rose-500 border-2 border-white shadow-[0_0_16px_rgba(244,63,94,0.9)]" />
              </div>
              <span className="mt-1 px-1.5 py-0.5 rounded bg-slate-950/85 text-rose-200 text-[9px] font-bold whitespace-nowrap shadow">
                {activeToolLabel}
              </span>
            </div>
          ) : isEraserActive ? (
            <div className="flex flex-col items-center">
              <div
                className="rounded-full border-2 border-dashed border-rose-500 bg-rose-500/15 shadow-[0_0_12px_rgba(244,63,94,0.4)] backdrop-blur-[1px]"
                style={{
                  width: `${Math.max(22, Math.min(64, tp.eraserWidth || 28))}px`,
                  height: `${Math.max(22, Math.min(64, tp.eraserWidth || 28))}px`,
                }}
              />
            </div>
          ) : (
            <div
              className={`w-3.5 h-3.5 rounded-full border-2 border-white shadow-lg transition-transform duration-100 ${
                tp.cursorDown ? 'scale-125 ring-4 ring-white/40' : 'scale-100'
              }`}
              style={{ backgroundColor: activeColor }}
            />
          )}
        </div>
      )}

      {/* Minimal top-center badge only for Poll / Calculator / Graph / Table / Diagrams */}
      {specialBanner && (
        <div className="pointer-events-none absolute top-2.5 left-1/2 -translate-x-1/2 z-20 px-3 py-1 rounded-full bg-slate-950/75 backdrop-blur-xl border border-white/15 text-white text-[10.5px] font-semibold flex items-center gap-1.5 shadow-xl whitespace-nowrap">
          <Sparkles className="w-3 h-3 text-sky-400" />
          <span>{specialBanner}</span>
        </div>
      )}

      {/* EXACT 1:1 DARK-GLASS ICON TOOLBAR MIRROR (matches teacher screenshot) */}
      {!tp?.focusZenMode && !tp?.viewMode && (
        <div
          className="pointer-events-none absolute bottom-12 sm:bottom-14 left-1/2 -translate-x-1/2 z-20 max-w-[97%]"
          aria-label="Teacher tool mirror"
        >
          <div className="flex items-center gap-0.5 sm:gap-1 px-2 py-1.5 rounded-2xl bg-slate-900/[0.96] text-white border border-white/15 shadow-2xl overflow-x-auto no-scrollbar">
            <span className={`${iconBtn} ${isSelectActive ? 'bg-blue-600 text-white' : 'text-slate-200'}`}>
              <MousePointer2 className="w-4 h-4" />
            </span>
            <span className={`${iconBtn} relative ${isDrawingActive ? 'bg-blue-600 text-white' : 'text-slate-200'}`}>
              <Pen className="w-4 h-4" />
              <span
                className="absolute bottom-1 right-1 w-1.5 h-1.5 rounded-full border border-white/85"
                style={{ backgroundColor: activeColor }}
              />
            </span>
            <span className={`${iconBtn} ${isEraserActive ? 'bg-rose-600 text-white' : 'text-slate-200'}`}>
              <Eraser className="w-4 h-4" />
            </span>
            <span className={`${iconBtn} text-slate-200/75`}>
              <Undo2 className="w-4 h-4" />
            </span>
            <span className={`${iconBtn} text-slate-200/50`}>
              <Redo2 className="w-4 h-4" />
            </span>
            <div className="w-px h-5 bg-white/15 mx-0.5 shrink-0" />
            <span className={`${iconBtn} ${isGeometryActive ? 'bg-blue-600 text-white' : 'text-slate-200'}`}>
              <Shapes className="w-4 h-4" />
            </span>
            <span className={`${iconBtn} ${isMathActive ? 'bg-indigo-600 text-white' : 'text-amber-300'}`}>
              <Sigma className="w-4 h-4" />
            </span>
            <span className={`${iconBtn} ${isCalcActive ? 'bg-cyan-600 text-white' : 'text-cyan-300'}`}>
              <Calculator className="w-4 h-4" />
            </span>
            <span className={`${iconBtn} ${isTextActive ? 'bg-blue-600 text-white' : 'text-slate-200'}`}>
              <Type className="w-4 h-4" />
            </span>
            <span className={`${iconBtn} ${isInsertActive ? 'bg-teal-600 text-white' : 'text-teal-300'}`}>
              <Plus className="w-4 h-4" />
            </span>
            <span className={`${iconBtn} ${isEnhancerActive ? 'bg-indigo-600 text-white' : 'text-indigo-300'}`}>
              <Wand2 className="w-4 h-4" />
            </span>
            <span className={`${iconBtn} text-slate-200`}>
              <Eye className="w-4 h-4" />
            </span>
            <span className={`${iconBtn} ${isMoreActive ? 'bg-blue-600 text-white' : 'text-slate-200'}`}>
              <SlidersHorizontal className="w-4 h-4" />
            </span>
            <div className="w-px h-5 bg-white/15 mx-0.5 shrink-0" />
            <span className={`${iconBtn} ${isLayersActive ? 'bg-purple-600 text-white' : 'text-slate-200'}`}>
              <Layers className="w-4 h-4" />
            </span>
            <span className={`${iconBtn} text-sky-300`}>
              <Search className="w-4 h-4" />
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
