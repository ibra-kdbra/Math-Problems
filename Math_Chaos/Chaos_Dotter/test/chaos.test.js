// Unit tests for chaos.js. Run from the project directory with: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const ChaosGame = require(path.join(__dirname, '..', 'chaos.js'));

// Small deterministic generator (mulberry32) so the tests are repeatable.
function seeded(seed) {
    let a = seed >>> 0;
    return function () {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

test('polygonVertices: n = 4 lies on the circle, 90 degrees apart, first vertex at the top', () => {
    const v = ChaosGame.polygonVertices(4, 800, 600, 50);
    assert.equal(v.length, 4);
    const cx = 400;
    const cy = 550 / 2 + 25;
    const r = 550 / 2;
    for (const [x, y] of v) {
        assert.ok(Math.abs(Math.hypot(x - cx, y - cy) - r) < 1e-9);
    }
    for (let i = 0; i < 4; i++) {
        const a = Math.atan2(v[i][1] - cy, v[i][0] - cx);
        const b = Math.atan2(v[(i + 1) % 4][1] - cy, v[(i + 1) % 4][0] - cx);
        let d = Math.abs(b - a);
        if (d > Math.PI) d = 2 * Math.PI - d;
        assert.ok(Math.abs(d - Math.PI / 2) < 1e-9);
    }
    assert.ok(Math.abs(v[0][0] - cx) < 1e-9);
    assert.ok(Math.abs(v[0][1] - (cy - r)) < 1e-9);
});

test('step with r = 0.5 is the midpoint; r = 0 stays, r = 1 jumps onto the vertex', () => {
    assert.deepEqual(ChaosGame.step([0, 0], [10, 20], 0.5), [5, 10]);
    assert.deepEqual(ChaosGame.step([3, 4], [10, 20], 0), [3, 4]);
    assert.deepEqual(ChaosGame.step([3, 4], [10, 20], 1), [10, 20]);
});

test('n = 3, r = 0.5: 10,000 steps stay inside the triangle bounding box', () => {
    const rnd = seeded(1);
    const v = ChaosGame.polygonVertices(3, 800, 600, 50);
    const xs = v.map((p) => p[0]);
    const ys = v.map((p) => p[1]);
    let p = ChaosGame.randomPointInPolygon(v, rnd);
    for (let i = 0; i < 10000; i++) {
        p = ChaosGame.step(p, v[Math.floor(rnd() * 3)], 0.5);
        assert.ok(p[0] >= Math.min(...xs) - 1e-9 && p[0] <= Math.max(...xs) + 1e-9);
        assert.ok(p[1] >= Math.min(...ys) - 1e-9 && p[1] <= Math.max(...ys) + 1e-9);
    }
});

test('randomPointInPolygon returns points inside the polygon', () => {
    const rnd = seeded(7);
    for (const n of [3, 5, 8]) {
        const v = ChaosGame.polygonVertices(n, 800, 600, 50);
        for (let i = 0; i < 1000; i++) {
            const [x, y] = ChaosGame.randomPointInPolygon(v, rnd);
            // Inside a convex polygon with clockwise screen-space vertices: every cross product >= 0.
            for (let k = 0; k < n; k++) {
                const a = v[k];
                const b = v[(k + 1) % n];
                const cross = (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
                assert.ok(cross >= -1e-9, `n=${n}: point outside edge ${k}`);
            }
        }
    }
});

test('parseInputs("", "") falls back to 3 vertices and 0.618 and reports both errors', () => {
    const r = ChaosGame.parseInputs('', '');
    assert.equal(r.n, 3);
    assert.equal(r.ratio, 0.618);
    assert.equal(r.nValid, false);
    assert.equal(r.ratioValid, false);
    assert.equal(r.errors.length, 2);
});

test('parseInputs: an invalid percentage falls back to the fraction 0.618, not 61.8', () => {
    for (const pct of ['', '0', '100', '150', '-5', 'abc']) {
        const r = ChaosGame.parseInputs('5', pct);
        assert.equal(r.n, 5);
        assert.equal(r.ratioValid, false, pct);
        assert.equal(r.ratio, 0.618, pct);
        assert.match(r.errors[0], /between 0 and 100/);
    }
});

test('parseInputs: percentages are converted to fractions', () => {
    assert.equal(ChaosGame.parseInputs('3', '50').ratio, 0.5);
    assert.equal(ChaosGame.parseInputs('5', '61.8').ratio, 0.618);
    assert.equal(ChaosGame.parseInputs('5', ' 61.8 ').ratioValid, true);
});

test('parseInputs: the vertex count must be an integer from 3 to 50', () => {
    for (const n of ['3.5', '-1', '1e6', '', '2', '51', 'five', '4.0']) {
        const r = ChaosGame.parseInputs(n, '50');
        assert.equal(r.nValid, false, n);
        assert.match(r.errors[0], /whole number from 3 to 50/);
    }
    for (const n of ['3', '5', '50', ' 7 ']) {
        const r = ChaosGame.parseInputs(n, '50');
        assert.equal(r.nValid, true, n);
        assert.equal(r.n, Number(n));
    }
});

test('kissingRatio: 1/2 for n = 3 and 4, 1/golden ratio for n = 5, 2/3 for n = 6', () => {
    assert.ok(Math.abs(ChaosGame.kissingRatio(3) - 0.5) < 1e-12);
    assert.ok(Math.abs(ChaosGame.kissingRatio(4) - 0.5) < 1e-12);
    assert.ok(Math.abs(ChaosGame.kissingRatio(5) - (Math.sqrt(5) - 1) / 2) < 1e-12);
    assert.ok(Math.abs(ChaosGame.kissingRatio(6) - 2 / 3) < 1e-12);
});
