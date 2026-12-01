// Unit tests of the browser app's modules, run by Node without a browser:
//   node --test 'web/test/*.test.js'
const test = require('node:test');
const assert = require('node:assert/strict');

const FFT = require('../js/fft.js');
const Model = require('../js/model.js');
const { Random } = require('../js/rng.js');
const { GifEncoder, lzwEncode } = require('../js/gif.js');
const catalogue = require('../js/creatures.js');

function close(a, b, tol, what) {
    assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b}`);
}

test('FFT matches the defining sum and inverts', () => {
    const n = 32;
    const rng = new Random(5);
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
        close(re[f], sr, 1e-12, `X[${f}] real`);
        close(im[f], si, 1e-12, `X[${f}] imaginary`);
    }
    FFT.fft(re, im, true);
    for (let t = 0; t < n; t++) close(re[t], r0[t], 1e-14, 'round trip');
    assert.throws(() => FFT.fft(new Float64Array(12), new Float64Array(12)), RangeError);
});

test('kernel cores, shell and growth maps take their defining values', () => {
    for (const name of Object.keys(Model.KERNEL_CORES)) {
        const core = Model.KERNEL_CORES[name];
        assert.equal(core(0.5), 1, `${name} peaks at 1/2`);
        assert.equal(core(0), 0, `${name} vanishes at 0`);
        assert.equal(core(1), 0, `${name} vanishes at 1`);
    }
    close(Model.KERNEL_CORES.polynomial(0.1), (4 * 0.1 * 0.9) ** 4, 1e-15, 'polynomial core');
    close(Model.KERNEL_CORES.exponential(0.3), Math.exp(4 - 1 / 0.21), 1e-15, 'exponential core');
    const peaks = [0.5, 2 / 3, 1];
    [1 / 6, 1 / 2, 5 / 6].forEach((r, i) => close(Model.shell(r, peaks), peaks[i], 1e-12, `ring ${i}`));
    assert.equal(Model.shell(1, peaks), 0);
    const { polynomial, gaussian, rectangle } = Model.GROWTH_MAPS;
    close(polynomial(0.15, 0.15, 0.015), 1, 1e-15, 'polynomial at mu');
    close(polynomial(0.15 + 3 * 0.015, 0.15, 0.015), -1, 1e-12, 'polynomial at mu + 3 sigma');
    close(gaussian(0.16, 0.15, 0.01), 2 * Math.exp(-0.5) - 1, 1e-12, 'gaussian at mu + sigma');
    assert.equal(rectangle(0.155, 0.15, 0.01), 1);
    assert.equal(rectangle(0.17, 0.15, 0.01), -1);
});

test('the normalised kernel sums to one and the FFT convolution equals the direct sum', () => {
    const rule = Model.makeRule({ radius: 5, peaks: [1, 0.4], kernel: 'exponential' });
    const patch = Model.kernelPatch(rule);
    close(patch.values.reduce((a, b) => a + b, 0), 1, 1e-12, 'kernel sum');
    const world = new Model.World(16, 32, rule);
    const rng = new Random(9);
    for (let k = 0; k < world.cells.length; k++) world.cells[k] = rng.next();
    const { potential } = world.fields();
    const direct = Model.convolveDirect(world.cells, 16, 32, patch);
    for (let k = 0; k < direct.length; k++) close(potential[k], direct[k], 1e-12, `cell ${k}`);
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
});

test('centre of mass and motion are measured across the wrap-around', () => {
    const cells = new Float64Array(16 * 16);
    cells[0 * 16 + 15] = 1;
    cells[0 * 16 + 0] = 1; // two cells straddling the left/right edge of row 0
    const m = Model.measure(cells, 16, 16);
    close(Model.wrapDelta(m.col - 15.5, 16), 0, 1e-9, 'column');
    close(m.row, 0, 1e-9, 'row');
    close(m.gyration, 0.5, 1e-9, 'gyration');
    assert.equal(Model.wrapDelta(15, 16), -1);
});

test('patterns survive encoding, rotation, mirroring and scaling', () => {
    const values = Float64Array.from([0, 1, 0.5, 0.2, 0.4, 0.6]);
    const text = Model.encodeCells(values);
    const back = Model.decodeCells({ id: 't', rows: 2, cols: 3, cells: text });
    back.forEach((v, i) => close(v, values[i], 0.5 / 255, 'quantised value'));
    let p = { values, rows: 2, cols: 3 };
    for (let k = 0; k < 4; k++) p = Model.rotatePattern(p.values, p.rows, p.cols);
    assert.deepEqual(Array.from(p.values), Array.from(values));
    const r = Model.rotatePattern(values, 2, 3);
    assert.deepEqual([r.rows, r.cols, r.values[0]], [3, 2, 0.5]); // top-right corner moves to top-left
    const m = Model.mirrorPattern(values, 2, 3);
    assert.deepEqual(Array.from(m.values.slice(0, 3)), [0.5, 1, 0]);
    const s = Model.scalePattern(values, 2, 3, 2);
    assert.deepEqual([s.rows, s.cols, s.values[0], s.values[3], s.values[6 * 3 + 5]], [4, 6, 0, 1, 0.6]);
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

// A minimal GIF reader, enough to check what the encoder writes.
function readGif(bytes) {
    const text = (i, n) => String.fromCharCode(...bytes.subarray(i, i + n));
    const word = (i) => bytes[i] | (bytes[i + 1] << 8);
    assert.equal(text(0, 6), 'GIF89a');
    const width = word(6);
    const height = word(8);
    let i = 13 + 3 * (1 << ((bytes[10] & 7) + 1));
    const frames = [];
    for (;;) {
        const b = bytes[i];
        if (b === 0x3b) break;
        if (b === 0x21) {
            i += 2;
            while (bytes[i] !== 0) i += bytes[i] + 1;
            i++;
            continue;
        }
        assert.equal(b, 0x2c, 'image descriptor');
        i += 10;
        const minBits = bytes[i++];
        const data = [];
        while (bytes[i] !== 0) {
            data.push(...bytes.subarray(i + 1, i + 1 + bytes[i]));
            i += bytes[i] + 1;
        }
        i++;
        frames.push(lzwDecode(Uint8Array.from(data), minBits));
    }
    return { width, height, frames };
}

function lzwDecode(data, minBits) {
    const clear = 1 << minBits;
    const end = clear + 1;
    let width = minBits + 1;
    let table = [];
    const reset = () => {
        table = [];
        for (let k = 0; k < clear; k++) table.push([k]);
        table.push(null, null);
        width = minBits + 1;
    };
    reset();
    const out = [];
    let pos = 0;
    let prev = null;
    const read = () => {
        let code = 0;
        for (let b = 0; b < width; b++, pos++) code |= ((data[pos >> 3] >> (pos & 7)) & 1) << b;
        return code;
    };
    for (;;) {
        const code = read();
        if (code === clear) {
            reset();
            prev = null;
            continue;
        }
        if (code === end) break;
        let entry;
        if (code < table.length && table[code]) entry = table[code];
        else entry = prev.concat([prev[0]]);
        out.push(...entry);
        if (prev && table.length < 4096) {
            table.push(prev.concat([entry[0]]));
            if (table.length === 1 << width && width < 12) width++;
        }
        prev = entry;
    }
    return out;
}

test('the GIF encoder writes frames that decode back to the same pixels', () => {
    const rng = new Random(7);
    const w = 97;
    const h = 61; // enough pixels to fill the 4096-entry code table and force clear codes
    const palette = new Uint8Array(768).map((_, k) => k % 256);
    const gif = new GifEncoder(w, h, palette, { delay: 5 });
    const smooth = Uint8Array.from({ length: w * h }, (_, k) => (k % w) + Math.floor(k / w));
    const noisy = Uint8Array.from({ length: w * h }, () => rng.below(256));
    gif.addFrame(smooth);
    gif.addFrame(noisy);
    const decoded = readGif(gif.finish());
    assert.deepEqual([decoded.width, decoded.height, decoded.frames.length], [w, h, 2]);
    assert.deepEqual(decoded.frames[0], Array.from(smooth));
    assert.deepEqual(decoded.frames[1], Array.from(noisy));
    assert.deepEqual(lzwDecode(lzwEncode(Uint8Array.from([3]), 2), 2), [3]);
});

test('every catalogued creature loads, and a glider survives and moves', () => {
    assert.equal(catalogue.format, 'lenia-creatures/1');
    assert.ok(catalogue.creatures.length >= 8);
    for (const c of catalogue.creatures) {
        const cells = Model.decodeCells(c);
        assert.equal(cells.length, c.rows * c.cols);
        Model.makeRule(c.rule);
    }
    const glider = catalogue.creatures.find((c) => c.kind === 'glider' && c.rule.radius <= 13);
    const world = new Model.World(64, 64, glider.rule);
    world.place(Model.decodeCells(glider), glider.rows, glider.cols);
    const start = Model.measure(world.cells, 64, 64);
    let travelled = 0;
    let prev = start;
    for (let s = 0; s < 300; s++) {
        world.step();
        const now = Model.measure(world.cells, 64, 64);
        travelled += Math.hypot(Model.wrapDelta(now.row - prev.row, 64), Model.wrapDelta(now.col - prev.col, 64));
        prev = now;
    }
    close(prev.mass / start.mass, 1, 0.1, 'mass ratio');
    assert.ok(travelled > glider.rule.radius, `travelled ${travelled} cells`);
});
