/**
 * The mathematics of Math_Chaos/Chaos-Equations in plain TypeScript (no DOM): quadratic maps of
 * the plane with a time parameter, their six-letter codes, the adaptive time step and one frame of
 * iterates. The names follow the C++ sources (quadratic_map, time_sweep, simulation, palette).
 */

export const MONOMIALS = 9;
export const COEFFICIENTS = 18;
export const CODE_LENGTH = 6;
export const CODE_ALPHABET = '_ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const ITERATIONS = 800;
export const TRANSIENT = 100;
export const SUB_STEPS = 500;
export const SAMPLE_EVERY = 25;
export const ESCAPE = 1e6;
export const T_START = -3;
export const T_END = 3;
export const GOLDEN_CONJUGATE = (Math.sqrt(5) - 1) / 2;

/** x', y' as coefficients of x^2, y^2, t^2, xy, xt, yt, x, y, t: indices 0-8 give x', 9-17 give y'. */
export type Coefficients = Int8Array;

/** Monomial names in coefficient order, as TeX and as plain text. */
export const MONOMIAL_TEX = ['x^2', 'y^2', 't^2', 'xy', 'xt', 'yt', 'x', 'y', 't'] as const;
export const MONOMIAL_TEXT = ['x²', 'y²', 't²', 'xy', 'xt', 'yt', 'x', 'y', 't'] as const;

/** Six-letter code of a map: groups of three coefficients as base-3 digits (c0 most significant). */
export function encode(c: ArrayLike<number>): string {
  let code = '';
  for (let group = 0; group < CODE_LENGTH; group++) {
    let digit = 0;
    for (let k = 0; k < 3; k++) digit = 3 * digit + (c[3 * group + k]! + 1);
    code += CODE_ALPHABET[digit];
  }
  return code;
}

/** The map of a code (case-insensitive, `-` accepted for `_`), or null unless it has exactly six valid characters. */
export function decode(code: string): Coefficients | null {
  if (code.length !== CODE_LENGTH) return null;
  const c = new Int8Array(COEFFICIENTS);
  for (let group = 0; group < CODE_LENGTH; group++) {
    let letter = code[group]!.toUpperCase();
    if (letter === '-') letter = '_';
    const digit = CODE_ALPHABET.indexOf(letter);
    if (digit < 0) return null;
    c[3 * group] = Math.floor(digit / 9) - 1;
    c[3 * group + 1] = (Math.floor(digit / 3) % 3) - 1;
    c[3 * group + 2] = (digit % 3) - 1;
  }
  return c;
}

/** The right-hand side of x' (component 0) or y' (component 1) as TeX, "0" when empty. */
export function componentTex(c: ArrayLike<number>, component: 0 | 1): string {
  let text = '';
  for (let k = 0; k < MONOMIALS; k++) {
    const v = c[component * MONOMIALS + k]!;
    if (v === 0) continue;
    if (text === '') text = v < 0 ? '-' : '';
    else text += v < 0 ? ' - ' : ' + ';
    text += MONOMIAL_TEX[k];
  }
  return text === '' ? '0' : text;
}

export function componentText(c: ArrayLike<number>, component: 0 | 1): string {
  let text = '';
  for (let k = 0; k < MONOMIALS; k++) {
    const v = c[component * MONOMIALS + k]!;
    if (v === 0) continue;
    if (text === '') text = v < 0 ? '-' : '';
    else text += v < 0 ? ' - ' : ' + ';
    text += MONOMIAL_TEXT[k];
  }
  return text === '' ? '0' : text;
}

/** Full evaluation of the map at (x, y, t): the reference the folded form is tested against. */
export function apply(c: ArrayLike<number>, x: number, y: number, t: number): [number, number] {
  const m = [x * x, y * y, t * t, x * y, x * t, y * t, x, y, t];
  let nx = 0;
  let ny = 0;
  for (let k = 0; k < MONOMIALS; k++) {
    nx += c[k]! * m[k]!;
    ny += c[MONOMIALS + k]! * m[k]!;
  }
  return [nx, ny];
}

/** For a fixed t the map is x' = a0 x^2 + a1 y^2 + a2 xy + a3 x + a4 y + a5 (the t terms folded in). */
export function fold(c: ArrayLike<number>, t: number, out = new Float64Array(12)): Float64Array {
  for (let comp = 0; comp < 2; comp++) {
    const o = comp * MONOMIALS;
    const b = comp * 6;
    out[b] = c[o]!;
    out[b + 1] = c[o + 1]!;
    out[b + 2] = c[o + 3]!;
    out[b + 3] = c[o + 4]! * t + c[o + 6]!;
    out[b + 4] = c[o + 5]! * t + c[o + 7]!;
    out[b + 5] = c[o + 2]! * t * t + c[o + 8]! * t;
  }
  return out;
}

/** Every coefficient drawn uniformly from {-1, 0, 1}. */
export function randomMap(rand: () => number): Coefficients {
  const c = new Int8Array(COEFFICIENTS);
  for (let i = 0; i < COEFFICIENTS; i++) c[i] = Math.floor(rand() * 3) - 1;
  return c;
}

// ---- the sweep of t ---------------------------------------------------------------------------

export interface StepRule {
  base: number;
  minimum: number;
  targetPixels: number;
  growth: number;
  skip: number;
}

export const DEFAULT_RULE: StepRule = { base: 1e-5, minimum: 1e-7, targetPixels: 1, growth: 1.05, skip: 1e-2 };

/** The adaptive rule alone: h' = clamp(min(h * target / m, growth * h), low, high); h' = high when m = 0. */
export function nextStep(last: number, pixels: number, low: number, high: number, rule: StepRule = DEFAULT_RULE): number {
  let proposal = pixels > 0 ? (last * rule.targetPixels) / pixels : high;
  proposal = Math.min(proposal, last * rule.growth);
  return Math.min(high, Math.max(low, proposal));
}

export type Observation = { kind: 'nothing' } | { kind: 'unmeasured' } | { kind: 'moved'; pixels: number };

/** The time parameter and its step. Direction only sets the sign, so backwards play retraces forwards play. */
export class TimeSweep {
  t = T_START;
  step: number;
  readonly rule: StepRule;
  constructor(rule: StepRule = DEFAULT_RULE) {
    this.rule = rule;
    this.step = rule.base;
  }

  restart(t = T_START) {
    this.t = Math.min(T_END, Math.max(T_START, t));
    this.step = this.rule.base;
  }

  /** One sub-step; returns true when a forward sweep has passed T_END (t then starts again at T_START). */
  advance(seen: Observation, direction: 1 | -1, speed: number): boolean {
    const low = this.rule.minimum * speed;
    const high = this.rule.base * speed;
    let delta: number;
    if (seen.kind === 'nothing') {
      this.step = Math.min(high, Math.max(low, this.step));
      delta = this.rule.skip * speed;
    } else if (seen.kind === 'unmeasured') {
      this.step = Math.min(high, Math.max(low, this.step));
      delta = this.step;
    } else {
      this.step = nextStep(this.step, seen.pixels, low, high, this.rule);
      delta = this.step;
    }
    this.t += direction < 0 ? -delta : delta;
    if (this.t > T_END) {
      this.t = T_START;
      this.step = high;
      return true;
    }
    if (this.t < T_START) this.t = T_END;
    return false;
  }
}

// ---- screen mapping ---------------------------------------------------------------------------

export interface Screen {
  width: number;
  height: number;
  cx: number;
  cy: number;
  /** Pixels per unit. */
  scale: number;
}

export function initialScreen(width: number, height: number): Screen {
  return { width, height, cx: 0, cy: 0, scale: Math.min(width, height) / 5 };
}

export function toWorld(s: Screen, x: number, y: number): [number, number] {
  return [s.cx + (x - s.width / 2) / s.scale, s.cy - (y - s.height / 2) / s.scale];
}

/** Zoom by `factor` keeping the world point under window position (x, y) where it is. */
export function zoomAt(s: Screen, x: number, y: number, factor: number) {
  const [wx, wy] = toWorld(s, x, y);
  s.scale *= factor;
  s.cx = wx - (x - s.width / 2) / s.scale;
  s.cy = wy + (y - s.height / 2) / s.scale;
}

export function drag(s: Screen, dx: number, dy: number) {
  s.cx -= dx / s.scale;
  s.cy += dy / s.scale;
}

// ---- one frame --------------------------------------------------------------------------------

export interface FrameBuffers {
  /** x, y (window pixels) and iterate number of every visible dot, three floats each. */
  dots: Float32Array;
  count: number;
  /** A sample of the iterates (visible or not), x and y interleaved, for centring. */
  sample: Float64Array;
  sampleCount: number;
}

export function makeBuffers(subSteps = SUB_STEPS): FrameBuffers {
  return {
    dots: new Float32Array(subSteps * ITERATIONS * 3),
    count: 0,
    sample: new Float64Array(2 * ITERATIONS * (Math.ceil(subSteps / SAMPLE_EVERY) + 1)),
    sampleCount: 0,
  };
}

export class Simulation {
  coefficients: Coefficients = new Int8Array(COEFFICIENTS);
  readonly sweep = new TimeSweep();
  private prevX = new Float32Array(ITERATIONS);
  private prevY = new Float32Array(ITERATIONS);
  private prevValid = new Uint8Array(ITERATIONS);
  private fold = new Float64Array(12);

  setMap(c: Coefficients, t = T_START) {
    this.coefficients = c;
    this.sweep.restart(t);
    this.forget();
  }

  forget() {
    this.prevValid.fill(0);
  }

  /**
   * Runs `subSteps` values of t into `out` (cleared first): from (t, t) it iterates the map 800
   * times, keeps the iterates inside the window and lets the sweep choose the next t from how far
   * the fastest visible iterate moved. `onSweepEnd` may return a new map to show.
   */
  step(screen: Screen, opts: { hideTransient: boolean; direction: 1 | -1; speed: number; subSteps: number }, out: FrameBuffers, onSweepEnd?: () => Coefficients | null): number {
    out.count = 0;
    out.sampleCount = 0;
    let sweeps = 0;
    const { width, height, cx, cy, scale } = screen;
    const halfW = width / 2;
    const halfH = height / 2;
    const first = opts.hideTransient ? TRANSIENT : 0;
    const f = this.fold;
    const dots = out.dots;
    let n = 0;
    for (let sub = 0; sub < opts.subSteps; sub++) {
      const t = this.sweep.t;
      fold(this.coefficients, t, f);
      const a0 = f[0]!, a1 = f[1]!, a2 = f[2]!, a3 = f[3]!, a4 = f[4]!, a5 = f[5]!;
      const b0 = f[6]!, b1 = f[7]!, b2 = f[8]!, b3 = f[9]!, b4 = f[10]!, b5 = f[11]!;
      const sampling = sub % SAMPLE_EVERY === 0;
      let x = t;
      let y = t;
      let anyVisible = false;
      let measured = false;
      let fastest = 0;
      for (let i = 0; i < ITERATIONS; i++) {
        const xx = x * x;
        const yy = y * y;
        const xy = x * y;
        const nx = a0 * xx + a1 * yy + a2 * xy + a3 * x + a4 * y + a5;
        const ny = b0 * xx + b1 * yy + b2 * xy + b3 * x + b4 * y + b5;
        x = nx;
        y = ny;
        // Gone (or NaN: both comparisons are false for NaN, so it ends the orbit as well).
        if (!(Math.abs(x) < ESCAPE && Math.abs(y) < ESCAPE)) {
          for (let k = i; k < ITERATIONS; k++) this.prevValid[k] = 0;
          break;
        }
        if (sampling && out.sampleCount < out.sample.length / 2) {
          out.sample[2 * out.sampleCount] = x;
          out.sample[2 * out.sampleCount + 1] = y;
          out.sampleCount++;
        }
        if (i < first) continue;
        const qx = Math.fround(halfW + (x - cx) * scale);
        const qy = Math.fround(halfH - (y - cy) * scale);
        if (qx < 0 || qy < 0 || qx >= width || qy >= height) {
          this.prevValid[i] = 0;
          continue;
        }
        anyVisible = true;
        dots[n++] = qx;
        dots[n++] = qy;
        dots[n++] = i;
        if (this.prevValid[i]) {
          const dx = qx - this.prevX[i]!;
          const dy = qy - this.prevY[i]!;
          const d2 = dx * dx + dy * dy;
          if (d2 > fastest) fastest = d2;
          measured = true;
        }
        this.prevX[i] = qx;
        this.prevY[i] = qy;
        this.prevValid[i] = 1;
      }
      const seen: Observation = !anyVisible ? { kind: 'nothing' } : measured ? { kind: 'moved', pixels: Math.sqrt(fastest) } : { kind: 'unmeasured' };
      const done = this.sweep.advance(seen, opts.direction, opts.speed);
      if (seen.kind === 'nothing') this.forget();
      if (done) {
        sweeps++;
        const next = onSweepEnd?.() ?? null;
        if (next) this.setMap(next);
        else this.forget();
      }
    }
    out.count = n / 3;
    return sweeps;
  }
}

/** The view that shows the middle 96% of a sample of iterates, or null when there are too few. */
export function fitView(sample: Float64Array, count: number, width: number, height: number): { cx: number; cy: number; scale: number } | null {
  if (count < 20) return null;
  const xs = new Float64Array(count);
  const ys = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    xs[i] = sample[2 * i]!;
    ys[i] = sample[2 * i + 1]!;
  }
  xs.sort();
  ys.sort();
  const lo = Math.floor(0.02 * (count - 1));
  const hi = Math.ceil(0.98 * (count - 1));
  const spanX = Math.max(xs[hi]! - xs[lo]!, 1e-9);
  const spanY = Math.max(ys[hi]! - ys[lo]!, 1e-9);
  const scale = Math.min(width / (spanX * 1.15), height / (spanY * 1.15));
  return { cx: (xs[hi]! + xs[lo]!) / 2, cy: (ys[hi]! + ys[lo]!) / 2, scale };
}

/** HSV (turns, 0-1) to RGB (0-1): the same sector formulas as palette.cpp. */
export function hsv(hue: number, saturation: number, value: number): [number, number, number] {
  const turns = hue - Math.floor(hue);
  const h6 = turns * 6;
  const sector = Math.floor(h6);
  const f = h6 - sector;
  const p = value * (1 - saturation);
  const q = value * (1 - saturation * f);
  const r = value * (1 - saturation * (1 - f));
  switch (sector % 6) {
    case 0: return [value, r, p];
    case 1: return [q, value, p];
    case 2: return [p, value, r];
    case 3: return [p, q, value];
    case 4: return [r, p, value];
    default: return [value, p, q];
  }
}

/** Colour of iterate n: hue (offset + n * golden conjugate) mod 1, saturation 0.75, value 1. */
export function iterateColour(n: number, offset: number): [number, number, number] {
  return hsv(offset + GOLDEN_CONJUGATE * n, 0.75, 1);
}
