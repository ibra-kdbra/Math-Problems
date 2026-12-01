/**
 * The Lorenz system and its simulation state. Pure TypeScript with no DOM access, so it runs in
 * the browser, during server rendering and in the tests.
 *
 *   dx/dt = sigma (y - x),  dy/dt = x (rho - z) - y,  dz/dt = x y - beta z
 *
 * Integration is the classical fourth-order Runge-Kutta method, as in Math_Chaos/Lorenz-Attractor
 * (lorenz.cpp, method RungeKutta4).
 */

export interface LorenzParams {
  sigma: number;
  rho: number;
  beta: number;
}

export const CLASSIC: LorenzParams = { sigma: 10, rho: 28, beta: 8 / 3 };

/** Largest Lyapunov exponent for the classic parameters (the page quotes 0.906). */
export const LYAPUNOV_CLASSIC = 0.906;

/** One classical RK4 step of size `h`, in place on s[o], s[o+1], s[o+2]. */
export function rk4Step(s: Float64Array, o: number, sigma: number, rho: number, beta: number, h: number): void {
  const x = s[o]!;
  const y = s[o + 1]!;
  const z = s[o + 2]!;
  const h2 = h / 2;

  const k1x = sigma * (y - x);
  const k1y = x * (rho - z) - y;
  const k1z = x * y - beta * z;

  const x2 = x + h2 * k1x;
  const y2 = y + h2 * k1y;
  const z2 = z + h2 * k1z;
  const k2x = sigma * (y2 - x2);
  const k2y = x2 * (rho - z2) - y2;
  const k2z = x2 * y2 - beta * z2;

  const x3 = x + h2 * k2x;
  const y3 = y + h2 * k2y;
  const z3 = z + h2 * k2z;
  const k3x = sigma * (y3 - x3);
  const k3y = x3 * (rho - z3) - y3;
  const k3z = x3 * y3 - beta * z3;

  const x4 = x + h * k3x;
  const y4 = y + h * k3y;
  const z4 = z + h * k3z;
  const k4x = sigma * (y4 - x4);
  const k4y = x4 * (rho - z4) - y4;
  const k4z = x4 * y4 - beta * z4;

  const h6 = h / 6;
  s[o] = x + h6 * (k1x + 2 * k2x + 2 * k3x + k4x);
  s[o + 1] = y + h6 * (k1y + 2 * k2y + 2 * k3y + k4y);
  s[o + 2] = z + h6 * (k1z + 2 * k2z + 2 * k3z + k4z);
}

/** Integrates from `start` for `steps` steps of size `h` and returns the final point. */
export function integrate(start: readonly [number, number, number], params: LorenzParams, h: number, steps: number): [number, number, number] {
  const s = Float64Array.from(start);
  for (let i = 0; i < steps; i++) rk4Step(s, 0, params.sigma, params.rho, params.beta, h);
  return [s[0]!, s[1]!, s[2]!];
}

/** Divergence of the vector field, -(sigma + 1 + beta): the rate at which volumes shrink. */
export function divergence(p: LorenzParams): number {
  return -(p.sigma + 1 + p.beta);
}

/** The two off-origin equilibria C+- = (+-sqrt(beta (rho - 1)), +-sqrt(beta (rho - 1)), rho - 1); null for rho <= 1. */
export function equilibria(p: LorenzParams): [number, number, number][] | null {
  if (p.rho <= 1) return null;
  const c = Math.sqrt(p.beta * (p.rho - 1));
  return [
    [c, c, p.rho - 1],
    [-c, -c, p.rho - 1],
  ];
}

/**
 * Critical rho of the subcritical Hopf bifurcation, sigma (sigma + beta + 3) / (sigma - beta - 1)
 * (about 24.74 for the classic parameters); NaN when sigma <= beta + 1, where C+- never lose stability.
 */
export function hopfRho(p: LorenzParams): number {
  return p.sigma > p.beta + 1 ? (p.sigma * (p.sigma + p.beta + 3)) / (p.sigma - p.beta - 1) : Number.NaN;
}

/** Plain-language regime of the system for the current parameters. */
export function regime(p: LorenzParams): string {
  if (p.rho < 1) return 'rho < 1: every trajectory decays to the origin';
  const hopf = hopfRho(p);
  if (Number.isNaN(hopf)) return 'C± stay stable';
  if (p.rho < hopf) return 'C± are stable: trajectories end at a wing centre (chaotic transients possible)';
  return 'C± are unstable: a strange attractor or a periodic orbit';
}

// ---- Simulation ------------------------------------------------------------------------------

export const MAX_TRAJECTORIES = 8;
/** Points kept per trajectory (ring buffer). */
export const TRAIL_CAPACITY = 8192;

export interface SimSettings {
  params: LorenzParams;
  /** Integration step. */
  dt: number;
  /** Number of trajectories, 1..MAX_TRAJECTORIES. */
  count: number;
  /** Distance between neighbouring start points. */
  spread: number;
  start: readonly [number, number, number];
}

/** Simulated time between stored trail points, at most (finer than this is invisible). */
const SAMPLE_SPACING = 0.004;

export class LorenzSim {
  /** Current state of every trajectory: x, y, z interleaved. */
  readonly state = new Float64Array(MAX_TRAJECTORIES * 3);
  /** Trail ring buffers, trajectory-major: [trajectory][capacity][xyz]. */
  readonly trail = new Float32Array(MAX_TRAJECTORIES * TRAIL_CAPACITY * 3);
  /** Index where the next point is written, and how many points are stored (shared by all trajectories). */
  head = 0;
  stored = 0;
  /** Simulated time. */
  time = 0;
  /** Stored points are `sampleEvery` steps apart. */
  sampleEvery = 1;
  /** Distance between the two closest trajectories, sampled every `HISTORY_SPACING` of simulated time. */
  readonly history: { t: number; d: number }[] = [];
  count = 0;
  private stepCount = 0;
  private nextHistory = 0;

  constructor(settings: SimSettings) {
    this.reset(settings);
  }

  reset({ start, count, spread, dt }: Pick<SimSettings, 'start' | 'count' | 'spread' | 'dt'>): void {
    this.count = Math.max(1, Math.min(MAX_TRAJECTORIES, Math.round(count)));
    for (let i = 0; i < MAX_TRAJECTORIES; i++) {
      this.state[i * 3] = start[0] + i * spread * OFFSET[0];
      this.state[i * 3 + 1] = start[1] + i * spread * OFFSET[1];
      this.state[i * 3 + 2] = start[2] + i * spread * OFFSET[2];
    }
    this.head = 0;
    this.stored = 0;
    this.time = 0;
    this.stepCount = 0;
    this.history.length = 0;
    this.nextHistory = 0;
    this.sampleEvery = Math.max(1, Math.round(SAMPLE_SPACING / dt));
    this.record();
  }

  /** Spacing in simulated time between stored points for the current step size. */
  spacing(dt: number): number {
    return dt * this.sampleEvery;
  }

  /** Advances every trajectory by `steps` RK4 steps of size `dt`. */
  advance(steps: number, params: LorenzParams, dt: number): void {
    this.sampleEvery = Math.max(1, Math.round(SAMPLE_SPACING / dt));
    const { sigma, rho, beta } = params;
    for (let n = 0; n < steps; n++) {
      for (let i = 0; i < this.count; i++) rk4Step(this.state, i * 3, sigma, rho, beta, dt);
      this.time += dt;
      this.stepCount++;
      if (this.stepCount % this.sampleEvery === 0) this.record();
      if (this.time >= this.nextHistory) {
        this.pushHistory();
        this.nextHistory = this.time + HISTORY_SPACING;
      }
    }
  }

  /** Adds the current state of every trajectory to its trail. */
  private record(): void {
    for (let i = 0; i < MAX_TRAJECTORIES; i++) {
      const o = (i * TRAIL_CAPACITY + this.head) * 3;
      this.trail[o] = this.state[i * 3]!;
      this.trail[o + 1] = this.state[i * 3 + 1]!;
      this.trail[o + 2] = this.state[i * 3 + 2]!;
    }
    this.head = (this.head + 1) % TRAIL_CAPACITY;
    if (this.stored < TRAIL_CAPACITY) this.stored++;
  }

  private pushHistory(): void {
    if (this.count < 2) return;
    this.history.push({ t: this.time, d: this.closestPair().distance });
    if (this.history.length > HISTORY_MAX) this.history.splice(0, this.history.length - HISTORY_MAX);
  }

  /** The two closest trajectories and their distance (Infinity for a single trajectory). */
  closestPair(): { i: number; j: number; distance: number } {
    let best = { i: 0, j: 0, distance: Number.POSITIVE_INFINITY };
    for (let i = 0; i < this.count; i++) {
      for (let j = i + 1; j < this.count; j++) {
        const dx = this.state[i * 3]! - this.state[j * 3]!;
        const dy = this.state[i * 3 + 1]! - this.state[j * 3 + 1]!;
        const dz = this.state[i * 3 + 2]! - this.state[j * 3 + 2]!;
        const distance = Math.hypot(dx, dy, dz);
        if (distance < best.distance) best = { i, j, distance };
      }
    }
    return best;
  }
}

/**
 * Unit direction in which neighbouring starts are offset: generic, so that it has a component
 * along the unstable direction of the flow (an offset along the start vector would be damped).
 */
const OFFSET = [0.6, -0.3, 0.74] as const;

/** Simulated time between samples of the separation chart. */
export const HISTORY_SPACING = 0.05;
const HISTORY_MAX = 4000;
