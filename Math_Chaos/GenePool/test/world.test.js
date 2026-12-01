// Pool tests: energy accounting, reproduction, food growth, walls, mate preference and the presets.
// Run from Math_Chaos/GenePool with: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const JS = path.join(__dirname, '..', 'GenePool', 'js');
const G = require(path.join(JS, 'genome.js'));
const { World, DEFAULT_PARAMS } = require(path.join(JS, 'world.js'));
const { SCENARIOS, createWorld } = require(path.join(JS, 'scenarios.js'));
const { Random } = require(path.join(JS, 'random.js'));

// Short lives and quick maturity, so that births and deaths happen within a short test.
const BUSY = { maxAge: 2500, matureAge: 200, mateCooldown: 150 };

function assertBalanced(world, label) {
    const b = world.energyBalance();
    assert.ok(Math.abs(b.error) <= 1e-9 * b.supplied, `${label}: energy off by ${b.error} of ${b.supplied}`);
}

test('energy is conserved: creatures + food + metabolised + lost at death = injected + grown', () => {
    const w = createWorld('random', 'ledger', BUSY);
    assertBalanced(w, 'start');
    for (let t = 1; t <= 4000; t++) {
        w.step();
        if (t % 250 === 0) assertBalanced(w, `step ${t}`);
    }
    assert.ok(w.counts.births > 50 && w.counts.deaths > 50, `births ${w.counts.births}, deaths ${w.counts.deaths}`);
    assert.ok(w.ledger.metabolised > 0 && w.ledger.lostAtDeath > 0);
    for (const c of w.creatures) assert.ok(c.energy >= 0 && c.spent >= 0);
});

test('user actions keep the energy books balanced', () => {
    const w = createWorld('random', 'actions');
    w.step();
    const [a, b, c] = w.creatures;
    w.cloneCreature(a.id);
    w.mutateCreature(b.id);
    w.removeCreature(c.id);
    w.addRandomCreature(500, 500);
    w.addFood(10, 10);
    assertBalanced(w, 'after the actions');
    for (let t = 0; t < 200; t++) w.step();
    assertBalanced(w, 'later');
});

test('newborns: genes from the parents (no mutation), birth energy from the parents, one generation deeper', () => {
    const w = createWorld('random', 'family', { ...BUSY, mutationRate: 0 });
    const genesOf = new Map();
    const generationOf = new Map();
    let checked = 0;
    for (let t = 0; t < 3000; t++) {
        for (const c of w.creatures) {
            genesOf.set(c.id, c.genes);
            generationOf.set(c.id, c.generation);
        }
        const before = w.energyBalance();
        w.step();
        for (const e of w.events) {
            if (e.kind !== 'birth') continue;
            const child = w.creatureById.get(e.id);
            const [ma, pa] = e.parents.map((id) => genesOf.get(id));
            for (let i = 0; i < G.GENOME_LENGTH; i++) assert.ok(child.genes[i] === ma[i] || child.genes[i] === pa[i]);
            assert.equal(child.energy, w.params.birthEnergy);
            assert.equal(child.generation, 1 + Math.max(...e.parents.map((id) => generationOf.get(id))));
            assert.deepEqual(child.parents, e.parents);
            checked++;
        }
        // Births move energy from parents to the child; the injected total never changes.
        assert.equal(w.energyBalance().injected, before.injected);
    }
    assert.ok(checked > 20, `${checked} births checked`);
});

test('mating needs two ready creatures that touch and accept each other', () => {
    function couple(energyB) {
        const w = new World('couple', { matureAge: 0 });
        const genes = G.randomGenome(new Random('pair'));
        genes[G.GENE.PREFERENCE] = 0;          // anyone
        genes[G.GENE.CHOOSINESS] = 0;
        genes[G.GENE.LIBIDO] = 0;              // ready whenever there is enough energy for a child
        w.addCreature(genes.slice(), 800, 800, 0, 100);
        w.addCreature(genes.slice(), 805, 800, 1, energyB);
        for (let t = 0; t < 40; t++) w.step();
        return w;
    }
    const w = couple(100);
    assert.equal(w.counts.births, 1, 'one child, then both rest');
    assert.equal(w.creatures.length, 3);
    assert.ok(w.creatures.slice(0, 2).every((c) => c.cooldown > 0 && c.children === 1));
    assertBalanced(w, 'couple');
    // A partner without enough energy for its half of the child is not ready.
    assert.equal(couple(0.5 * DEFAULT_PARAMS.birthEnergy).counts.births, 0);
});

test('the population cap limits births', () => {
    const w = createWorld('random', 'cap', { ...BUSY, maxPopulation: 210 });
    let peak = 0;
    for (let t = 0; t < 2000; t++) {
        w.step();
        peak = Math.max(peak, w.creatures.length);
    }
    assert.ok(w.counts.births > 0);
    assert.ok(peak <= 210, `peak population ${peak}`);
});

test('food grows at the food rate and each region holds at most its share of maxFood', () => {
    const w = new World('food', { foodRate: 0.35, maxFood: 10000 });
    for (let t = 0; t < 1000; t++) w.step();
    assert.ok(Math.abs(w.food.length - 350) <= 1, `${w.food.length} food bits after 1000 steps at 0.35 per step`);
    assertBalanced(w, 'food only');

    const r = createWorld('race', 'regions', { maxFood: 300, foodRate: 1 });
    for (let t = 0; t < 2000; t++) r.step();
    const held = [0, 0];
    for (const f of r.food) if (f.region >= 0) held[f.region]++;
    assert.ok(held[0] <= 0.1 * 300 && held[1] <= 0.9 * 300, `held ${held}`);
    const [left, right] = r.foodRegions;
    for (const f of r.food) {
        if (f.region < 0) continue;
        const box = f.region === 0 ? left : right;
        assert.ok(f.x >= box.x0 && f.x <= box.x1 && f.y >= box.y0 && f.y <= box.y1);
    }
});

test('a wall keeps creatures, and so their genes, on their own side', () => {
    const w = createWorld('barrier', 'wall', BUSY);
    const middle = w.params.width / 2;
    const side = new Map();
    const record = () => {
        for (const c of w.creatures) {
            const s = c.body.x < middle ? 'L' : 'R';
            if (side.has(c.id)) assert.equal(s, side.get(c.id), `creature ${c.id} crossed the wall`);
            else side.set(c.id, s);
        }
    };
    record();
    for (let t = 0; t < 3000; t++) {
        w.step();
        for (const e of w.events) {
            if (e.kind === 'birth') assert.equal(side.get(e.parents[0]), side.get(e.parents[1]), 'parents from both sides');
        }
        record();
    }
    assert.ok(w.counts.births > 0);
});

test('mate preference: ratings lie in [0, 1]; look-alikes and the preferred colour rate 1', () => {
    const w = createWorld('random', 'taste');
    const cs = w.creatures;
    for (const a of cs.slice(0, 40)) for (const b of cs.slice(0, 40)) {
        const v = a.attraction(b);
        assert.ok(v >= 0 && v <= 1, `${a.plan.preference}: ${v}`);
    }
    const genes = cs[0].genes.slice();
    const ratingBy = (preference) => {
        const g = genes.slice();
        g[G.GENE.PREFERENCE] = Math.floor((G.PREFERENCES.indexOf(preference) + 0.5) * 256 / G.PREFERENCES.length);
        g[G.GENE.PREFERRED_HUE] = g[g[G.GLOBAL_GENES + G.SEG.FLAGS] & 1 ? G.GENE.HUE_B : G.GENE.HUE_A];
        const chooser = w.addCreature(g, 100, 100, 0);
        const twin = w.addCreature(g.slice(), 120, 100, 0);
        return chooser.attraction(twin);
    };
    assert.equal(ratingBy('anyone'), 1);
    assert.equal(ratingBy('alike'), 1);
    assert.equal(ratingBy('colour'), 1);
});

test('every preset builds a balanced pool that runs', () => {
    for (const name of Object.keys(SCENARIOS)) {
        const w = createWorld(name, 'preset');
        assert.equal(w.scenario, name);
        if (name === 'empty') assert.equal(w.creatures.length, 0);
        else assert.ok(w.creatures.length >= 100, `${name}: ${w.creatures.length} creatures`);
        for (let t = 0; t < 150; t++) w.step();
        assertBalanced(w, name);
        for (const c of w.creatures) {
            assert.ok(c.body.x >= 0 && c.body.x <= w.params.width && c.body.y >= 0 && c.body.y <= w.params.height);
        }
    }
    assert.throws(() => createWorld('nonsense', 1));
});
