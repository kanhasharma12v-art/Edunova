import React, { useEffect, useRef } from 'react';
import {
  Calculator,
  ChevronLeft,
  ChevronRight,
  CloudCheck,
  Eraser,
  Eye,
  EyeOff,
  History,
  Layers,
  Loader2,
  MoreHorizontal,
  MousePointer2,
  Pen,
  Plus,
  Redo2,
  Search,
  Send,
  Shapes,
  Sigma,
  SlidersHorizontal,
  Sparkles,
  Timer,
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
import { FloatingCalculatorWidget } from './WhiteboardProWidgets';
import { DEFAULT_TOOLBAR_ORDER, TOOLBAR_META } from './whiteboard/types';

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
  bottomOffsetClass?: string;
}

/**
 * Read-only historical whiteboard renderer for Live DVR & session replays.
 * Mirrors the teacher's exact 1:1 board canvas, top smartboard Page/Saved/Zoom/View/Send bar,
 * read-only teaching overlays (Ruler, Protractor, Set Square, Spotlight, Curtain, Timer, Calculator),
 * labeled dark-glass bottom dock, and live pointer/laser/eraser ring from the recorded timestamp.
 */
export const HistoricalWhiteboardOverlay: React.FC<HistoricalWhiteboardOverlayProps> = ({
  snapshot,
  label,
  bottomOffsetClass = 'bottom-3',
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
  const isCalcActive = Boolean(ov?.calculator || ov?.calculatorOpen || pRaw.includes('calc'));
  const isTimerActive = Boolean(ov?.timer);
  const isTextActive = tRaw === 'text';
  const isInsertActive = pRaw === 'insert';
  const isPagesActive = pRaw === 'pages';
  const isEnhancerActive = pRaw === 'enhancer';
  const isMoreActive = pRaw === 'more';
  const isLayersActive = pRaw === 'layers';
  const isSearchActive = pRaw === 'search';

  const specialBanner =
    tp?.activePanel === 'poll'
      ? 'Teacher ran a poll'
      : ov?.calculatorOpen && !ov?.calculator
      ? 'Teacher used Calculator'
      : ov?.graphOpen
      ? 'Teacher used Graph Plotter'
      : ov?.tableOpen
      ? 'Teacher inserted a Table'
      : ov?.stickersOpen
      ? 'Teacher opened Diagrams'
      : null;

  const effOrder =
    Array.isArray(tp?.toolbarOrder) && tp.toolbarOrder.length > 0 ? tp.toolbarOrder : DEFAULT_TOOLBAR_ORDER;
  const effHidden = Array.isArray(tp?.toolbarHidden) ? tp.toolbarHidden : [];
  const effHasUndo = typeof tp?.hasUndo === 'boolean' ? tp.hasUndo : (activePage?.elements?.length || 0) > 0;
  const effHasRedo = Boolean(tp?.hasRedo);
  const effSaveState = tp?.saveState || 'saved';
  const effViewMode = Boolean(tp?.viewMode);
  const totalPages = Math.max(1, tp?.totalPages || snapshot.pages.length || 1);

  return (
    <div ref={containerRef} className="relative w-full h-full overflow-hidden bg-white select-none">
      <canvas ref={bgCanvasRef} className="absolute inset-0 w-full h-full pointer-events-none" />
      <div
        className="absolute inset-0 pointer-events-none origin-top-left"
        style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
      >
        {imageElements.map((el) => {
          const x = Math.min(el.x1 ?? 40, el.x2 ?? 440);
          const y = Math.min(el.y1 ?? 40, el.y2 ?? 340);
          const w = Math.max(80, Math.abs((el.x2 ?? 440) - (el.x1 ?? 40)));
          const h = Math.max(60, Math.abs((el.y2 ?? 340) - (el.y1 ?? 40)));
          const cw = containerRef.current?.clientWidth || 960;
          const ch = containerRef.current?.clientHeight || 540;
          const isFilled = x <= 4 && y <= 4 && x + w >= cw - 4 && y + h >= ch - 4;
          const isCover = el.fitMode === 'cover';
          return (
            <div
              key={el.id}
              className={`pointer-events-none absolute overflow-hidden flex items-center justify-center ${
                isFilled ? 'rounded-none border-0 shadow-none' : 'rounded-xl shadow-md border border-slate-900/10'
              }`}
              style={{
                left: x,
                top: y,
                width: w,
                height: h,
                backgroundColor: el.frameBg || 'transparent',
              }}
            >
              <img
                src={el.imageUrl}
                alt={el.pageLabel || el.text || 'Board slide'}
                className={`w-full h-full pointer-events-none ${isCover ? 'object-cover' : 'object-contain'}`}
                draggable={false}
              />
              {el.pageLabel && (
                <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-slate-900/75 text-white text-[9px] font-bold">
                  {el.pageLabel}
                </span>
              )}
            </div>
          );
        })}
      </div>
      <canvas ref={inkCanvasRef} className="absolute inset-0 w-full h-full pointer-events-none" />

      {/* Top 1:1 Smartboard Header Row (matches live teacher & student board chrome) */}
      {!tp?.focusZenMode && (
        <div className="pointer-events-none absolute top-2.5 inset-x-2.5 z-20 flex items-center justify-between gap-2">
          {/* LEFT: Page Navigation + Add + Saved pill */}
          <div className="flex items-center gap-1.5 min-w-0">
            <div className="flex items-center gap-0.5 h-8 sm:h-9 px-1 rounded-2xl bg-slate-900/95 text-white border border-white/15 shadow-xl">
              <span className={`w-6 sm:w-7 h-7 rounded-xl flex items-center justify-center ${safeIdx === 0 ? 'opacity-30' : 'opacity-90'}`}>
                <ChevronLeft className="w-3.5 h-3.5" />
              </span>
              <span className={`h-7 px-2 rounded-xl flex items-center gap-1.5 text-[10.5px] sm:text-[11px] font-bold tabular-nums whitespace-nowrap ${isPagesActive ? 'bg-blue-600 text-white' : 'text-white'}`}>
                <Layers className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                <span>Page {safeIdx + 1} / {totalPages}</span>
              </span>
              <span className={`w-6 sm:w-7 h-7 rounded-xl flex items-center justify-center ${safeIdx >= totalPages - 1 ? 'opacity-30' : 'opacity-90'}`}>
                <ChevronRight className="w-3.5 h-3.5" />
              </span>
              <div className="w-px h-4 bg-white/15 mx-0.5 hidden sm:block" />
              <span className="hidden sm:flex h-7 px-2.5 rounded-xl bg-blue-600 text-white text-[11px] font-bold items-center gap-1 whitespace-nowrap">
                <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                <span>Add</span>
              </span>
            </div>

            <div className="hidden md:flex items-center gap-1 h-9 px-2.5 rounded-2xl bg-slate-900/95 text-white text-[10px] font-semibold border border-white/12 whitespace-nowrap shadow-lg">
              {effSaveState === 'saving' ? (
                <>
                  <Loader2 className="w-3 h-3 animate-spin text-sky-300" />
                  <span>Saving</span>
                </>
              ) : (
                <>
                  <CloudCheck className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Saved</span>
                </>
              )}
            </div>
          </div>

          {/* RIGHT: Zoom Pill + View Mode + Send Notes + More + Replay label */}
          <div className="flex items-center gap-1.5 shrink-0">
            {label ? (
              <div className="h-8 sm:h-9 px-2.5 rounded-2xl bg-slate-900/[0.90] border border-amber-300/35 text-amber-200 text-[10px] font-semibold flex items-center gap-1 shadow-lg whitespace-nowrap">
                <History className="w-3 h-3 shrink-0" />
                <span className="tabular-nums">{label}</span>
              </div>
            ) : null}

            <div className="hidden sm:flex items-center gap-0.5 h-9 px-1 rounded-2xl bg-slate-900/95 text-white border border-white/15 shadow-xl">
              <span className="w-7 h-7 rounded-xl flex items-center justify-center text-slate-200">
                <ZoomOut className="w-3.5 h-3.5" />
              </span>
              <span className="text-[10px] font-bold tabular-nums px-1.5">
                {Math.round(zoom * 100)}%
              </span>
              <span className="w-7 h-7 rounded-xl flex items-center justify-center text-slate-200">
                <ZoomIn className="w-3.5 h-3.5" />
              </span>
            </div>

            <span
              className={`hidden md:flex h-9 px-2.5 rounded-2xl text-[11px] font-bold items-center gap-1.5 shadow-xl border whitespace-nowrap ${
                effViewMode
                  ? 'bg-amber-500 border-amber-300 text-slate-950'
                  : 'bg-slate-900/95 border-white/15 text-white'
              }`}
            >
              {effViewMode ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5 text-slate-300" />}
              <span className="hidden lg:inline">{effViewMode ? 'View Mode' : 'View'}</span>
            </span>

            {tp?.showSendNotes !== false && (
              <span className="hidden sm:flex h-9 px-3 rounded-2xl text-[11px] font-bold items-center gap-1.5 shadow-xl border bg-blue-600 border-blue-400/50 text-white whitespace-nowrap">
                <Send className="w-3 h-3" />
                <span className="hidden lg:inline">Send Notes</span>
              </span>
            )}

            <span
              className={`hidden sm:flex h-9 w-9 rounded-2xl text-white items-center justify-center shadow-xl border border-white/15 ${
                isMoreActive ? 'bg-blue-600' : 'bg-slate-900/90'
              }`}
            >
              <MoreHorizontal className="w-4 h-4" />
            </span>
          </div>
        </div>
      )}

      {/* Replayed read-only teaching instruments, calculator, & masks */}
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
      {ov?.calculator && (
        <FloatingCalculatorWidget state={ov.calculator} onClose={() => {}} readOnly />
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

      {/* Minimal top-center badge only for Poll / Calculator (without widget) / Graph / Table / Diagrams */}
      {specialBanner && (
        <div className="pointer-events-none absolute top-14 sm:top-2.5 left-1/2 -translate-x-1/2 z-20 px-3 py-1 rounded-full bg-slate-950/75 backdrop-blur-xl border border-white/15 text-white text-[10.5px] font-semibold flex items-center gap-1.5 shadow-xl whitespace-nowrap">
          <Sparkles className="w-3 h-3 text-sky-400" />
          <span>{specialBanner}</span>
        </div>
      )}

      {/* EXACT 1:1 DARK-GLASS LABELED TOOLBAR MIRROR (matches LiveWhiteboard) */}
      {!tp?.focusZenMode && !effViewMode && (
        <div
          className={`pointer-events-none absolute ${bottomOffsetClass} left-1/2 -translate-x-1/2 z-20 max-w-[97%]`}
          aria-label="Teacher tool mirror"
        >
          <div className="flex items-center gap-0.5 sm:gap-1 px-1.5 sm:px-2 py-1.5 rounded-2xl bg-slate-900/[0.97] text-white border border-white/15 shadow-2xl overflow-x-auto no-scrollbar">
            {effOrder
              .filter((id) => !effHidden.includes(id))
              .map((id) => {
                const meta = TOOLBAR_META[id];
                if (!meta) return null;
                const btnBase = 'h-8 sm:h-9 px-2 sm:px-2.5 rounded-xl flex items-center justify-center gap-1 text-[10px] font-bold shrink-0 whitespace-nowrap';

                if (id === 'select') {
                  return (
                    <span key={id} className={`${btnBase} ${isSelectActive ? 'bg-blue-600 text-white' : 'text-slate-200'}`}>
                      <MousePointer2 className="w-4 h-4 shrink-0" />
                      <span>{meta.shortLabel}</span>
                    </span>
                  );
                }
                if (id === 'drawing') {
                  return (
                    <span key={id} className={`${btnBase} relative ${isDrawingActive ? 'bg-blue-600 text-white' : 'text-slate-200'}`}>
                      <Pen className="w-4 h-4 shrink-0" />
                      <span>{meta.shortLabel}</span>
                      <span
                        className="w-2 h-2 rounded-full border border-white/85 shrink-0"
                        style={{ backgroundColor: activeColor }}
                      />
                    </span>
                  );
                }
                if (id === 'eraser') {
                  return (
                    <span key={id} className={`${btnBase} ${isEraserActive ? 'bg-rose-600 text-white' : 'text-slate-200'}`}>
                      <Eraser className="w-4 h-4 shrink-0" />
                      <span>{meta.shortLabel}</span>
                    </span>
                  );
                }
                if (id === 'undo') {
                  return (
                    <span key={id} className={`${btnBase} text-slate-200 ${effHasUndo ? '' : 'opacity-30'}`}>
                      <Undo2 className="w-4 h-4 shrink-0" />
                      <span className="hidden sm:inline">{meta.shortLabel}</span>
                    </span>
                  );
                }
                if (id === 'redo') {
                  return (
                    <React.Fragment key={id}>
                      <span className={`${btnBase} text-slate-200 ${effHasRedo ? '' : 'opacity-30'}`}>
                        <Redo2 className="w-4 h-4 shrink-0" />
                        <span className="hidden sm:inline">{meta.shortLabel}</span>
                      </span>
                      <div className="w-px h-5 bg-white/15 mx-0.5 shrink-0" />
                    </React.Fragment>
                  );
                }
                if (id === 'geometry') {
                  return (
                    <span key={id} className={`${btnBase} ${isGeometryActive ? 'bg-blue-600 text-white' : 'text-slate-200'}`}>
                      <Shapes className="w-4 h-4 shrink-0" />
                      <span>{meta.shortLabel}</span>
                    </span>
                  );
                }
                if (id === 'math') {
                  return (
                    <span key={id} className={`${btnBase} ${isMathActive ? 'bg-indigo-600 text-white' : 'text-amber-300'}`}>
                      <Sigma className="w-4 h-4 shrink-0" />
                      <span>{meta.shortLabel}</span>
                    </span>
                  );
                }
                if (id === 'calculator') {
                  return (
                    <span key={id} className={`${btnBase} ${isCalcActive ? 'bg-cyan-600 text-white' : 'text-cyan-300'}`}>
                      <Calculator className="w-4 h-4 shrink-0" />
                      <span>{meta.shortLabel}</span>
                    </span>
                  );
                }
                if (id === 'timer') {
                  return (
                    <span key={id} className={`${btnBase} ${isTimerActive ? 'bg-emerald-600 text-white' : 'text-emerald-300'}`}>
                      <Timer className="w-4 h-4 shrink-0" />
                      <span>{meta.shortLabel}</span>
                    </span>
                  );
                }
                if (id === 'text') {
                  return (
                    <span key={id} className={`${btnBase} ${isTextActive ? 'bg-blue-600 text-white' : 'text-slate-200'}`}>
                      <Type className="w-4 h-4 shrink-0" />
                      <span>{meta.shortLabel}</span>
                    </span>
                  );
                }
                if (id === 'insert') {
                  return (
                    <span key={id} className={`${btnBase} ${isInsertActive ? 'bg-teal-600 text-white' : 'text-teal-300'}`}>
                      <Plus className="w-4 h-4 shrink-0" />
                      <span>{meta.shortLabel}</span>
                    </span>
                  );
                }
                if (id === 'pages') {
                  return (
                    <span key={id} className={`${btnBase} ${isPagesActive ? 'bg-blue-600 text-white' : 'text-slate-200'}`}>
                      <Layers className="w-4 h-4 shrink-0" />
                      <span>{meta.shortLabel}</span>
                    </span>
                  );
                }
                if (id === 'addPage') {
                  return (
                    <span key={id} className={`${btnBase} bg-blue-600 text-white`}>
                      <Plus className="w-4 h-4 shrink-0 stroke-[2.5]" />
                      <span>{meta.shortLabel}</span>
                    </span>
                  );
                }
                if (id === 'enhancer') {
                  return (
                    <span key={id} className={`${btnBase} ${isEnhancerActive ? 'bg-indigo-600 text-white' : 'text-indigo-300'}`}>
                      <Wand2 className="w-4 h-4 shrink-0" />
                      <span>{meta.shortLabel}</span>
                    </span>
                  );
                }
                if (id === 'viewMode') {
                  return (
                    <span key={id} className={`${btnBase} text-slate-200`}>
                      <Eye className="w-4 h-4 shrink-0" />
                      <span className="hidden sm:inline">{meta.shortLabel}</span>
                    </span>
                  );
                }
                if (id === 'more') {
                  return (
                    <span key={id} className={`${btnBase} ${isMoreActive ? 'bg-blue-600 text-white' : 'text-slate-200'}`}>
                      <SlidersHorizontal className="w-4 h-4 shrink-0" />
                      <span>{meta.shortLabel}</span>
                    </span>
                  );
                }
                return null;
              })}

            <div className="w-px h-5 bg-white/15 mx-0.5 shrink-0" />

            <span className={`h-8 sm:h-9 px-2 sm:px-2.5 rounded-xl flex items-center justify-center gap-1 text-[10px] font-bold shrink-0 whitespace-nowrap ${isLayersActive ? 'bg-purple-600 text-white' : 'text-slate-200'}`}>
              <Layers className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Layers</span>
            </span>

            <span className={`h-8 sm:h-9 px-2 sm:px-2.5 rounded-xl flex items-center justify-center gap-1 text-[10px] font-bold shrink-0 whitespace-nowrap ${isSearchActive ? 'bg-sky-600 text-white' : 'text-sky-300'}`}>
              <Search className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Search</span>
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
