import { FontKind } from '../core/models';

export const LINE_HEIGHT = 1.25;
/** Baseline offset for a line box; SVG text is positioned by baseline, not by top edge. */
export const BASELINE = 0.95;
export const BUBBLE_PADDING = 14;
export const CAPTION_GAP = 8;

let ctx: CanvasRenderingContext2D | null = null;

export function fontFamily(kind: FontKind): string {
  return kind === 'bangers' ? "Bangers, Impact, sans-serif" : "'Comic Neue', 'Comic Sans MS', sans-serif";
}

export function fontWeight(kind: FontKind): number {
  return kind === 'bangers' ? 400 : 700;
}

export function measure(text: string, kind: FontKind, size: number): number {
  ctx ??= document.createElement('canvas').getContext('2d');
  if (!ctx) return text.length * size * 0.5;
  ctx.font = `${fontWeight(kind)} ${size}px ${fontFamily(kind)}`;
  return ctx.measureText(text).width;
}

export function textBox(text: string, kind: FontKind, size: number): { width: number; height: number } {
  const lines = text.split('\n');
  const width = Math.max(size * 0.5, ...lines.map((l) => measure(l, kind, size)));
  return { width: Math.ceil(width) + 2, height: Math.ceil(lines.length * size * LINE_HEIGHT) };
}

export function wrapText(text: string, kind: FontKind, size: number, maxWidth: number): string[] {
  const out: string[] = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word;
      if (measure(candidate, kind, size) <= maxWidth || !line) {
        line = candidate;
      } else {
        out.push(line);
        line = word;
      }
      while (measure(line, kind, size) > maxWidth && line.length > 1) {
        let cut = line.length - 1;
        while (cut > 1 && measure(line.slice(0, cut), kind, size) > maxWidth) cut--;
        out.push(line.slice(0, cut));
        line = line.slice(cut);
      }
    }
    out.push(line);
  }
  return out;
}

export async function loadFonts(): Promise<void> {
  try {
    await Promise.all([
      document.fonts.load('400 16px Bangers'),
      document.fonts.load("700 16px 'Comic Neue'"),
    ]);
  } catch {
    // Fallback fonts still render; measurements are just less exact.
  }
}
