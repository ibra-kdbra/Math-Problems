// The pool: creatures, food, walls, behaviour, reproduction, the energy ledger and statistics.
//
// One call to step() advances the pool by one time unit:
//   1. food grows (foodRate bits per step on average) inside the food regions, each region holding at
//      most its share of maxFood;
//   2. every creature decides now and then what it wants (a mate when it is mature, rested and has more
//      energy than its libido gene asks for, otherwise food, otherwise it wanders), steers towards it
//      (run and tumble plus a genetic homing gain), swims one step (body.js), pays for it and eats food
//      that is at its mouth;
//   3. a creature that touches the mate it is courting (their bounding circles overlap) mates if the mate is
//      also ready and finds it attractive enough (each creature rates others by its own preference gene and
//      accepts only ratings at or above its choosiness gene); the child's genome is a crossover of the
//      parents' genomes with mutation, and its energy comes from the parents;
//   4. creatures with no energy left or older than maxAge die.
//
// Energy is conserved by bookkeeping: whatever leaves a creature is booked as metabolised (swimming and
// living) or lost at death, so at every step
//     sum(creature energy) + sum(food energy) + metabolised + lostAtDeath = injected + grown,
// where injected is the energy of creatures put into the pool from outside and grown that of all food.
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
    const { Random } = load('./random.js');
    const { randomGenome, crossover, mutate } = load('./genome.js');
    const { Creature } = load('./creature.js');

    const FORMAT = 'genepool-pool';
    const FORMAT_VERSION = 1;

    const DEFAULT_PARAMS = Object.freeze({
        width: 1600,           // pool size in world units
        height: 1600,
        foodRate: 0.2,         // food bits per step, on average
        foodEnergy: 40,        // energy in one food bit
        maxFood: 800,
        mutationRate: 0.02,    // chance that a gene mutates at birth
        maxPopulation: 400,
        startEnergy: 100,      // energy of a creature put into the pool
        birthEnergy: 60,       // energy of a newborn, half from each parent
        fullEnergy: 150,       // a creature with this much energy no longer eats
        maxAge: 24000,         // steps
        matureAge: 1000,
        mateCooldown: 1000,
        sightRadius: 320,
        mouthRadius: 16,
        basalCost: 0.01,       // energy per step per 1000 units of mass
        swimCost: 0.0002,      // energy per unit of work done against the water
        normalDrag: 0.25,      // k_n: sideways drag per unit length
        tangentDrag: 0.025,    // k_t: lengthwise drag per unit length
    });

    // The parameters the user interface may change while a pool runs.
    const LIVE_PARAMS = ['foodRate', 'foodEnergy', 'maxFood', 'mutationRate', 'maxPopulation'];

    const THINK_EVERY = 8;          // steps between decisions
    const STEER_SMOOTHING = 0.08;   // fraction of the gap to the wanted turning command closed per step
    const TUMBLE_CHANCE = 0.05;     // chance per decision of a new turning bias when not getting closer
    const CRUISE_STEPS = 150;       // time constant of the averaged velocity
    const SNUB_STEPS = 600;         // how long a refused suitor leaves that mate alone
    const HISTORY_LIMIT = 800;      // statistics samples kept (older ones are thinned out)

    function wrapAngle(a) {
        a = (a + Math.PI) % (2 * Math.PI);
        if (a < 0) a += 2 * Math.PI;
        return a - Math.PI;
    }

    // Uniform buckets for neighbour queries, rebuilt every step.
    class Grid {
        constructor(width, height, cell) {
            this.cell = cell;
            this.cols = Math.ceil(width / cell) + 1;
            this.rows = Math.ceil(height / cell) + 1;
            this.cells = Array.from({ length: this.cols * this.rows }, () => []);
        }

        clear() {
            for (const c of this.cells) c.length = 0;
        }

        column(x) {
            return Math.min(this.cols - 1, Math.max(0, Math.floor(x / this.cell)));
        }

        row(y) {
            return Math.min(this.rows - 1, Math.max(0, Math.floor(y / this.cell)));
        }

        insert(item, x, y) {
            this.cells[this.row(y) * this.cols + this.column(x)].push(item);
        }

        forEachNear(x, y, r, visit) {
            const c0 = this.column(x - r);
            const c1 = this.column(x + r);
            const r0 = this.row(y - r);
            const r1 = this.row(y + r);
            for (let row = r0; row <= r1; row++) {
                for (let col = c0; col <= c1; col++) {
                    for (const item of this.cells[row * this.cols + col]) visit(item);
                }
            }
        }
    }

    // Do the segments p0-p1 and q0-q1 cross?
    function segmentsCross(p0x, p0y, p1x, p1y, q0x, q0y, q1x, q1y) {
        const d1x = p1x - p0x;
        const d1y = p1y - p0y;
        const d2x = q1x - q0x;
        const d2y = q1y - q0y;
        const den = d1x * d2y - d1y * d2x;
        if (den === 0) return false;
        const ex = q0x - p0x;
        const ey = q0y - p0y;
        const s = (ex * d2y - ey * d2x) / den;
        const t = (ex * d1y - ey * d1x) / den;
        return s >= 0 && s <= 1 && t >= 0 && t <= 1;
    }

    function emptyHistory() {
        return { every: 50, step: [], population: [], food: [], energy: [], speed: [], generation: [], segments: [] };
    }

    class World {
        constructor(seed, params = {}) {
            this.seed = String(seed);
            this.rng = new Random(this.seed);
            this.params = { ...DEFAULT_PARAMS, ...params };
            this.scenario = 'empty';
            this.time = 0;
            this.creatures = [];
            this.food = [];
            this.walls = [];                         // { x1, y1, x2, y2 }
            this.foodRegions = [];                   // { x0, y0, x1, y1, weight }
            this.nextId = 1;
            this.nextFoodId = 1;
            this.foodDue = 0;                        // fractional food bits owed by the food rate
            this.ledger = { injected: 0, grown: 0, metabolised: 0, lostAtDeath: 0 };
            this.counts = { births: 0, deaths: 0, refusals: 0 };
            this.history = emptyHistory();
            this.events = [];                        // births and deaths of the last step, for the user interface
            this.setupIndexes();
        }

        setupIndexes() {
            const p = this.params;
            this.creatureById = new Map(this.creatures.map((c) => [c.id, c]));
            this.foodById = new Map(this.food.map((f) => [f.id, f]));
            this.foodGrid = new Grid(p.width, p.height, 80);
            this.creatureGrid = new Grid(p.width, p.height, 160);
        }

        // ----- populating the pool -----

        addCreature(genes, x, y, angle, energy = this.params.startEnergy, options = {}) {
            const c = new Creature(this.nextId++, genes, x, y, angle, energy, { born: this.time, ...options });
            this.creatures.push(c);
            this.creatureById.set(c.id, c);
            if (!options.parents) this.ledger.injected += energy;
            return c;
        }

        addRandomCreature(x, y, options = {}) {
            const genes = options.genes || randomGenome(this.rng);
            const angle = this.rng.angle();
            const age = options.age !== undefined ? options.age : 0;
            return this.addCreature(genes, x, y, angle, this.params.startEnergy, { age });
        }

        // region: index into the food regions whose share of maxFood the bit counts against, or -1.
        addFood(x, y, region = -1, energy = this.params.foodEnergy) {
            const f = { id: this.nextFoodId++, x, y, energy, region, eaten: false };
            this.food.push(f);
            this.foodById.set(f.id, f);
            this.ledger.grown += energy;
            return f;
        }

        // Where food grows: the scenario's regions, or the whole pool.
        regions() {
            return this.foodRegions.length ? this.foodRegions
                : [{ x0: 0, y0: 0, x1: this.params.width, y1: this.params.height, weight: 1 }];
        }

        // Grow up to `count` food bits. Each bit picks a region with probability proportional to its weight
        // and grows only while that region holds fewer than its share (by weight) of maxFood.
        growFood(count) {
            if (count <= 0) return;
            const regions = this.regions();
            let total = 0;
            for (const r of regions) total += r.weight;
            const held = new Array(regions.length).fill(0);
            for (const f of this.food) if (f.region >= 0 && f.region < regions.length) held[f.region]++;
            for (let i = 0; i < count; i++) {
                let pick = this.rng.next() * total;
                let k = regions.length - 1;
                for (let j = 0; j < regions.length; j++) {
                    pick -= regions[j].weight;
                    if (pick < 0) {
                        k = j;
                        break;
                    }
                }
                const r = regions[k];
                if (held[k] >= this.params.maxFood * r.weight / total) continue;
                held[k]++;
                this.addFood(this.rng.range(r.x0, r.x1), this.rng.range(r.y0, r.y1), k);
            }
        }

        // Food spread over the whole pool once, outside the regions' shares (it does not grow back).
        scatterFood(count) {
            for (let i = 0; i < count; i++) {
                this.addFood(this.rng.range(0, this.params.width), this.rng.range(0, this.params.height));
            }
        }

        // ----- user actions on one creature -----

        removeCreature(id) {
            const c = this.creatureById.get(id);
            if (!c) return false;
            this.ledger.lostAtDeath += c.energy;
            c.energy = 0;
            this.creatures = this.creatures.filter((o) => o !== c);
            this.creatureById.delete(id);
            this.counts.deaths++;
            return true;
        }

        // Replace a creature's genome by a mutated copy (rate 0.1 per gene), keeping its place and energy.
        mutateCreature(id, rate = 0.1) {
            const c = this.creatureById.get(id);
            if (!c) return null;
            const genes = c.genes.slice();
            mutate(genes, rate, this.rng);
            const replacement = new Creature(c.id, genes, c.body.x, c.body.y, c.body.angle, c.energy,
                { age: c.age, generation: c.generation, parents: c.parents, born: c.born });
            for (const key of ['children', 'cooldown', 'goal', 'tumble', 'snub', 'vx', 'vy', 'cruise', 'eaten', 'spent']) {
                replacement[key] = c[key];
            }
            this.creatures[this.creatures.indexOf(c)] = replacement;
            this.creatureById.set(id, replacement);
            return replacement;
        }

        // Put a copy of a creature (same genes, fresh start energy) next to it.
        cloneCreature(id) {
            const c = this.creatureById.get(id);
            if (!c) return null;
            const r = c.body.radius + 20;
            const a = this.rng.angle();
            return this.addCreature(c.genes.slice(), this.clampX(c.body.x + r * Math.cos(a)),
                this.clampY(c.body.y + r * Math.sin(a)), this.rng.angle(), this.params.startEnergy,
                { generation: c.generation });
        }

        clampX(x) {
            return Math.min(this.params.width - 5, Math.max(5, x));
        }

        clampY(y) {
            return Math.min(this.params.height - 5, Math.max(5, y));
        }

        // ----- the simulation step -----

        step() {
            const p = this.params;
            this.time++;
            this.events.length = 0;

            this.foodDue += p.foodRate;
            const due = Math.floor(this.foodDue);
            this.foodDue -= due;
            this.growFood(due);

            this.foodGrid.clear();
            for (const f of this.food) this.foodGrid.insert(f, f.x, f.y);
            this.creatureGrid.clear();
            for (const c of this.creatures) this.creatureGrid.insert(c, c.body.x, c.body.y);

            const born = [];
            for (const c of this.creatures) {
                if ((this.time + c.id) % THINK_EVERY === 0) this.think(c);
                this.swim(c);
                this.eat(c);
                if (c.goal && c.goal.kind === 'mate') this.court(c, born);
            }

            let dead = false;
            for (const c of this.creatures) {
                if (c.energy <= 0 || c.age >= p.maxAge) {
                    this.ledger.lostAtDeath += c.energy;
                    c.energy = 0;
                    c.dead = true;
                    dead = true;
                    this.counts.deaths++;
                    this.creatureById.delete(c.id);
                    this.events.push({ kind: 'death', id: c.id });
                }
            }
            if (dead) this.creatures = this.creatures.filter((c) => !c.dead);
            for (const c of born) {
                this.creatures.push(c);
                this.creatureById.set(c.id, c);
            }
            if (this.food.some((f) => f.eaten)) this.food = this.food.filter((f) => !f.eaten);

            if (this.time % this.history.every === 0) this.sample();
        }

        ready(c) {
            const p = this.params;
            return c.age >= p.matureAge && c.cooldown === 0 && c.energy >= 0.5 * p.birthEnergy + 10
                && c.energy >= c.plan.libido * p.fullEnergy;
        }

        canSee(c, x, y) {
            for (const w of this.walls) {
                if (segmentsCross(c.body.x, c.body.y, x, y, w.x1, w.y1, w.x2, w.y2)) return false;
            }
            return true;
        }

        // Choose what to go after.
        think(c) {
            const p = this.params;
            const b = c.body;
            c.goal = null;
            if (c.snub && c.snub.until <= this.time) c.snub = null;
            if (this.ready(c)) {
                let best = null;
                let bestScore = 0;
                this.creatureGrid.forEachNear(b.x, b.y, p.sightRadius, (o) => {
                    if (o === c || o.dead || !this.ready(o) || (c.snub && c.snub.id === o.id)) return;
                    const d = Math.hypot(o.body.x - b.x, o.body.y - b.y);
                    if (d > p.sightRadius) return;
                    const appeal = c.attraction(o);
                    if (appeal < c.plan.choosiness) return;
                    const score = appeal / (1 + d / 100);
                    if (score > bestScore && this.canSee(c, o.body.x, o.body.y)) {
                        best = o;
                        bestScore = score;
                    }
                });
                if (best) {
                    c.goal = { kind: 'mate', id: best.id };
                    // A free mate that likes the suitor too swims towards it.
                    const courting = best.goal && best.goal.kind === 'mate';
                    if (!courting && best.attraction(c) >= best.plan.choosiness) best.goal = { kind: 'mate', id: c.id };
                }
            }
            if (!c.goal && c.energy < p.fullEnergy) {
                const mouth = b.node(1);
                let best = null;
                let bestD2 = p.sightRadius * p.sightRadius;
                this.foodGrid.forEachNear(mouth.x, mouth.y, p.sightRadius, (f) => {
                    if (f.eaten) return;
                    const d2 = (f.x - mouth.x) ** 2 + (f.y - mouth.y) ** 2;
                    if (d2 < bestD2 && this.canSee(c, f.x, f.y)) {
                        best = f;
                        bestD2 = d2;
                    }
                });
                if (best) c.goal = { kind: 'food', id: best.id };
            }

            // Run and tumble: keep the current turning bias while the averaged velocity takes the creature
            // closer to its goal (or while it wanders), and now and then draw a new one when it does not.
            // This finds targets whatever the body plan, even for creatures that swim tail first; the
            // steering gene adds direct homing on top of it.
            const target = this.goalPosition(c);
            const receding = target && c.vx * (target.x - b.x) + c.vy * (target.y - b.y) <= 0;
            if ((receding || !target) && this.rng.chance(TUMBLE_CHANCE)) c.tumble = this.rng.range(-1, 1);
        }

        goalPosition(c) {
            const g = c.goal;
            if (!g) return null;
            if (g.kind === 'food') {
                const f = this.foodById.get(g.id);
                return f && !f.eaten ? f : null;
            }
            if (g.kind === 'mate') {
                const o = this.creatureById.get(g.id);
                return o && !o.dead ? o.body : null;
            }
            return null;
        }

        swim(c) {
            const p = this.params;
            const b = c.body;
            let command = c.tumble;
            const target = this.goalPosition(c);
            if (target) command += c.plan.steerGain * wrapAngle(Math.atan2(target.y - b.y, target.x - b.x) - b.angle);
            command = Math.max(-1, Math.min(1, command));
            b.steer += (command - b.steer) * STEER_SMOOTHING;

            const x0 = b.x;
            const y0 = b.y;
            const dissipated = b.step(1, p.normalDrag, p.tangentDrag);
            this.confine(b, x0, y0);

            // Pay for living (proportional to mass) and for the work done against the water.
            const cost = Math.min(c.energy, p.basalCost * b.mass / 1000 + p.swimCost * dissipated);
            c.energy -= cost;
            c.spent += cost;
            this.ledger.metabolised += cost;

            const k = 1 / CRUISE_STEPS;
            c.vx += (b.px / b.mass - c.vx) * k;
            c.vy += (b.py / b.mass - c.vy) * k;
            c.cruise = Math.hypot(c.vx, c.vy);
            if (c.cooldown > 0) c.cooldown--;
        }

        // Keep the centre of mass inside the pool and on its side of every wall (elastic bounces).
        confine(b, x0, y0) {
            const p = this.params;
            const m = 5;
            if (b.x < m) { b.x = m; if (b.px < 0) b.bounce(1, 0); }
            if (b.x > p.width - m) { b.x = p.width - m; if (b.px > 0) b.bounce(1, 0); }
            if (b.y < m) { b.y = m; if (b.py < 0) b.bounce(0, 1); }
            if (b.y > p.height - m) { b.y = p.height - m; if (b.py > 0) b.bounce(0, 1); }
            for (const w of this.walls) {
                if (segmentsCross(x0, y0, b.x, b.y, w.x1, w.y1, w.x2, w.y2)) {
                    const len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
                    b.x = x0;
                    b.y = y0;
                    b.bounce(-(w.y2 - w.y1) / len, (w.x2 - w.x1) / len);
                }
            }
        }

        eat(c) {
            const p = this.params;
            if (c.energy >= p.fullEnergy) return;
            const mouth = c.body.node(1);
            const r2 = p.mouthRadius * p.mouthRadius;
            let meal = null;
            this.foodGrid.forEachNear(mouth.x, mouth.y, p.mouthRadius, (f) => {
                if (!meal && !f.eaten && (f.x - mouth.x) ** 2 + (f.y - mouth.y) ** 2 <= r2
                    && (this.walls.length === 0 || this.canSee(c, f.x, f.y))) meal = f;
            });
            if (!meal) return;
            meal.eaten = true;
            this.foodById.delete(meal.id);
            c.energy += meal.energy;
            c.eaten++;
            if (c.goal && c.goal.kind === 'food' && c.goal.id === meal.id) c.goal = null;
        }

        // Mating happens when the suitor touches its chosen mate (their bounding circles overlap).
        court(c, born) {
            const p = this.params;
            const mate = this.creatureById.get(c.goal.id);
            if (!mate || mate.dead) {
                c.goal = null;
                return;
            }
            const reach = c.body.radius + mate.body.radius;
            if ((c.body.x - mate.body.x) ** 2 + (c.body.y - mate.body.y) ** 2 > reach * reach) return;
            if (!this.ready(c)) {
                c.goal = null;
                return;
            }
            if (!this.ready(mate) || mate.attraction(c) < mate.plan.choosiness) {
                c.snub = { id: mate.id, until: this.time + SNUB_STEPS };
                c.goal = null;
                this.counts.refusals++;
                return;
            }
            if (this.creatures.length + born.length >= p.maxPopulation) return;

            const genes = crossover(c.genes, mate.genes, this.rng);
            mutate(genes, p.mutationRate, this.rng);
            const share = p.birthEnergy / 2;
            c.energy -= share;
            mate.energy -= share;
            const child = new Creature(this.nextId++, genes, 0.5 * (c.body.x + mate.body.x),
                0.5 * (c.body.y + mate.body.y), this.rng.angle(), p.birthEnergy, {
                    generation: Math.max(c.generation, mate.generation) + 1,
                    parents: [c.id, mate.id],
                    born: this.time,
                });
            born.push(child);
            for (const parent of [c, mate]) {
                parent.children++;
                parent.cooldown = p.mateCooldown;
                if (parent.goal && parent.goal.kind === 'mate') parent.goal = null;
            }
            this.counts.births++;
            this.events.push({ kind: 'birth', id: child.id, parents: [c.id, mate.id] });
        }

        // ----- statistics -----

        sample() {
            const h = this.history;
            const n = this.creatures.length;
            let energy = 0;
            let speed = 0;
            let generation = 0;
            let segments = 0;
            for (const c of this.creatures) {
                energy += c.energy;
                speed += c.cruise;
                generation += c.generation;
                segments += c.plan.segments;
            }
            const mean = (x) => (n ? x / n : 0);
            h.step.push(this.time);
            h.population.push(n);
            h.food.push(this.food.length);
            h.energy.push(mean(energy));
            h.speed.push(mean(speed));
            h.generation.push(mean(generation));
            h.segments.push(mean(segments));
            if (h.step.length > HISTORY_LIMIT) {
                for (const key of Object.keys(h)) {
                    if (Array.isArray(h[key])) h[key] = h[key].filter((_, i) => i % 2 === 1);
                }
                h.every *= 2;
            }
        }

        // Energy stored, used and supplied; `error` is zero up to rounding.
        energyBalance() {
            let creatures = 0;
            for (const c of this.creatures) creatures += c.energy;
            let food = 0;
            for (const f of this.food) food += f.energy;
            const l = this.ledger;
            const supplied = l.injected + l.grown;
            const accounted = creatures + food + l.metabolised + l.lostAtDeath;
            return { creatures, food, ...l, supplied, accounted, error: accounted - supplied };
        }

        // The creature that best fits a label, for the camera's tracking modes.
        leader(kind) {
            let best = null;
            let bestValue = -Infinity;
            for (const c of this.creatures) {
                const value = kind === 'fastest' ? c.cruise : kind === 'oldest' ? c.age
                    : kind === 'parent' ? c.children : kind === 'glutton' ? c.eaten : -c.id;
                if (value > bestValue) {
                    best = c;
                    bestValue = value;
                }
            }
            return best;
        }

        // ----- saving and loading -----

        toJSON() {
            return {
                format: FORMAT, version: FORMAT_VERSION,
                seed: this.seed, rng: this.rng.getState(), scenario: this.scenario, time: this.time,
                params: this.params, walls: this.walls, foodRegions: this.foodRegions,
                nextId: this.nextId, nextFoodId: this.nextFoodId, foodDue: this.foodDue,
                ledger: this.ledger, counts: this.counts, history: this.history,
                food: this.food.map((f) => [f.id, f.x, f.y, f.energy, f.region]),
                creatures: this.creatures.map((c) => c.toJSON()),
            };
        }

        static fromJSON(data) {
            if (!data || data.format !== FORMAT) throw new Error('not a GenePool pool file');
            if (data.version !== FORMAT_VERSION) throw new Error(`unsupported pool file version ${data.version}`);
            const w = new World(data.seed, data.params);
            w.rng.setState(data.rng);
            Object.assign(w, {
                scenario: data.scenario, time: data.time, walls: data.walls, foodRegions: data.foodRegions,
                nextId: data.nextId, nextFoodId: data.nextFoodId, foodDue: data.foodDue,
                ledger: { ...data.ledger }, counts: { ...data.counts }, history: data.history,
            });
            w.food = data.food.map(([id, x, y, energy, region]) => ({ id, x, y, energy, region, eaten: false }));
            w.creatures = data.creatures.map((d) => Creature.fromJSON(d));
            w.setupIndexes();
            return w;
        }
    }

    return { World, Grid, DEFAULT_PARAMS, LIVE_PARAMS, FORMAT, FORMAT_VERSION, wrapAngle, segmentsCross };
});
