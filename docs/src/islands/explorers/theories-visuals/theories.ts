/**
 * The mathematics of Math_Chaos/Theories_Visuals in plain TypeScript (no DOM): the logistic map and
 * its bifurcation diagram (chaos.bifurcation), fixed points and the 2-cycle, Feigenbaum's period
 * doubling, the Lyapunov exponent, cobwebs, and the Lorenz system integrated by forward Euler (as in
 * the project's scripts) and by classical Runge-Kutta.
 */

// ---- logistic map -----------------------------------------------------------------------------

/** One step of x -> r x (1 - x). */
export const logistic = (r: number, x: number): number => r * x * (1 - x);

/** The non-zero fixed point 1 - 1/r (attracting for 1 < r < 3). */
export const fixedPoint = (r: number): number => 1 - 1 / r;

/** The 2-cycle (r + 1 -/+ sqrt((r + 1)(r - 3))) / (2r), which exists for r > 3. */
export function period2(r: number): [number, number] {
  const root = Math.sqrt((r + 1) * (r - 3));
  return [(r + 1 - root) / (2 * r), (r + 1 + root) / (2 * r)];
}

/** Derivative of the map, r (1 - 2x). */
export const slope = (r: number, x: number): number => r * (1 - 2 * x);

/**
 * Parameters r_k at which the attractor changes from period 2^(k-1) to period 2^k (r_1 = 3 is the
 * birth of the 2-cycle; r_2 = 1 + sqrt 6 is exact), and their limit, where the chaos begins.
 */
export const PERIOD_DOUBLING: readonly number[] = [3, 1 + Math.sqrt(6), 3.5440903596, 3.5644072661, 3.5687594195, 3.5696916098, 3.5698913224];
export const ACCUMULATION_POINT = 3.5699456718709;
/** Feigenbaum's constant: the limit of (r_k - r_{k-1}) / (r_{k+1} - r_k). */
export const FEIGENBAUM_DELTA = 4.669201609102990;

/** The last `keep` of `iterations` iterates of the map for one r, starting from x0. */
export function orbitTail(r: number, x0: number, iterations: number, keep: number): Float64Array {
  const out = new Float64Array(keep);
  let x = x0;
  for (let k = 0; k < iterations; k++) {
    x = r * x * (1 - x);
    if (k >= iterations - keep) out[k - (iterations - keep)] = x;
  }
  return out;
}

export interface DiagramWindow {
  r0: number;
  r1: number;
  x0: number;
  x1: number;
}

/**
 * Bifurcation diagram as a hit count per pixel: for each of `cols` values of r across [r0, r1], the
 * map is iterated `iterations` times from `start` and the last `keep` iterates are counted into
 * `rows` bins of [x0, x1]. Same procedure as logisticmap.py (599 iterations, the last 200 plotted).
 */
export function bifurcationDensity(w: DiagramWindow, cols: number, rows: number, start: number, iterations = 599, keep = 200): Uint16Array {
  const density = new Uint16Array(cols * rows);
  const dr = (w.r1 - w.r0) / cols;
  const scale = rows / (w.x1 - w.x0);
  for (let c = 0; c < cols; c++) {
    const r = w.r0 + (c + 0.5) * dr;
    let x = start;
    for (let k = 0; k < iterations - keep; k++) x = r * x * (1 - x);
    for (let k = 0; k < keep; k++) {
      x = r * x * (1 - x);
      const row = Math.floor((w.x1 - x) * scale);
      if (row >= 0 && row < rows) {
        const i = row * cols + c;
        if (density[i]! < 65535) density[i]!++;
      }
    }
  }
  return density;
}

/** Lyapunov exponent of the map at r: the mean of ln |r (1 - 2 x_n)| along an orbit (burn-in discarded). */
export function lyapunov(r: number, x0 = 0.4, burn = 300, n = 1000): number {
  let x = x0;
  for (let k = 0; k < burn; k++) x = r * x * (1 - x);
  let sum = 0;
  for (let k = 0; k < n; k++) {
    sum += Math.log(Math.abs(r * (1 - 2 * x)) + 1e-300);
    x = r * x * (1 - x);
  }
  return sum / n;
}

/** Lyapunov exponent at `cols` values of r across [r0, r1]. */
export function lyapunovCurve(r0: number, r1: number, cols: number, x0 = 0.4, burn = 200, n = 600): Float64Array {
  const out = new Float64Array(cols);
  for (let c = 0; c < cols; c++) out[c] = lyapunov(r0 + ((c + 0.5) * (r1 - r0)) / cols, x0, burn, n);
  return out;
}

/**
 * Period of the attractor at r: the smallest p <= maxPeriod with |f^p(x) - x| < tol after a long
 * burn-in, or 0 when there is none (chaotic or too long to tell).
 */
export function attractorPeriod(r: number, x0 = 0.4, burn = 20000, maxPeriod = 64, tol = 1e-7): number {
  let x = x0;
  for (let k = 0; k < burn; k++) x = r * x * (1 - x);
  const start = x;
  for (let p = 1; p <= maxPeriod; p++) {
    x = r * x * (1 - x);
    if (Math.abs(x - start) < tol) return p;
  }
  return 0;
}

/** Cobweb path: (x0, 0), then for each step (x, f(x)) and (f(x), f(x)). Returns x, y interleaved. */
export function cobweb(r: number, x0: number, steps: number): Float64Array {
  const pts = new Float64Array(2 * (1 + 2 * steps));
  let x = x0;
  pts[0] = x;
  pts[1] = 0;
  for (let k = 0; k < steps; k++) {
    const y = r * x * (1 - x);
    pts[2 + 4 * k] = x;
    pts[3 + 4 * k] = y;
    pts[4 + 4 * k] = y;
    pts[5 + 4 * k] = y;
    x = y;
  }
  return pts;
}

// ---- Lorenz: Euler against Runge-Kutta ---------------------------------------------------------

export interface LorenzParams {
  sigma: number;
  rho: number;
  beta: number;
}

export const CLASSIC: LorenzParams = { sigma: 10, rho: 28, beta: 8 / 3 };
/** The start of 2D_Lorenz_Attractor.py. */
export const PROJECT_START: readonly [number, number, number] = [0, 1, 1.05];

export function lorenzRhs(x: number, y: number, z: number, p: LorenzParams, out: Float64Array) {
  out[0] = p.sigma * (y - x);
  out[1] = x * (p.rho - z) - y;
  out[2] = x * y - p.beta * z;
}

export type Method = 'euler' | 'rk4';

/**
 * Integrates `steps` steps of size dt from `start`; returns (steps + 1) points as x, y, z triples.
 * Euler: y_{k+1} = y_k + dt f(y_k) (as chaos.euler); rk4: the classical fourth-order method.
 */
export function integrate(method: Method, start: readonly [number, number, number], dt: number, steps: number, p: LorenzParams): Float64Array {
  const out = new Float64Array(3 * (steps + 1));
  let x = start[0];
  let y = start[1];
  let z = start[2];
  out[0] = x;
  out[1] = y;
  out[2] = z;
  const k1 = new Float64Array(3);
  const k2 = new Float64Array(3);
  const k3 = new Float64Array(3);
  const k4 = new Float64Array(3);
  for (let i = 0; i < steps; i++) {
    if (method === 'euler') {
      lorenzRhs(x, y, z, p, k1);
      x += dt * k1[0]!;
      y += dt * k1[1]!;
      z += dt * k1[2]!;
    } else {
      const h = dt / 2;
      lorenzRhs(x, y, z, p, k1);
      lorenzRhs(x + h * k1[0]!, y + h * k1[1]!, z + h * k1[2]!, p, k2);
      lorenzRhs(x + h * k2[0]!, y + h * k2[1]!, z + h * k2[2]!, p, k3);
      lorenzRhs(x + dt * k3[0]!, y + dt * k3[1]!, z + dt * k3[2]!, p, k4);
      x += (dt / 6) * (k1[0]! + 2 * k2[0]! + 2 * k3[0]! + k4[0]!);
      y += (dt / 6) * (k1[1]! + 2 * k2[1]! + 2 * k3[1]! + k4[1]!);
      z += (dt / 6) * (k1[2]! + 2 * k2[2]! + 2 * k3[2]! + k4[2]!);
    }
    out[3 * (i + 1)] = x;
    out[3 * (i + 1) + 1] = y;
    out[3 * (i + 1) + 2] = z;
  }
  return out;
}

/** Distance between two trajectories of the same length at every step (`stride` takes every n-th point of `b`). */
export function separation(a: Float64Array, b: Float64Array, stride = 1): Float64Array {
  const n = a.length / 3;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const j = i * stride;
    out[i] = Math.hypot(a[3 * i]! - b[3 * j]!, a[3 * i + 1]! - b[3 * j + 1]!, a[3 * i + 2]! - b[3 * j + 2]!);
  }
  return out;
}

/** Index of the first step at which `d` exceeds `limit`, or -1. */
export function firstExceeding(d: Float64Array, limit: number): number {
  for (let i = 0; i < d.length; i++) if (d[i]! > limit) return i;
  return -1;
}
