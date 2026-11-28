import { Point } from '../core/models';

/** Icon geometry lives on a 100x100 grid and is scaled to the element box when rendered. */
export type Prim =
  | { k: 'poly'; pts: Point[]; closed: boolean; fill: boolean }
  | { k: 'ellipse'; cx: number; cy: number; rx: number; ry: number; fill: boolean }
  | { k: 'cylinder'; x: number; y: number; w: number; h: number };

export interface IconDef {
  id: string;
  label: string;
  group: string;
  keywords: string;
  prims: Prim[];
}

const rad = (deg: number) => (deg * Math.PI) / 180;

function arcPoints(cx: number, cy: number, rx: number, ry: number, from: number, to: number, steps = 12): Point[] {
  const pts: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = rad(from + ((to - from) * i) / steps);
    pts.push([cx + Math.cos(t) * rx, cy + Math.sin(t) * ry]);
  }
  return pts;
}

function roundRectPoints(x: number, y: number, w: number, h: number, r: number): Point[] {
  r = Math.min(r, w / 2, h / 2);
  if (r <= 0) return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  return [
    ...arcPoints(x + w - r, y + r, r, r, -90, 0, 3),
    ...arcPoints(x + w - r, y + h - r, r, r, 0, 90, 3),
    ...arcPoints(x + r, y + h - r, r, r, 90, 180, 3),
    ...arcPoints(x + r, y + r, r, r, 180, 270, 3),
  ];
}

const R = (x: number, y: number, w: number, h: number, r = 0, fill = true): Prim => ({
  k: 'poly',
  pts: roundRectPoints(x, y, w, h, r),
  closed: true,
  fill,
});
const E = (cx: number, cy: number, rx: number, ry = rx, fill = true): Prim => ({ k: 'ellipse', cx, cy, rx, ry, fill });
const P = (...pts: Point[]): Prim => ({ k: 'poly', pts, closed: true, fill: true });
const L = (...pts: Point[]): Prim => ({ k: 'poly', pts, closed: false, fill: false });
const A = (cx: number, cy: number, rx: number, ry: number, from: number, to: number): Prim => ({
  k: 'poly',
  pts: arcPoints(cx, cy, rx, ry, from, to),
  closed: false,
  fill: false,
});
const CYL = (x: number, y: number, w: number, h: number): Prim => ({ k: 'cylinder', x, y, w, h });

function gear(cx: number, cy: number, outer: number, inner: number, teeth: number): Prim {
  const pts: Point[] = [];
  const step = 360 / teeth;
  for (let i = 0; i < teeth; i++) {
    const a = i * step;
    for (const [da, r] of [[-step * 0.22, inner], [-step * 0.12, outer], [step * 0.12, outer], [step * 0.22, inner]] as const) {
      pts.push([cx + Math.cos(rad(a + da)) * r, cy + Math.sin(rad(a + da)) * r]);
    }
  }
  return { k: 'poly', pts, closed: true, fill: true };
}

function cloud(): Prim {
  const pts: Point[] = [
    ...arcPoints(26, 62, 18, 18, 90, 250, 6),
    ...arcPoints(44, 40, 20, 20, 200, 320, 6),
    ...arcPoints(68, 44, 18, 18, 240, 360, 6),
    ...arcPoints(78, 62, 16, 16, -60, 90, 6),
  ];
  return { k: 'poly', pts, closed: true, fill: true };
}

function wave(y: number, amp: number): Point[] {
  const pts: Point[] = [];
  for (let i = 0; i <= 12; i++) {
    const x = 8 + (i * 74) / 12;
    pts.push([x, y + Math.sin((i / 12) * Math.PI * 3) * amp]);
  }
  return pts;
}

const arrowTip = (x: number, y: number): Prim => L([x - 9, y - 7], [x, y], [x - 9, y + 7]);

export const ICONS: IconDef[] = [
  // Compute
  { id: 'worker', label: 'Worker', group: 'Compute', keywords: 'job process consumer background gear', prims: [gear(50, 50, 44, 34, 8), E(50, 50, 13, 13, false)] },
  {
    id: 'controller',
    label: 'Controller',
    group: 'Compute',
    keywords: 'orchestrator manager control plane sliders',
    prims: [R(8, 16, 84, 68, 10), L([28, 30], [28, 70]), L([50, 30], [50, 70]), L([72, 30], [72, 70]), R(21, 38, 14, 9), R(43, 52, 14, 9), R(65, 32, 14, 9)],
  },
  {
    id: 'server',
    label: 'Server',
    group: 'Compute',
    keywords: 'host vm machine rack instance',
    prims: [R(14, 6, 72, 26, 5), R(14, 37, 72, 26, 5), R(14, 68, 72, 26, 5), E(27, 19, 3.5), E(27, 50, 3.5), E(27, 81, 3.5), L([44, 19], [74, 19]), L([44, 50], [74, 50]), L([44, 81], [74, 81])],
  },
  {
    id: 'microservice',
    label: 'Microservice',
    group: 'Compute',
    keywords: 'service api app hexagon',
    prims: [P([50, 6], [88, 28], [88, 72], [50, 94], [12, 72], [12, 28]), { k: 'poly', pts: [[50, 30], [68, 40], [68, 60], [50, 70], [32, 60], [32, 40]], closed: true, fill: false }],
  },
  {
    id: 'function',
    label: 'Function',
    group: 'Compute',
    keywords: 'serverless lambda faas cloud function',
    prims: [E(50, 50, 44, 44), L([30, 24], [42, 24], [68, 78], [78, 78]), L([52, 46], [32, 78])],
  },
  {
    id: 'container',
    label: 'Container',
    group: 'Compute',
    keywords: 'docker pod kubernetes image box',
    prims: [P([12, 32], [68, 32], [68, 88], [12, 88]), P([12, 32], [32, 12], [88, 12], [68, 32]), P([68, 32], [88, 12], [88, 68], [68, 88]), L([26, 44], [26, 76]), L([40, 44], [40, 76]), L([54, 44], [54, 76])],
  },
  // Data
  {
    id: 'relational-db',
    label: 'Relational DB',
    group: 'Data',
    keywords: 'sql postgres mysql database rdbms table',
    prims: [CYL(16, 6, 68, 88), A(50, 38, 34, 9, 0, 180), A(50, 62, 34, 9, 0, 180)],
  },
  {
    id: 'document-db',
    label: 'Document DB',
    group: 'Data',
    keywords: 'nosql mongo json database document',
    prims: [CYL(6, 6, 56, 74), P([46, 38], [78, 38], [92, 52], [92, 94], [46, 94]), L([78, 38], [78, 52], [92, 52]), L([54, 62], [84, 62]), L([54, 72], [84, 72]), L([54, 82], [74, 82])],
  },
  {
    id: 'cache',
    label: 'Cache',
    group: 'Data',
    keywords: 'key value redis memcached kv memory',
    prims: [CYL(16, 6, 68, 88), P([56, 30], [36, 58], [50, 58], [44, 82], [66, 50], [52, 50])],
  },
  {
    id: 'object-storage',
    label: 'Object storage',
    group: 'Data',
    keywords: 's3 blob bucket gcs files',
    prims: [P([10, 22], [90, 22], [78, 92], [22, 92]), E(50, 22, 40, 10), E(36, 58, 9), R(52, 46, 18, 18, 2), P([42, 84], [52, 68], [62, 84])],
  },
  {
    id: 'file-storage',
    label: 'File storage',
    group: 'Data',
    keywords: 'nfs disk folder shared drive efs',
    prims: [P([8, 20], [38, 20], [46, 30], [92, 30], [92, 84], [8, 84]), L([8, 40], [92, 40])],
  },
  {
    id: 'warehouse',
    label: 'Data warehouse',
    group: 'Data',
    keywords: 'analytics olap bigquery snowflake redshift lake',
    prims: [P([8, 40], [50, 10], [92, 40], [92, 92], [8, 92]), R(36, 58, 28, 34), L([36, 68], [64, 68]), L([36, 80], [64, 80]), L([18, 48], [82, 48])],
  },
  {
    id: 'search',
    label: 'Search index',
    group: 'Data',
    keywords: 'elasticsearch opensearch lucene full text index',
    prims: [E(42, 42, 30, 30), L([64, 64], [90, 90]), L([28, 34], [56, 34]), L([28, 44], [56, 44]), L([28, 54], [46, 54])],
  },
  // Messaging
  {
    id: 'queue',
    label: 'Message queue',
    group: 'Messaging',
    keywords: 'sqs rabbitmq mq buffer fifo',
    prims: [R(4, 28, 92, 44, 8), R(14, 38, 18, 24, 2), R(41, 38, 18, 24, 2), R(68, 38, 18, 24, 2)],
  },
  {
    id: 'pubsub',
    label: 'Pub/sub topic',
    group: 'Messaging',
    keywords: 'sns topic broadcast fanout publish subscribe',
    prims: [L([50, 50], [16, 18]), L([50, 50], [84, 18]), L([50, 50], [16, 82]), L([50, 50], [84, 82]), E(50, 50, 16), E(16, 18, 10), E(84, 18, 10), E(16, 82, 10), E(84, 82, 10)],
  },
  {
    id: 'stream',
    label: 'Event stream',
    group: 'Messaging',
    keywords: 'kafka kinesis events log streaming',
    prims: [L(...wave(26, 7)), L(...wave(50, 7)), L(...wave(74, 7)), arrowTip(92, 26), arrowTip(92, 50), arrowTip(92, 74), L([82, 26], [92, 26]), L([82, 50], [92, 50]), L([82, 74], [92, 74])],
  },
  // Network
  {
    id: 'load-balancer',
    label: 'Load balancer',
    group: 'Network',
    keywords: 'lb elb nginx haproxy traffic distribute',
    prims: [E(50, 50, 42, 42), L([18, 50], [44, 50]), L([44, 50], [74, 30]), L([44, 50], [78, 50]), L([44, 50], [74, 70]), L([66, 28], [74, 30], [70, 38]), L([70, 44], [78, 50], [70, 56]), L([70, 62], [74, 70], [66, 72])],
  },
  {
    id: 'api-gateway',
    label: 'API gateway',
    group: 'Network',
    keywords: 'gateway proxy ingress edge api',
    prims: [R(8, 18, 84, 64, 12), L([38, 36], [24, 50], [38, 64]), L([62, 36], [76, 50], [62, 64]), L([55, 32], [45, 68])],
  },
  {
    id: 'cdn',
    label: 'CDN',
    group: 'Network',
    keywords: 'cloudfront edge cache globe content delivery',
    prims: [E(50, 50, 40, 40), E(50, 50, 16, 40, false), L([10, 50], [90, 50]), A(50, 50, 38, 14, 200, 340), A(50, 50, 38, 14, 20, 160), E(50, 10, 7), E(88, 58, 7), E(14, 62, 7)],
  },
  {
    id: 'dns',
    label: 'DNS',
    group: 'Network',
    keywords: 'route53 domain name resolver signpost',
    prims: [L([50, 8], [50, 94]), P([22, 16], [80, 16], [92, 27], [80, 38], [22, 38]), P([78, 48], [20, 48], [8, 59], [20, 70], [78, 70])],
  },
  {
    id: 'firewall',
    label: 'Firewall',
    group: 'Network',
    keywords: 'waf security wall bricks',
    prims: [R(8, 20, 84, 64), L([8, 41], [92, 41]), L([8, 62], [92, 62]), L([36, 20], [36, 41]), L([66, 20], [66, 41]), L([22, 41], [22, 62]), L([50, 41], [50, 62]), L([78, 41], [78, 62]), L([36, 62], [36, 84]), L([66, 62], [66, 84])],
  },
  { id: 'internet', label: 'Internet', group: 'Network', keywords: 'cloud web external public network', prims: [cloud()] },
  // Clients
  {
    id: 'user',
    label: 'User',
    group: 'Clients',
    keywords: 'person actor customer human client',
    prims: [E(50, 26, 18, 18), { k: 'poly', pts: arcPoints(50, 94, 36, 42, 180, 360, 12), closed: true, fill: true }],
  },
  {
    id: 'browser',
    label: 'Web browser',
    group: 'Clients',
    keywords: 'web frontend spa site window',
    prims: [R(6, 14, 88, 72, 6), L([6, 30], [94, 30]), E(16, 22, 3), E(26, 22, 3), E(36, 22, 3)],
  },
  {
    id: 'mobile',
    label: 'Mobile app',
    group: 'Clients',
    keywords: 'phone ios android device',
    prims: [R(28, 6, 44, 88, 8), L([44, 15], [56, 15]), E(50, 83, 4)],
  },
  // Ops
  {
    id: 'scheduler',
    label: 'Scheduler',
    group: 'Ops',
    keywords: 'cron timer clock job schedule',
    prims: [E(50, 50, 42, 42), L([50, 50], [50, 24]), L([50, 50], [68, 62]), L([50, 10], [50, 16]), L([90, 50], [84, 50]), L([50, 90], [50, 84]), L([10, 50], [16, 50])],
  },
  {
    id: 'monitoring',
    label: 'Monitoring',
    group: 'Ops',
    keywords: 'metrics dashboard grafana prometheus alerting observability',
    prims: [R(8, 12, 84, 60, 5), L([20, 58], [36, 40], [52, 50], [80, 24]), L([50, 72], [50, 86]), L([30, 88], [70, 88])],
  },
  {
    id: 'logs',
    label: 'Logs',
    group: 'Ops',
    keywords: 'logging audit trail records',
    prims: [P([18, 8], [68, 8], [84, 24], [84, 92], [18, 92]), L([68, 8], [68, 24], [84, 24]), L([30, 40], [72, 40]), L([30, 54], [72, 54]), L([30, 68], [72, 68]), L([30, 82], [56, 82])],
  },
  {
    id: 'auth',
    label: 'Auth / identity',
    group: 'Ops',
    keywords: 'login oauth sso iam identity security shield',
    prims: [P([50, 6], [88, 20], [84, 58], [50, 94], [16, 58], [12, 20]), L([32, 50], [45, 64], [70, 36])],
  },
  {
    id: 'secrets',
    label: 'Secrets',
    group: 'Ops',
    keywords: 'key vault kms credentials password',
    prims: [E(28, 50, 20, 20), E(28, 50, 7, 7, false), L([48, 50], [92, 50]), L([78, 50], [78, 66]), L([90, 50], [90, 62])],
  },
];

export const ICON_GROUPS = [...new Set(ICONS.map((i) => i.group))];
export const ICON_BY_ID = new Map(ICONS.map((i) => [i.id, i]));
