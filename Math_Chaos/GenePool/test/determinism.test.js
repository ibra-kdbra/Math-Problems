// Determinism tests: the seeded generator, repeatable runs, and saving/loading a pool mid-run.
// Run from Math_Chaos/GenePool with: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const JS = path.join(__dirname, '..', 'GenePool', 'js');
const { Random, freshSeed } = require(path.join(JS, 'random.js'));
const { World } = require(path.join(JS, 'world.js'));
const { createWorld } = require(path.join(JS, 'scenarios.js'));

const draw = (rng, n) => Array.from({ length: n }, () => rng.next());

test('Random: a seed fixes the sequence; other seeds give other sequences', () => {
    assert.deepEqual(draw(new Random('42'), 1000), draw(new Random('42'), 1000));
    assert.deepEqual(draw(new Random(42), 50), draw(new Random('42'), 50), 'numbers are seeds by their text');
    assert.notDeepEqual(draw(new Random('42'), 50), draw(new Random('43'), 50));
    assert.notDeepEqual(draw(new Random(''), 50), draw(new Random(' '), 50));
    assert.equal(typeof freshSeed(), 'string');
});

test('Random: uniform on [0, 1), integers uniform on 0..n-1, normal deviates with mean 0 and variance 1', () => {
    const rng = new Random('uniform');
    const n = 200000;
    const bins = new Array(20).fill(0);
    let sum = 0;
    for (let i = 0; i < n; i++) {
        const x = rng.next();
        assert.ok(x >= 0 && x < 1);
        bins[Math.floor(x * 20)]++;
        sum += x;
    }
    // Chi-square with 19 degrees of freedom: the 99.9 % point is about 43.8.
    const expected = n / 20;
    const chi2 = bins.reduce((s, b) => s + (b - expected) ** 2 / expected, 0);
    assert.ok(chi2 < 43.8, `chi-square ${chi2}`);
    assert.ok(Math.abs(sum / n - 0.5) < 0.005);

    const counts = new Array(7).fill(0);
    for (let i = 0; i < 70000; i++) counts[rng.int(7)]++;
    for (const c of counts) assert.ok(Math.abs(c - 10000) < 500, `int(7) count ${c}`);

    let m = 0;
    let v = 0;
    const k = 100000;
    for (let i = 0; i < k; i++) {
        const z = rng.normal();
        m += z;
        v += z * z;
    }
    assert.ok(Math.abs(m / k) < 0.02 && Math.abs(v / k - 1) < 0.02);
});

test('Random: the saved state resumes the same sequence', () => {
    const a = new Random('state');
    draw(a, 123);
    const saved = a.getState();
    const next = draw(a, 100);
    const b = new Random('anything');
    b.setState(saved);
    assert.deepEqual(draw(b, 100), next);
    assert.throws(() => b.setState([1, 2, 3]));
});

function run(preset, seed, steps) {
    const w = createWorld(preset, seed);
    for (let t = 0; t < steps; t++) w.step();
    return w;
}

test('the same seed gives the same pool, step for step; another seed does not', () => {
    const a = JSON.stringify(run('random', '42', 600).toJSON());
    const b = JSON.stringify(run('random', '42', 600).toJSON());
    const c = JSON.stringify(run('random', '43', 600).toJSON());
    assert.equal(a, b);
    assert.notEqual(a, c);
});

test('a saved and reloaded pool continues exactly as if it had never stopped', () => {
    for (const preset of ['random', 'barrier', 'race']) {
        const straight = run(preset, 'resume', 900);
        const first = run(preset, 'resume', 450);
        const file = JSON.stringify(first.toJSON());
        const resumed = World.fromJSON(JSON.parse(file));
        assert.equal(JSON.stringify(resumed.toJSON()), file, `${preset}: loading restores the saved state`);
        for (let t = 0; t < 450; t++) resumed.step();
        assert.equal(JSON.stringify(resumed.toJSON()), JSON.stringify(straight.toJSON()), `${preset}: same future`);
    }
    assert.throws(() => World.fromJSON({ format: 'something else' }));
    assert.throws(() => World.fromJSON({ format: 'genepool-pool', version: 99 }));
});
