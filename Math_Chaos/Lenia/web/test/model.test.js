// Unit tests of the browser app's modules, run by Node without a browser:
//   node --test 'web/test/*.test.js'
const test = require('node:test');
const assert = require('node:assert/strict');

const FFT = require('../js/fft.js');
const Shapes = require('../js/shapes.js');
const Model = require('../js/model.js');
const { Random } = require('../js/rng.js');
const Pattern = require('../js/pattern.js');
const catalogue = require('../js/creatures.js');

function close(a, b, tol, what) {
    assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b}`);
}

test('FFT matches the defining sum and inverts', () => {
    for (const n of [1, 2, 4, 8, 32, 64]) {
        const rng = new Random(5 + n);
        const re = Float64Array.from({ length: n }, () => rng.next() - 0.5);
        const im = Float64Array.from({ length: n }, () => rng.next() - 0.5);
        const [r0, i0] = [re.slice(), im.slice()];
        FFT.fft(re, im);
        for (let f = 0; f < n; f++) {
            let sr = 0;
            let si = 0;
            for (let t = 0; t < n; t++) {
                const a = (-2 * Math.PI * f * t) / n;
                sr += r0[t] * Math.cos(a) - i0[t] * Math.sin(a);
                si += r0[t] * Math.sin(a) + i0[t] * Math.cos(a);
            }
            close(re[f], sr, 1e-12, `n=${n} X[${f}] real`);
            close(im[f], si, 1e-12, `n=${n} X[${f}] imaginary`);
        }
        FFT.fft(re, im, true);
        for (let t = 0; t < n; t++) close(re[t], r0[t], 1e-14, `n=${n} round trip`);
    }
    assert.throws(() => FFT.fft(new Float64Array(12), new Float64Array(12)), RangeError);
});

test('the 2D transform inverts and the convolver equals a naive circular convolution', () => {
    const rows = 8;
    const cols = 16;
    const rng = new Random(3);
    const re = Float64Array.from({ length: rows * cols }, () => rng.next());
    const im = new Float64Array(rows * cols);
    const r0 = re.slice();
    FFT.fft2(re, im, rows, cols);
    FFT.fft2(re, im, rows, cols, true);
    for (let k = 0; k < re.length; k++) close(re[k], r0[k], 1e-13, 'fft2 round trip');
    // Convolution with a random real kernel, against the sum over all offsets.
    const kernel = Float64Array.from({ length: rows * cols }, () => rng.next());
    const conv = new FFT.Convolver(rows, cols);
    const spectrum = Float64Array.from(conv.forward(kernel).re);
    const complexSpectrum = (() => {
        const c = new FFT.Convolver(rows, cols);
        const f = c.forward(kernel);
        return { re: Float64Array.from(f.re), im: Float64Array.from(f.im) };
    })();
    assert.ok(complexSpectrum.re.length === (cols / 2 + 1) * rows);
    // The kernel above is not symmetric, so its spectrum is complex: convolve() needs a real one.
    const sym = new Float64Array(rows * cols);
    for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) sym[y * cols + x] = kernel[y * cols + x] + kernel[((rows - y) % rows) * cols + ((cols - x) % cols)];
    }
    const symSpectrum = Float64Array.from(new FFT.Convolver(rows, cols).forward(sym).re);
    const out = new Float64Array(rows * cols);
    conv.convolve(r0, symSpectrum, out);
    for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
            let sum = 0;
            for (let dy = 0; dy < rows; dy++) {
                for (let dx = 0; dx < cols; dx++) sum += sym[dy * cols + dx] * r0[((y - dy + rows) % rows) * cols + ((x - dx + cols) % cols)];
            }
            close(out[y * cols + x], sum, 1e-11, `convolution at ${y},${x}`);
        }
    }
    assert.ok(spectrum.length > 0);
});

test('kernel cores, shell and growth maps take their defining values', () => {
    for (const name of Object.keys(Shapes.KERNEL_CORES)) {
        const core = Shapes.KERNEL_CORES[name];
        assert.equal(core(0.5), 1, `${name} peaks at 1/2`);
        assert.equal(core(0), 0, `${name} vanishes at 0`);
        assert.equal(core(1), 0, `${name} vanishes at 1`);
    }
    close(Shapes.KERNEL_CORES.polynomial(0.1), (4 * 0.1 * 0.9) ** 4, 1e-15, 'polynomial core');
    close(Shapes.KERNEL_CORES.exponential(0.3), Math.exp(4 - 1 / 0.21), 1e-15, 'exponential core');
    const peaks = [0.5, 2 / 3, 1];
    [1 / 6, 1 / 2, 5 / 6].forEach((r, i) => close(Shapes.shell(r, peaks), peaks[i], 1e-12, `ring ${i}`));
    assert.equal(Shapes.shell(1, peaks), 0);
    const { polynomial, gaussian, rectangle } = Shapes.GROWTH_MAPS;
    close(polynomial(0.15, 0.15, 0.015), 1, 1e-15, 'polynomial at mu');
    close(polynomial(0.15 + 3 * 0.015, 0.15, 0.015), -1, 1e-12, 'polynomial at mu + 3 sigma');
    close(gaussian(0.16, 0.15, 0.01), 2 * Math.exp(-0.5) - 1, 1e-12, 'gaussian at mu + sigma');
    assert.equal(rectangle(0.155, 0.15, 0.01), 1);
    assert.equal(rectangle(0.17, 0.15, 0.01), -1);
});

test('rules are validated', () => {
    assert.throws(() => Shapes.makeRule({ peaks: [0, 0] }), /peaks/);
    assert.throws(() => Shapes.makeRule({ peaks: 'x' }), /peaks/);
    assert.throws(() => Shapes.makeRule({ radius: 0 }), /radius/);
    assert.throws(() => Shapes.makeRule({ radius: 1e9 }), /radius/);
    assert.throws(() => Shapes.makeRule({ sigma: 0 }), /sigma/);
    assert.throws(() => Shapes.makeRule({ dt: 2 }), /dt/);
    assert.throws(() => Shapes.makeRule({ kernel: 'nope' }), /kernel/);
    assert.throws(() => Shapes.makeRule({ growth: '__proto__' }), /growth/);
    assert.throws(() => Shapes.makeRule({ peaks: new Array(9).fill(1) }), /peaks/);
    assert.equal(Shapes.makeRule({ kernel: 'life', radius: 7 }).radius, 1);
});

test('the normalised kernel sums to one and the FFT convolution equals the direct sum', () => {
    for (const rule of [Shapes.makeRule({ radius: 5, peaks: [1, 0.4], kernel: 'exponential' }), Shapes.LIFE_RULE]) {
        const patch = Shapes.kernelPatch(Shapes.makeRule(rule));
        close(patch.values.reduce((a, b) => a + b, 0), 1, 1e-12, 'kernel sum');
        const world = new Model.World(16, 32, rule);
        const rng = new Random(9);
        for (let k = 0; k < world.cells.length; k++) world.cells[k] = rng.next();
        const { potential } = world.fields();
        const direct = Model.convolveDirect(world.cells, 16, 32, patch);
        for (let k = 0; k < direct.length; k++) close(potential[k], direct[k], 1e-12, `cell ${k}`);
    }
});

test('a uniform world has a uniform potential, and steps stay in [0, 1]', () => {
    const world = new Model.World(32, 32, { radius: 6, mu: 0.3, sigma: 0.05, dt: 0.5 });
    world.cells.fill(0.3);
    world.fields().potential.forEach((u) => close(u, 0.3, 1e-12, 'potential'));
    const rng = new Random(2);
    for (let k = 0; k < world.cells.length; k++) world.cells[k] = rng.next();
    for (let s = 0; s < 5; s++) {
        world.step();
        assert.ok(world.cells.every((v) => v >= 0 && v <= 1));
    }
    assert.equal(world.steps, 5);
    close(world.time, 2.5, 1e-12, 'time');
    assert.throws(() => new Model.World(48, 48, {}), RangeError);
    assert.throws(() => new Model.World(16, 16, { radius: 12 }), /too large/);
});

test('with the Life kernel one step is one generation of Conway\'s rule', () => {
    const n = 32;
    const world = new Model.World(n, n, Shapes.LIFE_RULE);
    const rng = new Random(21);
    let grid = Float64Array.from({ length: n * n }, () => (rng.next() < 0.35 ? 1 : 0));
    world.cells.set(grid);
    for (let gen = 0; gen < 40; gen++) {
        const next = new Float64Array(n * n);
        for (let y = 0; y < n; y++) {
            for (let x = 0; x < n; x++) {
                let live = 0;
                for (let dy = -1; dy <= 1; dy++) {
                    for (let dx = -1; dx <= 1; dx++) if (dy || dx) live += grid[((y + dy + n) % n) * n + ((x + dx + n) % n)];
                }
                next[y * n + x] = live === 3 || (grid[y * n + x] === 1 && live === 2) ? 1 : 0;
            }
        }
        grid = next;
        world.step();
        assert.deepEqual(Array.from(world.cells), Array.from(grid), `generation ${gen + 1}`);
    }
});

test('every catalogued creature loads, and a glider survives and moves', () => {
    assert.equal(catalogue.format, 'lenia-creatures/1');
    assert.ok(catalogue.creatures.length >= 8);
    const ids = new Set();
    for (const c of catalogue.creatures) {
        assert.ok(!ids.has(c.id), `duplicate id ${c.id}`);
        ids.add(c.id);
        assert.equal(Pattern.decodeCells(c).length, c.rows * c.cols);
        Shapes.makeRule(c.rule);
    }
    const Stats = require('../js/stats.js');
    const glider = catalogue.creatures.find((c) => c.kind === 'glider' && c.rule.radius <= 13 && c.rule.kernel !== 'life');
    const world = new Model.World(64, 64, glider.rule);
    world.place(Pattern.decodeCells(glider), glider.rows, glider.cols);
    const start = Stats.measure(world.cells, 64, 64);
    let travelled = 0;
    let prev = start;
    for (let s = 0; s < 300; s++) {
        world.step();
        const now = Stats.measure(world.cells, 64, 64);
        travelled += Math.hypot(Stats.wrapDelta(now.row - prev.row, 64), Stats.wrapDelta(now.col - prev.col, 64));
        prev = now;
    }
    close(prev.mass / start.mass, 1, 0.1, 'mass ratio');
    assert.ok(travelled > glider.rule.radius, `travelled ${travelled} cells`);
});

test('the random generator is reproducible and roughly uniform', () => {
    const a = new Random(42);
    const b = new Random(42);
    const c = new Random(43);
    const xs = Array.from({ length: 20000 }, () => a.next());
    assert.deepEqual(xs.slice(0, 5), Array.from({ length: 5 }, () => b.next()));
    assert.notEqual(xs[0], c.next());
    const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
    close(mean, 0.5, 0.01, 'mean');
    assert.ok(xs.every((x) => x >= 0 && x < 1));
});

test('the windowed step equals the full step, also for patterns across the edge of the world', () => {
    const rule = { radius: 6, peaks: [1, 0.5], mu: 0.26, sigma: 0.04, dt: 0.1, kernel: 'exponential', growth: 'gaussian' };
    const rng = new Random(77);
    for (const [row, col] of [[20, 20], [1, 62], [60, 2], [0, 0]]) {
        const a = new Model.World(128, 64, rule);
        const b = new Model.World(128, 64, rule);
        b.sparse = false;
        // A blob of random values around (row, col), wrapping.
        for (let dy = -9; dy <= 9; dy++) {
            for (let dx = -7; dx <= 7; dx++) {
                const k = ((row + dy + 128) % 128) * 64 + ((col + dx + 64) % 64);
                a.cells[k] = b.cells[k] = rng.next() * 0.7;
            }
        }
        for (let s = 0; s < 25; s++) {
            a.step();
            b.step();
            for (let k = 0; k < a.cells.length; k++) close(a.cells[k], b.cells[k], 1e-12, `step ${s} cell ${k} near ${row},${col}`);
            for (let k = 0; k < a.cells.length; k += 7) {
                close(a.potential[k], b.potential[k], 1e-12, 'potential');
                close(a.growth[k], b.growth[k], 1e-12, 'growth');
            }
        }
        assert.ok(a.windowed > 0, 'the window was used');
        assert.equal(b.windowed, 0);
    }
    // A world that is full uses the full transform; an empty one stays empty; a rule with G(0) > 0 never windows.
    const full = new Model.World(32, 32, rule);
    full.cells.fill(0.3);
    full.step(2);
    assert.equal(full.windowed, 0);
    const empty = new Model.World(32, 32, rule);
    empty.step(3);
    assert.ok(empty.cells.every((v) => v === 0));
    const lively = new Model.World(64, 64, { radius: 4, mu: 0.01, sigma: 0.05 });
    lively.cells[100] = 0.5;
    lively.step(2);
    assert.equal(lively.windowed, 0);
    assert.deepEqual(Model.occupiedArc(Uint8Array.from([0, 0, 1, 1, 0, 0, 0, 0, 1, 0])), { start: 8, span: 6 });
    assert.equal(Model.occupiedArc(new Uint8Array(5)), null);
    assert.deepEqual(Model.occupiedArc(Uint8Array.from([1, 1, 1])), { start: 0, span: 3 });
});
