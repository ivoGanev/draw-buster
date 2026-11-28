import { Component, computed, inject, output, signal } from '@angular/core';
import { DrawElement } from '../core/models';
import { DEFAULT_STYLE, EditorStore } from './editor.store';
import { ICONS, ICON_GROUPS, IconDef } from './icons';
import { RenderSpec, renderElement } from './render';

export const ICON_DRAG_TYPE = 'application/x-drawbuster-icon';
const CASCADE = 18;

interface Tile {
  icon: IconDef;
  preview: RenderSpec;
}

let tiles: Tile[] | null = null;

function previewTiles(): Tile[] {
  tiles ??= ICONS.map((icon, i) => {
    const el: DrawElement = {
      id: `preview-${icon.id}`,
      type: 'icon',
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      angle: 0,
      zIndex: 0,
      points: [],
      style: { ...DEFAULT_STYLE, strokeWidth: 4.5, fillStyle: 'solid', fill: '#ffffff', icon: icon.id },
      seed: 1000 + i,
      version: 1,
    };
    return { icon, preview: renderElement(el) };
  });
  return tiles;
}

@Component({
  selector: 'app-icon-panel',
  templateUrl: './icon-panel.html',
  styleUrl: './icon-panel.scss',
})
export class IconPanelComponent {
  private readonly store = inject(EditorStore);
  readonly closed = output<void>();

  protected readonly query = signal('');
  private placed = 0;

  protected readonly groups = computed(() => {
    const q = this.query().trim().toLowerCase();
    const all = previewTiles();
    const match = (t: Tile) =>
      !q || t.icon.label.toLowerCase().includes(q) || t.icon.keywords.includes(q) || t.icon.group.toLowerCase().includes(q);
    return ICON_GROUPS.map((group) => ({ group, tiles: all.filter((t) => t.icon.group === group && match(t)) })).filter(
      (g) => g.tiles.length,
    );
  });

  protected add(id: string): void {
    const offset = (this.placed++ % 6) * CASCADE;
    const [x, y] = this.store.screenToScene(innerWidth / 2, innerHeight / 2);
    this.store.addIcon(id, [x + offset, y + offset]);
  }

  protected onDragStart(e: DragEvent, id: string): void {
    e.dataTransfer?.setData(ICON_DRAG_TYPE, id);
    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copy';
  }

  protected onSearchKey(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      if (this.query()) this.query.set('');
      else this.closed.emit();
    } else if (e.key === 'Enter') {
      const first = this.groups()[0]?.tiles[0];
      if (first) this.add(first.icon.id);
    }
  }
}
