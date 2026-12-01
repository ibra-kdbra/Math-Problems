// Spatial helpers: a bucket grid for neighbour queries and the segment-crossing test used for walls.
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

    // Uniform buckets for neighbour queries, rebuilt every step. Items are chained through an index array, so
    // building the grid allocates nothing.
    class Grid {
        constructor(width, height, cell) {
            this.cell = cell;
            this.cols = Math.ceil(width / cell) + 1;
            this.rows = Math.ceil(height / cell) + 1;
            this.head = new Int32Array(this.cols * this.rows).fill(-1);
            this.items = [];
            this.next = new Int32Array(64);
            this.size = 0;
        }

        clear() {
            this.head.fill(-1);
            this.size = 0;
        }

        column(x) {
            const c = Math.floor(x / this.cell);
            return c < 0 ? 0 : c >= this.cols ? this.cols - 1 : c;
        }

        row(y) {
            const r = Math.floor(y / this.cell);
            return r < 0 ? 0 : r >= this.rows ? this.rows - 1 : r;
        }

        insert(item, x, y) {
            const k = this.size++;
            if (k >= this.next.length) {
                const bigger = new Int32Array(2 * this.next.length);
                bigger.set(this.next);
                this.next = bigger;
            }
            const cell = this.row(y) * this.cols + this.column(x);
            this.items[k] = item;
            this.next[k] = this.head[cell];
            this.head[cell] = k;
        }

        // Call visit(item) for every item in the cells that overlap the square of half-size r around (x, y).
        forEachNear(x, y, r, visit) {
            const c0 = this.column(x - r);
            const c1 = this.column(x + r);
            const r0 = this.row(y - r);
            const r1 = this.row(y + r);
            for (let row = r0; row <= r1; row++) {
                for (let col = c0; col <= c1; col++) {
                    for (let k = this.head[row * this.cols + col]; k >= 0; k = this.next[k]) visit(this.items[k]);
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

    return { Grid, segmentsCross };
});
