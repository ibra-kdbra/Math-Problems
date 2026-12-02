/**
 * Two-objective test problems of Unique_Algorithms/Many_Objective_Cooperative_Bat_Searching
 * (problems.py, wfg.py, Objective.py): ZDT1-3, DTLZ2 with two objectives, WFG4 with two objectives and
 * the Power2_X2_reverse problem, with sampled true fronts and the Pareto set drawn in a two-variable
 * view of the decision space. No DOM access.
 */

export type ProblemId = 'zdt1' | 'zdt2' | 'zdt3' | 'dtlz2' | 'wfg4' | 'power2';

export interface Problem2 {
  id: ProblemId;
  name: string;
  note: string;
  tex: string;
  nVar: number;
  lower: number[];
  upper: number[];
  evaluate: (x: ArrayLike<number>) => [number, number];
  /** Sample of the true Pareto front (objective space), sorted by f1. */
  front: (n: number) => [number, number][];
  /** The two coordinates shown for a decision vector, and what they are. */
  view: (x: ArrayLike<number>) => [number, number];
  viewLabels: [string, string];
  viewLower: [number, number];
  viewUpper: [number, number];
  /** The Pareto set drawn in view coordinates. */
  paretoSet: [number, number][];
  /** Axis ranges of the objective-space plot. */
  objLower: [number, number];
  objUpper: [number, number];
}

const linspace = (a: number, b: number, n: number) => Array.from({ length: n }, (_, i) => a + ((b - a) * i) / Math.max(1, n - 1));

/** Keeps the non-dominated points of a two-objective set, sorted by f1 (the disconnected ZDT3 samples include dominated ones). */
function nondominated2d(points: [number, number][]): [number, number][] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const out: [number, number][] = [];
  let best = Infinity;
  for (const p of sorted) {
    if (p[1] < best) {
      out.push(p);
      best = p[1];
    }
  }
  return out;
}

function zdtG(x: ArrayLike<number>): number {
  let s = 0;
  for (let i = 1; i < x.length; i++) s += x[i]!;
  return 1 + (9 * s) / (x.length - 1);
}

function zdt(id: ProblemId, name: string, h: (r: number) => number, tex: string, note: string, frontF1: (n: number) => number[]): Problem2 {
  const nVar = 10;
  return {
    id,
    name,
    note,
    tex,
    nVar,
    lower: Array(nVar).fill(0),
    upper: Array(nVar).fill(1),
    evaluate: (x) => {
      const g = zdtG(x);
      return [x[0]!, g * h(x[0]! / g)];
    },
    front: (n) => nondominated2d(frontF1(n).map((v) => [v, h(v)] as [number, number])),
    view: (x) => [x[0]!, x[1]!],
    viewLabels: ['x₁', 'x₂'],
    viewLower: [0, 0],
    viewUpper: [1, 1],
    paretoSet: [
      [0, 0],
      [1, 0],
    ],
    objLower: [0, id === 'zdt3' ? -0.9 : 0],
    objUpper: [1.05, id === 'zdt1' || id === 'zdt3' ? 1.05 : 1.05],
  };
}

const ZDT3_SEGMENTS: readonly [number, number][] = [
  [0, 0.0830015349],
  [0.18222878, 0.2577623634],
  [0.4093136748, 0.4538821041],
  [0.6183967944, 0.6525117038],
  [0.8233317983, 0.8518328654],
];

const zdt3H = (r: number) => 1 - Math.sqrt(r) - r * Math.sin(10 * Math.PI * r);

// ---- WFG4 with two objectives (k = 2 position variables, l = 6 distance variables) --------------------

const WFG_K = 2;
const WFG_L = 6;
const wfgMulti = (y: number, a: number, b: number, c: number) => {
  const t = Math.abs(y - c) / (2 * (Math.floor(c - y) + c));
  return Math.min(1, Math.max(0, (1 + Math.cos((4 * a + 2) * Math.PI * (0.5 - t)) + 4 * b * t * t) / (b + 2)));
};

export function wfg4(z: ArrayLike<number>): [number, number] {
  const n = WFG_K + WFG_L;
  let t1 = 0;
  let t2 = 0;
  for (let i = 0; i < n; i++) {
    const y = Math.min(1, Math.max(0, z[i]! / (2 * (i + 1))));
    const s = wfgMulti(y, 30, 10, 0.35);
    if (i < WFG_K) t1 += s / WFG_K;
    else t2 += s / WFG_L;
  }
  const x1 = Math.max(t2, 1) * (t1 - 0.5) + 0.5;
  return [t2 + 2 * Math.sin((x1 * Math.PI) / 2), t2 + 4 * Math.cos((x1 * Math.PI) / 2)];
}

export const PROBLEMS: readonly Problem2[] = [
  zdt('zdt1', 'ZDT1', (r) => 1 - Math.sqrt(r), String.raw`f_2=g\bigl(1-\sqrt{f_1/g}\bigr)`, 'Convex front f2 = 1 - sqrt(f1); 10 variables, g = 1 + 9 mean(x2..xn).', (n) => linspace(0, 1, n)),
  zdt('zdt2', 'ZDT2', (r) => 1 - r * r, String.raw`f_2=g\bigl(1-(f_1/g)^2\bigr)`, 'Concave front f2 = 1 - f1^2; 10 variables.', (n) => linspace(0, 1, n)),
  zdt('zdt3', 'ZDT3', zdt3H, String.raw`f_2=g\bigl(1-\sqrt{f_1/g}-\tfrac{f_1}{g}\sin 10\pi f_1\bigr)`, 'Disconnected front of five segments; 10 variables.', (n) => {
    const per = Math.max(2, Math.floor(n / ZDT3_SEGMENTS.length));
    return ZDT3_SEGMENTS.flatMap(([a, b]) => linspace(a, b, per));
  }),
  {
    id: 'dtlz2',
    name: 'DTLZ2 (2 objectives)',
    note: 'Quarter circle f1^2 + f2^2 = 1; 11 variables, x2..x11 converge to 0.5.',
    tex: String.raw`f_1=(1+g)\cos\tfrac{\pi x_1}{2},\ f_2=(1+g)\sin\tfrac{\pi x_1}{2},\ g=\sum_{i\ge2}(x_i-\tfrac12)^2`,
    nVar: 11,
    lower: Array(11).fill(0),
    upper: Array(11).fill(1),
    evaluate: (x) => {
      let g = 0;
      for (let i = 1; i < x.length; i++) g += (x[i]! - 0.5) ** 2;
      return [(1 + g) * Math.cos((x[0]! * Math.PI) / 2), (1 + g) * Math.sin((x[0]! * Math.PI) / 2)];
    },
    front: (n) => linspace(0, Math.PI / 2, n).map((t) => [Math.cos(t), Math.sin(t)] as [number, number]),
    view: (x) => [x[0]!, x[1]!],
    viewLabels: ['x₁', 'x₂'],
    viewLower: [0, 0],
    viewUpper: [1, 1],
    paretoSet: [
      [0, 0.5],
      [1, 0.5],
    ],
    objLower: [0, 0],
    objUpper: [1.2, 1.2],
  },
  {
    id: 'wfg4',
    name: 'WFG4 (2 objectives)',
    note: 'Concave front (f1/2)^2 + (f2/4)^2 = 1 with a multimodal distance function; 2 position and 6 distance variables.',
    tex: String.raw`f_1=t_2+2\sin\tfrac{\pi x_1}{2},\ f_2=t_2+4\cos\tfrac{\pi x_1}{2}`,
    nVar: WFG_K + WFG_L,
    lower: Array(WFG_K + WFG_L).fill(0),
    upper: Array.from({ length: WFG_K + WFG_L }, (_, i) => 2 * (i + 1)),
    evaluate: wfg4,
    front: (n) => linspace(0, Math.PI / 2, n).map((t) => [2 * Math.sin(t), 4 * Math.cos(t)] as [number, number]),
    // First position variable and first distance variable, both normalised: the optimum has y3 = 0.35.
    view: (x) => [x[0]! / 2, x[WFG_K]! / (2 * (WFG_K + 1))],
    viewLabels: ['y₁ = z₁/2', 'y₃ = z₃/6'],
    viewLower: [0, 0],
    viewUpper: [1, 1],
    paretoSet: [
      [0, 0.35],
      [1, 0.35],
    ],
    objLower: [0, 0],
    objUpper: [2.4, 4.8],
  },
  {
    id: 'power2',
    name: 'Power2 (X2, X2_reverse)',
    note: 'Two spheres centred on opposite corners of [-100, 100]^10: the Pareto set is the diagonal x1 = ... = xn.',
    tex: String.raw`f_1=\sum x_i^2,\quad f_2=\sum(100-x_i)^2`,
    nVar: 10,
    lower: Array(10).fill(-100),
    upper: Array(10).fill(100),
    evaluate: (x) => {
      let a = 0;
      let b = 0;
      for (let i = 0; i < x.length; i++) {
        a += x[i]! * x[i]!;
        b += (100 - x[i]!) ** 2;
      }
      return [a, b];
    },
    front: (n) => linspace(0, 1, n).map((t) => [10 * (100 * t) ** 2, 10 * (100 * (1 - t)) ** 2] as [number, number]),
    view: (x) => [x[0]!, x[1]!],
    viewLabels: ['x₁', 'x₂'],
    viewLower: [-100, -100],
    viewUpper: [100, 100],
    paretoSet: [
      [0, 0],
      [100, 100],
    ],
    objLower: [0, 0],
    objUpper: [110000, 110000],
  },
];

export const problemById = (id: ProblemId): Problem2 => PROBLEMS.find((p) => p.id === id)!;
