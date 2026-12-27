import React, { useEffect, useRef } from 'react';
import { History } from 'lucide-react';
import type { WhiteboardPage } from '../types';
import { drawBackgroundOnContext, drawElement } from './LiveWhiteboard';

export interface HistoricalWhiteboardSnapshot {
  pages: WhiteboardPage[];
  activePageIndex: number;
  zoom?: number;
  pan?: { x: number; y: number };
  ts?: number;
  offsetMs?: number;
}

interface HistoricalWhiteboardOverlayProps {
  snapshot: HistoricalWhiteboardSnapshot;
  label?: string;
}

/**
 * Compact, read-only historical whiteboard renderer for Live DVR rewind.
 * Displays exact page contents from the requested session timestamp so live
 * edits made afterwards never bleed into the rewound timeline.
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
      <div className="absolute top-14 right-3 px-2.5 py-1 rounded-full bg-slate-900/85 border border-amber-400/50 text-amber-300 text-[10.5px] font-bold flex items-center gap-1.5 shadow-lg pointer-events-none">
        <History className="w-3 h-3" />
        <span>
          {label || `Replay Board · Page ${safeIdx + 1}/${Math.max(1, snapshot.pages.length)}`}
        </span>
      </div>
    </div>
  );
};
