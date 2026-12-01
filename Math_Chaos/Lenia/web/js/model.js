// The Lenia world for the browser (and Node, for the tests): a grid on a torus advanced by FFT
// convolution. The same formulas as the Python package in ../../python/lenia.
//
//   U = K * A                        potential, K the ring kernel normalised to sum 1
//   A <- clip(A + dt G(U), 0, 1)     one Euler step of dA/dt = G(U)
(function (root, factory) {
    const isNode = typeof module === 'object' && module.exports;
    const api = factory(isNode ? require('./fft.js') : root.LeniaFFT, isNode ? require('./shapes.js') : root.LeniaShapes);
    if (isNode) module.exports = api;
    else root.LeniaModel = api;
})(typeof self !== 'undefined' ? self : this, function (FFT, Shapes) {
    'use strict';

    const { GROWTH_MAPS, makeRule, kernelPatch } = Shapes;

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

    function wrapIndex(i, n) {
        return ((i % n) + n) % n;
    }

    // The shortest arc of a circular 0/1 array that holds every 1: { start, span } (the whole circle
    // when there is no 0), or null when the array is empty.
    function occupiedArc(has) {
        const n = has.length;
        let first = -1;
        for (let i = 0; i < n; i++) if (has[i]) { first = i; break; }
        if (first < 0) return null;
        // Longest run of zeros, circularly; the arc starts right after it.
        let bestStart = -1;
        let bestLen = 0;
        let run = 0;
        for (let k = 1; k <= n; k++) {
            const i = (first + k) % n; // walk around starting after the first one
            if (has[i]) {
                if (run > bestLen) { bestLen = run; bestStart = (i - run + n) % n; }
                run = 0;
            } else {
                run++;
            }
        }
        if (bestLen === 0) return { start: 0, span: n };
        const start = (bestStart + bestLen) % n;
        return { start, span: n - bestLen };
    }

    // Smallest power of two >= need (at least 8), or `full` when that is not smaller.
    function windowSize(need, full) {
        let p = 8;
        while (p < need) p <<= 1;
        return p >= full ? full : p;
    }

    class World {
        constructor(rows, cols, rule) {
            if (!FFT.isPowerOfTwo(rows) || !FFT.isPowerOfTwo(cols) || rows < 4 || cols < 4) {
                throw new RangeError('world sides must be powers of two, at least 4');
            }
            this.rows = rows;
            this.cols = cols;
            const n = rows * cols;
            this.cells = new Float64Array(n);
            this.potential = new Float64Array(n);
            this.growth = new Float64Array(n);
            this.convolver = new FFT.Convolver(rows, cols);
            this.steps = 0;
            this.time = 0;
            this.fresh = false; // potential and growth belong to the current cells
            this.growthValid = false; // growth is that of the last step (set by step(), cleared by edits)
            this.sparse = true; // convolve only a window around the pattern when it is small (see stepWindow)
            this.windowed = 0; // steps taken through a window, for the tests and the status line
            this.windows = new Map();
            this.rowHas = new Uint8Array(rows);
            this.colHas = new Uint8Array(cols);
            this.setRule(rule);
        }

        // Change the rule and recompute the kernel's spectrum. The kernel is symmetric under
        // d -> -d, so its Fourier transform is real: only the real part is kept.
        setRule(rule) {
            const r = makeRule(rule);
            const patch = kernelPatch(r);
            if (patch.size > Math.min(this.rows, this.cols)) {
                throw new RangeError(`radius ${r.radius} is too large for a ${this.rows} x ${this.cols} world`);
            }
            this.rule = r;
            this.patch = patch;
            const { rows, cols } = this;
            const torus = new Float64Array(rows * cols); // kernel centred on cell (0, 0)
            const R = (patch.size - 1) / 2;
            for (let i = 0; i < patch.size; i++) {
                for (let j = 0; j < patch.size; j++) {
                    torus[wrapIndex(i - R, rows) * cols + wrapIndex(j - R, cols)] = patch.values[i * patch.size + j];
                }
            }
            this.spectrum = Float64Array.from(this.convolver.forward(torus).re);
            this.windows.clear();
            // Empty space stays empty only if the growth of a zero potential is not positive.
            this.quiet = GROWTH_MAPS[r.growth](0, r.mu, r.sigma) <= 0;
            this.rest = GROWTH_MAPS[r.growth](0, r.mu, r.sigma);
            this.fresh = false;
        }

        // Fill this.potential with K * A and this.growth with G(K * A).
        computeFields() {
            const { potential, growth } = this;
            this.convolver.convolve(this.cells, this.spectrum, potential);
            const { mu, sigma, growth: name } = this.rule;
            const n = potential.length;
            if (name === 'polynomial') {
                const k9 = 1 / (9 * sigma * sigma);
                for (let k = 0; k < n; k++) {
                    const d = potential[k] - mu;
                    const b = 1 - d * d * k9;
                    if (b > 0) {
                        const b2 = b * b;
                        growth[k] = 2 * b2 * b2 - 1;
                    } else {
                        growth[k] = -1;
                    }
                }
            } else if (name === 'gaussian') {
                const k2 = 1 / (2 * sigma * sigma);
                for (let k = 0; k < n; k++) {
                    const d = potential[k] - mu;
                    growth[k] = 2 * Math.exp(-d * d * k2) - 1;
                }
            } else {
                const g = GROWTH_MAPS[name];
                for (let k = 0; k < n; k++) growth[k] = g(potential[k], mu, sigma);
            }
            this.fresh = true;
        }

        step(count = 1) {
            for (let s = 0; s < count; s++) {
                if (!(this.sparse && this.quiet && this.stepWindow())) this.stepFull();
                this.steps += 1;
                this.time += this.rule.dt;
                this.fresh = false;
                this.growthValid = true;
            }
        }

        stepFull() {
            this.computeFields();
            const { cells, growth } = this;
            const dt = this.rule.dt;
            for (let k = 0; k < cells.length; k++) {
                const v = cells[k] + dt * growth[k];
                cells[k] = v < 0 ? 0 : v > 1 ? 1 : v;
            }
        }

        // A step that convolves only a window around the pattern. Cells far from every nonzero cell
        // (more than R away) have potential 0, so their growth is G(0) <= 0 and they stay 0: only the
        // window that holds the pattern and a margin of R needs the FFT. The window is the smallest
        // power of two that fits on each axis (the pattern may straddle the edge of the world), with
        // its own kernel spectrum; circular convolution in a window at least span + 2R long equals the
        // linear one, so the result is the same as the full step up to rounding. Returns false (and
        // does nothing) when the pattern is too large for a window to pay off.
        stepWindow() {
            const { rows, cols, cells, rowHas, colHas } = this;
            const R = (this.patch.size - 1) / 2;
            rowHas.fill(0);
            colHas.fill(0);
            for (let y = 0; y < rows; y++) {
                const base = y * cols;
                for (let x = 0; x < cols; x++) {
                    if (cells[base + x] !== 0) {
                        rowHas[y] = 1;
                        colHas[x] = 1;
                    }
                }
            }
            const ry = occupiedArc(rowHas);
            const rx = occupiedArc(colHas);
            if (ry === null) { // an empty world stays empty
                this.potential.fill(0);
                this.growth.fill(this.rest);
                return true;
            }
            const pH = windowSize(ry.span + 2 * R, rows);
            const pW = windowSize(rx.span + 2 * R, cols);
            if (pH * pW * 2 > rows * cols) return false;
            const oy = pH === rows ? 0 : (ry.start - R + rows) % rows;
            const ox = pW === cols ? 0 : (rx.start - R + cols) % cols;
            const win = this.windowFor(pH, pW);
            const { buffer, field } = win;
            for (let y = 0; y < pH; y++) {
                const src = ((oy + y) % rows) * cols;
                for (let x = 0; x < pW; x++) buffer[y * pW + x] = cells[src + ((ox + x) % cols)];
            }
            win.convolver.convolve(buffer, win.spectrum, field);
            const { potential, growth } = this;
            potential.fill(0);
            growth.fill(this.rest);
            const { mu, sigma, growth: name, dt } = this.rule;
            const g = GROWTH_MAPS[name];
            for (let y = 0; y < pH; y++) {
                const dst = ((oy + y) % rows) * cols;
                for (let x = 0; x < pW; x++) {
                    const k = dst + ((ox + x) % cols);
                    const u = field[y * pW + x];
                    const gv = g(u, mu, sigma);
                    potential[k] = u;
                    growth[k] = gv;
                    const v = cells[k] + dt * gv;
                    cells[k] = v < 0 ? 0 : v > 1 ? 1 : v;
                }
            }
            this.windowed += 1;
            return true;
        }

        // Convolver, kernel spectrum and scratch buffers for a pH x pW window (cached per size).
        windowFor(pH, pW) {
            const key = `${pH}x${pW}`;
            let win = this.windows.get(key);
            if (!win) {
                const convolver = new FFT.Convolver(pH, pW);
                const torus = new Float64Array(pH * pW);
                const R = (this.patch.size - 1) / 2;
                for (let i = 0; i < this.patch.size; i++) {
                    for (let j = 0; j < this.patch.size; j++) {
                        torus[wrapIndex(i - R, pH) * pW + wrapIndex(j - R, pW)] = this.patch.values[i * this.patch.size + j];
                    }
                }
                win = { convolver, spectrum: Float64Array.from(convolver.forward(torus).re), buffer: new Float64Array(pH * pW), field: new Float64Array(pH * pW) };
                this.windows.set(key, win);
            }
            return win;
        }

        // Potential and growth of the current cells (computed on demand for display).
        fields() {
            if (!this.fresh) this.computeFields();
            return { potential: this.potential, growth: this.growth };
        }

        // Called after the cells were changed from outside.
        touch() {
            this.fresh = false;
            this.growthValid = false;
        }

        clear() {
            this.cells.fill(0);
            this.steps = 0;
            this.time = 0;
            this.touch();
        }

        // Write a pattern (Float64Array of h x w) with its middle at (cy, cx). mode: 'set' or 'add'.
        place(pattern, h, w, cy = this.rows >> 1, cx = this.cols >> 1, mode = 'set') {
            for (let i = 0; i < h; i++) {
                const y = wrapIndex(cy - (h >> 1) + i, this.rows);
                for (let j = 0; j < w; j++) {
                    const x = wrapIndex(cx - (w >> 1) + j, this.cols);
                    const k = y * this.cols + x;
                    const v = pattern[i * w + j];
                    this.cells[k] = mode === 'add' ? Math.min(1, this.cells[k] + v) : v;
                }
            }
            this.touch();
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
            this.touch();
        }

        // Paint a soft round brush: value moves towards target with the given strength.
        brush(cy, cx, radius, target, strength = 0.5) {
            const r = Math.ceil(radius);
            for (let dy = -r; dy <= r; dy++) {
                for (let dx = -r; dx <= r; dx++) {
                    const d = Math.hypot(dy, dx) / radius;
                    if (d > 1) continue;
                    const k = wrapIndex(cy + dy, this.rows) * this.cols + wrapIndex(cx + dx, this.cols);
                    this.cells[k] += strength * (1 - d * d) * (target - this.cells[k]);
                }
            }
            this.touch();
        }

        // Move every cell by (dy, dx) with wrap-around.
        shift(dy, dx) {
            const { rows, cols } = this;
            const out = new Float64Array(rows * cols);
            for (let y = 0; y < rows; y++) {
                const sy = wrapIndex(y - dy, rows) * cols;
                for (let x = 0; x < cols; x++) out[y * cols + x] = this.cells[sy + wrapIndex(x - dx, cols)];
            }
            this.cells.set(out);
            this.touch();
        }
    }

    function wrapDelta(d, period) {
        return ((((d + period / 2) % period) + period) % period) - period / 2;
    }

    return Object.assign({ convolveDirect, World, wrapDelta, occupiedArc, windowSize }, Shapes);
});
