// The shapes of the Lenia model: kernel cores and growth maps, the ring kernel they build, and the
// validated rule that holds the parameters. The same formulas as python/lenia/shapes.py, so
// creatures from creatures.json behave the same in the browser, in Python and in Octave.
//
//   kernel      K(d) = K_s(|d| / R) / sum K_s,   K_s(r) = peaks[i] * core(B r - i)  on ring i of B
//   growth      G(u) in [-1, 1], +1 at u = mu
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.LeniaShapes = api;
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    // Kernel cores: bumps on [0, 1] that vanish at both ends and peak at r = 1/2 with height 1.
    const KERNEL_CORES = {
        polynomial: (r) => (r >= 0 && r <= 1 ? (4 * r * (1 - r)) ** 4 : 0),
        exponential: (r) => (r > 0 && r < 1 ? Math.exp(4 - 1 / (r * (1 - r))) : 0),
        rectangle: (r) => (r >= 0.25 && r <= 0.75 ? 1 : 0),
    };

    // The Moore neighbourhood of Conway's Game of Life is a kernel of its own: 3 x 3 weights, the
    // eight neighbours 1 and the cell itself 1/2, normalised. With the rectangle growth map,
    // mu = 3/8.5, sigma = 0.75/8.5 and dt = 1 one step is one generation of Life.
    const LIFE = 'life';
    const LIFE_CENTRE = 0.5;
    const KERNEL_NAMES = [...Object.keys(KERNEL_CORES), LIFE];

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

    // Looks a kernel core or growth map up by name. Names come from files and links, so only the
    // table's own functions are accepted (never an inherited property such as "constructor").
    // The lookups go through Maps, so a name can only ever select one of the functions above.
    const KERNEL_CORE_BY_NAME = new Map(Object.entries(KERNEL_CORES));
    const GROWTH_MAP_BY_NAME = new Map(Object.entries(GROWTH_MAPS));
    function lookup(map, name, what) {
        const fn = map.get(name);
        if (typeof fn !== 'function') throw new Error(`unknown ${what} "${name}"`);
        return fn;
    }
    const kernelCore = (name) => lookup(KERNEL_CORE_BY_NAME, name, 'kernel core');
    const growthMap = (name) => lookup(GROWTH_MAP_BY_NAME, name, 'growth map');

    // Kernel value at normalised distance r: one scaled core per ring, rings of equal width.
    function shell(r, peaks, core = 'polynomial') {
        if (!(r >= 0 && r < 1)) return 0;
        const rings = peaks.length;
        const x = rings * r;
        const i = Math.min(Math.floor(x), rings - 1);
        return peaks[i] * kernelCore(core)(x - i);
    }

    const DEFAULT_RULE = { radius: 13, peaks: [1], mu: 0.15, sigma: 0.015, dt: 0.1, kernel: 'polynomial', growth: 'polynomial' };
    const LIFE_RULE = { radius: 1, peaks: [1], mu: 3 / 8.5, sigma: 0.75 / 8.5, dt: 1, kernel: LIFE, growth: 'rectangle' };
    const LIMITS = { radius: [1, 128], rings: 8, peak: 1000, mu: [-1, 2], sigma: [1e-6, 10], dt: [1e-6, 1] };

    // Own properties only: 'constructor' or '__proto__' are not shapes.
    function own(table, key) {
        return typeof key === 'string' && Object.prototype.hasOwnProperty.call(table, key);
    }

    // A validated copy of a rule with defaults filled in. Throws RangeError with a message that
    // names the offending field.
    function makeRule(rule = {}) {
        const r = Object.assign({}, DEFAULT_RULE, rule);
        r.radius = Number(r.radius);
        r.peaks = Array.isArray(r.peaks) ? r.peaks.map(Number) : [NaN];
        r.mu = Number(r.mu);
        r.sigma = Number(r.sigma);
        r.dt = Number(r.dt);
        if (!(own(KERNEL_CORES, r.kernel) || r.kernel === LIFE)) throw new RangeError(`unknown kernel core ${String(r.kernel).slice(0, 30)}`);
        if (!own(GROWTH_MAPS, r.growth)) throw new RangeError(`unknown growth map ${String(r.growth).slice(0, 30)}`);
        if (r.kernel === LIFE) r.radius = 1;
        r.radius = Math.round(r.radius);
        if (!(r.radius >= LIMITS.radius[0] && r.radius <= LIMITS.radius[1])) {
            throw new RangeError(`radius must be between ${LIMITS.radius[0]} and ${LIMITS.radius[1]}`);
        }
        if (!r.peaks.length || r.peaks.length > LIMITS.rings || r.peaks.some((p) => !(p >= 0 && p <= LIMITS.peak))
            || Math.max(...r.peaks) <= 0) {
            throw new RangeError(`peaks must be 1 to ${LIMITS.rings} numbers, none negative, at least one positive`);
        }
        if (!(r.mu >= LIMITS.mu[0] && r.mu <= LIMITS.mu[1])) throw new RangeError('mu must be a number between -1 and 2');
        if (!(r.sigma >= LIMITS.sigma[0] && r.sigma <= LIMITS.sigma[1])) throw new RangeError('sigma must be positive');
        if (!(r.dt > 0 && r.dt <= 1)) throw new RangeError('dt must be in (0, 1]');
        return { radius: r.radius, peaks: r.peaks, mu: r.mu, sigma: r.sigma, dt: r.dt, kernel: r.kernel, growth: r.growth };
    }

    // The kernel on the (2R+1) x (2R+1) square of offsets, normalised to sum 1 unless raw is set.
    function kernelPatch(rule, raw = false) {
        if (rule.kernel === LIFE) {
            const values = new Float64Array(9).fill(1);
            values[4] = LIFE_CENTRE;
            const total = 8 + LIFE_CENTRE;
            if (!raw) for (let k = 0; k < 9; k++) values[k] /= total;
            return { size: 3, values, total };
        }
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

    return {
        KERNEL_CORES, KERNEL_NAMES, GROWTH_MAPS, kernelCore, growthMap, DEFAULT_RULE, LIFE, LIFE_RULE, LIMITS, shell, makeRule, kernelPatch,
    };
});
