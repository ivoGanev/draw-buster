import { DrawElement, FillStyle, Point } from '../core/models';
import { bubbleOutline } from './geometry';
import {
  ellipsePath,
  inkPasses,
  polygonPath,
  roughEllipse,
  roughLine,
  roughPolyline,
  seededRandom,
  smoothPath,
} from './rough';
import { BASELINE, BUBBLE_PADDING, LINE_HEIGHT, fontFamily, fontWeight, wrapText } from './text';

export interface TextSpec {
  lines: { text: string; y: number }[];
  x: number;
  anchor: 'start' | 'middle';
  family: string;
  weight: number;
  size: number;
}

export interface RenderSpec {
  id: string;
  transform: string;
  fill: string | null;
  fillPaint: string;
  pattern: { id: string; kind: FillStyle; color: string } | null;
  strokes: string[];
  strokeWidth: number;
  stroke: string;
  text: TextSpec | null;
  shadow: boolean;
}

const cache = new WeakMap<DrawElement, RenderSpec>();

export function renderElement(el: DrawElement): RenderSpec {
  let spec = cache.get(el);
  if (!spec) {
    spec = build(el);
    cache.set(el, spec);
  }
  return spec;
}

function build(el: DrawElement): RenderSpec {
  const { style } = el;
  const rand = seededRandom(el.seed);
  const passes = inkPasses(style.roughness);
  const strokes: string[] = [];
  let fill: string | null = null;
  let text: TextSpec | null = null;
  const w = el.width;
  const h = el.height;

  switch (el.type) {
    case 'rectangle': {
      const pts: Point[] = [[0, 0], [w, 0], [w, h], [0, h]];
      for (let i = 0; i < passes; i++) strokes.push(roughPolyline(pts, true, rand, style.roughness));
      fill = polygonPath(pts);
      break;
    }
    case 'diamond': {
      const pts: Point[] = [[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]];
      for (let i = 0; i < passes; i++) strokes.push(roughPolyline(pts, true, rand, style.roughness));
      fill = polygonPath(pts);
      break;
    }
    case 'ellipse': {
      for (let i = 0; i < passes; i++) strokes.push(roughEllipse(w / 2, h / 2, w / 2, h / 2, rand, style.roughness));
      fill = ellipsePath(w / 2, h / 2, w / 2, h / 2);
      break;
    }
    case 'line':
    case 'arrow': {
      for (let i = 0; i < passes; i++) strokes.push(roughPolyline(el.points, false, rand, style.roughness));
      if (el.type === 'arrow' && el.points.length >= 2) {
        strokes.push(...arrowHead(el.points, style.strokeWidth, rand, style.roughness));
      }
      break;
    }
    case 'freehand': {
      strokes.push(smoothPath(el.points));
      break;
    }
    case 'bubble': {
      const pts = bubbleOutline(w, h, el.points[0]);
      for (let i = 0; i < passes; i++) strokes.push(roughPolyline(pts, true, rand, style.roughness * 0.7));
      fill = polygonPath(pts);
      text = bubbleText(el);
      break;
    }
    case 'text': {
      text = plainText(el);
      break;
    }
  }

  const hasFill = fill !== null && style.fillStyle !== 'none';
  const pattern =
    hasFill && (style.fillStyle === 'halftone' || style.fillStyle === 'hatch')
      ? { id: `pat-${el.id}`, kind: style.fillStyle, color: style.fill }
      : null;
  const bubbleFill = el.type === 'bubble' && !hasFill;

  return {
    id: el.id,
    transform: `translate(${el.x} ${el.y})`,
    fill: hasFill || bubbleFill ? fill : null,
    fillPaint: pattern ? `url(#${pattern.id})` : bubbleFill ? '#ffffff' : style.fill,
    pattern,
    strokes,
    strokeWidth: style.strokeWidth,
    stroke: style.stroke,
    text,
    shadow: style.shadow,
  };
}

function arrowHead(points: Point[], strokeWidth: number, rand: () => number, roughness: number): string[] {
  const tip = points[points.length - 1];
  let prev = points[points.length - 2];
  for (let i = points.length - 2; i >= 0 && Math.hypot(tip[0] - prev[0], tip[1] - prev[1]) < 1; i--) {
    prev = points[i];
  }
  const len = Math.hypot(tip[0] - prev[0], tip[1] - prev[1]);
  if (len < 1) return [];
  const size = Math.min(16 + strokeWidth * 2.5, len * 0.5);
  const angle = Math.atan2(tip[1] - prev[1], tip[0] - prev[0]);
  const spread = 0.45;
  return [-spread, spread].map((s) =>
    roughLine(tip, [tip[0] - Math.cos(angle + s) * size, tip[1] - Math.sin(angle + s) * size], rand, roughness),
  );
}

function plainText(el: DrawElement): TextSpec {
  const { font, fontSize } = el.style;
  const lines = (el.style.text ?? '').split('\n');
  return {
    lines: lines.map((t, i) => ({ text: t, y: fontSize * (i * LINE_HEIGHT + BASELINE) })),
    x: 0,
    anchor: 'start',
    family: fontFamily(font),
    weight: fontWeight(font),
    size: fontSize,
  };
}

function bubbleText(el: DrawElement): TextSpec | null {
  const raw = el.style.text ?? '';
  if (!raw.trim()) return null;
  const { font, fontSize } = el.style;
  const lines = wrapText(raw, font, fontSize, Math.max(10, el.width - BUBBLE_PADDING * 2));
  const lh = fontSize * LINE_HEIGHT;
  const top = (el.height - lines.length * lh) / 2;
  return {
    lines: lines.map((t, i) => ({ text: t, y: top + i * lh + fontSize * BASELINE })),
    x: el.width / 2,
    anchor: 'middle',
    family: fontFamily(font),
    weight: fontWeight(font),
    size: fontSize,
  };
}
