// Tests of the features around the core: named swimbots and the genome builder, preset names, diets and food
// kinds, lineage and family trees, tracking modes, file validation, user edits and the statistics.
// Run from Math_Chaos/GenePool with: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const JS = path.join(__dirname, '..', 'GenePool', 'js');
const G = require(path.join(JS, 'genome.js'));
const { Body } = require(path.join(JS, 'body.js'));
const { World } = require(path.join(JS, 'world.js'));
const { SCENARIOS, createWorld, resolvePreset } = require(path.join(JS, 'scenarios.js'));
const S = require(path.join(JS, 'swimbots.js'));
const P = require(path.join(JS, 'params.js'));
const V = require(path.join(JS, 'validate.js'));
const T = require(path.join(JS, 'tracking.js'));
const { Lineage } = require(path.join(JS, 'lineage.js'));
const { layoutFamily } = require(path.join(JS, 'familytree.js'));
const { describeGenome } = require(path.join(JS, 'genedoc.js'));
const { CHARTS, historyCsv, niceCeiling } = require(path.join(JS, 'chart.js'));
const { PAGES } = require(path.join(JS, 'info.js'));

function forwardSpeed(genes, steps = 3000) {
    const b = new Body(G.develop(genes), 0, 0, 0);
    let sum = 0;
    let n = 0;
    for (let t = 0; t < steps; t++) {
        b.step(1, 0.25, 0.025);
        if (t >= 1000) {
            sum += (b.px * Math.cos(b.angle) + b.py * Math.sin(b.angle)) / b.mass;
            n++;
        }
    }
    return sum / n;
}

// ----- swimbots and the builder -----

test('the gallery has the eight named swimbots and each of them swims head first', () => {
    assert.deepEqual(S.SWIMBOT_NAMES, ['Darwin', 'Wallace', 'Mendel', 'Turing', 'Margulis', 'Wilson', 'Dawkins', 'Dennett']);
    for (const name of S.SWIMBOT_NAMES) {
        const genes = S.swimbotGenome(name);
        assert.equal(genes.length, G.GENOME_LENGTH);
        const plan = G.develop(genes);
        assert.ok(plan.segments >= 3 && plan.segments <= G.MAX_SEGMENTS, `${name}: ${plan.segments} rods`);
        const v = forwardSpeed(genes);
        assert.ok(v > 0.2, `${name} swims forward at ${v.toFixed(3)} units per step`);
        assert.ok(S.SWIMBOTS[name].about.length > 20);
    }
    assert.throws(() => S.swimbotGenome('Nobody'));
});

test('the genome builder writes genes that decode to the requested values', () => {
    const spec = {
        period: 33, skew: 0.4, hues: [90, 200], lightness: 50, thickness: 1.2, steerGain: 1, libido: 0.6, choosiness: 0.3,
        preference: 'lively', diet: 0.75,
        segments: [
            { length: 20, width: 5 },
            { attach: 'root', length: 12, width: 3, rest: 0.5, amp: 0.6, phase: 0.25, turn: 0.3, mirror: true, colour: 1 },
            { attach: 'chain', length: 15, width: 2.5, rest: -0.4, amp: 0.2, phase: 0.5 },
            { attach: 1, length: 9, width: 4, rest: 0, amp: 0, phase: 0 },
        ],
    };
    const g = S.buildGenome(spec);
    const plan = G.develop(g);
    assert.ok(Math.abs(plan.period - 33) < 0.2);
    assert.ok(Math.abs(plan.skew - 0.4) < 0.004);
    assert.equal(plan.preference, 'lively');
    assert.ok(Math.abs(plan.diet - 0.75) < 0.003);
    assert.equal(plan.segments, 5, 'four gene segments, one of them mirrored');
    assert.ok(Math.abs(plan.length[0] - 20) < 0.1);
    assert.equal(plan.from[1], 0, 'the second rod hangs from the root');
    assert.equal(plan.from[2], 0, 'and so does its mirror twin');
    assert.equal(plan.side[2], -1);
    assert.equal(plan.from[4], 2, 'attach to the end of gene segment 1 (node 2: its first rod)');
    assert.throws(() => S.buildGenome({ segments: [{ length: 10, width: 3 }] }));
});

// ----- presets and parameters -----

test('every previous and current preset name resolves, unknown names do not', () => {
    const names = ['random', 'neighborhoods', 'neighbourhoods', 'froggies', 'Speciation', 'food race', 'Food race', 'foodrace', 'race',
        'big bang', 'bigbang', 'genetic barrier', 'Genetic-Barrier', 'barrier', 'empty', 'diets', 'Two menus'];
    for (const n of names) assert.ok(resolvePreset(n) in SCENARIOS, n);
    assert.equal(resolvePreset('food race'), 'race');
    assert.equal(resolvePreset('Neighborhoods'), 'neighbourhoods');
    for (const bad of ['', '__proto__', 'constructor', 'toString', null, undefined, 42, 'nonexistent']) assert.equal(resolvePreset(bad), null, String(bad));
    assert.equal(createWorld('Genetic barrier', 'x').scenario, 'barrier');
    assert.throws(() => createWorld('__proto__', 'x'), /unknown scenario/);
});

test('parameters: every spec has a default inside its range, and clampParam enforces the range', () => {
    for (const s of P.PARAM_SPECS) {
        const d = P.DEFAULT_PARAMS[s.key];
        assert.ok(d >= s.min && d <= s.max, `${s.key}: default ${d} outside ${s.min}..${s.max}`);
        assert.equal(P.clampParam(s.key, s.max * 10), s.max);
        assert.equal(P.clampParam(s.key, -1e9), s.min);
        assert.equal(P.clampParam(s.key, NaN), d);
    }
    assert.equal(P.clampParam('foodKinds', 2.6), 3);
});

// ----- diets -----

test('digestion: one kind of food is digested fully, several kinds by the diet gene', () => {
    const w = new World('diet', { foodKinds: 1 });
    const g = new Uint8Array(G.GENOME_LENGTH).fill(128);
    g[G.DIET_GENE] = 0;
    const c = w.addCreature(g, 100, 100, 0);
    assert.equal(w.digestion(c, 0), 1);
    w.params.foodKinds = 3;
    assert.equal(w.digestion(c, 0), 1);
    assert.equal(w.digestion(c, 1), 0);
    g[G.DIET_GENE] = 128;
    const m = w.setGenes(c.id, g);
    assert.ok(Math.abs(w.digestion(m, 1) - (1 - Math.abs(128 / 255 - 0.5) * 2)) < 1e-12);
    assert.equal(w.digestion(m, 0), 0, 'a middle diet digests the middle kind, not the ends');
});

test('with several food kinds the energy books still balance and bad food is wasted, not created', () => {
    const w = createWorld('diets', 'menus');
    assert.equal(w.params.foodKinds, 2);
    for (let t = 0; t < 1500; t++) w.step();
    assert.ok(Math.abs(w.energyBalance().error) < 1e-8);
    assert.ok(w.food.some((f) => f.kind === 1) && w.food.some((f) => f.kind === 0));
    const w3 = createWorld('random', 'three', { foodKinds: 3 });
    for (let t = 0; t < 1500; t++) w3.step();
    assert.ok(w3.ledger.wasted > 0, 'half-digestible meals waste energy');
    assert.ok(Math.abs(w3.energyBalance().error) < 1e-8);
});

test('food regions can fix the kind of their food', () => {
    const w = createWorld('diets', 'regions');
    for (const f of w.food) {
        if (f.region >= 0) assert.equal(f.kind, f.region, 'left region kind 0, right region kind 1');
    }
});

// ----- user edits -----

test('setGenes keeps the creature, its motion and energy; randomize and mutate change the genes', () => {
    const w = createWorld('random', 'edit');
    for (let t = 0; t < 200; t++) w.step();
    const c = w.creatures[3];
    const before = { x: c.body.x, y: c.body.y, px: c.body.px, energy: c.energy, id: c.id, age: c.age, parents: c.parents };
    const genes = c.genes.slice();
    genes[G.GENE.PERIOD] = (genes[G.GENE.PERIOD] + 100) % 256;
    const r = w.setGenes(c.id, genes);
    assert.equal(r.id, before.id);
    assert.equal(w.creatureById.get(c.id), r);
    assert.equal(w.creatures[3], r);
    assert.equal(r.body.x, before.x);
    assert.equal(r.body.px, before.px);
    assert.equal(r.energy, before.energy);
    assert.equal(r.age, before.age);
    assert.equal(r.genes[G.GENE.PERIOD], genes[G.GENE.PERIOD]);
    const m = w.mutateCreature(c.id, 0.5);
    assert.notDeepEqual([...m.genes], [...genes]);
    const z = w.randomizeCreature(c.id);
    assert.ok(G.distance(z.genes, m.genes) > 0.1);
    assert.equal(w.randomizeCreature(999999), null);
    assert.ok(Math.abs(w.energyBalance().error) < 1e-9);
    for (let t = 0; t < 100; t++) w.step();
});

test('walls: add, reject tiny ones, remove the nearest', () => {
    const w = new World('walls');
    assert.ok(w.addWall(100, 100, 300, 100));
    assert.equal(w.addWall(10, 10, 11, 11), null);
    assert.ok(w.addWall(500, 100, 500, 400));
    assert.equal(w.removeWallNear(900, 900, 20), false);
    assert.equal(w.removeWallNear(200, 105, 20), true);
    assert.equal(w.walls.length, 1);
    assert.equal(w.walls[0].x1, 500);
    for (let i = 0; i < 600; i++) w.addWall(0, i, 100, i);
    assert.ok(w.walls.length <= 500, 'at most 500 walls');
});

test('a child is born at the genital (the root) of the suitor', () => {
    const w = new World('birth', { foodRate: 0, matureAge: 0, mateCooldown: 0 });
    const genes = S.swimbotGenome('Darwin');
    const a = w.addCreature(genes, 700, 800, 0);
    const b = w.addCreature(genes, 730, 800, 3);
    a.goal = { kind: 'mate', id: b.id };
    b.goal = { kind: 'mate', id: a.id };
    for (const c of [a, b]) c.energy = 150;
    a.body.updateWorld();
    b.body.updateWorld();
    const rootX = a.body.wx[0];
    const rootY = a.body.wy[0];
    const born = [];
    w.court(a, born);
    assert.equal(born.length, 1);
    assert.ok(Math.hypot(born[0].body.x - rootX, born[0].body.y - rootY) < 1e-9);
    assert.deepEqual(born[0].parents, [a.id, b.id]);
});

// ----- lineage and family trees -----

test('the lineage records every creature, with parents, children and death times', () => {
    const w = createWorld('random', 'lineage');
    for (let t = 0; t < 3500; t++) w.step();
    assert.ok(w.counts.births > 10);
    for (const c of w.creatures) {
        const r = w.lineage.get(c.id);
        assert.ok(r, `record of ${c.id}`);
        assert.equal(r.died, null);
        assert.deepEqual(r.parents, c.parents);
        assert.equal(r.generation, c.generation);
    }
    const child = w.creatures.find((c) => c.parents);
    assert.ok(child);
    for (const p of child.parents) assert.ok(w.lineage.get(p).kids.includes(child.id));
    const up = w.lineage.ancestors(child.id, 3);
    assert.equal(up[0][0].id, child.id);
    assert.deepEqual(up[1].map((r) => r && r.id), child.parents);
    const down = w.lineage.descendants(child.parents[0], 2);
    assert.ok(down.length >= 2 && down[1].some((r) => r.id === child.id));
    const dead = [...w.lineage.records.values()].filter((r) => r.died !== null);
    assert.ok(dead.length > 0 && dead.every((r) => r.died >= r.born));
});

test('lineage pruning drops the oldest dead records first and keeps the living', () => {
    const l = new Lineage(5);
    const fake = (id, parents = null) => ({ id, parents, generation: 0, plan: { hueA: 0, hueB: 0, lightness: 50 } });
    for (let i = 1; i <= 8; i++) l.add(fake(i), i);
    for (let i = 1; i <= 6; i++) l.died(i, 10);
    l.prune();
    assert.equal(l.records.size, 5);
    assert.ok(!l.get(1) && !l.get(3) && l.get(4) && l.get(7) && l.get(8));
    assert.ok(l.get(7).died === null);
});

test('a saved lineage keeps the living and their ancestors, and loads back', () => {
    const w = createWorld('random', 'lineage-save');
    for (let t = 0; t < 3500; t++) w.step();
    const json = JSON.parse(JSON.stringify(w.toJSON()));
    assert.ok(json.lineage.length >= w.creatures.length);
    const loaded = World.fromJSON(json);
    for (const c of loaded.creatures) assert.ok(loaded.lineage.get(c.id));
    const child = loaded.creatures.find((c) => c.parents);
    assert.ok(loaded.lineage.ancestors(child.id, 2)[1].some(Boolean));
});

test('family tree layout: self in the middle, parents above, descendants below, links between neighbours', () => {
    const l = new Lineage();
    const fake = (id, parents) => ({ id, parents, generation: 0, plan: { hueA: id * 10, hueB: 0, lightness: 50 } });
    l.add(fake(1, null), 0);
    l.add(fake(2, null), 0);
    l.add(fake(3, [1, 2]), 1);
    l.add(fake(4, [1, 2]), 1);
    l.add(fake(5, [3, 4]), 2);
    l.add(fake(6, [5, 2]), 3);
    const lay = layoutFamily(l, 5);
    const byId = Object.fromEntries(lay.nodes.map((n) => [n.id, n]));
    assert.equal(lay.up, 2);
    assert.equal(byId[5].y, 2);
    assert.ok(byId[3].y === 1 && byId[4].y === 1 && byId[1].y === 0 && byId[2].y === 0);
    assert.ok(byId[6].y === 3, 'the child is below');
    assert.ok(byId[3].x < byId[4].x);
    assert.equal(lay.rows, 4);
    assert.ok(lay.links.length >= 6);
    assert.equal(layoutFamily(l, 99).nodes.length, 0);
});

// ----- tracking -----

test('tracking modes pick the creature that fits the label', () => {
    const w = createWorld('random', 'track');
    for (let t = 0; t < 3500; t++) w.step();
    const best = (key) => w.creatures.reduce((a, c) => (key(c) > key(a) ? c : a));
    assert.equal(T.leader(w, 'fastest').id, best((c) => c.cruise).id);
    assert.equal(T.leader(w, 'oldest').age, Math.max(...w.creatures.map((c) => c.age)));
    assert.equal(T.leader(w, 'parent').children, Math.max(...w.creatures.map((c) => c.children)));
    assert.equal(T.leader(w, 'glutton').eaten, Math.max(...w.creatures.map((c) => c.eaten)));
    const virgin = T.leader(w, 'virgin');
    assert.equal(virgin.children, 0);
    assert.equal(virgin.age, Math.max(...w.creatures.filter((c) => c.children === 0).map((c) => c.age)));
    const efficient = T.leader(w, 'efficient');
    assert.ok(efficient.age >= 500);
    const eff = (c) => c.gained / Math.max(c.spent, 1);
    assert.equal(eff(efficient), Math.max(...w.creatures.filter((c) => c.age >= 500).map(eff)));
    const spot = T.busiest(w);
    assert.ok(spot.count >= 1 && spot.x >= 0 && spot.x <= 1600);
    assert.equal(T.leader(new World('empty'), 'fastest'), null);
    assert.equal(T.busiest(new World('empty')), null);
    const ids = new Set(T.TRACKING_MODES.map((m) => m[0]));
    for (const mode of ['free', 'busiest', 'selected', 'lovers', 'parent', 'efficient', 'virgin', 'glutton']) assert.ok(ids.has(mode), mode);
});

test('mutual love: the closest pair that court each other', () => {
    const w = new World('love', { foodRate: 0 });
    const g = S.swimbotGenome('Darwin');
    const a = w.addCreature(g, 100, 100, 0);
    const b = w.addCreature(g, 200, 100, 0);
    const c = w.addCreature(g, 800, 800, 0);
    const d = w.addCreature(g, 820, 800, 0);
    a.goal = { kind: 'mate', id: b.id };
    b.goal = { kind: 'mate', id: a.id };
    c.goal = { kind: 'mate', id: d.id };
    assert.deepEqual(T.lovers(w).map((x) => x.id).sort(), [a.id, b.id].sort());
    d.goal = { kind: 'mate', id: c.id };
    assert.deepEqual(T.lovers(w).map((x) => x.id).sort(), [c.id, d.id].sort(), 'the closer pair wins');
});

// ----- validation of files -----

function good() {
    const w = createWorld('froggies', 'valid');
    for (let t = 0; t < 120; t++) w.step();
    return JSON.parse(JSON.stringify(w.toJSON()));
}

test('a valid pool file passes and the validated copy holds only known fields', () => {
    const data = good();
    data.extra = { __proto__: { polluted: true } };
    data.creatures[0].unknown = 'x';
    const v = V.validatePool(data);
    assert.equal(v.creatures.length, data.creatures.length);
    assert.equal(v.extra, undefined);
    assert.equal(v.creatures[0].unknown, undefined);
    assert.equal(({}).polluted, undefined);
});

test('a version 1 pool file (no lineage, kinds or collision counter) still loads and runs', () => {
    const data = good();
    data.version = 1;
    delete data.lineage;
    delete data.counts.collisions;
    delete data.ledger.wasted;
    for (const c of data.creatures) delete c.gained;
    data.food = data.food.map((f) => f.slice(0, 5));
    for (const key of ['age', 'diversity', 'preferences']) delete data.history[key];
    const w = World.fromJSON(data);
    assert.equal(w.creatures.length, data.creatures.length);
    for (let t = 0; t < 100; t++) w.step();
    assert.ok(Math.abs(w.energyBalance().error) < 1e-8);
});

test('hostile or damaged pool files are rejected with a message naming the field', () => {
    const cases = [
        ['not an object', 5, /not a GenePool pool file/],
        ['wrong format', { format: 'x', version: 2 }, /not a GenePool pool file/],
        ['wrong version', { ...good(), version: 99 }, /version/],
        ['seed too long', { ...good(), seed: 'x'.repeat(1000) }, /seed/],
        ['time NaN', { ...good(), time: NaN }, /time/],
        ['time text', { ...good(), time: '5' }, /time/],
        ['negative energy', (() => { const d = good(); d.creatures[0].energy = -5; return d; })(), /energy/],
        ['bad genes', (() => { const d = good(); d.creatures[0].genes = 'ff'; return d; })(), /genes/],
        ['too many creatures', (() => { const d = good(); d.creatures = new Array(5001).fill(d.creatures[0]); return d; })(), /at most 5000/],
        ['duplicate ids', (() => { const d = good(); d.creatures[1] = d.creatures[0]; return d; })(), /twice/],
        ['id above nextId', (() => { const d = good(); d.nextId = 1; return d; })(), /nextId/],
        ['wall coordinate', (() => { const d = good(); d.walls = [{ x1: 1e9, y1: 0, x2: 0, y2: 0 }]; return d; })(), /walls/],
        ['goal kind', (() => { const d = good(); d.creatures[0].goal = { kind: 'exec', id: 1 }; return d; })(), /goal/],
        ['rng zero', { ...good(), rng: [0, 0, 0, 0] }, /rng/],
        ['rng float', { ...good(), rng: [1.5, 2, 3, 4] }, /rng/],
        ['huge pool', (() => { const d = good(); d.params.width = 1e12; return d; })(), /width/],
        ['history length', (() => { const d = good(); d.history.food = d.history.food.slice(1); return d; })(), /history/],
        ['food row', (() => { const d = good(); d.food[0] = [1, 2]; return d; })(), /food/],
        ['momentum', (() => { const d = good(); d.creatures[0].body.px = 1e30; return d; })(), /px/],
    ];
    for (const [name, data, pattern] of cases) {
        assert.throws(() => World.fromJSON(data), pattern, name);
    }
});

test('genome files: only the exact format is accepted', () => {
    const genes = G.toHex(S.swimbotGenome('Darwin'));
    assert.equal(V.validateGenome({ format: 'genepool-genome', version: 1, genes, generation: 3 }).generation, 3);
    assert.equal(V.validateGenome({ format: 'genepool-genome', version: 1, genes: genes.toUpperCase() }).genes, genes);
    for (const bad of [null, [], 'x', { format: 'genepool-genome', version: 2, genes }, { format: 'genepool-genome', version: 1, genes: genes.slice(2) },
        { format: 'genepool-genome', version: 1, genes: 'g'.repeat(184) }, { format: 'genepool-genome', version: 1, genes, generation: -1 }]) {
        assert.throws(() => V.validateGenome(bad));
    }
    assert.throws(() => V.parseJson('{ nope'), /not valid JSON/);
    assert.throws(() => V.parseJson('x'.repeat(V.LIMITS.fileBytes + 1)), /larger/);
});

// ----- statistics, documentation helpers -----

test('statistics: new series are recorded, thinned together, and exported as CSV', () => {
    const w = createWorld('random', 'stats');
    for (let t = 0; t < 4000; t++) w.step();
    const h = w.history;
    const n = h.step.length;
    assert.ok(n >= 70);
    for (const key of ['population', 'food', 'energy', 'speed', 'generation', 'segments', 'age', 'diversity']) assert.equal(h[key].length, n, key);
    assert.equal(h.preferences.length, G.PREFERENCES.length);
    for (const series of h.preferences) assert.equal(series.length, n);
    for (let i = 0; i < n; i++) {
        const total = h.preferences.reduce((s, series) => s + series[i], 0);
        assert.equal(total, h.population[i], 'every creature has exactly one preference');
    }
    assert.ok(h.diversity.every((d) => d >= 0 && d <= 1));
    assert.ok(h.diversity.some((d) => d > 0.1));
    for (const key of Object.keys(CHARTS)) assert.ok(CHARTS[key].lines.length >= 1, key);
    const csv = historyCsv(h).trim().split('\n');
    assert.equal(csv.length, n + 1);
    assert.match(csv[0], /^step,population,food,.*prefer_anyone/);
    assert.equal(csv[1].split(',').length, csv[0].split(',').length);
    assert.equal(niceCeiling(0), 1);
    assert.equal(niceCeiling(370), 500);
    // thinning keeps the series aligned
    const long = new World('long');
    for (let i = 0; i < 900; i++) {
        long.time = 50 * (i + 1);
        long.sample();
    }
    assert.ok(long.history.step.length <= 800 && long.history.every >= 100);
    assert.equal(long.history.preferences[0].length, long.history.step.length);
});

test('the gene table describes all 92 genes; unused blocks are marked and the head carries the diet', () => {
    const g = S.swimbotGenome('Wallace');
    const rows = describeGenome(g);
    assert.equal(rows.length, G.GENOME_LENGTH);
    assert.equal(rows.filter((r) => r.group === 'Whole body').length, 12);
    assert.ok(rows.filter((r) => r.used).length < 92 && rows.filter((r) => !r.used).every((r) => r.index >= G.GLOBAL_GENES + 7 * G.SEGMENT_GENES));
    const diet = rows.find((r) => r.index === G.DIET_GENE);
    assert.equal(diet.name, 'diet');
    assert.match(diet.text, /^diet 0\.\d\d$/);
    assert.ok(rows.every((r) => r.help.length > 5 && r.text.length > 0));
    assert.throws(() => describeGenome(new Uint8Array(10)));
});

test('information pages: unique ids, real text, no raw formula markup, balanced tags', () => {
    assert.ok(PAGES.length >= 25);
    assert.equal(new Set(PAGES.map((p) => p.id)).size, PAGES.length);
    for (const p of PAGES) {
        let text = p.html;
        for (let previous = ''; previous !== text; ) {
            previous = text;
            text = text.replace(/<[^>]*>/g, '');
        }
        assert.ok(text.length > 200, `${p.id} is short`);
        assert.ok(!p.html.includes('$') && !/\\\\/.test(p.html), `${p.id} has formula markup`);
        for (const tag of ['p', 'ul', 'ol', 'dl', 'b', 'i', 'li', 'dt', 'dd']) {
            const open = (p.html.match(new RegExp(`<${tag}[ >]`, 'g')) || []).length;
            const close = (p.html.match(new RegExp(`</${tag}>`, 'g')) || []).length;
            assert.equal(open, close, `${p.id}: <${tag}> tags`);
        }
        assert.ok(!/(restored|previously|the old version|earlier version|based on|inspired by)/i.test(p.html), p.id);
    }
});

// ----- small helpers -----

test('the neighbour grid returns every item within range (and reuses its storage between steps)', () => {
    const { Grid } = require(path.join(JS, 'grid.js'));
    const rng = new (require(path.join(JS, 'random.js')).Random)('grid');
    const grid = new Grid(1600, 1600, 80);
    for (let round = 0; round < 3; round++) {
        grid.clear();
        const pts = Array.from({ length: 500 }, (_, i) => ({ i, x: rng.range(-50, 1650), y: rng.range(-50, 1650) }));
        for (const p of pts) grid.insert(p, p.x, p.y);
        for (let q = 0; q < 40; q++) {
            const cx = rng.range(0, 1600);
            const cy = rng.range(0, 1600);
            const r = rng.range(10, 300);
            const found = new Set();
            grid.forEachNear(cx, cy, r, (p) => found.add(p.i));
            for (const p of pts) {
                if (Math.hypot(p.x - cx, p.y - cy) <= r) assert.ok(found.has(p.i), `round ${round}: point ${p.i} within ${r} is missing`);
            }
        }
    }
});

test('the camera keeps the point under the pointer fixed while zooming and clamps the zoom', () => {
    const { Camera } = require(path.join(JS, 'render.js'));
    const cam = new Camera();
    cam.x = 400;
    cam.y = 300;
    cam.zoom = 1.3;
    const before = cam.toWorld(210, 90, 800, 600);
    cam.zoomAt(1.7, 210, 90, 800, 600);
    const after = cam.toWorld(210, 90, 800, 600);
    assert.ok(Math.hypot(before.x - after.x, before.y - after.y) < 1e-9);
    for (let i = 0; i < 40; i++) cam.zoomAt(2, 0, 0, 800, 600);
    assert.ok(cam.zoom <= 8);
    for (let i = 0; i < 80; i++) cam.zoomAt(0.5, 0, 0, 800, 600);
    assert.ok(cam.zoom >= 0.05);
    cam.fit(new World('fit'), 800, 600);
    assert.ok(cam.zoom > 0 && Math.abs(cam.x - 800) < 1e-9);
});

test('a body keeps its cached node positions and boxes in step with its position', () => {
    const b = new Body(G.develop(S.swimbotGenome('Wilson')), 300, 400, 0.7);
    for (let t = 0; t < 50; t++) b.step(1, 0.25, 0.025);
    b.updateWorld();
    b.ensureBoxes();
    const wx = Float64Array.from(b.wx);
    const box = { ...b.box };
    b.shift(13, -7);
    b.updateWorld();
    b.ensureBoxes();
    for (let k = 0; k < wx.length; k++) assert.ok(Math.abs(b.wx[k] - (wx[k] + 13)) < 1e-9);
    assert.ok(Math.abs(b.box.x0 - (box.x0 + 13)) < 1e-9 && Math.abs(b.box.y1 - (box.y1 - 7)) < 1e-9);
    for (let i = 0; i < b.plan.segments; i++) {
        const a = b.plan.from[i];
        const r = 0.5 * b.plan.width[i];
        assert.ok(Math.abs(b.bx0[i] - (Math.min(b.wx[a], b.wx[i + 1]) - r)) < 1e-9);
    }
});
