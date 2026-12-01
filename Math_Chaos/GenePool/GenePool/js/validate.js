// Validation of files read from outside (saved pools and genomes).
//
// A file is untrusted input. Nothing in it is used as it stands: every field the program reads is checked for
// type, finiteness and range, counts are limited, and the result is a freshly built object that holds only the
// known fields (so unknown keys, including "__proto__", are dropped and cannot reach the simulation). Errors
// say which field is wrong. Nothing is evaluated.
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
    const { GENOME_LENGTH } = load('./genome.js');
    const { DEFAULT_PARAMS, SPEC_BY_KEY, SIZE_LIMITS, clampParam } = load('./params.js');

    const POOL_FORMAT = 'genepool-pool';
    const GENOME_FORMAT = 'genepool-genome';
    const POOL_VERSION = 2;                 // version 1 files (no lineage, food kinds or collision counter) still load
    const GENOME_VERSION = 1;

    const LIMITS = Object.freeze({
        fileBytes: 32 * 1024 * 1024,        // largest file the page reads
        creatures: 5000,
        food: 50000,
        walls: 500,
        regions: 64,
        history: 4000,
        lineage: 60000,
        seed: 200,
        coordinate: 1e6,
        momentum: 1e7,
    });
    const HEX = /^[0-9a-fA-F]+$/;

    function fail(path, message) {
        throw new Error(`${path}: ${message}`);
    }

    function isObject(v) {
        return v !== null && typeof v === 'object' && !Array.isArray(v);
    }

    function num(v, path, lo = -Infinity, hi = Infinity) {
        if (typeof v !== 'number' || !Number.isFinite(v)) fail(path, 'must be a finite number');
        if (v < lo || v > hi) fail(path, `must be between ${lo} and ${hi}`);
        return v;
    }

    function int(v, path, lo = 0, hi = Number.MAX_SAFE_INTEGER) {
        num(v, path, lo, hi);
        if (!Number.isInteger(v)) fail(path, 'must be an integer');
        return v;
    }

    function list(v, path, max) {
        if (!Array.isArray(v)) fail(path, 'must be a list');
        if (v.length > max) fail(path, `has ${v.length} entries, at most ${max} are accepted`);
        return v;
    }

    function genesHex(v, path) {
        if (typeof v !== 'string' || v.length !== 2 * GENOME_LENGTH || !HEX.test(v)) {
            fail(path, `must be ${2 * GENOME_LENGTH} hexadecimal digits`);
        }
        return v.toLowerCase();
    }

    // { format: 'genepool-genome', version: 1, genes: <hex>, generation?: n }
    function validateGenome(data) {
        if (!isObject(data) || data.format !== GENOME_FORMAT) fail('file', 'not a GenePool genome file');
        if (data.version !== GENOME_VERSION) fail('version', `unsupported genome file version ${String(data.version).slice(0, 20)}`);
        return {
            genes: genesHex(data.genes, 'genes'),
            generation: data.generation === undefined ? 0 : int(data.generation, 'generation', 0, 1e6),
        };
    }

    function validateGoal(g, path) {
        if (g === null) return null;
        if (!isObject(g) || (g.kind !== 'food' && g.kind !== 'mate')) fail(path, 'must be null or {kind: "food" | "mate", id}');
        return { kind: g.kind, id: int(g.id, `${path}.id`, 1) };
    }

    function validateCreature(d, path, version) {
        if (!isObject(d)) fail(path, 'must be an object');
        if (!isObject(d.body)) fail(`${path}.body`, 'must be an object');
        const b = d.body;
        const parents = d.parents === null || d.parents === undefined ? null
            : list(d.parents, `${path}.parents`, 2).map((id, i) => int(id, `${path}.parents[${i}]`, 1));
        if (parents && parents.length !== 2) fail(`${path}.parents`, 'must have two ids or be null');
        let snub = null;
        if (d.snub !== null && d.snub !== undefined) {
            if (!isObject(d.snub)) fail(`${path}.snub`, 'must be null or {id, until}');
            snub = { id: int(d.snub.id, `${path}.snub.id`, 1), until: num(d.snub.until, `${path}.snub.until`, 0, 1e12) };
        }
        return {
            id: int(d.id, `${path}.id`, 1),
            genes: genesHex(d.genes, `${path}.genes`),
            energy: num(d.energy, `${path}.energy`, 0, 1e6),
            generation: int(d.generation, `${path}.generation`, 0, 1e6),
            parents,
            children: int(d.children, `${path}.children`, 0, 1e6),
            born: int(d.born, `${path}.born`, 0, 1e12),
            cooldown: num(d.cooldown, `${path}.cooldown`, 0, 1e6),
            goal: validateGoal(d.goal === undefined ? null : d.goal, `${path}.goal`),
            tumble: num(d.tumble, `${path}.tumble`, -1, 1),
            snub,
            vx: num(d.vx, `${path}.vx`, -100, 100),
            vy: num(d.vy, `${path}.vy`, -100, 100),
            cruise: num(d.cruise, `${path}.cruise`, 0, 200),
            eaten: int(d.eaten, `${path}.eaten`, 0, 1e9),
            spent: num(d.spent, `${path}.spent`, 0, 1e12),
            gained: version >= 2 ? num(d.gained, `${path}.gained`, 0, 1e12) : 0,
            body: {
                x: num(b.x, `${path}.body.x`, -LIMITS.coordinate, LIMITS.coordinate),
                y: num(b.y, `${path}.body.y`, -LIMITS.coordinate, LIMITS.coordinate),
                angle: num(b.angle, `${path}.body.angle`, -1e6, 1e6),
                px: num(b.px, `${path}.body.px`, -LIMITS.momentum, LIMITS.momentum),
                py: num(b.py, `${path}.body.py`, -LIMITS.momentum, LIMITS.momentum),
                spin: num(b.spin, `${path}.body.spin`, -1e10, 1e10),
                time: num(b.time, `${path}.body.time`, 0, 1e12),
                steer: num(b.steer, `${path}.body.steer`, -1, 1),
                omega: num(b.omega, `${path}.body.omega`, -100, 100),
            },
        };
    }

    function validateParams(p) {
        if (!isObject(p)) fail('params', 'must be an object');
        const out = { ...DEFAULT_PARAMS };
        for (const key of Object.keys(DEFAULT_PARAMS)) {
            if (p[key] === undefined) continue;
            num(p[key], `params.${key}`);
            if (key === 'width' || key === 'height') out[key] = num(p[key], `params.${key}`, SIZE_LIMITS.min, SIZE_LIMITS.max);
            else if (SPEC_BY_KEY[key]) out[key] = clampParam(key, p[key]);
            else out[key] = p[key];
        }
        return out;
    }

    function validateHistory(h) {
        if (!isObject(h)) fail('history', 'must be an object');
        const keys = ['step', 'population', 'food', 'energy', 'speed', 'generation', 'segments', 'age', 'diversity'];
        const out = { every: int(h.every, 'history.every', 1, 1e9) };
        if (h.preferences !== undefined) {
            if (!Array.isArray(h.preferences) || h.preferences.length > 16) fail('history.preferences', 'must be a list of series');
            out.preferences = h.preferences.map((series, k) => list(series, `history.preferences[${k}]`, LIMITS.history)
                .map((v, i) => num(v, `history.preferences[${k}][${i}]`, 0, 1e9)));
        }
        let length = -1;
        for (const key of keys) {
            const values = h[key] === undefined && key !== 'step' ? null : list(h[key], `history.${key}`, LIMITS.history);
            if (values === null) {
                out[key] = null;
                continue;
            }
            out[key] = values.map((v, i) => num(v, `history.${key}[${i}]`, -1e12, 1e12));
            if (length >= 0 && out[key].length !== length) fail(`history.${key}`, 'has a different length than the other series');
            length = out[key].length;
        }
        for (const key of keys) {
            if (out[key] === null) out[key] = new Array(length).fill(0);
        }
        return out;
    }

    function validateLineage(rows) {
        if (rows === undefined) return [];
        return list(rows, 'lineage', LIMITS.lineage).map((r, i) => {
            const path = `lineage[${i}]`;
            if (!Array.isArray(r) || r.length !== 9) fail(path, 'must be [id, parent, parent, born, died, generation, hueA, hueB, lightness]');
            return {
                id: int(r[0], `${path}[0]`, 1),
                parents: r[1] === null ? null : [int(r[1], `${path}[1]`, 1), int(r[2], `${path}[2]`, 1)],
                born: int(r[3], `${path}[3]`, 0, 1e12),
                died: r[4] === null ? null : int(r[4], `${path}[4]`, 0, 1e12),
                generation: int(r[5], `${path}[5]`, 0, 1e6),
                hueA: num(r[6], `${path}[6]`, 0, 360),
                hueB: num(r[7], `${path}[7]`, 0, 360),
                lightness: num(r[8], `${path}[8]`, 0, 100),
            };
        });
    }

    // A whole saved pool. Returns a clean copy of the data World.fromJSON reads.
    function validatePool(data) {
        if (!isObject(data) || data.format !== POOL_FORMAT) fail('file', 'not a GenePool pool file');
        if (data.version !== 1 && data.version !== POOL_VERSION) fail('version', `unsupported pool file version ${String(data.version).slice(0, 20)}`);
        const version = data.version;
        if (typeof data.seed !== 'string' || data.seed.length > LIMITS.seed) fail('seed', `must be text of at most ${LIMITS.seed} characters`);
        if (typeof data.scenario !== 'string' || data.scenario.length > 40) fail('scenario', 'must be a short text');
        const params = validateParams(data.params);
        const w = params.width;
        const h = params.height;
        const inside = (v, path, max) => num(v, path, -0.5 * max, 1.5 * max);

        if (!Array.isArray(data.rng) || data.rng.length !== 4) fail('rng', 'must be four integers');
        const rng = data.rng.map((v, i) => int(v, `rng[${i}]`, 0, 4294967295));
        if (rng.every((v) => v === 0)) fail('rng', 'the generator state must not be all zero');

        const walls = list(data.walls, 'walls', LIMITS.walls).map((x, i) => {
            if (!isObject(x)) fail(`walls[${i}]`, 'must be an object');
            return {
                x1: inside(x.x1, `walls[${i}].x1`, w), y1: inside(x.y1, `walls[${i}].y1`, h),
                x2: inside(x.x2, `walls[${i}].x2`, w), y2: inside(x.y2, `walls[${i}].y2`, h),
            };
        });
        const foodRegions = list(data.foodRegions, 'foodRegions', LIMITS.regions).map((r, i) => {
            if (!isObject(r)) fail(`foodRegions[${i}]`, 'must be an object');
            const region = {
                x0: inside(r.x0, `foodRegions[${i}].x0`, w), y0: inside(r.y0, `foodRegions[${i}].y0`, h),
                x1: inside(r.x1, `foodRegions[${i}].x1`, w), y1: inside(r.y1, `foodRegions[${i}].y1`, h),
                weight: num(r.weight, `foodRegions[${i}].weight`, 1e-6, 1e6),
            };
            if (r.kind !== undefined && r.kind !== null) region.kind = int(r.kind, `foodRegions[${i}].kind`, 0, 3);
            return region;
        });

        if (!isObject(data.ledger)) fail('ledger', 'must be an object');
        const ledger = {
            injected: num(data.ledger.injected, 'ledger.injected', 0, 1e15),
            grown: num(data.ledger.grown, 'ledger.grown', 0, 1e15),
            metabolised: num(data.ledger.metabolised, 'ledger.metabolised', 0, 1e15),
            lostAtDeath: num(data.ledger.lostAtDeath, 'ledger.lostAtDeath', 0, 1e15),
            wasted: data.ledger.wasted === undefined ? 0 : num(data.ledger.wasted, 'ledger.wasted', 0, 1e15),
        };
        if (!isObject(data.counts)) fail('counts', 'must be an object');
        const counts = {
            births: int(data.counts.births, 'counts.births', 0, 1e12),
            deaths: int(data.counts.deaths, 'counts.deaths', 0, 1e12),
            refusals: int(data.counts.refusals, 'counts.refusals', 0, 1e12),
            collisions: data.counts.collisions === undefined ? 0 : int(data.counts.collisions, 'counts.collisions', 0, 1e15),
        };

        const creatures = list(data.creatures, 'creatures', LIMITS.creatures).map((d, i) => validateCreature(d, `creatures[${i}]`, version));
        const ids = new Set();
        for (const c of creatures) {
            if (ids.has(c.id)) fail('creatures', `id ${c.id} appears twice`);
            ids.add(c.id);
        }
        const nextId = int(data.nextId, 'nextId', 1, 1e12);
        if (creatures.some((c) => c.id >= nextId)) fail('nextId', 'must be larger than every creature id');

        const food = list(data.food, 'food', LIMITS.food).map((f, i) => {
            if (!Array.isArray(f) || f.length < 5 || f.length > 6) fail(`food[${i}]`, 'must be [id, x, y, energy, region, kind]');
            return [int(f[0], `food[${i}][0]`, 1), inside(f[1], `food[${i}][1]`, w), inside(f[2], `food[${i}][2]`, h),
                num(f[3], `food[${i}][3]`, 0, 1e6), int(f[4], `food[${i}][4]`, -1, LIMITS.regions),
                f.length === 6 ? int(f[5], `food[${i}][5]`, 0, 3) : 0];
        });
        const nextFoodId = int(data.nextFoodId, 'nextFoodId', 1, 1e12);
        if (food.some((f) => f[0] >= nextFoodId)) fail('nextFoodId', 'must be larger than every food id');

        return {
            version, seed: data.seed, scenario: data.scenario, rng, time: int(data.time, 'time', 0, 1e12), params, walls, foodRegions,
            nextId, nextFoodId, foodDue: num(data.foodDue, 'foodDue', 0, 1e6), ledger, counts,
            history: validateHistory(data.history), food, creatures, lineage: validateLineage(data.lineage),
        };
    }

    // Read JSON text from a file of a known size; refuses oversized and non-JSON input.
    function parseJson(text, name = 'file') {
        if (typeof text !== 'string') fail(name, 'is not text');
        if (text.length > LIMITS.fileBytes) fail(name, `is larger than ${LIMITS.fileBytes >> 20} MB`);
        try {
            return JSON.parse(text);
        } catch {
            return fail(name, 'is not valid JSON');
        }
    }

    return {
        validatePool, validateGenome, parseJson, LIMITS, POOL_FORMAT, GENOME_FORMAT, POOL_VERSION, GENOME_VERSION,
    };
});
