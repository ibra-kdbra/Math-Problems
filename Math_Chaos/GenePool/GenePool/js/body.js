// Swimming physics of one creature: a body of rigid rods whose shape is prescribed by the joint angles
// (see genome.js), moving as a whole under the drag of still water.
//
// Shape and frame. At time t the joint angles give the positions r_i of the rod middles and the rod angles
// beta_i in the body frame, with the origin moved to the centre of mass (sum m_i r_i = 0). The world position
// of a rod middle is X + R(phi) r_i: X is the centre of mass, phi the body angle (the heading of segment 0).
//
// Momentum. The state carries the linear momentum P and the angular momentum S about the centre of mass.
// The muscles only change the shape, so they exert no net force or torque: given the shape velocities
// u_i = dr_i/dt and dbeta_i/dt, the body moves with
//     V = P / M,     omega = (S - S_shape) / I,
//     S_shape = sum m_i r_i x u_i + J_i dbeta_i/dt,   I = sum m_i |r_i|^2 + J_i,   J_i = m_i L_i^2 / 12,
// so that sum m_i v_i = P and the total angular momentum is S. Without water a creature therefore cannot
// move its centre of mass, however it wriggles (it can still turn, as a falling cat does).
//
// Drag (resistive-force theory). A rod with unit tangent t and normal n moving with velocity v feels the
// force per unit length -(k_t (v.t) t + k_n (v.n) n), with k_n > k_t: water resists sideways motion more
// than lengthwise motion, which is what lets an undulating body push itself forward. Integrated over a rod of
// length L that also spins at rate Omega about its middle:
//     F = -L (k_t (v.t) t + k_n (v.n) n),     T = -k_n Omega L^3 / 12,
// and the power lost to the water, -(F.v + T Omega) = L (k_t (v.t)^2 + k_n (v.n)^2) + k_n Omega^2 L^3 / 12,
// is never negative. Each step adds F dt to P and the torque about the centre of mass to S (semi-implicit
// Euler); the shape velocities are finite differences between the shapes at t and t + dt.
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

    // Skewed stroke waveform: sin(psi + a sin psi). For |a| < 1 the phase map is monotonic, so this is a
    // smooth periodic stroke whose rise and fall take different fractions of the period.
    function waveform(psi, skew) {
        return Math.sin(psi + skew * Math.sin(psi));
    }

    function makeShape(n) {
        return {
            nx: new Float64Array(n + 1), ny: new Float64Array(n + 1),   // nodes
            mx: new Float64Array(n), my: new Float64Array(n),           // rod middles
            ang: new Float64Array(n),                                   // rod angles
            cs: new Float64Array(n), sn: new Float64Array(n),           // their cosines and sines
            radius: 0,                                                  // farthest node from the centre of mass
        };
    }

    // Body-frame shape at time t for the turning command steer, centred on the centre of mass.
    function computeShape(plan, t, steer, out) {
        const n = plan.segments;
        out.nx[0] = 0;
        out.ny[0] = 0;
        for (let i = 0; i < n; i++) {
            let angle = 0;   // segment 0 defines the body frame
            if (i > 0) {
                const reference = plan.ref[i] < 0 ? Math.PI : out.ang[plan.ref[i]];
                const stroke = plan.rest[i] + plan.amp[i] * waveform(plan.omega * t + plan.phase[i], plan.skew);
                angle = reference + plan.side[i] * stroke + plan.turn[i] * steer;
            }
            out.ang[i] = angle;
            const a = plan.from[i];
            const len = plan.length[i];
            const c = Math.cos(angle);
            const s = Math.sin(angle);
            out.cs[i] = c;
            out.sn[i] = s;
            out.nx[i + 1] = out.nx[a] + len * c;
            out.ny[i + 1] = out.ny[a] + len * s;
            out.mx[i] = out.nx[a] + 0.5 * len * c;
            out.my[i] = out.ny[a] + 0.5 * len * s;
        }
        let cx = 0;
        let cy = 0;
        for (let i = 0; i < n; i++) {
            cx += plan.mass[i] * out.mx[i];
            cy += plan.mass[i] * out.my[i];
        }
        cx /= plan.totalMass;
        cy /= plan.totalMass;
        let r2 = 0;
        for (let i = 0; i < n; i++) {
            out.mx[i] -= cx;
            out.my[i] -= cy;
        }
        for (let k = 0; k <= n; k++) {
            out.nx[k] -= cx;
            out.ny[k] -= cy;
            r2 = Math.max(r2, out.nx[k] * out.nx[k] + out.ny[k] * out.ny[k]);
        }
        out.radius = Math.sqrt(r2);
        return out;
    }

    // Moment of inertia of a shape about the centre of mass (the origin of the body frame).
    function shapeInertia(plan, shape) {
        let inertia = 0;
        for (let i = 0; i < plan.segments; i++) {
            inertia += plan.mass[i] * (shape.mx[i] * shape.mx[i] + shape.my[i] * shape.my[i]) + plan.rodInertia[i];
        }
        return inertia;
    }

    class Body {
        constructor(plan, x, y, angle, time = 0, steer = 0) {
            const n = plan.segments;
            this.plan = plan;
            this.x = x;           // centre of mass
            this.y = y;
            this.angle = angle;   // heading of segment 0 (root -> head)
            this.px = 0;          // linear momentum
            this.py = 0;
            this.spin = 0;        // angular momentum about the centre of mass
            this.time = time;     // the body's clock (its age in steps)
            this.steer = steer;   // turning command in [-1, 1]
            this.omega = 0;       // body-frame rotation rate during the last step
            this.cur = computeShape(plan, time, steer, makeShape(n));
            this.nxt = makeShape(n);
            this.inertia = shapeInertia(plan, this.cur);   // moment of inertia about the centre of mass
            this.wx = new Float64Array(n + 1);              // world positions of the nodes (see updateWorld)
            this.wy = new Float64Array(n + 1);
            this.pwx = new Float64Array(n + 1);             // the same at the previous call of updateWorld
            this.pwy = new Float64Array(n + 1);
            this.moved = false;                             // whether pwx, pwy hold a previous position
            this.boxed = false;                             // whether the rod boxes are up to date
            this.box = { x0: 0, x1: 0, y0: 0, y1: 0 };      // bounding box of the whole body, widths included
            this.bx0 = new Float64Array(n);                 // bounding box of every rod, including its width
            this.bx1 = new Float64Array(n);
            this.by0 = new Float64Array(n);
            this.by1 = new Float64Array(n);
            this.ca = 1;                                    // cosine and sine of the body angle
            this.sa = 0;
            this.updateWorld();
            this.work = {
                rx: new Float64Array(n), ry: new Float64Array(n), ux: new Float64Array(n), uy: new Float64Array(n),
                beta: new Float64Array(n), betaDot: new Float64Array(n),
            };
        }

        // Advance by dt with drag coefficients normalDrag (k_n) and tangentDrag (k_t) per unit length.
        // Returns the energy dissipated into the water during the step.
        step(dt, normalDrag, tangentDrag) {
            const plan = this.plan;
            const n = plan.segments;
            const M = plan.totalMass;
            const cur = this.cur;
            const nxt = computeShape(plan, this.time + dt, this.steer, this.nxt);
            const { rx, ry, ux, uy, beta, betaDot } = this.work;

            // Shape motion in the body frame, at the middle of the step.
            let shapeSpin = 0;
            let inertia = 0;
            for (let i = 0; i < n; i++) {
                const m = plan.mass[i];
                const J = plan.rodInertia[i];
                rx[i] = 0.5 * (cur.mx[i] + nxt.mx[i]);
                ry[i] = 0.5 * (cur.my[i] + nxt.my[i]);
                ux[i] = (nxt.mx[i] - cur.mx[i]) / dt;
                uy[i] = (nxt.my[i] - cur.my[i]) / dt;
                beta[i] = 0.5 * (cur.ang[i] + nxt.ang[i]);
                betaDot[i] = (nxt.ang[i] - cur.ang[i]) / dt;
                shapeSpin += m * (rx[i] * uy[i] - ry[i] * ux[i]) + J * betaDot[i];
                inertia += m * (rx[i] * rx[i] + ry[i] * ry[i]) + J;
            }

            let omega = (this.spin - shapeSpin) / inertia;
            const heading = this.angle + 0.5 * omega * dt;
            const c = Math.cos(heading);
            const s = Math.sin(heading);
            const vx = this.px / M;
            const vy = this.py / M;

            let fx = 0;
            let fy = 0;
            let torque = 0;
            let dissipated = 0;
            for (let i = 0; i < n; i++) {
                // World-frame offset and velocity of the rod's middle.
                const wx = c * rx[i] - s * ry[i];
                const wy = s * rx[i] + c * ry[i];
                const velX = vx + (c * ux[i] - s * uy[i]) - omega * wy;
                const velY = vy + (s * ux[i] + c * uy[i]) + omega * wx;
                // Direction of the rod at the middle of the step: the bisector of its directions at both ends
                // (the same as the cosine and sine of the mean angle, without computing them).
                let bx = cur.cs[i] + nxt.cs[i];
                let by = cur.sn[i] + nxt.sn[i];
                const bl = bx * bx + by * by;
                if (bl > 1e-12) {
                    const k = 1 / Math.sqrt(bl);
                    bx *= k;
                    by *= k;
                } else {
                    bx = Math.cos(beta[i]);
                    by = Math.sin(beta[i]);
                }
                const tx = c * bx - s * by;
                const ty = s * bx + c * by;
                const len = plan.length[i];
                const vt = velX * tx + velY * ty;       // lengthwise speed
                const vn = -velX * ty + velY * tx;      // sideways speed
                const ft = -tangentDrag * len * vt;
                const fn = -normalDrag * len * vn;
                const Fx = ft * tx - fn * ty;
                const Fy = ft * ty + fn * tx;
                const rodSpin = omega + betaDot[i];
                const T = -normalDrag * rodSpin * len * len * len / 12;
                fx += Fx;
                fy += Fy;
                torque += wx * Fy - wy * Fx + T;
                dissipated -= Fx * velX + Fy * velY + T * rodSpin;
            }

            this.px += fx * dt;
            this.py += fy * dt;
            this.spin += torque * dt;
            omega = (this.spin - shapeSpin) / inertia;
            this.x += (this.px / M) * dt;
            this.y += (this.py / M) * dt;
            this.angle += omega * dt;
            this.omega = omega;
            this.cur = nxt;
            this.nxt = cur;
            this.inertia = inertia;
            this.time += dt;
            return dissipated * dt;
        }

        get mass() {
            return this.plan.totalMass;
        }

        get speed() {
            return Math.hypot(this.px, this.py) / this.plan.totalMass;
        }

        get radius() {
            return this.cur.radius;
        }

        // Kinetic energy of the motion as a rigid body (translation plus rotation about the centre of mass).
        rigidKineticEnergy() {
            const plan = this.plan;
            const inertia = shapeInertia(plan, this.cur);
            return (this.px ** 2 + this.py ** 2) / (2 * plan.totalMass) + this.spin ** 2 / (2 * inertia);
        }

        // Cache the world positions of all nodes (wx, wy) and the rotation of the body frame; the collision
        // code and the renderer read them. Call it after changing x, y, angle or the shape.
        updateWorld() {
            if (this.moved) {
                this.pwx.set(this.wx);
                this.pwy.set(this.wy);
            }
            const c = Math.cos(this.angle);
            const s = Math.sin(this.angle);
            this.ca = c;
            this.sa = s;
            const { nx, ny } = this.cur;
            const rad = this.plan.nodeRadius;
            let x0 = Infinity;
            let x1 = -Infinity;
            let y0 = Infinity;
            let y1 = -Infinity;
            for (let k = 0; k <= this.plan.segments; k++) {
                const x = this.x + c * nx[k] - s * ny[k];
                const y = this.y + s * nx[k] + c * ny[k];
                this.wx[k] = x;
                this.wy[k] = y;
                if (x - rad[k] < x0) x0 = x - rad[k];
                if (x + rad[k] > x1) x1 = x + rad[k];
                if (y - rad[k] < y0) y0 = y - rad[k];
                if (y + rad[k] > y1) y1 = y + rad[k];
            }
            const box = this.box;
            box.x0 = x0;
            box.x1 = x1;
            box.y0 = y0;
            box.y1 = y1;
            this.boxed = false;
            if (!this.moved) {
                this.pwx.set(this.wx);
                this.pwy.set(this.wy);
                this.moved = true;
            }
        }

        // Bounding boxes of the rods (bx0.. by1, widths included), computed when first needed after a move.
        ensureBoxes() {
            if (this.boxed) return;
            const plan = this.plan;
            for (let i = 0; i < plan.segments; i++) {
                const a = plan.from[i];
                const r = 0.5 * plan.width[i];
                const x0 = this.wx[a];
                const x1 = this.wx[i + 1];
                const y0 = this.wy[a];
                const y1 = this.wy[i + 1];
                this.bx0[i] = (x0 < x1 ? x0 : x1) - r;
                this.bx1[i] = (x0 < x1 ? x1 : x0) + r;
                this.by0[i] = (y0 < y1 ? y0 : y1) - r;
                this.by1[i] = (y0 < y1 ? y1 : y0) + r;
            }
            this.boxed = true;
        }

        // Velocity of the body at the world point (px, py) as seen by a collision: the centre of mass velocity
        // P/M plus the rotation S/I about it, where S is the angular momentum and I the moment of inertia. This
        // is the velocity of the body as one rigid piece, which is what a push changes (P += J, S += r x J). It
        // leaves out two things on purpose: the sweep of the limbs, which the muscles drive at several units per
        // step and which does not hit with the whole body's mass behind it, and the periodic recoil of the body
        // frame against the stroke (S_shape / I), which averages out. Overlap caused by the stroke is removed
        // by separating the bodies.
        pointVelocity(px, py, out) {
            const M = this.plan.totalMass;
            const spin = this.spin / this.inertia;
            out.x = this.px / M - spin * (py - this.y);
            out.y = this.py / M + spin * (px - this.x);
            return out;
        }

        // An impulse (jx, jy) applied at the world point (px, py): it changes the linear momentum and the
        // angular momentum about the centre of mass, which is all a collision can do to a body whose shape
        // is prescribed.
        applyImpulse(jx, jy, px, py) {
            this.px += jx;
            this.py += jy;
            this.spin += (px - this.x) * jy - (py - this.y) * jx;
        }

        // Move the whole body (and its cached world positions) by (dx, dy), keeping its momentum.
        shift(dx, dy) {
            this.x += dx;
            this.y += dy;
            for (let k = 0; k <= this.plan.segments; k++) {
                this.wx[k] += dx;
                this.wy[k] += dy;
            }
            const box = this.box;
            box.x0 += dx;
            box.x1 += dx;
            box.y0 += dy;
            box.y1 += dy;
            this.boxed = false;
        }

        // World position of node k (node 1 is the head, where the mouth is).
        node(k, out = { x: 0, y: 0 }) {
            const c = Math.cos(this.angle);
            const s = Math.sin(this.angle);
            const bx = this.cur.nx[k];
            const by = this.cur.ny[k];
            out.x = this.x + c * bx - s * by;
            out.y = this.y + s * bx + c * by;
            return out;
        }

        // World positions of all nodes into the arrays xs, ys (length segments + 1).
        nodes(xs, ys) {
            const c = Math.cos(this.angle);
            const s = Math.sin(this.angle);
            for (let k = 0; k <= this.plan.segments; k++) {
                const bx = this.cur.nx[k];
                const by = this.cur.ny[k];
                xs[k] = this.x + c * bx - s * by;
                ys[k] = this.y + s * bx + c * by;
            }
        }

        // Mirror the momentum in a wall with unit normal (nx, ny): an elastic bounce.
        bounce(nx, ny) {
            const along = this.px * nx + this.py * ny;
            this.px -= 2 * along * nx;
            this.py -= 2 * along * ny;
        }
    }

    return { Body, computeShape, makeShape, waveform, shapeInertia };
});
