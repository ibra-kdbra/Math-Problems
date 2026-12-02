/**
 * Many-objective cooperative bat search (mobat.py, Bat.py, Swarm.py, pareto.py, bfe.py, EA.py) for two
 * objectives: several swarms of bats share one archive of non-dominated solutions; the archive is
 * truncated by crowding distance or by the balanceable fitness estimation (BFE); an evolutionary step
 * (SBX and polynomial mutation) adds children each iteration; metrics GD, IGD and hypervolume.
 * No DOM access.
 */
import { Rng } from '../_algo/rng';
import type { Problem2 } from './problems';

type Vec = number[];
const EPS = 1e-12;

// ---- Pareto tools (pareto.py) --------------------------------------------------------------------

export function dominates(a: Vec, b: Vec): boolean {
  let better = false;
  for (let i = 0; i < a.length; i++) {
    if (a[i]! > b[i]!) return false;
    if (a[i]! < b[i]!) better = true;
  }
  return better;
}

/** True for the points that no other point dominates. */
export function nondominatedMask(F: Vec[]): boolean[] {
  if (F.length && F[0]!.length === 2) {
    // Two objectives: sweep in order of f1; a point survives when its f2 beats everything before it.
    const order = F.map((_, i) => i).sort((a, b) => F[a]![0]! - F[b]![0]! || F[a]![1]! - F[b]![1]! || a - b);
    const mask = new Array<boolean>(F.length).fill(false);
    let best = Infinity;
    for (const i of order) {
      if (F[i]![1]! < best) {
        mask[i] = true;
        best = F[i]![1]!;
      }
    }
    return mask;
  }
  return F.map((p, i) => !F.some((q, j) => j !== i && dominates(q, p)));
}

/** NSGA-II crowding distance (infinite for the extreme points). */
export function crowdingDistance(F: Vec[]): number[] {
  const n = F.length;
  const d = new Array<number>(n).fill(0);
  if (n <= 2) return d.fill(Infinity);
  const m = F[0]!.length;
  for (let k = 0; k < m; k++) {
    const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => F[a]![k]! - F[b]![k]! || a - b);
    const span = F[order[n - 1]!]![k]! - F[order[0]!]![k]!;
    d[order[0]!] = d[order[n - 1]!] = Infinity;
    if (span > 0) for (let i = 1; i < n - 1; i++) d[order[i]!] = d[order[i]!]! + (F[order[i + 1]!]![k]! - F[order[i - 1]!]![k]!) / span;
  }
  return d;
}

/** Removes the most crowded point one at a time, recomputing the distances after each removal. */
export function truncateByCrowding(F: Vec[], size: number): number[] {
  let keep = F.map((_, i) => i);
  while (keep.length > size) {
    const cd = crowdingDistance(keep.map((i) => F[i]!));
    let worst = 0;
    for (let i = 1; i < cd.length; i++) if (cd[i]! < cd[worst]!) worst = i;
    keep = keep.filter((_, i) => i !== worst);
  }
  return keep;
}

function minDistance(p: Vec, set: Vec[]): number {
  let best = Infinity;
  for (const q of set) {
    let s = 0;
    for (let i = 0; i < p.length; i++) {
      const d = p[i]! - q[i]!;
      s += d * d;
    }
    if (s < best) best = s;
  }
  return Math.sqrt(best);
}

/** GD: mean distance from each obtained point to the nearest point of the true front. */
export function generationalDistance(F: Vec[], reference: Vec[]): number {
  return F.reduce((s, p) => s + minDistance(p, reference), 0) / F.length;
}

/** IGD: mean distance from each reference point to the nearest obtained point. */
export function invertedGenerationalDistance(F: Vec[], reference: Vec[]): number {
  return reference.reduce((s, p) => s + minDistance(p, F), 0) / reference.length;
}

/** Exact two-objective hypervolume bounded by `ref` (all objectives minimised). */
export function hypervolume2d(F: Vec[], ref: Vec): number {
  const pts = F.filter((p) => p[0]! < ref[0]! && p[1]! < ref[1]!).sort((a, b) => a[0]! - b[0]!);
  let volume = 0;
  let bestF2 = ref[1]!;
  for (const [f1, f2] of pts as [number, number][]) {
    if (f2 < bestF2) {
      volume += (ref[0]! - f1) * (bestF2 - f2);
      bestF2 = f2;
    }
  }
  return volume;
}

/** Reference point of the hypervolume: 1.1 times as far from the ideal point as the nadir point of the true front. */
export function hvReference(front: Vec[], margin = 1.1): Vec {
  const m = front[0]!.length;
  return Array.from({ length: m }, (_, k) => {
    const lo = Math.min(...front.map((p) => p[k]!));
    const hi = Math.max(...front.map((p) => p[k]!));
    return lo + margin * (hi - lo) + 1e-9;
  });
}

// ---- Balanceable fitness estimation (bfe.py) -----------------------------------------------------

export function normalise(F: Vec[], ideal?: Vec, nadir?: Vec): Vec[] {
  const m = F[0]!.length;
  const lo = ideal ?? Array.from({ length: m }, (_, k) => Math.min(...F.map((p) => p[k]!)));
  const hi = nadir ?? Array.from({ length: m }, (_, k) => Math.max(...F.map((p) => p[k]!)));
  const span = lo.map((l, k) => (hi[k]! - l > EPS ? hi[k]! - l : 1));
  return F.map((p) => p.map((v, k) => (v - lo[k]!) / span[k]!));
}

export function convergenceScores(Fn: Vec[], kind: 'sum' | 'norm' = 'sum'): number[] {
  const raw = Fn.map((p) => (kind === 'sum' ? p.reduce((s, v) => s + v, 0) : Math.hypot(...p)));
  const low = Math.min(...raw);
  const high = Math.max(...raw);
  return high - low > EPS ? raw.map((r) => (r - low) / (high - low)) : raw.map(() => 0);
}

/** Angles (radians) between the rows of Fn; the diagonal is infinite. A zero row is at pi/2 from every other. */
export function pairwiseAngles(Fn: Vec[]): number[][] {
  const n = Fn.length;
  const norms = Fn.map((p) => Math.hypot(...p));
  const out: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(Infinity));
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      let a = Math.PI / 2;
      if (norms[i]! > EPS && norms[j]! > EPS) {
        const dot = Fn[i]!.reduce((s, v, k) => s + v * Fn[j]![k]!, 0);
        a = Math.acos(Math.min(1, Math.max(-1, dot / (norms[i]! * norms[j]!))));
      }
      out[i]![j] = out[j]![i] = a;
    }
  return out;
}

function median(v: number[]): number {
  const s = [...v].sort((a, b) => a - b);
  const h = s.length >> 1;
  return s.length % 2 ? s[h]! : (s[h - 1]! + s[h]!) / 2;
}

export function localConvergence(c: number[], angles: number[][], niche: number): number[] {
  const n = c.length;
  if (niche <= 0 || n < 2) return c;
  const nearest = angles.map((row) => Math.min(...row));
  const finite = nearest.filter(Number.isFinite);
  const radius = finite.length ? niche * median(finite) : 0;
  const r = c.map((ci, i) => {
    let best = ci;
    for (let j = 0; j < n; j++) if (j !== i && angles[i]![j]! <= Math.max(radius, EPS)) best = Math.min(best, c[j]!);
    return ci - best;
  });
  const top = Math.max(...r);
  return top > EPS ? r.map((v) => v / top) : r.map(() => 0);
}

function diversity(nearestAngle: number[]): number[] {
  const finite = nearestAngle.filter(Number.isFinite);
  if (!finite.length) return nearestAngle.map(() => 1);
  const top = Math.max(...finite);
  if (top <= EPS) return nearestAngle.map(() => 0);
  return nearestAngle.map((a) => (Number.isFinite(a) ? a / top : 1));
}

/** Estimated fitness (1 - beta) c + beta (1 - a) of every row; smaller is better. */
export function bfeFitness(F: Vec[], balance: number, kind: 'sum' | 'norm' = 'sum', niche = 0): number[] {
  if (!F.length) return [];
  const Fn = normalise(F);
  let c = convergenceScores(Fn, kind);
  if (F.length < 2) return c.map((v) => (1 - balance) * v);
  const angles = pairwiseAngles(Fn);
  c = localConvergence(c, angles, niche);
  const a = diversity(angles.map((row) => Math.min(...row)));
  return c.map((ci, i) => (1 - balance) * ci + balance * (1 - a[i]!));
}

/** Indices (ascending) of `size` rows kept by repeatedly removing the row with the worst estimate. */
export function bfeTruncate(F: Vec[], size: number, balance: number, kind: 'sum' | 'norm' = 'sum', niche = 0): number[] {
  const n = F.length;
  if (size >= n) return F.map((_, i) => i);
  const m = F[0]!.length;
  const Fn = normalise(F);
  let c = convergenceScores(Fn, kind);
  const angles = pairwiseAngles(Fn);
  c = localConvergence(c, angles, niche);
  const active = new Array<boolean>(n).fill(true);
  const nearest = angles.map((row) => row.indexOf(Math.min(...row)));
  const nearestAngle = angles.map((row, i) => row[nearest[i]!]!);
  const protectedRows = new Array<boolean>(n).fill(false);
  if (size >= m) for (let k = 0; k < m; k++) protectedRows[F.reduce((b, p, i) => (p[k]! < F[b]![k]! ? i : b), 0)] = true;
  for (let step = 0; step < n - size; step++) {
    const a = diversity(nearestAngle.map((v, i) => (active[i] ? v : 0)));
    let worst = -1;
    let worstScore = -Infinity;
    for (let i = 0; i < n; i++) {
      if (!active[i] || protectedRows[i]) continue;
      const s = (1 - balance) * c[i]! + balance * (1 - a[i]!);
      if (s > worstScore) {
        worstScore = s;
        worst = i;
      }
    }
    if (worst < 0) {
      for (let i = 0; i < n; i++) if (active[i] && (worst < 0 || c[i]! > c[worst]!)) worst = i;
    }
    active[worst] = false;
    for (let i = 0; i < n; i++) angles[i]![worst] = Infinity;
    for (let i = 0; i < n; i++) {
      if (active[i] && nearest[i] === worst) {
        const row = angles[i]!;
        nearest[i] = row.indexOf(Math.min(...row));
        nearestAngle[i] = row[nearest[i]!]!;
      }
    }
  }
  return active.flatMap((a, i) => (a ? [i] : []));
}

export function balanceAt(t: number, total: number, start: number, end: number): number {
  if (total <= 0) return end;
  const f = Math.min(1, Math.max(0, t / total));
  return start + (end - start) * f;
}

// ---- Evolutionary step (EA.py) -------------------------------------------------------------------

export function sbxSpread(u: number, eta: number): number {
  const power = 1 / (eta + 1);
  return u <= 0.5 ? (2 * u) ** power : (1 / (2 * (1 - u))) ** power;
}

export function binaryTournament(scores: number[], k: number, rng: Rng): number[] {
  const n = scores.length;
  if (n === 1) return new Array<number>(k).fill(0);
  return Array.from({ length: k }, () => {
    const a = rng.int(n);
    const b = (a + 1 + rng.int(n - 1)) % n;
    const aWins = scores[a]! > scores[b]! || (scores[a] === scores[b] && rng.next() < 0.5);
    return aWins ? a : b;
  });
}

function offspring(pool: Vec[], scores: number[], count: number, lower: Vec, upper: Vec, rng: Rng, etaC: number, etaM: number): Vec[] {
  const pairs = Math.floor((count + 1) / 2);
  const chosen = binaryTournament(scores, 2 * pairs, rng).map((i) => pool[i]!);
  const d = lower.length;
  const children: Vec[] = [];
  const second: Vec[] = [];
  for (let p = 0; p < pairs; p++) {
    const p1 = chosen[p]!;
    const p2 = chosen[pairs + p]!;
    const c1: Vec = [];
    const c2: Vec = [];
    for (let g = 0; g < d; g++) {
      let beta = sbxSpread(rng.next(), etaC);
      if (!(rng.next() < 0.5)) beta = 1;
      c1.push(Math.min(upper[g]!, Math.max(lower[g]!, 0.5 * ((1 + beta) * p1[g]! + (1 - beta) * p2[g]!))));
      c2.push(Math.min(upper[g]!, Math.max(lower[g]!, 0.5 * ((1 - beta) * p1[g]! + (1 + beta) * p2[g]!))));
    }
    children.push(c1);
    second.push(c2);
  }
  const all = [...children, ...second].slice(0, count);
  const power = 1 / (etaM + 1);
  return all.map((x) =>
    x.map((v, g) => {
      const u = rng.next();
      const delta = u < 0.5 ? (2 * u) ** power - 1 : 1 - (2 * (1 - u)) ** power;
      const mutate = rng.next() < 1 / d;
      return Math.min(upper[g]!, Math.max(lower[g]!, mutate ? v + delta * (upper[g]! - lower[g]!) : v));
    }),
  );
}

// ---- Swarms (Swarm.py) ---------------------------------------------------------------------------

/** Unit directions spread over the positive quadrant, one per swarm: farthest-point sampling from the diagonal. */
export function regionWeights(nSwarms: number): Vec[] {
  const diagonal = [Math.SQRT1_2, Math.SQRT1_2];
  if (nSwarms === 1) return [diagonal];
  const divisions = Math.max(1, Math.min(60, 20 * nSwarms - 1));
  const pool: Vec[] = [diagonal];
  for (let i = 0; i <= divisions; i++) {
    const a = i / divisions;
    const b = 1 - a;
    const n = Math.hypot(a, b);
    pool.push([a / n, b / n]);
  }
  const dot = (p: Vec, q: Vec) => p[0]! * q[0]! + p[1]! * q[1]!;
  const chosen = [0];
  let nearest = pool.map((p) => dot(p, diagonal));
  while (chosen.length < nSwarms) {
    let nxt = 0;
    for (let i = 1; i < pool.length; i++) if (nearest[i]! < nearest[nxt]!) nxt = i;
    chosen.push(nxt);
    nearest = nearest.map((v, i) => Math.max(v, dot(pool[i]!, pool[nxt]!)));
  }
  return chosen.map((i) => pool[i]!);
}

export interface BatParams {
  nBats: number;
  nSwarms: number;
  archiveSize: number;
  selection: 'crowding' | 'bfe';
  balanceStart: number;
  balanceEnd: number;
  niche: number;
  migrationInterval: number;
  offspring: number;
  fMin: number;
  fMax: number;
  inertia: number;
  cooperation: number;
  loudness: number;
  pulseRate: number;
  alpha: number;
  gamma: number;
  walkScale: number;
  etaC: number;
  etaM: number;
}

export const DEFAULT_BAT_PARAMS: BatParams = {
  nBats: 50,
  nSwarms: 4,
  archiveSize: 100,
  selection: 'crowding',
  balanceStart: 0.02,
  balanceEnd: 0.2,
  niche: 4,
  migrationInterval: 10,
  offspring: 50,
  fMin: 0,
  fMax: 2,
  inertia: 0.7,
  cooperation: 0.5,
  loudness: 1,
  pulseRate: 0.5,
  alpha: 0.9,
  gamma: 0.9,
  walkScale: 0.1,
  etaC: 20,
  etaM: 20,
};

export interface Metrics {
  gd: number;
  igd: number;
  /** Hypervolume of the archive relative to that of the true front. */
  hv: number;
}

export class BatSearch {
  readonly problem: Problem2;
  readonly rng: Rng;
  params: BatParams;
  readonly totalIterations: number;
  readonly width: number[];
  /** Bats. */
  x: Vec[] = [];
  v: Vec[] = [];
  f: Vec[] = [];
  loud: number[] = [];
  pulse: number[] = [];
  /** Archive. */
  ax: Vec[] = [];
  af: Vec[] = [];
  members: number[][] = [];
  swarmOf: number[] = [];
  left: number[] = [];
  right: number[] = [];
  weights: Vec[] = [];
  balance: number;
  iteration = 0;
  nfev = 0;
  readonly reference: Vec[];
  readonly hvRef: Vec;
  readonly hvFront: number;
  readonly igdHistory: number[] = [];
  readonly hvHistory: number[] = [];
  readonly sizeHistory: number[] = [];

  constructor(problem: Problem2, params: BatParams, seed: number, totalIterations: number) {
    this.problem = problem;
    this.params = { ...params };
    this.rng = new Rng(seed);
    this.totalIterations = totalIterations;
    this.width = problem.upper.map((u, i) => u - problem.lower[i]!);
    this.balance = params.balanceStart;
    this.reference = problem.front(500);
    this.hvRef = hvReference(problem.front(2000));
    this.hvFront = hypervolume2d(this.reference, this.hvRef);
    this.initialise();
    this.record();
  }

  setParams(p: Partial<BatParams>): void {
    // Structural parameters (bats, swarms, archive) are fixed for a run; the rest is live.
    const { nBats, nSwarms } = this.params;
    this.params = { ...this.params, ...p, nBats, nSwarms };
  }

  private evaluate(x: Vec[]): Vec[] {
    this.nfev += x.length;
    return x.map((row) => {
      const f = this.problem.evaluate(row);
      return [Number.isNaN(f[0]) ? Infinity : f[0], Number.isNaN(f[1]) ? Infinity : f[1]];
    });
  }

  private initialise(): void {
    const { nBats, nSwarms } = this.params;
    const d = this.problem.nVar;
    this.x = Array.from({ length: nBats }, () => Array.from({ length: d }, (_, g) => this.problem.lower[g]! + this.rng.next() * this.width[g]!));
    this.v = this.x.map((r) => r.map(() => 0));
    this.f = this.evaluate(this.x);
    this.loud = new Array(nBats).fill(this.params.loudness);
    this.pulse = new Array(nBats).fill(0);
    // array_split: the first (n mod S) swarms get one bat more.
    const base = Math.floor(nBats / nSwarms);
    const extra = nBats % nSwarms;
    let start = 0;
    this.members = [];
    this.swarmOf = new Array(nBats).fill(0);
    this.left = new Array(nBats).fill(0);
    this.right = new Array(nBats).fill(0);
    for (let s = 0; s < nSwarms; s++) {
      const size = base + (s < extra ? 1 : 0);
      const idx = Array.from({ length: size }, (_, k) => start + k);
      start += size;
      this.members.push(idx);
      idx.forEach((b, k) => {
        this.swarmOf[b] = s;
        this.left[b] = idx[(k - 1 + size) % size]!;
        this.right[b] = idx[(k + 1) % size]!;
      });
    }
    this.weights = regionWeights(nSwarms);
    this.ax = [];
    this.af = [];
    this.updateArchive(this.x, this.f);
  }

  /** Merges solutions into the archive: drops duplicates and dominated points, truncates when over capacity. */
  updateArchive(xNew: Vec[], fNew: Vec[]): void {
    const x = [...this.ax, ...xNew];
    const f = [...this.af, ...fNew];
    const seen = new Set<string>();
    const ux: Vec[] = [];
    const uf: Vec[] = [];
    f.forEach((p, i) => {
      const key = p.join(',');
      if (seen.has(key)) return;
      seen.add(key);
      ux.push(x[i]!);
      uf.push(p);
    });
    const mask = nondominatedMask(uf);
    let kx = ux.filter((_, i) => mask[i]);
    let kf = uf.filter((_, i) => mask[i]);
    const cap = this.params.archiveSize;
    if (kf.length > cap) {
      const keep = this.params.selection === 'bfe' ? bfeTruncate(kf, cap, this.balance, 'sum', this.params.niche) : truncateByCrowding(kf, cap);
      kx = keep.map((i) => kx[i]!);
      kf = keep.map((i) => kf[i]!);
    }
    this.ax = kx;
    this.af = kf;
  }

  /** Leader-selection scores of the archive members (larger is better). */
  scores(): number[] {
    if (this.params.selection === 'bfe') return bfeFitness(this.af, this.balance, 'sum', this.params.niche).map((v) => -v);
    return crowdingDistance(this.af);
  }

  private regions(): number[] {
    if (this.params.nSwarms === 1) return this.af.map(() => 0);
    const g = normalise(this.af);
    return g.map((p) => {
      const norm = Math.hypot(...p);
      const dir = norm > EPS ? p.map((v) => v / norm) : [Math.SQRT1_2, Math.SQRT1_2];
      let best = 0;
      let bestDot = -Infinity;
      this.weights.forEach((w, s) => {
        const dot = dir[0]! * w[0]! + dir[1]! * w[1]!;
        if (dot > bestDot) {
          bestDot = dot;
          best = s;
        }
      });
      return best;
    });
  }

  private leaders(): Vec[] {
    const scores = this.scores();
    const region = this.regions();
    const everyone = this.af.map((_, i) => i);
    const out: Vec[] = new Array(this.params.nBats);
    this.members.forEach((idx, s) => {
      let pool = everyone.filter((i) => region[i] === s);
      if (!pool.length) pool = everyone;
      const winners = binaryTournament(pool.map((i) => scores[i]!), idx.length, this.rng);
      idx.forEach((b, k) => (out[b] = this.ax[pool[winners[k]!]!]!));
    });
    return out;
  }

  private setBalance(t: number): void {
    this.balance = balanceAt(t, this.totalIterations, this.params.balanceStart, this.params.balanceEnd);
  }

  step(): void {
    const t = this.iteration + 1;
    const p = this.params;
    const rng = this.rng;
    const d = this.problem.nVar;
    const { lower, upper } = this.problem;
    this.setBalance(t - 1);
    const leaders = this.leaders();
    const meanLoud = this.members.map((idx) => idx.reduce((s, b) => s + this.loud[b]!, 0) / idx.length);
    const n = p.nBats;
    const cand: Vec[] = [];
    const vel: Vec[] = [];
    for (let i = 0; i < n; i++) {
      const freq = p.fMin + (p.fMax - p.fMin) * rng.next();
      const coop = p.cooperation * rng.next();
      const xi = this.x[i]!;
      const vi = new Array<number>(d);
      const y = new Array<number>(d);
      for (let g = 0; g < d; g++) {
        const nb = 0.5 * (this.x[this.left[i]!]![g]! + this.x[this.right[i]!]![g]!);
        let vg = p.inertia * this.v[i]![g]! + freq * (leaders[i]![g]! - xi[g]!) + coop * (nb - xi[g]!);
        vg = Math.min(this.width[g]!, Math.max(-this.width[g]!, vg));
        vi[g] = vg;
        y[g] = xi[g]! + vg;
      }
      if (rng.next() > this.pulse[i]!) {
        const m = meanLoud[this.swarmOf[i]!]!;
        for (let g = 0; g < d; g++) y[g] = leaders[i]![g]! + (2 * rng.next() - 1) * (m * p.walkScale * this.width[g]!);
      }
      for (let g = 0; g < d; g++) {
        if (y[g]! < lower[g]! || y[g]! > upper[g]!) {
          y[g] = Math.min(upper[g]!, Math.max(lower[g]!, y[g]!));
          vi[g] = 0;
        }
      }
      cand.push(y);
      vel.push(vi);
    }
    const fCand = this.evaluate(cand);
    for (let i = 0; i < n; i++) {
      const accept = rng.next() < this.loud[i]! && !dominates(this.f[i]!, fCand[i]!);
      if (accept) {
        this.x[i] = cand[i]!;
        this.f[i] = fCand[i]!;
        this.loud[i] = this.loud[i]! * p.alpha;
        this.pulse[i] = p.pulseRate * (1 - Math.exp(-p.gamma * t));
      }
    }
    this.v = vel;
    this.setBalance(t);
    this.updateArchive(cand, fCand);

    if (p.offspring > 0) {
      const kids = offspring(this.ax, this.scores(), p.offspring, lower, upper, rng, p.etaC, p.etaM);
      this.updateArchive(kids, this.evaluate(kids));
    }
    if (p.migrationInterval && p.nSwarms > 1 && t % p.migrationInterval === 0) this.migrate();
    this.iteration = t;
    this.record();
  }

  /** Ring migration: the best bat of each swarm overwrites the worst bat of the next swarm. */
  private migrate(): void {
    const g = normalise(this.f, Array.from({ length: 2 }, (_, k) => Math.min(...this.af.map((r) => r[k]!))), Array.from({ length: 2 }, (_, k) => Math.max(...this.af.map((r) => r[k]!))));
    const quality = g.map((row) => (row.every(Number.isFinite) ? row.reduce((s, v) => s + v, 0) : Infinity));
    const moves: { worst: number; x: Vec; f: Vec }[] = [];
    const S = this.members.length;
    for (let s = 0; s < S; s++) {
      const src = this.members[s]!;
      const dst = this.members[(s + 1) % S]!;
      const k = Math.min(1, src.length - 1, dst.length - 1);
      if (k <= 0) continue;
      const best = [...src].sort((a, b) => quality[a]! - quality[b]!)[0]!;
      const worst = [...dst].sort((a, b) => quality[b]! - quality[a]!)[0]!;
      moves.push({ worst, x: [...this.x[best]!], f: [...this.f[best]!] });
    }
    for (const m of moves) {
      this.x[m.worst] = m.x;
      this.f[m.worst] = m.f;
      this.v[m.worst] = this.v[m.worst]!.map(() => 0);
    }
  }

  metrics(): Metrics {
    if (!this.af.length) return { gd: Infinity, igd: Infinity, hv: 0 };
    return {
      gd: generationalDistance(this.af, this.reference),
      igd: invertedGenerationalDistance(this.af, this.reference),
      hv: hypervolume2d(this.af, this.hvRef) / this.hvFront,
    };
  }

  private record(): void {
    const m = this.metrics();
    this.igdHistory.push(m.igd);
    this.hvHistory.push(m.hv);
    this.sizeHistory.push(this.af.length);
  }
}
