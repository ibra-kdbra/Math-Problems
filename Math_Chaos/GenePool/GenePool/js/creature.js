// A creature: genome, body plan, swimming body, energy and the bookkeeping the world needs
// (family, goals, mating cooldown). The behaviour itself (sensing, steering, eating, mating) is run by the
// world, which knows the neighbours; this file holds what concerns one creature, including how attractive
// it finds another one.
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
    const { develop, distance, toHex, fromHex } = load('./genome.js');
    const { Body } = load('./body.js');

    // Reference scales for the attractiveness of body length, liveliness, genetic likeness and speed.
    const LONG_BODY = 200;      // total segment length rated 1 by 'long'
    const LIVELY = 0.08;        // mean joint amplitude x angular frequency rated 1 by 'lively'
    const ALIKE = 0.4;          // genome distance rated 0 by 'alike' (unrelated genomes are about 1/3 apart)
    const FAST = 0.3;           // averaged speed (units per step) rated 1 by 'fast'

    // Smallest circular distance between two hues, in degrees (0..180).
    function hueGap(a, b) {
        const d = Math.abs(a - b) % 360;
        return d > 180 ? 360 - d : d;
    }

    function clamp01(x) {
        return x < 0 ? 0 : x > 1 ? 1 : x;
    }

    class Creature {
        constructor(id, genes, x, y, angle, energy, options = {}) {
            this.id = id;
            this.genes = genes;
            this.plan = develop(genes);
            this.body = new Body(this.plan, x, y, angle, options.age || 0, 0);
            this.energy = energy;
            this.generation = options.generation || 0;
            this.parents = options.parents || null;   // [id, id] or null for founders
            this.children = 0;
            this.born = options.born || 0;            // world step of birth
            this.cooldown = 0;                        // steps until it may mate again
            this.goal = null;                         // { kind: 'food' | 'mate', id } or null (wandering)
            this.tumble = 0;                          // turning bias of the current run (run and tumble)
            this.snub = null;                         // { id, until }: a mate that refused it recently
            this.vx = 0;                              // velocity averaged over the last ~150 steps
            this.vy = 0;
            this.cruise = 0;                          // its length: how fast the creature gets anywhere
            this.eaten = 0;                           // food bits eaten
            this.gained = 0;                          // energy gained from food so far
            this.spent = 0;                           // energy used so far
            this.dead = false;
        }

        get age() {
            return this.body.time;
        }

        // Hue of the creature as a whole: the hue of its head segment.
        get hue() {
            return this.plan.colour[0] ? this.plan.hueB : this.plan.hueA;
        }

        // How attractive `other` is to this creature, in [0, 1], by this creature's own preference gene.
        attraction(other) {
            const p = this.plan;
            switch (p.preference) {
                case 'colour': return 1 - hueGap(other.hue, p.preferredHue) / 180;
                case 'long': return clamp01(other.plan.size / LONG_BODY);
                case 'short': return 1 - clamp01(other.plan.size / LONG_BODY);
                case 'lively': return clamp01(other.plan.liveliness / LIVELY);
                case 'alike': return clamp01(1 - distance(this.genes, other.genes) / ALIKE);
                case 'fast': return clamp01(other.cruise / FAST);
                default: return 1;
            }
        }

        // Plain-data snapshot for saving; fromJSON rebuilds an identical creature.
        toJSON() {
            const b = this.body;
            return {
                id: this.id, genes: toHex(this.genes), energy: this.energy, generation: this.generation,
                parents: this.parents, children: this.children, born: this.born, cooldown: this.cooldown,
                goal: this.goal, tumble: this.tumble, snub: this.snub, vx: this.vx, vy: this.vy, cruise: this.cruise,
                eaten: this.eaten, spent: this.spent, gained: this.gained,
                body: { x: b.x, y: b.y, angle: b.angle, px: b.px, py: b.py, spin: b.spin, time: b.time, steer: b.steer, omega: b.omega },
            };
        }

        static fromJSON(data) {
            const s = data.body;
            const c = new Creature(data.id, fromHex(data.genes), s.x, s.y, s.angle, data.energy, {
                age: s.time, generation: data.generation, parents: data.parents, born: data.born,
            });
            // The cached shape depends on (time, steer): rebuild the body with the saved command.
            c.body = new Body(c.plan, s.x, s.y, s.angle, s.time, s.steer);
            Object.assign(c.body, { px: s.px, py: s.py, spin: s.spin, omega: s.omega });
            Object.assign(c, {
                children: data.children, cooldown: data.cooldown, goal: data.goal, tumble: data.tumble, snub: data.snub,
                vx: data.vx, vy: data.vy, cruise: data.cruise, eaten: data.eaten, spent: data.spent, gained: data.gained || 0,
            });
            return c;
        }

        // A creature like `c` (same place, motion, energy and history) with other genes.
        static withGenes(c, genes) {
            const b = c.body;
            const r = new Creature(c.id, genes, b.x, b.y, b.angle, c.energy,
                { age: c.age, generation: c.generation, parents: c.parents, born: c.born });
            r.body = new Body(r.plan, b.x, b.y, b.angle, b.time, b.steer);
            Object.assign(r.body, { px: b.px, py: b.py, spin: b.spin, omega: b.omega });
            for (const key of ['children', 'cooldown', 'goal', 'tumble', 'snub', 'vx', 'vy', 'cruise', 'eaten', 'gained', 'spent']) {
                r[key] = c[key];
            }
            return r;
        }
    }

    return { Creature, hueGap };
});
