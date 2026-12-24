import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Pen,
  Pencil,
  Highlighter,
  Eraser,
  Sparkles,
  Minus,
  ArrowUpRight,
  Square,
  Circle,
  Triangle,
  Type,
  Hand,
  Undo2,
  Redo2,
  Trash2,
  Plus,
  ChevronLeft,
  ChevronRight,
  Download,
  ImagePlus,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Loader2,
  X,
  CheckCircle2,
  Pointer,
  MoreHorizontal,
  Send,
  Shapes,
  CloudCheck,
  StickyNote,
  Copy,
} from 'lucide-react';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { humanizeAIText } from '../lib/humanizeText';
import { db } from '../lib/firebase';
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

const COLORS = ['#0f172a', '#ffffff', '#2563eb', '#dc2626', '#059669', '#d97706', '#7c3aed', '#facc15'];
const NOTE_COLORS = ['#fef08a', '#bae6fd', '#bbf7d0', '#fecdd3'];
const EQUATION_SYMBOLS = ['∫', '∑', '√', 'π', 'θ', 'Δ', 'λ', '±', '≤', '≥', '≠', '→', '⇌', '²', '³'];
const BACKGROUNDS: Array<{ id: WhiteboardBackground; label: string }> = [
  { id: 'blank', label: 'Blank' },
  { id: 'grid', label: 'Grid' },
  { id: 'dotted', label: 'Dots' },
  { id: 'graph', label: 'Graph' },
  { id: 'ruled', label: 'Ruled' },
  { id: 'chalk', label: 'Chalk' },
];
const SHAPE_TOOLS: Array<{ id: WhiteboardTool; icon: React.ReactNode; label: string }> = [
  { id: 'line', icon: <Minus className="w-4 h-4" />, label: 'Line' },
  { id: 'arrow', icon: <ArrowUpRight className="w-4 h-4" />, label: 'Arrow' },
  { id: 'rect', icon: <Square className="w-4 h-4" />, label: 'Rectangle' },
  { id: 'circle', icon: <Circle className="w-4 h-4" />, label: 'Circle' },
  { id: 'triangle', icon: <Triangle className="w-4 h-4" />, label: 'Triangle' },
];

function createEmptyPage(index: number): WhiteboardPage {
  return {
    id: `page_${Date.now()}_${index}`,
    title: `Page ${index}`,
    background: 'grid',
    elements: [],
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

function drawElement(ctx: CanvasRenderingContext2D, el: WhiteboardElement) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (el.tool === 'highlighter') {
    ctx.globalAlpha = 0.3;
    ctx.strokeStyle = el.color;
    ctx.lineWidth = Math.max(12, el.width * 3.5);
  } else if (el.tool === 'eraser') {
    ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = 'rgba(0,0,0,1)';
    ctx.lineWidth = Math.max(18, el.width * 4.5);
  } else if (el.tool === 'pencil') {
    ctx.globalAlpha = 0.72;
    ctx.strokeStyle = el.color;
    ctx.lineWidth = Math.max(1.5, el.width * 0.75);
  } else {
    ctx.strokeStyle = el.color;
    ctx.fillStyle = el.color;
    ctx.lineWidth = el.width;
  }

  if (
    (el.tool === 'pen' || el.tool === 'pencil' || el.tool === 'highlighter' || el.tool === 'eraser') &&
    el.points &&
    el.points.length > 0
  ) {
    ctx.beginPath();
    ctx.moveTo(el.points[0].x, el.points[0].y);
    for (let i = 1; i < el.points.length; i++) {
      ctx.lineTo(el.points[i].x, el.points[i].y);
    }
    if (el.points.length === 1) {
      ctx.lineTo(el.points[0].x + 0.5, el.points[0].y + 0.5);
    }
    ctx.stroke();
  } else if (el.tool === 'line' && el.x1 !== undefined && el.y1 !== undefined && el.x2 !== undefined && el.y2 !== undefined) {
    ctx.beginPath();
    ctx.moveTo(el.x1, el.y1);
    ctx.lineTo(el.x2, el.y2);
    ctx.stroke();
  } else if (el.tool === 'arrow' && el.x1 !== undefined && el.y1 !== undefined && el.x2 !== undefined && el.y2 !== undefined) {
    const headLen = Math.max(10, el.width * 3.5);
    const angle = Math.atan2(el.y2 - el.y1, el.x2 - el.x1);
    ctx.beginPath();
    ctx.moveTo(el.x1, el.y1);
    ctx.lineTo(el.x2, el.y2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(el.x2, el.y2);
    ctx.lineTo(el.x2 - headLen * Math.cos(angle - Math.PI / 6), el.y2 - headLen * Math.sin(angle - Math.PI / 6));
    ctx.lineTo(el.x2 - headLen * Math.cos(angle + Math.PI / 6), el.y2 - headLen * Math.sin(angle + Math.PI / 6));
    ctx.closePath();
    ctx.fill();
  } else if (el.tool === 'rect' && el.x1 !== undefined && el.y1 !== undefined && el.x2 !== undefined && el.y2 !== undefined) {
    if (el.filled) {
      ctx.save();
      ctx.globalAlpha = 0.2;
      ctx.fillStyle = el.color;
      ctx.fillRect(el.x1, el.y1, el.x2 - el.x1, el.y2 - el.y1);
      ctx.restore();
    }
    ctx.strokeRect(el.x1, el.y1, el.x2 - el.x1, el.y2 - el.y1);
  } else if (el.tool === 'circle' && el.x1 !== undefined && el.y1 !== undefined && el.x2 !== undefined && el.y2 !== undefined) {
    const cx = (el.x1 + el.x2) / 2;
    const cy = (el.y1 + el.y2) / 2;
    const rx = Math.abs(el.x2 - el.x1) / 2;
    const ry = Math.abs(el.y2 - el.y1) / 2;
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
    if (el.filled) {
      ctx.save();
      ctx.globalAlpha = 0.2;
      ctx.fillStyle = el.color;
      ctx.fill();
      ctx.restore();
    }
    ctx.stroke();
  } else if (el.tool === 'triangle' && el.x1 !== undefined && el.y1 !== undefined && el.x2 !== undefined && el.y2 !== undefined) {
    const midX = (el.x1 + el.x2) / 2;
    ctx.beginPath();
    ctx.moveTo(midX, el.y1);
    ctx.lineTo(el.x2, el.y2);
    ctx.lineTo(el.x1, el.y2);
    ctx.closePath();
    if (el.filled) {
      ctx.save();
      ctx.globalAlpha = 0.2;
      ctx.fillStyle = el.color;
      ctx.fill();
      ctx.restore();
    }
    ctx.stroke();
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

export const LiveWhiteboard: React.FC<LiveWhiteboardProps> = ({
  classId,
  subject,
  isTeacher,
  onShareSmartNote,
  onBoardTextChange,
  onSendBoardNotes,
  onCanvasReady,
}) => {
  const localDraftKey = `edunova_board_${classId}`;

  // Hydrate initial draft from localStorage so written notes never vanish on reload
  const [pages, setPages] = useState<WhiteboardPage[]>(() => {
    try {
      const saved = localStorage.getItem(localDraftKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed?.pages) && parsed.pages.length > 0) {
          return parsed.pages;
        }
      }
    } catch {
      // ignore
    }
    return [createEmptyPage(1)];
  });
  const [activePageIndex, setActivePageIndex] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(localDraftKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        return Math.max(0, Number(parsed?.activePageIndex) || 0);
      }
    } catch {
      // ignore
    }
    return 0;
  });
  const [redoStack, setRedoStack] = useState<Record<string, WhiteboardElement[]>>({});

  // Teacher drawing state
  const [tool, setTool] = useState<WhiteboardTool>('pen');
  const [color, setColor] = useState('#0f172a');
  const [thickness, setThickness] = useState(3);
  const [shapeFilled, setShapeFilled] = useState(false);
  const [noteColor, setNoteColor] = useState(NOTE_COLORS[0]);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [draftElement, setDraftElement] = useState<WhiteboardElement | null>(null);
  const [laserPos, setLaserPos] = useState<WhiteboardPoint | null>(null);
  const [laserTrail, setLaserTrail] = useState<WhiteboardPoint[]>([]);
  const [isDragOver, setIsDragOver] = useState(false);

  // Organized popover menus (keeps canvas 94%+ clear!)
  const [openMenu, setOpenMenu] = useState<'shapes' | 'style' | 'more' | null>(null);

  // Text / Sticky Note input overlay
  const [textModal, setTextModal] = useState<{ x: number; y: number; value: string; isNote?: boolean } | null>(null);

  // Clear confirmation dialog
  const [confirmClear, setConfirmClear] = useState(false);

  // Sync & Send Notes status
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'error'>('saved');
  const [sendingNotes, setSendingNotes] = useState(false);
  const [sentBadge, setSentBadge] = useState(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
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

  const activePage = pages[activePageIndex] || pages[0];
  const isShapeActive = SHAPE_TOOLS.some((s) => s.id === tool);

  // Report live canvas ref to parent for full-class video recording compositor
  useEffect(() => {
    onCanvasReady?.(canvasRef.current, activePage?.background || 'grid');
    return () => onCanvasReady?.(null, 'grid');
  }, [onCanvasReady, activePage?.background]);

  // Subscribe to Firestore real-time whiteboard state (students receive live updates)
  useEffect(() => {
    const boardRef = doc(db, 'liveClasses', classId, 'whiteboard', 'state');
    const unsub = onSnapshot(
      boardRef,
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as {
          pages?: WhiteboardPage[];
          activePageIndex?: number;
        };
        if (Array.isArray(data.pages) && data.pages.length > 0) {
          setPages(data.pages);
          const idx = Math.min(
            data.pages.length - 1,
            Math.max(0, Number(data.activePageIndex) || 0)
          );
          setActivePageIndex(idx);
          try {
            localStorage.setItem(
              localDraftKey,
              JSON.stringify({ pages: data.pages, activePageIndex: idx, updatedAt: Date.now() })
            );
          } catch {
            // ignore quota
          }
        }
      },
      (err) => console.warn('Whiteboard sync notice:', err)
    );
    return () => unsub();
  }, [classId, localDraftKey]);

  // Report extracted whiteboard text to parent for automatic AI lecture notes
  const buildTextSummary = useCallback((pageList: WhiteboardPage[]) => {
    const textLines: string[] = [];
    pageList.forEach((p, idx) => {
      const texts = p.elements
        .filter((el) => el.tool === 'text' && el.text)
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

  // Dual Auto-Save: immediate localStorage backup + debounced Firestore sync (teacher only)
  const persistBoard = useCallback(
    (nextPages: WhiteboardPage[], nextIdx: number) => {
      if (!isTeacher) return;
      const trimmedPages = nextPages.slice(0, 12).map((p) => ({
        id: p.id,
        title: p.title,
        background: p.background,
        elements: p.elements.slice(-260),
      }));

      // Immediate local auto-save
      try {
        localStorage.setItem(
          localDraftKey,
          JSON.stringify({ pages: trimmedPages, activePageIndex: nextIdx, updatedAt: Date.now() })
        );
      } catch {
        // ignore storage quota errors
      }

      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      setSaveState('saving');
      saveTimerRef.current = setTimeout(async () => {
        try {
          await setDoc(
            doc(db, 'liveClasses', classId, 'whiteboard', 'state'),
            {
              pages: trimmedPages,
              activePageIndex: nextIdx,
              updatedAt: new Date().toISOString(),
            },
            { merge: true }
          );
          setSaveState('saved');
        } catch (err) {
          console.warn('Whiteboard auto-save notice:', err);
          setSaveState('error');
        }
      }, 240);
    },
    [classId, isTeacher, localDraftKey]
  );

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, []);

  // Re-render canvas whenever active page, draft, zoom, or pan changes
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
      ro = new ResizeObserver(() => {
        requestAnimationFrame(renderCanvas);
      });
      ro.observe(el);
    }
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
      ro?.disconnect();
    };
  }, [renderCanvas]);

  const toWorldPoint = (e: React.PointerEvent<HTMLCanvasElement>): WhiteboardPoint => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.round(((e.clientX - rect.left - pan.x) / zoom) * 10) / 10,
      y: Math.round(((e.clientY - rect.top - pan.y) / zoom) * 10) / 10,
    };
  };

  const commitElement = (el: WhiteboardElement) => {
    const nextPages = pages.map((p, idx) =>
      idx === activePageIndex ? { ...p, elements: [...p.elements, el] } : p
    );
    setPages(nextPages);
    setRedoStack((prev) => ({ ...prev, [activePage.id]: [] }));
    persistBoard(nextPages, activePageIndex);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isTeacher) return;
    if (openMenu) setOpenMenu(null);
    if (tool === 'pan') {
      lastPanPointerRef.current = { x: e.clientX, y: e.clientY };
      return;
    }
    const pt = toWorldPoint(e);
    if (tool === 'laser') {
      setLaserPos(pt);
      setLaserTrail((prev) => [...prev.slice(-12), pt]);
      return;
    }
    if (tool === 'text' || tool === 'note') {
      setTextModal({ x: pt.x, y: pt.y, value: '', isNote: tool === 'note' });
      return;
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    isDrawingRef.current = true;
    const isStroke = tool === 'pen' || tool === 'pencil' || tool === 'highlighter' || tool === 'eraser';
    setDraftElement({
      id: `el_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      tool,
      color,
      width: thickness,
      filled: shapeFilled,
      ...(isStroke ? { points: [pt] } : { x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y }),
      createdAt: Date.now(),
    });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isTeacher) return;
    if (tool === 'pan' && lastPanPointerRef.current) {
      const dx = e.clientX - lastPanPointerRef.current.x;
      const dy = e.clientY - lastPanPointerRef.current.y;
      lastPanPointerRef.current = { x: e.clientX, y: e.clientY };
      setPan((prev) => ({ x: prev.x + dx, y: prev.y + dy }));
      return;
    }
    if (tool === 'laser') {
      const pt = toWorldPoint(e);
      setLaserPos(pt);
      setLaserTrail((prev) => [...prev.slice(-12), pt]);
      return;
    }
    if (!isDrawingRef.current || !draftElement) return;
    const pt = toWorldPoint(e);
    const isStroke =
      draftElement.tool === 'pen' ||
      draftElement.tool === 'pencil' ||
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
    if (tool === 'laser') {
      setLaserPos(null);
      setLaserTrail([]);
      return;
    }
    if (!isDrawingRef.current || !draftElement) return;
    isDrawingRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    commitElement(draftElement);
    setDraftElement(null);
  };

  const handlePlaceText = () => {
    if (!textModal || !textModal.value.trim()) {
      setTextModal(null);
      return;
    }
    commitElement({
      id: `${textModal.isNote ? 'note' : 'txt'}_${Date.now()}`,
      tool: textModal.isNote ? 'note' : 'text',
      color,
      noteColor: textModal.isNote ? noteColor : undefined,
      width: thickness,
      x1: textModal.x,
      y1: textModal.y,
      text: textModal.value.trim(),
      fontSize: textModal.isNote ? 16 : Math.max(16, thickness * 5 + 10),
      createdAt: Date.now(),
    });
    setTextModal(null);
  };

  const handleUndo = () => {
    if (!isTeacher || activePage.elements.length === 0) return;
    const last = activePage.elements[activePage.elements.length - 1];
    const nextPages = pages.map((p, idx) =>
      idx === activePageIndex ? { ...p, elements: p.elements.slice(0, -1) } : p
    );
    setPages(nextPages);
    setRedoStack((prev) => ({
      ...prev,
      [activePage.id]: [...(prev[activePage.id] || []), last],
    }));
    persistBoard(nextPages, activePageIndex);
  };

  const handleRedo = () => {
    if (!isTeacher) return;
    const stack = redoStack[activePage.id] || [];
    if (stack.length === 0) return;
    const restored = stack[stack.length - 1];
    const nextPages = pages.map((p, idx) =>
      idx === activePageIndex ? { ...p, elements: [...p.elements, restored] } : p
    );
    setPages(nextPages);
    setRedoStack((prev) => ({
      ...prev,
      [activePage.id]: stack.slice(0, -1),
    }));
    persistBoard(nextPages, activePageIndex);
  };

  const handleClearConfirmed = () => {
    if (!isTeacher) return;
    const clearedBackup = [...activePage.elements];
    const nextPages = pages.map((p, idx) =>
      idx === activePageIndex ? { ...p, elements: [] } : p
    );
    setPages(nextPages);
    setRedoStack((prev) => ({
      ...prev,
      [activePage.id]: [...(prev[activePage.id] || []), ...clearedBackup.reverse()],
    }));
    setConfirmClear(false);
    setOpenMenu(null);
    persistBoard(nextPages, activePageIndex);
  };

  const handleAddPage = () => {
    if (!isTeacher) return;
    const next = [...pages, createEmptyPage(pages.length + 1)];
    const nextIdx = next.length - 1;
    setPages(next);
    setActivePageIndex(nextIdx);
    persistBoard(next, nextIdx);
  };

  const handleDuplicatePage = () => {
    if (!isTeacher) return;
    const copy: WhiteboardPage = {
      id: `page_${Date.now()}_dup`,
      title: `Page ${pages.length + 1}`,
      background: activePage.background,
      elements: activePage.elements.map((el) => ({ ...el, id: `${el.id}_d${Date.now()}` })),
    };
    const next = [
      ...pages.slice(0, activePageIndex + 1),
      copy,
      ...pages.slice(activePageIndex + 1),
    ];
    const nextIdx = activePageIndex + 1;
    setPages(next);
    setActivePageIndex(nextIdx);
    setOpenMenu(null);
    persistBoard(next, nextIdx);
  };

  const handleDeletePage = () => {
    if (!isTeacher || pages.length <= 1) return;
    const next = pages.filter((_, idx) => idx !== activePageIndex);
    const nextIdx = Math.max(0, activePageIndex - 1);
    setPages(next);
    setActivePageIndex(nextIdx);
    setOpenMenu(null);
    persistBoard(next, nextIdx);
  };

  const handleChangeBackground = (bg: WhiteboardBackground) => {
    if (!isTeacher) return;
    const next = pages.map((p, idx) => (idx === activePageIndex ? { ...p, background: bg } : p));
    setPages(next);
    if (bg === 'chalk' && color === '#0f172a') {
      setColor('#ffffff');
    } else if (bg !== 'chalk' && color === '#ffffff') {
      setColor('#0f172a');
    }
    persistBoard(next, activePageIndex);
  };

  const handleSwitchPage = (nextIdx: number) => {
    if (nextIdx < 0 || nextIdx >= pages.length) return;
    setActivePageIndex(nextIdx);
    if (isTeacher) persistBoard(pages, nextIdx);
  };

  // Embed background + imported images + vector drawings into PNG export/share
  const renderFlatSnapshotDataUrl = async (): Promise<string | null> => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const tmp = document.createElement('canvas');
    tmp.width = canvas.width;
    tmp.height = canvas.height;
    const tctx = tmp.getContext('2d');
    if (!tctx) return null;
    drawBackgroundOnContext(tctx, tmp.width, tmp.height, activePage?.background || 'grid');

    const dpr = window.devicePixelRatio || 1;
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
        tctx.drawImage(loaded, x, y, w, h);
      } catch {
        // skip unloaded external image cleanly
      }
    }

    tctx.drawImage(canvas, 0, 0);
    return tmp.toDataURL('image/png');
  };

  const handleExportPng = async () => {
    const url = await renderFlatSnapshotDataUrl();
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = `edunova-${classId}-${activePage.title.toLowerCase().replace(/\s+/g, '-')}.png`;
    a.click();
    setOpenMenu(null);
  };

  // Teacher: upload written board snapshot & send directly to students as official class notes!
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
          fileName: `board-${classId}-${activePageIndex + 1}.png`,
          mimeType: 'image/png',
          folder: 'materials',
        }),
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson?.error || 'Upload failed');
      }
      const data = await res.json();
      if (!data?.url) throw new Error('No snapshot URL returned');
      await onSendBoardNotes({
        imageUrl: data.url,
        pageTitle: activePage.title,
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

  // Shared helper to upload an image File onto the board (picker, drag-drop, or paste)
  const uploadBoardImageFile = async (file: File) => {
    if (!isTeacher) return;
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) {
      setSmartError('Only PNG, JPEG, WebP, or GIF images can be imported.');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setSmartError('Image must be smaller than 8 MB.');
      return;
    }
    setSmartError(null);
    try {
      const reader = new FileReader();
      reader.onerror = () => setSmartError('Could not read the selected image file.');
      reader.onload = async () => {
        try {
          const res = await fetch('/api/upload/media', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              fileBase64: reader.result,
              fileName: file.name || 'diagram.png',
              mimeType: file.type || 'image/png',
              folder: 'whiteboard_images',
            }),
          });
          if (!res.ok) {
            const errJson = await res.json().catch(() => ({}));
            throw new Error(errJson?.error || 'Image upload failed');
          }
          const data = await res.json();
          if (data?.url) {
            commitElement({
              id: `img_${Date.now()}`,
              tool: 'image',
              color: '#000',
              width: 1,
              imageUrl: data.url,
              x1: 60,
              y1: 60,
              x2: 460,
              y2: 340,
              createdAt: Date.now(),
            });
          }
        } catch (err: any) {
          setSmartError(err?.message || 'Failed to upload image onto the whiteboard.');
        }
      };
      reader.readAsDataURL(file);
    } catch {
      setSmartError('Failed to upload image onto the whiteboard.');
    }
  };

  // Validate and import image onto current board page
  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    setOpenMenu(null);
    if (!file) return;
    await uploadBoardImageFile(file);
  };
  // (uploadBoardImageFile handles image uploads, drag-drop, and clipboard paste)

  // AI Smart Board request (real backend Gemini API, teacher-approved publishing)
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
          pageTitle: activePage.title,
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
      : activePage?.background === 'chalk'
      ? {
          backgroundColor: '#14241e',
          backgroundImage: 'linear-gradient(to bottom, rgba(255,255,255,0.05) 1px, transparent 1px)',
          backgroundSize: '100% 38px',
        }
      : { backgroundColor: '#ffffff' };

  const boardImages = (activePage?.elements || []).filter((el) => el.tool === 'image' && el.imageUrl);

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
        const file = e.dataTransfer?.files?.[0];
        if (file && file.type.startsWith('image/')) {
          void uploadBoardImageFile(file);
        }
      }}
      onPaste={(e) => {
        if (!isTeacher) return;
        const item = Array.from(e.clipboardData?.items || []).find((i) => i.type.startsWith('image/'));
        const file = item?.getAsFile();
        if (file) {
          void uploadBoardImageFile(file);
        }
      }}
    >
      {isDragOver && (
        <div className="pointer-events-none absolute inset-3 z-40 rounded-3xl border-2 border-dashed border-blue-500 bg-blue-500/15 backdrop-blur-[2px] flex items-center justify-center">
          <span className="px-4 py-2 rounded-full bg-blue-600 text-white text-sm font-bold shadow-xl">
            Drop image onto board
          </span>
        </div>
      )}

      {/* Hidden image uploader */}
      {isTeacher ? (
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          className="hidden"
          onChange={handleImageUpload}
        />
      ) : null}

      {/* Imported images layer */}
      {boardImages.map((img) => (
        <img
          key={img.id}
          src={img.imageUrl}
          alt="Board diagram"
          className="pointer-events-none absolute object-contain rounded-lg shadow-sm"
          style={{
            left: pan.x + (img.x1 || 40) * zoom,
            top: pan.y + (img.y1 || 40) * zoom,
            width: Math.max(80, ((img.x2 || 440) - (img.x1 || 40)) * zoom),
            height: Math.max(80, ((img.y2 || 340) - (img.y1 || 40)) * zoom),
          }}
        />
      ))}

      {/* Full-Screen Interactive Drawing Surface */}
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={() => {
          setLaserPos(null);
          setLaserTrail([]);
        }}
        style={{ touchAction: 'none' }}
        className={`absolute inset-0 w-full h-full ${
          !isTeacher
            ? 'cursor-default'
            : tool === 'pan'
            ? 'cursor-grab active:cursor-grabbing'
            : tool === 'text' || tool === 'note'
            ? 'cursor-text'
            : 'cursor-crosshair'
        }`}
      />

      {/* Laser Pointer fading trail */}
      {laserTrail.map((pt, idx) => {
        const ratio = (idx + 1) / laserTrail.length;
        return (
          <div
            key={`${idx}-${pt.x}-${pt.y}`}
            className="pointer-events-none absolute rounded-full bg-rose-500"
            style={{
              left: pan.x + pt.x * zoom - (ratio * 10) / 2,
              top: pan.y + pt.y * zoom - (ratio * 10) / 2,
              width: Math.max(3, ratio * 10),
              height: Math.max(3, ratio * 10),
              opacity: ratio * 0.55,
            }}
          />
        );
      })}
      {laserPos ? (
        <div
          className="pointer-events-none absolute w-4 h-4 -ml-2 -mt-2 rounded-full bg-rose-500 shadow-[0_0_18px_7px_rgba(244,63,94,0.8)]"
          style={{
            left: pan.x + laserPos.x * zoom,
            top: pan.y + laserPos.y * zoom,
          }}
        />
      ) : null}

      {/* FLOATING TOP-LEFT: Page Switcher + Auto-Save Status */}
      <div className="absolute top-2.5 left-2.5 z-20 flex items-center gap-1.5">
        <div className="flex items-center gap-0.5 h-8 px-1 rounded-full bg-slate-900/88 backdrop-blur-md text-white shadow-lg border border-white/10">
          <button
            type="button"
            onClick={() => handleSwitchPage(activePageIndex - 1)}
            disabled={activePageIndex === 0}
            className="w-6 h-6 rounded-full flex items-center justify-center hover:bg-white/15 disabled:opacity-30"
            aria-label="Previous page"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <span className="text-[11px] font-bold tabular-nums px-1.5">
            {activePageIndex + 1}/{pages.length}
          </span>
          <button
            type="button"
            onClick={() => handleSwitchPage(activePageIndex + 1)}
            disabled={activePageIndex >= pages.length - 1}
            className="w-6 h-6 rounded-full flex items-center justify-center hover:bg-white/15 disabled:opacity-30"
            aria-label="Next page"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
          {isTeacher ? (
            <button
              type="button"
              onClick={handleAddPage}
              className="ml-0.5 w-6 h-6 rounded-full bg-blue-600 hover:bg-blue-500 flex items-center justify-center"
              title="Add page"
              aria-label="Add board page"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          ) : null}
        </div>

        {/* Auto-save indicator (Teacher) / Live View badge (Student) */}
        <div className="hidden sm:flex items-center gap-1 h-8 px-2.5 rounded-full bg-slate-900/80 backdrop-blur-md text-white text-[10px] font-semibold border border-white/10 shadow-md">
          {isTeacher ? (
            saveState === 'saving' ? (
              <>
                <Loader2 className="w-3 h-3 animate-spin text-blue-300" />
                <span>Saving...</span>
              </>
            ) : (
              <>
                <CloudCheck className="w-3.5 h-3.5 text-emerald-400" />
                <span>{saveState === 'error' ? 'Saved locally' : 'Auto-saved'}</span>
              </>
            )
          ) : (
            <span>Live Board • View Only</span>
          )}
        </div>
      </div>

      {/* FLOATING TOP-RIGHT: Send Notes (Teacher) + Clean Overflow Menu */}
      <div className="absolute top-2.5 right-2.5 z-20 flex items-center gap-1.5">
        {isTeacher && onSendBoardNotes ? (
          <button
            type="button"
            onClick={handleSendWrittenNotes}
            disabled={sendingNotes}
            className={`h-8 px-3 rounded-full text-[11px] font-bold flex items-center gap-1.5 shadow-lg border transition-colors ${
              sentBadge
                ? 'bg-emerald-600 border-emerald-400 text-white'
                : 'bg-blue-600 hover:bg-blue-500 border-blue-400/50 text-white'
            }`}
            title="Send this written board page to students"
          >
            {sendingNotes ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : sentBadge ? (
              <CheckCircle2 className="w-3.5 h-3.5" />
            ) : (
              <Send className="w-3 h-3" />
            )}
            <span>{sentBadge ? 'Sent' : 'Send Notes'}</span>
          </button>
        ) : null}

        <div className="relative">
          <button
            type="button"
            onClick={() => setOpenMenu((m) => (m === 'more' ? null : 'more'))}
            aria-label="More board options"
            className="h-8 w-8 rounded-full bg-slate-900/88 hover:bg-slate-800 backdrop-blur-md text-white flex items-center justify-center shadow-lg border border-white/10"
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>

          {openMenu === 'more' ? (
            <div className="absolute right-0 top-10 w-56 rounded-2xl bg-slate-900/96 backdrop-blur-xl text-white border border-white/15 shadow-2xl p-2 space-y-1.5 z-30">
              {isTeacher ? (
                <>
                  <div className="px-2 pt-1 pb-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Page Style
                  </div>
                  <div className="grid grid-cols-3 gap-1 px-1">
                    {BACKGROUNDS.map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => handleChangeBackground(b.id)}
                        className={`py-1.5 rounded-lg text-[10px] font-semibold ${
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
                </>
              ) : null}

              <div className="flex items-center justify-between px-2 py-1">
                <span className="text-[11px] text-slate-300 font-medium">Zoom</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(0.6, Math.round((z - 0.15) * 100) / 100))}
                    className="w-6 h-6 rounded bg-white/10 hover:bg-white/20 flex items-center justify-center"
                  >
                    <ZoomOut className="w-3 h-3" />
                  </button>
                  <span className="text-[11px] tabular-nums w-9 text-center">{Math.round(zoom * 100)}%</span>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(2.5, Math.round((z + 0.15) * 100) / 100))}
                    className="w-6 h-6 rounded bg-white/10 hover:bg-white/20 flex items-center justify-center"
                  >
                    <ZoomIn className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setZoom(1);
                      setPan({ x: 0, y: 0 });
                    }}
                    className="w-6 h-6 rounded bg-white/10 hover:bg-white/20 flex items-center justify-center"
                    title="Reset view"
                  >
                    <RotateCcw className="w-3 h-3" />
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={handleExportPng}
                className="w-full h-8 px-2.5 rounded-xl hover:bg-white/10 text-xs font-medium flex items-center gap-2"
              >
                <Download className="w-3.5 h-3.5 text-slate-300" /> Save Page as PNG
              </button>

              {isTeacher ? (
                <>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full h-8 px-2.5 rounded-xl hover:bg-white/10 text-xs font-medium flex items-center gap-2"
                  >
                    <ImagePlus className="w-3.5 h-3.5 text-slate-300" /> Import Diagram / Photo
                  </button>
                  <button
                    type="button"
                    onClick={handleRunSmartBoard}
                    className="w-full h-8 px-2.5 rounded-xl bg-indigo-600/30 hover:bg-indigo-600/50 text-indigo-100 text-xs font-semibold flex items-center gap-2"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-indigo-300" /> AI Smart Board Notes
                  </button>
                  <div className="h-px bg-white/10 my-1" />
                  <button
                    type="button"
                    onClick={handleDuplicatePage}
                    className="w-full h-8 px-2.5 rounded-xl hover:bg-white/10 text-xs font-medium flex items-center gap-2"
                  >
                    <Copy className="w-3.5 h-3.5 text-slate-300" /> Duplicate This Page
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      setConfirmClear(true);
                    }}
                    className="w-full h-8 px-2.5 rounded-xl hover:bg-rose-500/25 text-rose-300 text-xs font-medium flex items-center gap-2"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Clear Current Page
                  </button>
                  {pages.length > 1 ? (
                    <button
                      type="button"
                      onClick={handleDeletePage}
                      className="w-full h-8 px-2.5 rounded-xl hover:bg-rose-500/25 text-rose-300 text-xs font-medium flex items-center gap-2"
                    >
                      <X className="w-3.5 h-3.5" /> Delete This Page
                    </button>
                  ) : null}
                </>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {/* CLEAN ORGANIZED FLOATING BOTTOM PALETTE (Teacher ONLY — never shown to students!) */}
      {isTeacher ? (
        <div className="absolute bottom-2.5 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-2 max-w-[96%]">
          {/* Shapes Popover */}
          {openMenu === 'shapes' ? (
            <div className="flex items-center gap-1 p-1.5 rounded-2xl bg-slate-900/95 backdrop-blur-xl text-white border border-white/15 shadow-2xl">
              {SHAPE_TOOLS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setTool(s.id);
                    setOpenMenu(null);
                  }}
                  title={s.label}
                  className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                    tool === s.id ? 'bg-blue-600 text-white' : 'hover:bg-white/15 text-slate-200'
                  }`}
                >
                  {s.icon}
                </button>
              ))}
              <div className="w-px h-5 bg-white/15 mx-0.5" />
              <button
                type="button"
                onClick={() => setShapeFilled((v) => !v)}
                className={`h-9 px-2.5 rounded-xl text-[11px] font-bold transition-colors ${
                  shapeFilled ? 'bg-blue-600 text-white' : 'bg-white/10 text-slate-200 hover:bg-white/20'
                }`}
                title="Toggle soft shape fill"
              >
                {shapeFilled ? 'Filled' : 'Outline'}
              </button>
            </div>
          ) : null}

          {/* Color & Brush Size Popover */}
          {openMenu === 'style' ? (
            <div className="flex flex-col gap-2.5 p-3 rounded-2xl bg-slate-900/95 backdrop-blur-xl text-white border border-white/15 shadow-2xl">
              <div className="flex items-center gap-2">
                {COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    className={`w-6 h-6 rounded-full border-2 transition-transform ${
                      color === c ? 'border-blue-400 scale-115' : 'border-white/30'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTool('pencil')}
                  className={`px-2 py-1 rounded-lg text-[10px] font-semibold flex items-center gap-1 ${
                    tool === 'pencil' ? 'bg-blue-600 text-white' : 'bg-white/10 text-slate-300'
                  }`}
                >
                  <Pencil className="w-3 h-3" /> Fine
                </button>
                <button
                  type="button"
                  onClick={() => setTool('pen')}
                  className={`px-2 py-1 rounded-lg text-[10px] font-semibold flex items-center gap-1 ${
                    tool === 'pen' ? 'bg-blue-600 text-white' : 'bg-white/10 text-slate-300'
                  }`}
                >
                  <Pen className="w-3 h-3" /> Marker
                </button>
                <input
                  type="range"
                  min={2}
                  max={12}
                  value={thickness}
                  onChange={(e) => setThickness(Number(e.target.value))}
                  aria-label="Pen thickness"
                  className="w-24 accent-blue-500"
                />
              </div>
            </div>
          ) : null}

          {/* Main Compact Single-Row Floating Tool Dock */}
          <div className="flex items-center gap-1 px-2 py-1.5 rounded-full bg-slate-900/92 backdrop-blur-xl text-white border border-white/15 shadow-2xl overflow-x-auto scrollbar-none">
            <button
              type="button"
              onClick={() => {
                setTool('pen');
                setOpenMenu(null);
              }}
              title="Pen"
              className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                tool === 'pen' || tool === 'pencil'
                  ? 'bg-blue-600 text-white'
                  : 'hover:bg-white/15 text-slate-200'
              }`}
            >
              <Pen className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                setTool('highlighter');
                setOpenMenu(null);
              }}
              title="Highlighter"
              className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                tool === 'highlighter' ? 'bg-amber-500 text-slate-950' : 'hover:bg-white/15 text-slate-200'
              }`}
            >
              <Highlighter className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                setTool('eraser');
                setOpenMenu(null);
              }}
              title="Eraser"
              className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                tool === 'eraser' ? 'bg-blue-600 text-white' : 'hover:bg-white/15 text-slate-200'
              }`}
            >
              <Eraser className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === 'shapes' ? null : 'shapes'))}
              title="Shapes"
              className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                isShapeActive || openMenu === 'shapes'
                  ? 'bg-blue-600 text-white'
                  : 'hover:bg-white/15 text-slate-200'
              }`}
            >
              <Shapes className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                setTool('text');
                setOpenMenu(null);
              }}
              title="Text / Equation"
              className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                tool === 'text' ? 'bg-blue-600 text-white' : 'hover:bg-white/15 text-slate-200'
              }`}
            >
              <Type className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                setTool('note');
                setOpenMenu(null);
              }}
              title="Sticky Note Card"
              className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                tool === 'note' ? 'bg-amber-400 text-slate-950' : 'hover:bg-white/15 text-slate-200'
              }`}
            >
              <StickyNote className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                setOpenMenu(null);
                fileInputRef.current?.click();
              }}
              title="Insert Image / Diagram"
              className="w-9 h-9 rounded-full hover:bg-white/15 text-slate-200 flex items-center justify-center shrink-0 transition-colors"
            >
              <ImagePlus className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                setTool(tool === 'laser' ? 'pan' : 'laser');
                setOpenMenu(null);
              }}
              title={tool === 'laser' ? 'Switch to Pan' : 'Laser Pointer'}
              className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                tool === 'laser'
                  ? 'bg-rose-600 text-white'
                  : tool === 'pan'
                  ? 'bg-blue-600 text-white'
                  : 'hover:bg-white/15 text-slate-200'
              }`}
            >
              {tool === 'pan' ? <Hand className="w-4 h-4" /> : <Pointer className="w-4 h-4" />}
            </button>

            <div className="h-5 w-px bg-white/20 mx-0.5 shrink-0" />

            {/* Single compact Color + Size button */}
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === 'style' ? null : 'style'))}
              title="Color & pen size"
              className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                openMenu === 'style' ? 'bg-white/20' : 'hover:bg-white/15'
              }`}
            >
              <span
                className="w-5 h-5 rounded-full border-2 border-white shadow-inner"
                style={{ backgroundColor: color }}
              />
            </button>

            <button
              type="button"
              onClick={handleUndo}
              disabled={activePage.elements.length === 0}
              className="w-9 h-9 rounded-full hover:bg-white/15 disabled:opacity-30 flex items-center justify-center shrink-0"
              aria-label="Undo"
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={(redoStack[activePage.id] || []).length === 0}
              className="w-9 h-9 rounded-full hover:bg-white/15 disabled:opacity-30 flex items-center justify-center shrink-0"
              aria-label="Redo"
            >
              <Redo2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      ) : null}

      {/* Text / Equation / Sticky Note Input Popover */}
      {textModal ? (
        <div className="absolute inset-x-4 top-12 max-w-md mx-auto bg-white text-slate-900 rounded-2xl border border-slate-300 shadow-2xl p-3 space-y-2 z-30">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold">
              {textModal.isNote ? 'Add Sticky Note' : 'Add Text / Equation'}
            </span>
            <button type="button" onClick={() => setTextModal(null)} className="text-slate-400 hover:text-slate-700">
              <X className="w-4 h-4" />
            </button>
          </div>
          {textModal.isNote ? (
            <div className="flex items-center gap-2">
              {NOTE_COLORS.map((nc) => (
                <button
                  key={nc}
                  type="button"
                  onClick={() => setNoteColor(nc)}
                  className={`w-6 h-6 rounded-full border-2 ${
                    noteColor === nc ? 'border-slate-900 scale-110' : 'border-slate-300'
                  }`}
                  style={{ backgroundColor: nc }}
                />
              ))}
            </div>
          ) : null}
          <textarea
            autoFocus
            rows={2}
            value={textModal.value}
            onChange={(e) => setTextModal({ ...textModal, value: e.target.value })}
            placeholder={
              textModal.isNote
                ? 'Write key formula, trick, or reminder...'
                : 'Type text or equation (e.g., F = ma, E = mc²)'
            }
            className="w-full p-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <div className="flex flex-wrap gap-1">
            {EQUATION_SYMBOLS.map((sym) => (
              <button
                key={sym}
                type="button"
                onClick={() => setTextModal({ ...textModal, value: textModal.value + sym })}
                className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-blue-100 text-xs font-bold text-slate-800"
              >
                {sym}
              </button>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setTextModal(null)}
              className="px-3 py-1.5 rounded-xl bg-slate-100 text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handlePlaceText}
              className="px-3.5 py-1.5 rounded-xl bg-blue-600 text-white text-xs font-semibold"
            >
              Place
            </button>
          </div>
        </div>
      ) : null}

      {/* Clear confirmation modal */}
      {confirmClear ? (
        <div className="absolute inset-0 bg-black/45 flex items-center justify-center p-4 z-40">
          <div className="w-full max-w-xs bg-white text-slate-900 rounded-2xl p-5 text-center shadow-2xl space-y-3">
            <p className="text-sm font-bold">Clear this board page?</p>
            <p className="text-xs text-slate-500">All drawings on {activePage.title} will be cleared for everyone.</p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="flex-1 h-9 rounded-xl bg-slate-100 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleClearConfirmed}
                className="flex-1 h-9 rounded-xl bg-rose-600 text-white text-xs font-semibold"
              >
                Clear Page
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Inline error toast */}
      {smartError && !isSmartOpen ? (
        <div className="absolute top-12 right-2.5 z-30 max-w-xs px-3 py-2 rounded-xl bg-rose-900/95 text-rose-100 text-xs font-medium shadow-xl flex items-center gap-2">
          <span className="flex-1">{smartError}</span>
          <button type="button" onClick={() => setSmartError(null)}>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : null}

      {/* AI Smart Board Side Pop-up Drawer (Teacher only) */}
      {isSmartOpen && isTeacher ? (
        <div className="absolute top-12 right-2.5 bottom-16 w-[300px] max-w-[88%] bg-slate-900/96 backdrop-blur-xl text-white rounded-2xl border border-white/15 shadow-2xl flex flex-col z-30">
          <div className="px-3.5 py-2.5 border-b border-white/10 flex items-center justify-between">
            <span className="text-xs font-bold flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-indigo-300" /> AI Smart Board Notes
            </span>
            <button type="button" onClick={() => setIsSmartOpen(false)} className="text-slate-400 hover:text-white">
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
          {smartOutput && onShareSmartNote ? (
            <div className="p-3 border-t border-white/10">
              <button
                type="button"
                onClick={() => {
                  onShareSmartNote(`AI Board Notes (${activePage.title}):\n${smartOutput}`);
                  setSmartShared(true);
                }}
                disabled={smartShared}
                className="w-full h-9 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-70 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {smartShared ? 'Shared to Students' : 'Send to Students'}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};
