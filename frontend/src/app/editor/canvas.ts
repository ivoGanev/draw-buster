import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { DrawElement, Point } from '../core/models';
import { EditorStore } from './editor.store';
import { LINEAR, defaultTail, normalizeBox, snapAngle } from './geometry';
import { renderElement } from './render';
import { randomSeed } from './rough';

type Drag =
  | { kind: 'pan'; startX: number; startY: number; viewX: number; viewY: number }
  | { kind: 'create'; id: string; start: Point }
  | { kind: 'freehand'; id: string };

const MIN_CREATE_SIZE = 4;
const CLICK_SIZE: Partial<Record<DrawElement['type'], [number, number]>> = {
  rectangle: [160, 100],
  ellipse: [140, 100],
  diamond: [140, 110],
  bubble: [200, 110],
};

@Component({
  selector: 'app-canvas',
  templateUrl: './canvas.html',
  styleUrl: './canvas.scss',
})
export class CanvasComponent {
  protected readonly store = inject(EditorStore);
  private readonly svg = viewChild.required<ElementRef<SVGSVGElement>>('svg');

  readonly panKey = signal(false);
  private drag: Drag | null = null;
  protected readonly dragging = signal<Drag['kind'] | null>(null);

  protected readonly specs = computed(() => this.store.elements().map(renderElement));
  protected readonly patterns = computed(() => this.specs().flatMap((s) => (s.pattern ? [s.pattern] : [])));
  protected readonly transform = computed(() => {
    const v = this.store.view();
    return `translate(${v.x} ${v.y}) scale(${v.zoom})`;
  });
  protected readonly gridSize = computed(() => `${24 * this.store.view().zoom}px`);
  protected readonly gridPosition = computed(() => {
    const v = this.store.view();
    return `${v.x}px ${v.y}px`;
  });
  protected readonly cursor = computed(() => {
    const d = this.dragging();
    if (d === 'pan') return 'grabbing';
    const tool = this.store.tool();
    if (this.panKey() || tool === 'hand') return 'grab';
    if (tool === 'select') return 'default';
    if (tool === 'text') return 'text';
    return 'crosshair';
  });

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const el = this.svg().nativeElement;
      const onWheel = (e: WheelEvent) => this.onWheel(e);
      // Registered manually: preventing browser zoom on ctrl+wheel needs a non-passive listener.
      el.addEventListener('wheel', onWheel, { passive: false });
      destroyRef.onDestroy(() => el.removeEventListener('wheel', onWheel));
    });
  }

  toScene(e: { clientX: number; clientY: number }): Point {
    const rect = this.svg().nativeElement.getBoundingClientRect();
    const v = this.store.view();
    return [(e.clientX - rect.left - v.x) / v.zoom, (e.clientY - rect.top - v.y) / v.zoom];
  }

  protected onPointerDown(e: PointerEvent): void {
    const tool = this.store.tool();
    if (e.button === 1 || (e.button === 0 && (this.panKey() || tool === 'hand'))) {
      e.preventDefault();
      this.startDrag(e, { kind: 'pan', startX: e.clientX, startY: e.clientY, viewX: this.store.view().x, viewY: this.store.view().y });
      return;
    }
    if (e.button !== 0) return;
    const p = this.toScene(e);
    if (tool === 'select' || tool === 'hand') return;
    if (tool === 'text') {
      e.preventDefault();
      this.createText(p);
      return;
    }
    e.preventDefault();
    this.store.beginGesture();
    const el = this.newElement(tool, p);
    this.store.addElement(el);
    this.store.selectedIds.set(new Set([el.id]));
    this.startDrag(e, tool === 'freehand' ? { kind: 'freehand', id: el.id } : { kind: 'create', id: el.id, start: p });
  }

  protected onPointerMove(e: PointerEvent): void {
    const drag = this.drag;
    if (!drag) return;
    if (drag.kind === 'pan') {
      this.store.view.update((v) => ({ ...v, x: drag.viewX + e.clientX - drag.startX, y: drag.viewY + e.clientY - drag.startY }));
      return;
    }
    const p = this.toScene(e);
    if (drag.kind === 'create') this.resizeNew(drag.id, drag.start, p, e.shiftKey);
    else if (drag.kind === 'freehand') this.extendFreehand(drag.id, p);
  }

  protected onPointerUp(e: PointerEvent): void {
    const drag = this.drag;
    if (!drag) return;
    this.drag = null;
    this.dragging.set(null);
    this.svg().nativeElement.releasePointerCapture?.(e.pointerId);
    if (drag.kind === 'create' || drag.kind === 'freehand') this.finishCreate(drag.id);
  }

  private startDrag(e: PointerEvent, drag: Drag): void {
    this.drag = drag;
    this.dragging.set(drag.kind);
    this.svg().nativeElement.setPointerCapture?.(e.pointerId);
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    const rect = this.svg().nativeElement.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey) {
      const factor = Math.exp(-e.deltaY * 0.01);
      this.store.setZoom(this.store.view().zoom * factor, { x: e.clientX - rect.left, y: e.clientY - rect.top });
    } else {
      const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
      const dy = e.shiftKey && !e.deltaX ? 0 : e.deltaY;
      this.store.view.update((v) => ({ ...v, x: v.x - dx, y: v.y - dy }));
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

  private resizeNew(id: string, start: Point, p: Point, shift: boolean): void {
    const el = this.store.byId(id);
    if (!el) return;
    let next: DrawElement;
    if (LINEAR.has(el.type)) {
      const end = shift ? snapAngle(start, p) : p;
      next = { ...el, points: [[0, 0], [end[0] - el.x, end[1] - el.y]] };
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

  private finishCreate(id: string): void {
    const el = this.store.byId(id);
    if (!el) return this.store.endGesture();
    if (LINEAR.has(el.type) && el.type !== 'freehand') {
      const [, end] = el.points;
      if (Math.hypot(end[0], end[1]) < MIN_CREATE_SIZE) {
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
  }

  private createText(p: Point): void {
    const el = this.newElement('text', p);
    this.store.beginGesture();
    this.store.addElement({ ...el, y: p[1] - el.style.fontSize * 0.6 });
    this.store.endGesture();
    this.store.selectedIds.set(new Set([el.id]));
    this.store.tool.set('select');
  }

  private replace(next: DrawElement): void {
    this.store.setElements(this.store.elements().map((el) => (el.id === next.id ? next : el)));
  }
}
