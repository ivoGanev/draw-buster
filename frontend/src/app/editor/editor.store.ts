import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { ApiService } from '../core/api.service';
import { DrawElement, ElementStyle, ElementType, Point } from '../core/models';
import { detachFrom, remapBindings, resolveBindings } from './binding';
import { unionBounds } from './geometry';
import { randomSeed } from './rough';
import { BUBBLE_PADDING, LINE_HEIGHT, textBox, wrapText } from './text';

export type Tool = 'select' | 'hand' | ElementType;
export type SaveState = 'saved' | 'dirty' | 'saving' | 'error';

export interface View {
  x: number;
  y: number;
  zoom: number;
}

export const DEFAULT_STYLE: ElementStyle = {
  stroke: '#141414',
  fill: '#ffd23f',
  fillStyle: 'none',
  strokeWidth: 3,
  roughness: 1,
  shadow: false,
  font: 'bangers',
  fontSize: 28,
};

const SAVE_DEBOUNCE_MS = 300;
const SAVE_RETRY_MS = 3000;
const MAX_HISTORY = 200;
const PASTE_OFFSET = 20;
const ICON_SIZE = 90;
const ICON_CAPTION_SIZE = 22;
export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 8;
const ZOOM_ANIMATION_MS = 120;
const ZOOM_SNAP = 0.04;
const GRID_PREF_KEY = 'drawbuster.grid';

interface ZoomAnimation {
  from: View;
  to: View;
  anchor: { x: number; y: number } | null;
  start: number;
  frame: number;
}

const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
const easeOut = (t: number) => 1 - (1 - t) ** 3;

function sameElements(a: readonly DrawElement[], b: readonly DrawElement[]): boolean {
  return a.length === b.length && a.every((el, i) => el === b[i]);
}

@Injectable()
export class EditorStore {
  private readonly api = inject(ApiService);

  readonly boardId = signal<string | null>(null);
  readonly title = signal('');
  readonly loaded = signal(false);
  readonly loadError = signal('');

  readonly elements = signal<readonly DrawElement[]>([]);
  readonly selectedIds = signal<ReadonlySet<string>>(new Set());
  readonly tool = signal<Tool>('select');
  readonly style = signal<ElementStyle>(DEFAULT_STYLE);
  readonly view = signal<View>({ x: 0, y: 0, zoom: 1 });
  readonly editingId = signal<string | null>(null);
  readonly saveState = signal<SaveState>('saved');
  readonly showGrid = signal(readGridPref());

  readonly selected = computed(() => {
    const ids = this.selectedIds();
    return this.elements().filter((el) => ids.has(el.id));
  });

  private undoStack: (readonly DrawElement[])[] = [];
  private redoStack: (readonly DrawElement[])[] = [];
  readonly canUndo = signal(false);
  readonly canRedo = signal(false);
  private gestureStart: readonly DrawElement[] | null = null;
  private clipboard: readonly DrawElement[] = [];
  private zoomAnimation: ZoomAnimation | null = null;

  private saved = new Map<string, string>();
  private readonly serialized = new WeakMap<DrawElement, string>();
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private saving = false;

  constructor() {
    effect(() => {
      this.elements();
      untracked(() => this.scheduleSave());
    });
  }

  load(boardId: string): void {
    this.boardId.set(boardId);
    this.api.getBoard(boardId).subscribe({
      next: (board) => {
        this.title.set(board.title);
        const els = [...board.elements].sort((a, b) => a.zIndex - b.zIndex);
        this.saved = new Map(els.map((el) => [el.id, this.json(el)]));
        this.elements.set(els);
        this.loaded.set(true);
      },
      error: () => this.loadError.set('This board could not be loaded.'),
    });
  }

  rename(title: string): void {
    const id = this.boardId();
    title = title.trim();
    if (!id || !title || title === this.title()) return;
    const previous = this.title();
    this.title.set(title);
    this.api.renameBoard(id, title).subscribe({ error: () => this.title.set(previous) });
  }

  byId(id: string): DrawElement | undefined {
    return this.elements().find((el) => el.id === id);
  }

  nextZ(): number {
    const els = this.elements();
    return els.length ? els[els.length - 1].zIndex + 1 : 0;
  }

  /** Changes made between begin and end become a single undo step. */
  beginGesture(): void {
    this.gestureStart ??= this.elements();
  }

  endGesture(): void {
    const start = this.gestureStart;
    this.gestureStart = null;
    if (start && !sameElements(start, this.elements())) this.pushUndo(start);
  }

  /** Writes without recording history; wrap in begin/endGesture or use commit(). */
  setElements(next: readonly DrawElement[]): void {
    this.elements.set(resolveBindings(next));
  }

  commit(next: readonly DrawElement[]): void {
    next = resolveBindings(next);
    if (sameElements(next, this.elements())) return;
    if (!this.gestureStart) this.pushUndo(this.elements());
    this.elements.set(next);
  }

  updateElements(ids: ReadonlySet<string>, fn: (el: DrawElement) => DrawElement, record = true): void {
    const next = this.elements().map((el) => (ids.has(el.id) ? bump(fn(el), el) : el));
    if (record) this.commit(next);
    else this.setElements(next);
  }

  addElement(el: DrawElement): void {
    this.setElements([...this.elements(), el]);
  }

  deleteSelected(): void {
    const ids = this.selectedIds();
    if (!ids.size) return;
    this.commit(this.elements().filter((el) => !ids.has(el.id)));
    this.selectedIds.set(new Set());
  }

  startEditing(id: string): void {
    const el = this.byId(id);
    if (!el || (el.type !== 'text' && el.type !== 'bubble' && el.type !== 'icon')) return;
    this.stopEditing();
    this.beginGesture();
    this.tool.set('select');
    this.selectedIds.set(new Set([id]));
    this.editingId.set(id);
  }

  stopEditing(): void {
    const id = this.editingId();
    if (!id) return;
    this.editingId.set(null);
    const el = this.byId(id);
    if (el?.type === 'text' && !el.style.text?.trim()) {
      this.setElements(this.elements().filter((x) => x.id !== id));
      this.selectedIds.set(new Set());
    }
    this.endGesture();
  }

  screenToScene(x: number, y: number): Point {
    const v = this.view();
    return [(x - v.x) / v.zoom, (y - v.y) / v.zoom];
  }

  addIcon(icon: string, center: Point): void {
    const style = this.style();
    const el: DrawElement = {
      id: crypto.randomUUID(),
      type: 'icon',
      x: center[0] - ICON_SIZE / 2,
      y: center[1] - ICON_SIZE / 2,
      width: ICON_SIZE,
      height: ICON_SIZE,
      angle: 0,
      zIndex: this.nextZ(),
      points: [],
      style: { ...style, fontSize: Math.min(style.fontSize, ICON_CAPTION_SIZE), icon, text: '' },
      seed: randomSeed(),
      version: 1,
    };
    this.beginGesture();
    this.addElement(el);
    this.startEditing(el.id);
  }

  setText(id: string, text: string): void {
    this.updateElements(new Set([id]), (el) => withText(el, text), false);
  }

  applyStyle(patch: Partial<ElementStyle>): void {
    const rest = { ...patch };
    delete rest.text;
    this.style.update((s) => ({ ...s, ...rest }));
    const ids = this.selectedIds();
    if (ids.size) this.updateElements(ids, (el) => withText({ ...el, style: { ...el.style, ...rest } }, el.style.text ?? ''));
  }

  zoomToFit(viewportWidth: number, viewportHeight: number): void {
    const box = unionBounds(this.elements(), true);
    if (!box) {
      this.animateTo({ x: 0, y: 0, zoom: 1 }, null);
      return;
    }
    const pad = 80;
    const zoom = clampZoom(
      Math.min((viewportWidth - pad * 2) / (box.width || 1), (viewportHeight - pad * 2) / (box.height || 1), 2),
    );
    this.animateTo(
      {
        zoom,
        x: viewportWidth / 2 - (box.x + box.width / 2) * zoom,
        y: viewportHeight / 2 - (box.y + box.height / 2) * zoom,
      },
      null,
    );
  }

  selectAll(): void {
    this.selectedIds.set(new Set(this.elements().map((el) => el.id)));
  }

  copySelected(): void {
    this.clipboard = this.selected();
  }

  cutSelected(): void {
    this.copySelected();
    this.deleteSelected();
  }

  paste(): void {
    if (!this.clipboard.length) return;
    this.clipboard = this.insertClones(this.clipboard);
  }

  duplicateSelected(): void {
    this.insertClones(this.selected());
  }

  nudge(dx: number, dy: number): void {
    const ids = this.selectedIds();
    this.updateElements(ids, (el) => detachFrom({ ...el, x: el.x + dx, y: el.y + dy }, ids));
  }

  bringToFront(): void {
    const ids = this.selectedIds();
    if (!ids.size) return;
    let z = this.nextZ();
    const others = this.elements().filter((el) => !ids.has(el.id));
    const moved = this.selected().map((el) => ({ ...el, zIndex: z++, version: el.version + 1 }));
    this.commit([...others, ...moved]);
  }

  sendToBack(): void {
    const ids = this.selectedIds();
    const els = this.elements();
    if (!ids.size || !els.length) return;
    const sel = this.selected();
    let z = els[0].zIndex - sel.length;
    const moved = sel.map((el) => ({ ...el, zIndex: z++, version: el.version + 1 }));
    this.commit([...moved, ...els.filter((el) => !ids.has(el.id))]);
  }

  undo(): void {
    const prev = this.undoStack.pop();
    if (!prev) return;
    this.redoStack.push(this.elements());
    this.restore(prev);
  }

  redo(): void {
    const next = this.redoStack.pop();
    if (!next) return;
    this.undoStack.push(this.elements());
    this.restore(next);
  }

  /** Immediate zoom, for pinch gestures that should track the fingers without lag. */
  setZoom(zoom: number, anchor: { x: number; y: number }): void {
    this.stopZoomAnimation();
    this.view.set(zoomedView(this.view(), clampZoom(zoom), anchor));
  }

  /** Animated zoom step; consecutive steps build on the pending target rather than the current frame. */
  zoomBy(factor: number, anchor: { x: number; y: number }): void {
    const base = this.zoomAnimation?.to ?? this.view();
    let zoom = clampZoom(base.zoom * factor);
    if (base.zoom !== 1 && Math.abs(zoom - 1) < ZOOM_SNAP) zoom = 1;
    this.animateTo(zoomedView(base, zoom, anchor), anchor);
  }

  zoomTo(zoom: number, anchor: { x: number; y: number }): void {
    const base = this.zoomAnimation?.to ?? this.view();
    this.animateTo(zoomedView(base, clampZoom(zoom), anchor), anchor);
  }

  panBy(dx: number, dy: number): void {
    this.stopZoomAnimation();
    this.view.update((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
  }

  toggleGrid(): void {
    const next = !this.showGrid();
    this.showGrid.set(next);
    try {
      localStorage.setItem(GRID_PREF_KEY, next ? '1' : '0');
    } catch {
      // Storage can be unavailable (private mode, quota); the toggle still works for this session.
    }
  }

  stopZoomAnimation(): void {
    if (this.zoomAnimation) cancelAnimationFrame(this.zoomAnimation.frame);
    this.zoomAnimation = null;
  }

  private animateTo(to: View, anchor: { x: number; y: number } | null): void {
    this.stopZoomAnimation();
    const anim: ZoomAnimation = { from: this.view(), to, anchor, start: performance.now(), frame: 0 };
    this.zoomAnimation = anim;
    const step = (now: number) => {
      if (this.zoomAnimation !== anim) return;
      const t = Math.min(1, (now - anim.start) / ZOOM_ANIMATION_MS);
      this.view.set(interpolateView(anim, easeOut(t)));
      if (t < 1) anim.frame = requestAnimationFrame(step);
      else this.zoomAnimation = null;
    };
    anim.frame = requestAnimationFrame(step);
  }

  flush(): void {
    clearTimeout(this.saveTimer);
    this.save();
  }

  /** Best-effort save that survives page unload; keepalive bodies are capped by the browser. */
  flushOnUnload(): void {
    const id = this.boardId();
    const diff = this.diff();
    if (!id || (!diff.upsert.length && !diff.delete.length)) return;
    fetch(`/api/boards/${id}/elements`, {
      method: 'PUT',
      keepalive: true,
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ upsert: diff.upsert, delete: diff.delete }),
    }).catch(() => undefined);
  }

  private insertClones(source: readonly DrawElement[]): DrawElement[] {
    if (!source.length) return [];
    let z = this.nextZ();
    const ids = new Map(source.map((el) => [el.id, crypto.randomUUID()]));
    const clones = source.map((el) =>
      remapBindings(
        { ...el, id: ids.get(el.id)!, x: el.x + PASTE_OFFSET, y: el.y + PASTE_OFFSET, zIndex: z++, version: 1 },
        ids,
      ),
    );
    this.commit([...this.elements(), ...clones]);
    this.selectedIds.set(new Set(clones.map((el) => el.id)));
    return clones;
  }

  private restore(snapshot: readonly DrawElement[]): void {
    this.gestureStart = null;
    this.elements.set(snapshot);
    const present = new Set(snapshot.map((el) => el.id));
    this.selectedIds.update((ids) => new Set([...ids].filter((id) => present.has(id))));
    this.editingId.set(null);
    this.syncHistoryFlags();
  }

  private pushUndo(snapshot: readonly DrawElement[]): void {
    this.undoStack.push(snapshot);
    if (this.undoStack.length > MAX_HISTORY) this.undoStack.shift();
    this.redoStack = [];
    this.syncHistoryFlags();
  }

  private syncHistoryFlags(): void {
    this.canUndo.set(this.undoStack.length > 0);
    this.canRedo.set(this.redoStack.length > 0);
  }

  private json(el: DrawElement): string {
    let s = this.serialized.get(el);
    if (s === undefined) {
      s = JSON.stringify(el);
      this.serialized.set(el, s);
    }
    return s;
  }

  private diff(): { upsert: DrawElement[]; delete: string[]; snapshot: Map<string, string> } {
    const snapshot = new Map<string, string>();
    const upsert: DrawElement[] = [];
    for (const el of this.elements()) {
      const s = this.json(el);
      snapshot.set(el.id, s);
      if (this.saved.get(el.id) !== s) upsert.push(el);
    }
    const del = [...this.saved.keys()].filter((id) => !snapshot.has(id));
    return { upsert, delete: del, snapshot };
  }

  private scheduleSave(): void {
    if (!this.loaded()) return;
    if (this.saveState() !== 'error') this.saveState.set(this.saving ? 'saving' : 'dirty');
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.save(), SAVE_DEBOUNCE_MS);
  }

  private save(): void {
    const id = this.boardId();
    if (!id || !this.loaded() || this.saving) return;
    const { upsert, delete: del, snapshot } = this.diff();
    if (!upsert.length && !del.length) {
      this.saveState.set('saved');
      return;
    }
    this.saving = true;
    this.saveState.set('saving');
    this.api.saveElements(id, upsert, del).subscribe({
      next: () => {
        this.saving = false;
        this.saved = snapshot;
        this.save();
      },
      error: () => {
        this.saving = false;
        this.saveState.set('error');
        clearTimeout(this.saveTimer);
        this.saveTimer = setTimeout(() => this.save(), SAVE_RETRY_MS);
      },
    });
  }
}

function readGridPref(): boolean {
  try {
    return localStorage.getItem(GRID_PREF_KEY) === '1';
  } catch {
    return false;
  }
}

function zoomedView(v: View, zoom: number, anchor: { x: number; y: number }): View {
  return {
    zoom,
    x: anchor.x - ((anchor.x - v.x) * zoom) / v.zoom,
    y: anchor.y - ((anchor.y - v.y) * zoom) / v.zoom,
  };
}

// Zoom interpolates geometrically so each frame scales by the same ratio. With an anchor, the scene
// point under it stays put; any offset left from an interrupted animation fades out as it goes.
function interpolateView({ from, to, anchor }: ZoomAnimation, t: number): View {
  const zoom = from.zoom * (to.zoom / from.zoom) ** t;
  if (!anchor) {
    return { zoom, x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
  }
  const sx = (anchor.x - to.x) / to.zoom;
  const sy = (anchor.y - to.y) / to.zoom;
  const driftX = from.x - (anchor.x - sx * from.zoom);
  const driftY = from.y - (anchor.y - sy * from.zoom);
  return { zoom, x: anchor.x - sx * zoom + driftX * (1 - t), y: anchor.y - sy * zoom + driftY * (1 - t) };
}

function withText(el: DrawElement, text: string): DrawElement {
  if (el.type !== 'text' && el.type !== 'bubble' && el.type !== 'icon') return el;
  const style = { ...el.style, text };
  if (el.type === 'text') {
    return { ...el, style, ...textBox(text, style.font, style.fontSize) };
  }
  if (el.type === 'bubble') {
    const lines = wrapText(text, style.font, style.fontSize, Math.max(10, el.width - BUBBLE_PADDING * 2));
    const needed = Math.ceil(lines.length * style.fontSize * LINE_HEIGHT + BUBBLE_PADDING * 2);
    if (needed > el.height) {
      const grow = needed - el.height;
      const points = el.points.map(([x, y]) => [x, y > el.height ? y + grow : y] as [number, number]);
      return { ...el, style, height: needed, points };
    }
  }
  return { ...el, style };
}

function bump(next: DrawElement, prev: DrawElement): DrawElement {
  return next === prev ? next : { ...next, version: prev.version + 1 };
}
