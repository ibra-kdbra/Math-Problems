// Who is whose child: a record for every creature that has lived (id, parents, birth and death time, colours),
// kept so that the page can draw family trees. The records do not take part in the simulation.
//
// The registry is bounded: when it holds more than `limit` records the oldest dead ones are dropped, so very
// old ancestors of a long run are forgotten (a tree then simply ends there). A saved pool keeps the records of
// the living and of their ancestors up to SAVE_DEPTH generations back.
(function (root, factory) {
    'use strict';
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require);
    } else {
        const ns = (root.GenePool = root.GenePool || {});
        Object.assign(ns, factory(() => ns));
    }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const SAVE_DEPTH = 8;

    class Lineage {
        constructor(limit = 20000) {
            this.limit = limit;
            this.records = new Map();    // id -> { id, parents, born, died, generation, hueA, hueB, lightness, kids }
        }

        add(creature, time) {
            const p = creature.plan;
            const record = {
                id: creature.id, parents: creature.parents, born: time, died: null, generation: creature.generation,
                hueA: p.hueA, hueB: p.hueB, lightness: p.lightness, kids: [],
            };
            this.records.set(creature.id, record);
            if (creature.parents) {
                for (const id of creature.parents) {
                    const parent = this.records.get(id);
                    if (parent && !parent.kids.includes(creature.id)) parent.kids.push(creature.id);
                }
            }
            return record;
        }

        // Record a creature again after its genes changed (colours may differ).
        refresh(creature) {
            const r = this.records.get(creature.id);
            if (!r) return;
            const p = creature.plan;
            r.hueA = p.hueA;
            r.hueB = p.hueB;
            r.lightness = p.lightness;
        }

        died(id, time) {
            const r = this.records.get(id);
            if (r && r.died === null) r.died = time;
        }

        get(id) {
            return this.records.get(id) || null;
        }

        // Drop the oldest dead records beyond the limit (Map order is insertion order, i.e. birth order).
        prune() {
            if (this.records.size <= this.limit) return;
            let extra = this.records.size - this.limit;
            for (const [id, r] of this.records) {
                if (extra <= 0) break;
                if (r.died === null) continue;
                this.records.delete(id);
                extra--;
            }
        }

        // The ancestors of `id` as levels: [[id], [its parents], [grandparents], ...] up to `depth` levels back.
        // Entries are records, or null where the record is gone or the creature is a founder.
        ancestors(id, depth) {
            const levels = [[this.get(id)]];
            for (let d = 1; d <= depth; d++) {
                const row = [];
                for (const r of levels[d - 1]) {
                    if (r && r.parents) {
                        row.push(this.get(r.parents[0]), this.get(r.parents[1]));
                    } else {
                        row.push(null, null);
                    }
                }
                if (row.every((r) => r === null)) break;
                levels.push(row);
            }
            return levels;
        }

        // The descendants of `id` as levels of records, at most `limit` records in all.
        descendants(id, depth, limit = 60) {
            const root = this.get(id);
            if (!root) return [];
            const levels = [[root]];
            let total = 1;
            for (let d = 1; d <= depth && total < limit; d++) {
                const row = [];
                for (const r of levels[d - 1]) {
                    for (const kid of r.kids) {
                        const k = this.get(kid);
                        if (k && total < limit && !row.includes(k)) {
                            row.push(k);
                            total++;
                        }
                    }
                }
                if (!row.length) break;
                levels.push(row);
            }
            return levels;
        }

        // Rows for saving: the living and their ancestors up to SAVE_DEPTH generations back, oldest first.
        toJSON(livingIds) {
            const keep = new Set();
            let frontier = livingIds.slice();
            for (let d = 0; d <= SAVE_DEPTH && frontier.length; d++) {
                const next = [];
                for (const id of frontier) {
                    if (keep.has(id)) continue;
                    const r = this.records.get(id);
                    if (!r) continue;
                    keep.add(id);
                    if (r.parents) next.push(r.parents[0], r.parents[1]);
                }
                frontier = next;
            }
            const rows = [];
            for (const [id, r] of this.records) {
                if (!keep.has(id)) continue;
                rows.push([id, r.parents ? r.parents[0] : null, r.parents ? r.parents[1] : null, r.born, r.died, r.generation,
                    r.hueA, r.hueB, r.lightness]);
            }
            return rows;
        }

        static fromRows(rows, limit) {
            const l = new Lineage(limit);
            for (const r of rows) {
                l.records.set(r.id, { ...r, kids: [] });
            }
            for (const r of l.records.values()) {
                if (!r.parents) continue;
                for (const id of r.parents) {
                    const parent = l.records.get(id);
                    if (parent && !parent.kids.includes(r.id)) parent.kids.push(r.id);
                }
            }
            return l;
        }
    }

    return { Lineage, SAVE_DEPTH };
});
