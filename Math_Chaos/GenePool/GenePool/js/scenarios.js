// Starting pools ("presets"). Each scenario fills a new World with creatures, food regions and walls.
(function (root, factory) {
    'use strict';
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require);
    } else {
        const ns = (root.GenePool = root.GenePool || {});
        Object.assign(ns, factory(() => ns));
    }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (load) {
    'use strict';
    const { World } = load('./world.js');
    const { GENOME_LENGTH, GLOBAL_GENES, SEGMENT_GENES, GENE, SEG, DIET_GENE, PREFERENCES, randomGenome, mutate } = load('./genome.js');

    // A hand-made body: a head, a short trunk and a mirrored pair of two-part legs. Hip and knee swing with
    // the same period but the knee leads by a quarter period, so each leg's stroke is not a time-reversible
    // back-and-forth and pushes the frog head first; the skewed waveform makes the kick quicker than the
    // recovery. In still water it swims about 0.3 units per step.
    function frogGenome() {
        const g = new Uint8Array(GENOME_LENGTH).fill(128);
        g[GENE.SEGMENTS] = 70;          // 4 gene segments (6 with the mirrored twins)
        g[GENE.PERIOD] = 96;            // about 60 steps per stroke
        g[GENE.SKEW] = 200;             // quick kick, slower recovery
        g[GENE.HUE_A] = 70;             // green
        g[GENE.HUE_B] = 50;
        g[GENE.THICKNESS] = 128;
        g[GENE.PREFERENCE] = 0;         // anyone
        g[GENE.CHOOSINESS] = 0;
        g[GENE.STEER_GAIN] = 160;
        g[GENE.LIBIDO] = 120;
        g[GENE.LIGHTNESS] = 110;
        const seg = (i, values) => {
            for (const [key, v] of Object.entries(values)) g[GLOBAL_GENES + i * SEGMENT_GENES + SEG[key]] = v;
        };
        seg(0, { LENGTH: 93, WIDTH: 170, FLAGS: 0 });                                                       // head
        seg(1, { ATTACH: 0, LENGTH: 140, WIDTH: 190, REST: 128, AMP: 10, PHASE: 0, TURN: 200, FLAGS: 0 });   // trunk
        seg(2, { ATTACH: 0, LENGTH: 120, WIDTH: 110, REST: 140, AMP: 200, PHASE: 0, TURN: 150, FLAGS: 200 }); // thighs
        seg(3, { ATTACH: 0, LENGTH: 120, WIDTH: 70, REST: 128, AMP: 200, PHASE: 192, TURN: 128, FLAGS: 201 }); // shins
        return g;
    }

    function withPreference(genes, preference, choosiness) {
        const index = PREFERENCES.indexOf(preference);
        genes[GENE.PREFERENCE] = Math.floor((index + 0.5) * 256 / PREFERENCES.length);
        genes[GENE.CHOOSINESS] = choosiness;
        return genes;
    }

    // Helpers shared by the scenarios.
    function scatter(world, count, area, genesFor) {
        const p = world.params;
        for (let i = 0; i < count; i++) {
            const pos = area(i);
            const genes = genesFor ? genesFor(i) : randomGenome(world.rng);
            world.addCreature(genes, pos.x, pos.y, world.rng.angle(), p.startEnergy,
                { age: Math.floor(world.rng.range(0, 0.3 * p.maxAge)) });
        }
    }

    function inDisk(world, cx, cy, r) {
        return () => {
            const a = world.rng.angle();
            const d = r * Math.sqrt(world.rng.next());
            return { x: cx + d * Math.cos(a), y: cy + d * Math.sin(a) };
        };
    }

    function inBox(world, x0, y0, x1, y1) {
        return () => ({ x: world.rng.range(x0, x1), y: world.rng.range(y0, y1) });
    }

    function variant(world, founder, rate) {
        const genes = founder.slice();
        mutate(genes, rate, world.rng);
        return genes;
    }

    // A random genome whose diet gene is `kind` (0 or 1: the two menus).
    function dietOf(world, kind) {
        const genes = randomGenome(world.rng);
        genes[DIET_GENE] = kind === 0 ? 0 : 255;
        return genes;
    }

    const SCENARIOS = {
        random: {
            label: 'Random',
            about: 'Random creatures all over the pool; food grows everywhere.',
            setup(w) {
                const p = w.params;
                scatter(w, 200, inBox(w, 50, 50, p.width - 50, p.height - 50));
            },
        },
        neighbourhoods: {
            label: 'Neighbourhoods',
            about: 'Six families, each the varied offspring of one random founder, start in their own corner.',
            setup(w) {
                const p = w.params;
                for (let k = 0; k < 6; k++) {
                    const a = (2 * Math.PI * k) / 6;
                    const cx = p.width / 2 + 0.33 * p.width * Math.cos(a);
                    const cy = p.height / 2 + 0.33 * p.height * Math.sin(a);
                    const founder = randomGenome(w.rng);
                    scatter(w, 26, inDisk(w, cx, cy, 220), () => variant(w, founder, 0.06));
                }
            },
        },
        froggies: {
            label: 'Froggies',
            about: 'Every creature is a variant of one frog-like kicker; watch the body plan drift.',
            setup(w) {
                const p = w.params;
                const frog = frogGenome();
                scatter(w, 150, inBox(w, 50, 50, p.width - 50, p.height - 50), () => variant(w, frog, 0.03));
            },
        },
        speciation: {
            label: 'Speciation',
            about: 'Two populations that prefer look-alikes live on two food patches with no food between.',
            setup(w) {
                const p = w.params;
                const third = p.width / 3;
                w.foodRegions = [
                    { x0: 0, y0: 0, x1: third, y1: p.height, weight: 1 },
                    { x0: 2 * third, y0: 0, x1: p.width, y1: p.height, weight: 1 },
                ];
                for (const [x0, x1] of [[50, third - 50], [2 * third + 50, p.width - 50]]) {
                    const founder = withPreference(randomGenome(w.rng), 'alike', 150);
                    scatter(w, 80, inBox(w, x0, 50, x1, p.height - 50), () => variant(w, founder, 0.04));
                }
            },
        },
        race: {
            label: 'Food race',
            about: 'The creatures start on the left, where food grows back slowly; most new food grows on the far right.',
            setup(w) {
                const p = w.params;
                w.scatterFood(Math.floor(0.6 * p.maxFood));
                w.foodRegions = [
                    { x0: 0, y0: 0, x1: 0.25 * p.width, y1: p.height, weight: 0.1 },
                    { x0: 0.5 * p.width, y0: 0, x1: p.width, y1: p.height, weight: 0.9 },
                ];
                scatter(w, 200, inBox(w, 30, 30, 0.25 * p.width, p.height - 30));
            },
        },
        bigbang: {
            label: 'Big bang',
            about: 'All creatures start packed together in the middle of the pool.',
            setup(w) {
                const p = w.params;
                scatter(w, 200, inDisk(w, p.width / 2, p.height / 2, 250));
            },
        },
        barrier: {
            label: 'Genetic barrier',
            about: 'A wall splits the pool in two halves that cannot exchange genes.',
            setup(w) {
                const p = w.params;
                w.walls = [{ x1: p.width / 2, y1: 0, x2: p.width / 2, y2: p.height }];
                scatter(w, 80, inBox(w, 50, 50, p.width / 2 - 50, p.height - 50));
                scatter(w, 80, inBox(w, p.width / 2 + 50, 50, p.width - 50, p.height - 50));
            },
        },
        diets: {
            label: 'Two menus',
            about: 'Two kinds of food grow in two halves of the pool; each creature digests the kind its diet gene suits.',
            setup(w) {
                const p = w.params;
                w.params.foodKinds = 2;
                w.foodRegions = [
                    { x0: 0, y0: 0, x1: p.width / 2, y1: p.height, weight: 1, kind: 0 },
                    { x0: p.width / 2, y0: 0, x1: p.width, y1: p.height, weight: 1, kind: 1 },
                ];
                scatter(w, 100, inBox(w, 50, 50, p.width / 2 - 50, p.height - 50), () => dietOf(w, 0));
                scatter(w, 100, inBox(w, p.width / 2 + 50, 50, p.width - 50, p.height - 50), () => dietOf(w, 1));
            },
        },
        empty: {
            label: 'Empty',
            about: 'Only food; add creatures yourself (button or double-click in the pool).',
            setup() {},
        },
    };

    // The canonical preset name for a name typed or linked by a person: case, spaces, hyphens and the American
    // spelling do not matter ("Food race", "food-race" and "race" are the same preset).
    const ALIASES = { neighborhoods: 'neighbourhoods', foodrace: 'race', geneticbarrier: 'barrier', twomenus: 'diets', menus: 'diets' };
    function resolvePreset(name) {
        if (typeof name !== 'string') return null;
        if (Object.prototype.hasOwnProperty.call(SCENARIOS, name)) return name;
        const key = name.toLowerCase().replace(/[^a-z]/g, '');
        if (Object.prototype.hasOwnProperty.call(SCENARIOS, key)) return key;
        return Object.prototype.hasOwnProperty.call(ALIASES, key) ? ALIASES[key] : null;
    }

    // A new pool from a scenario name, a seed and parameter overrides.
    function createWorld(name, seed, params = {}) {
        const key = resolvePreset(name);
        if (!key) throw new Error(`unknown scenario "${String(name).slice(0, 40)}" (one of: ${Object.keys(SCENARIOS).join(', ')})`);
        const w = new World(seed, params);
        w.scenario = key;
        SCENARIOS[key].setup(w);
        if (w.food.length === 0) w.growFood(Math.floor(0.6 * w.params.maxFood));
        return w;
    }

    return { SCENARIOS, createWorld, resolvePreset, frogGenome };
});
