/**
 * Prime patterns: the spiral, primes in the plane, and the count rebuilt from the zeros of the zeta function.
 * The same methods as in Number_Theory/Prime_Patterns. All whole numbers here stay below 2^53, so they are exact.
 */

// ---- whole numbers ---------------------------------------------------------------------------------

/** All primes up to n, by the sieve of Eratosthenes. */
export function primesUpTo(n: number): number[] {
  const crossed = new Uint8Array(n + 1);
  const found: number[] = [];
  for (let p = 2; p <= n; p++) {
    if (crossed[p]) continue;
    found.push(p);
    for (let m = p * p; m <= n; m += p) crossed[m] = 1;
  }
  return found;
}

/** How many divisors each of `count` numbers from `low` on has. A prime has two. */
export function divisorsIn(low: number, count: number): Uint16Array {
  const divisors = new Uint16Array(count).fill(1);
  const rest = Float64Array.from({ length: count }, (_, i) => low + i);
  for (const p of primesUpTo(Math.floor(Math.sqrt(low + count))))
    for (let i = Math.max(Math.ceil(low / p), 1) * p - low; i < count; i += p) {
      let power = 1;
      while (rest[i]! % p === 0) {
        rest[i]! /= p;
        power++;
      }
      divisors[i]! *= power;
    }
  for (let i = 0; i < count; i++) if (rest[i]! > 1) divisors[i]! *= 2; // one large prime is left
  if (low === 0) divisors[0] = 0;
  return divisors;
}

/** a^e modulo m, for m below 2^26. */
export function powerMod(a: number, e: number, m: number): number {
  let result = 1;
  for (let b = a % m; e > 0; e = Math.floor(e / 2), b = (b * b) % m) if (e % 2) result = (result * b) % m;
  return result;
}
/** 1 if n is a square modulo the odd prime p, -1 if not, 0 if p divides it. */
export function legendre(n: number, p: number): number {
  const rest = ((n % p) + p) % p;
  return rest === 0 ? 0 : powerMod(rest, (p - 1) / 2, p) === 1 ? 1 : -1;
}
const isSquare = (n: number) => n >= 0 && Number.isInteger(Math.sqrt(n));

// ---- the spiral ------------------------------------------------------------------------------------

export interface Cell {
  x: number;
  y: number;
}
const ringOf = (x: number, y: number) => Math.max(Math.abs(x), Math.abs(y));

/** The place of a cell on the spiral: 0 in the middle, then right, up, left, down. */
export function indexOf(x: number, y: number): number {
  const r = ringOf(x, y);
  const inner = (2 * r - 1) ** 2;
  if (r === 0) return 0;
  if (y === -r) return inner + 7 * r - 1 + x;
  if (x === -r) return inner + 5 * r - 1 - y;
  if (y === r) return inner + 3 * r - 1 - x;
  return inner + r - 1 + y;
}
/** The cell of a place on the spiral. */
export function cellOf(index: number): Cell {
  if (index === 0) return { x: 0, y: 0 };
  const r = Math.ceil((Math.sqrt(index + 1) - 1) / 2);
  const past = index - (2 * r - 1) ** 2;
  const along = (past % (2 * r)) + 1 - r;
  return [
    { x: r, y: along },
    { x: -along, y: r },
    { x: -r, y: -along },
    { x: along, y: -r },
  ][Math.floor(past / (2 * r))]!;
}

/** One half of a diagonal, from the middle outwards: y = x + shift if it rises, y = shift - x if not. */
export interface Arm {
  rising: boolean;
  right: boolean;
  shift: number;
}
/** The cell of a half diagonal in a ring. */
export function cellOfArm({ rising, right, shift }: Arm, ring: number): Cell {
  const onSide = rising ? shift > 0 !== right : shift > 0 === right;
  const x = right ? ring : -ring;
  if (shift === 0 || onSide) return { x, y: rising ? x + shift : shift - x };
  const y = right === rising ? ring : -ring;
  return { x: rising ? y - shift : shift - y, y };
}
/** The ring where it begins. A corner at the lower right, where a ring closes, belongs to the left half. */
export const firstRing = ({ rising, right, shift }: Arm) => Math.max(1, rising && right && shift < 0 ? 1 + Math.floor(-shift / 2) : Math.ceil(Math.abs(shift) / 2));
export function armThrough({ x, y }: Cell, rising: boolean): Arm {
  const shift = rising ? y - x : y + x;
  const ring = ringOf(x, y);
  for (const right of [true, false]) {
    const arm = { rising, right, shift };
    const at = cellOfArm(arm, ring);
    if (firstRing(arm) <= ring && at.x === x && at.y === y) return arm;
  }
  return { rising, right: x >= 0, shift };
}
export const sameArm = (a: Arm | null, b: Arm | null) => a === b || (!!a && !!b && a.rising === b.rising && a.right === b.right && a.shift === b.shift);

/** j² + j + c or j² + c, for odd or for even j. */
export interface Quadratic {
  plusJ: boolean;
  odd: boolean;
  c: number;
}
export const polynomialOf = ({ rising, right, shift }: Arm, start: number): Quadratic =>
  rising ? { plusJ: true, odd: right, c: start + (right ? shift : -shift) } : { plusJ: false, odd: right, c: right ? start + shift - 1 : start - shift };
export const allEven = ({ plusJ, odd, c }: Quadratic) => ((plusJ ? 0 : Number(odd)) + c) % 2 === 0;
const discriminant = ({ plusJ, c }: Quadratic) => (plusJ ? 1 - 4 * c : -c);

/** How often a value is prime, compared with other numbers of its size, by the conjecture of Hardy and Littlewood. */
export function luckOf(f: Quadratic, smallPrimes: readonly number[]): number {
  const d = discriminant(f);
  if (allEven(f) || isSquare(d)) return 0;
  let luck = 2;
  for (const p of smallPrimes) if (p > 2) luck *= 1 - legendre(d, p) / (p - 1);
  return luck;
}

export interface Tally {
  arm: Arm;
  numbers: number;
  primes: number;
  /** Primes among as many numbers of the same size, anywhere. */
  usual: number;
  luck: number;
  expected: number;
}

/** The numbers from `start` on, wound up to a ring. */
export class Spiral {
  readonly divisors: Uint16Array;
  readonly primes: number;
  constructor(
    readonly start: number,
    readonly rings: number,
  ) {
    this.divisors = divisorsIn(start, (2 * rings + 1) ** 2);
    this.primes = this.divisors.reduce((n, d) => n + Number(d === 2), 0);
  }
  number({ x, y }: Cell): number {
    return this.start + indexOf(x, y);
  }
  isPrime({ x, y }: Cell): boolean {
    return this.divisors[indexOf(x, y)] === 2;
  }
  holds({ x, y }: Cell): boolean {
    return ringOf(x, y) <= this.rings;
  }
  /** Counts the primes on a half diagonal and compares them with the prediction. */
  tally(arm: Arm, smallPrimes: readonly number[]): Tally {
    const t = { arm, numbers: 0, primes: 0, usual: 0, luck: luckOf(polynomialOf(arm, this.start), smallPrimes) };
    for (let r = firstRing(arm); r <= this.rings; r++) {
      const cell = cellOfArm(arm, r);
      const n = this.number(cell);
      t.numbers++;
      t.primes += Number(this.isPrime(cell));
      t.usual += n < 3 ? 0.5 : 1 / Math.log(n);
    }
    return { ...t, expected: t.luck * t.usual };
  }
  /** All half diagonals that begin in the inner half, those with the most predicted primes first. */
  arms(): Tally[] {
    const few = primesUpTo(400);
    const all: Tally[] = [];
    for (let shift = -this.rings; shift <= this.rings; shift++)
      for (const rising of [true, false])
        for (const right of [true, false]) all.push(this.tally({ rising, right, shift }, few));
    return all.sort((a, b) => b.expected - a.expected);
  }
}

// ---- primes in the plane ---------------------------------------------------------------------------

export type LatticeId = 'gauss' | 'eisenstein';
/** a + b u, where u is i or a third of a full turn. */
export type Whole = readonly [a: number, b: number];
export interface Factors {
  unit: Whole;
  primes: { prime: Whole; power: number }[];
}
const SLANT = Math.sqrt(0.75);

/** Both kinds of numbers: u² = t u - 1, with t = 0 for i and t = -1 for the third of a turn. */
export class Numbers {
  private readonly t: number;
  constructor(readonly kind: LatticeId) {
    this.t = kind === 'gauss' ? 0 : -1;
  }
  times([a, b]: Whole, [c, d]: Whole): Whole {
    return [a * c - b * d, a * d + b * c + this.t * b * d];
  }
  private mirrored([a, b]: Whole): Whole {
    return [a + this.t * b, 0 - b];
  }
  /** The square of the distance from 0. */
  norm([a, b]: Whole): number {
    return a * a + this.t * a * b + b * b;
  }
  x([a, b]: Whole): number {
    return a + 0.5 * this.t * b;
  }
  y([, b]: Whole): number {
    return this.t === 0 ? b : SLANT * b;
  }
  /** The number closest to a place in the plane. */
  nearest(px: number, py: number): Whole {
    const b = this.t === 0 ? py : py / SLANT;
    const a = px - 0.5 * this.t * b;
    let best: Whole = [0, 0];
    let least = Infinity;
    for (const w of [[0, 0], [0, 1], [1, 0], [1, 1]].map(([i, j]): Whole => [Math.floor(a) + i!, Math.floor(b) + j!])) {
      const d = (this.x(w) - px) ** 2 + (this.y(w) - py) ** 2;
      if (d < least) [least, best] = [d, w];
    }
    return best;
  }
  /** Whether a prime of the line stays prime in the plane. */
  stays(p: number): boolean {
    return this.t === 0 ? p % 4 === 3 : p % 3 === 2;
  }
  private over(p: Whole, q: Whole): Whole | null {
    const [a, b] = this.times(p, this.mirrored(q));
    const n = this.norm(q);
    return a % n === 0 && b % n === 0 ? [a / n, b / n] : null;
  }
  /** Turns a number into the first quarter or sixth of the plane. */
  turnedFirst(w: Whole): Whole {
    for (let i = 0; i < 6 && !(this.t === 0 ? w[0] > 0 && w[1] >= 0 : w[1] >= 0 && w[0] > w[1]); i++) w = this.times(w, this.t === 0 ? [0, 1] : [1, 1]);
    return w;
  }
  /** A number with the norm p, for a prime p that does not stay prime. */
  private overLine(p: number): Whole {
    for (let b = 1; ; b++) {
      const r = Math.sqrt(4 * p - (4 - this.t * this.t) * b * b);
      if (Number.isInteger(r) && (r - this.t * b) % 2 === 0) return this.turnedFirst([(r - this.t * b) / 2, b]);
    }
  }
  /** The prime factors of a number other than 0, the smallest first. */
  factors(w: Whole): Factors {
    const primes: Factors['primes'] = [];
    let n = this.norm(w);
    const split = (q: Whole) => {
      let power = 0;
      for (let next = this.over(w, q); next; next = this.over(w, q)) {
        w = next;
        power++;
      }
      if (power > 0) primes.push({ prime: q, power });
    };
    const take = (p: number) => {
      while (n % p === 0) n /= p;
      if (this.stays(p)) return split([p, 0]);
      const q = this.overLine(p);
      split(q);
      const other = this.mirrored(q);
      const same = this.turnedFirst(other);
      if (same[0] !== q[0] || same[1] !== q[1]) split(other); // 2 + i and 2 - i are two primes, 1 + i and 1 - i only one
    };
    for (let p = 2; p * p <= n; p += p === 2 ? 1 : 2) if (n % p === 0) take(p);
    if (n > 1) take(n);
    return { unit: [w[0] + 0, w[1] + 0], primes };
  }
  text([a, b]: Whole): string {
    const u = `${Math.abs(b) === 1 ? '' : Math.abs(b)}${this.t === 0 ? 'i' : 'ω'}`;
    if (b === 0) return String(a).replace('-', '−');
    return a === 0 ? `${b < 0 ? '−' : ''}${u}` : `${String(a).replace('-', '−')} ${b < 0 ? '−' : '+'} ${u}`;
  }
  factorsText({ unit, primes }: Factors): string {
    const part = (w: Whole, power = 1) => `${w[0] !== 0 && w[1] !== 0 ? `(${this.text(w)})` : this.text(w)}${power > 1 ? String(power).replace(/\d/g, (d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(d)]!) : ''}`;
    const parts = primes.map((q) => part(q.prime, q.power));
    if (unit[0] !== 1 || primes.length === 0) parts.unshift(part(unit));
    return parts.join(' · ');
  }
}

export const NOTHING = -2;
export const PRIME = -1;

/** All primes within a distance of 0, and a walk over them with jumps up to a length. */
export class Walk {
  readonly numbers: Numbers;
  /** Cells on each side of the middle, and in a row. */
  readonly span: number;
  readonly side: number;
  /** Per cell: no prime, a prime that is not reached, or the number of jumps to it. */
  readonly jumps: Int16Array;
  /** The cells of the reached primes, in the order of the walk, and how many are reached with at most k jumps. */
  readonly order: number[] = [];
  readonly reachedWith: number[] = [];
  readonly primes: number;
  readonly farthest: Whole;
  constructor(
    kind: LatticeId,
    /** Squared length of the longest jump. */
    readonly jump: number,
    readonly reach: number,
  ) {
    const numbers = (this.numbers = new Numbers(kind));
    this.span = kind === 'gauss' ? reach : Math.ceil(reach / SLANT);
    this.side = 2 * this.span + 1;
    const { span, side } = this;
    const jumps = (this.jumps = new Int16Array(side * side).fill(NOTHING));
    const most = reach * reach;
    const good = new Uint8Array(most + 1);
    for (const p of primesUpTo(most)) {
      good[p] = 1;
      if (p <= reach && numbers.stays(p)) good[p * p] = 1;
    }
    const t = kind === 'gauss' ? 0 : -1;
    let primes = 0;
    for (let b = -span, i = 0; b <= span; b++)
      for (let a = -span; a <= span; a++, i++)
        if (good[a * a + t * a * b + b * b]) {
          jumps[i] = PRIME;
          primes++;
        }
    this.primes = primes;

    const far = 2 * Math.floor(Math.sqrt(jump)) + 1;
    const ways: number[] = [];
    const { order } = this;
    for (let b = -far; b <= far; b++)
      for (let a = -far; a <= far; a++) {
        const n = numbers.norm([a, b]);
        if (n > 0 && n <= jump) ways.push(b * side + a);
        if (n === (kind === 'gauss' ? 2 : 3)) order.push(this.place([a, b]));
      }
    for (const i of order) jumps[i] = 0;
    let farthest = 0;
    let best: Whole = [0, 0];
    let last = 0;
    for (let head = 0; head < order.length; head++) {
      const here = order[head]!;
      const steps = jumps[here]!;
      if (steps > last) {
        this.reachedWith.push(head);
        last = steps;
      }
      const w = this.at(here);
      const n = numbers.norm(w);
      if (n >= farthest) {
        const first = numbers.turnedFirst(w);
        if (n > farthest || first[1] < best[1]) best = first;
        farthest = n;
      }
      for (const way of ways)
        if (jumps[here + way] === PRIME) {
          jumps[here + way] = steps + 1;
          order.push(here + way);
        }
    }
    this.reachedWith.push(order.length);
    this.farthest = best;
  }
  place([a, b]: Whole): number {
    return (b + this.span) * this.side + a + this.span;
  }
  at(place: number): Whole {
    return [(place % this.side) - this.span, Math.floor(place / this.side) - this.span];
  }
  holds(w: Whole): boolean {
    return this.numbers.norm(w) <= this.reach * this.reach;
  }
  jumpsTo(w: Whole): number {
    return this.holds(w) ? this.jumps[this.place(w)]! : NOTHING;
  }
  /** Jumps to the last prime. */
  get steps(): number {
    return this.reachedWith.length - 1;
  }
  get distance(): number {
    return Math.sqrt(this.numbers.norm(this.farthest));
  }
}

// ---- the zeros of the zeta function ----------------------------------------------------------------

const EULER = 0.5772156649015329;

/** zeta(s) for a real s from 2 on. */
export function zetaReal(s: number): number {
  const n = 40;
  let sum = 0;
  for (let k = n - 1; k >= 1; k--) sum += k ** -s;
  return sum + n ** -s * (n / (s - 1) + 0.5 + s / (12 * n) - (s * (s + 1) * (s + 2)) / (720 * n ** 3) + (s * (s + 1) * (s + 2) * (s + 3) * (s + 4)) / (30240 * n ** 5));
}
/** B_2k / (2k)! for k = 1, 2 ... */
const COEFFICIENTS = Array.from({ length: 16 }, (_, k) => ((k % 2 ? -2 : 2) * zetaReal(2 * k + 2)) / (2 * Math.PI) ** (2 * k + 2));

/** The angle that makes zeta real on the line 1/2 + i t. */
export function theta(t: number): number {
  const r = 1 / t;
  return (t / 2) * Math.log(t / (2 * Math.PI)) - t / 2 - Math.PI / 8 + r / 48 + (7 * r ** 3) / 5760 + (31 * r ** 5) / 80640 + (127 * r ** 7) / 430080;
}

/** zeta(1/2 + i t), turned to be real: a sum up to n, and the formula of Euler and Maclaurin for the rest. */
export function hardy(t: number): number {
  const n = 10 + Math.floor(t / 2);
  let [re, im] = [0, 0];
  for (let k = 1; k < n; k++) {
    const size = 1 / Math.sqrt(k);
    const angle = -t * Math.log(k);
    re += size * Math.cos(angle);
    im += size * Math.sin(angle);
  }
  const lastRe = Math.cos(t * Math.log(n)) / Math.sqrt(n);
  const lastIm = -Math.sin(t * Math.log(n)) / Math.sqrt(n);
  // n / (s - 1) + 1/2, where s - 1 = -1/2 + i t
  const d = 0.25 + t * t;
  const [hRe, hIm] = [0.5 - (0.5 * n) / d, (-t * n) / d];
  re += lastRe * hRe - lastIm * hIm;
  im += lastRe * hIm + lastIm * hRe;
  let [aRe, aIm] = [(lastRe * 0.5 - lastIm * t) / n, (lastRe * t + lastIm * 0.5) / n];
  COEFFICIENTS.forEach((c, k) => {
    re += c * aRe;
    im += c * aIm;
    for (const m of [2 * k + 1.5, 2 * k + 2.5]) [aRe, aIm] = [(aRe * m - aIm * t) / n, (aRe * t + aIm * m) / n];
  });
  const turn = theta(t);
  return Math.cos(turn) * re - Math.sin(turn) * im;
}

/** The heights of the zeros, from the first on; each is worked out when it is needed. */
export class Zeros {
  private readonly found: number[] = [];
  private t = 10;
  private value = hardy(10);
  /** The height of zero `n`, counted from 0. */
  at(n: number): number {
    while (this.found.length <= n) {
      const next = this.t + 0.6 / Math.log(this.t / 2);
      const value = hardy(next);
      if (this.value * value < 0) this.found.push(this.narrow(this.t, next, this.value, value));
      this.t = next;
      this.value = value;
    }
    return this.found[n]!;
  }
  /** False position; an end that stays put twice counts half (the Illinois method). */
  private narrow(a: number, b: number, fa: number, fb: number): number {
    let last = b;
    for (let i = 0; i < 60; i++) {
      const m = (a * fb - b * fa) / (fb - fa);
      const f = hardy(m);
      if (f === 0 || Math.abs(m - last) < 1e-12 * m) return m;
      last = m;
      if (f * fb < 0) [a, fa] = [b, fb];
      else fa /= 2;
      [b, fb] = [m, f];
    }
    return last;
  }
}

// ---- the staircase ---------------------------------------------------------------------------------

/** The logarithmic integral, by its series in ln x. */
export function logIntegral(x: number): number {
  const l = Math.log(x);
  let sum = EULER + Math.log(Math.abs(l));
  for (let k = 1, term = 1; k < 1000; k++) {
    term *= l / k;
    sum += term / k;
    if (Math.abs(term) < 1e-17 * Math.abs(sum)) break;
  }
  return sum;
}
/** The integral of e^-t / t from z on. */
export function exponentialRest(z: number): number {
  if (z < 1) {
    let sum = -EULER - Math.log(z);
    for (let k = 1, term = 1; k < 20; k++) {
      term *= -z / k;
      sum -= term / k;
    }
    return sum;
  }
  let below = 0;
  for (let k = z > 8 ? 16 : 80; k >= 1; k--) below = k / (1 + k / (z + below));
  return Math.exp(-z) / (z + below);
}
/** The real part of the exponential integral of x + i y, for y away from 0: a continued fraction. */
export function exponentialIntegral(x: number, y: number): number {
  const size = x * x + y * y;
  let [re, im] = [0, 0];
  for (let k = size > 900 ? 10 : size > 144 ? 16 : 40; k >= 1; k--) {
    // below = k / (1 + k / (w + below)) = k (w + below) / (w + below + k), where w = -x - i y
    const [aRe, aIm] = [re - x, im - y];
    const bRe = aRe + k;
    const d = bRe * bRe + aIm * aIm;
    re = (k * (aRe * bRe + aIm * aIm)) / d;
    im = (k * k * aIm) / d;
  }
  re -= x;
  im -= y;
  return (-Math.exp(x) * (Math.cos(y) * re + Math.sin(y) * im)) / (re * re + im * im);
}
/** Moebius' function: 0 if a square divides n, else 1 or -1 for an even or odd number of prime factors. */
export function moebius(n: number): number {
  let sign = 1;
  for (let p = 2; p <= n; p++) {
    if (n % p) continue;
    n /= p;
    sign = -sign;
    if (n % p === 0) return 0;
  }
  return sign;
}

export interface Root {
  log: number;
  weight: number;
}
/** The roots x^(1/n) that count, with the weights mu(n) / n. Those below 1.9 fade out. */
export function rootsOf(x: number): Root[] {
  const roots: Root[] = [];
  for (let n = 1; Math.log(x) / n > Math.log(1.5); n++) {
    const log = Math.log(x) / n;
    const part = Math.min(1, Math.max(0, (Math.exp(log) - 1.5) / 0.4));
    const weight = (moebius(n) * part * part * (3 - 2 * part)) / n;
    if (weight !== 0) roots.push({ log, weight });
  }
  return roots;
}
/** The count before the first zero: a smooth curve through the middle of the steps. */
export function smoothCount(x: number): number {
  let sum = 0;
  for (const { log, weight } of rootsOf(x)) {
    let rest = 0;
    for (let z = 2 * log; z < 40; z += 2 * log) rest += exponentialRest(z);
    sum += weight * (logIntegral(Math.exp(log)) - Math.LN2 + rest);
  }
  return sum;
}
/** What the zero at height gamma adds: a wave in ln x. */
export function wave(gamma: number, roots: readonly Root[]): number {
  let sum = 0;
  for (const { log, weight } of roots) sum -= 2 * weight * exponentialIntegral(0.5 * log, gamma * log);
  return sum;
}

/** The staircase of the primes up to `end`, and the curve that follows it more and more closely. */
export class Rebuilt {
  readonly x: number[];
  readonly count: number[] = [];
  readonly smooth: number[];
  private readonly roots: Root[][];
  value: number[];
  last: number[];
  zeros = 0;
  constructor(
    readonly end: number,
    places: number,
  ) {
    this.x = Array.from({ length: places }, (_, i) => 2 + ((end - 2) * i) / (places - 1));
    this.roots = this.x.map(rootsOf);
    this.smooth = this.x.map(smoothCount);
    this.value = [...this.smooth];
    this.last = this.x.map(() => 0);
    const primes = new Set(primesUpTo(end));
    for (let n = 0; n <= end; n++) this.count.push((this.count[n - 1] ?? 0) + Number(primes.has(n)));
  }
  add(gamma: number): void {
    this.last = this.roots.map((roots) => wave(gamma, roots));
    this.value = this.value.map((v, i) => v + this.last[i]!);
    this.zeros++;
  }
  clear(): void {
    this.value = [...this.smooth];
    this.last = this.x.map(() => 0);
    this.zeros = 0;
  }
  countAt(x: number): number {
    return this.count[Math.min(this.end, Math.floor(x))]!;
  }
  /** How far the curve is off, on average. */
  get miss(): number {
    return this.value.reduce((sum, v, i) => sum + Math.abs(v - this.countAt(this.x[i]!)), 0) / this.x.length;
  }
}
