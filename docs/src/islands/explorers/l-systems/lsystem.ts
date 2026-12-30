/**
 * L-systems: rewriting rules, exact growth, and the turtle that draws. The same mathematics, text format and random
 * decisions as in Math_Chaos/L_Systems, so a seed gives the same plant there.
 */

/** A symbol of a word, with the number in brackets behind it if there is one. */
export interface Sign {
  letter: string;
  value?: number;
}
export type Word = readonly Sign[];
export interface Choice {
  weight: number;
  word: Word;
}
export type Rules = Readonly<Record<string, readonly Choice[]>>;
export interface System {
  axiom: Word;
  /** Applied to every letter in every step. */
  rules: Rules;
  /** Applied once, after the last step. */
  ends: Rules;
  /** Degrees, for turns without a number of their own. */
  angle: number;
  heading: number;
  /** Of the first line, in percent of the size of the drawing. */
  width: number;
  steps: number;
  plant: boolean;
}
export class ParseError extends Error {}

const SIGNS = '+-&^\\/|[]!*@%';
export const MOST_STEPS = 40;
const isLetter = (c: string) => /^[A-Za-z]$/.test(c);
const drawsLine = (c: string) => c === 'F' || c === 'G';

function parseNumber(text: string, what: string): number {
  const x = text.trim() === '' ? NaN : Number(text);
  if (!(Math.abs(x) < 1e9)) throw new ParseError(`${what} is not a number: ${text}`);
  return x;
}

export function parseWord(text: string): Sign[] {
  const word: Sign[] = [];
  let open = 0;
  for (let i = 0; i < text.length; i++) {
    const letter = text[i]!;
    if (letter === ' ' || letter === '\t') continue;
    if (!isLetter(letter) && !SIGNS.includes(letter)) throw new ParseError(`unknown sign: ${letter}`);
    if (letter === '[') open++;
    if (letter === ']' && --open < 0) throw new ParseError('a ] without its [');
    if (text[i + 1] === '(') {
      const end = text.indexOf(')', i);
      if (end < 0) throw new ParseError('a ( without its )');
      word.push({ letter, value: parseNumber(text.slice(i + 2, end), `the number behind ${letter}`) });
      i = end;
    } else word.push({ letter });
  }
  if (open) throw new ParseError('a [ without its ]');
  return word;
}
export const wordText = (word: Word) => word.map((s) => (s.value === undefined ? s.letter : `${s.letter}(${Number(s.value.toPrecision(6))})`)).join('');

function addRule(rules: Record<string, Choice[]>, text: string) {
  const equals = text.indexOf('=');
  const [letter, weight] = text.slice(0, equals).split(':').map((s) => s.trim());
  if (!letter || !isLetter(letter)) throw new ParseError(`a rule starts with one letter, such as F = FF: ${text}`);
  const choice = { weight: weight === undefined ? 1 : parseNumber(weight, `the weight of ${letter}`), word: parseWord(text.slice(equals + 1)) };
  if (!(choice.weight > 0)) throw new ParseError(`the weight of ${letter} has to be above 0`);
  (rules[letter] ??= []).push(choice);
}

/** Reads the text format of the C++ program: `axiom = X`, `X = F[+X][-X]`, `X:2 = ...`, `end X = @`, `angle = 25` and so on. */
export function parseSystem(text: string): System {
  const rules: Record<string, Choice[]> = {};
  const ends: Record<string, Choice[]> = {};
  const system = { axiom: [] as Word, rules, ends, angle: 90, heading: 90, width: 1, steps: 4, plant: false };
  for (const raw of text.split('\n')) {
    const line = raw.replace(/#.*/, '').trim();
    if (!line) continue;
    const equals = line.indexOf('=');
    if (equals < 0) throw new ParseError(`a line needs a =: ${line}`);
    const name = line.slice(0, equals).trim();
    const value = line.slice(equals + 1).trim();
    const within = (low: number, high: number) => {
      const x = parseNumber(value, name);
      if (x < low || x > high) throw new ParseError(`${name} goes from ${low} to ${high}`);
      return x;
    };
    if (name === 'axiom') system.axiom = parseWord(value);
    else if (name === 'angle') system.angle = within(-360, 360);
    else if (name === 'heading') system.heading = within(-360, 360);
    else if (name === 'width') system.width = within(0, 20);
    else if (name === 'steps') system.steps = Math.floor(within(0, MOST_STEPS));
    else if (name === 'look' && (value === 'plant' || value === 'line')) system.plant = value === 'plant';
    else if (name.startsWith('end ')) addRule(ends, line.slice(4));
    else if (name.length === 1 || name.includes(':')) addRule(rules, line);
    else throw new ParseError(`unknown entry: ${line}`);
  }
  if (!system.axiom.length) throw new ParseError('a system needs an axiom, the word to start with');
  return system;
}

function* words(system: System): Generator<Word> {
  yield system.axiom;
  for (const set of [system.rules, system.ends]) for (const choices of Object.values(set)) for (const c of choices) yield c.word;
}
const uses = (system: System, signs: string) => [...words(system)].some((word) => word.some((s) => signs.includes(s.letter)));
export const isFlat = (system: System) => !uses(system, '&^\\/');
export const isRandom = (system: System) => Object.values(system.rules).some((choices) => choices.length > 1);

// ---- rewriting ---------------------------------------------------------------------------------------

// Every letter carries a key from which chance decides about it, and hands keys down to the letters it becomes. So one
// more step adds to a plant and changes nothing about what is already there.
function mixed(z: number): number {
  z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
  z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
  return (z ^ (z >>> 16)) >>> 0;
}
const childKey = (key: number, index: number) => mixed((Math.imul(key, 0x9e3779b1) + index + 0x9e3779b9) | 0);
function chosen(choices: readonly Choice[], key: number): Word {
  if (choices.length === 1) return choices[0]!.word;
  let left = ((mixed(key ^ 0x5bd1e995) + 0.5) / 4294967296) * choices.reduce((sum, c) => sum + c.weight, 0);
  return (choices.find((c) => (left -= c.weight) < 0) ?? choices[choices.length - 1]!).word;
}

/** Rewriting stops after this many symbols: a rule such as A = AA would go on for hours without drawing a line. */
const MOST_WORK = 5e6;

/** Goes through the word after `steps` steps without storing it. `visit` returns false to stop. Tells whether it came to the end. */
export function expand(system: System, steps: number, seed: number, visit: (s: Sign) => boolean): boolean {
  let work = MOST_WORK;
  const go = (word: Word, left: number, key: number): boolean => {
    for (let i = 0; i < word.length; i++) {
      if (--work < 0) return false;
      const sign = word[i]!;
      // A letter without a rule waits for the end; -1 stands for the time after it.
      const grows = left > 0 && system.rules[sign.letter] !== undefined;
      const choices = left < 0 ? undefined : (grows ? system.rules : system.ends)[sign.letter];
      if (choices) {
        const mine = childKey(key, i);
        if (!go(chosen(choices, mine), grows ? left - 1 : -1, mine)) return false;
      } else if (!visit(sign)) return false;
    }
    return true;
  };
  return go(system.axiom, steps, mixed((seed + 0x9e3779b9) | 0));
}
export function wordAfter(system: System, steps: number, seed = 1, most = 100_000): Sign[] {
  const word: Sign[] = [];
  expand(system, steps, seed, (s) => word.length < most && word.push(s) > 0);
  return word;
}

// ---- the turtle --------------------------------------------------------------------------------------

export type Vec = readonly [number, number, number];
const add = (a: Vec, b: Vec, s = 1): Vec => [a[0] + s * b[0], a[1] + s * b[1], a[2] + s * b[2]];
const times = (s: number, a: Vec): Vec => [s * a[0], s * a[1], s * a[2]];
const size = (a: Vec) => Math.hypot(a[0], a[1], a[2]);
const near = (a: Vec, b: Vec) => Math.abs(a[0] - b[0]) < 1e-7 && Math.abs(a[1] - b[1]) < 1e-7 && Math.abs(a[2] - b[2]) < 1e-7;

interface Frame {
  ahead: Vec;
  left: Vec;
  up: Vec;
}
/** Turns two directions by an angle towards each other. */
function turned(a: Vec, b: Vec, degrees: number): [Vec, Vec] {
  const c = Math.cos((degrees * Math.PI) / 180);
  const s = Math.sin((degrees * Math.PI) / 180);
  return [add(times(c, a), b, s), add(times(c, b), a, -s)];
}
/** Does what a turning sign says; false for every other symbol. */
function turnBy(f: Frame, sign: Sign, angle: number): boolean {
  const d = sign.value ?? angle;
  switch (sign.letter) {
    case '+': [f.ahead, f.left] = turned(f.ahead, f.left, d); return true;
    case '-': [f.ahead, f.left] = turned(f.ahead, f.left, -d); return true;
    case '&': [f.ahead, f.up] = turned(f.ahead, f.up, -d); return true;
    case '^': [f.ahead, f.up] = turned(f.ahead, f.up, d); return true;
    case '\\': [f.left, f.up] = turned(f.left, f.up, -d); return true;
    case '/': [f.left, f.up] = turned(f.left, f.up, d); return true;
    case '|': [f.ahead, f.left] = turned(f.ahead, f.left, 180); return true;
    default: return false;
  }
}

export type Kind = 'line' | 'leaf' | 'petal' | 'heart';
/** Something the turtle has drawn. A leaf or petal goes from its foot to its tip, `side` wide to each side. */
export interface Part {
  kind: Kind;
  from: Vec;
  to: Vec;
  side: Vec;
  /** Of a line, as a part of the first one; of a heart (the middle of a blossom), its radius. */
  width: number;
  /** Branches in branches. */
  order: number;
}
export interface Drawing {
  parts: Part[];
  low: Vec;
  high: Vec;
  extent: number;
  /** Largest distance from the vertical line through the middle. */
  reach: number;
  lines: number;
  symbols: number;
  mostOrder: number;
  flat: boolean;
}
const THINNER = 0.7;
const SHORTER = 0.8;
const NOWHERE: Vec = [0, 0, 0];

export function draw(system: System, steps: number, seed = 1): Drawing {
  const flat = isFlat(system);
  const parts: Part[] = [];
  let lines = 0;
  let symbols = 0;
  let mostOrder = 0;
  const low: [number, number, number] = [0, 0, 0];
  const high: [number, number, number] = [0, 0, 0];
  let turtle = { at: NOWHERE, ahead: [0, 1, 0] as Vec, left: [-1, 0, 0] as Vec, up: [0, 0, 1] as Vec, step: 1, width: 1, order: 0 };
  [turtle.ahead, turtle.left] = turned(turtle.ahead, turtle.left, system.heading - 90);
  const stack: (typeof turtle)[] = [];
  const put = (kind: Kind, to: Vec, side: Vec, width: number) => {
    const from = turtle.at;
    parts.push({ kind, from, to, side, width, order: turtle.order });
    mostOrder = Math.max(mostOrder, turtle.order);
    for (let k = 0; k < 3; k++) {
      low[k] = Math.min(low[k]!, from[k]!, to[k]!);
      high[k] = Math.max(high[k]!, from[k]!, to[k]!);
    }
  };
  expand(system, steps, seed, (s) => {
    symbols++;
    if (turnBy(turtle, s, system.angle)) return true;
    const length = turtle.step * (s.value ?? 1);
    switch (s.letter) {
      case 'F':
      case 'G': {
        const to = add(turtle.at, turtle.ahead, length);
        put('line', to, NOWHERE, turtle.width);
        lines++;
        turtle.at = to;
        break;
      }
      case 'f': turtle.at = add(turtle.at, turtle.ahead, length); break;
      case '[': stack.push({ ...turtle }); turtle.order++; break;
      case ']': turtle = stack.pop()!; break;
      case '!': turtle.width *= s.value ?? THINNER; break;
      case '*': turtle.step *= s.value ?? SHORTER; break;
      case '@': put('leaf', add(turtle.at, turtle.ahead, length), times(0.22 * length, turtle.left), 1); break;
      case '%': {
        // Five petals around the way ahead, and the heart of the blossom.
        let [out, around] = flat ? [turtle.ahead, turtle.left] : [turtle.left, turtle.up];
        for (let i = 0; i < 5; i++) {
          const towards = flat ? out : add(times(0.8, out), turtle.ahead, 0.6);
          put('petal', add(turtle.at, towards, 0.6 * length), times(0.2 * length, around), 1);
          [out, around] = turned(out, around, 72);
        }
        put('heart', turtle.at, NOWHERE, 0.13 * length);
        break;
      }
    }
    return true;
  });
  const middle = times(0.5, add(low, high));
  let reach = 0;
  for (const p of parts) for (const q of [p.from, p.to]) reach = Math.max(reach, Math.hypot(q[0] - middle[0], q[2] - middle[2]));
  return { parts, low, high, extent: size(add(high, low, -1)), reach, lines, symbols, mostOrder, flat };
}

// ---- growth ------------------------------------------------------------------------------------------

type Row = number[];
type Matrix = Row[];
const zeros = (n: number): Matrix => Array.from({ length: n }, () => new Array<number>(n).fill(0));
function product(a: Matrix, b: Matrix): Matrix {
  const c = zeros(a.length);
  a.forEach((row, i) => row.forEach((x, k) => x !== 0 && b[k]!.forEach((y, j) => (c[i]![j]! += x * y))));
  return c;
}
const apply = (a: Matrix, v: Row): Row => a.map((row) => row.reduce((sum, x, j) => sum + x * v[j]!, 0));
const dot = (a: Row, b: Row) => a.reduce((sum, x, i) => sum + x * b[i]!, 0);

/** Divides by the largest entry; returns its logarithm, or null for a matrix of zeros. */
function normalise(m: Matrix): number | null {
  const largest = m.reduce((most, row) => row.reduce((r, x) => Math.max(r, Math.abs(x)), most), 0);
  if (largest === 0) return null;
  for (const row of m) for (let j = 0; j < row.length; j++) row[j]! /= largest;
  return Math.log(largest);
}
/** The largest size of an eigenvalue: the limit of |M^n|^(1/n), by squaring up to n = 2^60. */
function spectralRadius(matrix: Matrix): number {
  let m = matrix.map((row) => [...row]);
  let log = 0;
  for (let i = 0; i < 60; i++) {
    const part = normalise(m);
    if (part === null) return 0;
    log += part * 2 ** -i;
    m = product(m, m);
  }
  return Math.exp(log);
}
/** By how much M stretches v in the long run, looking only at the space that v, Mv, MMv ... span (Arnoldi's method). */
function longRunStretch(m: Matrix, v: Row): number {
  const start = Math.sqrt(dot(v, v));
  if (start === 0) return 0;
  const space = [v.map((x) => x / start)];
  const small = zeros(m.length);
  for (let j = 0; j < m.length; j++) {
    let w = apply(m, space[j]!);
    const before = Math.sqrt(dot(w, w));
    for (let round = 0; round < 2; round++)
      space.forEach((s, i) => {
        const part = dot(s, w);
        small[i]![j]! += part;
        w = w.map((x, k) => x - part * s[k]!);
      });
    const rest = Math.sqrt(dot(w, w));
    if (rest <= 1e-9 * before || j + 1 === m.length) break;
    small[j + 1]![j] = rest;
    space.push(w.map((x) => x / rest));
  }
  return spectralRadius(small);
}
const ROUNDING = 1e-12;

/** How fast a system grows, exactly and without rewriting. With chance in the rules these are averages over all plants. */
export class Growth {
  readonly letters: string[];
  /** In the long run, every step multiplies the number of lines by this. */
  readonly rate: number;
  /** With a rate of 1, the lines grow like this power of the number of steps. */
  readonly degree: number | null;
  /** In the long run, every step multiplies the size by this; null if that is not known. */
  readonly scale: number | null;
  /** Similarity dimension: a drawing that is `scale` times as large holds `rate` times as many lines. */
  readonly dimension: number | null;
  private readonly step: Matrix;
  private readonly end: Matrix;

  constructor(private readonly system: System) {
    this.letters = [...new Set([...words(system)].flatMap((word) => word.map((s) => s.letter)).concat(Object.keys(system.rules), Object.keys(system.ends)))].sort();
    this.step = this.matrix(system.rules);
    this.end = this.matrix(system.ends);
    this.rate = this.findRate();
    const many = 4096;
    this.degree = Math.abs(this.rate - 1) > 1e-6 ? null : Math.round(Math.log2(this.lines(2 * many) / this.lines(many)));
    this.scale = this.findScale();
    this.dimension = this.scale === null || this.scale < 1 + 1e-6 || this.rate < 1 - 1e-9 ? null : Math.log(this.rate) / Math.log(this.scale);
  }
  private index(letter: string) {
    return this.letters.indexOf(letter);
  }
  private matrix(rules: Rules): Matrix {
    const m = zeros(this.letters.length);
    this.letters.forEach((letter, i) => {
      const choices = rules[letter];
      if (!choices) return void (m[i]![i] = 1);
      const total = choices.reduce((sum, c) => sum + c.weight, 0);
      for (const c of choices) for (const s of c.word) m[i]![this.index(s.letter)]! += c.weight / total;
    });
    return m;
  }
  /** Average number of each symbol after `steps` steps, in the order of `letters`. */
  counts(steps: number): Row {
    const next = (now: Row, m: Matrix) => {
      const out = new Array<number>(now.length).fill(0);
      now.forEach((x, i) => x !== 0 && m[i]!.forEach((y, j) => (out[j]! += x * y)));
      return out;
    };
    let now = new Array<number>(this.letters.length).fill(0);
    for (const s of this.system.axiom) now[this.index(s.letter)]!++;
    for (let i = 0; i < steps; i++) now = next(now, this.step);
    return next(now, this.end);
  }
  count(steps: number, which?: string) {
    return this.counts(steps).reduce((sum, x, i) => sum + (!which || which.includes(this.letters[i]!) ? x : 0), 0);
  }
  lines(steps: number) {
    return this.count(steps, 'FG');
  }

  /** The letters that come up from the axiom. */
  private coming(): boolean[] {
    const comes = this.letters.map((l) => this.system.axiom.some((s) => s.letter === l));
    for (const _ of this.letters) this.step.forEach((row, i) => comes[i] && row.forEach((x, j) => x > 0 && (comes[j] = true)));
    return comes;
  }
  private findRate(): number {
    const comes = this.coming();
    const leads = this.letters.map(drawsLine);
    for (const _ of this.letters) this.step.forEach((row, i) => row.forEach((x, j) => leads[j] && x + this.end[i]![j]! > 0 && (leads[i] = true)));
    const counts = (i: number) => comes[i]! && leads[i]!;
    return spectralRadius(this.step.map((row, i) => row.map((x, j) => (counts(i) && counts(j) ? x : 0))));
  }

  /** The way of a letter is the sum of the ways of the letters it becomes, each turned by what comes before it: a matrix with 3 x 3 numbers per pair. */
  private carry(rules: Rules, turns: Frame[]): { move: Matrix; lengths: Matrix; turns: Frame[] } {
    const { system, letters } = this;
    const n = letters.length;
    const move = zeros(3 * n);
    const lengths = zeros(n);
    const after = letters.map((letter, i) => {
      const now: Frame = { ahead: [1, 0, 0], left: [0, 1, 0], up: [0, 0, 1] };
      const seen = (v: Vec) => add(add(times(v[0], now.ahead), now.left, v[1]), now.up, v[2]);
      const go = (j: number, length: number) => {
        lengths[i]![j]! += Math.abs(length);
        [now.ahead, now.left, now.up].forEach((axis, k) => axis.forEach((x, r) => (move[3 * i + r]![3 * j + k]! += length * x)));
        const t = turns[j]!;
        [now.ahead, now.left, now.up] = [seen(t.ahead), seen(t.left), seen(t.up)];
      };
      const choices = rules[letter];
      if (!choices) {
        if (isLetter(letter)) go(i, 1);
        return now;
      }
      let branch = 0;
      for (const s of choices[0]!.word) {
        branch += Number(s.letter === '[') - Number(s.letter === ']');
        if (branch > 0 || s.letter === ']') continue;
        const stays = !system.rules[s.letter] && !system.ends[s.letter];
        if (isLetter(s.letter)) go(this.index(s.letter), stays ? (s.value ?? 1) : 1);
        else turnBy(now, s, system.angle);
      }
      return now;
    });
    move.forEach((row, i) => row.forEach((x, j) => Math.abs(x) < ROUNDING * lengths[Math.floor(i / 3)]![Math.floor(j / 3)]! && (row[j] = 0)));
    return { move, lengths, turns: after };
  }
  private findScale(): number | null {
    const { system, letters } = this;
    if (isRandom(system) || uses(system, '*')) return null;
    const comes = this.coming();
    let turns = letters.map((): Frame => ({ ahead: [1, 0, 0], left: [0, 1, 0], up: [0, 0, 1] }));
    let path = letters.map((l) => Number(drawsLine(l) || l === 'f'));
    let ways = path.flatMap((x) => [x, 0, 0]);
    // A way that is tiny against the sum of all lengths on it leads back to where it began.
    const go = (c: { move: Matrix; lengths: Matrix }) => {
      path = apply(c.lengths, path);
      ways = apply(c.move, ways).map((x, i) => (Math.abs(x) < ROUNDING * path[Math.floor(i / 3)]! ? 0 : x));
    };
    const end = this.carry(system.ends, turns);
    turns = end.turns;
    go(end);
    const seen = [turns];
    const before = [ways];
    const moves: Matrix[] = [];
    for (let step = 0; step < 720; step++) {
      const next = this.carry(system.rules, turns);
      turns = next.turns;
      moves.push(next.move);
      // Once the turns repeat, so do the matrices: the product over one period tells the rest.
      const k = seen.findIndex((old) => old.every((f, i) => near(f.ahead, turns[i]!.ahead) && near(f.left, turns[i]!.left)));
      if (k >= 0) {
        let all = moves[k]!.map((row) => [...row]);
        let log = 0;
        for (let j = k; ; ) {
          const part = normalise(all);
          if (part === null) return null;
          log += part;
          if (++j === moves.length) break;
          all = product(moves[j]!, all);
        }
        const here = (i: number) => comes[Math.floor(i / 3)]!;
        const stretch = longRunStretch(all.map((row, i) => (here(i) ? row : row.map(() => 0))), before[k]!.map((x, i) => (here(i) ? x : 0)));
        return stretch === 0 ? null : Math.exp((Math.log(stretch) + log) / (moves.length - k));
      }
      go(next);
      seen.push(turns);
      before.push(ways);
    }
    return null;
  }
}

/** The most steps that can still be drawn smoothly. */
export function mostSteps(system: System, growth: Growth): number {
  const parts = isFlat(system) ? 70_000 : 12_000;
  let n = 0;
  while (n < MOST_STEPS && growth.count(n + 1) < 6e5 && growth.count(n + 1, 'FG@') + 6 * growth.count(n + 1, '%') <= parts) n++;
  return n;
}

/** Whether some turn has no number of its own, so that the angle matters. */
export const usesAngle = (system: System) => [...words(system)].some((word) => word.some((s) => '+-&^\\/'.includes(s.letter) && s.value === undefined));
