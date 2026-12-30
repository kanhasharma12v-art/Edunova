import type { WhiteboardTool } from '../../types';

export type ToolbarCategoryId =
  | 'select'
  | 'drawing'
  | 'eraser'
  | 'undo'
  | 'redo'
  | 'geometry'
  | 'math'
  | 'calculator'
  | 'timer'
  | 'text'
  | 'insert'
  | 'enhancer'
  | 'viewMode'
  | 'pages'
  | 'addPage'
  | 'more';

export interface ToolbarItemConfig {
  id: ToolbarCategoryId;
  label: string;
  shortLabel: string;
  tooltip: string;
  visible: boolean;
}

export interface WhiteboardToolSearchEntry {
  id: string;
  label: string;
  category: 'Drawing' | 'Eraser' | 'Geometry' | 'Instruments' | 'Math' | 'Physics' | 'Chemistry' | 'Biology' | 'Insert' | 'View' | 'Export' | 'Teaching';
  keywords: string;
  actionType: 'tool' | 'panel' | 'command' | 'insertText' | 'toggleInstrument';
  payload: string;
}

export interface BrushPreset {
  id: string;
  name: string;
  tool: WhiteboardTool;
  color: string;
  width: number;
  opacity: number;
  strokeStyle: 'solid' | 'dashed' | 'dotted' | 'spray' | 'rainbow';
}

export const DEFAULT_TOOLBAR_ORDER: ToolbarCategoryId[] = [
  'select',
  'drawing',
  'eraser',
  'undo',
  'redo',
  'geometry',
  'math',
  'calculator',
  'timer',
  'text',
  'insert',
  'pages',
  'addPage',
  'enhancer',
  'viewMode',
  'more',
];

export const TOOLBAR_META: Record<ToolbarCategoryId, { label: string; shortLabel: string; tooltip: string }> = {
  select: { label: 'Select & Move', shortLabel: 'Select', tooltip: 'Select, Lasso, Move, Resize & Edit Objects (V)' },
  drawing: { label: 'Drawing Tools', shortLabel: 'Draw', tooltip: 'Pens, Brushes, Colors, Styles & Presets (P)' },
  eraser: { label: 'Eraser Tools', shortLabel: 'Eraser', tooltip: 'Standard, Stroke, Area Eraser & Clear (E)' },
  undo: { label: 'Undo', shortLabel: 'Undo', tooltip: 'Undo Last Action (Ctrl+Z)' },
  redo: { label: 'Redo', shortLabel: 'Redo', tooltip: 'Redo Last Action (Ctrl+Y)' },
  geometry: { label: 'Geometry & Shapes', shortLabel: 'Shapes', tooltip: 'Shapes, Polygons, 3D & Geometry Instruments' },
  math: { label: 'Mathematics & Science', shortLabel: 'Math', tooltip: 'Equations, Symbols, Formulas & Subject Tools' },
  calculator: { label: 'Calculator', shortLabel: 'Calc', tooltip: 'Open / Close Scientific Calculator' },
  timer: { label: 'Class Timer', shortLabel: 'Timer', tooltip: 'Open / Close Classroom Timer' },
  text: { label: 'Text Tool', shortLabel: 'Text', tooltip: 'Rich Text & Annotations (T)' },
  insert: { label: 'Insert', shortLabel: 'Insert', tooltip: 'Image, PDF, Sticky Note, Table, Chart, QR & Templates' },
  enhancer: { label: 'Handwriting Enhancer', shortLabel: 'Enhance', tooltip: 'Smooth, Straighten & Align Handwriting Strokes' },
  viewMode: { label: 'View Mode', shortLabel: 'View', tooltip: 'Lock Editing for Read-Only Viewing & Zooming' },
  pages: { label: 'Pages', shortLabel: 'Pages', tooltip: 'View, Duplicate, Reorder & Manage Board Pages' },
  addPage: { label: 'Add Page', shortLabel: 'Add Page', tooltip: 'Add a New Whiteboard Page' },
  more: { label: 'More Tools', shortLabel: 'More', tooltip: 'Layers, Teaching Tools, Settings, History & Export' },
};

export const TOOLBAR_PREFS_KEY = 'edunova_wb_toolbar_prefs_v3';
export const PANEL_PREFS_KEY = 'edunova_wb_panel_prefs_v2';
export const FAV_BRUSHES_KEY = 'edunova_wb_fav_brushes_v2';

export interface ToolbarPrefs {
  order: ToolbarCategoryId[];
  hidden: ToolbarCategoryId[];
  favorites: string[];
  recent: string[];
}

export function loadToolbarPrefs(): ToolbarPrefs {
  try {
    const raw = localStorage.getItem(TOOLBAR_PREFS_KEY);
    if (!raw) {
      return { order: [...DEFAULT_TOOLBAR_ORDER], hidden: [], favorites: ['pen', 'highlighter', 'rect', 'circle'], recent: [] };
    }
    const parsed = JSON.parse(raw);
    const validOrder = Array.isArray(parsed.order)
      ? parsed.order.filter((id: string): id is ToolbarCategoryId => DEFAULT_TOOLBAR_ORDER.includes(id as ToolbarCategoryId))
      : [];
    // Ensure any newly introduced items are appended
    for (const id of DEFAULT_TOOLBAR_ORDER) {
      if (!validOrder.includes(id)) validOrder.push(id);
    }
    return {
      order: validOrder,
      hidden: Array.isArray(parsed.hidden)
        ? parsed.hidden.filter((id: string): id is ToolbarCategoryId => DEFAULT_TOOLBAR_ORDER.includes(id as ToolbarCategoryId))
        : [],
      favorites: Array.isArray(parsed.favorites) ? parsed.favorites.slice(0, 10) : [],
      recent: Array.isArray(parsed.recent) ? parsed.recent.slice(0, 8) : [],
    };
  } catch {
    return { order: [...DEFAULT_TOOLBAR_ORDER], hidden: [], favorites: ['pen', 'highlighter', 'rect', 'circle'], recent: [] };
  }
}

export function saveToolbarPrefs(prefs: ToolbarPrefs): void {
  try {
    localStorage.setItem(TOOLBAR_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

export const DEFAULT_BRUSH_PRESETS: BrushPreset[] = [
  { id: 'preset-notes', name: 'Clean Notes Pen', tool: 'pen', color: '#0f172a', width: 3, opacity: 1, strokeStyle: 'solid' },
  { id: 'preset-title', name: 'Bold Marker', tool: 'marker', color: '#2563eb', width: 8, opacity: 0.92, strokeStyle: 'solid' },
  { id: 'preset-highlight', name: 'Yellow Highlighter', tool: 'highlighter', color: '#eab308', width: 16, opacity: 0.38, strokeStyle: 'solid' },
  { id: 'preset-sketch', name: 'Graphite Pencil', tool: 'pencil', color: '#475569', width: 2, opacity: 0.72, strokeStyle: 'solid' },
  { id: 'preset-callig', name: 'Calligraphy Ink', tool: 'calligraphy', color: '#7c3aed', width: 5, opacity: 1, strokeStyle: 'solid' },
  { id: 'preset-dash', name: 'Dashed Guide', tool: 'finePen', color: '#dc2626', width: 2, opacity: 0.9, strokeStyle: 'dashed' },
];
