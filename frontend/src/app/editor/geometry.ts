import { DrawElement, ElementType, Point } from '../core/models';
import { CAPTION_GAP, textBox } from './text';

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type Handle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
export const HANDLES: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

export const LINEAR: ReadonlySet<ElementType> = new Set(['line', 'arrow', 'freehand']);

export function isLinear(el: DrawElement): boolean {
  return LINEAR.has(el.type);
}

/** Straight lines and arrows, plus arrows bent through a middle point; they get end handles. */
export function isConnector(el: DrawElement): boolean {
  return (el.type === 'line' && el.points.length === 2) || (el.type === 'arrow' && (el.points.length === 2 || el.points.length === 3));
}

export function isBent(el: DrawElement): boolean {
  return el.type === 'arrow' && el.points.length === 3;
}

// The bend point sits on the curve, so the quadratic control is pushed past it.
export function curveControl(start: Point, bend: Point, end: Point): Point {
  return [2 * bend[0] - (start[0] + end[0]) / 2, 2 * bend[1] - (start[1] + end[1]) / 2];
}

/** The drawn path in local coordinates, with a bent arrow sampled along its curve. */
export function pathPoints(el: DrawElement): Point[] {
  if (!isBent(el)) return el.points;
  const [s, m, e] = el.points;
  const c = curveControl(s, m, e);
  const pts: Point[] = [];
  const steps = 24;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    pts.push([u * u * s[0] + 2 * u * t * c[0] + t * t * e[0], u * u * s[1] + 2 * u * t * c[1] + t * t * e[1]]);
  }
  return pts;
}

export function distToLine(p: Point, a: Point, b: Point): number {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (len < 1e-6) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  return Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / len;
}

export function bounds(el: DrawElement): Box {
  if (isLinear(el) && el.points.length) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const [px, py] of pathPoints(el)) {
      minX = Math.min(minX, px);
      minY = Math.min(minY, py);
      maxX = Math.max(maxX, px);
      maxY = Math.max(maxY, py);
    }
    return { x: el.x + minX, y: el.y + minY, width: maxX - minX, height: maxY - minY };
  }
  return { x: el.x, y: el.y, width: el.width, height: el.height };
}

export function captionBox(el: DrawElement): Box | null {
  const text = el.type === 'icon' ? el.style.text ?? '' : '';
  if (!text.trim()) return null;
  const size = textBox(text, el.style.font, el.style.fontSize);
  return { x: el.x + (el.width - size.width) / 2, y: el.y + el.height + CAPTION_GAP, ...size };
}

export function unionBounds(els: readonly DrawElement[], withTails = false): Box | null {
  if (!els.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const el of els) {
    const b = bounds(el);
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.width);
    maxY = Math.max(maxY, b.y + b.height);
    const caption = withTails ? captionBox(el) : null;
    if (caption) {
      minX = Math.min(minX, caption.x);
      maxX = Math.max(maxX, caption.x + caption.width);
      maxY = Math.max(maxY, caption.y + caption.height);
    }
    if (withTails && el.type === 'bubble' && el.points[0]) {
      minX = Math.min(minX, el.x + el.points[0][0]);
      minY = Math.min(minY, el.y + el.points[0][1]);
      maxX = Math.max(maxX, el.x + el.points[0][0]);
      maxY = Math.max(maxY, el.y + el.points[0][1]);
    }
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export function normalizeBox(a: Point, b: Point): Box {
  return {
    x: Math.min(a[0], b[0]),
    y: Math.min(a[1], b[1]),
    width: Math.abs(b[0] - a[0]),
    height: Math.abs(b[1] - a[1]),
  };
}

export function boxContains(outer: Box, inner: Box): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

export function hitTest(el: DrawElement, p: Point, tolerance: number): boolean {
  const tol = tolerance + el.style.strokeWidth / 2;
  if (isLinear(el)) {
    const pts = pathPoints(el).map(([x, y]) => [el.x + x, el.y + y] as Point);
    if (pts.length === 1) return Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]) <= tol;
    for (let i = 0; i < pts.length - 1; i++) {
      if (distToSegment(p, pts[i], pts[i + 1]) <= tol) return true;
    }
    return false;
  }
  const { x, y, width: w, height: h } = el;
  const caption = captionBox(el);
  if (caption && p[0] >= caption.x - tol && p[0] <= caption.x + caption.width + tol && p[1] >= caption.y - tol && p[1] <= caption.y + caption.height + tol) {
    return true;
  }
  if (el.type === 'bubble' && el.points[0]) {
    const tip: Point = [x + el.points[0][0], y + el.points[0][1]];
    if (distToSegment(p, [x + w / 2, y + h / 2], tip) <= tol + 6) return true;
  }
  if (p[0] < x - tol || p[0] > x + w + tol || p[1] < y - tol || p[1] > y + h + tol) return false;
  if (el.type === 'ellipse') {
    const rx = w / 2 + tol;
    const ry = h / 2 + tol;
    const nx = (p[0] - (x + w / 2)) / rx;
    const ny = (p[1] - (y + h / 2)) / ry;
    return nx * nx + ny * ny <= 1;
  }
  if (el.type === 'diamond') {
    const nx = Math.abs(p[0] - (x + w / 2)) / (w / 2 + tol);
    const ny = Math.abs(p[1] - (y + h / 2)) / (h / 2 + tol);
    return nx + ny <= 1;
  }
  return true;
}

export function resizeBox(start: Box, handle: Handle, dx: number, dy: number, keepRatio: boolean): Box {
  let left = start.x;
  let top = start.y;
  let right = start.x + start.width;
  let bottom = start.y + start.height;
  if (handle.includes('w')) left += dx;
  if (handle.includes('e')) right += dx;
  if (handle.includes('n')) top += dy;
  if (handle.includes('s')) bottom += dy;
  const min = 4;
  if (right - left < min) {
    if (handle.includes('w')) left = right - min;
    else right = left + min;
  }
  if (bottom - top < min) {
    if (handle.includes('n')) top = bottom - min;
    else bottom = top + min;
  }
  if (keepRatio && start.width > 0 && start.height > 0 && handle.length === 2) {
    const ratio = start.width / start.height;
    const w = right - left;
    const h = bottom - top;
    if (w / h > ratio) {
      const nh = w / ratio;
      if (handle.includes('n')) top = bottom - nh;
      else bottom = top + nh;
    } else {
      const nw = h * ratio;
      if (handle.includes('w')) left = right - nw;
      else right = left + nw;
    }
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export function scaleElement(el: DrawElement, from: Box, to: Box): DrawElement {
  const sx = from.width ? to.width / from.width : 1;
  const sy = from.height ? to.height / from.height : 1;
  const mapX = (v: number) => to.x + (v - from.x) * sx;
  const mapY = (v: number) => to.y + (v - from.y) * sy;
  const x = mapX(el.x);
  const y = mapY(el.y);
  const points = el.points.map(([px, py]) => [px * sx, py * sy] as Point);
  if (el.type === 'text') {
    const scale = Math.max(0.05, Math.min(sx, sy));
    return {
      ...el,
      x,
      y,
      width: el.width * scale,
      height: el.height * scale,
      style: { ...el.style, fontSize: Math.max(6, Math.round(el.style.fontSize * scale * 10) / 10) },
    };
  }
  return { ...el, x, y, width: el.width * sx, height: el.height * sy, points };
}

export function snapAngle(origin: Point, p: Point): Point {
  const dx = p[0] - origin[0];
  const dy = p[1] - origin[1];
  const len = Math.hypot(dx, dy);
  const step = Math.PI / 12;
  const angle = Math.round(Math.atan2(dy, dx) / step) * step;
  return [origin[0] + Math.cos(angle) * len, origin[1] + Math.sin(angle) * len];
}

export function defaultTail(width: number, height: number): Point {
  return [width * 0.3, height + Math.max(30, height * 0.35)];
}

/** Outline of a rounded speech bubble with its tail spliced into the edge nearest the tip, in local coordinates. */
export function bubbleOutline(w: number, h: number, tip: Point | undefined): Point[] {
  const r = Math.max(2, Math.min(26, w / 3, h / 3));
  type Side = 'top' | 'right' | 'bottom' | 'left' | null;
  let side: Side = null;
  if (tip) {
    if (tip[1] > h) side = 'bottom';
    else if (tip[1] < 0) side = 'top';
    else if (tip[0] < 0) side = 'left';
    else if (tip[0] > w) side = 'right';
  }
  const edgeLen = side === 'top' || side === 'bottom' ? w : h;
  const base = Math.max(6, Math.min(30, (edgeLen - 2 * r) * 0.45));
  const along = side === 'top' || side === 'bottom' ? tip?.[0] ?? 0 : tip?.[1] ?? 0;
  const c = Math.max(r + base / 2, Math.min(edgeLen - r - base / 2, along));

  const pts: Point[] = [];
  const arc = (cx: number, cy: number, from: number) => {
    for (let i = 1; i < 4; i++) {
      const t = from + (Math.PI / 2) * (i / 4);
      pts.push([cx + Math.cos(t) * r, cy + Math.sin(t) * r]);
    }
  };

  pts.push([r, 0]);
  if (side === 'top' && tip) pts.push([c - base / 2, 0], tip, [c + base / 2, 0]);
  pts.push([w - r, 0]);
  arc(w - r, r, -Math.PI / 2);
  pts.push([w, r]);
  if (side === 'right' && tip) pts.push([w, c - base / 2], tip, [w, c + base / 2]);
  pts.push([w, h - r]);
  arc(w - r, h - r, 0);
  pts.push([w - r, h]);
  if (side === 'bottom' && tip) pts.push([c + base / 2, h], tip, [c - base / 2, h]);
  pts.push([r, h]);
  arc(r, h - r, Math.PI / 2);
  pts.push([0, h - r]);
  if (side === 'left' && tip) pts.push([0, c + base / 2], tip, [0, c - base / 2]);
  pts.push([0, r]);
  arc(r, r, Math.PI);
  return pts;
}
