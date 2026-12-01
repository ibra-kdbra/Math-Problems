// Canvas drawing of the pool and the camera that maps world units to screen pixels.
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
    const { MAX_SEGMENTS } = load('./genome.js');

    const MIN_ZOOM = 0.05;
    const MAX_ZOOM = 8;

    // screen = (world - centre) * zoom + half the view size.
    class Camera {
        constructor() {
            this.x = 0;
            this.y = 0;
            this.zoom = 1;
        }

        fit(world, width, height) {
            const p = world.params;
            this.x = p.width / 2;
            this.y = p.height / 2;
            this.zoom = 0.96 * Math.min(width / p.width, height / p.height);
        }

        toWorld(sx, sy, width, height) {
            return { x: this.x + (sx - width / 2) / this.zoom, y: this.y + (sy - height / 2) / this.zoom };
        }

        // Pan by a distance given in screen pixels.
        pan(dx, dy) {
            this.x -= dx / this.zoom;
            this.y -= dy / this.zoom;
        }

        // Zoom by `factor`, keeping the world point under the screen point (sx, sy) in place.
        zoomAt(factor, sx, sy, width, height) {
            const before = this.toWorld(sx, sy, width, height);
            this.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, this.zoom * factor));
            const after = this.toWorld(sx, sy, width, height);
            this.x += before.x - after.x;
            this.y += before.y - after.y;
        }

        // Glide towards a point (used by the tracking modes).
        follow(x, y, rate = 0.12) {
            this.x += (x - this.x) * rate;
            this.y += (y - this.y) * rate;
        }
    }

    function colour(hue, lightness, saturation = 65) {
        return `hsl(${hue.toFixed(0)}, ${saturation}%, ${lightness.toFixed(0)}%)`;
    }

    class Renderer {
        constructor(canvas) {
            this.canvas = canvas;
            this.ctx = canvas.getContext('2d');
            this.width = 0;    // size in CSS pixels
            this.height = 0;
            this.xs = new Float64Array(MAX_SEGMENTS + 1);
            this.ys = new Float64Array(MAX_SEGMENTS + 1);
            this.drawn = 0;    // creatures drawn in the last frame
        }

        resize() {
            const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
            const w = Math.max(1, this.canvas.clientWidth);
            const h = Math.max(1, this.canvas.clientHeight);
            if (w !== this.width || h !== this.height || this.canvas.width !== Math.round(w * dpr)) {
                this.width = w;
                this.height = h;
                this.canvas.width = Math.round(w * dpr);
                this.canvas.height = Math.round(h * dpr);
            }
            this.dpr = dpr;
        }

        // view: { selectedId, showMouths, showGoals }
        draw(world, camera, view) {
            this.resize();
            const ctx = this.ctx;
            const { width, height, dpr } = this;
            const p = world.params;
            const z = camera.zoom;

            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.fillStyle = '#04131c';
            ctx.fillRect(0, 0, width, height);

            // World transform: draw in world units from here on.
            ctx.setTransform(dpr * z, 0, 0, dpr * z, dpr * (width / 2 - camera.x * z), dpr * (height / 2 - camera.y * z));
            const pixel = 1 / z;   // one screen pixel in world units

            const water = ctx.createRadialGradient(p.width / 2, p.height / 2, 0, p.width / 2, p.height / 2, 0.75 * Math.max(p.width, p.height));
            water.addColorStop(0, '#0f4c5c');
            water.addColorStop(1, '#0a2f3f');
            ctx.fillStyle = water;
            ctx.fillRect(0, 0, p.width, p.height);
            ctx.lineWidth = 2 * pixel;
            ctx.strokeStyle = '#3d7f91';
            ctx.strokeRect(0, 0, p.width, p.height);

            // Visible window in world units (with a margin for long bodies).
            const half = { x: width / 2 / z, y: height / 2 / z };
            const x0 = camera.x - half.x - 120;
            const x1 = camera.x + half.x + 120;
            const y0 = camera.y - half.y - 120;
            const y1 = camera.y + half.y + 120;

            if (world.walls.length) {
                ctx.strokeStyle = '#d7e9ee';
                ctx.lineWidth = Math.max(6, 3 * pixel);
                ctx.lineCap = 'round';
                ctx.beginPath();
                for (const w of world.walls) {
                    ctx.moveTo(w.x1, w.y1);
                    ctx.lineTo(w.x2, w.y2);
                }
                ctx.stroke();
            }

            // Food: one path of small discs.
            const r = Math.max(3.5, 1.3 * pixel);
            ctx.fillStyle = '#b7e35a';
            ctx.beginPath();
            for (const f of world.food) {
                if (f.x < x0 || f.x > x1 || f.y < y0 || f.y > y1) continue;
                ctx.moveTo(f.x + r, f.y);
                ctx.arc(f.x, f.y, r, 0, 2 * Math.PI);
            }
            ctx.fill();

            // Creatures.
            const outline = z > 0.7;    // dark outlines only when zoomed in (they double the strokes)
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            let drawn = 0;
            let selected = null;
            for (const c of world.creatures) {
                const b = c.body;
                if (b.x < x0 || b.x > x1 || b.y < y0 || b.y > y1) continue;
                if (c.id === view.selectedId) selected = c;
                this.drawCreature(c, pixel, outline, view.showMouths);
                drawn++;
            }
            this.drawn = drawn;

            if (selected) this.drawSelection(world, selected, pixel, view.showGoals);
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            return drawn;
        }

        drawCreature(c, pixel, outline, showMouth) {
            const ctx = this.ctx;
            const plan = c.plan;
            const xs = this.xs;
            const ys = this.ys;
            c.body.nodes(xs, ys);
            const n = plan.segments;
            if (outline) {
                ctx.strokeStyle = 'rgba(2, 12, 18, 0.75)';
                for (let i = 0; i < n; i++) {
                    ctx.lineWidth = Math.max(plan.width[i], pixel) + 2 * pixel;
                    ctx.beginPath();
                    ctx.moveTo(xs[plan.from[i]], ys[plan.from[i]]);
                    ctx.lineTo(xs[i + 1], ys[i + 1]);
                    ctx.stroke();
                }
            }
            const shades = [colour(plan.hueA, plan.lightness), colour(plan.hueB, plan.lightness)];
            for (let i = 0; i < n; i++) {
                ctx.strokeStyle = shades[plan.colour[i]];
                ctx.lineWidth = Math.max(plan.width[i], pixel);
                ctx.beginPath();
                ctx.moveTo(xs[plan.from[i]], ys[plan.from[i]]);
                ctx.lineTo(xs[i + 1], ys[i + 1]);
                ctx.stroke();
            }
            if (showMouth) {
                ctx.fillStyle = '#ffe9a8';
                ctx.beginPath();
                ctx.arc(xs[1], ys[1], Math.max(2.5, 2 * pixel), 0, 2 * Math.PI);
                ctx.fill();
            }
        }

        drawSelection(world, c, pixel, showGoal) {
            const ctx = this.ctx;
            const b = c.body;
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 1.5 * pixel;
            ctx.setLineDash([6 * pixel, 5 * pixel]);
            ctx.beginPath();
            ctx.arc(b.x, b.y, b.radius + 12 * pixel + 6, 0, 2 * Math.PI);
            ctx.stroke();
            ctx.setLineDash([]);
            const target = showGoal ? world.goalPosition(c) : null;
            if (target) {
                ctx.strokeStyle = c.goal.kind === 'mate' ? '#ff8fb1' : '#b7e35a';
                ctx.lineWidth = 1.5 * pixel;
                ctx.beginPath();
                ctx.moveTo(b.x, b.y);
                ctx.lineTo(target.x, target.y);
                ctx.stroke();
            }
        }

        // The creature under a screen point (nearest segment within a few pixels), or null.
        pick(world, camera, sx, sy) {
            const point = camera.toWorld(sx, sy, this.width, this.height);
            const slack = 6 / camera.zoom;
            let best = null;
            let bestD = Infinity;
            for (const c of world.creatures) {
                const b = c.body;
                const reach = b.radius + slack + 10;
                if ((b.x - point.x) ** 2 + (b.y - point.y) ** 2 > reach * reach) continue;
                b.nodes(this.xs, this.ys);
                for (let i = 0; i < c.plan.segments; i++) {
                    const a = c.plan.from[i];
                    const d = distanceToSegment(point.x, point.y, this.xs[a], this.ys[a], this.xs[i + 1], this.ys[i + 1])
                        - c.plan.width[i] / 2;
                    if (d < bestD) {
                        bestD = d;
                        best = c;
                    }
                }
            }
            return bestD <= slack ? best : null;
        }
    }

    function distanceToSegment(px, py, ax, ay, bx, by) {
        const dx = bx - ax;
        const dy = by - ay;
        const len2 = dx * dx + dy * dy;
        let t = len2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
        t = Math.max(0, Math.min(1, t));
        return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
    }

    return { Camera, Renderer };
});
