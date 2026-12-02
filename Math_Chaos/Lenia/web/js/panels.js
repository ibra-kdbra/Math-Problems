// The side panels that read the simulation: the catalogue gallery, the statistics table and plots,
// the 3D plots and the beta cube.
(function () {
    'use strict';

    const app = window.leniaApp;
    const $ = app.$;
    const Shapes = window.LeniaShapes;
    const Stats = window.LeniaStats;
    const Colours = window.LeniaColours;
    const Plots = window.LeniaPlots;
    const { Plot3D } = window.LeniaPlot3D;
    const { STATISTICS, RATES } = Stats;

    const KIND_COLOURS = {
        glider: '#f0a24a', orbiter: '#5fb4d9', rotator: '#8fd18b', oscillator: '#d98fd1', stationary: '#b5b3aa', unknown: '#8a8a8a',
    };
    const SERIES_COLOURS = ['#8fd18b', '#5fb4d9', '#f0a24a'];
    const THUMB = 56;

    const isTab = (name) => app.tab === name;

    // --- gallery ----------------------------------------------------------------------------------

    let thumbKey = '';

    function drawThumb(canvas, entry, key) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        canvas.width = THUMB * dpr;
        canvas.height = THUMB * dpr;
        const ctx = canvas.getContext('2d');
        const colours = app.lut(app.palette, app.reverse);
        const cells = window.LeniaPattern.decodeCells(entry);
        const side = Math.max(entry.rows, entry.cols) + 2;
        const small = document.createElement('canvas');
        small.width = side;
        small.height = side;
        const sctx = small.getContext('2d');
        const img = sctx.createImageData(side, side);
        const img32 = new Uint32Array(img.data.buffer);
        img32.fill(colours.packed[0]);
        const top = Math.floor((side - entry.rows) / 2);
        const left = Math.floor((side - entry.cols) / 2);
        for (let i = 0; i < entry.rows; i++) {
            for (let j = 0; j < entry.cols; j++) img32[(top + i) * side + left + j] = colours.packed[Math.round(cells[i * entry.cols + j] * 255)];
        }
        sctx.putImageData(img, 0, 0);
        ctx.imageSmoothingEnabled = side * 2 < THUMB * dpr ? false : true;
        ctx.drawImage(small, 0, 0, canvas.width, canvas.height);
        canvas.dataset.key = key;
    }

    function buildGallery() {
        const host = $('gallery');
        host.textContent = '';
        const filter = $('kind-filter').value;
        const groups = new Map();
        for (const c of app.creatures()) {
            if (filter && c.kind !== filter) continue;
            const family = c.family || 'Other';
            if (!groups.has(family)) groups.set(family, []);
            groups.get(family).push(c);
        }
        thumbKey = `${app.palette}/${app.reverse}`;
        for (const [family, list] of groups) {
            const title = document.createElement('h4');
            title.textContent = `${family} (${list.length})`;
            host.appendChild(title);
            const grid = document.createElement('div');
            grid.className = 'thumbs';
            for (const c of list) {
                const b = document.createElement('button');
                b.type = 'button';
                b.className = 'thumb';
                b.dataset.id = c.id;
                b.title = `${c.name}: ${c.kind}`;
                b.setAttribute('aria-label', `${c.name}, ${c.kind}`);
                const canvas = document.createElement('canvas');
                canvas.setAttribute('aria-hidden', 'true');
                canvas.style.width = `${THUMB}px`;
                canvas.style.height = `${THUMB}px`;
                drawThumb(canvas, c, thumbKey);
                const label = document.createElement('span');
                label.textContent = c.name;
                b.append(canvas, label);
                b.addEventListener('click', () => app.selectCreature(c.id));
                grid.appendChild(b);
            }
            host.appendChild(grid);
        }
        markSelected();
    }

    function markSelected() {
        for (const b of $('gallery').querySelectorAll('.thumb')) {
            const on = app.entry && b.dataset.id === app.entry.id;
            b.classList.toggle('selected', Boolean(on));
            b.setAttribute('aria-pressed', String(Boolean(on)));
        }
    }

    function refreshThumbs() {
        const key = `${app.palette}/${app.reverse}`;
        if (key === thumbKey) return;
        thumbKey = key;
        const all = new Map(app.creatures().map((c) => [c.id, c]));
        for (const b of $('gallery').querySelectorAll('.thumb')) drawThumb(b.querySelector('canvas'), all.get(b.dataset.id), key);
    }

    app.on('library', buildGallery);
    app.on('creature', markSelected);
    app.on('draw', () => { if (isTab('creature')) refreshThumbs(); });

    // --- statistics ---------------------------------------------------------------------------------

    const FORMATS = {
        step: (s) => String(s.step), time: (s) => s.time.toFixed(1), mass: (s) => s.mass.toFixed(2),
        growth: (s) => s.growth.toFixed(3), peak: (s) => s.peak.toFixed(3), area: (s) => String(s.area),
        density: (s) => s.density.toFixed(3), growthArea: (s) => String(s.growthArea), growthDensity: (s) => s.growthDensity.toFixed(3),
        row: (s) => s.row.toFixed(1), col: (s) => s.col.toFixed(1), speed: (s) => s.speed.toFixed(3),
        heading: (s) => (s.speed > Stats.MOTION_THRESHOLD ? `${s.heading.toFixed(0)}°` : '–'),
        angularSpeed: (s) => s.angularSpeed.toFixed(1), rotation: (s) => s.rotation.toFixed(1),
        gyration: (s) => s.gyration.toFixed(2), asymmetry: (s) => s.asymmetry.toFixed(3),
        skewness: (s) => s.skewness.toFixed(2), kurtosis: (s) => s.kurtosis.toFixed(2),
    };
    const PLOTTABLE = Object.keys(STATISTICS).filter((k) => !['step', 'row', 'col', 'heading'].includes(k));
    const slots = [];

    function buildStats() {
        const body = $('stats').tBodies[0];
        for (const [key, [label, unit, definition]] of Object.entries(STATISTICS)) {
            const tr = body.insertRow();
            const th = document.createElement('th');
            th.scope = 'row';
            th.textContent = unit ? `${label} (${unit})` : label;
            th.title = definition;
            tr.appendChild(th);
            tr.insertCell().dataset.key = key;
        }
        const host = $('series-slots');
        ['mass', 'speed', 'gyration'].forEach((initial, i) => {
            const wrap = document.createElement('div');
            wrap.className = 'slot';
            const select = document.createElement('select');
            select.setAttribute('aria-label', `Statistic to plot ${i + 1}`);
            for (const key of PLOTTABLE) select.appendChild(new Option(STATISTICS[key][0], key));
            select.value = initial;
            const canvas = document.createElement('canvas');
            canvas.className = 'plot';
            canvas.setAttribute('aria-label', `Plot of ${STATISTICS[initial][0]} over time`);
            select.addEventListener('change', () => {
                canvas.setAttribute('aria-label', `Plot of ${STATISTICS[select.value][0]} over time`);
                drawSeries();
            });
            wrap.append(select, canvas);
            host.appendChild(wrap);
            slots.push({ select, canvas, colour: SERIES_COLOURS[i] });
        });
        const defs = $('about-defs');
        for (const [, [label, unit, definition]] of Object.entries(STATISTICS)) {
            const dt = document.createElement('dt');
            dt.textContent = label;
            const dd = document.createElement('dd');
            dd.textContent = `${definition}${unit ? ` [${unit}]` : ''}`;
            defs.append(dt, dd);
        }
    }

    function showStatsTable() {
        const samples = app.recorder.samples;
        const s = samples[samples.length - 1];
        if (!s) return;
        for (const td of $('stats').querySelectorAll('td')) td.textContent = FORMATS[td.dataset.key](s);
    }

    function drawSeries() {
        const samples = app.recorder.samples;
        for (const slot of slots) {
            const key = slot.select.value;
            const skip = RATES.has(key) ? 1 : 0;
            Plots.lineChart(slot.canvas, [{
                x: samples.slice(skip).map((q) => q.time),
                y: samples.slice(skip).map((q) => q[key]),
                colour: slot.colour,
            }], { xLabel: 'time', yLabel: STATISTICS[key][1] || undefined });
        }
    }

    function showKind() {
        const kind = Stats.estimateKind(app.recorder.samples, app.rule.radius);
        $('kind-estimate').textContent = kind;
        $('kind-note').textContent = kind === 'unknown' ? '(needs about 20 time units of history)' : '(estimated from the recorded statistics)';
    }

    function refreshStats() {
        showStatsTable();
        drawSeries();
        showKind();
    }

    app.on('frame', () => { if (isTab('stats') && app.running && app.frames % 6 === 0) refreshStats(); });
    app.on('tab', (t) => { if (t === 'stats') refreshStats(); });
    app.on('reset', () => { if (isTab('stats')) refreshStats(); });
    app.on('resize', () => { if (isTab('stats')) refreshStats(); });
    $('stats-reset').addEventListener('click', () => {
        app.recorder.reset();
        app.recorder.record(app.world);
        refreshStats();
    });
    $('csv').addEventListener('click', () => app.exports.csv());
    app.on('running', () => { if (isTab('stats')) refreshStats(); });

    // --- 3D plots -----------------------------------------------------------------------------------

    let plot3d = null;
    let surfaceKey = '';

    function buildPlot3d() {
        plot3d = new Plot3D($('plot3d'));
        for (const id of ['p3-x', 'p3-y', 'p3-z']) {
            const select = $(id);
            for (const key of PLOTTABLE) select.appendChild(new Option(STATISTICS[key][0], key));
        }
        $('p3-x').value = 'mass';
        $('p3-y').value = 'speed';
        $('p3-z').value = 'gyration';
        const redraw = () => { surfaceKey = ''; refresh3d(true); };
        $('p3-mode').addEventListener('change', () => {
            const path = $('p3-mode').value === 'path';
            $('p3-axes').hidden = !path;
            $('p3-field-label').hidden = path;
            redraw();
        });
        for (const id of ['p3-field', 'p3-x', 'p3-y', 'p3-z']) $(id).addEventListener('change', redraw);
        $('p3-reset').addEventListener('click', () => plot3d.reset());
    }

    function fieldValues(name) {
        const w = app.world;
        if (name === 'kernel') {
            const p = w.patch;
            return { values: p.values, rows: p.size, cols: p.size, range: null, palette: app.lut(app.palette, app.reverse).table };
        }
        if (name === 'cells') return { values: w.cells, rows: w.rows, cols: w.cols, range: [0, 1], palette: app.lut(app.palette, app.reverse).table };
        if (name === 'potential') {
            return { values: w.fields().potential, rows: w.rows, cols: w.cols, range: null, palette: app.lut(app.palette, app.reverse).table };
        }
        return { values: w.fields().growth, rows: w.rows, cols: w.cols, range: [-1, 1], palette: app.lut('signed', false).table };
    }

    function refresh3d(force = false) {
        if (!plot3d) return;
        if ($('p3-mode').value === 'path') {
            const names = ['p3-x', 'p3-y', 'p3-z'].map((id) => $(id).value);
            const samples = app.recorder.samples;
            const start = names.some((n) => RATES.has(n)) ? 1 : 0; // rates are undefined at the first sample
            plot3d.setPath({
                points: samples.slice(start).map((s) => names.map((n) => s[n])),
                palette: app.lut(app.palette, app.reverse).table,
                labels: { x: STATISTICS[names[0]][0], y: STATISTICS[names[1]][0], z: STATISTICS[names[2]][0] },
                title: `trajectory, ${samples.length} samples`,
            });
            return;
        }
        const name = $('p3-field').value;
        const f = fieldValues(name);
        if (name === 'potential') {
            let top = 2 * app.world.rule.mu;
            for (let k = 0; k < f.values.length; k++) if (f.values[k] > top) top = f.values[k];
            f.range = [0, top];
        }
        const key = `${name}/${app.world.steps}/${app.palette}/${app.reverse}`;
        if (!force && key === surfaceKey) return;
        surfaceKey = key;
        plot3d.setSurface(Object.assign(f, {
            labels: { x: 'column', y: 'row', z: { cells: 'A', potential: 'U', growth: 'G(U)', kernel: 'K' }[name] },
            title: `${{ cells: 'cells A', potential: 'potential U', growth: 'growth G(U)', kernel: 'kernel K' }[name]}, step ${app.world.steps}`,
        }));
    }

    app.on('frame', () => {
        if (!isTab('plot3d') || !plot3d) return;
        if ($('p3-spin').checked) plot3d.rotate(0.006, 0);
        if (app.running && app.frames % 6 === 0) refresh3d();
    });
    app.on('tab', (t) => { if (t === 'plot3d') refresh3d(true); });
    app.on('reset', () => { if (isTab('plot3d')) refresh3d(true); });
    app.on('resize', () => { if (isTab('plot3d') && plot3d) plot3d.draw(); });
    app.on('running', () => { if (isTab('plot3d')) refresh3d(true); });

    // --- beta cube ----------------------------------------------------------------------------------

    let cube = null;

    // A small deterministic offset from the id, so creatures with equal peaks do not hide each other.
    function jitter(id) {
        let h = 2166136261;
        for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
        const f = (shift) => (((h >>> shift) & 255) / 255 - 0.5) * 0.03;
        return [f(0), f(8), f(16)];
    }

    function triple(peaks) {
        const b = [0, 0, 0];
        for (let i = 0; i < Math.min(3, peaks.length); i++) b[i] = peaks[i] / Math.max(...peaks);
        return b;
    }

    function buildBeta() {
        cube = new Plot3D($('beta-cube'));
        cube.onPick = (x, y) => {
            const id = cube.pick(x, y);
            if (id) app.selectCreature(id);
        };
        $('rings').addEventListener('change', onBetaInput);
        for (const id of ['b1', 'b2', 'b3']) $(id).addEventListener('input', onBetaInput);
    }

    function onBetaInput() {
        const n = Number($('rings').value);
        const peaks = ['b1', 'b2', 'b3'].slice(0, n).map((id) => Number($(id).value));
        $('b1').nextElementSibling.textContent = Number($('b1').value).toFixed(2);
        $('b2').nextElementSibling.textContent = Number($('b2').value).toFixed(2);
        $('b3').nextElementSibling.textContent = Number($('b3').value).toFixed(2);
        if (!(Math.max(...peaks) > 0)) {
            $('rule-error').textContent = 'at least one ring needs a height above 0';
            return;
        }
        app.setRule(Object.assign({}, app.rule, { peaks }));
    }

    function refreshBeta() {
        if (!cube) return;
        const peaks = app.rule.peaks;
        const b = triple(peaks);
        const many = peaks.length > 3;
        $('rings').value = String(Math.min(3, peaks.length));
        ['b1', 'b2', 'b3'].forEach((id, i) => {
            $(id).value = b[i];
            $(id).disabled = many || i >= peaks.length;
            $(id).nextElementSibling.textContent = b[i].toFixed(2);
        });
        $('rings').disabled = many;
        cube.setCube({
            points: app.creatures().filter((c) => c.rule.kernel !== Shapes.LIFE).map((c) => {
                const t = triple(c.rule.peaks);
                const j = jitter(c.id);
                return { p: [t[0] + j[0], t[1] + j[1], t[2] + j[2]], colour: KIND_COLOURS[c.kind] || KIND_COLOURS.unknown, id: c.id };
            }),
            marker: b,
            labels: { x: 'β1', y: 'β2', z: 'β3' },
            title: many ? 'only the first three rings are shown' : '',
        });
    }

    app.on('rule', () => { if (isTab('beta')) refreshBeta(); });
    app.on('tab', (t) => { if (t === 'beta') refreshBeta(); });
    app.on('library', () => { if (isTab('beta')) refreshBeta(); });
    app.on('resize', () => { if (isTab('beta') && cube) cube.draw(); });

    buildStats();
    buildPlot3d();
    buildBeta();
    app.panels = { refreshStats, refresh3d, refreshBeta, KIND_COLOURS, plot3d: () => plot3d, cube: () => cube };
})();
