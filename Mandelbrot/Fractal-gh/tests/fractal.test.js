// Unit tests of js/mandelbrot.js (with js/engine.js) in Node, no browser: node --test tests/fractal.test.js
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

// Load the renderer with the only browser pieces it uses: window and ImageData.
function loadFractal() {
  class ImageData {
    constructor(width, height) {
      this.width = width;
      this.height = height;
      this.data = new Uint8ClampedArray(width * height * 4);
    }
  }
  const context = { ImageData, console };
  context.window = context;
  vm.createContext(context);
  for (const file of ['engine.js', 'mandelbrot.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', file), 'utf8'), context, { filename: file });
  }
  return context.mandelbrot.Fractal;
}

const Fractal = loadFractal();

function makeFractal(width = 800, height = 600) {
  const drawn = [];
  const canvas = { width, height, getContext: () => ({ putImageData: (image) => drawn.push(image) }) };
  const fractal = new Fractal(canvas);
  fractal.smooth = false; // integer escape times unless a test asks for smooth colours
  return { fractal, canvas, drawn };
}

// colour() as a plain array of this realm (the renderer runs in its own vm context)
const rgb = (fractal, n) => Array.from(fractal.colour(n));

// Independent escape count with complex arithmetic written out: first n with |z_n| > 2.
function referenceEscape(cx, cy, max) {
  let x = 0;
  let y = 0;
  for (let n = 1; n <= max; n++) {
    [x, y] = [x * x - y * y + cx, 2 * x * y + cy];
    if (Math.hypot(x, y) > 2) return n;
  }
  return max;
}

test('escape times of known points', () => {
  const { fractal } = makeFractal();
  const max = fractal.maxEscapeTime;
  assert.equal(max, 224);
  for (const [x, y, what] of [[0, 0, 'c = 0'], [-1, 0, 'period-2 centre'], [-1.5, 0, 'real segment'],
    [0.25, 0, 'cusp of the main cardioid'], [0, 1, 'c = i'], [-2, 0, 'tip c = -2'], [-1.75, 0, 'period-3 window'],
    [-0.1226, 0.7449, 'centre of the upper period-3 bulb']]) {
    assert.equal(fractal.escapeTime(x, y), max, `${what} is in the set`);
  }
  assert.ok(fractal.escapeTime(0.26, 0) < max, 'c = 0.26 escapes');
  assert.equal(fractal.escapeTime(1, 0), 3, 'z: 0, 1, 2, 5');
  assert.equal(fractal.escapeTime(2, 0), 2, 'z: 0, 2, 6');
  assert.equal(fractal.escapeTime(3, 0), 1, '|c| > 2 escapes at once');
  assert.equal(fractal.escapeTime(0, -3), 1);
});

test('escape times agree with an independent loop', () => {
  const { fractal } = makeFractal();
  fractal.setMaxEscapeTime(448);
  for (let k = 0; k < 500; k++) {
    const x = -2.2 + 3 * ((k * 0.618034) % 1);
    const y = -1.3 + 2.6 * ((k * 0.414214) % 1);
    assert.equal(fractal.escapeTime(x, y), referenceEscape(x, y, 448), `c = ${x} + ${y}i`);
  }
});

test('maximum escape time is clamped to [14, 1792] and rounded down to a multiple of 7', () => {
  const { fractal } = makeFractal();
  for (const [input, expected] of [[5, 14], [14, 14], [20, 14], [500, 497], [224, 224], [5000, 1792], [1792, 1792]]) {
    fractal.setMaxEscapeTime(input);
    assert.equal(fractal.maxEscapeTime, expected, `setMaxEscapeTime(${input})`);
  }
});

test('colours are bytes; black up to 2, dark green inside', () => {
  const { fractal } = makeFractal();
  for (const max of [14, 224, 448, 896, 1792]) {
    fractal.setMaxEscapeTime(max);
    for (let n = 0; n <= max; n++) {
      const c = fractal.colour(n);
      assert.equal(c.length, 3);
      for (const channel of c) assert.ok(Number.isInteger(channel) && channel >= 0 && channel <= 255, `${max}/${n}`);
    }
    for (const n of [0, 1, 2]) assert.deepEqual(rgb(fractal, n), [0, 0, 0], `escape time ${n}`);
    assert.notDeepEqual(rgb(fractal, 3), [0, 0, 0]);
    assert.deepEqual(rgb(fractal, max), [0, 25, 0]);
  }
});

test('the palette walks the edges of the RGB cube: one channel changes at a time', () => {
  const { fractal } = makeFractal();
  for (const max of [14, 224, 448, 1792]) {
    fractal.setMaxEscapeTime(max);
    const span = max / 7;
    const seen = new Set();
    let previous = rgb(fractal, 3);
    seen.add(previous.join());
    for (let n = 4; n < max; n++) {
      const colour = rgb(fractal, n);
      const changed = colour.map((v, i) => Math.abs(v - previous[i])).filter((d) => d > 0);
      // with 256 escape times per segment a ramp ends on the next corner, which the following
      // segment starts from, so the 6 inner corners appear twice; otherwise colours never repeat
      assert.equal(changed.length, span === 256 && n % span === 0 ? 0 : 1, `${max}: escape times ${n - 1} and ${n}`);
      assert.ok(changed.length === 0 || changed[0] <= Math.ceil(256 / span), `${max}: step ${changed[0]} at ${n}`);
      seen.add(colour.join());
      previous = colour;
    }
    assert.equal(seen.size, span === 256 ? max - 9 : max - 3, `${max}: distinct colours`);
  }
  // segment starts are the cube corners in Gray-code order
  fractal.setMaxEscapeTime(224);
  const corners = [0, 32, 64, 96, 128, 160, 192].map((n) => rgb(fractal, n));
  assert.deepEqual(corners.slice(1), [[0, 255, 0], [0, 255, 255], [0, 0, 255], [255, 0, 255], [255, 0, 0], [255, 255, 0]]);
});

test('pixel to plane mapping: x grows to the right, y (imaginary part) grows upwards', () => {
  const { fractal, canvas } = makeFractal();
  const c = fractal.cords;
  const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, `${a} != ${b}`);
  close(fractal.pixelToX(0), c.xCartMin);
  close(fractal.pixelToX(canvas.width), c.xCartMax);
  close(fractal.pixelToY(0), c.yCartMax);
  close(fractal.pixelToY(canvas.height), c.yCartMin);
  assert.ok(fractal.pixelToX(10) < fractal.pixelToX(11));
  assert.ok(fractal.pixelToY(10) > fractal.pixelToY(11));
});

test('the default view is widened to the canvas aspect ratio', () => {
  for (const [width, height] of [[800, 600], [600, 800], [1000, 1000], [2880, 1800]]) {
    const { fractal } = makeFractal(width, height);
    const c = fractal.cords;
    assert.ok(Math.abs((c.yCartMax - c.yCartMin) / (c.xCartMax - c.xCartMin) - height / width) < 1e-12, `${width}x${height}`);
    assert.ok(c.xCartMin <= -2.1 && c.xCartMax >= 0.8 && c.yCartMin <= -1.2 && c.yCartMax >= 1.2);
    assert.ok(Math.abs((c.xCartMin + c.xCartMax) / 2 - -0.65) < 1e-12 && Math.abs(c.yCartMin + c.yCartMax) < 1e-12);
  }
});

test('zooming centres on the point and scales the view by 5', () => {
  const { fractal, drawn } = makeFractal(80, 60);
  const before = { ...fractal.cords };
  const point = { xPx: 20, yPx: 45 };
  const target = [fractal.pixelToX(20), fractal.pixelToY(45)];
  assert.equal(fractal.update({ zoomInPxPoint: point }), true);
  const c = fractal.cords;
  assert.ok(Math.abs((c.xCartMin + c.xCartMax) / 2 - target[0]) < 1e-12);
  assert.ok(Math.abs((c.yCartMin + c.yCartMax) / 2 - target[1]) < 1e-12);
  assert.ok(Math.abs((before.xCartMax - before.xCartMin) / (c.xCartMax - c.xCartMin) - 5) < 1e-9);
  fractal.update({ zoomOutPxPoint: { xPx: 40, yPx: 30 } }); // the centre: back to the old size
  assert.ok(Math.abs(fractal.cords.xCartMax - fractal.cords.xCartMin - (before.xCartMax - before.xCartMin)) < 1e-12);
  assert.equal(drawn.length, 2);
});

test('zooming in near the top of the canvas moves to positive imaginary parts', () => {
  const { fractal, drawn } = makeFractal(80, 60);
  fractal.update({ zoomInPxPoint: { xPx: 40, yPx: 5 } });
  assert.ok(fractal.cords.yCartMin > 0 && fractal.cords.yCartMax > fractal.cords.yCartMin, JSON.stringify(fractal.cords));
  assert.equal(drawn.length, 1);
});

test('a box zoom shows the box, widened to the canvas shape unless distortion is on', () => {
  const { fractal } = makeFractal(80, 60);
  const box = { xPxMin: 10, xPxMax: 30, yPxMin: 40, yPxMax: 55 };
  const corners = [fractal.pixelToX(10), fractal.pixelToX(30), fractal.pixelToY(55), fractal.pixelToY(40)];
  fractal.update({ zoomInPxBox: box, distortion: true });
  assert.deepEqual([fractal.cords.xCartMin, fractal.cords.xCartMax, fractal.cords.yCartMin, fractal.cords.yCartMax], corners);
  fractal.update({ distortion: false, resetToDefaultCords: true });
  fractal.update({ zoomInPxBox: box });
  const c = fractal.cords;
  assert.ok(Math.abs((c.yCartMax - c.yCartMin) / (c.xCartMax - c.xCartMin) - 60 / 80) < 1e-12);
  assert.ok(c.xCartMin <= fractal.pixelToX(0) && c.yCartMin < c.yCartMax);
});

test('starting options, resets and defaults', () => {
  const { fractal } = makeFractal(80, 60);
  const home = { ...fractal.cords };
  fractal.update({ zoomInPxPoint: { xPx: 10, yPx: 10 }, maxEscapeTime: 896, setAsStartingOptions: true });
  const start = { ...fractal.cords };
  fractal.update({ zoomInPxPoint: { xPx: 70, yPx: 50 }, maxEscapeTime: 448 });
  fractal.update({ resetCords: true, resetMaxEscapeTime: true });
  assert.deepEqual({ ...fractal.cords }, start);
  assert.equal(fractal.maxEscapeTime, 896);
  fractal.update({ resetToDefaultCords: true });
  assert.deepEqual({ ...fractal.cords }, home);
  assert.equal(fractal.maxEscapeTime, 896);
  fractal.update({ zoomInPxPoint: { xPx: 70, yPx: 50 }, maxEscapeTime: 1792 });
  fractal.update({ defaults: true });
  assert.deepEqual({ ...fractal.cords }, home);
  assert.equal(fractal.maxEscapeTime, 224);
});

test('resizing the canvas keeps the centre and refits the view', () => {
  const { fractal, canvas, drawn } = makeFractal(80, 60);
  fractal.update({ pxWidth: 50, pxHeight: 100 });
  assert.equal(canvas.width, 50);
  assert.equal(canvas.height, 100);
  const c = fractal.cords;
  assert.ok(Math.abs((c.yCartMax - c.yCartMin) / (c.xCartMax - c.xCartMin) - 2) < 1e-12);
  assert.ok(Math.abs((c.xCartMin + c.xCartMax) / 2 - -0.65) < 1e-12);
  assert.equal(drawn.at(-1).width, 50);
});

test('the drawn image is the right way up and sampled at pixel centres', () => {
  const { fractal, drawn } = makeFractal(40, 30);
  // part of the seahorse valley, above the real axis
  fractal.update({ cords: { xCartMin: -0.8, xCartMax: -0.7, yCartMin: 0.05, yCartMax: 0.15 }, distortion: true });
  const image = drawn.at(-1);
  const pixel = (column, row) => Array.from(image.data.slice(4 * (row * image.width + column), 4 * (row * image.width + column) + 3));
  for (const [column, row] of [[0, 0], [39, 0], [0, 29], [17, 11], [39, 29]]) {
    const x = fractal.pixelToX(column + 0.5);
    const y = fractal.pixelToY(row + 0.5);
    assert.ok(y > 0.05 && y < 0.15);
    assert.deepEqual(pixel(column, row), rgb(fractal, fractal.escapeTime(x, y)), `pixel ${column}, ${row}`);
  }
  assert.ok(image.data.every((v, i) => i % 4 !== 3 || v === 255), 'opaque');
});

test('update() redraws only when something changed, and does not log', () => {
  const { fractal, drawn } = makeFractal(20, 10);
  const logged = [];
  const original = console.log;
  console.log = (...args) => logged.push(args);
  try {
    assert.equal(fractal.update({ maxEscapeTime: 448 }), true);
    assert.equal(fractal.update({ maxEscapeTime: 448 }), false);
    assert.equal(fractal.update({ maxEscapeTime: 450 }), false, '450 rounds down to 448');
    assert.equal(fractal.update({}), false);
  } finally {
    console.log = original;
  }
  assert.equal(drawn.length, 1);
  assert.deepEqual(logged, []);
});

test('the renderer is also available as the plain global Fractal', () => {
  const context = { ImageData: class { constructor(w, h) { this.width = w; this.height = h; this.data = new Uint8ClampedArray(w * h * 4); } }, console };
  context.window = context;
  vm.createContext(context);
  for (const file of ['engine.js', 'mandelbrot.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', file), 'utf8'), context);
  assert.equal(vm.runInContext('Fractal === window.mandelbrot.Fractal', context), true);
  assert.equal(typeof vm.runInContext('new Fractal({ width: 8, height: 8, getContext: () => ({}) }).update', context), 'function');
});

test('smooth colouring interpolates the palette; palettes can be switched', () => {
  const { fractal, drawn } = makeFractal(60, 40);
  fractal.smooth = true;
  const a = rgb(fractal, 60);
  const b = rgb(fractal, 61);
  const mid = rgb(fractal, 60.5);
  assert.deepEqual(mid, a.map((v, i) => Math.round((v + b[i]) / 2)));
  fractal.update({ palette: 'fire' });
  assert.equal(fractal.paletteName, 'fire');
  assert.notDeepEqual(rgb(fractal, 60), a);
  fractal.update({ palette: 'no such palette' });
  assert.equal(fractal.paletteName, 'cube');
  assert.ok(drawn.length >= 1);
  // smooth on or off changes the picture, so it redraws
  const before = drawn.length;
  assert.equal(fractal.update({ smooth: false }), true);
  assert.equal(fractal.update({ smooth: false }), false);
  assert.ok(drawn.length > before);
});

test('smooth escape times are continuous while integer ones are not', () => {
  const { fractal } = makeFractal();
  fractal.setMaxEscapeTime(448);
  assert.equal(fractal.smoothEscapeTime(0, 0), 448);
  assert.ok(Math.abs(fractal.smoothEscapeTime(0.4, 0.2) - fractal.escapeTime(0.4, 0.2)) < 5);
});

test('zoom limits: the view never gets finer than double precision allows, nor wider than 100', () => {
  const { fractal } = makeFractal(800, 600);
  fractal.update({ cords: { xCartMin: -0.7436, xCartMax: -0.7436 + 1e-13, yCartMin: 0.1318, yCartMax: 0.1318 + 1e-13 } });
  assert.equal(fractal.atZoomLimit, true);
  const pitch = fractal.viewWidth / 800;
  assert.ok(pitch >= 16 * Number.EPSILON && pitch < 1e-13, `pixel pitch ${pitch}`);
  assert.ok(Math.abs(fractal.centre.x - (-0.7436 + 0.5e-13)) < 1e-12);
  fractal.update({ cords: { xCartMin: -1000, xCartMax: 1000, yCartMin: -1000, yCartMax: 1000 } });
  assert.ok(fractal.viewWidth <= 100 * (1 + 1e-12));
  assert.equal(fractal.atZoomLimit, false);
  fractal.update({ resetToDefaultCords: true });
  assert.ok(Math.abs(fractal.magnification - 1) < 1e-12, 'the default view has magnification 1');
  fractal.update({ zoomInPxPoint: { xPx: 400, yPx: 300 } });
  assert.ok(Math.abs(fractal.magnification - 5) < 1e-9);
  const limits = fractal.zoomLimits();
  assert.ok(limits.minWidth > 0 && limits.maxWidth === 100);
});

test('the centre of the view stays within 4 of the origin', () => {
  const { fractal } = makeFractal(800, 600);
  fractal.update({ cords: { xCartMin: 50, xCartMax: 53, yCartMin: -60, yCartMax: -58 } });
  assert.ok(Math.abs(fractal.centre.x) <= 4 + 1e-12 && Math.abs(fractal.centre.y) <= 4 + 1e-12, JSON.stringify(fractal.centre));
});

test('bad option values are ignored or clamped, never turned into a broken canvas', () => {
  const { fractal, canvas } = makeFractal(80, 60);
  const home = { ...fractal.cords };
  for (const cords of [{ xCartMin: NaN, xCartMax: 1, yCartMin: 0, yCartMax: 1 }, { xCartMin: 1, xCartMax: -1, yCartMin: 0, yCartMax: 1 },
    { xCartMin: 0, xCartMax: Infinity, yCartMin: 0, yCartMax: 1 }, { xCartMin: 'a', xCartMax: 1, yCartMin: 0, yCartMax: 1 }, { xCartMin: 0, xCartMax: 0, yCartMin: 0, yCartMax: 0 }]) {
    assert.equal(fractal.update({ cords }), false, JSON.stringify(cords));
    assert.deepEqual({ ...fractal.cords }, home);
  }
  fractal.update({ pxWidth: 'wide', pxHeight: NaN });
  assert.deepEqual([canvas.width, canvas.height], [80, 60]);
  fractal.update({ pxWidth: 50000, pxHeight: 1 });
  assert.deepEqual([canvas.width, canvas.height], [8192, 1]);
  assert.throws(() => fractal.update({ pxWidth: 8192, pxHeight: 8192 }), { name: 'RangeError' });
  assert.equal(fractal.update({ maxEscapeTime: 'abc' }), false, 'not a number: the default, which is already set');
});

test('values and recolour: a new palette repaints without new samples', () => {
  const { fractal, drawn } = makeFractal(40, 30);
  fractal.update({ maxEscapeTime: 448 });
  const samples = fractal.values;
  const count = drawn.length;
  assert.equal(fractal.valuesReady, true);
  assert.equal(fractal.update({ palette: 'ice' }), true);
  assert.equal(fractal.values, samples);
  assert.equal(drawn.length, count + 1);
});
