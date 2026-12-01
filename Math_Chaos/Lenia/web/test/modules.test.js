// Patterns, validation, link state, statistics, colour maps, 3D projection, the view and the GIF encoder.
const test = require('node:test');
const assert = require('node:assert/strict');

const Shapes = require('../js/shapes.js');
const Model = require('../js/model.js');
const Pattern = require('../js/pattern.js');
const Stats = require('../js/stats.js');
const State = require('../js/state.js');
const Colours = require('../js/colormaps.js');
const Plots = require('../js/plots.js');
const { makeProjector } = require('../js/plot3d.js');
const { WorldView } = require('../js/view.js');
const { Random } = require('../js/rng.js');
const { GifEncoder, lzwEncode } = require('../js/gif.js');
const catalogue = require('../js/creatures.js');

function close(a, b, tol, what) {
    assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b}`);
}

const SAMPLE = catalogue.creatures[0];

test('centre of mass and motion are measured across the wrap-around', () => {
    const cells = new Float64Array(16 * 16);
    cells[0 * 16 + 15] = 1;
    cells[0 * 16 + 0] = 1; // two cells straddling the left/right edge of row 0
    const m = Stats.measure(cells, 16, 16);
    close(Stats.wrapDelta(m.col - 15.5, 16), 0, 1e-9, 'column');
    close(m.row, 0, 1e-9, 'row');
    close(m.gyration, 0.5, 1e-9, 'gyration');
    assert.equal(Stats.wrapDelta(15, 16), -1);
});

test('extended statistics: a shifted pattern moves at the right speed and heading', () => {
    const world = { rows: 64, cols: 64, cells: new Float64Array(64 * 64), steps: 0, time: 0, growth: new Float64Array(64 * 64), growthValid: true };
    const pattern = Float64Array.from({ length: 25 }, (_, k) => (k % 5 === 2 || Math.floor(k / 5) === 2 ? 1 : 0.3));
    const recorder = new Stats.Recorder();
    for (let i = 0; i < 6; i++) {
        world.cells.fill(0);
        for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) world.cells[((10 + y) % 64) * 64 + ((60 + 2 * i + x) % 64)] = pattern[y * 5 + x]; // 2 cells right per unit time
        world.steps = i;
        world.time = i;
        recorder.record(world);
    }
    const s = recorder.samples[5];
    close(s.speed, 2, 1e-6, 'speed');
    close(s.heading, 0, 1e-6, 'heading');
    close(s.col, (60 + 10 + 2) % 64, 1e-6, 'column of the centre');
    close(s.x - recorder.samples[0].x, 10, 1e-6, 'unwrapped path');
    close(s.angularSpeed, 0, 1e-6, 'turning');
    close(Math.abs(s.asymmetry), 0, 1e-9, 'a symmetric pattern is not asymmetric');
    assert.ok(Stats.estimateKind(recorder.samples, 3) !== 'empty');
});

test('rotation of a turning shape is measured', () => {
    // A bar rotating by 6 degrees per unit time: the 2-fold moment turns with it.
    const rows = 64;
    const recorder = new Stats.Recorder();
    for (let i = 0; i < 5; i++) {
        const cells = new Float64Array(rows * rows);
        const a = ((6 * i) * Math.PI) / 180;
        for (let t = -10; t <= 10; t += 0.25) { // anti-aliased line: bilinear splats
            const y = 32 - t * Math.sin(a);
            const x = 32 + t * Math.cos(a);
            const y0 = Math.floor(y);
            const x0 = Math.floor(x);
            for (const [yy, xx, wgt] of [[y0, x0, (1 - (y - y0)) * (1 - (x - x0))], [y0, x0 + 1, (1 - (y - y0)) * (x - x0)],
                [y0 + 1, x0, (y - y0) * (1 - (x - x0))], [y0 + 1, x0 + 1, (y - y0) * (x - x0)]]) cells[yy * rows + xx] += 0.25 * wgt;
        }
        recorder.record({ rows, cols: rows, cells, steps: i, time: i, growth: new Float64Array(rows * rows), growthValid: true });
    }
    close(recorder.samples[4].rotation, 6, 0.6, 'rotation rate');
});

test('the recorder reports the statistics of a catalogued glider and a CSV with every column', () => {
    const world = new Model.World(64, 64, SAMPLE.rule);
    world.place(Pattern.decodeCells(SAMPLE), SAMPLE.rows, SAMPLE.cols);
    const recorder = new Stats.Recorder();
    recorder.record(world);
    for (let i = 0; i < 60; i++) {
        world.step(5);
        recorder.record(world);
    }
    const s = recorder.samples[60];
    assert.ok(s.speed > 1, `speed ${s.speed}`);
    assert.ok(s.area > 50 && s.growthArea > 50 && s.density > 0.1 && s.kurtosis > 0);
    assert.equal(Stats.estimateKind(recorder.samples, SAMPLE.rule.radius), 'glider');
    const lines = recorder.toCsv().trim().split('\n');
    assert.equal(lines.length, 62);
    assert.deepEqual(lines[0].split(','), Object.keys(Stats.STATISTICS));
    assert.equal(lines[1].split(',').length, Object.keys(Stats.STATISTICS).length);
});

test('patterns survive encoding, rotation, mirroring, flipping, turning and scaling', () => {
    const values = Float64Array.from([0, 1, 0.5, 0.2, 0.4, 0.6]);
    const text = Pattern.encodeCells(values);
    const back = Pattern.decodeCells({ id: 't', rows: 2, cols: 3, cells: text });
    back.forEach((v, i) => close(v, values[i], 0.5 / 255, 'quantised value'));
    let p = { values, rows: 2, cols: 3 };
    for (let k = 0; k < 4; k++) p = Pattern.rotatePattern(p.values, p.rows, p.cols);
    assert.deepEqual(Array.from(p.values), Array.from(values));
    const r = Pattern.rotatePattern(values, 2, 3);
    assert.deepEqual([r.rows, r.cols, r.values[0]], [3, 2, 0.5]); // top-right corner moves to top-left
    const m = Pattern.mirrorPattern(values, 2, 3);
    assert.deepEqual(Array.from(m.values.slice(0, 3)), [0.5, 1, 0]);
    const f = Pattern.flipPattern(values, 2, 3);
    assert.deepEqual(Array.from(f.values.slice(0, 3)), [0.2, 0.4, 0.6]);
    const s = Pattern.scalePattern(values, 2, 3, 2);
    assert.deepEqual([s.rows, s.cols, s.values[0], s.values[3], s.values[6 * 3 + 5]], [4, 6, 0, 1, 0.6]);
    // A turn by 90 degrees equals a quarter turn on a square pattern; 0 degrees is the identity.
    const sq = Float64Array.from({ length: 49 }, (_, k) => ((k * 7) % 11) / 11);
    const q = Pattern.rotatePattern(sq, 7, 7);
    const t90 = Pattern.turnPattern(sq, 7, 7, 90);
    assert.deepEqual([t90.rows, t90.cols], [7, 7]);
    for (let k = 0; k < 49; k++) close(t90.values[k], q.values[k], 1e-9, 'turn by 90');
    const t0 = Pattern.turnPattern(sq, 7, 7, 0);
    for (let k = 0; k < 49; k++) close(t0.values[k], sq[k], 1e-9, 'turn by 0');
});

test('cropping takes the pattern around its centre of mass, also across the edge', () => {
    const cells = new Float64Array(16 * 16);
    cells[3 * 16 + 15] = 1;
    cells[3 * 16 + 0] = 1;
    const c = Pattern.cropAround(cells, 16, 16, 1e-3, 0);
    assert.deepEqual([c.rows, c.cols], [1, 2]);
    assert.deepEqual(Array.from(c.values), [1, 1]);
});

test('catalogue entries from outside are validated strictly', () => {
    const good = JSON.parse(JSON.stringify(SAMPLE));
    assert.equal(Pattern.validateEntry(good).id, SAMPLE.id);
    const bad = (change, pattern) => {
        const e = JSON.parse(JSON.stringify(SAMPLE));
        change(e);
        assert.throws(() => Pattern.validateEntry(e), pattern);
    };
    bad((e) => { e.id = 'Bad Id'; }, /id/);
    bad((e) => { e.id = '../x'; }, /id/);
    bad((e) => { e.name = 'x'.repeat(81); }, /name/);
    bad((e) => { e.kind = 'dragon'; }, /kind/);
    bad((e) => { e.rows = 100000; }, /rows/);
    bad((e) => { e.rows = 1.5; }, /rows/);
    bad((e) => { e.cells = '!!!'; }, /cells/);
    bad((e) => { e.cells = 'AAAA'; }, /cells|wrong/);
    bad((e) => { e.rule.peaks = [1, 'a']; }, /peaks/);
    bad((e) => { e.rule.radius = 1000; }, /radius/);
    bad((e) => { e.rule.mu = NaN; }, /mu/);
    bad((e) => { e.rule.kernel = 'constructor'; }, /kernel/);
    bad((e) => { e.rule = 5; }, /rule/);
    bad((e) => { e.speed = Infinity; }, /speed/);
    assert.throws(() => Pattern.validateEntry(null), /object/);
    assert.throws(() => Pattern.validateEntry([]), /object/);
    // Only known fields survive.
    const extra = JSON.parse(JSON.stringify(SAMPLE));
    extra.script = '<script>alert(1)</script>';
    assert.equal(Pattern.validateEntry(extra).script, undefined);
});

test('catalogue files: the shipped catalogue parses, malformed files are rejected', () => {
    const all = Pattern.parseCatalogue(JSON.stringify(catalogue));
    assert.equal(all.length, catalogue.creatures.length);
    assert.equal(Pattern.parseCatalogue(JSON.stringify(SAMPLE)).length, 1, 'a single entry is accepted');
    assert.throws(() => Pattern.parseCatalogue('{'), /JSON/);
    assert.throws(() => Pattern.parseCatalogue('[]'), /creature/);
    assert.throws(() => Pattern.parseCatalogue(JSON.stringify({ format: 'other', creatures: [] })), /expected/);
    assert.throws(() => Pattern.parseCatalogue(JSON.stringify({ format: Pattern.FORMAT, creatures: [SAMPLE, SAMPLE] })), /duplicate/);
    assert.throws(() => Pattern.parseCatalogue(JSON.stringify({ format: Pattern.FORMAT, creatures: [{}] })), /creature 1/);
    assert.throws(() => Pattern.parseCatalogue('x'.repeat(Pattern.MAX_FILE_BYTES + 1)), /large/);
});

test('link state round-trips and every invalid field is dropped', () => {
    const names = Colours.names;
    const state = {
        creature: 'comet', rule: Shapes.makeRule({ radius: 26, peaks: [1, 0.5], mu: 0.2, sigma: 0.03, kernel: 'exponential', growth: 'gaussian' }),
        scale: 3, turns: 2, mirrored: true, size: 256, palette: 'ice', reverse: true, view: 'potential', smooth: false, follow: true, seed: 7,
    };
    const text = State.encodeState(state, names);
    const { state: back, warnings } = State.decodeState(`#${text}`, names);
    assert.deepEqual(warnings, []);
    assert.deepEqual(back, state);
    assert.equal(State.encodeState({ creature: 'comet', scale: 2 }, names), 'c=comet');
    const hostile = State.decodeState('#c=../../x&R=999999&pk=a,b&sz=17&v=<script>&pal=nope&seed=-1&sc=9&tu=1.5&pat=!!&pr=3&pc=3', names);
    assert.deepEqual(hostile.state, {});
    assert.ok(hostile.warnings.length >= 6);
    assert.deepEqual(State.decodeState('#' + 'a=1&'.repeat(5000), names).state, {});
    // A pattern travels in the link.
    const pat = { rows: 2, cols: 2, cells: Pattern.encodeCells(Float64Array.from([0, 1, 1, 0])) };
    const withPattern = State.decodeState(`#${State.encodeState({ pattern: pat }, names)}`, names);
    assert.deepEqual(withPattern.state.pattern, pat);
});

test('colour maps: tables of 256 colours, reversed on request, stops reached exactly', () => {
    for (const name of [...Colours.names, 'signed']) {
        const t = Colours.table(name);
        assert.equal(t.length, 768);
        const r = Colours.table(name, true);
        for (let c = 0; c < 3; c++) assert.equal(r[c], t[765 + c], `${name} reversed starts at the end`);
    }
    assert.deepEqual(Array.from(Colours.table('grey').subarray(0, 3)), [0, 0, 0]);
    assert.deepEqual(Array.from(Colours.table('grey').subarray(765)), [255, 255, 255]);
    assert.equal(Colours.css(Colours.table('grey'), 0.5), 'rgb(128,128,128)');
    assert.ok(Colours.names.length >= 8);
});

test('plot ticks are round numbers', () => {
    assert.deepEqual(Plots.niceTicks(0, 1, 5), [0, 0.2, 0.4, 0.6, 0.8, 1]);
    assert.deepEqual(Plots.niceTicks(3, 3, 5), [3]);
    assert.equal(Plots.format(0.00001234), '1.2e-5');
});

test('3D projection: depth grows away from the viewer, and turning by 360 degrees is the identity', () => {
    const p = makeProjector(0, 0.5);
    const near = p(0, -1, 0);
    const far = p(0, 1, 0);
    assert.ok(far[2] > near[2]);
    assert.ok(far[1] < near[1], 'farther points sit higher on the screen');
    const a = makeProjector(0.3, 0.7)(0.4, 0.2, 0.1);
    const b = makeProjector(0.3 + 2 * Math.PI, 0.7)(0.4, 0.2, 0.1);
    for (let i = 0; i < 3; i++) close(a[i], b[i], 1e-12, 'full turn');
    // The projection is a rotation: lengths are preserved.
    const q = makeProjector(1.1, 0.4)(1, 2, 3);
    close(Math.hypot(...q), Math.hypot(1, 2, 3), 1e-12, 'length');
});

test('the view keeps the cell under the pointer fixed when zooming, and wraps cell indices', () => {
    const canvas = { clientWidth: 400, clientHeight: 400, width: 400, height: 400, getContext: () => ({}) };
    const v = new WorldView(canvas);
    v.width = 400;
    v.height = 400;
    v.setWorld(128, 128);
    const before = v.cellAtScreen(100, 300);
    v.zoomAt(3, 100, 300);
    v.finish();
    const after = v.cellAtScreen(100, 300);
    close(after.x, before.x, 1e-9, 'x');
    close(after.y, before.y, 1e-9, 'y');
    assert.ok(v.zoom > 2.9);
    v.reset(true);
    v.targetCx = 2;
    v.finish();
    const c = v.cellIndexAt(0, 200);
    assert.ok(c.x >= 0 && c.x < 128, `wrapped column ${c.x}`);
    v.zoomAt(1e6);
    assert.ok(v.targetZoom <= 16);
    v.zoomAt(1e-9);
    assert.ok(v.targetZoom >= 0.5);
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
