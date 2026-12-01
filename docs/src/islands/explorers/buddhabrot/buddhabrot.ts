/**
 * The mathematics of Math_Chaos/Buddhabrot_Computation as plain TypeScript (no DOM): the three maps,
 * the escape rule, the pixel mapping of the view, the hint pass, the sampler that picks a hint, adds a
 * random fuzz and records the orbit of an escaping point, and the histogram equalisation weighted by
 * hits. The browser version adds iteration bands per colour channel (the "nebula" rendering) and a
 * uniform sampler for comparison with the hint sampler.
 */

export type Formula = 'chesnut' | 'mandelbrot' | 'rabbit';
export const FORMULAS: readonly Formula[] = ['chesnut', 'mandelbrot', 'rabbit'];

export const FORMULA_TEX: Record<Formula, string> = {
  chesnut: 'z^2 + z + c',
  mandelbrot: 'z^2 + c',
  rabbit: 'z^3 + 2z^2 + c',
};

/** The view and the escape radius of params.h: Re z in [-2.2, 0.3), Im z in [-1.25, 1.25), |z| > 5. */
export const VIEW = { offsetX: 2.2, offsetY: 1.25, xRange: 2.5, yRange: 2.5, threshold: 5 } as const;

/** One step z -> f(z) + c. Returns the new real and imaginary parts through `out`. */
export function recurse(formula: Formula, zr: number, zi: number, cr: number, ci: number, out: { r: number; i: number }): void {
  switch (formula) {
    case 'mandelbrot':
      out.r = zr * zr - zi * zi + cr;
      out.i = 2 * zr * zi + ci;
      break;
    case 'rabbit': {
      // z^3 + 2 z^2 + c
      const sr = zr * zr - zi * zi;
      const si = 2 * zr * zi;
      out.r = sr * zr - si * zi + 2 * sr + cr;
      out.i = sr * zi + si * zr + 2 * si + ci;
      break;
    }
    default:
      // chesnut: z^2 + z + c
      out.r = zr * zr - zi * zi + zr + cr;
      out.i = 2 * zr * zi + zi + ci;
  }
}

export const isEscaped = (zr: number, zi: number, threshold: number = VIEW.threshold) => zr * zr + zi * zi > threshold * threshold;

/** Converts a pixel-space coordinate to an index, rounding towards minus infinity and rejecting out-of-range values. */
export function toPixel(v: number, dim: number): number {
  if (!(v > -1)) return -1;
  if (v >= dim) return dim;
  return Math.floor(v);
}
export const getI = (x: number, dim: number) => toPixel((x + VIEW.offsetX) * (dim / VIEW.xRange), dim);
export const getJ = (y: number, dim: number) => toPixel((y + VIEW.offsetY) * (dim / VIEW.yRange), dim);
export const getX = (i: number, dim: number) => i / (dim / VIEW.xRange) - VIEW.offsetX;
export const getY = (j: number, dim: number) => j / (dim / VIEW.yRange) - VIEW.offsetY;
export const inBounds = (k: number, dim: number) => k >= 0 && k < dim;

/** Iterations until |z| > threshold (the index d of the first escaping step, as in the C++ loop), or -1 when it never escapes within `depth`. */
export function escapeIndex(formula: Formula, cr: number, ci: number, depth: number, threshold: number = VIEW.threshold): number {
  const t2 = threshold * threshold;
  const z = { r: 0, i: 0 };
  let zr = 0;
  let zi = 0;
  for (let d = 0; d < depth; d++) {
    recurse(formula, zr, zi, cr, ci, z);
    zr = z.r;
    zi = z.i;
    if (zr * zr + zi * zi > t2) return d;
  }
  return -1;
}

/** Hint pass over the rows r0 to r1 (exclusive): the starting points (one per pixel corner) that escape between `minDepth` and `depth`. */
export function findHintRows(formula: Formula, dim: number, minDepth: number, depth: number, r0: number, r1: number): Float64Array {
  const found: number[] = [];
  for (let r = r0; r < r1; r++) {
    const y = getY(r, dim);
    for (let c = 0; c < dim; c++) {
      const x = getX(c, dim);
      const d = escapeIndex(formula, x, y, depth);
      // calculate_value() counts iterations: a point that escapes at index d took d + 1 of them.
      if (d >= 0 && minDepth < d + 1 && d + 1 < depth) found.push(x, y);
    }
  }
  return Float64Array.from(found);
}

/** The whole hint pass (rows from the top of the view). */
export const findHints = (formula: Formula, dim: number, minDepth: number, depth: number) => findHintRows(formula, dim, minDepth, depth, 0, dim);

/** A seedable generator (mulberry32), standing in for std::mt19937 seeded with the thread index. */
export function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The main cardioid and the period-2 disc never escape: a free rejection for z^2 + c. */
export const inMainBulbs = (x: number, y: number) => {
  const s = x - 0.25;
  const q = s * s + y * y;
  return q * (q + s) <= 0.25 * y * y || (x + 1) * (x + 1) + y * y <= 0.0625;
};

/** Iteration band of one colour channel: orbits that escape after more than `min` and fewer than `max` iterations. */
export interface Band {
  min: number;
  max: number;
}

/**
 * Records the orbit of c (as the C++ `record`): every point z_1, z_2, ... up to and including the first
 * point outside the escape radius adds one hit to its pixel. The image has the imaginary axis along x and
 * the real axis down the picture, as in the C++ program (pixel x = j, y = i).
 */
export function recordOrbit(formula: Formula, cr: number, ci: number, depth: number, dim: number, counts: Uint32Array): number {
  const z = { r: 0, i: 0 };
  let zr = 0;
  let zi = 0;
  let hits = 0;
  const t2 = VIEW.threshold * VIEW.threshold;
  const sx = dim / VIEW.xRange;
  const sy = dim / VIEW.yRange;
  for (let d = 0; d < depth; d++) {
    recurse(formula, zr, zi, cr, ci, z);
    zr = z.r;
    zi = z.i;
    const i = toPixel((zr + VIEW.offsetX) * sx, dim);
    const j = toPixel((zi + VIEW.offsetY) * sy, dim);
    if (i >= 0 && i < dim && j >= 0 && j < dim) {
      counts[j * dim + i]!++;
      hits++;
    }
    if (zr * zr + zi * zi > t2) break;
  }
  return hits;
}

// ---- Histogram equalisation ----------------------------------------------------------------------

/**
 * Breakpoints of the histogram equalisation weighted by hits: the pixels sorted by hit count are cut
 * into groups that each hold about 1/255 of all hits (`calculate_histogram_interval` is the integer
 * quotient of the total by 255; a cut is made after the pixel whose count pushes the running sum over it).
 */
export function histogramBreakpoints(points: ArrayLike<number>): number[] {
  const sorted = Float64Array.from(points as ArrayLike<number>).sort();
  let total = 0;
  for (let k = 0; k < sorted.length; k++) total += sorted[k]!;
  const interval = Math.floor(total / 255);
  const breakpoints: number[] = [];
  let running = 0;
  for (let k = 0; k < sorted.length; k++) {
    const e = sorted[k]!;
    running += e;
    if (running > interval) {
      breakpoints.push(e);
      running = 0;
    }
  }
  return breakpoints;
}

/** Grey level 0 to 255 of a hit count: the number of breakpoints below it (`std::lower_bound`), at most 255. */
export function histogramLevel(value: number, breakpoints: readonly number[]): number {
  let lo = 0;
  let hi = breakpoints.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (breakpoints[mid]! < value) lo = mid + 1;
    else hi = mid;
  }
  return Math.min(lo, 255);
}

/** Levels 0 to 255 for every pixel of one channel (equalised, or a square-root stretch of the maximum). */
export function channelLevels(counts: Uint32Array, tone: 'equalise' | 'sqrt'): Uint8Array {
  const out = new Uint8Array(counts.length);
  if (tone === 'sqrt') {
    let max = 0;
    for (let k = 0; k < counts.length; k++) if (counts[k]! > max) max = counts[k]!;
    if (max === 0) return out;
    // Clip at the 99.9th percentile-ish: a few pixels hit by thousands of orbits would otherwise flatten the rest.
    const scale = 255 / Math.sqrt(max);
    for (let k = 0; k < counts.length; k++) out[k] = Math.min(255, Math.round(Math.sqrt(counts[k]!) * scale));
    return out;
  }
  const bp = histogramBreakpoints(counts);
  // Equal counts get equal levels: memoise by count.
  const cache = new Map<number, number>();
  for (let k = 0; k < counts.length; k++) {
    const v = counts[k]!;
    let level = cache.get(v);
    if (level === undefined) {
      level = histogramLevel(v, bp);
      cache.set(v, level);
    }
    out[k] = level;
  }
  return out;
}

export interface FrameSettings {
  mode: 'rgb' | 'grey';
  tone: 'equalise' | 'sqrt';
}

/**
 * The picture from the accumulated counts. Greyscale follows the project: level = number of breakpoints
 * below the count, grey = 255 - level, so empty pixels are white. RGB puts the three bands on the three
 * channels over black. Pixel (x, y) of the picture holds the counts of index y * dim + x with x = j and y = i,
 * that is the transpose of the count array's layout.
 */
export function composeFrame(channels: Uint32Array[], dim: number, settings: FrameSettings): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(dim * dim * 4);
  const levels = channels.map((c) => channelLevels(c, settings.tone));
  for (let y = 0; y < dim; y++) {
    for (let x = 0; x < dim; x++) {
      // counts index = j * dim + i with j = image x, i = image y
      const src = x * dim + y;
      const dst = (y * dim + x) * 4;
      if (settings.mode === 'grey') {
        const g = 255 - levels[0]![src]!;
        rgba[dst] = g;
        rgba[dst + 1] = g;
        rgba[dst + 2] = g;
      } else {
        rgba[dst] = levels[0]![src]!;
        rgba[dst + 1] = levels[1]![src]!;
        rgba[dst + 2] = levels[2]![src]!;
      }
      rgba[dst + 3] = 255;
    }
  }
  return rgba;
}

// ---- The sampler ---------------------------------------------------------------------------------------

export interface SamplerConfig {
  formula: Formula;
  dim: number;
  /** One band per channel (a single band in greyscale mode). */
  bands: Band[];
  sampling: 'hints' | 'uniform';
  hints: Float64Array;
  /** Fuzz added to a hint, in view units. */
  fuzz: number;
  seed: number;
}

export interface SamplerStats {
  tried: number;
  accepted: number;
  hits: number;
}

export class Sampler {
  readonly counts: Uint32Array[];
  readonly stats: SamplerStats = { tried: 0, accepted: 0, hits: 0 };
  private rng: () => number;
  private depth: number;
  private minOf: number;

  constructor(readonly config: SamplerConfig) {
    this.counts = config.bands.map(() => new Uint32Array(config.dim * config.dim));
    this.rng = makeRng(config.seed);
    this.depth = Math.max(...config.bands.map((b) => b.max));
    this.minOf = Math.min(...config.bands.map((b) => b.min));
  }

  /** Samples `n` starting points: tests each, records the orbits of those that escape inside a band. */
  run(n: number): void {
    const { formula, dim, bands, sampling, hints, fuzz } = this.config;
    const nHints = hints.length / 2;
    const stats = this.stats;
    for (let s = 0; s < n; s++) {
      let cr: number;
      let ci: number;
      if (sampling === 'hints' && nHints > 0) {
        const h = Math.floor(this.rng() * nHints);
        cr = hints[2 * h]! + (this.rng() * 2 - 1) * fuzz;
        ci = hints[2 * h + 1]! + (this.rng() * 2 - 1) * fuzz;
      } else {
        cr = -VIEW.offsetX + this.rng() * VIEW.xRange;
        ci = -VIEW.offsetY + this.rng() * VIEW.yRange;
        if (formula === 'mandelbrot' && inMainBulbs(cr, ci)) {
          stats.tried++;
          continue;
        }
      }
      stats.tried++;
      const d = escapeIndex(formula, cr, ci, this.depth);
      if (d < 0 || d <= this.minOf) continue;
      let used = false;
      for (let b = 0; b < bands.length; b++) {
        const band = bands[b]!;
        if (d > band.min && d < band.max) {
          stats.hits += recordOrbit(formula, cr, ci, band.max, dim, this.counts[b]!);
          used = true;
        }
      }
      if (used) stats.accepted++;
    }
  }
}
