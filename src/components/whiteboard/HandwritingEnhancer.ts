import type { WhiteboardElement, WhiteboardPoint } from '../../types';

export interface EnhanceOptions {
  /** 0 to 100 overall strength */
  strength: number;
  /** Straighten tilted baseline rows */
  straightenBaseline: boolean;
  /** Gently smooth jittery hand curves */
  smoothCurves: boolean;
  /** Normalize gaps between adjacent word/character groups on the same line */
  normalizeSpacing: boolean;
  /** Only enhance specific element IDs (empty/undefined = whole page ink strokes) */
  selectedIds?: string[];
}

export interface EnhanceResult {
  /** Updated full elements array (immutable copy) */
  elements: WhiteboardElement[];
  /** Number of strokes actually modified */
  modifiedCount: number;
  /** Preview subset of only modified elements */
  previewElements: WhiteboardElement[];
}

const ENHANCEABLE_TOOLS = new Set([
  'pen',
  'pencil',
  'calligraphy',
  'fountain',
  'finePen',
  'thickPen',
  'marker',
  'brush',
  'magicPen',
  'shapePen',
]);

function getPointsBBox(pts: WhiteboardPoint[]) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2 };
}

/** Light Chaikin corner-cutting blended with original positions so letterforms keep identity */
function smoothStrokePoints(pts: WhiteboardPoint[], t: number): WhiteboardPoint[] {
  if (pts.length < 4 || t <= 0) return pts;
  const smoothed: WhiteboardPoint[] = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1];
    const cur = pts[i];
    const next = pts[i + 1];
    const targetX = prev.x * 0.22 + cur.x * 0.56 + next.x * 0.22;
    const targetY = prev.y * 0.22 + cur.y * 0.56 + next.y * 0.22;
    smoothed.push({
      x: cur.x + (targetX - cur.x) * t,
      y: cur.y + (targetY - cur.y) * t,
    });
  }
  smoothed.push(pts[pts.length - 1]);
  return smoothed;
}

/** Remove micro-jitter spikes via two-pass smoothing when strength is higher */
function multiPassSmooth(pts: WhiteboardPoint[], strength01: number): WhiteboardPoint[] {
  const passes = strength01 > 0.6 ? 2 : 1;
  let out = pts;
  const perPass = Math.min(0.85, strength01 * 0.9);
  for (let p = 0; p < passes; p++) {
    out = smoothStrokePoints(out, perPass);
  }
  return out;
}

/** Detect horizontal writing rows using vertical overlap clustering */
function clusterRows(items: Array<{ id: string; bbox: ReturnType<typeof getPointsBBox> }>) {
  const sorted = [...items].sort((a, b) => a.bbox.cy - b.bbox.cy);
  const rows: Array<typeof items> = [];
  for (const item of sorted) {
    // Only include reasonably sized handwriting strokes (skip huge page borders/circles)
    if (item.bbox.h > 140 || item.bbox.w > 700) continue;
    let placed = false;
    for (const row of rows) {
      const avgCy = row.reduce((acc, r) => acc + r.bbox.cy, 0) / row.length;
      const avgH = Math.max(18, row.reduce((acc, r) => acc + r.bbox.h, 0) / row.length);
      if (Math.abs(item.bbox.cy - avgCy) <= Math.max(20, avgH * 0.9)) {
        row.push(item);
        placed = true;
        break;
      }
    }
    if (!placed) rows.push([item]);
  }
  return rows.filter((r) => r.length >= 2);
}

/** Rotate points around pivot by angle (radians) */
function rotatePoint(p: WhiteboardPoint, cx: number, cy: number, rad: number): WhiteboardPoint {
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = p.x - cx;
  const dy = p.y - cy;
  return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
}

/**
 * Real geometric AI-style Handwriting Enhancer:
 * - Preserves exact meaning, characters, colors, approximate position, Hindi & English glyphs.
 * - Smooths hand tremor, levels tilted rows (least-squares baseline regression), gently regularizes extreme spacing gaps.
 * - Fully reversible via Undo/Redo.
 */
export function enhanceHandwritingElements(
  elements: WhiteboardElement[],
  options: EnhanceOptions
): EnhanceResult {
  const strength01 = Math.max(0, Math.min(1, options.strength / 100));
  if (strength01 <= 0.01) {
    return { elements, modifiedCount: 0, previewElements: [] };
  }

  const filterSet =
    options.selectedIds && options.selectedIds.length > 0 ? new Set(options.selectedIds) : null;

  const clonedMap = new Map<string, WhiteboardElement>();
  const targetItems: Array<{ id: string; bbox: ReturnType<typeof getPointsBBox> }> = [];

  for (const el of elements) {
    if (el.locked) continue;
    if (filterSet && !filterSet.has(el.id)) continue;
    if (!ENHANCEABLE_TOOLS.has(el.tool)) continue;
    if (!el.points || el.points.length < 2) continue;

    let nextPts = el.points.map((p) => ({ x: p.x, y: p.y }));
    if (options.smoothCurves) {
      nextPts = multiPassSmooth(nextPts, strength01);
    }
    clonedMap.set(el.id, { ...el, points: nextPts });
    targetItems.push({ id: el.id, bbox: getPointsBBox(nextPts) });
  }

  // Row-level baseline straightening & gentle spacing cleanup
  if (options.straightenBaseline || options.normalizeSpacing) {
    const rows = clusterRows(targetItems);
    for (const row of rows) {
      const sortedRow = [...row].sort((a, b) => a.bbox.minX - b.bbox.minX);
      const n = sortedRow.length;

      // 1. Baseline tilt leveling using bottom-center linear regression
      if (options.straightenBaseline && n >= 2) {
        const xs = sortedRow.map((r) => r.bbox.cx);
        const ys = sortedRow.map((r) => r.bbox.maxY);
        const meanX = xs.reduce((a, b) => a + b, 0) / n;
        const meanY = ys.reduce((a, b) => a + b, 0) / n;
        let num = 0, den = 0;
        for (let i = 0; i < n; i++) {
          num += (xs[i] - meanX) * (ys[i] - meanY);
          den += (xs[i] - meanX) ** 2;
        }
        const slope = den > 100 ? num / den : 0;
        const angleRad = Math.atan(slope);
        // Clamp correction to max ~14° so intentional vertical strokes/arrows aren't ruined
        if (Math.abs(angleRad) < 0.25 && Math.abs(angleRad) > 0.008) {
          const levelAngle = -angleRad * strength01 * 0.85;
          for (const item of sortedRow) {
            const el = clonedMap.get(item.id);
            if (!el || !el.points) continue;
            const leveled = el.points.map((p) => rotatePoint(p, meanX, meanY, levelAngle));
            clonedMap.set(item.id, { ...el, points: leveled });
            item.bbox = getPointsBBox(leveled);
          }
        }
        // Gentle vertical pull toward the row baseline median
        const sortedBottoms = sortedRow.map((r) => r.bbox.maxY).sort((a, b) => a - b);
        const medianBaseY = sortedBottoms[Math.floor(sortedBottoms.length / 2)];
        for (const item of sortedRow) {
          const diff = medianBaseY - item.bbox.maxY;
          if (Math.abs(diff) < 28 && item.bbox.h > 8) {
            const dy = diff * strength01 * 0.35;
            const el = clonedMap.get(item.id);
            if (!el || !el.points) continue;
            const shifted = el.points.map((p) => ({ x: p.x, y: p.y + dy }));
            clonedMap.set(item.id, { ...el, points: shifted });
            item.bbox = getPointsBBox(shifted);
          }
        }
      }

      // 2. Mild spacing normalization only for irregular wide gaps within same row
      if (options.normalizeSpacing && n >= 3) {
        const gaps: number[] = [];
        for (let i = 1; i < n; i++) {
          const gap = sortedRow[i].bbox.minX - sortedRow[i - 1].bbox.maxX;
          if (gap > 2 && gap < 60) gaps.push(gap);
        }
        if (gaps.length >= 2) {
          const avgGap = gaps.reduce((a, b) => a + b, 0) / gaps.length;
          let cumShift = 0;
          for (let i = 1; i < n; i++) {
            const gap = sortedRow[i].bbox.minX - sortedRow[i - 1].bbox.maxX;
            if (gap > avgGap * 1.45 && gap < 64) {
              cumShift -= (gap - avgGap * 1.15) * strength01 * 0.4;
            }
            if (Math.abs(cumShift) > 0.5) {
              const el = clonedMap.get(sortedRow[i].id);
              if (!el || !el.points) continue;
              const shifted = el.points.map((p) => ({ x: p.x + cumShift, y: p.y }));
              clonedMap.set(sortedRow[i].id, { ...el, points: shifted });
            }
          }
        }
      }
    }
  }

  let modifiedCount = 0;
  const previewElements: WhiteboardElement[] = [];
  const nextElements = elements.map((el) => {
    const updated = clonedMap.get(el.id);
    if (!updated) return el;
    modifiedCount += 1;
    previewElements.push(updated);
    return updated;
  });

  return { elements: nextElements, modifiedCount, previewElements };
}
