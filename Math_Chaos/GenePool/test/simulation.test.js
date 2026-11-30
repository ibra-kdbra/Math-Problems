// Unit tests for the GenePool simulation code. Run from the Math_Chaos/GenePool directory with: node --test
// The browser scripts in GenePool/simulation/ are loaded, in the order index.html uses, into one Node `vm`
// context, which shares top-level declarations between scripts the same way a page does.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SIM = path.join(__dirname, '..', 'GenePool', 'simulation');
const FILES = ['MathConstants', 'Parameters', 'Utility', 'Vector2D', 'Pool', 'Camera', 'FoodBit', 'SwimbotTypes',
    'Genotype', 'Embryology', 'Brain', 'Swimbot', 'Touch', 'ViewTracking', 'FamilyTree', 'PhyloTree', 'Obstacle', 'GenePool'];

function loadSimulation() {
    const context = vm.createContext({ console });
    for (const name of FILES) {
        const file = path.join(SIM, name + '.js');
        vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
    }
    return (expression) => vm.runInContext(expression, context);
}

const sim = loadSimulation();
const Vector2D = sim('Vector2D');
const Genotype = sim('Genotype');
const NUM_GENES = sim('NUM_GENES');

function randomGenotype() {
    const g = new Genotype();
    g.randomize();
    return g;
}

test('Vector2D.normalize: (3, 4) -> (0.6, 0.8); (0, 0) -> (1, 0)', () => {
    const v = new Vector2D();
    v.setXY(3, 4);
    v.normalize();
    assert.ok(Math.abs(v.x - 0.6) < 1e-12 && Math.abs(v.y - 0.8) < 1e-12);
    const z = new Vector2D();
    z.setXY(0, 0);
    z.normalize();
    assert.deepEqual([z.x, z.y], [1, 0]);
});

test('Vector2D.setToRandomLocationInDisk: uniform in the disk (mean squared distance r^2 / 2)', () => {
    sim('gpSeedRandom("disk")');
    const centre = new Vector2D();
    centre.setXY(10, -5);
    const radius = 3;
    const p = new Vector2D();
    let sumSquared = 0;
    const n = 100000;
    for (let i = 0; i < n; i++) {
        p.setToRandomLocationInDisk(centre, radius);
        const d2 = (p.x - 10) ** 2 + (p.y + 5) ** 2;
        assert.ok(d2 <= radius * radius + 1e-9);
        sumSquared += d2;
    }
    assert.ok(Math.abs(sumSquared / n - radius * radius / 2) < 0.05, `mean squared distance ${sumSquared / n}`);
    sim('gpSeedRandom(null)');
});

test('Genotype.setAsOffspring: before mutation every child gene comes from one of the parents', () => {
    sim('gpSeedRandom("offspring")');
    for (let trial = 0; trial < 50; trial++) {
        const mother = randomGenotype();
        const father = randomGenotype();
        const child = new Genotype();
        const mutated = new Set();
        child.mutateGene = (g) => mutated.add(g);  // record mutations instead of applying them
        child.setAsOffspring(mother, father);
        let switches = 0;
        let previous = null;
        for (let g = 0; g < NUM_GENES; g++) {
            const value = child.getGeneValue(g);
            const fromMother = value === mother.getGeneValue(g);
            const fromFather = value === father.getGeneValue(g);
            assert.ok(fromMother || fromFather, `gene ${g} comes from neither parent`);
            const source = fromMother && !fromFather ? 0 : !fromMother && fromFather ? 1 : previous;
            if (previous !== null && source !== previous) switches++;
            previous = source;
        }
        assert.ok(switches < NUM_GENES / 2, 'genes come in runs from one parent (crossover), not gene by gene');
    }
    sim('gpSeedRandom(null)');
});

test('Genotype.mutateGene keeps genes in 0..255 integers', () => {
    sim('gpSeedRandom("mutate")');
    const g = randomGenotype();
    for (let k = 0; k < 10000; k++) {
        const i = k % NUM_GENES;
        g.mutateGene(i);
        const v = g.getGeneValue(i);
        assert.ok(Number.isInteger(v) && v >= 0 && v < 256, `gene ${i} = ${v}`);
    }
    sim('gpSeedRandom(null)');
});

test('gpRandom: the same seed gives the same numbers and genotypes, another seed does not', () => {
    const draw = (seed) => {
        sim(`gpSeedRandom(${JSON.stringify(seed)})`);
        const numbers = Array.from({ length: 5 }, () => sim('gpRandom()'));
        const genes = Array.from(randomGenotype().getGenes());
        return { numbers, genes };
    };
    const a = draw('42');
    const b = draw('42');
    const c = draw('43');
    assert.deepEqual(a, b);
    assert.notDeepEqual(a.genes, c.genes);
    for (const x of a.numbers) assert.ok(x >= 0 && x < 1);
    sim('gpSeedRandom(null)');
});

test('gpRandom: seeded values are uniform on [0, 1)', () => {
    sim('gpSeedRandom(1)');
    const bins = new Array(10).fill(0);
    const n = 100000;
    let sum = 0;
    for (let i = 0; i < n; i++) {
        const x = sim('gpRandom()');
        bins[Math.floor(x * 10)]++;
        sum += x;
    }
    assert.ok(Math.abs(sum / n - 0.5) < 0.01);
    for (const b of bins) assert.ok(Math.abs(b - n / 10) < n / 100, `bin count ${b}`);
    sim('gpSeedRandom(null)');
});

test('gpRandom without a seed falls back to Math.random', () => {
    sim('gpSeedRandom(null)');
    const x = sim('gpRandom()');
    assert.ok(x >= 0 && x < 1);
});
