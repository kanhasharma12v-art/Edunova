import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Pen,
  Pencil,
  Highlighter,
  Eraser,
  Sparkles,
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
} from 'lucide-react';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { humanizeAIText } from '../lib/humanizeText';
import { db } from '../lib/firebase';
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
} from './WhiteboardTeachingOverlays';
import type {
  WhiteboardBackground,
  WhiteboardElement,
  WhiteboardPage,
  WhiteboardPoint,
  WhiteboardTool,
} from '../types';

export interface LiveWhiteboardProps {
  classId: string;
  subject?: string;
  isTeacher: boolean;
  chromeVisible?: boolean;
  forceRotated?: boolean;
  onShareSmartNote?: (text: string) => void;
  onBoardTextChange?: (summary: string) => void;
  onSendBoardNotes?: (payload: {
    imageUrl: string;
    pageTitle: string;
    textSummary: string;
    pageCount: number;
  }) => Promise<void> | void;
  onCanvasReady?: (canvas: HTMLCanvasElement | null, background: WhiteboardBackground) => void;
}

const MAX_PAGES = 30;
const COLORS = ['#0f172a', '#ffffff', '#2563eb', '#dc2626', '#059669', '#d97706', '#7c3aed', '#facc15'];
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
  { id: 'dotted', label: 'Dots', previewClass: 'bg-slate-50 border-slate-300' },
  { id: 'ruled', label: 'Ruled', previewClass: 'bg-amber-50/70 border-blue-200' },
  { id: 'isometric', label: 'Iso', previewClass: 'bg-slate-50 border-cyan-300' },
  { id: 'greenboard', label: 'Green', previewClass: 'bg-[#124532] border-emerald-500' },
  { id: 'chalk', label: 'Chalk', previewClass: 'bg-[#14241e] border-emerald-700' },
];

const LASER_COLORS = ['#f43f5e', '#06b6d4', '#84cc16', '#f59e0b'];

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
  | 'axes';

const SHAPE_TOOLS: Array<{ id: ShapeVariant; label: string; icon: React.ReactNode }> = [
  { id: 'line', label: 'Line', icon: <Minus className="w-4 h-4 -rotate-45" /> },
  { id: 'dashedLine', label: 'Dashed', icon: <DashedLineIcon className="w-4 h-4" /> },
  { id: 'arrow', label: 'Arrow', icon: <ArrowUpRight className="w-4 h-4" /> },
  { id: 'doubleArrow', label: '2-Way', icon: <MoveHorizontal className="w-4 h-4" /> },
  { id: 'rect', label: 'Rect', icon: <Square className="w-4 h-4" /> },
  { id: 'circle', label: 'Circle', icon: <Circle className="w-4 h-4" /> },
  { id: 'triangle', label: 'Triangle', icon: <Triangle className="w-4 h-4" /> },
  { id: 'rightTriangle', label: 'Right Δ', icon: <RightTriangleIcon className="w-4 h-4" /> },
  { id: 'diamond', label: 'Diamond', icon: <Diamond className="w-4 h-4" /> },
  { id: 'axes', label: 'XY Axes', icon: <Axis3d className="w-4 h-4" /> },
];

const SHAPE_SET = new Set<WhiteboardTool>(SHAPE_TOOLS.map((s) => s.id));

function getStyleGroupForTool(t: WhiteboardTool): StyleGroupKey {
  if (t === 'pen') return 'pen';
  if (t === 'pencil') return 'pencil';
  if (t === 'calligraphy') return 'calligraphy';
  if (t === 'highlighter') return 'highlighter';
  if (t === 'eraser') return 'eraser';
  if (t === 'compass') return 'compass';
  if (t === 'laser') return 'laser';
  if (SHAPE_SET.has(t)) return 'shapes';
  if (t === 'text') return 'text';
  if (t === 'note') return 'note';
  return 'pen';
}

/** Recognizes rough freehand strokes as clean geometric shapes (line, circle, rect, triangle). */
function detectSmartShape(
  el: WhiteboardElement
): WhiteboardElement | null {
  const pts = el.points;
  if (!pts || pts.length < 6) return null;

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let pathLen = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
    if (i > 0) pathLen += Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y);
  }
  const w = maxX - minX;
  const h = maxY - minY;
  if (pathLen < 35) return null;

  const first = pts[0];
  const last = pts[pts.length - 1];
  const endDist = Math.hypot(last.x - first.x, last.y - first.y);

  // Straight line check
  if (endDist > 30 && pathLen / Math.max(1, endDist) < 1.14) {
    return {
      ...el,
      tool: 'line',
      points: undefined,
      x1: first.x,
      y1: first.y,
      x2: last.x,
      y2: last.y,
    };
  }

  // Closed shape check (start & end close relative to bounding box)
  const diag = Math.hypot(w, h);
  if (diag < 36 || endDist > diag * 0.42) return null;

  // Circle / Ellipse check via radial variance
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const rx = Math.max(1, w / 2);
  const ry = Math.max(1, h / 2);
  let sumDev = 0;
  for (const p of pts) {
    const nx = (p.x - cx) / rx;
    const ny = (p.y - cy) / ry;
    sumDev += Math.abs(Math.hypot(nx, ny) - 1);
  }
  const avgDev = sumDev / pts.length;
  if (avgDev < 0.2) {
    return {
      ...el,
      tool: 'circle',
      points: undefined,
      x1: minX,
      y1: minY,
      x2: maxX,
      y2: maxY,
    };
  }

  // Bounding-box edge closeness -> Rectangle vs Triangle
  let nearRectEdge = 0;
  const edgeTol = Math.max(12, diag * 0.12);
  for (const p of pts) {
    if (
      Math.abs(p.x - minX) < edgeTol ||
      Math.abs(p.x - maxX) < edgeTol ||
      Math.abs(p.y - minY) < edgeTol ||
      Math.abs(p.y - maxY) < edgeTol
    ) {
      nearRectEdge++;
    }
  }
  if (nearRectEdge / pts.length > 0.78 && w > 24 && h > 24) {
    return {
      ...el,
      tool: 'rect',
      points: undefined,
      x1: minX,
      y1: minY,
      x2: maxX,
      y2: maxY,
    };
  }

  // Triangle check: points near upper peak and wide lower base
  if (w > 28 && h > 28) {
    const topPts = pts.filter((p) => p.y < minY + h * 0.28);
    const botPts = pts.filter((p) => p.y > maxY - h * 0.28);
    const topSpan = topPts.length ? Math.max(...topPts.map((p) => p.x)) - Math.min(...topPts.map((p) => p.x)) : w;
    const botSpan = botPts.length ? Math.max(...botPts.map((p) => p.x)) - Math.min(...botPts.map((p) => p.x)) : 0;
    if (topSpan < w * 0.42 && botSpan > w * 0.65) {
      return {
        ...el,
        tool: 'triangle',
        points: undefined,
        x1: minX,
        y1: minY,
        x2: maxX,
        y2: maxY,
      };
    }
  }

  return null;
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

function drawBackgroundOnContext(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  bg: WhiteboardBackground
) {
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

function drawElement(ctx: CanvasRenderingContext2D, el: WhiteboardElement) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const customOpacity =
    typeof el.opacity === 'number' ? Math.max(0.08, Math.min(1, el.opacity)) : undefined;

  if (el.tool === 'highlighter') {
    ctx.globalAlpha = customOpacity ?? 0.34;
    ctx.strokeStyle = el.color;
    ctx.lineWidth = Math.max(6, el.width);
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

  if (el.tool === 'calligraphy' && el.points && el.points.length > 0) {
    drawCalligraphyStroke(ctx, el.points, Math.max(3, el.width));
  } else if (
    (el.tool === 'pen' || el.tool === 'pencil' || el.tool === 'highlighter' || el.tool === 'eraser') &&
    el.points &&
    el.points.length > 0
  ) {
    drawSmoothStroke(ctx, el.points);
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
    if (el.filled) {
      ctx.save();
      ctx.globalAlpha = (customOpacity ?? 1) * 0.2;
      ctx.fillStyle = el.color;
      ctx.fillRect(el.x1, el.y1, el.x2 - el.x1, el.y2 - el.y1);
      ctx.restore();
    }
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
    if (el.filled) {
      ctx.save();
      ctx.globalAlpha = (customOpacity ?? 1) * 0.2;
      ctx.fillStyle = el.color;
      ctx.fill();
      ctx.restore();
    }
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
    if (el.filled) {
      ctx.save();
      ctx.globalAlpha = (customOpacity ?? 1) * 0.2;
      ctx.fillStyle = el.color;
      ctx.fill();
      ctx.restore();
    }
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
    if (el.filled) {
      ctx.save();
      ctx.globalAlpha = (customOpacity ?? 1) * 0.2;
      ctx.fillStyle = el.color;
      ctx.fill();
      ctx.restore();
    }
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
    if (el.filled) {
      ctx.save();
      ctx.globalAlpha = (customOpacity ?? 1) * 0.2;
      ctx.fillStyle = el.color;
      ctx.fill();
      ctx.restore();
    }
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
    ctx.font = `600 ${size}px "Plus Jakarta Sans", sans-serif`;
    ctx.textBaseline = 'top';
    const lines = el.text.split('\n');
    lines.forEach((line, idx) => {
      ctx.fillText(line, el.x1!, el.y1! + idx * (size * 1.28));
    });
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
    ctx.shadowColor = 'rgba(15,23,42,0.22)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 6;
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

export const LiveWhiteboard: React.FC<LiveWhiteboardProps> = ({
  classId,
  subject,
  isTeacher,
  chromeVisible = false,
  forceRotated = false,
  onShareSmartNote,
  onBoardTextChange,
  onSendBoardNotes,
  onCanvasReady,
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
  const [noteColor, setNoteColor] = useState(NOTE_COLORS[0]);
  const [autoShapeEnabled, setAutoShapeEnabled] = useState(false);

  // Interactive Teaching Overlays
  const [showRuler, setShowRuler] = useState(false);
  const [rulerState, setRulerState] = useState<RulerState>({ x: 140, y: 180, angle: 0, length: 380 });
  const [showProtractor, setShowProtractor] = useState(false);
  const [protractorState, setProtractorState] = useState<ProtractorState>({ x: 220, y: 130, angle: 0, radius: 130 });
  const [showSetSquare, setShowSetSquare] = useState(false);
  const [setSquareState, setSetSquareState] = useState<SetSquareState>({ x: 260, y: 150, angle: 0, size: 170 });
  const [showSpotlight, setShowSpotlight] = useState(false);
  const [showCurtain, setShowCurtain] = useState(false);
  const [showTimer, setShowTimer] = useState(false);

  // Independent color, thickness & opacity settings per tool group
  const [toolStyles, setToolStyles] = useState<Record<StyleGroupKey, ToolStyle>>(() => ({
    ...DEFAULT_TOOL_STYLES,
  }));

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [draftElement, setDraftElement] = useState<WhiteboardElement | null>(null);
  const [laserPos, setLaserPos] = useState<WhiteboardPoint | null>(null);
  const [laserTrail, setLaserTrail] = useState<WhiteboardPoint[]>([]);
  const [eraserCursor, setEraserCursor] = useState<WhiteboardPoint | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [openMenu, setOpenMenu] = useState<DockPopover>(null);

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
  }, [toolStyles]);

  // Selection tool state
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const dragStateRef = useRef<{
    kind: 'move' | 'resize';
    handle?: ResizeHandle;
    startPt: WhiteboardPoint;
    origEl: WhiteboardElement;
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

  // AI Smart Board panel
  const [isSmartOpen, setIsSmartOpen] = useState(false);
  const [smartLoading, setSmartLoading] = useState(false);
  const [smartOutput, setSmartOutput] = useState<string>('');
  const [smartError, setSmartError] = useState<string | null>(null);
  const [smartShared, setSmartShared] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const safePageIndex = Math.min(pages.length - 1, Math.max(0, activePageIndex));
  const activePage = pages[safePageIndex] || pages[0];
  const styleKey = getStyleGroupForTool(tool);
  const isShapeActive = SHAPE_SET.has(tool);

  const selectedElement = selectedId
    ? activePage.elements.find((el) => el.id === selectedId) || null
    : null;
  const selectedBounds = selectedElement ? getElementBounds(selectedElement) : null;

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
    }
  }, [tool]);

  // Report live canvas ref for full-class video recording compositor
  useEffect(() => {
    onCanvasReady?.(canvasRef.current, activePage?.background || 'grid');
    return () => onCanvasReady?.(null, 'grid');
  }, [onCanvasReady, activePage?.background]);

  // Subscribe to Firestore real-time whiteboard state (echo-protected for teacher)
  useEffect(() => {
    const boardRef = doc(db, 'liveClasses', classId, 'whiteboard', 'state');
    const unsub = onSnapshot(
      boardRef,
      (snap) => {
        if (!snap.exists()) {
          hasHydratedRemoteRef.current = true;
          return;
        }
        const data = snap.data() as {
          pages?: WhiteboardPage[];
          activePageIndex?: number;
        };
        if (!Array.isArray(data.pages) || data.pages.length === 0) return;

        if (isTeacher) {
          const recentlyEdited = Date.now() - lastLocalEditAtRef.current < 4000;
          if (hasHydratedRemoteRef.current && (recentlyEdited || isSavingRef.current || saveTimerRef.current)) {
            return;
          }
          if (!hasHydratedRemoteRef.current && lastLocalEditAtRef.current > 0) {
            hasHydratedRemoteRef.current = true;
            return;
          }
          hasHydratedRemoteRef.current = true;
        }

        const idx = Math.min(data.pages.length - 1, Math.max(0, Number(data.activePageIndex) || 0));
        setPages(data.pages);
        setActivePageIndex(idx);
        try {
          localStorage.setItem(
            localDraftKey,
            JSON.stringify({ pages: data.pages, activePageIndex: idx, updatedAt: Date.now() })
          );
        } catch {}
      },
      (err) => console.warn('Whiteboard sync notice:', err)
    );
    return () => unsub();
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
    onBoardTextChange(buildTextSummary(pages));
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

      try {
        localStorage.setItem(
          localDraftKey,
          JSON.stringify({ pages: trimmedPages, activePageIndex: clampedIdx, updatedAt: Date.now() })
        );
      } catch {}

      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }

      const flush = async () => {
        isSavingRef.current = true;
        try {
          await setDoc(
            doc(db, 'liveClasses', classId, 'whiteboard', 'state'),
            {
              pages: trimmedPages,
              activePageIndex: clampedIdx,
              updatedAt: new Date().toISOString(),
            },
            { merge: true }
          );
          setSaveState('saved');
        } catch (err) {
          console.warn('Whiteboard auto-save notice:', err);
          setSaveState('error');
        } finally {
          isSavingRef.current = false;
        }
      };

      setSaveState('saving');
      if (immediate) {
        void flush();
      } else {
        saveTimerRef.current = setTimeout(() => {
          saveTimerRef.current = null;
          void flush();
        }, 160);
      }
    },
    [classId, isTeacher, localDraftKey]
  );

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, []);

  // Re-render canvas
  const renderCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = container.clientWidth;
    const height = container.clientHeight;
    if (width === 0 || height === 0) return;

    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    ctx.save();
    ctx.translate(pan.x, pan.y);
    ctx.scale(zoom, zoom);

    const els = activePage?.elements || [];
    for (const el of els) {
      if (el.tool !== 'image') {
        drawElement(ctx, el);
      }
    }
    if (draftElement) {
      drawElement(ctx, draftElement);
    }
    ctx.restore();
  }, [activePage, draftElement, pan.x, pan.y, zoom]);

  useEffect(() => {
    renderCanvas();
  }, [renderCanvas]);

  useEffect(() => {
    const onResize = () => renderCanvas();
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    const el = containerRef.current;
    let ro: ResizeObserver | null = null;
    if (el && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => requestAnimationFrame(renderCanvas));
      ro.observe(el);
    }
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
      ro?.disconnect();
    };
  }, [renderCanvas]);

  const toLocalViewportPoint = (e: React.PointerEvent<HTMLElement>): { x: number; y: number } => {
    const rect = canvasRef.current?.getBoundingClientRect() || e.currentTarget.getBoundingClientRect();
    return clientToLocalCoords(e.clientX, e.clientY, rect, forceRotated);
  };

  const toWorldPoint = (e: React.PointerEvent<HTMLElement>, applyRulerSnap = false): WhiteboardPoint => {
    let local = toLocalViewportPoint(e);
    if (applyRulerSnap && showRuler) {
      const snapped = snapLocalPointToRuler(local, rulerState, 24);
      if (snapped.snapped) local = { x: snapped.x, y: snapped.y };
    }
    return {
      x: Math.round(((local.x - pan.x) / zoom) * 10) / 10,
      y: Math.round(((local.y - pan.y) / zoom) * 10) / 10,
    };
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
    const nextPages = pages.map((p, idx) =>
      idx === safePageIndex ? { ...p, elements: [...p.elements, el] } : p
    );
    setPages(nextPages);
    setRedoStack((prev) => ({ ...prev, [activePage.id]: [] }));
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

  const handleDuplicateSelected = () => {
    if (!selectedElement) return;
    const copy: WhiteboardElement = {
      ...translateElement(selectedElement, 26, 26),
      id: `${selectedElement.tool}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      createdAt: Date.now(),
    };
    commitElement(copy);
    setSelectedId(copy.id);
  };

  const handleLayerMove = (dir: 'front' | 'back') => {
    if (!selectedElement) return;
    const els = activePage.elements.filter((el) => el.id !== selectedElement.id);
    const nextEls = dir === 'front' ? [...els, selectedElement] : [selectedElement, ...els];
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

  const startResizeHandle = (e: React.PointerEvent<HTMLButtonElement>, handle: ResizeHandle) => {
    if (!isTeacher || !selectedElement || !selectedBounds) return;
    e.stopPropagation();
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    dragStateRef.current = {
      kind: 'resize',
      handle,
      startPt: toWorldPoint(e),
      origEl: selectedElement,
      origBox: selectedBounds,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isTeacher) return;
    if (openMenu) setOpenMenu(null);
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

    if (tool === 'select') {
      let hit: WhiteboardElement | null = null;
      for (let i = activePage.elements.length - 1; i >= 0; i--) {
        const candidate = activePage.elements[i];
        if (candidate.locked) continue;
        if (hitTestElement(candidate, pt, 10)) {
          hit = candidate;
          break;
        }
      }
      if (hit) {
        const box = getElementBounds(hit);
        setSelectedId(hit.id);
        if (box) {
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {}
          dragStateRef.current = {
            kind: 'move',
            startPt: pt,
            origEl: hit,
            origBox: box,
          };
        }
      } else {
        setSelectedId(null);
      }
      return;
    }

    if (tool === 'eraser') {
      setEraserCursor(pt);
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
      setLaserPos(pt);
      setLaserTrail((prev) => [...prev.slice(-14), pt]);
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
    const isStroke =
      tool === 'pen' ||
      tool === 'pencil' ||
      tool === 'calligraphy' ||
      tool === 'highlighter' ||
      tool === 'eraser';
    const currentGroup = getStyleGroupForTool(tool);
    const st = toolStyles[currentGroup];
    setDraftElement({
      id: `el_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      tool: tool as WhiteboardElement['tool'],
      color: st.color || color,
      width: st.width,
      opacity: st.opacity,
      filled: shapeFilled,
      ...(isStroke ? { points: [pt] } : { x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y }),
      createdAt: Date.now(),
    });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isTeacher) return;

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

    if (tool === 'eraser') {
      setEraserCursor(pt);
      if (eraserMode === 'object' && isDrawingRef.current) {
        eraseObjectsAtPoint(pt);
        return;
      }
    }

    if (tool === 'select' && dragStateRef.current) {
      const ds = dragStateRef.current;
      if (ds.kind === 'move') {
        const dx = pt.x - ds.startPt.x;
        const dy = pt.y - ds.startPt.y;
        const moved = translateElement(ds.origEl, dx, dy);
        setPages((prev) =>
          prev.map((p, idx) =>
            idx === safePageIndex
              ? { ...p, elements: p.elements.map((el) => (el.id === moved.id ? moved : el)) }
              : p
          )
        );
      } else if (ds.kind === 'resize' && ds.handle) {
        let { x1, y1, x2, y2 } = ds.origBox;
        if (ds.handle.includes('w')) x1 = Math.min(x2 - 24, pt.x);
        if (ds.handle.includes('e')) x2 = Math.max(x1 + 24, pt.x);
        if (ds.handle.includes('n')) y1 = Math.min(y2 - 24, pt.y);
        if (ds.handle.includes('s')) y2 = Math.max(y1 + 24, pt.y);
        const resized = resizeElementFromBounds(ds.origEl, ds.origBox, { x1, y1, x2, y2 });
        setPages((prev) =>
          prev.map((p, idx) =>
            idx === safePageIndex
              ? { ...p, elements: p.elements.map((el) => (el.id === resized.id ? resized : el)) }
              : p
          )
        );
      }
      return;
    }

    if (tool === 'laser') {
      setLaserPos(pt);
      setLaserTrail((prev) => [...prev.slice(-14), pt]);
      return;
    }

    if (!isDrawingRef.current || !draftElement) return;
    const isStroke =
      draftElement.tool === 'pen' ||
      draftElement.tool === 'pencil' ||
      draftElement.tool === 'calligraphy' ||
      draftElement.tool === 'highlighter' ||
      draftElement.tool === 'eraser';
    if (isStroke) {
      setDraftElement({
        ...draftElement,
        points: [...(draftElement.points || []), pt],
      });
    } else {
      setDraftElement({ ...draftElement, x2: pt.x, y2: pt.y });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isTeacher) return;
    if (tool === 'pan') {
      lastPanPointerRef.current = null;
      return;
    }
    if (tool === 'select' && dragStateRef.current) {
      dragStateRef.current = null;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {}
      persistBoard(pages, safePageIndex, true);
      return;
    }
    if (tool === 'eraser' && eraserMode === 'object') {
      isDrawingRef.current = false;
      objectErasedRef.current = new Set();
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {}
      return;
    }
    if (tool === 'laser') {
      setLaserPos(null);
      setLaserTrail([]);
      return;
    }
    if (!isDrawingRef.current || !draftElement) return;
    isDrawingRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
    let finalElement = draftElement;
    if (
      autoShapeEnabled &&
      (draftElement.tool === 'pen' || draftElement.tool === 'pencil')
    ) {
      const snapped = detectSmartShape(draftElement);
      if (snapped) finalElement = snapped;
    }
    commitElement(finalElement);
    setDraftElement(null);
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
    setDraftElement(null);
    setLaserPos(null);
    setLaserTrail([]);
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

  const handleChangeBackground = (bg: WhiteboardBackground) => {
    if (!isTeacher) return;
    const next = pages.map((p, idx) => (idx === safePageIndex ? { ...p, background: bg } : p));
    setPages(next);
    const isDark = bg === 'chalk' || bg === 'greenboard';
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
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === 'v') setTool('select');
        else if (k === 'p') setTool('pen');
        else if (k === 'h') setTool('highlighter');
        else if (k === 'e') setTool('eraser');
        else if (k === 't') setTool('text');
        else if (k === 'n') setTool('note');
        else if (k === 'l') setTool('laser');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isTeacher, safePageIndex, pages.length, selectedId, deleteElementById, handleSwitchPage, handleUndo, handleRedo]);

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
  const importPdfFile = async (file: File) => {
    if (!isTeacher) return;
    const remainingSlots = MAX_PAGES - pages.length;
    if (remainingSlots <= 0) {
      setSmartError(`Maximum ${MAX_PAGES} board pages reached. Delete unused pages first.`);
      return;
    }
    setSmartError(null);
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
        setSmartError('Could not read any pages from this PDF.');
        return;
      }

      const containerW = containerRef.current?.clientWidth || 960;
      const containerH = containerRef.current?.clientHeight || 540;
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

      const firstNewIdx = pages.length;
      const nextPages = [...pages, ...newBoardPages];
      setPages(nextPages);
      setActivePageIndex(firstNewIdx);
      setZoom(1);
      setPan({ x: 0, y: 0 });
      persistBoard(nextPages, firstNewIdx, true);

      if (truncated) {
        setSmartError(`Imported first ${rendered.length} of ${totalPdfPages} PDF pages (board limit: ${MAX_PAGES} pages).`);
      }
    } catch (err: any) {
      console.error('PDF import failed:', err);
      setSmartError(err?.message || 'Could not import PDF file. Try another PDF or images.');
    } finally {
      setImportingStatus(null);
    }
  };

  // Single or multi-image import onto current/new pages
  const uploadBoardImageFile = async (file: File, addOnNewPage = false) => {
    if (!isTeacher) return;
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) {
      setSmartError('Only PDF, PNG, JPEG, WebP, or GIF files can be imported.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setSmartError('Image must be smaller than 10 MB.');
      return;
    }
    setSmartError(null);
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
      setSmartError(err?.message || 'Failed to import image onto the whiteboard.');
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
        setSmartError(`Unsupported file: ${f.name}. Choose a PDF or image.`);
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

  const handleExportPng = async () => {
    const url = await renderFlatSnapshotDataUrl();
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = `edunova-${classId}-page-${safePageIndex + 1}.png`;
    a.click();
    setOpenMenu(null);
  };

  const handleSendWrittenNotes = async () => {
    if (!isTeacher || !onSendBoardNotes || sendingNotes) return;
    const dataUrl = await renderFlatSnapshotDataUrl();
    if (!dataUrl) return;
    setSendingNotes(true);
    setSmartError(null);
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
      setSmartError('Could not send board notes. Check connection and try again.');
    } finally {
      setSendingNotes(false);
    }
  };

  const handleRunSmartBoard = async () => {
    setOpenMenu(null);
    setIsSmartOpen(true);
    setSmartLoading(true);
    setSmartError(null);
    setSmartShared(false);
    const boardText = buildTextSummary(pages);
    if (!boardText) {
      setSmartLoading(false);
      setSmartError('Add some text or equations on the board using the Text tool first.');
      return;
    }
    try {
      const token = localStorage.getItem('edunova_session_token') || '';
      const res = await fetch('/api/notes/smart-board', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-edunova-role': 'teacher',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          role: 'teacher',
          boardText,
          subject,
          pageTitle: activePage.title || `Page ${safePageIndex + 1}`,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSmartError(data?.error || 'AI Smart Board could not process the board.');
        return;
      }
      setSmartOutput(data.suggestion || '');
    } catch {
      setSmartError('Network error calling AI Smart Board.');
    } finally {
      setSmartLoading(false);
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
      : { backgroundColor: '#ffffff' };

  const boardImages = (activePage?.elements || []).filter((el) => el.tool === 'image' && el.imageUrl);
  const topBarOffsetClass = chromeVisible ? 'top-[54px]' : 'top-2';
  const currentShapeMeta = SHAPE_TOOLS.find((s) => s.id === lastShapeVariant) || SHAPE_TOOLS[4];
  const laserColor = toolStyles.laser.color || '#f43f5e';
  const laserGlowSize = Math.max(10, toolStyles.laser.width + 4);

  const handleInsertFormulaStamp = (stampText: string) => {
    const cx = Math.round((containerRef.current?.clientWidth || 640) * 0.25);
    const cy = Math.round((containerRef.current?.clientHeight || 360) * 0.3 + Math.random() * 60);
    const st = toolStyles.text;
    const isDark = activePage?.background === 'chalk' || activePage?.background === 'greenboard';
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
      style={bgStyle}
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

      {/* Interactive Drawing Canvas */}
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={() => {
          setLaserPos(null);
          setLaserTrail([]);
          setEraserCursor(null);
        }}
        style={{ touchAction: 'none' }}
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

      {/* Selection Frame + Corner Resize Handles + Floating Action Bar (Select Tool) */}
      {isTeacher && tool === 'select' && selectedElement && selectedBounds && (
        <div
          data-no-autohide
          className="pointer-events-none absolute z-[15]"
          style={{
            left: pan.x + selectedBounds.x1 * zoom,
            top: pan.y + selectedBounds.y1 * zoom,
            width: Math.max(24, (selectedBounds.x2 - selectedBounds.x1) * zoom),
            height: Math.max(24, (selectedBounds.y2 - selectedBounds.y1) * zoom),
          }}
        >
          <div className="w-full h-full border-2 border-blue-500 rounded-md shadow-[0_0_0_1px_rgba(255,255,255,0.65)]" />

          {/* Corner Resize Handles */}
          {(['nw', 'ne', 'sw', 'se'] as ResizeHandle[]).map((h) => (
            <button
              key={h}
              type="button"
              onPointerDown={(e) => startResizeHandle(e, h)}
              aria-label={`Resize ${h}`}
              className={`pointer-events-auto absolute w-4 h-4 rounded-full bg-white border-2 border-blue-600 shadow-md ${
                h === 'nw' ? '-top-2 -left-2 cursor-nwse-resize' :
                h === 'ne' ? '-top-2 -right-2 cursor-nesw-resize' :
                h === 'sw' ? '-bottom-2 -left-2 cursor-nesw-resize' :
                '-bottom-2 -right-2 cursor-nwse-resize'
              }`}
            />
          ))}

          {/* Floating Contextual Actions Bar */}
          <div className="pointer-events-auto absolute left-1/2 -translate-x-1/2 -top-11 flex items-center gap-1 px-1.5 py-1 rounded-xl bg-slate-900/95 text-white border border-white/15 shadow-2xl whitespace-nowrap">
            {(selectedElement.tool === 'text' || selectedElement.tool === 'note') && (
              <button
                type="button"
                onClick={handleEditSelectedText}
                title="Edit text"
                className="w-7 h-7 rounded-lg hover:bg-white/15 flex items-center justify-center cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5 text-sky-300" />
              </button>
            )}
            {selectedElement.tool === 'image' && (
              <>
                <button
                  type="button"
                  onClick={() => handleFillImageToBoard(selectedElement)}
                  title="Fill entire whiteboard screen & lock behind ink"
                  className="h-7 px-2 rounded-lg bg-blue-600/80 hover:bg-blue-500 text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Maximize2 className="w-3 h-3" />
                  <span>Fill Screen</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleImageFitMode(selectedElement)}
                  title="Toggle Contain (no crop) / Cover (edge-to-edge)"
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
                <div className="w-px h-4 bg-white/20" />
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
              onClick={() => deleteElementById(selectedElement.id)}
              title="Delete selected item"
              className="w-7 h-7 rounded-lg hover:bg-rose-500/40 text-rose-300 flex items-center justify-center cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Live Eraser Cursor Ring */}
      {isTeacher && tool === 'eraser' && eraserCursor && (
        <div
          className="pointer-events-none absolute rounded-full border-2 shadow-sm z-[15]"
          style={{
            left: pan.x + eraserCursor.x * zoom - (toolStyles.eraser.width * zoom) / 2,
            top: pan.y + eraserCursor.y * zoom - (toolStyles.eraser.width * zoom) / 2,
            width: Math.max(12, toolStyles.eraser.width * zoom),
            height: Math.max(12, toolStyles.eraser.width * zoom),
            borderColor: eraserMode === 'object' ? '#ef4444' : '#3b82f6',
            backgroundColor: eraserMode === 'object' ? 'rgba(239,68,68,0.12)' : 'rgba(59,130,246,0.14)',
          }}
        />
      )}

      {/* Laser Pointer trail */}
      {laserTrail.map((pt, idx) => {
        const ratio = (idx + 1) / laserTrail.length;
        return (
          <div
            key={`${idx}-${pt.x}-${pt.y}`}
            className="pointer-events-none absolute rounded-full"
            style={{
              backgroundColor: laserColor,
              left: pan.x + pt.x * zoom - (ratio * laserGlowSize) / 2,
              top: pan.y + pt.y * zoom - (ratio * laserGlowSize) / 2,
              width: Math.max(3, ratio * laserGlowSize),
              height: Math.max(3, ratio * laserGlowSize),
              opacity: ratio * 0.55,
            }}
          />
        );
      })}
      {laserPos ? (
        <div
          className="pointer-events-none absolute rounded-full"
          style={{
            backgroundColor: laserColor,
            width: laserGlowSize,
            height: laserGlowSize,
            marginLeft: -laserGlowSize / 2,
            marginTop: -laserGlowSize / 2,
            boxShadow: `0 0 18px 7px ${laserColor}cc`,
            left: pan.x + laserPos.x * zoom,
            top: pan.y + laserPos.y * zoom,
          }}
        />
      ) : null}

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
          onClose={() => setShowSpotlight(false)}
          forceRotated={forceRotated}
        />
      )}
      {showCurtain && (
        <ScreenShadeCurtain
          onClose={() => setShowCurtain(false)}
          forceRotated={forceRotated}
        />
      )}
      {showTimer && (
        <TeachingTimer
          onClose={() => setShowTimer(false)}
          forceRotated={forceRotated}
        />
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
        {/* LEFT: Page Navigation */}
        <div className="pointer-events-auto flex items-center gap-1.5 min-w-0">
          <div className="flex items-center gap-0.5 h-9 px-1 rounded-2xl bg-slate-900/95 text-white shadow-xl border border-white/15">
            <button
              type="button"
              onClick={() => handleSwitchPage(safePageIndex - 1)}
              disabled={safePageIndex === 0}
              className="w-7 h-7 rounded-xl flex items-center justify-center hover:bg-white/15 disabled:opacity-25 cursor-pointer"
              aria-label="Previous page"
              title="Previous page (Left Arrow)"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === 'pages' ? null : 'pages'))}
              className={`h-7 px-2.5 rounded-xl flex items-center gap-1.5 text-[11px] font-bold tabular-nums cursor-pointer whitespace-nowrap ${
                openMenu === 'pages' ? 'bg-blue-600 text-white' : 'hover:bg-white/12 text-white'
              }`}
              title="All pages overview & reorder"
            >
              <Layers className="w-3.5 h-3.5 text-sky-300" />
              <span>Page {safePageIndex + 1} / {pages.length}</span>
            </button>
            <button
              type="button"
              onClick={() => handleSwitchPage(safePageIndex + 1)}
              disabled={safePageIndex >= pages.length - 1}
              className="w-7 h-7 rounded-xl flex items-center justify-center hover:bg-white/15 disabled:opacity-25 cursor-pointer"
              aria-label="Next page"
              title="Next page (Right Arrow)"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            {isTeacher && (
              <>
                <div className="w-px h-5 bg-white/15 mx-0.5" />
                <button
                  type="button"
                  onClick={handleAddPage}
                  disabled={pages.length >= MAX_PAGES}
                  className="h-7 px-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  title="Add new page"
                >
                  <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span>Add</span>
                </button>
              </>
            )}
          </div>

          <div className="hidden md:flex items-center gap-1 h-9 px-2.5 rounded-2xl bg-slate-900/95 text-white text-[10px] font-semibold border border-white/12 whitespace-nowrap">
            {isTeacher ? (
              saveState === 'saving' ? (
                <>
                  <Loader2 className="w-3 h-3 animate-spin text-sky-300" />
                  <span>Saving</span>
                </>
              ) : (
                <>
                  <CloudCheck className="w-3.5 h-3.5 text-emerald-400" />
                  <span>{saveState === 'error' ? 'Local' : 'Saved'}</span>
                </>
              )
            ) : (
              <span>Live View</span>
            )}
          </div>
        </div>

        {/* RIGHT: Teacher-only Zoom Pill + Background + Send Notes + More (Zero Zoom for Students!) */}
        <div className="pointer-events-auto flex items-center gap-1.5 shrink-0">
          {isTeacher && (
            <div className="hidden sm:flex items-center gap-0.5 h-9 px-1 rounded-2xl bg-slate-900/95 text-white border border-white/15 shadow-xl">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.5, Math.round((z - 0.15) * 100) / 100))}
                className="w-7 h-7 rounded-xl hover:bg-white/15 flex items-center justify-center cursor-pointer"
                title="Zoom out"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }}
                className="text-[10px] font-bold tabular-nums px-1.5 h-7 rounded-lg hover:bg-white/15 cursor-pointer"
                title="Reset zoom & pan"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(3, Math.round((z + 0.15) * 100) / 100))}
                className="w-7 h-7 rounded-xl hover:bg-white/15 flex items-center justify-center cursor-pointer"
                title="Zoom in"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {isTeacher && (
            <button
              type="button"
              onClick={handleCycleBackground}
              className="h-9 px-2.5 rounded-2xl bg-slate-900/95 hover:bg-slate-800 text-white text-[11px] font-semibold flex items-center gap-1.5 shadow-xl border border-white/15 cursor-pointer"
              title="Cycle board background"
            >
              <Grid3X3 className="w-3.5 h-3.5 text-sky-300" />
              <span className="hidden lg:inline capitalize">{activePage.background}</span>
            </button>
          )}

          {isTeacher && onSendBoardNotes && (
            <button
              type="button"
              onClick={handleSendWrittenNotes}
              disabled={sendingNotes}
              className={`h-9 px-3 rounded-2xl text-[11px] font-bold flex items-center gap-1.5 shadow-xl border cursor-pointer ${
                sentBadge
                  ? 'bg-emerald-600 border-emerald-400 text-white'
                  : 'bg-blue-600 hover:bg-blue-500 border-blue-400/50 text-white'
              }`}
              title="Send board page to students"
            >
              {sendingNotes ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : sentBadge ? (
                <CheckCircle2 className="w-3.5 h-3.5" />
              ) : (
                <Send className="w-3 h-3" />
              )}
              <span className="hidden sm:inline">{sentBadge ? 'Sent' : 'Send Notes'}</span>
            </button>
          )}

          <div className="relative">
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === 'more' ? null : 'more'))}
              aria-label="More board options"
              className={`h-9 w-9 rounded-2xl text-white flex items-center justify-center shadow-xl border border-white/15 cursor-pointer ${
                openMenu === 'more' ? 'bg-blue-600' : 'bg-slate-900/90 hover:bg-slate-800'
              }`}
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>

            {openMenu === 'more' && (
              <div className="absolute right-0 top-11 w-60 rounded-2xl bg-slate-900 text-white border border-white/15 shadow-2xl p-2 space-y-1.5 z-40">
                {isTeacher && (
                  <>
                    <div className="px-2 pt-1 pb-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Board Background
                    </div>
                    <div className="grid grid-cols-4 gap-1 px-1">
                      {BACKGROUNDS.map((b) => (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => handleChangeBackground(b.id)}
                          className={`py-1.5 rounded-lg text-[9px] font-semibold cursor-pointer ${
                            activePage.background === b.id
                              ? 'bg-blue-600 text-white'
                              : 'bg-white/10 text-slate-200 hover:bg-white/20'
                          }`}
                        >
                          {b.label}
                        </button>
                      ))}
                    </div>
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
                  onClick={handleExportPng}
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
                    <button
                      type="button"
                      onClick={handleRunSmartBoard}
                      className="w-full h-8 px-2.5 rounded-xl bg-indigo-600/30 hover:bg-indigo-600/50 text-indigo-100 text-xs font-semibold flex items-center gap-2 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-indigo-300" /> AI Smart Board Notes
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
                      <img src={thumbImg} alt={p.title} className="w-full h-full object-contain bg-[#0b1220]" />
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
                    <div className="mt-1 flex items-center justify-between gap-0.5">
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
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* =====================================================================
          SLEEK LEFT VERTICAL SIDE TOOLBAR RAIL
          Tap once to select • Tap again OR Double-click to open per-tool settings popover
         ===================================================================== */}
      {isTeacher && (
        <div
          data-no-autohide
          className={`absolute ${chromeVisible ? 'top-[100px] bottom-[68px]' : 'top-[52px] bottom-2.5'} left-2 z-25 flex items-start gap-2 pointer-events-none`}
        >
          {/* Vertical Scrollable Icon Rail */}
          <div className="pointer-events-auto flex flex-col items-center gap-1 py-2 px-1.5 rounded-2xl bg-slate-900/96 text-white border border-white/15 shadow-2xl max-h-full overflow-y-auto no-scrollbar">
            {/* Active Color Dot Preview */}
            <button
              type="button"
              onClick={() => {
                const grp = getStyleGroupForTool(tool);
                const pop: DockPopover =
                  SHAPE_SET.has(tool)
                    ? 'shapes'
                    : grp === 'pen' || grp === 'pencil' || grp === 'calligraphy' || grp === 'highlighter' || grp === 'compass' || grp === 'eraser' || grp === 'text' || grp === 'note' || grp === 'laser'
                    ? grp
                    : 'pen';
                setOpenMenu((m) => (m === pop ? null : pop));
              }}
              title="Tap to customize active tool color, size & opacity"
              className="w-6 h-6 rounded-full border-2 border-white/70 shadow-inner mb-0.5 shrink-0 cursor-pointer hover:scale-110 transition"
              style={{
                backgroundColor:
                  tool === 'eraser'
                    ? '#ef4444'
                    : toolStyles[getStyleGroupForTool(tool)].color,
              }}
            />

            {/* Select */}
            <button
              type="button"
              onClick={() => { switchTool('select'); setOpenMenu(null); }}
              title="Select / Move / Resize (V)"
              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 cursor-pointer transition ${
                tool === 'select' ? 'bg-blue-600 text-white shadow-md' : 'text-slate-300 hover:bg-white/15'
              }`}
            >
              <MousePointer2 className="w-4 h-4" />
            </button>

            {/* Pen (Tap again or double-click for styles) */}
            <button
              type="button"
              onClick={() => handleRailToolClick('pen', 'pen')}
              onDoubleClick={() => {
                switchTool('pen');
                setOpenMenu('pen');
              }}
              title="Smooth Pen (tap again or double-click for style)"
              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 cursor-pointer transition relative ${
                tool === 'pen' ? 'bg-blue-600 text-white shadow-md' : 'text-slate-300 hover:bg-white/15'
              }`}
            >
              <Pen className="w-4 h-4" />
              <span className="w-1.5 h-1.5 rounded-full absolute bottom-1 right-1 border border-slate-900" style={{ backgroundColor: toolStyles.pen.color }} />
            </button>

            {/* Fine Pencil */}
            <button
              type="button"
              onClick={() => handleRailToolClick('pencil', 'pencil')}
              onDoubleClick={() => {
                switchTool('pencil');
                setOpenMenu('pencil');
              }}
              title="Fine Pencil (double-click for style)"
              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 cursor-pointer transition relative ${
                tool === 'pencil' ? 'bg-blue-600 text-white shadow-md' : 'text-slate-300 hover:bg-white/15'
              }`}
            >
              <Pencil className="w-4 h-4" />
              <span className="w-1.5 h-1.5 rounded-full absolute bottom-1 right-1 border border-slate-900" style={{ backgroundColor: toolStyles.pencil.color }} />
            </button>

            {/* Calligraphy Feather Pen */}
            <button
              type="button"
              onClick={() => handleRailToolClick('calligraphy', 'calligraphy')}
              onDoubleClick={() => {
                switchTool('calligraphy');
                setOpenMenu('calligraphy');
              }}
              title="Calligraphy Flat Nib (double-click for style)"
              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 cursor-pointer transition relative ${
                tool === 'calligraphy' ? 'bg-indigo-600 text-white shadow-md' : 'text-slate-300 hover:bg-white/15'
              }`}
            >
              <Feather className="w-4 h-4" />
              <span className="w-1.5 h-1.5 rounded-full absolute bottom-1 right-1 border border-slate-900" style={{ backgroundColor: toolStyles.calligraphy.color }} />
            </button>

            {/* Highlighter */}
            <button
              type="button"
              onClick={() => handleRailToolClick('highlighter', 'highlighter')}
              onDoubleClick={() => {
                switchTool('highlighter');
                setOpenMenu('highlighter');
              }}
              title="Highlighter (double-click for style)"
              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 cursor-pointer transition relative ${
                tool === 'highlighter' ? 'bg-amber-400 text-slate-950 shadow-md' : 'text-slate-300 hover:bg-white/15'
              }`}
            >
              <Highlighter className="w-4 h-4" />
              <span className="w-1.5 h-1.5 rounded-full absolute bottom-1 right-1 border border-slate-900" style={{ backgroundColor: toolStyles.highlighter.color }} />
            </button>

            {/* Eraser */}
            <button
              type="button"
              onClick={() => handleRailToolClick('eraser', 'eraser')}
              onDoubleClick={() => {
                switchTool('eraser');
                setOpenMenu('eraser');
              }}
              title="Eraser: Stroke / Mask (double-click for size)"
              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 cursor-pointer transition ${
                tool === 'eraser' ? 'bg-rose-600 text-white shadow-md' : 'text-slate-300 hover:bg-white/15'
              }`}
            >
              <Eraser className="w-4 h-4" />
            </button>

            <div className="w-5 h-px bg-white/15 my-0.5 shrink-0" />

            {/* Shapes Group */}
            <button
              type="button"
              onClick={() => {
                if (isShapeActive) {
                  setOpenMenu((m) => (m === 'shapes' ? null : 'shapes'));
                } else {
                  switchTool(lastShapeVariant);
                  setOpenMenu('shapes');
                }
              }}
              onDoubleClick={() => {
                switchTool(lastShapeVariant);
                setOpenMenu('shapes');
              }}
              title="Shapes & XY Axes (double-click for options)"
              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 cursor-pointer transition ${
                isShapeActive ? 'bg-blue-600 text-white shadow-md' : 'text-slate-300 hover:bg-white/15'
              }`}
            >
              {isShapeActive ? currentShapeMeta.icon : <Shapes className="w-4 h-4" />}
            </button>

            {/* Geometry Compass */}
            <button
              type="button"
              onClick={() => handleRailToolClick('compass', 'compass')}
              onDoubleClick={() => {
                switchTool('compass');
                setOpenMenu('compass');
              }}
              title="Geometry Compass (draw circles with radius)"
              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 cursor-pointer transition ${
                tool === 'compass' ? 'bg-emerald-600 text-white shadow-md' : 'text-slate-300 hover:bg-white/15'
              }`}
            >
              <Compass className="w-4 h-4" />
            </button>

            {/* Text */}
            <button
              type="button"
              onClick={() => handleRailToolClick('text', 'text')}
              onDoubleClick={() => {
                switchTool('text');
                setOpenMenu('text');
              }}
              title="Text / Equation (T)"
              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 cursor-pointer transition ${
                tool === 'text' ? 'bg-blue-600 text-white shadow-md' : 'text-slate-300 hover:bg-white/15'
              }`}
            >
              <Type className="w-4 h-4" />
            </button>

            {/* Sticky Note */}
            <button
              type="button"
              onClick={() => handleRailToolClick('note', 'note')}
              onDoubleClick={() => {
                switchTool('note');
                setOpenMenu('note');
              }}
              title="Sticky Note (N)"
              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 cursor-pointer transition ${
                tool === 'note' ? 'bg-amber-300 text-slate-950 shadow-md' : 'text-slate-300 hover:bg-white/15'
              }`}
            >
              <StickyNote className="w-4 h-4" />
            </button>

            {/* Eyedropper */}
            <button
              type="button"
              onClick={() => { switchTool('eyedropper'); setOpenMenu(null); }}
              title="Eyedropper Color Picker (sample from board)"
              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 cursor-pointer transition ${
                tool === 'eyedropper' ? 'bg-cyan-500 text-slate-950 shadow-md' : 'text-slate-300 hover:bg-white/15'
              }`}
            >
              <Pipette className="w-4 h-4" />
            </button>

            {/* Laser Pointer */}
            <button
              type="button"
              onClick={() => handleRailToolClick('laser', 'laser')}
              onDoubleClick={() => {
                switchTool('laser');
                setOpenMenu('laser');
              }}
              title="Laser Pointer (tap again for color & glow)"
              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 cursor-pointer transition ${
                tool === 'laser' ? 'bg-rose-600 text-white shadow-md' : 'text-slate-300 hover:bg-white/15'
              }`}
            >
              <Pointer className="w-4 h-4" />
            </button>

            {/* Pan */}
            <button
              type="button"
              onClick={() => { switchTool('pan'); setOpenMenu(null); }}
              title="Pan / Move Canvas"
              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 cursor-pointer transition ${
                tool === 'pan' ? 'bg-blue-600 text-white shadow-md' : 'text-slate-300 hover:bg-white/15'
              }`}
            >
              <Hand className="w-4 h-4" />
            </button>

            <div className="w-5 h-px bg-white/15 my-0.5 shrink-0" />

            {/* Teaching Tools Panel Trigger (Ruler, Protractor, Set Square, Spotlight, Curtain, Timer, Formulas, Auto-Shape) */}
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === 'tools' ? null : 'tools'))}
              title="Teaching Tools: Ruler, Protractor, Set Square, Spotlight, Shade, Timer, Auto-Shape"
              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 cursor-pointer transition ${
                openMenu === 'tools' || showRuler || showProtractor || showSetSquare || showSpotlight || showCurtain || showTimer || autoShapeEnabled
                  ? 'bg-gradient-to-br from-indigo-500 to-purple-600 text-white shadow-md'
                  : 'text-indigo-300 hover:bg-white/15'
              }`}
            >
              <Wrench className="w-4 h-4" />
            </button>

            {/* Formula Stamp Quick Button */}
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === 'formulas' ? null : 'formulas'))}
              title="Math & Physics Formula Stamps"
              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 cursor-pointer transition ${
                openMenu === 'formulas' ? 'bg-indigo-600 text-white shadow-md' : 'text-amber-300 hover:bg-white/15'
              }`}
            >
              <Sigma className="w-4 h-4" />
            </button>

            {/* Import PDF/Img */}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Import PDF or Image"
              className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 text-sky-300 hover:bg-sky-500/20 cursor-pointer transition"
            >
              <FileUp className="w-4 h-4" />
            </button>

            <div className="w-5 h-px bg-white/15 my-0.5 shrink-0" />

            {/* Undo / Redo / Clear */}
            <button
              type="button"
              onClick={handleUndo}
              disabled={activePage.elements.length === 0}
              className="w-8 h-7 rounded-xl hover:bg-white/15 disabled:opacity-25 flex items-center justify-center shrink-0 cursor-pointer"
              title="Undo (Ctrl+Z)"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={(redoStack[activePage.id] || []).length === 0}
              className="w-8 h-7 rounded-xl hover:bg-white/15 disabled:opacity-25 flex items-center justify-center shrink-0 cursor-pointer"
              title="Redo (Ctrl+Y)"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              disabled={activePage.elements.length === 0}
              className="w-8 h-7 rounded-xl hover:bg-rose-500/30 disabled:opacity-25 text-rose-300 flex items-center justify-center shrink-0 cursor-pointer"
              title="Clear Page"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* =================================================================
              ADJACENT SIDE POPOVERS (Independent Per-Tool Settings!)
             ================================================================= */}
          {(openMenu === 'pen' ||
            openMenu === 'pencil' ||
            openMenu === 'calligraphy' ||
            openMenu === 'highlighter' ||
            openMenu === 'compass' ||
            openMenu === 'text' ||
            openMenu === 'note' ||
            openMenu === 'laser') && (() => {
            const grp: StyleGroupKey = openMenu;
            const st = toolStyles[grp];
            const meta = SLIDER_BOUNDS[grp];
            const palette = grp === 'laser' ? LASER_COLORS : COLORS;
            return (
              <div className="pointer-events-auto p-3 rounded-2xl bg-slate-900 text-white border border-white/15 shadow-2xl space-y-2.5 w-56">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold capitalize text-sky-300">
                    {grp === 'calligraphy' ? 'Calligraphy Nib' : `${grp} Style`}
                  </span>
                  <button
                    type="button"
                    onClick={() => setOpenMenu(null)}
                    className="w-5 h-5 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>

                {/* Color Swatches + Custom Color Picker */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {palette.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => {
                        setColor(c);
                        updateActiveStyle({ color: c }, grp);
                      }}
                      className={`w-6 h-6 rounded-full border-2 cursor-pointer transition ${
                        st.color === c ? 'border-sky-400 scale-110 shadow' : 'border-white/25 hover:scale-105'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                  {grp !== 'laser' && (
                    <label
                      className="w-6 h-6 rounded-full border border-dashed border-white/40 flex items-center justify-center cursor-pointer overflow-hidden"
                      title="Custom Color"
                    >
                      <input
                        type="color"
                        value={st.color}
                        onChange={(e) => {
                          setColor(e.target.value);
                          updateActiveStyle({ color: e.target.value }, grp);
                        }}
                        className="w-8 h-8 cursor-pointer opacity-100 border-0 p-0"
                      />
                    </label>
                  )}
                </div>

                {/* Note Card Color Selector */}
                {grp === 'note' && (
                  <div className="flex items-center gap-1.5 pt-1 border-t border-white/10">
                    <span className="text-[9px] text-slate-400 font-bold uppercase">Paper</span>
                    {NOTE_COLORS.map((nc) => (
                      <button
                        key={nc}
                        type="button"
                        onClick={() => setNoteColor(nc)}
                        className={`w-5 h-5 rounded border cursor-pointer ${
                          noteColor === nc ? 'border-white scale-110' : 'border-transparent'
                        }`}
                        style={{ backgroundColor: nc }}
                      />
                    ))}
                  </div>
                )}

                {/* Width / Size Slider */}
                <div className="flex items-center gap-2 text-[10px] font-bold text-slate-300">
                  <span className="w-11">{meta.label}</span>
                  <input
                    type="range"
                    min={meta.min}
                    max={meta.max}
                    step={meta.step}
                    value={st.width}
                    onChange={(e) => updateActiveStyle({ width: Number(e.target.value) }, grp)}
                    className="flex-1 accent-blue-500 h-1.5 cursor-pointer"
                  />
                  <span className="w-9 text-right tabular-nums">{st.width}px</span>
                </div>

                {/* Opacity Slider */}
                {grp !== 'laser' && (
                  <div className="flex items-center gap-2 text-[10px] font-bold text-slate-300">
                    <span className="w-11">Opacity</span>
                    <input
                      type="range"
                      min={0.1}
                      max={1}
                      step={0.05}
                      value={st.opacity}
                      onChange={(e) => updateActiveStyle({ opacity: Number(e.target.value) }, grp)}
                      className="flex-1 accent-sky-400 h-1.5 cursor-pointer"
                    />
                    <span className="w-9 text-right tabular-nums">{Math.round(st.opacity * 100)}%</span>
                  </div>
                )}

                {/* Auto-Shape hint for pen/pencil */}
                {(grp === 'pen' || grp === 'pencil') && (
                  <button
                    type="button"
                    onClick={() => setAutoShapeEnabled((v) => !v)}
                    className={`w-full h-7 rounded-xl text-[10px] font-bold flex items-center justify-center gap-1.5 cursor-pointer transition ${
                      autoShapeEnabled
                        ? 'bg-emerald-600/80 text-white'
                        : 'bg-white/10 text-slate-300 hover:bg-white/15'
                    }`}
                  >
                    <Wand2 className="w-3 h-3" />
                    Smart Auto-Shape: {autoShapeEnabled ? 'ON' : 'OFF'}
                  </button>
                )}
              </div>
            );
          })()}

          {openMenu === 'shapes' && (
            <div className="pointer-events-auto p-3 rounded-2xl bg-slate-900 text-white border border-white/15 shadow-2xl space-y-2.5 w-64">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-sky-300">Shapes & Lines</span>
                <button
                  type="button"
                  onClick={() => setOpenMenu(null)}
                  className="w-5 h-5 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
              <div className="grid grid-cols-5 gap-1">
                {SHAPE_TOOLS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setLastShapeVariant(item.id);
                      switchTool(item.id);
                    }}
                    title={item.label}
                    className={`py-1.5 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[8px] font-semibold cursor-pointer transition ${
                      tool === item.id ? 'bg-blue-600 text-white' : 'bg-white/10 text-slate-200 hover:bg-white/20'
                    }`}
                  >
                    {item.icon}
                    <span className="truncate max-w-full px-0.5">{item.label}</span>
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => {
                      setColor(c);
                      updateActiveStyle({ color: c }, 'shapes');
                    }}
                    className={`w-5 h-5 rounded-full border-2 cursor-pointer ${
                      toolStyles.shapes.color === c ? 'border-sky-400 scale-110' : 'border-white/25'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShapeFilled((v) => !v)}
                  className={`h-7 px-2.5 rounded-lg text-[10px] font-bold flex items-center gap-1 cursor-pointer shrink-0 ${
                    shapeFilled ? 'bg-indigo-500 text-white' : 'bg-white/10 text-slate-200'
                  }`}
                >
                  {shapeFilled ? <PaintBucket className="w-3 h-3" /> : <Slash className="w-3 h-3" />}
                  {shapeFilled ? 'Filled' : 'Outline'}
                </button>
                <input
                  type="range"
                  min={SLIDER_BOUNDS.shapes.min}
                  max={SLIDER_BOUNDS.shapes.max}
                  step={SLIDER_BOUNDS.shapes.step}
                  value={toolStyles.shapes.width}
                  onChange={(e) => updateActiveStyle({ width: Number(e.target.value) }, 'shapes')}
                  className="flex-1 accent-blue-500 h-1.5"
                />
                <span className="text-[10px] tabular-nums w-8 text-right">{toolStyles.shapes.width}px</span>
              </div>
              <div className="flex items-center gap-2 text-[10px] font-bold text-slate-300">
                <span className="w-11">Opacity</span>
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={toolStyles.shapes.opacity}
                  onChange={(e) => updateActiveStyle({ opacity: Number(e.target.value) }, 'shapes')}
                  className="flex-1 accent-sky-400 h-1.5"
                />
                <span className="w-9 text-right tabular-nums">{Math.round(toolStyles.shapes.opacity * 100)}%</span>
              </div>
            </div>
          )}

          {openMenu === 'eraser' && (
            <div className="pointer-events-auto p-3 rounded-2xl bg-slate-900 text-white border border-white/15 shadow-2xl space-y-2.5 w-56">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-rose-300">Eraser Options</span>
                <button
                  type="button"
                  onClick={() => setOpenMenu(null)}
                  className="w-5 h-5 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => { setEraserMode('object'); switchTool('eraser'); }}
                  className={`h-8 rounded-xl text-[10px] font-bold flex items-center justify-center gap-1 cursor-pointer ${
                    eraserMode === 'object' ? 'bg-rose-600 text-white' : 'bg-white/10 text-slate-200 hover:bg-white/20'
                  }`}
                >
                  <Scissors className="w-3 h-3" />
                  <span>Stroke</span>
                </button>
                <button
                  type="button"
                  onClick={() => { setEraserMode('pixel'); switchTool('eraser'); }}
                  className={`h-8 rounded-xl text-[10px] font-bold flex items-center justify-center gap-1 cursor-pointer ${
                    eraserMode === 'pixel' ? 'bg-blue-600 text-white' : 'bg-white/10 text-slate-200 hover:bg-white/20'
                  }`}
                >
                  <Eraser className="w-3 h-3" />
                  <span>Mask</span>
                </button>
              </div>
              <div className="flex items-center gap-2 text-[10px] font-bold text-slate-300">
                <span className="w-9">Size</span>
                <input
                  type="range"
                  min={SLIDER_BOUNDS.eraser.min}
                  max={SLIDER_BOUNDS.eraser.max}
                  step={SLIDER_BOUNDS.eraser.step}
                  value={toolStyles.eraser.width}
                  onChange={(e) => updateActiveStyle({ width: Number(e.target.value) }, 'eraser')}
                  className="flex-1 accent-rose-500 h-1.5"
                />
                <span className="w-9 text-right tabular-nums">{toolStyles.eraser.width}px</span>
              </div>
              <button
                type="button"
                onClick={() => { setOpenMenu(null); setConfirmClear(true); }}
                className="w-full h-8 rounded-xl bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 text-[10px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" /> Clear Entire Page
              </button>
            </div>
          )}

          {openMenu === 'tools' && (
            <div className="pointer-events-auto p-3 rounded-2xl bg-slate-900 text-white border border-white/15 shadow-2xl space-y-2 w-60 max-h-full overflow-y-auto">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-indigo-300">Teaching Tools Suite</span>
                <button
                  type="button"
                  onClick={() => setOpenMenu(null)}
                  className="w-5 h-5 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowRuler((v) => !v)}
                  className={`p-2 rounded-xl text-[10px] font-bold flex items-center gap-1.5 cursor-pointer border transition ${
                    showRuler ? 'bg-amber-500/25 border-amber-400 text-amber-200' : 'bg-white/5 border-white/10 hover:bg-white/10'
                  }`}
                >
                  <Ruler className="w-3.5 h-3.5" /> Ruler
                </button>
                <button
                  type="button"
                  onClick={() => setShowProtractor((v) => !v)}
                  className={`p-2 rounded-xl text-[10px] font-bold flex items-center gap-1.5 cursor-pointer border transition ${
                    showProtractor ? 'bg-sky-500/25 border-sky-400 text-sky-200' : 'bg-white/5 border-white/10 hover:bg-white/10'
                  }`}
                >
                  <Compass className="w-3.5 h-3.5" /> Protractor
                </button>
                <button
                  type="button"
                  onClick={() => setShowSetSquare((v) => !v)}
                  className={`p-2 rounded-xl text-[10px] font-bold flex items-center gap-1.5 cursor-pointer border transition ${
                    showSetSquare ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200' : 'bg-white/5 border-white/10 hover:bg-white/10'
                  }`}
                >
                  <TriangleRight className="w-3.5 h-3.5" /> Set Square
                </button>
                <button
                  type="button"
                  onClick={() => setShowSpotlight((v) => !v)}
                  className={`p-2 rounded-xl text-[10px] font-bold flex items-center gap-1.5 cursor-pointer border transition ${
                    showSpotlight ? 'bg-yellow-500/25 border-yellow-400 text-yellow-200' : 'bg-white/5 border-white/10 hover:bg-white/10'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5" /> Spotlight
                </button>
                <button
                  type="button"
                  onClick={() => setShowCurtain((v) => !v)}
                  className={`p-2 rounded-xl text-[10px] font-bold flex items-center gap-1.5 cursor-pointer border transition ${
                    showCurtain ? 'bg-indigo-500/30 border-indigo-400 text-indigo-200' : 'bg-white/5 border-white/10 hover:bg-white/10'
                  }`}
                >
                  <PanelTopClose className="w-3.5 h-3.5" /> Shade
                </button>
                <button
                  type="button"
                  onClick={() => setShowTimer((v) => !v)}
                  className={`p-2 rounded-xl text-[10px] font-bold flex items-center gap-1.5 cursor-pointer border transition ${
                    showTimer ? 'bg-rose-500/25 border-rose-400 text-rose-200' : 'bg-white/5 border-white/10 hover:bg-white/10'
                  }`}
                >
                  <Timer className="w-3.5 h-3.5" /> Timer
                </button>
                <button
                  type="button"
                  onClick={() => setAutoShapeEnabled((v) => !v)}
                  className={`col-span-2 p-2 rounded-xl text-[10px] font-bold flex items-center justify-center gap-1.5 cursor-pointer border transition ${
                    autoShapeEnabled ? 'bg-emerald-600/30 border-emerald-400 text-emerald-200' : 'bg-white/5 border-white/10 hover:bg-white/10'
                  }`}
                >
                  <Wand2 className="w-3.5 h-3.5" /> Smart Auto-Shape: {autoShapeEnabled ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  onClick={() => setOpenMenu('formulas')}
                  className="col-span-2 p-2 rounded-xl text-[10px] font-bold flex items-center justify-center gap-1.5 cursor-pointer border bg-indigo-600/25 border-indigo-400/50 text-indigo-200 hover:bg-indigo-600/40 transition"
                >
                  <Sigma className="w-3.5 h-3.5" /> Formula & Equation Stamps
                </button>
              </div>
              <div className="pt-1.5 border-t border-white/10">
                <div className="text-[9px] font-bold uppercase text-slate-400 mb-1">Board Surface</div>
                <div className="grid grid-cols-4 gap-1">
                  {BACKGROUNDS.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => handleChangeBackground(b.id)}
                      className={`py-1 rounded-lg text-[9px] font-bold cursor-pointer ${
                        activePage.background === b.id
                          ? 'bg-blue-600 text-white'
                          : 'bg-white/10 text-slate-200 hover:bg-white/20'
                      }`}
                    >
                      {b.label}
                    </button>
                  ))}
                </div>
              </div>
              <p className="text-[9px] text-slate-400 leading-snug">
                Tip: Tap an active tool again or double-click any tool on the left rail to edit its color, size, and opacity.
              </p>
            </div>
          )}
        </div>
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

      {/* Inline error toast */}
      {smartError && !isSmartOpen && (
        <div
          data-no-autohide
          className={`absolute ${chromeVisible ? 'top-[98px]' : 'top-14'} right-2.5 z-30 max-w-xs px-3 py-2 rounded-xl bg-rose-900/95 text-rose-100 text-xs font-medium shadow-xl flex items-center gap-2`}
        >
          <span className="flex-1">{smartError}</span>
          <button type="button" onClick={() => setSmartError(null)} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* AI Smart Board Side Drawer */}
      {isSmartOpen && isTeacher && (
        <div
          data-no-autohide
          className={`absolute ${chromeVisible ? 'top-[98px]' : 'top-12'} right-2.5 bottom-16 w-[300px] max-w-[88%] bg-slate-900 text-white rounded-2xl border border-white/15 shadow-2xl flex flex-col z-40`}
        >
          <div className="px-3.5 py-2.5 border-b border-white/10 flex items-center justify-between">
            <span className="text-xs font-bold flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-indigo-300" /> AI Smart Board Notes
            </span>
            <button type="button" onClick={() => setIsSmartOpen(false)} className="text-slate-400 hover:text-white cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-3.5 text-xs leading-relaxed space-y-2">
            {smartLoading ? (
              <div className="flex items-center gap-2 text-slate-300 py-6 justify-center">
                <Loader2 className="w-4 h-4 animate-spin" /> Understanding board...
              </div>
            ) : smartError ? (
              <p className="text-rose-300">{smartError}</p>
            ) : (
              <div className="whitespace-pre-wrap text-slate-100">{humanizeAIText(smartOutput)}</div>
            )}
          </div>
          {smartOutput && onShareSmartNote && (
            <div className="p-3 border-t border-white/10">
              <button
                type="button"
                onClick={() => {
                  onShareSmartNote(`AI Board Notes (Page ${safePageIndex + 1}):\n${smartOutput}`);
                  setSmartShared(true);
                }}
                disabled={smartShared}
                className="w-full h-9 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-70 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {smartShared ? 'Shared to Students' : 'Send to Students'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
