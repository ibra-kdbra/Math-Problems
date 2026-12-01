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
                const a = heading + beta[i];
                const tx = Math.cos(a);
                const ty = Math.sin(a);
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
            let inertia = 0;
            for (let i = 0; i < plan.segments; i++) {
                inertia += plan.mass[i] * (this.cur.mx[i] ** 2 + this.cur.my[i] ** 2) + plan.rodInertia[i];
            }
            return (this.px ** 2 + this.py ** 2) / (2 * plan.totalMass) + this.spin ** 2 / (2 * inertia);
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

    return { Body, computeShape, makeShape, waveform };
});
