/**
 * The Flower Pollination Algorithm of Unique_Algorithms/Metaheuristic_Flower_Pollination on a 2D
 * landscape. Each flower proposes one candidate per generation, built from the previous generation:
 *   global (probability p):  x' = x + gamma L(lambda) (g* - x)        with Levy steps (Mantegna)
 *   local  (otherwise):      x' = x + eps (x_j - x_k),  eps ~ U(0,1), j != k random flowers
 * and the candidate replaces the flower if it is not worse. No DOM access.
 */
import type { Landscape } from '../_algo/landscape';
import { Rng } from '../_algo/rng';
import type { SwarmEngine } from '../_algo/swarm';

export interface FlowerParams {
  /** Probability of global pollination. */
  p: number;
  /** Global step scale. */
  gamma: number;
  /** Levy index in (0, 2]. */
  lambda: number;
}

export const DEFAULT_PARAMS: FlowerParams = { p: 0.8, gamma: 0.1, lambda: 1.5 };

/** Gamma function (Lanczos approximation, g = 7), accurate to about 1e-14 for positive arguments. */
export function gamma(z: number): number {
  const g = 7;
  const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (z < 0.5) return Math.PI / (Math.sin(Math.PI * z) * gamma(1 - z));
  z -= 1;
  let a = c[0]!;
  const t = z + g + 0.5;
  for (let i = 1; i < g + 2; i++) a += c[i]! / (z + i);
  return Math.sqrt(2 * Math.PI) * t ** (z + 0.5) * Math.exp(-t) * a;
}

/** Standard deviation of the numerator in Mantegna's algorithm. */
export function mantegnaSigma(lambda: number): number {
  const numerator = gamma(1 + lambda) * Math.sin((Math.PI * lambda) / 2);
  const denominator = gamma((1 + lambda) / 2) * lambda * 2 ** ((lambda - 1) / 2);
  return (numerator / denominator) ** (1 / lambda);
}

/** One symmetric Levy-stable step: u / |v|^(1/lambda) with u ~ N(0, sigma^2) and v ~ N(0, 1). */
export function levyStep(rng: Rng, lambda: number, sigma: number): number {
  const u = rng.normal() * sigma;
  const v = rng.normal();
  return u / Math.abs(v) ** (1 / lambda);
}

export class FlowerEngine implements SwarmEngine {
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
  params: FlowerParams;
  /** Number of global and local candidates accepted so far. */
  accepted = { global: 0, local: 0 };
  private readonly rng: Rng;

  constructor(
    readonly landscape: Landscape,
    n: number,
    seed: number,
    params: FlowerParams = DEFAULT_PARAMS,
  ) {
    this.n = n;
    this.params = { ...params };
    this.rng = new Rng(seed);
    this.x = new Float64Array(2 * n);
    this.prev = new Float64Array(2 * n);
    this.kind = new Uint8Array(n);
    this.glow = new Float32Array(n).fill(0.5);
    this.f = new Float64Array(n);
    const [lx, ly] = landscape.lower;
    const [ux, uy] = landscape.upper;
    for (let i = 0; i < n; i++) {
      this.x[2 * i] = lx + this.rng.next() * (ux - lx);
      this.x[2 * i + 1] = ly + this.rng.next() * (uy - ly);
      this.f[i] = this.value(this.x[2 * i]!, this.x[2 * i + 1]!);
    }
    this.nfev = n;
    this.prev.set(this.x);
    this.record();
  }

  setParams(p: FlowerParams): void {
    this.params = { ...p };
  }

  private value(x: number, y: number): number {
    const v = this.landscape.f(x, y);
    return Number.isNaN(v) ? Infinity : v;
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
  }

  step(): void {
    const { n, rng } = this;
    const { p, gamma: g, lambda } = this.params;
    const sigma = mantegnaSigma(lambda);
    const [lx, ly] = this.landscape.lower;
    const [ux, uy] = this.landscape.upper;
    const xOld = Float64Array.from(this.x);
    this.prev.set(this.x);
    const gx = this.best.x;
    const gy = this.best.y;
    const cx = new Float64Array(n);
    const cy = new Float64Array(n);
    const isGlobal = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const useGlobal = rng.next() < p;
      isGlobal[i] = useGlobal ? 1 : 0;
      let sx: number;
      let sy: number;
      if (useGlobal) {
        sx = g * levyStep(rng, lambda, sigma) * (gx - xOld[2 * i]!);
        sy = g * levyStep(rng, lambda, sigma) * (gy - xOld[2 * i + 1]!);
      } else {
        const j = rng.int(n);
        const k = n > 1 ? (j + 1 + rng.int(n - 1)) % n : j;
        const eps = rng.next();
        sx = eps * (xOld[2 * j]! - xOld[2 * k]!);
        sy = eps * (xOld[2 * j + 1]! - xOld[2 * k + 1]!);
      }
      cx[i] = Math.min(ux, Math.max(lx, xOld[2 * i]! + sx));
      cy[i] = Math.min(uy, Math.max(ly, xOld[2 * i + 1]! + sy));
    }
    for (let i = 0; i < n; i++) {
      const fc = this.value(cx[i]!, cy[i]!);
      if (fc <= this.f[i]!) {
        this.x[2 * i] = cx[i]!;
        this.x[2 * i + 1] = cy[i]!;
        this.f[i] = fc;
        this.kind[i] = isGlobal[i] ? 1 : 2;
        if (isGlobal[i]) this.accepted.global++;
        else this.accepted.local++;
      } else this.kind[i] = 255;
    }
    this.nfev += n;
    this.gen++;
    this.record();
  }
}

export function runFlowers(l: Landscape, n: number, seed: number, generations: number, params: FlowerParams = DEFAULT_PARAMS): FlowerEngine {
  const e = new FlowerEngine(l, n, seed, params);
  for (let k = 0; k < generations; k++) e.step();
  return e;
}
