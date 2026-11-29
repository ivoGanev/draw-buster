import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  signal,
  effect,
  viewChild,
} from '@angular/core';
import { DrawElement, Point } from '../core/models';
import { EditorStore } from './editor.store';
import {
  Box,
  HANDLES,
  Handle,
  LINEAR,
  bounds,
  boxContains,
  defaultTail,
  distToLine,
  hitTest,
  isConnector,
  normalizeBox,
  resizeBox,
  scaleElement,
  snapAngle,
  unionBounds,
} from './geometry';
import { detachFrom, findBindTarget, withBinding } from './binding';
import { ICON_DRAG_TYPE } from './icon-panel';
import { renderElement } from './render';
import { randomSeed } from './rough';
import { BUBBLE_PADDING, CAPTION_GAP, LINE_HEIGHT, fontFamily, fontWeight, textBox, wrapText } from './text';

type Drag =
  | { kind: 'pan'; startX: number; startY: number; viewX: number; viewY: number }
  | { kind: 'create'; id: string; start: Point }
  | { kind: 'freehand'; id: string }
  | { kind: 'move'; start: Point; originals: DrawElement[]; clickedId: string; moved: boolean }
  | { kind: 'resize'; handle: Handle; start: Point; box: Box; originals: DrawElement[] }
  | { kind: 'point'; id: string; index: number }
  | { kind: 'bend'; id: string }
  | { kind: 'marquee'; start: Point; base: ReadonlySet<string> };

interface HandleSpot {
  kind: 'box' | 'point' | 'bend';
  handle?: Handle;
  index?: number;
  x: number;
  y: number;
}

const MIN_CREATE_SIZE = 4;
const HIT_PX = 6;
const HANDLE_PX = 9;
const STRAIGHTEN_PX = 6;
const GRID = 24;
const GRID_MIN_PX = 12;
const GRID_MAX_PX = 48;
const LINE_PX = 16;
const WHEEL_ZOOM_STEP = 1.1;
const PINCH_SPEED = 0.01;
const MAX_PINCH_DELTA = 50;
const CLICK_SIZE: Partial<Record<DrawElement['type'], [number, number]>> = {
  rectangle: [160, 100],
  ellipse: [140, 100],
  diamond: [140, 110],
  bubble: [200, 110],
};
const HANDLE_CURSORS: Record<Handle, string> = {
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
  nw: 'nwse-resize',
  se: 'nwse-resize',
};

@Component({
  selector: 'app-canvas',
  templateUrl: './canvas.html',
  styleUrl: './canvas.scss',
})
export class CanvasComponent {
  protected readonly store = inject(EditorStore);
  private readonly svg = viewChild.required<ElementRef<SVGSVGElement>>('svg');
  readonly content = viewChild.required<ElementRef<SVGGElement>>('content');
  private readonly textEditor = viewChild<ElementRef<HTMLTextAreaElement>>('textEditor');

  readonly panKey = signal(false);
  private drag: Drag | null = null;
  protected readonly dragging = signal<Drag['kind'] | null>(null);
  protected readonly marquee = signal<Box | null>(null);
  private readonly snapTargetId = signal<string | null>(null);
  protected readonly snapTarget = computed(() => {
    const id = this.snapTargetId();
    return id ? (this.store.elements().find((el) => el.id === id) ?? null) : null;
  });
  private readonly hoverCursor = signal('default');
  private wheelZoom = 0;
  private wheelPanX = 0;
  private wheelPanY = 0;
  private wheelAnchor = { x: 0, y: 0 };
  private wheelFrame = 0;

  protected readonly specs = computed(() => this.store.elements().map(renderElement));
  protected readonly patterns = computed(() => this.specs().flatMap((s) => (s.pattern ? [s.pattern] : [])));
  protected readonly transform = computed(() => {
    const v = this.store.view();
    return `translate(${v.x} ${v.y}) scale(${v.zoom})`;
  });
  protected readonly gridSize = computed(() => {
    let spacing = GRID * this.store.view().zoom;
    while (spacing < GRID_MIN_PX) spacing *= 2;
    while (spacing > GRID_MAX_PX) spacing /= 2;
    return `${spacing}px`;
  });
  protected readonly gridPosition = computed(() => {
    const v = this.store.view();
    return `${v.x}px ${v.y}px`;
  });
  protected readonly px = computed(() => 1 / this.store.view().zoom);

  protected readonly selectionBox = computed(() => {
    const sel = this.store.selected();
    if (!sel.length || this.dragging() === 'create' || this.dragging() === 'freehand') return null;
    if (sel.length === 1 && isConnector(sel[0])) return null;
    return unionBounds(sel);
  });

  protected readonly handles = computed<HandleSpot[]>(() => {
    const sel = this.store.selected();
    if (!sel.length || this.store.editingId() || this.dragging() === 'create') return [];
    if (sel.length === 1 && isConnector(sel[0])) {
      const el = sel[0];
      const last = el.points.length - 1;
      const [sx, sy] = el.points[0];
      const [ex, ey] = el.points[last];
      const spots: HandleSpot[] = [
        { kind: 'point', index: 0, x: el.x + sx, y: el.y + sy },
        { kind: 'point', index: last, x: el.x + ex, y: el.y + ey },
      ];
      const longEnough = Math.hypot(ex - sx, ey - sy) * this.store.view().zoom > HANDLE_PX * 4;
      if (el.type === 'arrow' && (longEnough || last === 2)) {
        const [bx, by] = last === 2 ? el.points[1] : [(sx + ex) / 2, (sy + ey) / 2];
        spots.push({ kind: 'bend', x: el.x + bx, y: el.y + by });
      }
      return spots;
    }
    const box = this.selectionBox();
    if (!box) return [];
    const spots: HandleSpot[] = HANDLES.map((handle) => ({ kind: 'box', handle, ...handlePos(box, handle) }));
    if (sel.length === 1 && sel[0].type === 'bubble' && sel[0].points[0]) {
      const el = sel[0];
      spots.push({ kind: 'point', index: 0, x: el.x + el.points[0][0], y: el.y + el.points[0][1] });
    }
    return spots;
  });

  protected readonly editor = computed(() => {
    const id = this.store.editingId();
    const el = id ? this.store.elements().find((x) => x.id === id) : undefined;
    if (!el) return null;
    const v = this.store.view();
    const z = v.zoom;
    const { font, fontSize, stroke } = el.style;
    const text = el.style.text ?? '';
    const base = { family: fontFamily(font), weight: fontWeight(font), size: fontSize * z, color: stroke, text };
    if (el.type === 'text') {
      return {
        ...base,
        left: el.x * z + v.x,
        top: el.y * z + v.y,
        width: (el.width + fontSize) * z,
        height: Math.max(el.height, fontSize * LINE_HEIGHT) * z,
        align: 'left',
        paddingTop: 0,
      };
    }
    if (el.type === 'icon') {
      const lines = Math.max(1, text.split('\n').length);
      const width = Math.max(el.width, textBox(text, font, fontSize).width + fontSize, 120) * z;
      return {
        ...base,
        left: (el.x + el.width / 2) * z + v.x - width / 2,
        top: (el.y + el.height + CAPTION_GAP) * z + v.y,
        width,
        height: lines * fontSize * LINE_HEIGHT * z,
        align: 'center',
        paddingTop: 0,
      };
    }
    const pad = BUBBLE_PADDING * z;
    const lines = wrapText(text, font, fontSize, Math.max(10, el.width - BUBBLE_PADDING * 2)).length;
    const innerHeight = el.height * z - pad * 2;
    return {
      ...base,
      left: el.x * z + v.x + pad,
      top: el.y * z + v.y + pad,
      width: el.width * z - pad * 2,
      height: innerHeight,
      align: 'center',
      paddingTop: Math.max(0, (innerHeight - lines * fontSize * LINE_HEIGHT * z) / 2),
    };
  });

  protected readonly cursor = computed(() => {
    const d = this.dragging();
    if (d === 'pan') return 'grabbing';
    const tool = this.store.tool();
    if (this.panKey() || tool === 'hand') return 'grab';
    if (tool === 'select') return d === 'move' ? 'move' : this.hoverCursor();
    if (tool === 'text') return 'text';
    return 'crosshair';
  });

  constructor() {
    effect(() => {
      const ta = this.textEditor()?.nativeElement;
      if (ta && document.activeElement !== ta) {
        ta.focus();
        ta.setSelectionRange(ta.value.length, ta.value.length);
      }
    });
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const el = this.svg().nativeElement;
      const onWheel = (e: WheelEvent) => this.onWheel(e);
      // Registered manually: preventing browser zoom on ctrl+wheel needs a non-passive listener.
      el.addEventListener('wheel', onWheel, { passive: false });
      destroyRef.onDestroy(() => {
        el.removeEventListener('wheel', onWheel);
        cancelAnimationFrame(this.wheelFrame);
        this.store.stopZoomAnimation();
      });
    });
  }

  toScene(e: { clientX: number; clientY: number }): Point {
    const rect = this.svg().nativeElement.getBoundingClientRect();
    const v = this.store.view();
    return [(e.clientX - rect.left - v.x) / v.zoom, (e.clientY - rect.top - v.y) / v.zoom];
  }

  elementAt(p: Point): DrawElement | undefined {
    const els = this.store.elements();
    const tol = HIT_PX / this.store.view().zoom;
    for (let i = els.length - 1; i >= 0; i--) {
      if (hitTest(els[i], p, tol)) return els[i];
    }
    return undefined;
  }

  protected onPointerDown(e: PointerEvent): void {
    if (this.store.editingId()) {
      e.preventDefault();
      this.store.stopEditing();
      return;
    }
    // Drawing tools prevent the default focus change, so release focus from inputs like the title.
    (document.activeElement as HTMLElement | null)?.blur?.();
    const tool = this.store.tool();
    if (e.button === 1 || (e.button === 0 && (this.panKey() || tool === 'hand'))) {
      e.preventDefault();
      this.store.stopZoomAnimation();
      this.startDrag(e, { kind: 'pan', startX: e.clientX, startY: e.clientY, viewX: this.store.view().x, viewY: this.store.view().y });
      return;
    }
    if (e.button !== 0) return;
    const p = this.toScene(e);
    if (tool === 'hand') return;
    if (tool === 'select') {
      this.selectDown(e, p);
      return;
    }
    e.preventDefault();
    if (tool === 'text') {
      this.createText(p);
      return;
    }
    this.store.beginGesture();
    let el = this.newElement(tool, p);
    if (tool === 'arrow' && !e.altKey) {
      el = withBinding(el, 'start', findBindTarget(this.store.elements(), p, this.store.view().zoom, new Set()), p);
    }
    this.store.addElement(el);
    this.store.selectedIds.set(new Set([el.id]));
    this.startDrag(e, tool === 'freehand' ? { kind: 'freehand', id: el.id } : { kind: 'create', id: el.id, start: p });
  }

  protected onPointerMove(e: PointerEvent): void {
    const drag = this.drag;
    const p = this.toScene(e);
    if (!drag) {
      if (this.store.tool() === 'select') this.updateHover(p);
      return;
    }
    switch (drag.kind) {
      case 'pan':
        this.store.view.update((v) => ({ ...v, x: drag.viewX + e.clientX - drag.startX, y: drag.viewY + e.clientY - drag.startY }));
        break;
      case 'create':
        this.resizeNew(drag.id, drag.start, p, e.shiftKey, e.altKey);
        break;
      case 'freehand':
        this.extendFreehand(drag.id, p);
        break;
      case 'move':
        this.moveSelection(drag, p, e.shiftKey);
        break;
      case 'resize': {
        const single = drag.originals.length === 1 ? drag.originals[0] : null;
        const keepRatio = e.shiftKey || single?.type === 'text';
        const box = resizeBox(drag.box, drag.handle, p[0] - drag.start[0], p[1] - drag.start[1], keepRatio);
        this.replaceMany(drag.originals.map((o) => scaleElement(o, drag.box, box)));
        break;
      }
      case 'point':
        this.movePoint(drag.id, drag.index, p, e.shiftKey, e.altKey);
        break;
      case 'bend':
        this.moveBend(drag.id, p);
        break;
      case 'marquee': {
        const box = normalizeBox(drag.start, p);
        this.marquee.set(box);
        const ids = new Set(drag.base);
        for (const el of this.store.elements()) {
          if (boxContains(box, bounds(el))) ids.add(el.id);
        }
        this.store.selectedIds.set(ids);
        break;
      }
    }
  }

  protected onPointerUp(e: PointerEvent): void {
    const drag = this.drag;
    if (!drag) return;
    this.drag = null;
    this.dragging.set(null);
    this.snapTargetId.set(null);
    this.svg().nativeElement.releasePointerCapture?.(e.pointerId);
    switch (drag.kind) {
      case 'create': {
        const up = this.toScene(e);
        const dragged = Math.hypot(up[0] - drag.start[0], up[1] - drag.start[1]) * this.store.view().zoom;
        this.finishCreate(drag.id, dragged < MIN_CREATE_SIZE);
        break;
      }
      case 'freehand':
        this.finishCreate(drag.id, false);
        break;
      case 'move':
        if (!drag.moved && !e.shiftKey && drag.originals.length > 1) {
          this.store.selectedIds.set(new Set([drag.clickedId]));
        }
        this.store.endGesture();
        break;
      case 'bend':
        this.straightenIfFlat(drag.id);
        this.store.endGesture();
        break;
      case 'resize':
      case 'point':
        this.store.endGesture();
        break;
      case 'marquee':
        this.marquee.set(null);
        break;
    }
  }

  protected onDragOver(e: DragEvent): void {
    if (!e.dataTransfer?.types.includes(ICON_DRAG_TYPE)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  }

  protected onDrop(e: DragEvent): void {
    const id = e.dataTransfer?.getData(ICON_DRAG_TYPE);
    if (!id) return;
    e.preventDefault();
    this.store.stopEditing();
    this.store.addIcon(id, this.toScene(e));
  }

  protected onDoubleClick(e: MouseEvent): void {
    if (this.store.tool() !== 'select' || this.store.editingId()) return;
    const p = this.toScene(e);
    const handle = this.handleAt(p);
    if (handle?.kind === 'bend') {
      this.straighten(this.store.selected()[0].id);
      return;
    }
    const hit = this.elementAt(p);
    if (hit?.type === 'text' || hit?.type === 'bubble' || hit?.type === 'icon') this.store.startEditing(hit.id);
    else if (!hit) this.createText(p);
  }

  protected onEditorKey(e: KeyboardEvent, ta: HTMLTextAreaElement): void {
    if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
      e.preventDefault();
      ta.blur();
    }
  }

  protected onEditorInput(e: Event): void {
    const id = this.store.editingId();
    if (id) this.store.setText(id, (e.target as HTMLTextAreaElement).value);
  }

  private selectDown(e: PointerEvent, p: Point): void {
    const handle = this.handleAt(p);
    if (handle?.kind === 'bend' && (e.ctrlKey || e.metaKey)) {
      this.straighten(this.store.selected()[0].id);
      return;
    }
    if (handle) {
      this.store.beginGesture();
      if (handle.kind === 'point') {
        this.startDrag(e, { kind: 'point', id: this.store.selected()[0].id, index: handle.index! });
      } else if (handle.kind === 'bend') {
        this.startDrag(e, { kind: 'bend', id: this.store.selected()[0].id });
      } else {
        this.startDrag(e, {
          kind: 'resize',
          handle: handle.handle!,
          start: p,
          box: this.selectionBox()!,
          originals: this.store.selected(),
        });
      }
      return;
    }
    const hit = this.elementAt(p);
    const ids = this.store.selectedIds();
    if (!hit) {
      const base = e.shiftKey ? ids : new Set<string>();
      this.store.selectedIds.set(base);
      this.startDrag(e, { kind: 'marquee', start: p, base });
      return;
    }
    if (e.shiftKey) {
      const next = new Set(ids);
      if (next.has(hit.id)) {
        next.delete(hit.id);
        this.store.selectedIds.set(next);
        return;
      }
      next.add(hit.id);
      this.store.selectedIds.set(next);
    } else if (!ids.has(hit.id)) {
      this.store.selectedIds.set(new Set([hit.id]));
    }
    this.store.beginGesture();
    this.startDrag(e, { kind: 'move', start: p, originals: this.store.selected(), clickedId: hit.id, moved: false });
  }

  protected diamondPoints(el: DrawElement): string {
    const pad = 7 * this.px();
    const { x, y, width: w, height: h } = el;
    return `${x + w / 2},${y - pad} ${x + w + pad},${y + h / 2} ${x + w / 2},${y + h + pad} ${x - pad},${y + h / 2}`;
  }

  private handleAt(p: Point): HandleSpot | undefined {
    const tol = HANDLE_PX / this.store.view().zoom;
    const spots = this.handles();
    for (let i = spots.length - 1; i >= 0; i--) {
      if (Math.abs(spots[i].x - p[0]) <= tol && Math.abs(spots[i].y - p[1]) <= tol) return spots[i];
    }
    return undefined;
  }

  private updateHover(p: Point): void {
    const handle = this.handleAt(p);
    if (handle) {
      this.hoverCursor.set(handle.kind === 'box' ? HANDLE_CURSORS[handle.handle!] : 'pointer');
    } else {
      this.hoverCursor.set(this.elementAt(p) ? 'move' : 'default');
    }
  }

  private moveSelection(drag: Extract<Drag, { kind: 'move' }>, p: Point, shift: boolean): void {
    let dx = p[0] - drag.start[0];
    let dy = p[1] - drag.start[1];
    if (!drag.moved && Math.hypot(dx, dy) * this.store.view().zoom < 2) return;
    drag.moved = true;
    if (shift) {
      if (Math.abs(dx) > Math.abs(dy)) dy = 0;
      else dx = 0;
    }
    const moving = new Set(drag.originals.map((o) => o.id));
    this.replaceMany(drag.originals.map((o) => detachFrom({ ...o, x: o.x + dx, y: o.y + dy }, moving)));
  }

  private movePoint(id: string, index: number, p: Point, shift: boolean, alt: boolean): void {
    const el = this.store.byId(id);
    if (!el) return;
    const last = el.points.length - 1;
    let target = p;
    if (shift && isConnector(el)) {
      const other = el.points[index === 0 ? last : 0];
      target = snapAngle([el.x + other[0], el.y + other[1]], p);
    }
    const points = el.points.map((pt, i) => (i === index ? ([target[0] - el.x, target[1] - el.y] as Point) : pt));
    let next: DrawElement = { ...el, points };
    if (el.type === 'bubble') {
      next = withBinding(next, 'tail', alt ? undefined : this.bindTarget(target, el.id, undefined), target);
    } else if (el.type === 'arrow' && isConnector(el)) {
      const end = index === 0 ? 'start' : 'end';
      const other = el.bindings?.[index === 0 ? 'end' : 'start']?.elementId;
      next = withBinding(next, end, alt ? undefined : this.bindTarget(target, el.id, other), target);
    }
    this.replace(next);
  }

  private moveBend(id: string, p: Point): void {
    const el = this.store.byId(id);
    if (!el || el.type !== 'arrow') return;
    const start = el.points[0];
    const end = el.points[el.points.length - 1];
    this.replace({ ...el, points: [start, [p[0] - el.x, p[1] - el.y], end] });
  }

  private straightenIfFlat(id: string): void {
    const el = this.store.byId(id);
    if (!el || el.points.length !== 3) return;
    const [s, m, e] = el.points;
    if (distToLine(m, s, e) * this.store.view().zoom < STRAIGHTEN_PX) this.straighten(id);
  }

  private straighten(id: string): void {
    const el = this.store.byId(id);
    if (!el || el.points.length !== 3) return;
    this.store.updateElements(new Set([id]), (x) => ({ ...x, points: [x.points[0], x.points[2]] }));
  }

  private bindTarget(p: Point, arrowId: string, otherEnd: string | undefined): DrawElement | undefined {
    const exclude = new Set([arrowId]);
    if (otherEnd) exclude.add(otherEnd);
    const target = findBindTarget(this.store.elements(), p, this.store.view().zoom, exclude);
    this.snapTargetId.set(target?.id ?? null);
    return target;
  }

  private startDrag(e: PointerEvent, drag: Drag): void {
    this.drag = drag;
    this.dragging.set(drag.kind);
    this.svg().nativeElement.setPointerCapture?.(e.pointerId);
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    const rect = this.svg().nativeElement.getBoundingClientRect();
    const unit = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? LINE_PX : e.deltaMode === WheelEvent.DOM_DELTA_PAGE ? rect.height : 1;
    const dx = e.deltaX * unit;
    const dy = e.deltaY * unit;
    const anchor = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    if (e.ctrlKey || e.metaKey) {
      if (isWheelNotch(e)) {
        this.store.zoomBy(dy < 0 ? WHEEL_ZOOM_STEP : 1 / WHEEL_ZOOM_STEP, anchor);
        return;
      }
      this.wheelZoom += dy;
      this.wheelAnchor = anchor;
    } else if (e.shiftKey && !dx) {
      this.wheelPanX += dy;
    } else {
      this.wheelPanX += dx;
      this.wheelPanY += dy;
    }
    this.wheelFrame ||= requestAnimationFrame(() => this.flushWheel());
  }

  // Wheel and pinch events can outpace the display, so they are folded into one view update per frame.
  private flushWheel(): void {
    this.wheelFrame = 0;
    if (this.wheelZoom) {
      const delta = Math.max(-MAX_PINCH_DELTA, Math.min(MAX_PINCH_DELTA, this.wheelZoom));
      this.store.setZoom(this.store.view().zoom * Math.exp(-delta * PINCH_SPEED), this.wheelAnchor);
      this.wheelZoom = 0;
    }
    if (this.wheelPanX || this.wheelPanY) {
      this.store.panBy(-this.wheelPanX, -this.wheelPanY);
      this.wheelPanX = 0;
      this.wheelPanY = 0;
    }
  }

  private newElement(type: DrawElement['type'], p: Point): DrawElement {
    const style = { ...this.store.style() };
    if (type === 'text' || type === 'bubble') style.text = '';
    return {
      id: crypto.randomUUID(),
      type,
      x: p[0],
      y: p[1],
      width: 0,
      height: 0,
      angle: 0,
      zIndex: this.store.nextZ(),
      points: type === 'freehand' ? [[0, 0]] : LINEAR.has(type) ? [[0, 0], [0, 0]] : [],
      style,
      seed: randomSeed(),
      version: 1,
    };
  }

  private resizeNew(id: string, start: Point, p: Point, shift: boolean, alt: boolean): void {
    const el = this.store.byId(id);
    if (!el) return;
    let next: DrawElement;
    if (LINEAR.has(el.type)) {
      const end = shift ? snapAngle(start, p) : p;
      next = { ...el, points: [[0, 0], [end[0] - el.x, end[1] - el.y]] };
      if (el.type === 'arrow') {
        next = withBinding(next, 'end', alt ? undefined : this.bindTarget(end, el.id, el.bindings?.start?.elementId), end);
      }
    } else {
      let end = p;
      if (shift) {
        const size = Math.max(Math.abs(p[0] - start[0]), Math.abs(p[1] - start[1]));
        end = [start[0] + Math.sign(p[0] - start[0] || 1) * size, start[1] + Math.sign(p[1] - start[1] || 1) * size];
      }
      const box = normalizeBox(start, end);
      next = { ...el, ...box };
      if (el.type === 'bubble') next.points = [defaultTail(box.width, box.height)];
    }
    this.replace(next);
  }

  private extendFreehand(id: string, p: Point): void {
    const el = this.store.byId(id);
    if (!el) return;
    const last = el.points[el.points.length - 1];
    const local: Point = [p[0] - el.x, p[1] - el.y];
    if (Math.hypot(local[0] - last[0], local[1] - last[1]) * this.store.view().zoom < 2) return;
    this.replace({ ...el, points: [...el.points, local] });
  }

  private finishCreate(id: string, clicked: boolean): void {
    const el = this.store.byId(id);
    if (!el) return this.store.endGesture();
    if (LINEAR.has(el.type) && el.type !== 'freehand') {
      if (clicked) {
        this.store.setElements(this.store.elements().filter((x) => x.id !== id));
        this.store.selectedIds.set(new Set());
      }
    } else if (el.type === 'freehand') {
      if (el.points.length === 1) this.replace({ ...el, points: [[0, 0], [0.5, 0.5]] });
    } else if (el.width < MIN_CREATE_SIZE && el.height < MIN_CREATE_SIZE) {
      const [w, h] = CLICK_SIZE[el.type] ?? [120, 80];
      const sized: DrawElement = { ...el, x: el.x - w / 2, y: el.y - h / 2, width: w, height: h };
      if (el.type === 'bubble') sized.points = [defaultTail(w, h)];
      this.replace(sized);
    }
    this.store.endGesture();
    this.store.tool.set('select');
    if (el.type === 'bubble') this.store.startEditing(el.id);
  }

  // Creation and the first edit share one gesture, so an abandoned empty text leaves no undo step.
  private createText(p: Point): void {
    const el = this.newElement('text', p);
    this.store.beginGesture();
    this.store.addElement({ ...el, y: p[1] - el.style.fontSize * 0.6 });
    this.store.startEditing(el.id);
  }

  private replace(next: DrawElement): void {
    this.replaceMany([next]);
  }

  private replaceMany(next: DrawElement[]): void {
    const byId = new Map(next.map((el) => [el.id, el]));
    this.store.setElements(this.store.elements().map((el) => byId.get(el.id) ?? el));
  }
}

// Trackpad pinches send small fractional deltas; mouse wheels send whole notches or line units.
function isWheelNotch(e: WheelEvent): boolean {
  return e.deltaMode !== WheelEvent.DOM_DELTA_PIXEL || (Number.isInteger(e.deltaY) && Math.abs(e.deltaY) >= 50);
}

function handlePos(box: Box, handle: Handle): { x: number; y: number } {
  const x = handle.includes('w') ? box.x : handle.includes('e') ? box.x + box.width : box.x + box.width / 2;
  const y = handle.includes('n') ? box.y : handle.includes('s') ? box.y + box.height : box.y + box.height / 2;
  return { x, y };
}
