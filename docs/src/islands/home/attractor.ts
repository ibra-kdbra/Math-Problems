/**
 * The mathematics behind the home page hero: the Lorenz system
 *
 *   x' = sigma (y - x),  y' = x (rho - z) - y,  z' = x y - beta z
 *
 * advanced for a cloud of particles with the explicit midpoint (RK2) rule, plus the slow drift of
 * rho that keeps the picture evolving. Plain typed-array code with no DOM access, so the numbers can
 * be checked from a test.
 */

export const SIGMA = 10;
export const BETA = 8 / 3;
/** The hero lets rho wander between these (the chaotic regime around the classical 28). */
export const RHO_MIN = 24;
export const RHO_MAX = 32;

/** rho(t): a slow sine between RHO_MIN and RHO_MAX (period about four minutes). */
export function rhoAt(seconds: number): number {
  const mid = (RHO_MIN + RHO_MAX) / 2;
  const amp = (RHO_MAX - RHO_MIN) / 2;
  return mid + amp * Math.sin(seconds * 0.026 + 1.1);
}

/** Right-hand side of the Lorenz system. */
export function lorenzField(x: number, y: number, z: number, rho: number): [number, number, number] {
  return [SIGMA * (y - x), x * (rho - z) - y, x * y - BETA * z];
}

/** One explicit midpoint (RK2) step of size h, in double precision: the reference for ParticleCloud.step. */
export function midpoint(x: number, y: number, z: number, h: number, rho: number): [number, number, number] {
  const [k1x, k1y, k1z] = lorenzField(x, y, z, rho);
  const [k2x, k2y, k2z] = lorenzField(x + 0.5 * h * k1x, y + 0.5 * h * k1y, z + 0.5 * h * k1z, rho);
  return [x + h * k2x, y + h * k2y, z + h * k2z];
}

/** Small deterministic generator (mulberry32), so the poster frame is reproducible. */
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

export class ParticleCloud {
  /** x, y, z per particle. */
  readonly pos: Float32Array;
  /** Per particle: frames left before it is respawned. */
  private readonly life: Int32Array;
  private readonly random: () => number;

  constructor(
    readonly count: number,
    seed = 7,
  ) {
    this.pos = new Float32Array(count * 3);
    this.life = new Int32Array(count);
    this.random = rng(seed);
    for (let i = 0; i < count; i++) this.respawn(i, true);
  }

  private respawn(i: number, first: boolean) {
    const r = this.random;
    // A box around the attractor: the flow pulls everything onto it within a couple of time units.
    this.pos[i * 3] = (r() - 0.5) * 36;
    this.pos[i * 3 + 1] = (r() - 0.5) * 48;
    this.pos[i * 3 + 2] = 4 + r() * 42;
    this.life[i] = (first ? 60 : 420) + Math.floor(r() * 900);
  }

  /** Advance every particle by `steps` midpoint steps of size `h`. */
  step(h: number, rho: number, steps = 1) {
    const p = this.pos;
    const n = this.count;
    for (let i = 0; i < n; i++) {
      const o = i * 3;
      let x = p[o]!;
      let y = p[o + 1]!;
      let z = p[o + 2]!;
      for (let s = 0; s < steps; s++) {
        const mx = x + 0.5 * h * SIGMA * (y - x);
        const my = y + 0.5 * h * (x * (rho - z) - y);
        const mz = z + 0.5 * h * (x * y - BETA * z);
        x += h * SIGMA * (my - mx);
        y += h * (mx * (rho - mz) - my);
        z += h * (mx * my - BETA * mz);
      }
      p[o] = x;
      p[o + 1] = y;
      p[o + 2] = z;
      if (--this.life[i]! <= 0 || !(Math.abs(x) < 200 && Math.abs(y) < 200 && z > -50 && z < 300)) this.respawn(i, false);
    }
  }
}
