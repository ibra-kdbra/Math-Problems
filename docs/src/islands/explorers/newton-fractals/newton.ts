/**
 * Newton's method on the complex plane: functions given by their roots and poles, the iteration, the cycles that trap
 * it, and the colours of the three pictures. The same mathematics as Math_Chaos/Newton_Fractals (newton.hpp,
 * picture.hpp). No DOM access.
 */
import type { View } from '../_mandelbrot/mandelbrot';

/** A complex number: real and imaginary part. */
export type Complex = readonly [number, number];

/** f(z) = (z - root)(z - root)... / ((z - pole)...). The same root twice is a double root. */
export interface Func {
  readonly roots: readonly Complex[];
  readonly poles: readonly Complex[];
}
export type Rule = 'newton' | 'halley';
export interface Method {
  readonly rule: Rule;
  /** Of the step: below 1 is careful, above 1 is hasty. */
  readonly factor: number;
}
export const PLAIN: Method = { rule: 'newton', factor: 1 };
/** Roots and poles together. */
export const MOST_POINTS = 8;
/** A point this close to a root has arrived. */
export const NEAR = 1e-3;

const add = (a: Complex, b: Complex, times = 1): Complex => [a[0] + times * b[0], a[1] + times * b[1]];
const mul = (a: Complex, b: Complex): Complex => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const div = (a: Complex, b: Complex): Complex => {
  const n = b[0] * b[0] + b[1] * b[1];
  return [(a[0] * b[0] + a[1] * b[1]) / n, (a[1] * b[0] - a[0] * b[1]) / n];
};
export const size = (z: Complex) => Math.hypot(z[0], z[1]);
export const distance = (a: Complex, b: Complex) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function value(f: Func, z: Complex): Complex {
  const product = (points: readonly Complex[]) => points.reduce<Complex>((v, p) => mul(v, add(z, p, -1)), [1, 0]);
  return f.poles.length ? div(product(f.roots), product(f.poles)) : product(f.roots);
}

/** f'/f is the sum of 1/(z - root) minus that of 1/(z - pole); with the squares of the terms, f''/f = first² - second. */
export function sums(f: Func, z: Complex): { first: Complex; second: Complex } {
  let [a, b, c, d] = [0, 0, 0, 0];
  const take = (p: Complex, sign: number) => {
    const x = z[0] - p[0];
    const y = z[1] - p[1];
    const n = x * x + y * y;
    const re = x / n;
    const im = -y / n;
    a += sign * re;
    b += sign * im;
    c += sign * (re * re - im * im);
    d += sign * 2 * re * im;
  };
  for (const r of f.roots) take(r, 1);
  for (const p of f.poles) take(p, -1);
  return { first: [a, b], second: [c, d] };
}

/** One step. Newton: z - f/f'. Halley: z - 2 f f' / (2 f'² - f f''). */
export function step(f: Func, m: Method, z: Complex): Complex {
  const { first, second } = sums(f, z);
  const by = m.rule === 'newton' ? div([1, 0], first) : div([2 * first[0], 2 * first[1]], add(mul(first, first), second));
  return add(z, by, -m.factor);
}

export interface Journey {
  /** The root nearest to the end; -1 when the point ran off to infinity. */
  root: number;
  /** Within NEAR of that root. */
  arrived: boolean;
  /** Steps taken; with a fraction for an arrival, so that it varies smoothly with the start. */
  steps: number;
  end: Complex;
}

/** Steps from `z` until a root is reached, but at most `limit`. */
export function follow(f: Func, m: Method, z: Complex, limit: number): Journey {
  let before = z;
  for (let n = 0; ; n++) {
    if (!(z[0] * z[0] + z[1] * z[1] < 1e30)) return { root: -1, arrived: false, steps: n, end: z };
    let root = -1;
    let least = Infinity;
    f.roots.forEach((r, k) => {
      const d = (z[0] - r[0]) ** 2 + (z[1] - r[1]) ** 2;
      if (d < least) [least, root] = [d, k];
    });
    if (least < NEAR * NEAR) {
      if (n === 0) return { root, arrived: true, steps: 0, end: z };
      // The number of correct digits doubles with every step: interpolate the logarithm of the distance on a logarithmic scale.
      const from = -Math.log(Math.min(0.9, distance(before, f.roots[root]!)));
      const to = -0.5 * Math.log(Math.max(least, 1e-30));
      return { root, arrived: true, steps: n - 1 + Math.log(-Math.log(NEAR) / from) / Math.log(to / from), end: z };
    }
    if (n >= limit) return { root, arrived: false, steps: n, end: z };
    before = z;
    z = step(f, m, z);
  }
}

/** The points visited from `z`, until they rest or leave. */
export function path(f: Func, m: Method, z: Complex, most = 80): Complex[] {
  const out: Complex[] = [z];
  for (let n = 0; n < most; n++) {
    const next = step(f, m, z);
    if (!(size(next) < 1e6)) break;
    out.push(next);
    if (distance(next, z) < 1e-9) break;
    z = next;
  }
  return out;
}

// ---- polynomials: coefficients from the constant term upwards ----------------------------------------------------

export type Polynomial = readonly Complex[];

const multiply = (a: Polynomial, b: Polynomial): Polynomial => {
  if (!a.length || !b.length) return [];
  const out: Complex[] = Array.from({ length: a.length + b.length - 1 }, () => [0, 0]);
  a.forEach((x, i) => b.forEach((y, j) => (out[i + j] = add(out[i + j]!, mul(x, y)))));
  return out;
};
const plus = (a: Polynomial, b: Polynomial, times: number): Polynomial => Array.from({ length: Math.max(a.length, b.length) }, (_, i) => add(a[i] ?? [0, 0], b[i] ?? [0, 0], times));
const derivative = (p: Polynomial): Polynomial => p.slice(1).map((c, i) => [(i + 1) * c[0], (i + 1) * c[1]]);
const evaluate = (p: Polynomial, z: Complex): Complex => p.reduceRight<Complex>((v, c) => add(mul(v, z), c), [0, 0]);
export const expand = (roots: readonly Complex[]): Polynomial => roots.reduce<Polynomial>((p, r) => multiply(p, [[-r[0], -r[1]], [1, 0]]), [[1, 0]]);

/** All roots at once with the Aberth-Ehrlich method. Roots closer together than NEAR are taken for one multiple root. */
export function solve(coefficients: Polynomial): Complex[] {
  const largest = Math.max(0, ...coefficients.map(size));
  let n = coefficients.length;
  while (n > 0 && size(coefficients[n - 1]!) <= 1e-12 * largest) n--;
  const p = coefficients.slice(0, n--);
  if (n < 1) return [];
  const slopes = derivative(p);
  const bound = Math.max(1e-9, ...p.slice(0, n).map((c, i) => (size(c) / size(p[n]!)) ** (1 / (n - i))));
  const z: Complex[] = Array.from({ length: n }, (_, i) => [bound * Math.cos((2 * Math.PI * i) / n + 0.4), bound * Math.sin((2 * Math.PI * i) / n + 0.4)]);
  for (let round = 0; round < 500; round++) {
    let moved = 0;
    for (let i = 0; i < n; i++) {
      const v = evaluate(p, z[i]!);
      if (size(v) === 0) continue;
      let push: Complex = [0, 0];
      z.forEach((other, j) => {
        if (j !== i && distance(other, z[i]!) > 0) push = add(push, div([1, 0], add(z[i]!, other, -1)));
      });
      const by = div([1, 0], add(div(evaluate(slopes, z[i]!), v), push, -1));
      if (!Number.isFinite(size(by))) continue;
      z[i] = add(z[i]!, by, -1);
      moved = Math.max(moved, size(by));
    }
    if (moved < 1e-15 * Math.max(1, bound)) break;
  }
  // A multiple root comes out as a small cluster around the exact place, which is a simple root of a derivative.
  const placed = new Set<number>();
  for (let i = 0; i < n; i++) {
    if (placed.has(i)) continue;
    const centre = z[i]!;
    const cluster = z.flatMap((other, j) => (j >= i && !placed.has(j) && distance(other, centre) < NEAR ? [j] : []));
    let place = cluster.reduce<Complex>((sum, j) => add(sum, z[j]!, 1 / cluster.length), [0, 0]);
    if (cluster.length > 1) {
      let d: Polynomial = p;
      for (let k = 1; k < cluster.length; k++) d = derivative(d);
      for (let round = 0; round < 4; round++) place = add(place, div(evaluate(d, place), evaluate(derivative(d), place)), -1);
    }
    for (const j of cluster) {
      z[j] = place;
      placed.add(j);
    }
  }
  return z;
}

// ---- where Newton's method gets stuck ----------------------------------------------------------------------------

/**
 * The zeros of f'' that are not roots. If whole regions of starts never reach a root because a cycle attracts them, one
 * of these points is among them (a theorem of Fatou), so following them finds every such cycle.
 */
export function freePoints(f: Func): Complex[] {
  const [p, q] = [expand(f.roots), expand(f.poles)];
  const [p1, q1] = [derivative(p), derivative(q)];
  // The numerator of (p/q)'' = (p'' q² - 2 p' q' q - p q'' q + 2 p q'²) / q³.
  let top = multiply(derivative(p1), multiply(q, q));
  top = plus(top, multiply(multiply(p1, q1), q), -2);
  top = plus(top, multiply(multiply(p, derivative(q1)), q), -1);
  top = plus(top, multiply(p, multiply(q1, q1)), 2);
  const out: Complex[] = [];
  for (const z of solve(top)) if ([...f.roots, ...f.poles, ...out].every((other) => distance(other, z) >= NEAR)) out.push(z);
  return out;
}

/** Every attracting cycle of Newton's method with whole steps, as the points on it. */
export function cycles(f: Func): Complex[][] {
  const out: Complex[][] = [];
  for (const start of freePoints(f)) {
    const j = follow(f, PLAIN, start, 3000);
    if (j.arrived || j.root < 0) continue;
    const cycle: Complex[] = [];
    let z = j.end;
    let slope: Complex = [1, 0];
    do {
      cycle.push(z);
      const { first, second } = sums(f, z);
      slope = mul(slope, add([1, 0], div(second, mul(first, first)), -1)); // N' = f f'' / f'²
      z = step(f, PLAIN, z);
    } while (distance(z, j.end) > 1e-7 && cycle.length < 200);
    const known = out.some((other) => other.some((p) => distance(p, j.end) < 1e-5));
    if (distance(z, j.end) <= 1e-7 && size(slope) < 1 && !known) out.push(cycle);
  }
  return out;
}

/** With at least as many poles as roots, starts that are far away run off to infinity. */
export const infinityAttracts = (f: Func) => f.poles.length >= f.roots.length;

/**
 * All cubics at once: two roots stay at -1 and 1, the third one is c. Any three different points are such a triple after
 * moving, turning and scaling the plane, which does not change Newton's method. The only free point is the middle.
 */
export const cubic = (c: Complex): Func => ({ roots: [[-1, 0], [1, 0], c], poles: [] });
export const middle = (c: Complex): Complex => [c[0] / 3, c[1] / 3];
/** Where a function lies on the map of all cubics: its third root after the first two were moved to -1 and 1. */
export function placeOf(f: Func): Complex | null {
  if (f.roots.length !== 3 || f.poles.length) return null;
  const [a, b, c] = f.roots as readonly [Complex, Complex, Complex];
  return distance(a, b) < 1e-9 ? null : div(add(add(c, c), add(a, b), -1), add(b, a, -1));
}

/** How the starts in a square share out: the part that reaches each root, and the average number of steps. */
export function shares(f: Func, m: Method, centre: Complex, radius: number, limit: number, side = 100): { parts: number[]; steps: number } {
  const parts = f.roots.map(() => 0);
  let [steps, arrived] = [0, 0];
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) {
      const j = follow(f, m, [centre[0] + radius * ((2 * x + 1) / side - 1), centre[1] + radius * ((2 * y + 1) / side - 1)], limit);
      if (!j.arrived) continue;
      parts[j.root]! += 1 / (side * side);
      steps += j.steps;
      arrived++;
    }
  return { parts, steps: arrived ? steps / arrived : 0 };
}

// ---- views and built-in functions --------------------------------------------------------------------------------

export const MAP_HOME: View = { cx: 0, cy: 0, r: 6 };

/** Roots and poles stay within this distance of the axes. */
export const BOUND = 8;
export const within = (z: Complex): Complex => [Math.min(BOUND, Math.max(-BOUND, z[0])), Math.min(BOUND, Math.max(-BOUND, z[1]))];

/** A view with room around all roots and poles. */
export function fit(f: Func): View {
  const all = [...f.roots, ...f.poles];
  if (!all.length) return { cx: 0, cy: 0, r: 2 };
  const [cx, cy] = all.reduce<Complex>((sum, p) => add(sum, p, 1 / all.length), [0, 0]);
  return { cx, cy, r: Math.max(0.5, ...all.map((p) => 1.6 * distance(p, [cx, cy]))) };
}

const circle = (n: number, radius = 1, turn = 0): Complex[] => Array.from({ length: n }, (_, k) => [radius * Math.cos((2 * Math.PI * k) / n + turn), radius * Math.sin((2 * Math.PI * k) / n + turn)]);

export type PresetId = 'cubic' | 'quintic' | 'ring' | 'row' | 'stuck' | 'rabbit' | 'double' | 'pole';
export interface Preset {
  id: PresetId;
  label: string;
  hint: string;
  func: Func;
  /** Where to look; default: all roots and poles. */
  view?: View;
  /** Start of the path that is shown first. */
  from?: Complex;
}
export const PRESETS: readonly Preset[] = [
  { id: 'cubic', label: 'Cubic', hint: 'Three roots. Wherever two basins meet, the third is there too.', func: { roots: circle(3), poles: [] }, from: [0.3, 0.4] },
  { id: 'quintic', label: 'Quintic', hint: 'Five roots on a circle.', func: { roots: circle(5), poles: [] }, from: [0.55, -0.9] },
  { id: 'ring', label: 'Ring', hint: 'Four roots inside, four outside.', func: { roots: [...circle(4), ...circle(4, 2, Math.PI / 4)], poles: [] } },
  { id: 'row', label: 'Row', hint: 'Five roots on a line.', func: { roots: [[-2, 0], [-1, 0], [0, 0], [1, 0], [2, 0]], poles: [] }, from: [0.57, 1.2] },
  { id: 'stuck', label: 'Stuck', hint: 'Starts in the black spots jump between 0 and 1 for ever.', func: { roots: solve([[2, 0], [-2, 0], [0, 0], [1, 0]]), poles: [] }, from: [0.1, 0] },
  { id: 'rabbit', label: 'Rabbit', hint: 'A cycle of six points makes this black rabbit.', func: cubic([0.069720922461, 4.525417342918]), view: { cx: 0.023, cy: 1.508, r: 0.5 } },
  { id: 'double', label: 'Double root', hint: 'Root 1 counts twice and is reached slowly.', func: { roots: [...circle(3), [1, 0]], poles: [] }, from: [-0.2, 0] },
  { id: 'pole', label: 'Pole', hint: 'A pole at 0. These are also the basins of Halley’s method for the cubic.', func: { roots: circle(3), poles: [[0, 0]] }, from: [-0.12, 0.05] },
];

export const PLACES = [
  { id: 'whole', label: 'Whole map', hint: 'Two roots stay at −1 and 1; every point is a place for the third.', view: MAP_HOME },
  { id: 'set', label: 'Mandelbrot set', hint: 'The largest of the black sets, around 4.52i.', view: { cx: 0, cy: 4.52, r: 0.13 } },
  { id: 'smaller', label: 'Smaller one', hint: 'Around 2.95i, with a cycle of three points.', view: { cx: 0, cy: 2.95, r: 0.05 } },
  { id: 'turned', label: 'Turned one', hint: 'Off the axis, at the edge of the green lens.', view: { cx: 0.811, cy: 0.843, r: 0.02 } },
] as const;
export type PlaceId = (typeof PLACES)[number]['id'];

// ---- colours -----------------------------------------------------------------------------------------------------

export type Rgb = readonly [number, number, number];
export const ROOT_COLOURS: readonly Rgb[] = [
  [255, 138, 76],
  [64, 156, 255],
  [52, 199, 150],
  [250, 205, 80],
  [180, 130, 250],
  [240, 95, 130],
  [120, 215, 235],
  [170, 205, 90],
];
export const NOWHERE: Rgb = [8, 8, 12];
export const rgb = (c: Rgb) => `rgb(${c.join(' ')})`;

/** Steps after which half of the light is left. A step factor other than 1 takes that many more steps everywhere. */
export const halfLight = (m: Method, limit: number) => limit / 4.5 + (m.factor === 1 ? 0 : Math.log(NEAR) / Math.log(Math.abs(1 - m.factor)));

/** The colour of the root, darker the more steps it took; black when no root was reached in the end. */
export function basinColour(j: Pick<Journey, 'root' | 'arrived' | 'steps'>, limit: number, half: number): Rgb {
  if (j.root < 0 || (!j.arrived && j.steps >= limit)) return NOWHERE;
  const light = 1 / (1 + (j.steps / half) ** 2);
  return ROOT_COLOURS[j.root]!.map((c, i) => Math.round(NOWHERE[i]! + light * (c - NOWHERE[i]!))) as unknown as Rgb;
}

/** A colour of the OKLCH space, where equal lightness looks equally light for every hue. The hue is in radians. */
export function oklch(lightness: number, chroma: number, hue: number): Rgb {
  const a = chroma * Math.cos(hue);
  const b = chroma * Math.sin(hue);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const channel = (x: number) => {
    const c = Math.min(1, Math.max(0, x));
    return Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055));
  };
  return [channel(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s), channel(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s), channel(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)];
}
/** The hue of an angle in the picture of the function, at medium lightness. */
export const angleColour = (angle: number): Rgb => oklch(0.72, 0.125, angle + 0.5);

/**
 * Domain colouring: the hue is the angle of f(z), and every ring from dark to light doubles its size, so roots are dark
 * and poles are light. `pixel` is the width of a pixel; rings thinner than a few pixels are left out.
 */
export function functionColour(f: Func, z: Complex, pixel: number): Rgb {
  const v = value(f, z);
  const norm = v[0] * v[0] + v[1] * v[1];
  if (norm === 0) return [0, 0, 0];
  if (!Number.isFinite(norm)) return [255, 255, 255];
  const turns = 0.5 * Math.log2(norm);
  const strength = Math.min(1, Math.max(0, 1.5 - (6 * size(sums(f, z).first) * pixel) / Math.LN2));
  return oklch(0.72 + (0.16 * turns) / (6 + Math.abs(turns)) + 0.16 * strength * (turns - Math.floor(turns) - 0.5), 0.125, Math.atan2(v[1], v[0]) + 0.5);
}

// ---- text --------------------------------------------------------------------------------------------------------

const short = (x: number, digits: number) => String(Number(Math.abs(x).toFixed(digits)));

/** "0.30 + 0.40i", with a real minus sign. */
export function complexText(z: Complex, digits = 2): string {
  const part = (x: number) => Math.abs(x).toFixed(digits);
  const zero = Number(part(z[0])) === 0;
  return `${z[0] < 0 && !zero ? '−' : ''}${part(z[0])} ${z[1] < 0 && Number(part(z[1])) !== 0 ? '−' : '+'} ${part(z[1])}i`;
}

/** The function as TeX: written out when its coefficients are short real numbers, else by its roots and poles. */
export function functionTex(f: Func): string {
  const written = (points: readonly Complex[]): string | null => {
    let out = '';
    let terms = 0;
    const p = expand(points);
    for (let k = p.length - 1; k >= 0; k--) {
      const [re, im] = p[k]!;
      if (Math.abs(im) > 1e-9 || Math.abs(re - Number(re.toFixed(2))) > 1e-9) return null;
      const c = short(re, 2);
      if (c === '0') continue;
      if (++terms > 4) return null;
      const power = k === 0 ? '' : k === 1 ? 'z' : `z^${k}`;
      out += `${re < 0 ? (out ? ' - ' : '-') : out ? ' + ' : ''}${c === '1' && k > 0 ? '' : c}${power}`;
    }
    return out;
  };
  const byPoints = (points: readonly Complex[], name: string) =>
    points.length > 3 ? String.raw`\prod_{k=1}^{${points.length}} (z - ${name}_k)` : points.map((_, k) => `(z - ${name}_${k + 1})`).join('');
  const top = written(f.roots) ?? byPoints(f.roots, 'r');
  return f.poles.length ? String.raw`\dfrac{${top}}{${written(f.poles) ?? byPoints(f.poles, 'q')}}` : top;
}

/** Points as text for a link, "1_0_-0.5_0.866", and back; null when the text is something else. */
export const pointsToText = (points: readonly Complex[]) => points.flatMap((p) => p.map((x) => String(Number(x.toFixed(9))))).join('_');
export function pointsFromText(text: string): Complex[] | null {
  const numbers = text.split('_');
  if (numbers.length % 2 || numbers.length > 2 * MOST_POINTS || !numbers.every((x) => /^-?\d{1,3}(\.\d{1,12})?$/.test(x))) return null;
  return Array.from({ length: numbers.length / 2 }, (_, k) => within([Number(numbers[2 * k]), Number(numbers[2 * k + 1])]));
}
