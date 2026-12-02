// Collisions of whole bodies with each other, with the walls of the pool and with the walls the user draws.
//
// Shapes. Every rod of a body is a capsule: the segment between its two nodes thickened by half its width.
// Two capsules touch when the distance between their segments is smaller than the sum of their radii; the
// contact normal points along the shortest line between the two segments and the depth is the shortfall.
//
// Broad phase. A uniform grid of square cells takes the axis-aligned box of every body; two bodies whose boxes
// overlap are examined once, in the first cell they share (the cell that holds the lower-left corner of the
// overlap), so there are no duplicate pairs and no per-pair bookkeeping. Cost is proportional to the number of
// bodies plus the number of touching boxes, not to the square of the number of bodies. The order of the
// pairs follows the order of the bodies, so a run is the same every time.
//
// Narrow phase and response. The velocity of a body at a contact point is its rigid-body velocity there (centre
// of mass velocity plus the rotation S/I about it; the sweep of a limb is driven by muscles and is not counted,
// see Body.pointVelocity). A body whose shape is prescribed responds to
// an impulse J at the point r from its centre of mass only through its two momenta,
//     P += J,    S += r x J,
// so its effective inverse mass for an impulse along the normal n is 1/M + (r x n)^2 / I. The solver applies
// sequential impulses with accumulated, clamped sums (the normal impulse is never negative):
//     approach speed v_n < 0  ->  impulse so that v_n becomes -e v_n (e: restitution; zero for slow contacts),
//     tangential speed v_t     ->  impulse that stops the slip, but at most mu times the normal impulse.
// The impulses are equal and opposite, so the total linear and angular momentum of the two bodies is exactly
// conserved; against a wall they change only the body's momentum. The mechanical energy that a collision takes
// out is booked in stats.loss: for an impulse j along a direction with relative speed v- before and v+ after,
// the loss is -j (v- + v+) / 2, and it is never negative for e <= 1.
//
// Penetration is removed by moving the bodies apart along the normal (a fraction of the depth per step, at
// most `push` units, shared by inverse mass), which leaves momentum untouched; newborns that appear between
// their parents and creatures dropped on one another therefore separate smoothly.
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
    const { segmentsCross } = load('./grid.js');

    const WALL_RADIUS = 3;           // half the thickness of a wall
    const CELL = 128;                // broad-phase cell size in world units
    const PAIR_CONTACTS = 3;         // deepest contacts kept per pair of bodies

    const DEFAULTS = Object.freeze({
        restitution: 0.4,            // e: share of the approach speed that comes back
        friction: 0.15,              // mu: Coulomb friction between bodies
        restThreshold: 0.01,         // approach speeds below this do not bounce
        slop: 0.05,                  // depth that is tolerated
        percent: 0.35,               // share of the remaining depth removed per step
        push: 1.5,                   // most that a body is moved per step to separate from a contact
        iterations: 4,               // sequential-impulse sweeps
    });

    // Closest points of the segments p0-p1 and q0-q1. Returns the squared distance and leaves the points in
    // `out` (ax, ay on the first segment, bx, by on the second).
    const closest = { ax: 0, ay: 0, bx: 0, by: 0 };
    function closestPoints(p0x, p0y, p1x, p1y, q0x, q0y, q1x, q1y, out) {
        const d1x = p1x - p0x;
        const d1y = p1y - p0y;
        const d2x = q1x - q0x;
        const d2y = q1y - q0y;
        const rx = p0x - q0x;
        const ry = p0y - q0y;
        const a = d1x * d1x + d1y * d1y;
        const e = d2x * d2x + d2y * d2y;
        const f = d2x * rx + d2y * ry;
        let s;
        let t;
        if (a <= 1e-12 && e <= 1e-12) {
            s = 0;
            t = 0;
        } else if (a <= 1e-12) {
            s = 0;
            t = clamp01(f / e);
        } else {
            const c = d1x * rx + d1y * ry;
            if (e <= 1e-12) {
                t = 0;
                s = clamp01(-c / a);
            } else {
                const b = d1x * d2x + d1y * d2y;
                const den = a * e - b * b;
                s = den > 1e-12 ? clamp01((b * f - c * e) / den) : 0;
                t = (b * s + f) / e;
                if (t < 0) {
                    t = 0;
                    s = clamp01(-c / a);
                } else if (t > 1) {
                    t = 1;
                    s = clamp01((b - c) / a);
                }
            }
        }
        out.ax = p0x + d1x * s;
        out.ay = p0y + d1y * s;
        out.bx = q0x + d2x * t;
        out.by = q0y + d2y * t;
        const dx = out.ax - out.bx;
        const dy = out.ay - out.by;
        return dx * dx + dy * dy;
    }

    function clamp01(x) {
        return x < 0 ? 0 : x > 1 ? 1 : x;
    }

    function makeContact() {
        return {
            a: null, b: null,            // bodies (b is null for a wall); the normal points from a to b
            ia: 0, ib: 0,                // rod indices
            px: 0, py: 0, nx: 0, ny: 0, depth: 0,
            kn: 0, kt: 0, target: 0, jn: 0, jt: 0,
        };
    }

    class Collider {
        constructor(options = {}) {
            Object.assign(this, DEFAULTS, options);
            this.contacts = [];
            this.count = 0;                 // contacts in use this step
            this.stats = { pairs: 0, contacts: 0, impacts: 0, loss: 0 };
            this.total = { contacts: 0, impacts: 0, loss: 0 };
            this.fillPos = new Int32Array(0);
            this.impactPoints = [];         // x, y, approach speed of the hardest impacts of the last step (for the display)
            this.vA = { x: 0, y: 0 };
            this.vB = { x: 0, y: 0 };
            // Broad phase scratch (sized on first use).
            this.minX = new Float64Array(0);
            this.maxX = new Float64Array(0);
            this.minY = new Float64Array(0);
            this.maxY = new Float64Array(0);
            this.cellStart = new Int32Array(0);
            this.cellItems = new Int32Array(0);
            this.cols = 0;
            this.rows = 0;
            this.candidates = [];
        }

        newContact() {
            if (this.count === this.contacts.length) this.contacts.push(makeContact());
            return this.contacts[this.count++];
        }

        // Resolve all collisions among `bodies` inside the rectangle [0, width] x [0, height] and against
        // `walls` ({x1, y1, x2, y2}). Returns this.stats.
        // Pass refreshed = true when every body's updateWorld() has just been called.
        solve(bodies, width, height, walls = [], refreshed = false) {
            this.count = 0;
            const stats = this.stats;
            stats.pairs = 0;
            stats.contacts = 0;
            stats.impacts = 0;
            stats.loss = 0;
            this.impactPoints.length = 0;
            const n = bodies.length;
            if (n === 0) return stats;
            if (!refreshed) for (let i = 0; i < n; i++) bodies[i].updateWorld();
            this.boxes(bodies);
            this.pairs(bodies, width, height);
            this.boundary(bodies, width, height);
            if (walls.length) this.wallContacts(bodies, walls);
            if (this.count === 0) return stats;
            this.prepare();
            for (let it = 0; it < this.iterations; it++) this.sweep();
            this.separate();
            stats.contacts = this.count;
            this.total.contacts += this.count;
            this.total.impacts += stats.impacts;
            this.total.loss += stats.loss;
            return stats;
        }

        // ----- broad phase -----

        boxes(bodies) {
            const n = bodies.length;
            if (this.minX.length < n) {
                const size = Math.max(n, 2 * this.minX.length, 64);
                this.minX = new Float64Array(size);
                this.maxX = new Float64Array(size);
                this.minY = new Float64Array(size);
                this.maxY = new Float64Array(size);
            }
            for (let i = 0; i < n; i++) {
                const box = bodies[i].box;
                this.minX[i] = box.x0;
                this.maxX[i] = box.x1;
                this.minY[i] = box.y0;
                this.maxY[i] = box.y1;
            }
        }

        pairs(bodies, width, height) {
            const n = bodies.length;
            const cols = Math.max(1, Math.ceil(width / CELL));
            const rows = Math.max(1, Math.ceil(height / CELL));
            const cells = cols * rows;
            if (this.cellStart.length < cells + 1) this.cellStart = new Int32Array(cells + 1);
            const start = this.cellStart;
            start.fill(0, 0, cells + 1);
            this.cols = cols;
            this.rows = rows;
            const cx = (x) => Math.min(cols - 1, Math.max(0, Math.floor(x / CELL)));
            const cy = (y) => Math.min(rows - 1, Math.max(0, Math.floor(y / CELL)));

            let total = 0;
            for (let i = 0; i < n; i++) {
                const c0 = cx(this.minX[i]);
                const c1 = cx(this.maxX[i]);
                const r0 = cy(this.minY[i]);
                const r1 = cy(this.maxY[i]);
                for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
                    start[r * cols + c + 1]++;
                    total++;
                }
            }
            for (let k = 0; k < cells; k++) start[k + 1] += start[k];
            if (this.cellItems.length < total) this.cellItems = new Int32Array(Math.max(total, 2 * this.cellItems.length));
            const items = this.cellItems;
            if (this.fillPos.length < cells) this.fillPos = new Int32Array(cells);
            const fill = this.fillPos;
            for (let k = 0; k < cells; k++) fill[k] = start[k];
            for (let i = 0; i < n; i++) {
                const c0 = cx(this.minX[i]);
                const c1 = cx(this.maxX[i]);
                const r0 = cy(this.minY[i]);
                const r1 = cy(this.maxY[i]);
                for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) items[fill[r * cols + c]++] = i;
            }

            for (let cell = 0; cell < cells; cell++) {
                const s = start[cell];
                const e = start[cell + 1];
                if (e - s < 2) continue;
                for (let p = s; p < e - 1; p++) {
                    const i = items[p];
                    for (let q = p + 1; q < e; q++) {
                        const j = items[q];
                        if (this.maxX[i] < this.minX[j] || this.maxX[j] < this.minX[i]
                            || this.maxY[i] < this.minY[j] || this.maxY[j] < this.minY[i]) continue;
                        // Examine the pair only in the cell that holds the corner of the overlap.
                        const ox = Math.max(this.minX[i], this.minX[j]);
                        const oy = Math.max(this.minY[i], this.minY[j]);
                        if (cy(oy) * cols + cx(ox) !== cell) continue;
                        this.stats.pairs++;
                        this.narrow(bodies[i], bodies[j]);
                    }
                }
            }
        }

        // ----- narrow phase -----

        // Contacts between the rods of two bodies: the PAIR_CONTACTS deepest ones.
        narrow(A, B) {
            const pa = A.plan;
            const pb = B.plan;
            // Bodies whose bounding circles do not touch have no touching rods.
            const dx = A.x - B.x;
            const dy = A.y - B.y;
            const far = A.radius + B.radius + 12;
            if (dx * dx + dy * dy > far * far) return;
            A.ensureBoxes();
            B.ensureBoxes();
            const found = this.candidates;
            found.length = 0;
            for (let i = 0; i < pa.segments; i++) {
                const a0 = pa.from[i];
                const a1 = i + 1;
                const ax0 = A.wx[a0];
                const ay0 = A.wy[a0];
                const ax1 = A.wx[a1];
                const ay1 = A.wy[a1];
                const ra = 0.5 * pa.width[i];
                const minAx = A.bx0[i];
                const maxAx = A.bx1[i];
                const minAy = A.by0[i];
                const maxAy = A.by1[i];
                if (maxAx < B.box.x0 || minAx > B.box.x1 || maxAy < B.box.y0 || minAy > B.box.y1) continue;
                for (let j = 0; j < pb.segments; j++) {
                    if (B.bx1[j] < minAx || B.bx0[j] > maxAx || B.by1[j] < minAy || B.by0[j] > maxAy) continue;
                    const b0 = pb.from[j];
                    const b1 = j + 1;
                    const rb = 0.5 * pb.width[j];
                    const bx0 = B.wx[b0];
                    const by0 = B.wy[b0];
                    const bx1 = B.wx[b1];
                    const by1 = B.wy[b1];
                    const reach = ra + rb;
                    const d2 = closestPoints(ax0, ay0, ax1, ay1, bx0, by0, bx1, by1, closest);
                    if (d2 >= reach * reach) continue;
                    let nx;
                    let ny;
                    let depth;
                    if (d2 > 1e-12) {
                        const d = Math.sqrt(d2);
                        nx = (closest.bx - closest.ax) / d;
                        ny = (closest.by - closest.ay) / d;
                        depth = reach - d;
                    } else {
                        // The rods cross or lie on top of each other: separate along the line between their
                        // middles, or across rod i when the middles coincide.
                        const mx = 0.5 * (bx0 + bx1 - ax0 - ax1);
                        const my = 0.5 * (by0 + by1 - ay0 - ay1);
                        const ml = Math.hypot(mx, my);
                        if (ml > 1e-6) {
                            nx = mx / ml;
                            ny = my / ml;
                        } else {
                            const len = Math.hypot(ax1 - ax0, ay1 - ay0) || 1;
                            nx = -(ay1 - ay0) / len;
                            ny = (ax1 - ax0) / len;
                        }
                        depth = reach;
                    }
                    found.push({
                        ia: i, ib: j, depth, nx, ny,
                        px: 0.5 * (closest.ax + closest.bx), py: 0.5 * (closest.ay + closest.by),
                    });
                }
            }
            if (found.length > PAIR_CONTACTS) found.sort((p, q) => q.depth - p.depth);
            const m = Math.min(PAIR_CONTACTS, found.length);
            for (let k = 0; k < m; k++) {
                const f = found[k];
                const c = this.newContact();
                c.a = A;
                c.b = B;
                c.ia = f.ia;
                c.ib = f.ib;
                c.px = f.px;
                c.py = f.py;
                c.nx = f.nx;
                c.ny = f.ny;
                c.depth = f.depth;
            }
        }

        // The edges of the pool: every node that sticks out of a side is a contact with that side.
        boundary(bodies, width, height) {
            for (let i = 0; i < bodies.length; i++) {
                const b = bodies[i];
                if (this.minX[i] >= 0 && this.maxX[i] <= width && this.minY[i] >= 0 && this.maxY[i] <= height) continue;
                const r = b.plan.nodeRadius;
                for (let k = 0; k <= b.plan.segments; k++) {
                    const x = b.wx[k];
                    const y = b.wy[k];
                    // The normal points from the body into the wall (a is the body).
                    if (x - r[k] < 0) this.wallContact(b, k, x, y, -1, 0, r[k] - x);
                    if (x + r[k] > width) this.wallContact(b, k, x, y, 1, 0, x + r[k] - width);
                    if (y - r[k] < 0) this.wallContact(b, k, x, y, 0, -1, r[k] - y);
                    if (y + r[k] > height) this.wallContact(b, k, x, y, 0, 1, y + r[k] - height);
                }
            }
        }

        wallContact(b, node, x, y, nx, ny, depth) {
            const c = this.newContact();
            c.a = b;
            c.b = null;
            c.ia = node === 0 ? 0 : node - 1;     // a rod that ends at the node, for its velocity
            c.ib = 0;
            c.px = x;
            c.py = y;
            c.nx = nx;
            c.ny = ny;
            c.depth = depth;
        }

        // User walls: capsules of radius WALL_RADIUS against every rod of the bodies near them. A limb can sweep
        // several units in a step, more than a wall is thick, so a node that went from one side of a wall to the
        // other since the last step is also a contact, with the normal of the side it came from.
        wallContacts(bodies, walls) {
            for (let i = 0; i < bodies.length; i++) {
                const b = bodies[i];
                const pl = b.plan;
                for (const w of walls) {
                    const m = WALL_RADIUS + 14;
                    if (w.x1 < this.minX[i] - m && w.x2 < this.minX[i] - m) continue;
                    if (w.x1 > this.maxX[i] + m && w.x2 > this.maxX[i] + m) continue;
                    if (w.y1 < this.minY[i] - m && w.y2 < this.minY[i] - m) continue;
                    if (w.y1 > this.maxY[i] + m && w.y2 > this.maxY[i] + m) continue;
                    const found = this.candidates;
                    found.length = 0;
                    const tx = w.x2 - w.x1;
                    const ty = w.y2 - w.y1;
                    const len = Math.hypot(tx, ty) || 1;
                    const wnx = -ty / len;
                    const wny = tx / len;
                    for (let j = 0; j < pl.segments; j++) {
                        const a0 = pl.from[j];
                        const rj = 0.5 * pl.width[j];
                        const d2 = closestPoints(b.wx[a0], b.wy[a0], b.wx[j + 1], b.wy[j + 1], w.x1, w.y1, w.x2, w.y2, closest);
                        const reach = rj + WALL_RADIUS;
                        let nx = 0;
                        let ny = 0;
                        let depth = 0;
                        let px = closest.ax;
                        let py = closest.ay;
                        // Did an end of the rod pass through the wall during the last step?
                        for (let end = 0; end < 2 && depth === 0; end++) {
                            const k = end === 0 ? a0 : j + 1;
                            const dNow = (b.wx[k] - w.x1) * wnx + (b.wy[k] - w.y1) * wny;
                            const dPrev = (b.pwx[k] - w.x1) * wnx + (b.pwy[k] - w.y1) * wny;
                            if (dNow * dPrev < 0 && segmentsCross(b.pwx[k], b.pwy[k], b.wx[k], b.wy[k], w.x1, w.y1, w.x2, w.y2)) {
                                const side = dPrev > 0 ? 1 : -1;
                                nx = -side * wnx;
                                ny = -side * wny;
                                depth = reach + Math.abs(dNow);
                                px = b.wx[k];
                                py = b.wy[k];
                            }
                        }
                        if (depth === 0) {
                            if (d2 >= reach * reach) continue;
                            if (d2 > 1e-12) {
                                const d = Math.sqrt(d2);
                                nx = (closest.bx - closest.ax) / d;
                                ny = (closest.by - closest.ay) / d;
                                depth = reach - d;
                            } else {
                                nx = wnx;
                                ny = wny;
                                if (nx * (w.x1 - b.x) + ny * (w.y1 - b.y) < 0) {
                                    nx = -nx;
                                    ny = -ny;
                                }
                                depth = reach;
                            }
                        }
                        found.push({ ia: j, depth, nx, ny, px, py });
                    }
                    if (found.length > PAIR_CONTACTS) found.sort((p, q) => q.depth - p.depth);
                    const m3 = Math.min(PAIR_CONTACTS, found.length);
                    for (let k = 0; k < m3; k++) {
                        const f = found[k];
                        const c = this.newContact();
                        c.a = b;
                        c.b = null;
                        c.ia = f.ia;
                        c.px = f.px;
                        c.py = f.py;
                        c.nx = f.nx;
                        c.ny = f.ny;
                        c.depth = f.depth;
                    }
                }
            }
        }

        // ----- solver -----

        // Relative velocity of b with respect to a at the contact (a wall does not move).
        relativeVelocity(c, out) {
            const va = c.a.pointVelocity(c.px, c.py, this.vA);
            if (c.b) {
                const vb = c.b.pointVelocity(c.px, c.py, this.vB);
                out.x = vb.x - va.x;
                out.y = vb.y - va.y;
            } else {
                out.x = -va.x;
                out.y = -va.y;
            }
            return out;
        }

        prepare() {
            const v = { x: 0, y: 0 };
            for (let k = 0; k < this.count; k++) {
                const c = this.contacts[k];
                const { nx, ny } = c;
                const tx = -ny;
                const ty = nx;
                let kn = 0;
                let kt = 0;
                let body = c.a;
                for (let side = 0; side < 2; side++) {
                    if (body) {
                        const rx = c.px - body.x;
                        const ry = c.py - body.y;
                        const rn = rx * ny - ry * nx;
                        const rt = rx * ty - ry * tx;
                        const invM = 1 / body.plan.totalMass;
                        kn += invM + (rn * rn) / body.inertia;
                        kt += invM + (rt * rt) / body.inertia;
                    }
                    body = c.b;
                }
                c.kn = kn;
                c.kt = kt;
                c.jn = 0;
                c.jt = 0;
                this.relativeVelocity(c, v);
                const vn = v.x * nx + v.y * ny;
                if (vn < -this.restThreshold) {
                    c.target = -this.restitution * vn;
                    this.stats.impacts++;
                    if (this.impactPoints.length < 96) this.impactPoints.push(c.px, c.py, -vn);
                } else {
                    c.target = 0;
                }
            }
        }

        // Apply the impulse j along (dx, dy) on b and -j on a; returns nothing.
        impulse(c, j, dx, dy) {
            c.a.applyImpulse(-j * dx, -j * dy, c.px, c.py);
            if (c.b) c.b.applyImpulse(j * dx, j * dy, c.px, c.py);
        }

        sweep() {
            const v = { x: 0, y: 0 };
            const mu = this.friction;
            for (let k = 0; k < this.count; k++) {
                const c = this.contacts[k];
                const { nx, ny } = c;
                this.relativeVelocity(c, v);
                const vn = v.x * nx + v.y * ny;
                let jn = c.jn + (c.target - vn) / c.kn;
                if (jn < 0) jn = 0;
                let dj = jn - c.jn;
                if (dj !== 0) {
                    this.impulse(c, dj, nx, ny);
                    this.stats.loss -= dj * (vn + vn + dj * c.kn) / 2;
                    c.jn = jn;
                }
                this.relativeVelocity(c, v);
                const tx = -ny;
                const ty = nx;
                const vt = v.x * tx + v.y * ty;
                let jt = c.jt - vt / c.kt;
                const limit = mu * c.jn;
                if (jt > limit) jt = limit;
                else if (jt < -limit) jt = -limit;
                dj = jt - c.jt;
                if (dj !== 0) {
                    this.impulse(c, dj, tx, ty);
                    this.stats.loss -= dj * (vt + vt + dj * c.kt) / 2;
                    c.jt = jt;
                }
            }
        }

        // Move overlapping bodies apart (momentum is unchanged).
        separate() {
            for (let k = 0; k < this.count; k++) {
                const c = this.contacts[k];
                if (c.depth <= this.slop) continue;
                const move = Math.min(this.push, this.percent * (c.depth - this.slop));
                if (c.b) {
                    const ma = 1 / c.a.plan.totalMass;
                    const mb = 1 / c.b.plan.totalMass;
                    const fa = ma / (ma + mb);
                    c.a.shift(-c.nx * move * fa, -c.ny * move * fa);
                    c.b.shift(c.nx * move * (1 - fa), c.ny * move * (1 - fa));
                } else {
                    c.a.shift(-c.nx * move, -c.ny * move);
                }
            }
        }
    }

    // The smallest gap between the bodies' rods (negative when they overlap). Returns early with a value above
    // `limit` when the bodies are certainly farther apart than that.
    function bodyGap(A, B, limit = Infinity) {
        const dx = A.x - B.x;
        const dy = A.y - B.y;
        const far = A.radius + B.radius + 12 + limit;
        if (dx * dx + dy * dy > far * far) return Infinity;
        const pa = A.plan;
        const pb = B.plan;
        A.ensureBoxes();
        B.ensureBoxes();
        let best = Infinity;
        for (let i = 0; i < pa.segments; i++) {
            const a0 = pa.from[i];
            const ra = 0.5 * pa.width[i];
            for (let j = 0; j < pb.segments; j++) {
                // The rod boxes include the radii, so the gap between boxes bounds the gap between the rods.
                const gx = Math.max(0, B.bx0[j] - A.bx1[i], A.bx0[i] - B.bx1[j]);
                const gy = Math.max(0, B.by0[j] - A.by1[i], A.by0[i] - B.by1[j]);
                const reach = best < limit ? best : limit;
                if (gx * gx + gy * gy > reach * reach && reach >= 0) continue;
                const b0 = pb.from[j];
                const d2 = closestPoints(A.wx[a0], A.wy[a0], A.wx[i + 1], A.wy[i + 1], B.wx[b0], B.wy[b0], B.wx[j + 1], B.wy[j + 1], closest);
                const gap = Math.sqrt(d2) - ra - 0.5 * pb.width[j];
                if (gap < best) best = gap;
            }
        }
        return best;
    }

    return { Collider, closestPoints, bodyGap, WALL_RADIUS };
});
