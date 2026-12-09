/**
 * The mathematics of the Mandelbrot explorers (Mandelbrot/Mandelbrot-set-explorer and
 * Mandelbrot/Mandelbrot-Coloring) as plain TypeScript with no DOM access: escape counts and smooth
 * counts, the inside shortcuts, the orbit of a point, the Julia set, the reference orbit for
 * perturbation rendering, the palettes of the Python explorer, the colour schemes of the C++
 * viewer and the view arithmetic. The GLSL in glsl.ts repeats the same formulas on the GPU.
 */

/** Escape radius squared: |z| > 2 certainly diverges. */
export const BAILOUT2 = 4;
/** The smooth count keeps iterating to |z| > 256 (squared: 65536). */
export const SMOOTH_BAILOUT2 = 65536;
/** Palette rows in one cycle (both projects use a cycle of 256 for palettes). */
export const CYCLE = 256;

export interface Sample {
  /** First n with |z_n| > 2, or `limit` for a point taken to be in the set. */
  count: number;
  /** Continuous count n - log2 ln|z_n| (equal to `limit` inside). */
  nu: number;
  inside: boolean;
}

/** Points of the main cardioid and of the period-2 disc |c + 1| <= 1/4 never escape. */
export function inMainBulbs(x: number, y: number): boolean {
  const s = x - 0.25;
  const q = s * s + y * y;
  if (q * (q + s) <= 0.25 * y * y) return true;
  return (x + 1) * (x + 1) + y * y <= 0.0625;
}

const CYCLE_EPSILON = 1e-14;

/**
 * Iterates z -> z^2 + c from z = 0 for at most `limit` steps, as the projects do: the main bulbs
 * are recognised without iterating, other interior points by Brent's cycle test (the orbit is
 * compared every 8th step with its position at the last power-of-two step), and an escaping
 * point is followed to |z| > 256 for the continuous count nu = n - log2(ln|z_n|).
 */
export function escapeSample(cr: number, ci: number, limit: number): Sample {
  if (inMainBulbs(cr, ci)) return { count: limit, nu: limit, inside: true };
  let x = 0;
  let y = 0;
  let savedX = 0;
  let savedY = 0;
  let nextSave = 4;
  let count = 0;
  let escaped = false;
  let r2 = 0;
  for (let steps = 1; steps <= limit; steps++) {
    const nx = x * x - y * y + cr;
    y = 2 * x * y + ci;
    x = nx;
    r2 = x * x + y * y;
    if (!escaped && r2 > BAILOUT2) {
      escaped = true;
      count = steps;
    }
    if (escaped && r2 > SMOOTH_BAILOUT2) {
      const nu = steps - Math.log2(0.5 * Math.log(r2));
      return { count, nu: Math.min(Math.max(nu, 0), limit - 1), inside: false };
    }
    if ((steps & 7) === 0 && Math.abs(x - savedX) < CYCLE_EPSILON && Math.abs(y - savedY) < CYCLE_EPSILON) {
      return { count: limit, nu: limit, inside: true };
    }
    if (steps === nextSave) {
      savedX = x;
      savedY = y;
      nextSave *= 2;
    }
  }
  if (escaped && count < limit) {
    const nu = limit - Math.log2(0.5 * Math.log(r2));
    return { count, nu: Math.min(Math.max(nu, 0), limit - 1), inside: false };
  }
  return { count: limit, nu: limit, inside: true };
}

/** The plain escape count (no shortcuts), the reference the shortcuts must agree with. */
export function escapeCountPlain(cr: number, ci: number, limit: number): number {
  let x = 0;
  let y = 0;
  for (let n = 1; n <= limit; n++) {
    const nx = x * x - y * y + cr;
    y = 2 * x * y + ci;
    x = nx;
    if (x * x + y * y > BAILOUT2) return n;
  }
  return limit;
}

/** The Julia set escape sample: z_0 = (zx, zy), z -> z^2 + c with fixed c. */
export function juliaSample(zx: number, zy: number, cr: number, ci: number, limit: number): Sample {
  let x = zx;
  let y = zy;
  let count = 0;
  let escaped = false;
  let r2 = 0;
  for (let steps = 1; steps <= limit; steps++) {
    const nx = x * x - y * y + cr;
    y = 2 * x * y + ci;
    x = nx;
    r2 = x * x + y * y;
    if (!escaped && r2 > BAILOUT2) {
      escaped = true;
      count = steps;
    }
    if (escaped && r2 > SMOOTH_BAILOUT2) {
      return { count, nu: Math.min(Math.max(steps - Math.log2(0.5 * Math.log(r2)), 0), limit - 1), inside: false };
    }
  }
  if (escaped && count < limit) return { count, nu: Math.min(Math.max(limit - Math.log2(0.5 * Math.log(r2)), 0), limit - 1), inside: false };
  return { count: limit, nu: limit, inside: true };
}

/** The first `max` points z_1, z_2, ... of the orbit of 0 under z -> z^2 + c, stopping once |z| > 1e3. */
export function orbit(cr: number, ci: number, max: number): [number, number][] {
  const points: [number, number][] = [];
  let x = 0;
  let y = 0;
  for (let i = 0; i < max; i++) {
    const nx = x * x - y * y + cr;
    y = 2 * x * y + ci;
    x = nx;
    points.push([x, y]);
    if (x * x + y * y > 1e6) break;
  }
  return points;
}

/**
 * The orbit of the view's centre c_0 as float32 pairs Z_0 = 0, Z_1, ... (interleaved re, im), used by
 * the perturbation renderer: a pixel c = c_0 + dc is iterated as d_{n+1} = 2 Z_n d_n + d_n^2 + dc,
 * z_n = Z_n + d_n. The orbit stops after the first point with |Z| > 2 (later points are never needed:
 * the shader restarts from z when the reference runs out) or after `max` points.
 */
export function referenceOrbit(cr: number, ci: number, max: number): Float32Array {
  const out = new Float32Array(2 * (max + 1));
  let x = 0;
  let y = 0;
  let n = 1; // Z_0 = 0 is already stored
  while (n <= max) {
    const nx = x * x - y * y + cr;
    y = 2 * x * y + ci;
    x = nx;
    out[2 * n] = x;
    out[2 * n + 1] = y;
    n++;
    if (x * x + y * y > BAILOUT2) break;
  }
  return out.subarray(0, 2 * n);
}

/**
 * Perturbation iteration of one pixel in double precision with the same rebasing rule as the shader,
 * used by the tests to check the method against the direct iteration. Returns the first n with |z_n| > 2.
 */
export function perturbedCount(refc: [number, number], dc: [number, number], limit: number): number {
  const ref = referenceOrbit(refc[0], refc[1], limit);
  const len = ref.length / 2;
  let dx = 0;
  let dy = 0;
  let n = 0;
  for (let k = 0; k < limit; k++) {
    let zr = ref[2 * n]!;
    let zi = ref[2 * n + 1]!;
    const fx = zr + dx;
    const fy = zi + dy;
    const r2 = fx * fx + fy * fy;
    if (r2 > BAILOUT2) return k;
    if (r2 < dx * dx + dy * dy || n >= len - 1) {
      dx = fx;
      dy = fy;
      n = 0;
      zr = 0;
      zi = 0;
    }
    const nx = 2 * (zr * dx - zi * dy) + dx * dx - dy * dy + dc[0];
    dy = 2 * (zr * dy + zi * dx) + 2 * dx * dy + dc[1];
    dx = nx;
    n++;
  }
  return limit;
}

// ---- Views --------------------------------------------------------------------------------------

/** A window on the plane: centre and radius (half the shorter side), as in the Python explorer. */
export interface View {
  cx: number;
  cy: number;
  r: number;
}

/** A view as text for a shared link, `cx_cy_r`: the centre to the precision its radius needs, then the radius. */
export function viewToText(v: View): string {
  const digits = Math.min(17, Math.max(6, Math.ceil(-Math.log10(v.r)) + 6));
  return [v.cx.toPrecision(digits), v.cy.toPrecision(digits), v.r.toPrecision(6)].map((x) => String(Number(x))).join('_');
}

/** The view a shared link holds, or null when the text is not a view of the set's neighbourhood. */
export function viewFromText(text: string): View | null {
  const parts = text.split(/[_,]/);
  if (parts.length !== 3 || parts.some((p) => !/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(p))) return null;
  const [cx, cy, r] = parts.map(Number) as [number, number, number];
  if (Math.abs(cx) > 4 || Math.abs(cy) > 4 || !(r > 0) || r > 4) return null;
  return { cx, cy, r };
}

/** Zoom limits of the Python explorer: radius from 1e-13 (double precision) to 4. */
export const RADIUS_MIN = 1e-13;
export const RADIUS_MAX = 4;
export const HOME: View = { cx: -0.75, cy: 0, r: 1.5 };
export const HOME_COLOURING: View = { cx: -0.5, cy: 0, r: 1.25 };

export const clampRadius = (r: number) => Math.min(RADIUS_MAX, Math.max(RADIUS_MIN, r));

/** Complex units per CSS pixel of a w x h window. */
export const unitsPerPixel = (view: View, w: number, h: number) => view.r / (Math.min(w, h) / 2);

/** The point c under the window position (px, py) (origin top left, y down). */
export function screenToComplex(view: View, w: number, h: number, px: number, py: number): [number, number] {
  const k = unitsPerPixel(view, w, h);
  return [view.cx + (px - w / 2) * k, view.cy + (h / 2 - py) * k];
}

/** The window position of the point c: the inverse of screenToComplex. */
export function complexToScreen(view: View, w: number, h: number, re: number, im: number): [number, number] {
  const k = unitsPerPixel(view, w, h);
  return [(re - view.cx) / k + w / 2, h / 2 - (im - view.cy) / k];
}

/** Zoom by `factor` (> 1 shows less) so that the point under (px, py) stays under it. */
export function zoomAbout(view: View, w: number, h: number, px: number, py: number, factor: number): View {
  const r = clampRadius(view.r / factor);
  const [re, im] = screenToComplex(view, w, h, px, py);
  const k = r / (Math.min(w, h) / 2);
  return { cx: re - (px - w / 2) * k, cy: im + (py - h / 2) * k, r };
}

/** The view that shows the box between two window positions (rubber-band zoom). */
export function boxView(view: View, w: number, h: number, x0: number, y0: number, x1: number, y1: number): View {
  const [ax, ay] = screenToComplex(view, w, h, Math.min(x0, x1), Math.max(y0, y1));
  const [bx, by] = screenToComplex(view, w, h, Math.max(x0, x1), Math.min(y0, y1));
  const sideX = (bx - ax) / (w / Math.min(w, h));
  const sideY = (by - ay) / (h / Math.min(w, h));
  return { cx: (ax + bx) / 2, cy: (ay + by) / 2, r: clampRadius(Math.max(sideX, sideY) / 2) };
}

/** How the picture is computed at this radius: plain float32 would suffice, or the perturbation path is needed. */
export function precisionLevel(radius: number): 'direct' | 'perturbation' | 'limit' {
  if (radius <= RADIUS_MIN * 1.0001) return 'limit';
  return radius > 2e-4 ? 'direct' : 'perturbation';
}

/** Depth of the view as a fraction of the way from the whole set (radius 4) to the limit 1e-13. */
export function depthFraction(radius: number): number {
  return Math.min(1, Math.max(0, Math.log(RADIUS_MAX / radius) / Math.log(RADIUS_MAX / RADIUS_MIN)));
}

/** A number with enough digits to tell neighbouring pixels apart at this radius. */
export function formatCoordinate(value: number, radius: number): string {
  const digits = Math.min(17, Math.max(4, Math.ceil(-Math.log10(radius)) + 4));
  return value.toFixed(digits).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '.0');
}

export function formatMagnification(radius: number, home = HOME.r): string {
  const m = home / radius;
  if (m < 1000) return `${m.toFixed(m < 10 ? 2 : 1)}×`;
  const exp = Math.floor(Math.log10(m));
  return `${(m / 10 ** exp).toFixed(2)}×10^${exp}`;
}

// ---- Palettes of the Python explorer ---------------------------------------------------------

export type RGB = [number, number, number];

/** A seedable generator (mulberry32) so that "random" palettes can be repeated. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Round half to even, like numpy's rint. */
const rint = (v: number) => {
  const f = Math.floor(v);
  const d = v - f;
  if (d < 0.5) return f;
  if (d > 0.5) return f + 1;
  return f % 2 === 0 ? f : f + 1;
};

/** Three cosines with 1 to 3 periods per cycle and random phases; channel values 1..255 (no black). */
export function randomPalette(seed: number): Uint8Array {
  const next = rng(seed);
  const out = new Uint8Array(CYCLE * 4);
  for (let channel = 0; channel < 3; channel++) {
    const periods = 1 + Math.floor(next() * 3);
    const phase = next() * 2 * Math.PI;
    for (let i = 0; i < CYCLE; i++) {
      const wave = Math.cos(2 * Math.PI * periods * (i / CYCLE) + phase);
      out[i * 4 + channel] = 1 + rint(127 * (1 + wave));
    }
  }
  for (let i = 0; i < CYCLE; i++) out[i * 4 + 3] = 255;
  return out;
}

const PRESETS: Record<string, RGB[]> = {
  fire: [[1, 1, 1], [128, 1, 1], [255, 80, 1], [255, 220, 40], [255, 255, 255], [255, 160, 40], [150, 20, 1], [1, 1, 1]],
  ice: [[2, 6, 40], [10, 60, 160], [60, 170, 230], [230, 250, 255], [60, 170, 230], [10, 60, 160], [2, 6, 40]],
  rainbow: [[230, 40, 40], [240, 200, 40], [60, 210, 80], [40, 200, 230], [80, 80, 240], [210, 60, 220], [230, 40, 40]],
  grey: [[1, 1, 1], [255, 255, 255], [1, 1, 1]],
  sunset: [[40, 10, 80], [200, 40, 90], [255, 150, 40], [255, 235, 150], [120, 60, 140], [40, 10, 80]],
};
export const PRESET_NAMES = ['fire', 'ice', 'rainbow', 'grey', 'sunset'] as const;
export type PresetName = (typeof PRESET_NAMES)[number];

/** Piecewise-linear gradient through evenly spaced stops over one cycle (numpy.interp), values clipped to 1..255. */
export function presetPalette(name: PresetName): Uint8Array {
  const stops = PRESETS[name]!;
  const out = new Uint8Array(CYCLE * 4);
  const last = stops.length - 1;
  for (let i = 0; i < CYCLE; i++) {
    const t = (i / CYCLE) * last;
    const k = Math.min(last - 1, Math.floor(t));
    const f = t - k;
    for (let c = 0; c < 3; c++) {
      const v = stops[k]![c]! + (stops[k + 1]![c]! - stops[k]![c]!) * f;
      out[i * 4 + c] = Math.min(255, Math.max(1, rint(v)));
    }
    out[i * 4 + 3] = 255;
  }
  return out;
}

/** Colour of a count under a palette: the integer row, or the two neighbouring rows mixed by the fraction. */
export function paletteColour(palette: Uint8Array, value: number, smooth: boolean): RGB {
  if (!smooth) {
    const row = (((Math.floor(value) - 1) % CYCLE) + CYCLE) % CYCLE;
    return [palette[row * 4]!, palette[row * 4 + 1]!, palette[row * 4 + 2]!];
  }
  const position = (((value - 1) % CYCLE) + CYCLE) % CYCLE;
  const low = Math.floor(position);
  const f = position - low;
  const a = low * 4;
  const b = ((low + 1) % CYCLE) * 4;
  return [0, 1, 2].map((c) => Math.round(palette[a + c]! + (palette[b + c]! - palette[a + c]!) * f)) as RGB;
}

// ---- Colour schemes of the C++ viewer --------------------------------------------------------

/** HSV to RGB with the closed form f(n) = V - V S max(0, min(k, 4 - k, 1)), k = (n + H/60) mod 6. */
export function hsvToRgb(hue: number, saturation: number, value: number): RGB {
  let h = hue % 360;
  if (h < 0) h += 360;
  const channel = (n: number) => {
    const k = (n + h / 60) % 6;
    return value - value * saturation * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return [channel(5), channel(3), channel(1)].map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255)) as RGB;
}

export const SCHEMES = ['bands', 'smooth', 'rainbow', 'fire', 'ice', 'grey'] as const;
export type Scheme = (typeof SCHEMES)[number];

const FIRE: RGB[] = [[0, 0, 0], [128, 0, 0], [255, 80, 0], [255, 220, 40], [255, 255, 255], [255, 160, 40], [150, 20, 0], [0, 0, 0]];
const ICE: RGB[] = [[2, 6, 40], [10, 60, 160], [60, 170, 230], [230, 250, 255], [60, 170, 230], [10, 60, 160], [2, 6, 40]];
const GREY: RGB[] = [[0, 0, 0], [255, 255, 255], [0, 0, 0]];

function gradient(stops: RGB[], t: number): RGB {
  const last = stops.length - 1;
  const scaled = Math.min(1, Math.max(0, t)) * last;
  const i = Math.min(last - 1, Math.floor(scaled));
  const f = scaled - i;
  return [0, 1, 2].map((c) => Math.round(stops[i]![c]! + (stops[i + 1]![c]! - stops[i]![c]!) * f)) as RGB;
}

const turn = (value: number, period: number) => {
  const t = (value / period) % 1;
  return t < 0 ? t + 1 : t;
};

/** The colour of a sample in a scheme of Mandelbrot-Coloring; members of the set are black. */
export function shade(scheme: Scheme, count: number, nu: number, limit: number): RGB {
  if (count >= limit) return [0, 0, 0];
  const v = Math.max(0, nu);
  switch (scheme) {
    case 'bands':
      return hsvToRgb(count % 360, 0.8, 1);
    case 'smooth':
      return hsvToRgb(v % 360, 0.8, 1);
    case 'rainbow':
      return hsvToRgb(v * 8, 0.85, 1);
    case 'fire':
      return gradient(FIRE, turn(v, 64));
    case 'ice':
      return gradient(ICE, turn(v, 64));
    case 'grey':
      return gradient(GREY, turn(v, 32));
  }
}

// ---- Colour modes -----------------------------------------------------------------------------

/** Colour modes, matching the `uScheme` switch in the shader. */
export const MODE = {
  paletteSmooth: 0,
  paletteBands: 1,
  bands: 2,
  smooth: 3,
  rainbow: 4,
  fire: 5,
  ice: 6,
  grey: 7,
} as const;

const MODE_SCHEME: Record<number, Scheme> = { 2: 'bands', 3: 'smooth', 4: 'rainbow', 5: 'fire', 6: 'ice', 7: 'grey' };

/** The colour of a sample in a colour mode (the CPU twin of the shader's colourOf). */
export function colourOf(mode: number, palette: Uint8Array, s: Sample, limit: number): RGB {
  if (s.inside) return [0, 0, 0];
  if (mode === MODE.paletteSmooth) return paletteColour(palette, Math.max(0, s.nu), true);
  if (mode === MODE.paletteBands) return paletteColour(palette, s.count, false);
  return shade(MODE_SCHEME[mode] ?? 'smooth', s.count, s.nu, limit);
}

/** Renders the Julia set of c into an RGBA buffer of size x size pixels covering [-2, 2]^2 (y up). */
export function renderJulia(out: Uint8ClampedArray, size: number, c: [number, number], limit: number, mode: number, palette: Uint8Array): void {
  const step = 4 / size;
  for (let j = 0; j < size; j++) {
    const y = 2 - (j + 0.5) * step;
    for (let i = 0; i < size; i++) {
      const x = -2 + (i + 0.5) * step;
      const rgb = colourOf(mode, palette, juliaSample(x, y, c[0], c[1], limit), limit);
      const o = (j * size + i) * 4;
      out[o] = rgb[0];
      out[o + 1] = rgb[1];
      out[o + 2] = rgb[2];
      out[o + 3] = 255;
    }
  }
}

/** Iteration, in the Python explorer's terms, of the cardioid boundary: c(t) = e^{it}/2 - e^{2it}/4. */
export function cardioidPoint(t: number): [number, number] {
  return [0.5 * Math.cos(t) - 0.25 * Math.cos(2 * t), 0.5 * Math.sin(t) - 0.25 * Math.sin(2 * t)];
}
