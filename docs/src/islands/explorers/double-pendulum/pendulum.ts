/**
 * The double pendulum of Math_Chaos/Double_Pendulum (pendulum.hpp and flipmap.hpp) in TypeScript: the same equations,
 * steps, starts and colours. Angles are in radians from hanging straight down, positive to the right.
 */

/** Time step of the simulation in seconds. */
export const STEP = 0.001;

export interface System {
  m1: number;
  m2: number;
  l1: number;
  l2: number;
  g: number;
}
export const EQUAL: System = { m1: 1, m2: 1, l1: 1, l2: 1, g: 9.81 };

/** a1, a2 (angles of the upper and lower rod), w1, w2 (their angular speeds). */
export type State = Float64Array;
export interface Point {
  x: number;
  y: number;
}

export const radians = (degrees: number) => (degrees * Math.PI) / 180;
export const degrees = (radians: number) => (radians * 180) / Math.PI;
/** At rest, from angles in degrees. */
export const atRest = (upper: number, lower: number): State => Float64Array.of(radians(upper), radians(lower), 0, 0);

// The accelerations of the last call of `rates`, in one place that is used again: it is called millions of times.
const out = new Float64Array(2);
function rates(s: System, a1: number, a2: number, w1: number, w2: number) {
  const d = a1 - a2;
  const sine = Math.sin(d);
  const cosine = Math.cos(d);
  const m = s.m1 + s.m2;
  const spread = s.m1 + s.m2 * sine * sine;
  const s1 = Math.sin(a1);
  const s2 = Math.sin(a2);
  const pull1 = s.l1 * w1 * w1;
  const pull2 = s.l2 * w2 * w2;
  out[0] = (s.m2 * s.g * s2 * cosine - m * s.g * s1 - s.m2 * sine * (pull2 + pull1 * cosine)) / (s.l1 * spread);
  out[1] = (m * s.g * (s1 * cosine - s2) + sine * (m * pull1 + s.m2 * pull2 * cosine)) / (s.l2 * spread);
}
/** The angular accelerations of the upper and lower rod. */
export function accelerations(s: System, q: State): [number, number] {
  rates(s, q[0]!, q[1]!, q[2]!, q[3]!);
  return [out[0]!, out[1]!];
}

/** One step of the classical fourth-order Runge-Kutta method, in place; `at` is where the state starts in `q`. */
export function step(s: System, q: Float64Array, h: number, at = 0) {
  const a1 = q[at]!;
  const a2 = q[at + 1]!;
  const w1 = q[at + 2]!;
  const w2 = q[at + 3]!;
  const half = h / 2;
  rates(s, a1, a2, w1, w2);
  const u1 = out[0]!;
  const v1 = out[1]!;
  const x2 = w1 + half * u1;
  const y2 = w2 + half * v1;
  rates(s, a1 + half * w1, a2 + half * w2, x2, y2);
  const u2 = out[0]!;
  const v2 = out[1]!;
  const x3 = w1 + half * u2;
  const y3 = w2 + half * v2;
  rates(s, a1 + half * x2, a2 + half * y2, x3, y3);
  const u3 = out[0]!;
  const v3 = out[1]!;
  const x4 = w1 + h * u3;
  const y4 = w2 + h * v3;
  rates(s, a1 + h * x3, a2 + h * y3, x4, y4);
  const f = h / 6;
  q[at] = a1 + f * (w1 + 2 * x2 + 2 * x3 + x4);
  q[at + 1] = a2 + f * (w2 + 2 * y2 + 2 * y3 + y4);
  q[at + 2] = w1 + f * (u1 + 2 * u2 + 2 * u3 + out[0]!);
  q[at + 3] = w2 + f * (v1 + 2 * v2 + 2 * v3 + out[1]!);
}

/** The state after `seconds`, rounded to whole steps. */
export function advance(s: System, start: State, seconds: number, h = STEP): State {
  const q = start.slice();
  for (let n = Math.round(seconds / h); n > 0; n--) step(s, q, h);
  return q;
}

export const elbow = (s: System, q: Float64Array, at = 0): Point => ({ x: s.l1 * Math.sin(q[at]!), y: -s.l1 * Math.cos(q[at]!) });
/** The lower mass. */
export const tip = (s: System, q: Float64Array, at = 0): Point => ({
  x: s.l1 * Math.sin(q[at]!) + s.l2 * Math.sin(q[at + 1]!),
  y: -s.l1 * Math.cos(q[at]!) - s.l2 * Math.cos(q[at + 1]!),
});
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Potential energy in joules, zero at the height of the pivot. */
export const potential = (s: System, a1: number, a2: number) => -s.g * ((s.m1 + s.m2) * s.l1 * Math.cos(a1) + s.m2 * s.l2 * Math.cos(a2));
export function energy(s: System, q: Float64Array): number {
  const u = s.l1 * q[2]!;
  const v = s.l2 * q[3]!;
  return 0.5 * (s.m1 + s.m2) * u * u + 0.5 * s.m2 * v * v + s.m2 * u * v * Math.cos(q[0]! - q[1]!) + potential(s, q[0]!, q[1]!);
}

/** The least energy with which a rod can stand straight up. With less, no arm can ever pass over the top. */
export const flipEnergy = (s: System) => -s.g * Math.abs((s.m1 + s.m2) * s.l1 - s.m2 * s.l2);
export const canFlip = (s: System, q: Float64Array) => energy(s, q) >= flipEnergy(s);

/** No flip within the time allowed. */
export const NO_FLIP = -1;
/** Too little energy: no flip, ever. */
export const NEVER_FLIPS = -2;

/** Seconds until an arm first passes over the top, or NO_FLIP or NEVER_FLIPS. */
export function firstFlip(s: System, start: State, limit: number, h: number): number {
  if (!canFlip(s, start)) return NEVER_FLIPS;
  const q = start.slice();
  const steps = Math.round(limit / h);
  for (let n = 1; n <= steps; n++) {
    step(s, q, h);
    if (Math.abs(q[0]!) > Math.PI || Math.abs(q[1]!) > Math.PI) return n * h;
  }
  return NO_FLIP;
}

/** Periods in seconds of the two small swings: both rods to the same side (slow), to opposite sides (fast). */
export function periods(s: System): { slow: number; fast: number } {
  const m = s.m1 + s.m2;
  const sum = m * (s.l1 + s.l2);
  const root = Math.sqrt(sum * sum - 4 * s.m1 * m * s.l1 * s.l2);
  return { slow: 2 * Math.PI * Math.sqrt((sum + root) / (2 * m * s.g)), fast: 2 * Math.PI * Math.sqrt((2 * s.m1 * s.l1 * s.l2) / (s.g * (sum + root))) };
}

/** A step in seconds that is good enough for maps and averages: a hundredth of the fastest small swing, at most 0.01. */
export const coarseStep = (s: System) => Math.min(0.01, periods(s).fast / 100);

/**
 * The largest Lyapunov exponent per second, averaged over `seconds`: the rate at which a tiny difference grows. The
 * average settles slowly: after 400 seconds it is still uncertain by a few percent.
 */
export function lyapunov(s: System, start: State, seconds = 400): number {
  const h = 0.4 * coarseStep(s);
  const near = 1e-8;
  const q = start.slice();
  const o = start.slice();
  o[1]! += near;
  const inner = Math.max(1, Math.round(0.1 / h));
  const rounds = Math.max(1, Math.round(seconds / (inner * h)));
  const t = s.l1 / s.g;
  let sum = 0;
  for (let k = 0; k < rounds; k++) {
    for (let i = 0; i < inner; i++) {
      step(s, q, h);
      step(s, o, h);
    }
    const d1 = o[0]! - q[0]!;
    const d2 = o[1]! - q[1]!;
    const e1 = o[2]! - q[2]!;
    const e2 = o[3]! - q[3]!;
    const d = Math.sqrt(d1 * d1 + d2 * d2 + t * (e1 * e1 + e2 * e2));
    sum += Math.log(d / near);
    for (let i = 0; i < 4; i++) o[i] = q[i]! + (near / d) * (o[i]! - q[i]!);
  }
  return sum / (rounds * inner * h);
}

/** `count` pendulums one after another; their lower rods start evenly spread over `spread` radians from `start`. */
export function fan(start: State, count: number, spread: number): Float64Array {
  const all = new Float64Array(4 * count);
  for (let i = 0; i < count; i++) {
    all.set(start, 4 * i);
    if (i > 0) all[4 * i + 1]! += (spread * i) / (count - 1);
  }
  return all;
}

/** Seconds of the trails, and between two points of them. */
const TRAIL = 5;
const TRAIL_STEPS = 10;
/** The chart covers this many seconds, one value every GAP_STEPS. */
export const CHART_SECONDS = 20;
export const GAP_STEPS = 50;

/** Pendulums in motion, with the trails of the first and the last one and the distance between their lower ends. */
export class Run {
  readonly states: Float64Array;
  readonly first: Point[] = [];
  readonly last: Point[] = [];
  readonly gaps: number[] = [];
  steps = 0;
  /** When the first pendulum first swung over the top, or NO_FLIP. */
  flipped = NO_FLIP;
  private readonly opening: number;

  constructor(
    readonly system: System,
    readonly start: State,
    readonly count: number,
    /** Radians between the lower rods of the first and the last. */
    spread: number,
  ) {
    this.states = fan(start, count, spread);
    this.opening = energy(system, start);
    this.record();
  }
  get time() {
    return this.steps * STEP;
  }
  gap() {
    return distance(tip(this.system, this.states), tip(this.system, this.states, 4 * (this.count - 1)));
  }
  /** Energy gained or lost by rounding and finite steps, as a part of the energy at rest. */
  energyError() {
    return Math.abs(energy(this.system, this.states) - this.opening) / Math.abs(potential(this.system, 0, 0));
  }
  private record() {
    this.first.push(tip(this.system, this.states));
    this.last.push(tip(this.system, this.states, 4 * (this.count - 1)));
    if (this.first.length > TRAIL / (TRAIL_STEPS * STEP)) {
      this.first.shift();
      this.last.shift();
    }
    if (this.steps % GAP_STEPS === 0 && this.time <= CHART_SECONDS) this.gaps.push(this.gap());
  }
  step(steps = 1) {
    for (; steps > 0; steps--) {
      for (let i = 0; i < this.count; i++) step(this.system, this.states, STEP, 4 * i);
      this.steps++;
      if (this.flipped < 0 && (Math.abs(this.states[0]!) > Math.PI || Math.abs(this.states[1]!) > Math.PI)) this.flipped = this.time;
      if (this.steps % TRAIL_STEPS === 0) this.record();
    }
  }
}

export type PresetId = 'classic' | 'together' | 'opposed' | 'level' | 'folded' | 'upright' | 'heavy' | 'whip';
/** The starts of the project (pendulum.hpp), in the same order; angles in degrees. */
export const PRESETS: { id: PresetId; label: string; hint: string; system: System; upper: number; lower: number }[] = [
  { id: 'classic', label: 'Classic', hint: 'Enough energy to flip: chaos.', system: EQUAL, upper: 120, lower: 120 },
  { id: 'together', label: 'Together', hint: 'The slow small swing: both rods to the same side.', system: EQUAL, upper: 10, lower: 14.1 },
  { id: 'opposed', label: 'Opposed', hint: 'The fast small swing: the rods against each other.', system: EQUAL, upper: 10, lower: -14.1 },
  { id: 'level', label: 'Level', hint: 'Both rods level, let go.', system: EQUAL, upper: 90, lower: 90 },
  { id: 'folded', label: 'Folded', hint: 'The lower rod points straight up.', system: EQUAL, upper: 90, lower: 180 },
  { id: 'upright', label: 'Upright', hint: 'Almost balanced on top.', system: EQUAL, upper: 178, lower: 179 },
  { id: 'heavy', label: 'Heavy', hint: 'A heavy lower mass drags the light one along.', system: { m1: 1, m2: 5, l1: 1, l2: 1, g: 9.81 }, upper: 110, lower: 60 },
  { id: 'whip', label: 'Whip', hint: 'A short, light lower rod spins fast.', system: { m1: 4, m2: 1, l1: 1.3, l2: 0.6, g: 9.81 }, upper: 100, lower: 170 },
];

// ---- the flip map ------------------------------------------------------------------------------------

export const MAP_SIZE = 320;
export const MAP_SECONDS = 20;

/** Starting angle in radians of a column (upper rod) or a row counted from the bottom (lower rod). */
export const mapAngle = (i: number, size = MAP_SIZE) => (Math.PI * (2 * i + 1 - size)) / size;
/** One row of the lower half; read backwards it is the row that mirrors it in the upper half. */
export function mapRow(s: System, row: number, size = MAP_SIZE, limit = MAP_SECONDS): Float32Array {
  const start = new Float64Array(4);
  const h = coarseStep(s);
  return Float32Array.from({ length: size }, (_, x) => {
    start[0] = mapAngle(x, size);
    start[1] = mapAngle(row, size);
    return firstFlip(s, start, limit, h);
  });
}
/** The rows of the lower half, every 32nd first, so that the picture is there at once and gets sharper. */
export function mapOrder(size = MAP_SIZE): number[] {
  const order = new Set<number>();
  for (let stride = 32; stride >= 1; stride /= 2) for (let row = 0; row < size / 2; row += stride) order.add(row);
  return [...order];
}

const STOPS = [
  [255, 246, 196],
  [254, 196, 94],
  [240, 112, 74],
  [186, 48, 110],
  [104, 28, 122],
  [40, 16, 74],
] as const;
/** Bright: flips at once. Dark violet: takes long. Black: not within the limit. Grey: too little energy, ever. */
export function flipColour(seconds: number, limit = MAP_SECONDS): readonly [number, number, number] {
  if (seconds === NEVER_FLIPS) return [74, 78, 88];
  if (seconds < 0) return [10, 8, 18];
  const quickest = 0.4;
  const u = Math.min(1, Math.log(Math.max(seconds, quickest) / quickest) / Math.log(limit / quickest)) * (STOPS.length - 1);
  const i = Math.min(Math.floor(u), STOPS.length - 2);
  const mix = (c: 0 | 1 | 2) => Math.round(STOPS[i]![c] + (u - i) * (STOPS[i + 1]![c] - STOPS[i]![c]));
  return [mix(0), mix(1), mix(2)];
}
