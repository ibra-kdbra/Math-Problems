// Tests of js/engine.js: escape times, smooth counts, palettes, cell rendering and painting.
'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { load } = require('./load.js');

const { engine } = load(['engine.js']).mandelbrot;

// first n with |z_n| > 2, written with explicit complex arithmetic and without any shortcut
function referenceEscape(cx, cy, max) {
  let x = 0;
  let y = 0;
  for (let n = 1; n <= max; n++) {
    [x, y] = [x * x - y * y + cx, 2 * x * y + cy];
    if (Math.hypot(x, y) > 2) return n;
  }
  return max;
}

// deterministic pseudo-random numbers in [0, 1)
function sequence(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

test('sample() equals the plain loop on 9000 points, including the interior and the boundary', () => {
  const random = sequence(7);
  let inside = 0;
  for (let k = 0; k < 6000; k++) {
    const x = -2.1 + 2.9 * random();
    const y = -1.2 + 2.4 * random();
    const max = [100, 224, 700][k % 3];
    const n = engine.sample(x, y, max, false);
    assert.equal(n, referenceEscape(x, y, max), `c = ${x} + ${y}i, max ${max}`);
    if (n === max) inside += 1;
  }
  assert.ok(inside > 500, `${inside} interior points were tested`);
  // zoomed boundary samples (seahorse valley, the needle, the cusp), where the cycle test must not misfire
  for (let k = 0; k < 1000; k++) {
    for (const [x0, y0, size] of [[-0.7436, 0.1318, 0.002], [-1.7685, 0, 0.001], [0.25, 0, 0.0005]]) {
      const x = x0 + size * random();
      const y = y0 + size * random();
      assert.equal(engine.sample(x, y, 1500, false), referenceEscape(x, y, 1500), `c = ${x} + ${y}i`);
    }
  }
});

test('known points: -2 and the period-3 centre are inside, 1 escapes after 3 steps', () => {
  for (const [x, y] of [[0, 0], [-1, 0], [-2, 0], [0.25, 0], [0, 1], [-0.1226, 0.7449], [-1.75, 0]]) {
    assert.equal(engine.sample(x, y, 224, false), 224, `${x} + ${y}i`);
    assert.equal(engine.sample(x, y, 224, true), 224, `smooth ${x} + ${y}i`);
  }
  assert.equal(engine.sample(1, 0, 224, false), 3);
  assert.equal(engine.sample(2, 0, 224, false), 2);
  assert.equal(engine.sample(3, 0, 224, false), 1);
});

test('smooth counts: close to the integer count, continuous, in range, exactly max inside', () => {
  const random = sequence(11);
  let sum = 0;
  let count = 0;
  for (let k = 0; k < 3000; k++) {
    const x = -2.1 + 2.9 * random();
    const y = -1.2 + 2.4 * random();
    const n = engine.sample(x, y, 400, false);
    const nu = engine.sample(x, y, 400, true);
    if (n === 400) {
      assert.equal(nu, 400, 'the interior stays at max');
    } else {
      assert.ok(nu >= 1 && nu <= 399, `${nu}`);
      assert.ok(nu - n >= -1 && nu - n <= 5, `c = ${x} + ${y}i: smooth ${nu} vs integer ${n}`);
      sum += nu - n;
      count += 1;
    }
  }
  assert.ok(Math.abs(sum / count) < 0.6, `the smooth count is the integer count on average: ${sum / count}`);
  // along the real axis outside the set the count grows without jumps: neighbours 1e-9 apart
  // differ by far less than the step of 1 that the integer count makes at its band edges
  let largest = 0;
  for (let x = 0.2501; x < 2; x += 0.00137) {
    const a = engine.sample(x, 0.0003, 5000, true);
    const b = engine.sample(x + 1e-9, 0.0003, 5000, true);
    if (a < 5000 && b < 5000) largest = Math.max(largest, Math.abs(a - b));
  }
  assert.ok(largest < 1e-3, `largest jump between neighbours: ${largest}`);
  // and the integer count does jump there, so the test can tell the difference
  let jumps = 0;
  for (let x = 0.26; x < 2; x += 0.0001) {
    if (engine.sample(x, 0, 5000, false) !== engine.sample(x + 1e-9, 0, 5000, false)) jumps += 1;
  }
  assert.ok(jumps > 0);
});

test('maximum escape time: clamp to [14, 1792] and a multiple of 7', () => {
  for (const [input, expected] of [[5, 14], [20, 14], [500, 497], [224, 224], [5000, 1792], [NaN, 224], ['448', 448]]) {
    assert.equal(engine.clampEscapeTime(input), expected, String(input));
  }
});

test('palettes: bytes, black up to 2, interior colour at max, known entries', () => {
  for (const name of engine.PALETTE_NAMES) {
    for (const max of [14, 224, 1792]) {
      const table = engine.buildPalette(max, name);
      assert.equal(table.length, 3 * (max + 1));
      assert.deepEqual(Array.from(table.slice(0, 9)), [0, 0, 0, 0, 0, 0, 0, 0, 0], `${name}: escape times 0 to 2 are black`);
      assert.deepEqual(Array.from(table.slice(3 * max)), [0, 25, 0], `${name}: interior`);
      assert.ok(Array.from(table.slice(9, 3 * max)).some((v) => v > 0), `${name} has colour`);
    }
  }
  assert.deepEqual(Array.from(engine.buildPalette(224, 'nonsense')), Array.from(engine.buildPalette(224, 'cube')));
});

test("palette 'classic': seven cases with two channels fixed, white at the end of cases 2, 4 and 6", () => {
  const max = 224;
  const span = max / 7;
  const table = engine.buildPalette(max, 'classic');
  const at = (n) => Array.from(table.slice(3 * n, 3 * n + 3));
  const caseOf = (n) => Math.floor(n / span);
  const fixed = [
    [0, null, 0], [0, 255, null], [null, 255, 255], [null, 0, 255], [255, null, 255], [255, null, 0], [255, 255, null],
  ];
  for (let n = 3; n < max; n++) {
    const rule = fixed[caseOf(n)];
    const colour = at(n);
    rule.forEach((value, channel) => {
      if (value !== null) assert.equal(colour[channel], value, `n = ${n}, channel ${channel}`);
    });
  }
  // ramps start at 0 and end at 255 (the last level of a case is one step short of it)
  assert.deepEqual(at(span), [0, 255, 0]); // case 1 starts: G = 255, B = 0
  assert.ok(at(3 * span - 1)[0] >= 255 - Math.ceil(256 / span)); // case 2 ends close to white
  assert.deepEqual(at(3 * span), [0, 0, 255]); // case 3: G = 0, B = 255, red starts at 0
});

test('cyclic palettes repeat with their period and are continuous', () => {
  for (const [name, period] of [['fire', 64], ['ice', 64], ['rainbow', 48], ['grey', 32]]) {
    const table = engine.buildPalette(448, name);
    const at = (n) => Array.from(table.slice(3 * n, 3 * n + 3));
    for (let n = 10; n < 300; n += 7) assert.deepEqual(at(n), at(n + period), `${name} ${n}`);
    // neighbouring colours are close (no jump larger than a fraction of the range)
    for (let n = 4; n < 440; n++) {
      const d = Math.max(...at(n).map((v, i) => Math.abs(v - at(n + 1)[i])));
      assert.ok(d <= 70, `${name}: step of ${d} at ${n}`);
    }
  }
});

test('colourOf interpolates between table entries and never blends into the interior colour', () => {
  const max = 224;
  const table = engine.buildPalette(max, 'cube');
  const out = [0, 0, 0];
  engine.colourOf(table, max, true, 40.5, out);
  const a = Array.from(table.slice(120, 123));
  const b = Array.from(table.slice(123, 126));
  assert.deepEqual(out.map(Math.round), a.map((v, i) => Math.round((v + b[i]) / 2)));
  engine.colourOf(table, max, true, 40, out);
  assert.deepEqual(out, a);
  engine.colourOf(table, max, true, max - 0.5, out);
  assert.deepEqual(out, Array.from(table.slice(3 * (max - 1), 3 * max)), 'the last escape colour is not blended with the interior');
  engine.colourOf(table, max, true, max, out);
  assert.deepEqual(out, [0, 25, 0]);
  engine.colourOf(table, max, false, 77, out);
  assert.deepEqual(out, Array.from(table.slice(231, 234)));
});

test('renderCells samples the centre of each cell, rows band by band', () => {
  const view = { xMin: -2, yMax: 1, dx: 3 / 30, dy: 2 / 20, width: 30, height: 20, max: 100, smooth: false };
  const all = engine.renderCells(view, 1, 0, 20);
  assert.equal(all.length, 600);
  for (const [column, row] of [[0, 0], [29, 0], [0, 19], [15, 10], [29, 19], [7, 3]]) {
    assert.equal(all[row * 30 + column], engine.sample(-2 + (column + 0.5) * 0.1, 1 - (row + 0.5) * 0.1, 100, false), `${column}, ${row}`);
  }
  // bands put together give the whole image
  const parts = [engine.renderCells(view, 1, 0, 7), engine.renderCells(view, 1, 7, 8), engine.renderCells(view, 1, 8, 20)];
  assert.deepEqual(Array.from(Float32Array.from(parts.flatMap((p) => Array.from(p)))), Array.from(all));
  // coarse cells: 30x20 pixels in steps of 8 -> 4 x 3 cells, sampled at (i * 8 + 4) pixels
  assert.equal(engine.cellColumns(view, 8), 4);
  assert.equal(engine.cellRows(view, 8), 3);
  const coarse = engine.renderCells(view, 8, 0, 3);
  assert.equal(coarse.length, 12);
  assert.equal(coarse[5], engine.sample(-2 + (1 * 8 + 4) * 0.1, 1 - (1 * 8 + 4) * 0.1, 100, false));
});

test('paintCells fills square blocks, clips at the edges and reports the rows it wrote', () => {
  const view = { xMin: 0, yMax: 0, dx: 1, dy: 1, width: 10, height: 7, max: 50, smooth: false };
  const palette = engine.buildPalette(50, 'cube');
  const rgba = new Uint8ClampedArray(10 * 7 * 4);
  const cells = new Float32Array(3 * 2).map((_, i) => 10 + 5 * i); // 3 columns x 2 rows of 4 x 4 cells (width 10, height 7)
  const [first, last] = engine.paintCells(rgba, view, palette, 4, 0, cells);
  assert.deepEqual(Array.from([first, last]), [0, 7]);
  const pixel = (x, y) => Array.from(rgba.slice(4 * (y * 10 + x), 4 * (y * 10 + x) + 4));
  const colour = (n) => [...palette.slice(3 * n, 3 * n + 3), 255];
  assert.deepEqual(pixel(0, 0), colour(10));
  assert.deepEqual(pixel(3, 3), colour(10));
  assert.deepEqual(pixel(4, 0), colour(15));
  assert.deepEqual(pixel(9, 3), colour(20));
  assert.deepEqual(pixel(0, 4), colour(25));
  assert.deepEqual(pixel(9, 6), colour(35));
  // a second band starting at cell row 1 only touches the rows from 4 on
  const other = new Uint8ClampedArray(10 * 7 * 4);
  assert.deepEqual(Array.from(engine.paintCells(other, view, palette, 4, 1, cells.slice(0, 3))), [4, 7]);
  assert.deepEqual(Array.from(other.slice(0, 4 * 40)), new Array(160).fill(0));
});
