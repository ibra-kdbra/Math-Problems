// The interactive page: wires the controls to a LeniaModel.World, draws the fields and the plots,
// and handles the mouse, the keyboard and the PNG / GIF / pattern exports.
(function () {
    'use strict';

    const Model = window.LeniaModel;
    const Colours = window.LeniaColours;
    const Plots = window.LeniaPlots;
    const { GifEncoder } = window.LeniaGif;
    const { Random } = window.LeniaRandom;
    const catalogue = window.LeniaCreatures || { creatures: [] };
    const $ = (id) => document.getElementById(id);

    const VIEWS = ['cells', 'potential', 'growth', 'kernel'];
    const KIND_ORDER = ['glider', 'orbiter', 'rotator', 'oscillator', 'stationary', 'unknown'];
    const GIF_FRAMES = 120;

    const app = {
        world: null,
        rule: Model.makeRule(),
        size: 128,
        running: true,
        stepsPerFrame: 2,
        view: 'cells',
        palette: 'ember',
        follow: false,
        entry: null, // catalogue entry of the selected creature
        base: null, // its decoded pattern
        scale: 2,
        turns: 0,
        mirrored: false,
        seed: 0,
        recorder: new Model.Recorder(1500),
        gif: null,
        lastGif: null,
        hover: null,
        frames: 0,
        stepMillis: 0,
    };
    window.leniaApp = app;

    // --- the world and the selected creature --------------------------------------------------

    function currentPattern() {
        let p = { values: app.base.values, rows: app.base.rows, cols: app.base.cols };
        if (app.mirrored) p = Model.mirrorPattern(p.values, p.rows, p.cols);
        for (let k = 0; k < app.turns; k++) p = Model.rotatePattern(p.values, p.rows, p.cols);
        if (app.scale > 1) p = Model.scalePattern(p.values, p.rows, p.cols, app.scale);
        return p;
    }

    function makeWorld(size) {
        app.size = size;
        app.world = new Model.World(size, size, app.rule);
        $('size').value = String(size);
        app.recorder.reset();
    }

    // Smallest offered world that holds the kernel and the pattern with room to move.
    function sizeFor(rule, pattern) {
        const need = Math.max(2 * rule.radius + 1, pattern ? Math.max(pattern.rows, pattern.cols) : 0) * 2.2;
        return [64, 128, 256].find((s) => s >= need) || 256;
    }

    function selectCreature(id) {
        const entry = catalogue.creatures.find((c) => c.id === id) || catalogue.creatures[0];
        if (!entry) return;
        app.entry = entry;
        app.base = { values: Model.decodeCells(entry), rows: entry.rows, cols: entry.cols };
        app.turns = 0;
        app.mirrored = false;
        $('creature').value = entry.id;
        applyCreatureRule();
    }

    // Rule of the creature at the chosen scale (the radius grows with the pattern).
    function applyCreatureRule() {
        const rule = Object.assign({}, app.entry.rule, { radius: app.entry.rule.radius * app.scale });
        app.rule = Model.makeRule(rule);
        showRule();
        const pattern = currentPattern();
        makeWorld(Math.max(sizeFor(app.rule, pattern), app.size === 256 ? 256 : 0));
        resetCreature();
        describeCreature();
        drawRulePlots();
    }

    function describeCreature() {
        const e = app.entry;
        const r = e.rule;
        const speed = e.speed ? `, speed ${(e.speed * app.scale).toFixed(2)} cells per unit time` : '';
        $('creature-notes').textContent = `${e.kind}${speed}. R = ${r.radius * app.scale}, peaks ${r.peaks.join(', ')}, ` +
            `μ = ${r.mu}, σ = ${r.sigma}, Δt = ${r.dt}, ${r.kernel} kernel, ${r.growth} growth. ${e.notes || ''}`;
    }

    function resetCreature(cy, cx) {
        const p = currentPattern();
        app.world.clear();
        app.world.place(p.values, p.rows, p.cols, cy, cx);
        app.recorder.reset();
        app.recorder.record(app.world);
        render();
    }

    function soup() {
        app.seed += 1;
        app.world.clear();
        app.world.seedNoise(new Random(app.seed), 1.5 * app.rule.radius, app.size >> 1, app.size >> 1, 0.5);
        app.recorder.reset();
        app.recorder.record(app.world);
        render();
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
        showOutputs();
        $('rule-error').textContent = '';
    }

    function showOutputs() {
        $('radius').nextElementSibling.textContent = $('radius').value;
        $('mu').nextElementSibling.textContent = Number($('mu').value).toFixed(3);
        $('sigma').nextElementSibling.textContent = Number($('sigma').value).toFixed(4);
        $('dt').nextElementSibling.textContent = Number($('dt').value).toFixed(2);
    }

    function readRule() {
        const peaks = $('peaks').value.split(/[\s,;]+/).filter(Boolean).map(Number);
        return Model.makeRule({
            radius: Number($('radius').value),
            peaks,
            mu: Number($('mu').value),
            sigma: Number($('sigma').value),
            dt: Number($('dt').value),
            kernel: $('kernel').value,
            growth: $('growth').value,
        });
    }

    function onRuleInput() {
        showOutputs();
        try {
            const rule = readRule();
            app.world.setRule(rule);
            app.rule = app.world.rule;
            $('rule-error').textContent = '';
            drawRulePlots();
            if (!app.running) render();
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
    }

    function drawRulePlots() {
        const r = app.rule;
        const xs = [];
        const ks = [];
        for (let i = 0; i <= 400; i++) {
            const x = (i / 400) * 1.1;
            xs.push(x);
            ks.push(Model.shell(x, r.peaks, r.kernel));
        }
        Plots.lineChart($('kernel-plot'), [{ x: xs, y: ks, colour: '#f0a24a' }], {
            xLabel: 'distance / R', xRange: [0, 1.1], yRange: [0, Math.max(...r.peaks) * 1.08],
        });
        const top = Math.min(1, Math.max(2 * r.mu, r.mu + 6 * r.sigma));
        const us = [];
        const gs = [];
        const g = Model.GROWTH_MAPS[r.growth];
        for (let i = 0; i <= 600; i++) {
            const u = (i / 600) * top;
            us.push(u);
            gs.push(g(u, r.mu, r.sigma));
        }
        Plots.lineChart($('growth-plot'), [{ x: us, y: gs, colour: '#5fb4d9' }], {
            xLabel: 'potential u', xRange: [0, top], yRange: [-1.1, 1.1],
            vlines: [{ x: r.mu }], hlines: [{ y: 0 }],
        });
    }

    // --- drawing ------------------------------------------------------------------------------

    const canvas = $('world');
    const ctx = canvas.getContext('2d');
    const off = document.createElement('canvas');
    let offCtx = null;
    let image = null;
    let tables = {};

    function colourTable(name) {
        if (!tables[name]) tables[name] = Colours.table(name);
        return tables[name];
    }

    // Palette indices (0..255) of the current view, rolled so the followed centre is in the middle.
    function viewIndices() {
        const w = app.world;
        const n = w.rows * w.cols;
        const out = new Uint8Array(n);
        let source;
        let map;
        if (app.view === 'kernel') {
            source = new Float64Array(n);
            const p = w.patch;
            let peak = 0;
            for (const v of p.values) peak = Math.max(peak, v);
            const R = (p.size - 1) / 2;
            for (let i = 0; i < p.size; i++) {
                for (let j = 0; j < p.size; j++) {
                    source[((w.rows >> 1) - R + i) * w.cols + (w.cols >> 1) - R + j] = p.values[i * p.size + j] / peak;
                }
            }
            map = (v) => v;
        } else if (app.view === 'potential') {
            source = w.fields().potential;
            const scale = 1 / (2 * w.rule.mu); // the growth centre mu sits in the middle of the colour map
            map = (v) => v * scale;
        } else if (app.view === 'growth') {
            source = w.fields().growth;
            map = (v) => (v + 1) / 2;
        } else {
            source = w.cells;
            map = (v) => v;
        }
        const [dy, dx] = followShift();
        for (let y = 0; y < w.rows; y++) {
            const sy = (y - dy + w.rows) % w.rows;
            for (let x = 0; x < w.cols; x++) {
                const sx = (x - dx + w.cols) % w.cols;
                const v = map(source[sy * w.cols + sx]);
                out[y * w.cols + x] = v <= 0 ? 0 : v >= 1 ? 255 : Math.round(v * 255);
            }
        }
        return out;
    }

    function followShift() {
        if (!app.follow || app.view === 'kernel') return [0, 0];
        const s = app.recorder.samples[app.recorder.samples.length - 1];
        if (!s || s.mass <= 0) return [0, 0];
        return [(app.world.rows >> 1) - Math.round(s.row), (app.world.cols >> 1) - Math.round(s.col)];
    }

    function render() {
        const w = app.world;
        if (off.width !== w.cols || off.height !== w.rows || !image) {
            off.width = w.cols;
            off.height = w.rows;
            offCtx = off.getContext('2d');
            image = offCtx.createImageData(w.cols, w.rows);
        }
        const indices = viewIndices();
        const table = colourTable(app.view === 'growth' ? 'signed' : app.palette);
        const data = image.data;
        for (let k = 0; k < indices.length; k++) {
            const c = 3 * indices[k];
            data[4 * k] = table[c];
            data[4 * k + 1] = table[c + 1];
            data[4 * k + 2] = table[c + 2];
            data[4 * k + 3] = 255;
        }
        offCtx.putImageData(image, 0, 0);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(off, 0, 0, canvas.width, canvas.height);
        if (app.hover) {
            // Outline of the kernel's reach around the pointer.
            const cell = canvas.width / w.cols;
            ctx.strokeStyle = 'rgba(255,255,255,0.35)';
            ctx.setLineDash([3, 3]);
            ctx.beginPath();
            ctx.arc((app.hover.x + 0.5) * cell, (app.hover.y + 0.5) * cell, app.rule.radius * cell, 0, 2 * Math.PI);
            ctx.stroke();
            ctx.setLineDash([]);
        }
        if (app.gif) captureGifFrame(indices, table);
    }

    // --- statistics ---------------------------------------------------------------------------

    const STAT_ROWS = [
        ['step', (s) => String(s.step)],
        ['time', (s) => s.time.toFixed(1)],
        ['mass ∑A', (s) => s.mass.toFixed(2)],
        ['mass change rate', (s) => s.growth.toFixed(3)],
        ['area (A > 0.1)', (s) => String(s.area)],
        ['centre (row, column)', (s) => `${s.row.toFixed(1)}, ${s.col.toFixed(1)}`],
        ['speed (cells / time)', (s) => s.speed.toFixed(3)],
        ['heading', (s) => (s.speed > 1e-3 ? `${s.heading.toFixed(0)}°` : '–')],
        ['radius of gyration', (s) => s.gyration.toFixed(2)],
        ['peak value', (s) => s.peak.toFixed(3)],
    ];

    function buildStatsTable() {
        const body = $('stats').tBodies[0];
        for (const [label] of STAT_ROWS) {
            const tr = body.insertRow();
            const th = document.createElement('th');
            th.textContent = label;
            tr.appendChild(th);
            tr.insertCell();
        }
    }

    function showStats() {
        const samples = app.recorder.samples;
        const s = samples[samples.length - 1];
        if (!s) return;
        const rows = $('stats').tBodies[0].rows;
        STAT_ROWS.forEach(([, fmt], i) => { rows[i].cells[1].textContent = fmt(s); });
        const key = $('series').value;
        Plots.lineChart($('series-plot'), [{
            x: samples.map((q) => q.time),
            y: samples.map((q, i) => (i === 0 && (key === 'speed' || key === 'growth') ? NaN : q[key])),
            colour: '#8fd18b',
        }], { xLabel: 'time' });
        const ms = app.stepMillis ? ` · ${app.stepMillis.toFixed(1)} ms per step` : '';
        $('status').textContent = `step ${s.step} · t = ${s.time.toFixed(1)} · ${app.size} × ${app.size}` +
            `${app.seed ? ` · soup seed ${app.seed}` : ''}${ms}${app.running ? '' : ' · paused'}`;
    }

    // --- the animation loop -------------------------------------------------------------------

    function advance(count) {
        const t0 = performance.now();
        app.world.step(count);
        app.stepMillis = 0.9 * app.stepMillis + 0.1 * ((performance.now() - t0) / count);
        app.recorder.record(app.world);
    }

    function frame() {
        if (app.running) {
            advance(app.stepsPerFrame);
            render();
            if (app.frames++ % 4 === 0) showStats();
        }
        requestAnimationFrame(frame);
    }

    function setRunning(on) {
        app.running = on;
        $('play').textContent = on ? 'Pause' : 'Play';
        showStats();
    }

    function stepOnce() {
        setRunning(false);
        advance(1);
        render();
        showStats();
    }

    // --- exports ------------------------------------------------------------------------------

    function download(blob, name) {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    }

    function savePng() {
        canvas.toBlob((blob) => blob && download(blob, `lenia-step-${app.world.steps}.png`), 'image/png');
    }

    function toggleGif() {
        if (app.gif) {
            finishGif();
            return;
        }
        const w = app.world;
        const zoom = w.cols <= 128 ? 2 : 1;
        app.gif = { encoder: null, zoom, frames: 0, width: w.cols * zoom, height: w.rows * zoom };
        $('gif').classList.add('active');
        $('gif').textContent = 'Stop GIF';
        if (!app.running) setRunning(true);
    }

    function captureGifFrame(indices, table) {
        const g = app.gif;
        const w = app.world;
        if (!g.encoder || g.width !== w.cols * g.zoom) {
            g.width = w.cols * g.zoom;
            g.height = w.rows * g.zoom;
            g.encoder = new GifEncoder(g.width, g.height, table, { delay: 4 });
        }
        const z = g.zoom;
        const big = new Uint8Array(g.width * g.height);
        for (let y = 0; y < g.height; y++) {
            const src = Math.floor(y / z) * w.cols;
            for (let x = 0; x < g.width; x++) big[y * g.width + x] = indices[src + Math.floor(x / z)];
        }
        g.encoder.addFrame(big);
        g.frames++;
        $('gif-status').textContent = `recording ${g.frames} / ${GIF_FRAMES}`;
        if (g.frames >= GIF_FRAMES) finishGif();
    }

    function finishGif() {
        const g = app.gif;
        app.gif = null;
        $('gif').classList.remove('active');
        $('gif').textContent = 'Record GIF';
        if (!g.encoder || g.frames === 0) {
            $('gif-status').textContent = '';
            return;
        }
        const bytes = g.encoder.finish();
        app.lastGif = bytes;
        $('gif-status').textContent = `${g.frames} frames, ${(bytes.length / 1024).toFixed(0)} kB`;
        download(new Blob([bytes], { type: 'image/gif' }), `lenia-${app.entry ? app.entry.id : 'world'}.gif`);
    }

    function exportPattern() {
        const w = app.world;
        const p = Model.cropAround(w.cells, w.rows, w.cols);
        const s = app.recorder.samples[app.recorder.samples.length - 1];
        const entry = {
            id: 'custom', name: 'Custom pattern', kind: 'unknown', rule: w.rule, rows: p.rows, cols: p.cols,
            cells: Model.encodeCells(p.values), speed: s ? Number(s.speed.toFixed(4)) : 0, notes: `exported at step ${w.steps}`,
        };
        $('pattern-text').value = JSON.stringify(entry, null, 1);
        return entry;
    }

    function loadPattern() {
        try {
            let entry = JSON.parse($('pattern-text').value);
            if (entry.creatures) entry = entry.creatures[0];
            const values = Model.decodeCells(entry);
            app.rule = Model.makeRule(entry.rule);
            showRule();
            app.entry = Object.assign({ id: 'custom', kind: 'unknown', notes: '' }, entry);
            app.base = { values, rows: entry.rows, cols: entry.cols };
            app.turns = 0;
            app.mirrored = false;
            app.scale = 1;
            $('scale').value = '1';
            makeWorld(Math.max(sizeFor(app.rule, app.base), app.size));
            resetCreature();
            describeCreature();
            drawRulePlots();
        } catch (err) {
            $('rule-error').textContent = `could not load the pattern: ${err.message}`;
        }
    }

    // --- mouse --------------------------------------------------------------------------------

    function cellAt(event) {
        const rect = canvas.getBoundingClientRect();
        const w = app.world;
        const x = Math.floor(((event.clientX - rect.left) / rect.width) * w.cols);
        const y = Math.floor(((event.clientY - rect.top) / rect.height) * w.rows);
        return { x: Math.min(w.cols - 1, Math.max(0, x)), y: Math.min(w.rows - 1, Math.max(0, y)) };
    }

    let drawing = false;
    function applyTool(event, first) {
        const view = cellAt(event);
        app.hover = view;
        const [dy, dx] = followShift();
        const y = (view.y - dy + app.size) % app.size;
        const x = (view.x - dx + app.size) % app.size;
        const tool = $('tool').value;
        if (tool === 'place') {
            if (first) {
                const p = currentPattern();
                app.world.place(p.values, p.rows, p.cols, y, x, 'set');
            }
        } else {
            const r = Number($('brush').value) || 6;
            app.world.brush(y, x, r, tool === 'paint' ? 1 : 0, tool === 'paint' ? 0.35 : 1);
        }
        if (!app.running) {
            app.recorder.record(app.world);
            render();
            showStats();
        }
    }

    canvas.addEventListener('pointerdown', (e) => {
        drawing = true;
        canvas.setPointerCapture(e.pointerId);
        applyTool(e, true);
    });
    canvas.addEventListener('pointermove', (e) => {
        if (drawing) applyTool(e, false);
        else {
            app.hover = cellAt(e);
            if (!app.running) render();
        }
    });
    canvas.addEventListener('pointerup', () => { drawing = false; });
    canvas.addEventListener('pointerleave', () => {
        app.hover = null;
        if (!app.running) render();
    });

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

    document.addEventListener('keydown', (e) => {
        const tag = e.target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.ctrlKey || e.metaKey || e.altKey) return;
        const actions = {
            ' ': () => setRunning(!app.running),
            n: stepOnce, N: stepOnce, ArrowRight: stepOnce,
            r: () => resetCreature(), R: () => resetCreature(),
            s: soup, S: soup,
            c: () => { app.world.clear(); render(); }, C: () => { app.world.clear(); render(); },
            '[': () => cycleCreature(-1), ']': () => cycleCreature(1),
            t: () => $('rotate').click(), T: () => $('rotate').click(),
            m: () => $('mirror').click(), M: () => $('mirror').click(),
            v: () => { $('view').value = VIEWS[(VIEWS.indexOf(app.view) + 1) % VIEWS.length]; $('view').dispatchEvent(new Event('change')); },
            f: () => { $('follow').click(); }, F: () => { $('follow').click(); },
            '+': () => setSpeed(1), '=': () => setSpeed(1), '-': () => setSpeed(-1),
            p: savePng, P: savePng,
            g: toggleGif, G: toggleGif,
        };
        const action = actions[e.key];
        if (action) {
            e.preventDefault();
            action();
        }
    });

    // --- wiring -------------------------------------------------------------------------------

    function fillSelects() {
        const select = $('creature');
        const groups = {};
        const sorted = catalogue.creatures.slice().sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
        for (const c of sorted) {
            if (!groups[c.kind]) {
                groups[c.kind] = document.createElement('optgroup');
                groups[c.kind].label = c.kind === 'unknown' ? 'other' : `${c.kind}s`;
                select.appendChild(groups[c.kind]);
            }
            const option = new Option(`${c.name} (R ${c.rule.radius}, μ ${c.rule.mu}, σ ${c.rule.sigma})`, c.id);
            groups[c.kind].appendChild(option);
        }
        for (const name of Colours.names) $('palette').appendChild(new Option(name, name));
    }

    function wire() {
        $('play').addEventListener('click', () => setRunning(!app.running));
        $('step').addEventListener('click', stepOnce);
        $('reset').addEventListener('click', () => resetCreature());
        $('soup').addEventListener('click', soup);
        $('clear').addEventListener('click', () => { app.world.clear(); app.recorder.reset(); app.recorder.record(app.world); render(); showStats(); });
        $('speed').addEventListener('change', () => { app.stepsPerFrame = Number($('speed').value); });
        $('view').addEventListener('change', () => { app.view = $('view').value; render(); });
        $('palette').addEventListener('change', () => { app.palette = $('palette').value; render(); });
        $('follow').addEventListener('change', () => { app.follow = $('follow').checked; render(); });
        $('png').addEventListener('click', savePng);
        $('gif').addEventListener('click', toggleGif);
        $('creature').addEventListener('change', () => selectCreature($('creature').value));
        $('scale').addEventListener('change', () => { app.scale = Number($('scale').value); applyCreatureRule(); });
        $('rotate').addEventListener('click', () => { app.turns = (app.turns + 1) % 4; resetCreature(); });
        $('mirror').addEventListener('click', () => { app.mirrored = !app.mirrored; resetCreature(); });
        for (const id of RANGE_IDS) $(id).addEventListener('input', onRuleInput);
        for (const id of ['peaks', 'kernel', 'growth']) $(id).addEventListener('change', onRuleInput);
        $('size').addEventListener('change', onSizeChange);
        $('series').addEventListener('change', showStats);
        $('pattern-export').addEventListener('click', exportPattern);
        $('pattern-load').addEventListener('click', loadPattern);
        window.addEventListener('resize', () => { drawRulePlots(); showStats(); });
    }

    Object.assign(app, { selectCreature, soup, stepOnce, setRunning, resetCreature, exportPattern, loadPattern, toggleGif, render });

    buildStatsTable();
    fillSelects();
    wire();
    if (catalogue.creatures.length) selectCreature($('creature').options[0].value);
    else makeWorld(128);
    showStats();
    requestAnimationFrame(frame);
})();
