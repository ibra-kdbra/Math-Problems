/** The hero's Lorenz flow checked against known values (no browser needed). */
import { expect, test } from '@playwright/test';
import { BETA, ParticleCloud, RHO_MAX, RHO_MIN, SIGMA, lorenzField, midpoint, rhoAt } from '../src/islands/home/attractor';

test.describe('hero Lorenz flow', () => {
  test('the field has the classical values', () => {
    expect(lorenzField(1, 1, 1, 28)).toEqual([0, 26, 1 - 8 / 3]);
    expect(lorenzField(0, 0, 5, 28)).toEqual([0, 0, -5 * BETA]);
  });

  test('the wing centres are equilibria and stay put', () => {
    const rho = 28;
    const c = Math.sqrt(BETA * (rho - 1));
    for (const s of [1, -1]) {
      const f = lorenzField(s * c, s * c, rho - 1, rho);
      for (const v of f) expect(Math.abs(v)).toBeLessThan(1e-12);
      const next = midpoint(s * c, s * c, rho - 1, 0.01, rho);
      expect(next[0]).toBeCloseTo(s * c, 10);
      expect(next[2]).toBeCloseTo(rho - 1, 10);
    }
    expect(SIGMA).toBe(10);
  });

  test('the midpoint rule is second order: halving h divides the error by about 4', () => {
    const run = (h: number) => {
      let p: [number, number, number] = [1, 1, 1];
      for (let i = 0; i < Math.round(0.5 / h); i++) p = midpoint(p[0], p[1], p[2], h, 28);
      return p;
    };
    const exact = run(1e-4);
    const err = (h: number) => {
      const p = run(h);
      return Math.hypot(p[0] - exact[0], p[1] - exact[1], p[2] - exact[2]);
    };
    const ratio = err(0.01) / err(0.005);
    expect(ratio).toBeGreaterThan(3.4);
    expect(ratio).toBeLessThan(4.6);
  });

  test('ParticleCloud.step agrees with the double-precision reference', () => {
    const cloud = new ParticleCloud(1, 3);
    let p: [number, number, number] = [cloud.pos[0]!, cloud.pos[1]!, cloud.pos[2]!];
    for (let i = 0; i < 100; i++) p = midpoint(p[0], p[1], p[2], 0.005, 28);
    cloud.step(0.005, 28, 100);
    expect(cloud.pos[0]).toBeCloseTo(p[0], 2);
    expect(cloud.pos[1]).toBeCloseTo(p[1], 2);
    expect(cloud.pos[2]).toBeCloseTo(p[2], 2);
  });

  test('every particle ends up on the attractor: bounded, with both wings populated', () => {
    const cloud = new ParticleCloud(800, 11);
    cloud.step(0.0085, 28, 600);
    let left = 0;
    let right = 0;
    for (let i = 0; i < cloud.count; i++) {
      const [x, y, z] = [cloud.pos[i * 3]!, cloud.pos[i * 3 + 1]!, cloud.pos[i * 3 + 2]!];
      expect(Math.abs(x)).toBeLessThan(30);
      expect(Math.abs(y)).toBeLessThan(40);
      expect(z).toBeGreaterThan(-1);
      expect(z).toBeLessThan(60);
      if (x < 0) left++;
      else right++;
    }
    expect(left).toBeGreaterThan(200);
    expect(right).toBeGreaterThan(200);
  });

  test('rho drifts inside the chaotic window and is the same on every visit', () => {
    let lo = Infinity;
    let hi = -Infinity;
    for (let t = 0; t < 600; t += 0.5) {
      lo = Math.min(lo, rhoAt(t));
      hi = Math.max(hi, rhoAt(t));
    }
    expect(lo).toBeGreaterThanOrEqual(RHO_MIN);
    expect(hi).toBeLessThanOrEqual(RHO_MAX);
    expect(hi - lo).toBeGreaterThan(7);
    expect(rhoAt(12.5)).toBe(rhoAt(12.5));
  });
});
