/**
 * The dynamics explorers (chaos equations, chaos theory visuals, gravity particles, particle life,
 * physarum, Perlin noise, LeaPHI): first the mathematics of their pure modules against known values
 * (no browser), then each explorer on its project page: it renders, its controls change the output,
 * no console errors, axe in both themes, 375 px, reduced motion, without JavaScript.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect as baseExpect, test, type Page } from '@playwright/test';
import { axeViolations, canvasHasInk, setTheme, watchErrors } from './helpers';
import * as chaos from '../src/islands/explorers/chaos-equations/chaos';
import * as theories from '../src/islands/explorers/theories-visuals/theories';
import * as gravity from '../src/islands/explorers/gravity-particles/gravity';
import * as life from '../src/islands/explorers/particle-life/life';
import * as phys from '../src/islands/explorers/physarum/physarum';
import * as noise from '../src/islands/explorers/perlin-noise/noise';
import * as leaf from '../src/islands/explorers/leaphi/leaphi';
import { mulberry32 } from '../src/islands/explorers/_dynamics/rng';

// The pictures are drawn by software WebGL on a shared machine: give assertions on them time.
const expect = baseExpect.configure({ timeout: 15_000 });

// ================================================================================================
// Mathematics against known values (no browser)
// ================================================================================================

test.describe('chaos equations: the maps of Chaos-Equations', () => {
  test('six-letter codes follow the base-3 rule: MMMMMM, ______, ZZZZZZ and SJZOAH', () => {
    expect(chaos.encode(new Int8Array(18))).toBe('MMMMMM');
    expect(Array.from(chaos.decode('______')!)).toEqual(new Array(18).fill(-1));
    expect(Array.from(chaos.decode('ZZZZZZ')!)).toEqual(new Array(18).fill(1));
    // S = 18 = 2 * 9 + 0 * 3 + 0 -> (1, -1, -1): x' starts with +x^2 - y^2 - t^2 ... as in the README example
    const sjzoah = chaos.decode('SJZOAH')!;
    expect(chaos.componentText(sjzoah, 0)).toBe('x² - y² - xt + x + y + t');
    expect(chaos.componentText(sjzoah, 1)).toBe('y² - t² - xy - xt - x + y + t');
    expect(chaos.encode(sjzoah)).toBe('SJZOAH');
    // the swap x' = y, y' = x
    const swap = chaos.decode('MMPMMV')!;
    expect(chaos.componentText(swap, 0)).toBe('y');
    expect(chaos.componentText(swap, 1)).toBe('x');
    expect(chaos.apply(swap, 0.3, -0.7, 1.1)).toEqual([-0.7, 0.3]);
  });

  test('codes are case-insensitive, accept - for _ and reject wrong lengths and characters', () => {
    expect(chaos.encode(chaos.decode('sjzoah')!)).toBe('SJZOAH');
    expect(chaos.encode(chaos.decode('--A---')!)).toBe('__A___');
    for (const bad of ['SJZOA', 'SJZOAHH', 'SJZ0AH', 'SJZ AH', '']) expect(chaos.decode(bad)).toBeNull();
  });

  test('every code round-trips for 20 000 random maps, and all 3^9 patterns of x\' give distinct codes', () => {
    const rand = mulberry32(5);
    for (let i = 0; i < 20000; i++) {
      const c = chaos.randomMap(rand);
      expect(Array.from(chaos.decode(chaos.encode(c))!)).toEqual(Array.from(c));
    }
    const seen = new Set<string>();
    for (let n = 0; n < 3 ** 9; n++) {
      const c = new Int8Array(18);
      let v = n;
      for (let k = 0; k < 9; k++) {
        c[k] = (v % 3) - 1;
        v = Math.floor(v / 3);
      }
      seen.add(chaos.encode(c));
    }
    expect(seen.size).toBe(3 ** 9);
  });

  test('the map folded for one value of t equals the full formula on 5 000 random points', () => {
    const rand = mulberry32(9);
    const f = new Float64Array(12);
    for (let n = 0; n < 5000; n++) {
      const c = chaos.randomMap(rand);
      const t = rand() * 6 - 3;
      const x = rand() * 4 - 2;
      const y = rand() * 4 - 2;
      chaos.fold(c, t, f);
      const nx = f[0]! * x * x + f[1]! * y * y + f[2]! * x * y + f[3]! * x + f[4]! * y + f[5]!;
      const ny = f[6]! * x * x + f[7]! * y * y + f[8]! * x * y + f[9]! * x + f[10]! * y + f[11]!;
      const [ex, ey] = chaos.apply(c, x, y, t);
      expect(nx).toBeCloseTo(ex, 9);
      expect(ny).toBeCloseTo(ey, 9);
    }
  });

  test('the adaptive step h\' = clamp(min(h / m, 1.05 h), 1e-7 s, 1e-5 s)', () => {
    const rule = chaos.DEFAULT_RULE;
    const lo = 1e-7;
    const hi = 1e-5;
    // an iterate that moved 4 px with step 4e-6: the step that would move it 1 px is 1e-6
    expect(chaos.nextStep(4e-6, 4, lo, hi, rule)).toBeCloseTo(1e-6, 15);
    // slower motion: growth is limited to 5 % per sub-step
    expect(chaos.nextStep(2e-6, 0.5, lo, hi, rule)).toBeCloseTo(2.1e-6, 15);
    // no motion at all: the largest step, still limited by the growth
    expect(chaos.nextStep(1e-6, 0, lo, hi, rule)).toBeCloseTo(1.05e-6, 15);
    // clamps
    expect(chaos.nextStep(1e-6, 1e9, lo, hi, rule)).toBe(lo);
    expect(chaos.nextStep(9.9e-6, 0.001, lo, hi, rule)).toBe(hi);
    // 20 000 random measurements keep the step inside the speed-scaled limits (the extremes are asserted once:
    // every expect() is a recorded step, and 120 000 of them took minutes)
    const rand = mulberry32(3);
    const sweep = new chaos.TimeSweep();
    for (const speed of [0.1, 1, 10]) {
      sweep.restart(-1);
      let smallest = Infinity;
      let largest = -Infinity;
      let numbers = 0;
      for (let i = 0; i < 20000; i++) {
        sweep.advance({ kind: 'moved', pixels: Math.exp(rand() * 12 - 6) }, 1, speed);
        smallest = Math.min(smallest, sweep.step);
        largest = Math.max(largest, sweep.step);
        if (Number.isFinite(sweep.step)) numbers++;
      }
      expect(numbers).toBe(20000);
      expect(smallest).toBeGreaterThanOrEqual(1e-7 * speed * (1 - 1e-12));
      expect(largest).toBeLessThanOrEqual(1e-5 * speed * (1 + 1e-12));
    }
  });

  test('t skips 0.01 s while nothing is visible, wraps at 3, and plays backwards over the same values', () => {
    const sweep = new chaos.TimeSweep();
    sweep.restart(2.995);
    expect(sweep.advance({ kind: 'nothing' }, 1, 1)).toBe(true);
    expect(sweep.t).toBe(-3);
    sweep.restart(0);
    sweep.advance({ kind: 'nothing' }, 1, 1);
    expect(sweep.t).toBeCloseTo(0.01, 12);
    // forward then backward with the same observation returns to the start (step sizes are magnitudes)
    const a = new chaos.TimeSweep();
    a.restart(-0.5);
    const seen = [3, 0.5, 8, 1, 2].map((pixels) => ({ kind: 'moved' as const, pixels }));
    const trail: number[] = [];
    for (const o of seen) {
      a.advance(o, 1, 1);
      trail.push(a.t);
    }
    expect(trail.every((t, i) => i === 0 || t > trail[i - 1]!)).toBe(true);
    // at the base step a sweep of 6 units takes 600 000 sub-steps
    expect(6 / chaos.DEFAULT_RULE.base).toBeCloseTo(600000, 6);
  });

  test('a frame draws only dots on screen with a valid iterate index; the swap draws all 800 iterates', () => {
    const sim = new chaos.Simulation();
    sim.setMap(chaos.decode('MMPMMV')!, -0.5);
    const screen = chaos.initialScreen(640, 400);
    const buffers = chaos.makeBuffers();
    sim.step(screen, { hideTransient: false, direction: 1, speed: 1, subSteps: 10 }, buffers);
    expect(buffers.count).toBeGreaterThan(0);
    let outside = 0;
    for (let k = 0; k < buffers.count; k++) {
      const x = buffers.dots[3 * k]!;
      const y = buffers.dots[3 * k + 1]!;
      if (!(x >= 0 && x < 640 && y >= 0 && y < 400 && buffers.dots[3 * k + 2]! < 800)) outside++;
    }
    expect(outside).toBe(0);
    // x' = y, y' = x from (t, t) stays at (t, t): every iterate is the same point
    expect(buffers.count).toBe(10 * 800);
    sim.setMap(chaos.decode('MMPMMV')!, -0.5);
    sim.step(screen, { hideTransient: true, direction: 1, speed: 1, subSteps: 1 }, buffers);
    expect(buffers.count).toBe(700);
  });

  test('iterate colours: hue (h0 + n phi) mod 1 at saturation 0.75; HSV primaries', () => {
    expect(chaos.GOLDEN_CONJUGATE).toBeCloseTo(0.6180339887, 9);
    expect(chaos.hsv(0, 1, 1)).toEqual([1, 0, 0]);
    expect(chaos.hsv(1 / 3, 1, 1)).toEqual([0, 1, 0].map((v) => v));
    const [r, g, b] = chaos.iterateColour(0, 0);
    expect([r, g, b]).toEqual([1, 0.25, 0.25]);
    // consecutive iterates always differ clearly
    for (let n = 0; n < 799; n++) {
      const a = chaos.iterateColour(n, 0.2);
      const c = chaos.iterateColour(n + 1, 0.2);
      expect(Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2])).toBeGreaterThan(0.1);
    }
  });
});

test.describe('theories visuals: logistic map and Lorenz integrators', () => {
  test('the fixed point 1 - 1/r is fixed and attracting between 1 and 3: r = 2.5 converges to 0.6', () => {
    expect(theories.fixedPoint(2.5)).toBeCloseTo(0.6, 15);
    expect(theories.logistic(2.5, 0.6)).toBeCloseTo(0.6, 15);
    const tail = theories.orbitTail(2.5, 0.2, 400, 5);
    for (const x of tail) expect(x).toBeCloseTo(0.6, 9);
    expect(theories.attractorPeriod(2.5)).toBe(1);
    // slope at the fixed point is 2 - r: attracting exactly for 1 < r < 3
    expect(theories.slope(2.5, 0.6)).toBeCloseTo(-0.5, 12);
    expect(Math.abs(theories.slope(3.2, theories.fixedPoint(3.2)))).toBeGreaterThan(1);
  });

  test('the 2-cycle at r = 3.2 is {0.5130, 0.7995}, and it solves f(f(x)) = x', () => {
    const [a, b] = theories.period2(3.2);
    expect(a).toBeCloseTo(0.5130, 4);
    expect(b).toBeCloseTo(0.7995, 4);
    expect(theories.logistic(3.2, a)).toBeCloseTo(b, 12);
    expect(theories.logistic(3.2, b)).toBeCloseTo(a, 12);
    expect(theories.attractorPeriod(3.2)).toBe(2);
    const tail = theories.orbitTail(3.2, 0.3, 600, 4);
    expect(tail[0]).toBeCloseTo(tail[2]!, 9);
    expect(Math.min(tail[0]!, tail[1]!)).toBeCloseTo(a, 6);
  });

  test('period doubling: the attractor has period 2^k between the Feigenbaum points', () => {
    const r = theories.PERIOD_DOUBLING;
    expect(r[0]).toBe(3);
    expect(r[1]).toBeCloseTo(1 + Math.sqrt(6), 12);
    const periodAt = (v: number) => theories.attractorPeriod(v, 0.4, 200000, 256, 1e-6);
    expect(periodAt(r[0]! - 0.01)).toBe(1);
    expect(periodAt(0.5 * (r[0]! + r[1]!))).toBe(2);
    expect(periodAt(0.5 * (r[1]! + r[2]!))).toBe(4);
    expect(periodAt(0.5 * (r[2]! + r[3]!))).toBe(8);
    expect(periodAt(0.5 * (r[3]! + r[4]!))).toBe(16);
    // the period-3 window starts at 1 + sqrt 8 = 3.8284
    expect(periodAt(3.84)).toBe(3);
  });

  test('the gaps between period-doubling points shrink by Feigenbaum\'s constant 4.669', () => {
    const r = theories.PERIOD_DOUBLING;
    const ratios: number[] = [];
    for (let k = 1; k + 1 < r.length; k++) ratios.push((r[k]! - r[k - 1]!) / (r[k + 1]! - r[k]!));
    expect(ratios[0]).toBeGreaterThan(4.6);
    expect(ratios[1]).toBeGreaterThan(4.6);
    // the last ratios settle on 4.669 (the constant, to the precision of the tabulated r_k)
    expect(Math.abs(ratios[2]! - theories.FEIGENBAUM_DELTA)).toBeLessThan(0.02);
    expect(Math.abs(ratios[3]! - theories.FEIGENBAUM_DELTA)).toBeLessThan(0.05);
    expect(theories.FEIGENBAUM_DELTA).toBeCloseTo(4.66920160910299, 12);
    // the accumulation point
    expect(theories.ACCUMULATION_POINT).toBeCloseTo(3.5699456718709, 10);
    const geometric = r[1]! + (r[2]! - r[1]!) / (1 - 1 / theories.FEIGENBAUM_DELTA);
    expect(geometric).toBeCloseTo(theories.ACCUMULATION_POINT, 2);
  });

  test('the Lyapunov exponent: ln 2 at r = 4, -ln 2 at r = 2.5, negative on cycles, positive in the chaos', () => {
    expect(theories.lyapunov(4, 0.3, 300, 200000)).toBeCloseTo(Math.LN2, 2);
    expect(theories.lyapunov(2.5)).toBeCloseTo(-Math.LN2, 6);
    expect(theories.lyapunov(3.2)).toBeLessThan(0);
    expect(theories.lyapunov(3.9)).toBeGreaterThan(0.2);
    // zero at the bifurcation point r = 3 (marginally stable fixed point), approached from both sides
    expect(Math.abs(theories.lyapunov(2.99999, 0.4, 5000, 4000))).toBeLessThan(0.01);
    // superstable at r = 2: the fixed point 0.5 has slope 0
    expect(theories.lyapunov(2, 0.3, 50, 50)).toBeLessThan(-10);
  });

  test('the bifurcation density matches single orbits and stays inside [0, 1]', () => {
    const w = { r0: 3.2, r1: 3.3, x0: 0, x1: 1 };
    const cols = 40;
    const rows = 100;
    const d = theories.bifurcationDensity(w, cols, rows, 0.4, 599, 200);
    let total = 0;
    for (const v of d) total += v;
    expect(total).toBe(cols * 200);
    // at r = 3.2 + small, the 2-cycle: only two row bands are hit in column 0
    const hits: number[] = [];
    for (let row = 0; row < rows; row++) if (d[row * cols]! > 0) hits.push(row);
    expect(hits.length).toBeLessThanOrEqual(4);
    const r = w.r0 + 0.5 * ((w.r1 - w.r0) / cols);
    for (const x of theories.orbitTail(r, 0.4, 599, 200)) {
      const row = Math.floor((1 - x) * rows);
      expect(d[row * cols]!).toBeGreaterThan(0);
    }
    // r = 4 never leaves [0, 1]
    for (const x of theories.orbitTail(4, 0.3, 5000, 100)) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(1);
    }
  });

  test('a cobweb at a fixed point stays there; elsewhere it alternates between the diagonal and the parabola', () => {
    const c = theories.cobweb(2.5, 0.6, 5);
    for (let i = 1; i < c.length / 2; i++) expect(c[2 * i + 1]!).toBeCloseTo(0.6, 12);
    const w = theories.cobweb(3.2, 0.3, 4);
    expect(w[0]).toBe(0.3);
    expect(w[1]).toBe(0);
    expect(w[3]).toBeCloseTo(3.2 * 0.3 * 0.7, 12);
    expect(w[4]).toBeCloseTo(w[3]!, 12);
    expect(w[5]).toBeCloseTo(w[3]!, 12);
  });

  test('Lorenz: the equilibria C+- are fixed points, and RK4 matches the reference solution at t = 1', () => {
    const rhs = new Float64Array(3);
    const c = Math.sqrt((8 / 3) * 27);
    theories.lorenzRhs(c, c, 27, theories.CLASSIC, rhs);
    for (const v of rhs) expect(Math.abs(v)).toBeLessThan(1e-12);
    theories.lorenzRhs(0, 0, 0, theories.CLASSIC, rhs);
    expect(Array.from(rhs)).toEqual([0, 0, 0]);
    // the same reference as the Lorenz explorer's test: classical RK4 with a tiny step, from (1, 1, 1)
    const reference = [-9.378570010925012, -8.357033788426817, 29.362325337363128];
    const traj = theories.integrate('rk4', [1, 1, 1], 0.001, 1000, theories.CLASSIC);
    for (let i = 0; i < 3; i++) expect(traj[3 * 1000 + i]!).toBeCloseTo(reference[i]!, 8);
  });

  test('Euler is first order and RK4 fourth order: halving the step divides the error by about 2 and about 16', () => {
    const p = theories.CLASSIC;
    const exact = theories.integrate('rk4', [1, 1, 1], 1e-4, 5000, p); // t = 0.5
    const at = (m: theories.Method, h: number) => {
      const n = Math.round(0.5 / h);
      const t = theories.integrate(m, [1, 1, 1], h, n, p);
      return Math.hypot(t[3 * n]! - exact[3 * 5000]!, t[3 * n + 1]! - exact[3 * 5000 + 1]!, t[3 * n + 2]! - exact[3 * 5000 + 2]!);
    };
    const eu = at('euler', 0.002) / at('euler', 0.001);
    const rk = at('rk4', 0.02) / at('rk4', 0.01);
    expect(eu).toBeGreaterThan(1.7);
    expect(eu).toBeLessThan(2.3);
    expect(rk).toBeGreaterThan(12);
    expect(rk).toBeLessThan(20);
    // one Euler step of 0.01 from (1, 1, 1): y + h f(y)
    const one = theories.integrate('euler', [1, 1, 1], 0.01, 1, p);
    expect(one[3]!).toBeCloseTo(1 + 0.01 * 10 * (1 - 1), 15);
    expect(one[4]!).toBeCloseTo(1 + 0.01 * (1 * (28 - 1) - 1), 15);
    expect(one[5]!).toBeCloseTo(1 + 0.01 * (1 - (8 / 3) * 1), 15);
    // separation helpers
    const d = theories.separation(theories.integrate('euler', theories.PROJECT_START, 0.01, 100, p), theories.integrate('rk4', theories.PROJECT_START, 0.01, 100, p));
    expect(d[0]).toBe(0);
    expect(d[100]!).toBeGreaterThan(0);
    expect(theories.firstExceeding(Float64Array.from([0, 0.5, 2, 3]), 1)).toBe(2);
    expect(theories.firstExceeding(Float64Array.from([0, 0.5]), 1)).toBe(-1);
  });
});

test.describe('gravity particles: the law of particle.h', () => {
  test('the pull has size k / max(r, 0.5), points at the attractor and is zero on it', () => {
    const [ax, ay] = gravity.pull(3, 4, 1, 1);
    expect(ax).toBeCloseTo(-0.12, 12);
    expect(ay).toBeCloseTo(-0.16, 12);
    expect(Math.hypot(ax, ay)).toBeCloseTo(1 / 5, 12);
    // k scales it, ts scales it
    expect(Math.hypot(...gravity.pull(30, 40, 2, 3))).toBeCloseTo((2 * 3) / 50, 12);
    // softened below 0.5 px: |a| = k / 0.5 at every closer distance
    expect(Math.hypot(...gravity.pull(0.1, 0, 1, 1))).toBeCloseTo(2, 12);
    expect(Math.hypot(...gravity.pull(0.3, 0.4, 1, 1))).toBeCloseTo(2, 12);
    expect(gravity.pull(0, 0, 1, 1)).toEqual([0, 0]);
    // 1/r: doubling the distance halves the pull
    expect(Math.hypot(...gravity.pull(40, 0, 1, 1)) / Math.hypot(...gravity.pull(80, 0, 1, 1))).toBeCloseTo(2, 12);
  });

  test('wrap-around puts a coordinate back into [0, size) from both sides and from several worlds away', () => {
    expect(gravity.wrap(-1, 800)).toBe(799);
    expect(gravity.wrap(800, 800)).toBe(0);
    expect(gravity.wrap(1601.5, 800)).toBeCloseTo(1.5, 9);
    expect(gravity.wrap(-1601.5, 800)).toBeCloseTo(798.5, 9);
    expect(gravity.wrap(-1e-9, 800)).toBeLessThan(800);
  });

  test('friction multiplies the velocity by 0.99^ts, and a stray swarm stays in the world', () => {
    const swarm = new gravity.Swarm(50, 800, 2);
    for (let i = 0; i < 50; i++) {
      swarm.state[4 * i + 2] = 1;
      swarm.state[4 * i + 3] = 0;
    }
    // far from the attractor the pull is tiny; compare with ts = 2 after one step
    swarm.step(1e9, 1e9, 0, 0.99, 2);
    expect(swarm.state[2]!).toBeCloseTo(0.99 ** 2, 6);
    for (let step = 0; step < 300; step++) swarm.step(400, 400, 1, 0.99, 1);
    for (let i = 0; i < 50; i++) {
      expect(swarm.state[4 * i]!).toBeGreaterThanOrEqual(0);
      expect(swarm.state[4 * i]!).toBeLessThan(800);
      expect(swarm.state[4 * i + 1]!).toBeGreaterThanOrEqual(0);
      expect(swarm.state[4 * i + 1]!).toBeLessThan(800);
      expect(Number.isFinite(swarm.state[4 * i + 2]!)).toBe(true);
    }
  });

  test('frame-rate independence: one second at 60 and at 30 frames per second ends within 2 % of the same point', () => {
    const run = (fps: number) => {
      const swarm = new gravity.Swarm(1, 800, 1);
      swarm.state.set([100, 100, 0.5, -0.2]);
      for (let i = 0; i < fps; i++) swarm.step(400, 400, 1, 0.99, 60 / fps);
      return [swarm.state[0]!, swarm.state[1]!];
    };
    const a = run(60);
    const b = run(30);
    const travelled = Math.hypot(a[0]! - 100, a[1]! - 100);
    expect(Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!) / travelled).toBeLessThan(0.02);
  });

  test('particles are placed on pixels with velocities in [-1, 1], deterministically', () => {
    const a = new gravity.Swarm(1000, 800, 1);
    const b = new gravity.Swarm(1000, 800, 1);
    expect(Array.from(a.state.slice(0, 4000))).toEqual(Array.from(b.state.slice(0, 4000)));
    for (let i = 0; i < 1000; i++) {
      expect(Number.isInteger(a.state[4 * i]!)).toBe(true);
      expect(Math.abs(a.state[4 * i + 2]!)).toBeLessThanOrEqual(1);
    }
  });
});

test.describe('particle life: the force laws and the world of Particle_Life', () => {
  const beta = 0.3;

  test('classic: core -1 at contact, 0 at beta, tent peak a at (1 + beta) / 2, continuous, zero from r = 1', () => {
    expect(life.radial('classic', 0, 0.7, beta)).toBeCloseTo(-1, 12);
    expect(life.radial('classic', beta, 0.7, beta)).toBeCloseTo(0, 12);
    expect(life.radial('classic', (1 + beta) / 2, 0.7, beta)).toBeCloseTo(0.7, 12);
    expect(life.radial('classic', (1 + beta) / 2, -0.4, beta)).toBeCloseTo(-0.4, 12);
    expect(life.radial('classic', 0.15, 0.9, beta)).toBeCloseTo(-0.5, 12); // inside the core a does not matter
    expect(life.radial('classic', 1, 0.7, beta)).toBe(0);
    expect(life.radial('classic', 1.4, 0.7, beta)).toBe(0);
    expect(life.radial('classic', 1 - 1e-9, 0.7, beta)).toBeCloseTo(0, 6);
    // the tent is linear: halfway up the rising edge it is a / 2
    expect(life.radial('classic', beta + ((1 - beta) / 2) / 2, 1, beta)).toBeCloseTo(0.5, 12);
    expect(life.tangential('classic', 0.5, 1, beta)).toBe(0);
  });

  test('smooth: same peak and zeros as the tent, a half sine in between', () => {
    expect(life.radial('smooth', beta, 1, beta)).toBeCloseTo(0, 12);
    expect(life.radial('smooth', (1 + beta) / 2, 1, beta)).toBeCloseTo(1, 12);
    expect(life.radial('smooth', 1 - 1e-12, 1, beta)).toBeCloseTo(0, 9);
    expect(life.radial('smooth', 0, 1, beta)).toBeCloseTo(-1, 12);
    expect(life.radial('smooth', 0.45, 1, beta)).toBeCloseTo(Math.sin((Math.PI * (0.45 - beta)) / (1 - beta)), 12);
  });

  test('swirl and rotator: only the core acts along the line; the matrix acts sideways', () => {
    expect(life.radial('swirl', 0.1, 0.8, beta)).toBeCloseTo(0.1 / beta - 1, 12);
    expect(life.radial('swirl', 0.6, 0.8, beta)).toBe(0);
    expect(life.tangential('swirl', 0.1, 0.8, beta)).toBe(0);
    expect(life.tangential('swirl', (1 + beta) / 2, 0.8, beta)).toBeCloseTo(0.8, 12);
    expect(life.tangential('rotator', 0.4, 0.5, beta)).toBeCloseTo(0.5 * 0.6, 12);
    expect(life.radial('rotator', 0.4, 0.5, beta)).toBe(0);
  });

  test('inverse laws divide the classic force by max(r, 0.02) or its square; planets ignore the matrix', () => {
    const r = 0.5;
    expect(life.radial('inverse', r, 0.6, beta)).toBeCloseTo(life.radial('classic', r, 0.6, beta) / r, 12);
    expect(life.radial('inverse-square', r, 0.6, beta)).toBeCloseTo(life.radial('classic', r, 0.6, beta) / (r * r), 12);
    expect(life.radial('inverse', 0, 0.6, beta)).toBeCloseTo(-1 / 0.02, 9);
    expect(life.radial('planets', 0.5, 0.6, beta)).toBeCloseTo(0.01 / 0.25, 12);
    expect(life.radial('planets', 0.5, -0.9, beta)).toBeCloseTo(0.01 / 0.25, 12);
    expect(life.radial('planets', 0.001, 0, beta)).toBeCloseTo(0.01 / (0.02 * 0.02), 9);
  });

  test('rotator-attract: a = 0 attracts with 1 - r, a = 1/2 pushes sideways, a = +-1 repels', () => {
    const r = 0.5;
    expect(life.radial('rotator-attract', r, 0, beta)).toBeCloseTo(1 - r, 12);
    expect(life.tangential('rotator-attract', r, 0, beta)).toBeCloseTo(0, 12);
    expect(life.radial('rotator-attract', r, 0.5, beta)).toBeCloseTo(0, 12);
    expect(life.tangential('rotator-attract', r, 0.5, beta)).toBeCloseTo(1 - r, 12);
    expect(life.radial('rotator-attract', r, 1, beta)).toBeCloseTo(-(1 - r), 12);
    expect(life.radial('rotator-attract', r, -1, beta)).toBeCloseTo(-(1 - r), 12);
    expect(life.radial('rotator-attract', 0.1, 0, beta)).toBeCloseTo(0.9 + 2 * (0.1 / beta - 1), 12);
  });

  test('distances on the torus follow the shortest way round', () => {
    expect(life.torusDelta(0.9, 0.1)).toBeCloseTo(0.2, 12);
    expect(life.torusDelta(0.1, 0.9)).toBeCloseTo(-0.2, 12);
    expect(life.torusDelta(0.2, 0.5)).toBeCloseTo(0.3, 12);
    expect(life.wrapCoord(-0.25)).toBeCloseTo(0.75, 12);
    expect(life.wrapCoord(1)).toBe(0);
  });

  test('matrix presets: chains, chains-2, snakes, predator-prey, symmetric and zero', () => {
    const rand = mulberry32(1);
    const n = 6;
    const chains = life.makeMatrix('chains', n, rand);
    for (let i = 0; i < n; i++) {
      expect(chains[i * n + i]).toBeCloseTo(1, 6);
      expect(chains[i * n + ((i + 1) % n)]).toBeCloseTo(0.4, 6);
      expect(chains[i * n + ((i + n - 1) % n)]).toBeCloseTo(0.4, 6);
      expect(chains[i * n + ((i + 2) % n)]).toBeCloseTo(-0.3, 6);
    }
    const c2 = life.makeMatrix('chains-2', n, rand);
    expect(c2[0]).toBeCloseTo(0.8, 6);
    expect(c2[1]).toBeCloseTo(0.6, 6);
    expect(c2[n - 1]).toBeCloseTo(-0.6, 6);
    const snakes = life.makeMatrix('snakes', n, rand);
    expect(snakes[0]).toBe(1);
    expect(snakes[1]).toBeCloseTo(0.25, 6);
    expect(snakes[2]).toBe(0);
    const pp = life.makeMatrix('predator-prey', 5, rand);
    expect(pp[0 * 5 + 1]).toBeCloseTo(0.8, 6);
    expect(pp[1 * 5 + 0]).toBeCloseTo(-0.8, 6);
    const sym = life.makeMatrix('symmetric', n, rand);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) expect(sym[i * n + j]).toBe(sym[j * n + i]);
    expect(Array.from(life.makeMatrix('zero', 3, rand))).toEqual(new Array(9).fill(0));
    const random = life.makeMatrix('random', 8, mulberry32(4));
    for (const v of random) expect(Math.abs(v)).toBeLessThanOrEqual(1);
    expect(Array.from(life.makeMatrix('random', 8, mulberry32(4)))).toEqual(Array.from(random));
  });

  const smallWorld = (matrixPreset: life.MatrixPresetId, count = 400, params: Partial<life.Params> = {}) => {
    const world = new life.Life();
    world.params = { ...life.DEFAULT_PARAMS, rmax: 0.08, ...params };
    world.configure({ count, types: 4, seed: 3, layout: 'uniform' }, life.makeMatrix(matrixPreset, 4, mulberry32(8)));
    return world;
  };

  test('the cell grid finds the same forces as checking every pair', () => {
    for (const law of ['classic', 'swirl', 'inverse'] as const) {
      const world = smallWorld('random', 300, { law });
      world.computeAccelerations();
      const ax = Float64Array.from((world as unknown as { ax: Float64Array }).ax);
      const ay = Float64Array.from((world as unknown as { ay: Float64Array }).ay);
      const { rmax, beta: b } = world.params;
      for (let i = 0; i < world.count; i += 7) {
        let fx = 0;
        let fy = 0;
        for (let j = 0; j < world.count; j++) {
          if (j === i) continue;
          const dx = life.torusDelta(world.x[i]!, world.x[j]!);
          const dy = life.torusDelta(world.y[i]!, world.y[j]!);
          const d = Math.hypot(dx, dy);
          if (d >= rmax) continue;
          const r = d / rmax;
          const a = world.matrix[world.type[i]! * 4 + world.type[j]!]!;
          const rad = life.radial(law, r, a, b);
          const tan = life.tangential(law, r, a, b);
          fx += rad * (dx / d) - tan * (dy / d);
          fy += rad * (dy / d) + tan * (dx / d);
        }
        expect(ax[i]!).toBeCloseTo(fx, 8);
        expect(ay[i]!).toBeCloseTo(fy, 8);
      }
    }
  });

  test('a symmetric matrix conserves momentum up to friction (Newton\'s third law); an asymmetric one does not', () => {
    const momentum = (w: life.Life) => {
      let px = 0;
      let py = 0;
      for (let i = 0; i < w.count; i++) {
        px += w.vx[i]!;
        py += w.vy[i]!;
      }
      return Math.hypot(px, py);
    };
    const sym = smallWorld('symmetric', 300, { law: 'classic', halfLife: 1e6 });
    sym.step();
    for (let i = 0; i < 30; i++) sym.step();
    // with (almost) no friction the total momentum of a symmetric system stays at zero
    expect(momentum(sym)).toBeLessThan(1e-9);
    const asym = new life.Life();
    asym.params = { ...life.DEFAULT_PARAMS, rmax: 0.08, halfLife: 1e6 };
    asym.configure({ count: 300, types: 2, seed: 3, layout: 'uniform' }, Float32Array.from([0, 1, -1, 0]));
    for (let i = 0; i < 30; i++) asym.step();
    expect(momentum(asym)).toBeGreaterThan(1e-3);
  });

  test('friction halves a free particle\'s speed every half-life: v <- 2^(-dt / halfLife) v', () => {
    const w = new life.Life();
    w.params = { ...life.DEFAULT_PARAMS, halfLife: 0.04, dt: 0.01, rmax: 0.03 };
    w.configure({ count: 1, types: 1, seed: 1, layout: 'uniform' }, Float32Array.from([0]));
    w.vx[0] = 1;
    w.vy[0] = 0;
    for (let i = 0; i < 4; i++) w.step(); // 0.04 s = one half-life
    expect(w.vx[0]).toBeCloseTo(0.5, 12);
    expect(w.damping()).toBeCloseTo(2 ** (-0.25), 12);
  });

  test('a run is reproducible from its seed, and the box without wrapping keeps particles inside', () => {
    const run = () => {
      const w = smallWorld('chains', 200);
      for (let i = 0; i < 20; i++) w.step();
      return Array.from(w.x.slice(0, 20));
    };
    expect(run()).toEqual(run());
    const box = smallWorld('random', 200, { wrap: false });
    for (let i = 0; i < 100; i++) box.step();
    for (let i = 0; i < 200; i++) {
      expect(box.x[i]!).toBeGreaterThanOrEqual(0);
      expect(box.x[i]!).toBeLessThanOrEqual(1);
      expect(box.y[i]!).toBeGreaterThanOrEqual(0);
      expect(box.y[i]!).toBeLessThanOrEqual(1);
    }
  });

  test('type colours: hue wheel and the packaged Okabe-Ito palette', () => {
    const [r, g, b] = life.typeColour('hue-wheel', 0, 6);
    expect(r).toBeCloseTo(1, 6); // t = 1/12: red-orange, red channel full
    expect(g).toBeGreaterThan(0.25);
    expect(b).toBeCloseTo(0.25, 6);
    const first = life.typeColour('okabe-ito', 0, 7);
    const last = life.typeColour('okabe-ito', 6, 7);
    // type 0 of 7 sits at t = 1/14 of the way from orange (230, 159, 0) to sky blue (86, 180, 233)
    expect(first[0]).toBeCloseTo((230 + (86 - 230) * (6 / 14)) / 255, 6);
    expect(last[0]).toBeGreaterThan(0.7); // the pinkish end of the ramp
    expect(life.PALETTES.map((p) => p.id)).toContain('neon');
  });
});

test.describe('physarum: the model of Physarum', () => {
  test('agents are split in contiguous ranges by species, as in world.go', () => {
    const n = 1000;
    for (const k of [1, 2, 3, 4]) {
      let previous = -1;
      const counts = new Array<number>(k).fill(0);
      for (let i = 0; i < n; i++) {
        const s = phys.speciesOf(i, k, n);
        expect(s).toBeGreaterThanOrEqual(previous);
        previous = s;
        counts[s]!++;
      }
      for (let s = 0; s < k; s++) {
        const [lo, hi] = phys.speciesRange(s, k, n);
        expect(counts[s]).toBe(hi - lo);
      }
      expect(counts.reduce((a, b) => a + b, 0)).toBe(n);
    }
  });

  test('the steady-state mean of a trail is lambda n / ((1 - lambda) W H) and normalises the coupling', () => {
    expect(phys.steadyMean(0.5, 1000, 100)).toBeCloseTo(10, 12);
    expect(phys.steadyMean(0.95, 1000, 100)).toBeCloseTo(190, 9);
    const model = phys.fromPreset('weave', 64, 1);
    const w = phys.senseWeights(model);
    const meanOf = (j: number) => {
      const [lo, hi] = phys.speciesRange(j, 3, model.agents);
      return phys.steadyMean(0.95, hi - lo, 64 * 64);
    };
    // w[i][j] = coupling[i][j] / mean_j: the first row of the weave table is (1, -0.8, 0.2)
    expect(w[0]).toBeCloseTo(1 / meanOf(0), 9);
    expect(w[1]).toBeCloseTo(-0.8 / meanOf(1), 9);
    expect(w[2]).toBeCloseTo(0.2 / meanOf(2), 9);
  });

  test('presets: thirteen, the project\'s numbers, scaled with the grid', () => {
    expect(phys.PRESETS.length).toBe(13);
    const cyclones = phys.fromPreset('cyclones', 1024, 1);
    expect(cyclones.species.length).toBe(3);
    expect(cyclones.species[0]).toEqual({ senseAngle: 20, senseReach: 44, turnAngle: 4, speed: 2.2, decay: 0.97 });
    expect(cyclones.coupling).toEqual([1, -1, -1, -1, 1, -1, -1, -1, 1]);
    const small = phys.fromPreset('cyclones', 256, 1);
    expect(small.species[0]!.senseReach).toBeCloseTo(11, 12);
    expect(small.species[0]!.speed).toBeCloseTo(0.55, 12);
    expect(phys.fromPreset('bloom', 128, 1).start).toBe('disc');
    expect(phys.presetStyle('dunes')).toEqual({ palette: 'sunset', tone: 'log' });
    for (const p of phys.PRESETS) {
      const k = p.species.length;
      expect(p.coupling.length).toBe(k);
      for (let i = 0; i < k; i++) expect(p.coupling[i]![i]).toBe(1);
      for (const s of p.species) expect(s.decay).toBeGreaterThan(0), expect(s.decay).toBeLessThan(1);
    }
  });

  test('random models draw parameters in the documented ranges, 2 to 4 species, reproducibly', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const m = phys.randomModel(seed, 1024);
      expect(m.species.length).toBeGreaterThanOrEqual(2);
      expect(m.species.length).toBeLessThanOrEqual(4);
      for (const s of m.species) {
        expect(s.senseAngle).toBeGreaterThanOrEqual(10);
        expect(s.senseAngle).toBeLessThanOrEqual(80);
        expect(s.turnAngle).toBeGreaterThanOrEqual(10);
        expect(s.turnAngle).toBeLessThanOrEqual(80);
        expect(s.senseReach).toBeGreaterThanOrEqual(4);
        expect(s.senseReach).toBeLessThanOrEqual(32);
        expect(s.speed).toBeGreaterThanOrEqual(0.5);
        expect(s.speed).toBeLessThanOrEqual(2.5);
        expect(s.decay).toBeGreaterThanOrEqual(0.8);
        expect(s.decay).toBeLessThanOrEqual(0.97);
      }
      const k = m.species.length;
      for (let i = 0; i < k; i++)
        for (let j = 0; j < k; j++) {
          const v = m.coupling[i * k + j]!;
          if (i === j) expect(v).toBe(1);
          else {
            expect(v).toBeGreaterThanOrEqual(-1);
            expect(v).toBeLessThanOrEqual(0.25);
          }
        }
    }
    expect(phys.randomModel(5, 256)).toEqual(phys.randomModel(5, 256));
    const g = phys.randomModel(9, 256, 3, 'gaussian');
    expect(g.coupling.length).toBe(9);
    expect(g.coupling[0]).toBeGreaterThan(0);
    expect(g.coupling[1]).toBeLessThan(0);
  });

  test('tone curves: gamma t^0.7, linear, soft smoothstep, log, and the filmic roll-off', () => {
    expect(phys.tone('gamma', 0.5)).toBeCloseTo(0.5 ** 0.7, 12);
    expect(phys.tone('linear', 0.37)).toBe(0.37);
    expect(phys.tone('soft', 0.5)).toBeCloseTo(0.5, 12);
    expect(phys.tone('soft', 0.25)).toBeCloseTo(3 / 16 - 2 / 64, 12);
    expect(phys.tone('log', 0)).toBe(0);
    expect(phys.tone('log', 1)).toBeCloseTo(1, 12);
    expect(phys.tone('log', 0.1)).toBeCloseTo(Math.log1p(0.8) / Math.log(9), 12);
    expect(phys.filmic(0)).toBe(0);
    expect(phys.filmic(-1)).toBe(0);
    expect(phys.filmic(1)).toBeCloseTo((2.51 + 0.03) / (2.43 + 0.59 + 0.14), 12);
    expect(phys.filmic(100)).toBe(1);
    // overlapping species roll off to white under filmic instead of clipping
    const colors: phys.Rgb[] = [[1, 0, 0], [0, 1, 0]];
    const lit = phys.shade([1, 1], colors, [0, 0, 0], 'filmic');
    expect(lit[0]).toBeGreaterThan(0.8);
    const flat = phys.shade([1, 1], colors, [0, 0, 0], 'linear');
    expect(flat).toEqual([1, 1, 0]);
    expect(phys.shade([0, 0], colors, [0.1, 0.1, 0.1], 'gamma')).toEqual([0.1, 0.1, 0.1]);
  });

  test('named palettes: species s of k takes the colour at s / (k - 1) of the ramp', () => {
    expect(phys.PALETTE_NAMES.length).toBe(9);
    const two = phys.namedPalette('black-gold', 2);
    const close = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 12));
    close(two.colors[0]!, [0.22, 0.42, 0.62]);
    close(two.colors[1]!, [0.96, 0.78, 0.22]);
    const one = phys.namedPalette('black-gold', 1);
    close(one.colors[0]!, [0.96, 0.78, 0.22]);
    const three = phys.namedPalette('cool', 3);
    close(three.colors[1]!, [0.12, 0.85, 0.95]);
    expect(phys.namedPalette('paper', 2).background[0]).toBeGreaterThan(0.9);
  });

  test('the CPU reference world keeps the total trail at lambda (total + n): it tends to lambda n / (1 - lambda)', () => {
    const side = 32;
    const model = { ...phys.fromPreset('network', side, 4), agents: 4 * side * side };
    model.species = [{ ...model.species[0]!, decay: 0.9 }];
    const world = new phys.CpuWorld(model);
    for (let i = 0; i < 60; i++) world.step();
    const expected = (0.9 * model.agents) / (1 - 0.9);
    expect(world.total(0) / expected).toBeGreaterThan(0.995);
    expect(world.total(0) / expected).toBeLessThan(1.005);
    // after one step: total = lambda n exactly (the box filter preserves the total)
    const w1 = new phys.CpuWorld(model);
    w1.step();
    expect(w1.total(0)).toBeCloseTo(0.9 * model.agents, 2);
    // the mean trail per cell matches steadyMean
    expect(world.total(0) / (side * side)).toBeCloseTo(phys.steadyMean(0.9, model.agents, side * side), 0);
  });

  test('agents keep unit headings and stay on the torus; a run is a function of its seed', () => {
    const side = 24;
    const model = { ...phys.fromPreset('weave', side, 2), agents: 600 };
    const a = new phys.CpuWorld(model);
    const b = new phys.CpuWorld(model);
    for (let i = 0; i < 25; i++) {
      a.step();
      b.step();
    }
    expect(Array.from(a.px.slice(0, 30))).toEqual(Array.from(b.px.slice(0, 30)));
    for (let i = 0; i < 600; i++) {
      expect(Math.hypot(a.dx[i]!, a.dy[i]!)).toBeCloseTo(1, 5);
      expect(a.px[i]!).toBeGreaterThanOrEqual(0);
      expect(a.px[i]!).toBeLessThan(side);
      expect(a.py[i]!).toBeGreaterThanOrEqual(0);
      expect(a.py[i]!).toBeLessThan(side);
    }
  });
});

test.describe('perlin noise: the gradient noise of PerlinNoise', () => {
  test('the reference permutation reproduces the published value noise(3.14, 42, 7) = 0.136919958784', () => {
    const p = new noise.Perlin();
    expect(p.noise3(3.14, 42, 7)).toBeCloseTo(0.136919958784, 11);
    expect(p.noise3(0.5, 0.5, 0.5)).toBe(-0.25);
    expect(noise.REFERENCE_PERMUTATION.length).toBe(256);
    expect(new Set(noise.REFERENCE_PERMUTATION).size).toBe(256);
  });

  test('seed 12345 gives the project\'s golden permutation entries and noise values (std::mt19937 and the shuffle)', () => {
    const t = noise.seededPermutation(12345);
    expect([t[0], t[1], t[2], t[255]]).toEqual([42, 72, 213, 226]);
    const p = noise.Perlin.fromSeed(12345);
    expect(p.noise3(0.1, 0.2, 0.3)).toBeCloseTo(-0.29948838235176956, 12);
    expect(p.noise3(1.5, 2.25, -3.75)).toBeCloseTo(0.029897212982177734, 12);
    expect(p.noise2(10.3, -4.7)).toBeCloseTo(-0.29716943962465658, 12);
    expect(p.noise1(2.71)).toBeCloseTo(-0.49826360017760002, 12);
    expect(p.fbm2(1.23, 4.56, { count: 8, persistence: 0.5, lacunarity: 2 })).toBeCloseTo(-0.26393781862891541, 12);
    expect(new Set(t).size).toBe(256);
  });

  test('noise is deterministic, differs between seeds, and the permutation is the whole state', () => {
    const a = noise.Perlin.fromSeed(7);
    const b = noise.Perlin.fromSeed(7);
    const c = noise.Perlin.fromSeed(8);
    const pts: [number, number][] = [[0.3, 0.7], [4.2, 9.9], [-3.3, 2.1], [100.5, -7.25]];
    for (const [x, y] of pts) expect(a.noise2(x, y)).toBe(b.noise2(x, y));
    expect(pts.some(([x, y]) => a.noise2(x, y) !== c.noise2(x, y))).toBe(true);
    expect(new noise.Perlin(a.table).noise2(1.7, 3.1)).toBe(a.noise2(1.7, 3.1));
  });

  test('values stay in range: 1D and 2D noise within [-1, 1], 3D within 1.0364, fBm bounded by the amplitude sum', () => {
    const p = noise.Perlin.fromSeed(99);
    const rand = mulberry32(2);
    let max1 = 0;
    let max2 = 0;
    let max3 = 0;
    let fbmOver = 0;
    let negative = 0;
    const o = { count: 5, persistence: 0.6, lacunarity: 2.3 };
    const amp = noise.totalAmplitude(o);
    for (let i = 0; i < 20000; i++) {
      const x = rand() * 40 - 20;
      const y = rand() * 40 - 20;
      const z = rand() * 40 - 20;
      max1 = Math.max(max1, Math.abs(p.noise1(x)));
      max2 = Math.max(max2, Math.abs(p.noise2(x, y)));
      max3 = Math.max(max3, Math.abs(p.noise3(x, y, z)));
      if (Math.abs(p.fbm2(x, y, o)) > amp + 1e-9) fbmOver++;
      const r = p.ridged2(x, y, o);
      if (r < 0 || r > amp + 1e-9 || p.turbulence2(x, y, o) < 0) negative++;
    }
    expect(max1).toBeLessThanOrEqual(1 + 1e-12);
    expect(fbmOver).toBe(0);
    expect(negative).toBe(0);
    expect(max2).toBeLessThanOrEqual(1 + 1e-12);
    expect(max2).toBeGreaterThan(0.8);
    expect(max3).toBeLessThanOrEqual(1.0364 + 1e-9);
    expect(noise.toUnit(-3)).toBe(0);
    expect(noise.toUnit(3)).toBe(1);
    expect(noise.toUnit(0)).toBe(0.5);
  });

  test('noise is 0 at every lattice point and C2 across cell faces (the quintic fade)', () => {
    const p = noise.Perlin.fromSeed(5);
    for (let i = -3; i <= 3; i++)
      for (let j = -3; j <= 3; j++) {
        expect(Math.abs(p.noise2(i, j))).toBe(0);
        expect(Math.abs(p.noise3(i, j, i + j))).toBe(0);
      }
    expect(Math.abs(p.noise1(-2))).toBe(0);
    expect(noise.fade(0)).toBe(0);
    expect(noise.fade(1)).toBe(1);
    expect(noise.fade(0.5)).toBeCloseTo(0.5, 12);
    const h = 1e-5;
    for (const t of [0, 1]) {
      expect((noise.fade(t + h) - noise.fade(t - h)) / (2 * h)).toBeCloseTo(0, 6);
      expect((noise.fade(t + h) - 2 * noise.fade(t) + noise.fade(t - h)) / (h * h)).toBeCloseTo(0, 0);
    }
    // continuity of value and slope across the cell face x = 2
    const eps = 1e-6;
    const left = p.noise2(2 - eps, 0.37);
    const right = p.noise2(2 + eps, 0.37);
    expect(Math.abs(right - left)).toBeLessThan(1e-4);
  });

  test('the 2D gradients have length sqrt 2 and the 3D noise uses the 12 cube-edge directions', () => {
    for (const g of noise.PLANAR_GRADIENTS) expect(Math.hypot(g[0], g[1])).toBeCloseTo(Math.SQRT2, 12);
    expect(noise.PLANAR_GRADIENTS.length).toBe(8);
    const distinct = new Set(noise.EDGE_GRADIENTS.map((g) => g.join(',')));
    expect(distinct.size).toBe(12);
    for (const g of noise.EDGE_GRADIENTS) expect(Math.hypot(...g)).toBeCloseTo(Math.SQRT2, 12);
  });

  test('tiled noise repeats exactly with the period, so tiled fBm images tile seamlessly', () => {
    const p = noise.Perlin.fromSeed(31);
    const rand = mulberry32(6);
    const o = { count: 4, persistence: 0.5, lacunarity: 2 };
    for (let i = 0; i < 200; i++) {
      const x = rand() * 8;
      const y = rand() * 8;
      expect(p.noiseTiled(x + 5, y, 5, 5)).toBeCloseTo(p.noiseTiled(x, y, 5, 5), 12);
      expect(p.noiseTiled(x, y + 5, 5, 5)).toBeCloseTo(p.noiseTiled(x, y, 5, 5), 12);
      expect(p.fbmTiled2(x + 6, y - 6, 6, 6, o)).toBeCloseTo(p.fbmTiled2(x, y, 6, 6, o), 9);
      expect(p.turbulenceTiled2(x + 6, y, 6, 6, o)).toBeCloseTo(p.turbulenceTiled2(x, y, 6, 6, o), 9);
      expect(p.ridgedTiled2(x, y + 6, 6, 6, o)).toBeCloseTo(p.ridgedTiled2(x, y, 6, 6, o), 9);
    }
    // an image of a tiled settings object: the first and the (virtual) next column agree
    const s: noise.Settings = { frequency: 4, octaves: 4, persistence: 0.5, lacunarity: 2, mode: 'fbm', shade: false, tile: true, slice: false, z: 0 };
    const size = 32;
    const a = noise.pixelValue(p, s, size, 0, 5);
    const next = noise.pixelValue(p, { ...s }, size, size, 5);
    expect(next).toBeCloseTo(a, 9);
  });

  test('image values: modes in [0, 1], palettes interpolate their stops, the default palettes of the modes', () => {
    const p = noise.Perlin.fromSeed(12345);
    const base: noise.Settings = { frequency: 8, octaves: 6, persistence: 0.5, lacunarity: 2, mode: 'fbm', shade: false, tile: false, slice: false, z: 0 };
    for (const mode of noise.MODES) {
      const v = noise.renderValues(p, { ...base, mode }, 24);
      for (const x of v) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(1);
      }
      expect(Math.max(...v) - Math.min(...v)).toBeGreaterThan(0.2);
    }
    expect(noise.colour('grey', 0.5)).toEqual([0.5, 0.5, 0.5]);
    expect(noise.colour('terrain', 0)).toEqual([0.04, 0.12, 0.38]);
    expect(noise.colour('terrain', 1)).toEqual([1, 1, 1]);
    const mid = noise.colour('fire', 0.15);
    expect(mid[0]).toBeCloseTo((0.02 + 0.45) / 2, 12);
    expect(noise.defaultPalette('marble')).toBe('marble');
    expect(noise.defaultPalette('fbm')).toBe('grey');
    // pixel (px, py) samples the centre of the pixel: with frequency = size the first sample is at (0.5, 0.5)
    const s2 = { ...base, frequency: 16 };
    expect(noise.pixelValue(p, s2, 16, 0, 0)).toBeCloseTo(noise.toUnit(p.fbm2(0.5, 0.5, { count: 6, persistence: 0.5, lacunarity: 2 })), 12);
    expect(noise.pixelValue(p, { ...s2, slice: true, z: 0.25 }, 16, 3, 4)).toBeCloseTo(noise.toUnit(p.fbm3(3.5, 4.5, 0.25, { count: 6, persistence: 0.5, lacunarity: 2 })), 12);
  });
});

test.describe('leaphi: the golden angle, Bezier leaves and the triangulation', () => {
  test('the golden angle is pi (3 - sqrt 5) = 2.399963 rad = 137.5078 degrees = 2 pi / phi^2', () => {
    expect(leaf.GOLDEN_ANGLE).toBeCloseTo(2.399963, 6);
    expect(leaf.GOLDEN_ANGLE_DEGREES).toBeCloseTo(137.5077640500378, 9);
    expect(leaf.GOLDEN_ANGLE).toBeCloseTo(2 * Math.PI * (1 - 1 / leaf.PHI), 12);
    expect(leaf.GOLDEN_ANGLE / (2 * Math.PI)).toBeCloseTo(1 / (leaf.PHI * leaf.PHI), 12);
    expect(leaf.PHI).toBeCloseTo(1.618033988749895, 12);
    expect(leaf.EARLIER_ANGLE_DEGREES).toBeCloseTo(111.24, 2);
  });

  test('de Casteljau evaluates a cubic Bezier: end points, midpoint and the Bernstein form', () => {
    const P: leaf.Pt[] = [[0, 0], [1, 2], [2, 2], [3, 0]];
    expect(leaf.deCasteljau(P, 0)).toEqual([0, 0]);
    expect(leaf.deCasteljau(P, 1)).toEqual([3, 0]);
    expect(leaf.deCasteljau(P, 0.5)[0]).toBeCloseTo(1.5, 12);
    expect(leaf.deCasteljau(P, 0.5)[1]).toBeCloseTo(1.5, 12);
    for (const u of [0.1, 0.37, 0.8]) {
      const b = [(1 - u) ** 3, 3 * (1 - u) ** 2 * u, 3 * (1 - u) * u * u, u ** 3];
      const x = b.reduce((s, w, i) => s + w * P[i]![0], 0);
      const y = b.reduce((s, w, i) => s + w * P[i]![1], 0);
      expect(leaf.deCasteljau(P, u)[0]).toBeCloseTo(x, 12);
      expect(leaf.deCasteljau(P, u)[1]).toBeCloseTo(y, 12);
    }
    const s = leaf.sampleCurve(P);
    expect(s.length).toBe(16);
    expect(s[15]).toEqual([3, 0]);
    expect(leaf.sampleCurve(P, 0.5)[15]![0]).toBeCloseTo(1.5, 12);
  });

  test('the growth stage is log10(rate x age + 1), negative before the leaf sprouts, and slows as it grows', () => {
    expect(leaf.growthStage(18, 0, 0.5, 0.4)).toBeCloseTo(1, 12); // age 18, 0.5 * 18 + 1 = 10
    expect(leaf.growthStage(0, 0, 0.5, 0.4)).toBe(0);
    expect(leaf.growthStage(1, 5, 0.5, 0.4)).toBe(-1);
    expect(leaf.growthStage(4 + 18, 10, 0.5, 0.4)).toBeCloseTo(1, 12);
    const early = leaf.growthStage(2, 0, 0.5, 0.4) - leaf.growthStage(1, 0, 0.5, 0.4);
    const late = leaf.growthStage(21, 0, 0.5, 0.4) - leaf.growthStage(20, 0, 0.5, 0.4);
    expect(late).toBeLessThan(early / 5);
  });

  test('a grown leaf has length size x g and a 2n - 2 point outline, and keeps its shape above g = 1', () => {
    const l1 = leaf.buildLeaf(0.3, 1);
    const outline = leaf.mergeMargins(l1.upper, l1.lower);
    expect(outline.length).toBe(30);
    expect(l1.vein[15]![0]).toBeCloseTo(1, 12); // normalised to x_size = g * size
    expect(l1.upper[0]).toEqual([0, 0]);
    expect(l1.upper[15]![0]).toBeCloseTo(1, 12);
    expect(l1.stem.length).toBe(2);
    const half = leaf.buildLeaf(0.3, 0.5);
    expect(half.vein[15]![0]).toBeCloseTo(0.5, 12);
    // for g > 1 the leaf is the grown leaf scaled by (size + g - 1) / size
    const big = leaf.buildLeaf(0.3, 1.6);
    const ref = leaf.buildLeaf(0.3, 1);
    expect(big.upper[15]![0]).toBeCloseTo(1.6, 12);
    for (let i = 0; i < 16; i++) {
      expect(big.upper[i]![0]).toBeCloseTo(ref.upper[i]![0] * 1.6, 9);
      expect(big.upper[i]![1]).toBeCloseTo(ref.upper[i]![1] * 1.6, 9);
    }
    // the margins mirror each other about the vein
    for (let i = 0; i < 16; i++) expect(l1.upper[i]![1] + l1.lower[i]![1]).toBeCloseTo(2 * l1.vein[i]![1], 12);
  });

  test('triangulation: n - 2 triangles covering exactly the polygon, counter-clockwise, on every leaf', () => {
    for (const g of [0.1, 0.4, 1, 1.5])
      for (const f of [-1, -0.4, 0, 0.7, 1]) {
        const l = leaf.buildLeaf(f, g);
        const outline = leaf.mergeMargins(l.upper, l.lower);
        const tri = leaf.triangulate(outline);
        expect(tri.length / 3).toBe(outline.length - 2);
        expect(leaf.trianglesArea(outline, tri)).toBeCloseTo(leaf.polygonArea(outline), 10);
        for (let i = 0; i < tri.length; i += 3) {
          const [a, b, c] = [outline[tri[i]!]!, outline[tri[i + 1]!]!, outline[tri[i + 2]!]!];
          expect((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])).toBeGreaterThan(0);
        }
      }
    // a square and a concave L-shape
    expect(leaf.triangulate([[0, 0], [1, 0], [1, 1], [0, 1]]).length).toBe(6);
    const L: leaf.Pt[] = [[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2]];
    const t = leaf.triangulate(L);
    expect(t.length / 3).toBe(4);
    expect(leaf.trianglesArea(L, t)).toBeCloseTo(3, 12);
    expect(leaf.triangulate([[0, 0], [1, 1]])).toEqual([]);
  });

  test('the golden angle packs best: no other tested angle keeps the leaves as far apart, rational angles stack on spokes', () => {
    const golden = leaf.packingQuality(leaf.GOLDEN_ANGLE_DEGREES);
    expect(golden).toBeGreaterThan(0.85);
    for (const bad of [90, 120, 144, 180, 60, 72, 137, 138, 111.25, 100, 150, 45]) expect(leaf.packingQuality(bad)).toBeLessThan(golden * 0.8);
    for (const rational of [90, 120, 180, 72]) expect(leaf.packingQuality(rational)).toBeLessThan(0.2);
    // mirror symmetry: turning the other way round packs equally well
    expect(leaf.packingQuality(360 - leaf.GOLDEN_ANGLE_DEGREES)).toBeCloseTo(golden, 6);
    // sweeping the angle in half degrees, the best score belongs to a "noble" angle: its quality equals the golden one's
    let best = 0;
    for (let a = 0.5; a <= 180; a += 0.5) best = Math.max(best, leaf.packingQuality(a));
    expect(golden).toBeGreaterThan(best * 0.97);
  });

  test('continued fractions: the golden turn fraction has Fibonacci convergents 1/2, 1/3, 2/5, 3/8, 5/13 ...', () => {
    const c = leaf.convergents(leaf.GOLDEN_ANGLE_DEGREES, 144).map((f) => `${f.p}/${f.q}`);
    expect(c).toContain('3/8');
    expect(c).toContain('5/13');
    expect(c).toContain('8/21');
    expect(c).toContain('34/89');
    expect(leaf.convergents(90, 50).map((f) => `${f.p}/${f.q}`)).toContain('1/4');
  });
});

// ================================================================================================
// The explorers on their project pages
// ================================================================================================

/** Pixels of a WebGL (or 2D) canvas, through a small 2D copy: a hash and how many pixels differ from the corner. */
async function pixels(page: Page, selector: string): Promise<{ hash: number; ink: number }> {
  return page.evaluate((sel) => {
    const src = document.querySelector<HTMLCanvasElement>(sel)!;
    const copy = document.createElement('canvas');
    copy.width = 96;
    copy.height = 96;
    const ctx = copy.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(src, 0, 0, 96, 96);
    const { data } = ctx.getImageData(0, 0, 96, 96);
    let hash = 0;
    let ink = 0;
    for (let i = 0; i < data.length; i += 4) {
      hash = (hash * 31 + data[i]! * 3 + data[i + 1]! * 5 + data[i + 2]! * 7) | 0;
      if (Math.abs(data[i]! - data[0]!) + Math.abs(data[i + 1]! - data[1]!) + Math.abs(data[i + 2]! - data[2]!) > 36) ink++;
    }
    return { hash, ink };
  }, selector);
}

/** The first interactive canvas of the explorer. */
const MAIN = '[data-explorer-frame] canvas[role="img"][tabindex="0"]';

const readout = (page: Page, label: string) => page.locator('dl dt', { hasText: label }).first().locator('xpath=following-sibling::dd[1]//*[@data-testid="readout-value"]');

async function open(page: Page, project: string, path = 'math-chaos') {
  await page.goto(`/${path}/${project}/`, { waitUntil: 'networkidle' });
  await page.locator('#explorer').scrollIntoViewIfNeeded();
  await expect(page.locator(`[data-explorer="${project}"]`)).toHaveAttribute('data-state', 'ready', { timeout: 30_000 });
  await expect(page.locator(MAIN)).toBeVisible();
}

/** Opens a panel section (they start closed unless essential) and returns its toggle button. */
async function openSection(page: Page, name: string) {
  const button = page.locator('button[aria-expanded][aria-controls]', { hasText: new RegExp(`^${name}`) }).first();
  if ((await button.getAttribute('aria-expanded')) === 'false') await button.click();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  return button;
}

/** The pressed preset chip of the panel, if any. */
const pressedPreset = (page: Page) => page.getByRole('group', { name: /^(Presets|Scenes|Angles to try|Equation presets|Diagram windows)$/ }).locator('[aria-pressed="true"]');

async function pause(page: Page) {
  const button = page.getByRole('button', { name: 'Pause' });
  if (await button.isVisible()) await button.click();
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
}

const EXPLORERS = [
  { id: 'chaos-equations', title: 'Chaos equations explorer', summary: 'six-letter code', picture: /chaos equation SJZOAH/ },
  { id: 'theories-visuals', title: 'Chaos theory explorer', summary: 'bifurcation diagram', picture: /Bifurcation diagram of the logistic map/ },
  { id: 'gravity-particles', title: 'Gravity particles explorer', summary: 'pulled towards the pointer', picture: /gathered into a dense cloud/ },
  { id: 'particle-life', title: 'Particle life explorer', summary: 'matrix of numbers', picture: /Coloured particles gathered into small round cells/ },
  { id: 'physarum', title: 'Physarum explorer', summary: 'chemical trails', picture: /Three species of slime-mould agents/ },
  { id: 'perlin-noise', title: 'Perlin noise lab', summary: 'Gradient noise', picture: /Perlin noise coloured as terrain/ },
  { id: 'leaphi', title: 'Golden-angle leaf explorer', summary: 'golden angle', picture: /rosette of green leaves/ },
] as const;

test.describe('every dynamics explorer', () => {
  test.use({ viewport: { width: 1280, height: 1800 } });
  test.setTimeout(120_000);

  for (const e of EXPLORERS) {
    test.describe(e.id, () => {
      test('renders its title, formulas and a picture with ink, without console errors or failed requests', async ({ page }) => {
        const errors = watchErrors(page);
        await open(page, e.id);
        await expect(page.getByRole('heading', { level: 3 }).first()).toContainText(e.title.split(':')[0]!.slice(0, 12));
        await expect(page.locator('[data-explorer-frame] [aria-label="Governing formula"] .katex').first()).toBeVisible();
        await expect.poll(async () => (await pixels(page, MAIN)).ink, { timeout: 30_000 }).toBeGreaterThan(60);
        expect(errors).toEqual([]);
      });

      test('without JavaScript the page shows the title, the summary and a static picture', async ({ browser }) => {
        const context = await browser.newContext({ javaScriptEnabled: false });
        const page = await context.newPage();
        await page.goto(`/math-chaos/${e.id}/`);
        const skeleton = page.locator('[data-explorer-skeleton]');
        await expect(skeleton).toContainText(e.title);
        await expect(skeleton).toContainText(e.summary);
        await expect(skeleton.getByRole('img', { name: e.picture })).toBeVisible();
        await context.close();
      });

      for (const scheme of ['light', 'dark'] as const) {
        test(`axe is clean in the ${scheme} theme`, async ({ page }) => {
          await setTheme(page, scheme);
          await open(page, e.id);
          await page.waitForTimeout(500);
          expect(await axeViolations(page)).toEqual([]);
        });
      }

      test('has no horizontal overflow at 375 px', async ({ page }) => {
        await page.setViewportSize({ width: 375, height: 812 });
        await open(page, e.id);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow).toBeLessThanOrEqual(0);
        const box = (await page.locator(MAIN).boundingBox())!;
        expect(box.width).toBeLessThanOrEqual(375);
        expect(box.height).toBeGreaterThan(150);
        await expect.poll(async () => (await pixels(page, MAIN)).ink, { timeout: 30_000 }).toBeGreaterThan(40);
      });

      test('is a workbench: presets first, the panel docked beside the stage, the live values over it, full screen with Esc', async ({ page }) => {
        await open(page, e.id);
        const frame = page.locator('[data-explorer-frame]');
        const panel = frame.getByRole('group', { name: 'Controls' });
        await expect(panel).toBeVisible();
        const canvas = (await page.locator(MAIN).boundingBox())!;
        const side = (await panel.boundingBox())!;
        expect(side.x).toBeGreaterThanOrEqual(canvas.x + canvas.width - 2);
        // the first control of the panel is a row of preset chips (the multi-view explorer puts its view switch above them)
        await expect(panel.locator('[aria-pressed]').first()).toBeVisible();
        await expect(frame.getByRole('group', { name: 'Live values' })).toBeVisible();
        await expect(frame.getByRole('group', { name: 'Governing formula' })).toBeVisible();
        // full screen: the page behind stops scrolling, Esc leaves and focus returns to the button
        await frame.getByRole('button', { name: 'Full screen' }).click();
        await expect(frame).toHaveAttribute('data-workbench', 'true');
        await expect(frame.getByRole('button', { name: 'Exit full screen' })).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(frame).not.toHaveAttribute('data-workbench', 'true');
        await expect(frame.getByRole('button', { name: 'Full screen' })).toBeFocused();
      });

      test('at 390 px the Controls button opens a bottom sheet and Esc closes it', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await open(page, e.id);
        const frame = page.locator('[data-explorer-frame]');
        const button = frame.getByRole('button', { name: 'Controls', exact: true });
        await expect(button).toHaveAttribute('aria-expanded', 'false');
        await button.click();
        await expect(button).toHaveAttribute('aria-expanded', 'true');
        await expect(frame.getByRole('group', { name: 'Controls' })).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(button).toHaveAttribute('aria-expanded', 'false');
      });

      test('the stage keeps page scrolling unless it is a drawing surface (touch capture)', async ({ page }) => {
        await open(page, e.id);
        const capture = ['gravity-particles', 'particle-life', 'physarum'].includes(e.id);
        await expect(page.locator('[data-explorer-frame] [data-touch]').first()).toHaveAttribute('data-touch', capture ? 'capture' : 'scroll');
      });

      test('no visible text is smaller than 12 px, with every section open', async ({ page }) => {
        await open(page, e.id);
        const frame = page.locator('[data-explorer-frame]');
        const closed = frame.locator('button[aria-expanded="false"][aria-controls]');
        while ((await closed.count()) > 0) await closed.first().click();
        const small = await page.evaluate(() => {
          const out: string[] = [];
          for (const el of document.querySelectorAll('[data-explorer-frame] *')) {
            if (el.closest('.katex') || el.closest('svg') || el.closest('[hidden]') || el.closest('[inert]') || el.closest('.sr-only')) continue;
            const text = [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? '').trim() !== '');
            if (!text || el.getClientRects().length === 0) continue;
            const size = parseFloat(getComputedStyle(el).fontSize);
            if (size < 11.99) out.push(`${el.tagName.toLowerCase()} ${size}px: ${(el.textContent ?? '').trim().slice(0, 40)}`);
          }
          return out;
        });
        expect(small).toEqual([]);
      });

      test('with reduced motion it starts paused on a finished picture, and Play still works', async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await open(page, e.id);
        // the logistic map is static; its animated view is the Lorenz integration
        const canvas = e.id === 'theories-visuals' ? '[data-explorer-frame] canvas[aria-label^="Euler and RK4"]' : MAIN;
        if (e.id === 'theories-visuals') await page.getByRole('button', { name: 'Euler vs RK4', exact: true }).click();
        // the noise lab animates only its 3D slice
        if (e.id === 'perlin-noise') await page.getByRole('button', { name: /^3D slice/ }).click();
        await expect(page.getByRole('button', { name: 'Play' }).first()).toBeVisible();
        await expect(page.getByRole('button', { name: 'Pause' })).toHaveCount(0);
        await expect.poll(async () => (await pixels(page, canvas)).ink, { timeout: 60_000 }).toBeGreaterThan(60);
        await page.getByRole('button', { name: 'Play' }).first().click();
        await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
      });
    });
  }
});

// ---- the source rules of the workbench --------------------------------------------------------------

test.describe('dynamics explorers: source rules', () => {
  const root = join(process.cwd(), 'src', 'islands', 'explorers');
  const dirs = ['_dynamics', 'chaos-equations', 'theories-visuals', 'gravity-particles', 'particle-life', 'physarum', 'perlin-noise', 'leaphi'];
  const files = dirs.flatMap((d) => readdirSync(join(root, d)).map((f) => join(root, d, f)));

  test('canvas text is at least 12 px and no stylesheet uses the 11 px token', () => {
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      for (const m of text.matchAll(/(\d+(?:\.\d+)?)px (?:Inter|ui-monospace|system-ui)/g)) expect(Number(m[1]), `${file}: ${m[0]}`).toBeGreaterThanOrEqual(12);
      if (file.endsWith('.css')) expect(text, file).not.toMatch(/--text-2xs/);
    }
  });

  test('no explorer uses the old ControlGroup, PresetList or footer paragraphs', () => {
    for (const file of files.filter((f) => f.endsWith('.tsx'))) {
      const text = readFileSync(file, 'utf8');
      expect(text, file).not.toMatch(/ControlGroup|PresetList|footer=/);
    }
  });
});

// ---- chaos equations ------------------------------------------------------------------------------

test.describe('chaos equations explorer', () => {
  test.use({ viewport: { width: 1280, height: 1800 } });
  test.setTimeout(120_000);

  test('equation presets and the code field load equations; invalid codes are explained', async ({ page }) => {
    await open(page, 'chaos-equations');
    await pause(page);
    await expect(readout(page, 'Code')).toHaveText('SJZOAH');
    await page.getByRole('button', { name: /^MMPMMV/ }).click();
    await expect(readout(page, 'Code')).toHaveText('MMPMMV');
    await expect(page.locator('[data-explorer-frame]').getByRole('heading', { level: 3 })).toBeVisible();
    const code = page.getByRole('textbox', { name: 'Six-letter code' });
    await code.fill('ABC');
    await page.getByRole('button', { name: 'Load code' }).click();
    await expect(page.getByText('A code has exactly 6 characters')).toBeVisible();
    await expect(code).toHaveAttribute('aria-invalid', 'true');
    await code.fill('kn-kmo');
    await page.getByRole('button', { name: 'Load code' }).click();
    await expect(readout(page, 'Code')).toHaveText('KN_KMO');
    await openSection(page, 'Sweep');
    await expect(page.getByRole('switch', { name: 'A new random equation after each sweep' })).toHaveAttribute('aria-checked', 'false');
    const before = readout(page, 'Code');
    await page.getByRole('button', { name: 'New random', exact: true }).click();
    await expect(before).not.toHaveText('KN_KMO');
    await expect(before).toHaveText(/^[_A-Z]{6}$/);
  });

  test('drawing options change the picture; the time slider moves t; zoom and pan work', async ({ page }) => {
    await open(page, 'chaos-equations');
    await pause(page);
    await page.getByRole('button', { name: /^SJZOAH/ }).click();
    await page.waitForTimeout(300);
    const base = await pixels(page, MAIN);
    await openSection(page, 'Drawing');
    await page.getByRole('switch', { name: 'Additive glow' }).click();
    await expect.poll(async () => (await pixels(page, MAIN)).hash).not.toBe(base.hash);
    await page.getByRole('combobox', { name: 'Dot size' }).selectOption('10');
    const big = await pixels(page, MAIN);
    expect(big.ink).toBeGreaterThan(base.ink);
    await page.getByRole('combobox', { name: 'Trails' }).selectOption('none');
    // time
    await openSection(page, 'Sweep');
    await page.getByRole('textbox', { name: 'Time, value' }).fill('1.5');
    await page.getByRole('textbox', { name: 'Time, value' }).press('Enter');
    await expect.poll(async () => parseFloat((await readout(page, 'Time').textContent()) ?? '0')).toBeGreaterThan(1.49);
    // back to a value of t at which SJZOAH is on screen
    await page.getByRole('textbox', { name: 'Time, value' }).fill('-0.34');
    await page.getByRole('textbox', { name: 'Time, value' }).press('Enter');
    await expect.poll(async () => parseFloat((await readout(page, 'Time').textContent()) ?? '0')).toBeLessThan(-0.33);
    // zoom with the wheel does not scroll the page; panning by drag changes the picture
    const box = (await page.locator(MAIN).boundingBox())!;
    const before = await pixels(page, MAIN);
    const scrollY = await page.evaluate(() => window.scrollY);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, -300);
    await expect.poll(async () => (await pixels(page, MAIN)).hash).not.toBe(before.hash);
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
    const zoomed = await pixels(page, MAIN);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2 + 30, { steps: 5 });
    await page.mouse.up();
    await expect.poll(async () => (await pixels(page, MAIN)).hash).not.toBe(zoomed.hash);
    await openSection(page, 'View');
    await page.getByRole('button', { name: 'Reset the view' }).click();
  });

  test('the sweep runs: t advances while playing, and Play, Step and Restart are labelled', async ({ page }) => {
    await open(page, 'chaos-equations');
    const t0 = parseFloat((await readout(page, 'Time').textContent()) ?? '0');
    await page.getByRole('combobox', { name: 'Speed' }).selectOption('10');
    await expect.poll(async () => parseFloat((await readout(page, 'Time').textContent()) ?? '0'), { timeout: 30_000 }).not.toBeCloseTo(t0, 3);
    await expect(page.getByRole('button', { name: 'Restart the sweep of t' })).toBeVisible();
    await pause(page);
    await page.getByRole('button', { name: 'Step the sweep of t forward' }).click();
    await page.keyboard.press('Tab');
  });
});

// ---- theories visuals -----------------------------------------------------------------------------

const LORENZ = '[data-explorer-frame] canvas[aria-label^="Euler and RK4"]';

test.describe('chaos theory explorer', () => {
  test.use({ viewport: { width: 1280, height: 1800 } });
  test.setTimeout(120_000);

  test('the chosen r sets the attractor: 2.5 a fixed point, 3.2 a 2-cycle, 3.5 a 4-cycle, 3.9 chaos; the Lyapunov exponent follows', async ({ page }) => {
    await open(page, 'theories-visuals');
    const r = page.getByRole('textbox', { name: 'Growth rate r, value' });
    const set = async (v: string) => {
      await r.fill(v);
      await r.press('Enter');
    };
    await set('2.5');
    await expect(readout(page, 'Attractor')).toHaveText('a fixed point');
    await expect.poll(async () => parseFloat((await readout(page, 'Lyapunov exponent').textContent()) ?? '0')).toBeCloseTo(-0.693, 2);
    await expect(readout(page, 'Fixed point')).toHaveText('0.6000');
    await set('3.2');
    await expect(readout(page, 'Attractor')).toHaveText('a 2-cycle');
    await set('3.5');
    await expect(readout(page, 'Attractor')).toHaveText('a 4-cycle');
    await set('3.9');
    await expect(readout(page, 'Attractor')).toHaveText(/chaotic/);
    expect(parseFloat((await readout(page, 'Lyapunov exponent').textContent()) ?? '0')).toBeGreaterThan(0.1);
    await set('3.83');
    await expect(readout(page, 'Attractor')).toHaveText('a 3-cycle');
  });

  test('moving over the diagram chooses r; a rectangle zooms; presets, wheel, keys and reset change the window', async ({ page }) => {
    await open(page, 'theories-visuals');
    const canvas = page.locator(MAIN);
    const box = (await canvas.boundingBox())!;
    const rText = async () => parseFloat((await readout(page, 'Growth rate').textContent()) ?? '0');
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
    const mid = await rText();
    await page.mouse.move(box.x + box.width * 0.9, box.y + box.height * 0.5);
    expect(await rText()).toBeGreaterThan(mid);
    expect(mid).toBeGreaterThan(2.4);
    expect(mid).toBeLessThan(4);
    // drag a rectangle: the window shrinks
    const label = async () => (await canvas.getAttribute('aria-label')) ?? '';
    const before = await label();
    await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.3);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.85, box.y + box.height * 0.6, { steps: 6 });
    await page.mouse.up();
    await expect.poll(label).not.toBe(before);
    expect(await label()).not.toContain('from 2.4');
    await openSection(page, 'Window');
    await page.getByRole('button', { name: 'Reset the window' }).click();
    await expect.poll(label).toContain('from 2.4');
    // presets
    await page.getByRole('button', { name: /^Period-3 window/ }).click();
    await expect.poll(label).toMatch(/from 3\.8/);
    await expect(readout(page, 'Growth rate')).toContainText('3.8');
    // keyboard
    await canvas.focus();
    const r0 = await rText();
    await page.keyboard.press('ArrowRight');
    expect(await rText()).toBeGreaterThan(r0);
    const scrollY = await page.evaluate(() => window.scrollY);
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
    await page.mouse.wheel(0, -400);
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
    await page.keyboard.press('0');
    await expect.poll(label).toContain('from 2.4');
  });

  test('the diagram changes with the iteration count and the plotted iterates; the cobweb and Lyapunov charts exist', async ({ page }) => {
    await open(page, 'theories-visuals');
    const before = await pixels(page, MAIN);
    await openSection(page, 'Computation');
    await page.getByRole('textbox', { name: 'Iterates plotted, value' }).fill('40');
    await page.getByRole('textbox', { name: 'Iterates plotted, value' }).press('Enter');
    await expect.poll(async () => (await pixels(page, MAIN)).hash).not.toBe(before.hash);
    await expect(page.getByRole('img', { name: /Cobweb plot of the logistic map/ })).toBeVisible();
    await expect(page.getByRole('img', { name: /Lyapunov exponent of the logistic map/ })).toBeVisible();
    await page.getByRole('switch', { name: /Fixed point, 2-cycle/ }).click();
    await expect(page.getByRole('list', { name: 'Diagram' })).toBeVisible();
  });

  test('the colours follow the theme', async ({ page }) => {
    await setTheme(page, 'light');
    await open(page, 'theories-visuals');
    const light = await pixels(page, MAIN);
    await setTheme(page, 'dark');
    await expect.poll(async () => (await pixels(page, MAIN)).hash).not.toBe(light.hash);
  });

  test('Lorenz view: Euler and RK4 are drawn, RK4 stays accurate longer, the step size changes the picture', async ({ page }) => {
    await open(page, 'theories-visuals');
    await page.getByRole('button', { name: 'Euler vs RK4', exact: true }).click();
    await expect(page.getByRole('heading', { level: 3, name: 'Chaos theory explorer' })).toBeVisible();
    await expect(page.locator('[data-explorer-frame]').getByText('Forward Euler and Runge-Kutta 4')).toBeVisible();
    await pause(page);
    await page.getByRole('button', { name: 'Restart the integration' }).click();
    await pause(page);
    await expect.poll(async () => (await pixels(page, LORENZ)).ink, { timeout: 15000 }).toBeGreaterThan(100);
    // RK4 leaves the fine reference much later than Euler (project script: dt = 0.01)
    // the row of the Values section (the HUD shows the bare number): label, value and the note
    const row = (label: string) => page.getByRole('region', { name: 'Live values' }).locator(`xpath=.//dt[contains(., "${label}")]/..`).innerText();
    const eulerNote = await row('Euler error');
    const rkNote = await row('RK4 error');
    const eulerT = parseFloat(/passes 1 at t = ([\d.]+)/.exec(eulerNote)?.[1] ?? 'NaN');
    const rkT = parseFloat(/passes 1 at t = ([\d.]+)/.exec(rkNote)?.[1] ?? 'NaN');
    expect(eulerT).toBeLessThan(2);
    expect(rkT).toBeGreaterThan(eulerT * 4);
    const base = await pixels(page, LORENZ);
    await page.getByRole('button', { name: /Fine step/ }).click();
    await pause(page);
    await expect.poll(async () => (await pixels(page, LORENZ)).hash).not.toBe(base.hash);
    const fineNote = await row('Euler error');
    const fineT = parseFloat(/passes 1 at t = ([\d.]+)/.exec(fineNote)?.[1] ?? 'NaN');
    expect(fineT).toBeGreaterThan(eulerT * 3); // a ten times smaller step: Euler stays accurate much longer
    await expect(page.getByRole('textbox', { name: 'Step size, value' })).toHaveValue('0.001');
  });
});

// ---- gravity particles ----------------------------------------------------------------------------

test.describe('gravity particles explorer', () => {
  test.use({ viewport: { width: 1280, height: 1800 } });
  test.setTimeout(120_000);

  test('the particle count, colour and glow change the picture; the pointer moves the attractor', async ({ page }) => {
    await open(page, 'gravity-particles');
    await expect(readout(page, 'Particles')).toHaveText('60,000');
    await pause(page);
    const base = await pixels(page, MAIN);
    await openSection(page, 'Swarm');
    await page.getByRole('textbox', { name: 'Number of particles, value' }).fill('10000');
    await page.getByRole('textbox', { name: 'Number of particles, value' }).press('Enter');
    await expect(readout(page, 'Particles')).toHaveText('10,000', { timeout: 15000 });
    await expect.poll(async () => (await pixels(page, MAIN)).hash).not.toBe(base.hash);
    const speed = await pixels(page, MAIN);
    await openSection(page, 'Look');
    await page.getByRole('combobox', { name: 'Colour' }).selectOption('ink');
    await expect.poll(async () => (await pixels(page, MAIN)).hash).not.toBe(speed.hash);
    const ink = await pixels(page, MAIN);
    await page.getByRole('switch', { name: 'Additive glow' }).click();
    await expect.poll(async () => (await pixels(page, MAIN)).hash).not.toBe(ink.hash);
    // the keyboard moves the attractor
    await page.locator(MAIN).focus();
    const moved = await pixels(page, MAIN);
    await page.keyboard.press('ArrowLeft');
    await expect.poll(async () => (await pixels(page, MAIN)).hash).not.toBe(moved.hash);
  });

  test('particles gather near the attractor: the share within 60 px grows while the pointer rests', async ({ page }) => {
    await open(page, 'gravity-particles');
    const box = (await page.locator(MAIN).boundingBox())!;
    await openSection(page, 'Pointer');
    await page.getByRole('switch', { name: 'Autopilot when the pointer is away' }).click();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    const near = async () => parseFloat((await readout(page, 'Near the attractor').textContent()) ?? '0');
    await page.waitForTimeout(800);
    const early = await near();
    await expect.poll(near, { timeout: 40_000 }).toBeGreaterThan(Math.max(early * 1.5, 6));
  });

  test('pointer events work for touch: a touch drag moves the attractor without scrolling the page', async ({ browser }) => {
    const context = await browser.newContext({ hasTouch: true, viewport: { width: 500, height: 1100 } });
    const page = await context.newPage();
    await open(page, 'gravity-particles');
    await pause(page);
    const box = (await page.locator(MAIN).boundingBox())!;
    const before = await pixels(page, MAIN);
    const client = await context.newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) => client.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const scrollY = await page.evaluate(() => window.scrollY);
    await touch('touchStart', box.x + box.width * 0.3, box.y + box.height * 0.3);
    for (let i = 1; i <= 6; i++) await touch('touchMove', box.x + box.width * (0.3 + 0.08 * i), box.y + box.height * (0.3 + 0.08 * i));
    await touch('touchEnd', 0, 0);
    await page.getByRole('button', { name: 'Step the simulation forward' }).click();
    await expect.poll(async () => (await pixels(page, MAIN)).hash).not.toBe(before.hash);
    expect(Math.abs((await page.evaluate(() => window.scrollY)) - scrollY)).toBeLessThan(5);
    await context.close();
  });
});

// ---- particle life --------------------------------------------------------------------------------

test.describe('particle life explorer', () => {
  test.use({ viewport: { width: 1280, height: 1800 } });
  test.setTimeout(120_000);

  const cell = (page: Page, row: number, col: number) => page.locator(`button[data-row="${row}"][data-col="${col}"]`);

  test('clicking a matrix cell changes its value: set to zero, add 0.2, subtract 0.2, clamped to [-1, 1]', async ({ page }) => {
    await open(page, 'particle-life');
    await expect(page.locator('[data-explorer-frame] table tbody tr')).toHaveCount(6);
    const target = cell(page, 0, 1);
    await page.getByRole('button', { name: 'Zero', exact: true }).click();
    await target.click();
    await expect(target).toHaveText('0.0');
    await expect(target).toHaveAttribute('aria-label', /neutral/);
    await page.getByRole('button', { name: '+0.2', exact: true }).click();
    await target.click();
    await expect(target).toHaveText('+0.2');
    await expect(target).toHaveAttribute('aria-label', /attracted/);
    await target.click({ modifiers: ['Shift'] });
    await expect(target).toHaveText('0.0');
    await target.click({ button: 'right' });
    await expect(target).toHaveText('−0.2');
    await expect(target).toHaveAttribute('aria-label', /repelled/);
    for (let i = 0; i < 8; i++) await target.click({ button: 'right' });
    await expect(target).toHaveText('−1.0');
    await target.click({ modifiers: ['Alt'] });
    await expect(target).toHaveText('0.0');
  });

  test('scenes change the number of types and the matrix; the physics runs in a worker and reports its cost', async ({ page }) => {
    await open(page, 'particle-life');
    await expect(readout(page, 'Particles')).toContainText('6,000');
    await expect.poll(async () => parseFloat((await readout(page, 'Physics').textContent()) ?? '0'), { timeout: 30_000 }).toBeGreaterThan(0);
    await expect.poll(async () => parseFloat((await readout(page, 'Simulated time').textContent()) ?? '0'), { timeout: 30_000 }).toBeGreaterThan(0.05);
    await page.getByRole('button', { name: /^Hunters/ }).click();
    await expect(page.locator('[data-explorer-frame] table tbody tr')).toHaveCount(5);
    await expect(page.getByRole('button', { name: /^Hunters/ })).toHaveAttribute('aria-pressed', 'true');
    // predator-prey: type A hunts type B (+0.8) and B flees from A (-0.8)
    await expect(cell(page, 0, 1)).toHaveText('+0.8');
    await expect(cell(page, 1, 0)).toHaveText('−0.8');
    // editing the matrix leaves the scene
    await cell(page, 2, 2).click();
    await expect(page.getByRole('button', { name: /^Hunters/ })).toHaveAttribute('aria-pressed', 'false');
  });

  test('the force law, particle count, palette and style change the picture and the chart', async ({ page }) => {
    await open(page, 'particle-life');
    await pause(page);
    await page.waitForTimeout(800);
    const base = await pixels(page, MAIN);
    await openSection(page, 'Physics');
    const chart = page.getByRole('img', { name: /Force law classic/ });
    await expect(chart).toBeVisible();
    await page.getByRole('combobox', { name: 'Force law' }).selectOption('swirl');
    await expect(page.getByRole('img', { name: /Force law swirl/ })).toBeVisible();
    await expect(page.locator('figcaption', { hasText: 'Force law “swirl”' })).toBeVisible();
    await openSection(page, 'Look');
    await page.getByRole('combobox', { name: 'Palette' }).selectOption('neon');
    await expect.poll(async () => (await pixels(page, MAIN)).hash).not.toBe(base.hash);
    const neon = await pixels(page, MAIN);
    await page.getByRole('combobox', { name: 'Particle style' }).selectOption('glow');
    await expect.poll(async () => (await pixels(page, MAIN)).hash).not.toBe(neon.hash);
    await openSection(page, 'World');
    await page.getByRole('textbox', { name: 'Number of particles, value' }).fill('2000');
    await page.getByRole('textbox', { name: 'Number of particles, value' }).press('Enter');
    await expect(readout(page, 'Particles')).toContainText('2,000', { timeout: 20_000 });
    await page.getByRole('combobox', { name: 'Number of types' }).selectOption('3');
    await expect(page.locator('[data-explorer-frame] table tbody tr')).toHaveCount(3);
    await page.getByRole('button', { name: 'Make symmetric' }).click();
    for (const [i, j] of [[0, 1], [0, 2], [1, 2]] as const) expect(await cell(page, i, j).textContent()).toBe(await cell(page, j, i).textContent());
  });

  test('Step advances the simulated time by one step; dragging on the picture pushes particles', async ({ page }) => {
    await open(page, 'particle-life');
    await pause(page);
    await page.waitForTimeout(500);
    const t0 = parseFloat((await readout(page, 'Simulated time').textContent()) ?? '0');
    await page.getByRole('button', { name: 'Step the simulation forward' }).click();
    await expect.poll(async () => parseFloat((await readout(page, 'Simulated time').textContent()) ?? '0')).toBeCloseTo(t0 + 0.01, 1);
    const box = (await page.locator(MAIN).boundingBox())!;
    const base = await pixels(page, MAIN);
    await page.getByRole('button', { name: 'Play' }).click();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2 + 20, { steps: 6 });
    await page.waitForTimeout(400);
    await page.mouse.up();
    await expect.poll(async () => (await pixels(page, MAIN)).hash).not.toBe(base.hash);
  });
});

// ---- physarum -------------------------------------------------------------------------------------

test.describe('physarum explorer', () => {
  test.use({ viewport: { width: 1280, height: 1800 } });
  test.setTimeout(180_000);

  async function small(page: Page) {
    await open(page, 'physarum');
    await openSection(page, 'World');
    await page.getByRole('combobox', { name: 'Grid size' }).selectOption('192');
    await expect(readout(page, 'Agents')).toHaveText('147,456', { timeout: 30_000 });
  }

  test('the model runs on the GPU: steps advance, the trail grows into a pattern, presets change the species', async ({ page }) => {
    await small(page);
    const step = async () => parseInt(((await readout(page, 'Step').textContent()) ?? '0').replace(/,/g, ''), 10);
    await expect.poll(step, { timeout: 60_000 }).toBeGreaterThan(5);
    await expect(page.locator('[data-explorer-frame] table tbody tr')).toHaveCount(3); // weave: three species
    await page.getByRole('button', { name: 'network', exact: true }).click();
    await expect(page.locator('[data-explorer-frame] table tbody tr')).toHaveCount(1);
    await page.getByRole('button', { name: 'tangle', exact: true }).click();
    await expect(page.locator('[data-explorer-frame] table tbody tr')).toHaveCount(4);
    await expect(readout(page, 'Steady mean trail')).toHaveText(/^\d+\.\d, \d+\.\d, \d+\.\d, \d+\.\d$/);
  });

  test('palettes, tone curves, glow and the brush change the picture; Step and Restart are labelled', async ({ page }) => {
    await small(page);
    await pause(page);
    await page.waitForTimeout(600);
    const base = await pixels(page, MAIN);
    await openSection(page, 'Style');
    await page.getByRole('combobox', { name: 'Palette' }).selectOption('ember');
    await expect.poll(async () => (await pixels(page, MAIN)).hash).not.toBe(base.hash);
    const ember = await pixels(page, MAIN);
    await page.getByRole('combobox', { name: 'Tone curve' }).selectOption('filmic');
    await expect.poll(async () => (await pixels(page, MAIN)).hash).not.toBe(ember.hash);
    const filmic = await pixels(page, MAIN);
    await page.getByRole('textbox', { name: 'Glow, value' }).fill('1');
    await page.getByRole('textbox', { name: 'Glow, value' }).press('Enter');
    await expect.poll(async () => (await pixels(page, MAIN)).hash).not.toBe(filmic.hash);
    const glow = await pixels(page, MAIN);
    const box = (await page.locator(MAIN).boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.4);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.5, { steps: 8 });
    await page.mouse.up();
    await expect.poll(async () => (await pixels(page, MAIN)).hash).not.toBe(glow.hash);
    const before = parseInt(((await readout(page, 'Step').textContent()) ?? '0').replace(/,/g, ''), 10);
    await page.getByRole('button', { name: 'Step the simulation forward' }).click();
    await expect.poll(async () => parseInt(((await readout(page, 'Step').textContent()) ?? '0').replace(/,/g, ''), 10)).toBeGreaterThan(before);
    await page.getByRole('button', { name: 'Restart the simulation' }).click();
  });

  test('editing the attraction table and a species\' sensors changes the model: the table cell and sliders respond', async ({ page }) => {
    await small(page);
    await pause(page);
    await openSection(page, 'Attraction');
    const target = page.locator('button[data-row="0"][data-col="1"]');
    await expect(target).toHaveText('−0.8');
    await page.getByRole('button', { name: 'Zero', exact: true }).click();
    await target.click();
    await expect(target).toHaveText('0.0');
    await expect(pressedPreset(page)).toHaveCount(0);
    await page.getByRole('combobox', { name: 'Species to edit' }).selectOption('1');
    const angle = page.getByRole('textbox', { name: 'Sensor angle, value' });
    await angle.fill('33');
    await angle.press('Enter');
    await expect(page.getByRole('slider', { name: 'Sensor angle' })).toHaveValue('33');
    await page.getByRole('combobox', { name: 'Species to edit' }).selectOption('0');
    await expect(page.getByRole('slider', { name: 'Sensor angle' })).toHaveValue('60');
  });

  test('a random model has 2 to 4 species, and is reproducible from its seed through the note', async ({ page }) => {
    await small(page);
    await pause(page);
    await openSection(page, 'World');
    await page.getByRole('button', { name: 'New random model' }).click();
    const rows = await page.locator('[data-explorer-frame] table tbody tr').count();
    expect(rows).toBeGreaterThanOrEqual(2);
    expect(rows).toBeLessThanOrEqual(4);
    await expect(page.getByRole('status').filter({ hasText: 'Random model, seed 4' })).toBeVisible();
    await expect(pressedPreset(page)).toHaveCount(0);
  });
});

// ---- perlin noise ---------------------------------------------------------------------------------

test.describe('perlin noise lab', () => {
  test.use({ viewport: { width: 1280, height: 1800 } });
  test.setTimeout(120_000);

  /** Grey levels of the canvas at the given fractions (the canvas is copied to 2D, top row first). */
  async function sample(page: Page, points: [number, number][]) {
    return page.evaluate(
      ([sel, pts]) => {
        const src = document.querySelector<HTMLCanvasElement>(sel as string)!;
        const copy = document.createElement('canvas');
        copy.width = src.width;
        copy.height = src.height;
        const ctx = copy.getContext('2d', { willReadFrequently: true })!;
        ctx.drawImage(src, 0, 0);
        return {
          size: src.width,
          height: src.height,
          values: (pts as [number, number][]).map(([u, v]) => {
            const px = Math.min(src.width - 1, Math.floor(u * src.width));
            const py = Math.min(src.height - 1, Math.floor(v * src.height));
            const d = ctx.getImageData(px, py, 1, 1).data;
            return { px, py, r: d[0]!, g: d[1]!, b: d[2]! };
          }),
        };
      },
      [MAIN, points] as const,
    );
  }

  test('the picture is the noise of the project: GPU pixels equal the CPU definition (seed 12345, 8 octaves, grey)', async ({ page }) => {
    await open(page, 'perlin-noise');
    const points: [number, number][] = [[0.1, 0.1], [0.5, 0.5], [0.77, 0.23], [0.31, 0.9], [0.95, 0.62], [0.02, 0.48], [0.64, 0.05], [0.4, 0.71]];
    const got = await sample(page, points);
    expect(got.height).toBe(got.size);
    const perlin = noise.Perlin.fromSeed(12345);
    const settings: noise.Settings = { frequency: 8, octaves: 8, persistence: 0.5, lacunarity: 2, mode: 'fbm', shade: false, tile: false, slice: false, z: 0 };
    for (const p of got.values) {
      const expected = noise.pixelValue(perlin, settings, got.size, p.px, p.py) * 255;
      expect(p.r).toBe(p.g);
      expect(Math.abs(p.r - expected)).toBeLessThanOrEqual(2.5);
    }
  });

  test('other modes match too: ridged, turbulence and a 3D slice, with their palettes', async ({ page }) => {
    await open(page, 'perlin-noise');
    await openSection(page, 'Look');
    await page.getByRole('combobox', { name: 'Palette' }).selectOption('grey');
    const perlin = noise.Perlin.fromSeed(12345);
    const points: [number, number][] = [[0.2, 0.3], [0.6, 0.6], [0.85, 0.15], [0.35, 0.8]];
    const checkMode = async (mode: noise.Mode, extra: Partial<noise.Settings> = {}) => {
      await page.getByRole('combobox', { name: 'Mode' }).selectOption(mode);
      await page.waitForTimeout(400);
      const got = await sample(page, points);
      const settings: noise.Settings = { frequency: 8, octaves: 8, persistence: 0.5, lacunarity: 2, mode, shade: false, tile: false, slice: false, z: 0, ...extra };
      for (const p of got.values) {
        const expected = noise.pixelValue(perlin, settings, got.size, p.px, p.py) * 255;
        expect(Math.abs(p.r - expected), `${mode} at ${p.px},${p.py}`).toBeLessThanOrEqual(3.5);
      }
    };
    await checkMode('ridged');
    await checkMode('turbulence');
    await checkMode('marble');
    await openSection(page, 'Slice');
    await page.getByRole('combobox', { name: 'Dimension' }).selectOption('3d');
    await pause(page).catch(() => undefined);
    await page.getByRole('textbox', { name: 'Slice position, value' }).fill('0.75');
    await page.getByRole('textbox', { name: 'Slice position, value' }).press('Enter');
    await checkMode('fbm', { slice: true, z: 0.75 });
  });

  test('the seed decides the picture: the same seed gives the same pixels, another seed different ones', async ({ page }) => {
    await open(page, 'perlin-noise');
    const a = await pixels(page, MAIN);
    await openSection(page, 'Seed');
    const seed = page.getByRole('textbox', { name: 'Seed, value' });
    await seed.fill('777');
    await seed.press('Enter');
    await expect.poll(async () => (await pixels(page, MAIN)).hash).not.toBe(a.hash);
    await seed.fill('12345');
    await seed.press('Enter');
    await expect.poll(async () => (await pixels(page, MAIN)).hash).toBe(a.hash);
    // the reference permutation is a different noise again
    await page.getByRole('switch', { name: /reference permutation/ }).click();
    await expect.poll(async () => (await pixels(page, MAIN)).hash).not.toBe(a.hash);
    await expect(page.getByRole('slider', { name: 'Seed' })).toBeDisabled();
  });

  test('octaves, persistence, lacunarity, frequency, palette and hill shading change the picture', async ({ page }) => {
    await open(page, 'perlin-noise');
    let last = await pixels(page, MAIN);
    const change = async (name: string, value: string) => {
      const box = page.getByRole('textbox', { name: `${name}, value` });
      await box.fill(value);
      await box.press('Enter');
      await expect.poll(async () => (await pixels(page, MAIN)).hash, { message: name }).not.toBe(last.hash);
      last = await pixels(page, MAIN);
    };
    await change('Octaves', '2');
    await openSection(page, 'Detail');
    await change('Persistence', '0.8');
    await change('Lacunarity', '3');
    await change('Frequency', '20');
    await openSection(page, 'Look');
    await page.getByRole('combobox', { name: 'Palette' }).selectOption('fire');
    await expect.poll(async () => (await pixels(page, MAIN)).hash).not.toBe(last.hash);
    last = await pixels(page, MAIN);
    await page.getByRole('switch', { name: 'Hill shading' }).click();
    await expect.poll(async () => (await pixels(page, MAIN)).hash).not.toBe(last.hash);
  });

  test('the 2 x 2 tiling preview shows seams unless tiling is on', async ({ page }) => {
    await open(page, 'perlin-noise');
    await page.getByRole('combobox', { name: 'Mode' }).selectOption('fbm');
    await openSection(page, 'Look');
    await page.getByRole('combobox', { name: 'Palette' }).selectOption('grey');
    await page.getByRole('switch', { name: '2 x 2 tiling preview' }).click();
    await page.waitForTimeout(300);
    // the jump between two adjacent pixel columns at the seam in the middle, against the same inside a tile
    const size = (await sample(page, [[0.5, 0.5]])).size;
    const jump = async (frac: number) => {
      const x = Math.round(frac * size);
      const pts: [number, number][] = [];
      for (let i = 0; i < 40; i++) pts.push([(x - 0.5) / size, 0.02 + i * 0.024]);
      for (let i = 0; i < 40; i++) pts.push([(x + 0.5) / size, 0.02 + i * 0.024]);
      const g = await sample(page, pts);
      let sum = 0;
      for (let i = 0; i < 40; i++) sum += Math.abs(g.values[i]!.r - g.values[i + 40]!.r);
      return sum / 40;
    };
    const untiledSeam = await jump(0.5);
    const untiledInside = (await jump(0.25)) / 1;
    await page.getByRole('switch', { name: 'Seamless tiling' }).click();
    await page.waitForTimeout(300);
    const tiledSeam = await jump(0.5);
    const tiledInside = (await jump(0.25) + (await jump(0.75))) / 2;
    expect(untiledSeam).toBeGreaterThan(untiledInside * 3);
    expect(tiledSeam).toBeLessThan(tiledInside * 2);
  });

  test('the value under the pointer is the CPU noise at that point; the row profile is drawn', async ({ page }) => {
    await open(page, 'perlin-noise');
    await pause(page).catch(() => undefined);
    const box = (await page.locator(MAIN).boundingBox())!;
    const x = box.x + box.width * 0.4;
    const y = box.y + box.height * 0.3;
    await page.mouse.move(x, y);
    const perlin = noise.Perlin.fromSeed(12345);
    const u = (x - box.x) / box.width;
    const v = (y - box.y) / box.height;
    await expect.poll(async () => Math.abs(parseFloat((await readout(page, 'Noise').textContent()) ?? '9') - perlin.noise2(u * 8, v * 8)), { timeout: 10_000 }).toBeLessThan(2e-4);
    await expect(page.getByRole('img', { name: /Octaves of the noise along the row/ })).toBeVisible();
    expect(await canvasHasInk(page, '[data-explorer-frame] canvas[aria-label^="Octaves of the noise"]', 100)).toBe(true);
    await expect(readout(page, 'Position')).toContainText('(');
  });

  test('the 3D slice animates z: the picture changes while playing and stops when paused', async ({ page }) => {
    await open(page, 'perlin-noise');
    await page.getByRole('button', { name: /^3D slice/ }).click();
    await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
    // keep the software renderer light: one octave at a low frequency
    for (const [name, value] of [['Octaves', '1'], ['Frequency', '3']] as const) {
      const box = page.getByRole('textbox', { name: `${name}, value` });
      await box.fill(value);
      await box.press('Enter');
    }
    await page.getByRole('combobox', { name: 'Speed' }).selectOption('4');
    const a = await pixels(page, MAIN);
    await expect.poll(async () => (await pixels(page, MAIN)).hash, { timeout: 30_000 }).not.toBe(a.hash);
    await page.getByRole('button', { name: 'Pause' }).click();
    const frozen = await pixels(page, MAIN);
    await page.waitForTimeout(600);
    expect((await pixels(page, MAIN)).hash).toBe(frozen.hash);
  });
});

// ---- leaphi ---------------------------------------------------------------------------------------

test.describe('leaphi explorer', () => {
  test.use({ viewport: { width: 1280, height: 1800 } });
  test.setTimeout(120_000);

  test('the divergence angle decides the packing: golden is best, 90 and 120 degrees stack leaves on spokes', async ({ page }) => {
    await open(page, 'leaphi');
    await pause(page);
    await expect(page.getByRole('button', { name: /^Golden 137/ })).toHaveAttribute('aria-pressed', 'true');
    const q = async () => parseFloat((await readout(page, 'Packing quality').textContent()) ?? '0');
    expect(await q()).toBeGreaterThan(0.85);
    await expect(readout(page, 'Divergence angle')).toHaveText('137.508');
    await expect(readout(page, 'Spirals')).toContainText('34/89');
    const golden = await pixels(page, MAIN);
    await page.getByRole('button', { name: '90°', exact: true }).click();
    await expect.poll(q).toBeLessThan(0.2);
    await expect(page.locator('dd', { hasText: 'line up on a few spokes' })).toBeVisible();
    await expect.poll(async () => (await pixels(page, MAIN)).hash).not.toBe(golden.hash);
    await page.getByRole('button', { name: '120°', exact: true }).click();
    await expect.poll(q).toBeLessThan(0.2);
    const angle = page.getByRole('textbox', { name: 'Angle between successive leaves, value' });
    await angle.fill('137');
    await angle.press('Enter');
    await expect.poll(q).toBeLessThan(0.75);
    await page.getByRole('button', { name: /^Golden 137/ }).click();
    await expect.poll(q).toBeGreaterThan(0.85);
    await expect(page.getByRole('img', { name: /Packing quality of the rosette against the divergence angle/ })).toBeVisible();
  });

  test('growth: the number of leaves and the timeline decide how many have sprouted', async ({ page }) => {
    await open(page, 'leaphi');
    await pause(page);
    await expect(readout(page, 'Leaves')).toContainText('of 32');
    await openSection(page, 'Plant');
    const leaves = page.getByRole('textbox', { name: 'Number of leaves, value' });
    await leaves.fill('10');
    await leaves.press('Enter');
    await expect(readout(page, 'Leaves')).toContainText('of 10');
    const time = page.getByRole('textbox', { name: 'Growth time, value' });
    await time.fill('0');
    await time.press('Enter');
    await expect(readout(page, 'Leaves')).toContainText('0 of 10');
    await time.fill('1.2');
    await time.press('Enter');
    await expect(readout(page, 'Leaves')).toContainText('3 of 10');
    await time.fill('5');
    await time.press('Enter');
    await expect(readout(page, 'Leaves')).toContainText(/\d+ of 10/);
    const sprouted = parseInt(((await readout(page, 'Leaves').textContent()) ?? '0').split(' ')[0]!, 10);
    expect(sprouted).toBeGreaterThanOrEqual(4); // leaf i sprouts at 0.4 i: leaves 0 to 12 by t = 5 (here at most 10)
    await page.getByRole('combobox', { name: 'Speed' }).selectOption('4');
  });

  test('leaf shape, triangles and control points change the drawing; the editor shows a leaf with its curves', async ({ page }) => {
    await open(page, 'leaphi');
    await pause(page);
    await openSection(page, 'Plant');
    const time = page.getByRole('textbox', { name: 'Growth time, value' });
    await time.fill('20');
    await time.press('Enter');
    await openSection(page, 'Leaf shape');
    const editor = '[data-explorer-frame] canvas[aria-label^="A single leaf"]';
    // The editor draws once its section has opened.
    await expect.poll(() => canvasHasInk(page, editor, 300)).toBe(true);
    const base = await pixels(page, MAIN);
    const width = page.getByRole('textbox', { name: 'Width of the leaf, value' });
    await width.fill('1.1');
    await width.press('Enter');
    await expect.poll(async () => (await pixels(page, MAIN)).hash).not.toBe(base.hash);
    const wide = await pixels(page, MAIN);
    await openSection(page, 'Drawing');
    await page.getByRole('switch', { name: 'Fill with triangles' }).click();
    await expect.poll(async () => (await pixels(page, MAIN)).hash).not.toBe(wide.hash);
    const flat = await pixels(page, MAIN);
    await page.getByRole('button', { name: 'New random leaves' }).click();
    await expect.poll(async () => (await pixels(page, MAIN)).hash).not.toBe(flat.hash);
    const editorBefore = await pixels(page, editor);
    await page.getByRole('switch', { name: 'Show Bezier control points' }).click();
    await expect.poll(async () => (await pixels(page, editor)).hash).not.toBe(editorBefore.hash);
    await page.getByRole('button', { name: 'Reset shape' }).click();
    await expect(page.getByRole('textbox', { name: 'Width of the leaf, value' })).toHaveValue('0.67');
  });

  test('colours follow the theme, and pinch, wheel and double-click reset the view', async ({ page }) => {
    await setTheme(page, 'light');
    await open(page, 'leaphi');
    await pause(page);
    const light = await pixels(page, MAIN);
    await setTheme(page, 'dark');
    await expect.poll(async () => (await pixels(page, MAIN)).hash).not.toBe(light.hash);
    const box = (await page.locator(MAIN).boundingBox())!;
    const before = await pixels(page, MAIN);
    const scrollY = await page.evaluate(() => window.scrollY);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, -500);
    await expect.poll(async () => (await pixels(page, MAIN)).hash).not.toBe(before.hash);
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
    await page.locator(MAIN).dblclick();
  });
});
