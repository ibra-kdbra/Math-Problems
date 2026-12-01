// The Lenia model for the browser (and Node, for the tests): kernel and growth shapes, a world on a
// torus advanced by FFT convolution, creature encoding and statistics. The same formulas as the
// Python package in ../python/lenia, so creatures from creatures.json behave the same in both.
//
//   U = K * A                        potential, K the ring kernel normalised to sum 1
//   A <- clip(A + dt G(U), 0, 1)     one Euler step of dA/dt = G(U)
(function (root, factory) {
    const fft = typeof module === 'object' && module.exports ? require('./fft.js') : root.LeniaFFT;
    const api = factory(fft);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.LeniaModel = api;
})(typeof self !== 'undefined' ? self : this, function (FFT) {
    'use strict';

    // --- shapes ------------------------------------------------------------------------------

    // Kernel cores: bumps on [0, 1] that vanish at both ends and peak at r = 1/2 with height 1.
    const KERNEL_CORES = {
        polynomial: (r) => (r >= 0 && r <= 1 ? (4 * r * (1 - r)) ** 4 : 0),
        exponential: (r) => (r > 0 && r < 1 ? Math.exp(4 - 1 / (r * (1 - r))) : 0),
        rectangle: (r) => (r >= 0.25 && r <= 0.75 ? 1 : 0),
    };

    // Growth maps: +1 at u = mu, falling to -1 away from it; sigma sets the width.
    const GROWTH_MAPS = {
        polynomial: (u, mu, sigma) => {
            const b = Math.max(0, 1 - ((u - mu) * (u - mu)) / (9 * sigma * sigma));
            const b2 = b * b;
            return 2 * b2 * b2 - 1;
        },
        gaussian: (u, mu, sigma) => 2 * Math.exp(-((u - mu) * (u - mu)) / (2 * sigma * sigma)) - 1,
        rectangle: (u, mu, sigma) => (Math.abs(u - mu) <= sigma ? 1 : -1),
    };

    // Kernel value at normalised distance r: one scaled core per ring, rings of equal width.
    function shell(r, peaks, core = 'polynomial') {
        if (!(r >= 0 && r < 1)) return 0;
        const rings = peaks.length;
        const x = rings * r;
        const i = Math.min(Math.floor(x), rings - 1);
        return peaks[i] * KERNEL_CORES[core](x - i);
    }

    const DEFAULT_RULE = { radius: 13, peaks: [1], mu: 0.15, sigma: 0.015, dt: 0.1, kernel: 'polynomial', growth: 'polynomial' };

    // A validated copy of a rule with defaults filled in.
    function makeRule(rule = {}) {
        const r = Object.assign({}, DEFAULT_RULE, rule);
        r.radius = Math.round(Number(r.radius));
        r.peaks = Array.from(r.peaks, Number);
        r.mu = Number(r.mu);
        r.sigma = Number(r.sigma);
        r.dt = Number(r.dt);
        if (!(r.radius >= 1)) throw new RangeError('radius must be at least 1');
        if (!r.peaks.length || r.peaks.some((p) => !(p >= 0)) || Math.max(...r.peaks) <= 0) {
            throw new RangeError('peaks must be non-negative with at least one positive height');
        }
        if (!(r.sigma > 0)) throw new RangeError('sigma must be positive');
        if (!(r.dt > 0 && r.dt <= 1)) throw new RangeError('dt must be in (0, 1]');
        if (!(r.kernel in KERNEL_CORES)) throw new RangeError(`unknown kernel core ${r.kernel}`);
        if (!(r.growth in GROWTH_MAPS)) throw new RangeError(`unknown growth map ${r.growth}`);
        return r;
    }

    // The kernel on the (2R+1) x (2R+1) square of offsets, normalised to sum 1 unless raw is set.
    function kernelPatch(rule, raw = false) {
        const R = rule.radius;
        const size = 2 * R + 1;
        const values = new Float64Array(size * size);
        let total = 0;
        for (let i = 0; i < size; i++) {
            for (let j = 0; j < size; j++) {
                const v = shell(Math.hypot(i - R, j - R) / R, rule.peaks, rule.kernel);
                values[i * size + j] = v;
                total += v;
            }
        }
        if (total <= 0) throw new RangeError('the kernel has no weight');
        if (!raw) for (let k = 0; k < values.length; k++) values[k] /= total;
        return { size, values, total };
    }

    // Circular convolution by direct summation, the slow reference for tests.
    function convolveDirect(cells, rows, cols, patch) {
        const out = new Float64Array(rows * cols);
        const R = (patch.size - 1) / 2;
        for (let y = 0; y < rows; y++) {
            for (let x = 0; x < cols; x++) {
                let sum = 0;
                for (let i = 0; i < patch.size; i++) {
                    const yy = (((y + i - R) % rows) + rows) % rows;
                    for (let j = 0; j < patch.size; j++) {
                        const w = patch.values[i * patch.size + j];
                        if (w) sum += w * cells[yy * cols + ((((x + j - R) % cols) + cols) % cols)];
                    }
                }
                out[y * cols + x] = sum;
            }
        }
        return out;
    }

    // --- the world ---------------------------------------------------------------------------

    class World {
        constructor(rows, cols, rule) {
            if (!FFT.isPowerOfTwo(rows) || !FFT.isPowerOfTwo(cols)) throw new RangeError('world sides must be powers of two');
            this.rows = rows;
            this.cols = cols;
            const n = rows * cols;
            this.cells = new Float64Array(n);
            this.potential = new Float64Array(n);
            this.growth = new Float64Array(n);
            this.convolver = new FFT.Convolver(rows, cols);
            this.steps = 0;
            this.time = 0;
            this.setRule(rule);
        }

        // Change the rule and recompute the kernel's spectrum. The kernel is symmetric under
        // d -> -d, so its Fourier transform is real: only the real part is kept.
        setRule(rule) {
            const r = makeRule(rule);
            if (2 * r.radius + 1 > Math.min(this.rows, this.cols)) {
                throw new RangeError(`radius ${r.radius} is too large for a ${this.rows} x ${this.cols} world`);
            }
            this.rule = r;
            this.patch = kernelPatch(r);
            const { rows, cols } = this;
            const torus = new Float64Array(rows * cols); // kernel centred on cell (0, 0)
            const R = r.radius;
            for (let i = 0; i < this.patch.size; i++) {
                for (let j = 0; j < this.patch.size; j++) {
                    const y = (i - R + rows) % rows;
                    const x = (j - R + cols) % cols;
                    torus[y * cols + x] = this.patch.values[i * this.patch.size + j];
                }
            }
            this.spectrum = Float64Array.from(this.convolver.forward(torus).re);
            this.fresh = false;
        }

        // Fill this.potential with K * A and this.growth with G(K * A).
        computeFields() {
            const { potential, growth } = this;
            this.convolver.convolve(this.cells, this.spectrum, potential);
            const g = GROWTH_MAPS[this.rule.growth];
            const { mu, sigma } = this.rule;
            for (let k = 0; k < potential.length; k++) growth[k] = g(potential[k], mu, sigma);
            this.fresh = true;
        }

        step(count = 1) {
            for (let s = 0; s < count; s++) {
                this.computeFields();
                const { cells, growth } = this;
                const dt = this.rule.dt;
                for (let k = 0; k < cells.length; k++) {
                    const v = cells[k] + dt * growth[k];
                    cells[k] = v < 0 ? 0 : v > 1 ? 1 : v;
                }
                this.steps += 1;
                this.time += dt;
                this.fresh = false;
            }
        }

        // Potential and growth of the current cells (computed on demand for display).
        fields() {
            if (!this.fresh) this.computeFields();
            return { potential: this.potential, growth: this.growth };
        }

        clear() {
            this.cells.fill(0);
            this.steps = 0;
            this.time = 0;
            this.fresh = false;
        }

        // Write a pattern (Float64Array of h x w) with its middle at (cy, cx). mode: 'set' or 'add'.
        place(pattern, h, w, cy = this.rows >> 1, cx = this.cols >> 1, mode = 'set') {
            for (let i = 0; i < h; i++) {
                const y = (((cy - (h >> 1) + i) % this.rows) + this.rows) % this.rows;
                for (let j = 0; j < w; j++) {
                    const x = (((cx - (w >> 1) + j) % this.cols) + this.cols) % this.cols;
                    const k = y * this.cols + x;
                    const v = pattern[i * w + j];
                    this.cells[k] = mode === 'add' ? Math.min(1, this.cells[k] + v) : v;
                }
            }
            this.fresh = false;
        }

        // Random values in a disc: a 'soup' from which creatures may emerge.
        seedNoise(random, radius, cy = this.rows >> 1, cx = this.cols >> 1, density = 0.5) {
            for (let y = 0; y < this.rows; y++) {
                for (let x = 0; x < this.cols; x++) {
                    const dy = wrapDelta(y - cy, this.rows);
                    const dx = wrapDelta(x - cx, this.cols);
                    const v = random.next();
                    const keep = random.next() < density;
                    if (dy * dy + dx * dx <= radius * radius) this.cells[y * this.cols + x] = keep ? v : 0;
                }
            }
            this.fresh = false;
        }

        // Paint a soft round brush: value moves towards target with the given strength.
        brush(cy, cx, radius, target, strength = 0.5) {
            const r = Math.ceil(radius);
            for (let dy = -r; dy <= r; dy++) {
                for (let dx = -r; dx <= r; dx++) {
                    const d = Math.hypot(dy, dx) / radius;
                    if (d > 1) continue;
                    const y = (((cy + dy) % this.rows) + this.rows) % this.rows;
                    const x = (((cx + dx) % this.cols) + this.cols) % this.cols;
                    const k = y * this.cols + x;
                    const a = strength * (1 - d * d);
                    this.cells[k] += a * (target - this.cells[k]);
                }
            }
            this.fresh = false;
        }
    }

    // --- measurements ------------------------------------------------------------------------

    function wrapDelta(d, period) {
        return ((((d + period / 2) % period) + period) % period) - period / 2;
    }

    // Circular mean of positions 0..period-1 weighted by w.
    function circularMean(w, period) {
        let c = 0;
        let s = 0;
        for (let i = 0; i < period; i++) {
            const a = (2 * Math.PI * i) / period;
            c += w[i] * Math.cos(a);
            s += w[i] * Math.sin(a);
        }
        if (Math.hypot(c, s) < 1e-12) return period / 2;
        const angle = (Math.atan2(s, c) + 2 * Math.PI) % (2 * Math.PI);
        return (angle * period) / (2 * Math.PI);
    }

    // Mass, centre of mass (on the torus), radius of gyration, occupied area and peak value.
    function measure(cells, rows, cols) {
        const rowSum = new Float64Array(rows);
        const colSum = new Float64Array(cols);
        let mass = 0;
        let area = 0;
        let peak = 0;
        for (let y = 0; y < rows; y++) {
            for (let x = 0; x < cols; x++) {
                const v = cells[y * cols + x];
                rowSum[y] += v;
                colSum[x] += v;
                mass += v;
                if (v > 0.1) area++;
                if (v > peak) peak = v;
            }
        }
        const row = circularMean(rowSum, rows);
        const col = circularMean(colSum, cols);
        let spread = 0;
        if (mass > 0) {
            for (let y = 0; y < rows; y++) {
                const dy = wrapDelta(y - row, rows);
                for (let x = 0; x < cols; x++) {
                    const dx = wrapDelta(x - col, cols);
                    spread += cells[y * cols + x] * (dy * dy + dx * dx);
                }
            }
        }
        return { mass, row, col, gyration: mass > 0 ? Math.sqrt(spread / mass) : 0, area, peak };
    }

    // Tracks measurements over time and derives rates (mass change, speed and heading).
    class Recorder {
        constructor(limit = 2000) {
            this.limit = limit;
            this.samples = [];
        }

        reset() {
            this.samples = [];
        }

        record(world) {
            const m = measure(world.cells, world.rows, world.cols);
            const sample = { step: world.steps, time: world.time, ...m, growth: 0, speed: 0, heading: 0 };
            const prev = this.samples[this.samples.length - 1];
            if (prev && world.time > prev.time) {
                const elapsed = world.time - prev.time;
                const dy = wrapDelta(m.row - prev.row, world.rows);
                const dx = wrapDelta(m.col - prev.col, world.cols);
                sample.growth = (m.mass - prev.mass) / elapsed;
                sample.speed = Math.hypot(dy, dx) / elapsed;
                sample.heading = ((Math.atan2(-dy, dx) * 180) / Math.PI + 360) % 360;
            }
            this.samples.push(sample);
            if (this.samples.length > this.limit) this.samples.shift();
            return sample;
        }
    }

    // --- creatures ---------------------------------------------------------------------------

    function base64ToBytes(text) {
        const bin = atob(text);
        const out = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return out;
    }

    function bytesToBase64(bytes) {
        let bin = '';
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        return btoa(bin);
    }

    // Cells of a catalogue entry as a Float64Array of rows x cols values in [0, 1].
    function decodeCells(entry) {
        const bytes = base64ToBytes(entry.cells);
        if (bytes.length !== entry.rows * entry.cols) throw new RangeError(`${entry.id}: wrong number of cells`);
        const out = new Float64Array(bytes.length);
        for (let i = 0; i < bytes.length; i++) out[i] = bytes[i] / 255;
        return out;
    }

    function encodeCells(values) {
        const bytes = new Uint8Array(values.length);
        for (let i = 0; i < values.length; i++) bytes[i] = Math.round(Math.min(1, Math.max(0, values[i])) * 255);
        return bytesToBase64(bytes);
    }

    // Integer up-scaling: each cell becomes a factor x factor block (the radius scales with it).
    function scalePattern(values, h, w, factor) {
        const out = new Float64Array(h * factor * w * factor);
        const W = w * factor;
        for (let i = 0; i < h * factor; i++) {
            for (let j = 0; j < W; j++) out[i * W + j] = values[Math.floor(i / factor) * w + Math.floor(j / factor)];
        }
        return { values: out, rows: h * factor, cols: W };
    }

    // Quarter turns (counter-clockwise) and mirror images of a pattern.
    function rotatePattern(values, h, w) {
        const out = new Float64Array(h * w);
        for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) out[(w - 1 - j) * h + i] = values[i * w + j];
        return { values: out, rows: w, cols: h };
    }

    function mirrorPattern(values, h, w) {
        const out = new Float64Array(h * w);
        for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) out[i * w + (w - 1 - j)] = values[i * w + j];
        return { values: out, rows: h, cols: w };
    }

    // The smallest box around cells above threshold, taken around the centre of mass.
    function cropAround(cells, rows, cols, threshold = 1e-3, margin = 1) {
        const m = measure(cells, rows, cols);
        const cy = Math.round(m.row);
        const cx = Math.round(m.col);
        let top = rows, bottom = -1, left = cols, right = -1;
        const half = { r: rows >> 1, c: cols >> 1 };
        for (let y = 0; y < rows; y++) {
            for (let x = 0; x < cols; x++) {
                if (cells[y * cols + x] <= threshold) continue;
                const i = wrapDelta(y - cy, rows) + half.r;
                const j = wrapDelta(x - cx, cols) + half.c;
                top = Math.min(top, i); bottom = Math.max(bottom, i);
                left = Math.min(left, j); right = Math.max(right, j);
            }
        }
        if (bottom < 0) return { values: new Float64Array(1), rows: 1, cols: 1 };
        top = Math.max(0, top - margin); left = Math.max(0, left - margin);
        bottom = Math.min(rows - 1, bottom + margin); right = Math.min(cols - 1, right + margin);
        const h = bottom - top + 1;
        const w = right - left + 1;
        const out = new Float64Array(h * w);
        for (let i = 0; i < h; i++) {
            const y = (((cy - half.r + top + i) % rows) + rows) % rows;
            for (let j = 0; j < w; j++) {
                const x = (((cx - half.c + left + j) % cols) + cols) % cols;
                out[i * w + j] = cells[y * cols + x];
            }
        }
        return { values: out, rows: h, cols: w };
    }

    return {
        KERNEL_CORES, GROWTH_MAPS, DEFAULT_RULE, shell, makeRule, kernelPatch, convolveDirect, World,
        wrapDelta, circularMean, measure, Recorder, decodeCells, encodeCells, scalePattern, rotatePattern,
        mirrorPattern, cropAround,
    };
});
