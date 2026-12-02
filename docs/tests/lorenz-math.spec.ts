/** Numerical checks of the Lorenz explorer's integrator against known values (no browser needed). */
import { expect, test } from '@playwright/test';
import {
  CLASSIC,
  LorenzSim,
  divergence,
  equilibria,
  hopfRho,
  integrate,
  rk4Step,
} from '../src/islands/explorers/lorenz-attractor/lorenz';

test.describe('Lorenz RK4', () => {
  test('matches a reference solution at t = 1 from (1, 1, 1)', () => {
    // Reference: classical RK4 with h = 1e-5 (error ~1e-16), classic parameters.
    const reference = [-9.378570010925012, -8.357033788426817, 29.362325337363128];
    const got = integrate([1, 1, 1], CLASSIC, 0.001, 1000);
    for (let i = 0; i < 3; i++) expect(got[i]!).toBeCloseTo(reference[i]!, 8);
  });

  test('a single step of size 0.01 from (1, 1, 1) gives the hand-checked value', () => {
    const [x, y, z] = integrate([1, 1, 1], CLASSIC, 0.01, 1);
    expect(x).toBeCloseTo(1.0125671910736112, 12);
    expect(y).toBeCloseTo(1.2599177989452743, 12);
    expect(z).toBeCloseTo(0.9848909717916053, 12);
  });

  test('has fourth-order convergence: halving the step divides the error by about 16', () => {
    const exact = integrate([1, 1, 1], CLASSIC, 1e-4, 5000); // t = 0.5
    const err = (h: number) => {
      const p = integrate([1, 1, 1], CLASSIC, h, Math.round(0.5 / h));
      return Math.hypot(p[0] - exact[0], p[1] - exact[1], p[2] - exact[2]);
    };
    const ratio = err(0.01) / err(0.005);
    expect(ratio).toBeGreaterThan(12);
    expect(ratio).toBeLessThan(20);
  });

  test('on the z axis one step multiplies z by the degree-4 Taylor polynomial of exp(-beta h)', () => {
    const h = 0.05;
    const s = Float64Array.from([0, 0, 3]);
    rk4Step(s, 0, CLASSIC.sigma, CLASSIC.rho, CLASSIC.beta, h);
    const a = CLASSIC.beta * h;
    const taylor = 1 - a + (a * a) / 2 - (a * a * a) / 6 + (a * a * a * a) / 24;
    expect(s[0]).toBe(0);
    expect(s[1]).toBe(0);
    expect(s[2]! / 3).toBeCloseTo(taylor, 14);
  });

  test('keeps the mirror symmetry (x, y, z) -> (-x, -y, z) exactly', () => {
    const a = integrate([3, -2, 7], CLASSIC, 0.01, 800);
    const b = integrate([-3, 2, 7], CLASSIC, 0.01, 800);
    expect(b[0]).toBe(-a[0]);
    expect(b[1]).toBe(-a[1]);
    expect(b[2]).toBe(a[2]);
  });

  test('the off-origin equilibria are fixed points and the divergence is -(sigma + 1 + beta)', () => {
    for (const eq of equilibria(CLASSIC)!) {
      const p = integrate(eq as [number, number, number], CLASSIC, 0.01, 200);
      for (let i = 0; i < 3; i++) expect(p[i]!).toBeCloseTo(eq[i]!, 10);
    }
    expect(divergence(CLASSIC)).toBeCloseTo(-13.6667, 4);
    expect(equilibria({ ...CLASSIC, rho: 0.5 })).toBeNull();
  });

  test('the Hopf threshold is 24.74 for the classic parameters', () => {
    expect(hopfRho(CLASSIC)).toBeCloseTo(24.7368, 3);
  });
});

test.describe('Lorenz simulation', () => {
  const settings = { params: CLASSIC, dt: 0.01, count: 4, spread: 0.001, start: [1, 1, 1] as const };

  test('trajectories started 0.001 apart separate exponentially, at a rate of the order of the Lyapunov exponent', () => {
    const sim = new LorenzSim(settings);
    sim.advance(2000, CLASSIC, 0.01);
    const history = sim.history;
    // Mean slope of ln(d) between t = 5 and t = 16. d is the distance of the closest pair of four,
    // which grows more slowly than a typical pair (about 0.9), so the bounds are generous.
    const a = history.find((h) => h.t >= 5)!;
    const b = history.find((h) => h.t >= 16)!;
    const slope = (Math.log(b.d) - Math.log(a.d)) / (b.t - a.t);
    expect(slope).toBeGreaterThan(0.35);
    expect(slope).toBeLessThan(1.3);
    expect(sim.closestPair().distance).toBeGreaterThan(0.001);
  });

  test('a stable periodic window keeps neighbouring trajectories together', () => {
    const periodic = { ...CLASSIC, rho: 100.5 };
    const sim = new LorenzSim({ ...settings, params: periodic });
    sim.advance(30000, periodic, 0.01); // 300 time units
    expect(sim.closestPair().distance).toBeLessThan(0.2);
  });

  test('transient chaos ends at a wing centre', () => {
    const transient = { ...CLASSIC, rho: 21 };
    const sim = new LorenzSim({ ...settings, params: transient, spread: 0.01 });
    sim.advance(25000, transient, 0.01); // 250 time units
    const eq = equilibria(transient)!;
    const ends = [0, 1, 2, 3].map((i) => [sim.state[i * 3]!, sim.state[i * 3 + 1]!, sim.state[i * 3 + 2]!]);
    for (const p of ends) {
      const near = eq.some((e) => Math.hypot(p[0]! - e[0], p[1]! - e[1], p[2]! - e[2]) < 1e-3);
      expect(near).toBe(true);
    }
  });

  test('reset restores the start and clears the trail and history', () => {
    const sim = new LorenzSim(settings);
    sim.advance(500, CLASSIC, 0.01);
    sim.reset(settings);
    expect(sim.time).toBe(0);
    expect(sim.stored).toBe(1);
    expect(sim.history).toHaveLength(0);
    expect(sim.state[0]).toBe(1);
  });
});
