// Which creature (or place) the camera follows in each tracking mode. Pure functions of the pool.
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

    // Modes in the order of the Camera menu: [value, label, help].
    const TRACKING_MODES = Object.freeze([
        ['free', 'free', 'Drag, wheel and arrow keys move the view.'],
        ['busiest', 'autotracking: the busiest group', 'Follows the place where most creatures are.'],
        ['selected', 'the selected creature', 'Follows the creature you clicked.'],
        ['lovers', 'mutual love', 'Follows two creatures that are courting each other and about to mate.'],
        ['parent', 'the most prolific parent', 'Follows the creature with the most children.'],
        ['efficient', 'the most efficient', 'Follows the creature that gathers the most energy for the energy it spends.'],
        ['virgin', 'the oldest virgin', 'Follows the oldest creature that has not had children.'],
        ['glutton', 'the glutton', 'Follows the creature that has eaten the most food.'],
        ['fastest', 'the fastest swimmer', 'Follows the creature with the highest averaged speed.'],
        ['oldest', 'the oldest', 'Follows the oldest creature.'],
    ]);

    const EFFICIENT_MIN_AGE = 500;     // younger creatures have too little history to rate
    const BUSY_CELL = 200;             // size of the squares in which the busiest group is searched

    // The creature that best fits a label, or null.
    function leader(world, kind) {
        let best = null;
        let bestValue = -Infinity;
        for (const c of world.creatures) {
            let value;
            switch (kind) {
                case 'fastest': value = c.cruise; break;
                case 'oldest': value = c.age; break;
                case 'parent': value = c.children; break;
                case 'glutton': value = c.eaten; break;
                case 'virgin': value = c.children === 0 ? c.age : -Infinity; break;
                case 'efficient': value = c.age >= EFFICIENT_MIN_AGE ? c.gained / Math.max(c.spent, 1) : -Infinity; break;
                default: value = -c.id;
            }
            if (value > bestValue) {
                best = c;
                bestValue = value;
            }
        }
        return bestValue === -Infinity ? null : best;
    }

    // A pair of creatures that court each other (each has the other as its goal): the closest such pair, as
    // [a, b], or null.
    function lovers(world) {
        let best = null;
        let bestD2 = Infinity;
        for (const c of world.creatures) {
            const g = c.goal;
            if (!g || g.kind !== 'mate' || g.id < c.id) continue;
            const o = world.creatureById.get(g.id);
            if (!o || !o.goal || o.goal.kind !== 'mate' || o.goal.id !== c.id) continue;
            const d2 = (o.body.x - c.body.x) ** 2 + (o.body.y - c.body.y) ** 2;
            if (d2 < bestD2) {
                bestD2 = d2;
                best = [c, o];
            }
        }
        return best;
    }

    // The centre of the most crowded BUSY_CELL square (looking at 2x2 squares together), as {x, y, count}.
    function busiest(world) {
        const cells = new Map();
        for (const c of world.creatures) {
            const key = Math.floor(c.body.x / BUSY_CELL) * 100000 + Math.floor(c.body.y / BUSY_CELL);
            cells.set(key, (cells.get(key) || 0) + 1);
        }
        let bestKey = -1;
        let bestCount = 0;
        for (const [key, count] of cells) {
            const cx = Math.floor(key / 100000);
            const cy = key - cx * 100000;
            let total = count;
            for (const [dx, dy] of [[1, 0], [0, 1], [1, 1]]) total += cells.get((cx + dx) * 100000 + cy + dy) || 0;
            if (total > bestCount || (total === bestCount && key < bestKey)) {
                bestCount = total;
                bestKey = key;
            }
        }
        if (bestKey < 0) return null;
        const cx = Math.floor(bestKey / 100000);
        const cy = bestKey - cx * 100000;
        let sx = 0;
        let sy = 0;
        let n = 0;
        for (const c of world.creatures) {
            const ix = Math.floor(c.body.x / BUSY_CELL);
            const iy = Math.floor(c.body.y / BUSY_CELL);
            if (ix >= cx && ix <= cx + 1 && iy >= cy && iy <= cy + 1) {
                sx += c.body.x;
                sy += c.body.y;
                n++;
            }
        }
        return n ? { x: sx / n, y: sy / n, count: n } : null;
    }

    return { TRACKING_MODES, leader, lovers, busiest };
});
