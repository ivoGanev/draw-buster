import { Bindings, DrawElement, ElementType, Point } from '../core/models';
import { hitTest } from './geometry';

export const BINDABLE: ReadonlySet<ElementType> = new Set(['rectangle', 'ellipse', 'diamond', 'icon', 'bubble']);
export const SNAP_PX = 12;
// Keeps the arrowhead off the target's ink.
const GAP = 6;
const EPSILON = 0.01;

export type End = 'start' | 'end';

export function findBindTarget(
  els: readonly DrawElement[],
  p: Point,
  zoom: number,
  exclude: ReadonlySet<string>,
): DrawElement | undefined {
  const tol = SNAP_PX / zoom;
  for (let i = els.length - 1; i >= 0; i--) {
    const el = els[i];
    if (BINDABLE.has(el.type) && !exclude.has(el.id) && hitTest(el, p, tol)) return el;
  }
  return undefined;
}

export function center(el: DrawElement): Point {
  return [el.x + el.width / 2, el.y + el.height / 2];
}

/** Where a ray from the element's center toward `from` leaves its outline, pushed out by a small gap. */
export function edgePoint(el: DrawElement, from: Point): Point {
  const [cx, cy] = center(el);
  let dx = from[0] - cx;
  let dy = from[1] - cy;
  if (Math.hypot(dx, dy) < EPSILON) {
    dx = 0;
    dy = -1;
  }
  const hw = Math.max(el.width / 2, EPSILON);
  const hh = Math.max(el.height / 2, EPSILON);
  let t: number;
  if (el.type === 'ellipse') {
    t = 1 / Math.hypot(dx / hw, dy / hh);
  } else if (el.type === 'diamond') {
    t = 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh);
  } else {
    t = Math.min(dx ? hw / Math.abs(dx) : Infinity, dy ? hh / Math.abs(dy) : Infinity);
  }
  const len = Math.hypot(dx, dy);
  return [cx + dx * t + (dx / len) * GAP, cy + dy * t + (dy / len) * GAP];
}

export function withBinding(el: DrawElement, end: End, target: DrawElement | undefined): DrawElement {
  const current = el.bindings?.[end]?.elementId;
  if (current === target?.id) return el;
  const bindings: Bindings = { ...el.bindings };
  if (target) bindings[end] = { elementId: target.id };
  else delete bindings[end];
  return { ...el, bindings };
}

/** Drops bindings to elements outside `moving`, so an arrow dragged on its own comes loose. */
export function detachFrom(el: DrawElement, moving: ReadonlySet<string>): DrawElement {
  const b = el.bindings;
  if (!b || (!b.start && !b.end)) return el;
  const keepStart = b.start && moving.has(b.start.elementId);
  const keepEnd = b.end && moving.has(b.end.elementId);
  if (!!keepStart === !!b.start && !!keepEnd === !!b.end) return el;
  const bindings: Bindings = {};
  if (keepStart) bindings.start = b.start;
  if (keepEnd) bindings.end = b.end;
  return { ...el, bindings };
}

export function remapBindings(el: DrawElement, ids: ReadonlyMap<string, string>): DrawElement {
  const b = el.bindings;
  if (!b || (!b.start && !b.end)) return el;
  const bindings: Bindings = {};
  const start = b.start && ids.get(b.start.elementId);
  const end = b.end && ids.get(b.end.elementId);
  if (start) bindings.start = { elementId: start };
  if (end) bindings.end = { elementId: end };
  return { ...el, bindings };
}

/** Re-aims bound arrow ends at their targets; returns the same array when nothing moved. */
export function resolveBindings(els: readonly DrawElement[]): readonly DrawElement[] {
  if (!els.some(isBound)) return els;
  const byId = new Map(els.map((el) => [el.id, el]));
  let changed = false;
  const out = els.map((el) => {
    if (!isBound(el)) return el;
    const next = resolveArrow(el, byId);
    if (next !== el) changed = true;
    return next;
  });
  return changed ? out : els;
}

function isBound(el: DrawElement): boolean {
  return el.type === 'arrow' && el.points.length === 2 && !!(el.bindings?.start || el.bindings?.end);
}

function resolveArrow(el: DrawElement, byId: ReadonlyMap<string, DrawElement>): DrawElement {
  const startTarget = el.bindings?.start && byId.get(el.bindings.start.elementId);
  const endTarget = el.bindings?.end && byId.get(el.bindings.end.elementId);
  let next = el;
  if (el.bindings?.start && !startTarget) next = withBinding(next, 'start', undefined);
  if (el.bindings?.end && !endTarget) next = withBinding(next, 'end', undefined);
  if (!startTarget && !endTarget) return next;

  const absStart: Point = [el.x + el.points[0][0], el.y + el.points[0][1]];
  const absEnd: Point = [el.x + el.points[1][0], el.y + el.points[1][1]];
  const start = startTarget ? edgePoint(startTarget, endTarget ? center(endTarget) : absEnd) : absStart;
  const end = endTarget ? edgePoint(endTarget, startTarget ? center(startTarget) : absStart) : absEnd;

  const same =
    Math.abs(start[0] - absStart[0]) < EPSILON &&
    Math.abs(start[1] - absStart[1]) < EPSILON &&
    Math.abs(end[0] - absEnd[0]) < EPSILON &&
    Math.abs(end[1] - absEnd[1]) < EPSILON;
  if (same) return next;
  return { ...next, x: start[0], y: start[1], points: [[0, 0], [end[0] - start[0], end[1] - start[1]]] };
}
