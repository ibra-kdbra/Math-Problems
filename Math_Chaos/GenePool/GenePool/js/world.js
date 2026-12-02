// The pool: creatures, food, walls, behaviour, reproduction, the energy ledger and statistics.
//
// One call to step() advances the pool by one time unit:
//   1. food grows (foodRate bits per step on average) inside the food regions, each region holding at
//      most its share of maxFood;
//   2. every creature decides now and then what it wants (a mate when it is mature, rested and has more
//      energy than its libido gene asks for, otherwise food, otherwise it wanders), steers towards it
//      (run and tumble plus a genetic homing gain), swims one step (body.js) and pays for it;
//   3. collisions (collision.js): bodies bounce off each other and off the walls, rod against rod;
//   4. every creature eats the food at its mouth that it can digest, and a creature that touches the mate it is
//      courting (the gap between their bodies is at most mateReach) mates if the mate is also ready and finds it
//      attractive enough (each creature rates others by its own preference gene and accepts only ratings at or
//      above its choosiness gene); the child's genome is a crossover of the parents' genomes with mutation, its
//      energy comes from the parents and it is born at the suitor's genital (the root of its body);
//   5. creatures with no energy left or older than maxAge die.
//
// Energy is conserved by bookkeeping: whatever leaves a creature is booked as metabolised (swimming and
// living) or lost at death, so at every step
//     sum(creature energy) + sum(food energy) + metabolised + lostAtDeath + wasted = injected + grown,
// where injected is the energy of creatures put into the pool from outside, grown that of all food and wasted
// the part of a meal that the eater cannot digest.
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
    const { randomGenome, crossover, mutate, distance, PREFERENCES } = load('./genome.js');
    const { Creature } = load('./creature.js');
    const { Grid, segmentsCross } = load('./grid.js');
    const { Collider, bodyGap } = load('./collision.js');
    const { Lineage } = load('./lineage.js');
    const { DEFAULT_PARAMS, LIVE_PARAMS } = load('./params.js');
    const { validatePool, POOL_FORMAT, POOL_VERSION } = load('./validate.js');
    const { leader } = load('./tracking.js');

    const FORMAT = POOL_FORMAT;
    const FORMAT_VERSION = POOL_VERSION;

    const THINK_EVERY = 8;          // steps between decisions
    const STEER_SMOOTHING = 0.08;   // fraction of the gap to the wanted turning command closed per step
    const TUMBLE_CHANCE = 0.05;     // chance per decision of a new turning bias when not getting closer
    const CRUISE_STEPS = 150;       // time constant of the averaged velocity
    const SNUB_STEPS = 600;         // how long a refused suitor leaves that mate alone
    const HISTORY_LIMIT = 800;      // statistics samples kept (older ones are thinned out)
    const MIN_DIGEST = 0.2;         // food that a creature digests less well than this is left alone
    const DIVERSITY_SAMPLE = 40;    // creatures compared pairwise for the diversity statistic

    function wrapAngle(a) {
        a = (a + Math.PI) % (2 * Math.PI);
        if (a < 0) a += 2 * Math.PI;
        return a - Math.PI;
    }

    const HISTORY_KEYS = ['step', 'population', 'food', 'energy', 'speed', 'generation', 'segments', 'age', 'diversity'];

    function emptyHistory(preferenceCount) {
        const h = { every: 50, preferences: Array.from({ length: preferenceCount }, () => []) };
        for (const key of HISTORY_KEYS) h[key] = [];
        return h;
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
            this.foodRegions = [];                   // { x0, y0, x1, y1, weight, kind? }
            this.nextId = 1;
            this.nextFoodId = 1;
            this.foodDue = 0;                        // fractional food bits owed by the food rate
            this.ledger = { injected: 0, grown: 0, metabolised: 0, lostAtDeath: 0, wasted: 0 };
            this.counts = { births: 0, deaths: 0, refusals: 0, collisions: 0 };
            this.history = emptyHistory(PREFERENCES.length);
            this.events = [];                        // births and deaths of the last step, for the user interface
            this.lineage = new Lineage();
            this.collider = new Collider();
            this.eatenThisStep = false;
            this.bodies = [];                        // the creatures' bodies in creature order (collision input)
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
            this.lineage.add(c, this.time);
            if (!options.parents) this.ledger.injected += energy;
            return c;
        }

        addRandomCreature(x, y, options = {}) {
            const genes = options.genes || randomGenome(this.rng);
            const angle = this.rng.angle();
            const age = options.age !== undefined ? options.age : 0;
            return this.addCreature(genes, x, y, angle, this.params.startEnergy, { age, generation: options.generation || 0 });
        }

        // region: index into the food regions whose share of maxFood the bit counts against, or -1.
        // kind: the kind of food (0 .. foodKinds - 1); by default a random one, or the region's own.
        addFood(x, y, region = -1, energy = this.params.foodEnergy, kind = null) {
            const kinds = Math.max(1, Math.round(this.params.foodKinds));
            if (kind === null) {
                const own = region >= 0 && this.foodRegions[region] ? this.foodRegions[region].kind : undefined;
                kind = own !== undefined ? Math.min(own, kinds - 1) : kinds > 1 ? this.rng.int(kinds) : 0;
            }
            const f = { id: this.nextFoodId++, x, y, energy, region, kind, eaten: false };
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

        // ----- user actions on creatures and walls -----

        removeCreature(id) {
            const c = this.creatureById.get(id);
            if (!c) return false;
            this.ledger.lostAtDeath += c.energy;
            c.energy = 0;
            c.dead = true;
            this.creatures = this.creatures.filter((o) => o !== c);
            this.creatureById.delete(id);
            this.lineage.died(id, this.time);
            this.counts.deaths++;
            return true;
        }

        // Give a creature other genes, keeping its place, motion, energy and history.
        setGenes(id, genes) {
            const c = this.creatureById.get(id);
            if (!c) return null;
            const replacement = Creature.withGenes(c, genes);
            this.creatures[this.creatures.indexOf(c)] = replacement;
            this.creatureById.set(id, replacement);
            this.lineage.refresh(replacement);
            return replacement;
        }

        // Replace a creature's genome by a mutated copy (rate 0.1 per gene by default).
        mutateCreature(id, rate = 0.1) {
            const c = this.creatureById.get(id);
            if (!c) return null;
            const genes = c.genes.slice();
            mutate(genes, rate, this.rng);
            return this.setGenes(id, genes);
        }

        // Replace a creature's genome by a random one.
        randomizeCreature(id) {
            return this.creatureById.has(id) ? this.setGenes(id, randomGenome(this.rng)) : null;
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

        // A wall segment drawn by the user (at most 500 walls).
        addWall(x1, y1, x2, y2) {
            if (this.walls.length >= 500 || Math.hypot(x2 - x1, y2 - y1) < 4) return null;
            const w = { x1, y1, x2, y2 };
            this.walls.push(w);
            return w;
        }

        // Remove the wall nearest to (x, y) if it is within `reach`; returns whether one was removed.
        removeWallNear(x, y, reach) {
            let best = -1;
            let bestD = reach;
            this.walls.forEach((w, i) => {
                const dx = w.x2 - w.x1;
                const dy = w.y2 - w.y1;
                const len2 = dx * dx + dy * dy;
                const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - w.x1) * dx + (y - w.y1) * dy) / len2)) : 0;
                const d = Math.hypot(x - (w.x1 + t * dx), y - (w.y1 + t * dy));
                if (d < bestD) {
                    bestD = d;
                    best = i;
                }
            });
            if (best < 0) return false;
            this.walls.splice(best, 1);
            return true;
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

            const creatures = this.creatures;
            const bodies = this.bodies;
            bodies.length = 0;
            for (const c of creatures) {
                if ((this.time + c.id) % THINK_EVERY === 0) this.think(c);
                this.swim(c);
                c.body.updateWorld();
                bodies.push(c.body);
            }

            if (p.collisions) {
                const k = this.collider;
                k.restitution = p.restitution;
                k.friction = p.friction;
                this.counts.collisions += k.solve(bodies, p.width, p.height, this.walls, true).impacts;
            }

            const born = [];
            for (const c of creatures) {
                this.eat(c);
                if (c.goal && c.goal.kind === 'mate') this.court(c, born);
            }

            let dead = false;
            for (const c of creatures) {
                if (c.energy <= 0 || c.age >= p.maxAge) {
                    this.ledger.lostAtDeath += c.energy;
                    c.energy = 0;
                    c.dead = true;
                    dead = true;
                    this.counts.deaths++;
                    this.creatureById.delete(c.id);
                    this.lineage.died(c.id, this.time);
                    this.events.push({ kind: 'death', id: c.id });
                }
            }
            if (dead) this.creatures = creatures.filter((c) => !c.dead);
            for (const c of born) {
                this.creatures.push(c);
                this.creatureById.set(c.id, c);
            }
            if (this.eatenThisStep) {
                this.food = this.food.filter((f) => !f.eaten);
                this.eatenThisStep = false;
            }

            if (this.time % this.history.every === 0) this.sample();
            if (this.time % 500 === 0) this.lineage.prune();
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

        // How much of a food kind this creature digests, in [0, 1]. With one kind of food everything is digested.
        digestion(c, kind) {
            const kinds = this.params.foodKinds;
            if (kinds <= 1) return 1;
            const d = Math.abs(c.plan.diet - kind / (kinds - 1)) * (kinds - 1);
            return d >= 1 ? 0 : 1 - d;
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
                const mx = b.wx[1];
                const my = b.wy[1];
                let best = null;
                let bestD2 = p.sightRadius * p.sightRadius;
                this.foodGrid.forEachNear(mx, my, p.sightRadius, (f) => {
                    if (f.eaten) return;
                    const d2 = (f.x - mx) ** 2 + (f.y - my) ** 2;
                    if (d2 < bestD2 && this.digestion(c, f.kind) >= MIN_DIGEST && this.canSee(c, f.x, f.y)) {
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

        // Keep the centre of mass inside the pool and on its side of every wall (elastic bounces). With
        // collisions on this is only a safety net: the rods meet the walls first.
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
            const mx = c.body.wx[1];
            const my = c.body.wy[1];
            const r2 = p.mouthRadius * p.mouthRadius;
            let meal = null;
            let share = 0;
            this.foodGrid.forEachNear(mx, my, p.mouthRadius, (f) => {
                if (meal || f.eaten || (f.x - mx) ** 2 + (f.y - my) ** 2 > r2) return;
                const d = this.digestion(c, f.kind);
                if (d >= MIN_DIGEST && (this.walls.length === 0 || this.canSee(c, f.x, f.y))) {
                    meal = f;
                    share = d;
                }
            });
            if (!meal) return;
            meal.eaten = true;
            this.eatenThisStep = true;
            this.foodById.delete(meal.id);
            const gained = meal.energy * share;
            c.energy += gained;
            c.gained += gained;
            this.ledger.wasted += meal.energy - gained;
            c.eaten++;
            if (c.goal && c.goal.kind === 'food' && c.goal.id === meal.id) c.goal = null;
        }

        // Do two creatures touch (the gap between their bodies is at most mateReach)?
        touches(a, b) {
            return bodyGap(a.body, b.body, this.params.mateReach) <= this.params.mateReach;
        }

        // Mating happens when the suitor touches its chosen mate.
        court(c, born) {
            const p = this.params;
            const mate = this.creatureById.get(c.goal.id);
            if (!mate || mate.dead) {
                c.goal = null;
                return;
            }
            if (!this.touches(c, mate)) return;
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
            const genital = c.body;
            const child = new Creature(this.nextId++, genes, genital.wx[0], genital.wy[0], this.rng.angle(), p.birthEnergy, {
                generation: Math.max(c.generation, mate.generation) + 1,
                parents: [c.id, mate.id],
                born: this.time,
            });
            born.push(child);
            this.lineage.add(child, this.time);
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
            let age = 0;
            const shares = new Array(PREFERENCES.length).fill(0);
            for (const c of this.creatures) {
                energy += c.energy;
                speed += c.cruise;
                generation += c.generation;
                segments += c.plan.segments;
                age += c.age;
                shares[PREFERENCES.indexOf(c.plan.preference)]++;
            }
            const mean = (x) => (n ? x / n : 0);
            h.step.push(this.time);
            h.population.push(n);
            h.food.push(this.food.length);
            h.energy.push(mean(energy));
            h.speed.push(mean(speed));
            h.generation.push(mean(generation));
            h.segments.push(mean(segments));
            h.age.push(mean(age));
            h.diversity.push(this.diversity());
            shares.forEach((count, k) => h.preferences[k].push(count));
            if (h.step.length > HISTORY_LIMIT) {
                const thin = (a) => a.filter((_, i) => i % 2 === 1);
                for (const key of HISTORY_KEYS) h[key] = thin(h[key]);
                h.preferences = h.preferences.map(thin);
                h.every *= 2;
            }
        }

        // Mean genome distance (0..1) between a fixed-stride sample of the creatures.
        diversity() {
            const n = this.creatures.length;
            if (n < 2) return 0;
            const stride = Math.max(1, Math.floor(n / DIVERSITY_SAMPLE));
            const picked = [];
            for (let i = 0; i < n && picked.length < DIVERSITY_SAMPLE; i += stride) picked.push(this.creatures[i]);
            let sum = 0;
            let pairs = 0;
            for (let i = 0; i < picked.length; i++) {
                for (let j = i + 1; j < picked.length; j++) {
                    sum += distance(picked[i].genes, picked[j].genes);
                    pairs++;
                }
            }
            return pairs ? sum / pairs : 0;
        }

        // Energy stored, used and supplied; `error` is zero up to rounding.
        energyBalance() {
            let creatures = 0;
            for (const c of this.creatures) creatures += c.energy;
            let food = 0;
            for (const f of this.food) food += f.energy;
            const l = this.ledger;
            const supplied = l.injected + l.grown;
            const accounted = creatures + food + l.metabolised + l.lostAtDeath + l.wasted;
            return { creatures, food, ...l, supplied, accounted, error: accounted - supplied };
        }

        // The creature that best fits a label, for the camera's tracking modes.
        leader(kind) {
            return leader(this, kind);
        }

        // ----- saving and loading -----

        toJSON() {
            return {
                format: FORMAT, version: FORMAT_VERSION,
                seed: this.seed, rng: this.rng.getState(), scenario: this.scenario, time: this.time,
                params: this.params, walls: this.walls, foodRegions: this.foodRegions,
                nextId: this.nextId, nextFoodId: this.nextFoodId, foodDue: this.foodDue,
                ledger: this.ledger, counts: this.counts, history: this.history,
                food: this.food.map((f) => [f.id, f.x, f.y, f.energy, f.region, f.kind]),
                creatures: this.creatures.map((c) => c.toJSON()),
                lineage: this.lineage.toJSON(this.creatures.map((c) => c.id)),
            };
        }

        // Rebuild a pool from parsed JSON. The data is validated first (validate.js) and only the validated
        // copy is used, so a damaged or hostile file raises an Error and never reaches the simulation.
        static fromJSON(raw) {
            const data = validatePool(raw);
            const w = new World(data.seed, data.params);
            w.rng.setState(data.rng);
            Object.assign(w, {
                scenario: data.scenario, time: data.time, walls: data.walls, foodRegions: data.foodRegions,
                nextId: data.nextId, nextFoodId: data.nextFoodId, foodDue: data.foodDue,
                ledger: data.ledger, counts: data.counts, history: data.history,
            });
            if (!w.history.preferences) w.history.preferences = Array.from({ length: PREFERENCES.length }, () => []);
            const length = w.history.step.length;
            w.history.preferences = w.history.preferences.map((s) => (s.length === length ? s : new Array(length).fill(0)));
            w.food = data.food.map(([id, x, y, energy, region, kind]) => ({ id, x, y, energy, region, kind, eaten: false }));
            w.creatures = data.creatures.map((d) => Creature.fromJSON(d));
            w.lineage = Lineage.fromRows(data.lineage);
            for (const c of w.creatures) if (!w.lineage.get(c.id)) w.lineage.add(c, c.born);
            w.setupIndexes();
            return w;
        }
    }

    return { World, Grid, DEFAULT_PARAMS, LIVE_PARAMS, FORMAT, FORMAT_VERSION, wrapAngle, segmentsCross };
});
