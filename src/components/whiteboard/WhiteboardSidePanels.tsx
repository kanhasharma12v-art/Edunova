import React, { useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  PenTool,
  Pencil,
  Feather,
  Highlighter,
  Brush,
  Sparkles,
  Shapes,
  Eraser,
  Trash2,
  Type,
  Image as ImageIcon,
  FileText,
  StickyNote,
  Table2,
  BarChart3,
  QrCode,
  LineChart,
  Layers,
  Eye,
  EyeOff,
  Lock,
  Unlock,
  Copy,
  Plus,
  ChevronUp,
  ChevronDown,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignStartVertical,
  AlignCenterVertical,
  AlignEndVertical,
  Wand2,
  Check,
  X,
  Download,
  History,
  RotateCcw,
  Star,
  AlertTriangle,
} from 'lucide-react';
import type { WhiteboardBackground, WhiteboardElement, WhiteboardLayer, WhiteboardTool } from '../../types';
import { DEFAULT_BRUSH_PRESETS, type BrushPreset, type ToolbarCategoryId, TOOLBAR_META } from './types';

/* ─────────────────────────── 1. Drawing & Eraser Panel ─────────────────────────── */
export const DRAWING_TOOL_LIST: Array<{ id: WhiteboardTool; label: string; desc: string; icon: React.ReactNode }> = [
  { id: 'pen', label: 'Pen', desc: 'Smooth everyday ink', icon: <PenTool className="w-3.5 h-3.5" /> },
  { id: 'pencil', label: 'Pencil', desc: 'Soft graphite sketch', icon: <Pencil className="w-3.5 h-3.5" /> },
  { id: 'highlighter', label: 'Highlighter', desc: 'Translucent marker', icon: <Highlighter className="w-3.5 h-3.5" /> },
  { id: 'marker', label: 'Marker', desc: 'Bold chisel tip', icon: <Brush className="w-3.5 h-3.5" /> },
  { id: 'brush', label: 'Brush', desc: 'Thick expressive stroke', icon: <Brush className="w-3.5 h-3.5" /> },
  { id: 'calligraphy', label: 'Calligraphy', desc: 'Tapered nib strokes', icon: <Feather className="w-3.5 h-3.5" /> },
  { id: 'fountain', label: 'Fountain Pen', desc: 'Crisp flowing ink', icon: <Feather className="w-3.5 h-3.5" /> },
  { id: 'finePen', label: 'Fine Pen', desc: 'Precision 1.5px detail', icon: <PenTool className="w-3.5 h-3.5" /> },
  { id: 'thickPen', label: 'Thick Pen', desc: 'Heading emphasis', icon: <PenTool className="w-3.5 h-3.5" /> },
  { id: 'laser', label: 'Laser Pointer', desc: 'Temporary live guide', icon: <Sparkles className="w-3.5 h-3.5" /> },
  { id: 'magicPen', label: 'Magic Pen', desc: 'Auto-fading pointer ink', icon: <Sparkles className="w-3.5 h-3.5" /> },
  { id: 'shapePen', label: 'Shape Pen', desc: 'Auto-snaps drawn shapes', icon: <Shapes className="w-3.5 h-3.5" /> },
];

const QUICK_PALETTE = [
  '#0f172a', '#ffffff', '#2563eb', '#dc2626', '#16a34a',
  '#eab308', '#9333ea', '#06b6d4', '#ea580c', '#ec4899',
  '#64748b', '#14b8a6',
];

interface DrawingToolsPanelProps {
  mode: 'draw' | 'eraser';
  activeTool: WhiteboardTool;
  onSelectTool: (t: WhiteboardTool) => void;
  color: string;
  onChangeColor: (c: string) => void;
  strokeWidth: number;
  onChangeStrokeWidth: (w: number) => void;
  opacity: number;
  onChangeOpacity: (o: number) => void;
  strokeStyle: 'solid' | 'dashed' | 'dotted' | 'spray' | 'rainbow';
  onChangeStrokeStyle: (s: 'solid' | 'dashed' | 'dotted' | 'spray' | 'rainbow') => void;
  gradientColor: string;
  onChangeGradientColor: (c: string) => void;
  smoothness: number;
  onChangeSmoothness: (v: number) => void;
  pressureSensitive: boolean;
  onTogglePressure: () => void;
  eraserMode: 'stroke' | 'partial' | 'area';
  onChangeEraserMode: (m: 'stroke' | 'partial' | 'area') => void;
  eraserSize: number;
  onChangeEraserSize: (s: number) => void;
  selectedCount: number;
  onClearSelected: () => void;
  onClearPage: () => void;
  onClearBoard: () => void;
  customPresets: BrushPreset[];
  onSavePreset: (preset: BrushPreset) => void;
  onApplyPreset: (preset: BrushPreset) => void;
  onSwitchMode?: (m: 'draw' | 'eraser') => void;
}

export const DrawingToolsPanel: React.FC<DrawingToolsPanelProps> = ({
  mode,
  activeTool,
  onSelectTool,
  color,
  onChangeColor,
  strokeWidth,
  onChangeStrokeWidth,
  opacity,
  onChangeOpacity,
  strokeStyle,
  onChangeStrokeStyle,
  gradientColor,
  onChangeGradientColor,
  smoothness,
  onChangeSmoothness,
  pressureSensitive,
  onTogglePressure,
  eraserMode,
  onChangeEraserMode,
  eraserSize,
  onChangeEraserSize,
  selectedCount,
  onClearSelected,
  onClearPage,
  onClearBoard,
  customPresets,
  onSavePreset,
  onApplyPreset,
  onSwitchMode,
}) => {
  const [confirmClear, setConfirmClear] = useState<'page' | 'board' | null>(null);
  const allPresets = [...DEFAULT_BRUSH_PRESETS, ...customPresets];

  const handleSaveCurrent = () => {
    const name = `${activeTool} · ${strokeWidth}px`;
    onSavePreset({
      id: `custom-${Date.now()}`,
      name,
      tool: activeTool,
      color,
      width: strokeWidth,
      opacity,
      strokeStyle,
    });
  };

  return (
    <div className="space-y-3 text-xs">
      {onSwitchMode && (
        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-950 border border-white/10">
          <button
            type="button"
            onClick={() => onSwitchMode('draw')}
            className={`py-1.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
              mode === 'draw' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <PenTool className="w-3.5 h-3.5" /> Drawing
          </button>
          <button
            type="button"
            onClick={() => onSwitchMode('eraser')}
            className={`py-1.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
              mode === 'eraser' ? 'bg-rose-600 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Eraser className="w-3.5 h-3.5" /> Eraser
          </button>
        </div>
      )}

      {mode === 'draw' ? (
        <>
          {/* Live Stroke Preview */}
          <div className="rounded-xl bg-slate-950 border border-white/10 px-3 py-2 flex items-center justify-between gap-2">
            <svg viewBox="0 0 180 34" className="w-full h-8 overflow-visible">
              <defs>
                <linearGradient id="wb-live-grad" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor={strokeStyle === 'rainbow' ? '#ef4444' : color} />
                  {strokeStyle === 'rainbow' && <stop offset="50%" stopColor="#eab308" />}
                  <stop offset="100%" stopColor={strokeStyle === 'rainbow' ? '#3b82f6' : gradientColor || color} />
                </linearGradient>
              </defs>
              <path
                d="M6,22 C44,4 78,30 120,14 C144,6 160,18 174,16"
                fill="none"
                stroke={gradientColor || strokeStyle === 'rainbow' ? 'url(#wb-live-grad)' : color}
                strokeWidth={Math.min(18, Math.max(1.5, strokeWidth))}
                strokeOpacity={opacity}
                strokeLinecap="round"
                strokeDasharray={strokeStyle === 'dashed' ? '10 6' : strokeStyle === 'dotted' ? '2 6' : undefined}
              />
            </svg>
            <span className="text-[10px] font-mono text-slate-400 shrink-0 tabular-nums">{strokeWidth}px</span>
          </div>

          {/* Tool grid */}
          <div className="grid grid-cols-3 gap-1.5">
            {DRAWING_TOOL_LIST.map((t) => {
              const active = activeTool === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  title={t.desc}
                  onClick={() => onSelectTool(t.id)}
                  className={`p-2 rounded-xl border flex flex-col items-center justify-center gap-1 cursor-pointer transition ${
                    active ? 'bg-blue-600 border-blue-400 text-white' : 'bg-white/[0.04] border-white/10 hover:bg-white/10 text-slate-200'
                  }`}
                >
                  {t.icon}
                  <span className="text-[10px] font-semibold leading-tight text-center">{t.label}</span>
                </button>
              );
            })}
          </div>

          {/* Colors + Custom + Gradient */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Stroke Color</span>
              <label className="flex items-center gap-1.5 text-[10px] text-slate-300 cursor-pointer">
                <span>Custom</span>
                <input
                  type="color"
                  value={color}
                  onChange={(e) => onChangeColor(e.target.value)}
                  className="w-5 h-5 rounded cursor-pointer border-0 bg-transparent"
                />
              </label>
            </div>
            <div className="grid grid-cols-6 gap-1.5">
              {QUICK_PALETTE.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => onChangeColor(hex)}
                  aria-label={`Select color ${hex}`}
                  className={`h-7 rounded-lg border-2 cursor-pointer transition ${
                    color.toLowerCase() === hex.toLowerCase() ? 'border-sky-400 scale-105' : 'border-white/20 hover:scale-105'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="text-[10px] text-slate-400">Gradient end (optional)</span>
              <div className="flex items-center gap-1.5">
                <input
                  type="color"
                  value={gradientColor || '#38bdf8'}
                  onChange={(e) => onChangeGradientColor(e.target.value)}
                  className="w-5 h-5 rounded cursor-pointer border-0 bg-transparent"
                />
                {gradientColor && (
                  <button
                    type="button"
                    onClick={() => onChangeGradientColor('')}
                    className="text-[10px] text-rose-300 hover:text-rose-200 cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Sliders */}
          <div className="space-y-2 pt-1 border-t border-white/10">
            <label className="block space-y-1">
              <div className="flex justify-between text-[10px]">
                <span className="font-bold text-slate-400 uppercase">Thickness</span>
                <span className="font-mono text-white tabular-nums">{strokeWidth}px</span>
              </div>
              <input
                type="range" min={1} max={36} value={strokeWidth}
                onChange={(e) => onChangeStrokeWidth(Number(e.target.value))}
                className="w-full accent-blue-500"
              />
            </label>
            <label className="block space-y-1">
              <div className="flex justify-between text-[10px]">
                <span className="font-bold text-slate-400 uppercase">Opacity</span>
                <span className="font-mono text-white tabular-nums">{Math.round(opacity * 100)}%</span>
              </div>
              <input
                type="range" min={10} max={100} value={Math.round(opacity * 100)}
                onChange={(e) => onChangeOpacity(Number(e.target.value) / 100)}
                className="w-full accent-blue-500"
              />
            </label>
            <label className="block space-y-1">
              <div className="flex justify-between text-[10px]">
                <span className="font-bold text-slate-400 uppercase">Smoothness</span>
                <span className="font-mono text-white tabular-nums">{Math.round(smoothness * 100)}%</span>
              </div>
              <input
                type="range" min={0} max={100} value={Math.round(smoothness * 100)}
                onChange={(e) => onChangeSmoothness(Number(e.target.value) / 100)}
                className="w-full accent-cyan-500"
              />
            </label>
          </div>

          {/* Line Style */}
          <div className="space-y-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Line Style</span>
            <div className="grid grid-cols-5 gap-1">
              {(['solid', 'dashed', 'dotted', 'spray', 'rainbow'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => onChangeStrokeStyle(st)}
                  className={`py-1 rounded-lg border text-[10px] font-bold capitalize cursor-pointer ${
                    strokeStyle === st ? 'bg-blue-600 border-blue-400 text-white' : 'bg-white/5 border-white/10 text-slate-300'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          <label className="flex items-center justify-between p-2 rounded-xl bg-white/[0.04] border border-white/10 cursor-pointer">
            <span className="font-semibold text-slate-200">Stylus Pressure Sensitivity</span>
            <input type="checkbox" checked={pressureSensitive} onChange={onTogglePressure} className="w-4 h-4 accent-blue-500" />
          </label>

          {/* Presets */}
          <div className="space-y-1.5 pt-1 border-t border-white/10">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                <Star className="w-3 h-3 text-amber-400" /> Presets
              </span>
              <button
                type="button"
                onClick={handleSaveCurrent}
                className="text-[10px] font-bold text-sky-400 hover:text-sky-300 cursor-pointer"
              >
                + Save Current
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {allPresets.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onApplyPreset(p)}
                  className="px-2 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/10 border border-white/10 flex items-center gap-2 text-left cursor-pointer"
                >
                  <span className="w-3 h-3 rounded-full shrink-0 border border-white/30" style={{ backgroundColor: p.color }} />
                  <span className="text-[10px] font-semibold truncate">{p.name}</span>
                </button>
              ))}
            </div>
          </div>
        </>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-1.5">
            {[
              { id: 'stroke' as const, label: 'Stroke', desc: 'Erase whole stroke' },
              { id: 'partial' as const, label: 'Standard', desc: 'Erase pixel area' },
              { id: 'area' as const, label: 'Area Box', desc: 'Drag to erase zone' },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  onChangeEraserMode(m.id);
                  onSelectTool(m.id === 'area' ? 'areaEraser' : 'eraser');
                }}
                className={`p-2 rounded-xl border text-center cursor-pointer transition ${
                  eraserMode === m.id ? 'bg-rose-600 border-rose-400 text-white' : 'bg-white/[0.04] border-white/10 hover:bg-white/10 text-slate-200'
                }`}
              >
                <div className="font-bold text-[11px]">{m.label}</div>
                <div className="text-[9px] opacity-80">{m.desc}</div>
              </button>
            ))}
          </div>

          <label className="block space-y-1">
            <div className="flex justify-between text-[10px]">
              <span className="font-bold text-slate-400 uppercase">Eraser Size</span>
              <span className="font-mono text-white tabular-nums">{eraserSize}px</span>
            </div>
            <input
              type="range" min={10} max={90} value={eraserSize}
              onChange={(e) => onChangeEraserSize(Number(e.target.value))}
              className="w-full accent-rose-500"
            />
          </label>

          <div className="space-y-1.5 pt-2 border-t border-white/10">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Clear Actions</span>
            <button
              type="button"
              disabled={selectedCount === 0}
              onClick={onClearSelected}
              className="w-full py-2 px-3 rounded-xl bg-white/8 hover:bg-white/15 disabled:opacity-40 text-left font-bold flex items-center justify-between cursor-pointer"
            >
              <span>Clear Selected Objects</span>
              <span className="font-mono text-[10px] text-slate-300">{selectedCount}</span>
            </button>
            <button
              type="button"
              onClick={() => setConfirmClear('page')}
              className="w-full py-2 px-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/30 text-amber-200 font-bold flex items-center gap-2 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" /> Clear Current Page
            </button>
            <button
              type="button"
              onClick={() => setConfirmClear('board')}
              className="w-full py-2 px-3 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/30 text-rose-200 font-bold flex items-center gap-2 cursor-pointer"
            >
              <AlertTriangle className="w-3.5 h-3.5" /> Clear Entire Board
            </button>

            {confirmClear && (
              <div className="p-2.5 rounded-xl bg-rose-950/80 border border-rose-500/50 space-y-2">
                <p className="text-[11px] font-semibold text-rose-100">
                  {confirmClear === 'board'
                    ? 'Delete all drawings on ALL pages? (Undo works per page)'
                    : 'Clear all objects on this page? You can press Undo to restore.'}
                </p>
                <div className="flex gap-1.5 justify-end">
                  <button
                    type="button"
                    onClick={() => setConfirmClear(null)}
                    className="px-2.5 py-1 rounded-lg bg-white/10 text-[11px] font-bold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (confirmClear === 'board') onClearBoard();
                      else onClearPage();
                      setConfirmClear(null);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold cursor-pointer"
                  >
                    Confirm Clear
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

/* ─────────────────────────── 2. Insert Panel (Rich Text, QR, Charts, Templates) ─────────────────────────── */
function svgDataUrl(svg: string) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

interface InsertPanelProps {
  onSelectTool: (t: WhiteboardTool) => void;
  onTriggerImageUpload: () => void;
  onTriggerPdfUpload: () => void;
  onOpenTableModal: () => void;
  onOpenPlotterModal: () => void;
  onOpenStickersModal: () => void;
  onInsertImage: (dataUrl: string, label: string) => void;
  onInsertRichText: (text: string, opts: { bold: boolean; italic: boolean; underline: boolean; fontSize: number; align: 'left' | 'center' | 'right'; bg: string }) => void;
}

export const InsertPanel: React.FC<InsertPanelProps> = ({
  onSelectTool,
  onTriggerImageUpload,
  onTriggerPdfUpload,
  onOpenTableModal,
  onOpenPlotterModal,
  onOpenStickersModal,
  onInsertImage,
  onInsertRichText,
}) => {
  const [subTab, setSubTab] = useState<'quick' | 'text' | 'chart' | 'qr' | 'templates'>('quick');
  const [qrInput, setQrInput] = useState('https://edunova.app');
  const [qrError, setQrError] = useState('');
  const [qrBusy, setQrBusy] = useState(false);

  // Rich text composer
  const [rtText, setRtText] = useState('');
  const [rtBold, setRtBold] = useState(false);
  const [rtItalic, setRtItalic] = useState(false);
  const [rtUnderline, setRtUnderline] = useState(false);
  const [rtSize, setRtSize] = useState(20);
  const [rtAlign, setRtAlign] = useState<'left' | 'center' | 'right'>('left');
  const [rtBg, setRtBg] = useState('');

  // Simple chart generator
  const [chartType, setChartType] = useState<'bar' | 'line' | 'pie'>('bar');
  const [chartValues, setChartValues] = useState('A:40, B:75, C:55, D:90');

  const handleInsertQr = async () => {
    const val = qrInput.trim();
    if (!val) {
      setQrError('Enter text or URL for QR code.');
      return;
    }
    setQrBusy(true);
    setQrError('');
    try {
      const url = await QRCode.toDataURL(val, { width: 280, margin: 2, color: { dark: '#0f172a', light: '#ffffff' } });
      onInsertImage(url, `QR: ${val.slice(0, 24)}`);
    } catch {
      setQrError('Could not generate QR code.');
    } finally {
      setQrBusy(false);
    }
  };

  const handleInsertChart = () => {
    const pairs = chartValues
      .split(',')
      .map((s) => s.trim())
      .map((s) => {
        const [lbl, raw] = s.split(':');
        return { label: (lbl || '').trim().slice(0, 8), val: Math.max(0, Number((raw || '').trim()) || 0) };
      })
      .filter((p) => p.label);
    if (pairs.length === 0) return;

    const maxV = Math.max(1, ...pairs.map((p) => p.val));
    const palette = ['#2563eb', '#16a34a', '#f59e0b', '#dc2626', '#7c3aed', '#06b6d4'];
    const W = 420;
    const H = 260;

    let body = '';
    if (chartType === 'bar') {
      const bw = Math.min(54, (W - 80) / pairs.length - 12);
      pairs.forEach((p, i) => {
        const bh = (p.val / maxV) * 160;
        const x = 48 + i * ((W - 76) / pairs.length);
        const y = 210 - bh;
        body += `<rect x="${x}" y="${y}" width="${bw}" height="${bh}" rx="6" fill="${palette[i % palette.length]}"/>`;
        body += `<text x="${x + bw / 2}" y="${y - 6}" text-anchor="middle" font-size="11" font-weight="700" fill="#0f172a">${p.val}</text>`;
        body += `<text x="${x + bw / 2}" y="230" text-anchor="middle" font-size="11" font-weight="700" fill="#475569">${p.label}</text>`;
      });
    } else if (chartType === 'line') {
      const pts = pairs.map((p, i) => {
        const x = 50 + (i / Math.max(1, pairs.length - 1)) * (W - 96);
        const y = 210 - (p.val / maxV) * 160;
        return { x, y, ...p };
      });
      const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x},${p.y}`).join(' ');
      body += `<path d="${d}" fill="none" stroke="#2563eb" stroke-width="3.5" stroke-linejoin="round"/>`;
      pts.forEach((p) => {
        body += `<circle cx="${p.x}" cy="${p.y}" r="5" fill="#2563eb"/><text x="${p.x}" y="${p.y - 10}" text-anchor="middle" font-size="11" font-weight="700">${p.val}</text><text x="${p.x}" y="230" text-anchor="middle" font-size="11" fill="#475569">${p.label}</text>`;
      });
    } else {
      const total = pairs.reduce((s, p) => s + p.val, 0) || 1;
      let start = -Math.PI / 2;
      const cx = 135;
      const cy = 135;
      const r = 82;
      pairs.forEach((p, i) => {
        const slice = (p.val / total) * Math.PI * 2;
        const x1 = cx + r * Math.cos(start);
        const y1 = cy + r * Math.sin(start);
        const x2 = cx + r * Math.cos(start + slice);
        const y2 = cy + r * Math.sin(start + slice);
        const large = slice > Math.PI ? 1 : 0;
        body += `<path d="M${cx},${cy} L${x1},${y1} A${r},${r} 0 ${large} 1 ${x2},${y2} Z" fill="${palette[i % palette.length]}" stroke="#fff" stroke-width="2"/>`;
        body += `<rect x="245" y="${54 + i * 26}" width="12" height="12" rx="3" fill="${palette[i % palette.length]}"/>`;
        body += `<text x="264" y="${64 + i * 26}" font-size="12" font-weight="600" fill="#0f172a">${p.label}: ${Math.round((p.val / total) * 100)}%</text>`;
        start += slice;
      });
    }

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" rx="14" fill="#ffffff" stroke="#cbd5e1" stroke-width="2"/>${body}</svg>`;
    onInsertImage(svgDataUrl(svg), `${chartType.toUpperCase()} Chart`);
  };

  const templates = [
    {
      name: 'Flowchart Steps',
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="160" viewBox="0 0 520 160"><rect width="520" height="160" rx="14" fill="#fff" stroke="#cbd5e1" stroke-width="2"/><rect x="20" y="50" width="110" height="60" rx="10" fill="#dbeafe" stroke="#2563eb" stroke-width="2.5"/><text x="75" y="85" text-anchor="middle" font-size="13" font-weight="700">Step 1</text><path d="M134 80 H188" stroke="#334155" stroke-width="2.5" marker-end="url(#a)"/><rect x="195" y="50" width="130" height="60" rx="10" fill="#fef3c7" stroke="#d97706" stroke-width="2.5"/><text x="260" y="85" text-anchor="middle" font-size="13" font-weight="700">Step 2</text><path d="M329 80 H383" stroke="#334155" stroke-width="2.5"/><rect x="390" y="50" width="110" height="60" rx="10" fill="#dcfce7" stroke="#16a34a" stroke-width="2.5"/><text x="445" y="85" text-anchor="middle" font-size="13" font-weight="700">Result</text></svg>`,
    },
    {
      name: 'Mind Map',
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="280" viewBox="0 0 480 280"><rect width="480" height="280" rx="14" fill="#fff" stroke="#cbd5e1" stroke-width="2"/><g stroke="#64748b" stroke-width="2.5"><line x1="240" y1="140" x2="95" y2="66"/><line x1="240" y1="140" x2="385" y2="66"/><line x1="240" y1="140" x2="95" y2="214"/><line x1="240" y1="140" x2="385" y2="214"/></g><ellipse cx="240" cy="140" rx="70" ry="34" fill="#dbeafe" stroke="#2563eb" stroke-width="3"/><text x="240" y="145" text-anchor="middle" font-size="13" font-weight="800">Main Topic</text><rect x="30" y="42" width="110" height="44" rx="10" fill="#f1f5f9" stroke="#475569" stroke-width="2"/><text x="85" y="69" text-anchor="middle" font-size="12" font-weight="700">Idea 1</text><rect x="340" y="42" width="110" height="44" rx="10" fill="#f1f5f9" stroke="#475569" stroke-width="2"/><text x="395" y="69" text-anchor="middle" font-size="12" font-weight="700">Idea 2</text><rect x="30" y="192" width="110" height="44" rx="10" fill="#f1f5f9" stroke="#475569" stroke-width="2"/><text x="85" y="219" text-anchor="middle" font-size="12" font-weight="700">Idea 3</text><rect x="340" y="192" width="110" height="44" rx="10" fill="#f1f5f9" stroke="#475569" stroke-width="2"/><text x="395" y="219" text-anchor="middle" font-size="12" font-weight="700">Idea 4</text></svg>`,
    },
    {
      name: 'Cornell Notes',
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="320" viewBox="0 0 520 320"><rect width="520" height="320" rx="12" fill="#fffef7" stroke="#cbd5e1" stroke-width="2"/><line x1="0" y1="54" x2="520" y2="54" stroke="#94a3b8" stroke-width="2"/><line x1="150" y1="54" x2="150" y2="250" stroke="#94a3b8" stroke-width="2"/><line x1="0" y1="250" x2="520" y2="250" stroke="#94a3b8" stroke-width="2"/><text x="20" y="34" font-size="14" font-weight="800" fill="#1e293b">Topic / Title:</text><text x="20" y="80" font-size="11" font-weight="700" fill="#475569">Key Cues</text><text x="170" y="80" font-size="11" font-weight="700" fill="#475569">Lecture Notes</text><text x="20" y="276" font-size="11" font-weight="700" fill="#475569">Summary:</text></svg>`,
    },
    {
      name: 'T-Chart Compare',
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="460" height="260" viewBox="0 0 460 260"><rect width="460" height="260" rx="12" fill="#fff" stroke="#cbd5e1" stroke-width="2"/><line x1="20" y1="54" x2="440" y2="54" stroke="#0f172a" stroke-width="3"/><line x1="230" y1="20" x2="230" y2="240" stroke="#0f172a" stroke-width="3"/><text x="125" y="42" text-anchor="middle" font-size="14" font-weight="800" fill="#2563eb">Column A</text><text x="335" y="42" text-anchor="middle" font-size="14" font-weight="800" fill="#16a34a">Column B</text></svg>`,
    },
  ];

  return (
    <div className="space-y-3 text-xs">
      <div className="grid grid-cols-5 gap-1 p-1 rounded-xl bg-slate-950 border border-white/10">
        {([
          ['quick', 'Add'],
          ['text', 'Rich'],
          ['chart', 'Chart'],
          ['qr', 'QR'],
          ['templates', 'Tpl'],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`py-1.5 rounded-lg text-[10px] font-bold cursor-pointer ${
              subTab === id ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {subTab === 'quick' && (
        <div className="grid grid-cols-2 gap-1.5">
          {[
            { label: 'Text Box', icon: <Type className="w-4 h-4 text-sky-300" />, action: () => onSelectTool('text') },
            { label: 'Sticky Note', icon: <StickyNote className="w-4 h-4 text-amber-300" />, action: () => onSelectTool('note') },
            { label: 'Upload Image', icon: <ImageIcon className="w-4 h-4 text-emerald-300" />, action: onTriggerImageUpload },
            { label: 'Import PDF', icon: <FileText className="w-4 h-4 text-rose-300" />, action: onTriggerPdfUpload },
            { label: 'Table / Grid', icon: <Table2 className="w-4 h-4 text-indigo-300" />, action: onOpenTableModal },
            { label: 'Graph Plotter', icon: <LineChart className="w-4 h-4 text-cyan-300" />, action: onOpenPlotterModal },
            { label: 'Diagrams', icon: <Sparkles className="w-4 h-4 text-purple-300" />, action: onOpenStickersModal },
            { label: 'QR Code', icon: <QrCode className="w-4 h-4 text-white" />, action: () => setSubTab('qr') },
            { label: 'Chart Maker', icon: <BarChart3 className="w-4 h-4 text-amber-300" />, action: () => setSubTab('chart') },
            { label: 'Templates', icon: <Layers className="w-4 h-4 text-teal-300" />, action: () => setSubTab('templates') },
          ].map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={item.action}
              className="h-12 px-2.5 rounded-xl bg-white/[0.04] hover:bg-white/10 border border-white/10 flex items-center gap-2 font-bold text-slate-100 cursor-pointer transition"
            >
              {item.icon}
              <span className="truncate">{item.label}</span>
            </button>
          ))}
        </div>
      )}

      {subTab === 'text' && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-1">
            <button type="button" onClick={() => setRtBold((v) => !v)} className={`w-7 h-7 rounded-lg font-black border cursor-pointer ${rtBold ? 'bg-blue-600 border-blue-400' : 'bg-white/5 border-white/10'}`}>B</button>
            <button type="button" onClick={() => setRtItalic((v) => !v)} className={`w-7 h-7 rounded-lg italic font-serif border cursor-pointer ${rtItalic ? 'bg-blue-600 border-blue-400' : 'bg-white/5 border-white/10'}`}>I</button>
            <button type="button" onClick={() => setRtUnderline((v) => !v)} className={`w-7 h-7 rounded-lg underline border cursor-pointer ${rtUnderline ? 'bg-blue-600 border-blue-400' : 'bg-white/5 border-white/10'}`}>U</button>
            <button type="button" onClick={() => setRtAlign('left')} className={`w-7 h-7 rounded-lg flex items-center justify-center border cursor-pointer ${rtAlign === 'left' ? 'bg-blue-600 border-blue-400' : 'bg-white/5 border-white/10'}`}><AlignLeft className="w-3.5 h-3.5" /></button>
            <button type="button" onClick={() => setRtAlign('center')} className={`w-7 h-7 rounded-lg flex items-center justify-center border cursor-pointer ${rtAlign === 'center' ? 'bg-blue-600 border-blue-400' : 'bg-white/5 border-white/10'}`}><AlignCenter className="w-3.5 h-3.5" /></button>
            <button type="button" onClick={() => setRtAlign('right')} className={`w-7 h-7 rounded-lg flex items-center justify-center border cursor-pointer ${rtAlign === 'right' ? 'bg-blue-600 border-blue-400' : 'bg-white/5 border-white/10'}`}><AlignRight className="w-3.5 h-3.5" /></button>
            <select
              value={rtSize}
              onChange={(e) => setRtSize(Number(e.target.value))}
              className="h-7 px-1.5 rounded-lg bg-slate-950 border border-white/15 text-[11px] text-white"
            >
              {[14, 18, 20, 24, 30, 38].map((sz) => <option key={sz} value={sz}>{sz}px</option>)}
            </select>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-[10px] text-slate-400">Highlight:</span>
            {['', '#fef08a', '#bbf7d0', '#bfdbfe', '#fecaca'].map((bg) => (
              <button
                key={bg || 'none'}
                type="button"
                onClick={() => setRtBg(bg)}
                className={`w-5 h-5 rounded border cursor-pointer ${rtBg === bg ? 'border-sky-400 scale-110' : 'border-white/25'}`}
                style={{ backgroundColor: bg || 'transparent' }}
              />
            ))}
          </div>
          <textarea
            dir="ltr"
            rows={4}
            value={rtText}
            onChange={(e) => setRtText(e.target.value)}
            placeholder="Type Hindi or English text, bullet notes, etc."
            className="w-full rounded-xl bg-slate-950 border border-white/15 p-2.5 text-xs text-white focus:outline-none focus:border-blue-400"
          />
          <button
            type="button"
            disabled={!rtText.trim()}
            onClick={() => {
              onInsertRichText(rtText.trim(), { bold: rtBold, italic: rtItalic, underline: rtUnderline, fontSize: rtSize, align: rtAlign, bg: rtBg });
              setRtText('');
            }}
            className="w-full h-9 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white font-bold cursor-pointer"
          >
            Insert Formatted Text
          </button>
        </div>
      )}

      {subTab === 'chart' && (
        <div className="space-y-2.5">
          <div className="grid grid-cols-3 gap-1">
            {(['bar', 'line', 'pie'] as const).map((ct) => (
              <button
                key={ct}
                type="button"
                onClick={() => setChartType(ct)}
                className={`py-1.5 rounded-lg border capitalize font-bold cursor-pointer ${
                  chartType === ct ? 'bg-blue-600 border-blue-400 text-white' : 'bg-white/5 border-white/10 text-slate-300'
                }`}
              >
                {ct}
              </button>
            ))}
          </div>
          <label className="block space-y-1">
            <span className="text-[10px] font-bold uppercase text-slate-400">Data (Label:Value, ...)</span>
            <textarea
              dir="ltr"
              rows={2}
              value={chartValues}
              onChange={(e) => setChartValues(e.target.value)}
              className="w-full rounded-xl bg-slate-950 border border-white/15 p-2 font-mono text-xs text-white"
            />
          </label>
          <button
            type="button"
            onClick={handleInsertChart}
            className="w-full h-9 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold cursor-pointer"
          >
            Insert Chart on Board
          </button>
        </div>
      )}

      {subTab === 'qr' && (
        <div className="space-y-2.5">
          <p className="text-[11px] text-slate-300">Generate a scannable QR code directly on your board (offline-ready SVG/PNG).</p>
          <input
            dir="ltr"
            type="text"
            value={qrInput}
            onChange={(e) => { setQrInput(e.target.value); setQrError(''); }}
            placeholder="https://... or any text"
            className="w-full h-9 px-2.5 rounded-xl bg-slate-950 border border-white/15 text-xs text-white"
          />
          {qrError && <p className="text-[11px] text-rose-300">{qrError}</p>}
          <button
            type="button"
            disabled={qrBusy}
            onClick={handleInsertQr}
            className="w-full h-9 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold cursor-pointer"
          >
            {qrBusy ? 'Generating…' : 'Insert QR Code'}
          </button>
        </div>
      )}

      {subTab === 'templates' && (
        <div className="space-y-1.5">
          {templates.map((tpl) => (
            <button
              key={tpl.name}
              type="button"
              onClick={() => onInsertImage(svgDataUrl(tpl.svg), tpl.name)}
              className="w-full px-3 py-2.5 rounded-xl bg-white/[0.05] hover:bg-teal-500/20 border border-white/10 flex items-center justify-between cursor-pointer text-left"
            >
              <span className="font-bold text-slate-100">{tpl.name}</span>
              <span className="text-[10px] text-teal-300 font-bold">Stamp</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

/* ─────────────────────────── 3. Layers & Object Properties Panel ─────────────────────────── */
interface LayersAndObjectPanelProps {
  layers: WhiteboardLayer[];
  activeLayerId: string;
  onSelectLayer: (id: string) => void;
  onAddLayer: () => void;
  onRenameLayer: (id: string, name: string) => void;
  onToggleLayerVisible: (id: string) => void;
  onToggleLayerLocked: (id: string) => void;
  onDeleteLayer: (id: string) => void;
  onMoveLayer: (id: string, dir: -1 | 1) => void;
  selectedElements: WhiteboardElement[];
  onAlign: (mode: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom') => void;
  onDistribute: (axis: 'h' | 'v') => void;
  onZOrder: (mode: 'front' | 'forward' | 'backward' | 'back') => void;
  onGroupToggle: () => void;
  onDuplicate: () => void;
  onDeleteSelected: () => void;
  onToggleLockSelected: () => void;
  onPatchSelected: (patch: Partial<WhiteboardElement>) => void;
}

export const LayersAndObjectPanel: React.FC<LayersAndObjectPanelProps> = ({
  layers,
  activeLayerId,
  onSelectLayer,
  onAddLayer,
  onRenameLayer,
  onToggleLayerVisible,
  onToggleLayerLocked,
  onDeleteLayer,
  onMoveLayer,
  selectedElements,
  onAlign,
  onDistribute,
  onZOrder,
  onGroupToggle,
  onDuplicate,
  onDeleteSelected,
  onToggleLockSelected,
  onPatchSelected,
}) => {
  const [tab, setTab] = useState<'props' | 'layers'>('props');
  const first = selectedElements[0];

  return (
    <div className="space-y-3 text-xs">
      <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-950 border border-white/10">
        <button
          type="button"
          onClick={() => setTab('props')}
          className={`py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${tab === 'props' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'}`}
        >
          Object ({selectedElements.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('layers')}
          className={`py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${tab === 'layers' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'}`}
        >
          Layers ({layers.length})
        </button>
      </div>

      {tab === 'props' ? (
        selectedElements.length === 0 ? (
          <p className="py-6 text-center text-slate-400">Select an object with Select or Lasso to edit properties, align, group, or reorder.</p>
        ) : (
          <div className="space-y-3">
            {/* Quick actions */}
            <div className="grid grid-cols-4 gap-1">
              <button type="button" onClick={onDuplicate} title="Duplicate" className="h-9 rounded-lg bg-white/8 hover:bg-white/15 flex items-center justify-center cursor-pointer"><Copy className="w-3.5 h-3.5" /></button>
              <button type="button" onClick={onToggleLockSelected} title={first?.locked ? 'Unlock' : 'Lock'} className="h-9 rounded-lg bg-white/8 hover:bg-white/15 flex items-center justify-center cursor-pointer">{first?.locked ? <Unlock className="w-3.5 h-3.5 text-amber-300" /> : <Lock className="w-3.5 h-3.5" />}</button>
              <button type="button" onClick={onGroupToggle} title="Group / Ungroup" className="h-9 rounded-lg bg-white/8 hover:bg-white/15 text-[10px] font-bold cursor-pointer">{first?.groupId ? 'Ungrp' : 'Group'}</button>
              <button type="button" onClick={onDeleteSelected} title="Delete" className="h-9 rounded-lg bg-rose-500/20 hover:bg-rose-500/40 text-rose-200 flex items-center justify-center cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
            </div>

            {/* Alignment */}
            <div className="space-y-1">
              <span className="text-[10px] font-bold uppercase text-slate-400">Align &amp; Distribute</span>
              <div className="grid grid-cols-6 gap-1">
                <button type="button" onClick={() => onAlign('left')} title="Align Left" className="h-8 rounded-lg bg-white/5 hover:bg-white/15 flex items-center justify-center cursor-pointer"><AlignLeft className="w-3.5 h-3.5" /></button>
                <button type="button" onClick={() => onAlign('center')} title="Align Center" className="h-8 rounded-lg bg-white/5 hover:bg-white/15 flex items-center justify-center cursor-pointer"><AlignCenter className="w-3.5 h-3.5" /></button>
                <button type="button" onClick={() => onAlign('right')} title="Align Right" className="h-8 rounded-lg bg-white/5 hover:bg-white/15 flex items-center justify-center cursor-pointer"><AlignRight className="w-3.5 h-3.5" /></button>
                <button type="button" onClick={() => onAlign('top')} title="Align Top" className="h-8 rounded-lg bg-white/5 hover:bg-white/15 flex items-center justify-center cursor-pointer"><AlignStartVertical className="w-3.5 h-3.5" /></button>
                <button type="button" onClick={() => onAlign('middle')} title="Align Middle" className="h-8 rounded-lg bg-white/5 hover:bg-white/15 flex items-center justify-center cursor-pointer"><AlignCenterVertical className="w-3.5 h-3.5" /></button>
                <button type="button" onClick={() => onAlign('bottom')} title="Align Bottom" className="h-8 rounded-lg bg-white/5 hover:bg-white/15 flex items-center justify-center cursor-pointer"><AlignEndVertical className="w-3.5 h-3.5" /></button>
              </div>
              {selectedElements.length >= 3 && (
                <div className="grid grid-cols-2 gap-1 pt-1">
                  <button type="button" onClick={() => onDistribute('h')} className="py-1 rounded-lg bg-white/5 hover:bg-white/15 text-[10px] font-bold cursor-pointer">Distribute H</button>
                  <button type="button" onClick={() => onDistribute('v')} className="py-1 rounded-lg bg-white/5 hover:bg-white/15 text-[10px] font-bold cursor-pointer">Distribute V</button>
                </div>
              )}
            </div>

            {/* Z-Order */}
            <div className="space-y-1">
              <span className="text-[10px] font-bold uppercase text-slate-400">Layer Order</span>
              <div className="grid grid-cols-4 gap-1">
                {(['back', 'backward', 'forward', 'front'] as const).map((z) => (
                  <button key={z} type="button" onClick={() => onZOrder(z)} className="py-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-[10px] font-bold capitalize cursor-pointer">
                    {z}
                  </button>
                ))}
              </div>
            </div>

            {/* Style */}
            {first && (
              <div className="space-y-2 pt-2 border-t border-white/10">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase text-slate-400">Stroke</span>
                  <input type="color" value={first.color} onChange={(e) => onPatchSelected({ color: e.target.value })} className="w-6 h-6 rounded border-0 bg-transparent cursor-pointer" />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase text-slate-400">Fill Color</span>
                  <input type="color" value={first.fillColor || first.color} onChange={(e) => onPatchSelected({ fillColor: e.target.value, fillStyle: first.fillStyle === 'none' ? 'tint' : first.fillStyle })} className="w-6 h-6 rounded border-0 bg-transparent cursor-pointer" />
                </div>
                <label className="block space-y-1">
                  <div className="flex justify-between text-[10px]">
                    <span className="font-bold text-slate-400 uppercase">Opacity</span>
                    <span className="font-mono tabular-nums">{Math.round((first.opacity ?? 1) * 100)}%</span>
                  </div>
                  <input type="range" min={10} max={100} value={Math.round((first.opacity ?? 1) * 100)} onChange={(e) => onPatchSelected({ opacity: Number(e.target.value) / 100 })} className="w-full accent-blue-500" />
                </label>
                <label className="block space-y-1">
                  <div className="flex justify-between text-[10px]">
                    <span className="font-bold text-slate-400 uppercase">Rotation</span>
                    <span className="font-mono tabular-nums">{Math.round(first.rotation ?? 0)}°</span>
                  </div>
                  <input type="range" min={-180} max={180} value={Math.round(first.rotation ?? 0)} onChange={(e) => onPatchSelected({ rotation: Number(e.target.value) })} className="w-full accent-blue-500" />
                </label>
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="text-[11px] font-semibold">Show Measurements</span>
                  <input type="checkbox" checked={Boolean(first.showMeasurements)} onChange={(e) => onPatchSelected({ showMeasurements: e.target.checked })} className="w-4 h-4 accent-cyan-500" />
                </label>
              </div>
            )}
          </div>
        )
      ) : (
        <div className="space-y-2">
          <button
            type="button"
            onClick={onAddLayer}
            className="w-full h-8 rounded-xl bg-blue-600/25 hover:bg-blue-600/40 border border-blue-400/40 text-blue-100 font-bold flex items-center justify-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> New Layer
          </button>
          <div className="space-y-1.5">
            {layers.map((layer, idx) => (
              <div
                key={layer.id}
                onClick={() => onSelectLayer(layer.id)}
                className={`p-2 rounded-xl border flex items-center gap-1.5 cursor-pointer ${
                  activeLayerId === layer.id ? 'bg-blue-600/20 border-blue-400/60' : 'bg-white/[0.04] border-white/10'
                }`}
              >
                <input
                  type="text"
                  value={layer.name}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => onRenameLayer(layer.id, e.target.value)}
                  className="flex-1 min-w-0 bg-transparent text-xs font-semibold text-white outline-none"
                />
                <button type="button" onClick={(e) => { e.stopPropagation(); onMoveLayer(layer.id, -1); }} disabled={idx === 0} className="p-1 text-slate-400 hover:text-white disabled:opacity-25 cursor-pointer"><ChevronUp className="w-3 h-3" /></button>
                <button type="button" onClick={(e) => { e.stopPropagation(); onMoveLayer(layer.id, 1); }} disabled={idx === layers.length - 1} className="p-1 text-slate-400 hover:text-white disabled:opacity-25 cursor-pointer"><ChevronDown className="w-3 h-3" /></button>
                <button type="button" onClick={(e) => { e.stopPropagation(); onToggleLayerVisible(layer.id); }} className="p-1 text-slate-300 hover:text-white cursor-pointer">{layer.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5 text-rose-400" />}</button>
                <button type="button" onClick={(e) => { e.stopPropagation(); onToggleLayerLocked(layer.id); }} className="p-1 text-slate-300 hover:text-white cursor-pointer">{layer.locked ? <Lock className="w-3.5 h-3.5 text-amber-400" /> : <Unlock className="w-3.5 h-3.5" />}</button>
                {layers.length > 1 && (
                  <button type="button" onClick={(e) => { e.stopPropagation(); onDeleteLayer(layer.id); }} className="p-1 text-slate-400 hover:text-rose-400 cursor-pointer"><Trash2 className="w-3 h-3" /></button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

/* ─────────────────────────── 4. Handwriting Enhancer Panel ─────────────────────────── */
interface HandwritingEnhancerPanelProps {
  strength: number;
  onChangeStrength: (v: number) => void;
  smoothCurves: boolean;
  onToggleSmooth: () => void;
  straightenBaseline: boolean;
  onToggleBaseline: () => void;
  normalizeSpacing: boolean;
  onToggleSpacing: () => void;
  autoMode: boolean;
  onToggleAutoMode: () => void;
  scope: 'page' | 'selected';
  onChangeScope: (s: 'page' | 'selected') => void;
  selectedCount: number;
  hasPreview: boolean;
  previewCount: number;
  onPreview: () => void;
  onAccept: () => void;
  onCancelPreview: () => void;
}

export const HandwritingEnhancerPanel: React.FC<HandwritingEnhancerPanelProps> = ({
  strength,
  onChangeStrength,
  smoothCurves,
  onToggleSmooth,
  straightenBaseline,
  onToggleBaseline,
  normalizeSpacing,
  onToggleSpacing,
  autoMode,
  onToggleAutoMode,
  scope,
  onChangeScope,
  selectedCount,
  hasPreview,
  previewCount,
  onPreview,
  onAccept,
  onCancelPreview,
}) => (
  <div className="space-y-3 text-xs">
    <div className="p-2.5 rounded-xl bg-indigo-500/12 border border-indigo-400/30 text-[11px] text-indigo-100 leading-snug">
      <div className="flex items-center gap-1.5 font-bold mb-0.5"><Wand2 className="w-3.5 h-3.5 text-indigo-300" /> AI Handwriting Enhancer</div>
      Smooths jitter, levels tilted lines &amp; balances spacing while preserving your exact words, Hindi &amp; English strokes, and colors.
    </div>

    <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-950 border border-white/10">
      <button type="button" onClick={() => onChangeScope('page')} className={`py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${scope === 'page' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}`}>Whole Page</button>
      <button type="button" onClick={() => onChangeScope('selected')} disabled={selectedCount === 0} className={`py-1.5 rounded-lg text-[11px] font-bold cursor-pointer disabled:opacity-40 ${scope === 'selected' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}`}>Selected ({selectedCount})</button>
    </div>

    <label className="block space-y-1">
      <div className="flex justify-between text-[10px]">
        <span className="font-bold text-slate-400 uppercase">Enhancement Strength</span>
        <span className="font-mono text-white tabular-nums">{strength}%</span>
      </div>
      <input type="range" min={10} max={100} value={strength} onChange={(e) => onChangeStrength(Number(e.target.value))} className="w-full accent-indigo-500" />
    </label>

    <div className="space-y-1.5">
      {[
        { label: 'Smooth Jittery Strokes', val: smoothCurves, toggle: onToggleSmooth },
        { label: 'Straighten Tilted Baselines', val: straightenBaseline, toggle: onToggleBaseline },
        { label: 'Balance Word Spacing', val: normalizeSpacing, toggle: onToggleSpacing },
        { label: 'Auto-Enhance New Strokes', val: autoMode, toggle: onToggleAutoMode },
      ].map((opt) => (
        <label key={opt.label} className="flex items-center justify-between p-2 rounded-xl bg-white/[0.04] border border-white/10 cursor-pointer">
          <span className="font-semibold text-slate-200">{opt.label}</span>
          <input type="checkbox" checked={opt.val} onChange={opt.toggle} className="w-4 h-4 accent-indigo-500" />
        </label>
      ))}
    </div>

    {hasPreview ? (
      <div className="space-y-2 p-2.5 rounded-xl bg-emerald-500/12 border border-emerald-400/35">
        <p className="text-[11px] font-semibold text-emerald-100">Previewing {previewCount} enhanced stroke{previewCount === 1 ? '' : 's'} on the board.</p>
        <div className="grid grid-cols-2 gap-1.5">
          <button type="button" onClick={onCancelPreview} className="h-9 rounded-xl bg-white/10 hover:bg-white/20 font-bold flex items-center justify-center gap-1 cursor-pointer"><X className="w-3.5 h-3.5" /> Cancel</button>
          <button type="button" onClick={onAccept} className="h-9 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center justify-center gap-1 cursor-pointer"><Check className="w-3.5 h-3.5" /> Accept</button>
        </div>
      </div>
    ) : (
      <button
        type="button"
        onClick={onPreview}
        className="w-full h-10 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold flex items-center justify-center gap-1.5 cursor-pointer"
      >
        <Wand2 className="w-4 h-4" /> Preview Enhancement
      </button>
    )}
  </div>
);

/* ─────────────────────────── 5. Board Settings, History, Export & Toolbar Customizer ─────────────────────────── */
export const BOARD_BG_OPTIONS: Array<{ id: WhiteboardBackground; label: string; swatch: string }> = [
  { id: 'blank', label: 'White', swatch: '#ffffff' },
  { id: 'ruled', label: 'Ruled', swatch: '#f8fafc' },
  { id: 'grid', label: 'Square Grid', swatch: '#f1f5f9' },
  { id: 'dotted', label: 'Dot Grid', swatch: '#f8fafc' },
  { id: 'graph', label: 'Graph', swatch: '#ecfdf5' },
  { id: 'coordinate', label: 'Coordinate', swatch: '#eff6ff' },
  { id: 'isometric', label: 'Isometric', swatch: '#f8fafc' },
  { id: 'sepia', label: 'Sepia', swatch: '#f5ecd7' },
  { id: 'greenboard', label: 'Green Board', swatch: '#14532d' },
  { id: 'chalk', label: 'Chalk Dark', swatch: '#1e293b' },
  { id: 'blackboard', label: 'Blackboard', swatch: '#020617' },
];

export interface BoardSnapshot {
  id: string;
  label: string;
  timestamp: number;
  pageCount: number;
}

interface MoreToolsPanelProps {
  background: WhiteboardBackground;
  customBgColor: string;
  onChangeBg: (bg: WhiteboardBackground, customColor?: string) => void;
  snapToGrid: boolean;
  onToggleSnap: () => void;
  mirrorMode: boolean;
  onToggleMirror: () => void;
  splitBoard: boolean;
  onToggleSplit: () => void;
  showSpotlight: boolean;
  onToggleSpotlight: () => void;
  showCurtain: boolean;
  onToggleCurtain: () => void;
  showTimer: boolean;
  onToggleTimer: () => void;
  onExportPng: (transparent: boolean) => void;
  onExportPdf: () => void;
  snapshots: BoardSnapshot[];
  onSaveSnapshot: () => void;
  onRestoreSnapshot: (id: string) => void;
  hiddenToolbarItems: ToolbarCategoryId[];
  onToggleToolbarItem: (id: ToolbarCategoryId) => void;
  onResetToolbar: () => void;
  onOpenShortcuts: () => void;
  onOpenResources?: () => void;
}

export const MoreToolsPanel: React.FC<MoreToolsPanelProps> = ({
  background,
  customBgColor,
  onChangeBg,
  snapToGrid,
  onToggleSnap,
  mirrorMode,
  onToggleMirror,
  splitBoard,
  onToggleSplit,
  showSpotlight,
  onToggleSpotlight,
  showCurtain,
  onToggleCurtain,
  showTimer,
  onToggleTimer,
  onExportPng,
  onExportPdf,
  snapshots,
  onSaveSnapshot,
  onRestoreSnapshot,
  hiddenToolbarItems,
  onToggleToolbarItem,
  onResetToolbar,
  onOpenShortcuts,
  onOpenResources,
}) => {
  const [tab, setTab] = useState<'board' | 'teach' | 'export' | 'toolbar'>('board');

  return (
    <div className="space-y-3 text-xs">
      <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-slate-950 border border-white/10">
        {([
          ['board', 'Board'],
          ['teach', 'Teach'],
          ['export', 'Export'],
          ['toolbar', 'Menu'],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`py-1.5 rounded-lg text-[10px] font-bold cursor-pointer ${
              tab === id ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'board' && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase text-slate-400">Page Background</span>
            <label className="flex items-center gap-1.5 text-[10px] text-slate-300 cursor-pointer">
              <span>Custom</span>
              <input
                type="color"
                value={customBgColor || '#ffffff'}
                onChange={(e) => onChangeBg('custom', e.target.value)}
                className="w-5 h-5 rounded border-0 bg-transparent cursor-pointer"
              />
            </label>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {BOARD_BG_OPTIONS.map((bg) => (
              <button
                key={bg.id}
                type="button"
                onClick={() => onChangeBg(bg.id)}
                className={`p-1.5 rounded-xl border text-[10px] font-bold flex flex-col items-center gap-1 cursor-pointer ${
                  background === bg.id ? 'border-sky-400 bg-blue-600/20 text-white' : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/10'
                }`}
              >
                <span className="w-full h-5 rounded border border-white/20" style={{ backgroundColor: bg.swatch }} />
                <span className="truncate w-full text-center">{bg.label}</span>
              </button>
            ))}
          </div>
          <div className="space-y-1.5 pt-1 border-t border-white/10">
            {[
              { label: 'Snap to Grid', active: snapToGrid, onClick: onToggleSnap },
              { label: 'Symmetry Mirror Draw', active: mirrorMode, onClick: onToggleMirror },
              { label: 'Split Dual Board', active: splitBoard, onClick: onToggleSplit },
            ].map((item) => (
              <label key={item.label} className="flex items-center justify-between p-2 rounded-xl bg-white/[0.04] border border-white/10 cursor-pointer">
                <span className="font-semibold text-slate-200">{item.label}</span>
                <input type="checkbox" checked={item.active} onChange={item.onClick} className="w-4 h-4 accent-blue-500" />
              </label>
            ))}
          </div>
        </div>
      )}

      {tab === 'teach' && (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-1.5">
            <button type="button" onClick={onToggleSpotlight} className={`h-11 rounded-xl border font-bold cursor-pointer ${showSpotlight ? 'bg-amber-500/25 border-amber-400 text-amber-200' : 'bg-white/5 border-white/10 text-slate-200 hover:bg-white/10'}`}>Spotlight</button>
            <button type="button" onClick={onToggleCurtain} className={`h-11 rounded-xl border font-bold cursor-pointer ${showCurtain ? 'bg-purple-500/25 border-purple-400 text-purple-200' : 'bg-white/5 border-white/10 text-slate-200 hover:bg-white/10'}`}>Screen Curtain</button>
            <button type="button" onClick={onToggleTimer} className={`h-11 rounded-xl border font-bold cursor-pointer ${showTimer ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200' : 'bg-white/5 border-white/10 text-slate-200 hover:bg-white/10'}`}>Class Timer</button>
            <button type="button" onClick={onOpenShortcuts} className="h-11 rounded-xl border bg-white/5 border-white/10 text-slate-200 hover:bg-white/10 font-bold cursor-pointer">Shortcuts</button>
          </div>
          {onOpenResources && (
            <button type="button" onClick={onOpenResources} className="w-full h-10 rounded-xl bg-blue-600/25 border border-blue-400/40 text-blue-100 font-bold cursor-pointer">
              Pre-Class Notes &amp; Files
            </button>
          )}
        </div>
      )}

      {tab === 'export' && (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <span className="text-[10px] font-bold uppercase text-slate-400">Export Lesson</span>
            <button type="button" onClick={() => onExportPng(false)} className="w-full h-9 px-3 rounded-xl bg-white/8 hover:bg-white/15 font-bold flex items-center justify-between cursor-pointer">
              <span className="flex items-center gap-2"><Download className="w-3.5 h-3.5 text-sky-300" /> Save Page as PNG</span>
            </button>
            <button type="button" onClick={() => onExportPng(true)} className="w-full h-9 px-3 rounded-xl bg-white/8 hover:bg-white/15 font-bold flex items-center justify-between cursor-pointer">
              <span className="flex items-center gap-2"><Download className="w-3.5 h-3.5 text-emerald-300" /> Transparent PNG</span>
            </button>
            <button type="button" onClick={onExportPdf} className="w-full h-9 px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold flex items-center justify-between cursor-pointer">
              <span className="flex items-center gap-2"><FileText className="w-3.5 h-3.5" /> Export All Pages as PDF</span>
            </button>
          </div>
          <div className="space-y-1.5 pt-2 border-t border-white/10">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1"><History className="w-3 h-3" /> Version Snapshots</span>
              <button type="button" onClick={onSaveSnapshot} className="text-[10px] font-bold text-sky-400 hover:text-sky-300 cursor-pointer">+ Save Now</button>
            </div>
            {snapshots.length === 0 ? (
              <p className="text-[11px] text-slate-400 py-2">No snapshots yet. Save checkpoints to restore anytime.</p>
            ) : (
              snapshots.map((sn) => (
                <div key={sn.id} className="p-2 rounded-xl bg-white/[0.04] border border-white/10 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-slate-100 truncate">{sn.label}</div>
                    <div className="text-[10px] text-slate-400">{new Date(sn.timestamp).toLocaleTimeString()} · {sn.pageCount}p</div>
                  </div>
                  <button type="button" onClick={() => onRestoreSnapshot(sn.id)} className="px-2 py-1 rounded-lg bg-blue-600/30 hover:bg-blue-600 text-[10px] font-bold shrink-0 cursor-pointer">Restore</button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'toolbar' && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase text-slate-400">Customize Toolbar</span>
            <button type="button" onClick={onResetToolbar} className="text-[10px] font-bold text-amber-300 flex items-center gap-1 cursor-pointer">
              <RotateCcw className="w-3 h-3" /> Reset Default
            </button>
          </div>
          <div className="space-y-1">
            {(Object.keys(TOOLBAR_META) as ToolbarCategoryId[]).map((id) => {
              const hidden = hiddenToolbarItems.includes(id);
              const locked = id === 'more' || id === 'viewMode' || id === 'select';
              return (
                <label key={id} className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg border ${locked ? 'opacity-60 border-white/5 bg-white/[0.02]' : 'border-white/10 bg-white/[0.04] cursor-pointer'}`}>
                  <span className="font-semibold text-slate-200">{TOOLBAR_META[id].label}</span>
                  <input
                    type="checkbox"
                    disabled={locked}
                    checked={!hidden}
                    onChange={() => onToggleToolbarItem(id)}
                    className="w-4 h-4 accent-blue-500"
                  />
                </label>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
