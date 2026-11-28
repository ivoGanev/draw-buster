import { Binding, Bindings, DrawElement, ElementType, Point } from '../core/models';
import { hitTest } from './geometry';

export const BINDABLE: ReadonlySet<ElementType> = new Set(['rectangle', 'ellipse', 'diamond', 'icon', 'bubble']);
export const SNAP_PX = 12;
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

// Anchors are fractions of the target's box, so the attached spot stretches with resizes.
function anchorFor(target: DrawElement, p: Point): Point {
  return [
    target.width ? (p[0] - target.x) / target.width : 0.5,
    target.height ? (p[1] - target.y) / target.height : 0.5,
  ];
}

function anchorPoint(target: DrawElement, anchor: Point): Point {
  return [target.x + anchor[0] * target.width, target.y + anchor[1] * target.height];
}

export function withBinding(el: DrawElement, end: End, target: DrawElement | undefined, at: Point): DrawElement {
  if (!target && !el.bindings?.[end]) return el;
  const bindings: Bindings = { ...el.bindings };
  if (target) bindings[end] = { elementId: target.id, anchor: anchorFor(target, at) };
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
  if (b.start && start) bindings.start = { ...b.start, elementId: start };
  if (b.end && end) bindings.end = { ...b.end, elementId: end };
  return { ...el, bindings };
}

/** Moves bound arrow ends to their anchors; returns the same array when nothing moved. */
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
  return el.type === 'arrow' && el.points.length >= 2 && !!(el.bindings?.start || el.bindings?.end);
}

function resolveArrow(el: DrawElement, byId: ReadonlyMap<string, DrawElement>): DrawElement {
  const last = el.points[el.points.length - 1];
  const absStart: Point = [el.x + el.points[0][0], el.y + el.points[0][1]];
  const absEnd: Point = [el.x + last[0], el.y + last[1]];
  const bindings: Bindings = { ...el.bindings };
  let bindingsChanged = false;

  const place = (end: End, current: Point): Point => {
    const binding = bindings[end];
    if (!binding) return current;
    const target = byId.get(binding.elementId);
    if (!target) {
      delete bindings[end];
      bindingsChanged = true;
      return current;
    }
    if (!binding.anchor) {
      // Bindings saved without an anchor start following from where the end already is.
      bindings[end] = { ...binding, anchor: anchorFor(target, current) } satisfies Binding;
      bindingsChanged = true;
      return current;
    }
    return anchorPoint(target, binding.anchor);
  };

  const start = place('start', absStart);
  const end = place('end', absEnd);
  const moved =
    Math.abs(start[0] - absStart[0]) >= EPSILON ||
    Math.abs(start[1] - absStart[1]) >= EPSILON ||
    Math.abs(end[0] - absEnd[0]) >= EPSILON ||
    Math.abs(end[1] - absEnd[1]) >= EPSILON;
  if (!moved && !bindingsChanged) return el;
  const next: DrawElement = bindingsChanged ? { ...el, bindings } : { ...el };
  if (moved) {
    next.x = start[0];
    next.y = start[1];
    const points: Point[] = [[0, 0], [end[0] - start[0], end[1] - start[1]]];
    if (el.points.length === 3) {
      // Shift the bend by the ends' average movement so the curve keeps its shape.
      const dx = (start[0] - absStart[0] + end[0] - absEnd[0]) / 2;
      const dy = (start[1] - absStart[1] + end[1] - absEnd[1]) / 2;
      const bend: Point = [el.x + el.points[1][0] + dx - start[0], el.y + el.points[1][1] + dy - start[1]];
      points.splice(1, 0, bend);
    }
    next.points = points;
  }
  return next;
}
