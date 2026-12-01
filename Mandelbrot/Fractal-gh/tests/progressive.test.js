// Tests of js/progressive.js without a browser: the planning of passes and bands, and a complete
// render on the page thread (inline mode) that must equal the picture drawn in one go.
'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { load, fakeCanvas } = require('./load.js');

const context = load(['engine.js', 'mandelbrot.js', 'progressive.js'], {
  document: { currentScript: { src: 'http://localhost/app/js/progressive.js' } },
  navigator: { hardwareConcurrency: 4 },
  location: { href: 'http://localhost/app/', protocol: 'http:' },
});
const { Fractal, ProgressiveRenderer, planJobs, engine } = context.mandelbrot;

const view = (width, height) => ({ width, height, xMin: -2, yMax: 1, dx: 3 / width, dy: 2 / height, max: 100, smooth: false });

test('the jobs cover every cell row of every pass exactly once', () => {
  for (const [width, height] of [[1, 1], [7, 5], [300, 200], [1000, 777], [2880, 1800], [390, 844]]) {
    for (const workers of [1, 4, 8]) {
      const jobs = planJobs(view(width, height), workers);
      const steps = [...new Set(jobs.map((j) => j.step))];
      assert.deepEqual(steps, width * height >= 120000 ? [8, 1] : [1], `${width}x${height}`);
      for (const step of steps) {
        const rows = engine.cellRows(view(width, height), step);
        const seen = new Array(rows).fill(0);
        for (const job of jobs.filter((j) => j.step === step)) {
          assert.ok(job.row0 >= 0 && job.row0 < job.row1 && job.row1 <= rows);
          for (let r = job.row0; r < job.row1; r++) seen[r] += 1;
        }
        assert.ok(seen.every((n) => n === 1), `${width}x${height}, ${workers} workers, step ${step}`);
      }
      assert.equal(jobs.findIndex((j) => j.step === 1) >= jobs.findIndex((j) => j.step === 8), true, 'coarse pass first');
    }
  }
});

function waitFor(renderer) {
  return new Promise((resolve) => { renderer.ondone = resolve; });
}

test('an inline render paints exactly the picture that a single draw gives, coarse pass first', async () => {
  const bytes = (fractal) => Array.from(fractal.image.data);
  const reference = new Fractal(fakeCanvas(420, 300));
  reference.update({ cords: { xCartMin: -0.8, xCartMax: -0.6, yCartMin: 0.05, yCartMax: 0.15 }, maxEscapeTime: 300 });

  const canvas = fakeCanvas(420, 300);
  const renderer = new ProgressiveRenderer({ inline: true });
  assert.equal(renderer.mode, 'page thread');
  const fractal = new Fractal(canvas, { renderer });
  const progress = [];
  renderer.onprogress = (f) => progress.push(f);
  const done = waitFor(renderer);
  fractal.update({ cords: { xCartMin: -0.8, xCartMax: -0.6, yCartMin: 0.05, yCartMax: 0.15 }, maxEscapeTime: 300 });
  assert.equal(renderer.busy, true);
  await done;
  assert.deepEqual(bytes(fractal), bytes(reference));
  assert.equal(fractal.valuesReady, true);
  assert.deepEqual(Array.from(fractal.values), Array.from(reference.values));
  assert.ok(progress.length > 3 && progress.every((f, i) => i === 0 || f > progress[i - 1]) && progress.at(-1) === 1);
  // the first thing painted is the coarse pass: one put of the whole image, in 8 x 8 blocks
  const [image, , , , first, width, rows] = canvas.puts[0];
  assert.equal(width, 420);
  assert.equal(first, 0);
  assert.equal(rows, 300);
  assert.equal(image.data.length, 420 * 300 * 4);
});

test('a new render cancels the one in progress: only the newest view is finished', async () => {
  const canvas = fakeCanvas(420, 300);
  const renderer = new ProgressiveRenderer({ inline: true });
  const fractal = new Fractal(canvas, { renderer });
  let finished = 0;
  renderer.ondone = () => { finished += 1; };
  fractal.update({ maxEscapeTime: 448 });
  await new Promise((resolve) => setTimeout(resolve, 2)); // let the first draw get going
  const done = waitFor(renderer);
  fractal.update({ cords: { xCartMin: -0.8, xCartMax: -0.6, yCartMin: 0.05, yCartMax: 0.15 } });
  await done;
  assert.equal(fractal.valuesReady, true);
  const reference = new Fractal(fakeCanvas(420, 300));
  reference.update({ maxEscapeTime: 448, cords: { xCartMin: -0.8, xCartMax: -0.6, yCartMin: 0.05, yCartMax: 0.15 } });
  assert.deepEqual(Array.from(fractal.values), Array.from(reference.values));
  assert.equal(finished, 0, 'the cancelled render never reported completion');
});

test('a palette change repaints the finished samples without computing them again', async () => {
  const renderer = new ProgressiveRenderer({ inline: true });
  const fractal = new Fractal(fakeCanvas(200, 100), { renderer });
  const done = waitFor(renderer);
  fractal.update({ maxEscapeTime: 448 });
  await done;
  const samples = fractal.values;
  const before = Array.from(fractal.image.data);
  assert.equal(fractal.update({ palette: 'fire' }), true);
  assert.equal(renderer.busy, false, 'no new render was started');
  assert.equal(fractal.values, samples);
  assert.notDeepEqual(Array.from(fractal.image.data), before);
  const reference = new Fractal(fakeCanvas(200, 100));
  reference.update({ maxEscapeTime: 448, palette: 'fire' });
  assert.deepEqual(Array.from(fractal.image.data), Array.from(reference.image.data));
});
