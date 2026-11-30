// Chaos game maths, kept free of DOM code so it can be unit-tested with `node --test`.
// Loaded by index.html as a classic script (window.ChaosGame) and by Node through require().
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
    } else {
        root.ChaosGame = api;
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MIN_VERTICES = 3;
    const MAX_VERTICES = 50;
    const DEFAULT_VERTICES = 3;
    const DEFAULT_PERCENT = 61.8;

    // Vertices of a regular n-gon inscribed in a circle that fits a w x h area
    // (minus `pad` pixels), with the first vertex at the top.
    function polygonVertices(n, w, h, pad) {
        const usable = h - pad;
        const cx = w / 2;
        const cy = usable / 2 + pad / 2;
        const radius = usable / 2;
        const theta = (2 * Math.PI) / n;
        const vertices = [];
        for (let i = 0; i < n; i++) {
            const angle = i * theta - Math.PI / 2;
            vertices.push([cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)]);
        }
        return vertices;
    }

    // One chaos-game move: go the fraction r of the way from p towards the vertex v.
    function step(p, v, r) {
        return [p[0] + r * (v[0] - p[0]), p[1] + r * (v[1] - p[1])];
    }

    // A uniformly random point inside a regular polygon (centre at the mean of the
    // vertices): pick a fan triangle, then a uniform point in that triangle.
    function randomPointInPolygon(vertices, random) {
        const rnd = random || Math.random;
        const n = vertices.length;
        let cx = 0;
        let cy = 0;
        for (const [x, y] of vertices) {
            cx += x / n;
            cy += y / n;
        }
        const i = Math.floor(rnd() * n);
        const a = vertices[i];
        const b = vertices[(i + 1) % n];
        let u = rnd();
        let w = rnd();
        if (u + w > 1) {
            u = 1 - u;
            w = 1 - w;
        }
        return [cx + u * (a[0] - cx) + w * (b[0] - cx), cy + u * (a[1] - cy) + w * (b[1] - cy)];
    }

    // The "kissing" ratio of an n-gon: the largest jump fraction for which the n
    // scaled copies of the attractor touch without overlapping
    // (50 % for n = 3 and 4, 61.8 % for n = 5, 66.7 % for n = 6).
    function kissingRatio(n) {
        let sum = 0;
        for (let k = 1; k <= Math.floor(n / 4); k++) {
            sum += Math.cos((2 * Math.PI * k) / n);
        }
        return 1 - 1 / (2 * (1 + sum));
    }

    // Validate the two text inputs. The vertex count must be an integer in
    // [MIN_VERTICES, MAX_VERTICES]; the distance is a percentage strictly between 0 and 100.
    // Invalid values are replaced by the defaults and reported in `errors`.
    function parseInputs(nStr, pctStr) {
        const result = { n: DEFAULT_VERTICES, ratio: DEFAULT_PERCENT / 100, nValid: true, ratioValid: true, errors: [] };

        const nText = String(nStr == null ? '' : nStr).trim();
        const n = /^[+]?\d+$/.test(nText) ? Number.parseInt(nText, 10) : NaN;
        if (Number.isInteger(n) && n >= MIN_VERTICES && n <= MAX_VERTICES) {
            result.n = n;
        } else {
            result.nValid = false;
            result.errors.push(`The number of vertices must be a whole number from ${MIN_VERTICES} to ${MAX_VERTICES}.`);
        }

        const pctText = String(pctStr == null ? '' : pctStr).trim();
        const pct = pctText === '' ? NaN : Number(pctText);
        if (Number.isFinite(pct) && pct > 0 && pct < 100) {
            result.ratio = pct / 100;
        } else {
            result.ratioValid = false;
            result.errors.push(`The distance must be a percentage between 0 and 100 %; using ${DEFAULT_PERCENT} %.`);
        }
        return result;
    }

    return {
        MIN_VERTICES,
        MAX_VERTICES,
        DEFAULT_VERTICES,
        DEFAULT_PERCENT,
        polygonVertices,
        step,
        randomPointInPolygon,
        kissingRatio,
        parseInputs,
    };
}));
