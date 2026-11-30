// Unit tests for pps-core.js. Run from the project directory with: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const PPS = require(path.join(__dirname, '..', 'pps-core.js'));

// Small deterministic generator (mulberry32) so the tests are repeatable.
function seeded(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function particle(x, y, phi) {
  return { x, y, phi, phiSin: Math.sin(phi), phiCos: Math.cos(phi), L: 0, R: 0, N: 0 };
}

function randomParticles(n, w, h, rnd) {
  return Array.from({ length: n }, () => particle(rnd() * w, rnd() * h, rnd() * 2 * Math.PI));
}

// O(n^2) reference using the same wrapped (shortest way round) metric.
function bruteForce(ps, n, w, h, r2s) {
  return ps.slice(0, n).map((pi, i) => {
    let L = 0, R = 0, N = 0;
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const pj = ps[j];
      const sx = PPS.scope(pj.x - pi.x + w / 2, w) - w / 2;
      const sy = PPS.scope(pj.y - pi.y + h / 2, h) - h / 2;
      if (sx * sx + sy * sy <= r2s[i % r2s.length]) {
        N++;
        if (sx * pi.phiSin - sy * pi.phiCos > 0) L++; else R++;
      }
    }
    return { L, R, N };
  });
}

function assertMatchesBruteForce(ps, n, w, h, cell, r2s, label) {
  PPS.countNeighbours(ps, n, w, h, cell, r2s);
  const expected = bruteForce(ps, n, w, h, r2s);
  for (let i = 0; i < n; i++) {
    assert.deepEqual({ L: ps[i].L, R: ps[i].R, N: ps[i].N }, expected[i], `${label}: particle ${i}`);
  }
}

test('scope wraps into [0, max)', () => {
  assert.equal(PPS.scope(-0.5, 10), 9.5);
  assert.equal(PPS.scope(10, 10), 0);
  assert.equal(PPS.scope(23, 10), 3);
  assert.equal(PPS.scope(-1e-17, 1000), 0);  // -tiny + 1000 rounds to 1000, which is outside [0, 1000)
});

test('sign', () => {
  assert.equal(PPS.sign(-3), -1);
  assert.equal(PPS.sign(0), 0);
  assert.equal(PPS.sign(2), 1);
});

test('neighbourCells lists each wrapped cell once', () => {
  assert.deepEqual(PPS.neighbourCells(1), [[0]]);
  assert.deepEqual(PPS.neighbourCells(2).map((c) => c.slice().sort()), [[0, 1], [0, 1]]);
  assert.deepEqual(PPS.neighbourCells(4)[0], [3, 0, 1]);
});

test('grid count equals brute force on a fine grid (n = 600, density 8 at 1280 x 800)', () => {
  const rnd = seeded(1);
  const w = 1280, h = 800, n = 600;
  const r = Math.sqrt((w * h * 8) / (n * Math.PI));
  const ps = randomParticles(n, w, h, rnd);
  assertMatchesBruteForce(ps, n, w, h, r, [r * r], '19 x 12 cells');
});

test('grid count equals brute force on 2 x 1 and 1 x 1 grids (no double counting)', () => {
  const rnd = seeded(2);
  const w = 1280, h = 800, n = 100;
  const r = Math.sqrt((w * h * 100) / (n * Math.PI));  // ~571 px: 2 x 1 cells
  const ps = randomParticles(n, w, h, rnd);
  assertMatchesBruteForce(ps, n, w, h, r, [r * r], '2 x 1 cells');
  assertMatchesBruteForce(ps, n, w, h, 900, [900 * 900], '1 x 1 cells');
  // A radius larger than the whole canvas used to give 0 cells (division by zero).
  assertMatchesBruteForce(ps, n, w, h, 5000, [5000 * 5000], 'r > canvas');
  for (const p of ps) assert.equal(p.N, n - 1);
});

test('grid count equals brute force with two species of different radii', () => {
  const rnd = seeded(3);
  const w = 900, h = 700, n = 400;
  const ps = randomParticles(n, w, h, rnd);
  assertMatchesBruteForce(ps, n, w, h, 80, [40 * 40, 80 * 80], 'two species');
});

test('only the first n particles are counted', () => {
  const ps = [particle(10, 10, 0), particle(12, 10, 0), particle(11, 10, 0)];
  PPS.countNeighbours(ps, 2, 100, 100, 10, [100]);
  assert.equal(ps[0].N, 1);
  assert.equal(ps[1].N, 1);
});

test('a neighbour ahead-right of a particle heading +x (y down) is counted in R, ahead-left in L', () => {
  const ps = [particle(50, 50, 0), particle(55, 55, Math.PI)];  // second one is below-right on screen
  PPS.countNeighbours(ps, 2, 100, 100, 20, [400]);
  assert.deepEqual([ps[0].L, ps[0].R, ps[0].N], [0, 1, 1]);
  // Seen from the second particle (heading -x), the first one is up-left on screen: on its right.
  assert.deepEqual([ps[1].L, ps[1].R, ps[1].N], [0, 1, 1]);

  const qs = [particle(50, 50, 0), particle(55, 45, 0)];  // above-right on screen: ahead-left
  PPS.countNeighbours(qs, 2, 100, 100, 20, [400]);
  assert.deepEqual([qs[0].L, qs[0].R], [1, 0]);
});

test('neighbours across the screen edge are found (torus)', () => {
  const ps = [particle(1, 50, 0), particle(99, 50, 0)];
  PPS.countNeighbours(ps, 2, 100, 100, 10, [25]);
  assert.equal(ps[0].N, 1);
  assert.equal(ps[1].N, 1);
});

test('with N = 0 one step turns by exactly alpha and then moves exactly v along the new heading', () => {
  const alpha = (17 / 180) * Math.PI, beta = 0.5, v = 3;
  const p = particle(100, 100, 0.3);
  PPS.turnAndMove(p, alpha, beta, v, 1000, 1000);
  const phi = 0.3 + alpha;
  assert.ok(Math.abs(p.phi - phi) < 1e-12);
  assert.ok(Math.abs(p.x - (100 + v * Math.cos(phi))) < 1e-12);
  assert.ok(Math.abs(p.y - (100 + v * Math.sin(phi))) < 1e-12);
  assert.equal(p.phiSin, Math.sin(p.phi));
  assert.equal(p.phiCos, Math.cos(p.phi));
});

test('the turn is alpha + beta * N * sign(R - L)', () => {
  const alpha = 0.1, beta = 0.05;
  const right = Object.assign(particle(50, 50, 1), { L: 1, R: 3, N: 4 });
  PPS.turnAndMove(right, alpha, beta, 0, 100, 100);
  assert.ok(Math.abs(right.phi - (1 + alpha + beta * 4)) < 1e-12);
  const left = Object.assign(particle(50, 50, 1), { L: 3, R: 1, N: 4 });
  PPS.turnAndMove(left, alpha, beta, 0, 100, 100);
  assert.ok(Math.abs(left.phi - (1 + alpha - beta * 4)) < 1e-12);
  const balanced = Object.assign(particle(50, 50, 1), { L: 2, R: 2, N: 4 });
  PPS.turnAndMove(balanced, alpha, beta, 0, 100, 100);
  assert.ok(Math.abs(balanced.phi - (1 + alpha)) < 1e-12);
});

test('moving wraps round the edges', () => {
  const p = particle(99, 1, 0);
  PPS.turnAndMove(p, -Math.PI / 2, 0, 2, 100, 100);  // heading 0 -> -90 degrees: straight up on screen
  assert.ok(Math.abs(p.x - 99) < 1e-9);
  assert.ok(Math.abs(p.y - 99) < 1e-9);
});

test('parseQuery accepts presets, species and species + environment', () => {
  assert.deepEqual(PPS.parseQuery('3', 18), { preset: 3 });
  assert.deepEqual(PPS.parseQuery('180,17,0.134', 18), { alpha: 180, beta: 17, gamma: 0.134 });
  assert.deepEqual(PPS.parseQuery('180,17,0.134,600,8,0.1,1,15,0', 18), {
    alpha: 180, beta: 17, gamma: 0.134, env: { n: 600, d: 8, s: 0.1, o: 1, f: 15, dist: 0 },
  });
});

test('parseQuery rejects unknown presets and malformed settings', () => {
  for (const q of ['', '99', '-1', '1.5', 'abc', '1,2', '0,0,0.1,600', '1,,2', 'alert(1)',
    '0,0,0', '0,0,0.1,0,8,0.1,1,15,0', '0,0,0.1,600,8,0.1,1,15,2', '0,0,0.1,600,0,0.1,1,15,0']) {
    assert.equal(PPS.parseQuery(q, 18), null, q);
  }
});
