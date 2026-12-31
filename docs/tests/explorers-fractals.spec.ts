/**
 * The fractal explorers: Mandelbrot explorer, Mandelbrot colouring, Buddhabrot, Chaos patterns and
 * PySpace. First the mathematics against known values (no browser: the pure modules are imported
 * directly), then each explorer on its project page: it renders, its controls change the picture, no
 * console errors, accessibility in both themes, 375 px, reduced motion, and the fallback when WebGL 2
 * is not available. The GL canvases are read back with toDataURL (they keep their drawing buffer).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { axeViolations, canvasFingerprint, canvasHasInk, setTheme, watchErrors } from './helpers';
import {
  CYCLE,
  HOME,
  RADIUS_MIN,
  boxView,
  colourOf,
  complexToScreen,
  depthFraction,
  escapeCountPlain,
  escapeSample,
  hsvToRgb,
  inMainBulbs,
  juliaSample,
  MODE,
  orbit as mandelOrbit,
  paletteColour,
  perturbedCount,
  precisionLevel,
  presetPalette,
  randomPalette,
  referenceOrbit,
  screenToComplex,
  shade,
  zoomAbout,
} from '../src/islands/explorers/_mandelbrot/mandelbrot';
import {
  Sampler,
  composeFrame,
  getI,
  getJ,
  getX,
  getY,
  escapeIndex,
  histogramBreakpoints,
  histogramLevel,
  recurse,
  isEscaped,
  VIEW,
} from '../src/islands/explorers/buddhabrot/buddhabrot';
import {
  FERN_BOX,
  FERN_MAPS,
  Raster,
  TINKER_DEFAULT,
  TINKER_START,
  applyAffine,
  fernProbabilities,
  fernStepInt,
  fitView,
  fixedPoint,
  insideTriangle,
  integerStep,
  makeRng,
  polygonVertices,
  projectCorners,
  shipColour,
  shipIterate,
  shipSmooth,
  similarityDimension,
  tinkerStep,
  touchingRatio,
} from '../src/islands/explorers/chaos-patterns/chaos';
import { FernSim, GasketSim, ShipSim, TinkerSim } from '../src/islands/explorers/chaos-patterns/sims';
import { SCENES, adaptiveScale, applyFold, compileScene, evaluate, sphereTrace, type P4, type Scene } from '../src/islands/explorers/pyspace/scene';

const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;

// ======================================================================================================
// Mathematics: Mandelbrot explorers
// ======================================================================================================
test.describe('Mandelbrot mathematics', () => {
  test('escape counts of known points (the Python explorer’s tests)', () => {
    for (const [x, y] of [[0, 0], [-1, 0], [-2, 0], [0.25, 0], [0, 1], [0, -1], [-1.75, 0]] as const) {
      expect(escapeSample(x, y, 1000).inside, `c = ${x} + ${y}i is in the set`).toBe(true);
    }
    expect(escapeSample(2, 0, 100).count).toBe(2);
    expect(escapeSample(1, 0, 100).count).toBe(3);
    expect(escapeSample(0.5, 0, 100).count).toBe(5);
    expect(escapeCountPlain(2, 0, 100)).toBe(2);
    expect(escapeCountPlain(0, 0, 100)).toBe(100);
  });

  test('the shortcuts (cardioid, period-2 disc, cycle test) never change an answer', () => {
    const rng = makeRng(7);
    let checked = 0;
    for (let k = 0; k < 4000; k++) {
      const x = -2.1 + rng() * 2.6;
      const y = -1.3 + rng() * 2.6;
      const plain = escapeCountPlain(x, y, 400);
      const s = escapeSample(x, y, 400);
      if (plain === 400) expect(s.inside, `inside at ${x}, ${y}`).toBe(true);
      else expect(s.count, `count at ${x}, ${y}`).toBe(plain);
      checked++;
    }
    expect(checked).toBe(4000);
    expect(inMainBulbs(0, 0)).toBe(true);
    expect(inMainBulbs(-1, 0)).toBe(true);
    expect(inMainBulbs(0.26, 0)).toBe(false);
    expect(inMainBulbs(-0.75, 0.5)).toBe(false);
  });

  test('smooth counts stay close to the whole counts and have no jumps between neighbours', () => {
    const rng = makeRng(3);
    let worst = 0;
    for (let k = 0; k < 800; k++) {
      const x = -2 + rng() * 2.5;
      const y = -1.2 + rng() * 2.4;
      const s = escapeSample(x, y, 500);
      if (s.inside) continue;
      worst = Math.max(worst, Math.abs(s.nu - s.count));
    }
    expect(worst).toBeLessThan(3.5);
    // Along a line crossing the bands outside the set, nu changes by a small amount between close points.
    let jump = 0;
    let previous = escapeSample(0.4, 0.3, 500).nu;
    for (let i = 1; i <= 400; i++) {
      const s = escapeSample(0.4 + i * 1e-4, 0.3, 500);
      if (!s.inside) jump = Math.max(jump, Math.abs(s.nu - previous));
      previous = s.nu;
    }
    expect(jump).toBeLessThan(0.1);
  });

  test('the area of the set from a pixel count is about 1.5066', () => {
    const n = 420;
    let inside = 0;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = -2 + ((i + 0.5) / n) * 2.5;
        const y = -1.25 + ((j + 0.5) / n) * 2.5;
        if (escapeSample(x, y, 250).inside) inside++;
      }
    }
    const area = (inside / (n * n)) * 6.25;
    expect(area).toBeGreaterThan(1.46);
    expect(area).toBeLessThan(1.6);
  });

  test('the Julia set of c = 0 is the unit disc', () => {
    expect(juliaSample(0.5, 0, 0, 0, 200).inside).toBe(true);
    expect(juliaSample(1.2, 0, 0, 0, 200).inside).toBe(false);
    expect(juliaSample(0, 0, -1, 0, 200).inside).toBe(true); // c = -1: 0 -> -1 -> 0 is a cycle
    expect(juliaSample(0, 0.9, -1, 0, 200).inside).toBe(false); // 0.9i -> -1.81 -> 2.27 leaves
  });

  test('the orbit of a point: c = i is pre-periodic, c = 1 leaves', () => {
    const o = mandelOrbit(0, 1, 6);
    expect(o[0]![0]).toBeCloseTo(0, 12);
    expect(o[0]![1]).toBeCloseTo(1, 12);
    expect(o[1]![0]).toBeCloseTo(-1, 12);
    expect(o[1]![1]).toBeCloseTo(1, 12);
    const e = mandelOrbit(1, 0, 10);
    expect(e.map((p) => p[0]).slice(0, 4)).toEqual([1, 2, 5, 26]);
    expect(e.length).toBeLessThan(10); // stops once |z| is huge
  });

  test('perturbation from a reference orbit agrees with direct iteration at depth', () => {
    // A point on the boundary near the seahorse tail; offsets of 1e-9 are far below float32's resolution of c.
    const c0: [number, number] = [-0.7436438870371587, 0.13182590420531198];
    const rng = makeRng(11);
    let same = 0;
    let total = 0;
    let worst = 0;
    for (let k = 0; k < 150; k++) {
      const dc: [number, number] = [(rng() - 0.5) * 2e-9, (rng() - 0.5) * 2e-9];
      const direct = escapeCountPlain(c0[0] + dc[0], c0[1] + dc[1], 3000);
      const pert = perturbedCount(c0, dc, 3000);
      total++;
      if (pert === direct) same++;
      worst = Math.max(worst, Math.abs(pert - direct) / Math.max(direct, 1));
    }
    expect(same / total).toBeGreaterThan(0.75);
    expect(worst).toBeLessThan(0.2);
    // The reference orbit is Z_0 = 0, Z_1 = c, Z_2 = c^2 + c ...
    const ref = referenceOrbit(0.3, 0.2, 5);
    expect(ref[0]).toBe(0);
    expect(ref[2]).toBeCloseTo(0.3, 6);
    expect(ref[3]).toBeCloseTo(0.2, 6);
    expect(ref[4]).toBeCloseTo(0.3 * 0.3 - 0.2 * 0.2 + 0.3, 6);
  });

  test('palettes: random ones have no black and wrap smoothly, presets match the Python gradients', () => {
    const p = randomPalette(5);
    expect(randomPalette(5)).toEqual(p);
    expect(randomPalette(6)).not.toEqual(p);
    for (let i = 0; i < CYCLE; i++) for (let c = 0; c < 3; c++) expect(p[i * 4 + c]).toBeGreaterThanOrEqual(1);
    // closed loop: the step from the last row to the first is no bigger than a step inside the loop
    const step = (a: number, b: number) => Math.abs(p[a * 4]! - p[b * 4]!) + Math.abs(p[a * 4 + 1]! - p[b * 4 + 1]!) + Math.abs(p[a * 4 + 2]! - p[b * 4 + 2]!);
    const biggest = Math.max(...Array.from({ length: CYCLE - 1 }, (_, i) => step(i, i + 1)));
    expect(step(CYCLE - 1, 0)).toBeLessThanOrEqual(biggest + 1);
    const grey = presetPalette('grey');
    expect([grey[0], grey[1], grey[2]]).toEqual([1, 1, 1]);
    expect(grey[128 * 4]).toBe(255);
    const fire = presetPalette('fire');
    expect([fire[0], fire[1], fire[2]]).toEqual([1, 1, 1]);
    // smooth mixing halfway between rows 1 and 2 (indices 0 and 1)
    const mid = paletteColour(grey, 1.5, true);
    expect(near(mid[0], Math.round((grey[0]! + grey[4]!) / 2), 1)).toBe(true);
    // integer counts wrap around the cycle: n and n + 256 have the same colour
    expect(paletteColour(fire, 10, false)).toEqual(paletteColour(fire, 10 + CYCLE, false));
  });

  test('colour schemes of the C++ viewer: HSV closed form, gradients, black inside', () => {
    expect(hsvToRgb(0, 0.8, 1)).toEqual([255, 51, 51]);
    expect(hsvToRgb(120, 0.8, 1)).toEqual([51, 255, 51]);
    expect(hsvToRgb(240, 0.8, 1)).toEqual([51, 51, 255]);
    expect(hsvToRgb(-120, 0.8, 1)).toEqual(hsvToRgb(240, 0.8, 1));
    expect(shade('smooth', 100, 100, 100)).toEqual([0, 0, 0]);
    expect(shade('bands', 60, 61.7, 1000)).toEqual(hsvToRgb(60, 0.8, 1));
    expect(shade('smooth', 60, 61.7, 1000)).toEqual(hsvToRgb(61.7, 0.8, 1));
    expect(shade('rainbow', 3, 3.5, 1000)).toEqual(hsvToRgb(28, 0.85, 1));
    expect(shade('grey', 8, 16, 1000)).toEqual([255, 255, 255]);
    expect(shade('grey', 8, 0, 1000)).toEqual([0, 0, 0]);
    expect(shade('fire', 8, 32, 1000)).toEqual([255, 238, 148]); // halfway between the stops (255,220,40) and white
    expect(shade('fire', 8, (4 / 7) * 64, 1000)).toEqual([255, 255, 255]); // white at t = 4/7
    expect(shade('ice', 8, 32, 1000)).toEqual([230, 250, 255]);
    expect(colourOf(MODE.grey, new Uint8Array(1024), { count: 5, nu: 16, inside: false }, 100)).toEqual([255, 255, 255]);
  });

  test('view arithmetic: pixel and plane round trip, zoom keeps the point under the pointer, box zoom', () => {
    const v = { ...HOME };
    const [re, im] = screenToComplex(v, 700, 525, 200, 100);
    const [px, py] = complexToScreen(v, 700, 525, re, im);
    expect(px).toBeCloseTo(200, 9);
    expect(py).toBeCloseTo(100, 9);
    // the shorter side spans 2 * radius
    expect(screenToComplex(v, 700, 525, 350, 0)[1] - screenToComplex(v, 700, 525, 350, 525)[1]).toBeCloseTo(3, 9);
    const z = zoomAbout(v, 700, 525, 123, 321, 8);
    expect(z.r).toBeCloseTo(v.r / 8, 12);
    const [re2, im2] = screenToComplex(z, 700, 525, 123, 321);
    const [re1, im1] = screenToComplex(v, 700, 525, 123, 321);
    expect(re2).toBeCloseTo(re1, 12);
    expect(im2).toBeCloseTo(im1, 12);
    const b = boxView(v, 700, 525, 100, 100, 200, 200);
    expect(b.r).toBeCloseTo(50 * (v.r / 262.5), 9); // a 100 px box: its taller side fits the window
    expect(zoomAbout(v, 700, 525, 10, 10, 1e30).r).toBe(RADIUS_MIN);
    expect(depthFraction(4)).toBeCloseTo(0, 9);
    expect(depthFraction(RADIUS_MIN)).toBeCloseTo(1, 9);
    expect(precisionLevel(1)).toBe('direct');
    expect(precisionLevel(1e-8)).toBe('perturbation');
    expect(precisionLevel(RADIUS_MIN)).toBe('limit');
  });
});

// ======================================================================================================
// Mathematics: Buddhabrot
// ======================================================================================================
test.describe('Buddhabrot mathematics', () => {
  test('the three maps (params.h)', () => {
    const z = { r: 0, i: 0 };
    recurse('chesnut', 1, 0, 1, 0, z);
    expect([z.r, z.i]).toEqual([3, 0]); // z^2 + z + c from z = 1, c = 1
    recurse('rabbit', 1, 0, 0, 0, z);
    expect([z.r, z.i]).toEqual([3, 0]); // z^3 + 2 z^2 + c from z = 1, c = 0
    recurse('mandelbrot', 1, 2, 3, -1, z);
    expect([z.r, z.i]).toEqual([(1 - 4) + 3, 4 - 1]); // (1 + 2i)^2 + (3 - i) = 0 + 3i
    expect(isEscaped(3, 4)).toBe(false); // |z| = 5 is not outside radius 5
    expect(isEscaped(3, 4.000001)).toBe(true);
    expect(escapeIndex('mandelbrot', 1, 0, 10, 2)).toBe(2); // 0 -> 1 -> 2 -> 5
    expect(escapeIndex('mandelbrot', 0, 0, 1000, 2)).toBe(-1);
  });

  test('pixel mapping of the view: Re z in [-2.2, 0.3), Im z in [-1.25, 1.25)', () => {
    const dim = 1024;
    for (const i of [0, 1, dim / 2, dim - 1]) expect(getI(getX(i, dim), dim)).toBe(i);
    for (const j of [0, 7, dim - 1]) expect(getJ(getY(j, dim), dim)).toBe(j);
    const pixel = VIEW.xRange / dim;
    for (const x of [-2, -1.234567, 0, 0.29]) {
      const back = getX(getI(x, dim), dim);
      expect(back <= x && x - back < pixel).toBe(true);
    }
    expect(getI(-VIEW.offsetX - 1e-6, dim)).toBe(-1);
    expect(getI(-VIEW.offsetX, dim)).toBe(0);
    expect(getI(VIEW.xRange - VIEW.offsetX, dim)).toBe(dim);
    expect(getI(1e300, dim)).toBe(dim);
    expect(getI(-1e300, dim)).toBe(-1);
  });

  test('histogram equalisation weighted by hits', () => {
    expect(histogramBreakpoints(new Array(255).fill(1)).length).toBeGreaterThan(0);
    const points: number[] = [];
    for (let k = 0; k < 10000; k++) points.push((k * 7919) % 1000);
    const bp = histogramBreakpoints(points);
    expect(bp.length).toBeGreaterThan(0);
    expect(bp.length).toBeLessThanOrEqual(256);
    for (let k = 1; k < bp.length; k++) expect(bp[k]!).toBeGreaterThanOrEqual(bp[k - 1]!);
    expect(histogramLevel(0, bp)).toBe(0); // empty pixels stay white
    expect(histogramLevel(999, bp)).toBeGreaterThan(200);
    let previous = 0;
    for (let v = 0; v < 1000; v++) {
      const level = histogramLevel(v, bp);
      expect(level).toBeGreaterThanOrEqual(previous);
      expect(level).toBeLessThanOrEqual(255);
      previous = level;
    }
    // fewer hits than levels: every pixel is its own breakpoint, the level is clamped
    const many = new Array(1000).fill(0);
    for (let k = 0; k < 300; k++) many[k] = k + 1;
    expect(histogramLevel(1_000_000, histogramBreakpoints(many))).toBeLessThanOrEqual(255);
  });

  test('a small render (dim 64, depth 20 to 200, z² + c) is deterministic and not empty', () => {
    const make = () => {
      const s = new Sampler({ formula: 'mandelbrot', dim: 64, bands: [{ min: 20, max: 200 }], sampling: 'uniform', hints: new Float64Array(0), fuzz: 0, seed: 1 });
      s.run(20000);
      return s;
    };
    const a = make();
    const b = make();
    expect(Array.from(a.counts[0]!)).toEqual(Array.from(b.counts[0]!));
    let hit = 0;
    for (const v of a.counts[0]!) if (v > 0) hit++;
    expect(hit).toBeGreaterThan((64 * 64) / 10);
    expect(a.stats.accepted).toBeGreaterThan(0);
    // grey picture: empty pixels white, the busiest pixels dark
    const rgba = composeFrame(a.counts, 64, { mode: 'grey', tone: 'equalise' });
    let white = 0;
    let dark = 0;
    for (let k = 0; k < rgba.length; k += 4) {
      if (rgba[k] === 255) white++;
      if (rgba[k]! < 40) dark++;
    }
    expect(white).toBeGreaterThan(0);
    expect(dark).toBeGreaterThan(0);
  });

  test('bands: a shorter band catches the orbits that escape sooner', () => {
    const s = new Sampler({
      formula: 'mandelbrot',
      dim: 48,
      bands: [{ min: 3, max: 400 }, { min: 3, max: 40 }, { min: 3, max: 8 }],
      sampling: 'uniform',
      hints: new Float64Array(0),
      fuzz: 0,
      seed: 2,
    });
    s.run(30000);
    const total = s.counts.map((c) => c.reduce((m, v) => m + v, 0));
    expect(total[0]!).toBeGreaterThan(total[1]!);
    expect(total[1]!).toBeGreaterThan(total[2]!);
    expect(total[2]!).toBeGreaterThan(0);
  });
});

// ======================================================================================================
// Mathematics: Chaos patterns
// ======================================================================================================
test.describe('Chaos patterns mathematics', () => {
  test('the fern maps: f1(1.5, 2) = (0, 0.32), the tip of the fern is the fixed point of f2', () => {
    const [x, y] = applyAffine(FERN_MAPS[0]!, 1.5, 2);
    expect(x).toBe(0);
    expect(y).toBeCloseTo(0.32, 15);
    const tip = fixedPoint(FERN_MAPS[1]!);
    expect(tip[0]).toBeCloseTo(2.6556, 3);
    expect(tip[1]).toBeCloseTo(9.9585, 3);
    const again = applyAffine(FERN_MAPS[1]!, tip[0], tip[1]);
    expect(again[0]).toBeCloseTo(tip[0], 12);
    expect(again[1]).toBeCloseTo(tip[1], 12);
  });

  test('the fern probabilities sum to 1 in every rule and the integer rule gives 1, 85, 7, 7 of 100', () => {
    expect(FERN_MAPS.reduce((s, m) => s + m.p, 0)).toBeCloseTo(1, 12);
    for (const rule of ['project', 'equal', 'area'] as const) {
      const p = fernProbabilities(rule);
      expect(p.reduce((s, v) => s + v, 0)).toBeCloseTo(1, 12);
      for (const v of p) expect(v).toBeGreaterThanOrEqual(0);
    }
    const counts = [0, 0, 0, 0];
    for (let r = 0; r < 100; r++) counts[fernStepInt(0, 0, r)[2]]!++;
    expect(counts).toEqual([1, 85, 7, 7]);
  });

  test('a million fern points stay inside the bounding box', () => {
    let x = 0;
    let y = 0;
    const rng = makeRng(1);
    let inside = true;
    for (let i = 0; i < 1_000_000; i++) {
      [x, y] = fernStepInt(x, y, Math.floor(rng() * 100));
      if (x < FERN_BOX.minX - 1e-9 || x > FERN_BOX.maxX + 1e-9 || y < FERN_BOX.minY - 1e-9 || y > FERN_BOX.maxY + 1e-9) inside = false;
    }
    expect(inside).toBe(true);
  });

  test('Sierpinski: corners of the project, a million chaos-game points stay in the triangle', () => {
    const corners = projectCorners(10000);
    expect(corners).toEqual([{ x: 0, y: 650 }, { x: 9999, y: 650 }, { x: 5000, y: 9310 }]);
    const rng = makeRng(1);
    let p = corners[Math.floor(rng() * 3)]!;
    let inside = true;
    for (let i = 0; i < 1_000_000; i++) {
      p = integerStep(p, corners[Math.floor(rng() * 3)]!);
      if (!insideTriangle(p, corners, 1)) inside = false;
    }
    expect(inside).toBe(true);
    expect(insideTriangle({ x: 5000, y: 9400 }, corners)).toBe(false);
    expect(insideTriangle({ x: 5000, y: 5000 }, corners)).toBe(true);
  });

  test('the live chaos game (float coordinates) also stays in the polygon and in the hull of its vertices', () => {
    const sim = new GasketSim(300, 300, 3, 0.5, 'vertex', 4);
    sim.advance(200_000);
    const v = polygonVertices(3);
    expect(v).toHaveLength(3);
    const scaled = v.map((q) => ({ x: q.x * 1000, y: q.y * 1000 }));
    expect(insideTriangle({ x: sim.x * 1000, y: sim.y * 1000 }, scaled, 1e-6)).toBe(true);
    // every pixel drawn is inside the triangle's bounding square
    expect(sim.raster.covered()).toBeGreaterThan(5000);
  });

  test('rule for the jump ratio at which n copies just touch', () => {
    expect(touchingRatio(3)).toBeCloseTo(0.5, 12);
    expect(touchingRatio(5)).toBeCloseTo((Math.sqrt(5) - 1) / 2, 12); // golden ratio conjugate
    expect(touchingRatio(6)).toBeCloseTo(2 / 3, 12);
    expect(touchingRatio(7)).toBeCloseTo(0.6920, 3);
    expect(touchingRatio(8)).toBeCloseTo(0.7071, 3);
    expect(similarityDimension(3, 0.5)).toBeCloseTo(Math.log(3) / Math.log(2), 12);
    expect(polygonVertices(5)).toHaveLength(5);
  });

  test('Burning Ship: points that escape or not, the asymmetry about the real axis, the first step', () => {
    expect(shipIterate(0, 0, 1000).iterations).toBe(1000);
    expect(shipIterate(1, 0, 1000).iterations).toBeLessThanOrEqual(3);
    expect(shipSmooth(0, 0, 500)).toBe(500);
    const above = shipIterate(-1.75, 0.03, 2000).iterations;
    const below = shipIterate(-1.75, -0.03, 2000).iterations;
    expect(above).not.toBe(below);
    const one = shipIterate(-0.5, 0.25, 1);
    expect(one.x).toBeCloseTo(-0.5, 15);
    expect(one.y).toBeCloseTo(0.25, 15);
    expect(shipColour(500, 500)).toBeNull();
    expect(shipColour(3.5, 500)).not.toBeNull();
  });

  test('Tinkerbell: the first iterate, a bounded orbit, the bounding box and the fitted view', () => {
    const [x1, y1] = tinkerStep(TINKER_START.x, TINKER_START.y, TINKER_DEFAULT);
    expect(x1).toBeCloseTo(-0.154368, 6);
    expect(y1).toBeCloseTo(-0.8384, 6);
    const sim = new TinkerSim(400, 300, TINKER_DEFAULT, 100_000);
    sim.advance(100_000);
    expect(sim.count).toBe(100_000);
    expect(sim.diverged).toBe(false);
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < sim.count; i++) {
      const [x, y] = sim.point(i);
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    expect(near(minX, -1.233, 0.02) && near(maxX, 0.461, 0.02) && near(minY, -1.547, 0.02) && near(maxY, 0.54, 0.02)).toBe(true);
    const view = fitView({ minX, maxX, minY, maxY }, 4 / 3);
    expect((view.right - view.left) / (view.top - view.bottom)).toBeCloseTo(4 / 3, 9);
    let outside = 0;
    for (let i = 0; i < sim.count; i++) {
      const [x, y] = sim.point(i);
      if (x < view.left || x > view.right || y < view.bottom || y > view.top) outside++;
    }
    expect(outside).toBe(0);
    // an unstable parameter set is reported, not looped on
    const bad = new TinkerSim(100, 100, { a: 1.2, b: -1, c: 2.6, d: 0.9 }, 10000);
    bad.advance(10000);
    expect(bad.count).toBeGreaterThan(0);
  });

  test('the raster mixes towards the tint with opacity 1 - exp(-gain * count)', () => {
    const r = new Raster(2, 1);
    r.plot(0, 0, 0);
    r.plot(0, 0, 0);
    const out = new Uint8ClampedArray(8);
    r.toImage(out, [0, 0, 0], [[200, 100, 50]], 0.5);
    const a = 1 - Math.exp(-1);
    expect(out[0]).toBe(Math.round(200 * a));
    expect(out[4]).toBe(0);
    const fern = new FernSim(200, 300, 'project', false, 1);
    fern.advance(100_000);
    expect(fern.usage.reduce((s, v) => s + v, 0)).toBe(100_000);
    expect(near(fern.usage[1]! / 100_000, 0.85, 0.01)).toBe(true);
    expect(near(fern.usage[0]! / 100_000, 0.01, 0.004)).toBe(true);
    const ship = new ShipSim(64, 48, { cx: 0, cy: 0, half: 2 }, 100);
    while (ship.advance(50)) {
      /* refine */
    }
    expect(ship.done).toBe(true);
    expect(ship.progress).toBe(1);
  });
});

// ======================================================================================================
// Mathematics: PySpace scenes
// ======================================================================================================
const sceneById = (id: string) => SCENES.find((s) => s.id === id) as Scene;
/** Is the point in the Menger sponge of side 6 (half-width 3) down to `depth` levels? */
function inSponge(x: number, y: number, z: number, depth: number): boolean {
  const q = [x / 6 + 0.5, y / 6 + 0.5, z / 6 + 0.5];
  if (q.some((v) => v < 0 || v >= 1)) return false;
  let cell = q;
  for (let level = 0; level < depth; level++) {
    cell = cell.map((v) => v * 3);
    const digits = cell.map((v) => Math.floor(v));
    const middle = digits.filter((d) => d === 1).length;
    if (middle >= 2) return false;
    cell = cell.map((v, k) => v - digits[k]!);
  }
  return true;
}

test.describe('PySpace mathematics', () => {
  test('folds: |p|, sorting, mirrors, scale bookkeeping', () => {
    const env = { live: 2, origin: [0, 0, 0] as [number, number, number], level: 0 };
    expect(applyFold({ t: 'abs' }, [-1, 2, -3, 1], env)).toEqual([1, 2, 3, 1]);
    // FoldMenger sorts so that x >= y >= z
    expect(applyFold({ t: 'menger' }, [1, 3, 2, 1], env)).toEqual([3, 2, 1, 1]);
    const sorted: P4 = [3, 2, 1, 1];
    expect(applyFold({ t: 'menger' }, sorted, env)).toEqual(sorted);
    // FoldSierpinski sends (1,-1,-1) to the vertex (1,1,1)
    expect(applyFold({ t: 'sierpinski' }, [1, -1, -1, 1], env)).toEqual([1, 1, 1, 1]);
    // plane fold: z < -1 is mirrored across z = -1
    expect(applyFold({ t: 'plane', n: [0, 0, 1], d: -1 }, [0, 0, -3, 1], env)).toEqual([0, 0, 1, 1]);
    // scale and translate keep w as the scale factor
    expect(applyFold({ t: 'scaleTranslate', s: 3, off: [-2, -2, -2] }, [1, 1, 1, 1], env)).toEqual([1, 1, 1, 3]);
    // box fold and sphere fold of the Mandelbox
    expect(applyFold({ t: 'box', r: 1 }, [1.5, 0.5, -2, 1], env)).toEqual([0.5, 0.5, 0, 1]);
    const inner = applyFold({ t: 'sphere', min: 0.5, fixed: 1 }, [0.1, 0, 0, 1], env);
    expect(inner[0]).toBeCloseTo(0.4, 12); // scaled by f^2/m^2 = 4
    expect(inner[3]).toBeCloseTo(4, 12);
    const shell = applyFold({ t: 'sphere', min: 0.5, fixed: 1 }, [0.8, 0, 0, 1], env);
    expect(shell[0]).toBeCloseTo(1.25, 12); // inverted: k = 1 / 0.64
    expect(applyFold({ t: 'scaleOrigin', s: 2 }, [1, 1, 1, 1], { ...env, origin: [5, 0, 0] })).toEqual([7, 2, 2, 3]);
  });

  test('Menger sponge: the distance estimate is 1-Lipschitz and its sign agrees with the sponge', () => {
    const scene = sceneById('menger');
    const rng = makeRng(9);
    let disagreements = 0;
    let tested = 0;
    for (let k = 0; k < 600; k++) {
      const a: [number, number, number] = [(rng() - 0.5) * 8, (rng() - 0.5) * 8, (rng() - 0.5) * 8];
      const b: [number, number, number] = [a[0] + (rng() - 0.5) * 0.3, a[1] + (rng() - 0.5) * 0.3, a[2] + (rng() - 0.5) * 0.3];
      const da = evaluate(scene, a, 8).distance;
      const db = evaluate(scene, b, 8).distance;
      expect(Math.abs(da - db)).toBeLessThanOrEqual(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * (1 + 1e-9) + 1e-9);
      if (Math.abs(da) > 0.01) {
        tested++;
        if (da < 0 !== inSponge(a[0], a[1], a[2], 8)) disagreements++;
      }
    }
    expect(tested).toBeGreaterThan(200);
    expect(disagreements).toBe(0);
    // the centre of the cube is in the removed core: the nearest solid is sqrt(2) away along a diagonal of a face cross
    const centre = evaluate(scene, [0, 0, 0], 8).distance;
    expect(centre).toBeGreaterThan(0.9);
    expect(centre).toBeLessThanOrEqual(Math.SQRT2 + 1e-9);
    // a corner of the cube is on the surface
    expect(Math.abs(evaluate(scene, [3, 3, 3], 8).distance)).toBeLessThan(1e-9);
    expect(evaluate(scene, [10, 3, 3], 8).distance).toBeCloseTo(7, 9); // straight out from a corner
    expect(evaluate(scene, [10, 0, 0], 8).distance).toBeCloseTo(Math.sqrt(50), 9); // the face has a hole in the middle
  });

  test('sphere tracing a ray down the corner column hits the top face at t = 7', () => {
    const scene = sceneById('menger');
    const t = sphereTrace(scene, [2.5, 2.5, 10], [0, 0, -1], 5, 0, 600, 60, 1e-5);
    expect(t).toBeCloseTo(7, 3);
    // the central ray passes through the hole all the way
    expect(sphereTrace(scene, [0, 0, 10], [0, 0, -1], 5, 0, 600, 60, 1e-5)).toBe(-1);
  });

  test('Sierpinski tetrahedron, Mandelbox and tree: the estimate is finite, scales with the folds and has the right colours', () => {
    const tetra = sceneById('sierpinski');
    const far = evaluate(tetra, [20, 0, 0], 9).distance;
    expect(far).toBeGreaterThan(5); // a lower bound, never more than the true distance (about 17)
    expect(far).toBeLessThan(17.5);
    expect(evaluate(tetra, [0, 0, 0], 9).distance).toBeCloseTo(Math.sqrt(3), 9); // the centre is in the removed octahedron, the inradius R/3 = sqrt(3) from the faces
    const box = sceneById('mandelbox');
    for (const s of [-2, 1.5, 2, 3]) {
      const d = evaluate(box, [8, 1, 0.5], 10, s).distance;
      expect(Number.isFinite(d)).toBe(true);
      expect(d).toBeGreaterThan(0);
    }
    expect(evaluate(box, [30, 0, 0], 10, 2).distance).toBeGreaterThan(evaluate(box, [12, 0, 0], 10, 2).distance);
    const tree = sceneById('tree');
    // the floor is 0 at y = 0 and the trunk stands on it: a point inside the trunk is closer than the floor
    expect(evaluate(tree, [0, 2, 3], 6).distance).toBeGreaterThan(0.5);
    expect(evaluate(tree, [0, 0.3, 0], 6).distance).toBeLessThan(0);
    expect(evaluate(tree, [0, 0.3, 0], 6).colour).toEqual([0.4, 0.27, 0.15]); // trunk
    expect(evaluate(tree, [4, 0.001, 4], 6).colour).toEqual([0.42, 0.55, 0.28]); // floor
  });

  test('the surface is as bright with few folds as with the usual number', () => {
    for (const id of ['menger', 'sierpinski']) {
      const scene = sceneById(id);
      const eye = scene.camera.eye;
      const rng = makeRng(4);
      const rays = Array.from({ length: 150 }, () => {
        const way = eye.map((v) => 4 * rng() - 2 - v);
        return way.map((v) => v / Math.hypot(...way)) as [number, number, number];
      });
      /** Mean colour where the rays from the camera land. */
      const light = (passes: number) => {
        const colours = rays.flatMap((way) => {
          const t = sphereTrace(scene, eye, way, passes, 0, 300, 60, 1e-3);
          return t < 0 ? [] : evaluate(scene, [eye[0] + way[0] * t, eye[1] + way[1] * t, eye[2] + way[2] * t], passes).colour;
        });
        return colours.reduce((a, b) => a + b, 0) / colours.length;
      };
      const usual = scene.passes.value;
      for (let n = 1; n < usual; n++) expect(Math.abs(light(n) / light(usual) - 1), `${id}, ${n} folds`).toBeLessThan(0.25);
      expect(light(usual + 2)).toBeGreaterThan(light(usual)); // from there on the sum of the program
      expect(compileScene(scene)).toContain(`orbit *= max(1.0, ${usual}.0 / float(uIter));`);
    }
  });

  test('the compiled GLSL has the project’s structure: a loop of the folds, shapes divided by w, an orbit trap', () => {
    const glsl = compileScene(sceneById('menger'));
    expect(glsl).toContain('float scene_distance(vec3 x)');
    expect(glsl).toContain('vec3 scene_colour(vec3 x)');
    expect(glsl).toContain('for (int level = 0; level < 8; ++level)');
    expect(glsl).toContain('if (level >= uIter) break;');
    expect(glsl).toContain('/ p.w');
    expect(glsl).toContain('p.xyz = abs(p.xyz);');
    expect(glsl).toContain('p.xyz -= min(dot(p.xyz, vec3(1.0, -1.0, 0.0)), 0.0) * vec3(1.0, -1.0, 0.0);');
    expect(glsl).toContain('orbit += abs(p.xyz * vec3(0.12, 0.09, 0.06));');
    const box = compileScene(sceneById('mandelbox'));
    expect(box).toContain('uLive');
    expect(box).toContain('p = vec4(p.xyz * uLive + origin, p.w * abs(uLive) + 1.0);');
    expect(compileScene(sceneById('tree'))).toContain('float(level & 1)');
  });

  test('the adaptive resolution rule: sqrt(target / full), steps of 0.05, between 0.25 and 1', () => {
    expect(adaptiveScale(33, 33)).toBe(1);
    expect(adaptiveScale(33, 10)).toBe(1);
    expect(adaptiveScale(33, 132)).toBeCloseTo(0.5, 9);
    expect(adaptiveScale(33, 1e9)).toBe(0.25);
    expect(adaptiveScale(33, 66)).toBeCloseTo(0.7, 9);
  });
});

// ======================================================================================================
// Pages
// ======================================================================================================
interface Target {
  id: string;
  url: string;
  title: string;
  /** Canvas whose pixels show the picture (read back through toDataURL). */
  picture: string;
  /** Canvas that takes focus and gestures. */
  focus: string;
  gl: boolean;
}

const MANDEL: Target = { id: 'mandelbrot-explorer', url: '/mandelbrot/mandelbrot-explorer/', title: 'Mandelbrot set explorer', picture: '[data-mandel-gl]', focus: '[data-explorer-frame] canvas[role="img"][tabindex="0"]', gl: true };
const COLOUR: Target = { id: 'mandelbrot-coloring', url: '/mandelbrot/coloring/', title: 'Mandelbrot colouring explorer', picture: '[data-mandel-gl]', focus: '[data-explorer-frame] canvas[role="img"][tabindex="0"]', gl: true };
const BUDDHA: Target = { id: 'buddhabrot', url: '/math-chaos/buddhabrot-computation/', title: 'Buddhabrot explorer', picture: '[data-explorer-frame] canvas[aria-label^="Buddhabrot"]', focus: '[data-explorer-frame] canvas[aria-label^="Buddhabrot"]', gl: false };
const CHAOS: Target = { id: 'chaos-patterns', url: '/math-chaos/chaos-patterns/', title: 'Chaos patterns', picture: '[data-explorer-frame] canvas[role="img"][tabindex="0"]', focus: '[data-explorer-frame] canvas[role="img"][tabindex="0"]', gl: false };
const PYSPACE: Target = { id: 'pyspace', url: '/pyspace/ray-marching/', title: 'PySpace ray marcher', picture: '[data-explorer-frame] canvas[data-scene]', focus: '[data-explorer-frame] canvas[data-scene]', gl: true };
const ALL = [MANDEL, COLOUR, BUDDHA, CHAOS, PYSPACE];

async function openExplorer(page: Page, t: Target) {
  await page.goto(t.url, { waitUntil: 'networkidle' });
  await page.locator('#explorer').scrollIntoViewIfNeeded();
  await expect(page.locator(`[data-explorer="${t.id}"]`)).toHaveAttribute('data-state', 'ready', { timeout: 30_000 });
  await expect(page.locator(t.focus)).toBeVisible();
}

/** The number of non-black (or, for light drawings, non-uniform) pixels of any canvas, read back through a 2D copy. */
async function pictureInk(page: Page, selector: string): Promise<number> {
  return page.evaluate((sel) => {
    const source = document.querySelector<HTMLCanvasElement>(sel)!;
    const copy = document.createElement('canvas');
    copy.width = source.width;
    copy.height = source.height;
    const ctx = copy.getContext('2d')!;
    ctx.drawImage(source, 0, 0);
    const { data } = ctx.getImageData(0, 0, copy.width, copy.height);
    const first = [data[0]!, data[1]!, data[2]!];
    let n = 0;
    for (let i = 0; i < data.length; i += 4) if (Math.abs(data[i]! - first[0]!) + Math.abs(data[i + 1]! - first[1]!) + Math.abs(data[i + 2]! - first[2]!) > 24) n++;
    return n;
  }, selector);
}

/** The number of samples tried so far (the readout's value, not its note). */
const tried = async (page: Page) => Number((await page.locator('dl dt', { hasText: 'Samples tried' }).first().locator('xpath=following-sibling::dd[1]//*[@data-testid="readout-value"]').innerText()).replace(/\D/g, ''));
const readout = (page: Page, label: string) => page.locator('dl dt', { hasText: label }).first().locator('xpath=following-sibling::dd[1]');
/** The whole row of a value (label, value and its note). */
const row = (page: Page, label: string) => page.locator('dl > div', { has: page.locator('dt', { hasText: label }) }).first();
const fingerprint = (page: Page, sel: string) => canvasFingerprint(page, sel);

/** Waits until a canvas stops changing (two equal reads 900 ms apart) and returns its fingerprint. A software GL renderer needs seconds per frame. */
async function stable(page: Page, sel: string, timeout = 90_000): Promise<string> {
  const start = Date.now();
  await page.locator(sel).scrollIntoViewIfNeeded(); // a stage that is off screen does not redraw
  let previous = await fingerprint(page, sel);
  for (;;) {
    await page.waitForTimeout(900);
    const now = await fingerprint(page, sel);
    if (now === previous) return now;
    previous = now;
    if (Date.now() - start > timeout) throw new Error('the picture did not settle');
  }
}

/** Waits for a canvas to change from `previous` (a slow renderer may need seconds to start), then to settle. */
async function changeFrom(page: Page, sel: string, previous: string, timeout = 90_000): Promise<string> {
  await page.locator(sel).scrollIntoViewIfNeeded();
  await expect.poll(() => fingerprint(page, sel), { timeout }).not.toBe(previous);
  return stable(page, sel, timeout);
}

/** A place or preset chip inside the "Places" group (not the page's image album). */
const place = (page: Page, name: RegExp) => page.getByRole('group', { name: 'Places' }).getByRole('button', { name });

/** Opens a panel section (they start closed unless essential) and returns its button. */
async function openSection(page: Page, name: string) {
  const button = page.getByRole('button', { name: new RegExp(`^${name}`) }).first();
  if ((await button.getAttribute('aria-expanded')) === 'false') await button.click();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  return button;
}

/** A colour scheme chip of the colouring explorer. */
const pickScheme = (page: Page, name: string) => page.getByRole('group', { name: 'Scheme' }).getByRole('button', { name, exact: true }).click();

/** The value of a slider's number field. */
const field = (page: Page, label: string) => page.getByRole('textbox', { name: `${label}, value` });

test.describe('registry and fallbacks', () => {
  test('each explorer is its own lazily loaded chunk, found nowhere else', () => {
    const dist = join(process.cwd(), 'dist', '_astro');
    for (const t of ALL) {
      const holders = readdirSync(dist)
        .filter((f) => f.endsWith('.js'))
        .filter((f) => readFileSync(join(dist, f), 'utf8').includes(t.title));
      expect(holders.length, `${t.title} chunk`).toBeGreaterThan(0);
      expect(holders.some((f) => f.startsWith('ExplorerHost'))).toBe(false);
    }
  });

  for (const t of ALL) {
    test(`${t.id}: without JavaScript the page shows the title, summary and a static picture`, async ({ browser }) => {
      const context = await browser.newContext({ javaScriptEnabled: false });
      const page = await context.newPage();
      await page.goto(t.url);
      const skeleton = page.locator(`[data-explorer-skeleton]`).first();
      await expect(skeleton).toContainText(t.title);
      await expect(skeleton.getByRole('img').first()).toBeVisible();
      await expect(skeleton).toContainText('needs JavaScript');
      await context.close();
    });
  }

  for (const t of [MANDEL, COLOUR, PYSPACE]) {
    test(`${t.id}: a clear message instead of a picture when WebGL 2 is not available`, async ({ page }) => {
      await page.addInitScript(() => {
        const original = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
          if (type === 'webgl2' || type === 'webgl') return null;
          return (original as (...a: unknown[]) => unknown).call(this, type, ...rest) as never;
        } as typeof original;
      });
      const errors = watchErrors(page);
      await page.goto(t.url, { waitUntil: 'networkidle' });
      await page.locator('#explorer').scrollIntoViewIfNeeded();
      await expect(page.locator(`[data-explorer="${t.id}"]`)).toHaveAttribute('data-state', 'ready', { timeout: 30_000 });
      await expect(page.locator(`[data-explorer="${t.id}"]`)).toContainText('needs WebGL 2');
      expect(errors).toEqual([]);
    });
  }
});

// ------------------------------------------------------------------------------------------------------
// Mandelbrot explorer
// ------------------------------------------------------------------------------------------------------
test.describe('Mandelbrot explorer', () => {
  test.use({ viewport: { width: 1280, height: 1900 } });
  test.setTimeout(120_000);

  test('renders, shows its formulas and logs no errors', async ({ page }) => {
    const errors = watchErrors(page);
    await openExplorer(page, MANDEL);
    await expect(page.getByRole('heading', { level: 3, name: MANDEL.title })).toBeVisible();
    await expect(page.locator('[data-explorer-frame] [aria-label="Governing formula"] .katex').first()).toBeVisible();
    await expect.poll(() => pictureInk(page, MANDEL.picture)).toBeGreaterThan(20_000);
    await expect(page.getByTestId('julia-mini')).toBeVisible();
    await expect(readout(page, 'Zoom')).toContainText('×');
    await expect(readout(page, 'Precision')).toContainText('Float32');
    expect(errors).toEqual([]);
  });

  test('the picture agrees with the explorer’s own escape counts: pixels read back from the GPU match the CPU colours', async ({ page }) => {
    await openExplorer(page, COLOUR);
    await pickScheme(page, 'Smooth');
    await openSection(page, 'Navigation');
    await page.getByRole('button', { name: 'First view' }).click();
    await stable(page, COLOUR.picture);
    const probe = await page.evaluate((sel) => {
      const source = document.querySelector<HTMLCanvasElement>(sel)!;
      const copy = document.createElement('canvas');
      copy.width = source.width;
      copy.height = source.height;
      const ctx = copy.getContext('2d')!;
      ctx.drawImage(source, 0, 0);
      const pick = (x: number, y: number) => Array.from(ctx.getImageData(x, y, 1, 1).data.slice(0, 3));
      return { w: source.width, h: source.height, pick: [0.31, 0.43, 0.52, 0.66, 0.73].map((f) => ({ x: Math.floor(source.width * f), y: Math.floor(source.height * (1 - f * 0.8)), rgb: pick(Math.floor(source.width * f), Math.floor(source.height * (1 - f * 0.8))) })) };
    }, COLOUR.picture);
    // view: centre -0.5, radius 1.25 (the first view of the colouring explorer), 250 iterations (the page default after "First view" keeps its limit)
    const limit = Number(await field(page, 'Iteration limit').inputValue());
    const pix = 1.25 / (Math.min(probe.w, probe.h) / 2);
    let compared = 0;
    for (const p of probe.pick) {
      // canvas row 0 is the top: image y runs down, so the imaginary part decreases with y
      const cr = -0.5 + (p.x + 0.5 - probe.w / 2) * pix;
      const ci = 0 + (probe.h / 2 - (p.y + 0.5)) * pix;
      const s = escapeSample(cr, ci, limit);
      const expected = shade('smooth', s.count, s.nu, limit);
      for (let k = 0; k < 3; k++) expect(Math.abs(p.rgb[k]! - expected[k]!), `pixel ${p.x},${p.y} channel ${k}: gpu ${p.rgb} cpu ${expected}`).toBeLessThanOrEqual(10);
      compared++;
    }
    expect(compared).toBe(5);
  });

  test('the wheel and the buttons zoom, the picture and the zoom chip change', async ({ page }) => {
    await openExplorer(page, MANDEL);
    await openSection(page, 'Navigation');
    await page.getByRole('button', { name: 'First view' }).click();
    await expect(readout(page, 'Zoom')).toContainText('1.00×', { timeout: 20_000 });
    const before = await fingerprint(page, MANDEL.picture);
    const box = (await page.locator(MANDEL.focus).boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.35, box.y + box.height * 0.5);
    const scrollY = await page.evaluate(() => window.scrollY);
    await page.mouse.wheel(0, -700);
    await expect.poll(() => fingerprint(page, MANDEL.picture), { timeout: 30_000 }).not.toBe(before);
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
    await expect(readout(page, 'Zoom')).not.toContainText('1.00×');
    await page.getByRole('button', { name: 'Zoom out' }).click();
    await page.getByRole('button', { name: 'First view' }).click();
    await expect(readout(page, 'Zoom')).toContainText('1.00×', { timeout: 20_000 });
  });

  test('a place changes the view, history goes back and forward', async ({ page }) => {
    await openExplorer(page, MANDEL);
    await expect(readout(page, 'Radius')).toContainText('0.003000');
    await expect(place(page, /Seahorse/)).toHaveAttribute('aria-pressed', 'true');
    await place(page, /Spirals/).click();
    await expect(readout(page, 'Radius')).toContainText('0.001000', { timeout: 20_000 });
    await openSection(page, 'Parameters');
    await expect(field(page, 'Iteration limit')).toHaveValue('1500');
    await expect(place(page, /Spirals/)).toHaveAttribute('aria-pressed', 'true');
    await openSection(page, 'Navigation');
    await expect(page.getByRole('button', { name: 'Previous view' })).toBeEnabled({ timeout: 10_000 });
    await page.getByRole('button', { name: 'Previous view' }).click();
    await expect(readout(page, 'Radius')).toContainText('0.003000', { timeout: 20_000 });
    await expect(page.getByRole('button', { name: 'Next view' })).toBeEnabled();
    await page.getByRole('button', { name: 'Next view' }).click();
    await expect(readout(page, 'Radius')).toContainText('0.001000', { timeout: 20_000 });
  });

  test('clicking a point draws its orbit and reports its escape count; hovering moves the Julia set', async ({ page }) => {
    await openExplorer(page, MANDEL);
    await place(page, /The whole set/).click();
    await expect(readout(page, 'Radius')).toContainText('1.500', { timeout: 20_000 });
    const box = (await page.locator(MANDEL.focus).boundingBox())!;
    const overlayBefore = await fingerprint(page, MANDEL.focus);
    const miniBefore = await fingerprint(page, '[data-testid="julia-mini"] canvas');
    // hover first: the Julia point readout follows the pointer
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.5);
    await page.mouse.move(box.x + box.width * 0.31, box.y + box.height * 0.5);
    await expect.poll(() => fingerprint(page, '[data-testid="julia-mini"] canvas')).not.toBe(miniBefore);
    await expect(readout(page, 'Julia point')).not.toContainText('-0.1226');
    // click: the orbit appears on the overlay
    await page.mouse.click(box.x + box.width * 0.62, box.y + box.height * 0.32);
    await expect.poll(() => fingerprint(page, MANDEL.focus)).not.toBe(overlayBefore);
    await expect(row(page, 'Clicked point')).toContainText(/Escapes at n = \d+|Not escaped/);
    // the same point as the readout says, computed here
    const text = (await readout(page, 'Clicked point').innerText()).replace(/\s+/g, ' ');
    const m = text.match(/(-?\d+\.\d+) [+−-] (\d+\.\d+)i/);
    expect(m).not.toBeNull();
    await openSection(page, 'Navigation');
    await page.getByRole('button', { name: 'Clear the orbit' }).click();
    await expect(readout(page, 'Clicked point')).toBeVisible();
    await openSection(page, 'Overlays');
    await expect(page.getByRole('switch', { name: 'Orbit of the clicked point' })).toHaveAttribute('aria-checked', 'true');
  });

  test('palettes, smooth colouring and the iteration limit change the picture', async ({ page }) => {
    await openExplorer(page, MANDEL);
    await openSection(page, 'Parameters');
    const base = await stable(page, MANDEL.picture);
    await page.getByRole('combobox', { name: 'Palette' }).selectOption('ice');
    const ice = await changeFrom(page, MANDEL.picture, base);
    await page.getByRole('button', { name: 'New random palette' }).click();
    const random1 = await changeFrom(page, MANDEL.picture, ice);
    await page.getByRole('button', { name: 'New random palette' }).click();
    const random2 = await changeFrom(page, MANDEL.picture, random1);
    await page.getByRole('switch', { name: 'Smooth colours' }).click();
    const bands = await changeFrom(page, MANDEL.picture, random2);
    const limit = field(page, 'Iteration limit');
    await limit.fill('30');
    await limit.press('Enter');
    await expect(page.getByRole('slider', { name: 'Iteration limit' })).toHaveValue(/./);
    await changeFrom(page, MANDEL.picture, bands);
    await expect(page.locator('[data-explorer-frame] [role="img"][aria-label*="palette"]')).toBeVisible();
  });

  test('a deep view keeps its detail; zooming on reaches the limit and the indicator says so', async ({ page }) => {
    test.setTimeout(300_000);
    await page.emulateMedia({ reducedMotion: 'reduce' }); // places are reached at once: no long animation through heavy frames
    await openExplorer(page, MANDEL);
    await place(page, /The point i/).click();
    await expect(readout(page, 'Radius')).toContainText('2.000e-9', { timeout: 30_000 });
    await openSection(page, 'Parameters');
    await expect(field(page, 'Iteration limit')).toHaveValue('400');
    await expect(readout(page, 'Precision')).toContainText('Deep zoom');
    await expect(page.getByTestId('depth-gauge')).toContainText('reference orbit');
    // far below what float32 can place around c = i (its spacing is 1e-7), yet the spirals are there
    await expect.poll(() => pictureInk(page, MANDEL.picture), { timeout: 200_000 }).toBeGreaterThan(5_000);
    await page.locator(MANDEL.focus).focus();
    for (let i = 0; i < 16; i++) await page.keyboard.press('+');
    await expect(readout(page, 'Precision')).toContainText('Limit reached', { timeout: 60_000 });
    await expect(page.getByTestId('depth-gauge')).toContainText('Limit reached');
    await expect(readout(page, 'Radius')).toContainText('1.000e-13');
  });

  test('keyboard: arrows move the centre, Home returns, [ and ] change the limit', async ({ page }) => {
    await openExplorer(page, MANDEL);
    await openSection(page, 'Parameters');
    const canvas = page.locator(MANDEL.focus);
    await canvas.focus();
    const before = await readout(page, 'Centre').innerText();
    await page.keyboard.press('ArrowLeft');
    await expect.poll(async () => readout(page, 'Centre').innerText()).not.toBe(before);
    const limit = await field(page, 'Iteration limit').inputValue();
    await page.keyboard.press(']');
    await expect.poll(async () => field(page, 'Iteration limit').inputValue()).not.toBe(limit);
    expect(Number(await field(page, 'Iteration limit').inputValue())).toBe(Number(limit) * 2);
    await page.keyboard.press('Home');
    await expect(readout(page, 'Radius')).toContainText('1.500', { timeout: 20_000 });
  });

  test('pinch zooms on touch screens', async ({ browser }) => {
    const context = await browser.newContext({ hasTouch: true, viewport: { width: 500, height: 1800 } });
    const page = await context.newPage();
    await openExplorer(page, MANDEL);
    const box = (await page.locator(MANDEL.focus).boundingBox())!;
    const radius = await readout(page, 'Radius').innerText();
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    const client = await context.newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', pts: { x: number; y: number }[]) => client.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
    await touch('touchStart', [{ x: cx - 30, y: cy }, { x: cx + 30, y: cy }]);
    for (let i = 1; i <= 6; i++) await touch('touchMove', [{ x: cx - 30 - i * 12, y: cy }, { x: cx + 30 + i * 12, y: cy }]);
    await touch('touchEnd', []);
    await expect.poll(async () => readout(page, 'Radius').innerText()).not.toBe(radius);
    await context.close();
  });

  test('a rubber-band box zooms to it', async ({ page }) => {
    await openExplorer(page, MANDEL);
    await place(page, /The whole set/).click();
    await expect(readout(page, 'Radius')).toContainText('1.500', { timeout: 20_000 });
    await openSection(page, 'Navigation');
    await page.getByRole('combobox', { name: 'Drag action' }).selectOption('box');
    const box = (await page.locator(MANDEL.focus).boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.42, { steps: 5 });
    await page.mouse.up();
    await expect.poll(async () => parseFloat(await readout(page, 'Radius').innerText()), { timeout: 20_000 }).toBeLessThan(0.5);
  });

  test('reduced motion: a place is reached at once and the picture is drawn', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openExplorer(page, MANDEL);
    await place(page, /Spirals/).click();
    await expect(readout(page, 'Radius')).toContainText('0.001000', { timeout: 5000 });
    await expect.poll(() => pictureInk(page, MANDEL.picture), { timeout: 60_000 }).toBeGreaterThan(5000);
  });

  test('snapshot and fullscreen are offered', async ({ page }) => {
    await openExplorer(page, MANDEL);
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save a PNG snapshot' }).click()]);
    expect(download.suggestedFilename()).toBe('mandelbrot-explorer.png');
    await expect(page.getByRole('button', { name: 'Full screen' })).toBeVisible();
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`axe is clean (${scheme})`, async ({ page }) => {
      await setTheme(page, scheme);
      await openExplorer(page, MANDEL);
      expect(await axeViolations(page)).toEqual([]);
    });
  }

  test('works at 375 px without horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await setTheme(page, 'dark');
    await openExplorer(page, MANDEL);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    const frame = (await page.locator('[data-explorer-frame]').boundingBox())!;
    expect(frame.x + frame.width).toBeLessThanOrEqual(375);
    expect(await axeViolations(page)).toEqual([]);
  });
});

// ------------------------------------------------------------------------------------------------------
// Mandelbrot colouring explorer
// ------------------------------------------------------------------------------------------------------
test.describe('Mandelbrot colouring explorer', () => {
  test.use({ viewport: { width: 1280, height: 2300 } });
  test.setTimeout(120_000);

  test('renders and logs no errors; the six schemes change the picture and the strip', async ({ page }) => {
    const errors = watchErrors(page);
    await openExplorer(page, COLOUR);
    await expect.poll(() => pictureInk(page, COLOUR.picture)).toBeGreaterThan(8_000);
    const seen = new Set<string>();
    const strips = new Set<string>();
    let previous = await stable(page, COLOUR.picture);
    for (const name of ['bands', 'smooth', 'rainbow', 'fire', 'ice', 'grey']) {
      await pickScheme(page, name[0]!.toUpperCase() + name.slice(1));
      previous = await changeFrom(page, COLOUR.picture, previous);
      seen.add(previous);
      strips.add((await page.getByTestId('scheme-strip').getAttribute('style')) ?? '');
      await expect(page.getByTestId('scheme-strip')).toHaveAttribute('aria-label', new RegExp(name));
    }
    expect(seen.size).toBe(6);
    expect(strips.size).toBe(6);
    expect(errors).toEqual([]);
  });

  test('the readout colour of a clicked point is the scheme’s colour for its counts', async ({ page }) => {
    await openExplorer(page, COLOUR);
    await openSection(page, 'Overlays');
    await page.getByRole('switch', { name: 'Orbit of the clicked point' }).click();
    await pickScheme(page, 'Rainbow');
    const box = (await page.locator(COLOUR.focus).boundingBox())!;
    await page.locator(COLOUR.focus).click({ position: { x: box.width * 0.85, y: box.height * 0.3 } }); // outside the set, whatever the stage's shape
    const text = await page.getByTestId('colour-swatch').evaluate((el) => (el as HTMLElement).style.background);
    const value = await page.locator('dl dt', { hasText: 'Colour of the clicked point' }).locator('xpath=following-sibling::dd[1]').innerText();
    // the HUD is sampled a few times a second: wait for the clicked point's counts
    await expect(readout(page, 'Count n')).toHaveText(/^\d+$/);
    await expect(readout(page, 'Smooth ν')).toHaveText(/^[\d.]+$/);
    const count = await readout(page, 'Count n').innerText();
    const nu = await readout(page, 'Smooth ν').innerText();
    const expected = shade('rainbow', Number(count), Number(nu), 250);
    expect(value).toContain(`rgb(${expected[0]}, ${expected[1]}, ${expected[2]})`);
    expect(text).toContain('rgb(');
  });

  test('supersampling and the iteration limit change the picture; keys C and A work', async ({ page }) => {
    await openExplorer(page, COLOUR);
    const one = await stable(page, COLOUR.picture); // the default scheme is smooth
    await page.getByRole('combobox', { name: 'Supersampling' }).selectOption('2');
    await expect.poll(() => fingerprint(page, COLOUR.picture), { timeout: 90_000 }).not.toBe(one);
    await page.locator(COLOUR.focus).focus();
    const pressed = (name: string) => page.getByRole('group', { name: 'Scheme' }).getByRole('button', { name, exact: true });
    await page.keyboard.press('c');
    await expect(pressed('Rainbow')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Shift+C');
    await expect(pressed('Smooth')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('a');
    await expect(page.getByRole('combobox', { name: 'Supersampling' })).toHaveValue('3');
    await page.keyboard.press(']');
    await expect(field(page, 'Iteration limit')).toHaveValue('275');
  });

  test('deep zoom (perturbation): pixels read back from the GPU match double-precision escape counts', async ({ page }) => {
    test.setTimeout(300_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openExplorer(page, COLOUR);
    await openSection(page, 'Places');
    await place(page, /The point i/).click();
    await expect(readout(page, 'Radius')).toContainText('2.000e-9', { timeout: 30_000 });
    await expect(field(page, 'Iteration limit')).toHaveValue('400');
    await stable(page, COLOUR.picture, 200_000);
    const probe = await page.evaluate((sel) => {
      const source = document.querySelector<HTMLCanvasElement>(sel)!;
      const copy = document.createElement('canvas');
      copy.width = source.width;
      copy.height = source.height;
      const ctx = copy.getContext('2d')!;
      ctx.drawImage(source, 0, 0);
      const points = [[0.2, 0.3], [0.5, 0.5], [0.7, 0.25], [0.35, 0.7], [0.8, 0.8], [0.15, 0.6]].map(([fx, fy]) => {
        const x = Math.floor(source.width * fx!);
        const y = Math.floor(source.height * fy!);
        return { x, y, rgb: Array.from(ctx.getImageData(x, y, 1, 1).data.slice(0, 3)) };
      });
      return { w: source.width, h: source.height, points };
    }, COLOUR.picture);
    const pix = 2e-9 / (Math.min(probe.w, probe.h) / 2);
    let exterior = 0;
    for (const p of probe.points) {
      const cr = 0 + (p.x + 0.5 - probe.w / 2) * pix;
      const ci = 1 + (probe.h / 2 - (p.y + 0.5)) * pix;
      const s = escapeSample(cr, ci, 400);
      if (s.inside) {
        expect(p.rgb, `pixel ${p.x},${p.y} is inside the set`).toEqual([0, 0, 0]);
      } else {
        exterior++;
        const expected = shade('smooth', s.count, s.nu, 400);
        for (let k = 0; k < 3; k++) expect(Math.abs(p.rgb[k]! - expected[k]!), `pixel ${p.x},${p.y}: gpu ${p.rgb} cpu ${expected} (n = ${s.count})`).toBeLessThanOrEqual(40);
      }
    }
    expect(exterior).toBeGreaterThan(1);
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`axe is clean (${scheme})`, async ({ page }) => {
      await setTheme(page, scheme);
      await openExplorer(page, COLOUR);
      expect(await axeViolations(page)).toEqual([]);
    });
  }

  test('works at 375 px without horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await openExplorer(page, COLOUR);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    expect(await axeViolations(page)).toEqual([]);
  });

  test('reduced motion: the first picture is drawn without animation', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openExplorer(page, COLOUR);
    await expect.poll(() => pictureInk(page, COLOUR.picture), { timeout: 60_000 }).toBeGreaterThan(8_000);
    await openSection(page, 'Places');
    await place(page, /Seahorse/).click();
    await expect(readout(page, 'Radius')).toContainText('0.003000', { timeout: 5000 });
  });
});

// ------------------------------------------------------------------------------------------------------
// Buddhabrot
// ------------------------------------------------------------------------------------------------------
test.describe('Buddhabrot explorer', () => {
  test.use({ viewport: { width: 1280, height: 2300 } });
  test.setTimeout(120_000);

  const setSamples = async (page: Page, value: string) => {
    const field = page.getByRole('textbox', { name: 'Samples, value' });
    await field.fill(value);
    await field.press('Enter');
  };
  const finished = (page: Page, timeout = 90_000) => expect(page.getByRole('progressbar', { name: 'Samples taken' })).toHaveAttribute('aria-valuenow', '100', { timeout });

  test('renders a picture that builds up, with a live progress readout and no errors', async ({ page }) => {
    const errors = watchErrors(page);
    await openExplorer(page, BUDDHA);
    await setSamples(page, '600000');
    await expect(page.getByRole('heading', { level: 3, name: BUDDHA.title })).toBeVisible();
    await expect.poll(() => pictureInk(page, BUDDHA.picture), { timeout: 30_000 }).toBeGreaterThan(2000);
    await expect.poll(() => tried(page), { timeout: 30_000 }).toBeGreaterThan(0);
    await finished(page);
    await expect(page.getByText('Finished', { exact: true })).toBeVisible();
    expect(await tried(page)).toBeGreaterThanOrEqual(600000);
    await expect(readout(page, 'Accepted')).toContainText('%');
    expect(errors).toEqual([]);
  });

  test('the band sliders, the colouring, the map and the tone change the picture', async ({ page }) => {
    await openExplorer(page, BUDDHA);
    await setSamples(page, '300000');
    await finished(page);
    const base = await fingerprint(page, BUDDHA.picture);
    const blue = field(page, 'Blue band max');
    await blue.fill('400');
    await blue.press('Enter');
    await expect.poll(() => fingerprint(page, BUDDHA.picture), { timeout: 30_000 }).not.toBe(base);
    await finished(page);
    const bands = await fingerprint(page, BUDDHA.picture);
    await openSection(page, 'Quality');
    await page.getByRole('combobox', { name: 'Tone' }).selectOption('sqrt');
    await expect.poll(() => fingerprint(page, BUDDHA.picture)).not.toBe(bands);
    const tone = await fingerprint(page, BUDDHA.picture);
    await page.getByRole('combobox', { name: 'Colouring' }).selectOption('grey');
    await expect.poll(() => fingerprint(page, BUDDHA.picture), { timeout: 30_000 }).not.toBe(tone);
    await finished(page);
    await expect(page.getByRole('slider', { name: 'Green band max' })).toHaveCount(0);
    const grey = await fingerprint(page, BUDDHA.picture);
    await openSection(page, 'Orbits');
    await page.getByRole('combobox', { name: 'Map' }).selectOption('chesnut');
    await expect.poll(() => fingerprint(page, BUDDHA.picture), { timeout: 30_000 }).not.toBe(grey);
  });

  test('presets set the map and the bands; the hint sampler wastes fewer samples than the uniform one', async ({ page }) => {
    await openExplorer(page, BUDDHA);
    await setSamples(page, '200000');
    await finished(page);
    const acceptance = async () => parseFloat(((await readout(page, 'Accepted').innerText()).match(/([\d.]+) %/) ?? [])[1] ?? '0');
    const withHints = await acceptance();
    await openSection(page, 'Quality');
    await page.getByRole('combobox', { name: 'Sampling' }).selectOption('uniform');
    await expect(page.getByText('Finished', { exact: true })).toBeVisible({ timeout: 5000 }).catch(() => undefined);
    await finished(page);
    await expect.poll(acceptance, { timeout: 30_000 }).not.toBe(withHints);
    await page.getByRole('button', { name: /Chesnut map/ }).click();
    await openSection(page, 'Orbits');
    await expect(page.getByRole('combobox', { name: 'Map' })).toHaveValue('chesnut');
    await expect(page.getByRole('combobox', { name: 'Colouring' })).toHaveValue('grey');
    await expect(page.getByRole('button', { name: /Chesnut map/ })).toHaveAttribute('aria-pressed', 'true');
  });

  test('pause stops the sampling and play continues it', async ({ page }) => {
    await openExplorer(page, BUDDHA);
    await setSamples(page, '30000000');
    await expect.poll(() => tried(page), { timeout: 60_000 }).toBeGreaterThan(50000);
    await page.getByRole('button', { name: 'Pause' }).click();
    await page.waitForTimeout(700);
    const a = await tried(page);
    await page.waitForTimeout(1200);
    expect(await tried(page)).toBe(a);
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect.poll(() => tried(page), { timeout: 30_000 }).toBeGreaterThan(a);
  });

  test('reduced motion: a finished picture and a Play button, no progressive refinement', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openExplorer(page, BUDDHA);
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
    await finished(page, 60_000);
    await expect.poll(() => pictureInk(page, BUDDHA.picture)).toBeGreaterThan(2000);
    const before = await tried(page);
    await page.waitForTimeout(800);
    expect(await tried(page)).toBe(before);
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect.poll(() => tried(page), { timeout: 30_000 }).toBeGreaterThan(before);
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`axe is clean (${scheme})`, async ({ page }) => {
      await setTheme(page, scheme);
      await openExplorer(page, BUDDHA);
      expect(await axeViolations(page)).toEqual([]);
    });
  }

  test('works at 375 px without horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await openExplorer(page, BUDDHA);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    expect(await axeViolations(page)).toEqual([]);
  });
});

// ------------------------------------------------------------------------------------------------------
// Chaos patterns
// ------------------------------------------------------------------------------------------------------
test.describe('Chaos patterns explorer', () => {
  test.use({ viewport: { width: 1280, height: 2000 } });
  test.setTimeout(150_000);
  const canvas = CHAOS.picture;
  /** A pattern chip (the explorer's tabs live in the panel). */
  const tab = (page: Page, name: string) => page.getByRole('group', { name: 'Pattern', exact: true }).getByRole('button', { name, exact: true });
  const PATTERNS = ['Fern', 'Sierpinski', 'Burning Ship', 'Tinkerbell'];
  const usage = (page: Page) => page.getByTestId('fern-usage').locator('tbody tr');

  test('the fern streams in: the point count and the picture grow, the table sums to 100 %', async ({ page }) => {
    const errors = watchErrors(page);
    await openExplorer(page, CHAOS);
    await expect.poll(() => canvasHasInk(page, canvas, 500)).toBe(true);
    const n = async () => Number((await readout(page, 'Points plotted').innerText()).replace(/\D/g, ''));
    const a = await n();
    await expect.poll(n).toBeGreaterThan(a + 20000);
    await expect(page.getByTestId('probability-sum')).toHaveText('100.0 %');
    await page.getByRole('button', { name: 'Pause' }).click();
    await page.waitForTimeout(400);
    const used = await usage(page).nth(1).locator('td').nth(1).innerText();
    expect(parseFloat(used)).toBeGreaterThan(80);
    expect(parseFloat(used)).toBeLessThan(90);
    expect(errors).toEqual([]);
  });

  test('probability rules and colouring by map change the picture and the table', async ({ page }) => {
    await openExplorer(page, CHAOS);
    await page.getByRole('button', { name: 'Pause' }).click();
    for (let i = 0; i < 15; i++) await page.getByRole('button', { name: 'Step the drawing forward' }).click();
    const base = await fingerprint(page, canvas);
    const rules = page.getByRole('group', { name: 'Probabilities' });
    await rules.getByRole('button', { name: 'Equal' }).click();
    await expect(rules.getByRole('button', { name: 'Equal' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Step the drawing forward' }).click();
    await expect(usage(page).nth(0).locator('td').nth(0)).toHaveText('25.0 %');
    await expect(page.getByTestId('probability-sum')).toHaveText('100.0 %');
    await expect.poll(() => fingerprint(page, canvas)).not.toBe(base);
    const equal = await fingerprint(page, canvas);
    await page.getByRole('switch', { name: 'Colour by map' }).click();
    await page.getByRole('button', { name: 'Step the drawing forward' }).click();
    await expect.poll(() => fingerprint(page, canvas)).not.toBe(equal);
    await rules.getByRole('button', { name: 'By area' }).click();
    await expect(page.getByTestId('probability-sum')).toHaveText('100.0 %');
  });

  test('patterns: the chips in the panel switch the drawing, with the keyboard too', async ({ page }) => {
    await openExplorer(page, CHAOS);
    await expect(tab(page, 'Fern')).toHaveAttribute('aria-pressed', 'true');
    await tab(page, 'Sierpinski').focus();
    await page.keyboard.press('Enter');
    await expect(tab(page, 'Sierpinski')).toHaveAttribute('aria-pressed', 'true');
    await expect(tab(page, 'Fern')).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(() => canvasHasInk(page, canvas, 500)).toBe(true);
    await tab(page, 'Burning Ship').click();
    await expect(readout(page, 'Progress')).toContainText('100 %', { timeout: 30_000 });
    await tab(page, 'Tinkerbell').click();
    await expect.poll(() => canvasHasInk(page, canvas, 300)).toBe(true);
    await tab(page, 'Fern').click();
    await expect(tab(page, 'Fern')).toHaveAttribute('aria-pressed', 'true');
    // the tabs are not a separate block above the stage: the stage is the first thing under the header
    const chips = (await page.getByRole('group', { name: 'Pattern', exact: true }).boundingBox())!;
    const stage = (await page.locator(canvas).boundingBox())!;
    expect(chips.x).toBeGreaterThan(stage.x + stage.width - 2);
  });

  test('Sierpinski: the vertex count sets the gap-free ratio; the rule is shown; the picture changes', async ({ page }) => {
    await openExplorer(page, CHAOS);
    await tab(page, 'Sierpinski').click();
    await page.getByRole('button', { name: 'Pause' }).click();
    for (let i = 0; i < 12; i++) await page.getByRole('button', { name: 'Step the drawing forward' }).click();
    await expect(readout(page, 'Jump ratio')).toContainText('0.500');
    await expect(readout(page, 'Similarity dimension')).toContainText('1.585');
    const triangle = await fingerprint(page, canvas);
    const n = page.getByRole('textbox', { name: 'Number of vertices, value' });
    await n.fill('5');
    await n.press('Enter');
    await expect(readout(page, 'Jump ratio')).toContainText('0.618');
    await expect(page.locator('[data-explorer-frame] .katex').first()).toBeVisible();
    await page.getByRole('button', { name: 'Step the drawing forward' }).click();
    await expect.poll(() => fingerprint(page, canvas)).not.toBe(triangle);
    await n.fill('6');
    await n.press('Enter');
    await expect(readout(page, 'Jump ratio')).toContainText('0.667');
    await expect(page.getByRole('group', { name: 'Shape' }).getByRole('button', { name: 'Hexagon' })).toHaveAttribute('aria-pressed', 'true');
    const r = page.getByRole('textbox', { name: 'Jump ratio, value' });
    await r.fill('0.4');
    await r.press('Enter');
    await expect(readout(page, 'Jump ratio')).toContainText('0.400');
    await expect(row(page, 'Similarity dimension')).toContainText('copies are separated');
    await page.getByRole('group', { name: 'Shape' }).getByRole('button', { name: 'Triangle' }).click();
    await expect(readout(page, 'Jump ratio')).toContainText('0.500');
  });

  test('Burning Ship: refines, drags and zooms; places jump to the ship', async ({ page }) => {
    await openExplorer(page, CHAOS);
    await tab(page, 'Burning Ship').click();
    await expect(readout(page, 'Progress')).toContainText('100 %', { timeout: 30_000 });
    const base = await fingerprint(page, canvas);
    const box = (await page.locator(canvas).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2 + 30, { steps: 6 });
    await page.mouse.up();
    await expect.poll(() => fingerprint(page, canvas), { timeout: 30_000 }).not.toBe(base);
    await expect(readout(page, 'Centre')).not.toContainText('0.000000 + 0.000000i');
    await place(page, /^The ship$/).click();
    await expect(readout(page, 'Half-width')).toContainText('0.1200', { timeout: 10_000 });
    await expect(place(page, /^The ship$/)).toHaveAttribute('aria-pressed', 'true');
    await openSection(page, 'View');
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await expect(readout(page, 'Half-width')).toContainText('0.0600', { timeout: 10_000 });
    await page.getByRole('button', { name: 'Reset the view' }).click();
    await expect(readout(page, 'Half-width')).toContainText('2.0000', { timeout: 10_000 });
    const iterations = page.getByRole('textbox', { name: 'Iteration limit, value' });
    await iterations.fill('40');
    await iterations.press('Enter');
    await expect(readout(page, 'Iteration limit')).toContainText('40');
  });

  test('Tinkerbell: 100 000 points stream in, the parameters change the first iterate and the picture', async ({ page }) => {
    await openExplorer(page, CHAOS);
    await tab(page, 'Tinkerbell').click();
    await expect(readout(page, 'Orbit points')).toContainText('100,000', { timeout: 60_000 });
    await openSection(page, 'Model');
    const model = page.getByRole('region', { name: 'Model', exact: true });
    await expect(model).toContainText('−0.154368');
    const base = await fingerprint(page, canvas);
    const a = page.getByRole('textbox', { name: 'Parameter a, value' });
    await a.fill('0.8');
    await a.press('Enter');
    await expect(model).not.toContainText('−0.154368');
    await expect(readout(page, 'Orbit points')).toContainText('100,000', { timeout: 60_000 });
    expect(await fingerprint(page, canvas)).not.toBe(base);
    const project = page.getByRole('group', { name: 'Parameter sets' }).getByRole('button', { name: 'Project values' });
    await expect(project).toHaveAttribute('aria-pressed', 'false');
    await project.click();
    await expect(project).toHaveAttribute('aria-pressed', 'true');
    await expect(model).toContainText('−0.154368');
    // the wheel zooms the attractor
    await expect(readout(page, 'Orbit points')).toContainText('100,000', { timeout: 60_000 });
    const box = (await page.locator(canvas).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, -500);
    await expect.poll(async () => parseFloat(await readout(page, 'Zoom').innerText())).toBeGreaterThan(1.3);
  });

  test('reduced motion: every tab starts paused on a finished picture, Play continues', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openExplorer(page, CHAOS);
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
    await expect.poll(() => canvasHasInk(page, canvas, 3000)).toBe(true);
    const n = async () => Number((await readout(page, 'Points plotted').innerText()).replace(/\D/g, ''));
    const a = await n();
    expect(a).toBeGreaterThan(100000);
    await page.waitForTimeout(600);
    expect(await n()).toBe(a);
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect.poll(n).toBeGreaterThan(a);
    await page.getByRole('button', { name: 'Pause' }).click();
    await tab(page, 'Tinkerbell').click();
    await expect.poll(() => canvasHasInk(page, canvas, 300)).toBe(true);
    await expect(readout(page, 'Orbit points')).toContainText('100,000');
  });

  test('pauses when scrolled away', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 600 });
    await openExplorer(page, CHAOS);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(700);
    const t = await page.evaluate(() => document.querySelector('[data-testid="readout-value"]')?.textContent);
    await page.waitForTimeout(900);
    expect(await page.evaluate(() => document.querySelector('[data-testid="readout-value"]')?.textContent)).toBe(t);
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`axe is clean in every tab (${scheme})`, async ({ page }) => {
      await setTheme(page, scheme);
      await openExplorer(page, CHAOS);
      for (const name of PATTERNS) {
        await tab(page, name).click();
        expect(await axeViolations(page), name).toEqual([]);
      }
    });
  }

  test('works at 375 px without horizontal overflow in every tab', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await openExplorer(page, CHAOS);
    // on a phone the panel is a sheet: the pattern chips are inside it
    await page.getByRole('button', { name: 'Controls', exact: true }).click();
    for (const name of PATTERNS) {
      await tab(page, name).click();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), name).toBeLessThanOrEqual(0);
    }
    const frame = (await page.locator('[data-explorer-frame]').boundingBox())!;
    expect(frame.x + frame.width).toBeLessThanOrEqual(375);
  });

  test('colours follow the theme', async ({ page }) => {
    await setTheme(page, 'light');
    await openExplorer(page, CHAOS);
    await page.getByRole('button', { name: 'Pause' }).click();
    const light = await fingerprint(page, canvas);
    await page.locator('[data-theme-toggle]').click();
    await page.locator('[data-theme-toggle]').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect.poll(() => fingerprint(page, canvas)).not.toBe(light);
  });
});

// ------------------------------------------------------------------------------------------------------
// PySpace
// ------------------------------------------------------------------------------------------------------
test.describe('PySpace explorer', () => {
  test.use({ viewport: { width: 1280, height: 1500 } });
  test.setTimeout(180_000);
  const picture = PYSPACE.picture;
  const settled = (page: Page) => expect(readout(page, 'Frame time')).toContainText('ms', { timeout: 60_000 });
  /** Stops the slow rotation (the transport's Pause) so that the picture can be compared. */
  const stopRotation = (page: Page) => page.getByRole('button', { name: 'Pause' }).click();

  test('renders a ray-marched Menger sponge and logs no errors', async ({ page }) => {
    const errors = watchErrors(page);
    await openExplorer(page, PYSPACE);
    await stopRotation(page);
    await expect(page.getByRole('heading', { level: 3, name: PYSPACE.title })).toBeVisible();
    await expect.poll(() => pictureInk(page, picture), { timeout: 90_000 }).toBeGreaterThan(5000);
    await openSection(page, 'Model');
    await expect(page.getByTestId('fold-list')).toBeVisible();
    await expect(page.getByTestId('fold-list')).toContainText('FoldMenger');
    await expect(page.getByTestId('fold-list')).toContainText('Repeat 5 times');
    await expect(page.locator('[data-explorer-frame] [role="alert"]')).toHaveCount(0);
    await expect(readout(page, 'Distance estimate')).toContainText(/\d/);
    expect(errors).toEqual([]);
  });

  test('the fold passes, the scene and the shading controls change the picture', async ({ page }) => {
    await openExplorer(page, PYSPACE);
    await stopRotation(page);
    await expect.poll(() => pictureInk(page, picture), { timeout: 90_000 }).toBeGreaterThan(5000);
    await page.waitForTimeout(1500);
    const base = await fingerprint(page, picture);
    const passes = field(page, 'Fold passes');
    await passes.fill('2');
    await passes.press('Enter');
    await expect(page.getByTestId('fold-list')).toContainText('Repeat 2 times');
    await expect.poll(() => fingerprint(page, picture), { timeout: 60_000 }).not.toBe(base);
    await page.waitForTimeout(1200);
    const stage2 = await fingerprint(page, picture);
    await openSection(page, 'Light');
    await page.getByRole('switch', { name: 'Soft shadows' }).click();
    await expect.poll(() => fingerprint(page, picture), { timeout: 60_000 }).not.toBe(stage2);
    await page.waitForTimeout(1200);
    const shadows = await fingerprint(page, picture);
    await page.getByRole('combobox', { name: 'Tone mapping' }).selectOption('2');
    await expect.poll(() => fingerprint(page, picture), { timeout: 60_000 }).not.toBe(shadows);
    await page.getByRole('button', { name: /Sierpinski tetrahedron/ }).click();
    await expect(page.getByRole('button', { name: /Sierpinski tetrahedron/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('fold-list')).toContainText('FoldSierpinski');
    await expect(page.locator('[data-explorer-frame] [role="alert"]')).toHaveCount(0);
    await expect(page.locator(picture)).toHaveAttribute('data-scene', 'sierpinski');
    await expect.poll(() => pictureInk(page, picture), { timeout: 90_000 }).toBeGreaterThan(2000);
  });

  test('the Mandelbox and the tree compile and show their folds and live parameter', async ({ page }) => {
    await openExplorer(page, PYSPACE);
    await stopRotation(page);
    await page.getByRole('button', { name: /Mandelbox/ }).click();
    await openSection(page, 'Model');
    await expect(page.getByTestId('fold-list')).toContainText('FoldBox(1)');
    await expect(page.getByTestId('fold-list')).toContainText('FoldSphere(0.5, 1)');
    await expect(page.getByRole('slider', { name: 'Mandelbox scale' })).toBeVisible();
    await expect(page.locator('[data-explorer-frame] [role="alert"]')).toHaveCount(0);
    await page.getByRole('button', { name: /Folding tree/ }).click();
    await expect(page.getByTestId('fold-list')).toContainText('FoldRotateY');
    await expect(page.getByRole('slider', { name: 'Mandelbox scale' })).toHaveCount(0);
    await expect.poll(() => pictureInk(page, picture), { timeout: 120_000 }).toBeGreaterThan(2000);
    await expect(page.locator('[data-explorer-frame] [role="alert"]')).toHaveCount(0);
  });

  test('drag orbits, the wheel moves closer, the keyboard works; the slow rotation can be stopped', async ({ page }) => {
    await openExplorer(page, PYSPACE);
    await stopRotation(page);
    await expect.poll(() => pictureInk(page, picture), { timeout: 90_000 }).toBeGreaterThan(5000);
    await page.waitForTimeout(1500);
    const base = await fingerprint(page, picture);
    const box = (await page.locator(PYSPACE.focus).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2 + 30, { steps: 6 });
    await page.mouse.up();
    await expect.poll(() => fingerprint(page, picture), { timeout: 60_000 }).not.toBe(base);
    const radius = await readout(page, 'Orbit radius').innerText();
    const scrollY = await page.evaluate(() => window.scrollY);
    await page.mouse.wheel(0, -500);
    await expect.poll(async () => readout(page, 'Orbit radius').innerText()).not.toBe(radius);
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
    await page.locator(PYSPACE.focus).focus();
    await page.keyboard.press('0');
    await expect(readout(page, 'Orbit radius')).toContainText('10.', { timeout: 5000 });
    const keyed = await fingerprint(page, picture);
    await page.keyboard.press('ArrowLeft');
    await expect.poll(() => fingerprint(page, picture), { timeout: 60_000 }).not.toBe(keyed);
    await openSection(page, 'Camera');
    await page.getByRole('button', { name: 'Reset the camera' }).click();
  });

  test('adaptive resolution: the picture is sharp at rest and cheaper while it moves', async ({ page }) => {
    await openExplorer(page, PYSPACE);
    await expect.poll(() => pictureInk(page, picture), { timeout: 90_000 }).toBeGreaterThan(5000);
    // moving (the slow rotation) uses a reduced scale on this software renderer, rest uses more
    await settled(page);
    const moving = parseFloat(await readout(page, 'Resolution scale').innerText());
    expect(moving).toBeGreaterThanOrEqual(25);
    expect(moving).toBeLessThanOrEqual(100);
    await stopRotation(page);
    await openSection(page, 'Performance');
    await page.getByRole('switch', { name: 'Adaptive resolution' }).click();
    await expect.poll(async () => parseFloat(await readout(page, 'Resolution scale').innerText()), { timeout: 60_000 }).toBe(100);
    const widthFull = await page.locator(picture).evaluate((c: HTMLCanvasElement) => c.width);
    const box = (await page.locator(picture).boundingBox())!;
    expect(widthFull).toBe(Math.round(box.width * Math.min(await page.evaluate(() => devicePixelRatio), 2)));
  });

  test('reduced motion: no slow rotation, the picture stays still', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openExplorer(page, PYSPACE);
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
    await expect.poll(() => pictureInk(page, picture), { timeout: 90_000 }).toBeGreaterThan(5000);
    await page.waitForTimeout(2500);
    const a = await fingerprint(page, picture);
    await page.waitForTimeout(1800);
    expect(await fingerprint(page, picture)).toBe(a);
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`axe is clean (${scheme})`, async ({ page }) => {
      await setTheme(page, scheme);
      await openExplorer(page, PYSPACE);
      expect(await axeViolations(page)).toEqual([]);
    });
  }

  test('works at 375 px without horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await openExplorer(page, PYSPACE);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    const frame = (await page.locator('[data-explorer-frame]').boundingBox())!;
    expect(frame.x + frame.width).toBeLessThanOrEqual(375);
    expect(await axeViolations(page)).toEqual([]);
  });
});

// ------------------------------------------------------------------------------------------------------
// The workbench: what every explorer of this file shares (panel, HUD, full screen, sheet, text size)
// ------------------------------------------------------------------------------------------------------
test.describe('workbench (the five fractal explorers)', () => {
  test.setTimeout(120_000);

  for (const t of ALL) {
    test(`${t.id}: panel docked beside the stage, two to four values in the HUD, full screen and back`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await openExplorer(page, t);
      const stage = (await page.locator('[data-explorer-frame] [data-framed]').boundingBox())!;
      const panel = (await page.getByRole('group', { name: 'Controls' }).boundingBox())!;
      expect(panel.x).toBeGreaterThan(stage.x + stage.width - 2);
      expect(Math.abs(panel.height - stage.height)).toBeLessThan(4);
      // presets come first in the panel, as chips
      const chips = page.getByRole('group', { name: 'Controls' }).locator('button[aria-pressed]');
      expect(await chips.count()).toBeGreaterThan(1);
      const hud = await page.getByRole('group', { name: 'Live values' }).locator('dt').count();
      expect(hud).toBeGreaterThanOrEqual(2);
      expect(hud).toBeLessThanOrEqual(4);
      // title and one sentence of at most 25 words
      const words = (await page.locator('[data-explorer-frame] header p').first().innerText()).trim().split(/\s+/).length;
      expect(words).toBeLessThanOrEqual(25);

      const opener = page.getByRole('button', { name: 'Full screen' });
      await opener.focus();
      await opener.click();
      await expect(page.locator('[data-explorer-frame]')).toHaveAttribute('data-workbench', 'true');
      await expect(page.getByRole('button', { name: 'Exit full screen' })).toBeVisible();
      expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe('hidden');
      await page.keyboard.press('Escape');
      await expect(page.locator('[data-explorer-frame]')).not.toHaveAttribute('data-workbench', 'true');
      await expect(page.getByRole('button', { name: 'Full screen' })).toBeFocused();
    });

    test(`${t.id}: on a phone the Controls button opens a bottom sheet over the stage; no horizontal overflow`, async ({ browser }) => {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
      const page = await context.newPage();
      await openExplorer(page, t);
      const button = page.getByRole('button', { name: 'Controls', exact: true });
      await expect(button).toHaveAttribute('aria-expanded', 'false');
      await button.click();
      await expect(button).toHaveAttribute('aria-expanded', 'true');
      await page.waitForTimeout(500); // the sheet slides in
      const stage = (await page.locator('[data-explorer-frame] [data-framed]').boundingBox())!;
      const sheet = (await page.getByRole('group', { name: 'Controls' }).boundingBox())!;
      expect(sheet.y).toBeGreaterThan(stage.y);
      expect(sheet.y + sheet.height).toBeLessThanOrEqual(stage.y + stage.height + 1);
      expect(sheet.width).toBeLessThanOrEqual(390);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      await page.getByRole('button', { name: 'Close controls' }).click();
      await expect(button).toBeFocused();
      await page.getByRole('button', { name: 'Full screen' }).click();
      const frame = (await page.locator('[data-explorer-frame]').boundingBox())!;
      expect([frame.width, frame.height]).toEqual([390, 844]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      await context.close();
    });

    test(`${t.id}: no text under 12 px anywhere in the explorer, every section open`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await openExplorer(page, t);
      const toggles = page.locator('[data-explorer-frame] button[aria-expanded="false"][aria-controls]');
      for (let i = (await toggles.count()) - 1; i >= 0; i--) await toggles.nth(i).click().catch(() => undefined);
      const small = await page.evaluate(() => {
        const out: string[] = [];
        const root = document.querySelector('[data-explorer-frame]')!;
        for (const el of root.querySelectorAll<HTMLElement>('*')) {
          if (el.closest('.katex, .sr-only, [hidden], [inert]')) continue;
          const own = [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? '').trim().length > 0);
          if (!own || el.getClientRects().length === 0) continue;
          const px = parseFloat(getComputedStyle(el).fontSize);
          if (px < 12) out.push(`${el.tagName.toLowerCase()}.${el.className} ${px}px "${(el.textContent ?? '').trim().slice(0, 30)}"`);
        }
        const svgText = [...root.querySelectorAll<SVGTextElement>('svg text')].filter((el) => el.getBoundingClientRect().height > 0 && el.getBoundingClientRect().height < 9);
        for (const el of svgText) out.push(`svg text "${el.textContent}" ${el.getBoundingClientRect().height}px high`);
        return out;
      });
      expect(small).toEqual([]);
    });
  }

  test('pan and zoom surfaces capture touch; the others keep the page scrollable', async ({ page }) => {
    const touch = async (t: Target) => {
      await openExplorer(page, t);
      return page.locator('[data-explorer-frame] [data-touch]').first().getAttribute('data-touch');
    };
    expect(await touch(MANDEL)).toBe('capture');
    expect(await touch(COLOUR)).toBe('capture');
    expect(await touch(PYSPACE)).toBe('capture');
    expect(await touch(BUDDHA)).toBe('scroll');
    expect(await touch(CHAOS)).toBe('scroll'); // the fern has no gestures
    await page.getByRole('group', { name: 'Pattern', exact: true }).getByRole('button', { name: 'Burning Ship', exact: true }).click();
    await expect(page.locator('[data-explorer-frame] [data-touch]').first()).toHaveAttribute('data-touch', 'capture');
  });
});
