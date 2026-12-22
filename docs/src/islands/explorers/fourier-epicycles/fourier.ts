/**
 * A closed curve as a sum of rotating circles, as in Signal_Processing/Fourier_Epicycles/src/fourier.hpp:
 * resampling, the fast Fourier transform, the circles by size and the error that is left. No DOM.
 *
 *   z(t) = c_0 + sum over k of c_k e^(2 pi i k t),   0 <= t < 1
 */
export interface Point {
  x: number;
  y: number;
}

/** Every curve is resampled to this many points before the transform. */
export const SAMPLES = 1024;

/** In-place radix-2 transform of (re, im), without scaling; `inverse` flips the sign of the exponent. */
export function fft(re: Float64Array, im: Float64Array, inverse = false): void {
  const n = re.length;
  if (n === 0 || (n & (n - 1)) !== 0 || im.length !== n) throw new RangeError('the length must be a power of two');
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let length = 2; length <= n; length <<= 1) {
    const half = length / 2;
    const angle = ((inverse ? 2 : -2) * Math.PI) / length;
    for (let k = 0; k < half; k++) {
      const wr = Math.cos(angle * k);
      const wi = Math.sin(angle * k);
      for (let a = k; a < n; a += length) {
        const b = a + half;
        const vr = re[b]! * wr - im[b]! * wi;
        const vi = re[b]! * wi + im[b]! * wr;
        re[b] = re[a]! - vr;
        im[b] = im[a]! - vi;
        re[a]! += vr;
        im[a]! += vi;
      }
    }
  }
}

const distance = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.y - q.y);

/** Length of the closed polygon through the points. */
export const perimeter = (points: readonly Point[]): number => points.reduce((sum, p, i) => sum + distance(p, points[(i + 1) % points.length]!), 0);

/** `count` points at equal distances along the closed polygon, so that a pen following them keeps a steady speed; null if there is no curve. */
export function resample(points: readonly Point[], count = SAMPLES): Point[] | null {
  const total = perimeter(points);
  if (points.length < 2 || !(total > 0) || !Number.isFinite(total)) return null;
  const n = points.length;
  const out: Point[] = [];
  let edge = 0;
  let before = 0;
  let length = distance(points[0]!, points[1]!);
  for (let i = 0; i < count; i++) {
    const at = (total * i) / count;
    while (before + length < at && edge + 1 < n) {
      before += length;
      edge++;
      length = distance(points[edge]!, points[(edge + 1) % n]!);
    }
    const part = length > 0 ? Math.min(1, Math.max(0, (at - before) / length)) : 0;
    const p = points[edge]!;
    const q = points[(edge + 1) % n]!;
    out.push({ x: p.x + part * (q.x - p.x), y: p.y + part * (q.y - p.y) });
  }
  return out;
}

/** Centred on 0, with the larger side running from -1 to 1. */
export function normalise(points: readonly Point[]): Point[] {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const y0 = Math.min(...ys);
  const y1 = Math.max(...ys);
  const half = Math.max(x1 - x0, y1 - y0) / 2 || 1;
  return points.map((p) => ({ x: (p.x - (x0 + x1) / 2) / half, y: (p.y - (y0 + y1) / 2) / half }));
}

export interface Term {
  /** k: turns while the curve is drawn once; negative means clockwise. */
  turns: number;
  re: number;
  im: number;
  radius: number;
}

export interface Series {
  centre: Point;
  /** The circles, largest first. */
  terms: Term[];
  /** left[n]: root mean square distance to the curve with the n largest circles (Parseval). */
  left: Float64Array;
}

/** The circles of a curve given at 2^m equal steps of t. */
export function analyse(samples: readonly Point[]): Series {
  const n = samples.length;
  const re = Float64Array.from(samples, (p) => p.x);
  const im = Float64Array.from(samples, (p) => p.y);
  fft(re, im);
  const terms: Term[] = [];
  for (let k = 1; k < n; k++) {
    const a = re[k]! / n;
    const b = im[k]! / n;
    terms.push({ turns: k <= n / 2 ? k : k - n, re: a, im: b, radius: Math.hypot(a, b) });
  }
  // Largest first; equal radii in the order 1, -1, 2, -2, ...
  terms.sort((p, q) => {
    const top = Math.max(p.radius, q.radius);
    if (Math.abs(p.radius - q.radius) > 1e-12 * top && top > 1e-14) return q.radius - p.radius;
    return Math.abs(p.turns) - Math.abs(q.turns) || q.turns - p.turns;
  });
  const left = new Float64Array(n);
  for (let i = n - 2, sum = 0; i >= 0; i--) {
    sum += terms[i]!.radius ** 2;
    left[i] = Math.sqrt(sum);
  }
  return { centre: { x: re[0]! / n, y: im[0]! / n }, terms, left };
}

/** The centres of the `circles` largest circles at time t, one inside the other; the last point is the pen. */
export function arms(s: Series, circles: number, t: number): Point[] {
  const out: Point[] = [s.centre];
  let { x, y } = s.centre;
  for (let i = 0; i < Math.min(circles, s.terms.length); i++) {
    const c = s.terms[i]!;
    const a = 2 * Math.PI * c.turns * t;
    x += c.re * Math.cos(a) - c.im * Math.sin(a);
    y += c.re * Math.sin(a) + c.im * Math.cos(a);
    out.push({ x, y });
  }
  return out;
}

/** The whole curve of the `circles` largest circles at `n` equal steps of t, by the inverse transform. */
export function synthesise(s: Series, circles: number, n = SAMPLES): Point[] {
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  re[0] = s.centre.x;
  im[0] = s.centre.y;
  for (let i = 0; i < Math.min(circles, s.terms.length); i++) {
    const c = s.terms[i]!;
    const k = ((c.turns % n) + n) % n;
    re[k]! += c.re;
    im[k]! += c.im;
  }
  fft(re, im, true);
  return Array.from(re, (x, i) => ({ x, y: im[i]! }));
}

/** The smallest number of circles whose root mean square error is at most `tolerance`. */
export function circlesFor(s: Series, tolerance: number): number {
  let n = s.terms.length;
  while (n > 0 && s.left[n - 1]! <= tolerance) n--;
  return n;
}

// ---- a drawing as text, for share links ------------------------------------------------------------------

const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const LINK_POINTS = 96;

/** 96 points along the curve, four characters each (12 bits for x and for y). */
export function encodeCurve(points: readonly Point[]): string {
  const digit = (v: number) => {
    const q = Math.min(4095, Math.max(0, Math.round(((v + 1) / 2) * 4095)));
    return DIGITS[q >> 6]! + DIGITS[q & 63]!;
  };
  return (resample(points, LINK_POINTS) ?? []).map((p) => digit(p.x) + digit(p.y)).join('');
}

/** Reads what encodeCurve wrote; null for anything else. */
export function decodeCurve(text: string): Point[] | null {
  if (text.length !== 4 * LINK_POINTS || !/^[\w-]+$/.test(text)) return null;
  const at = (i: number) => ((DIGITS.indexOf(text[i]!) * 64 + DIGITS.indexOf(text[i + 1]!)) / 4095) * 2 - 1;
  const points = Array.from({ length: LINK_POINTS }, (_, i) => ({ x: at(4 * i), y: at(4 * i + 2) }));
  return perimeter(points) > 0.2 ? points : null;
}
