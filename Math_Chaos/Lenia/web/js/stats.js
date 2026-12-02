// Measurements of a world and a recorder that tracks them over time. Definitions match
// python/lenia/analysis.py (see STATISTICS there): on a torus the centre of mass is a circular
// mean, distances are measured the short way round, and the heading and turning are derived from
// the centre's motion between two samples.
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.LeniaStats = api;
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const AREA_THRESHOLD = 0.1; // a cell counts as occupied above this value
    const MOTION_THRESHOLD = 1e-3; // below this speed (cells per unit time) a creature has no heading
    const MOMENT_ORDERS = [2, 3, 4, 5, 6];

    // name -> [label, unit, definition], in display order.
    const STATISTICS = {
        step: ['step', '', 'number of steps taken'],
        time: ['time', '', 'steps times dt'],
        mass: ['mass', '', 'sum of A'],
        growth: ['mass change rate', '1/time', 'change of mass per unit time since the previous sample'],
        peak: ['peak value', '', 'largest cell value'],
        area: ['area', 'cells', `number of cells with A > ${AREA_THRESHOLD}`],
        density: ['mass density', '', 'mass divided by area'],
        growthArea: ['growth area', 'cells', 'number of cells whose growth G(U) is positive (last step)'],
        growthDensity: ['growth density', '', 'mean positive growth G(U) over the growth area (last step)'],
        row: ['centre row', 'cells', 'centre of mass, circular mean over rows'],
        col: ['centre column', 'cells', 'centre of mass, circular mean over columns'],
        speed: ['speed', 'cells/time', 'distance moved by the centre of mass per unit time'],
        heading: ['heading', 'deg', 'direction of motion, 0 towards +column, 90 towards -row'],
        angularSpeed: ['turning rate', 'deg/time', 'change of heading per unit time'],
        rotation: ['rotation rate', 'deg/time', 'turning of the strongest 2..6-fold part of the shape per unit time'],
        gyration: ['radius of gyration', 'cells', 'root-mean-square distance of the mass from its centre'],
        asymmetry: ['mass asymmetry', '', '(mass left of the heading axis - mass right of it) / mass'],
        skewness: ['skewness', '', 'third standardised moment of the mass along the heading'],
        kurtosis: ['kurtosis', '', 'fourth moment of the distance from the centre divided by gyration^4'],
    };
    // Statistics that are undefined at the first sample (they are rates between two samples).
    const RATES = new Set(['growth', 'speed', 'heading', 'angularSpeed', 'rotation']);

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
            let sum = 0;
            const base = y * cols;
            for (let x = 0; x < cols; x++) {
                const v = cells[base + x];
                if (v === 0) continue;
                sum += v;
                colSum[x] += v;
                if (v > AREA_THRESHOLD) area++;
                if (v > peak) peak = v;
            }
            rowSum[y] = sum;
            mass += sum;
        }
        const row = circularMean(rowSum, rows);
        const col = circularMean(colSum, cols);
        let spread = 0;
        if (mass > 0) {
            for (let y = 0; y < rows; y++) {
                const dy = wrapDelta(y - row, rows);
                for (let x = 0; x < cols; x++) {
                    const v = cells[y * cols + x];
                    if (v === 0) continue;
                    const dx = wrapDelta(x - col, cols);
                    spread += v * (dy * dy + dx * dx);
                }
            }
        }
        return { mass, row, col, gyration: mass > 0 ? Math.sqrt(spread / mass) : 0, area, peak };
    }

    // Shape of the mass distribution about (row, col): kurtosis, the asymmetry and skewness relative
    // to a heading (degrees; null for none), and the angular moments sum A r e^{i m theta} / mass
    // for orders 2..6, returned as [re, im] pairs.
    function distribution(cells, rows, cols, row, col, mass, gyration, heading) {
        const out = { asymmetry: 0, skewness: 0, kurtosis: 0, moments: null };
        if (!(mass > 0)) return out;
        const h = heading === null ? 0 : (heading * Math.PI) / 180;
        const ch = Math.cos(h);
        const sh = Math.sin(h);
        let fourth = 0;
        let left = 0;
        let right = 0;
        let along2 = 0;
        let along3 = 0;
        const mre = new Float64Array(MOMENT_ORDERS.length);
        const mim = new Float64Array(MOMENT_ORDERS.length);
        for (let y = 0; y < rows; y++) {
            const dy = wrapDelta(y - row, rows);
            for (let x = 0; x < cols; x++) {
                const v = cells[y * cols + x];
                if (v === 0) continue;
                const dx = wrapDelta(x - col, cols);
                const r2 = dx * dx + dy * dy;
                fourth += v * r2 * r2;
                const along = dx * ch - dy * sh; // screen coordinates, y up
                const across = -dx * sh - dy * ch;
                if (across > 0) left += v; else if (across < 0) right += v;
                along2 += v * along * along;
                along3 += v * along * along * along;
                if (r2 > 0) {
                    const r = Math.sqrt(r2);
                    const ux = dx / r;
                    const uy = -dy / r;
                    let pr = 1;
                    let pi = 0;
                    for (let k = 1; k <= MOMENT_ORDERS[MOMENT_ORDERS.length - 1]; k++) {
                        const nr = pr * ux - pi * uy;
                        pi = pr * uy + pi * ux;
                        pr = nr;
                        if (k >= 2) {
                            mre[k - 2] += v * r * pr;
                            mim[k - 2] += v * r * pi;
                        }
                    }
                }
            }
        }
        out.kurtosis = gyration > 0 ? fourth / mass / gyration ** 4 : 0;
        if (heading !== null) {
            out.asymmetry = (left - right) / mass;
            const spread = Math.sqrt(along2 / mass);
            out.skewness = spread > 1e-9 ? along3 / mass / spread ** 3 : 0;
        }
        out.moments = MOMENT_ORDERS.map((m, i) => [mre[i] / mass, mim[i] / mass]);
        return out;
    }

    // Tracks the statistics over time and derives the rates (mass change, speed, heading, turning).
    // Samples also carry the unwrapped position (x, y), the distance travelled and the angle turned
    // since the start, which the kind estimate below uses.
    class Recorder {
        constructor(limit = 2000) {
            this.limit = limit;
            this.samples = [];
            this.moments = null;
        }

        reset() {
            this.samples = [];
            this.moments = null;
        }

        // world: anything with cells, rows, cols, steps, time, and the growth field of its last step in
        // `growth` when `growthValid` is true (otherwise fields() is asked for it).
        record(world) {
            const { cells, rows, cols } = world;
            const m = measure(cells, rows, cols);
            const prev = this.samples[this.samples.length - 1];
            let growth = 0;
            let speed = 0;
            let heading = 0;
            let angularSpeed = 0;
            let rotation = 0;
            let moving = null;
            let dyStep = 0;
            let dxStep = 0;
            let elapsed = 0;
            if (prev && world.time > prev.time) {
                elapsed = world.time - prev.time;
                dyStep = wrapDelta(m.row - prev.row, rows);
                dxStep = wrapDelta(m.col - prev.col, cols);
                growth = (m.mass - prev.mass) / elapsed;
                speed = Math.hypot(dyStep, dxStep) / elapsed;
                heading = ((Math.atan2(-dyStep, dxStep) * 180) / Math.PI + 360) % 360;
                if (speed > MOTION_THRESHOLD) {
                    moving = heading;
                    if (prev.speed > MOTION_THRESHOLD) angularSpeed = wrapDelta(heading - prev.heading, 360) / elapsed;
                }
            }
            const shape = distribution(cells, rows, cols, m.row, m.col, m.mass, m.gyration, moving);
            if (shape.moments && this.moments && elapsed > 0) {
                let best = 0;
                let strength = -1;
                this.moments.forEach(([re, im], i) => {
                    if (Math.hypot(re, im) > strength) { strength = Math.hypot(re, im); best = i; }
                });
                if (strength > 1e-9) {
                    const [pr, pi] = this.moments[best];
                    const [cr, ci] = shape.moments[best];
                    const turn = Math.atan2(ci * pr - cr * pi, cr * pr + ci * pi) / MOMENT_ORDERS[best];
                    rotation = ((turn * 180) / Math.PI) / elapsed;
                }
            }
            this.moments = shape.moments;
            const fields = world.growthValid ? world.growth : world.fields().growth;
            let growthArea = 0;
            let growthSum = 0;
            for (let k = 0; k < fields.length; k++) {
                if (fields[k] > 0) { growthArea++; growthSum += fields[k]; }
            }
            const sample = {
                step: world.steps, time: world.time, mass: m.mass, growth, peak: m.peak, area: m.area,
                density: m.area ? m.mass / m.area : 0, growthArea, growthDensity: growthArea ? growthSum / growthArea : 0,
                row: m.row, col: m.col, speed, heading, angularSpeed, rotation, gyration: m.gyration,
                asymmetry: shape.asymmetry, skewness: shape.skewness, kurtosis: shape.kurtosis,
                x: prev ? prev.x + dxStep : m.col, y: prev ? prev.y + dyStep : m.row,
                path: (prev ? prev.path : 0) + Math.hypot(dyStep, dxStep),
                turned: (prev ? prev.turned : 0) + rotation * elapsed,
            };
            this.samples.push(sample);
            if (this.samples.length > this.limit) this.samples.shift();
            return sample;
        }

        column(name) {
            return this.samples.map((s) => s[name]);
        }

        // CSV text: a header of statistic names, one row per sample.
        toCsv() {
            const names = Object.keys(STATISTICS);
            const lines = [names.join(',')];
            for (const s of this.samples) lines.push(names.map((n) => String(s[n])).join(','));
            return `${lines.join('\n')}\n`;
        }
    }

    // A rough kind of the pattern from the recorded samples: 'empty', 'unknown' (not enough
    // history), 'glider', 'orbiter', 'rotator', 'oscillator' or 'stationary'. Positions and angles
    // are compared 5 time units apart, as the catalogue's classifier does.
    function estimateKind(samples, radius) {
        const last = samples[samples.length - 1];
        if (!last || last.mass < 0.05 * radius * radius) return 'empty';
        const gap = 5;
        const points = [];
        for (let i = samples.length - 1; i >= 0; i--) {
            if (!points.length || points[points.length - 1].time - samples[i].time >= gap) points.push(samples[i]);
        }
        points.reverse();
        if (points.length < 4) return 'unknown';
        const first = points[0];
        const span = last.time - first.time;
        let path = 0;
        for (let i = 1; i < points.length; i++) path += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
        const speed = path / (points[points.length - 1].time - first.time);
        const end = points[points.length - 1];
        if (speed > 0.01 * radius) {
            const net = Math.hypot(end.x - first.x, end.y - first.y) / (end.time - first.time);
            return net > 0.5 * speed ? 'glider' : 'orbiter';
        }
        const turns = [];
        for (let i = 1; i < points.length; i++) turns.push(points[i].turned - points[i - 1].turned);
        const total = end.turned - first.turned;
        if (Math.abs(total) > 15 && turns.every((t) => t * total > 0) && span > 0) return 'rotator';
        const window = samples.filter((s) => s.time >= last.time - 5 * gap);
        let varies = false;
        for (const key of ['mass', 'gyration', 'peak', 'area']) {
            let lo = Infinity;
            let hi = -Infinity;
            for (const s of window) { lo = Math.min(lo, s[key]); hi = Math.max(hi, s[key]); }
            if ((hi - lo) / Math.max(hi, 1e-9) > 0.01) varies = true;
        }
        return varies ? 'oscillator' : 'stationary';
    }

    return {
        AREA_THRESHOLD, MOTION_THRESHOLD, MOMENT_ORDERS, STATISTICS, RATES,
        wrapDelta, circularMean, measure, distribution, Recorder, estimateKind,
    };
});
