// Unit tests of app/fractal.js in Node (no browser): run with `node --test tests/`.
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

// Load fractal.js with just the browser pieces it uses: window and ImageData.
function loadFractal() {
  class ImageData {
    constructor(width, height) {
      this.width = width;
      this.height = height;
      this.data = new Uint8ClampedArray(width * height * 4);
    }
  }
  const context = { window: {}, ImageData, console };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'app', 'fractal.js'), 'utf8'), context);
  return context.window.mandelbrotFractal.Fractal;
}

const Fractal = loadFractal();

// rgbNum() as a plain array of this realm (fractal.js runs in its own vm context)
function rgb(fractal, escapeTime) {
  return Array.from(fractal.rgbNum(escapeTime));
}

function makeFractal(width = 800, height = 600) {
  const drawn = [];
  const canvas = { width, height, getContext: () => ({ putImageData: (image) => drawn.push(image) }) };
  const fractal = new Fractal(canvas);
  return { fractal, canvas, drawn };
}

test('escape times of known points', () => {
  const { fractal } = makeFractal();
  const max = fractal.maxEscapeTime;
  assert.equal(max, 224);
  assert.equal(fractal.calcEscapeTime(0, 0), max, 'c = 0 is in the set');
  assert.equal(fractal.calcEscapeTime(-1, 0), max, 'c = -1 (period-2 bulb)');
  assert.equal(fractal.calcEscapeTime(-1.5, 0), max, 'the real segment [-2, 1/4] is in the set');
  assert.equal(fractal.calcEscapeTime(0.25, 0), max, 'c = 1/4, cusp of the main cardioid');
  assert.ok(fractal.calcEscapeTime(0.26, 0) < max, 'c = 0.26 escapes');
  assert.equal(fractal.calcEscapeTime(0, 1), max, 'c = i is in the set');
  // the loop starts from z = c and stops once |z| >= 2: c = 1 -> z = 2 after one step
  assert.equal(fractal.calcEscapeTime(1, 0), 1);
  assert.equal(fractal.calcEscapeTime(3, 0), 0, '|c| >= 2 counts 0');
  // the loop runs while |z| < 2 and starts from z = c, so the boundary point c = -2 counts 0
  assert.equal(fractal.calcEscapeTime(-2, 0), 0);
});

test('maximum escape time is clamped to [14, 1792] and rounded down to a multiple of 7', () => {
  const { fractal } = makeFractal();
  const cases = [[5, 14], [14, 14], [500, 497], [224, 224], [5000, 1792], [1792, 1792]];
  for (const [input, expected] of cases) {
    fractal.setMaxEscapeTime(input);
    assert.equal(fractal.maxEscapeTime, expected, `setMaxEscapeTime(${input})`);
  }
});

test('rgbNum gives three integers in [0, 255] for every escape time', () => {
  const { fractal } = makeFractal();
  for (const max of [224, 448, 896, 1792]) {
    fractal.setMaxEscapeTime(max);
    for (let e = 0; e <= max; e++) {
      const rgb = fractal.rgbNum(e);
      assert.equal(rgb.length, 3);
      for (const channel of rgb) {
        assert.ok(Number.isInteger(channel) && channel >= 0 && channel <= 255, `max ${max}, escape ${e}: ${rgb}`);
      }
    }
    assert.deepEqual(rgb(fractal, 0), [0, 0, 0]);
    assert.deepEqual(rgb(fractal, max), [0, 25, 0]);
  }
});

test('pixel to plane mapping: x grows to the right, y (imaginary part) grows upwards', () => {
  const { fractal, canvas } = makeFractal();
  const cords = fractal.cords;
  assert.equal(fractal.pixelToCartX(0), cords.xCartMin);
  assert.equal(fractal.pixelToCartX(canvas.width), cords.xCartMax);
  assert.equal(fractal.pixelToCartY(0), cords.yCartMax);
  assert.equal(fractal.pixelToCartY(canvas.height), cords.yCartMin);
});

test('the default view is aligned to the canvas aspect ratio', () => {
  for (const [width, height] of [[800, 600], [600, 800], [1000, 1000], [2880, 1800]]) {
    const { fractal } = makeFractal(width, height);
    const c = fractal.cords;
    const ratio = (c.yCartMax - c.yCartMin) / (c.xCartMax - c.xCartMin);
    assert.ok(Math.abs(ratio - height / width) < 1e-12, `${width}x${height}`);
    assert.ok(c.xCartMin <= -2.1 && c.xCartMax >= 0.8 && c.yCartMin <= -1.2 && c.yCartMax >= 1.2);
  }
});

test('zooming in near the top of the canvas moves to positive imaginary parts', () => {
  const { fractal, drawn } = makeFractal(80, 60);
  fractal.update({ zoomInPxPoint: { xPx: 40, yPx: 5 } });
  assert.ok(fractal.cords.yCartMin > 0 && fractal.cords.yCartMax > fractal.cords.yCartMin, JSON.stringify(fractal.cords));
  assert.equal(drawn.length, 1);
  fractal.update({ zoomInPxBox: { xPxMin: 10, xPxMax: 30, yPxMin: 40, yPxMax: 55 }, distortion: true });
  assert.ok(fractal.cords.yCartMin < fractal.cords.yCartMax);
  assert.ok(fractal.cords.xCartMin < fractal.cords.xCartMax);
});

test('drawn image is the right way up: rows above the real axis show Im(c) > 0', () => {
  const { fractal, drawn } = makeFractal(40, 30);
  // seahorse valley, which lies above the real axis
  fractal.update({ cords: { xCartMin: -0.8, xCartMax: -0.7, yCartMin: 0.05, yCartMax: 0.15 }, distortion: true });
  const image = drawn.at(-1);
  // compare the top-left pixel with an independent computation of its escape time
  const expected = rgb(fractal, fractal.calcEscapeTime(-0.8, 0.15));
  assert.deepEqual(Array.from(image.data.slice(0, 3)), expected);
  // the bottom row is near Im = 0.05; the mirrored row (Im = -0.05 side) must not be used
  const bottomLeft = ((image.height - 1) * image.width) * 4;
  const yBottom = fractal.pixelToCartY(image.height - 1);
  assert.ok(yBottom > 0.05 && yBottom < 0.06);
  assert.deepEqual(Array.from(image.data.slice(bottomLeft, bottomLeft + 3)), rgb(fractal, fractal.calcEscapeTime(-0.8, yBottom)));
});

test('update() redraws only when something changed, and does not log', () => {
  const { fractal, drawn } = makeFractal(20, 10);
  const logged = [];
  const original = console.log;
  console.log = (...args) => logged.push(args);
  try {
    fractal.update({ maxEscapeTime: 448 });
    fractal.update({ maxEscapeTime: 448 });
  } finally {
    console.log = original;
  }
  assert.equal(drawn.length, 1);
  assert.deepEqual(logged, []);
});
