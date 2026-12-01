/**
 * The mathematics of Math_Chaos/Chaos_Patterns as plain TypeScript (no DOM): the four affine maps of
 * Barnsley's fern with their probabilities, the chaos game for the Sierpinski gasket (and its
 * generalisation to n vertices and any jump ratio), the Burning Ship escape time, and the Tinkerbell map
 * with the view that fits its orbit. The numbers are those of fern.h, sierpinski.h, burning_ship.h and
 * tinkerbell.h.
 */

// ---- Barnsley fern -------------------------------------------------------------------------------

export interface Affine {
  name: string;
  /** (x', y') = (a x + b y + e, c x + d y + f) */
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
  /** Probability in the project's chaos game. */
  p: number;
  role: string;
}

export const FERN_MAPS: readonly Affine[] = [
  { name: 'f₁', a: 0, b: 0, c: 0, d: 0.16, e: 0, f: 0, p: 0.01, role: 'stem' },
  { name: 'f₂', a: 0.85, b: 0.04, c: -0.04, d: 0.85, e: 0, f: 1.6, p: 0.85, role: 'successively smaller leaflets' },
  { name: 'f₃', a: 0.2, b: -0.26, c: 0.23, d: 0.22, e: 0, f: 1.6, p: 0.07, role: 'largest left-hand leaflet' },
  { name: 'f₄', a: -0.15, b: 0.28, c: 0.26, d: 0.24, e: 0, f: 0.44, p: 0.07, role: 'largest right-hand leaflet' },
];

/** The attractor lies in [MIN_X, MAX_X] x [MIN_Y, MAX_Y]. */
export const FERN_BOX = { minX: -2.182, maxX: 2.6558, minY: 0, maxY: 9.9983 } as const;

export function applyAffine(m: Affine, x: number, y: number): [number, number] {
  return [m.a * x + m.b * y + m.e, m.c * x + m.d * y + m.f];
}

/** One step of the chaos game for a uniform integer r in [0, 100): f1 with 1 %, f2 85 %, f3 7 %, f4 7 % (fern.h `step`). */
export function fernStepInt(x: number, y: number, r: number): [number, number, number] {
  const k = r < 1 ? 0 : r < 86 ? 1 : r < 93 ? 2 : 3;
  const [nx, ny] = applyAffine(FERN_MAPS[k]!, x, y);
  return [nx, ny, k];
}

/** Probability sets: the project's, equal, and proportional to the area scaling |det| (with a small share for the stem). */
export type ProbabilityRule = 'project' | 'equal' | 'area';

export function fernProbabilities(rule: ProbabilityRule): number[] {
  if (rule === 'project') return FERN_MAPS.map((m) => m.p);
  if (rule === 'equal') return FERN_MAPS.map(() => 0.25);
  const w = FERN_MAPS.map((m, i) => Math.max(Math.abs(m.a * m.d - m.b * m.c), i === 0 ? 0.01 : 0));
  const total = w.reduce((s, v) => s + v, 0);
  return w.map((v) => v / total);
}

/** Cumulative thresholds of a probability list, for picking a map from a uniform number in [0, 1). */
export function cumulative(p: readonly number[]): number[] {
  let acc = 0;
  return p.map((v) => (acc += v));
}

/** The fixed point of an affine map (x, y) = M (x, y) + t: the tip of the fern for f₂. */
export function fixedPoint(m: Affine): [number, number] {
  // (I - A) z = t
  const ia = 1 - m.a;
  const id = 1 - m.d;
  const det = ia * id - m.b * m.c;
  return [(id * m.e + m.b * m.f) / det, (ia * m.f + m.c * m.e) / det];
}

// ---- Chaos game for polygons (Sierpinski gasket) ------------------------------------------------------

export interface Pt {
  x: number;
  y: number;
}

/**
 * The scaling ratio at which the n copies of a regular n-gon just touch, s = 1 / (2 (1 + sum_{k=1}^{floor(n/4)} cos(2 pi k / n))),
 * and so the jump fraction 1 - s towards a vertex that gives a fractal without gaps or overlaps: 1/2 for n = 3 (the Sierpinski
 * triangle), the golden ratio conjugate 0.618 for the pentagon, 2/3 for the hexagon. For n = 4 the rule gives 1/2, where the
 * copies tile the square completely.
 */
export function touchingRatio(n: number): number {
  let sum = 1;
  for (let k = 1; k <= Math.floor(n / 4); k++) sum += Math.cos((2 * Math.PI * k) / n);
  return 1 - 1 / (2 * sum);
}

/** Corners of the project's nearly equilateral triangle on a side x side canvas (650 and 9310 for side 10000). */
export function projectCorners(side: number): [Pt, Pt, Pt] {
  const base = Math.floor((side * 65) / 1000);
  const apex = Math.floor((side * 931) / 1000);
  return [
    { x: 0, y: base },
    { x: side - 1, y: base },
    { x: Math.floor(side / 2), y: apex },
  ];
}

/** One chaos-game step of sierpinski.h on integer pixels: jump halfway towards a corner (integer division rounds down). */
export function integerStep(p: Pt, corner: Pt): Pt {
  return { x: Math.floor((p.x + corner.x) / 2), y: Math.floor((p.y + corner.y) / 2) };
}

/** sierpinski.h `inside`: p is inside the triangle, or at most `tolerance` pixels outside one of its edges. */
export function insideTriangle(p: Pt, t: readonly Pt[], tolerance = 0): boolean {
  for (let i = 0; i < 3; i++) {
    const a = t[i]!;
    const b = t[(i + 1) % 3]!;
    const c = t[(i + 2) % 3]!;
    const edge = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    const third = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if ((third > 0 ? edge : -edge) < -tolerance * length) return false;
  }
  return true;
}

/** Vertices in the unit square (y up): the project's triangle for n = 3, a regular n-gon with a vertex at the top otherwise. */
export function polygonVertices(n: number): Pt[] {
  if (n === 3) {
    const side = 1000;
    return projectCorners(side).map((p) => ({ x: p.x / (side - 1), y: p.y / side })) as Pt[];
  }
  const out: Pt[] = [];
  for (let k = 0; k < n; k++) {
    const angle = Math.PI / 2 + (2 * Math.PI * k) / n;
    out.push({ x: 0.5 + 0.46 * Math.cos(angle), y: 0.5 + 0.46 * Math.sin(angle) });
  }
  return out;
}

/** Fractal dimension of the limit set with n copies at scale s: log n / log(1/s), when the copies do not overlap. */
export function similarityDimension(n: number, jump: number): number {
  const s = 1 - jump;
  return Math.log(n) / Math.log(1 / s);
}

// ---- Burning Ship ------------------------------------------------------------------------------------------

export interface ShipEscape {
  iterations: number;
  x: number;
  y: number;
}

/** z -> (|Re z| + i|Im z|)^2 + c from z = 0 until |z|^2 > 4 (burning_ship.h `iterate`). */
export function shipIterate(cr: number, ci: number, max: number): ShipEscape {
  let x = 0;
  let y = 0;
  let n = 0;
  while (x * x + y * y <= 4 && n < max) {
    const nx = x * x - y * y + cr;
    y = 2 * Math.abs(x * y) + ci;
    x = nx;
    n++;
  }
  return { iterations: n, x, y };
}

/** Smooth escape time n + 1 - log2(log|z_n|), or `max` for points that did not escape (burning_ship.h). */
export function shipSmooth(cr: number, ci: number, max: number): number {
  const e = shipIterate(cr, ci, max);
  if (e.iterations >= max) return max;
  const logZ = Math.log(e.x * e.x + e.y * e.y) / 2;
  const nu = Math.log(logZ / Math.log(2)) / Math.log(2);
  return e.iterations + 1 - nu;
}

/** The 16-colour palette of main.cpp. */
export const SHIP_PALETTE: readonly [number, number, number][] = [
  [66, 30, 15], [25, 7, 26], [9, 1, 47], [4, 4, 73],
  [0, 7, 100], [12, 44, 138], [24, 82, 177], [57, 125, 209],
  [134, 181, 229], [211, 236, 248], [241, 233, 191], [248, 201, 95],
  [255, 170, 0], [204, 128, 0], [153, 87, 0], [106, 52, 3],
];

/** Colour of a smooth escape time: interpolation between two neighbouring palette entries; null inside. */
export function shipColour(value: number, max: number): [number, number, number] | null {
  if (value >= max) return null;
  const whole = Math.floor(value);
  const t = value - whole;
  const from = SHIP_PALETTE[whole % 16]!;
  const to = SHIP_PALETTE[(whole + 1) % 16]!;
  return [0, 1, 2].map((k) => Math.floor(from[k]! * (1 - t) + to[k]! * t)) as [number, number, number];
}

// ---- Tinkerbell map ----------------------------------------------------------------------------------------

export interface TinkerParams {
  a: number;
  b: number;
  c: number;
  d: number;
}
export const TINKER_DEFAULT: TinkerParams = { a: 0.9, b: -0.6013, c: 2.0, d: 0.5 };
export const TINKER_START: Pt = { x: -0.72, y: -0.64 };

/** x' = x^2 - y^2 + a x + b y,  y' = 2 x y + c x + d y. */
export function tinkerStep(x: number, y: number, k: TinkerParams): [number, number] {
  return [x * x - y * y + k.a * x + k.b * y, 2 * x * y + k.c * x + k.d * y];
}

export interface Box {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface ViewRect {
  left: number;
  right: number;
  bottom: number;
  top: number;
}

/** tinkerbell.h `fit`: the smallest view with the window's aspect ratio containing the box plus a margin, zoomed and shifted. */
export function fitView(box: Box, aspect: number, margin = 0.05, zoom = 1, panX = 0, panY = 0): ViewRect {
  const width = Math.max(1e-9, box.maxX - box.minX) * (1 + 2 * margin);
  const height = Math.max(1e-9, box.maxY - box.minY) * (1 + 2 * margin);
  let halfW = width / 2;
  let halfH = height / 2;
  if (halfW / halfH < aspect) halfW = halfH * aspect;
  else halfH = halfW / aspect;
  halfW /= zoom;
  halfH /= zoom;
  const cx = (box.minX + box.maxX) / 2 + panX;
  const cy = (box.minY + box.maxY) / 2 + panY;
  return { left: cx - halfW, right: cx + halfW, bottom: cy - halfH, top: cy + halfH };
}

// ---- A seedable generator and the raster the points are drawn into ------------------------------------------------

/** mulberry32: small and fast; gives repeatable pictures. */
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

/**
 * Pixel accumulation buffer: a hit count and a tint index (0 to 255) per pixel. `toImage` mixes the
 * background towards the tint colour with opacity 1 - exp(-gain * count), so sparse regions stay faint
 * and dense ones saturate.
 */
export class Raster {
  readonly count: Uint16Array;
  readonly tint: Uint8Array;
  /** Per-pixel colour (r, g, b) for rasters that colour by position instead of by tint index. */
  readonly rgb: Uint8Array | null;
  total = 0;
  constructor(
    readonly w: number,
    readonly h: number,
    direct = false,
  ) {
    this.count = new Uint16Array(w * h);
    this.tint = new Uint8Array(w * h);
    this.rgb = direct ? new Uint8Array(w * h * 3) : null;
  }
  clear() {
    this.count.fill(0);
    this.tint.fill(0);
    this.total = 0;
  }
  /** Adds a hit at pixel (x, y) (origin top left) with a tint. */
  plot(x: number, y: number, tint: number, keepFirst = false) {
    const ix = x | 0;
    const iy = y | 0;
    if (x < 0 || y < 0 || ix >= this.w || iy >= this.h) return;
    const k = iy * this.w + ix;
    if (this.count[k]! === 0 || !keepFirst) this.tint[k] = tint;
    if (this.count[k]! < 65535) this.count[k]!++;
    this.total++;
  }
  /** Adds a hit with a direct colour (rasters made with `direct`). */
  plotRgb(x: number, y: number, r: number, g: number, b: number) {
    const ix = x | 0;
    const iy = y | 0;
    if (x < 0 || y < 0 || ix >= this.w || iy >= this.h || !this.rgb) return;
    const k = iy * this.w + ix;
    if (this.count[k]! < 65535) this.count[k]!++;
    this.rgb[3 * k] = r;
    this.rgb[3 * k + 1] = g;
    this.rgb[3 * k + 2] = b;
    this.total++;
  }
  /** Pixels with at least one hit. */
  covered(): number {
    let n = 0;
    for (let k = 0; k < this.count.length; k++) if (this.count[k]) n++;
    return n;
  }
  toImage(out: Uint8ClampedArray, bg: readonly [number, number, number], palette: readonly [number, number, number][], gain: number, direct: { mul: number; add: number } = { mul: 1, add: 0 }) {
    const lut = new Float32Array(256);
    for (let i = 0; i < 256; i++) lut[i] = 1 - Math.exp(-gain * i);
    for (let k = 0; k < this.count.length; k++) {
      const c = this.count[k]!;
      const o = k * 4;
      if (c === 0) {
        out[o] = bg[0];
        out[o + 1] = bg[1];
        out[o + 2] = bg[2];
      } else {
        const a = c < 256 ? lut[c]! : 1;
        const rgb = this.rgb;
        const col0 = rgb ? direct.add + direct.mul * rgb[3 * k]! : palette[this.tint[k]!]![0];
        const col1 = rgb ? direct.add + direct.mul * rgb[3 * k + 1]! : palette[this.tint[k]!]![1];
        const col2 = rgb ? direct.add + direct.mul * rgb[3 * k + 2]! : palette[this.tint[k]!]![2];
        out[o] = bg[0] + (col0 - bg[0]) * a;
        out[o + 1] = bg[1] + (col1 - bg[1]) * a;
        out[o + 2] = bg[2] + (col2 - bg[2]) * a;
      }
      out[o + 3] = 255;
    }
  }
}
