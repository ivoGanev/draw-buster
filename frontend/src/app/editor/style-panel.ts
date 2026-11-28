import { Component, computed, inject } from '@angular/core';
import { ElementStyle, ElementType, FillStyle, FontKind } from '../core/models';
import { EditorStore } from './editor.store';

const CLOSED: ReadonlySet<ElementType> = new Set(['rectangle', 'ellipse', 'diamond', 'bubble', 'icon']);
const TEXTUAL: ReadonlySet<ElementType> = new Set(['text', 'bubble', 'icon']);

@Component({
  selector: 'app-style-panel',
  templateUrl: './style-panel.html',
  styleUrl: './style-panel.scss',
})
export class StylePanelComponent {
  protected readonly store = inject(EditorStore);

  protected readonly strokes = ['#141414', '#ee4035', '#2f7fe0', '#45b36b', '#f39c12', '#8e44ad', '#ffffff'];
  protected readonly fills = ['#ffd23f', '#ff7aa8', '#3bc4d8', '#45b36b', '#ee4035', '#ffffff', '#141414'];
  protected readonly fillStyles: { id: FillStyle; label: string }[] = [
    { id: 'none', label: 'None' },
    { id: 'solid', label: 'Solid' },
    { id: 'halftone', label: 'Dots' },
    { id: 'hatch', label: 'Hatch' },
  ];
  protected readonly widths = [
    { value: 2, label: 'Thin' },
    { value: 3, label: 'Bold' },
    { value: 6, label: 'Heavy' },
  ];
  protected readonly roughness = [
    { value: 0, label: 'Clean' },
    { value: 1, label: 'Sketchy' },
    { value: 2.5, label: 'Wild' },
  ];
  protected readonly fonts: { id: FontKind; label: string }[] = [
    { id: 'bangers', label: 'Bangers' },
    { id: 'comic', label: 'Comic' },
  ];
  protected readonly sizes = [
    { value: 18, label: 'S' },
    { value: 28, label: 'M' },
    { value: 40, label: 'L' },
    { value: 64, label: 'XL' },
  ];

  private readonly types = computed<ReadonlySet<ElementType>>(() => {
    const sel = this.store.selected();
    if (sel.length) return new Set(sel.map((el) => el.type));
    const tool = this.store.tool();
    return tool === 'select' || tool === 'hand' ? new Set() : new Set([tool]);
  });

  protected readonly visible = computed(() => this.types().size > 0 && !this.store.editingId());
  protected readonly hasSelection = computed(() => this.store.selected().length > 0);
  protected readonly active = computed<ElementStyle>(() => this.store.selected()[0]?.style ?? this.store.style());
  protected readonly showFill = computed(() => [...this.types()].some((t) => CLOSED.has(t)));
  protected readonly showText = computed(() => [...this.types()].some((t) => TEXTUAL.has(t)));
  protected readonly showLine = computed(() => [...this.types()].some((t) => t !== 'text'));
  protected readonly showRoughness = computed(() => [...this.types()].some((t) => t !== 'text' && t !== 'freehand'));

  protected set(patch: Partial<ElementStyle>): void {
    this.store.applyStyle(patch);
  }
}
