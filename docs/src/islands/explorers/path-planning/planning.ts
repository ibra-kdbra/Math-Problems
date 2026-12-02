/**
 * Planar versions of the planners in Unique_Algorithms/Path_planning (pathplan/birrt.py, apf.py,
 * geometry.py, scenarios.py): bidirectional RRT (RRT-Connect) with shortcut smoothing, and the
 * artificial potential field with grid and continuous descent, in a rectangular world with discs.
 * No DOM access.
 */
import { Rng } from '../_algo/rng';

export type Pt = [number, number];

export interface Disc {
  x: number;
  y: number;
  r: number;
}

export interface World {
  width: number;
  height: number;
  obstacles: Disc[];
}

export const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function pathLength(path: readonly Pt[]): number {
  let s = 0;
  for (let i = 1; i < path.length; i++) s += dist(path[i - 1]!, path[i]!);
  return s;
}

export function inBounds(w: World, p: Pt): boolean {
  return p[0] >= 0 && p[0] <= w.width && p[1] >= 0 && p[1] <= w.height;
}

/** Signed distance to the nearest obstacle surface (negative inside one). */
export function clearance(w: World, p: Pt): number {
  let best = Infinity;
  for (const o of w.obstacles) best = Math.min(best, Math.hypot(p[0] - o.x, p[1] - o.y) - o.r);
  return best;
}

export function pointFree(w: World, p: Pt): boolean {
  return inBounds(w, p) && clearance(w, p) > 0;
}

/** Exact segment-against-disc test: touching the rim counts as a collision. */
export function segmentFree(w: World, p: Pt, q: Pt): boolean {
  if (!inBounds(w, p) || !inBounds(w, q)) return false;
  const dx = q[0] - p[0];
  const dy = q[1] - p[1];
  const len2 = dx * dx + dy * dy;
  for (const o of w.obstacles) {
    const rx = o.x - p[0];
    const ry = o.y - p[1];
    const t = len2 > 0 ? Math.min(1, Math.max(0, (rx * dx + ry * dy) / len2)) : 0;
    if (Math.hypot(o.x - (p[0] + t * dx), o.y - (p[1] + t * dy)) <= o.r) return false;
  }
  return true;
}

// ---- Scenarios (scenarios.py, planar ones) -----------------------------------------------------------

export interface Scenario {
  id: string;
  name: string;
  note: string;
  width: number;
  height: number;
  obstacles: Disc[];
  start: Pt;
  goal: Pt;
}

const discs = (...s: [number, number, number][]): Disc[] => s.map(([x, y, r]) => ({ x, y, r }));

export const SCENARIOS: readonly Scenario[] = [
  {
    id: 'scattered',
    name: 'Scattered discs',
    note: 'Seven discs block the straight line from corner to corner.',
    width: 30,
    height: 30,
    obstacles: discs([7, 5, 2.5], [5, 15, 3], [14.5, 12, 3.5], [23, 7, 3], [21, 19.5, 3], [12, 23, 2.5], [27, 15, 1.5]),
    start: [2, 2],
    goal: [27, 27],
  },
  {
    id: 'gap',
    name: 'Wall with a gap',
    note: 'A wall of discs with one narrow gap, between y = 9.5 and y = 11.5.',
    width: 30,
    height: 20,
    obstacles: discs([15, 1.5, 2], [15, 5, 2], [15, 8, 1.5], [15, 13, 1.5], [15, 16, 2], [15, 19, 2]),
    start: [3, 3],
    goal: [27, 3],
  },
  {
    id: 'cup',
    name: 'Cup (local-minimum trap)',
    note: 'Discs form a cup that opens towards the start: the classic trap for potential fields.',
    width: 30,
    height: 20,
    obstacles: discs([18, 10, 1.7], [17, 13, 1.7], [17, 7, 1.7], [15, 15, 1.7], [15, 5, 1.7]),
    start: [3, 10],
    goal: [27, 10],
  },
  {
    id: 'empty',
    name: 'Empty world',
    note: 'Add your own discs.',
    width: 30,
    height: 20,
    obstacles: [],
    start: [3, 10],
    goal: [27, 10],
  },
];

// ---- Bi-RRT -----------------------------------------------------------------------------------------

export class Tree {
  pts: number[] = [];
  parent: number[] = [];
  born: number[] = [];

  constructor(root: Pt) {
    this.add(root, -1, 0);
  }

  get length(): number {
    return this.parent.length;
  }

  add(p: Pt, parent: number, born: number): number {
    this.pts.push(p[0], p[1]);
    this.parent.push(parent);
    this.born.push(born);
    return this.parent.length - 1;
  }

  at(i: number): Pt {
    return [this.pts[2 * i]!, this.pts[2 * i + 1]!];
  }

  nearest(q: Pt): number {
    let best = 0;
    let bd = Infinity;
    for (let i = 0; i < this.parent.length; i++) {
      const dx = this.pts[2 * i]! - q[0];
      const dy = this.pts[2 * i + 1]! - q[1];
      const d = dx * dx + dy * dy;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    return best;
  }

  /** Points on the tree path from the root to node i, root first. */
  branch(i: number): Pt[] {
    const out: Pt[] = [];
    for (let k = i; k !== -1; k = this.parent[k]!) out.push(this.at(k));
    return out.reverse();
  }
}

type StepResult = 'trapped' | 'advanced' | 'reached';

export function steer(from: Pt, to: Pt, step: number): { q: Pt; atTarget: boolean } {
  const d = dist(from, to);
  if (d <= step) return { q: [to[0], to[1]], atTarget: true };
  const f = step / d;
  return { q: [from[0] + f * (to[0] - from[0]), from[1] + f * (to[1] - from[1])], atTarget: false };
}

export function extend(tree: Tree, target: Pt, world: World, step: number, born: number): { result: StepResult; index: number } {
  const near = tree.nearest(target);
  const qNear = tree.at(near);
  const { q, atTarget } = steer(qNear, target, step);
  if (atTarget && q[0] === qNear[0] && q[1] === qNear[1]) return { result: 'reached', index: near };
  if (!segmentFree(world, qNear, q)) return { result: 'trapped', index: -1 };
  const idx = tree.add(q, near, born);
  return { result: atTarget ? 'reached' : 'advanced', index: idx };
}

export function connect(tree: Tree, target: Pt, world: World, step: number, born: number): { result: StepResult; index: number } {
  for (;;) {
    const r = extend(tree, target, world, step, born);
    if (r.result !== 'advanced') return r;
  }
}

/** Greedy shortcut smoothing: from each kept vertex jump to the farthest later vertex that is visible. */
export function shortcut(path: Pt[], world: World): Pt[] {
  const kept = [0];
  let i = 0;
  while (i < path.length - 1) {
    let j = path.length - 1;
    while (j > i + 1 && !segmentFree(world, path[i]!, path[j]!)) j--;
    kept.push(j);
    i = j;
  }
  return kept.map((k) => path[k]!);
}

export interface BiRRTParams {
  step: number;
  maxIter: number;
  goalBias: number;
  smooth: boolean;
}

export class BiRRT {
  readonly trees: [Tree, Tree];
  active = 0;
  iteration = 0;
  found = false;
  rawPath: Pt[] | null = null;
  path: Pt[] | null = null;
  message = '';
  lastSample: Pt | null = null;
  private readonly rng: Rng;

  constructor(
    readonly world: World,
    readonly start: Pt,
    readonly goal: Pt,
    readonly params: BiRRTParams,
    seed: number,
  ) {
    this.rng = new Rng(seed);
    this.trees = [new Tree(start), new Tree(goal)];
    if (!pointFree(world, start)) this.message = 'The start lies inside an obstacle or outside the world.';
    else if (!pointFree(world, goal)) this.message = 'The goal lies inside an obstacle or outside the world.';
    else if (start[0] === goal[0] && start[1] === goal[1]) {
      this.found = true;
      this.rawPath = [start, goal];
      this.path = [start, goal];
      this.message = 'Start and goal coincide.';
    }
  }

  get invalid(): boolean {
    return this.message.startsWith('The ');
  }

  get done(): boolean {
    return this.found || this.invalid || this.iteration >= this.params.maxIter;
  }

  get nodeCount(): number {
    return this.trees[0].length + this.trees[1].length;
  }

  /** One sample-extend-connect iteration. */
  step(): void {
    if (this.done) return;
    const { world, params, rng } = this;
    const iteration = ++this.iteration;
    const other = 1 - this.active;
    const sample: Pt = rng.next() < params.goalBias ? this.trees[other].at(0) : [rng.next() * world.width, rng.next() * world.height];
    this.lastSample = sample;
    const a = extend(this.trees[this.active], sample, world, params.step, iteration);
    if (a.result !== 'trapped') {
      const qNew = this.trees[this.active].at(a.index);
      const b = connect(this.trees[other], qNew, world, params.step, iteration);
      if (b.result === 'reached') {
        const head = this.trees[this.active].branch(a.index);
        const tail = this.trees[other].branch(b.index).reverse();
        let raw = [...head, ...tail.slice(1)];
        if (this.active === 1) raw = raw.reverse();
        this.rawPath = raw;
        this.path = params.smooth ? shortcut(raw, world) : raw.slice();
        this.found = true;
        this.message = `Path found after ${iteration} iterations: ${this.path.length} waypoints, length ${pathLength(this.path).toFixed(2)}.`;
        return;
      }
    }
    this.active = other;
    if (this.iteration >= params.maxIter) this.message = `No path found after ${params.maxIter} iterations (${this.nodeCount} tree nodes).`;
  }

  run(): this {
    while (!this.done) this.step();
    return this;
  }
}

// ---- Artificial potential field ----------------------------------------------------------------------

export type AttractiveShape = 'conical' | 'paraboloid' | 'combined';

export interface FieldParams {
  shape: AttractiveShape;
  kAtt: number;
  kRep: number;
  /** Influence radius rho_0 measured from an obstacle's surface. */
  influence: number;
  /** d*, the switch distance of the combined shape. */
  switchDistance: number;
}

export class PotentialField {
  constructor(
    readonly world: World,
    readonly goal: Pt,
    readonly p: FieldParams,
  ) {}

  attractive(x: number, y: number): number {
    const rho = Math.hypot(x - this.goal[0], y - this.goal[1]);
    const { shape, kAtt, switchDistance: d } = this.p;
    if (shape === 'conical') return kAtt * rho;
    if (shape === 'paraboloid') return 0.5 * kAtt * rho * rho;
    return rho <= d ? 0.5 * kAtt * rho * rho : kAtt * d * rho - 0.5 * kAtt * d * d;
  }

  repulsive(x: number, y: number): number {
    let total = 0;
    for (const o of this.world.obstacles) {
      const s = Math.hypot(x - o.x, y - o.y) - o.r;
      if (s <= 0) return Infinity;
      if (s <= this.p.influence) total += 0.5 * this.p.kRep * (1 / s - 1 / this.p.influence) ** 2;
    }
    return total;
  }

  /** U(q); +infinity inside obstacles and outside the world. */
  potential(x: number, y: number): number {
    if (x < 0 || x > this.world.width || y < 0 || y > this.world.height) return Infinity;
    return this.attractive(x, y) + this.repulsive(x, y);
  }

  /** Analytic gradient of U at a free point. */
  gradient(x: number, y: number): Pt {
    const { shape, kAtt, switchDistance: d } = this.p;
    const tx = x - this.goal[0];
    const ty = y - this.goal[1];
    const rho = Math.hypot(tx, ty);
    let gx: number;
    let gy: number;
    if (shape === 'paraboloid' || (shape === 'combined' && rho <= d)) {
      gx = kAtt * tx;
      gy = kAtt * ty;
    } else if (rho === 0) {
      gx = 0;
      gy = 0;
    } else {
      const scale = shape === 'conical' ? kAtt : kAtt * d;
      gx = (scale * tx) / rho;
      gy = (scale * ty) / rho;
    }
    for (const o of this.world.obstacles) {
      const ax = x - o.x;
      const ay = y - o.y;
      const dd = Math.hypot(ax, ay);
      const s = dd - o.r;
      if (s <= 0 || s > this.p.influence) continue;
      const w = (this.p.kRep * (1 / this.p.influence - 1 / s)) / (s * s) / dd;
      gx += w * ax;
      gy += w * ay;
    }
    return [gx, gy];
  }
}

export type APFStatus = 'reached' | 'local_minimum' | 'max_steps' | 'invalid';

export interface APFResult {
  status: APFStatus;
  path: Pt[];
  energies: number[];
  message: string;
  length: number;
  /** Distance from the last point to the goal. */
  remaining: number;
}

function finish(status: APFStatus, path: Pt[], energies: number[], goal: Pt, why: string): APFResult {
  const last = path[path.length - 1]!;
  const remaining = dist(last, goal);
  const message =
    status === 'reached'
      ? `Goal reached in ${path.length - 1} steps, length ${pathLength(path).toFixed(2)}.`
      : status === 'local_minimum'
        ? `Stuck in a local minimum at (${last[0].toFixed(2)}, ${last[1].toFixed(2)}), ${remaining.toFixed(2)} from the goal: ${why}`
        : status === 'max_steps'
          ? `The step limit was reached ${remaining.toFixed(2)} from the goal.`
          : why;
  return { status, path, energies, message, length: pathLength(path), remaining };
}

const NEIGHBOURS: [number, number][] = [
  [-1, -1],
  [-1, 0],
  [-1, 1],
  [0, -1],
  [0, 1],
  [1, -1],
  [1, 0],
  [1, 1],
];

/** Steepest descent over the lattice x_i = i h (8-connected), evaluating only the neighbours of the visited nodes. */
export function descendGrid(field: PotentialField, start: Pt, h: number, maxSteps: number): APFResult {
  const { world, goal } = field;
  const nx = Math.floor(world.width / h + 1e-9) + 1;
  const ny = Math.floor(world.height / h + 1e-9) + 1;
  if (!pointFree(world, start)) return finish('invalid', [start], [], goal, 'The start lies inside an obstacle.');
  if (!pointFree(world, goal)) return finish('invalid', [start], [], goal, 'The goal lies inside an obstacle.');
  const toIndex = (p: Pt): [number, number] => [Math.min(nx - 1, Math.max(0, Math.round(p[0] / h))), Math.min(ny - 1, Math.max(0, Math.round(p[1] / h)))];
  const toWorld = (i: [number, number]): Pt => [i[0] * h, i[1] * h];
  let here = toIndex(start);
  const target = toIndex(goal);
  for (const [name, idx] of [['start', here], ['goal', target]] as const) {
    if (!pointFree(world, toWorld(idx))) return finish('invalid', [start], [], goal, `The ${name} snaps to a grid node inside an obstacle; use a smaller grid size.`);
  }
  const visited: [number, number][] = [here];
  const energies = [field.potential(...toWorld(here))];
  let status: APFStatus = 'max_steps';
  let why = '';
  for (;;) {
    if (here[0] === target[0] && here[1] === target[1]) {
      status = 'reached';
      break;
    }
    if (visited.length - 1 >= maxSteps) {
      status = 'max_steps';
      break;
    }
    const pHere = toWorld(here);
    if (Math.max(Math.abs(target[0] - here[0]), Math.abs(target[1] - here[1])) === 1 && segmentFree(world, pHere, toWorld(target))) {
      here = target;
      visited.push(here);
      energies.push(field.potential(...toWorld(here)));
      continue;
    }
    const cands = NEIGHBOURS.map(([a, b]) => [here[0] + a, here[1] + b] as [number, number])
      .filter(([a, b]) => a >= 0 && a < nx && b >= 0 && b < ny)
      .map((c, order) => ({ c, u: field.potential(...toWorld(c)), order }))
      .filter((e) => e.u < energies[energies.length - 1]!)
      .sort((p, q) => p.u - q.u || p.order - q.order);
    const best = cands.find((e) => segmentFree(world, pHere, toWorld(e.c)));
    if (!best) {
      status = 'local_minimum';
      why = 'no neighbouring grid node has a lower potential.';
      break;
    }
    here = best.c;
    visited.push(here);
    energies.push(best.u);
  }
  return finish(status, visited.map(toWorld), energies, goal, why);
}

/** Normalised gradient descent with step halving (a simple backtracking line search). */
export function descendContinuous(field: PotentialField, start: Pt, step: number, maxSteps: number): APFResult {
  const { world, goal } = field;
  if (!pointFree(world, start)) return finish('invalid', [start], [], goal, 'The start lies inside an obstacle.');
  if (!pointFree(world, goal)) return finish('invalid', [start], [], goal, 'The goal lies inside an obstacle.');
  let q: Pt = [start[0], start[1]];
  let u = field.potential(q[0], q[1]);
  const path: Pt[] = [q];
  const energies = [u];
  const stallWindow = 25;
  let status: APFStatus = 'max_steps';
  let why = '';
  for (;;) {
    const gap = dist(q, goal);
    if (gap === 0) {
      status = 'reached';
      break;
    }
    if (path.length - 1 >= maxSteps) break;
    if (gap <= step && segmentFree(world, q, goal)) {
      q = [goal[0], goal[1]];
      path.push(q);
      energies.push(field.potential(q[0], q[1]));
      continue;
    }
    const [gx, gy] = field.gradient(q[0], q[1]);
    const norm = Math.hypot(gx, gy);
    if (norm < 1e-12) {
      status = 'local_minimum';
      why = 'the gradient vanishes here.';
      break;
    }
    let alpha = step;
    let moved: Pt | null = null;
    let uNew = u;
    while (alpha >= step / 256) {
      const cand: Pt = [q[0] - (alpha * gx) / norm, q[1] - (alpha * gy) / norm];
      if (segmentFree(world, q, cand)) {
        const uc = field.potential(cand[0], cand[1]);
        if (uc < u) {
          moved = cand;
          uNew = uc;
          break;
        }
      }
      alpha /= 2;
    }
    if (!moved) {
      status = 'local_minimum';
      why = 'no step along -grad U lowers the potential.';
      break;
    }
    q = moved;
    u = uNew;
    path.push(q);
    energies.push(u);
    if (path.length > stallWindow && dist(path[path.length - 1]!, path[path.length - 1 - stallWindow]!) < step) {
      status = 'local_minimum';
      why = `less than one step of progress in the last ${stallWindow} moves.`;
      break;
    }
  }
  return finish(status, path, energies, goal, why);
}
