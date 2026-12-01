// Collision tests: capsule geometry, the broad phase against brute force, conservation of momentum, the energy
// bookkeeping, the walls, and whole-body containment in a running pool.
// Run from Math_Chaos/GenePool with: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const JS = path.join(__dirname, '..', 'GenePool', 'js');
const { Random } = require(path.join(JS, 'random.js'));
const G = require(path.join(JS, 'genome.js'));
const { Body } = require(path.join(JS, 'body.js'));
const { Collider, closestPoints, bodyGap } = require(path.join(JS, 'collision.js'));
const { segmentsCross } = require(path.join(JS, 'grid.js'));
const { createWorld } = require(path.join(JS, 'scenarios.js'));
const { World } = require(path.join(JS, 'world.js'));

// A rigid creature: two collinear segments of 28 units (no joint motion), 56 long and 7.4 wide, so the shape
// never changes. At angle 0 it spans x - 28 .. x + 28 along the x axis with its head (node 1) at the right.
function rigidGenome(length = 255, width = 255) {
    const g = new Uint8Array(G.GENOME_LENGTH).fill(128);
    g[G.GENE.SEGMENTS] = 20;       // 2 gene segments
    const block = (i, key, v) => { g[G.GLOBAL_GENES + i * G.SEGMENT_GENES + G.SEG[key]] = v; };
    block(0, 'LENGTH', length);
    block(0, 'WIDTH', width);
    block(1, 'ATTACH', 0);
    block(1, 'LENGTH', length);
    block(1, 'WIDTH', width);
    block(1, 'REST', 128);          // joint angle about zero ...
    block(1, 'AMP', 0);             // ... and no stroke
    block(1, 'TURN', 128);
    block(1, 'FLAGS', 0);
    return g;
}

function rigidBody(x, y, angle, px = 0, py = 0, genes = rigidGenome()) {
    const b = new Body(G.develop(genes), x, y, angle);
    b.px = px;
    b.py = py;
    b.updateWorld();
    return b;
}

// Total linear momentum, angular momentum about the origin and the rigid kinetic energy of some bodies.
function totals(bodies) {
    let px = 0;
    let py = 0;
    let L = 0;
    let E = 0;
    for (const b of bodies) {
        px += b.px;
        py += b.py;
        L += b.spin + b.x * b.py - b.y * b.px;
        E += (b.px ** 2 + b.py ** 2) / (2 * b.plan.totalMass) + b.spin ** 2 / (2 * b.inertia);
    }
    return { px, py, L, E };
}

function overlapping(bodies) {
    const out = [];
    for (let i = 0; i < bodies.length; i++) {
        for (let j = i + 1; j < bodies.length; j++) {
            if (bodyGap(bodies[i], bodies[j]) < 0) out.push(`${i},${j}`);
        }
    }
    return out;
}

test('closest points of two segments: parallel, crossing, end to end, degenerate', () => {
    const out = { ax: 0, ay: 0, bx: 0, by: 0 };
    assert.equal(closestPoints(0, 0, 10, 0, 0, 3, 10, 3, out), 9);                 // parallel, 3 apart
    assert.equal(closestPoints(0, -5, 0, 5, -5, 0, 5, 0, out), 0);                 // a cross
    assert.deepEqual([out.ax, out.ay], [0, 0]);
    assert.equal(closestPoints(0, 0, 4, 0, 7, 4, 7, 10, out), 25);                 // end point to end point: 3-4-5
    assert.deepEqual([out.ax, out.ay, out.bx, out.by], [4, 0, 7, 4]);
    assert.equal(closestPoints(2, 2, 2, 2, 5, 6, 5, 6, out), 25);                  // two points
    assert.equal(closestPoints(0, 0, 10, 0, 4, 3, 4, 3, out), 9);                  // a point and a segment
    // symmetric in its arguments
    const rng = new Random('closest');
    for (let k = 0; k < 200; k++) {
        const v = Array.from({ length: 8 }, () => rng.range(-50, 50));
        const d1 = closestPoints(...v, out);
        const d2 = closestPoints(v[4], v[5], v[6], v[7], v[0], v[1], v[2], v[3], out);
        assert.ok(Math.abs(d1 - d2) < 1e-9 * (1 + d1));
    }
});

test('broad phase: every overlapping pair gets a contact, and nothing that does not overlap does', () => {
    const rng = new Random('broad');
    const bodies = [];
    for (let i = 0; i < 80; i++) {
        bodies.push(rigidBody(rng.range(100, 700), rng.range(100, 700), rng.angle(), 0, 0, G.randomGenome(rng)));
    }
    const expected = new Set(overlapping(bodies));
    assert.ok(expected.size > 10, `${expected.size} overlapping pairs in the test setup`);
    const k = new Collider({ iterations: 0, percent: 0 });
    const index = new Map(bodies.map((b, i) => [b, i]));
    k.solve(bodies, 800, 800);
    const found = new Set();
    for (let c = 0; c < k.count; c++) {
        const { a, b } = k.contacts[c];
        if (!b) continue;
        const i = index.get(a);
        const j = index.get(b);
        found.add(i < j ? `${i},${j}` : `${j},${i}`);
    }
    assert.deepEqual([...found].sort(), [...expected].sort());
    // the cell structure must find each pair once even though bodies span several cells
    assert.ok(k.stats.pairs >= expected.size && k.stats.pairs < 4 * expected.size + 50, `${k.stats.pairs} candidate pairs`);
});

test('a head-on elastic collision of two rigid bodies conserves momentum, angular momentum and energy', () => {
    const a = rigidBody(300, 400, 0, 40, 0);
    const b = rigidBody(355, 405, Math.PI, -25, 3);
    assert.ok(bodyGap(a, b) < 0);
    const before = totals([a, b]);
    const k = new Collider({ restitution: 1, friction: 0, iterations: 60, percent: 0 });
    k.solve([a, b], 1000, 1000);
    const after = totals([a, b]);
    assert.ok(Math.abs(after.px - before.px) < 1e-9 && Math.abs(after.py - before.py) < 1e-9);
    assert.ok(Math.abs(after.L - before.L) < 1e-6 * (1 + Math.abs(before.L)), `L ${before.L} -> ${after.L}`);
    assert.ok(Math.abs(after.E - before.E) < 1e-3 * before.E, `E ${before.E} -> ${after.E}`);
    assert.ok(Math.abs(k.stats.loss) < 1e-3 * before.E, `loss ${k.stats.loss}`);
});

test('an inelastic collision loses exactly the kinetic energy that the books say, and never gains', () => {
    for (const e of [0, 0.4, 0.8]) {
        const a = rigidBody(300, 400, 0.1, 30, 4);
        const b = rigidBody(330, 405, 2.5, -20, -2);
        assert.ok(bodyGap(a, b) < 0, `e=${e}: no contact`);
        const before = totals([a, b]);
        const k = new Collider({ restitution: e, friction: 0.3, iterations: 20, percent: 0 });
        k.solve([a, b], 1000, 1000);
        const after = totals([a, b]);
        assert.ok(Math.abs(after.px - before.px) < 1e-9 && Math.abs(after.py - before.py) < 1e-9, `e=${e}: momentum`);
        assert.ok(Math.abs(after.L - before.L) < 1e-6 * (1 + Math.abs(before.L)), `e=${e}: angular momentum`);
        assert.ok(after.E <= before.E + 1e-9, `e=${e}: energy must not grow`);
        assert.ok(Math.abs(before.E - after.E - k.stats.loss) < 1e-6 * before.E, `e=${e}: loss ${k.stats.loss} vs ${before.E - after.E}`);
    }
});

test('the restitution decides the rebound speed along the normal', () => {
    for (const e of [0, 0.5, 1]) {
        const a = rigidBody(300, 400, 0, 20 * 100, 0);
        const b = rigidBody(360, 400, Math.PI, -20 * 100, 0);
        const closing = (a.px - b.px) / a.plan.totalMass;
        const k = new Collider({ restitution: e, friction: 0, iterations: 30, percent: 0 });
        k.solve([a, b], 1000, 1000);
        const opening = (b.px / b.plan.totalMass) - (a.px / a.plan.totalMass);
        assert.ok(Math.abs(opening - e * closing) < 0.02 * closing, `e=${e}: opening speed ${opening}`);
    }
});

test('a glancing blow sets the bodies spinning with opposite angular momentum about their centres', () => {
    const a = rigidBody(300, 400, 0, 30 * 100, 0);
    const b = rigidBody(330, 380, Math.PI / 2, 0, 0);      // a vertical rod just beyond a's head
    assert.ok(bodyGap(a, b) < 0);
    const k = new Collider({ restitution: 0.5, friction: 0.5, iterations: 30, percent: 0 });
    const before = totals([a, b]);
    k.solve([a, b], 1000, 1000);
    assert.ok(Math.abs(b.spin) > 1, `spin of the struck body ${b.spin}`);
    const after = totals([a, b]);
    assert.ok(Math.abs(after.L - before.L) < 1e-6 * (1 + Math.abs(before.L)), 'total angular momentum is conserved');
});

test('overlapping bodies are pushed apart without gaining momentum', () => {
    const a = rigidBody(300, 400, 0);
    const b = rigidBody(330, 403, 0.3);
    assert.ok(bodyGap(a, b) < -2, `gap ${bodyGap(a, b)}`);
    const k = new Collider();
    for (let step = 0; step < 200; step++) {
        a.updateWorld();
        b.updateWorld();
        k.solve([a, b], 1000, 1000);
    }
    a.updateWorld();
    b.updateWorld();
    assert.ok(bodyGap(a, b) > -0.1, `gap ${bodyGap(a, b)}`);
    assert.equal(a.px, 0);
    assert.equal(b.py, 0);
});

test('the pool edge: a whole body bounces, even when only a tip reaches the wall', () => {
    const b = rigidBody(20, 400, Math.PI, -10 * 100, 0);     // the tail tip is 8 units outside the pool
    const tip = Math.min(...b.wx) - 0.5 * Math.max(...b.plan.width);
    assert.ok(tip < 0, `tip at ${tip}`);
    const k = new Collider({ restitution: 0.5, friction: 0, iterations: 20 });
    k.solve([b], 1000, 1000);
    assert.ok(b.px > 0, `momentum ${b.px}`);
    assert.ok(Math.abs(b.px / b.plan.totalMass - 5 * 100 / b.plan.totalMass) < 0.05, `rebound speed ${b.px / b.plan.totalMass}`);
    // far from every edge nothing happens
    const c = rigidBody(500, 500, 0, 3, 3);
    k.solve([c], 1000, 1000);
    assert.equal(k.count, 0);
    assert.equal(c.px, 3);
});

test('a drawn wall stops a body: the rod reflects off it', () => {
    const b = rigidBody(450, 500, 0, 20 * 100, 0);
    const wall = { x1: 470, y1: 300, x2: 470, y2: 700 };
    const k = new Collider({ restitution: 0.6, friction: 0 });
    k.solve([b], 1000, 1000, [wall]);
    assert.ok(k.count > 0);
    assert.ok(b.px < 0, `momentum ${b.px}`);
    assert.ok(k.stats.loss > 0);
});

test('energy and momentum bookkeeping over many random collisions: loss is never negative, momentum is exact', () => {
    const rng = new Random('many');
    const bodies = [];
    for (let i = 0; i < 40; i++) {
        bodies.push(rigidBody(rng.range(200, 400), rng.range(200, 400), rng.angle(),
            rng.range(-3000, 3000), rng.range(-3000, 3000), G.randomGenome(rng)));
    }
    const k = new Collider({ restitution: 0.4, friction: 0.2, percent: 0 });
    const before = totals(bodies);
    let loss = 0;
    // large pool so that the edges do not take part: the whole system is closed
    for (let step = 0; step < 5; step++) {
        k.solve(bodies, 5000, 5000);
        assert.ok(k.stats.loss >= -1e-6, `step ${step}: loss ${k.stats.loss}`);
        loss += k.stats.loss;
        const t = totals(bodies);
        assert.ok(Math.abs(t.px - before.px) < 1e-6 && Math.abs(t.py - before.py) < 1e-6, 'momentum');
        assert.ok(Math.abs(t.L - before.L) < 1e-3 * (1 + Math.abs(before.L)) + 1e-3, `angular momentum ${before.L} -> ${t.L}`);
    }
    assert.ok(loss > 0, 'something collided');
});

// ----- inside a running pool -----

function nodesInside(w, tolerance) {
    const p = w.params;
    let worst = 0;
    for (const c of w.creatures) {
        const b = c.body;
        b.updateWorld();
        for (let k = 0; k <= c.plan.segments; k++) {
            const r = c.plan.nodeRadius[k];
            worst = Math.max(worst, r - b.wx[k], b.wx[k] + r - p.width, r - b.wy[k], b.wy[k] + r - p.height);
        }
    }
    return worst <= tolerance ? null : worst;
}

test('in a running pool no part of a body leaves the pool, and the books stay balanced', () => {
    const w = createWorld('bigbang', 'wall-test');
    w.params.maxPopulation = 400;
    for (let t = 0; t < 1500; t++) {
        w.step();
        if (t % 100 === 0) {
            const out = nodesInside(w, 8);
            assert.equal(out, null, `step ${t}: a node is ${out} units outside the pool`);
        }
    }
    assert.ok(w.counts.collisions > 0, 'bodies collided');
    assert.ok(Math.abs(w.energyBalance().error) < 1e-8);
});

test('collisions can be switched off: bodies then overlap freely', () => {
    function overlaps(collisions) {
        const w = createWorld('bigbang', 'switch', { collisions });
        for (let t = 0; t < 300; t++) w.step();
        w.bodies.forEach((b) => b.updateWorld());
        return overlapping(w.bodies.slice(0, 120)).length;
    }
    const on = overlaps(1);
    const off = overlaps(0);
    assert.ok(off > on, `overlapping pairs: ${on} with collisions, ${off} without`);
});

test('rods never cross a wall in a running pool', () => {
    const w = createWorld('barrier', 'rods-vs-wall');
    const wall = w.walls[0];
    let crossings = 0;
    for (let t = 0; t < 2500; t++) {
        w.step();
        if (t % 5 !== 0) continue;
        for (const c of w.creatures) {
            const b = c.body;
            b.updateWorld();
            for (let i = 0; i < c.plan.segments; i++) {
                const a = c.plan.from[i];
                if (segmentsCross(b.wx[a], b.wy[a], b.wx[i + 1], b.wy[i + 1], wall.x1, wall.y1, wall.x2, wall.y2)) crossings++;
            }
        }
    }
    assert.ok(crossings === 0, `${crossings} rod-wall crossings in 500 samples`);
});

test('a deterministic run: the same seed gives the same collisions', () => {
    function run() {
        const w = createWorld('bigbang', 'det');
        for (let t = 0; t < 400; t++) w.step();
        return JSON.stringify([w.counts, w.collider.total, w.creatures.slice(0, 20).map((c) => [c.body.x, c.body.y, c.body.px])]);
    }
    assert.equal(run(), run());
});

test('newborns and bodies dropped on top of each other separate smoothly', () => {
    const w = new World('drop');
    w.params.foodRate = 0;
    const genes = rigidGenome();
    const a = w.addCreature(genes, 800, 800, 0);
    const b = w.addCreature(genes, 805, 802, 1);
    let fastest = 0;
    for (let t = 0; t < 150; t++) {
        w.step();
        fastest = Math.max(fastest, a.body.speed, b.body.speed);
    }
    a.body.updateWorld();
    b.body.updateWorld();
    assert.ok(bodyGap(a.body, b.body) > -2.5, `gap ${bodyGap(a.body, b.body)}`);
    assert.ok(fastest < 0.5, `fastest ${fastest}`);
});
