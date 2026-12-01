// Physics tests: body kinematics, momentum without water, drag, dissipation, symmetries and swimming.
// Run from Math_Chaos/GenePool with: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const JS = path.join(__dirname, '..', 'GenePool', 'js');
const { Random } = require(path.join(JS, 'random.js'));
const G = require(path.join(JS, 'genome.js'));
const { Body, computeShape, makeShape, waveform } = require(path.join(JS, 'body.js'));
const { frogGenome } = require(path.join(JS, 'scenarios.js'));

const KN = 0.25;
const KT = 0.025;

function randomPlans(seed, n) {
    const rng = new Random(seed);
    return Array.from({ length: n }, () => G.develop(G.randomGenome(rng)));
}

// World positions of the rod middles and the rod angles of a body at its current time.
function rods(b) {
    const c = Math.cos(b.angle);
    const s = Math.sin(b.angle);
    const n = b.plan.segments;
    const x = new Float64Array(n);
    const y = new Float64Array(n);
    const a = new Float64Array(n);
    for (let i = 0; i < n; i++) {
        x[i] = b.x + c * b.cur.mx[i] - s * b.cur.my[i];
        y[i] = b.y + s * b.cur.mx[i] + c * b.cur.my[i];
        a[i] = b.angle + b.cur.ang[i];
    }
    return { x, y, a };
}

// A body with bilateral symmetry: a head and a mirrored pair of two-part legs hanging from the root.
function symmetricGenome() {
    const g = frogGenome();
    const block = (i, key, v) => { g[G.GLOBAL_GENES + i * G.SEGMENT_GENES + G.SEG[key]] = v; };
    g[G.GENE.SEGMENTS] = 50;          // 3 gene segments: head, thigh, shin (5 with twins)
    block(1, 'ATTACH', 128);          // the thighs hang from the root
    block(1, 'REST', 140);
    block(1, 'AMP', 200);
    block(1, 'PHASE', 0);
    block(1, 'FLAGS', 200);
    block(2, 'ATTACH', 0);            // the shins continue the thighs
    block(2, 'REST', 100);
    block(2, 'AMP', 200);
    block(2, 'PHASE', 192);
    block(2, 'FLAGS', 201);
    return g;
}

test('the stroke waveform: a sine for skew 0, a quicker rise than fall for positive skew', () => {
    for (let k = 0; k < 100; k++) {
        const psi = -10 + k * 0.2;
        assert.ok(Math.abs(waveform(psi, 0) - Math.sin(psi)) < 1e-15);
        assert.ok(Math.abs(waveform(psi + 2 * Math.PI, 0.6) - waveform(psi, 0.6)) < 1e-12, 'periodic');
    }
    const risingFraction = (skew) => {
        let rising = 0;
        const n = 10000;
        for (let k = 0; k < n; k++) {
            const psi = (2 * Math.PI * k) / n;
            if (waveform(psi + 1e-6, skew) > waveform(psi, skew)) rising++;
        }
        return rising / n;
    };
    assert.ok(Math.abs(risingFraction(0) - 0.5) < 1e-3);
    assert.ok(risingFraction(0.6) < 0.4, `rise takes ${risingFraction(0.6)} of the period`);
    assert.ok(risingFraction(-0.6) > 0.6);
});

test('shape: rods keep their lengths, hang from their nodes and are centred on the centre of mass', () => {
    for (const plan of randomPlans('shape', 200)) {
        const s = computeShape(plan, 37.5, 0.4, makeShape(plan.segments));
        let mx = 0;
        let my = 0;
        let r = 0;
        for (let i = 0; i < plan.segments; i++) {
            const a = plan.from[i];
            const len = Math.hypot(s.nx[i + 1] - s.nx[a], s.ny[i + 1] - s.ny[a]);
            assert.ok(Math.abs(len - plan.length[i]) < 1e-9);
            assert.ok(Math.abs(s.nx[i + 1] - s.nx[a] - plan.length[i] * Math.cos(s.ang[i])) < 1e-9);
            assert.ok(Math.abs(s.ny[i + 1] - s.ny[a] - plan.length[i] * Math.sin(s.ang[i])) < 1e-9);
            assert.ok(Math.abs(s.mx[i] - (s.nx[a] + s.nx[i + 1]) / 2) < 1e-9);
            assert.ok(Math.abs(s.my[i] - (s.ny[a] + s.ny[i + 1]) / 2) < 1e-9);
            mx += plan.mass[i] * s.mx[i];
            my += plan.mass[i] * s.my[i];
        }
        for (let k = 0; k <= plan.segments; k++) r = Math.max(r, Math.hypot(s.nx[k], s.ny[k]));
        assert.ok(Math.hypot(mx, my) < 1e-9 * plan.totalMass);
        assert.ok(Math.abs(r - s.radius) < 1e-9);
        assert.equal(s.ang[0], 0, 'segment 0 fixes the body frame');
    }
});

test('without water a creature cannot move its centre of mass, however it wriggles', () => {
    let turned = 0;
    for (const plan of randomPlans('dry', 40)) {
        const b = new Body(plan, 100, -50, 0.7);
        for (let t = 0; t < 1500; t++) {
            b.steer = Math.sin(t / 97);
            assert.equal(b.step(1, 0, 0), 0, 'no water, no dissipation');
        }
        assert.equal(b.px, 0);
        assert.equal(b.py, 0);
        assert.equal(b.spin, 0);
        const { x, y } = rods(b);
        let cx = 0;
        let cy = 0;
        for (let i = 0; i < plan.segments; i++) {
            cx += plan.mass[i] * x[i];
            cy += plan.mass[i] * y[i];
        }
        assert.ok(Math.abs(cx / plan.totalMass - 100) < 1e-9 && Math.abs(cy / plan.totalMass + 50) < 1e-9);
        if (Math.abs(b.angle - 0.7) > 1e-3) turned++;
    }
    // ...but, like a falling cat, it can turn by changing its shape.
    assert.ok(turned > 20, `${turned} of 40 bodies turned`);
});

test('without water the momentum is constant and the centre of mass moves uniformly', () => {
    for (const plan of randomPlans('coast', 20)) {
        const b = new Body(plan, 0, 0, 0);
        b.px = 3 * plan.totalMass;
        b.py = -1.5 * plan.totalMass;
        b.spin = 1000;
        for (let t = 0; t < 1000; t++) b.step(1, 0, 0);
        assert.equal(b.px, 3 * plan.totalMass);
        assert.equal(b.spin, 1000);
        assert.ok(Math.abs(b.x - 3000) < 1e-8 && Math.abs(b.y + 1500) < 1e-8);
    }
});

test('the rods\' own angular momentum stays zero up to an O(dt^2) discretisation error', () => {
    // Measure sum m r x v + J dalpha/dt from the rods' world motion over one stroke, for two step sizes.
    function worstError(plan, dt) {
        const b = new Body(plan, 0, 0, 0);
        let worst = 0;
        for (let t = 0; t < plan.period; t += dt) {
            const before = rods(b);
            const X0 = b.x;
            const Y0 = b.y;
            b.step(dt, 0, 0);
            const after = rods(b);
            let L = 0;
            let scale = 0;
            for (let i = 0; i < plan.segments; i++) {
                const rx = 0.5 * (before.x[i] + after.x[i]) - 0.5 * (X0 + b.x);
                const ry = 0.5 * (before.y[i] + after.y[i]) - 0.5 * (Y0 + b.y);
                const vx = (after.x[i] - before.x[i] - (b.x - X0)) / dt;
                const vy = (after.y[i] - before.y[i] - (b.y - Y0)) / dt;
                const spin = (after.a[i] - before.a[i]) / dt;
                L += plan.mass[i] * (rx * vy - ry * vx) + plan.rodInertia[i] * spin;
                scale += plan.mass[i] * Math.hypot(rx, ry) * Math.hypot(vx, vy) + plan.rodInertia[i] * Math.abs(spin);
            }
            if (scale > 0) worst = Math.max(worst, Math.abs(L) / scale);
        }
        return worst;
    }
    for (const plan of randomPlans('spin', 10)) {
        const coarse = worstError(plan, 1);
        const fine = worstError(plan, 0.25);
        assert.ok(coarse < 0.15, `relative error ${coarse} with dt = 1`);
        assert.ok(fine < coarse / 8 + 1e-9, `error ${coarse} -> ${fine} when dt shrinks 4x`);
    }
});

test('drag on a single rod: k_t lengthwise, k_n sideways, exactly as resistive-force theory says', () => {
    const L = 20;
    const w = 4;
    const plan = {
        segments: 1, from: Int16Array.of(0), ref: Int16Array.of(-1), length: Float64Array.of(L), width: Float64Array.of(w),
        mass: Float64Array.of(L * w), rodInertia: Float64Array.of(L * w * L * L / 12), rest: Float64Array.of(0),
        amp: Float64Array.of(0), phase: Float64Array.of(0), turn: Float64Array.of(0), side: Float64Array.of(1),
        colour: Uint8Array.of(0), nodeRadius: Float64Array.of(w / 2, w / 2), totalMass: L * w, size: L, period: 40, omega: 2 * Math.PI / 40, skew: 0,
    };
    const M = plan.totalMass;
    for (const [angle, along] of [[0, true], [Math.PI / 2, false]]) {
        const b = new Body(plan, 0, 0, angle);
        b.px = 2 * M;     // moving along +x: lengthwise for angle 0, sideways for angle pi/2
        const lost = b.step(1, KN, KT);
        const k = along ? KT : KN;
        assert.ok(Math.abs(b.px - (2 * M - k * L * 2)) < 1e-9, `momentum after one step ${b.px}`);
        assert.ok(Math.abs(b.py) < 1e-9);
        assert.ok(Math.abs(lost - k * L * 4) < 1e-9, 'power lost = k L v^2');
    }
    // A spinning rod: torque -k_n Omega L^3 / 12.
    const b = new Body(plan, 0, 0, 0);
    b.spin = plan.rodInertia[0] * 0.01;
    b.step(1, KN, KT);
    assert.ok(Math.abs(b.spin - (plan.rodInertia[0] * 0.01 - KN * 0.01 * L ** 3 / 12)) < 1e-9);
});

test('water only takes energy away: dissipation is never negative and a gliding body loses kinetic energy', () => {
    for (const plan of randomPlans('wet', 30)) {
        const b = new Body(plan, 0, 0, 0);
        for (let t = 0; t < 600; t++) assert.ok(b.step(1, KN, KT) >= 0);
    }
    for (const plan of randomPlans('glide', 30)) {
        plan.amp.fill(0);                      // a rigid body
        const b = new Body(plan, 0, 0, 1.1);
        b.px = 2 * plan.totalMass;
        b.py = -plan.totalMass;
        b.spin = 50 * plan.totalMass;
        // (Momentum alone need not fall monotonically: drag on a spinning, lopsided body can turn some of
        // its rotation into translation. The kinetic energy has to fall.)
        const start = b.rigidKineticEnergy();
        let energy = start;
        for (let t = 0; t < 1500; t++) {
            b.step(1, KN, KT);
            const e = b.rigidKineticEnergy();
            assert.ok(e < energy, `kinetic energy rose at step ${t}`);
            energy = e;
        }
        assert.ok(energy < 1e-3 * start, 'the glide dies out');
    }
});

test('the physics has no preferred direction: a rotated start gives a rotated trajectory', () => {
    for (const plan of randomPlans('turn', 10)) {
        const a = new Body(plan, 0, 0, 0);
        const theta = 2.1;
        const b = new Body(plan, 0, 0, theta);
        for (let t = 0; t < 800; t++) {
            a.step(1, KN, KT);
            b.step(1, KN, KT);
        }
        const rx = Math.cos(theta) * a.x - Math.sin(theta) * a.y;
        const ry = Math.sin(theta) * a.x + Math.cos(theta) * a.y;
        assert.ok(Math.hypot(rx - b.x, ry - b.y) < 1e-7 * (1 + Math.hypot(a.x, a.y)));
        assert.ok(Math.abs(b.angle - a.angle - theta) < 1e-9);
    }
});

test('mirror symmetry: mirrored joint angles give the mirror-image trajectory', () => {
    for (const plan of randomPlans('mirror', 10)) {
        const mirrored = { ...plan, side: plan.side.map((s) => -s), turn: plan.turn.map((t) => -t) };
        const a = new Body(plan, 0, 0, 0);
        const b = new Body(mirrored, 0, 0, 0);
        for (let t = 0; t < 800; t++) {
            a.steer = b.steer = 0.3;
            a.step(1, KN, KT);
            b.step(1, KN, KT);
        }
        assert.ok(Math.abs(a.x - b.x) < 1e-8 && Math.abs(a.y + b.y) < 1e-8, `(${a.x}, ${a.y}) vs (${b.x}, ${b.y})`);
        assert.ok(Math.abs(a.angle + b.angle) < 1e-9);
    }
});

test('swimming: the frog kicks itself forward, head first, along its axis', () => {
    const b = new Body(G.develop(frogGenome()), 0, 0, 0);
    const steps = 4000;
    for (let t = 0; t < steps; t++) b.step(1, KN, KT);
    assert.ok(b.x / steps > 0.2, `forward speed ${b.x / steps} units per step`);
    assert.ok(Math.abs(b.y) < 0.05 * b.x, `sideways drift ${b.y}`);

    // A perfectly symmetric body cannot drift sideways or turn at all.
    const s = new Body(G.develop(symmetricGenome()), 0, 0, 0);
    for (let t = 0; t < steps; t++) s.step(1, KN, KT);
    assert.ok(Math.abs(s.x) > 100, `symmetric kicker moved ${s.x}`);
    assert.ok(Math.abs(s.y) < 1e-6 && Math.abs(s.angle) < 1e-9, `drift ${s.y}, turn ${s.angle}`);
});

test('swimming: an undulating chain swims against its travelling wave; reversing the wave reverses it', () => {
    function eel(lag) {
        const g = new Uint8Array(G.GENOME_LENGTH).fill(128);
        g[G.GENE.SEGMENTS] = 255;
        g[G.GENE.PERIOD] = 100;
        g[G.GENE.SKEW] = 128;
        for (let i = 0; i < G.MAX_GENE_SEGMENTS; i++) {
            const at = G.GLOBAL_GENES + i * G.SEGMENT_GENES;
            g[at + G.SEG.ATTACH] = 0;
            g[at + G.SEG.AMP] = 60;
            g[at + G.SEG.PHASE] = (((i * lag) % 256) + 256) % 256;
            g[at + G.SEG.FLAGS] = 0;
        }
        const plan = G.develop(g);
        plan.rest.fill(0);
        return plan;
    }
    const run = (lag) => {
        const b = new Body(eel(lag), 0, 0, 0);
        for (let t = 0; t < 3000; t++) b.step(1, KN, KT);
        return b;
    };
    // With phase lag > 0 the crests travel from the tail towards the head, so the eel swims tail first (-x).
    const headward = run(24);
    const tailward = run(-24);
    assert.ok(headward.x < -500, `x = ${headward.x}`);
    assert.ok(tailward.x > 500, `x = ${tailward.x}`);
    // Without inertia the reversed wave would be the exact mirror-image time reversal: (dx, dy) -> (-dx, dy).
    assert.ok(Math.abs(headward.x + tailward.x) < 0.05 * Math.abs(headward.x));
    assert.ok(Math.abs(headward.y - tailward.y) < 0.05 * Math.abs(headward.x));
});
