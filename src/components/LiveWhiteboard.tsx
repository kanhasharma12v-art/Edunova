import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { getSafeHref } from '../lib/safeUrl';
import {
  Pen,
  Pencil,
  Highlighter,
  Eraser,
  Minus,
  ArrowUpRight,
  MoveHorizontal,
  Square,
  Circle,
  Triangle,
  Diamond,
  Type,
  Hand,
  Undo2,
  Redo2,
  Trash2,
  Plus,
  ChevronLeft,
  ChevronRight,
  Download,
  FileUp,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Loader2,
  X,
  CheckCircle2,
  Pointer,
  MoreHorizontal,
  Send,
  CloudCheck,
  StickyNote,
  Copy,
  Layers,
  Grid3X3,
  PaintBucket,
  Axis3d,
  Slash,
  MousePointer2,
  ArrowUpToLine,
  ArrowDownToLine,
  Edit3,
  Shapes,
  Scissors,
  Pipette,
  Compass,
  Ruler,
  Sun,
  Timer,
  Sigma,
  Feather,
  Wand2,
  PanelTopClose,
  TriangleRight,
  Wrench,
  Maximize2,
  Minimize2,
  Lock,
  Unlock,
  Pentagon,
  Hexagon,
  Star,
  Box,
  Cylinder,
  Waves,
  Equal,
  Calculator,
  LineChart,
  Table2,
  Sticker,
  Keyboard,
  Columns2,
  FlipHorizontal2,
  FlipVertical2,
  RotateCw,
  EyeOff,
  Eye,
  Paperclip,
  Magnet,
} from 'lucide-react';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { createInkDeltaBroadcaster } from '../lib/hybridMediaEngine';
import {
  InteractiveRuler,
  InteractiveProtractor,
  InteractiveSetSquare,
  SpotlightMask,
  ScreenShadeCurtain,
  TeachingTimer,
  FormulaStampPicker,
  clientToLocalCoords,
  mapRotatedDelta,
  snapLocalPointToRuler,
  type RulerState,
  type ProtractorState,
  type SetSquareState,
  type SpotlightState,
  type CurtainState,
  type TimerSyncState,
} from './WhiteboardTeachingOverlays';
import {
  FloatingCalculatorWidget,
  FunctionPlotterModal,
  TableAndNumberLineModal,
  StickerAndDiagramPicker,
  KeyboardShortcutsModal,
  type CalculatorSyncState,
} from './WhiteboardProWidgets';
import { FloatingToolPanel } from './whiteboard/FloatingToolPanel';
import { GeometryPanel, drawExtendedGeometry, EXTENDED_GEOMETRY_SET, GEOMETRY_TOOLS } from './whiteboard/GeometryEngine';
import { MathAndEquationPanel } from './whiteboard/MathAndEquationPanel';
import {
  DrawingToolsPanel,
  InsertPanel,
  LayersAndObjectPanel,
  HandwritingEnhancerPanel,
  MoreToolsPanel,
  DRAWING_TOOL_LIST,
  type BoardSnapshot,
} from './whiteboard/WhiteboardSidePanels';
import { enhanceHandwritingElements } from './whiteboard/HandwritingEnhancer';
import {
  loadToolbarPrefs,
  saveToolbarPrefs,
  DEFAULT_TOOLBAR_ORDER,
  TOOLBAR_META,
  FAV_BRUSHES_KEY,
  type ToolbarCategoryId,
  type ToolbarPrefs,
  type BrushPreset,
} from './whiteboard/types';
import {
  Search as SearchIcon,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  WhiteboardBackground,
  WhiteboardElement,
  WhiteboardLayer,
  WhiteboardPage,
  WhiteboardPoint,
  WhiteboardTool,
} from '../types';

export interface BoardClassResource {
  id: string;
  name: string;
  fileUrl: string;
  fileType: string;
}

export interface TeacherPresenceOverlays {
  ruler?: RulerState | null;
  protractor?: ProtractorState | null;
  setSquare?: SetSquareState | null;
  spotlight?: SpotlightState | null;
  curtain?: CurtainState | null;
  timer?: TimerSyncState | null;
  calculator?: CalculatorSyncState | null;
  calculatorOpen?: boolean;
  graphOpen?: boolean;
  tableOpen?: boolean;
  stickersOpen?: boolean;
}

export interface TeacherPresencePayload {
  activeTool?: string;
  activeToolLabel?: string;
  activeColor?: string;
  activeWidth?: number;
  activeOpacity?: number;
  strokeStyle?: StrokeStyleType;
  fillStyle?: FillStyleType;
  eraserMode?: 'stroke' | 'pixel';
  eraserWidth?: number;
  activePanel?: string | null;
  activePageIndex?: number;
  totalPages?: number;
  hasUndo?: boolean;
  hasRedo?: boolean;
  saveState?: 'saved' | 'saving' | 'error';
  showSendNotes?: boolean;
  toolbarOrder?: ToolbarCategoryId[];
  toolbarHidden?: ToolbarCategoryId[];
  zoom?: number;
  panX?: number;
  panY?: number;
  focusZenMode?: boolean;
  viewMode?: boolean;
  activeBackground?: WhiteboardBackground;
  teacherPipSize?: 'sm' | 'md' | 'lg';
  teacherPipCorner?: 'br' | 'tr' | 'bl' | 'tl';
  cursorX?: number;
  cursorY?: number;
  cursorDown?: boolean;
  overlays?: TeacherPresenceOverlays;
  updatedAt?: number;
}

function stripUndefinedDeep<T>(input: T): T {
  if (input === null || input === undefined) return null as unknown as T;
  if (typeof input === 'number') return (Number.isFinite(input) ? input : 0) as unknown as T;
  if (typeof input !== 'object') return input;
  if (Array.isArray(input)) {
    return input.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(input as Record<string, any>)) {
    if (v === undefined) continue;
    out[k] = stripUndefinedDeep(v);
  }
  return out as T;
}

export function getActiveToolLabel(toolName?: string, eraserMode?: string): string {
  const t = (toolName || 'pen').trim();
  const low = t.toLowerCase();
  if (low === 'eraser') return eraserMode === 'pixel' ? 'Pixel Eraser' : 'Stroke Eraser';
  if (low === 'areaeraser') return 'Area Eraser';
  if (low === 'select') return 'Select Lasso';
  if (low === 'pan' || low === 'hand') return 'Pan Board';
  if (low === 'highlighter') return 'Highlighter';
  if (low === 'calligraphy') return 'Calligraphy';
  if (low === 'finepen') return 'Fine Pen';
  if (low === 'thickpen') return 'Thick Marker';
  if (low === 'dashedline') return 'Dashed Line';
  if (low === 'doublearrow') return 'Double Arrow';
  if (low === 'rect') return 'Rectangle';
  if (low === 'laser') return 'Laser Pointer';
  if (low === 'note') return 'Sticky Note';
  if (low === 'eyedropper') return 'Color Picker';
  if (low === 'compass') return 'Compass';
  return t.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase()).trim();
}

export interface WhiteboardCompositeSource {
  bgCanvas: HTMLCanvasElement | null;
  inkCanvas: HTMLCanvasElement | null;
  activeCanvas: HTMLCanvasElement | null;
  background: WhiteboardBackground;
  customBgColor?: string;
  elements: WhiteboardElement[];
  zoom: number;
  pan: { x: number; y: number };
  pageIndex: number;
  totalPages: number;
  saveState: 'saved' | 'saving' | 'error';
  hasUndo: boolean;
  hasRedo: boolean;
  splitDivider?: { show: boolean; pct: number };
}

export interface LiveWhiteboardProps {
  classId: string;
  subject?: string;
  isTeacher: boolean;
  chromeVisible?: boolean;
  forceRotated?: boolean;
  classResources?: BoardClassResource[];
  onBoardTextChange?: (summary: string) => void;
  onSendBoardNotes?: (payload: {
    imageUrl: string;
    pageTitle: string;
    textSummary: string;
    pageCount: number;
  }) => Promise<void> | void;
  onCanvasReady?: (
    canvas: HTMLCanvasElement | null,
    background: WhiteboardBackground,
    customBgColor?: string,
    composite?: WhiteboardCompositeSource
  ) => void;
  onBoardStateSnapshot?: (snap: {
    pages: WhiteboardPage[];
    activePageIndex: number;
    zoom: number;
    pan: { x: number; y: number };
  }) => void;
  onTeacherPresenceChange?: (presence: TeacherPresencePayload) => void;
  onBroadcastPresence?: (presence: TeacherPresencePayload, unreliable?: boolean) => void;
  incomingPresence?: TeacherPresencePayload | null;
  onBroadcastBoardSync?: (payload: WhiteboardSyncPayload, opts?: { unreliable?: boolean }) => void;
  incomingBoardSync?: WhiteboardSyncPayload | null;
  externalActivePanel?: string | null;
  teacherPipSize?: 'sm' | 'md' | 'lg';
  teacherPipCorner?: 'br' | 'tr' | 'bl' | 'tl';
  sessionToken?: string | null;
  actorRole?: string | null;
}

export type WhiteboardSyncPayload =
  | {
      kind: 'live_stroke';
      pageIndex: number;
      element: WhiteboardElement;
      ts: number;
    }
  | {
      kind: 'stroke';
      pageIndex: number;
      elements: WhiteboardElement[];
      ts: number;
    }
  | {
      kind: 'state';
      pages: WhiteboardPage[];
      activePageIndex: number;
      ts: number;
    };

const MAX_PAGES = 30;
const COLORS = [
  '#0f172a', '#475569', '#ffffff', '#ef4444',
  '#dc2626', '#f97316', '#f59e0b', '#facc15',
  '#84cc16', '#10b981', '#059669', '#06b6d4',
  '#2563eb', '#4f46e5', '#7c3aed', '#ec4899',
];
const NOTE_COLORS = ['#fef08a', '#bae6fd', '#bbf7d0', '#fecdd3'];
const EQUATION_SYMBOLS = [
  '∫', '∑', '√', 'π', 'θ', 'Δ', 'λ', 'α', 'β', 'ω', 'μ', 'σ',
  '±', '×', '÷', '≤', '≥', '≠', '≈', '∞', '→', '⇌', '⇒',
  '∈', '∪', '∩', '∠', '°', '⊥', '∥', '²', '³', '½', '¼',
];
const BACKGROUNDS: Array<{ id: WhiteboardBackground; label: string; previewClass: string }> = [
  { id: 'blank', label: 'Blank', previewClass: 'bg-white' },
  { id: 'grid', label: 'Grid', previewClass: 'bg-slate-50 border-slate-300' },
  { id: 'graph', label: 'Graph', previewClass: 'bg-blue-50 border-blue-300' },
  { id: 'coordinate', label: 'Coord', previewClass: 'bg-sky-50 border-sky-300' },
  { id: 'dotted', label: 'Dots', previewClass: 'bg-slate-50 border-slate-300' },
  { id: 'ruled', label: 'Ruled', previewClass: 'bg-amber-50/70 border-blue-200' },
  { id: 'sepia', label: 'Sepia', previewClass: 'bg-[#f6eedb] border-amber-300' },
  { id: 'isometric', label: 'Iso', previewClass: 'bg-slate-50 border-cyan-300' },
  { id: 'greenboard', label: 'Green', previewClass: 'bg-[#124532] border-emerald-500' },
  { id: 'chalk', label: 'Chalk', previewClass: 'bg-[#14241e] border-emerald-700' },
  { id: 'blackboard', label: 'Black', previewClass: 'bg-[#0b0f17] border-slate-700' },
];

const LASER_COLORS = ['#f43f5e', '#06b6d4', '#84cc16', '#f59e0b'];
type SymmetryMode = 'off' | 'h' | 'v' | '4way';
type LaserStyle = 'dot' | 'trail' | 'ring' | 'arrow';
type StrokeStyleType = 'solid' | 'dashed' | 'dotted' | 'spray' | 'rainbow';
type FillStyleType = 'none' | 'tint' | 'solid';

type StyleGroupKey =
  | 'pen'
  | 'pencil'
  | 'calligraphy'
  | 'highlighter'
  | 'eraser'
  | 'shapes'
  | 'compass'
  | 'text'
  | 'note'
  | 'laser';

interface ToolStyle {
  width: number;
  opacity: number; // 0.1 to 1
  color: string;
}

const DEFAULT_TOOL_STYLES: Record<StyleGroupKey, ToolStyle> = {
  pen: { width: 4, opacity: 1, color: '#0f172a' },
  pencil: { width: 2.5, opacity: 0.72, color: '#334155' },
  calligraphy: { width: 8, opacity: 0.95, color: '#1e1b4b' },
  highlighter: { width: 16, opacity: 0.34, color: '#facc15' },
  eraser: { width: 24, opacity: 1, color: '#ef4444' },
  shapes: { width: 3.5, opacity: 1, color: '#2563eb' },
  compass: { width: 2.5, opacity: 1, color: '#059669' },
  text: { width: 22, opacity: 1, color: '#0f172a' },
  note: { width: 16, opacity: 1, color: '#0f172a' },
  laser: { width: 12, opacity: 1, color: '#f43f5e' },
};

const SLIDER_BOUNDS: Record<StyleGroupKey, { min: number; max: number; step: number; label: string; unit: string }> = {
  pen: { min: 1, max: 20, step: 0.5, label: 'Size', unit: 'px' },
  pencil: { min: 1, max: 14, step: 0.5, label: 'Size', unit: 'px' },
  calligraphy: { min: 3, max: 26, step: 0.5, label: 'Nib', unit: 'px' },
  highlighter: { min: 6, max: 40, step: 1, label: 'Width', unit: 'px' },
  eraser: { min: 8, max: 72, step: 2, label: 'Eraser', unit: 'px' },
  shapes: { min: 1, max: 18, step: 0.5, label: 'Stroke', unit: 'px' },
  compass: { min: 1, max: 12, step: 0.5, label: 'Stroke', unit: 'px' },
  text: { min: 12, max: 56, step: 1, label: 'Font', unit: 'px' },
  note: { min: 12, max: 30, step: 1, label: 'Text', unit: 'px' },
  laser: { min: 6, max: 24, step: 1, label: 'Glow', unit: 'px' },
};

// Crisp SVG icon for Right Triangle (90° symbol)
const RightTriangleIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d="M5 4v16h15L5 4z" />
    <path d="M5 16h4v4" />
  </svg>
);

// Crisp SVG icon for Dashed Line
const DashedLineIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" className={className}>
    <line x1="4" y1="19" x2="7.5" y2="15.5" />
    <line x1="10.5" y1="12.5" x2="13.5" y2="9.5" />
    <line x1="16.5" y1="6.5" x2="20" y2="3" />
  </svg>
);

type ShapeVariant =
  | 'line'
  | 'dashedLine'
  | 'arrow'
  | 'doubleArrow'
  | 'rect'
  | 'circle'
  | 'triangle'
  | 'rightTriangle'
  | 'diamond'
  | 'pentagon'
  | 'hexagon'
  | 'star'
  | 'cube'
  | 'cylinder'
  | 'parabola'
  | 'sineWave'
  | 'parallelLines'
  | 'axes';

const SHAPE_TOOLS: Array<{ id: ShapeVariant; label: string; icon: React.ReactNode }> = [
  { id: 'line', label: 'Line', icon: <Minus className="w-4 h-4 -rotate-45" /> },
  { id: 'dashedLine', label: 'Dashed', icon: <DashedLineIcon className="w-4 h-4" /> },
  { id: 'arrow', label: 'Arrow', icon: <ArrowUpRight className="w-4 h-4" /> },
  { id: 'doubleArrow', label: '2-Way', icon: <MoveHorizontal className="w-4 h-4" /> },
  { id: 'parallelLines', label: 'Parallel', icon: <Equal className="w-4 h-4" /> },
  { id: 'rect', label: 'Rect', icon: <Square className="w-4 h-4" /> },
  { id: 'circle', label: 'Circle', icon: <Circle className="w-4 h-4" /> },
  { id: 'triangle', label: 'Triangle', icon: <Triangle className="w-4 h-4" /> },
  { id: 'rightTriangle', label: 'Right Δ', icon: <RightTriangleIcon className="w-4 h-4" /> },
  { id: 'diamond', label: 'Diamond', icon: <Diamond className="w-4 h-4" /> },
  { id: 'pentagon', label: 'Pentagon', icon: <Pentagon className="w-4 h-4" /> },
  { id: 'hexagon', label: 'Hexagon', icon: <Hexagon className="w-4 h-4" /> },
  { id: 'star', label: 'Star', icon: <Star className="w-4 h-4" /> },
  { id: 'cube', label: 'Cube 3D', icon: <Box className="w-4 h-4" /> },
  { id: 'cylinder', label: 'Cylinder', icon: <Cylinder className="w-4 h-4" /> },
  { id: 'parabola', label: 'Parabola', icon: <span className="text-xs font-black leading-none">∪</span> },
  { id: 'sineWave', label: 'Wave', icon: <Waves className="w-4 h-4" /> },
  { id: 'axes', label: 'XY Axes', icon: <Axis3d className="w-4 h-4" /> },
];

const SHAPE_SET = new Set<WhiteboardTool>([
  ...SHAPE_TOOLS.map((s) => s.id),
  ...(Array.from(EXTENDED_GEOMETRY_SET) as WhiteboardTool[]),
]);

const STROKE_TOOLS_SET = new Set<string>([
  'pen', 'pencil', 'calligraphy', 'fountain', 'finePen', 'thickPen',
  'marker', 'brush', 'magicPen', 'shapePen', 'highlighter', 'eraser',
]);

function getStyleGroupForTool(t: WhiteboardTool): StyleGroupKey {
  if (t === 'pen' || t === 'finePen' || t === 'thickPen' || t === 'magicPen' || t === 'shapePen') return 'pen';
  if (t === 'pencil') return 'pencil';
  if (t === 'calligraphy' || t === 'fountain') return 'calligraphy';
  if (t === 'highlighter' || t === 'marker' || t === 'brush') return 'highlighter';
  if (t === 'eraser' || t === 'areaEraser') return 'eraser';
  if (t === 'compass') return 'compass';
  if (t === 'laser') return 'laser';
  if (SHAPE_SET.has(t)) return 'shapes';
  if (t === 'text') return 'text';
  if (t === 'note') return 'note';
  return 'pen';
}

const CLOSED_FILLABLE_SHAPES = new Set<string>([
  'rect',
  'circle',
  'triangle',
  'rightTriangle',
  'diamond',
  'pentagon',
  'hexagon',
  'star',
  'cylinder',
]);

/** Ray-casting point-in-polygon check for freehand lasso selection. */
function pointInPolygon(pt: WhiteboardPoint, poly: WhiteboardPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, yi = poly[i].y;
    const xj = poly[j].x, yj = poly[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi || 1e-6) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/** Check whether an element falls inside or intersects a drawn lasso region. */
function doesElementMatchLasso(
  el: WhiteboardElement,
  poly: WhiteboardPoint[],
  lassoBox: BBox
): boolean {
  if (el.tool === 'eraser' || el.tool === 'areaEraser' || el.hidden || el.locked) return false;
  const box = getElementBounds(el);
  if (!box) return false;
  // Fast bounding-box rejection
  if (box.x2 < lassoBox.x1 || box.x1 > lassoBox.x2 || box.y2 < lassoBox.y1 || box.y1 > lassoBox.y2) {
    return false;
  }
  // Sample points along freehand strokes or check corners & center for shapes/text/images
  if (el.points && el.points.length > 0) {
    const step = Math.max(1, Math.floor(el.points.length / 24));
    let hits = 0;
    let total = 0;
    for (let i = 0; i < el.points.length; i += step) {
      total++;
      if (pointInPolygon(el.points[i], poly)) hits++;
    }
    return hits > 0 && hits / Math.max(1, total) >= 0.15;
  }
  const cx = (box.x1 + box.x2) / 2;
  const cy = (box.y1 + box.y2) / 2;
  const probes: WhiteboardPoint[] = [
    { x: cx, y: cy },
    { x: box.x1, y: box.y1 },
    { x: box.x2, y: box.y1 },
    { x: box.x1, y: box.y2 },
    { x: box.x2, y: box.y2 },
  ];
  return probes.some((p) => pointInPolygon(p, poly));
}

function getUnionBounds(els: WhiteboardElement[]): BBox | null {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  let found = false;
  for (const el of els) {
    const b = getElementBounds(el);
    if (!b) continue;
    found = true;
    if (b.x1 < x1) x1 = b.x1;
    if (b.y1 < y1) y1 = b.y1;
    if (b.x2 > x2) x2 = b.x2;
    if (b.y2 > y2) y2 = b.y2;
  }
  return found ? { x1, y1, x2, y2 } : null;
}

function createEmptyPage(index: number, background: WhiteboardBackground = 'grid', title?: string): WhiteboardPage {
  return {
    id: `page_${Date.now()}_${index}_${Math.random().toString(36).slice(2, 5)}`,
    title: title || `Page ${index}`,
    background,
    elements: [],
  };
}

interface BBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function getElementBounds(el: WhiteboardElement): BBox | null {
  if (
    (el.tool === 'pen' || el.tool === 'pencil' || el.tool === 'calligraphy' || el.tool === 'highlighter' || el.tool === 'eraser') &&
    el.points &&
    el.points.length > 0
  ) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of el.points) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    const pad = Math.max(6, el.width * 0.6);
    return { x1: minX - pad, y1: minY - pad, x2: maxX + pad, y2: maxY + pad };
  }
  if (el.tool === 'compass' && el.x1 !== undefined && el.y1 !== undefined && el.x2 !== undefined && el.y2 !== undefined) {
    const r = Math.hypot(el.x2 - el.x1, el.y2 - el.y1);
    return { x1: el.x1 - r, y1: el.y1 - r, x2: el.x1 + r, y2: el.y1 + r };
  }
  if (el.tool === 'text' && el.text && el.x1 !== undefined && el.y1 !== undefined) {
    const size = el.fontSize || 22;
    const lines = el.text.split('\n');
    const maxLen = Math.max(4, ...lines.map((l) => l.length));
    const estW = maxLen * size * 0.58 + 10;
    const estH = lines.length * (size * 1.3) + 6;
    return { x1: el.x1, y1: el.y1, x2: el.x1 + estW, y2: el.y1 + estH };
  }
  if (el.tool === 'note' && el.text && el.x1 !== undefined && el.y1 !== undefined) {
    const size = el.fontSize || 16;
    const lines = el.text.split('\n');
    const maxLen = Math.max(10, ...lines.map((l) => l.length));
    const boxW = Math.min(340, Math.max(148, maxLen * size * 0.6 + 28));
    const boxH = lines.length * (size * 1.35) + 24;
    return { x1: el.x1, y1: el.y1, x2: el.x1 + boxW, y2: el.y1 + boxH };
  }
  if (el.x1 !== undefined && el.y1 !== undefined && el.x2 !== undefined && el.y2 !== undefined) {
    return {
      x1: Math.min(el.x1, el.x2),
      y1: Math.min(el.y1, el.y2),
      x2: Math.max(el.x1, el.x2),
      y2: Math.max(el.y1, el.y2),
    };
  }
  return null;
}

function distPointToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function hitTestElement(el: WhiteboardElement, pt: WhiteboardPoint, tolerance = 10): boolean {
  if (el.tool === 'eraser') return false;
  if (el.points && el.points.length > 0) {
    const hitTol = Math.max(tolerance, el.width * 0.9);
    if (el.points.length === 1) {
      return Math.hypot(pt.x - el.points[0].x, pt.y - el.points[0].y) <= hitTol;
    }
    for (let i = 0; i < el.points.length - 1; i++) {
      if (distPointToSegment(pt.x, pt.y, el.points[i].x, el.points[i].y, el.points[i + 1].x, el.points[i + 1].y) <= hitTol) {
        return true;
      }
    }
    return false;
  }
  if (
    (el.tool === 'line' || el.tool === 'dashedLine' || el.tool === 'arrow' || el.tool === 'doubleArrow') &&
    el.x1 !== undefined && el.y1 !== undefined && el.x2 !== undefined && el.y2 !== undefined
  ) {
    return distPointToSegment(pt.x, pt.y, el.x1, el.y1, el.x2, el.y2) <= Math.max(tolerance, el.width + 6);
  }
  const b = getElementBounds(el);
  if (!b) return false;
  return (
    pt.x >= b.x1 - tolerance &&
    pt.x <= b.x2 + tolerance &&
    pt.y >= b.y1 - tolerance &&
    pt.y <= b.y2 + tolerance
  );
}

function translateElement(el: WhiteboardElement, dx: number, dy: number): WhiteboardElement {
  if (el.points) {
    return {
      ...el,
      points: el.points.map((p) => ({ x: Math.round((p.x + dx) * 10) / 10, y: Math.round((p.y + dy) * 10) / 10 })),
    };
  }
  return {
    ...el,
    x1: el.x1 !== undefined ? Math.round((el.x1 + dx) * 10) / 10 : undefined,
    y1: el.y1 !== undefined ? Math.round((el.y1 + dy) * 10) / 10 : undefined,
    x2: el.x2 !== undefined ? Math.round((el.x2 + dx) * 10) / 10 : undefined,
    y2: el.y2 !== undefined ? Math.round((el.y2 + dy) * 10) / 10 : undefined,
  };
}

function resizeElementFromBounds(
  orig: WhiteboardElement,
  origBox: BBox,
  newBox: BBox
): WhiteboardElement {
  const ow = Math.max(12, origBox.x2 - origBox.x1);
  const oh = Math.max(12, origBox.y2 - origBox.y1);
  const nw = Math.max(20, newBox.x2 - newBox.x1);
  const nh = Math.max(20, newBox.y2 - newBox.y1);
  const sx = nw / ow;
  const sy = nh / oh;

  if (orig.points && orig.points.length > 0) {
    return {
      ...orig,
      points: orig.points.map((p) => ({
        x: Math.round((newBox.x1 + (p.x - origBox.x1) * sx) * 10) / 10,
        y: Math.round((newBox.y1 + (p.y - origBox.y1) * sy) * 10) / 10,
      })),
    };
  }

  if (orig.tool === 'text' || orig.tool === 'note') {
    const scaleAvg = (sx + sy) / 2;
    const baseSize = orig.fontSize || (orig.tool === 'note' ? 16 : 22);
    return {
      ...orig,
      x1: Math.round(newBox.x1 * 10) / 10,
      y1: Math.round(newBox.y1 * 10) / 10,
      fontSize: Math.max(10, Math.min(96, Math.round(baseSize * scaleAvg))),
    };
  }

  return {
    ...orig,
    x1: Math.round(newBox.x1 * 10) / 10,
    y1: Math.round(newBox.y1 * 10) / 10,
    x2: Math.round(newBox.x2 * 10) / 10,
    y2: Math.round(newBox.y2 * 10) / 10,
  };
}

export function drawBackgroundOnContext(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  bg: WhiteboardBackground,
  customBgColor?: string
) {
  if (bg === 'custom' && customBgColor) {
    ctx.fillStyle = customBgColor;
    ctx.fillRect(0, 0, width, height);
    return;
  }
  if (bg === 'coordinate') {
    ctx.fillStyle = '#f8fbff';
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = 'rgba(59,130,246,0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= width; x += 28) { ctx.moveTo(x, 0); ctx.lineTo(x, height); }
    for (let y = 0; y <= height; y += 28) { ctx.moveTo(0, y); ctx.lineTo(width, y); }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(15,23,42,0.5)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, height / 2); ctx.lineTo(width, height / 2);
    ctx.moveTo(width / 2, 0); ctx.lineTo(width / 2, height);
    ctx.stroke();
    return;
  }
  if (bg === 'grid') {
    ctx.fillStyle = '#fcfdff';
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = 'rgba(148,163,184,0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= width; x += 28) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    for (let y = 0; y <= height; y += 28) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();
  } else if (bg === 'graph') {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = 'rgba(59,130,246,0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= width; x += 20) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    for (let y = 0; y <= height; y += 20) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(59,130,246,0.32)';
    ctx.beginPath();
    for (let x = 0; x <= width; x += 100) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    for (let y = 0; y <= height; y += 100) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();
  } else if (bg === 'ruled') {
    ctx.fillStyle = '#fffef9';
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = 'rgba(59,130,246,0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let y = 34; y <= height; y += 34) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();
  } else if (bg === 'dotted') {
    ctx.fillStyle = '#fcfdff';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = 'rgba(100,116,139,0.34)';
    for (let x = 24; x < width; x += 28) {
      for (let y = 24; y < height; y += 28) {
        ctx.beginPath();
        ctx.arc(x, y, 1.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (bg === 'isometric') {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = 'rgba(14,116,144,0.16)';
    ctx.lineWidth = 1;
    const step = 34;
    ctx.beginPath();
    for (let x = -height; x <= width + height; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x + height * 0.577, height);
      ctx.moveTo(x, 0);
      ctx.lineTo(x - height * 0.577, height);
    }
    for (let y = 0; y <= height; y += step * 0.866) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();
  } else if (bg === 'greenboard') {
    ctx.fillStyle = '#124532';
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= width; x += 48) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    for (let y = 0; y <= height; y += 48) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();
  } else if (bg === 'chalk') {
    ctx.fillStyle = '#14241e';
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let y = 38; y <= height; y += 38) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();
  } else if (bg === 'blackboard') {
    ctx.fillStyle = '#0b0f17';
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = 'rgba(255,255,255,0.04)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= width; x += 48) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    for (let y = 0; y <= height; y += 48) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();
  } else if (bg === 'sepia') {
    ctx.fillStyle = '#f6eedb';
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = 'rgba(180,130,60,0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let y = 34; y <= height; y += 34) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();
  } else {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
  }
}

function drawSmoothStroke(ctx: CanvasRenderingContext2D, points: WhiteboardPoint[]) {
  if (points.length === 0) return;
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  if (points.length === 1) {
    ctx.lineTo(points[0].x + 0.5, points[0].y + 0.5);
  } else if (points.length === 2) {
    ctx.lineTo(points[1].x, points[1].y);
  } else {
    for (let i = 1; i < points.length - 1; i++) {
      const midX = (points[i].x + points[i + 1].x) / 2;
      const midY = (points[i].y + points[i + 1].y) / 2;
      ctx.quadraticCurveTo(points[i].x, points[i].y, midX, midY);
    }
    const last = points[points.length - 1];
    ctx.lineTo(last.x, last.y);
  }
  ctx.stroke();
}

function drawArrowHead(
  ctx: CanvasRenderingContext2D,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  headLen: number
) {
  const angle = Math.atan2(toY - fromY, toX - fromX);
  ctx.beginPath();
  ctx.moveTo(toX, toY);
  ctx.lineTo(toX - headLen * Math.cos(angle - Math.PI / 6), toY - headLen * Math.sin(angle - Math.PI / 6));
  ctx.lineTo(toX - headLen * Math.cos(angle + Math.PI / 6), toY - headLen * Math.sin(angle + Math.PI / 6));
  ctx.closePath();
  ctx.fill();
}

function drawCalligraphyStroke(
  ctx: CanvasRenderingContext2D,
  points: WhiteboardPoint[],
  nibWidth: number
) {
  if (points.length === 0) return;
  const angle = -Math.PI / 4; // 45-degree flat fountain nib
  const dx = (Math.cos(angle) * nibWidth) / 2;
  const dy = (Math.sin(angle) * nibWidth) / 2;

  ctx.beginPath();
  ctx.moveTo(points[0].x - dx, points[0].y - dy);
  for (let i = 1; i < points.length; i++) {
    ctx.lineTo(points[i].x - dx, points[i].y - dy);
  }
  for (let i = points.length - 1; i >= 0; i--) {
    ctx.lineTo(points[i].x + dx, points[i].y + dy);
  }
  ctx.closePath();
  ctx.fill();
}

function applyShapeFill(
  ctx: CanvasRenderingContext2D,
  el: WhiteboardElement,
  customOpacity: number | undefined
) {
  const mode = el.fillStyle || (el.filled || el.fillColor ? 'solid' : 'none');
  if (mode === 'none') return;
  ctx.save();
  ctx.globalAlpha =
    mode === 'solid'
      ? customOpacity ?? (el.fillColor ? 0.9 : 0.85)
      : (customOpacity ?? 1) * 0.25;
  ctx.fillStyle = el.fillColor || el.color;
  ctx.fill();
  ctx.restore();
}

function drawPolygonPath(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  sides: number
) {
  const cx = (x1 + x2) / 2;
  const cy = (y1 + y2) / 2;
  const rx = Math.abs(x2 - x1) / 2;
  const ry = Math.abs(y2 - y1) / 2;
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / sides;
    const px = cx + Math.cos(a) * rx;
    const py = cy + Math.sin(a) * ry;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

export function drawElement(ctx: CanvasRenderingContext2D, el: WhiteboardElement) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Apply element Flip / Rotation around its center
  if (el.flipX || el.flipY || el.rotation) {
    const box = getElementBounds(el);
    if (box) {
      const cx = (box.x1 + box.x2) / 2;
      const cy = (box.y1 + box.y2) / 2;
      ctx.translate(cx, cy);
      if (el.rotation) ctx.rotate((el.rotation * Math.PI) / 180);
      if (el.flipX || el.flipY) ctx.scale(el.flipX ? -1 : 1, el.flipY ? -1 : 1);
      ctx.translate(-cx, -cy);
    }
  }

  const customOpacity =
    typeof el.opacity === 'number' ? Math.max(0.08, Math.min(1, el.opacity)) : undefined;

  if (el.tool === 'highlighter') {
    ctx.globalAlpha = customOpacity ?? 0.34;
    ctx.strokeStyle = el.color;
    ctx.lineWidth = Math.max(6, el.width);
  } else if (el.tool === 'marker') {
    ctx.globalAlpha = customOpacity ?? 0.88;
    ctx.strokeStyle = el.color;
    ctx.lineWidth = Math.max(6, el.width * 1.4);
  } else if (el.tool === 'brush') {
    ctx.globalAlpha = customOpacity ?? 0.82;
    ctx.strokeStyle = el.color;
    ctx.lineWidth = Math.max(8, el.width * 1.8);
  } else if (el.tool === 'finePen') {
    ctx.globalAlpha = customOpacity ?? 1;
    ctx.strokeStyle = el.color;
    ctx.lineWidth = Math.max(1, Math.min(2.2, el.width * 0.55));
  } else if (el.tool === 'thickPen') {
    ctx.globalAlpha = customOpacity ?? 1;
    ctx.strokeStyle = el.color;
    ctx.lineWidth = Math.max(6, el.width * 1.6);
  } else if (el.tool === 'eraser') {
    ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = 'rgba(0,0,0,1)';
    ctx.lineWidth = Math.max(8, el.width);
  } else if (el.tool === 'pencil') {
    ctx.globalAlpha = customOpacity ?? 0.72;
    ctx.strokeStyle = el.color;
    ctx.lineWidth = Math.max(1, el.width);
  } else {
    ctx.globalAlpha = customOpacity ?? 1;
    ctx.strokeStyle = el.color;
    ctx.fillStyle = el.color;
    ctx.lineWidth = el.width;
  }

  // Optional stroke gradient
  if (el.strokeGradient && el.tool !== 'eraser' && el.points && el.points.length > 1) {
    const p0 = el.points[0];
    const pN = el.points[el.points.length - 1];
    const grad = ctx.createLinearGradient(p0.x, p0.y, pN.x, pN.y);
    grad.addColorStop(0, el.color);
    grad.addColorStop(1, el.strokeGradient);
    ctx.strokeStyle = grad;
  }

  if (el.tool !== 'eraser' && el.strokeStyle === 'dashed') {
    ctx.setLineDash([Math.max(8, el.width * 2.8), Math.max(6, el.width * 2)]);
  } else if (el.tool !== 'eraser' && el.strokeStyle === 'dotted') {
    ctx.setLineDash([1.5, Math.max(6, el.width * 2.2)]);
  }

  if (el.tool === 'areaEraser' && el.x1 !== undefined && el.y1 !== undefined && el.x2 !== undefined && el.y2 !== undefined) {
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = 'rgba(0,0,0,1)';
    ctx.fillRect(Math.min(el.x1, el.x2), Math.min(el.y1, el.y2), Math.abs(el.x2 - el.x1), Math.abs(el.y2 - el.y1));
    ctx.restore();
  } else if ((el.tool === 'calligraphy' || el.tool === 'fountain') && el.points && el.points.length > 0) {
    drawCalligraphyStroke(ctx, el.points, Math.max(2.5, el.tool === 'fountain' ? el.width * 0.8 : el.width));
  } else if (STROKE_TOOLS_SET.has(el.tool) && el.points && el.points.length > 0) {
    if (el.tool !== 'eraser' && el.strokeStyle === 'rainbow' && el.points.length > 1) {
      for (let i = 1; i < el.points.length; i++) {
        ctx.strokeStyle = `hsl(${(i * 9) % 360}, 92%, 52%)`;
        ctx.beginPath();
        ctx.moveTo(el.points[i - 1].x, el.points[i - 1].y);
        ctx.lineTo(el.points[i].x, el.points[i].y);
        ctx.stroke();
      }
    } else if (el.tool !== 'eraser' && el.strokeStyle === 'spray') {
      ctx.fillStyle = el.color;
      const spread = Math.max(6, el.width * 2.2);
      for (let i = 0; i < el.points.length; i++) {
        const p = el.points[i];
        // Deterministic spray dots so strokes never flicker on redraw
        for (let k = 0; k < 7; k++) {
          const seed = Math.sin((i + 1) * 12.9898 + (k + 1) * 78.233) * 43758.5453;
          const r1 = seed - Math.floor(seed);
          const seed2 = Math.sin((i + 1) * 39.3468 + (k + 1) * 11.135) * 24634.6345;
          const r2 = seed2 - Math.floor(seed2);
          const ang = r1 * Math.PI * 2;
          const rad = r2 * spread;
          ctx.fillRect(p.x + Math.cos(ang) * rad, p.y + Math.sin(ang) * rad, 1.8, 1.8);
        }
      }
    } else {
      drawSmoothStroke(ctx, el.points);
    }
  } else if (
    el.tool === 'pentagon' &&
    el.x1 !== undefined && el.y1 !== undefined && el.x2 !== undefined && el.y2 !== undefined
  ) {
    drawPolygonPath(ctx, el.x1, el.y1, el.x2, el.y2, 5);
    applyShapeFill(ctx, el, customOpacity);
    ctx.stroke();
  } else if (
    el.tool === 'hexagon' &&
    el.x1 !== undefined && el.y1 !== undefined && el.x2 !== undefined && el.y2 !== undefined
  ) {
    drawPolygonPath(ctx, el.x1, el.y1, el.x2, el.y2, 6);
    applyShapeFill(ctx, el, customOpacity);
    ctx.stroke();
  } else if (
    el.tool === 'star' &&
    el.x1 !== undefined && el.y1 !== undefined && el.x2 !== undefined && el.y2 !== undefined
  ) {
    const cx = (el.x1 + el.x2) / 2;
    const cy = (el.y1 + el.y2) / 2;
    const rx = Math.abs(el.x2 - el.x1) / 2;
    const ry = Math.abs(el.y2 - el.y1) / 2;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const scale = i % 2 === 0 ? 1 : 0.42;
      const px = cx + Math.cos(a) * rx * scale;
      const py = cy + Math.sin(a) * ry * scale;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    applyShapeFill(ctx, el, customOpacity);
    ctx.stroke();
  } else if (
    el.tool === 'cube' &&
    el.x1 !== undefined && el.y1 !== undefined && el.x2 !== undefined && el.y2 !== undefined
  ) {
    const minX = Math.min(el.x1, el.x2);
    const maxX = Math.max(el.x1, el.x2);
    const minY = Math.min(el.y1, el.y2);
    const maxY = Math.max(el.y1, el.y2);
    const dx = (maxX - minX) * 0.25;
    const dy = (maxY - minY) * 0.25;
    const fw = maxX - minX - dx;
    const fh = maxY - minY - dy;
    ctx.strokeRect(minX, minY + dy, fw, fh);
    ctx.strokeRect(minX + dx, minY, fw, fh);
    ctx.beginPath();
    ctx.moveTo(minX, minY + dy); ctx.lineTo(minX + dx, minY);
    ctx.moveTo(minX + fw, minY + dy); ctx.lineTo(maxX, minY);
    ctx.moveTo(minX, maxY); ctx.lineTo(minX + dx, minY + fh);
    ctx.moveTo(minX + fw, maxY); ctx.lineTo(maxX, minY + fh);
    ctx.stroke();
  } else if (
    el.tool === 'cylinder' &&
    el.x1 !== undefined && el.y1 !== undefined && el.x2 !== undefined && el.y2 !== undefined
  ) {
    const minX = Math.min(el.x1, el.x2);
    const maxX = Math.max(el.x1, el.x2);
    const minY = Math.min(el.y1, el.y2);
    const maxY = Math.max(el.y1, el.y2);
    const cx = (minX + maxX) / 2;
    const rx = Math.max(2, (maxX - minX) / 2);
    const ry = Math.max(4, Math.min(24, (maxY - minY) * 0.16));
    ctx.beginPath();
    ctx.ellipse(cx, minY + ry, rx, ry, 0, 0, Math.PI * 2);
    applyShapeFill(ctx, el, customOpacity);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(minX, minY + ry);
    ctx.lineTo(minX, maxY - ry);
    ctx.moveTo(maxX, minY + ry);
    ctx.lineTo(maxX, maxY - ry);
    ctx.ellipse(cx, maxY - ry, rx, ry, 0, 0, Math.PI);
    ctx.stroke();
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.ellipse(cx, maxY - ry, rx, ry, 0, Math.PI, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  } else if (
    el.tool === 'parabola' &&
    el.x1 !== undefined && el.y1 !== undefined && el.x2 !== undefined && el.y2 !== undefined
  ) {
    const minX = Math.min(el.x1, el.x2);
    const maxX = Math.max(el.x1, el.x2);
    const minY = Math.min(el.y1, el.y2);
    const maxY = Math.max(el.y1, el.y2);
    const midX = (minX + maxX) / 2;
    ctx.beginPath();
    ctx.moveTo(minX, minY);
    ctx.quadraticCurveTo(midX, maxY + (maxY - minY) * 0.9, maxX, minY);
    ctx.stroke();
  } else if (
    el.tool === 'sineWave' &&
    el.x1 !== undefined && el.y1 !== undefined && el.x2 !== undefined && el.y2 !== undefined
  ) {
    const minX = Math.min(el.x1, el.x2);
    const maxX = Math.max(el.x1, el.x2);
    const midY = (el.y1 + el.y2) / 2;
    const amp = Math.abs(el.y2 - el.y1) / 2;
    const span = Math.max(10, maxX - minX);
    ctx.beginPath();
    for (let i = 0; i <= 60; i++) {
      const t = i / 60;
      const x = minX + t * span;
      const y = midY - Math.sin(t * Math.PI * 4) * amp;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  } else if (
    el.tool === 'parallelLines' &&
    el.x1 !== undefined && el.y1 !== undefined && el.x2 !== undefined && el.y2 !== undefined
  ) {
    const gap = Math.max(16, Math.min(48, Math.abs(el.y2 - el.y1) * 0.6 || 28));
    const headLen = Math.max(9, el.width * 3);
    ctx.beginPath();
    ctx.moveTo(el.x1, el.y1); ctx.lineTo(el.x2, el.y1);
    ctx.moveTo(el.x1, el.y1 + gap); ctx.lineTo(el.x2, el.y1 + gap);
    ctx.stroke();
    drawArrowHead(ctx, el.x1, el.y1, el.x2, el.y1, headLen);
    drawArrowHead(ctx, el.x1, el.y1 + gap, el.x2, el.y1 + gap, headLen);
  } else if (
    el.tool === 'compass' &&
    el.x1 !== undefined && el.y1 !== undefined && el.x2 !== undefined && el.y2 !== undefined
  ) {
    const r = Math.max(2, Math.hypot(el.x2 - el.x1, el.y2 - el.y1));
    ctx.beginPath();
    ctx.arc(el.x1, el.y1, r, 0, Math.PI * 2);
    ctx.stroke();
    // Draw small center pivot dot & crosshair
    ctx.save();
    ctx.fillStyle = el.color;
    ctx.beginPath();
    ctx.arc(el.x1, el.y1, Math.max(2.5, el.width * 0.9), 0, Math.PI * 2);
    ctx.fill();
    ctx.setLineDash([4, 4]);
    ctx.globalAlpha = (customOpacity ?? 1) * 0.45;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(el.x1, el.y1);
    ctx.lineTo(el.x2, el.y2);
    ctx.stroke();
    ctx.restore();
    // Label radius in cm (38px ≈ 1cm matching the interactive ruler!)
    const cmVal = (r / 38).toFixed(1);
    ctx.save();
    ctx.font = '700 11px ui-monospace, monospace';
    ctx.fillStyle = el.color;
    const midX = (el.x1 + el.x2) / 2;
    const midY = (el.y1 + el.y2) / 2 - 8;
    ctx.fillText(`r = ${cmVal} cm`, midX, midY);
    ctx.restore();
  } else if (
    el.tool === 'line' &&
    el.x1 !== undefined && el.y1 !== undefined && el.x2 !== undefined && el.y2 !== undefined
  ) {
    ctx.beginPath();
    ctx.moveTo(el.x1, el.y1);
    ctx.lineTo(el.x2, el.y2);
    ctx.stroke();
  } else if (
    el.tool === 'dashedLine' &&
    el.x1 !== undefined && el.y1 !== undefined && el.x2 !== undefined && el.y2 !== undefined
  ) {
    ctx.setLineDash([Math.max(8, el.width * 3), Math.max(6, el.width * 2.2)]);
    ctx.beginPath();
    ctx.moveTo(el.x1, el.y1);
    ctx.lineTo(el.x2, el.y2);
    ctx.stroke();
  } else if (
    el.tool === 'arrow' &&
    el.x1 !== undefined && el.y1 !== undefined && el.x2 !== undefined && el.y2 !== undefined
  ) {
    const headLen = Math.max(11, el.width * 3.6);
    ctx.beginPath();
    ctx.moveTo(el.x1, el.y1);
    ctx.lineTo(el.x2, el.y2);
    ctx.stroke();
    drawArrowHead(ctx, el.x1, el.y1, el.x2, el.y2, headLen);
  } else if (
    el.tool === 'doubleArrow' &&
    el.x1 !== undefined && el.y1 !== undefined && el.x2 !== undefined && el.y2 !== undefined
  ) {
    const headLen = Math.max(11, el.width * 3.5);
    ctx.beginPath();
    ctx.moveTo(el.x1, el.y1);
    ctx.lineTo(el.x2, el.y2);
    ctx.stroke();
    drawArrowHead(ctx, el.x1, el.y1, el.x2, el.y2, headLen);
    drawArrowHead(ctx, el.x2, el.y2, el.x1, el.y1, headLen);
  } else if (
    el.tool === 'rect' &&
    el.x1 !== undefined && el.y1 !== undefined && el.x2 !== undefined && el.y2 !== undefined
  ) {
    ctx.beginPath();
    ctx.rect(el.x1, el.y1, el.x2 - el.x1, el.y2 - el.y1);
    applyShapeFill(ctx, el, customOpacity);
    ctx.strokeRect(el.x1, el.y1, el.x2 - el.x1, el.y2 - el.y1);
  } else if (
    el.tool === 'circle' &&
    el.x1 !== undefined && el.y1 !== undefined && el.x2 !== undefined && el.y2 !== undefined
  ) {
    const cx = (el.x1 + el.x2) / 2;
    const cy = (el.y1 + el.y2) / 2;
    const rx = Math.abs(el.x2 - el.x1) / 2;
    const ry = Math.abs(el.y2 - el.y1) / 2;
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
    applyShapeFill(ctx, el, customOpacity);
    ctx.stroke();
  } else if (
    el.tool === 'triangle' &&
    el.x1 !== undefined && el.y1 !== undefined && el.x2 !== undefined && el.y2 !== undefined
  ) {
    const midX = (el.x1 + el.x2) / 2;
    ctx.beginPath();
    ctx.moveTo(midX, el.y1);
    ctx.lineTo(el.x2, el.y2);
    ctx.lineTo(el.x1, el.y2);
    ctx.closePath();
    applyShapeFill(ctx, el, customOpacity);
    ctx.stroke();
  } else if (
    el.tool === 'rightTriangle' &&
    el.x1 !== undefined && el.y1 !== undefined && el.x2 !== undefined && el.y2 !== undefined
  ) {
    const minX = Math.min(el.x1, el.x2);
    const maxX = Math.max(el.x1, el.x2);
    const minY = Math.min(el.y1, el.y2);
    const maxY = Math.max(el.y1, el.y2);
    ctx.beginPath();
    ctx.moveTo(minX, minY);
    ctx.lineTo(minX, maxY);
    ctx.lineTo(maxX, maxY);
    ctx.closePath();
    applyShapeFill(ctx, el, customOpacity);
    ctx.stroke();
    const sq = Math.min(14, Math.abs(maxX - minX) * 0.2, Math.abs(maxY - minY) * 0.2);
    if (sq > 4) {
      ctx.beginPath();
      ctx.moveTo(minX, maxY - sq);
      ctx.lineTo(minX + sq, maxY - sq);
      ctx.lineTo(minX + sq, maxY);
      ctx.stroke();
    }
  } else if (
    el.tool === 'diamond' &&
    el.x1 !== undefined && el.y1 !== undefined && el.x2 !== undefined && el.y2 !== undefined
  ) {
    const midX = (el.x1 + el.x2) / 2;
    const midY = (el.y1 + el.y2) / 2;
    ctx.beginPath();
    ctx.moveTo(midX, el.y1);
    ctx.lineTo(el.x2, midY);
    ctx.lineTo(midX, el.y2);
    ctx.lineTo(el.x1, midY);
    ctx.closePath();
    applyShapeFill(ctx, el, customOpacity);
    ctx.stroke();
  } else if (
    el.tool === 'axes' &&
    el.x1 !== undefined && el.y1 !== undefined && el.x2 !== undefined && el.y2 !== undefined
  ) {
    const minX = Math.min(el.x1, el.x2);
    const maxX = Math.max(el.x1, el.x2);
    const minY = Math.min(el.y1, el.y2);
    const maxY = Math.max(el.y1, el.y2);
    const midX = (minX + maxX) / 2;
    const midY = (minY + maxY) / 2;
    const headLen = Math.max(9, el.width * 3);

    ctx.beginPath();
    ctx.moveTo(minX, midY);
    ctx.lineTo(maxX, midY);
    ctx.moveTo(midX, maxY);
    ctx.lineTo(midX, minY);
    ctx.stroke();
    drawArrowHead(ctx, minX, midY, maxX, midY, headLen);
    drawArrowHead(ctx, midX, maxY, midX, minY, headLen);

    const tickStep = Math.max(24, Math.min(48, Math.round((maxX - minX) / 8)));
    ctx.save();
    ctx.lineWidth = Math.max(1, el.width * 0.6);
    ctx.beginPath();
    for (let tx = midX + tickStep; tx < maxX - 12; tx += tickStep) {
      ctx.moveTo(tx, midY - 4);
      ctx.lineTo(tx, midY + 4);
    }
    for (let tx = midX - tickStep; tx > minX + 12; tx -= tickStep) {
      ctx.moveTo(tx, midY - 4);
      ctx.lineTo(tx, midY + 4);
    }
    for (let ty = midY + tickStep; ty < maxY - 12; ty += tickStep) {
      ctx.moveTo(midX - 4, ty);
      ctx.lineTo(midX + 4, ty);
    }
    for (let ty = midY - tickStep; ty > minY + 12; ty -= tickStep) {
      ctx.moveTo(midX - 4, ty);
      ctx.lineTo(midX + 4, ty);
    }
    ctx.stroke();
    ctx.restore();

    ctx.font = '700 13px "Plus Jakarta Sans", sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText('X', maxX + 6, midY);
    ctx.fillText('Y', midX + 8, minY + 4);
    ctx.fillText('O', midX - 14, midY + 12);
  } else if (el.tool === 'text' && el.text && el.x1 !== undefined && el.y1 !== undefined) {
    const size = el.fontSize || 22;
    const weight = el.fontWeight || '600';
    const style = el.fontStyle === 'italic' ? 'italic ' : '';
    ctx.font = `${style}${weight} ${size}px ${el.fontFamily || '"Plus Jakarta Sans", sans-serif'}`;
    ctx.textBaseline = 'top';
    ctx.textAlign = el.textAlign || 'left';
    const lines = el.text.split('\n');
    const maxW = Math.max(20, ...lines.map((l) => ctx.measureText(l).width));
    if (el.textBg) {
      ctx.save();
      ctx.fillStyle = el.textBg;
      const bx = el.textAlign === 'center' ? el.x1 - maxW / 2 - 6 : el.textAlign === 'right' ? el.x1 - maxW - 6 : el.x1 - 6;
      ctx.fillRect(bx, el.y1 - 4, maxW + 12, lines.length * (size * (el.lineSpacing || 1.28)) + 8);
      ctx.restore();
    }
    lines.forEach((line, idx) => {
      const ly = el.y1! + idx * (size * (el.lineSpacing || 1.28));
      ctx.fillText(line, el.x1!, ly);
      if (el.textUnderline) {
        const lw = ctx.measureText(line).width;
        const ux = el.textAlign === 'center' ? el.x1! - lw / 2 : el.textAlign === 'right' ? el.x1! - lw : el.x1!;
        ctx.beginPath();
        ctx.lineWidth = Math.max(1.5, size * 0.06);
        ctx.moveTo(ux, ly + size * 1.05);
        ctx.lineTo(ux + lw, ly + size * 1.05);
        ctx.stroke();
      }
    });
    ctx.textAlign = 'left';
  } else if (el.tool === 'note' && el.text && el.x1 !== undefined && el.y1 !== undefined) {
    const size = el.fontSize || 16;
    ctx.font = `600 ${size}px "Plus Jakarta Sans", sans-serif`;
    const lines = el.text.split('\n');
    const padX = 14;
    const padY = 12;
    const maxLineW = Math.max(120, ...lines.map((l) => ctx.measureText(l).width));
    const boxW = Math.min(340, maxLineW + padX * 2);
    const boxH = lines.length * (size * 1.35) + padY * 2;
    ctx.save();
    // Fast 2-pass offset shadow (avoids slow CPU Gaussian shadowBlur on every redraw)
    ctx.fillStyle = 'rgba(15,23,42,0.10)';
    ctx.beginPath();
    ctx.roundRect(el.x1 + 2, el.y1 + 6, boxW, boxH, 12);
    ctx.fill();
    ctx.fillStyle = el.noteColor || '#fef08a';
    ctx.beginPath();
    ctx.roundRect(el.x1, el.y1, boxW, boxH, 12);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = 'rgba(15,23,42,0.14)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(el.x1, el.y1, boxW, boxH, 12);
    ctx.stroke();
    ctx.fillStyle = '#0f172a';
    ctx.textBaseline = 'top';
    lines.forEach((line, idx) => {
      ctx.fillText(line, el.x1! + padX, el.y1! + padY + idx * (size * 1.35), boxW - padX * 2);
    });
  } else {
    // Delegate all 55+ extended geometry shapes, polygons, advanced & 3D solids
    drawExtendedGeometry(ctx, el, true);
  }

  ctx.restore();
}

type ResizeHandle = 'nw' | 'ne' | 'sw' | 'se';
type EraserMode = 'object' | 'pixel';
type DockPopover =
  | 'pen'
  | 'pencil'
  | 'calligraphy'
  | 'highlighter'
  | 'shapes'
  | 'compass'
  | 'eraser'
  | 'text'
  | 'note'
  | 'laser'
  | 'tools'
  | 'formulas'
  | 'more'
  | 'pages'
  | null;

export const LiveWhiteboard: React.FC<LiveWhiteboardProps> = React.memo(({
  classId,
  subject,
  isTeacher,
  chromeVisible = false,
  forceRotated = false,
  classResources = [],
  onBoardTextChange,
  onSendBoardNotes,
  onCanvasReady,
  onBoardStateSnapshot,
  onTeacherPresenceChange,
  onBroadcastPresence,
  incomingPresence = null,
  onBroadcastBoardSync,
  incomingBoardSync = null,
  externalActivePanel = null,
  teacherPipSize = 'sm',
  teacherPipCorner = 'br',
  sessionToken = null,
  actorRole = null,
}) => {
  const localDraftKey = `edunova_board_${classId}`;

  const [pages, setPages] = useState<WhiteboardPage[]>(() => {
    try {
      const saved = localStorage.getItem(localDraftKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed?.pages) && parsed.pages.length > 0) {
          return parsed.pages;
        }
      }
    } catch {}
    return [createEmptyPage(1)];
  });
  const [activePageIndex, setActivePageIndex] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(localDraftKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        return Math.max(0, Number(parsed?.activePageIndex) || 0);
      }
    } catch {}
    return 0;
  });
  const [redoStack, setRedoStack] = useState<Record<string, WhiteboardElement[]>>({});

  // Tool & grouped tool variants
  const [tool, setTool] = useState<WhiteboardTool>('pen');
  const lastDrawToolRef = useRef<WhiteboardTool>('pen');
  const [lastShapeVariant, setLastShapeVariant] = useState<ShapeVariant>('rect');
  const [eraserMode, setEraserMode] = useState<EraserMode>('object');
  const [color, setColor] = useState('#0f172a');
  const [shapeFilled, setShapeFilled] = useState(false);
  const [fillStyle, setFillStyle] = useState<FillStyleType>('none');
  const [strokeStyle, setStrokeStyle] = useState<StrokeStyleType>('solid');
  const [symmetryMode, setSymmetryMode] = useState<SymmetryMode>('off');
  const [gridSnap, setGridSnap] = useState(false);
  const [fadeInkMode, setFadeInkMode] = useState(false);
  const [laserStyle, setLaserStyle] = useState<LaserStyle>('trail');
  const [recentColors, setRecentColors] = useState<string[]>([]);
  const [noteColor, setNoteColor] = useState(NOTE_COLORS[0]);
  const [focusZenMode, setFocusZenMode] = useState(false);
  const [showSplitDivider, setShowSplitDivider] = useState(false);
  const [splitPct, setSplitPct] = useState(50);

  // Interactive Teaching Overlays & Pro Widgets
  const [showRuler, setShowRuler] = useState(false);
  const [rulerState, setRulerState] = useState<RulerState>({ x: 140, y: 180, angle: 0, length: 380 });
  const [showProtractor, setShowProtractor] = useState(false);
  const [protractorState, setProtractorState] = useState<ProtractorState>({ x: 220, y: 130, angle: 0, radius: 130 });
  const [showSetSquare, setShowSetSquare] = useState(false);
  const [setSquareState, setSetSquareState] = useState<SetSquareState>({ x: 260, y: 150, angle: 0, size: 170 });
  const [showSpotlight, setShowSpotlight] = useState(false);
  const [spotlightState, setSpotlightState] = useState<SpotlightState>({ x: 50, y: 45, radius: 130, shape: 'circle' });
  const [showCurtain, setShowCurtain] = useState(false);
  const [curtainState, setCurtainState] = useState<CurtainState>({ revealPct: 50, fromTop: true });
  const [showTimer, setShowTimer] = useState(false);
  const [timerState, setTimerState] = useState<TimerSyncState>({
    mode: 'countdown',
    secondsVal: 120,
    configuredSeconds: 120,
    running: false,
    alarmActive: false,
  });
  const [showCalculator, setShowCalculator] = useState(false);
  const [calculatorState, setCalculatorState] = useState<CalculatorSyncState | null>(null);
  const [showFunctionPlotter, setShowFunctionPlotter] = useState(false);
  const [showTableModal, setShowTableModal] = useState(false);
  const [showStickersModal, setShowStickersModal] = useState(false);
  const [showShortcutsModal, setShowShortcutsModal] = useState(false);
  const [showResourcesDrawer, setShowResourcesDrawer] = useState(false);
  const [editingPageTitleIdx, setEditingPageTitleIdx] = useState<number | null>(null);
  const [pageTitleDraft, setPageTitleDraft] = useState('');

  // Professional Whiteboard Shell: Eye View Mode, Dockable Panels, Search, Prefs, Layers, Enhancer
  const [viewMode, setViewMode] = useState(false);
  type ActivePanelId = 'drawing' | 'eraser' | 'geometry' | 'math' | 'insert' | 'enhancer' | 'layers' | 'more';
  const [activePanel, setActivePanel] = useState<ActivePanelId | null>(null);
  const [pinnedPanels, setPinnedPanels] = useState<ActivePanelId[]>([]);
  const [toolbarPrefs, setToolbarPrefs] = useState<ToolbarPrefs>(() => loadToolbarPrefs());
  const [toolSearchOpen, setToolSearchOpen] = useState(false);
  const [toolSearchQuery, setToolSearchQuery] = useState('');
  const [gradientColor, setGradientColor] = useState('');
  const [strokeSmoothness, setStrokeSmoothness] = useState(0.5);
  const [pressureSensitive, setPressureSensitive] = useState(true);
  const [showMeasurementsDefault, setShowMeasurementsDefault] = useState(false);
  const [customPresets, setCustomPresets] = useState<BrushPreset[]>(() => {
    try {
      const raw = localStorage.getItem(FAV_BRUSHES_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch { return []; }
  });
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [activeLayerId, setActiveLayerId] = useState<string>('layer-default');
  const [enhancerStrength, setEnhancerStrength] = useState(55);
  const [enhancerSmooth, setEnhancerSmooth] = useState(true);
  const [enhancerBaseline, setEnhancerBaseline] = useState(true);
  const [enhancerSpacing, setEnhancerSpacing] = useState(true);
  const [enhancerAutoMode, setEnhancerAutoMode] = useState(false);
  const [enhancerScope, setEnhancerScope] = useState<'page' | 'selected'>('page');
  const [enhancerPreview, setEnhancerPreview] = useState<{ pageId: string; elements: WhiteboardElement[]; modifiedCount: number } | null>(null);
  const [snapshots, setSnapshots] = useState<Array<BoardSnapshot & { pages: WhiteboardPage[] }>>([]);
  const [statusToast, setStatusToast] = useState<string | null>(null);

  const flashToast = useCallback((msg: string) => {
    setStatusToast(msg);
    window.setTimeout(() => setStatusToast((cur) => (cur === msg ? null : cur)), 2400);
  }, []);

  const openOrTogglePanel = useCallback((id: ActivePanelId) => {
    setActivePanel((cur) => (cur === id ? null : id));
  }, []);

  const togglePinPanel = useCallback((id: ActivePanelId) => {
    setPinnedPanels((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }, []);

  const updateToolbarPrefs = useCallback((next: ToolbarPrefs) => {
    setToolbarPrefs(next);
    saveToolbarPrefs(next);
  }, []);

  // Independent color, thickness & opacity settings per tool group
  const [toolStyles, setToolStyles] = useState<Record<StyleGroupKey, ToolStyle>>(() => ({
    ...DEFAULT_TOOL_STYLES,
  }));

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragOver, setIsDragOver] = useState(false);
  const [openMenu, setOpenMenu] = useState<DockPopover>(null);

  // Zero-re-render refs for high-frequency ink, laser, eraser, lasso & double-tap detection
  const draftRef = useRef<WhiteboardElement | null>(null);
  const inkCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lassoPointsRef = useRef<WhiteboardPoint[]>([]);
  const lastToolTapRef = useRef<{ key: string; at: number } | null>(null);
  const laserPosRef = useRef<WhiteboardPoint | null>(null);
  const laserTrailRef = useRef<WhiteboardPoint[]>([]);
  const fadingStrokesRef = useRef<Array<{ el: WhiteboardElement; expiresAt: number }>>([]);
  const fadeRafRef = useRef<number | null>(null);
  const clipboardElRef = useRef<WhiteboardElement | null>(null);
  const eraserCursorRef = useRef<WhiteboardPoint | null>(null);
  const dragPreviewElRef = useRef<WhiteboardElement | null>(null);
  const dragPreviewMultiRef = useRef<WhiteboardElement[] | null>(null);
  const activeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeRafRef = useRef<number | null>(null);
  const renderActiveOverlayRef = useRef<(() => void) | null>(null);
  const remoteLiveStrokeRef = useRef<{ pageIndex: number; element: WhiteboardElement; receivedAt: number } | null>(null);
  const selectionBoxRef = useRef<HTMLDivElement | null>(null);
  const importedResourceIdsRef = useRef<Set<string>>(new Set());
  const importingResourceRef = useRef<boolean>(false);
  const [boardHydratedTick, setBoardHydratedTick] = useState(0);
  const viewStateRef = useRef({ panX: 0, panY: 0, zoom: 1, laserColor: '#f43f5e', laserGlowSize: 16, laserStyle: 'trail' as LaserStyle, symmetryMode: 'off' as SymmetryMode, eraserWidth: 24, eraserMode: 'object' as EraserMode, isTeacher, tool: 'pen' as WhiteboardTool });
  const boardSummaryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const pushRecentColor = useCallback((hex: string) => {
    setRecentColors((prev) => [hex, ...prev.filter((c) => c !== hex)].slice(0, 6));
  }, []);

  // Single-tap activates tool with last-used settings; double-tap (<=360ms) opens its floating popover menu!
  const handleToolButtonTap = useCallback(
    (key: string, onActivate: () => void, onOpenMenu: () => void) => {
      const now = performance.now();
      const prev = lastToolTapRef.current;
      if (prev && prev.key === key && now - prev.at < 360) {
        lastToolTapRef.current = null;
        onActivate();
        onOpenMenu();
        return;
      }
      lastToolTapRef.current = { key, at: now };
      onActivate();
    },
    []
  );

  // Sync active color when switching tools so each tool remembers its own color
  const switchTool = useCallback((nextTool: WhiteboardTool) => {
    setTool((prev) => {
      if (prev !== 'eyedropper' && prev !== 'pan' && prev !== 'select') {
        lastDrawToolRef.current = prev;
      }
      return nextTool;
    });
    if (nextTool !== 'select' && nextTool !== 'pan' && nextTool !== 'eyedropper') {
      const grp = getStyleGroupForTool(nextTool);
      setColor(toolStyles[grp].color);
    }
    if (SHAPE_TOOLS.some((s) => s.id === nextTool)) {
      setLastShapeVariant(nextTool as ShapeVariant);
    }
  }, [toolStyles]);

  // Selection tool state (single OR freehand lasso multi-select)
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const dragStateRef = useRef<{
    kind: 'move' | 'resize' | 'lasso' | 'multi-move' | 'multi-resize';
    handle?: ResizeHandle;
    startPt: WhiteboardPoint;
    origEl?: WhiteboardElement;
    origEls?: WhiteboardElement[];
    origBox: BBox;
  } | null>(null);
  const objectErasedRef = useRef<Set<string>>(new Set());

  // Text / Sticky Note input overlay (also supports editing existing text/note!)
  const [textModal, setTextModal] = useState<{
    x: number;
    y: number;
    value: string;
    isNote?: boolean;
    editElementId?: string;
  } | null>(null);

  const [confirmClear, setConfirmClear] = useState(false);
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'error'>('saved');
  const [sendingNotes, setSendingNotes] = useState(false);
  const [sentBadge, setSentBadge] = useState(false);
  const [importingStatus, setImportingStatus] = useState<string | null>(null);

  // Refs for echo-safe Firestore persistence
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastLocalEditAtRef = useRef<number>(0);
  const hasHydratedRemoteRef = useRef<boolean>(false);
  const isSavingRef = useRef<boolean>(false);
  const lastPanPointerRef = useRef<{ x: number; y: number } | null>(null);
  const isDrawingRef = useRef(false);

  const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const safePageIndex = Math.min(pages.length - 1, Math.max(0, activePageIndex));
  const activePage = pages[safePageIndex] || pages[0];
  const styleKey = getStyleGroupForTool(tool);
  const isShapeActive = SHAPE_SET.has(tool);

  const activeSelectedIds = useMemo(() => {
    if (selectedIds.length > 0) return selectedIds;
    if (selectedId) return [selectedId];
    return [] as string[];
  }, [selectedIds, selectedId]);
  const selectedElements = useMemo(() => {
    if (activeSelectedIds.length === 0) return [] as WhiteboardElement[];
    const idSet = new Set(activeSelectedIds);
    return activePage.elements.filter((el) => idSet.has(el.id));
  }, [activePage.elements, activeSelectedIds]);
  const selectedElement = selectedElements.length === 1 ? selectedElements[0] : null;
  const selectedBounds = useMemo(() => getUnionBounds(selectedElements), [selectedElements]);
  const hasFillableSelected = useMemo(
    () => selectedElements.some((el) => CLOSED_FILLABLE_SHAPES.has(el.tool)),
    [selectedElements]
  );

  const updateActiveStyle = useCallback(
    (patch: Partial<ToolStyle>, targetGroup?: StyleGroupKey) => {
      const grp = targetGroup || styleKey;
      setToolStyles((prev) => ({
        ...prev,
        [grp]: { ...prev[grp], ...patch },
      }));
    },
    [styleKey]
  );

  // Keep activePageIndex clamped
  useEffect(() => {
    if (activePageIndex !== safePageIndex) {
      setActivePageIndex(safePageIndex);
    }
  }, [activePageIndex, safePageIndex]);

  // Clear selection when switching away from select tool
  useEffect(() => {
    if (tool !== 'select') {
      setSelectedId(null);
      setSelectedIds([]);
      lassoPointsRef.current = [];
      dragPreviewMultiRef.current = null;
    }
  }, [tool]);

  // Report live composite canvas refs + state for 1:1 full-class video recording compositor
  useEffect(() => {
    const curElements = activePage?.elements || [];
    const curRedo = redoStack[activePage?.id || ''] || [];
    onCanvasReady?.(
      canvasRef.current,
      activePage?.background || 'grid',
      activePage?.customBgColor,
      {
        bgCanvas: bgCanvasRef.current,
        inkCanvas: canvasRef.current,
        activeCanvas: activeCanvasRef.current,
        background: activePage?.background || 'grid',
        customBgColor: activePage?.customBgColor,
        elements: curElements,
        zoom,
        pan,
        pageIndex: safePageIndex,
        totalPages: pages.length,
        saveState,
        hasUndo: curElements.length > 0,
        hasRedo: curRedo.length > 0,
        splitDivider: { show: showSplitDivider, pct: splitPct },
      }
    );
  }, [
    onCanvasReady,
    activePage?.id,
    activePage?.background,
    activePage?.customBgColor,
    activePage?.elements,
    zoom,
    pan,
    safePageIndex,
    pages.length,
    saveState,
    redoStack,
    showSplitDivider,
    splitPct,
  ]);

  useEffect(() => {
    return () => onCanvasReady?.(null, 'grid');
  }, [onCanvasReady]);

  // Real-time teacher presence replica (active tool, color, open panel, overlays, live normalized cursor)
  const [teacherPresence, setTeacherPresence] = useState<TeacherPresencePayload | null>(null);
  const lastPresenceEmitRef = useRef<number>(0);
  const lastSlowPresenceDbEmitRef = useRef<number>(0);

  const resolvedTeacherPanel = externalActivePanel
    ? externalActivePanel
    : toolSearchOpen
    ? 'search'
    : activePanel === 'geometry'
    ? 'shapes'
    : activePanel
    ? activePanel
    : openMenu
    ? openMenu
    : showCalculator
    ? 'calculator'
    : showFunctionPlotter
    ? 'graph plotter'
    : showRuler
    ? 'ruler'
    : showProtractor
    ? 'protractor'
    : showSetSquare
    ? 'set square'
    : showSpotlight
    ? 'spotlight'
    : showCurtain
    ? 'screen shade'
    : showTimer
    ? 'timer'
    : showTableModal
    ? 'table'
    : showStickersModal
    ? 'stickers'
    : null;

  const currentOverlays: TeacherPresenceOverlays = useMemo(
    () => ({
      ruler: showRuler ? rulerState : null,
      protractor: showProtractor ? protractorState : null,
      setSquare: showSetSquare ? setSquareState : null,
      spotlight: showSpotlight ? spotlightState : null,
      curtain: showCurtain ? curtainState : null,
      timer: showTimer ? timerState : null,
      calculator: showCalculator ? calculatorState : null,
      calculatorOpen: Boolean(showCalculator),
      graphOpen: Boolean(showFunctionPlotter),
      tableOpen: Boolean(showTableModal),
      stickersOpen: Boolean(showStickersModal),
    }),
    [
      showRuler,
      rulerState,
      showProtractor,
      protractorState,
      showSetSquare,
      setSquareState,
      showSpotlight,
      spotlightState,
      showCurtain,
      curtainState,
      showTimer,
      timerState,
      showCalculator,
      calculatorState,
      showFunctionPlotter,
      showTableModal,
      showStickersModal,
    ]
  );

  const buildBoardAuthHeaders = useCallback((): Record<string, string> => {
    const token =
      sessionToken ||
      (typeof window !== 'undefined' ? localStorage.getItem('edunova_session_token') || '' : '');
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'x-edunova-role': actorRole || (isTeacher ? 'teacher' : 'student'),
    };
    if (token) headers.Authorization = `Bearer ${token}`;
    return headers;
  }, [sessionToken, actorRole, isTeacher]);

  const onTeacherPresenceChangeRef = useRef(onTeacherPresenceChange);
  onTeacherPresenceChangeRef.current = onTeacherPresenceChange;
  const onBroadcastPresenceRef = useRef(onBroadcastPresence);
  onBroadcastPresenceRef.current = onBroadcastPresence;
  const onBroadcastBoardSyncRef = useRef(onBroadcastBoardSync);
  onBroadcastBoardSyncRef.current = onBroadcastBoardSync;
  const inkBroadcasterRef = useRef<ReturnType<typeof createInkDeltaBroadcaster<WhiteboardSyncPayload>> | null>(null);
  useEffect(() => {
    inkBroadcasterRef.current = createInkDeltaBroadcaster<WhiteboardSyncPayload>(
      (payload, options) => {
        try {
          onBroadcastBoardSyncRef.current?.(payload, { unreliable: options.unreliable });
        } catch {}
      },
      28
    );
    return () => {
      inkBroadcasterRef.current?.cancel();
      inkBroadcasterRef.current = null;
    };
  }, []);
  const pagesLengthRef = useRef(pages.length);
  pagesLengthRef.current = pages.length;
  const pendingRemotePageIndexRef = useRef<number | null>(null);
  const lastCursorSentRef = useRef<{ x: number; y: number; down: boolean } | null>(null);

  const publishTeacherPresence = useCallback(
    (cursor?: { x: number; y: number; down: boolean }, force = false) => {
      if (!isTeacher || !classId) return;
      const now = Date.now();
      if (!force && now - lastPresenceEmitRef.current < 90) return;
      if (cursor && !force && lastCursorSentRef.current) {
        const dx = Math.abs(cursor.x - lastCursorSentRef.current.x);
        const dy = Math.abs(cursor.y - lastCursorSentRef.current.y);
        if (dx < 0.004 && dy < 0.004 && cursor.down === lastCursorSentRef.current.down) {
          return;
        }
      }
      lastPresenceEmitRef.current = now;
      if (cursor) {
        lastCursorSentRef.current = { x: cursor.x, y: cursor.y, down: cursor.down };
      }
      const activeSt = toolStyles[styleKey] || DEFAULT_TOOL_STYLES.pen;
      const normalizedEraserMode: 'stroke' | 'pixel' = eraserMode === 'pixel' ? 'pixel' : 'stroke';
      const rawPayload: TeacherPresencePayload = {
        activeTool: tool,
        activeToolLabel: getActiveToolLabel(tool, normalizedEraserMode),
        activeColor: activeSt.color || '#2563eb',
        activeWidth: activeSt.width || 3,
        activeOpacity: typeof activeSt.opacity === 'number' ? activeSt.opacity : 1,
        strokeStyle,
        fillStyle,
        eraserMode: normalizedEraserMode,
        eraserWidth: toolStyles.eraser?.width || 24,
        activePanel: resolvedTeacherPanel,
        activePageIndex: safePageIndex,
        totalPages: pages.length,
        hasUndo: (activePage?.elements?.length || 0) > 0,
        hasRedo: (redoStack[activePage?.id || ''] || []).length > 0,
        saveState,
        showSendNotes: Boolean(onSendBoardNotes),
        toolbarOrder: toolbarPrefs.order,
        toolbarHidden: toolbarPrefs.hidden,
        zoom: Math.round(viewStateRef.current.zoom * 100) / 100,
        panX: Math.round(viewStateRef.current.panX),
        panY: Math.round(viewStateRef.current.panY),
        focusZenMode: Boolean(focusZenMode),
        viewMode: Boolean(viewMode),
        activeBackground: activePage?.background || 'grid',
        teacherPipSize,
        teacherPipCorner,
        overlays: currentOverlays,
        updatedAt: now,
      };
      if (cursor) {
        rawPayload.cursorX = Math.max(0, Math.min(1, Math.round(cursor.x * 1000) / 1000));
        rawPayload.cursorY = Math.max(0, Math.min(1, Math.round(cursor.y * 1000) / 1000));
        rawPayload.cursorDown = cursor.down;
      }
      const payload = stripUndefinedDeep(rawPayload);
      onTeacherPresenceChangeRef.current?.(payload);
      // Fast O(1) LiveKit DataChannel broadcast (zero Firestore write amplification for cursor movement!)
      onBroadcastPresenceRef.current?.(payload, !force && Boolean(cursor));

      // Throttle Firestore + HTTP presence fallback writes to state changes or >= 1500ms heartbeat
      const isCursorOnly = Boolean(cursor) && !force;
      const slowElapsed = now - lastSlowPresenceDbEmitRef.current;
      if (!isCursorOnly || slowElapsed >= 1500) {
        lastSlowPresenceDbEmitRef.current = now;
        if (auth.currentUser) {
          setDoc(doc(db, 'liveClasses', classId, 'whiteboard', 'presence'), payload, { merge: true }).catch(() => {});
        }
        void fetch(`/api/live/classes/${encodeURIComponent(classId)}/whiteboard-presence`, {
          method: 'POST',
          headers: buildBoardAuthHeaders(),
          body: JSON.stringify(payload),
        }).catch(() => {});
      }
    },
    [
      isTeacher,
      classId,
      tool,
      toolStyles,
      styleKey,
      strokeStyle,
      fillStyle,
      eraserMode,
      resolvedTeacherPanel,
      safePageIndex,
      pages.length,
      activePage?.elements?.length,
      activePage?.id,
      redoStack,
      saveState,
      onSendBoardNotes,
      toolbarPrefs.order,
      toolbarPrefs.hidden,
      focusZenMode,
      viewMode,
      activePage?.background,
      teacherPipSize,
      teacherPipCorner,
      currentOverlays,
      buildBoardAuthHeaders,
    ]
  );

  // Immediately broadcast tool/color/panel/page/zoom/pip/toggle changes
  useEffect(() => {
    if (!isTeacher) return;
    publishTeacherPresence(undefined, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isTeacher,
    tool,
    styleKey,
    strokeStyle,
    fillStyle,
    eraserMode,
    resolvedTeacherPanel,
    safePageIndex,
    pages.length,
    activePage?.elements?.length,
    saveState,
    toolbarPrefs.order,
    toolbarPrefs.hidden,
    zoom,
    pan.x,
    pan.y,
    focusZenMode,
    viewMode,
    activePage?.background,
    teacherPipSize,
    teacherPipCorner,
    showRuler,
    showProtractor,
    showSetSquare,
    showSpotlight,
    showCurtain,
    showTimer,
    showCalculator,
    showFunctionPlotter,
    showTableModal,
    showStickersModal,
  ]);

  // Smoothly throttle live overlay movement/resize/timer updates for low Firestore quota usage
  useEffect(() => {
    if (!isTeacher) return;
    const id = window.setTimeout(() => publishTeacherPresence(undefined, false), 140);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isTeacher, rulerState, protractorState, setSquareState, spotlightState, curtainState, timerState, calculatorState]);

  const lastRealtimePresenceAtRef = useRef<number>(0);
  const applyStudentPresence = useCallback((raw: TeacherPresencePayload | null) => {
    if (!raw || isTeacher) return;
    lastRealtimePresenceAtRef.current = Date.now();
    setTeacherPresence(raw);
    onTeacherPresenceChangeRef.current?.(raw);
    if (typeof raw.zoom === 'number' && Number.isFinite(raw.zoom)) {
      const clampedZoom = Math.max(0.5, Math.min(3, raw.zoom));
      setZoom((prev) => (Math.abs(prev - clampedZoom) > 0.005 ? clampedZoom : prev));
    }
    if (
      typeof raw.panX === 'number' &&
      Number.isFinite(raw.panX) &&
      typeof raw.panY === 'number' &&
      Number.isFinite(raw.panY)
    ) {
      setPan((prev) =>
        Math.abs(prev.x - raw.panX!) > 0.5 || Math.abs(prev.y - raw.panY!) > 0.5
          ? { x: raw.panX!, y: raw.panY! }
          : prev
      );
    }
    if (typeof raw.activePageIndex === 'number' && Number.isFinite(raw.activePageIndex)) {
      const targetIdx = Math.max(0, Math.round(raw.activePageIndex));
      if (targetIdx >= pagesLengthRef.current) {
        pendingRemotePageIndexRef.current = targetIdx;
      } else {
        pendingRemotePageIndexRef.current = null;
        setActivePageIndex((prevIdx) => (prevIdx === targetIdx ? prevIdx : targetIdx));
      }
    }
  }, [isTeacher]);

  // Apply fast LiveKit DataChannel presence updates instantaneously on student screens
  useEffect(() => {
    if (isTeacher || !incomingPresence) return;
    applyStudentPresence(incomingPresence);
  }, [isTeacher, incomingPresence, applyStudentPresence]);

  // Apply instant LiveKit DataChannel stroke & board state updates on student screens
  useEffect(() => {
    if (isTeacher || !incomingBoardSync) return;
    if (incomingBoardSync.kind === 'live_stroke' && incomingBoardSync.element) {
      remoteLiveStrokeRef.current = {
        pageIndex: Math.max(0, Math.round(incomingBoardSync.pageIndex || 0)),
        element: incomingBoardSync.element,
        receivedAt: Date.now(),
      };
      if (activeRafRef.current === null) {
        activeRafRef.current = requestAnimationFrame(() => renderActiveOverlayRef.current?.());
      }
      return;
    }
    if (incomingBoardSync.kind === 'stroke' && Array.isArray(incomingBoardSync.elements)) {
      const incomingIds = new Set(incomingBoardSync.elements.map((el) => el?.id).filter(Boolean));
      if (remoteLiveStrokeRef.current && incomingIds.has(remoteLiveStrokeRef.current.element.id)) {
        remoteLiveStrokeRef.current = null;
        if (activeRafRef.current === null) {
          activeRafRef.current = requestAnimationFrame(() => renderActiveOverlayRef.current?.());
        }
      }
      const targetIdx = Math.max(0, Math.round(incomingBoardSync.pageIndex || 0));
      setPages((prev) => {
        if (!prev[targetIdx]) return prev;
        const page = prev[targetIdx];
        const existingIds = new Set(page.elements.map((el) => el.id));
        const incomingUnique = incomingBoardSync.elements.filter((el) => el && el.id && !existingIds.has(el.id));
        if (incomingUnique.length === 0) return prev;
        return prev.map((p, idx) =>
          idx === targetIdx ? { ...p, elements: [...p.elements, ...incomingUnique] } : p
        );
      });
      setActivePageIndex((prevIdx) => (prevIdx === targetIdx ? prevIdx : targetIdx));
    } else if (
      incomingBoardSync.kind === 'state' &&
      Array.isArray(incomingBoardSync.pages) &&
      incomingBoardSync.pages.length > 0
    ) {
      remoteLiveStrokeRef.current = null;
      const clampedIdx = Math.min(
        incomingBoardSync.pages.length - 1,
        Math.max(0, Math.round(incomingBoardSync.activePageIndex || 0))
      );
      setPages(incomingBoardSync.pages);
      setActivePageIndex(clampedIdx);
    }
  }, [isTeacher, incomingBoardSync]);

  // Students subscribe read-only to teacher's active tool, panel, color, zoom, pan, pip, overlays, and live cursor
  useEffect(() => {
    if (isTeacher || !classId) return;
    let cancelled = false;

    const unsub = onSnapshot(
      doc(db, 'liveClasses', classId, 'whiteboard', 'presence'),
      (snap) => {
        if (cancelled || !snap.exists()) return;
        applyStudentPresence(snap.data() as TeacherPresencePayload);
      },
      () => {}
    );

    let presenceInFlight = false;
    const fetchServerPresence = async () => {
      if (
        cancelled ||
        presenceInFlight ||
        (typeof document !== 'undefined' && document.hidden) ||
        Date.now() - lastRealtimePresenceAtRef.current < 5500
      )
        return;
      presenceInFlight = true;
      try {
        const res = await fetch(`/api/live/classes/${encodeURIComponent(classId)}/whiteboard-presence`, {
          cache: 'no-store',
        });
        if (!res.ok || cancelled) return;
        const json = await res.json();
        if (!cancelled && json?.presence && Date.now() - lastRealtimePresenceAtRef.current >= 5500) {
          applyStudentPresence(json.presence as TeacherPresencePayload);
        }
      } catch {} finally {
        presenceInFlight = false;
      }
    };

    void fetchServerPresence();
    const poll = window.setInterval(fetchServerPresence, 5500);
    return () => {
      cancelled = true;
      window.clearInterval(poll);
      unsub();
    };
  }, [isTeacher, classId, applyStudentPresence]);

  // Subscribe to Firestore real-time whiteboard state (echo-protected for teacher) + server backup fallback
  useEffect(() => {
    let cancelled = false;
    let lastFsBoardAt = 0;

    const applyBoardData = (data: {
      pages?: WhiteboardPage[];
      activePageIndex?: number;
      importedResourceIds?: string[];
      updatedAt?: number | string;
    }) => {
      if (cancelled) return;
      if (Array.isArray(data.importedResourceIds)) {
        data.importedResourceIds.forEach((rid) => {
          if (typeof rid === 'string' && rid) importedResourceIdsRef.current.add(rid);
        });
      }
      if (!Array.isArray(data.pages) || data.pages.length === 0) {
        hasHydratedRemoteRef.current = true;
        setBoardHydratedTick((v) => v + 1);
        return;
      }

      if (isTeacher) {
        const recentlyEdited = Date.now() - lastLocalEditAtRef.current < 4000;
        if (hasHydratedRemoteRef.current && (recentlyEdited || isSavingRef.current || saveTimerRef.current)) {
          return;
        }
        if (!hasHydratedRemoteRef.current) {
          if (lastLocalEditAtRef.current > 0) {
            hasHydratedRemoteRef.current = true;
            setBoardHydratedTick((v) => v + 1);
            return;
          }
          try {
            const rawDraft = localStorage.getItem(localDraftKey);
            if (rawDraft) {
              const parsedDraft = JSON.parse(rawDraft);
              const draftTs = Number(parsedDraft?.updatedAt) || 0;
              const remoteTs =
                typeof data.updatedAt === 'number'
                  ? data.updatedAt
                  : typeof data.updatedAt === 'string'
                  ? Date.parse(data.updatedAt) || 0
                  : 0;
              if (
                draftTs > remoteTs + 2000 &&
                Array.isArray(parsedDraft?.pages) &&
                parsedDraft.pages.length > 0
              ) {
                hasHydratedRemoteRef.current = true;
                setBoardHydratedTick((v) => v + 1);
                return;
              }
            }
          } catch {}
        }
        hasHydratedRemoteRef.current = true;
        setBoardHydratedTick((v) => v + 1);
      }

      const pendingIdx = !isTeacher ? pendingRemotePageIndexRef.current : null;
      const desiredIdx = pendingIdx !== null ? pendingIdx : Number(data.activePageIndex) || 0;
      const idx = Math.min(data.pages.length - 1, Math.max(0, desiredIdx));
      if (!isTeacher && pendingIdx !== null && pendingIdx < data.pages.length) {
        pendingRemotePageIndexRef.current = null;
      }
      setPages(data.pages);
      setActivePageIndex(idx);
      try {
        localStorage.setItem(
          localDraftKey,
          JSON.stringify({ pages: data.pages, activePageIndex: idx, updatedAt: Date.now() })
        );
      } catch {}
    };

    const boardRef = doc(db, 'liveClasses', classId, 'whiteboard', 'state');
    const unsub = onSnapshot(
      boardRef,
      (snap) => {
        if (!snap.exists()) {
          hasHydratedRemoteRef.current = true;
          setBoardHydratedTick((v) => v + 1);
          return;
        }
        lastFsBoardAt = Date.now();
        applyBoardData(snap.data() as any);
      },
      () => {}
    );

    let boardInFlight = false;
    const fetchServerBoard = async () => {
      if (
        cancelled ||
        boardInFlight ||
        (typeof document !== 'undefined' && document.hidden) ||
        Date.now() - lastFsBoardAt < 8000
      )
        return;
      boardInFlight = true;
      try {
        const res = await fetch(`/api/live/classes/${encodeURIComponent(classId)}/whiteboard`, {
          cache: 'no-store',
        });
        if (!res.ok || cancelled) return;
        const json = await res.json();
        if (!cancelled && json?.exists && json?.state && Date.now() - lastFsBoardAt >= 8000) {
          applyBoardData(json.state);
        }
      } catch {} finally {
        boardInFlight = false;
      }
    };

    void fetchServerBoard();
    const pollTimer = !isTeacher ? window.setInterval(fetchServerBoard, 8000) : null;

    return () => {
      cancelled = true;
      if (pollTimer) window.clearInterval(pollTimer);
      unsub();
    };
  }, [classId, localDraftKey, isTeacher]);

  const buildTextSummary = useCallback((pageList: WhiteboardPage[]) => {
    const textLines: string[] = [];
    pageList.forEach((p, idx) => {
      const texts = p.elements
        .filter((el) => (el.tool === 'text' || el.tool === 'note') && el.text)
        .map((el) => el.text!.trim());
      if (texts.length > 0) {
        textLines.push(`${p.title || `Page ${idx + 1}`}: ${texts.join(' | ')}`);
      }
    });
    return textLines.join('\n');
  }, []);

  useEffect(() => {
    if (!onBoardTextChange) return;
    if (boardSummaryTimerRef.current) clearTimeout(boardSummaryTimerRef.current);
    boardSummaryTimerRef.current = setTimeout(() => {
      boardSummaryTimerRef.current = null;
      onBoardTextChange(buildTextSummary(pages));
    }, 450);
    return () => {
      if (boardSummaryTimerRef.current) clearTimeout(boardSummaryTimerRef.current);
    };
  }, [pages, onBoardTextChange, buildTextSummary]);

  const persistBoard = useCallback(
    (nextPages: WhiteboardPage[], nextIdx: number, immediate = false) => {
      if (!isTeacher) return;
      lastLocalEditAtRef.current = Date.now();
      const clampedIdx = Math.min(nextPages.length - 1, Math.max(0, nextIdx));
      const trimmedPages = nextPages.slice(0, MAX_PAGES).map((p, i) => ({
        id: p.id,
        title: p.title || `Page ${i + 1}`,
        background: p.background,
        elements: p.elements.slice(-320),
      }));

      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }

      const flush = async () => {
        // Serialize to localStorage asynchronously off the pointerup frame
        try {
          localStorage.setItem(
            localDraftKey,
            JSON.stringify({ pages: trimmedPages, activePageIndex: clampedIdx, updatedAt: Date.now() })
          );
        } catch {}

        // Emit lightweight state snapshot for full-session DVR historical replay
        if (onBoardStateSnapshot) {
          try {
            onBoardStateSnapshot({
              pages: trimmedPages,
              activePageIndex: clampedIdx,
              zoom: viewStateRef.current.zoom,
              pan: { x: viewStateRef.current.panX, y: viewStateRef.current.panY },
            });
          } catch {}
        }

        isSavingRef.current = true;
        const cleanPayload = stripUndefinedDeep({
          pages: trimmedPages,
          activePageIndex: clampedIdx,
          importedResourceIds: Array.from(importedResourceIdsRef.current),
          updatedAt: new Date().toISOString(),
        });

        // Fast LiveKit DataChannel state sync when compact enough (avoids hitting 64KB packet cap on large image boards)
        try {
          const compactJson = JSON.stringify(trimmedPages);
          if (compactJson.length < 48_000) {
            onBroadcastBoardSyncRef.current?.({
              kind: 'state',
              pages: trimmedPages,
              activePageIndex: clampedIdx,
              ts: Date.now(),
            });
          }
        } catch {}

        const [fsRes, srvRes] = await Promise.allSettled([
          auth.currentUser
            ? setDoc(doc(db, 'liveClasses', classId, 'whiteboard', 'state'), cleanPayload, { merge: true })
            : Promise.resolve(),
          fetch(`/api/live/classes/${encodeURIComponent(classId)}/whiteboard`, {
            method: 'POST',
            headers: buildBoardAuthHeaders(),
            body: JSON.stringify(cleanPayload),
          }).then((r) => {
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            return r;
          }),
        ]);
        if (fsRes.status === 'fulfilled' || srvRes.status === 'fulfilled') {
          setSaveState('saved');
        } else {
          console.error('Whiteboard save failed on both Firestore and server:', fsRes.reason, srvRes.reason);
          setSaveState('error');
        }
        isSavingRef.current = false;
      };

      setSaveState('saving');
      if (immediate) {
        saveTimerRef.current = setTimeout(() => {
          saveTimerRef.current = null;
          void flush();
        }, 0);
      } else {
        saveTimerRef.current = setTimeout(() => {
          saveTimerRef.current = null;
          void flush();
        }, 200);
      }
    },
    [classId, isTeacher, localDraftKey, onBoardStateSnapshot, buildBoardAuthHeaders]
  );

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      if (activeRafRef.current !== null) cancelAnimationFrame(activeRafRef.current);
      if (fadeRafRef.current !== null) cancelAnimationFrame(fadeRafRef.current);
      if (boardSummaryTimerRef.current) clearTimeout(boardSummaryTimerRef.current);
    };
  }, []);

  // Keep view refs in sync for zero-re-render active overlay rendering
  viewStateRef.current = {
    panX: pan.x,
    panY: pan.y,
    zoom,
    laserColor: toolStyles.laser.color || '#f43f5e',
    laserGlowSize: Math.max(10, toolStyles.laser.width + 4),
    laserStyle,
    symmetryMode,
    eraserWidth: toolStyles.eraser.width,
    eraserMode,
    isTeacher,
    tool,
  };

  // Ultra-fast active overlay canvas renderer (only in-flight stroke, drag preview, laser & eraser ring)
  const renderActiveOverlay = useCallback(() => {
    activeRafRef.current = null;
    const overlay = activeCanvasRef.current;
    const container = containerRef.current;
    if (!overlay || !container) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = container.getBoundingClientRect();
    const width = Math.round(container.clientWidth || rect.width || overlay.getBoundingClientRect().width || 0);
    const height = Math.round(container.clientHeight || rect.height || overlay.getBoundingClientRect().height || 0);
    if (width <= 0 || height <= 0) return;

    const targetW = Math.min(4096, Math.round(width * dpr));
    const targetH = Math.min(4096, Math.round(height * dpr));
    if (overlay.width !== targetW || overlay.height !== targetH) {
      overlay.width = targetW;
      overlay.height = targetH;
    }

    // CRITICAL: Never pass { desynchronized: true } on Android Chromium/WebView —
    // direct-scanout front buffers turn transparent overlay canvases into an opaque black screen
    // until a floating DOM panel forces normal compositing.
    const ctx = overlay.getContext('2d', { alpha: true });
    if (!ctx) return;

    ctx.setTransform(targetW / width, 0, 0, targetH / height, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const vs = viewStateRef.current;
    const draft = draftRef.current;
    const dragPreview = dragPreviewElRef.current;
    const dragPreviewMulti = dragPreviewMultiRef.current;
    const lassoPts = lassoPointsRef.current;
    const laserPos = laserPosRef.current;
    const laserTrail = laserTrailRef.current;
    const eraserCursor = eraserCursorRef.current;

    const fading = fadingStrokesRef.current;
    const remoteLive = remoteLiveStrokeRef.current;
    const hasRemoteLive = Boolean(remoteLive && Date.now() - remoteLive.receivedAt < 4500);
    if (!hasRemoteLive && remoteLive) remoteLiveStrokeRef.current = null;
    const nowMs = performance.now();
    const hasActiveFading = fading.length > 0;
    if (!draft && !hasRemoteLive && !dragPreview && (!dragPreviewMulti || dragPreviewMulti.length === 0) && lassoPts.length === 0 && !laserPos && laserTrail.length === 0 && !eraserCursor && !hasActiveFading && vs.symmetryMode === 'off') return;

    ctx.save();
    // Subtle mirror axis guides when symmetry mode is active
    if (vs.symmetryMode !== 'off') {
      ctx.save();
      ctx.strokeStyle = 'rgba(56,189,248,0.45)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 5]);
      if (vs.symmetryMode === 'h' || vs.symmetryMode === '4way') {
        ctx.beginPath();
        ctx.moveTo(width / 2, 0);
        ctx.lineTo(width / 2, height);
        ctx.stroke();
      }
      if (vs.symmetryMode === 'v' || vs.symmetryMode === '4way') {
        ctx.beginPath();
        ctx.moveTo(0, height / 2);
        ctx.lineTo(width, height / 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.translate(vs.panX, vs.panY);
    ctx.scale(vs.zoom, vs.zoom);

    const buildSymmetryClones = (src: WhiteboardElement): WhiteboardElement[] => {
      if (vs.symmetryMode === 'off' || src.tool === 'eraser') return [];
      const midX = (width / 2 - vs.panX) / vs.zoom;
      const midY = (height / 2 - vs.panY) / vs.zoom;
      const mirrorPt = (p: WhiteboardPoint, mx: boolean, my: boolean) => ({
        x: mx ? midX * 2 - p.x : p.x,
        y: my ? midY * 2 - p.y : p.y,
      });
      const cloneAxis = (mx: boolean, my: boolean): WhiteboardElement => ({
        ...src,
        id: `${src.id}_${mx ? 'mx' : ''}${my ? 'my' : ''}`,
        points: src.points?.map((p) => mirrorPt(p, mx, my)),
        x1: src.x1 !== undefined ? (mx ? midX * 2 - src.x1 : src.x1) : undefined,
        x2: src.x2 !== undefined ? (mx ? midX * 2 - src.x2 : src.x2) : undefined,
        y1: src.y1 !== undefined ? (my ? midY * 2 - src.y1 : src.y1) : undefined,
        y2: src.y2 !== undefined ? (my ? midY * 2 - src.y2 : src.y2) : undefined,
      });
      if (vs.symmetryMode === 'h') return [cloneAxis(true, false)];
      if (vs.symmetryMode === 'v') return [cloneAxis(false, true)];
      return [cloneAxis(true, false), cloneAxis(false, true), cloneAxis(true, true)];
    };

    // Draw disappearing fade-out annotator ink
    if (fading.length > 0) {
      const alive: typeof fading = [];
      for (const item of fading) {
        const remain = item.expiresAt - nowMs;
        if (remain > 0) {
          ctx.save();
          ctx.globalAlpha = Math.max(0, Math.min(1, remain / 1800));
          drawElement(ctx, item.el);
          ctx.restore();
          alive.push(item);
        }
      }
      fadingStrokesRef.current = alive;
      if (alive.length > 0 && activeRafRef.current === null) {
        activeRafRef.current = requestAnimationFrame(renderActiveOverlay);
      }
    }

    if (hasRemoteLive && remoteLive && remoteLive.element.tool !== 'eraser') {
      drawElement(ctx, remoteLive.element);
    }

    if (draft) {
      if (draft.tool === 'eraser') {
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        // Crisp red preview showing exact region to be erased on pointer-up!
        if (draft.points && draft.points.length > 0) {
          ctx.strokeStyle = 'rgba(239,68,68,0.44)';
          ctx.lineWidth = Math.max(10, draft.width);
          drawSmoothStroke(ctx, draft.points);
          ctx.strokeStyle = 'rgba(220,38,38,0.92)';
          ctx.lineWidth = Math.max(1.5, 2 / vs.zoom);
          ctx.setLineDash([6 / vs.zoom, 4 / vs.zoom]);
          drawSmoothStroke(ctx, draft.points);
        }
        ctx.restore();
      } else {
        drawElement(ctx, draft);
        for (const m of buildSymmetryClones(draft)) {
          drawElement(ctx, m);
        }
      }
    }

    if (dragPreviewMulti && dragPreviewMulti.length > 0) {
      ctx.save();
      ctx.globalAlpha = 0.9;
      for (const item of dragPreviewMulti) {
        drawElement(ctx, item);
      }
      const box = getUnionBounds(dragPreviewMulti);
      if (box) {
        ctx.strokeStyle = '#3b82f6';
        ctx.lineWidth = 1.8 / vs.zoom;
        ctx.setLineDash([5 / vs.zoom, 4 / vs.zoom]);
        ctx.strokeRect(box.x1, box.y1, Math.max(24, box.x2 - box.x1), Math.max(24, box.y2 - box.y1));
      }
      ctx.restore();
    } else if (dragPreview) {
      ctx.save();
      ctx.globalAlpha = 0.9;
      drawElement(ctx, dragPreview);
      const box = getElementBounds(dragPreview);
      if (box) {
        ctx.strokeStyle = '#3b82f6';
        ctx.lineWidth = 1.8 / vs.zoom;
        ctx.setLineDash([5 / vs.zoom, 4 / vs.zoom]);
        ctx.strokeRect(box.x1, box.y1, Math.max(24, box.x2 - box.x1), Math.max(24, box.y2 - box.y1));
      }
      ctx.restore();
    }

    if (lassoPts.length > 1) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(lassoPts[0].x, lassoPts[0].y);
      for (let i = 1; i < lassoPts.length; i++) {
        ctx.lineTo(lassoPts[i].x, lassoPts[i].y);
      }
      ctx.closePath();
      ctx.fillStyle = 'rgba(59,130,246,0.12)';
      ctx.fill();
      ctx.strokeStyle = '#2563eb';
      ctx.lineWidth = 2 / vs.zoom;
      ctx.setLineDash([6 / vs.zoom, 5 / vs.zoom]);
      ctx.stroke();
      ctx.restore();
    }

    if (vs.laserStyle === 'trail' && laserTrail.length > 0) {
      for (let i = 0; i < laserTrail.length; i++) {
        const pt = laserTrail[i];
        const ratio = (i + 1) / laserTrail.length;
        ctx.save();
        ctx.globalAlpha = ratio * 0.55;
        ctx.fillStyle = vs.laserColor;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, Math.max(1.5, (ratio * vs.laserGlowSize) / (2 * vs.zoom)), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    if (laserPos) {
      const rOuter = (vs.laserGlowSize * 1.4) / vs.zoom;
      const rCore = (vs.laserGlowSize * 0.5) / vs.zoom;
      ctx.save();
      if (vs.laserStyle === 'ring') {
        ctx.strokeStyle = vs.laserColor;
        ctx.lineWidth = 3 / vs.zoom;
        ctx.beginPath();
        ctx.arc(laserPos.x, laserPos.y, rOuter * 1.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 0.16;
        ctx.fillStyle = vs.laserColor;
        ctx.fill();
      } else if (vs.laserStyle === 'arrow') {
        const s = 18 / vs.zoom;
        ctx.fillStyle = vs.laserColor;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2 / vs.zoom;
        ctx.beginPath();
        ctx.moveTo(laserPos.x, laserPos.y);
        ctx.lineTo(laserPos.x + s * 0.85, laserPos.y + s * 0.5);
        ctx.lineTo(laserPos.x + s * 0.42, laserPos.y + s * 0.58);
        ctx.lineTo(laserPos.x + s * 0.28, laserPos.y + s * 1.0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.globalAlpha = 0.25;
        ctx.fillStyle = vs.laserColor;
        ctx.beginPath();
        ctx.arc(laserPos.x, laserPos.y, rOuter, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 0.96;
        ctx.beginPath();
        ctx.arc(laserPos.x, laserPos.y, rCore, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    if (vs.isTeacher && vs.tool === 'eraser' && eraserCursor) {
      const r = Math.max(6, vs.eraserWidth / 2);
      ctx.save();
      ctx.lineWidth = 2 / vs.zoom;
      ctx.strokeStyle = '#ef4444';
      ctx.fillStyle = 'rgba(239,68,68,0.18)';
      ctx.setLineDash(vs.eraserMode === 'pixel' ? [4 / vs.zoom, 3 / vs.zoom] : []);
      ctx.beginPath();
      ctx.arc(eraserCursor.x, eraserCursor.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }, []);
  renderActiveOverlayRef.current = renderActiveOverlay;

  const scheduleActiveOverlay = useCallback(() => {
    if (activeRafRef.current !== null) return;
    activeRafRef.current = requestAnimationFrame(renderActiveOverlay);
  }, [renderActiveOverlay]);

  // Re-render STATIC committed layer (never runs on pointermove!)
  const renderCanvas = useCallback((forceClear = false) => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    // Use getBoundingClientRect fallback when clientWidth/Height transiently report 0 during WebView rotation
    const rect = container.getBoundingClientRect();
    const width = Math.round(container.clientWidth || rect.width || canvas.getBoundingClientRect().width || 0);
    const height = Math.round(container.clientHeight || rect.height || canvas.getBoundingClientRect().height || 0);
    if (width <= 0 || height <= 0) return;

    const targetW = Math.min(4096, Math.round(width * dpr));
    const targetH = Math.min(4096, Math.round(height * dpr));
    const resized = canvas.width !== targetW || canvas.height !== targetH;
    if (resized || forceClear) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const overlay = activeCanvasRef.current;
    if (overlay && (overlay.width !== targetW || overlay.height !== targetH || forceClear)) {
      overlay.width = targetW;
      overlay.height = targetH;
    }

    const bgCanvas = bgCanvasRef.current;
    if (bgCanvas) {
      if (bgCanvas.width !== targetW || bgCanvas.height !== targetH || forceClear) {
        bgCanvas.width = targetW;
        bgCanvas.height = targetH;
      }
      const bgCtx = bgCanvas.getContext('2d', { alpha: false });
      if (bgCtx) {
        bgCtx.setTransform(targetW / width, 0, 0, targetH / height, 0, 0);
        drawBackgroundOnContext(
          bgCtx,
          width,
          height,
          activePage?.background || 'white',
          activePage?.customBgColor
        );
      }
    }

    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, targetW, targetH);

    // Render all ink/shapes/erasers onto a dedicated TRANSPARENT offscreen ink canvas
    // so destination-out pixel erasers ONLY erase ink and NEVER punch holes in background or images!
    let inkCanvas = inkCanvasRef.current;
    if (!inkCanvas) {
      inkCanvas = document.createElement('canvas');
      inkCanvasRef.current = inkCanvas;
    }
    if (inkCanvas.width !== targetW || inkCanvas.height !== targetH) {
      inkCanvas.width = targetW;
      inkCanvas.height = targetH;
    }
    const inkCtx = inkCanvas.getContext('2d', { alpha: true });
    if (inkCtx) {
      inkCtx.setTransform(1, 0, 0, 1, 0, 0);
      inkCtx.clearRect(0, 0, targetW, targetH);
      inkCtx.setTransform(targetW / width, 0, 0, targetH / height, 0, 0);
      inkCtx.save();
      inkCtx.translate(pan.x, pan.y);
      inkCtx.scale(zoom, zoom);

      const hiddenLayerIds = new Set(
        (activePage?.layers || []).filter((l) => !l.visible).map((l) => l.id)
      );
      const els =
        enhancerPreview && enhancerPreview.pageId === activePage?.id
          ? enhancerPreview.elements
          : activePage?.elements || [];
      for (const el of els) {
        if (el.hidden) continue;
        if (el.layerId && hiddenLayerIds.has(el.layerId)) continue;
        if (el.tool !== 'image') {
          drawElement(inkCtx, el);
        }
      }
      inkCtx.restore();
      ctx.setTransform(targetW / width, 0, 0, targetH / height, 0, 0);
      ctx.drawImage(inkCanvas, 0, 0, width, height);
    }
  }, [activePage, pan.x, pan.y, zoom, enhancerPreview]);

  useEffect(() => {
    renderCanvas();
  }, [renderCanvas]);

  useEffect(() => {
    const timers: number[] = [];
    const clearTimers = () => {
      while (timers.length > 0) {
        const id = timers.pop();
        if (id !== undefined) window.clearTimeout(id);
      }
    };
    const repaintNow = (force = false) => {
      renderCanvas(force);
      scheduleActiveOverlay();
    };
    const scheduleSettleRepaints = () => {
      clearTimers();
      repaintNow(false);
      [60, 260].forEach((ms) => {
        timers.push(window.setTimeout(() => repaintNow(false), ms));
      });
    };
    const onResize = () => {
      repaintNow(false);
    };
    const onVisibilityOrFocus = () => {
      if (document.visibilityState !== 'hidden') {
        scheduleSettleRepaints();
      }
    };

    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', scheduleSettleRepaints);
    window.addEventListener('pageshow', scheduleSettleRepaints);
    window.addEventListener('focus', onVisibilityOrFocus);
    document.addEventListener('visibilitychange', onVisibilityOrFocus);

    const screenOrientation = (window.screen as any)?.orientation;
    screenOrientation?.addEventListener?.('change', scheduleSettleRepaints);

    const vv = window.visualViewport;
    vv?.addEventListener?.('resize', scheduleSettleRepaints);

    scheduleSettleRepaints();
    const el = containerRef.current;
    let ro: ResizeObserver | null = null;
    if (el && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => requestAnimationFrame(() => repaintNow(false)));
      ro.observe(el);
    }
    return () => {
      clearTimers();
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', scheduleSettleRepaints);
      window.removeEventListener('pageshow', scheduleSettleRepaints);
      window.removeEventListener('focus', onVisibilityOrFocus);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      screenOrientation?.removeEventListener?.('change', scheduleSettleRepaints);
      vv?.removeEventListener?.('resize', scheduleSettleRepaints);
      ro?.disconnect();
    };
  }, [renderCanvas, scheduleActiveOverlay, forceRotated]);

  const toLocalViewportPoint = (e: React.PointerEvent<HTMLElement>): { x: number; y: number } => {
    const canvas = activeCanvasRef.current || canvasRef.current;
    const container = containerRef.current;
    const rect = canvas?.getBoundingClientRect() || e.currentTarget.getBoundingClientRect();
    const local = clientToLocalCoords(e.clientX, e.clientY, rect, forceRotated);
    if (!forceRotated && container && rect.width > 0 && rect.height > 0) {
      const logicalW = container.clientWidth || rect.width;
      const logicalH = container.clientHeight || rect.height;
      return {
        x: local.x * (logicalW / rect.width),
        y: local.y * (logicalH / rect.height),
      };
    }
    return local;
  };

  const toWorldPoint = (e: React.PointerEvent<HTMLElement>, applyRulerSnap = false): WhiteboardPoint => {
    let local = toLocalViewportPoint(e);
    if (applyRulerSnap && showRuler) {
      const snapped = snapLocalPointToRuler(local, rulerState, 24);
      if (snapped.snapped) local = { x: snapped.x, y: snapped.y };
    }
    const vs = viewStateRef.current;
    let wx = Math.round(((local.x - vs.panX) / vs.zoom) * 10) / 10;
    let wy = Math.round(((local.y - vs.panY) / vs.zoom) * 10) / 10;
    if (gridSnap && !applyRulerSnap) {
      const g = 24;
      wx = Math.round(wx / g) * g;
      wy = Math.round(wy / g) * g;
    }
    return { x: wx, y: wy };
  };

  const sampleCanvasColor = (localPt: { x: number; y: number }): string | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const px = Math.max(0, Math.min(canvas.width - 1, Math.round(localPt.x * dpr)));
    const py = Math.max(0, Math.min(canvas.height - 1, Math.round(localPt.y * dpr)));
    const pixel = ctx.getImageData(px, py, 1, 1).data;
    if (pixel[3] < 20) return null;
    const toHex = (n: number) => n.toString(16).padStart(2, '0');
    return `#${toHex(pixel[0])}${toHex(pixel[1])}${toHex(pixel[2])}`;
  };

  const commitElement = (el: WhiteboardElement) => {
    const elsToAdd: WhiteboardElement[] = [el];
    if (symmetryMode !== 'off' && el.tool !== 'eraser' && containerRef.current) {
      const midX = (containerRef.current.clientWidth / 2 - pan.x) / zoom;
      const midY = (containerRef.current.clientHeight / 2 - pan.y) / zoom;
      const mirrorPt = (p: WhiteboardPoint, mx: boolean, my: boolean) => ({
        x: mx ? midX * 2 - p.x : p.x,
        y: my ? midY * 2 - p.y : p.y,
      });
      const makeMirror = (mx: boolean, my: boolean): WhiteboardElement => ({
        ...el,
        id: `${el.id}_${mx ? 'mx' : ''}${my ? 'my' : ''}_${Math.random().toString(36).slice(2, 4)}`,
        points: el.points?.map((p) => mirrorPt(p, mx, my)),
        x1: el.x1 !== undefined ? (mx ? midX * 2 - el.x1 : el.x1) : undefined,
        x2: el.x2 !== undefined ? (mx ? midX * 2 - el.x2 : el.x2) : undefined,
        y1: el.y1 !== undefined ? (my ? midY * 2 - el.y1 : el.y1) : undefined,
        y2: el.y2 !== undefined ? (my ? midY * 2 - el.y2 : el.y2) : undefined,
      });
      if (symmetryMode === 'h' || symmetryMode === '4way') elsToAdd.push(makeMirror(true, false));
      if (symmetryMode === 'v' || symmetryMode === '4way') elsToAdd.push(makeMirror(false, true));
      if (symmetryMode === '4way') elsToAdd.push(makeMirror(true, true));
    }
    const nextPages = pages.map((p, idx) =>
      idx === safePageIndex ? { ...p, elements: [...p.elements, ...elsToAdd] } : p
    );
    setPages(nextPages);
    setRedoStack((prev) => ({ ...prev, [activePage.id]: [] }));
    // Cancel any queued live-stroke packet and reliably commit final stroke immediately
    inkBroadcasterRef.current?.cancel();
    try {
      onBroadcastBoardSyncRef.current?.(
        {
          kind: 'stroke',
          pageIndex: safePageIndex,
          elements: elsToAdd.map((item) => stripUndefinedDeep(item)),
          ts: Date.now(),
        },
        { unreliable: false }
      );
    } catch {}
    persistBoard(nextPages, safePageIndex);
  };

  const replaceElement = (updated: WhiteboardElement, saveImmediate = false) => {
    const nextPages = pages.map((p, idx) =>
      idx === safePageIndex
        ? { ...p, elements: p.elements.map((el) => (el.id === updated.id ? updated : el)) }
        : p
    );
    setPages(nextPages);
    persistBoard(nextPages, safePageIndex, saveImmediate);
  };

  const deleteElementById = useCallback(
    (id: string) => {
      const target = activePage.elements.find((el) => el.id === id);
      if (!target) return;
      const nextPages = pages.map((p, idx) =>
        idx === safePageIndex ? { ...p, elements: p.elements.filter((el) => el.id !== id) } : p
      );
      setPages(nextPages);
      setRedoStack((prev) => ({ ...prev, [activePage.id]: [...(prev[activePage.id] || []), target] }));
      if (selectedId === id) setSelectedId(null);
      persistBoard(nextPages, safePageIndex);
    },
    [activePage, pages, safePageIndex, selectedId, persistBoard]
  );

  const replaceElements = useCallback(
    (updatedList: WhiteboardElement[], saveImmediate = false) => {
      const byId = new Map(updatedList.map((el) => [el.id, el]));
      const nextPages = pages.map((p, idx) =>
        idx === safePageIndex
          ? { ...p, elements: p.elements.map((el) => byId.get(el.id) || el) }
          : p
      );
      setPages(nextPages);
      persistBoard(nextPages, safePageIndex, saveImmediate);
    },
    [pages, safePageIndex, persistBoard]
  );

  const deleteSelectedElements = useCallback(() => {
    if (selectedElements.length === 0) return;
    const idSet = new Set(selectedElements.map((e) => e.id));
    const nextPages = pages.map((p, idx) =>
      idx === safePageIndex ? { ...p, elements: p.elements.filter((el) => !idSet.has(el.id)) } : p
    );
    setPages(nextPages);
    setRedoStack((prev) => ({
      ...prev,
      [activePage.id]: [...(prev[activePage.id] || []), ...selectedElements],
    }));
    setSelectedId(null);
    setSelectedIds([]);
    persistBoard(nextPages, safePageIndex, true);
  }, [selectedElements, pages, safePageIndex, activePage.id, persistBoard]);

  const handleDuplicateSelected = () => {
    if (selectedElements.length === 0) return;
    const now = Date.now();
    const copies: WhiteboardElement[] = selectedElements.map((el, i) => ({
      ...translateElement(el, 26, 26),
      id: `${el.tool}_${now}_${i}_${Math.random().toString(36).slice(2, 5)}`,
      createdAt: now + i,
    }));
    const nextPages = pages.map((p, idx) =>
      idx === safePageIndex ? { ...p, elements: [...p.elements, ...copies] } : p
    );
    setPages(nextPages);
    setSelectedId(copies.length === 1 ? copies[0].id : null);
    setSelectedIds(copies.map((c) => c.id));
    persistBoard(nextPages, safePageIndex, true);
  };

  const handleRecolorSelected = (hex: string) => {
    if (selectedElements.length === 0) return;
    replaceElements(
      selectedElements.map((el) => ({ ...el, color: hex })),
      true
    );
    pushRecentColor(hex);
  };

  const handleFillSelectedShapes = (hex: string | null) => {
    if (selectedElements.length === 0) return;
    const updated = selectedElements
      .filter((el) => CLOSED_FILLABLE_SHAPES.has(el.tool))
      .map((el) =>
        hex
          ? { ...el, filled: true, fillStyle: 'solid' as const, fillColor: hex }
          : { ...el, filled: false, fillStyle: 'none' as const, fillColor: undefined }
      );
    if (updated.length > 0) {
      replaceElements(updated, true);
      if (hex) pushRecentColor(hex);
    }
  };

  const handleLayerMove = (dir: 'front' | 'back') => {
    if (selectedElements.length === 0) return;
    const idSet = new Set(selectedElements.map((e) => e.id));
    const moved = activePage.elements.filter((el) => idSet.has(el.id));
    const rest = activePage.elements.filter((el) => !idSet.has(el.id));
    const nextEls = dir === 'front' ? [...rest, ...moved] : [...moved, ...rest];
    const nextPages = pages.map((p, idx) => (idx === safePageIndex ? { ...p, elements: nextEls } : p));
    setPages(nextPages);
    persistBoard(nextPages, safePageIndex, true);
  };

  const handleEditSelectedText = () => {
    if (!selectedElement || (selectedElement.tool !== 'text' && selectedElement.tool !== 'note')) return;
    setTextModal({
      x: selectedElement.x1 || 100,
      y: selectedElement.y1 || 100,
      value: selectedElement.text || '',
      isNote: selectedElement.tool === 'note',
      editElementId: selectedElement.id,
    });
  };

  const handleFillImageToBoard = (imgEl: WhiteboardElement) => {
    if (!isTeacher || imgEl.tool !== 'image') return;
    const containerW = containerRef.current?.clientWidth || 960;
    const containerH = containerRef.current?.clientHeight || 540;
    const alreadyFilled =
      (imgEl.x1 ?? 40) <= 4 &&
      (imgEl.y1 ?? 40) <= 4 &&
      (imgEl.x2 ?? 0) >= containerW - 4 &&
      (imgEl.y2 ?? 0) >= containerH - 4;
    const updated: WhiteboardElement = alreadyFilled
      ? {
          ...imgEl,
          x1: 32,
          y1: 24,
          x2: Math.max(240, containerW - 32),
          y2: Math.max(180, containerH - 24),
          locked: false,
        }
      : {
          ...imgEl,
          x1: 0,
          y1: 0,
          x2: containerW,
          y2: containerH,
          fitMode: imgEl.fitMode || 'contain',
          locked: true,
        };
    const others = activePage.elements.filter((el) => el.id !== imgEl.id);
    const nextEls = alreadyFilled ? [...others, updated] : [updated, ...others];
    const nextPages = pages.map((p, idx) => (idx === safePageIndex ? { ...p, elements: nextEls } : p));
    setPages(nextPages);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    if (!alreadyFilled && selectedId === imgEl.id) setSelectedId(null);
    persistBoard(nextPages, safePageIndex, true);
  };

  const handleToggleImageFitMode = (imgEl: WhiteboardElement) => {
    if (!isTeacher || imgEl.tool !== 'image') return;
    const nextMode: 'contain' | 'cover' = imgEl.fitMode === 'cover' ? 'contain' : 'cover';
    const nextPages = pages.map((p, idx) =>
      idx === safePageIndex
        ? {
            ...p,
            elements: p.elements.map((el) =>
              el.id === imgEl.id ? { ...el, fitMode: nextMode } : el
            ),
          }
        : p
    );
    setPages(nextPages);
    persistBoard(nextPages, safePageIndex, true);
  };

  const handleToggleElementLock = (targetEl: WhiteboardElement) => {
    if (!isTeacher) return;
    const nextLocked = !targetEl.locked;
    const nextPages = pages.map((p, idx) =>
      idx === safePageIndex
        ? {
            ...p,
            elements: p.elements.map((el) =>
              el.id === targetEl.id ? { ...el, locked: nextLocked } : el
            ),
          }
        : p
    );
    setPages(nextPages);
    if (nextLocked && selectedId === targetEl.id) setSelectedId(null);
    persistBoard(nextPages, safePageIndex, true);
  };

  // Object eraser sweep helper — NEVER erases images or locked background slides
  const eraseObjectsAtPoint = (pt: WhiteboardPoint) => {
    const tol = Math.max(10, toolStyles.eraser.width * 0.55);
    const hitIds: string[] = [];

    // Pass 1: erase topmost strokes / shapes first
    for (let i = activePage.elements.length - 1; i >= 0; i--) {
      const el = activePage.elements[i];
      if (el.tool === 'image' || el.locked) continue;
      if (el.tool === 'text' || el.tool === 'note') continue;
      if (objectErasedRef.current.has(el.id)) continue;
      if (hitTestElement(el, pt, tol)) {
        hitIds.push(el.id);
        objectErasedRef.current.add(el.id);
        break;
      }
    }

    // Pass 2: only erase text/note if no ink stroke was hit at this point
    if (hitIds.length === 0) {
      for (let i = activePage.elements.length - 1; i >= 0; i--) {
        const el = activePage.elements[i];
        if (el.tool === 'image' || el.locked) continue;
        if (el.tool !== 'text' && el.tool !== 'note') continue;
        if (objectErasedRef.current.has(el.id)) continue;
        if (hitTestElement(el, pt, tol)) {
          hitIds.push(el.id);
          objectErasedRef.current.add(el.id);
          break;
        }
      }
    }

    if (hitIds.length > 0) {
      const hitSet = new Set(hitIds);
      const removed = activePage.elements.filter((el) => hitSet.has(el.id));
      const nextPages = pages.map((p, idx) =>
        idx === safePageIndex ? { ...p, elements: p.elements.filter((el) => !hitSet.has(el.id)) } : p
      );
      setPages(nextPages);
      setRedoStack((prev) => ({
        ...prev,
        [activePage.id]: [...(prev[activePage.id] || []), ...removed],
      }));
      persistBoard(nextPages, safePageIndex);
    }
  };

  const syncSelectionBoxDom = useCallback(
    (box: BBox | null) => {
      const node = selectionBoxRef.current;
      if (!node || !box) return;
      node.style.left = `${pan.x + box.x1 * zoom}px`;
      node.style.top = `${pan.y + box.y1 * zoom}px`;
      node.style.width = `${Math.max(24, (box.x2 - box.x1) * zoom)}px`;
      node.style.height = `${Math.max(24, (box.y2 - box.y1) * zoom)}px`;
    },
    [pan.x, pan.y, zoom]
  );

  const startResizeHandle = (e: React.PointerEvent<HTMLButtonElement>, handle: ResizeHandle) => {
    if (!isTeacher || selectedElements.length === 0 || !selectedBounds) return;
    e.stopPropagation();
    e.preventDefault();
    const isMulti = selectedElements.length > 1;
    const origEls = selectedElements.map((el) => ({ ...el }));
    const origEl = origEls[0];
    const origBox = { ...selectedBounds };
    const startRect = canvasRef.current?.getBoundingClientRect() || containerRef.current?.getBoundingClientRect();
    const startLocal = startRect
      ? clientToLocalCoords(e.clientX, e.clientY, startRect, forceRotated)
      : { x: 0, y: 0 };
    const startPt: WhiteboardPoint = {
      x: Math.round(((startLocal.x - pan.x) / zoom) * 10) / 10,
      y: Math.round(((startLocal.y - pan.y) / zoom) * 10) / 10,
    };

    dragStateRef.current = {
      kind: isMulti ? 'multi-resize' : 'resize',
      handle,
      startPt,
      origEl,
      origEls,
      origBox,
    };
    let latestBox: BBox = { ...origBox };

    const onWindowMove = (ev: PointerEvent) => {
      const rect = canvasRef.current?.getBoundingClientRect() || containerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const local = clientToLocalCoords(ev.clientX, ev.clientY, rect, forceRotated);
      const wx = Math.round(((local.x - pan.x) / zoom) * 10) / 10;
      const wy = Math.round(((local.y - pan.y) / zoom) * 10) / 10;
      let { x1, y1, x2, y2 } = origBox;
      if (handle.includes('w')) x1 = Math.min(x2 - 24, wx);
      if (handle.includes('e')) x2 = Math.max(x1 + 24, wx);
      if (handle.includes('n')) y1 = Math.min(y2 - 24, wy);
      if (handle.includes('s')) y2 = Math.max(y1 + 24, wy);
      latestBox = { x1, y1, x2, y2 };
      if (isMulti) {
        dragPreviewMultiRef.current = origEls.map((el) =>
          resizeElementFromBounds(el, origBox, latestBox)
        );
      } else {
        dragPreviewElRef.current = resizeElementFromBounds(origEl, origBox, latestBox);
      }
      syncSelectionBoxDom(latestBox);
      scheduleActiveOverlay();
    };

    const finishResize = () => {
      window.removeEventListener('pointermove', onWindowMove);
      window.removeEventListener('pointerup', finishResize);
      window.removeEventListener('pointercancel', finishResize);
      const committedMulti = dragPreviewMultiRef.current;
      const committed = dragPreviewElRef.current;
      dragStateRef.current = null;
      dragPreviewElRef.current = null;
      dragPreviewMultiRef.current = null;
      scheduleActiveOverlay();
      if (committedMulti && committedMulti.length > 0) {
        replaceElements(committedMulti, true);
      } else if (committed) {
        replaceElement(committed, true);
      }
    };

    window.addEventListener('pointermove', onWindowMove, { passive: true });
    window.addEventListener('pointerup', finishResize);
    window.addEventListener('pointercancel', finishResize);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isTeacher) return;
    if (viewMode) {
      // View Mode allows panning only, completely locks editing/writing/erasing
      lastPanPointerRef.current = { x: e.clientX, y: e.clientY };
      return;
    }
    if (openMenu) setOpenMenu(null);
    if (toolSearchOpen) setToolSearchOpen(false);
    if (tool === 'pan') {
      lastPanPointerRef.current = { x: e.clientX, y: e.clientY };
      return;
    }

    if (tool === 'eyedropper') {
      const local = toLocalViewportPoint(e);
      const sampled = sampleCanvasColor(local);
      if (sampled) {
        setColor(sampled);
        const targetGrp = getStyleGroupForTool(lastDrawToolRef.current);
        setToolStyles((prev) => ({
          ...prev,
          [targetGrp]: { ...prev[targetGrp], color: sampled },
        }));
      }
      setTool(lastDrawToolRef.current || 'pen');
      return;
    }

    const canSnapToRuler =
      showRuler &&
      (tool === 'pen' ||
        tool === 'pencil' ||
        tool === 'calligraphy' ||
        tool === 'highlighter' ||
        tool === 'line' ||
        tool === 'dashedLine' ||
        tool === 'arrow' ||
        tool === 'doubleArrow');
    const pt = toWorldPoint(e, canSnapToRuler);

    const rectForDown = canvasRef.current?.getBoundingClientRect();
    if (rectForDown && rectForDown.width > 0 && rectForDown.height > 0) {
      publishTeacherPresence(
        {
          x: (e.clientX - rectForDown.left) / rectForDown.width,
          y: (e.clientY - rectForDown.top) / rectForDown.height,
          down: true,
        },
        true
      );
    }

    if (tool === 'select') {
      // If user clicks inside an active multi/single selection bounding box, move ALL selected items together!
      if (selectedElements.length > 0 && selectedBounds) {
        const pad = 10 / zoom;
        if (
          pt.x >= selectedBounds.x1 - pad &&
          pt.x <= selectedBounds.x2 + pad &&
          pt.y >= selectedBounds.y1 - pad &&
          pt.y <= selectedBounds.y2 + pad
        ) {
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {}
          dragStateRef.current = {
            kind: selectedElements.length > 1 ? 'multi-move' : 'move',
            startPt: pt,
            origEl: selectedElements[0],
            origEls: selectedElements.map((el) => ({ ...el })),
            origBox: { ...selectedBounds },
          };
          return;
        }
      }
      // Otherwise start a freehand LASSO region selection! (Quick tap on an element still selects it on pointerUp.)
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {}
      lassoPointsRef.current = [pt];
      dragStateRef.current = {
        kind: 'lasso',
        startPt: pt,
        origBox: { x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y },
      };
      scheduleActiveOverlay();
      return;
    }

    if (tool === 'eraser') {
      eraserCursorRef.current = pt;
      scheduleActiveOverlay();
      if (eraserMode === 'object') {
        objectErasedRef.current = new Set();
        isDrawingRef.current = true;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {}
        eraseObjectsAtPoint(pt);
        return;
      }
    }

    if (tool === 'laser') {
      laserPosRef.current = pt;
      laserTrailRef.current.push(pt);
      if (laserTrailRef.current.length > 16) laserTrailRef.current.shift();
      scheduleActiveOverlay();
      return;
    }
    if (tool === 'text' || tool === 'note') {
      setTextModal({ x: pt.x, y: pt.y, value: '', isNote: tool === 'note' });
      return;
    }

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    isDrawingRef.current = true;
    const isStroke = STROKE_TOOLS_SET.has(tool);
    const currentGroup = getStyleGroupForTool(tool);
    const st = toolStyles[currentGroup];
    draftRef.current = {
      id: `el_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      tool: tool as WhiteboardElement['tool'],
      color: st.color || color,
      width: st.width,
      opacity: st.opacity,
      filled: shapeFilled || fillStyle !== 'none',
      fillStyle: SHAPE_SET.has(tool) ? fillStyle : undefined,
      strokeStyle: isStroke && tool !== 'eraser' && tool !== 'highlighter' ? strokeStyle : undefined,
      strokeGradient: isStroke && tool !== 'eraser' && gradientColor ? gradientColor : undefined,
      smoothness: strokeSmoothness,
      pressureSensitive,
      showMeasurements: SHAPE_SET.has(tool) ? showMeasurementsDefault : undefined,
      layerId: activeLayerId,
      ...(isStroke ? { points: [pt] } : { x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y }),
      createdAt: Date.now(),
    };
    scheduleActiveOverlay();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isTeacher) return;
    if (viewMode) {
      if (lastPanPointerRef.current) {
        const { dx, dy } = mapRotatedDelta(
          e.clientX - lastPanPointerRef.current.x,
          e.clientY - lastPanPointerRef.current.y,
          forceRotated
        );
        lastPanPointerRef.current = { x: e.clientX, y: e.clientY };
        setPan((prev) => ({
          x: Math.max(-420, Math.min(420, prev.x + dx)),
          y: Math.max(-320, Math.min(320, prev.y + dy)),
        }));
      }
      return;
    }

    if (tool === 'pan' && lastPanPointerRef.current) {
      const { dx, dy } = mapRotatedDelta(
        e.clientX - lastPanPointerRef.current.x,
        e.clientY - lastPanPointerRef.current.y,
        forceRotated
      );
      lastPanPointerRef.current = { x: e.clientX, y: e.clientY };
      setPan((prev) => ({ x: prev.x + dx, y: prev.y + dy }));
      return;
    }

    const canSnapToRuler =
      showRuler &&
      (tool === 'pen' ||
        tool === 'pencil' ||
        tool === 'calligraphy' ||
        tool === 'highlighter' ||
        tool === 'line' ||
        tool === 'dashedLine' ||
        tool === 'arrow' ||
        tool === 'doubleArrow');
    const pt = toWorldPoint(e, canSnapToRuler);

    // Broadcast normalized teacher pointer position so students see live cursor & writing tool
    const rectForCursor = canvasRef.current?.getBoundingClientRect();
    if (rectForCursor && rectForCursor.width > 0 && rectForCursor.height > 0) {
      publishTeacherPresence(
        {
          x: (e.clientX - rectForCursor.left) / rectForCursor.width,
          y: (e.clientY - rectForCursor.top) / rectForCursor.height,
          down: isDrawingRef.current || e.buttons > 0,
        },
        false
      );
    }

    if (tool === 'eraser') {
      eraserCursorRef.current = pt;
      if (eraserMode === 'object' && isDrawingRef.current) {
        eraseObjectsAtPoint(pt);
        scheduleActiveOverlay();
        return;
      }
      scheduleActiveOverlay();
    }

    if (tool === 'select' && dragStateRef.current) {
      const ds = dragStateRef.current;
      if (ds.kind === 'lasso') {
        const arr = lassoPointsRef.current;
        const prev = arr[arr.length - 1];
        if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) >= 3) {
          arr.push(pt);
        }
        scheduleActiveOverlay();
        return;
      }
      if (ds.kind === 'multi-move' && ds.origEls) {
        const dx = pt.x - ds.startPt.x;
        const dy = pt.y - ds.startPt.y;
        dragPreviewMultiRef.current = ds.origEls.map((el) => translateElement(el, dx, dy));
        syncSelectionBoxDom({
          x1: ds.origBox.x1 + dx,
          y1: ds.origBox.y1 + dy,
          x2: ds.origBox.x2 + dx,
          y2: ds.origBox.y2 + dy,
        });
      } else if (ds.kind === 'move' && ds.origEl) {
        const dx = pt.x - ds.startPt.x;
        const dy = pt.y - ds.startPt.y;
        const moved = translateElement(ds.origEl, dx, dy);
        dragPreviewElRef.current = moved;
        syncSelectionBoxDom({
          x1: ds.origBox.x1 + dx,
          y1: ds.origBox.y1 + dy,
          x2: ds.origBox.x2 + dx,
          y2: ds.origBox.y2 + dy,
        });
      } else if (ds.kind === 'resize' && ds.handle && ds.origEl) {
        let { x1, y1, x2, y2 } = ds.origBox;
        if (ds.handle.includes('w')) x1 = Math.min(x2 - 24, pt.x);
        if (ds.handle.includes('e')) x2 = Math.max(x1 + 24, pt.x);
        if (ds.handle.includes('n')) y1 = Math.min(y2 - 24, pt.y);
        if (ds.handle.includes('s')) y2 = Math.max(y1 + 24, pt.y);
        const nextBox = { x1, y1, x2, y2 };
        dragPreviewElRef.current = resizeElementFromBounds(ds.origEl, ds.origBox, nextBox);
        syncSelectionBoxDom(nextBox);
      }
      scheduleActiveOverlay();
      return;
    }

    if (tool === 'laser') {
      laserPosRef.current = pt;
      laserTrailRef.current.push(pt);
      if (laserTrailRef.current.length > 16) laserTrailRef.current.shift();
      scheduleActiveOverlay();
      return;
    }

    const draft = draftRef.current;
    if (!isDrawingRef.current || !draft) return;
    const isStroke = STROKE_TOOLS_SET.has(draft.tool);
    if (isStroke) {
      if (!draft.points) draft.points = [];
      const nativeEvt = e.nativeEvent as PointerEvent & { getCoalescedEvents?: () => PointerEvent[] };
      const coalesced = typeof nativeEvt.getCoalescedEvents === 'function' ? nativeEvt.getCoalescedEvents() : null;
      if (coalesced && coalesced.length > 1 && !canSnapToRuler) {
        const canvas = activeCanvasRef.current || canvasRef.current;
        const container = containerRef.current;
        const rect = canvas?.getBoundingClientRect() || e.currentTarget.getBoundingClientRect();
        const scaleCssX = !forceRotated && container && rect.width > 0 ? (container.clientWidth || rect.width) / rect.width : 1;
        const scaleCssY = !forceRotated && container && rect.height > 0 ? (container.clientHeight || rect.height) / rect.height : 1;
        const vs = viewStateRef.current;
        for (const sub of coalesced) {
          const rawLocal = clientToLocalCoords(sub.clientX, sub.clientY, rect, forceRotated);
          const localX = rawLocal.x * scaleCssX;
          const localY = rawLocal.y * scaleCssY;
          const wx = Math.round(((localX - vs.panX) / vs.zoom) * 10) / 10;
          const wy = Math.round(((localY - vs.panY) / vs.zoom) * 10) / 10;
          const prev = draft.points[draft.points.length - 1];
          if (!prev || Math.hypot(wx - prev.x, wy - prev.y) >= 1.2) {
            draft.points.push({ x: wx, y: wy });
          }
        }
      } else {
        const prev = draft.points[draft.points.length - 1];
        if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) >= 1.2) {
          draft.points.push(pt);
        }
      }
    } else {
      draft.x2 = pt.x;
      draft.y2 = pt.y;
    }
    // Zero-lag live ink streaming: emit ~35fps unreliable stroke snapshot over LiveKit DataChannel
    if (draft.tool !== 'eraser' && inkBroadcasterRef.current) {
      const compactPts =
        draft.points && draft.points.length > 260
          ? draft.points.filter((_, idx) => idx === 0 || idx === draft.points!.length - 1 || idx % 2 === 0)
          : draft.points;
      inkBroadcasterRef.current.push({
        kind: 'live_stroke',
        pageIndex: safePageIndex,
        element: compactPts ? { ...draft, points: compactPts } : { ...draft },
        ts: Date.now(),
      });
    }
    scheduleActiveOverlay();
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isTeacher) return;
    if (viewMode) {
      lastPanPointerRef.current = null;
      return;
    }
    const rectForUp = canvasRef.current?.getBoundingClientRect();
    if (rectForUp && rectForUp.width > 0 && rectForUp.height > 0) {
      publishTeacherPresence(
        {
          x: (e.clientX - rectForUp.left) / rectForUp.width,
          y: (e.clientY - rectForUp.top) / rectForUp.height,
          down: false,
        },
        true
      );
    }
    if (tool === 'pan') {
      lastPanPointerRef.current = null;
      return;
    }
    if (tool === 'select' && dragStateRef.current) {
      const ds = dragStateRef.current;
      dragStateRef.current = null;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {}
      if (ds.kind === 'lasso') {
        const poly = lassoPointsRef.current;
        lassoPointsRef.current = [];
        scheduleActiveOverlay();
        let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
        for (const p of poly) {
          if (p.x < x1) x1 = p.x;
          if (p.y < y1) y1 = p.y;
          if (p.x > x2) x2 = p.x;
          if (p.y > y2) y2 = p.y;
        }
        const diag = Math.hypot(x2 - x1, y2 - y1);
        if (poly.length < 4 || diag < 18) {
          // Quick single tap: select element under pointer if any
          let hit: WhiteboardElement | null = null;
          for (let i = activePage.elements.length - 1; i >= 0; i--) {
            const candidate = activePage.elements[i];
            if (candidate.locked || candidate.hidden) continue;
            if (hitTestElement(candidate, ds.startPt, 12)) {
              hit = candidate;
              break;
            }
          }
          setSelectedId(hit ? hit.id : null);
          setSelectedIds(hit ? [hit.id] : []);
          return;
        }
        const lassoBox: BBox = { x1, y1, x2, y2 };
        const matched = activePage.elements.filter((el) =>
          doesElementMatchLasso(el, poly, lassoBox)
        );
        if (matched.length === 1) {
          setSelectedId(matched[0].id);
          setSelectedIds([matched[0].id]);
        } else if (matched.length > 1) {
          setSelectedId(null);
          setSelectedIds(matched.map((m) => m.id));
        } else {
          setSelectedId(null);
          setSelectedIds([]);
        }
        return;
      }
      const committedMulti = dragPreviewMultiRef.current;
      const committed = dragPreviewElRef.current;
      dragPreviewElRef.current = null;
      dragPreviewMultiRef.current = null;
      scheduleActiveOverlay();
      if (committedMulti && committedMulti.length > 0) {
        replaceElements(committedMulti, true);
      } else if (committed) {
        replaceElement(committed, true);
      }
      return;
    }
    if (tool === 'eraser' && eraserMode === 'object') {
      isDrawingRef.current = false;
      objectErasedRef.current = new Set();
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {}
      scheduleActiveOverlay();
      return;
    }
    if (tool === 'laser') {
      laserPosRef.current = null;
      laserTrailRef.current = [];
      scheduleActiveOverlay();
      return;
    }
    const draft = draftRef.current;
    if (!isDrawingRef.current || !draft) return;
    isDrawingRef.current = false;
    draftRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
    const finalElement = draft;
    // Disappearing Annotator Ink mode: fades smoothly after 2.4s without cluttering notes!
    if (fadeInkMode && (finalElement.tool === 'pen' || finalElement.tool === 'pencil' || finalElement.tool === 'highlighter' || SHAPE_SET.has(finalElement.tool as WhiteboardTool))) {
      fadingStrokesRef.current.push({ el: finalElement, expiresAt: performance.now() + 2400 });
      scheduleActiveOverlay();
      return;
    }
    commitElement(finalElement);
    scheduleActiveOverlay();
  };

  const handlePlaceText = () => {
    if (!textModal || !textModal.value.trim()) {
      setTextModal(null);
      return;
    }
    if (textModal.editElementId) {
      const existing = activePage.elements.find((el) => el.id === textModal.editElementId);
      if (existing) {
        replaceElement(
          {
            ...existing,
            text: textModal.value.trim(),
            noteColor: textModal.isNote ? noteColor : existing.noteColor,
          },
          true
        );
      }
      setTextModal(null);
      return;
    }

    const st = textModal.isNote ? toolStyles.note : toolStyles.text;
    commitElement({
      id: `${textModal.isNote ? 'note' : 'txt'}_${Date.now()}`,
      tool: textModal.isNote ? 'note' : 'text',
      color,
      noteColor: textModal.isNote ? noteColor : undefined,
      width: st.width,
      opacity: st.opacity,
      x1: textModal.x,
      y1: textModal.y,
      text: textModal.value.trim(),
      fontSize: st.width,
      createdAt: Date.now(),
    });
    setTextModal(null);
  };

  const handleUndo = useCallback(() => {
    if (!isTeacher || activePage.elements.length === 0) return;
    const last = activePage.elements[activePage.elements.length - 1];
    const nextPages = pages.map((p, idx) =>
      idx === safePageIndex ? { ...p, elements: p.elements.slice(0, -1) } : p
    );
    setPages(nextPages);
    setRedoStack((prev) => ({ ...prev, [activePage.id]: [...(prev[activePage.id] || []), last] }));
    if (selectedId === last.id) setSelectedId(null);
    persistBoard(nextPages, safePageIndex);
  }, [isTeacher, activePage, pages, safePageIndex, selectedId, persistBoard]);

  const handleRedo = useCallback(() => {
    if (!isTeacher) return;
    const stack = redoStack[activePage.id] || [];
    if (stack.length === 0) return;
    const restored = stack[stack.length - 1];
    const nextPages = pages.map((p, idx) =>
      idx === safePageIndex ? { ...p, elements: [...p.elements, restored] } : p
    );
    setPages(nextPages);
    setRedoStack((prev) => ({ ...prev, [activePage.id]: stack.slice(0, -1) }));
    persistBoard(nextPages, safePageIndex);
  }, [isTeacher, redoStack, activePage, pages, safePageIndex, persistBoard]);

  const handleClearConfirmed = () => {
    if (!isTeacher) return;
    const clearedBackup = [...activePage.elements];
    const nextPages = pages.map((p, idx) =>
      idx === safePageIndex ? { ...p, elements: [] } : p
    );
    setPages(nextPages);
    setSelectedId(null);
    setRedoStack((prev) => ({
      ...prev,
      [activePage.id]: [...(prev[activePage.id] || []), ...clearedBackup.reverse()],
    }));
    setConfirmClear(false);
    setOpenMenu(null);
    persistBoard(nextPages, safePageIndex, true);
  };

  const resetTransientDrawing = () => {
    isDrawingRef.current = false;
    dragStateRef.current = null;
    draftRef.current = null;
    dragPreviewElRef.current = null;
    laserPosRef.current = null;
    laserTrailRef.current = [];
    scheduleActiveOverlay();
    setSelectedId(null);
  };

  const handleSwitchPage = useCallback(
    (nextIdx: number) => {
      const clamped = Math.min(pages.length - 1, Math.max(0, nextIdx));
      if (clamped === safePageIndex) return;
      resetTransientDrawing();
      setActivePageIndex(clamped);
      if (isTeacher) persistBoard(pages, clamped, true);
    },
    [pages, safePageIndex, isTeacher, persistBoard]
  );

  const handleAddPage = () => {
    if (!isTeacher || pages.length >= MAX_PAGES) return;
    resetTransientDrawing();
    const nextBg = activePage?.background || 'grid';
    const next = [...pages, createEmptyPage(pages.length + 1, nextBg)];
    const nextIdx = next.length - 1;
    setPages(next);
    setActivePageIndex(nextIdx);
    persistBoard(next, nextIdx, true);
  };

  const handleDuplicatePage = (targetIdx: number = safePageIndex) => {
    if (!isTeacher || pages.length >= MAX_PAGES) return;
    const source = pages[targetIdx];
    if (!source) return;
    resetTransientDrawing();
    const copy: WhiteboardPage = {
      id: `page_${Date.now()}_dup`,
      title: `Page ${pages.length + 1}`,
      background: source.background,
      elements: source.elements.map((el, i) => ({ ...el, id: `${el.id}_d${Date.now()}_${i}` })),
    };
    const next = [...pages.slice(0, targetIdx + 1), copy, ...pages.slice(targetIdx + 1)];
    const nextIdx = targetIdx + 1;
    setPages(next);
    setActivePageIndex(nextIdx);
    setOpenMenu(null);
    persistBoard(next, nextIdx, true);
  };

  const handleMovePage = (idx: number, direction: -1 | 1) => {
    if (!isTeacher) return;
    const swapIdx = idx + direction;
    if (swapIdx < 0 || swapIdx >= pages.length) return;
    const next = [...pages];
    [next[idx], next[swapIdx]] = [next[swapIdx], next[idx]];
    const nextActiveIdx =
      safePageIndex === idx ? swapIdx : safePageIndex === swapIdx ? idx : safePageIndex;
    setPages(next);
    setActivePageIndex(nextActiveIdx);
    persistBoard(next, nextActiveIdx, true);
  };

  const handleDeletePage = (targetIdx: number = safePageIndex) => {
    if (!isTeacher || pages.length <= 1) return;
    resetTransientDrawing();
    const next = pages.filter((_, idx) => idx !== targetIdx);
    const nextIdx =
      targetIdx < safePageIndex ? safePageIndex - 1 : Math.min(next.length - 1, safePageIndex);
    setPages(next);
    setActivePageIndex(Math.max(0, nextIdx));
    persistBoard(next, Math.max(0, nextIdx), true);
  };

  const handleChangeBackground = (bg: WhiteboardBackground, customBgColor?: string) => {
    if (!isTeacher) return;
    const next = pages.map((p, idx) =>
      idx === safePageIndex ? { ...p, background: bg, ...(customBgColor ? { customBgColor } : {}) } : p
    );
    setPages(next);
    const isDark = bg === 'chalk' || bg === 'greenboard' || bg === 'blackboard';
    if (isDark && color === '#0f172a') {
      setColor('#ffffff');
      setToolStyles((prev) => ({
        ...prev,
        pen: { ...prev.pen, color: '#ffffff' },
        pencil: { ...prev.pencil, color: '#e2e8f0' },
        text: { ...prev.text, color: '#ffffff' },
      }));
    } else if (!isDark && color === '#ffffff') {
      setColor('#0f172a');
      setToolStyles((prev) => ({
        ...prev,
        pen: { ...prev.pen, color: '#0f172a' },
        pencil: { ...prev.pencil, color: '#334155' },
        text: { ...prev.text, color: '#0f172a' },
      }));
    }
    persistBoard(next, safePageIndex, true);
  };

  const handleCycleBackground = () => {
    if (!isTeacher) return;
    const currentIdx = BACKGROUNDS.findIndex((b) => b.id === activePage.background);
    handleChangeBackground(BACKGROUNDS[(currentIdx + 1) % BACKGROUNDS.length].id);
  };

  // Keyboard shortcuts
  useEffect(() => {
    if (!isTeacher) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
        e.preventDefault();
        deleteElementById(selectedId);
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        if (safePageIndex > 0) {
          e.preventDefault();
          handleSwitchPage(safePageIndex - 1);
        }
      } else if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        if (safePageIndex < pages.length - 1) {
          e.preventDefault();
          handleSwitchPage(safePageIndex + 1);
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && selectedElement) {
        clipboardElRef.current = selectedElement;
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v' && clipboardElRef.current) {
        e.preventDefault();
        const src = clipboardElRef.current;
        const pasted: WhiteboardElement = {
          ...translateElement(src, 28, 28),
          id: `${src.tool}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          createdAt: Date.now(),
        };
        commitElement(pasted);
        setSelectedId(pasted.id);
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === 'v' || k === 's') setTool('select');
        else if (k === 'p') setTool('pen');
        else if (k === 'h') setTool('highlighter');
        else if (k === 'e') setTool('eraser');
        else if (k === 't') setTool('text');
        else if (k === 'n') setTool('note');
        else if (k === 'l') setTool('laser');
        else if (k === 'g') setGridSnap((v) => !v);
        else if (k === 'm') setSymmetryMode((m) => (m === 'off' ? 'h' : m === 'h' ? 'v' : m === 'v' ? '4way' : 'off'));
        else if (k === 'f') setFocusZenMode((v) => !v);
        else if (k === '?') setShowShortcutsModal((v) => !v);
        else if (k === '[') updateActiveStyle({ width: Math.max(1, toolStyles[styleKey].width - 1) });
        else if (k === ']') updateActiveStyle({ width: Math.min(40, toolStyles[styleKey].width + 1) });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isTeacher, safePageIndex, pages.length, selectedId, selectedElement, styleKey, toolStyles, updateActiveStyle, deleteElementById, handleSwitchPage, handleUndo, handleRedo]);

  // Upload a dataUrl to /api/upload/media; falls back cleanly to the dataUrl if offline
  const uploadDataUrlOrFallback = async (
    dataUrl: string,
    fileName: string,
    mimeType: string
  ): Promise<string> => {
    try {
      const res = await fetch('/api/upload/media', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileBase64: dataUrl,
          fileName,
          mimeType,
          folder: 'whiteboard_images',
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.url) return data.url;
      }
    } catch {}
    return dataUrl;
  };

  // Multi-page PDF import -> auto-creates 1 landscape page per PDF page (dark letterbox bars for portrait!)
  const importPdfFile = async (file: File, sourceResourceId?: string) => {
    if (!isTeacher) return;
    const remainingSlots = MAX_PAGES - pages.length;
    if (remainingSlots <= 0) {
      flashToast(`Maximum ${MAX_PAGES} board pages reached. Delete unused pages first.`);
      return;
    }
    setImportingStatus('Reading PDF...');
    try {
      const { renderPdfPagesToLandscapeFrames, computeImageFitBox } = await import('../lib/whiteboardPdf');
      const { pages: rendered, totalPdfPages, truncated } = await renderPdfPagesToLandscapeFrames(file, {
        maxPages: remainingSlots,
        frameWidth: 1600,
        frameHeight: 900,
        jpegQuality: 0.92,
        onProgress: (curr, total) => setImportingStatus(`Importing PDF page ${curr} of ${total}...`),
      });
      if (rendered.length === 0) {
        flashToast('Could not read any pages from this PDF.');
        return;
      }

      const containerW = Math.max(640, containerRef.current?.clientWidth || 960);
      const containerH = Math.max(360, containerRef.current?.clientHeight || 540);
      const fit = computeImageFitBox(1600, 900, containerW, containerH);

      const newBoardPages: WhiteboardPage[] = [];
      for (const rPage of rendered) {
        setImportingStatus(`Adding page ${rPage.pageNumber} of ${rendered.length}...`);
        const finalUrl = await uploadDataUrlOrFallback(
          rPage.dataUrl,
          `${file.name.replace(/\.pdf$/i, '')}-p${rPage.pageNumber}.jpg`,
          'image/jpeg'
        );
        const pageNumLabel = `${file.name.replace(/\.pdf$/i, '').slice(0, 18)} · P${rPage.pageNumber}`;
        const boardPage = createEmptyPage(
          pages.length + newBoardPages.length + 1,
          rPage.isPortrait ? 'chalk' : 'blank',
          pageNumLabel
        );
        boardPage.elements = [
          {
            id: `pdf_${Date.now()}_${rPage.pageNumber}`,
            tool: 'image',
            color: '#000',
            width: 1,
            imageUrl: finalUrl,
            frameBg: rPage.isPortrait ? '#0b1220' : undefined,
            pageLabel: `P${rPage.pageNumber}/${totalPdfPages}`,
            x1: fit.x1,
            y1: fit.y1,
            x2: fit.x2,
            y2: fit.y2,
            createdAt: Date.now(),
          },
        ];
        newBoardPages.push(boardPage);
      }

      if (sourceResourceId) {
        importedResourceIdsRef.current.add(sourceResourceId);
      }

      const firstNewIdx = pages.length;
      const nextPages = [...pages, ...newBoardPages];
      setPages(nextPages);
      setActivePageIndex(firstNewIdx);
      setZoom(1);
      setPan({ x: 0, y: 0 });
      persistBoard(nextPages, firstNewIdx, true);

      if (truncated) {
        flashToast(`Imported first ${rendered.length} of ${totalPdfPages} PDF pages (limit: ${MAX_PAGES}).`);
      }
    } catch (err: any) {
      console.error('PDF import failed:', err);
      flashToast(err?.message || 'Could not import PDF file.');
    } finally {
      setImportingStatus(null);
    }
  };

  const importPdfFromResource = async (res: BoardClassResource) => {
    if (!isTeacher || importingResourceRef.current) return;
    importingResourceRef.current = true;
    try {
      setImportingStatus(`Loading pre-class PDF: ${res.name}...`);
      const response = await fetch(res.fileUrl);
      if (!response.ok) throw new Error(`Failed to fetch PDF (${response.status})`);
      const blob = await response.blob();
      if (!blob || blob.size === 0) throw new Error('Attached PDF file is empty.');
      const pdfName = /\.pdf$/i.test(res.name) ? res.name : `${res.name}.pdf`;
      const file = new File([blob], pdfName, { type: 'application/pdf' });
      await importPdfFile(file, res.id);
    } catch (err: any) {
      console.warn('Pre-class PDF auto-import error:', err);
      flashToast(`Could not auto-load "${res.name}" onto pages.`);
      setImportingStatus(null);
    } finally {
      importingResourceRef.current = false;
    }
  };

  // Automatically load pre-class attached PDFs page-by-page onto the teacher's whiteboard once hydrated
  useEffect(() => {
    if (!isTeacher || classResources.length === 0) return;
    if (!hasHydratedRemoteRef.current) return;
    const pdfResources = classResources.filter(
      (r) =>
        (r.fileType?.toLowerCase().includes('pdf') ||
          /\.pdf(\?|$)/i.test(r.fileUrl || '') ||
          /\.pdf$/i.test(r.name || '')) &&
        r.fileUrl &&
        !importedResourceIdsRef.current.has(r.id)
    );
    if (pdfResources.length === 0 || importingResourceRef.current) return;
    const nextPdf = pdfResources[0];
    importedResourceIdsRef.current.add(nextPdf.id);
    void importPdfFromResource(nextPdf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isTeacher, classResources, boardHydratedTick]);

  // Single or multi-image import onto current/new pages
  const uploadBoardImageFile = async (file: File, addOnNewPage = false) => {
    if (!isTeacher) return;
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) {
      flashToast('Only PDF, PNG, JPEG, WebP, or GIF files can be imported.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      flashToast('Image must be smaller than 10 MB.');
      return;
    }
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Could not read image file.'));
        reader.onload = () => resolve(String(reader.result || ''));
        reader.readAsDataURL(file);
      });

      const dims = await new Promise<{ w: number; h: number }>((resolve) => {
        const im = new Image();
        im.onload = () => resolve({ w: im.naturalWidth, h: im.naturalHeight });
        im.onerror = () => resolve({ w: 800, h: 600 });
        im.src = dataUrl;
      });

      const finalUrl = await uploadDataUrlOrFallback(
        dataUrl,
        file.name || 'diagram.png',
        file.type || 'image/png'
      );

      const { computeImageFitBox } = await import('../lib/whiteboardPdf');
      const containerW = containerRef.current?.clientWidth || 960;
      const containerH = containerRef.current?.clientHeight || 540;
      const fit = computeImageFitBox(dims.w, dims.h, containerW, containerH);

      const imgEl: WhiteboardElement = {
        id: `img_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        tool: 'image',
        color: '#000',
        width: 1,
        imageUrl: finalUrl,
        frameBg: fit.isPortrait ? '#0b1220' : undefined,
        x1: fit.x1,
        y1: fit.y1,
        x2: fit.x2,
        y2: fit.y2,
        createdAt: Date.now(),
      };

      if (addOnNewPage && pages.length < MAX_PAGES) {
        const newPg = createEmptyPage(pages.length + 1, activePage?.background || 'blank');
        newPg.elements = [imgEl];
        const nextPages = [...pages, newPg];
        const nextIdx = nextPages.length - 1;
        setPages(nextPages);
        setActivePageIndex(nextIdx);
        persistBoard(nextPages, nextIdx, true);
      } else {
        commitElement(imgEl);
        setTool('select');
        setSelectedId(imgEl.id);
      }
    } catch (err: any) {
      flashToast(err?.message || 'Failed to import image onto the whiteboard.');
    }
  };

  const handleFilesSelected = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;
    setOpenMenu(null);
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) {
        await importPdfFile(f);
      } else if (f.type.startsWith('image/')) {
        await uploadBoardImageFile(f, i > 0);
      } else {
        flashToast(`Unsupported file: ${f.name}. Choose a PDF or image.`);
      }
    }
  };

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      await handleFilesSelected(files);
    }
    e.target.value = '';
  };

  // Export PNG including background + framed images + vector drawings
  const renderFlatSnapshotDataUrl = async (): Promise<string | null> => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const tmp = document.createElement('canvas');
    tmp.width = canvas.width;
    tmp.height = canvas.height;
    const tctx = tmp.getContext('2d');
    if (!tctx) return null;
    drawBackgroundOnContext(tctx, tmp.width, tmp.height, activePage?.background || 'grid');

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const imgs = (activePage?.elements || []).filter((el) => el.tool === 'image' && el.imageUrl);
    for (const imgEl of imgs) {
      try {
        const loaded = await new Promise<HTMLImageElement>((resolve, reject) => {
          const im = new Image();
          im.crossOrigin = 'anonymous';
          im.onload = () => resolve(im);
          im.onerror = reject;
          im.src = imgEl.imageUrl!;
        });
        const x = (pan.x + (imgEl.x1 || 40) * zoom) * dpr;
        const y = (pan.y + (imgEl.y1 || 40) * zoom) * dpr;
        const w = Math.max(80, ((imgEl.x2 || 440) - (imgEl.x1 || 40)) * zoom) * dpr;
        const h = Math.max(80, ((imgEl.y2 || 340) - (imgEl.y1 || 40)) * zoom) * dpr;
        if (imgEl.frameBg) {
          tctx.fillStyle = imgEl.frameBg;
          tctx.fillRect(x, y, w, h);
        }
        const scale =
          imgEl.fitMode === 'cover'
            ? Math.max(w / loaded.naturalWidth, h / loaded.naturalHeight)
            : Math.min(w / loaded.naturalWidth, h / loaded.naturalHeight);
        const dw = loaded.naturalWidth * scale;
        const dh = loaded.naturalHeight * scale;
        tctx.save();
        tctx.beginPath();
        tctx.rect(x, y, w, h);
        tctx.clip();
        tctx.drawImage(loaded, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
        tctx.restore();
      } catch {}
    }

    tctx.drawImage(canvas, 0, 0);
    return tmp.toDataURL('image/png');
  };

  const handleExportPng = async (transparent = false) => {
    if (transparent) {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const a = document.createElement('a');
      a.href = canvas.toDataURL('image/png');
      a.download = `edunova-${classId}-page-${safePageIndex + 1}-transparent.png`;
      a.click();
      flashToast('Exported transparent PNG');
      return;
    }
    const url = await renderFlatSnapshotDataUrl();
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = `edunova-${classId}-page-${safePageIndex + 1}.png`;
    a.click();
    setOpenMenu(null);
    flashToast('Saved page as PNG');
  };

  // Pure-client multi-page PDF generator (embeds each board page as a crisp JPEG inside PDF 1.4)
  const handleExportMultipagePdf = async () => {
    try {
      const W = 960;
      const H = 540;
      const pageJpegs: Array<{ bytes: Uint8Array; w: number; h: number }> = [];
      for (const pg of pages) {
        const tmp = document.createElement('canvas');
        tmp.width = W;
        tmp.height = H;
        const ctx = tmp.getContext('2d');
        if (!ctx) continue;
        drawBackgroundOnContext(ctx, W, H, pg.background || 'blank', pg.customBgColor);
        const hiddenIds = new Set((pg.layers || []).filter((l) => !l.visible).map((l) => l.id));
        for (const el of pg.elements || []) {
          if (el.hidden || (el.layerId && hiddenIds.has(el.layerId))) continue;
          if (el.tool === 'image' && el.imageUrl) {
            try {
              const im = await new Promise<HTMLImageElement>((res, rej) => {
                const img = new Image();
                img.crossOrigin = 'anonymous';
                img.onload = () => res(img);
                img.onerror = rej;
                img.src = el.imageUrl!;
              });
              const x = el.x1 ?? 40, y = el.y1 ?? 40;
              const bw = Math.max(40, (el.x2 ?? x + 320) - x);
              const bh = Math.max(40, (el.y2 ?? y + 240) - y);
              ctx.drawImage(im, x, y, bw, bh);
            } catch {}
          } else {
            drawElement(ctx, el);
          }
        }
        const dataUrl = tmp.toDataURL('image/jpeg', 0.88);
        const b64 = dataUrl.split(',')[1] || '';
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        pageJpegs.push({ bytes, w: W, h: H });
      }
      if (pageJpegs.length === 0) return;

      const encoder = new TextEncoder();
      const chunks: Uint8Array[] = [];
      const offsets: number[] = [0];
      let cursor = 0;
      const pushStr = (s: string) => { const b = encoder.encode(s); chunks.push(b); cursor += b.length; };
      const pushBytes = (b: Uint8Array) => { chunks.push(b); cursor += b.length; };

      pushStr('%PDF-1.4\n');
      const totalObjs = 2 + pageJpegs.length * 3; // Catalog, Pages, then per-page [Page, Content, Image]
      // Obj 1: Catalog
      offsets.push(cursor);
      pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
      // Obj 2: Pages
      const kids = pageJpegs.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
      offsets.push(cursor);
      pushStr(`2 0 obj\n<< /Type /Pages /Kids [ ${kids} ] /Count ${pageJpegs.length} >>\nendobj\n`);

      pageJpegs.forEach((p, idx) => {
        const pageObj = 3 + idx * 3;
        const contentObj = pageObj + 1;
        const imgObj = pageObj + 2;
        const contentStr = `q\n${p.w} 0 0 ${p.h} 0 0 cm\n/Im0 Do\nQ\n`;
        offsets.push(cursor);
        pushStr(`${pageObj} 0 obj\n<< /Type /Page /Parent 2 0 R /Resources << /XObject << /Im0 ${imgObj} 0 R >> >> /MediaBox [0 0 ${p.w} ${p.h}] /Contents ${contentObj} 0 R >>\nendobj\n`);
        offsets.push(cursor);
        pushStr(`${contentObj} 0 obj\n<< /Length ${contentStr.length} >>\nstream\n${contentStr}endstream\nendobj\n`);
        offsets.push(cursor);
        pushStr(`${imgObj} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.bytes.length} >>\nstream\n`);
        pushBytes(p.bytes);
        pushStr('\nendstream\nendobj\n');
      });

      const xrefPos = cursor;
      pushStr(`xref\n0 ${totalObjs + 1}\n`);
      pushStr('0000000000 65535 f \n');
      for (let i = 1; i <= totalObjs; i++) {
        pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
      }
      pushStr(`trailer\n<< /Size ${totalObjs + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`);

      const blob = new Blob(chunks as BlobPart[], { type: 'application/pdf' });
      const dlUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = dlUrl;
      a.download = `edunova-${classId}-lesson-${pages.length}pages.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(dlUrl), 3000);
      flashToast(`Exported ${pages.length}-page PDF`);
    } catch {
      flashToast('PDF export failed — try PNG export');
    }
  };

  const handleSendWrittenNotes = async () => {
    if (!isTeacher || !onSendBoardNotes || sendingNotes) return;
    const dataUrl = await renderFlatSnapshotDataUrl();
    if (!dataUrl) return;
    setSendingNotes(true);
    try {
      const res = await fetch('/api/upload/media', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileBase64: dataUrl,
          fileName: `board-${classId}-${safePageIndex + 1}.png`,
          mimeType: 'image/png',
          folder: 'materials',
        }),
      });
      if (!res.ok) throw new Error('Upload failed');
      const data = await res.json();
      if (!data?.url) throw new Error('No snapshot URL returned');
      await onSendBoardNotes({
        imageUrl: data.url,
        pageTitle: activePage.title || `Page ${safePageIndex + 1}`,
        textSummary: buildTextSummary(pages),
        pageCount: pages.length,
      });
      setSentBadge(true);
      setTimeout(() => setSentBadge(false), 3000);
    } catch {
      flashToast('Could not send board notes. Check connection and try again.');
    } finally {
      setSendingNotes(false);
    }
  };

  // Background CSS pattern
  const bgStyle: React.CSSProperties =
    activePage?.background === 'grid'
      ? {
          backgroundColor: '#fcfdff',
          backgroundImage:
            'linear-gradient(to right, rgba(148,163,184,0.22) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.22) 1px, transparent 1px)',
          backgroundSize: '28px 28px',
        }
      : activePage?.background === 'dotted'
      ? {
          backgroundColor: '#fcfdff',
          backgroundImage: 'radial-gradient(rgba(100,116,139,0.38) 1.4px, transparent 1.4px)',
          backgroundSize: '26px 26px',
        }
      : activePage?.background === 'graph'
      ? {
          backgroundColor: '#f8fafc',
          backgroundImage:
            'linear-gradient(to right, rgba(59,130,246,0.16) 1px, transparent 1px), linear-gradient(to bottom, rgba(59,130,246,0.16) 1px, transparent 1px), linear-gradient(to right, rgba(59,130,246,0.34) 1px, transparent 1px), linear-gradient(to bottom, rgba(59,130,246,0.34) 1px, transparent 1px)',
          backgroundSize: '20px 20px, 20px 20px, 100px 100px, 100px 100px',
        }
      : activePage?.background === 'ruled'
      ? {
          backgroundColor: '#fffef9',
          backgroundImage: 'linear-gradient(to bottom, rgba(59,130,246,0.22) 1px, transparent 1px)',
          backgroundSize: '100% 34px',
        }
      : activePage?.background === 'isometric'
      ? {
          backgroundColor: '#f8fafc',
          backgroundImage:
            'repeating-linear-gradient(60deg, rgba(14,116,144,0.14) 0, rgba(14,116,144,0.14) 1px, transparent 1px, transparent 34px), repeating-linear-gradient(-60deg, rgba(14,116,144,0.14) 0, rgba(14,116,144,0.14) 1px, transparent 1px, transparent 34px), linear-gradient(to bottom, rgba(14,116,144,0.12) 1px, transparent 1px)',
          backgroundSize: 'auto, auto, 100% 29.4px',
        }
      : activePage?.background === 'greenboard'
      ? {
          backgroundColor: '#124532',
          backgroundImage:
            'linear-gradient(to right, rgba(255,255,255,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.06) 1px, transparent 1px)',
          backgroundSize: '48px 48px',
        }
      : activePage?.background === 'chalk'
      ? {
          backgroundColor: '#14241e',
          backgroundImage: 'linear-gradient(to bottom, rgba(255,255,255,0.05) 1px, transparent 1px)',
          backgroundSize: '100% 38px',
        }
      : activePage?.background === 'blackboard'
      ? {
          backgroundColor: '#0b0f17',
          backgroundImage:
            'linear-gradient(to right, rgba(255,255,255,0.04) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.04) 1px, transparent 1px)',
          backgroundSize: '48px 48px',
        }
      : activePage?.background === 'sepia'
      ? {
          backgroundColor: '#f6eedb',
          backgroundImage: 'linear-gradient(to bottom, rgba(180,130,60,0.16) 1px, transparent 1px)',
          backgroundSize: '100% 34px',
        }
      : { backgroundColor: '#ffffff' };

  const boardImages = (activePage?.elements || []).filter((el) => el.tool === 'image' && el.imageUrl);
  const topBarOffsetClass = chromeVisible ? 'top-[54px]' : 'top-2';
  const currentShapeMeta = SHAPE_TOOLS.find((s) => s.id === lastShapeVariant) || SHAPE_TOOLS[5];

  const handleInsertSvgImage = (dataUrl: string, label: string) => {
    const cw = containerRef.current?.clientWidth || 720;
    const ch = containerRef.current?.clientHeight || 420;
    const imgW = Math.min(420, cw * 0.48);
    const imgH = Math.min(280, ch * 0.48);
    const x1 = Math.round(((cw - imgW) / 2 - pan.x) / zoom);
    const y1 = Math.round(((ch - imgH) / 2 - pan.y) / zoom);
    const el: WhiteboardElement = {
      id: `stamp_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      tool: 'image',
      color: '#0f172a',
      width: 2,
      imageUrl: dataUrl,
      x1,
      y1,
      x2: x1 + imgW,
      y2: y1 + imgH,
      pageLabel: label,
      fitMode: 'contain',
      createdAt: Date.now(),
    };
    commitElement(el);
    setTool('select');
    setSelectedId(el.id);
  };

  const handleInsertFormulaStamp = (stampText: string) => {
    const cx = Math.round((containerRef.current?.clientWidth || 640) * 0.25);
    const cy = Math.round((containerRef.current?.clientHeight || 360) * 0.3 + Math.random() * 60);
    const st = toolStyles.text;
    const isDark =
      activePage?.background === 'chalk' ||
      activePage?.background === 'greenboard' ||
      activePage?.background === 'blackboard';
    commitElement({
      id: `formula_${Date.now()}`,
      tool: 'text',
      color: isDark ? '#fef08a' : st.color,
      width: st.width,
      opacity: st.opacity,
      x1: (cx - pan.x) / zoom,
      y1: (cy - pan.y) / zoom,
      text: stampText,
      fontSize: Math.max(18, Math.min(28, st.width)),
      createdAt: Date.now(),
    });
  };

  // Handles single tap vs tap-again / double-click to open per-tool side popover
  const handleRailToolClick = (
    targetTool: WhiteboardTool,
    popoverKey: DockPopover
  ) => {
    if (tool === targetTool) {
      setOpenMenu((m) => (m === popoverKey ? null : popoverKey));
    } else {
      switchTool(targetTool);
      setOpenMenu(null);
    }
  };

  return (
    <div
      className="relative w-full h-full overflow-hidden select-none bg-white"
      ref={containerRef}
      style={{
        backgroundColor: (bgStyle.backgroundColor as string) || '#ffffff',
        touchAction: isTeacher && !viewMode ? 'none' : undefined,
      }}
      tabIndex={isTeacher ? 0 : -1}
      onDragOver={(e) => {
        if (!isTeacher) return;
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={(e) => {
        if (!isTeacher) return;
        e.preventDefault();
        setIsDragOver(false);
        if (e.dataTransfer?.files?.length) {
          void handleFilesSelected(e.dataTransfer.files);
        }
      }}
      onPaste={(e) => {
        if (!isTeacher) return;
        const item = Array.from(e.clipboardData?.items || []).find((i) => i.type.startsWith('image/'));
        const file = item?.getAsFile();
        if (file) void uploadBoardImageFile(file);
      }}
    >
      {isDragOver && (
        <div className="pointer-events-none absolute inset-3 z-40 rounded-3xl border-2 border-dashed border-blue-500 bg-blue-500/15 flex items-center justify-center">
          <span className="px-4 py-2 rounded-full bg-blue-600 text-white text-sm font-bold shadow-xl">
            Drop PDF or image onto board
          </span>
        </div>
      )}

      {/* Hidden multi-file PDF / Image uploader */}
      {isTeacher ? (
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="application/pdf,image/png,image/jpeg,image/webp,image/gif"
          className="hidden"
          onChange={handleFileInputChange}
        />
      ) : null}

      {/* Dedicated opaque background canvas underneath imported PDFs/images */}
      <canvas
        ref={bgCanvasRef}
        style={{
          touchAction: 'none',
          backgroundColor: (bgStyle.backgroundColor as string) || '#ffffff',
        }}
        className="pointer-events-none absolute inset-0 w-full h-full"
      />

      {/* Imported images & framed PDF pages layer */}
      {boardImages.map((img) => {
        const left = pan.x + (img.x1 ?? 40) * zoom;
        const top = pan.y + (img.y1 ?? 40) * zoom;
        const width = Math.max(80, ((img.x2 ?? 440) - (img.x1 ?? 40)) * zoom);
        const height = Math.max(60, ((img.y2 ?? 340) - (img.y1 ?? 40)) * zoom);
        const cw = containerRef.current?.clientWidth || 960;
        const ch = containerRef.current?.clientHeight || 540;
        const isFilled =
          (img.x1 ?? 40) <= 4 &&
          (img.y1 ?? 40) <= 4 &&
          (img.x2 ?? 0) >= cw - 4 &&
          (img.y2 ?? 0) >= ch - 4;
        const isCover = img.fitMode === 'cover';
        return (
          <div
            key={img.id}
            className={`pointer-events-none absolute overflow-hidden flex items-center justify-center ${
              isFilled ? 'rounded-none border-0 shadow-none' : 'rounded-xl shadow-md border border-slate-900/10'
            }`}
            style={{
              left,
              top,
              width,
              height,
              backgroundColor: img.frameBg || 'transparent',
            }}
          >
            <img
              src={img.imageUrl}
              alt={img.pageLabel || 'Board slide'}
              className={`w-full h-full ${isCover ? 'object-cover' : 'object-contain'}`}
              style={{ imageRendering: 'auto' }}
              draggable={false}
            />
            {img.pageLabel && (
              <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-slate-900/75 text-white text-[9px] font-bold">
                {img.pageLabel}
              </span>
            )}
            {isTeacher && (
              <div
                data-no-autohide
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                className="pointer-events-auto absolute bottom-1.5 left-16 z-[18] flex items-center gap-1 rounded-full bg-slate-900/88 border border-white/15 px-1.5 py-0.5 shadow-lg text-white"
              >
                <button
                  type="button"
                  onClick={() => handleFillImageToBoard(img)}
                  className="flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-bold hover:bg-blue-600/70 transition cursor-pointer"
                  title={isFilled ? 'Shrink back inside board margins' : 'Fill entire whiteboard screen cleanly & lock behind ink'}
                >
                  {isFilled ? <Minimize2 className="w-2.5 h-2.5" /> : <Maximize2 className="w-2.5 h-2.5" />}
                  <span>{isFilled ? 'Unfill' : 'Fill Screen'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleImageFitMode(img)}
                  className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-white/10 hover:bg-white/20 transition cursor-pointer"
                  title={isCover ? 'Switch to full Fit (no crop)' : 'Switch to edge-to-edge Cover'}
                >
                  {isCover ? 'Fit' : 'Cover'}
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleElementLock(img)}
                  className={`p-1 rounded-full transition cursor-pointer ${
                    img.locked ? 'bg-amber-500/30 text-amber-200 hover:bg-amber-500/50' : 'hover:bg-white/20 text-slate-200'
                  }`}
                  title={img.locked ? 'Unlock image to move or delete' : 'Lock image behind ink'}
                >
                  {img.locked ? <Lock className="w-2.5 h-2.5" /> : <Unlock className="w-2.5 h-2.5" />}
                </button>
              </div>
            )}
          </div>
        );
      })}

      {/* Transparent Static Committed Ink & Shapes Canvas (always layers cleanly ABOVE imported PDFs/images) */}
      <canvas
        ref={canvasRef}
        style={{
          touchAction: 'none',
          backgroundColor: 'transparent',
        }}
        className="pointer-events-none absolute inset-0 w-full h-full"
      />

      {/* High-Frequency Active Ink, Drag Preview, Laser & Eraser Overlay Canvas (zero React re-renders!) */}
      <canvas
        ref={activeCanvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={() => {
          laserPosRef.current = null;
          laserTrailRef.current = [];
          eraserCursorRef.current = null;
          scheduleActiveOverlay();
        }}
        onWheel={(e) => {
          if (!isTeacher) return;
          if (Math.abs(e.deltaY) < 1) return;
          const factor = e.deltaY < 0 ? 1.08 : 0.92;
          setZoom((z) => Math.max(0.5, Math.min(3, Math.round(z * factor * 100) / 100)));
        }}
        style={{
          touchAction: 'none',
          backgroundColor: 'transparent',
        }}
        className={`absolute inset-0 w-full h-full ${
          !isTeacher
            ? 'cursor-default'
            : tool === 'select'
            ? 'cursor-default'
            : tool === 'pan'
            ? 'cursor-grab active:cursor-grabbing'
            : tool === 'text' || tool === 'note'
            ? 'cursor-text'
            : tool === 'eraser'
            ? 'cursor-none'
            : 'cursor-crosshair'
        }`}
      />

      {/* Selection Frame + Corner Resize Handles + Frosted Action Bar (Single or Lasso Multi-Select!) */}
      {isTeacher && tool === 'select' && selectedElements.length > 0 && selectedBounds && (
        <div
          ref={selectionBoxRef}
          data-no-autohide
          className="pointer-events-none absolute z-[15]"
          style={{
            left: pan.x + selectedBounds.x1 * zoom,
            top: pan.y + selectedBounds.y1 * zoom,
            width: Math.max(24, (selectedBounds.x2 - selectedBounds.x1) * zoom),
            height: Math.max(24, (selectedBounds.y2 - selectedBounds.y1) * zoom),
          }}
        >
          <div className="w-full h-full border-2 border-dashed border-blue-500 rounded-lg bg-blue-500/[0.04] shadow-[0_0_0_1px_rgba(255,255,255,0.65)]" />

          {/* Corner Resize Handles (generous touch-friendly hit targets) */}
          {(['nw', 'ne', 'sw', 'se'] as ResizeHandle[]).map((h) => (
            <button
              key={h}
              type="button"
              onPointerDown={(e) => startResizeHandle(e, h)}
              aria-label={`Resize ${h}`}
              className={`pointer-events-auto touch-none absolute w-9 h-9 flex items-center justify-center ${
                h === 'nw' ? '-top-4.5 -left-4.5 cursor-nwse-resize' :
                h === 'ne' ? '-top-4.5 -right-4.5 cursor-nesw-resize' :
                h === 'sw' ? '-bottom-4.5 -left-4.5 cursor-nesw-resize' :
                '-bottom-4.5 -right-4.5 cursor-nwse-resize'
              }`}
            >
              <span className="w-4 h-4 rounded-full bg-white border-2 border-blue-600 shadow-md transition-transform active:scale-125" />
            </button>
          ))}

          {/* Floating Contextual Actions Bar: Recolor + Shape Fill + Transform + Delete */}
          <div className="pointer-events-auto absolute left-1/2 -translate-x-1/2 -top-[52px] flex flex-col items-center gap-1">
            <div className="flex items-center gap-1 px-2 py-1 rounded-2xl bg-slate-950/88 backdrop-blur-xl text-white border border-white/15 shadow-2xl whitespace-nowrap">
              {selectedElements.length > 1 && (
                <span className="px-1.5 py-0.5 rounded-lg bg-blue-600/80 text-[9.5px] font-bold tabular-nums mr-0.5">
                  {selectedElements.length}
                </span>
              )}
              {['#0f172a', '#ef4444', '#2563eb', '#16a34a', '#f59e0b', '#9333ea', '#ffffff'].map((hex) => (
                <button
                  key={`sc-${hex}`}
                  type="button"
                  onClick={() => handleRecolorSelected(hex)}
                  title={`Change color to ${hex}`}
                  className="w-4 h-4 rounded-full border border-white/50 hover:scale-125 transition-transform cursor-pointer shrink-0"
                  style={{ backgroundColor: hex }}
                />
              ))}
              {hasFillableSelected && (
                <>
                  <div className="w-px h-4 bg-white/20 mx-0.5" />
                  <span className="text-[9px] font-bold text-slate-300 uppercase mr-0.5">Fill</span>
                  <button
                    type="button"
                    onClick={() => handleFillSelectedShapes(null)}
                    title="Clear shape fill"
                    className="w-4 h-4 rounded border border-white/50 bg-transparent text-[9px] font-bold text-rose-300 flex items-center justify-center hover:scale-110 cursor-pointer shrink-0"
                  >
                    ×
                  </button>
                  {['#fef08a', '#bae6fd', '#bbf7d0', '#fecdd3', '#ddd6fe', '#fed7aa', '#0f172a'].map((hex) => (
                    <button
                      key={`fc-${hex}`}
                      type="button"
                      onClick={() => handleFillSelectedShapes(hex)}
                      title={`Fill shape with ${hex}`}
                      className="w-4 h-4 rounded border border-white/60 hover:scale-125 transition-transform cursor-pointer shrink-0"
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </>
              )}
              <div className="w-px h-4 bg-white/20 mx-0.5" />
              {selectedElement && (selectedElement.tool === 'text' || selectedElement.tool === 'note') && (
                <button
                  type="button"
                  onClick={handleEditSelectedText}
                  title="Edit text"
                  className="w-7 h-7 rounded-lg hover:bg-white/15 flex items-center justify-center cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5 text-sky-300" />
                </button>
              )}
              {selectedElement && selectedElement.tool === 'image' && (
                <>
                  <button
                    type="button"
                    onClick={() => handleFillImageToBoard(selectedElement)}
                    title="Fill entire whiteboard screen & lock behind ink"
                    className="h-7 px-2 rounded-lg bg-blue-600/80 hover:bg-blue-500 text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Maximize2 className="w-3 h-3" />
                    <span>Fill</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleImageFitMode(selectedElement)}
                    title="Toggle Contain / Cover"
                    className="h-7 px-2 rounded-lg hover:bg-white/15 text-[10px] font-bold text-slate-100 cursor-pointer"
                  >
                    {selectedElement.fitMode === 'cover' ? 'Fit' : 'Cover'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleElementLock(selectedElement)}
                    title="Lock image behind ink"
                    className="w-7 h-7 rounded-lg hover:bg-white/15 flex items-center justify-center cursor-pointer"
                  >
                    {selectedElement.locked ? (
                      <Lock className="w-3.5 h-3.5 text-amber-300" />
                    ) : (
                      <Unlock className="w-3.5 h-3.5 text-slate-200" />
                    )}
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={handleDuplicateSelected}
                title="Duplicate"
                className="w-7 h-7 rounded-lg hover:bg-white/15 flex items-center justify-center cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
              {selectedElement && (
                <>
                  <button
                    type="button"
                    onClick={() => replaceElement({ ...selectedElement, flipX: !selectedElement.flipX }, true)}
                    title="Flip Horizontal"
                    className="w-7 h-7 rounded-lg hover:bg-white/15 flex items-center justify-center cursor-pointer"
                  >
                    <FlipHorizontal2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => replaceElement({ ...selectedElement, flipY: !selectedElement.flipY }, true)}
                    title="Flip Vertical"
                    className="w-7 h-7 rounded-lg hover:bg-white/15 flex items-center justify-center cursor-pointer"
                  >
                    <FlipVertical2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      replaceElement({ ...selectedElement, rotation: ((selectedElement.rotation || 0) + 90) % 360 }, true)
                    }
                    title="Rotate 90°"
                    className="w-7 h-7 rounded-lg hover:bg-white/15 flex items-center justify-center cursor-pointer"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => handleLayerMove('front')}
                title="Bring forward"
                className="w-7 h-7 rounded-lg hover:bg-white/15 flex items-center justify-center cursor-pointer"
              >
                <ArrowUpToLine className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleLayerMove('back')}
                title="Send back"
                className="w-7 h-7 rounded-lg hover:bg-white/15 flex items-center justify-center cursor-pointer"
              >
                <ArrowDownToLine className="w-3.5 h-3.5" />
              </button>
              <div className="w-px h-4 bg-white/20" />
              <button
                type="button"
                onClick={deleteSelectedElements}
                title="Delete selected item(s)"
                className="w-7 h-7 rounded-lg hover:bg-rose-500/40 text-rose-300 flex items-center justify-center cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Laser pointer trail & eraser cursor now render at 120fps on activeCanvasRef above! */}

      {/* STUDENT VIEW-ONLY REPLICA: Read-only overlays + live teacher cursor + exact 1:1 dark-glass icon toolbar */}
      {!isTeacher && (
        <>
          {teacherPresence && (
            <>
              {/* Exact real-time mirror of teacher's teaching instruments & masks */}
              {teacherPresence.overlays?.ruler && (
                <InteractiveRuler
                  state={teacherPresence.overlays.ruler}
                  onChange={() => {}}
                  onClose={() => {}}
                  forceRotated={forceRotated}
                  readOnly
                />
              )}
              {teacherPresence.overlays?.protractor && (
                <InteractiveProtractor
                  state={teacherPresence.overlays.protractor}
                  onChange={() => {}}
                  onClose={() => {}}
                  forceRotated={forceRotated}
                  readOnly
                />
              )}
              {teacherPresence.overlays?.setSquare && (
                <InteractiveSetSquare
                  state={teacherPresence.overlays.setSquare}
                  onChange={() => {}}
                  onClose={() => {}}
                  forceRotated={forceRotated}
                  readOnly
                />
              )}
              {teacherPresence.overlays?.spotlight && (
                <SpotlightMask
                  state={teacherPresence.overlays.spotlight}
                  onClose={() => {}}
                  forceRotated={forceRotated}
                  readOnly
                />
              )}
              {teacherPresence.overlays?.curtain && (
                <ScreenShadeCurtain
                  state={teacherPresence.overlays.curtain}
                  onClose={() => {}}
                  forceRotated={forceRotated}
                  readOnly
                />
              )}
              {teacherPresence.overlays?.timer && (
                <TeachingTimer
                  state={teacherPresence.overlays.timer}
                  onClose={() => {}}
                  forceRotated={forceRotated}
                  readOnly
                />
              )}
              {teacherPresence.overlays?.calculator && (
                <FloatingCalculatorWidget
                  state={teacherPresence.overlays.calculator}
                  onClose={() => {}}
                  forceRotated={forceRotated}
                  readOnly
                />
              )}

              {typeof teacherPresence.cursorX === 'number' &&
                typeof teacherPresence.cursorY === 'number' &&
                Date.now() - (teacherPresence.updatedAt || 0) < 12_000 && (
                  <div
                    className="pointer-events-none absolute z-[26] -translate-x-1/2 -translate-y-1/2 transition-all duration-75 ease-out"
                    style={{
                      left: `${teacherPresence.cursorX * 100}%`,
                      top: `${teacherPresence.cursorY * 100}%`,
                    }}
                  >
                    {teacherPresence.activeTool === 'laser' ? (
                      <div className="relative flex flex-col items-center">
                        <div className="relative flex items-center justify-center">
                          <span className="absolute w-7 h-7 rounded-full bg-rose-500/35 blur-[2px] animate-ping" />
                          <span className="w-3.5 h-3.5 rounded-full bg-rose-500 border-2 border-white shadow-[0_0_16px_rgba(244,63,94,0.9)]" />
                        </div>
                        <span className="mt-1 block px-1.5 py-0.5 rounded bg-slate-950/85 text-rose-200 text-[9px] font-bold whitespace-nowrap shadow">
                          {teacherPresence.activeToolLabel || 'Laser'}
                        </span>
                      </div>
                    ) : teacherPresence.activeTool === 'eraser' || teacherPresence.activeTool === 'areaEraser' ? (
                      <div
                        className="rounded-full border-2 border-dashed border-rose-500 bg-rose-500/15 shadow-[0_0_12px_rgba(244,63,94,0.4)] backdrop-blur-[1px]"
                        style={{
                          width: `${Math.max(22, Math.min(64, teacherPresence.eraserWidth || 28))}px`,
                          height: `${Math.max(22, Math.min(64, teacherPresence.eraserWidth || 28))}px`,
                        }}
                      />
                    ) : (
                      <div
                        className={`w-3.5 h-3.5 rounded-full border-2 border-white shadow-lg ${
                          teacherPresence.cursorDown ? 'scale-125 ring-4 ring-white/40' : 'scale-100'
                        }`}
                        style={{ backgroundColor: teacherPresence.activeColor || '#2563eb' }}
                      />
                    )}
                  </div>
                )}

              {(teacherPresence.activePanel === 'poll' ||
                (teacherPresence.overlays?.calculatorOpen && !teacherPresence.overlays?.calculator) ||
                teacherPresence.overlays?.graphOpen ||
                teacherPresence.overlays?.tableOpen ||
                teacherPresence.overlays?.stickersOpen) && (
                <div className="pointer-events-none absolute top-14 left-1/2 -translate-x-1/2 z-[25] px-3.5 py-1 rounded-full bg-slate-950/75 backdrop-blur-xl border border-white/15 text-white text-[11px] font-semibold shadow-2xl flex items-center gap-2 whitespace-nowrap">
                  <span className="w-2 h-2 rounded-full bg-sky-400 animate-pulse" />
                  <span>
                    {teacherPresence.activePanel === 'poll'
                      ? 'Teacher is running a poll'
                      : teacherPresence.overlays?.calculatorOpen && !teacherPresence.overlays?.calculator
                      ? 'Teacher is using Calculator'
                      : teacherPresence.overlays?.graphOpen
                      ? 'Teacher is using Graph Plotter'
                      : teacherPresence.overlays?.tableOpen
                      ? 'Teacher is inserting a Table'
                      : 'Teacher is choosing a Diagram'}
                  </span>
                </div>
              )}
            </>
          )}

          {/* EXACT 1:1 READ-ONLY MIRROR OF WHATEVER TOOL PANEL / MENU THE TEACHER CURRENTLY HAS OPEN */}
          {!teacherPresence?.viewMode && (() => {
            const pRaw = (teacherPresence?.activePanel || '').toLowerCase();
            const tTool = (teacherPresence?.activeTool || 'pen') as WhiteboardTool;
            const noop = () => {};
            if (pRaw === 'drawing' || pRaw === 'eraser') {
              return (
                <div className="pointer-events-none select-none" aria-hidden="true">
                  <FloatingToolPanel
                    panelId={pRaw === 'eraser' ? 'eraser' : 'drawing'}
                    title={pRaw === 'eraser' ? 'Eraser & Clear' : 'Drawing Tools'}
                    icon={pRaw === 'eraser' ? <Eraser className="w-3.5 h-3.5" /> : <Pen className="w-3.5 h-3.5" />}
                    defaultPos={{ x: 12, y: 64 }}
                    defaultSize={{ w: 280, h: 420 }}
                    pinned={false}
                    onTogglePin={noop}
                    onClose={noop}
                    forceRotated={forceRotated}
                  >
                    <DrawingToolsPanel
                      mode={pRaw === 'eraser' ? 'eraser' : 'draw'}
                      onSwitchMode={noop}
                      activeTool={tTool}
                      onSelectTool={noop}
                      color={teacherPresence?.activeColor || '#2563eb'}
                      onChangeColor={noop}
                      strokeWidth={teacherPresence?.activeWidth || 3}
                      onChangeStrokeWidth={noop}
                      opacity={teacherPresence?.activeOpacity ?? 1}
                      onChangeOpacity={noop}
                      strokeStyle={teacherPresence?.strokeStyle || 'solid'}
                      onChangeStrokeStyle={noop}
                      gradientColor={gradientColor}
                      onChangeGradientColor={noop}
                      smoothness={strokeSmoothness}
                      onChangeSmoothness={noop}
                      pressureSensitive={pressureSensitive}
                      onTogglePressure={noop}
                      eraserMode={teacherPresence?.eraserMode === 'pixel' ? 'partial' : 'stroke'}
                      onChangeEraserMode={noop}
                      eraserSize={teacherPresence?.eraserWidth || 24}
                      onChangeEraserSize={noop}
                      selectedCount={0}
                      onClearSelected={noop}
                      onClearPage={noop}
                      onClearBoard={noop}
                      customPresets={[]}
                      onSavePreset={noop}
                      onApplyPreset={noop}
                    />
                  </FloatingToolPanel>
                </div>
              );
            }
            if (pRaw === 'geometry' || pRaw === 'shapes') {
              return (
                <div className="pointer-events-none select-none" aria-hidden="true">
                  <FloatingToolPanel
                    panelId="geometry"
                    title="Geometry & 55+ Shapes"
                    icon={<Shapes className="w-3.5 h-3.5" />}
                    defaultPos={{ x: 16, y: 64 }}
                    defaultSize={{ w: 292, h: 420 }}
                    pinned={false}
                    onTogglePin={noop}
                    onClose={noop}
                    forceRotated={forceRotated}
                  >
                    <GeometryPanel
                      activeTool={tTool}
                      onSelectTool={noop}
                      showRuler={Boolean(teacherPresence?.overlays?.ruler)}
                      onToggleRuler={noop}
                      showProtractor={Boolean(teacherPresence?.overlays?.protractor)}
                      onToggleProtractor={noop}
                      showSetSquare={Boolean(teacherPresence?.overlays?.setSquare)}
                      onToggleSetSquare={noop}
                      showMeasurementsDefault={false}
                      onToggleMeasurementsDefault={noop}
                      fillStyle={teacherPresence?.fillStyle || 'none'}
                      onChangeFillStyle={noop}
                    />
                  </FloatingToolPanel>
                </div>
              );
            }
            if (pRaw === 'math') {
              return (
                <div className="pointer-events-none select-none" aria-hidden="true">
                  <FloatingToolPanel
                    panelId="math"
                    title="Math, Equations & Science"
                    icon={<Sigma className="w-3.5 h-3.5" />}
                    defaultPos={{ x: 18, y: 64 }}
                    defaultSize={{ w: 300, h: 420 }}
                    pinned={false}
                    onTogglePin={noop}
                    onClose={noop}
                    forceRotated={forceRotated}
                  >
                    <MathAndEquationPanel onInsertText={noop} onInsertImage={noop} />
                  </FloatingToolPanel>
                </div>
              );
            }
            if (pRaw === 'insert') {
              return (
                <div className="pointer-events-none select-none" aria-hidden="true">
                  <FloatingToolPanel
                    panelId="insert"
                    title="Insert Content & Templates"
                    icon={<Plus className="w-3.5 h-3.5" />}
                    defaultPos={{ x: 20, y: 64 }}
                    defaultSize={{ w: 292, h: 410 }}
                    pinned={false}
                    onTogglePin={noop}
                    onClose={noop}
                    forceRotated={forceRotated}
                  >
                    <InsertPanel
                      onSelectTool={noop}
                      onTriggerImageUpload={noop}
                      onTriggerPdfUpload={noop}
                      onOpenTableModal={noop}
                      onOpenPlotterModal={noop}
                      onOpenStickersModal={noop}
                      onInsertImage={noop}
                      onInsertRichText={noop}
                    />
                  </FloatingToolPanel>
                </div>
              );
            }
            if (pRaw === 'pages') {
              const total = Math.max(1, teacherPresence?.totalPages || pages.length);
              const activeIdx = Math.max(0, Math.min(total - 1, teacherPresence?.activePageIndex ?? safePageIndex));
              return (
                <div
                  className="pointer-events-none select-none absolute left-2 top-14 z-30 w-56 rounded-2xl bg-slate-900/95 text-white border border-white/15 shadow-2xl p-2 space-y-1.5"
                  aria-hidden="true"
                >
                  <div className="flex items-center justify-between px-1.5 pb-1 border-b border-white/10">
                    <span className="text-[11px] font-bold">Pages ({total})</span>
                    <span className="text-[10px] text-sky-300 font-semibold">Live</span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 max-h-48 overflow-hidden">
                    {Array.from({ length: Math.min(12, total) }).map((_, idx) => (
                      <div
                        key={idx}
                        className={`h-10 rounded-xl flex items-center justify-center text-[11px] font-bold border ${
                          idx === activeIdx
                            ? 'bg-blue-600 border-blue-300 text-white shadow'
                            : 'bg-white/5 border-white/10 text-slate-300'
                        }`}
                      >
                        P{idx + 1}
                      </div>
                    ))}
                  </div>
                </div>
              );
            }
            if (pRaw === 'search') {
              return (
                <div
                  className={`pointer-events-none select-none absolute ${chromeVisible ? 'bottom-[120px]' : 'bottom-[64px]'} left-1/2 -translate-x-1/2 z-40 w-[min(90vw,340px)] rounded-2xl bg-slate-900/95 border border-white/15 shadow-2xl p-2.5 text-white`}
                  aria-hidden="true"
                >
                  <div className="flex items-center gap-2 text-xs text-slate-300">
                    <SearchIcon className="w-3.5 h-3.5 text-sky-300" />
                    <span>Teacher is searching tools...</span>
                  </div>
                </div>
              );
            }
            return null;
          })()}
        </>
      )}

      {/* =====================================================================
          INTERACTIVE TEACHING OVERLAYS (Ruler, Protractor, Set Square, Spotlight, Curtain, Timer, Formulas)
         ===================================================================== */}
      {showRuler && (
        <InteractiveRuler
          state={rulerState}
          onChange={setRulerState}
          onClose={() => setShowRuler(false)}
          forceRotated={forceRotated}
        />
      )}
      {showProtractor && (
        <InteractiveProtractor
          state={protractorState}
          onChange={setProtractorState}
          onClose={() => setShowProtractor(false)}
          forceRotated={forceRotated}
        />
      )}
      {showSetSquare && (
        <InteractiveSetSquare
          state={setSquareState}
          onChange={setSetSquareState}
          onClose={() => setShowSetSquare(false)}
          forceRotated={forceRotated}
        />
      )}
      {showSpotlight && (
        <SpotlightMask
          onChange={setSpotlightState}
          onClose={() => setShowSpotlight(false)}
          forceRotated={forceRotated}
        />
      )}
      {showCurtain && (
        <ScreenShadeCurtain
          onChange={setCurtainState}
          onClose={() => setShowCurtain(false)}
          forceRotated={forceRotated}
        />
      )}
      {showTimer && (
        <TeachingTimer
          onSyncChange={setTimerState}
          onClose={() => setShowTimer(false)}
          forceRotated={forceRotated}
        />
      )}
      {showCalculator && (
        <FloatingCalculatorWidget
          onSyncChange={setCalculatorState}
          onClose={() => setShowCalculator(false)}
          onInsertResult={(text) => handleInsertFormulaStamp(text)}
          forceRotated={forceRotated}
        />
      )}
      {showFunctionPlotter && (
        <FunctionPlotterModal
          defaultColor={color}
          onInsertSvgImage={handleInsertSvgImage}
          onClose={() => setShowFunctionPlotter(false)}
        />
      )}
      {showTableModal && (
        <TableAndNumberLineModal
          onInsertSvgImage={handleInsertSvgImage}
          onClose={() => setShowTableModal(false)}
        />
      )}
      {showStickersModal && (
        <StickerAndDiagramPicker
          onInsertSvgImage={handleInsertSvgImage}
          onClose={() => setShowStickersModal(false)}
        />
      )}
      {showShortcutsModal && (
        <KeyboardShortcutsModal onClose={() => setShowShortcutsModal(false)} />
      )}
      {showSplitDivider && (
        <div
          className="absolute top-0 bottom-0 z-10 pointer-events-none"
          style={{ left: `${splitPct}%` }}
        >
          <div className="h-full w-0.5 bg-indigo-500/80 relative">
            <div
              onPointerDown={(e) => {
                e.stopPropagation();
                (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                if (!(e.buttons & 1)) return;
                const rect = containerRef.current?.getBoundingClientRect();
                if (!rect || rect.width === 0) return;
                const pct = ((e.clientX - rect.left) / rect.width) * 100;
                setSplitPct(Math.max(15, Math.min(85, pct)));
              }}
              className="pointer-events-auto absolute top-1/2 -translate-y-1/2 -left-3 w-6 h-12 rounded-full bg-indigo-600 text-white shadow-lg flex items-center justify-center cursor-ew-resize text-[10px] font-bold"
              title="Drag to resize Dual-Board Split"
            >
              ⋮
            </div>
          </div>
        </div>
      )}
      {showResourcesDrawer && (
        <div
          data-no-autohide
          onPointerDown={(e) => e.stopPropagation()}
          className={`absolute ${topBarOffsetClass} mt-11 right-2.5 z-40 w-72 max-h-[60vh] rounded-2xl bg-slate-900 border border-white/15 shadow-2xl p-3 text-white flex flex-col gap-2`}
        >
          <div className="flex items-center justify-between pb-1.5 border-b border-white/10">
            <span className="text-xs font-bold flex items-center gap-1.5">
              <Paperclip className="w-3.5 h-3.5 text-sky-400" /> Class Notes & Slides ({classResources.length})
            </span>
            <button
              type="button"
              onClick={() => setShowResourcesDrawer(false)}
              className="w-6 h-6 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          {classResources.length === 0 ? (
            <p className="text-[11px] text-slate-400 py-4 text-center">
              No pre-class notes attached yet. Attach PDFs or images when scheduling a class or in the Resources tab.
            </p>
          ) : (
            <div className="space-y-1.5 overflow-y-auto pr-1">
              {classResources.map((res) => {
                const isImg = res.fileType?.startsWith('image/') || /\.(png|jpe?g|webp|gif)(\?|$)/i.test(res.fileUrl);
                const isPdf =
                  res.fileType?.toLowerCase().includes('pdf') ||
                  /\.pdf(\?|$)/i.test(res.fileUrl || '') ||
                  /\.pdf$/i.test(res.name || '');
                return (
                  <div
                    key={res.id}
                    className="p-2 rounded-xl bg-white/5 border border-white/10 flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="truncate font-semibold text-slate-100">{res.name}</span>
                    {isImg ? (
                      <button
                        type="button"
                        onClick={() => {
                          handleInsertSvgImage(res.fileUrl, res.name);
                          setShowResourcesDrawer(false);
                        }}
                        className="px-2 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-[10px] font-bold shrink-0 cursor-pointer"
                      >
                        Drop
                      </button>
                    ) : isPdf && isTeacher ? (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            importedResourceIdsRef.current.add(res.id);
                            void importPdfFromResource(res);
                            setShowResourcesDrawer(false);
                          }}
                          className="px-2 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-[10px] font-bold cursor-pointer"
                        >
                          Pages
                        </button>
                        <a
                          href={getSafeHref(res.fileUrl)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-[10px] font-bold"
                        >
                          Open
                        </a>
                      </div>
                    ) : (
                      <a
                        href={getSafeHref(res.fileUrl)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-[10px] font-bold shrink-0"
                      >
                        Open
                      </a>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
      {focusZenMode && isTeacher && (
        <button
          type="button"
          onClick={() => setFocusZenMode(false)}
          className="fixed top-3 right-3 z-50 px-3 py-1.5 rounded-full bg-slate-900 border border-white/20 text-white text-xs font-bold shadow-xl flex items-center gap-1.5 cursor-pointer"
        >
          <Eye className="w-3.5 h-3.5 text-sky-400" /> Exit Zen
        </button>
      )}
      {isTeacher && openMenu === 'formulas' && (
        <FormulaStampPicker
          onInsert={handleInsertFormulaStamp}
          onClose={() => setOpenMenu(null)}
          subject={subject}
        />
      )}

      {/* =====================================================================
          TOP SMARTBOARD BAR — Page Controls + Zoom + Actions
         ===================================================================== */}
      <div
        data-no-autohide
        className={`absolute ${topBarOffsetClass} left-2 right-2 z-20 flex items-center justify-between gap-2 pointer-events-none transition-all duration-200`}
      >
        {/* LEFT: Page Navigation (1:1 identical for teacher & read-only student) */}
        <div className={`${isTeacher ? 'pointer-events-auto' : 'pointer-events-none select-none'} flex items-center gap-1.5 min-w-0`}>
          <div className="flex items-center gap-0.5 h-9 px-1 rounded-2xl bg-slate-900/95 text-white shadow-xl border border-white/15">
            {(() => {
              const displayIdx = isTeacher
                ? safePageIndex
                : Math.max(0, Math.min((teacherPresence?.totalPages || pages.length) - 1, teacherPresence?.activePageIndex ?? safePageIndex));
              const displayTotal = isTeacher ? pages.length : Math.max(1, teacherPresence?.totalPages || pages.length);
              const pagesActive = isTeacher
                ? openMenu === 'pages'
                : (teacherPresence?.activePanel || '').toLowerCase() === 'pages';
              return (
                <>
                  <button
                    type="button"
                    onClick={() => isTeacher && handleSwitchPage(safePageIndex - 1)}
                    disabled={displayIdx === 0}
                    className={`w-7 h-7 rounded-xl flex items-center justify-center hover:bg-white/15 disabled:opacity-25 ${isTeacher ? 'cursor-pointer' : ''}`}
                    aria-label="Previous page"
                    title="Previous page (Left Arrow)"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => isTeacher && setOpenMenu((m) => (m === 'pages' ? null : 'pages'))}
                    className={`h-7 px-2.5 rounded-xl flex items-center gap-1.5 text-[11px] font-bold tabular-nums whitespace-nowrap ${isTeacher ? 'cursor-pointer' : ''} ${
                      pagesActive ? 'bg-blue-600 text-white' : 'hover:bg-white/12 text-white'
                    }`}
                    title="All pages overview & reorder"
                  >
                    <Layers className="w-3.5 h-3.5 text-sky-300" />
                    <span>Page {displayIdx + 1} / {displayTotal}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => isTeacher && handleSwitchPage(safePageIndex + 1)}
                    disabled={displayIdx >= displayTotal - 1}
                    className={`w-7 h-7 rounded-xl flex items-center justify-center hover:bg-white/15 disabled:opacity-25 ${isTeacher ? 'cursor-pointer' : ''}`}
                    aria-label="Next page"
                    title="Next page (Right Arrow)"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </>
              );
            })()}
            <div className="w-px h-5 bg-white/15 mx-0.5" />
            <button
              type="button"
              onClick={() => isTeacher && handleAddPage()}
              disabled={isTeacher ? pages.length >= MAX_PAGES : false}
              className={`h-7 px-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-[11px] font-bold flex items-center gap-1 whitespace-nowrap ${isTeacher ? 'cursor-pointer' : ''}`}
              title="Add new page"
            >
              <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>Add</span>
            </button>
          </div>

          <div className="hidden md:flex items-center gap-1 h-9 px-2.5 rounded-2xl bg-slate-900/95 text-white text-[10px] font-semibold border border-white/12 whitespace-nowrap">
            {(() => {
              const effSaveState = isTeacher ? saveState : teacherPresence?.saveState || 'saved';
              if (effSaveState === 'saving') {
                return (
                  <>
                    <Loader2 className="w-3 h-3 animate-spin text-sky-300" />
                    <span>Saving</span>
                  </>
                );
              }
              if (effSaveState === 'error' && isTeacher) {
                return (
                  <button
                    type="button"
                    onClick={() => persistBoard(pages, safePageIndex, true)}
                    className="flex items-center gap-1 text-amber-300 hover:text-amber-200 cursor-pointer"
                    title="Cloud save failed — draft kept locally. Tap to retry."
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Retry save</span>
                  </button>
                );
              }
              return (
                <>
                  <CloudCheck className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Saved</span>
                </>
              );
            })()}
          </div>
        </div>

        {/* RIGHT: Exact 1:1 mirror of Zoom Pill + View Mode + Send Notes + More */}
        <div className={`${isTeacher ? 'pointer-events-auto' : 'pointer-events-none select-none'} flex items-center gap-1.5 shrink-0`}>
          <div className="hidden sm:flex items-center gap-0.5 h-9 px-1 rounded-2xl bg-slate-900/95 text-white border border-white/15 shadow-xl">
            <button
              type="button"
              onClick={() => isTeacher && setZoom((z) => Math.max(0.5, Math.round((z - 0.15) * 100) / 100))}
              className={`w-7 h-7 rounded-xl hover:bg-white/15 flex items-center justify-center ${isTeacher ? 'cursor-pointer' : ''}`}
              title="Zoom out"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => isTeacher && (setZoom(1), setPan({ x: 0, y: 0 }))}
              className={`text-[10px] font-bold tabular-nums px-1.5 h-7 rounded-lg hover:bg-white/15 ${isTeacher ? 'cursor-pointer' : ''}`}
              title="Reset zoom & pan"
            >
              {Math.round((isTeacher ? zoom : teacherPresence?.zoom ?? zoom) * 100)}%
            </button>
            <button
              type="button"
              onClick={() => isTeacher && setZoom((z) => Math.min(3, Math.round((z + 0.15) * 100) / 100))}
              className={`w-7 h-7 rounded-xl hover:bg-white/15 flex items-center justify-center ${isTeacher ? 'cursor-pointer' : ''}`}
              title="Zoom in"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          {(() => {
            const effViewMode = isTeacher ? viewMode : Boolean(teacherPresence?.viewMode);
            return (
              <button
                type="button"
                onClick={() => isTeacher && setViewMode((v) => !v)}
                className={`h-9 px-2.5 rounded-2xl text-[11px] font-bold flex items-center gap-1.5 shadow-xl border whitespace-nowrap ${isTeacher ? 'cursor-pointer' : ''} ${
                  effViewMode
                    ? 'bg-amber-500 border-amber-300 text-slate-950'
                    : 'bg-slate-900/95 hover:bg-slate-800 border-white/15 text-white'
                }`}
                title={effViewMode ? 'View Mode active — tap to resume editing' : 'Switch to View Mode (lock editing)'}
              >
                {effViewMode ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5 text-slate-300" />}
                <span className="hidden lg:inline">{effViewMode ? 'View Mode' : 'View'}</span>
              </button>
            );
          })()}

          {(isTeacher ? Boolean(onSendBoardNotes) : teacherPresence?.showSendNotes !== false) && (
            <button
              type="button"
              onClick={() => isTeacher && handleSendWrittenNotes()}
              disabled={isTeacher ? sendingNotes : false}
              className={`h-9 px-3 rounded-2xl text-[11px] font-bold flex items-center gap-1.5 shadow-xl border ${isTeacher ? 'cursor-pointer' : ''} ${
                isTeacher && sentBadge
                  ? 'bg-emerald-600 border-emerald-400 text-white'
                  : 'bg-blue-600 hover:bg-blue-500 border-blue-400/50 text-white'
              }`}
              title="Send board page to students"
            >
              {isTeacher && sendingNotes ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : isTeacher && sentBadge ? (
                <CheckCircle2 className="w-3.5 h-3.5" />
              ) : (
                <Send className="w-3 h-3" />
              )}
              <span className="hidden sm:inline">{isTeacher && sentBadge ? 'Sent' : 'Send Notes'}</span>
            </button>
          )}

          <div className="relative">
            <button
              type="button"
              onClick={() => isTeacher && setOpenMenu((m) => (m === 'more' ? null : 'more'))}
              aria-label="More board options"
              className={`h-9 w-9 rounded-2xl text-white flex items-center justify-center shadow-xl border border-white/15 ${isTeacher ? 'cursor-pointer' : ''} ${
                (isTeacher ? openMenu === 'more' : (teacherPresence?.activePanel || '').toLowerCase() === 'more')
                  ? 'bg-blue-600'
                  : 'bg-slate-900/90 hover:bg-slate-800'
              }`}
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>

            {isTeacher && openMenu === 'more' && (
              <div className="absolute right-0 top-11 w-60 rounded-2xl bg-slate-900 text-white border border-white/15 shadow-2xl p-2 space-y-1.5 z-40">
                {isTeacher && (
                  <>
                    <button
                      type="button"
                      onClick={() => { setOpenMenu(null); setActivePanel('more'); }}
                      className="w-full h-8 px-2.5 rounded-xl bg-blue-600/20 hover:bg-blue-600/35 text-blue-100 text-xs font-bold flex items-center gap-2 cursor-pointer"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" /> Board Settings &amp; More Tools
                    </button>
                    <div className="h-px bg-white/10 my-1" />
                    <div className="flex items-center justify-between px-2 py-1 sm:hidden">
                      <span className="text-[11px] text-slate-300 font-medium">Zoom</span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setZoom((z) => Math.max(0.5, Math.round((z - 0.15) * 100) / 100))}
                          className="w-6 h-6 rounded bg-white/10 flex items-center justify-center cursor-pointer"
                        >
                          <ZoomOut className="w-3 h-3" />
                        </button>
                        <span className="text-[11px] tabular-nums w-9 text-center">{Math.round(zoom * 100)}%</span>
                        <button
                          type="button"
                          onClick={() => setZoom((z) => Math.min(3, Math.round((z + 0.15) * 100) / 100))}
                          className="w-6 h-6 rounded bg-white/10 flex items-center justify-center cursor-pointer"
                        >
                          <ZoomIn className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }}
                          className="w-6 h-6 rounded bg-white/10 flex items-center justify-center cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => handleExportPng(false)}
                  className="w-full h-8 px-2.5 rounded-xl hover:bg-white/10 text-xs font-medium flex items-center gap-2 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-slate-300" /> Save Page as PNG
                </button>

                {isTeacher && (
                  <>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full h-8 px-2.5 rounded-xl hover:bg-white/10 text-xs font-medium flex items-center gap-2 cursor-pointer"
                    >
                      <FileUp className="w-3.5 h-3.5 text-sky-300" /> Import PDF / Images
                    </button>
                    <div className="h-px bg-white/10 my-1" />
                    <button
                      type="button"
                      onClick={() => handleDuplicatePage(safePageIndex)}
                      className="w-full h-8 px-2.5 rounded-xl hover:bg-white/10 text-xs font-medium flex items-center gap-2 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5 text-slate-300" /> Duplicate Page
                    </button>
                    <button
                      type="button"
                      onClick={() => { setOpenMenu(null); setConfirmClear(true); }}
                      className="w-full h-8 px-2.5 rounded-xl hover:bg-rose-500/25 text-rose-300 text-xs font-medium flex items-center gap-2 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Clear Current Page
                    </button>
                    {pages.length > 1 && (
                      <button
                        type="button"
                        onClick={() => { setOpenMenu(null); handleDeletePage(safePageIndex); }}
                        className="w-full h-8 px-2.5 rounded-xl hover:bg-rose-500/25 text-rose-300 text-xs font-medium flex items-center gap-2 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" /> Delete This Page
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* PDF Import Progress Banner */}
      {importingStatus && (
        <div
          data-no-autohide
          className={`absolute ${chromeVisible ? 'top-[98px]' : 'top-14'} left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-full bg-slate-900/95 text-white border border-blue-400/40 shadow-2xl flex items-center gap-2 text-xs font-bold`}
        >
          <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400" />
          <span>{importingStatus}</span>
        </div>
      )}

      {/* ALL PAGES OVERVIEW POPOVER */}
      {openMenu === 'pages' && (
        <div
          data-no-autohide
          className={`absolute ${chromeVisible ? 'top-[96px]' : 'top-[52px]'} left-2 z-40 w-[min(92vw,420px)] max-h-[60vh] rounded-2xl bg-slate-900 text-white border border-white/15 shadow-2xl p-3 flex flex-col gap-2.5`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-sky-400" />
              <span className="text-xs font-bold">All Board Pages ({pages.length}/{MAX_PAGES})</span>
            </div>
            <div className="flex items-center gap-1.5">
              {isTeacher && (
                <button
                  type="button"
                  onClick={handleAddPage}
                  disabled={pages.length >= MAX_PAGES}
                  className="h-7 px-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> New Page
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpenMenu(null)}
                className="w-7 h-7 rounded-lg hover:bg-white/10 flex items-center justify-center text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="overflow-y-auto grid grid-cols-2 sm:grid-cols-3 gap-2 pr-0.5">
            {pages.map((p, idx) => {
              const isCurrent = idx === safePageIndex;
              const bgMeta = BACKGROUNDS.find((b) => b.id === p.background) || BACKGROUNDS[1];
              const thumbImg = p.elements.find((el) => el.tool === 'image' && el.imageUrl)?.imageUrl;
              return (
                <div
                  key={p.id}
                  className={`rounded-xl p-1.5 border ${
                    isCurrent ? 'bg-blue-600/25 border-blue-400 shadow-md' : 'bg-white/5 border-white/10 hover:border-white/25'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => { handleSwitchPage(idx); setOpenMenu(null); }}
                    className={`w-full h-14 rounded-lg border ${bgMeta.previewClass} flex flex-col items-center justify-center cursor-pointer relative overflow-hidden`}
                  >
                    {thumbImg ? (
                      <img src={thumbImg} alt={p.title} loading="lazy" decoding="async" className="w-full h-full object-contain bg-[#0b1220]" />
                    ) : (
                      <>
                        <span className={`text-sm font-extrabold ${p.background === 'chalk' ? 'text-white' : 'text-slate-800'}`}>
                          {idx + 1}
                        </span>
                        <span className={`text-[9px] font-semibold ${p.background === 'chalk' ? 'text-emerald-200' : 'text-slate-500'}`}>
                          {p.elements.length} item{p.elements.length === 1 ? '' : 's'}
                        </span>
                      </>
                    )}
                    <span className="absolute top-1 left-1 px-1 rounded bg-slate-900/75 text-white text-[8px] font-bold">
                      {idx + 1}
                    </span>
                    {isCurrent && (
                      <span className="absolute top-1 right-1 px-1.5 rounded bg-blue-600 text-white text-[8px] font-bold uppercase">
                        Live
                      </span>
                    )}
                  </button>
                  {isTeacher && (
                    <div className="mt-1 space-y-1">
                      {editingPageTitleIdx === idx ? (
                        <input
                          type="text"
                          value={pageTitleDraft}
                          autoFocus
                          onChange={(e) => setPageTitleDraft(e.target.value)}
                          onBlur={() => {
                            const next = pages.map((pg, i) =>
                              i === idx ? { ...pg, title: pageTitleDraft.trim() || `Page ${idx + 1}` } : pg
                            );
                            setPages(next);
                            persistBoard(next, safePageIndex, true);
                            setEditingPageTitleIdx(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                          }}
                          className="w-full px-1.5 py-0.5 rounded bg-slate-950 border border-sky-400 text-[10px] text-white"
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPageTitleIdx(idx);
                            setPageTitleDraft(p.title || `Page ${idx + 1}`);
                          }}
                          className="w-full text-left text-[9px] font-bold text-slate-300 hover:text-white truncate px-0.5 cursor-pointer"
                          title="Tap to rename page"
                        >
                          {p.title || `Page ${idx + 1}`}
                        </button>
                      )}
                      <div className="flex items-center justify-between gap-0.5">
                        <button
                          type="button"
                          onClick={() => handleMovePage(idx, -1)}
                          disabled={idx === 0}
                          className="w-6 h-5 rounded bg-white/10 hover:bg-white/20 disabled:opacity-25 flex items-center justify-center cursor-pointer"
                        >
                          <ChevronLeft className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDuplicatePage(idx)}
                          className="w-6 h-5 rounded bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
                        >
                          <Copy className="w-2.5 h-2.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeletePage(idx)}
                          disabled={pages.length <= 1}
                          className="w-6 h-5 rounded bg-white/10 hover:bg-rose-500/50 disabled:opacity-25 flex items-center justify-center text-rose-300 cursor-pointer"
                        >
                          <Trash2 className="w-2.5 h-2.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMovePage(idx, 1)}
                          disabled={idx === pages.length - 1}
                          className="w-6 h-5 rounded bg-white/10 hover:bg-white/20 disabled:opacity-25 flex items-center justify-center cursor-pointer"
                        >
                          <ChevronRight className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* =====================================================================
          VIEW MODE BANNER (When Eye View Mode is locked ON)
         ===================================================================== */}
      {isTeacher && viewMode && (
        <div
          data-no-autohide
          className={`absolute ${chromeVisible ? "top-[102px]" : "top-14"} left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-3.5 py-1.5 rounded-2xl bg-amber-500 text-slate-950 border border-amber-300 shadow-2xl text-xs font-bold whitespace-nowrap`}
        >
          <Eye className="w-3.5 h-3.5 shrink-0" />
          <span>View Mode — Editing Locked</span>
          <button
            type="button"
            onClick={() => setViewMode(false)}
            className="ml-1 px-2 py-0.5 rounded-lg bg-slate-950 text-white text-[10px] font-bold hover:bg-slate-800 cursor-pointer"
          >
            Edit Mode
          </button>
        </div>
      )}

      {/* =====================================================================
          STATUS TOAST (Export / Snapshot confirmations)
         ===================================================================== */}
      {statusToast && (
        <div
          data-no-autohide
          className="absolute bottom-16 left-1/2 -translate-x-1/2 z-40 px-3.5 py-1.5 rounded-xl bg-slate-900/95 border border-sky-400/40 text-sky-100 text-xs font-bold shadow-2xl whitespace-nowrap"
        >
          {statusToast}
        </div>
      )}

      {/* =====================================================================
          UNIFIED 1:1 MAIN PROFESSIONAL TOOLBAR (Teacher interactive, Student exact read-only mirror)
          Select | Draw | Eraser | Undo | Redo | Shapes | Math | Calc | Timer | Text | Insert | Pages | Add Page | Enhance | View | More + Layers + Search
         ===================================================================== */}
      {(() => {
        const effZen = isTeacher ? focusZenMode : Boolean(teacherPresence?.focusZenMode);
        const effView = isTeacher ? viewMode : Boolean(teacherPresence?.viewMode);
        if (effZen || effView) return null;

        const effTool = (isTeacher ? tool : teacherPresence?.activeTool || 'pen') as WhiteboardTool;
        const effToolLow = effTool.toLowerCase();
        const effPanel = (isTeacher ? activePanel || '' : teacherPresence?.activePanel || '').toLowerCase();
        const effMenu = isTeacher ? openMenu : (teacherPresence?.activePanel === 'pages' ? 'pages' : null);
        const effCalc = isTeacher ? showCalculator : Boolean(teacherPresence?.overlays?.calculator || teacherPresence?.overlays?.calculatorOpen);
        const effTimer = isTeacher ? showTimer : Boolean(teacherPresence?.overlays?.timer);
        const effSearch = isTeacher ? toolSearchOpen : (teacherPresence?.activePanel || '').toLowerCase() === 'search';
        const effHasUndo = isTeacher ? activePage.elements.length > 0 : Boolean(teacherPresence?.hasUndo);
        const effHasRedo = isTeacher ? (redoStack[activePage.id] || []).length > 0 : Boolean(teacherPresence?.hasRedo);
        const effOrder =
          !isTeacher && Array.isArray(teacherPresence?.toolbarOrder) && teacherPresence.toolbarOrder.length > 0
            ? teacherPresence.toolbarOrder
            : toolbarPrefs.order;
        const effHidden =
          !isTeacher && Array.isArray(teacherPresence?.toolbarHidden)
            ? teacherPresence.toolbarHidden
            : toolbarPrefs.hidden;

        return (
          <div
            data-no-autohide
            className={`absolute ${chromeVisible ? "bottom-[68px]" : "bottom-3"} left-1/2 -translate-x-1/2 z-30 max-w-[98vw] ${
              isTeacher ? "pointer-events-auto" : "pointer-events-none select-none"
            }`}
            aria-label={isTeacher ? "Whiteboard toolbar" : "Teacher live toolbar mirror"}
          >
            <div className="flex items-center gap-0.5 sm:gap-1 px-1.5 sm:px-2 py-1.5 rounded-2xl bg-slate-900/[0.97] text-white border border-white/15 shadow-2xl overflow-x-auto no-scrollbar">
              {effOrder
                .filter((id) => !effHidden.includes(id))
                .map((id) => {
                  const meta = TOOLBAR_META[id];
                  const btnBase = `h-9 px-2 sm:px-2.5 rounded-xl flex items-center justify-center gap-1 text-[10px] font-bold shrink-0 ${
                    isTeacher ? "cursor-pointer" : ""
                  } transition whitespace-nowrap`;

                  if (id === "select") {
                    return (
                      <button key={id} type="button" title={meta.tooltip} onClick={() => isTeacher && switchTool("select")} className={`${btnBase} ${effToolLow === "select" ? "bg-blue-600 text-white" : "text-slate-200 hover:bg-white/10"}`}>
                        <MousePointer2 className="w-4 h-4 shrink-0" />
                        <span>{meta.shortLabel}</span>
                      </button>
                    );
                  }
                  if (id === "drawing") {
                    const active =
                      effPanel === "drawing" ||
                      (STROKE_TOOLS_SET.has(effTool) && effToolLow !== "eraser" && effToolLow !== "areaeraser") ||
                      ['pen', 'pencil', 'calligraphy', 'marker', 'brush', 'finepen', 'thickpen', 'highlighter', 'laser'].includes(effToolLow);
                    return (
                      <button
                        key={id}
                        type="button"
                        title="Tap to draw · Double-tap for pen styles & colors"
                        onClick={() =>
                          isTeacher &&
                          handleToolButtonTap(
                            "drawing",
                            () => {
                              if (!STROKE_TOOLS_SET.has(tool) || tool === "eraser") {
                                const restore = lastDrawToolRef.current && STROKE_TOOLS_SET.has(lastDrawToolRef.current) && lastDrawToolRef.current !== "eraser"
                                  ? lastDrawToolRef.current
                                  : "pen";
                                switchTool(restore);
                              }
                              setActivePanel(null);
                            },
                            () => openOrTogglePanel("drawing")
                          )
                        }
                        className={`${btnBase} ${active ? "bg-blue-600 text-white" : "text-slate-200 hover:bg-white/10"}`}
                      >
                        <Pen className="w-4 h-4 shrink-0" />
                        <span>{meta.shortLabel}</span>
                      </button>
                    );
                  }
                  if (id === "eraser") {
                    const active = effPanel === "eraser" || effToolLow === "eraser" || effToolLow === "areaeraser";
                    return (
                      <button
                        key={id}
                        type="button"
                        title="Tap to erase · Double-tap for eraser options"
                        onClick={() =>
                          isTeacher &&
                          handleToolButtonTap(
                            "eraser",
                            () => {
                              if (tool !== "eraser" && tool !== "areaEraser") switchTool("eraser");
                              setActivePanel(null);
                            },
                            () => openOrTogglePanel("eraser")
                          )
                        }
                        className={`${btnBase} ${active ? "bg-rose-600 text-white" : "text-slate-200 hover:bg-white/10"}`}
                      >
                        <Eraser className="w-4 h-4 shrink-0" />
                        <span>{meta.shortLabel}</span>
                      </button>
                    );
                  }
                  if (id === "undo") {
                    return (
                      <button key={id} type="button" title={meta.tooltip} disabled={!effHasUndo} onClick={() => isTeacher && handleUndo()} className={`${btnBase} text-slate-200 hover:bg-white/10 disabled:opacity-30`}>
                        <Undo2 className="w-4 h-4 shrink-0" />
                        <span className="hidden sm:inline">{meta.shortLabel}</span>
                      </button>
                    );
                  }
                  if (id === "redo") {
                    return (
                      <React.Fragment key={id}>
                        <button type="button" title={meta.tooltip} disabled={!effHasRedo} onClick={() => isTeacher && handleRedo()} className={`${btnBase} text-slate-200 hover:bg-white/10 disabled:opacity-30`}>
                          <Redo2 className="w-4 h-4 shrink-0" />
                          <span className="hidden sm:inline">{meta.shortLabel}</span>
                        </button>
                        <div className="w-px h-5 bg-white/15 mx-0.5 shrink-0" />
                      </React.Fragment>
                    );
                  }
                  if (id === "geometry") {
                    const active =
                      effPanel === "geometry" ||
                      effPanel === "shapes" ||
                      SHAPE_SET.has(effTool) ||
                      effToolLow === "compass" ||
                      (!isTeacher && Boolean(teacherPresence?.overlays?.ruler || teacherPresence?.overlays?.protractor || teacherPresence?.overlays?.setSquare));
                    return (
                      <button
                        key={id}
                        type="button"
                        title="Tap for last shape · Double-tap for all shapes & instruments"
                        onClick={() =>
                          isTeacher &&
                          handleToolButtonTap(
                            "geometry",
                            () => {
                              switchTool(lastShapeVariant || "rect");
                              setActivePanel(null);
                            },
                            () => openOrTogglePanel("geometry")
                          )
                        }
                        className={`${btnBase} ${active ? "bg-blue-600 text-white" : "text-slate-200 hover:bg-white/10"}`}
                      >
                        <Shapes className="w-4 h-4 shrink-0" />
                        <span>{meta.shortLabel}</span>
                      </button>
                    );
                  }
                  if (id === "math") {
                    return (
                      <button key={id} type="button" title={meta.tooltip} onClick={() => isTeacher && openOrTogglePanel("math")} className={`${btnBase} ${effPanel === "math" ? "bg-indigo-600 text-white" : "text-amber-300 hover:bg-white/10"}`}>
                        <Sigma className="w-4 h-4 shrink-0" />
                        <span>{meta.shortLabel}</span>
                      </button>
                    );
                  }
                  if (id === "calculator") {
                    return (
                      <button key={id} type="button" title={meta.tooltip} onClick={() => isTeacher && setShowCalculator((v) => !v)} className={`${btnBase} ${effCalc ? "bg-cyan-600 text-white" : "text-cyan-300 hover:bg-white/10"}`}>
                        <Calculator className="w-4 h-4 shrink-0" />
                        <span>{meta.shortLabel}</span>
                      </button>
                    );
                  }
                  if (id === "timer") {
                    return (
                      <button key={id} type="button" title={meta.tooltip} onClick={() => isTeacher && setShowTimer((v) => !v)} className={`${btnBase} ${effTimer ? "bg-emerald-600 text-white" : "text-emerald-300 hover:bg-white/10"}`}>
                        <Timer className="w-4 h-4 shrink-0" />
                        <span>{meta.shortLabel}</span>
                      </button>
                    );
                  }
                  if (id === "text") {
                    return (
                      <button key={id} type="button" title={meta.tooltip} onClick={() => isTeacher && switchTool("text")} className={`${btnBase} ${effToolLow === "text" ? "bg-blue-600 text-white" : "text-slate-200 hover:bg-white/10"}`}>
                        <Type className="w-4 h-4 shrink-0" />
                        <span>{meta.shortLabel}</span>
                      </button>
                    );
                  }
                  if (id === "insert") {
                    return (
                      <button key={id} type="button" title={meta.tooltip} onClick={() => isTeacher && openOrTogglePanel("insert")} className={`${btnBase} ${effPanel === "insert" ? "bg-teal-600 text-white" : "text-teal-300 hover:bg-white/10"}`}>
                        <Plus className="w-4 h-4 shrink-0" />
                        <span>{meta.shortLabel}</span>
                      </button>
                    );
                  }
                  if (id === "pages") {
                    return (
                      <button key={id} type="button" title={meta.tooltip} onClick={() => isTeacher && setOpenMenu((m) => (m === "pages" ? null : "pages"))} className={`${btnBase} ${effMenu === "pages" ? "bg-blue-600 text-white" : "text-slate-200 hover:bg-white/10"}`}>
                        <Layers className="w-4 h-4 shrink-0" />
                        <span>{meta.shortLabel}</span>
                      </button>
                    );
                  }
                  if (id === "addPage") {
                    return (
                      <button
                        key={id}
                        type="button"
                        title={meta.tooltip}
                        disabled={isTeacher ? pages.length >= MAX_PAGES : false}
                        onClick={() => isTeacher && handleAddPage()}
                        className={`${btnBase} bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-40`}
                      >
                        <Plus className="w-4 h-4 shrink-0 stroke-[2.5]" />
                        <span>{meta.shortLabel}</span>
                      </button>
                    );
                  }
                  if (id === "enhancer") {
                    return (
                      <button key={id} type="button" title={meta.tooltip} onClick={() => isTeacher && openOrTogglePanel("enhancer")} className={`${btnBase} ${effPanel === "enhancer" ? "bg-indigo-600 text-white" : "text-indigo-300 hover:bg-white/10"}`}>
                        <Wand2 className="w-4 h-4 shrink-0" />
                        <span>{meta.shortLabel}</span>
                      </button>
                    );
                  }
                  if (id === "viewMode") {
                    return (
                      <button key={id} type="button" title={meta.tooltip} onClick={() => isTeacher && setViewMode(true)} className={`${btnBase} text-slate-200 hover:bg-amber-500/20 hover:text-amber-200`}>
                        <Eye className="w-4 h-4 shrink-0" />
                        <span className="hidden sm:inline">{meta.shortLabel}</span>
                      </button>
                    );
                  }
                  if (id === "more") {
                    return (
                      <button key={id} type="button" title={meta.tooltip} onClick={() => isTeacher && openOrTogglePanel("more")} className={`${btnBase} ${effPanel === "more" ? "bg-blue-600 text-white" : "text-slate-200 hover:bg-white/10"}`}>
                        <SlidersHorizontal className="w-4 h-4 shrink-0" />
                        <span>{meta.shortLabel}</span>
                      </button>
                    );
                  }
                  return null;
                })}

              <div className="w-px h-5 bg-white/15 mx-0.5 shrink-0" />

              <button type="button" title="Layers & Object Properties" onClick={() => isTeacher && openOrTogglePanel("layers")} className={`h-9 px-2 sm:px-2.5 rounded-xl flex items-center justify-center gap-1 text-[10px] font-bold shrink-0 ${isTeacher ? "cursor-pointer" : ""} whitespace-nowrap ${effPanel === "layers" ? "bg-purple-600 text-white" : "text-slate-200 hover:bg-white/10"}`}>
                <Layers className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">Layers</span>
              </button>

              <button type="button" title="Search any tool, shape, formula or command" onClick={() => isTeacher && (setToolSearchOpen((v) => !v), setToolSearchQuery(""))} className={`h-9 px-2 sm:px-2.5 rounded-xl flex items-center justify-center gap-1 text-[10px] font-bold shrink-0 ${isTeacher ? "cursor-pointer" : ""} whitespace-nowrap ${effSearch ? "bg-sky-600 text-white" : "text-sky-300 hover:bg-white/10"}`}>
                <SearchIcon className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">Search</span>
              </button>
            </div>
          </div>
        );
      })()}

      {/* Universal Tool Search Popover */}
      {isTeacher && toolSearchOpen && !viewMode && (
        <div
          data-no-autohide
          className={`absolute ${chromeVisible ? "bottom-[126px]" : "bottom-[68px]"} left-1/2 -translate-x-1/2 z-40 w-[min(92vw,380px)] rounded-2xl bg-slate-900 border border-white/15 shadow-2xl p-3 text-white space-y-2`}
        >
          <div className="flex items-center gap-2">
            <SearchIcon className="w-4 h-4 text-sky-400 shrink-0" />
            <input autoFocus type="text" value={toolSearchQuery} onChange={(e) => setToolSearchQuery(e.target.value)} placeholder="Search tools: pen, cube, periodic, qr, pdf, ruler..." className="flex-1 bg-transparent text-xs text-white outline-none placeholder:text-slate-400" />
            <button type="button" onClick={() => setToolSearchOpen(false)} className="text-slate-400 hover:text-white cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="max-h-60 overflow-y-auto space-y-1">
            {(() => {
              const q = toolSearchQuery.trim().toLowerCase();
              const entries = [
                ...DRAWING_TOOL_LIST.map((d) => ({ key: "draw-" + d.id, label: d.label, cat: "Drawing", run: () => { switchTool(d.id); setActivePanel("drawing"); } })),
                ...GEOMETRY_TOOLS.map((g) => ({ key: "geo-" + g.id, label: g.label, cat: "Geometry · " + g.category, run: () => { switchTool(g.id); } })),
                { key: "inst-ruler", label: "Digital Ruler / Scale", cat: "Instruments", run: () => setShowRuler((v) => !v) },
                { key: "inst-pro", label: "Protractor (Angles)", cat: "Instruments", run: () => setShowProtractor((v) => !v) },
                { key: "inst-set", label: "Set Square", cat: "Instruments", run: () => setShowSetSquare((v) => !v) },
                { key: "inst-comp", label: "Compass", cat: "Instruments", run: () => switchTool("compass") },
                { key: "p-math", label: "Equation Editor & Symbols", cat: "Mathematics", run: () => setActivePanel("math") },
                { key: "p-calc", label: "Scientific / Graphing / Matrix Calculator", cat: "Mathematics", run: () => setShowCalculator(true) },
                { key: "p-plot", label: "Function Graph Plotter", cat: "Mathematics", run: () => setShowFunctionPlotter(true) },
                { key: "p-chem", label: "Periodic Table & Chemistry", cat: "Chemistry", run: () => setActivePanel("math") },
                { key: "p-enh", label: "AI Handwriting Enhancer", cat: "Teaching", run: () => setActivePanel("enhancer") },
                { key: "p-ins", label: "Insert QR Code / Chart / Rich Text / Template", cat: "Insert", run: () => setActivePanel("insert") },
                { key: "p-pdf", label: "Import PDF / Image", cat: "Insert", run: () => fileInputRef.current?.click() },
                { key: "p-exp", label: "Export All Pages as PDF", cat: "Export", run: handleExportMultipagePdf },
                { key: "p-png", label: "Export Transparent PNG", cat: "Export", run: () => handleExportPng(true) },
                { key: "p-lay", label: "Layers & Object Properties", cat: "Objects", run: () => setActivePanel("layers") },
                { key: "p-spot", label: "Spotlight Focus Mask", cat: "Teaching", run: () => setShowSpotlight((v) => !v) },
                { key: "p-curt", label: "Screen Shade Curtain", cat: "Teaching", run: () => setShowCurtain((v) => !v) },
                { key: "p-timer", label: "Countdown Teaching Timer", cat: "Teaching", run: () => setShowTimer((v) => !v) },
                { key: "p-eye", label: "Eye View Mode (Lock Editing)", cat: "View", run: () => setViewMode(true) },
              ].filter((it) => !q || it.label.toLowerCase().includes(q) || it.cat.toLowerCase().includes(q));
              if (entries.length === 0) return <p className="text-center text-[11px] text-slate-400 py-4">No matching tool found</p>;
              return entries.slice(0, 24).map((it) => (
                <button key={it.key} type="button" onClick={() => { it.run(); setToolSearchOpen(false); }} className="w-full px-2.5 py-2 rounded-xl hover:bg-white/10 flex items-center justify-between gap-2 text-left cursor-pointer">
                  <span className="text-xs font-semibold truncate">{it.label}</span>
                  <span className="text-[9px] font-bold text-slate-400 uppercase shrink-0">{it.cat}</span>
                </button>
              ));
            })()}
          </div>
        </div>
      )}

      {/* =====================================================================
          FLOATING & DOCKABLE TOOL PANELS (One active unless pinned!)
         ===================================================================== */}
      {isTeacher && !viewMode && (activePanel === "drawing" || activePanel === "eraser" || pinnedPanels.includes("drawing") || pinnedPanels.includes("eraser")) && (() => {
        const panelMode: "draw" | "eraser" = activePanel === "eraser" || (activePanel !== "drawing" && pinnedPanels.includes("eraser")) ? "eraser" : "draw";
        const grp = getStyleGroupForTool(tool);
        const curStyle = toolStyles[grp];
        return (
          <FloatingToolPanel
            panelId={panelMode === "eraser" ? "eraser" : "drawing"}
            title={panelMode === "eraser" ? "Eraser & Clear" : "Drawing Tools"}
            icon={panelMode === "eraser" ? <Eraser className="w-3.5 h-3.5" /> : <Pen className="w-3.5 h-3.5" />}
            defaultPos={{ x: 16, y: 74 }}
            defaultSize={{ w: 300, h: 490 }}
            pinned={pinnedPanels.includes(panelMode === "eraser" ? "eraser" : "drawing")}
            onTogglePin={() => togglePinPanel(panelMode === "eraser" ? "eraser" : "drawing")}
            onClose={() => {
              setActivePanel(null);
              setPinnedPanels((p) => p.filter((x) => x !== "drawing" && x !== "eraser"));
            }}
            forceRotated={forceRotated}
          >
            <DrawingToolsPanel
              mode={panelMode}
              onSwitchMode={(m) => setActivePanel(m === "eraser" ? "eraser" : "drawing")}
              activeTool={tool}
              onSelectTool={(t) => switchTool(t)}
              color={curStyle.color || color}
              onChangeColor={(c) => { setColor(c); setToolStyles((prev) => ({ ...prev, [grp]: { ...prev[grp], color: c } })); }}
              strokeWidth={curStyle.width}
              onChangeStrokeWidth={(w) => setToolStyles((prev) => ({ ...prev, [grp]: { ...prev[grp], width: w } }))}
              opacity={curStyle.opacity}
              onChangeOpacity={(o) => setToolStyles((prev) => ({ ...prev, [grp]: { ...prev[grp], opacity: o } }))}
              strokeStyle={strokeStyle}
              onChangeStrokeStyle={setStrokeStyle}
              gradientColor={gradientColor}
              onChangeGradientColor={setGradientColor}
              smoothness={strokeSmoothness}
              onChangeSmoothness={setStrokeSmoothness}
              pressureSensitive={pressureSensitive}
              onTogglePressure={() => setPressureSensitive((v) => !v)}
              eraserMode={eraserMode === "object" ? "stroke" : "partial"}
              onChangeEraserMode={(m) => setEraserMode(m === "stroke" ? "object" : "pixel")}
              eraserSize={toolStyles.eraser.width}
              onChangeEraserSize={(w) => setToolStyles((prev) => ({ ...prev, eraser: { ...prev.eraser, width: w } }))}
              selectedCount={selectedId ? 1 : selectedIds.length}
              onClearSelected={() => {
                if (selectedId) deleteElementById(selectedId);
                else if (selectedIds.length > 0) {
                  const idSet = new Set(selectedIds);
                  const next = pages.map((pg, idx) => idx === safePageIndex ? { ...pg, elements: pg.elements.filter((el) => !idSet.has(el.id)) } : pg);
                  setPages(next);
                  setSelectedIds([]);
                  persistBoard(next, safePageIndex, true);
                }
              }}
              onClearPage={handleClearConfirmed}
              onClearBoard={() => {
                const next = pages.map((pg) => ({ ...pg, elements: [] }));
                setPages(next);
                setSelectedId(null);
                setSelectedIds([]);
                persistBoard(next, safePageIndex, true);
                flashToast("Cleared entire board");
              }}
              customPresets={customPresets}
              onSavePreset={(preset) => {
                const next = [...customPresets, preset].slice(-8);
                setCustomPresets(next);
                try { localStorage.setItem(FAV_BRUSHES_KEY, JSON.stringify(next)); } catch {}
                flashToast("Saved brush preset");
              }}
              onApplyPreset={(p) => {
                switchTool(p.tool);
                setColor(p.color);
                setStrokeStyle(p.strokeStyle);
                const g = getStyleGroupForTool(p.tool);
                setToolStyles((prev) => ({ ...prev, [g]: { color: p.color, width: p.width, opacity: p.opacity } }));
              }}
            />
          </FloatingToolPanel>
        );
      })()}

      {isTeacher && !viewMode && (activePanel === "geometry" || pinnedPanels.includes("geometry")) && (
        <FloatingToolPanel
          panelId="geometry"
          title="Geometry & 55+ Shapes"
          icon={<Shapes className="w-3.5 h-3.5" />}
          defaultPos={{ x: 24, y: 74 }}
          defaultSize={{ w: 320, h: 480 }}
          pinned={pinnedPanels.includes("geometry")}
          onTogglePin={() => togglePinPanel("geometry")}
          onClose={() => { setActivePanel((c) => (c === "geometry" ? null : c)); setPinnedPanels((p) => p.filter((x) => x !== "geometry")); }}
          forceRotated={forceRotated}
        >
          <GeometryPanel
            activeTool={tool}
            onSelectTool={(t) => switchTool(t)}
            showRuler={showRuler}
            onToggleRuler={() => setShowRuler((v) => !v)}
            showProtractor={showProtractor}
            onToggleProtractor={() => setShowProtractor((v) => !v)}
            showSetSquare={showSetSquare}
            onToggleSetSquare={() => setShowSetSquare((v) => !v)}
            showMeasurementsDefault={showMeasurementsDefault}
            onToggleMeasurementsDefault={() => setShowMeasurementsDefault((v) => !v)}
            fillStyle={fillStyle}
            onChangeFillStyle={(m) => { setFillStyle(m); setShapeFilled(m !== "none"); }}
          />
        </FloatingToolPanel>
      )}

      {isTeacher && !viewMode && (activePanel === "math" || pinnedPanels.includes("math")) && (
        <FloatingToolPanel
          panelId="math"
          title="Math, Equations & Science"
          icon={<Sigma className="w-3.5 h-3.5" />}
          defaultPos={{ x: 34, y: 74 }}
          defaultSize={{ w: 332, h: 500 }}
          pinned={pinnedPanels.includes("math")}
          onTogglePin={() => togglePinPanel("math")}
          onClose={() => { setActivePanel((c) => (c === "math" ? null : c)); setPinnedPanels((p) => p.filter((x) => x !== "math")); }}
          forceRotated={forceRotated}
        >
          <MathAndEquationPanel
            onInsertText={(txt) => handleInsertFormulaStamp(txt)}
            onInsertImage={(url, label) => handleInsertSvgImage(url, label)}
          />
        </FloatingToolPanel>
      )}

      {isTeacher && !viewMode && (activePanel === "insert" || pinnedPanels.includes("insert")) && (
        <FloatingToolPanel
          panelId="insert"
          title="Insert Content & Templates"
          icon={<Plus className="w-3.5 h-3.5" />}
          defaultPos={{ x: 40, y: 74 }}
          defaultSize={{ w: 312, h: 460 }}
          pinned={pinnedPanels.includes("insert")}
          onTogglePin={() => togglePinPanel("insert")}
          onClose={() => { setActivePanel((c) => (c === "insert" ? null : c)); setPinnedPanels((p) => p.filter((x) => x !== "insert")); }}
          forceRotated={forceRotated}
        >
          <InsertPanel
            onSelectTool={(t) => { switchTool(t); setActivePanel(null); }}
            onTriggerImageUpload={() => fileInputRef.current?.click()}
            onTriggerPdfUpload={() => fileInputRef.current?.click()}
            onOpenTableModal={() => setShowTableModal(true)}
            onOpenPlotterModal={() => setShowFunctionPlotter(true)}
            onOpenStickersModal={() => setShowStickersModal(true)}
            onInsertImage={(url, label) => handleInsertSvgImage(url, label)}
            onInsertRichText={(text, opts) => {
              commitElement({
                id: "txt_" + Date.now(),
                tool: "text",
                color,
                width: opts.fontSize,
                fontSize: opts.fontSize,
                fontWeight: opts.bold ? "bold" : "normal",
                fontStyle: opts.italic ? "italic" : "normal",
                textUnderline: opts.underline,
                textAlign: opts.align,
                textBg: opts.bg || undefined,
                x1: 120,
                y1: 120,
                text,
                layerId: activeLayerId,
                createdAt: Date.now(),
              });
              flashToast("Inserted formatted text");
            }}
          />
        </FloatingToolPanel>
      )}

      {isTeacher && !viewMode && (activePanel === "enhancer" || pinnedPanels.includes("enhancer")) && (
        <FloatingToolPanel
          panelId="enhancer"
          title="Handwriting Enhancer"
          icon={<Wand2 className="w-3.5 h-3.5" />}
          defaultPos={{ x: 48, y: 74 }}
          defaultSize={{ w: 300, h: 440 }}
          pinned={pinnedPanels.includes("enhancer")}
          onTogglePin={() => togglePinPanel("enhancer")}
          onClose={() => {
            setEnhancerPreview(null);
            setActivePanel((c) => (c === "enhancer" ? null : c));
            setPinnedPanels((p) => p.filter((x) => x !== "enhancer"));
          }}
          forceRotated={forceRotated}
        >
          <HandwritingEnhancerPanel
            strength={enhancerStrength}
            onChangeStrength={setEnhancerStrength}
            smoothCurves={enhancerSmooth}
            onToggleSmooth={() => setEnhancerSmooth((v) => !v)}
            straightenBaseline={enhancerBaseline}
            onToggleBaseline={() => setEnhancerBaseline((v) => !v)}
            normalizeSpacing={enhancerSpacing}
            onToggleSpacing={() => setEnhancerSpacing((v) => !v)}
            autoMode={enhancerAutoMode}
            onToggleAutoMode={() => setEnhancerAutoMode((v) => !v)}
            scope={enhancerScope}
            onChangeScope={setEnhancerScope}
            selectedCount={selectedId ? 1 : selectedIds.length}
            hasPreview={Boolean(enhancerPreview && enhancerPreview.pageId === activePage.id)}
            previewCount={enhancerPreview?.modifiedCount || 0}
            onPreview={() => {
              const targetIds = enhancerScope === "selected" ? (selectedId ? [selectedId] : selectedIds) : undefined;
              const result = enhanceHandwritingElements(activePage.elements, {
                strength: enhancerStrength,
                smoothCurves: enhancerSmooth,
                straightenBaseline: enhancerBaseline,
                normalizeSpacing: enhancerSpacing,
                selectedIds: targetIds,
              });
              if (result.modifiedCount === 0) {
                flashToast("No handwriting strokes found to enhance");
                return;
              }
              setEnhancerPreview({ pageId: activePage.id, elements: result.elements, modifiedCount: result.modifiedCount });
            }}
            onAccept={() => {
              if (!enhancerPreview || enhancerPreview.pageId !== activePage.id) return;
              const next = pages.map((pg, i) => (i === safePageIndex ? { ...pg, elements: enhancerPreview.elements } : pg));
              setPages(next);
              setEnhancerPreview(null);
              persistBoard(next, safePageIndex, true);
              flashToast("Enhanced " + enhancerPreview.modifiedCount + " strokes");
            }}
            onCancelPreview={() => setEnhancerPreview(null)}
          />
        </FloatingToolPanel>
      )}

      {isTeacher && !viewMode && (activePanel === "layers" || pinnedPanels.includes("layers")) && (
        <FloatingToolPanel
          panelId="layers"
          title="Layers & Object Properties"
          icon={<Layers className="w-3.5 h-3.5" />}
          defaultPos={{ x: 56, y: 74 }}
          defaultSize={{ w: 300, h: 470 }}
          pinned={pinnedPanels.includes("layers")}
          onTogglePin={() => togglePinPanel("layers")}
          onClose={() => { setActivePanel((c) => (c === "layers" ? null : c)); setPinnedPanels((p) => p.filter((x) => x !== "layers")); }}
          forceRotated={forceRotated}
        >
          <LayersAndObjectPanel
            layers={activePage.layers && activePage.layers.length > 0 ? activePage.layers : [{ id: "layer-default", name: "Main Layer", visible: true, locked: false }]}
            activeLayerId={activeLayerId}
            onSelectLayer={setActiveLayerId}
            onAddLayer={() => {
              const curLayers: WhiteboardLayer[] = activePage.layers && activePage.layers.length > 0
                ? activePage.layers
                : [{ id: "layer-default", name: "Main Layer", visible: true, locked: false }];
              const newL: WhiteboardLayer = { id: "layer-" + Date.now(), name: "Layer " + (curLayers.length + 1), visible: true, locked: false };
              const next = pages.map((pg, i) => (i === safePageIndex ? { ...pg, layers: [...curLayers, newL] } : pg));
              setPages(next);
              setActiveLayerId(newL.id);
              persistBoard(next, safePageIndex, true);
            }}
            onRenameLayer={(lid, name) => {
              const curLayers = activePage.layers || [{ id: "layer-default", name: "Main Layer", visible: true, locked: false }];
              const next = pages.map((pg, i) => (i === safePageIndex ? { ...pg, layers: curLayers.map((l) => (l.id === lid ? { ...l, name } : l)) } : pg));
              setPages(next);
              persistBoard(next, safePageIndex, true);
            }}
            onToggleLayerVisible={(lid) => {
              const curLayers = activePage.layers || [{ id: "layer-default", name: "Main Layer", visible: true, locked: false }];
              const next = pages.map((pg, i) => (i === safePageIndex ? { ...pg, layers: curLayers.map((l) => (l.id === lid ? { ...l, visible: !l.visible } : l)) } : pg));
              setPages(next);
              persistBoard(next, safePageIndex, true);
            }}
            onToggleLayerLocked={(lid) => {
              const curLayers = activePage.layers || [{ id: "layer-default", name: "Main Layer", visible: true, locked: false }];
              const next = pages.map((pg, i) => (i === safePageIndex ? { ...pg, layers: curLayers.map((l) => (l.id === lid ? { ...l, locked: !l.locked } : l)) } : pg));
              setPages(next);
              persistBoard(next, safePageIndex, true);
            }}
            onDeleteLayer={(lid) => {
              const curLayers = (activePage.layers || []).filter((l) => l.id !== lid);
              if (curLayers.length === 0) return;
              const next = pages.map((pg, i) => (i === safePageIndex ? { ...pg, layers: curLayers, elements: pg.elements.filter((el) => el.layerId !== lid) } : pg));
              setPages(next);
              setActiveLayerId(curLayers[0].id);
              persistBoard(next, safePageIndex, true);
            }}
            onMoveLayer={(lid, dir) => {
              const curLayers = [...(activePage.layers || [{ id: "layer-default", name: "Main Layer", visible: true, locked: false }])];
              const idx = curLayers.findIndex((l) => l.id === lid);
              const target = idx + dir;
              if (idx < 0 || target < 0 || target >= curLayers.length) return;
              const [moved] = curLayers.splice(idx, 1);
              curLayers.splice(target, 0, moved);
              const next = pages.map((pg, i) => (i === safePageIndex ? { ...pg, layers: curLayers } : pg));
              setPages(next);
              persistBoard(next, safePageIndex, true);
            }}
            selectedElements={selectedElement ? [selectedElement] : activePage.elements.filter((el) => selectedIds.includes(el.id))}
            onAlign={(mode) => {
              if (!selectedElement) return;
              const box = getElementBounds(selectedElement);
              if (!box) return;
              const W = 900, H = 520;
              let dx = 0, dy = 0;
              if (mode === "left") dx = 24 - box.x1;
              if (mode === "center") dx = W / 2 - (box.x1 + box.x2) / 2;
              if (mode === "right") dx = W - 24 - box.x2;
              if (mode === "top") dy = 60 - box.y1;
              if (mode === "middle") dy = H / 2 - (box.y1 + box.y2) / 2;
              if (mode === "bottom") dy = H - 60 - box.y2;
              replaceElement({
                ...selectedElement,
                x1: selectedElement.x1 !== undefined ? selectedElement.x1 + dx : undefined,
                x2: selectedElement.x2 !== undefined ? selectedElement.x2 + dx : undefined,
                y1: selectedElement.y1 !== undefined ? selectedElement.y1 + dy : undefined,
                y2: selectedElement.y2 !== undefined ? selectedElement.y2 + dy : undefined,
                points: selectedElement.points?.map((p) => ({ x: p.x + dx, y: p.y + dy })),
              }, true);
            }}
            onDistribute={() => flashToast("Select 3+ objects to distribute evenly")}
            onZOrder={(mode) => { if (mode === "front" || mode === "forward") handleLayerMove("front"); else handleLayerMove("back"); }}
            onGroupToggle={() => {
              if (!selectedElement) return;
              replaceElement({ ...selectedElement, groupId: selectedElement.groupId ? undefined : "grp_" + Date.now() }, true);
            }}
            onDuplicate={() => {
              if (!selectedElement) return;
              commitElement({
                ...selectedElement,
                id: "dup_" + Date.now(),
                x1: selectedElement.x1 !== undefined ? selectedElement.x1 + 22 : undefined,
                x2: selectedElement.x2 !== undefined ? selectedElement.x2 + 22 : undefined,
                y1: selectedElement.y1 !== undefined ? selectedElement.y1 + 22 : undefined,
                y2: selectedElement.y2 !== undefined ? selectedElement.y2 + 22 : undefined,
                points: selectedElement.points?.map((p) => ({ x: p.x + 22, y: p.y + 22 })),
                createdAt: Date.now(),
              });
            }}
            onDeleteSelected={() => { if (selectedElement) deleteElementById(selectedElement.id); }}
            onToggleLockSelected={() => {
              if (!selectedElement) return;
              replaceElement({ ...selectedElement, locked: !selectedElement.locked }, true);
            }}
            onPatchSelected={(patch) => {
              if (!selectedElement) return;
              replaceElement({ ...selectedElement, ...patch }, true);
            }}
          />
        </FloatingToolPanel>
      )}

      {isTeacher && !viewMode && (activePanel === "more" || pinnedPanels.includes("more")) && (
        <FloatingToolPanel
          panelId="more"
          title="Board Settings & More Tools"
          icon={<SlidersHorizontal className="w-3.5 h-3.5" />}
          defaultPos={{ x: 60, y: 74 }}
          defaultSize={{ w: 320, h: 490 }}
          pinned={pinnedPanels.includes("more")}
          onTogglePin={() => togglePinPanel("more")}
          onClose={() => { setActivePanel((c) => (c === "more" ? null : c)); setPinnedPanels((p) => p.filter((x) => x !== "more")); }}
          forceRotated={forceRotated}
        >
          <MoreToolsPanel
            background={activePage.background}
            customBgColor={activePage.customBgColor || "#ffffff"}
            onChangeBg={handleChangeBackground}
            snapToGrid={gridSnap}
            onToggleSnap={() => setGridSnap((v) => !v)}
            mirrorMode={symmetryMode !== "off"}
            onToggleMirror={() => setSymmetryMode((m) => (m === "off" ? "v" : "off"))}
            splitBoard={showSplitDivider}
            onToggleSplit={() => setShowSplitDivider((v) => !v)}
            showSpotlight={showSpotlight}
            onToggleSpotlight={() => setShowSpotlight((v) => !v)}
            showCurtain={showCurtain}
            onToggleCurtain={() => setShowCurtain((v) => !v)}
            showTimer={showTimer}
            onToggleTimer={() => setShowTimer((v) => !v)}
            onExportPng={handleExportPng}
            onExportPdf={handleExportMultipagePdf}
            snapshots={snapshots.map(({ id, label, timestamp, pageCount }) => ({ id, label, timestamp, pageCount }))}
            onSaveSnapshot={() => {
              const snap = {
                id: "snap_" + Date.now(),
                label: "Checkpoint " + (snapshots.length + 1),
                timestamp: Date.now(),
                pageCount: pages.length,
                pages: JSON.parse(JSON.stringify(pages)),
              };
              setSnapshots((prev) => [snap, ...prev].slice(0, 8));
              flashToast("Saved board checkpoint");
            }}
            onRestoreSnapshot={(id) => {
              const found = snapshots.find((s) => s.id === id);
              if (!found) return;
              const restored = JSON.parse(JSON.stringify(found.pages));
              setPages(restored);
              setActivePageIndex(0);
              persistBoard(restored, 0, true);
              flashToast("Restored " + found.label);
            }}
            hiddenToolbarItems={toolbarPrefs.hidden}
            onToggleToolbarItem={(id) => {
              const hidden = toolbarPrefs.hidden.includes(id)
                ? toolbarPrefs.hidden.filter((x) => x !== id)
                : [...toolbarPrefs.hidden, id];
              updateToolbarPrefs({ ...toolbarPrefs, hidden });
            }}
            onResetToolbar={() => {
              updateToolbarPrefs({ order: [...DEFAULT_TOOLBAR_ORDER], hidden: [], favorites: [], recent: [] });
              flashToast("Reset toolbar layout");
            }}
            onOpenShortcuts={() => setShowShortcutsModal(true)}
            onOpenResources={classResources.length > 0 ? () => setShowResourcesDrawer(true) : undefined}
          />
        </FloatingToolPanel>
      )}

      {/* Text / Equation / Sticky Note Input Popover */}
      {textModal && (
        <div
          data-no-autohide
          className="absolute inset-x-4 top-14 max-w-md mx-auto bg-white text-slate-900 rounded-2xl border border-slate-300 shadow-2xl p-3 space-y-2 z-40"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold">
              {textModal.editElementId
                ? textModal.isNote ? 'Edit Sticky Note' : 'Edit Text'
                : textModal.isNote ? 'Add Sticky Note' : 'Add Text / Equation'}
            </span>
            <button type="button" onClick={() => setTextModal(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
          {textModal.isNote && (
            <div className="flex items-center gap-2">
              {NOTE_COLORS.map((nc) => (
                <button
                  key={nc}
                  type="button"
                  onClick={() => setNoteColor(nc)}
                  className={`w-6 h-6 rounded-full border-2 cursor-pointer ${
                    noteColor === nc ? 'border-slate-900 scale-110' : 'border-slate-300'
                  }`}
                  style={{ backgroundColor: nc }}
                />
              ))}
            </div>
          )}
          <textarea
            autoFocus
            dir="ltr"
            rows={2}
            value={textModal.value}
            onChange={(e) => setTextModal({ ...textModal, value: e.target.value })}
            placeholder={
              textModal.isNote
                ? 'Write key formula, trick, or reminder...'
                : 'Type text or equation (e.g., F = ma, E = mc²)'
            }
            className="w-full p-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 select-text"
          />
          <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
            {EQUATION_SYMBOLS.map((sym) => (
              <button
                key={sym}
                type="button"
                onClick={() => setTextModal({ ...textModal, value: textModal.value + sym })}
                className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-blue-100 text-xs font-bold text-slate-800 cursor-pointer"
              >
                {sym}
              </button>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setTextModal(null)}
              className="px-3 py-1.5 rounded-xl bg-slate-100 text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handlePlaceText}
              className="px-3.5 py-1.5 rounded-xl bg-blue-600 text-white text-xs font-semibold cursor-pointer"
            >
              {textModal.editElementId ? 'Save' : 'Place'}
            </button>
          </div>
        </div>
      )}

      {/* Clear confirmation modal */}
      {confirmClear && (
        <div data-no-autohide className="absolute inset-0 bg-black/45 flex items-center justify-center p-4 z-40">
          <div className="w-full max-w-xs bg-white text-slate-900 rounded-2xl p-5 text-center shadow-2xl space-y-3">
            <p className="text-sm font-bold">Clear Page {safePageIndex + 1}?</p>
            <p className="text-xs text-slate-500">
              All items on this page will be cleared for everyone. You can still Undo right after.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="flex-1 h-9 rounded-xl bg-slate-100 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleClearConfirmed}
                className="flex-1 h-9 rounded-xl bg-rose-600 text-white text-xs font-semibold cursor-pointer"
              >
                Clear Page
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});

LiveWhiteboard.displayName = 'LiveWhiteboard';
