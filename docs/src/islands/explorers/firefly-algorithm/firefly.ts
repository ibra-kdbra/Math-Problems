/**
 * The Firefly Algorithm of Unique_Algorithms/FireflyAlgorithm/FireflyAlgorithm.py on a 2D landscape.
 * Every firefly moves towards every brighter one (brightness = lower objective, compared with the
 * values from the start of the generation):
 *   x_i <- x_i + beta0 exp(-gamma r^2) (x_j - x_i) + alpha_t (u - 1/2) (ub - lb),   alpha_t = alpha0 theta^t
 * and the brightest firefly only takes the random step, keeping it only if it improves. No DOM access.
 */
import type { Landscape } from '../_algo/landscape';
import { Rng } from '../_algo/rng';
import type { SwarmEngine } from '../_algo/swarm';

export interface FireflyParams {
  alpha0: number;
  beta0: number;
  /** gamma times the squared mean box width: 1 reproduces the project's default gamma = 1 / width^2. */
  gammaScale: number;
  theta: number;
}

export const DEFAULT_PARAMS: FireflyParams = { alpha0: 0.5, beta0: 1, gammaScale: 1, theta: 0.97 };

export class FireflyEngine implements SwarmEngine {
  readonly n: number;
  readonly x: Float64Array;
  readonly prev: Float64Array;
  readonly kind: Uint8Array;
  readonly glow: Float32Array;
  readonly f: Float64Array;
  gen = 0;
  nfev = 0;
  best = { x: 0, y: 0, f: Infinity };
  readonly bestHistory: number[] = [];
  readonly meanHistory: number[] = [];
  params: FireflyParams;
  private readonly rng: Rng;
  private readonly width: [number, number];

  constructor(
    readonly landscape: Landscape,
    n: number,
    seed: number,
    params: FireflyParams = DEFAULT_PARAMS,
  ) {
    this.n = n;
    this.params = { ...params };
    this.rng = new Rng(seed);
    this.x = new Float64Array(2 * n);
    this.prev = new Float64Array(2 * n);
    this.kind = new Uint8Array(n);
    this.glow = new Float32Array(n);
    this.f = new Float64Array(n);
    const [lx, ly] = landscape.lower;
    const [ux, uy] = landscape.upper;
    this.width = [ux - lx, uy - ly];
    for (let i = 0; i < n; i++) {
      this.x[2 * i] = lx + this.rng.next() * this.width[0];
      this.x[2 * i + 1] = ly + this.rng.next() * this.width[1];
    }
    this.evaluate();
    this.prev.set(this.x);
    this.record();
  }

  setParams(p: FireflyParams): void {
    this.params = { ...p };
  }

  /** gamma in the units of the landscape. */
  get gamma(): number {
    const L = (this.width[0] + this.width[1]) / 2;
    return this.params.gammaScale / (L * L);
  }

  /** Randomisation strength after `gen` generations. */
  get alpha(): number {
    return this.params.alpha0 * this.params.theta ** this.gen;
  }

  private evaluate(): void {
    const l = this.landscape;
    for (let i = 0; i < this.n; i++) {
      const v = l.f(this.x[2 * i]!, this.x[2 * i + 1]!);
      this.f[i] = Number.isNaN(v) ? Infinity : v;
    }
    this.nfev += this.n;
  }

  private record(): void {
    let bi = 0;
    let sum = 0;
    let cnt = 0;
    for (let i = 0; i < this.n; i++) {
      if (this.f[i]! < this.f[bi]!) bi = i;
      if (Number.isFinite(this.f[i]!)) {
        sum += this.f[i]!;
        cnt++;
      }
    }
    if (this.f[bi]! < this.best.f) this.best = { x: this.x[2 * bi]!, y: this.x[2 * bi + 1]!, f: this.f[bi]! };
    this.bestHistory.push(this.best.f);
    this.meanHistory.push(cnt ? sum / cnt : Infinity);
    // Brightness: rank by objective value, best = 1.
    const order = Array.from({ length: this.n }, (_, i) => i).sort((a, b) => this.f[a]! - this.f[b]!);
    order.forEach((idx, rank) => (this.glow[idx] = this.n > 1 ? 1 - rank / (this.n - 1) : 1));
  }

  step(): void {
    const { n, rng } = this;
    const [wx, wy] = this.width;
    const alpha = this.alpha;
    const beta0 = this.params.beta0;
    const gamma = this.gamma;
    const fOld = Float64Array.from(this.f);
    const xOld = Float64Array.from(this.x);
    this.prev.set(this.x);

    // Dimmest first (largest objective value first), as in the project.
    const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => fOld[b]! - fOld[a]! || a - b);
    const nDimmer = new Int32Array(n);
    for (let p = 0; p < n; p++) {
      const fp = fOld[order[p]!]!;
      let k = 0;
      while (k < n && fOld[order[k]!]! > fp) k++;
      nDimmer[p] = k;
    }
    const nx = new Float64Array(n);
    const ny = new Float64Array(n);
    for (let q = 0; q < n; q++) {
      nx[q] = xOld[2 * order[q]!]!;
      ny[q] = xOld[2 * order[q]! + 1]!;
    }
    const moved = new Uint8Array(n);
    for (let p = 0; p < n; p++) {
      const k = nDimmer[p]!;
      if (k === 0) continue;
      const ax = xOld[2 * order[p]!]!;
      const ay = xOld[2 * order[p]! + 1]!;
      for (let q = 0; q < k; q++) {
        const dx = ax - nx[q]!;
        const dy = ay - ny[q]!;
        const beta = beta0 * Math.exp(-gamma * (dx * dx + dy * dy));
        nx[q] = nx[q]! + beta * dx + alpha * wx * (rng.next() - 0.5);
        ny[q] = ny[q]! + beta * dy + alpha * wy * (rng.next() - 0.5);
        moved[q] = 1;
      }
    }
    let fmin = Infinity;
    for (let i = 0; i < n; i++) fmin = Math.min(fmin, fOld[i]!);
    const [lx, ly] = this.landscape.lower;
    const [ux, uy] = this.landscape.upper;
    for (let q = 0; q < n; q++) {
      const i = order[q]!;
      let px = nx[q]!;
      let py = ny[q]!;
      const brightest = fOld[i] === fmin;
      if (brightest) {
        px = xOld[2 * i]! + alpha * (rng.next() - 0.5) * wx;
        py = xOld[2 * i + 1]! + alpha * (rng.next() - 0.5) * wy;
      }
      this.x[2 * i] = Math.min(ux, Math.max(lx, px));
      this.x[2 * i + 1] = Math.min(uy, Math.max(ly, py));
      this.kind[i] = brightest ? 2 : moved[q] ? 1 : 0;
    }
    this.evaluate();
    // Elitism for the brightest firefly only: its random step is undone unless it improves.
    for (let i = 0; i < n; i++) {
      if (fOld[i] === fmin && this.f[i]! > fOld[i]!) {
        this.x[2 * i] = xOld[2 * i]!;
        this.x[2 * i + 1] = xOld[2 * i + 1]!;
        this.f[i] = fOld[i]!;
        this.kind[i] = 255;
      }
    }
    this.gen++;
    this.record();
  }
}

/** Runs a firefly swarm for `generations` and returns the engine (for tests). */
export function runFirefly(l: Landscape, n: number, seed: number, generations: number, params: FireflyParams = DEFAULT_PARAMS): FireflyEngine {
  const e = new FireflyEngine(l, n, seed, params);
  for (let g = 0; g < generations; g++) e.step();
  return e;
}
