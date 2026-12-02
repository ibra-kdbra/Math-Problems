// Genome tests: random genomes, crossover, mutation, the genome metric, hex encoding and development.
// Run from Math_Chaos/GenePool with: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const JS = path.join(__dirname, '..', 'GenePool', 'js');
const { Random } = require(path.join(JS, 'random.js'));
const G = require(path.join(JS, 'genome.js'));

const { GENOME_LENGTH, MAX_SEGMENTS, PREFERENCES } = G;

// Two genomes that differ at every locus, so the origin of every child gene is unambiguous.
function oppositeParents(rng) {
    const a = G.randomGenome(rng);
    const b = a.map((g) => (g + 128) % 256);
    return [a, b];
}

test('random genomes are GENOME_LENGTH bytes and repeat with the seed', () => {
    const a = G.randomGenome(new Random('genes'));
    const b = G.randomGenome(new Random('genes'));
    assert.equal(a.length, GENOME_LENGTH);
    assert.ok(a.every((g) => Number.isInteger(g) && g >= 0 && g <= 255));
    assert.deepEqual(a, b);
    assert.notDeepEqual(a, G.randomGenome(new Random('other')));
});

test('crossover: every child gene comes from one parent at the same locus', () => {
    const rng = new Random('crossover');
    for (let trial = 0; trial < 200; trial++) {
        const [a, b] = oppositeParents(rng);
        const child = G.crossover(a, b, rng);
        for (let i = 0; i < GENOME_LENGTH; i++) assert.ok(child[i] === a[i] || child[i] === b[i], `locus ${i}`);
    }
    const same = G.randomGenome(rng);
    assert.deepEqual(G.crossover(same, same, rng), same);
});

test('crossover: genes come in runs, switching parent with the given probability per locus', () => {
    const rng = new Random('runs');
    const rate = 1 / 12;
    let switches = 0;
    let fromA = 0;
    const trials = 2000;
    for (let trial = 0; trial < trials; trial++) {
        const [a, b] = oppositeParents(rng);
        const child = G.crossover(a, b, rng, rate);
        for (let i = 0; i < GENOME_LENGTH; i++) {
            if (child[i] === a[i]) fromA++;
            if (i > 0 && (child[i] === a[i]) !== (child[i - 1] === a[i - 1])) switches++;
        }
    }
    const expected = trials * (GENOME_LENGTH - 1) * rate;
    assert.ok(Math.abs(switches - expected) < 0.05 * expected, `${switches} switches, expected about ${expected}`);
    const share = fromA / (trials * GENOME_LENGTH);
    assert.ok(Math.abs(share - 0.5) < 0.02, `share from the first parent ${share}`);
});

test('mutation: rate 0 changes nothing; genes stay bytes; about rate x length genes change', () => {
    const rng = new Random('mutation');
    const g = G.randomGenome(rng);
    const copy = g.slice();
    assert.equal(G.mutate(g, 0, rng), 0);
    assert.deepEqual(g, copy);

    const rate = 0.1;
    let changed = 0;
    let bigJumps = 0;
    const trials = 3000;
    for (let t = 0; t < trials; t++) {
        const before = G.randomGenome(rng);
        const after = before.slice();
        const n = G.mutate(after, rate, rng);
        let diff = 0;
        for (let i = 0; i < GENOME_LENGTH; i++) {
            assert.ok(Number.isInteger(after[i]) && after[i] >= 0 && after[i] <= 255);
            if (after[i] !== before[i]) diff++;
            if (Math.abs(after[i] - before[i]) > 16) bigJumps++;
        }
        assert.equal(n, diff, 'mutate() returns the number of genes it changed');
        changed += diff;
    }
    const fraction = changed / (trials * GENOME_LENGTH);
    // A mutated gene keeps its value only when a step is clamped at 0 or 255 or a fresh byte repeats it.
    assert.ok(Math.abs(fraction - rate) < 0.005, `changed fraction ${fraction}`);
    // Half the mutations are steps of at most 16, half fresh bytes (which jump more than 16 about 7/8 of the time).
    const bigShare = bigJumps / changed;
    assert.ok(bigShare > 0.38 && bigShare < 0.5, `share of large jumps ${bigShare}`);
});

test('distance is a metric on genomes scaled to [0, 1]', () => {
    const rng = new Random('metric');
    const zeros = new Uint8Array(GENOME_LENGTH);
    const full = new Uint8Array(GENOME_LENGTH).fill(255);
    assert.equal(G.distance(zeros, full), 1);
    for (let t = 0; t < 300; t++) {
        const [a, b, c] = [G.randomGenome(rng), G.randomGenome(rng), G.randomGenome(rng)];
        assert.equal(G.distance(a, a), 0);
        assert.equal(G.distance(a, b), G.distance(b, a));
        assert.ok(G.distance(a, c) <= G.distance(a, b) + G.distance(b, c) + 1e-15);
    }
});

test('hex encoding round-trips and rejects malformed text', () => {
    const g = G.randomGenome(new Random('hex'));
    const text = G.toHex(g);
    assert.equal(text.length, 2 * GENOME_LENGTH);
    assert.deepEqual(G.fromHex(text), g);
    assert.throws(() => G.fromHex(text.slice(2)));
    assert.throws(() => G.fromHex(text.slice(0, -2) + 'zz'));
});

test('development gives a valid tree of rods for any genome', () => {
    const rng = new Random('develop');
    for (let t = 0; t < 1000; t++) {
        const genes = G.randomGenome(rng);
        const plan = G.develop(genes);
        assert.deepEqual(G.develop(genes), plan, 'development is deterministic');
        assert.ok(plan.segments >= 2 && plan.segments <= MAX_SEGMENTS);
        assert.equal(plan.from[0], 0);
        assert.equal(plan.ref[0], -1);
        let mass = 0;
        for (let i = 0; i < plan.segments; i++) {
            // Segment i ends at node i + 1, so it can only hang from a node that already exists.
            assert.ok(plan.from[i] >= 0 && plan.from[i] <= i, `segment ${i} hangs from node ${plan.from[i]}`);
            assert.equal(plan.ref[i], plan.from[i] === 0 ? -1 : plan.from[i] - 1);
            assert.ok(plan.length[i] >= 6 && plan.length[i] <= 28);
            assert.ok(plan.width[i] > 0 && plan.mass[i] > 0 && plan.rodInertia[i] > 0);
            assert.ok(Math.abs(plan.side[i]) === 1);
            mass += plan.mass[i];
        }
        assert.ok(Math.abs(plan.totalMass - mass) < 1e-9);
        const within = (x, lo, hi) => x >= lo - 1e-12 && x <= hi + 1e-12;
        assert.ok(within(plan.period, 16, 80));
        assert.ok(within(plan.skew, -0.8, 0.8));
        assert.ok(PREFERENCES.includes(plan.preference));
        assert.ok(within(plan.choosiness, 0, 0.7));
        assert.ok(within(plan.libido, 0.3, 0.9));
    }
});

test('development: chains grow behind the head; a mirror flag adds a twin on the mirror-image node', () => {
    const g = new Uint8Array(GENOME_LENGTH).fill(0);
    g[G.GENE.SEGMENTS] = 70;                        // 4 gene segments
    const block = (i, key, v) => { g[G.GLOBAL_GENES + i * G.SEGMENT_GENES + G.SEG[key]] = v; };
    block(1, 'ATTACH', 0);                          // chain: hangs from the root, behind the head
    block(2, 'ATTACH', 0);                          // chain: hangs from the end of segment 1
    block(2, 'FLAGS', 255);                         // mirrored
    block(3, 'ATTACH', 0);                          // chain: continues segment 2, mirrored too
    block(3, 'FLAGS', 255);
    const plan = G.develop(g);
    assert.equal(plan.segments, 6);
    assert.deepEqual(Array.from(plan.from), [0, 0, 2, 2, 3, 4]);
    assert.deepEqual(Array.from(plan.side), [1, 1, 1, -1, 1, -1]);
    // The second leg segment of the twin hangs from the twin's end (node 4), not the original's (node 3).
    assert.equal(plan.ref[5], 3);
});
