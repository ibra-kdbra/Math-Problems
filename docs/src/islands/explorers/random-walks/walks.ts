/**
 * The mathematics of the random walks explorer (no DOM): walkers, the Galton board and averages. It mirrors
 * Probability/Random_Walks (random.hpp, walks.hpp, board.hpp, averages.hpp); the same seed gives the same numbers.
 */

/** xoshiro128++ by Blackman and Vigna. */
export class Random {
  private a: number;
  private b: number;
  private c: number;
  private d: number;

  constructor(seed: number) {
    // A counter with well-mixed bits: neighbouring seeds give unrelated sequences.
    let counter = seed;
    const word = () => {
      counter = (counter + 0x9e3779b9) >>> 0;
      let z = Math.imul(counter ^ (counter >>> 16), 0x85ebca6b);
      z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
      return z ^ (z >>> 16);
    };
    this.a = word();
    this.b = word();
    this.c = word();
    this.d = word();
  }

  bits(): number {
    const sum = (this.a + this.d) | 0;
    const result = (((sum << 7) | (sum >>> 25)) + this.a) >>> 0;
    const t = this.b << 9;
    this.c ^= this.a;
    this.d ^= this.b;
    this.b ^= this.c;
    this.a ^= this.d;
    this.c ^= t;
    this.d = (this.d << 11) | (this.d >>> 21);
    return result;
  }

  /** Evenly spread between 0 and 1, never exactly 0 or 1. */
  unit(): number {
    return (this.bits() + 0.5) / 4294967296;
  }

  /** One of 0, 1, ..., n - 1. */
  below(n: number): number {
    return Math.floor(this.unit() * n);
  }
}

// ---- walkers --------------------------------------------------------------------------------------------------------

export type StepId = 'square' | 'any' | 'forward' | 'levy';
export const STEPS: readonly { id: StepId; label: string; hint: string }[] = [
  { id: 'square', label: 'Square grid', hint: 'One step north, south, east or west.' },
  { id: 'any', label: 'Any direction', hint: 'Steps of length 1 in any direction.' },
  { id: 'forward', label: 'Never back', hint: 'On the grid, but never straight back.' },
  { id: 'levy', label: 'Lévy flight', hint: 'Mostly short steps, but one in 1000 is longer than 100.' },
];

/** Of all steps of a Lévy flight, a share of L^-TAIL is longer than L. */
export const TAIL = 1.5;
export const MOST_STEPS = 10_000;

/** Many walkers that start together at the origin and know nothing of each other. */
export class Crowd {
  readonly x: Float64Array;
  readonly y: Float64Array;
  private readonly heading: Int8Array;
  private readonly back: Uint8Array;
  private readonly random: Random;
  steps = 0;

  constructor(
    readonly kind: StepId,
    readonly walkers: number,
    seed: number,
  ) {
    this.x = new Float64Array(walkers);
    this.y = new Float64Array(walkers);
    this.heading = new Int8Array(walkers).fill(-1);
    this.back = new Uint8Array(walkers);
    this.random = new Random(seed);
  }

  step() {
    const { x, y, heading, back, random, kind } = this;
    const grid = kind === 'square' || kind === 'forward';
    for (let i = 0; i < x.length; i++) {
      if (grid) {
        // Headings 0 to 3 are east, north, west and south; "never back" turns left, right or not at all.
        const old = heading[i]!;
        const h = kind === 'square' || old < 0 ? random.below(4) : (old + random.below(3) + 3) % 4;
        heading[i] = h;
        if (h === 0) x[i]!++;
        else if (h === 1) y[i]!++;
        else if (h === 2) x[i]!--;
        else y[i]!--;
        if (x[i] === 0 && y[i] === 0) back[i] = 1;
      } else {
        const angle = 2 * Math.PI * random.unit();
        const length = kind === 'levy' ? random.unit() ** (-1 / TAIL) : 1;
        x[i]! += length * Math.cos(angle);
        y[i]! += length * Math.sin(angle);
      }
    }
    this.steps++;
  }

  private distances(): Float64Array {
    return this.x.map((x, i) => Math.sqrt(x * x + this.y[i]! ** 2));
  }
  /** Root of the mean squared distance from the start. */
  spread(): number {
    return Math.sqrt(this.distances().reduce((sum, d) => sum + d * d, 0) / this.walkers);
  }
  /** Share of the walkers that are at most this far from the start. */
  within(radius: number): number {
    return this.distances().reduce((n, d) => n + (d <= radius ? 1 : 0), 0) / this.walkers;
  }
  /** Distance that half of the walkers do not exceed. */
  median(): number {
    return this.distances().sort()[Math.floor((this.walkers - 1) / 2)]!;
  }
  /** Share of the walkers that have been at the start again. */
  beenBack(): number {
    return this.back.reduce((n, b) => n + b, 0) / this.walkers;
  }
}

/** The exact mean squared distance after n steps; infinite for a Lévy flight. */
export function meanSquare(kind: StepId, n: number): number {
  if (kind === 'levy') return n === 0 ? 0 : Infinity;
  if (kind !== 'forward') return n;
  // Two steps that are k apart agree by (1/3)^k on average. Summing that over all pairs gives:
  return 2 * n - 1.5 * (1 - 3 ** -n);
}

/** Radius of the circle around the start that holds half of the walkers after many steps. */
export function halfRadius(kind: StepId, n: number): number {
  if (kind !== 'levy') return Math.sqrt(meanSquare(kind, n) * Math.LN2);
  // The sum of n steps comes ever closer to a stable law, whose size grows like n^(1/TAIL). 1.66 holds half of the law
  // with characteristic function exp(-|k|^TAIL); the scale has gamma(1/4) over gamma(7/4) in it.
  const scale = (2 ** -TAIL * 3.6256099082219083) / 0.9190625268488832;
  return 1.6602955124736777 * (scale * n) ** (1 / TAIL);
}

/** On the grid points of the plane: the chance of having been back at the start after 0, 2, 4, ... steps. */
export function chanceHome(steps: number): Float64Array {
  const n = Math.floor(steps / 2) + 1;
  const at = new Float64Array(n).fill(1);
  const first = new Float64Array(n);
  const back = new Float64Array(n);
  let line = 1;
  for (let m = 1; m < n; m++) {
    // On a line the chance of being at the start is C(2m, m) / 4^m, and the plane is two lines at once.
    line *= (2 * m - 1) / (2 * m);
    at[m] = line * line;
    // Being there after 2m steps means a first return after 2j steps and then a loop of the other 2(m - j).
    let loops = 0;
    for (let j = 1; j < m; j++) loops += first[j]! * at[m - j]!;
    first[m] = at[m]! - loops;
    back[m] = back[m - 1]! + first[m]!;
  }
  return back;
}

// ---- Galton board ---------------------------------------------------------------------------------------------------

export const MOST_ROWS = 60;
export const MOST_BALLS = 100_000;

/** The chances of 0, 1, ..., n successes in n tries (the binomial distribution). */
export function binomial(n: number, p: number): number[] {
  const log = [0];
  for (let k = 1; k <= n; k++) log.push(log[k - 1]! + Math.log(k));
  return Array.from({ length: n + 1 }, (_, k) => {
    if (p <= 0) return k === 0 ? 1 : 0;
    if (p >= 1) return k === n ? 1 : 0;
    return Math.exp(log[n]! - log[k]! - log[n - k]! + k * Math.log(p) + (n - k) * Math.log1p(-p));
  });
}

/** Height of the bell curve with this mean and standard deviation. */
export function bell(x: number, mean: number, deviation: number): number {
  const z = (x - mean) / deviation;
  return Math.exp((-z * z) / 2) / (deviation * Math.sqrt(2 * Math.PI));
}

export class Board {
  readonly bins: Float64Array;
  balls = 0;
  private readonly random: Random;

  constructor(
    readonly rows: number,
    readonly right: number,
    seed: number,
  ) {
    this.bins = new Float64Array(rows + 1);
    this.random = new Random(seed);
  }

  /** The way of one ball: 1 for every row where it goes right. The ball is not counted yet. */
  path(): Uint8Array {
    return new Uint8Array(this.rows).map(() => (this.random.unit() < this.right ? 1 : 0));
  }
  /** The ball lands in the bin that counts its turns to the right. */
  land(way: Uint8Array) {
    let bin = 0;
    for (const turn of way) bin += turn;
    this.bins[bin]!++;
    this.balls++;
  }
  drop(balls: number) {
    for (; balls > 0; balls--) this.land(this.path());
  }

  mean(): number {
    return this.balls ? this.bins.reduce((sum, n, k) => sum + n * k, 0) / this.balls : 0;
  }
  deviation(): number {
    const m = this.mean();
    return this.balls ? Math.sqrt(this.bins.reduce((sum, n, k) => sum + n * (k - m) ** 2, 0) / this.balls) : 0;
  }
}
export const boardMean = (rows: number, right: number) => rows * right;
export const boardDeviation = (rows: number, right: number) => Math.sqrt(rows * right * (1 - right));

// ---- averages -------------------------------------------------------------------------------------------------------

export type SourceId = 'die' | 'waiting' | 'humps' | 'lottery' | 'cauchy';
export interface Source {
  id: SourceId;
  label: string;
  hint: string;
  /** Mean and deviation of one number; the last kind has neither, and its "mean" is only its middle. */
  mean: number;
  deviation: number;
  /** The range that the chart shows. */
  low: number;
  high: number;
  /** All numbers are multiples of this; 0 if they can be anything. */
  grain: number;
}
export const SOURCES: readonly Source[] = [
  { id: 'die', label: 'Die', hint: 'A fair die, 1 to 6.', mean: 3.5, deviation: Math.sqrt(35 / 12), low: 0.5, high: 6.5, grain: 1 },
  { id: 'waiting', label: 'Waiting time', hint: 'Mostly short, sometimes long, 1 on average.', mean: 1, deviation: 1, low: 0, high: 4, grain: 0 },
  { id: 'humps', label: 'Two humps', hint: 'From 0 to 1 or from 4 to 5, never between.', mean: 2.5, deviation: Math.sqrt(4 + 1 / 12), low: -0.5, high: 5.5, grain: 0 },
  { id: 'lottery', label: 'Lottery', hint: 'One ticket in a hundred wins 100.', mean: 1, deviation: Math.sqrt(99), low: -1, high: 11, grain: 100 },
  { id: 'cauchy', label: 'No average', hint: 'A lamp spins at random: where does it light the wall?', mean: 0, deviation: Infinity, low: -15, high: 15, grain: 0 },
];
export const sourceOf = (id: SourceId): Source => SOURCES.find((s) => s.id === id)!;

/** The number that belongs to a u between 0 and 1. */
export function numberFrom(id: SourceId, u: number): number {
  switch (id) {
    case 'die':
      return 1 + Math.floor(6 * u);
    case 'waiting':
      return -Math.log(u);
    case 'humps':
      return u < 0.5 ? 2 * u : 3 + 2 * u;
    case 'lottery':
      return u < 0.01 ? 100 : 0;
    case 'cauchy':
      return Math.tan(Math.PI * (u - 0.5));
  }
}

/** Sizes at which the averages are kept: every size up to 20, then steps of about 5%, with a stop at 100. */
export function checkpoints(most: number): number[] {
  const sizes: number[] = [];
  for (let n = 1; n < most; ) {
    sizes.push(n);
    const next = Math.max(n + 1, Math.round(n * 1.05));
    n = n < 100 ? Math.min(next, 100) : next;
  }
  sizes.push(most);
  return sizes;
}
export const PEOPLE = 4000;
export const FOLLOWED = 5;
export const SIZES: readonly number[] = checkpoints(1000);
/** The last checkpoint of at most n numbers. */
export function checkpointOf(n: number): number {
  let k = 0;
  while (k + 1 < SIZES.length && SIZES[k + 1]! <= n) k++;
  return k;
}

/** Many people who each average their own numbers. */
export class Averages {
  /** Everybody's average at every checkpoint, sorted. */
  readonly sorted: Float64Array[];
  /** The averages of the first few people, one line each. */
  readonly ways: Float64Array[];

  constructor(
    readonly source: Source,
    seed: number,
  ) {
    const random = new Random(seed);
    const most = SIZES[SIZES.length - 1]!;
    this.sorted = SIZES.map(() => new Float64Array(PEOPLE));
    for (let p = 0; p < PEOPLE; p++) {
      let sum = 0;
      let next = 0;
      for (let n = 1; n <= most; n++) {
        sum += numberFrom(source.id, random.unit());
        if (n === SIZES[next]) this.sorted[next++]![p] = sum / n;
      }
    }
    this.ways = Array.from({ length: FOLLOWED }, (_, p) => Float64Array.from(this.sorted, (all) => all[p]!));
    for (const all of this.sorted) all.sort();
  }

  /** The value with a share q of the averages below it. */
  quantile(checkpoint: number, q: number): number {
    return this.sorted[checkpoint]![Math.floor(q * (PEOPLE - 1))]!;
  }
  /** Share of the averages that lie within `reach` of the mean. */
  within(checkpoint: number, reach: number): number {
    return this.sorted[checkpoint]!.reduce((n, a) => n + (Math.abs(a - this.source.mean) <= reach ? 1 : 0), 0) / PEOPLE;
  }
}

/** What to expect for the averages of n numbers: sigma / sqrt(n). */
export const expectedDeviation = (s: Source, n: number) => s.deviation / Math.sqrt(n);
/** The curve that the averages of n numbers follow: a bell, or without a mean always the curve of a single number. */
export function expectedDensity(s: Source, n: number, x: number): number {
  return s.id === 'cauchy' ? 1 / (Math.PI * (1 + x * x)) : bell(x, s.mean, expectedDeviation(s, n));
}
/** Half of the range around the mean that holds 95% of the averages, by the same curve. */
export const expectedReach = (s: Source, n: number) => (s.id === 'cauchy' ? Math.tan(0.475 * Math.PI) : 1.959963984540054 * expectedDeviation(s, n));

/** Bars for averages of n numbers between low and high; the area of a bar is its share of all averages. */
export function bars(averages: ArrayLike<number>, s: Source, n: number, low: number, high: number, most: number): { first: number; width: number; density: number[] } {
  // Averages of n die rolls are multiples of 1/n. Every bar takes in the same number of them, or the bars would be uneven.
  const grain = s.grain / n;
  const even = (high - low) / most;
  const width = grain > 0 ? grain * Math.max(1, Math.ceil(even / grain - 1e-9)) : even;
  const shift = grain / 2;
  const first = Math.floor((low + shift) / width) * width - shift;
  const density = new Array<number>(Math.ceil((high - first) / width - 1e-9)).fill(0);
  for (let i = 0; i < averages.length; i++) {
    const at = Math.floor((averages[i]! - first) / width);
    if (at >= 0 && at < density.length) density[at]! += 1 / (width * averages.length);
  }
  return { first, width, density };
}

// ---- in motion ------------------------------------------------------------------------------------------------------

/** Something that speeds up as it goes, so that every doubling takes the same time. */
export class Pace {
  private owed = 0;
  /** How many are due now, when `done` are done already. */
  due(seconds: number, done: number, slowest: number): number {
    this.owed += seconds * Math.max(slowest, 0.35 * done);
    const now = Math.floor(this.owed);
    this.owed -= now;
    return now;
  }
}

const RECORDED = new Set(checkpoints(MOST_STEPS).filter((n, i) => n <= 10 || i % 3 === 0 || n === MOST_STEPS));

/** A crowd, the ways of its first few walkers, and how far half of it got at some of the steps. */
export class Walk {
  readonly crowd: Crowd;
  /** x and y in turn. */
  readonly ways: number[][];
  readonly record: { steps: number; median: number }[] = [];
  readonly pace = new Pace();

  constructor(kind: StepId, walkers: number, seed: number) {
    this.crowd = new Crowd(kind, walkers, seed);
    this.ways = Array.from({ length: Math.min(FOLLOWED, walkers) }, () => [0, 0]);
  }
  get finished() {
    return this.crowd.steps >= MOST_STEPS;
  }
  step(n = 1) {
    const { crowd, ways } = this;
    for (n = Math.min(n, MOST_STEPS - crowd.steps); n > 0; n--) {
      crowd.step();
      ways.forEach((way, i) => way.push(crowd.x[i]!, crowd.y[i]!));
      if (RECORDED.has(crowd.steps)) this.record.push({ steps: crowd.steps, median: crowd.median() });
    }
  }
}

const MOST_FALLING = 40;

/** A board with the balls that are on their way down. */
export class Balls {
  readonly board: Board;
  readonly chance: number[];
  readonly falling: { way: Uint8Array; row: number }[] = [];
  readonly pace = new Pace();

  constructor(rows: number, right: number, seed: number) {
    this.board = new Board(rows, right, seed);
    this.chance = binomial(rows, right);
  }
  get finished() {
    return this.board.balls >= MOST_BALLS;
  }
  /** Lets go of n balls. Only a few are shown falling; the others are in their bins at once. */
  release(n: number) {
    const { board, falling } = this;
    n = Math.min(n, MOST_BALLS - board.balls - falling.length);
    for (; n > 0 && falling.length < MOST_FALLING && (falling.length === 0 || falling[falling.length - 1]!.row > 0.3); n--) falling.push({ way: board.path(), row: 0 });
    board.drop(n);
  }
  /** A ball takes the same time on every board, about two seconds. */
  fall(seconds: number) {
    const { board, falling } = this;
    for (const ball of falling) ball.row += (seconds * (board.rows + 1)) / 2;
    while (falling.length > 0 && falling[0]!.row >= board.rows + 1) board.land(falling.shift()!.way);
  }
}
