import { Point } from '../core/models';

export type Rand = () => number;

export function seededRandom(seed: number): Rand {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomSeed(): number {
  return Math.floor(Math.random() * 2 ** 31);
}

const f = (n: number) => Math.round(n * 100) / 100;
const jitter = (rand: Rand, amount: number) => (rand() - 0.5) * 2 * amount;

/** A slightly bowed cubic between two points, so straight edges look inked by hand. */
export function roughLine(a: Point, b: Point, rand: Rand, roughness: number): string {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (roughness <= 0 || len < 0.5) {
    return `M${f(a[0])} ${f(a[1])}L${f(b[0])} ${f(b[1])}`;
  }
  const end = Math.min(1.6, len * 0.06) * roughness;
  const bow = jitter(rand, Math.min(len * 0.035, 5) * roughness);
  const nx = -(b[1] - a[1]) / len;
  const ny = (b[0] - a[0]) / len;
  const ax = a[0] + jitter(rand, end);
  const ay = a[1] + jitter(rand, end);
  const bx = b[0] + jitter(rand, end);
  const by = b[1] + jitter(rand, end);
  const c1x = ax + (bx - ax) / 3 + nx * bow + jitter(rand, end * 0.5);
  const c1y = ay + (by - ay) / 3 + ny * bow + jitter(rand, end * 0.5);
  const c2x = ax + ((bx - ax) * 2) / 3 + nx * bow + jitter(rand, end * 0.5);
  const c2y = ay + ((by - ay) * 2) / 3 + ny * bow + jitter(rand, end * 0.5);
  return `M${f(ax)} ${f(ay)}C${f(c1x)} ${f(c1y)} ${f(c2x)} ${f(c2y)} ${f(bx)} ${f(by)}`;
}

export function roughCurve(a: Point, control: Point, b: Point, rand: Rand, roughness: number): string {
  if (roughness <= 0) {
    return `M${f(a[0])} ${f(a[1])}Q${f(control[0])} ${f(control[1])} ${f(b[0])} ${f(b[1])}`;
  }
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const end = Math.min(1.6, len * 0.06) * roughness;
  const bend = Math.min(len * 0.02, 4) * roughness;
  return (
    `M${f(a[0] + jitter(rand, end))} ${f(a[1] + jitter(rand, end))}` +
    `Q${f(control[0] + jitter(rand, bend))} ${f(control[1] + jitter(rand, bend))} ` +
    `${f(b[0] + jitter(rand, end))} ${f(b[1] + jitter(rand, end))}`
  );
}

export function roughPolyline(points: Point[], closed: boolean, rand: Rand, roughness: number): string {
  let d = '';
  const n = points.length;
  const segments = closed ? n : n - 1;
  for (let i = 0; i < segments; i++) {
    d += roughLine(points[i], points[(i + 1) % n], rand, roughness);
  }
  return d;
}

/** Strokes drawn twice with independent wobble give the doubled-ink look of a quick sketch. */
export function inkPasses(roughness: number): number {
  return roughness > 0 ? 2 : 1;
}

export function polygonPath(points: Point[]): string {
  return points.map((p, i) => `${i ? 'L' : 'M'}${f(p[0])} ${f(p[1])}`).join('') + 'Z';
}

export function smoothPath(points: Point[], closed = false): string {
  const n = points.length;
  if (n === 0) return '';
  if (n === 1) return `M${f(points[0][0])} ${f(points[0][1])}l0.01 0`;
  if (n === 2) return `M${f(points[0][0])} ${f(points[0][1])}L${f(points[1][0])} ${f(points[1][1])}`;
  const at = (i: number) => (closed ? points[(i + n) % n] : points[Math.max(0, Math.min(n - 1, i))]);
  let d = `M${f(points[0][0])} ${f(points[0][1])}`;
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += `C${f(c1x)} ${f(c1y)} ${f(c2x)} ${f(c2y)} ${f(p2[0])} ${f(p2[1])}`;
  }
  return closed ? d + 'Z' : d;
}

export function roughEllipse(cx: number, cy: number, rx: number, ry: number, rand: Rand, roughness: number): string {
  const perimeter = Math.PI * (Math.abs(rx) + Math.abs(ry));
  const count = Math.max(10, Math.min(40, Math.round(perimeter / 22)));
  if (roughness <= 0) {
    return ellipsePath(cx, cy, rx, ry);
  }
  const start = rand() * Math.PI * 2;
  const overshoot = (0.15 + rand() * 0.25) * roughness;
  const sweep = Math.PI * 2 + overshoot;
  const wobble = Math.min(Math.abs(rx), Math.abs(ry)) * 0.04 * roughness + roughness;
  const pts: Point[] = [];
  for (let i = 0; i <= count; i++) {
    const t = start + (sweep * i) / count;
    const r = 1 + jitter(rand, 0.02 * roughness);
    pts.push([cx + Math.cos(t) * rx * r + jitter(rand, wobble * 0.3), cy + Math.sin(t) * ry * r + jitter(rand, wobble * 0.3)]);
  }
  return smoothPath(pts);
}

export function ellipsePath(cx: number, cy: number, rx: number, ry: number): string {
  rx = Math.abs(rx);
  ry = Math.abs(ry);
  return `M${f(cx - rx)} ${f(cy)}A${f(rx)} ${f(ry)} 0 1 0 ${f(cx + rx)} ${f(cy)}A${f(rx)} ${f(ry)} 0 1 0 ${f(cx - rx)} ${f(cy)}Z`;
}
