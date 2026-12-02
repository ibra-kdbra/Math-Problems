// Three-dimensional plots on a 2D canvas, with no libraries: a height-field surface, a coloured
// path through space (a trajectory), and a cube of points. The camera turns with the pointer
// (drag), the wheel and the arrow keys; everything is drawn with the painter's algorithm.
//
// Data coordinates are mapped into a box: x and y span [-1, 1] and z spans [0, HEIGHT]. A point
// (x, y, z) is turned about the vertical axis by the azimuth and tilted by the elevation; the
// projection is orthographic, depth only decides what is drawn first. A height field needs no
// sorting: its cells are visited from the far corner to the near one.
(function (root, factory) {
    const isNode = typeof module === 'object' && module.exports;
    const api = factory(isNode ? require('./plots.js') : root.LeniaPlots, isNode ? require('./colormaps.js') : root.LeniaColours);
    if (isNode) module.exports = api;
    else root.LeniaPlot3D = api;
})(typeof self !== 'undefined' ? self : this, function (Plots, Colours) {
    'use strict';

    const HEIGHT = 0.8;
    const MAX_CELLS = 64; // surface resolution per side

    // Camera transform: returns [screenX, screenY, depth] of a point in box coordinates; depth grows
    // away from the viewer, which looks down on the box from above (elevation > 0), so farther points
    // on the floor appear higher on the screen. Screen y grows downwards.
    function makeProjector(azimuth, elevation) {
        const ca = Math.cos(azimuth);
        const sa = Math.sin(azimuth);
        const ce = Math.cos(elevation);
        const se = Math.sin(elevation);
        return (x, y, z) => {
            const rx = x * ca - y * sa;
            const ry = x * sa + y * ca; // along the horizontal view direction
            return [rx, -(z * ce + ry * se), ry * ce - z * se];
        };
    }

    function clamp(v, lo, hi) {
        return Math.min(hi, Math.max(lo, v));
    }

    class Plot3D {
        constructor(canvas) {
            this.canvas = canvas;
            this.azimuth = (-35 * Math.PI) / 180;
            this.elevation = (35 * Math.PI) / 180;
            this.zoom = 1;
            this.scene = null;
            this.spin = false;
            this.pointers = new Map();
            this.onPick = null;
            this.hit = [];
            canvas.addEventListener('pointerdown', (e) => this.down(e));
            canvas.addEventListener('pointermove', (e) => this.move(e));
            canvas.addEventListener('pointerup', (e) => this.up(e));
            canvas.addEventListener('pointercancel', (e) => this.up(e));
            canvas.addEventListener('wheel', (e) => {
                e.preventDefault();
                this.zoomBy(Math.exp(-e.deltaY * 0.0015));
            }, { passive: false });
            canvas.addEventListener('keydown', (e) => this.key(e));
        }

        reset() {
            this.azimuth = (-35 * Math.PI) / 180;
            this.elevation = (35 * Math.PI) / 180;
            this.zoom = 1;
            this.draw();
        }

        rotate(dAz, dEl) {
            this.azimuth += dAz;
            this.elevation = clamp(this.elevation + dEl, -Math.PI / 2 + 0.02, Math.PI / 2 - 0.02);
            this.draw();
        }

        zoomBy(f) {
            this.zoom = clamp(this.zoom * f, 0.4, 4);
            this.draw();
        }

        key(e) {
            const step = 0.08;
            const actions = {
                ArrowLeft: () => this.rotate(-step, 0), ArrowRight: () => this.rotate(step, 0),
                ArrowUp: () => this.rotate(0, step), ArrowDown: () => this.rotate(0, -step),
                '+': () => this.zoomBy(1.15), '=': () => this.zoomBy(1.15), '-': () => this.zoomBy(1 / 1.15),
                Home: () => this.reset(),
            };
            if (actions[e.key]) {
                e.preventDefault();
                actions[e.key]();
            }
        }

        down(e) {
            this.canvas.setPointerCapture(e.pointerId);
            this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY });
        }

        move(e) {
            const p = this.pointers.get(e.pointerId);
            if (!p) return;
            if (this.pointers.size === 2) {
                const [a, b] = [...this.pointers.values()];
                const before = Math.hypot(a.x - b.x, a.y - b.y);
                p.x = e.clientX;
                p.y = e.clientY;
                const after = Math.hypot(a.x - b.x, a.y - b.y);
                if (before > 0) this.zoomBy(after / before);
                return;
            }
            const dx = e.clientX - p.x;
            const dy = e.clientY - p.y;
            p.x = e.clientX;
            p.y = e.clientY;
            this.rotate(dx * 0.01, dy * 0.01);
        }

        up(e) {
            const p = this.pointers.get(e.pointerId);
            this.pointers.delete(e.pointerId);
            if (p && Math.hypot(e.clientX - p.x0, e.clientY - p.y0) < 4 && this.onPick) {
                const rect = this.canvas.getBoundingClientRect();
                this.onPick(e.clientX - rect.left, e.clientY - rect.top);
            }
        }

        // --- scene set-up ---------------------------------------------------------------------

        // A height field: values (rows x cols, row-major), drawn as a surface coloured by height.
        setSurface({ values, rows, cols, range, palette, labels = {}, title = '' }) {
            let lo = Infinity;
            let hi = -Infinity;
            for (let k = 0; k < values.length; k++) {
                if (values[k] < lo) lo = values[k];
                if (values[k] > hi) hi = values[k];
            }
            if (range) [lo, hi] = range;
            if (!(hi > lo)) hi = lo + 1;
            const stride = Math.max(1, Math.ceil(Math.max(rows, cols) / MAX_CELLS));
            const nr = Math.floor((rows - 1) / stride) + 1;
            const nc = Math.floor((cols - 1) / stride) + 1;
            const z = new Float32Array(nr * nc);
            for (let i = 0; i < nr; i++) {
                for (let j = 0; j < nc; j++) z[i * nc + j] = clamp((values[i * stride * cols + j * stride] - lo) / (hi - lo), 0, 1);
            }
            this.scene = { type: 'surface', z, nr, nc, lo, hi, stride, rows, cols, palette: palette || Colours.table('ember'), labels, title };
            this.draw();
        }

        // A path through space: points [[x, y, z], ...] coloured by their order.
        setPath({ points, palette, labels = {}, title = '' }) {
            const lo = [Infinity, Infinity, Infinity];
            const hi = [-Infinity, -Infinity, -Infinity];
            for (const p of points) {
                for (let a = 0; a < 3; a++) {
                    if (Number.isFinite(p[a])) { lo[a] = Math.min(lo[a], p[a]); hi[a] = Math.max(hi[a], p[a]); }
                }
            }
            for (let a = 0; a < 3; a++) {
                if (!Number.isFinite(lo[a])) { lo[a] = 0; hi[a] = 1; }
                if (!(hi[a] > lo[a])) { lo[a] -= 0.5; hi[a] += 0.5; }
                const pad = 0.04 * (hi[a] - lo[a]);
                lo[a] -= pad;
                hi[a] += pad;
            }
            this.scene = { type: 'path', points, lo, hi, palette: palette || Colours.table('aurora'), labels, title };
            this.draw();
        }

        // A cube [0, 1]^3 of labelled points; marker is the highlighted position. Points are
        // { p: [x, y, z], colour, id }.
        setCube({ points, marker, labels = {}, title = '' }) {
            this.scene = { type: 'cube', points, marker, labels, title, lo: [0, 0, 0], hi: [1, 1, 1] };
            this.draw();
        }

        // --- drawing --------------------------------------------------------------------------

        draw() {
            const scene = this.scene;
            const { ctx, width, height } = Plots.prepare(this.canvas);
            const style = (name, fallback) => Plots.cssColour(this.canvas, name, fallback);
            const text = style('--plot-text', '#888');
            const grid = style('--plot-grid', 'rgba(128,128,128,0.3)');
            ctx.clearRect(0, 0, width, height);
            this.hit = [];
            if (!scene) return;
            const project = makeProjector(this.azimuth, this.elevation);
            const unit = Math.min(width, height) * 0.27 * this.zoom;
            const cx = width / 2;
            const cy = height * 0.52;
            const to = (x, y, z) => {
                const p = project(x, y, z - HEIGHT / 2);
                return [cx + p[0] * unit, cy + p[1] * unit, p[2]];
            };
            // Box coordinates of a data point.
            const bx = (v, a) => (2 * (v - scene.lo[a])) / (scene.hi[a] - scene.lo[a]) - 1;
            const bz = (v) => (HEIGHT * (v - scene.lo[2])) / (scene.hi[2] - scene.lo[2]);
            ctx.font = '11px system-ui, sans-serif';
            this.drawBox(ctx, scene, to, text, grid);
            if (scene.type === 'surface') this.drawSurface(ctx, scene, to);
            else if (scene.type === 'path') this.drawPath(ctx, scene, to, bx, bz, text);
            else this.drawCube(ctx, scene, to, bx, bz, text);
            ctx.fillStyle = text;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'top';
            if (scene.title) ctx.fillText(scene.title, 6, 5);
        }

        drawBox(ctx, scene, to, text, grid) {
            const surface = scene.type === 'surface';
            // Data range of each axis, for the tick labels.
            const range = surface ? [[0, scene.cols - 1], [0, scene.rows - 1], [scene.lo, scene.hi]]
                : [[scene.lo[0], scene.hi[0]], [scene.lo[1], scene.hi[1]], [scene.lo[2], scene.hi[2]]];
            // Image rows grow downwards: row 0 sits at y = +1 (see drawSurface).
            const axisPos = (t, a) => {
                const f = (t - range[a][0]) / (range[a][1] - range[a][0]);
                return a === 1 && surface ? 1 - 2 * f : 2 * f - 1;
            };
            const zPos = (t) => (HEIGHT * (t - range[2][0])) / (range[2][1] - range[2][0]);
            // The walls facing away from the viewer carry the grid; the near floor edges the labels.
            const depth = (x, y, z) => to(x, y, z)[2];
            const farX = depth(1, 0, HEIGHT / 2) > depth(-1, 0, HEIGHT / 2) ? 1 : -1;
            const farY = depth(0, 1, HEIGHT / 2) > depth(0, -1, HEIGHT / 2) ? 1 : -1;
            const line = (a, b) => { ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); };
            const ticks = [0, 1, 2].map((a) => Plots.niceTicks(range[a][0], range[a][1], 4));
            ctx.lineWidth = 1;
            ctx.strokeStyle = grid;
            ctx.beginPath();
            for (const t of ticks[0]) {
                const x = axisPos(t, 0);
                line(to(x, -1, 0), to(x, 1, 0));
                line(to(x, farY, 0), to(x, farY, HEIGHT));
            }
            for (const t of ticks[1]) {
                const y = axisPos(t, 1);
                line(to(-1, y, 0), to(1, y, 0));
                line(to(farX, y, 0), to(farX, y, HEIGHT));
            }
            for (const t of ticks[2]) {
                line(to(-1, farY, zPos(t)), to(1, farY, zPos(t)));
                line(to(farX, -1, zPos(t)), to(farX, 1, zPos(t)));
            }
            ctx.stroke();
            ctx.strokeStyle = text;
            ctx.globalAlpha = 0.45;
            ctx.beginPath();
            line(to(-1, -1, 0), to(1, -1, 0)); line(to(1, -1, 0), to(1, 1, 0));
            line(to(1, 1, 0), to(-1, 1, 0)); line(to(-1, 1, 0), to(-1, -1, 0));
            line(to(farX, farY, 0), to(farX, farY, HEIGHT));
            ctx.stroke();
            ctx.globalAlpha = 1;

            // Labels: x ticks along the near y edge, y ticks along the near x edge, z ticks up the leftmost corner.
            const centre = to(0, 0, 0);
            const outward = (p, gap) => {
                const dx = p[0] - centre[0];
                const dy = p[1] - centre[1];
                const n = Math.hypot(dx, dy) || 1;
                return [p[0] + (dx / n) * gap, p[1] + (dy / n) * gap];
            };
            ctx.fillStyle = text;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            for (const t of ticks[0]) {
                const q = outward(to(axisPos(t, 0), -farY, 0), 10);
                ctx.fillText(Plots.format(t), q[0], q[1]);
            }
            for (const t of ticks[1]) {
                const q = outward(to(-farX, axisPos(t, 1), 0), 10);
                ctx.fillText(Plots.format(t), q[0], q[1]);
            }
            const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
            let left = corners[0];
            for (const c of corners) if (to(c[0], c[1], 0)[0] < to(left[0], left[1], 0)[0]) left = c;
            ctx.textAlign = 'right';
            for (const t of ticks[2]) {
                const p = to(left[0], left[1], zPos(t));
                ctx.fillText(Plots.format(t), p[0] - 6, p[1]);
            }
            const names = scene.labels;
            ctx.textAlign = 'center';
            if (names.x) { const q = outward(to(0, -farY, 0), 26); ctx.fillText(names.x, q[0], q[1]); }
            if (names.y) { const q = outward(to(-farX, 0, 0), 26); ctx.fillText(names.y, q[0], q[1]); }
            if (names.z) { const p = to(left[0], left[1], HEIGHT); ctx.textAlign = 'right'; ctx.fillText(names.z, p[0] - 4, p[1] - 12); }
        }

        drawSurface(ctx, scene, to) {
            const { z, nr, nc, palette } = scene;
            // Corner positions in box coordinates.
            const X = (j) => (2 * j) / (nc - 1) - 1;
            const Y = (i) => 1 - (2 * i) / (nr - 1); // row 0 at the top: y = +1 is "north"
            const grid = new Array(nr * nc);
            for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) grid[i * nc + j] = to(X(j), Y(i), z[i * nc + j] * HEIGHT);
            // Visit the cells from the far side to the near side.
            const p0 = to(0, 0, 0);
            const px = to(1, 0, 0);
            const py = to(0, 1, 0);
            const dxj = px[2] - p0[2]; // depth change per +x (column) step
            const dyi = -(py[2] - p0[2]); // depth change per +row (i.e. -y) step
            const iOrder = dyi > 0 ? 1 : -1; // visit rows in increasing depth: far first means decreasing nearness
            const jOrder = dxj > 0 ? 1 : -1;
            // Far first: start from the cell with the greatest depth, i.e. move towards smaller depth.
            const iStart = iOrder > 0 ? nr - 2 : 0;
            const jStart = jOrder > 0 ? nc - 2 : 0;
            ctx.lineWidth = 0.7;
            ctx.lineJoin = 'round';
            for (let a = 0; a < nr - 1; a++) {
                const i = iStart - iOrder * a;
                for (let b = 0; b < nc - 1; b++) {
                    const j = jStart - jOrder * b;
                    const k = i * nc + j;
                    const p = grid[k];
                    const q = grid[k + 1];
                    const r = grid[k + nc + 1];
                    const s = grid[k + nc];
                    const height = (z[k] + z[k + 1] + z[k + nc] + z[k + nc + 1]) / 4;
                    // Slope shading from the height differences along both axes.
                    const sx = (z[k + 1] + z[k + nc + 1] - z[k] - z[k + nc]) / 2;
                    const sy = (z[k + nc] + z[k + nc + 1] - z[k] - z[k + 1]) / 2;
                    const light = clamp(0.78 + 5 * (-sx * 0.5 + sy * 0.6), 0.45, 1.15);
                    const idx = 3 * Math.round(height * 255);
                    const colour = `rgb(${Math.min(255, palette[idx] * light) | 0},${Math.min(255, palette[idx + 1] * light) | 0},${Math.min(255, palette[idx + 2] * light) | 0})`;
                    ctx.fillStyle = colour;
                    ctx.strokeStyle = colour;
                    ctx.beginPath();
                    ctx.moveTo(p[0], p[1]);
                    ctx.lineTo(q[0], q[1]);
                    ctx.lineTo(r[0], r[1]);
                    ctx.lineTo(s[0], s[1]);
                    ctx.closePath();
                    ctx.fill();
                    ctx.stroke();
                }
            }
        }

        drawPath(ctx, scene, to, bx, bz, text) {
            const pts = scene.points.filter((p) => p.every(Number.isFinite));
            if (pts.length < 2) return;
            const box = pts.map((p) => [bx(p[0], 0), bx(p[1], 1), bz(p[2])]);
            // Shadow on the floor.
            ctx.lineWidth = 1;
            ctx.strokeStyle = text;
            ctx.globalAlpha = 0.25;
            ctx.beginPath();
            box.forEach((p, i) => { const s = to(p[0], p[1], 0); if (i) ctx.lineTo(s[0], s[1]); else ctx.moveTo(s[0], s[1]); });
            ctx.stroke();
            ctx.globalAlpha = 1;
            // Segments, far ones first.
            const segs = [];
            for (let i = 1; i < box.length; i++) {
                const a = to(box[i - 1][0], box[i - 1][1], box[i - 1][2]);
                const b = to(box[i][0], box[i][1], box[i][2]);
                segs.push({ a, b, depth: (a[2] + b[2]) / 2, t: i / (box.length - 1) });
            }
            segs.sort((s, t) => t.depth - s.depth);
            ctx.lineWidth = 2;
            ctx.lineCap = 'round';
            for (const s of segs) {
                ctx.strokeStyle = Colours.css(scene.palette, 0.3 + 0.7 * s.t);
                ctx.beginPath();
                ctx.moveTo(s.a[0], s.a[1]);
                ctx.lineTo(s.b[0], s.b[1]);
                ctx.stroke();
            }
            const end = to(box[box.length - 1][0], box[box.length - 1][1], box[box.length - 1][2]);
            ctx.fillStyle = Colours.css(scene.palette, 1);
            ctx.beginPath();
            ctx.arc(end[0], end[1], 4, 0, 2 * Math.PI);
            ctx.fill();
        }

        drawCube(ctx, scene, to, bx, bz, text) {
            const items = scene.points.map((pt) => {
                const p = to(bx(pt.p[0], 0), bx(pt.p[1], 1), bz(pt.p[2]));
                return { pt, p };
            });
            items.sort((a, b) => b.p[2] - a.p[2]);
            for (const { pt, p } of items) {
                ctx.fillStyle = pt.colour;
                ctx.globalAlpha = 0.9;
                ctx.beginPath();
                ctx.arc(p[0], p[1], 4.5, 0, 2 * Math.PI);
                ctx.fill();
                this.hit.push({ id: pt.id, x: p[0], y: p[1] });
            }
            ctx.globalAlpha = 1;
            if (scene.marker) {
                const m = scene.marker;
                const top = to(bx(m[0], 0), bx(m[1], 1), bz(m[2]));
                const foot = to(bx(m[0], 0), bx(m[1], 1), 0);
                ctx.strokeStyle = text;
                ctx.setLineDash([3, 3]);
                ctx.beginPath();
                ctx.moveTo(top[0], top[1]);
                ctx.lineTo(foot[0], foot[1]);
                ctx.stroke();
                ctx.setLineDash([]);
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.arc(top[0], top[1], 8, 0, 2 * Math.PI);
                ctx.stroke();
            }
        }

        // The id of the cube point nearest to a canvas position, within 14 px, or null.
        pick(x, y) {
            let best = null;
            let bestD = 14;
            for (const h of this.hit) {
                const d = Math.hypot(h.x - x, h.y - y);
                if (d < bestD) { bestD = d; best = h.id; }
            }
            return best;
        }
    }

    return { Plot3D, makeProjector, HEIGHT };
});
