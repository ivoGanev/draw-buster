import { Component, OnDestroy, OnInit, inject, input, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CanvasComponent } from '../../editor/canvas';
import { EditorStore, SaveState } from '../../editor/editor.store';
import { exportPng, exportSvg, fileName } from '../../editor/export';
import { IconPanelComponent } from '../../editor/icon-panel';
import { StylePanelComponent } from '../../editor/style-panel';
import { loadFonts } from '../../editor/text';
import { TOOLS, TOOL_BY_KEY } from '../../editor/tools';

const SAVE_LABELS: Record<SaveState, string> = {
  saved: 'Saved',
  dirty: 'Unsaved',
  saving: 'Saving…',
  error: 'Save failed, retrying',
};

@Component({
  selector: 'app-editor',
  imports: [RouterLink, CanvasComponent, StylePanelComponent, IconPanelComponent],
  providers: [EditorStore],
  templateUrl: './editor.html',
  styleUrl: './editor.scss',
  host: {
    '(document:keydown)': 'onKeyDown($event)',
    '(document:keyup)': 'onKeyUp($event)',
    '(window:pagehide)': 'store.flushOnUnload()',
    '(window:blur)': 'canvas().panKey.set(false)',
  },
})
export class EditorPage implements OnInit, OnDestroy {
  readonly id = input.required<string>();
  protected readonly store = inject(EditorStore);
  protected readonly canvas = viewChild.required(CanvasComponent);
  protected readonly tools = TOOLS;
  protected readonly saveLabels = SAVE_LABELS;
  protected readonly exporting = signal(false);
  protected readonly iconsOpen = signal(false);
  protected readonly notice = signal('');
  private noticeTimer: ReturnType<typeof setTimeout> | undefined;

  async ngOnInit(): Promise<void> {
    await loadFonts();
    this.store.load(this.id());
  }

  ngOnDestroy(): void {
    this.store.flush();
  }

  protected zoomBy(factor: number): void {
    this.store.zoomBy(factor, { x: innerWidth / 2, y: innerHeight / 2 });
  }

  protected resetZoom(): void {
    this.store.zoomTo(1, { x: innerWidth / 2, y: innerHeight / 2 });
  }

  protected fit(): void {
    this.store.zoomToFit(innerWidth, innerHeight);
  }

  protected async export(format: 'png' | 'svg'): Promise<void> {
    if (this.exporting()) return;
    this.store.stopEditing();
    this.exporting.set(true);
    try {
      const content = this.canvas().content().nativeElement;
      const name = fileName(this.store.title());
      const run = format === 'png' ? exportPng : exportSvg;
      const ok = await run(content, this.store.elements(), name);
      if (!ok) this.flash('Nothing to export yet. Draw something!');
    } catch {
      this.flash('Export failed.');
    } finally {
      this.exporting.set(false);
    }
  }

  private flash(message: string): void {
    this.notice.set(message);
    clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => this.notice.set(''), 3000);
  }

  protected onTitleKey(e: KeyboardEvent, input: HTMLInputElement): void {
    if (e.key === 'Enter') input.blur();
    if (e.key === 'Escape') {
      input.value = this.store.title();
      input.blur();
    }
  }

  protected onKeyDown(e: KeyboardEvent): void {
    if (isTyping(e)) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();

    if (e.key === ' ') {
      e.preventDefault();
      this.canvas().panKey.set(true);
      return;
    }
    if (mod && (key === '=' || key === '+')) {
      e.preventDefault();
      this.zoomBy(1.2);
    } else if (mod && key === '-') {
      e.preventDefault();
      this.zoomBy(1 / 1.2);
    } else if (mod && key === '0') {
      e.preventDefault();
      this.resetZoom();
    } else if (mod && key === 'z') {
      e.preventDefault();
      if (e.shiftKey) this.store.redo();
      else this.store.undo();
    } else if (mod && key === 'y') {
      e.preventDefault();
      this.store.redo();
    } else if (mod && key === 'a') {
      e.preventDefault();
      this.store.tool.set('select');
      this.store.selectAll();
    } else if (mod && key === 'd') {
      e.preventDefault();
      this.store.duplicateSelected();
    } else if (mod && key === 'c') {
      this.store.copySelected();
    } else if (mod && key === 'x') {
      this.store.cutSelected();
    } else if (mod && key === 'v') {
      this.store.paste();
    } else if (mod && key === ']') {
      e.preventDefault();
      this.store.bringToFront();
    } else if (mod && key === '[') {
      e.preventDefault();
      this.store.sendToBack();
    } else if (e.shiftKey && e.code === 'Digit1') {
      this.fit();
    } else if (e.key === 'Enter' && this.store.selected().length === 1) {
      e.preventDefault();
      this.store.startEditing(this.store.selected()[0].id);
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      this.store.deleteSelected();
    } else if (e.key === 'Escape') {
      this.store.selectedIds.set(new Set());
      this.store.tool.set('select');
    } else if (e.key.startsWith('Arrow') && this.store.selectedIds().size) {
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
      const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
      this.store.nudge(dx, dy);
    } else if (mod && e.key === "'") {
      e.preventDefault();
      this.store.toggleGrid();
    } else if (!mod && !e.altKey && key === 'i') {
      this.iconsOpen.update((open) => !open);
    } else if (!mod && !e.altKey && TOOL_BY_KEY.has(key)) {
      this.store.tool.set(TOOL_BY_KEY.get(key)!);
    }
  }

  protected onKeyUp(e: KeyboardEvent): void {
    if (e.key === ' ') this.canvas().panKey.set(false);
  }
}

function isTyping(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
}
