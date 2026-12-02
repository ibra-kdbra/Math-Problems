/**
 * The physics of Math_Chaos/Gravity_Particles (particle.h, main.cpp) on typed arrays, no DOM.
 * Units: positions in pixels of an 800 x 800 world, velocities in pixels per frame at 60 Hz; every
 * update takes the time scale ts = elapsed time x 60.
 */
import { mulberry32 } from '../_dynamics/rng';

export const WORLD = 800;
export const MIN_DIST = 0.5;
export const DEFAULT_PULL = 1;
export const DEFAULT_FRICTION = 0.99;
export const MAX_TIME_SCALE = 4;
export const MAX_PARTICLES = 150000;

/** Wraps v into [0, size), also when it is more than one world outside (a torus). */
export function wrap(v: number, size: number): number {
  v = v % size;
  if (v < 0) v += size;
  if (v >= size) v = 0;
  return v;
}

/**
 * Velocity change of a particle at offset (dx, dy) = p - m from the attractor: |a| = k ts / max(r, 0.5),
 * pointing at the attractor; zero when they coincide. Returns [ax, ay].
 */
export function pull(dx: number, dy: number, k: number, ts: number): [number, number] {
  const dist = Math.sqrt(dx * dx + dy * dy);
  if (dist === 0) return [0, 0];
  const f = (k * ts) / (dist * Math.max(dist, MIN_DIST));
  return [-dx * f, -dy * f];
}

/** The particles: x, y, vx, vy interleaved in one Float32Array (the layout uploaded to the GPU). */
export class Swarm {
  state: Float32Array;
  count: number;
  readonly size: number;
  constructor(count: number, size = WORLD, seed = 1) {
    this.size = size;
    this.count = count;
    this.state = new Float32Array(4 * MAX_PARTICLES);
    this.reset(count, seed);
  }

  /** A particle at a random pixel with a random velocity in [-1, 1] per axis, as in the C++ constructor. */
  reset(count = this.count, seed = 1) {
    this.count = count;
    const rand = mulberry32(seed);
    const s = this.state;
    for (let i = 0; i < count; i++) {
      s[4 * i] = Math.floor(rand() * this.size);
      s[4 * i + 1] = Math.floor(rand() * this.size);
      s[4 * i + 2] = Math.floor(rand() * 201 - 100) / 100;
      s[4 * i + 3] = Math.floor(rand() * 201 - 100) / 100;
    }
  }

  /** Grows or shrinks the swarm; new particles are placed like reset() would. */
  resize(count: number, seed = 7) {
    if (count > this.count) {
      const rand = mulberry32(seed + this.count);
      const s = this.state;
      for (let i = this.count; i < count; i++) {
        s[4 * i] = Math.floor(rand() * this.size);
        s[4 * i + 1] = Math.floor(rand() * this.size);
        s[4 * i + 2] = Math.floor(rand() * 201 - 100) / 100;
        s[4 * i + 3] = Math.floor(rand() * 201 - 100) / 100;
      }
    }
    this.count = count;
  }

  /**
   * One step for every particle: pull towards (mx, my) with strength k (negative repels), friction
   * `friction` per 60 Hz frame, then move and wrap. Returns the mean speed of a sample of particles
   * and how many of that sample are within `radius` of the attractor.
   */
  step(mx: number, my: number, k: number, friction: number, ts: number, radius = 60): { meanSpeed: number; near: number; sampled: number } {
    const s = this.state;
    const n = this.count;
    const size = this.size;
    const f = Math.pow(friction, ts);
    let speedSum = 0;
    let near = 0;
    let sampled = 0;
    const r2 = radius * radius;
    for (let i = 0; i < n; i++) {
      const o = 4 * i;
      let x = s[o]!;
      let y = s[o + 1]!;
      let vx = s[o + 2]!;
      let vy = s[o + 3]!;
      const dx = x - mx;
      const dy = y - my;
      const d2 = dx * dx + dy * dy;
      if (d2 !== 0) {
        const dist = Math.sqrt(d2);
        const g = (k * ts) / (dist * (dist > MIN_DIST ? dist : MIN_DIST));
        vx -= dx * g;
        vy -= dy * g;
      }
      vx *= f;
      vy *= f;
      x += vx * ts;
      y += vy * ts;
      if (x < 0 || x >= size) x = wrap(x, size);
      if (y < 0 || y >= size) y = wrap(y, size);
      s[o] = x;
      s[o + 1] = y;
      s[o + 2] = vx;
      s[o + 3] = vy;
      if ((i & 15) === 0) {
        sampled++;
        speedSum += Math.sqrt(vx * vx + vy * vy);
        if (d2 < r2) near++;
      }
    }
    return { meanSpeed: sampled ? speedSum / sampled : 0, near, sampled };
  }
}

/** Position of the autopilot attractor at time t seconds: a slow Lissajous curve through the world. */
export function autopilot(t: number, size = WORLD): [number, number] {
  return [size / 2 + 0.32 * size * Math.sin(0.55 * t), size / 2 + 0.3 * size * Math.sin(0.83 * t + 1.1)];
}
