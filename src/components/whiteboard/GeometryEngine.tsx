import React, { useMemo, useState } from 'react';
import {
  Ruler,
  Compass,
  Triangle,
  Box,
  Search,
  Hexagon,
  Waypoints,
  Star,
} from 'lucide-react';
import type { WhiteboardElement, WhiteboardTool } from '../../types';

export type GeometryCategory = 'basic' | 'polygons' | 'instruments' | 'advanced' | '3d';

export interface GeometryToolDef {
  id: WhiteboardTool;
  label: string;
  category: Exclude<GeometryCategory, 'instruments'>;
  glyph: string;
  formulaHint?: string;
}

export const GEOMETRY_TOOLS: GeometryToolDef[] = [
  // Basic Shapes (18)
  { id: 'point', label: 'Point', category: 'basic', glyph: '•' },
  { id: 'line', label: 'Line', category: 'basic', glyph: '—' },
  { id: 'lineSegment', label: 'Line Segment', category: 'basic', glyph: '•—•' },
  { id: 'ray', label: 'Ray', category: 'basic', glyph: '•→' },
  { id: 'dashedLine', label: 'Dashed Line', category: 'basic', glyph: '---' },
  { id: 'arrow', label: 'Arrow', category: 'basic', glyph: '→' },
  { id: 'doubleArrow', label: 'Double Arrow', category: 'basic', glyph: '↔' },
  { id: 'circle', label: 'Circle', category: 'basic', glyph: '○', formulaHint: 'A=πr²' },
  { id: 'semicircle', label: 'Semicircle', category: 'basic', glyph: '◠', formulaHint: 'A=½πr²' },
  { id: 'quarterCircle', label: 'Quarter Circle', category: 'basic', glyph: '◔', formulaHint: 'A=¼πr²' },
  { id: 'ellipse', label: 'Ellipse', category: 'basic', glyph: '⬭', formulaHint: 'A=πab' },
  { id: 'square', label: 'Square', category: 'basic', glyph: '□', formulaHint: 'A=s²' },
  { id: 'rect', label: 'Rectangle', category: 'basic', glyph: '▭', formulaHint: 'A=l×w' },
  { id: 'roundedRect', label: 'Rounded Rect', category: 'basic', glyph: '▢' },
  { id: 'triangle', label: 'Triangle', category: 'basic', glyph: '△', formulaHint: 'A=½bh' },
  { id: 'rightTriangle', label: 'Right Triangle', category: 'basic', glyph: '⊿', formulaHint: 'c²=a²+b²' },
  { id: 'equilateralTriangle', label: 'Equilateral △', category: 'basic', glyph: '▲', formulaHint: '60°-60°-60°' },
  { id: 'isoscelesTriangle', label: 'Isosceles △', category: 'basic', glyph: '△', formulaHint: '2 equal sides' },
  { id: 'scaleneTriangle', label: 'Scalene △', category: 'basic', glyph: '◿', formulaHint: '3 diff sides' },

  // Polygons (13)
  { id: 'pentagon', label: 'Pentagon', category: 'polygons', glyph: '⬠', formulaHint: '5 sides · 540°' },
  { id: 'hexagon', label: 'Hexagon', category: 'polygons', glyph: '⬡', formulaHint: '6 sides · 720°' },
  { id: 'heptagon', label: 'Heptagon', category: 'polygons', glyph: '7', formulaHint: '7 sides · 900°' },
  { id: 'octagon', label: 'Octagon', category: 'polygons', glyph: '⯄', formulaHint: '8 sides · 1080°' },
  { id: 'nonagon', label: 'Nonagon', category: 'polygons', glyph: '9', formulaHint: '9 sides · 1260°' },
  { id: 'decagon', label: 'Decagon', category: 'polygons', glyph: '10', formulaHint: '10 sides · 1440°' },
  { id: 'irregularPolygon', label: 'Irregular Poly', category: 'polygons', glyph: '⎔' },
  { id: 'diamond', label: 'Rhombus', category: 'polygons', glyph: '◇', formulaHint: 'A=½d₁d₂' },
  { id: 'parallelogram', label: 'Parallelogram', category: 'polygons', glyph: '▱', formulaHint: 'A=b×h' },
  { id: 'trapezium', label: 'Trapezium', category: 'polygons', glyph: '⏢', formulaHint: 'A=½(a+b)h' },
  { id: 'kite', label: 'Kite', category: 'polygons', glyph: '◊', formulaHint: 'A=½d₁d₂' },
  { id: 'star', label: 'Star', category: 'polygons', glyph: '★' },
  { id: 'freeformShape', label: 'Custom Shape', category: 'polygons', glyph: '⟐' },

  // Advanced Geometry (16)
  { id: 'arc', label: 'Arc', category: 'advanced', glyph: '⌒' },
  { id: 'chord', label: 'Chord', category: 'advanced', glyph: '⊘' },
  { id: 'sector', label: 'Sector', category: 'advanced', glyph: '◔' },
  { id: 'circularSegment', label: 'Circ. Segment', category: 'advanced', glyph: '◓' },
  { id: 'tangent', label: 'Tangent', category: 'advanced', glyph: '⟍○' },
  { id: 'secant', label: 'Secant', category: 'advanced', glyph: '⟋○' },
  { id: 'parallelLines', label: 'Parallel Lines', category: 'advanced', glyph: '∥' },
  { id: 'perpendicularLines', label: 'Perpendicular', category: 'advanced', glyph: '⊥' },
  { id: 'angleBisector', label: 'Angle Bisector', category: 'advanced', glyph: '∠' },
  { id: 'perpendicularBisector', label: 'Perp. Bisector', category: 'advanced', glyph: '┼' },
  { id: 'midpoint', label: 'Midpoint', category: 'advanced', glyph: '•|•' },
  { id: 'axes', label: 'XY Axes', category: 'advanced', glyph: '┼' },
  { id: 'coordinatePlane', label: 'Cartesian Grid', category: 'advanced', glyph: '▦' },
  { id: 'numberLine', label: 'Number Line', category: 'advanced', glyph: '↔' },
  { id: 'vennDiagram', label: 'Venn Diagram', category: 'advanced', glyph: '⧇' },
  { id: 'parabola', label: 'Parabola', category: 'advanced', glyph: '∪' },
  { id: 'sineWave', label: 'Sine Wave', category: 'advanced', glyph: '∿' },

  // 3D Geometry (9)
  { id: 'cube', label: 'Cube', category: '3d', glyph: '⬡', formulaHint: 'V=a³' },
  { id: 'cuboid', label: 'Cuboid', category: '3d', glyph: '▭', formulaHint: 'V=lbh' },
  { id: 'sphere', label: 'Sphere', category: '3d', glyph: '◉', formulaHint: 'V=⁴⁄₃πr³' },
  { id: 'cylinder', label: 'Cylinder', category: '3d', glyph: '⌸', formulaHint: 'V=πr²h' },
  { id: 'cone', label: 'Cone', category: '3d', glyph: '△', formulaHint: 'V=⅓πr²h' },
  { id: 'pyramid', label: 'Pyramid', category: '3d', glyph: '▲', formulaHint: 'V=⅓Bh' },
  { id: 'prism', label: 'Prism', category: '3d', glyph: '⬟', formulaHint: 'V=Bh' },
  { id: 'hemisphere', label: 'Hemisphere', category: '3d', glyph: '◓', formulaHint: 'V=⅔πr³' },
  { id: 'tetrahedron', label: 'Tetrahedron', category: '3d', glyph: '◭', formulaHint: '4 faces' },
];

export const EXTENDED_GEOMETRY_SET = new Set<string>(GEOMETRY_TOOLS.map((g) => g.id));

function drawRegularPolygon(ctx: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number, sides: number, rotOffset = -Math.PI / 2) {
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    const a = rotOffset + (i * Math.PI * 2) / sides;
    const px = cx + Math.cos(a) * rx;
    const py = cy + Math.sin(a) * ry;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawArrowHead(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, size: number) {
  const ang = Math.atan2(y2 - y1, x2 - x1);
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - size * Math.cos(ang - 0.45), y2 - size * Math.sin(ang - 0.45));
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - size * Math.cos(ang + 0.45), y2 - size * Math.sin(ang + 0.45));
  ctx.stroke();
}

function applyFill(ctx: CanvasRenderingContext2D, el: WhiteboardElement) {
  const fillMode = el.fillStyle || (el.filled ? 'tint' : 'none');
  if (fillMode === 'none') return;
  ctx.save();
  ctx.fillStyle = el.fillColor || el.color;
  ctx.globalAlpha = (el.opacity ?? 1) * (fillMode === 'solid' ? 0.85 : 0.16);
  ctx.fill();
  ctx.restore();
}

/**
 * Draw any of the 55+ extended geometry shapes on a Canvas2D context.
 * Returns `true` if handled, `false` if the caller should use its legacy renderer.
 */
export function drawExtendedGeometry(
  ctx: CanvasRenderingContext2D,
  el: WhiteboardElement,
  scaleLabel = true
): boolean {
  const x1 = el.x1 ?? 0;
  const y1 = el.y1 ?? 0;
  const x2 = el.x2 ?? x1;
  const y2 = el.y2 ?? y1;
  const minX = Math.min(x1, x2);
  const minY = Math.min(y1, y2);
  const w = Math.abs(x2 - x1);
  const h = Math.abs(y2 - y1);
  const cx = (x1 + x2) / 2;
  const cy = (y1 + y2) / 2;
  const r = Math.min(w, h) / 2;
  const lw = Math.max(1.5, el.width || 2.5);

  const finishStroke = (closeFill = true) => {
    if (closeFill) applyFill(ctx, el);
    ctx.stroke();
  };

  let handled = true;
  switch (el.tool) {
    case 'point': {
      ctx.beginPath();
      ctx.arc(x1, y1, Math.max(4, lw * 1.4), 0, Math.PI * 2);
      ctx.fillStyle = el.color;
      ctx.fill();
      ctx.font = 'bold 12px Inter, system-ui, sans-serif';
      ctx.fillText(el.text || 'P', x1 + 9, y1 - 6);
      break;
    }
    case 'lineSegment': {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.fillStyle = el.color;
      ctx.beginPath(); ctx.arc(x1, y1, Math.max(3.5, lw * 1.1), 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(x2, y2, Math.max(3.5, lw * 1.1), 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'ray': {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.fillStyle = el.color;
      ctx.beginPath(); ctx.arc(x1, y1, Math.max(3.5, lw * 1.1), 0, Math.PI * 2); ctx.fill();
      drawArrowHead(ctx, x1, y1, x2, y2, Math.max(10, lw * 3.5));
      break;
    }
    case 'square': {
      const s = Math.max(w, h);
      const sx = x2 >= x1 ? x1 : x1 - s;
      const sy = y2 >= y1 ? y1 : y1 - s;
      ctx.beginPath();
      ctx.rect(sx, sy, s, s);
      finishStroke();
      break;
    }
    case 'roundedRect': {
      const rad = Math.min(20, w * 0.2, h * 0.2);
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(minX, minY, w, h, rad);
      } else {
        ctx.rect(minX, minY, w, h);
      }
      finishStroke();
      break;
    }
    case 'semicircle': {
      const sr = Math.max(8, w / 2);
      ctx.beginPath();
      ctx.arc(cx, minY + h * 0.72, sr, Math.PI, 0, false);
      ctx.closePath();
      finishStroke();
      break;
    }
    case 'quarterCircle': {
      const qr = Math.max(10, Math.max(w, h));
      ctx.beginPath();
      ctx.moveTo(minX, minY + qr);
      ctx.arc(minX, minY + qr, qr, -Math.PI / 2, 0, false);
      ctx.closePath();
      finishStroke();
      break;
    }
    case 'ellipse': {
      ctx.beginPath();
      ctx.ellipse(cx, cy, Math.max(2, w / 2), Math.max(2, h / 2), 0, 0, Math.PI * 2);
      finishStroke();
      break;
    }
    case 'equilateralTriangle': {
      const side = Math.max(w, h);
      const th = (side * Math.sqrt(3)) / 2;
      ctx.beginPath();
      ctx.moveTo(cx, minY);
      ctx.lineTo(cx + side / 2, minY + th);
      ctx.lineTo(cx - side / 2, minY + th);
      ctx.closePath();
      finishStroke();
      break;
    }
    case 'isoscelesTriangle': {
      ctx.beginPath();
      ctx.moveTo(cx, minY);
      ctx.lineTo(minX + w, minY + h);
      ctx.lineTo(minX, minY + h);
      ctx.closePath();
      finishStroke();
      break;
    }
    case 'scaleneTriangle': {
      ctx.beginPath();
      ctx.moveTo(minX + w * 0.25, minY);
      ctx.lineTo(minX + w, minY + h);
      ctx.lineTo(minX, minY + h * 0.85);
      ctx.closePath();
      finishStroke();
      break;
    }
    case 'heptagon': drawRegularPolygon(ctx, cx, cy, Math.max(4, w / 2), Math.max(4, h / 2), 7); finishStroke(); break;
    case 'octagon': drawRegularPolygon(ctx, cx, cy, Math.max(4, w / 2), Math.max(4, h / 2), 8, Math.PI / 8); finishStroke(); break;
    case 'nonagon': drawRegularPolygon(ctx, cx, cy, Math.max(4, w / 2), Math.max(4, h / 2), 9); finishStroke(); break;
    case 'decagon': drawRegularPolygon(ctx, cx, cy, Math.max(4, w / 2), Math.max(4, h / 2), 10); finishStroke(); break;
    case 'irregularPolygon': {
      ctx.beginPath();
      ctx.moveTo(minX + w * 0.18, minY);
      ctx.lineTo(minX + w * 0.82, minY + h * 0.14);
      ctx.lineTo(minX + w, minY + h * 0.62);
      ctx.lineTo(minX + w * 0.65, minY + h);
      ctx.lineTo(minX + w * 0.15, minY + h * 0.82);
      ctx.lineTo(minX, minY + h * 0.35);
      ctx.closePath();
      finishStroke();
      break;
    }
    case 'parallelogram': {
      const sk = w * 0.22;
      ctx.beginPath();
      ctx.moveTo(minX + sk, minY);
      ctx.lineTo(minX + w, minY);
      ctx.lineTo(minX + w - sk, minY + h);
      ctx.lineTo(minX, minY + h);
      ctx.closePath();
      finishStroke();
      break;
    }
    case 'trapezium': {
      const inset = w * 0.2;
      ctx.beginPath();
      ctx.moveTo(minX + inset, minY);
      ctx.lineTo(minX + w - inset, minY);
      ctx.lineTo(minX + w, minY + h);
      ctx.lineTo(minX, minY + h);
      ctx.closePath();
      finishStroke();
      break;
    }
    case 'kite': {
      ctx.beginPath();
      ctx.moveTo(cx, minY);
      ctx.lineTo(minX + w, minY + h * 0.36);
      ctx.lineTo(cx, minY + h);
      ctx.lineTo(minX, minY + h * 0.36);
      ctx.closePath();
      finishStroke();
      break;
    }
    case 'freeformShape': {
      ctx.beginPath();
      ctx.moveTo(minX + w * 0.5, minY);
      ctx.bezierCurveTo(minX + w, minY, minX + w, minY + h * 0.6, minX + w * 0.65, minY + h);
      ctx.bezierCurveTo(minX + w * 0.2, minY + h, minX, minY + h * 0.65, minX + w * 0.15, minY + h * 0.2);
      ctx.closePath();
      finishStroke();
      break;
    }
    case 'arc': {
      ctx.beginPath();
      ctx.arc(cx, cy + h * 0.2, Math.max(8, Math.hypot(w, h) * 0.45), Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
      break;
    }
    case 'chord': {
      const cr = Math.max(8, r);
      ctx.beginPath(); ctx.arc(cx, cy, cr, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - cr * 0.78, cy - cr * 0.55);
      ctx.lineTo(cx + cr * 0.78, cy - cr * 0.55);
      ctx.stroke();
      break;
    }
    case 'sector': {
      const sr = Math.max(8, r);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, sr, -Math.PI * 0.75, -Math.PI * 0.1);
      ctx.closePath();
      finishStroke();
      break;
    }
    case 'circularSegment': {
      const sr = Math.max(8, r);
      ctx.save(); ctx.globalAlpha = (el.opacity ?? 1) * 0.4;
      ctx.beginPath(); ctx.arc(cx, cy, sr, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
      ctx.beginPath();
      ctx.arc(cx, cy, sr, -Math.PI * 0.8, -Math.PI * 0.2);
      ctx.closePath();
      finishStroke();
      break;
    }
    case 'tangent': {
      const cr = Math.max(8, r * 0.75);
      ctx.beginPath(); ctx.arc(cx, cy, cr, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - cr * 1.4, cy - cr);
      ctx.lineTo(cx + cr * 1.4, cy - cr);
      ctx.stroke();
      ctx.fillStyle = el.color;
      ctx.beginPath(); ctx.arc(cx, cy - cr, 4, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'secant': {
      const cr = Math.max(8, r * 0.72);
      ctx.beginPath(); ctx.arc(cx, cy, cr, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(minX, cy + h * 0.28);
      ctx.lineTo(minX + w, cy - h * 0.34);
      ctx.stroke();
      break;
    }
    case 'perpendicularLines': {
      ctx.beginPath();
      ctx.moveTo(minX, minY + h * 0.75); ctx.lineTo(minX + w, minY + h * 0.75);
      ctx.moveTo(cx, minY); ctx.lineTo(cx, minY + h);
      ctx.stroke();
      const sq = Math.min(14, Math.min(w, h) * 0.2);
      ctx.beginPath();
      ctx.moveTo(cx, minY + h * 0.75 - sq);
      ctx.lineTo(cx + sq, minY + h * 0.75 - sq);
      ctx.lineTo(cx + sq, minY + h * 0.75);
      ctx.stroke();
      break;
    }
    case 'angleBisector': {
      const vx = minX + 8;
      const vy = minY + h * 0.75;
      ctx.beginPath();
      ctx.moveTo(vx, vy); ctx.lineTo(minX + w, vy);
      ctx.moveTo(vx, vy); ctx.lineTo(minX + w * 0.85, minY);
      ctx.stroke();
      ctx.save(); ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(vx, vy); ctx.lineTo(minX + w * 0.95, minY + h * 0.34);
      ctx.stroke();
      ctx.restore();
      ctx.beginPath(); ctx.arc(vx, vy, Math.min(34, w * 0.25), -0.92, 0); ctx.stroke();
      break;
    }
    case 'perpendicularBisector': {
      ctx.beginPath(); ctx.moveTo(minX, cy); ctx.lineTo(minX + w, cy); ctx.stroke();
      ctx.save(); ctx.setLineDash([6, 4]);
      ctx.beginPath(); ctx.moveTo(cx, minY); ctx.lineTo(cx, minY + h); ctx.stroke();
      ctx.restore();
      ctx.fillStyle = el.color;
      ctx.beginPath(); ctx.arc(cx, cy, 4, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'midpoint': {
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      ctx.fillStyle = el.color;
      for (const [px, py] of [[x1, y1], [cx, cy], [x2, y2]]) {
        ctx.beginPath(); ctx.arc(px, py, 4.2, 0, Math.PI * 2); ctx.fill();
      }
      ctx.font = 'bold 11px Inter, system-ui, sans-serif';
      ctx.fillText('M', cx + 6, cy - 8);
      break;
    }
    case 'coordinatePlane': {
      const steps = 6;
      ctx.save(); ctx.globalAlpha = (el.opacity ?? 1) * 0.25; ctx.lineWidth = 1;
      for (let i = 0; i <= steps; i++) {
        const gx = minX + (w * i) / steps;
        const gy = minY + (h * i) / steps;
        ctx.beginPath(); ctx.moveTo(gx, minY); ctx.lineTo(gx, minY + h); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(minX, gy); ctx.lineTo(minX + w, gy); ctx.stroke();
      }
      ctx.restore();
      ctx.beginPath();
      ctx.moveTo(minX, cy); ctx.lineTo(minX + w, cy);
      ctx.moveTo(cx, minY); ctx.lineTo(cx, minY + h);
      ctx.stroke();
      drawArrowHead(ctx, minX, cy, minX + w, cy, 9);
      drawArrowHead(ctx, cx, minY + h, cx, minY, 9);
      ctx.font = 'bold 11px Inter, system-ui, sans-serif';
      ctx.fillStyle = el.color;
      ctx.fillText('X', minX + w - 12, cy - 6);
      ctx.fillText('Y', cx + 6, minY + 12);
      ctx.fillText('O', cx - 12, cy + 13);
      break;
    }
    case 'numberLine': {
      ctx.beginPath(); ctx.moveTo(minX, cy); ctx.lineTo(minX + w, cy); ctx.stroke();
      drawArrowHead(ctx, minX + w, cy, minX, cy, 8);
      drawArrowHead(ctx, minX, cy, minX + w, cy, 8);
      ctx.font = 'bold 10px Inter, system-ui, sans-serif';
      ctx.fillStyle = el.color;
      ctx.textAlign = 'center';
      for (let i = -3; i <= 3; i++) {
        const tx = cx + (i / 3.8) * (w / 2);
        ctx.beginPath(); ctx.moveTo(tx, cy - 6); ctx.lineTo(tx, cy + 6); ctx.stroke();
        ctx.fillText(String(i), tx, cy + 18);
      }
      ctx.textAlign = 'left';
      break;
    }
    case 'vennDiagram': {
      const vr = Math.max(14, Math.min(w * 0.34, h * 0.45));
      ctx.beginPath(); ctx.arc(cx - vr * 0.55, cy, vr, 0, Math.PI * 2); finishStroke();
      ctx.beginPath(); ctx.arc(cx + vr * 0.55, cy, vr, 0, Math.PI * 2); finishStroke();
      ctx.font = 'bold 12px Inter, system-ui, sans-serif';
      ctx.fillStyle = el.color;
      ctx.fillText('A', cx - vr * 0.95, cy - vr * 0.65);
      ctx.fillText('B', cx + vr * 0.85, cy - vr * 0.65);
      break;
    }
    case 'cuboid': {
      const dx = w * 0.24;
      const dy = h * 0.24;
      const fw = w - dx;
      const fh = h - dy;
      ctx.beginPath();
      ctx.rect(minX, minY + dy, fw, fh);
      finishStroke();
      ctx.save(); ctx.setLineDash([5, 4]); ctx.globalAlpha = (el.opacity ?? 1) * 0.65;
      ctx.beginPath();
      ctx.moveTo(minX, minY + dy + fh); ctx.lineTo(minX + dx, minY + fh);
      ctx.lineTo(minX + w, minY + fh);
      ctx.moveTo(minX + dx, minY); ctx.lineTo(minX + dx, minY + fh);
      ctx.stroke(); ctx.restore();
      ctx.beginPath();
      ctx.moveTo(minX, minY + dy); ctx.lineTo(minX + dx, minY);
      ctx.lineTo(minX + w, minY); ctx.lineTo(minX + w, minY + fh);
      ctx.lineTo(minX + fw, minY + dy + fh);
      ctx.moveTo(minX + fw, minY + dy); ctx.lineTo(minX + w, minY);
      ctx.stroke();
      break;
    }
    case 'sphere': {
      const sr = Math.max(8, r);
      ctx.beginPath(); ctx.arc(cx, cy, sr, 0, Math.PI * 2); finishStroke();
      ctx.beginPath(); ctx.ellipse(cx, cy, sr, sr * 0.3, 0, 0, Math.PI); ctx.stroke();
      ctx.save(); ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.ellipse(cx, cy, sr, sr * 0.3, 0, Math.PI, Math.PI * 2); ctx.stroke();
      ctx.restore();
      break;
    }
    case 'cone': {
      const rx = Math.max(8, w / 2);
      const ry = Math.max(4, h * 0.14);
      const baseY = minY + h - ry;
      ctx.beginPath();
      ctx.moveTo(cx, minY);
      ctx.lineTo(cx - rx, baseY);
      ctx.ellipse(cx, baseY, rx, ry, 0, Math.PI, 0, true);
      ctx.closePath();
      finishStroke();
      ctx.save(); ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.ellipse(cx, baseY, rx, ry, 0, Math.PI, Math.PI * 2); ctx.stroke();
      ctx.restore();
      break;
    }
    case 'pyramid': {
      const baseY = minY + h * 0.85;
      ctx.beginPath();
      ctx.moveTo(cx, minY); ctx.lineTo(minX, baseY); ctx.lineTo(minX + w * 0.58, minY + h); ctx.lineTo(minX + w, baseY - h * 0.1);
      ctx.closePath();
      finishStroke();
      ctx.beginPath(); ctx.moveTo(cx, minY); ctx.lineTo(minX + w * 0.58, minY + h); ctx.stroke();
      ctx.save(); ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.moveTo(cx, minY); ctx.lineTo(minX + w * 0.42, baseY - h * 0.18);
      ctx.moveTo(minX, baseY); ctx.lineTo(minX + w * 0.42, baseY - h * 0.18);
      ctx.lineTo(minX + w, baseY - h * 0.1);
      ctx.stroke(); ctx.restore();
      break;
    }
    case 'prism': {
      const ox = w * 0.22;
      const oy = h * 0.2;
      ctx.beginPath();
      ctx.moveTo(minX + (w - ox) / 2, minY + oy);
      ctx.lineTo(minX, minY + h);
      ctx.lineTo(minX + w - ox, minY + h);
      ctx.closePath();
      finishStroke();
      ctx.beginPath();
      ctx.moveTo(minX + (w - ox) / 2, minY + oy); ctx.lineTo(minX + (w + ox) / 2, minY);
      ctx.lineTo(minX + w, minY + h - oy); ctx.lineTo(minX + w - ox, minY + h);
      ctx.stroke();
      ctx.save(); ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.moveTo(minX, minY + h); ctx.lineTo(minX + ox, minY + h - oy);
      ctx.lineTo(minX + w, minY + h - oy);
      ctx.moveTo(minX + ox, minY + h - oy); ctx.lineTo(minX + (w + ox) / 2, minY);
      ctx.stroke(); ctx.restore();
      break;
    }
    case 'hemisphere': {
      const hr = Math.max(8, w / 2);
      const baseY = minY + h * 0.65;
      ctx.beginPath();
      ctx.arc(cx, baseY, hr, Math.PI, 0, false);
      ctx.ellipse(cx, baseY, hr, hr * 0.26, 0, 0, Math.PI);
      finishStroke();
      ctx.save(); ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.ellipse(cx, baseY, hr, hr * 0.26, 0, Math.PI, Math.PI * 2); ctx.stroke();
      ctx.restore();
      break;
    }
    case 'tetrahedron': {
      const top = { x: cx, y: minY };
      const bl = { x: minX, y: minY + h * 0.78 };
      const br = { x: minX + w, y: minY + h * 0.78 };
      const bm = { x: cx, y: minY + h };
      ctx.beginPath();
      ctx.moveTo(top.x, top.y); ctx.lineTo(bl.x, bl.y); ctx.lineTo(bm.x, bm.y); ctx.lineTo(br.x, br.y);
      ctx.closePath();
      finishStroke();
      ctx.beginPath(); ctx.moveTo(top.x, top.y); ctx.lineTo(bm.x, bm.y); ctx.stroke();
      ctx.save(); ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.moveTo(bl.x, bl.y); ctx.lineTo(br.x, br.y); ctx.stroke();
      ctx.restore();
      break;
    }
    default:
      handled = false;
  }

  // Optional live measurement label (Area / Length / Radius / Angle)
  if (handled && scaleLabel && el.showMeasurements && w > 24) {
    const label = getElementMeasurementLabel(el);
    if (label) {
      ctx.save();
      ctx.font = 'bold 11px ui-monospace, SFMono-Regular, monospace';
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
      ctx.fillRect(cx - tw / 2 - 5, minY - 22, tw + 10, 18);
      ctx.fillStyle = '#38bdf8';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, cx, minY - 13);
      ctx.restore();
    }
  }

  return handled;
}

/** Return formatted pixel/unit measurement label for any geometry shape */
export function getElementMeasurementLabel(el: WhiteboardElement): string {
  const x1 = el.x1 ?? 0;
  const y1 = el.y1 ?? 0;
  const x2 = el.x2 ?? x1;
  const y2 = el.y2 ?? y1;
  const w = Math.abs(x2 - x1);
  const h = Math.abs(y2 - y1);
  const len = Math.hypot(x2 - x1, y2 - y1);
  const deg = Math.round(((Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI + 360) % 360);
  const scale = 20; // 20px = 1 unit

  if (['line', 'lineSegment', 'ray', 'arrow', 'doubleArrow', 'midpoint'].includes(el.tool)) {
    return `L=${(len / scale).toFixed(1)}u · ${deg}°`;
  }
  if (['circle', 'sphere', 'semicircle', 'quarterCircle', 'sector', 'chord'].includes(el.tool)) {
    const r = Math.min(w, h) / (2 * scale);
    const area = Math.PI * r * r;
    const circ = 2 * Math.PI * r;
    return `r=${r.toFixed(1)} · C=${circ.toFixed(1)} · A=${area.toFixed(1)}`;
  }
  if (['rect', 'square', 'roundedRect', 'parallelogram'].includes(el.tool)) {
    const uw = w / scale;
    const uh = h / scale;
    return `${uw.toFixed(1)}×${uh.toFixed(1)} · P=${(2 * (uw + uh)).toFixed(1)} · A=${(uw * uh).toFixed(1)}`;
  }
  if (el.tool.toLowerCase().includes('triangle')) {
    const uw = w / scale;
    const uh = h / scale;
    return `b=${uw.toFixed(1)} h=${uh.toFixed(1)} · A=${(0.5 * uw * uh).toFixed(1)}`;
  }
  return `${(w / scale).toFixed(1)}×${(h / scale).toFixed(1)}u`;
}

interface GeometryPanelProps {
  activeTool: WhiteboardTool;
  onSelectTool: (tool: WhiteboardTool) => void;
  showRuler: boolean;
  onToggleRuler: () => void;
  showProtractor: boolean;
  onToggleProtractor: () => void;
  showSetSquare: boolean;
  onToggleSetSquare: () => void;
  showMeasurementsDefault: boolean;
  onToggleMeasurementsDefault: () => void;
  fillStyle: 'none' | 'tint' | 'solid';
  onChangeFillStyle: (style: 'none' | 'tint' | 'solid') => void;
}

export const GeometryPanel: React.FC<GeometryPanelProps> = ({
  activeTool,
  onSelectTool,
  showRuler,
  onToggleRuler,
  showProtractor,
  onToggleProtractor,
  showSetSquare,
  onToggleSetSquare,
  showMeasurementsDefault,
  onToggleMeasurementsDefault,
  fillStyle,
  onChangeFillStyle,
}) => {
  const [cat, setCat] = useState<GeometryCategory>('basic');
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q) {
      return GEOMETRY_TOOLS.filter((g) => g.label.toLowerCase().includes(q) || g.category.includes(q));
    }
    return GEOMETRY_TOOLS.filter((g) => g.category === cat);
  }, [cat, query]);

  const tabs: Array<{ id: GeometryCategory; label: string; icon: React.ReactNode }> = [
    { id: 'basic', label: 'Basic', icon: <Triangle className="w-3 h-3" /> },
    { id: 'polygons', label: 'Poly', icon: <Hexagon className="w-3 h-3" /> },
    { id: 'instruments', label: 'Tools', icon: <Ruler className="w-3 h-3" /> },
    { id: 'advanced', label: 'Adv', icon: <Waypoints className="w-3 h-3" /> },
    { id: '3d', label: '3D', icon: <Box className="w-3 h-3" /> },
  ];

  return (
    <div className="space-y-3 text-xs">
      {/* Search */}
      <div className="relative">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search 55+ shapes & 3D solids..."
          className="w-full h-8 pl-8 pr-2.5 rounded-xl bg-slate-950 border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
        />
      </div>

      {/* Category tabs */}
      {!query.trim() && (
        <div className="grid grid-cols-5 gap-1 p-1 rounded-xl bg-slate-950 border border-white/10">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setCat(t.id)}
              className={`py-1.5 rounded-lg text-[10px] font-bold flex flex-col items-center gap-0.5 cursor-pointer transition ${
                cat === t.id ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white hover:bg-white/5'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </div>
      )}

      {/* Instruments Tab */}
      {!query.trim() && cat === 'instruments' ? (
        <div className="space-y-2">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Live Measuring Instruments</p>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={onToggleRuler}
              className={`h-11 px-2.5 rounded-xl border text-xs font-bold flex items-center gap-2 cursor-pointer transition ${
                showRuler ? 'bg-blue-600 border-blue-400 text-white' : 'bg-white/5 border-white/10 hover:bg-white/10 text-slate-200'
              }`}
            >
              <Ruler className="w-4 h-4 shrink-0" /> Ruler / Scale
            </button>
            <button
              type="button"
              onClick={() => onSelectTool('compass')}
              className={`h-11 px-2.5 rounded-xl border text-xs font-bold flex items-center gap-2 cursor-pointer transition ${
                activeTool === 'compass' ? 'bg-blue-600 border-blue-400 text-white' : 'bg-white/5 border-white/10 hover:bg-white/10 text-slate-200'
              }`}
            >
              <Compass className="w-4 h-4 shrink-0" /> Compass
            </button>
            <button
              type="button"
              onClick={onToggleProtractor}
              className={`h-11 px-2.5 rounded-xl border text-xs font-bold flex items-center gap-2 cursor-pointer transition ${
                showProtractor ? 'bg-blue-600 border-blue-400 text-white' : 'bg-white/5 border-white/10 hover:bg-white/10 text-slate-200'
              }`}
            >
              <span className="text-base leading-none">⌓</span> Protractor
            </button>
            <button
              type="button"
              onClick={onToggleSetSquare}
              className={`h-11 px-2.5 rounded-xl border text-xs font-bold flex items-center gap-2 cursor-pointer transition ${
                showSetSquare ? 'bg-blue-600 border-blue-400 text-white' : 'bg-white/5 border-white/10 hover:bg-white/10 text-slate-200'
              }`}
            >
              <Triangle className="w-4 h-4 shrink-0" /> Set Square
            </button>
          </div>
          <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-white/5 border border-white/10 cursor-pointer">
            <div>
              <p className="font-bold text-slate-100">Show Live Measurements</p>
              <p className="text-[10px] text-slate-400">Length, angle, radius, area &amp; perimeter labels</p>
            </div>
            <input
              type="checkbox"
              checked={showMeasurementsDefault}
              onChange={onToggleMeasurementsDefault}
              className="w-4 h-4 accent-blue-500"
            />
          </label>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-1.5">
            {filtered.map((item) => {
              const active = activeTool === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={item.formulaHint ? `${item.label} (${item.formulaHint})` : item.label}
                  onClick={() => onSelectTool(item.id)}
                  className={`p-2 rounded-xl border flex flex-col items-center justify-center gap-1 min-h-[58px] text-center cursor-pointer transition ${
                    active
                      ? 'bg-blue-600 border-blue-400 text-white shadow-sm'
                      : 'bg-white/[0.04] border-white/10 hover:bg-white/10 text-slate-200'
                  }`}
                >
                  <span className="text-lg leading-none font-bold">{item.glyph}</span>
                  <span className="text-[10px] font-semibold leading-tight line-clamp-1">{item.label}</span>
                </button>
              );
            })}
          </div>
          {filtered.length === 0 && (
            <p className="text-center py-6 text-slate-400">No shape matched &ldquo;{query}&rdquo;</p>
          )}
        </>
      )}

      {/* Fill Style + Measurement quick controls */}
      <div className="pt-2 border-t border-white/10 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Fill Mode</span>
          <div className="flex gap-1">
            {(['none', 'tint', 'solid'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => onChangeFillStyle(m)}
                className={`px-2 py-0.5 rounded-lg text-[10px] font-bold capitalize cursor-pointer border ${
                  fillStyle === m ? 'bg-blue-600 border-blue-400 text-white' : 'bg-white/5 border-white/10 text-slate-300'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>
        <button
          type="button"
          onClick={onToggleMeasurementsDefault}
          className={`w-full py-1.5 px-2.5 rounded-xl border text-[11px] font-bold flex items-center justify-between cursor-pointer ${
            showMeasurementsDefault
              ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
              : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
          }`}
        >
          <span className="flex items-center gap-1.5">
            <Star className="w-3 h-3" /> Stamp Dimensions on Draw
          </span>
          <span>{showMeasurementsDefault ? 'ON' : 'OFF'}</span>
        </button>
      </div>
    </div>
  );
};
