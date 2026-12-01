// The interactive page, core: the world and the selected creature, the rule controls, drawing,
// the animation loop, mouse, touch and keyboard, tabs, and the shareable link. The statistics,
// 3D and beta-cube panels live in panels.js, the file and recording exports in exports.js.
(function () {
    'use strict';

    const Model = window.LeniaModel;
    const Shapes = window.LeniaShapes;
    const Pattern = window.LeniaPattern;
    const Stats = window.LeniaStats;
    const Colours = window.LeniaColours;
    const Plots = window.LeniaPlots;
    const State = window.LeniaState;
    const { WorldView } = window.LeniaView;
    const { Random } = window.LeniaRandom;
    const catalogue = window.LeniaCreatures || { creatures: [] };
    const $ = (id) => document.getElementById(id);

    const VIEWS = ['cells', 'potential', 'growth', 'kernel'];
    const KIND_ORDER = ['glider', 'orbiter', 'rotator', 'oscillator', 'stationary', 'unknown'];
    const SIZES = State.SIZES;
    const TABS = ['creature', 'rule', 'stats', 'plot3d', 'beta', 'files', 'about'];
    const FRAME_BUDGET_MS = 14; // simulation time per animation frame at most
    const MINE_KEY = 'lenia.mine.v1';

    const app = {
        world: null,
        rule: Shapes.makeRule(),
        creatureRule: null, // the selected creature's own rule (scaled), for "Creature's rule"
        size: 128,
        running: true,
        stepsPerFrame: 2,
        view: 'cells',
        palette: 'ember',
        reverse: false,
        follow: false,
        entry: null, // catalogue entry of the selected creature
        base: null, // its decoded pattern
        scale: 2,
        turns: 0,
        mirrored: false,
        flipped: false,
        angle: 0,
        seed: 0,
        soupSeed: null, // seed of the soup in the world, if it holds one
        recorder: new Stats.Recorder(2000),
        hover: null,
        frames: 0,
        stepMillis: 0,
        stepsPerSecond: 0,
        dirty: true,
        tab: 'creature',
        mine: [],
        imported: [],
        handlers: {},
        view2d: null,
        recordEvery: 1,
    };
    window.leniaApp = app;

    app.on = (name, fn) => { (app.handlers[name] = app.handlers[name] || []).push(fn); };
    app.emit = (name, arg) => { for (const fn of app.handlers[name] || []) fn(arg); };
    app.$ = $;
    app.Model = Model;
    app.notice = (text, isError = false) => {
        const el = $('notice');
        el.textContent = text;
        el.classList.toggle('error', isError);
    };

    // --- creature library -----------------------------------------------------------------------

    app.creatures = () => [...catalogue.creatures, ...app.mine, ...app.imported];

    function loadMine() {
        try {
            const text = localStorage.getItem(MINE_KEY);
            if (text) app.mine = Pattern.parseCatalogue(text).map((c) => Object.assign(c, { family: 'Mine' }));
        } catch (err) {
            app.mine = [];
        }
    }

    app.saveMine = () => {
        try {
            localStorage.setItem(MINE_KEY, JSON.stringify({ format: Pattern.FORMAT, creatures: app.mine }));
            return true;
        } catch (err) {
            return false;
        }
    };

    // --- the world and the selected creature ------------------------------------------------------

    function currentPattern() {
        let p = { values: app.base.values, rows: app.base.rows, cols: app.base.cols };
        if (app.mirrored) p = Pattern.mirrorPattern(p.values, p.rows, p.cols);
        if (app.flipped) p = Pattern.flipPattern(p.values, p.rows, p.cols);
        for (let k = 0; k < app.turns; k++) p = Pattern.rotatePattern(p.values, p.rows, p.cols);
        if (app.angle) p = Pattern.turnPattern(p.values, p.rows, p.cols, app.angle);
        if (app.scale > 1) p = Pattern.scalePattern(p.values, p.rows, p.cols, app.scale);
        return p;
    }
    app.currentPattern = currentPattern;

    function makeWorld(size) {
        app.size = size;
        app.world = new Model.World(size, size, app.rule);
        $('size').value = String(size);
        app.recorder.reset();
        app.recordEvery = size >= 512 ? 2 : 1;
        app.view2d.setWorld(size, size);
        app.emit('world');
    }

    // Smallest offered world that holds the kernel and the pattern with room to move.
    function sizeFor(rule, pattern) {
        const need = Math.max(2 * rule.radius + 1, pattern ? Math.max(pattern.rows, pattern.cols) : 0) * 2.2;
        return SIZES.find((s) => s >= need) || SIZES[SIZES.length - 1];
    }

    function selectCreature(id) {
        const entry = app.creatures().find((c) => c.id === id) || catalogue.creatures[0];
        if (!entry) return;
        app.entry = entry;
        app.base = { values: Pattern.decodeCells(entry), rows: entry.rows, cols: entry.cols };
        app.turns = 0;
        app.mirrored = false;
        app.flipped = false;
        app.angle = 0;
        $('angle').value = '0';
        $('creature').value = entry.id;
        if (entry.rule.kernel === Shapes.LIFE) {
            app.scale = 1;
            $('scale').value = '1';
        }
        applyCreatureRule();
        app.emit('creature');
    }

    // Rule of the creature at the chosen scale (the radius grows with the pattern).
    function applyCreatureRule() {
        const life = app.entry.rule.kernel === Shapes.LIFE;
        const factor = life ? 1 : app.scale;
        const own = Shapes.makeRule(Object.assign({}, app.entry.rule, { radius: app.entry.rule.radius * factor }));
        app.creatureRule = own;
        app.rule = own;
        showRule();
        const pattern = currentPattern();
        makeWorld(Math.max(sizeFor(app.rule, pattern), app.size >= 256 ? app.size : 0));
        resetCreature();
        describeCreature();
        drawRulePlots();
        syncHash();
    }

    function describeCreature() {
        const e = app.entry;
        const r = e.rule;
        const factor = r.kernel === Shapes.LIFE ? 1 : app.scale;
        const speed = e.speed ? `, speed ${(e.speed * factor).toFixed(2)} cells per unit time` : '';
        const family = e.family ? `${e.family} family, ` : '';
        $('creature-notes').textContent = `${family}${e.kind}${speed}. R = ${r.radius * factor}, peaks ${r.peaks.join(', ')}, ` +
            `μ = ${Number(r.mu.toFixed(4))}, σ = ${Number(r.sigma.toFixed(4))}, Δt = ${r.dt}, ${r.kernel} kernel, ${r.growth} growth. ${e.notes || ''}`;
    }

    function resetCreature(cy, cx) {
        const p = currentPattern();
        app.world.clear();
        app.world.place(p.values, p.rows, p.cols, cy, cx);
        app.soupSeed = null;
        app.recorder.reset();
        app.recorder.record(app.world);
        app.dirty = true;
        app.emit('reset');
    }

    function soup(seed) {
        app.seed = Number.isInteger(seed) ? seed : app.seed + 1;
        app.world.clear();
        app.world.seedNoise(new Random(app.seed), 1.5 * app.rule.radius, app.size >> 1, app.size >> 1, 0.5);
        app.soupSeed = app.seed;
        app.recorder.reset();
        app.recorder.record(app.world);
        app.dirty = true;
        app.emit('reset');
        showStatus();
        syncHash();
    }

    function clearWorld() {
        app.world.clear();
        app.soupSeed = null;
        app.recorder.reset();
        app.recorder.record(app.world);
        app.dirty = true;
        app.emit('reset');
        showStatus();
    }

    // --- rule controls ------------------------------------------------------------------------

    const RANGE_IDS = ['radius', 'mu', 'sigma', 'dt'];

    function showRule() {
        const r = app.rule;
        $('radius').value = r.radius;
        $('mu').value = r.mu;
        $('sigma').value = r.sigma;
        $('dt').value = r.dt;
        $('peaks').value = r.peaks.join(', ');
        $('kernel').value = r.kernel;
        $('growth').value = r.growth;
        $('radius').disabled = r.kernel === Shapes.LIFE;
        showOutputs();
        $('rule-error').textContent = '';
        app.emit('rule');
    }

    function showOutputs() {
        $('radius').nextElementSibling.textContent = $('radius').value;
        $('mu').nextElementSibling.textContent = Number($('mu').value).toFixed(3);
        $('sigma').nextElementSibling.textContent = Number($('sigma').value).toFixed(4);
        $('dt').nextElementSibling.textContent = Number($('dt').value).toFixed(2);
        $('rule-t').textContent = `T = 1/Δt = ${Number((1 / Number($('dt').value)).toFixed(2))}`;
    }

    function readRule() {
        const peaks = $('peaks').value.split(/[\s,;]+/).filter(Boolean).map(Number);
        return Shapes.makeRule({
            radius: Number($('radius').value),
            peaks,
            mu: Number($('mu').value),
            sigma: Number($('sigma').value),
            dt: Number($('dt').value),
            kernel: $('kernel').value,
            growth: $('growth').value,
        });
    }

    function setRule(rule) {
        const r = Shapes.makeRule(rule);
        app.world.setRule(r);
        app.rule = app.world.rule;
        app.dirty = true;
        showRule();
        drawRulePlots();
        syncHash();
    }
    app.setRule = setRule;

    function onRuleInput() {
        showOutputs();
        try {
            const rule = readRule();
            if (rule.kernel === Shapes.LIFE && app.world.rule.kernel !== Shapes.LIFE) $('radius').value = '1';
            app.world.setRule(rule);
            app.rule = app.world.rule;
            $('rule-error').textContent = '';
            $('radius').disabled = rule.kernel === Shapes.LIFE;
            if (rule.kernel === Shapes.LIFE) $('radius').value = '1';
            drawRulePlots();
            app.dirty = true;
            app.emit('rule');
            syncHash();
        } catch (err) {
            $('rule-error').textContent = err.message;
        }
    }

    function onSizeChange() {
        const size = Number($('size').value);
        if (2 * app.rule.radius + 1 > size) {
            $('rule-error').textContent = `radius ${app.rule.radius} needs a larger world`;
            $('size').value = String(app.size);
            return;
        }
        makeWorld(size);
        resetCreature();
        syncHash();
    }

    function drawRulePlots() {
        const r = app.rule;
        const xs = [];
        const ks = [];
        if (r.kernel === Shapes.LIFE) {
            Plots.lineChart($('kernel-plot'), [], { xLabel: 'the 3 × 3 neighbourhood: neighbours 1, cell 1/2', xRange: [0, 1], yRange: [0, 1] });
        } else {
            for (let i = 0; i <= 400; i++) {
                const x = (i / 400) * 1.1;
                xs.push(x);
                ks.push(Shapes.shell(x, r.peaks, r.kernel));
            }
            Plots.lineChart($('kernel-plot'), [{ x: xs, y: ks, colour: '#f0a24a' }], {
                xLabel: 'distance / R', xRange: [0, 1.1], yRange: [0, Math.max(...r.peaks) * 1.08],
            });
        }
        const top = Math.min(1, Math.max(2 * r.mu, r.mu + 6 * r.sigma));
        const us = [];
        const gs = [];
        const g = Shapes.GROWTH_MAPS[r.growth];
        for (let i = 0; i <= 600; i++) {
            const u = (i / 600) * top;
            us.push(u);
            gs.push(g(u, r.mu, r.sigma));
        }
        Plots.lineChart($('growth-plot'), [{ x: us, y: gs, colour: '#5fb4d9' }], {
            xLabel: 'potential u', xRange: [0, top], yRange: [-1.1, 1.1],
            vlines: [{ x: r.mu }], hlines: [{ y: 0 }],
        });
        $('calc').textContent = calculations(r);
    }

    // The formulas of the rule with its numbers filled in.
    function calculations(r) {
        const lines = [];
        const f = (v) => Number(v.toPrecision(5));
        if (r.kernel === Shapes.LIFE) {
            lines.push('kernel   K = 3 x 3 Moore neighbourhood: neighbours 1, cell 0.5, divided by 8.5');
            lines.push('         u = (n + A/2) / 8.5 for n live neighbours');
        } else {
            const rings = r.peaks.length;
            lines.push(`kernel   R = ${r.radius} cells, B = ${rings} ring${rings > 1 ? 's' : ''}, beta = (${r.peaks.join(', ')})`);
            lines.push(`         K_s(r) = beta_i * core(B r - (i-1)) on ring i, r = |x| / R < 1`);
            const core = { polynomial: '(4 c (1 - c))^4', exponential: 'exp(4 - 1 / (c (1 - c)))', rectangle: '1 for 1/4 <= c <= 3/4, else 0' }[r.kernel];
            lines.push(`         core(c) = ${core}`);
            lines.push(`         K = K_s / ${f(world().patch.total)}   (the sum of K_s over the ${world().patch.size} x ${world().patch.size} cells)`);
        }
        const growth = {
            polynomial: `G(u) = 2 max(0, 1 - (u - ${f(r.mu)})^2 / (9 * ${f(r.sigma)}^2))^4 - 1`,
            gaussian: `G(u) = 2 exp(-(u - ${f(r.mu)})^2 / (2 * ${f(r.sigma)}^2)) - 1`,
            rectangle: `G(u) = +1 if |u - ${f(r.mu)}| <= ${f(r.sigma)}, else -1`,
        }[r.growth];
        lines.push(`growth   ${growth}`);
        lines.push(`update   U = K * A (FFT, torus), A <- clip(A + ${r.dt} * G(U), 0, 1)`);
        lines.push(`         T = 1 / dt = ${f(1 / r.dt)} steps per unit of time`);
        return lines.join('\n');
    }

    function world() {
        return app.world;
    }

    // --- drawing --------------------------------------------------------------------------------

    const canvas = $('world');
    const off = document.createElement('canvas');
    let offCtx = null;
    let image = null;
    let image32 = null;
    const lutCache = new Map();

    // 256 entries of packed little-endian RGBA for a palette.
    function lut(name, reverse) {
        const key = `${name}/${reverse}`;
        if (!lutCache.has(key)) {
            const table = Colours.table(name, reverse);
            const packed = new Uint32Array(256);
            for (let i = 0; i < 256; i++) packed[i] = (255 << 24) | (table[3 * i + 2] << 16) | (table[3 * i + 1] << 8) | table[3 * i];
            lutCache.set(key, { table, packed });
        }
        return lutCache.get(key);
    }
    app.lut = lut;

    // Write the colour of each value (value * scale + offset mapped onto 0..1) into the image.
    function paint(values, scale, offset, packed) {
        const n = values.length;
        const out = app.wantIndices ? (app.indices = app.indices && app.indices.length === n ? app.indices : new Uint8Array(n)) : null;
        for (let k = 0; k < n; k++) {
            const v = values[k] * scale + offset;
            const i = v <= 0 ? 0 : v >= 1 ? 255 : (v * 255 + 0.5) | 0;
            image32[k] = packed[i];
            if (out) out[k] = i;
        }
    }

    // Draw the current view's field into the off-screen image; returns the palette used.
    function fillImage() {
        const w = app.world;
        if (off.width !== w.cols || off.height !== w.rows || !image) {
            off.width = w.cols;
            off.height = w.rows;
            offCtx = off.getContext('2d');
            image = offCtx.createImageData(w.cols, w.rows);
            image32 = new Uint32Array(image.data.buffer);
        }
        const colours = lut(app.view === 'growth' ? 'signed' : app.palette, app.view === 'growth' ? false : app.reverse);
        if (app.view === 'kernel') {
            const p = w.patch;
            let peak = 0;
            for (const v of p.values) peak = Math.max(peak, v);
            const R = (p.size - 1) / 2;
            const grid = new Float64Array(w.rows * w.cols);
            for (let i = 0; i < p.size; i++) {
                for (let j = 0; j < p.size; j++) grid[((w.rows >> 1) - R + i) * w.cols + (w.cols >> 1) - R + j] = p.values[i * p.size + j] / peak;
            }
            paint(grid, 1, 0, colours.packed);
        } else if (app.view === 'potential') {
            paint(w.fields().potential, 1 / (2 * w.rule.mu), 0, colours.packed); // mu sits in the middle of the colour map
        } else if (app.view === 'growth') {
            paint(w.fields().growth, 0.5, 0.5, colours.packed);
        } else {
            paint(w.cells, 1, 0, colours.packed);
        }
        offCtx.putImageData(image, 0, 0);
        return colours;
    }

    function overlay(ctx, toScreen, cell) {
        if (!app.hover || app.hideOverlay) return;
        const [x, y] = toScreen(app.hover.x + 0.5, app.hover.y + 0.5);
        const tool = $('tool').value;
        const radius = tool === 'place' ? app.rule.radius : Number($('brush').value) || 6;
        ctx.strokeStyle = 'rgba(255,255,255,0.5)';
        ctx.setLineDash([3, 3]);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(x, y, radius * cell, 0, 2 * Math.PI);
        ctx.stroke();
        ctx.setLineDash([]);
    }

    function render() {
        if (app.follow && app.view !== 'kernel') {
            const s = app.recorder.samples[app.recorder.samples.length - 1];
            if (s && s.mass > 0) app.view2d.centreOn(s.row, s.col);
        }
        const colours = fillImage();
        app.view2d.draw(off, overlay);
        app.dirty = false;
        app.emit('draw', colours);
    }
    app.render = render;

    // --- the animation loop -------------------------------------------------------------------

    function advance(count) {
        const t0 = performance.now();
        let done = 0;
        while (done < count) {
            app.world.step(1);
            done++;
            if (performance.now() - t0 > FRAME_BUDGET_MS) break;
        }
        const ms = performance.now() - t0;
        app.stepMillis = app.stepMillis ? 0.85 * app.stepMillis + 0.15 * (ms / done) : ms / done;
        return done;
    }

    let lastFrameTime = 0;
    function frame(now) {
        const dt = lastFrameTime ? Math.min(0.1, (now - lastFrameTime) / 1000) : 1 / 60;
        lastFrameTime = now;
        let moving = app.view2d.animate(dt);
        if (app.running) {
            const done = advance(app.stepsPerFrame);
            app.frames++;
            if (app.frames % app.recordEvery === 0) app.recorder.record(app.world);
            const rate = done / Math.max(dt, 1e-3);
            app.stepsPerSecond = app.stepsPerSecond ? 0.95 * app.stepsPerSecond + 0.05 * rate : rate;
            app.dirty = true;
            if (app.frames % 6 === 0) showStatus();
        }
        if (app.dirty || moving) render();
        app.emit('frame');
        if (hostHidden) {
            looping = false;
            lastFrameTime = 0;
            return;
        }
        requestAnimationFrame(frame);
    }

    // Embedded in another page (?embed=1, the documentation site): the host says when the demo is out of
    // sight with { type: 'docs-demo', visible }; the loop stops until it is back.
    let hostHidden = false;
    let looping = true;
    window.addEventListener('message', (event) => {
        const data = event.data;
        if ((event.origin !== location.origin && event.origin !== 'null') || !data || data.type !== 'docs-demo') return;
        hostHidden = data.visible === false;
        if (!hostHidden && !looping) {
            looping = true;
            requestAnimationFrame(frame);
        }
    });

    function setRunning(on) {
        app.running = on;
        $('play').textContent = on ? 'Pause' : 'Play';
        showStatus();
        app.emit('running');
    }

    function stepOnce() {
        setRunning(false);
        app.world.step(1);
        app.recorder.record(app.world);
        app.dirty = true;
        showStatus();
    }

    function showStatus() {
        const w = app.world;
        const speed = app.running && app.stepsPerSecond ? ` · ${Math.round(app.stepsPerSecond)} steps/s` : '';
        const ms = app.stepMillis ? ` · ${app.stepMillis.toFixed(1)} ms per step` : '';
        const zoom = app.view2d.targetZoom !== 1 ? ` · zoom ${app.view2d.targetZoom.toFixed(1)}×` : '';
        $('status').textContent = `step ${w.steps} · t = ${w.time.toFixed(1)} · ${app.size} × ${app.size}` +
            `${app.soupSeed !== null ? ` · soup seed ${app.soupSeed}` : ''}${ms}${speed}${zoom}${app.running ? '' : ' · paused'}`;
        $('badge').textContent = app.running ? '' : 'paused';
    }
    app.showStatus = showStatus;

    // --- mouse and touch ------------------------------------------------------------------------

    function localPoint(event) {
        const rect = canvas.getBoundingClientRect();
        return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    }

    function cellAt(event) {
        const p = localPoint(event);
        return app.view2d.cellIndexAt(p.x, p.y);
    }

    function applyTool(event, first) {
        const cell = cellAt(event);
        app.hover = cell;
        const tool = $('tool').value;
        if (tool === 'place') {
            if (first) {
                const p = currentPattern();
                app.world.place(p.values, p.rows, p.cols, cell.y, cell.x, 'set');
                app.soupSeed = null;
            }
        } else {
            const r = Number($('brush').value) || 6;
            app.world.brush(cell.y, cell.x, r, tool === 'paint' ? 1 : 0, tool === 'paint' ? 0.35 : 1);
        }
        if (!app.running) app.recorder.record(app.world);
        app.dirty = true;
    }

    const pointers = new Map();
    let gesture = null; // { kind: 'tool' | 'pan' | 'pinch', ... }

    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', (e) => {
        canvas.setPointerCapture(e.pointerId);
        pointers.set(e.pointerId, localPoint(e));
        if (pointers.size === 2) {
            const [a, b] = [...pointers.values()];
            gesture = { kind: 'pinch', distance: Math.hypot(a.x - b.x, a.y - b.y), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
        } else if (e.button === 1 || e.button === 2 || e.shiftKey) {
            gesture = { kind: 'pan', last: localPoint(e) };
        } else {
            gesture = { kind: 'tool' };
            applyTool(e, true);
        }
    });
    canvas.addEventListener('pointermove', (e) => {
        if (!pointers.has(e.pointerId)) {
            app.hover = cellAt(e);
            app.dirty = true;
            return;
        }
        const p = localPoint(e);
        pointers.set(e.pointerId, p);
        if (!gesture) return;
        if (gesture.kind === 'pinch' && pointers.size === 2) {
            const [a, b] = [...pointers.values()];
            const distance = Math.hypot(a.x - b.x, a.y - b.y);
            const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
            if (gesture.distance > 0) app.view2d.zoomAt(distance / gesture.distance, mid.x, mid.y);
            if (!app.follow) app.view2d.panBy(mid.x - gesture.mid.x, mid.y - gesture.mid.y);
            app.view2d.zoom = app.view2d.targetZoom;
            gesture.distance = distance;
            gesture.mid = mid;
            app.dirty = true;
        } else if (gesture.kind === 'pan') {
            if (!app.follow) app.view2d.panBy(p.x - gesture.last.x, p.y - gesture.last.y);
            gesture.last = p;
            app.dirty = true;
        } else if (gesture.kind === 'tool') {
            applyTool(e, false);
        }
    });
    const release = (e) => {
        pointers.delete(e.pointerId);
        if (pointers.size === 0) gesture = null;
        else if (pointers.size === 1) gesture = { kind: 'pan', last: [...pointers.values()][0] };
    };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    canvas.addEventListener('pointerleave', (e) => {
        if (!pointers.has(e.pointerId)) {
            app.hover = null;
            app.dirty = true;
        }
    });
    canvas.addEventListener('wheel', (e) => {
        e.preventDefault();
        const p = localPoint(e);
        app.view2d.zoomAt(Math.exp(-e.deltaY * 0.0016), p.x, p.y);
        showStatus();
    }, { passive: false });
    canvas.addEventListener('dblclick', () => { app.view2d.reset(); showStatus(); });

    // --- keyboard -----------------------------------------------------------------------------

    function cycleCreature(delta) {
        const list = Array.from($('creature').options).map((o) => o.value);
        const i = list.indexOf(app.entry ? app.entry.id : list[0]);
        selectCreature(list[(i + delta + list.length) % list.length]);
    }

    function setSpeed(delta) {
        const options = Array.from($('speed').options).map((o) => Number(o.value));
        const i = Math.max(0, Math.min(options.length - 1, options.indexOf(app.stepsPerFrame) + delta));
        app.stepsPerFrame = options[i];
        $('speed').value = String(options[i]);
    }

    function cycle(select, delta = 1) {
        const options = Array.from(select.options);
        select.selectedIndex = (select.selectedIndex + delta + options.length) % options.length;
        select.dispatchEvent(new Event('change'));
    }

    function zoomBy(f) {
        app.view2d.zoomAt(f);
        showStatus();
    }

    function shiftWorld(dy, dx) {
        app.world.shift(dy, dx);
        if (!app.running) app.recorder.record(app.world);
        app.dirty = true;
    }

    function showTab(name, focus = false) {
        if (!TABS.includes(name)) return;
        app.tab = name;
        for (const t of TABS) {
            const button = $(`tab-${t}-b`);
            const on = t === name;
            button.setAttribute('aria-selected', String(on));
            button.tabIndex = on ? 0 : -1;
            $(`tab-${t}`).hidden = !on;
            if (on && focus) button.focus();
        }
        app.emit('tab', name);
    }
    app.showTab = showTab;

    function openHelp() {
        const dialog = $('help');
        if (typeof dialog.showModal === 'function') {
            if (!dialog.open) dialog.showModal();
        } else {
            dialog.setAttribute('open', '');
        }
    }

    document.addEventListener('keydown', (e) => {
        const tag = e.target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.ctrlKey || e.metaKey) return;
        if (e.target.closest && e.target.closest('dialog[open]') && e.key !== '?') return;
        if (e.target.getAttribute && e.target.getAttribute('role') === 'tab' && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
        if (e.target.id === 'plot3d' || e.target.id === 'beta-cube') return; // the 3D plots use the arrow keys themselves
        const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
        if (e.shiftKey && k.startsWith('Arrow')) {
            const n = e.altKey ? 10 : 1;
            const d = { ArrowUp: [-n, 0], ArrowDown: [n, 0], ArrowLeft: [0, -n], ArrowRight: [0, n] }[k];
            e.preventDefault();
            shiftWorld(d[0], d[1]);
            return;
        }
        if (e.altKey) return;
        const actions = {
            ' ': () => setRunning(!app.running),
            n: stepOnce, ArrowRight: stepOnce,
            r: () => resetCreature(),
            s: () => soup(),
            c: clearWorld,
            '[': () => cycleCreature(-1), ']': () => cycleCreature(1),
            t: () => $('rotate').click(),
            m: () => $('mirror').click(),
            y: () => $('flip').click(),
            v: () => cycle($('view')),
            k: () => cycle($('palette')),
            f: () => $('follow').click(),
            '+': () => setSpeed(1), '=': () => setSpeed(1), '-': () => setSpeed(-1),
            z: () => zoomBy(1.4), x: () => zoomBy(1 / 1.4), 0: () => { app.view2d.reset(); showStatus(); },
            p: () => app.exports.png(), g: () => app.exports.toggleGif(), w: () => app.exports.toggleVideo(),
            l: () => app.exports.copyLink(),
            '?': openHelp, h: openHelp,
        };
        for (let i = 0; i < TABS.length; i++) actions[String(i + 1)] = () => showTab(TABS[i], true);
        const action = actions[k];
        if (action) {
            e.preventDefault();
            action();
        }
    });

    // --- link state -----------------------------------------------------------------------------

    let hashTimer = null;
    let lastHash = '';
    function currentState() {
        const e = app.entry;
        const custom = !e || e.id === 'custom' || e.id === 'link';
        const own = app.creatureRule;
        const sameRule = own && JSON.stringify(own) === JSON.stringify(app.rule);
        const state = {
            creature: custom ? null : e.id,
            rule: sameRule && !custom ? null : app.rule,
            scale: app.scale, turns: app.turns, mirrored: app.mirrored, size: app.size, palette: app.palette,
            reverse: app.reverse, view: app.view, smooth: app.view2d.smooth, follow: app.follow,
            seed: app.soupSeed,
        };
        if (custom && app.base) state.pattern = { rows: app.base.rows, cols: app.base.cols, cells: Pattern.encodeCells(app.base.values) };
        return state;
    }
    app.currentState = currentState;

    function linkText() {
        return `${location.href.split('#')[0]}#${State.encodeState(currentState(), Colours.names)}`;
    }
    app.linkText = linkText;

    function syncHash() {
        clearTimeout(hashTimer);
        hashTimer = setTimeout(() => {
            try {
                lastHash = State.encodeState(currentState(), Colours.names);
                history.replaceState(null, '', `#${lastHash}`);
            } catch (err) {
                // file:// pages in some browsers refuse; the link button still works
            }
        }, 250);
    }
    app.syncHash = syncHash;

    // Apply a decoded link state (see state.js); returns the warnings.
    function applyState(state) {
        if (state.scale) { app.scale = state.scale; $('scale').value = String(state.scale); }
        if (state.size) app.size = state.size;
        if (state.palette) { app.palette = state.palette; $('palette').value = state.palette; }
        if (state.reverse !== undefined) { app.reverse = state.reverse; $('reverse').checked = state.reverse; }
        if (state.view) { app.view = state.view; $('view').value = state.view; }
        if (state.smooth !== undefined) { app.view2d.smooth = state.smooth; $('smooth').checked = state.smooth; }
        if (state.follow !== undefined) { app.follow = state.follow; $('follow').checked = state.follow; }
        if (state.pattern) {
            const entry = { id: 'link', name: 'Linked pattern', kind: 'unknown', family: '', rule: state.rule || Shapes.DEFAULT_RULE, rows: state.pattern.rows, cols: state.pattern.cols, cells: state.pattern.cells, speed: 0, notes: 'from the link' };
            loadEntry(entry, state.rule);
        } else if (state.creature && app.creatures().some((c) => c.id === state.creature)) {
            selectCreature(state.creature);
        } else {
            selectCreature($('creature').options[0] ? $('creature').options[0].value : undefined);
        }
        if (state.turns) app.turns = state.turns;
        if (state.mirrored) app.mirrored = true;
        if (state.turns || state.mirrored) resetCreature();
        if (state.rule) setRule(state.rule);
        if (state.seed !== undefined) soup(state.seed);
    }

    // Place a validated catalogue entry as the current creature.
    function loadEntry(entry, rule) {
        app.entry = entry;
        app.base = { values: Pattern.decodeCells(entry), rows: entry.rows, cols: entry.cols };
        app.turns = 0;
        app.mirrored = false;
        app.flipped = false;
        app.angle = 0;
        $('angle').value = '0';
        app.scale = 1;
        $('scale').value = '1';
        app.rule = Shapes.makeRule(rule || entry.rule);
        app.creatureRule = app.rule;
        showRule();
        makeWorld(Math.max(sizeFor(app.rule, app.base), app.size));
        resetCreature();
        describeCreature();
        drawRulePlots();
        app.emit('creature');
        syncHash();
    }
    app.loadEntry = loadEntry;

    // --- wiring -------------------------------------------------------------------------------

    function fillSelects() {
        for (const name of Colours.names) $('palette').appendChild(new Option(name, name));
        for (const kind of KIND_ORDER) $('kind-filter').appendChild(new Option(kind, kind));
        fillCreatureSelect();
    }

    // The creature menu, grouped by family (catalogue order within a family), honouring the kind filter.
    function fillCreatureSelect() {
        const select = $('creature');
        const filter = $('kind-filter').value;
        const keep = app.entry ? app.entry.id : null;
        select.textContent = '';
        const groups = new Map();
        for (const c of app.creatures()) {
            if (filter && c.kind !== filter) continue;
            const family = c.family || (c.kind === 'unknown' ? 'other' : `${c.kind}s`);
            if (!groups.has(family)) {
                const group = document.createElement('optgroup');
                group.label = family;
                groups.set(family, group);
                select.appendChild(group);
            }
            groups.get(family).appendChild(new Option(`${c.name} (R ${c.rule.radius}, μ ${Number(c.rule.mu.toFixed(3))}, σ ${Number(c.rule.sigma.toFixed(4))})`, c.id));
        }
        if (keep && select.querySelector(`option[value="${CSS.escape(keep)}"]`)) select.value = keep;
        app.emit('library');
    }
    app.fillCreatureSelect = fillCreatureSelect;

    function wire() {
        $('play').addEventListener('click', () => setRunning(!app.running));
        $('step').addEventListener('click', stepOnce);
        $('reset').addEventListener('click', () => resetCreature());
        $('soup').addEventListener('click', () => soup());
        $('clear').addEventListener('click', clearWorld);
        $('speed').addEventListener('change', () => { app.stepsPerFrame = Number($('speed').value); });
        $('view').addEventListener('change', () => { app.view = $('view').value; app.dirty = true; syncHash(); });
        $('palette').addEventListener('change', () => { app.palette = $('palette').value; app.dirty = true; syncHash(); });
        $('reverse').addEventListener('change', () => { app.reverse = $('reverse').checked; app.dirty = true; syncHash(); });
        $('smooth').addEventListener('change', () => { app.view2d.smooth = $('smooth').checked; app.dirty = true; syncHash(); });
        $('follow').addEventListener('change', () => { app.follow = $('follow').checked; app.dirty = true; syncHash(); });
        $('zoom-in').addEventListener('click', () => zoomBy(1.4));
        $('zoom-out').addEventListener('click', () => zoomBy(1 / 1.4));
        $('zoom-fit').addEventListener('click', () => { app.view2d.reset(); showStatus(); });
        $('creature').addEventListener('change', () => selectCreature($('creature').value));
        $('kind-filter').addEventListener('change', fillCreatureSelect);
        $('scale').addEventListener('change', () => { app.scale = Number($('scale').value); applyCreatureRule(); });
        $('rotate').addEventListener('click', () => { app.turns = (app.turns + 1) % 4; resetCreature(); syncHash(); });
        $('mirror').addEventListener('click', () => { app.mirrored = !app.mirrored; resetCreature(); syncHash(); });
        $('flip').addEventListener('click', () => { app.flipped = !app.flipped; resetCreature(); });
        $('angle').addEventListener('change', () => {
            const a = Number($('angle').value);
            app.angle = Number.isFinite(a) ? ((a % 360) + 360) % 360 : 0;
            resetCreature();
        });
        for (const id of RANGE_IDS) $(id).addEventListener('input', onRuleInput);
        for (const id of ['peaks', 'kernel', 'growth']) $(id).addEventListener('change', onRuleInput);
        $('size').addEventListener('change', onSizeChange);
        $('rule-life').addEventListener('click', () => {
            setRule(Shapes.LIFE_RULE);
            if (app.world.rows < 8) onSizeChange();
        });
        $('rule-restore').addEventListener('click', () => {
            if (app.creatureRule) setRule(app.creatureRule);
        });
        $('help-open').addEventListener('click', openHelp);
        window.addEventListener('resize', () => { app.dirty = true; drawRulePlots(); app.emit('resize'); });
        window.addEventListener('hashchange', () => {
            if (location.hash.replace(/^#/, '') === lastHash) return;
            const parsed = State.decodeState(location.hash, Colours.names);
            applyState(parsed.state);
            app.notice(parsed.warnings.join('; '), parsed.warnings.length > 0);
        });
        // Tabs: click, and the arrow keys move between them.
        const tabs = $('tabs');
        tabs.addEventListener('click', (e) => {
            const b = e.target.closest('[role=tab]');
            if (b) showTab(b.id.replace(/^tab-|-b$/g, ''));
        });
        tabs.addEventListener('keydown', (e) => {
            const i = TABS.indexOf(app.tab);
            const n = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: TABS.length - 1 }[e.key];
            if (n !== undefined) {
                e.preventDefault();
                showTab(TABS[(n + TABS.length) % TABS.length], true);
            }
        });
    }

    Object.assign(app, {
        selectCreature, soup, stepOnce, setRunning, resetCreature, clearWorld, makeWorld, sizeFor, applyState,
        showRule, drawRulePlots, onSizeChange, TABS, cycleCreature,
    });

    // The three scripts after this one (panels, exports, start) finish the set-up; start.js runs it.
    app.boot = () => {
        app.view2d = new WorldView(canvas);
        loadMine();
        fillSelects();
        wire();
        const parsed = State.decodeState(location.hash, Colours.names);
        if (catalogue.creatures.length) {
            if (Object.keys(parsed.state).length) applyState(parsed.state);
            else selectCreature($('creature').options[0].value);
        } else {
            makeWorld(128);
        }
        if (parsed.warnings.length) app.notice(parsed.warnings.join('; '), true);
        showTab('creature');
        showStatus();
        requestAnimationFrame(frame);
    };
})();
