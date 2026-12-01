// Canvas drawing of the pool and the camera that maps world units to screen pixels.
//
// The renderer only reads the world. Everything it keeps (trails, flashes, sprites, the water texture) is
// decoration that is not saved and does not influence the simulation.
//
// Quality: the canvas has the resolution of the screen (devicePixelRatio, at most 3), creatures are drawn as
// shaded capsules with eyes, food bits as soft glowing sprites coloured by kind, and the water carries two slowly
// drifting layers of caustic light. Detail is reduced when many creatures are tiny on the screen.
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
    const MAX_DPR = 3;
    const TRAIL_POINTS = 48;       // positions kept per creature
    const TRAIL_EVERY = 4;         // steps between trail samples
    const FLASH_FRAMES = 18;       // how long a collision flash lasts
    const FOOD_COLOURS = ['#b7e35a', '#ffb35c', '#ff8fb1', '#7fd7ff'];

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

    function hsl(hue, saturation, lightness) {
        return `hsl(${hue.toFixed(0)}, ${saturation}%, ${Math.max(0, Math.min(100, lightness)).toFixed(0)}%)`;
    }

    // The colours a plan is drawn with, computed once per plan.
    function skinOf(plan) {
        if (!plan.skin) {
            const make = (hue) => ({
                body: hsl(hue, 66, plan.lightness),
                edge: hsl(hue, 60, plan.lightness - 26),
                shine: hsl(hue, 80, plan.lightness + 20),
            });
            plan.skin = [make(plan.hueA), make(plan.hueB)];
        }
        return plan.skin;
    }

    function makeCanvas(w, h) {
        if (typeof document !== 'undefined') {
            const c = document.createElement('canvas');
            c.width = w;
            c.height = h;
            return c;
        }
        return null;
    }

    // A soft glowing dot, 64 x 64 pixels, as an offscreen sprite.
    function glowSprite(colour) {
        const c = makeCanvas(64, 64);
        if (!c) return null;
        const g = c.getContext('2d');
        const halo = g.createRadialGradient(32, 32, 0, 32, 32, 32);
        halo.addColorStop(0, 'rgba(255,255,255,0.9)');
        halo.addColorStop(0.18, colour);
        halo.addColorStop(0.45, colour + '99');
        halo.addColorStop(1, colour + '00');
        g.fillStyle = halo;
        g.fillRect(0, 0, 64, 64);
        return c;
    }

    // A tileable texture of soft light blobs (water caustics), drawn once.
    function causticTexture() {
        const size = 256;
        const c = makeCanvas(size, size);
        if (!c) return null;
        const g = c.getContext('2d');
        let seed = 12345;
        const rnd = () => {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            return seed / 4294967296;
        };
        for (let i = 0; i < 46; i++) {
            const x = rnd() * size;
            const y = rnd() * size;
            const r = 14 + rnd() * 34;
            for (const dx of [-size, 0, size]) {
                for (const dy of [-size, 0, size]) {
                    const grad = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
                    grad.addColorStop(0, 'rgba(160,230,255,0.20)');
                    grad.addColorStop(1, 'rgba(160,230,255,0)');
                    g.fillStyle = grad;
                    g.fillRect(x + dx - r, y + dy - r, 2 * r, 2 * r);
                }
            }
        }
        return c;
    }

    class Renderer {
        constructor(canvas) {
            this.canvas = canvas;
            this.ctx = canvas.getContext('2d');
            this.width = 0;    // size in CSS pixels
            this.height = 0;
            this.dpr = 1;
            this.xs = new Float64Array(MAX_SEGMENTS + 1);
            this.ys = new Float64Array(MAX_SEGMENTS + 1);
            this.drawn = 0;    // creatures drawn in the last frame
            this.trails = new Map();
            this.lastTrail = -Infinity;
            this.flashes = [];
            this.lastImpactStep = -1;
            this.food = FOOD_COLOURS.map(glowSprite);
            this.caustics = causticTexture();
            this.pattern = this.caustics ? this.ctx.createPattern(this.caustics, 'repeat') : null;
            this.frame = 0;
        }

        // Match the canvas to its CSS size and the screen's pixel density.
        resize() {
            const dpr = Math.min(MAX_DPR, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
            const w = Math.max(1, this.canvas.clientWidth);
            const h = Math.max(1, this.canvas.clientHeight);
            const pw = Math.round(w * dpr);
            const ph = Math.round(h * dpr);
            if (this.canvas.width !== pw || this.canvas.height !== ph) {
                this.canvas.width = pw;
                this.canvas.height = ph;
            }
            this.width = w;
            this.height = h;
            this.dpr = dpr;
        }

        // Remember where the creatures have been (for the trails).
        sampleTrails(world) {
            const gap = world.time - this.lastTrail;
            if (gap < TRAIL_EVERY && gap >= 0) return;
            if (gap > 12 * TRAIL_EVERY || gap < 0) this.trails.clear();   // a jump in time (many steps at once, a loaded pool)
            this.lastTrail = world.time;
            for (const c of world.creatures) {
                let t = this.trails.get(c.id);
                if (!t) {
                    t = { x: new Float32Array(TRAIL_POINTS), y: new Float32Array(TRAIL_POINTS), head: 0, count: 0 };
                    this.trails.set(c.id, t);
                }
                t.x[t.head] = c.body.x;
                t.y[t.head] = c.body.y;
                t.head = (t.head + 1) % TRAIL_POINTS;
                if (t.count < TRAIL_POINTS) t.count++;
            }
            if (this.trails.size > 2 * world.creatures.length + 50) {
                for (const id of [...this.trails.keys()]) if (!world.creatureById.has(id)) this.trails.delete(id);
            }
        }

        clearTrails() {
            this.trails.clear();
            this.lastTrail = -Infinity;
        }

        collectFlashes(world) {
            const k = world.collider;
            if (world.time === this.lastImpactStep) return;
            this.lastImpactStep = world.time;
            const pts = k.impactPoints;
            for (let i = 0; i < pts.length && this.flashes.length < 40; i += 3) {
                if (pts[i + 2] < 0.03) continue;     // too gentle to show
                this.flashes.push({ x: pts[i], y: pts[i + 1], power: pts[i + 2], age: 0 });
            }
        }

        // view: { selectedId, showMarks, showGoals, trails: 'off' | 'selected' | 'all', flashes }
        draw(world, camera, view) {
            this.resize();
            this.frame++;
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

            this.drawWater(p, pixel);

            // Visible window in world units (with a margin for long bodies).
            const half = { x: width / 2 / z, y: height / 2 / z };
            const x0 = camera.x - half.x - 120;
            const x1 = camera.x + half.x + 120;
            const y0 = camera.y - half.y - 120;
            const y1 = camera.y + half.y + 120;

            this.drawFood(world, x0, x1, y0, y1, pixel);
            if (view.trails !== 'off') {
                this.sampleTrails(world);
                this.drawTrails(world, view, pixel);
            }
            this.drawWalls(world, pixel);
            if (view.draft) {
                ctx.strokeStyle = '#ffe27a';
                ctx.lineWidth = Math.max(6, 3 * pixel);
                ctx.globalAlpha = 0.7;
                ctx.setLineDash([10 * pixel, 8 * pixel]);
                ctx.beginPath();
                ctx.moveTo(view.draft.x1, view.draft.y1);
                ctx.lineTo(view.draft.x2, view.draft.y2);
                ctx.stroke();
                ctx.setLineDash([]);
                ctx.globalAlpha = 1;
            }

            // Creatures: far away (tiny on the screen) they are drawn plainly.
            const detail = z > 0.7 ? 2 : z > 0.32 ? 1 : 0;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            let drawn = 0;
            let selected = null;
            for (const c of world.creatures) {
                const b = c.body;
                if (b.x < x0 || b.x > x1 || b.y < y0 || b.y > y1) continue;
                if (c.id === view.selectedId) selected = c;
                this.drawCreature(this.ctx, c, pixel, detail, view.showMarks);
                drawn++;
            }
            this.drawn = drawn;

            if (view.flashes !== false) {
                this.collectFlashes(world);
                this.drawFlashes(pixel);
            }
            if (selected) this.drawSelection(world, selected, pixel, view.showGoals);
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            return drawn;
        }

        // The water (a gradient with two drifting layers of caustic light) is painted on a small offscreen canvas
        // every third frame and stretched over the pool each frame, which is much cheaper than painting it at full
        // size and still moves smoothly enough for slow light.
        drawWater(p, pixel) {
            const ctx = this.ctx;
            if (typeof document !== 'undefined') {
                const w = 512;
                const h = Math.max(64, Math.round(w * p.height / p.width));
                if (!this.water || this.water.width !== w || this.water.height !== h) {
                    this.water = makeCanvas(w, h);
                    this.waterFrame = -99;
                }
                if (this.frame - this.waterFrame >= 3) {
                    this.waterFrame = this.frame;
                    this.paintWater(w, h);
                }
                ctx.drawImage(this.water, 0, 0, p.width, p.height);
            } else {
                ctx.fillStyle = '#0c3b4b';
                ctx.fillRect(0, 0, p.width, p.height);
            }
            ctx.lineWidth = 2 * pixel;
            ctx.strokeStyle = '#4a93a6';
            ctx.strokeRect(0, 0, p.width, p.height);
            ctx.lineWidth = 8 * pixel;
            ctx.strokeStyle = 'rgba(92, 200, 255, 0.10)';
            ctx.strokeRect(4 * pixel, 4 * pixel, p.width - 8 * pixel, p.height - 8 * pixel);
        }

        paintWater(w, h) {
            const g = this.water.getContext('2d');
            const water = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, 0.75 * Math.max(w, h));
            water.addColorStop(0, '#0f4c5c');
            water.addColorStop(1, '#0a2f3f');
            g.fillStyle = water;
            g.fillRect(0, 0, w, h);
            if (this.pattern && this.pattern.setTransform && typeof DOMMatrix !== 'undefined') {
                const t = this.frame * 0.35 * (w / 1600);
                const k = w / 1600;
                g.globalCompositeOperation = 'lighter';
                g.globalAlpha = 0.3;
                this.pattern.setTransform(new DOMMatrix().translate(t, 0.5 * t).scale(2.6 * k));
                g.fillStyle = this.pattern;
                g.fillRect(0, 0, w, h);
                g.globalAlpha = 0.2;
                this.pattern.setTransform(new DOMMatrix().translate(-0.7 * t, 0.9 * t + 80 * k).scale(3.9 * k));
                g.fillRect(0, 0, w, h);
                g.globalAlpha = 1;
                g.globalCompositeOperation = 'source-over';
            }
        }

        drawFood(world, x0, x1, y0, y1, pixel) {
            const ctx = this.ctx;
            const size = Math.max(14, 11 * pixel);
            const half = size / 2;
            const small = pixel > 1.6;     // zoomed far out: plain dots
            if (small) {
                const r = Math.max(3.5, 1.3 * pixel);
                ctx.fillStyle = FOOD_COLOURS[0];
                ctx.beginPath();
                for (const f of world.food) {
                    if (f.x < x0 || f.x > x1 || f.y < y0 || f.y > y1) continue;
                    ctx.moveTo(f.x + r, f.y);
                    ctx.arc(f.x, f.y, r, 0, 2 * Math.PI);
                }
                ctx.fill();
                return;
            }
            const sprites = this.food;
            const t = this.frame * 0.06;
            for (const f of world.food) {
                if (f.x < x0 || f.x > x1 || f.y < y0 || f.y > y1) continue;
                const sprite = sprites[f.kind] || sprites[0];
                const s = half * (1 + 0.1 * Math.sin(t + f.id));
                ctx.drawImage(sprite, f.x - s, f.y - s, 2 * s, 2 * s);
            }
        }

        drawTrails(world, view, pixel) {
            const ctx = this.ctx;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            const one = (c, alpha, width) => {
                const t = this.trails.get(c.id);
                if (!t || t.count < 2) return;
                const skin = skinOf(c.plan)[0];
                const n = t.count;
                const start = (t.head - n + TRAIL_POINTS) % TRAIL_POINTS;
                const parts = 4;
                for (let part = 0; part < parts; part++) {
                    const i0 = Math.floor(part * (n - 1) / parts);
                    const i1 = Math.floor((part + 1) * (n - 1) / parts);
                    ctx.globalAlpha = alpha * (part + 1) / parts;
                    ctx.strokeStyle = skin.shine;
                    ctx.lineWidth = width * (0.4 + 0.6 * (part + 1) / parts);
                    ctx.beginPath();
                    for (let i = i0; i <= i1; i++) {
                        const k = (start + i) % TRAIL_POINTS;
                        if (i === i0) ctx.moveTo(t.x[k], t.y[k]);
                        else ctx.lineTo(t.x[k], t.y[k]);
                    }
                    ctx.stroke();
                }
                ctx.globalAlpha = 1;
            };
            if (view.trails === 'all') {
                for (const c of world.creatures) one(c, 0.28, Math.max(1.5, 1.4 * pixel));
            } else {
                const c = world.creatureById.get(view.selectedId);
                if (c) one(c, 0.85, Math.max(2.5, 2.2 * pixel));
            }
        }

        drawWalls(world, pixel) {
            if (!world.walls.length) return;
            const ctx = this.ctx;
            ctx.lineCap = 'round';
            ctx.strokeStyle = 'rgba(215, 233, 238, 0.18)';
            ctx.lineWidth = 6 + 8 * pixel;
            ctx.beginPath();
            for (const w of world.walls) {
                ctx.moveTo(w.x1, w.y1);
                ctx.lineTo(w.x2, w.y2);
            }
            ctx.stroke();
            ctx.strokeStyle = '#d7e9ee';
            ctx.lineWidth = Math.max(6, 3 * pixel);
            ctx.stroke();
        }

        drawFlashes(pixel) {
            const ctx = this.ctx;
            const keep = [];
            for (const f of this.flashes) {
                f.age++;
                if (f.age > FLASH_FRAMES) continue;
                keep.push(f);
                const u = f.age / FLASH_FRAMES;
                ctx.globalAlpha = (1 - u) * Math.min(1, 0.35 + 6 * f.power);
                ctx.strokeStyle = '#fff3c4';
                ctx.lineWidth = 1.5 * pixel;
                ctx.beginPath();
                ctx.arc(f.x, f.y, (3 + 14 * u) + 2 * pixel, 0, 2 * Math.PI);
                ctx.stroke();
            }
            ctx.globalAlpha = 1;
            this.flashes = keep;
        }

        // Draw one creature in world units. detail: 0 plain strokes, 1 with a highlight, 2 with outline and eye.
        drawCreature(ctx, c, pixel, detail, showMarks) {
            const plan = c.plan;
            const b = c.body;
            const xs = b.wx;
            const ys = b.wy;
            const n = plan.segments;
            const skin = skinOf(plan);
            if (detail >= 2) {
                ctx.strokeStyle = skin[0].edge;
                for (let i = 0; i < n; i++) {
                    ctx.lineWidth = Math.max(plan.width[i], pixel) + 2 * pixel;
                    ctx.beginPath();
                    ctx.moveTo(xs[plan.from[i]], ys[plan.from[i]]);
                    ctx.lineTo(xs[i + 1], ys[i + 1]);
                    ctx.stroke();
                }
            }
            for (let i = 0; i < n; i++) {
                ctx.strokeStyle = skin[plan.colour[i]].body;
                ctx.lineWidth = Math.max(plan.width[i], 1.2 * pixel);
                ctx.beginPath();
                ctx.moveTo(xs[plan.from[i]], ys[plan.from[i]]);
                ctx.lineTo(xs[i + 1], ys[i + 1]);
                ctx.stroke();
            }
            if (detail >= 1) {
                for (let i = 0; i < n; i++) {
                    const w = plan.width[i];
                    if (w * 1 < 3 * pixel) continue;
                    ctx.strokeStyle = skin[plan.colour[i]].shine;
                    ctx.globalAlpha = 0.5;
                    ctx.lineWidth = Math.max(w * 0.32, pixel);
                    const a = plan.from[i];
                    const dx = xs[i + 1] - xs[a];
                    const dy = ys[i + 1] - ys[a];
                    const len = Math.hypot(dx, dy) || 1;
                    const off = -w * 0.18;                       // towards the light at the upper left
                    const ox = (dy / len) * off;
                    const oy = (-dx / len) * off;
                    ctx.beginPath();
                    ctx.moveTo(xs[a] + ox, ys[a] + oy);
                    ctx.lineTo(xs[i + 1] + ox, ys[i + 1] + oy);
                    ctx.stroke();
                }
                ctx.globalAlpha = 1;
            }
            if (detail >= 2) {
                // An eye on the head: white with a dark pupil that looks along the head.
                const hx = xs[1];
                const hy = ys[1];
                const dx = hx - xs[0];
                const dy = hy - ys[0];
                const len = Math.hypot(dx, dy) || 1;
                const r = Math.max(1.6, 0.42 * plan.width[0]);
                const ex = hx - (dx / len) * r * 0.2 - (dy / len) * r * 0.8;
                const ey = hy - (dy / len) * r * 0.2 + (dx / len) * r * 0.8;
                ctx.fillStyle = '#f6fbff';
                ctx.beginPath();
                ctx.arc(ex, ey, r * 0.62, 0, 2 * Math.PI);
                ctx.fill();
                ctx.fillStyle = '#10222c';
                ctx.beginPath();
                ctx.arc(ex + (dx / len) * r * 0.2, ey + (dy / len) * r * 0.2, r * 0.3, 0, 2 * Math.PI);
                ctx.fill();
            }
            if (showMarks) {
                // Mouth (yellow) at the head, genital (pink) at the root where children are born.
                const r = Math.max(2.5, 2 * pixel);
                ctx.fillStyle = '#ffe9a8';
                ctx.beginPath();
                ctx.arc(xs[1], ys[1], r, 0, 2 * Math.PI);
                ctx.fill();
                ctx.fillStyle = '#ff8fb1';
                ctx.beginPath();
                ctx.arc(xs[0], ys[0], r, 0, 2 * Math.PI);
                ctx.fill();
            }
        }

        drawSelection(world, c, pixel, showGoal) {
            const ctx = this.ctx;
            const b = c.body;
            const radius = b.radius + 12 * pixel + 6;
            const glow = ctx.createRadialGradient(b.x, b.y, radius * 0.6, b.x, b.y, radius * 1.25);
            glow.addColorStop(0, 'rgba(255,255,255,0)');
            glow.addColorStop(0.7, 'rgba(255,255,255,0.12)');
            glow.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.fillStyle = glow;
            ctx.beginPath();
            ctx.arc(b.x, b.y, radius * 1.25, 0, 2 * Math.PI);
            ctx.fill();
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 1.5 * pixel;
            ctx.setLineDash([6 * pixel, 5 * pixel]);
            ctx.beginPath();
            ctx.arc(b.x, b.y, radius, 0, 2 * Math.PI);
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
                for (let i = 0; i < c.plan.segments; i++) {
                    const a = c.plan.from[i];
                    const d = distanceToSegment(point.x, point.y, b.wx[a], b.wy[a], b.wx[i + 1], b.wy[i + 1]) - c.plan.width[i] / 2;
                    if (d < bestD) {
                        bestD = d;
                        best = c;
                    }
                }
            }
            return bestD <= slack ? best : null;
        }
    }

    // Draw one creature large on its own canvas (the preview in the genome editor).
    function drawPreview(canvas, creature) {
        const dpr = Math.min(MAX_DPR, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
        const w = Math.max(1, canvas.clientWidth);
        const h = Math.max(1, canvas.clientHeight);
        if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
            canvas.width = Math.round(w * dpr);
            canvas.height = Math.round(h * dpr);
        }
        const ctx = canvas.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        const bg = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(w, h) * 0.7);
        bg.addColorStop(0, '#0f4c5c');
        bg.addColorStop(1, '#0a2f3f');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);
        if (!creature) return;
        const b = creature.body;
        // Fit the body (rotated so that its head points right) into the canvas.
        const c = Math.cos(-b.angle);
        const s = Math.sin(-b.angle);
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        for (let k = 0; k <= creature.plan.segments; k++) {
            const x = c * (b.wx[k] - b.x) - s * (b.wy[k] - b.y);
            const y = s * (b.wx[k] - b.x) + c * (b.wy[k] - b.y);
            minX = Math.min(minX, x);
            maxX = Math.max(maxX, x);
            minY = Math.min(minY, y);
            maxY = Math.max(maxY, y);
        }
        const scale = Math.min(0.8 * w / Math.max(20, maxX - minX), 0.8 * h / Math.max(20, maxY - minY), 6);
        const tmp = {
            plan: creature.plan,
            body: { wx: new Float64Array(creature.plan.segments + 1), wy: new Float64Array(creature.plan.segments + 1) },
        };
        for (let k = 0; k <= creature.plan.segments; k++) {
            tmp.body.wx[k] = c * (b.wx[k] - b.x) - s * (b.wy[k] - b.y);
            tmp.body.wy[k] = s * (b.wx[k] - b.x) + c * (b.wy[k] - b.y);
        }
        ctx.save();
        ctx.translate(w / 2 - scale * (minX + maxX) / 2, h / 2 - scale * (minY + maxY) / 2);
        ctx.scale(scale, scale);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        Renderer.prototype.drawCreature.call({}, ctx, tmp, 1 / scale, 2, true);
        ctx.restore();
    }

    function distanceToSegment(px, py, ax, ay, bx, by) {
        const dx = bx - ax;
        const dy = by - ay;
        const len2 = dx * dx + dy * dy;
        let t = len2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
        t = Math.max(0, Math.min(1, t));
        return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
    }

    return { Camera, Renderer, drawPreview, FOOD_COLOURS };
});
