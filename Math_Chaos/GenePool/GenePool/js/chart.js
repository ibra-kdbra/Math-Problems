// Line charts of the pool's statistics over time (world.history), a crosshair read-out and a CSV export.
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
    const { PREFERENCES } = load('./genome.js');

    const PREFERENCE_COLOURS = ['#9aa7ad', '#ff8fb1', '#ffb35c', '#ffe27a', '#b7e35a', '#5cc8ff', '#c9a7ff'];

    // lines: [series, label, colour]; a series is a key of history, or ['preferences', k].
    const CHARTS = {
        population: { title: 'Creatures and food bits', lines: [['population', 'creatures', '#5cc8ff'], ['food', 'food', '#b7e35a']], digits: 0 },
        speed: { title: 'Mean swimming speed (units per step)', lines: [['speed', 'speed', '#ffb35c']], digits: 3 },
        energy: { title: 'Mean energy', lines: [['energy', 'energy', '#ff8fb1']], digits: 0 },
        generation: { title: 'Mean generation', lines: [['generation', 'generation', '#c9a7ff']], digits: 1 },
        segments: { title: 'Mean number of segments', lines: [['segments', 'segments', '#7fe0c2']], digits: 1 },
        age: { title: 'Mean age (steps)', lines: [['age', 'age', '#ffe27a']], digits: 0 },
        diversity: { title: 'Genetic diversity (mean genome distance)', lines: [['diversity', 'diversity', '#ff9d7a']], digits: 3 },
        preferences: {
            title: 'Creatures by mate preference',
            lines: PREFERENCES.map((name, k) => [['preferences', k], name, PREFERENCE_COLOURS[k]]),
            digits: 0,
        },
    };

    function seriesOf(history, key) {
        return Array.isArray(key) ? (history[key[0]] && history[key[0]][key[1]]) || [] : history[key] || [];
    }

    // A round number at or above x (1, 2 or 5 times a power of ten).
    function niceCeiling(x) {
        if (!(x > 0)) return 1;
        const p = Math.pow(10, Math.floor(Math.log10(x)));
        for (const m of [1, 2, 5, 10]) if (m * p >= x) return m * p;
        return 10 * p;
    }

    // Draw chart `kind` on the canvas; `hover` is an x position in CSS pixels for the crosshair (or null).
    // Returns a plain-text summary of the last values (for screen readers and the counts line).
    function drawChart(canvas, history, kind, hover = null) {
        const spec = CHARTS[kind] || CHARTS.population;
        const dpr = Math.min(3, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
        const w = Math.max(1, canvas.clientWidth);
        const h = Math.max(1, canvas.clientHeight);
        if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
            canvas.width = Math.round(w * dpr);
            canvas.height = Math.round(h * dpr);
        }
        const ctx = canvas.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);

        const left = 44;
        const right = 8;
        const top = spec.lines.length > 3 ? 40 : 22;
        const bottom = 18;
        const steps = history.step;
        let highest = 0;
        for (const [key] of spec.lines) for (const v of seriesOf(history, key)) highest = Math.max(highest, v);
        const yMax = niceCeiling(highest * 1.05);
        const xMin = steps.length ? steps[0] : 0;
        const xMax = steps.length ? Math.max(steps[steps.length - 1], xMin + 1) : 1;
        const X = (x) => left + ((x - xMin) / (xMax - xMin)) * (w - left - right);
        const Y = (y) => h - bottom - (y / yMax) * (h - top - bottom);

        ctx.font = '11px system-ui, sans-serif';
        ctx.strokeStyle = 'rgba(142, 170, 180, 0.28)';
        ctx.fillStyle = '#9db9c2';
        ctx.lineWidth = 1;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        for (const f of [0, 0.5, 1]) {
            const y = Math.round(Y(f * yMax)) + 0.5;
            ctx.beginPath();
            ctx.moveTo(left, y);
            ctx.lineTo(w - right, y);
            ctx.stroke();
            ctx.fillText((f * yMax).toFixed(f === 0 ? 0 : spec.digits), left - 5, y);
        }
        ctx.textBaseline = 'alphabetic';
        ctx.textAlign = 'left';
        ctx.fillText(String(xMin), left, h - 4);
        ctx.textAlign = 'right';
        ctx.fillText(`step ${xMax}`, w - right, h - 4);

        // The sample under the crosshair.
        let hoverIndex = -1;
        if (hover !== null && steps.length) {
            const x = xMin + ((hover - left) / (w - left - right)) * (xMax - xMin);
            hoverIndex = 0;
            for (let i = 0; i < steps.length; i++) if (Math.abs(steps[i] - x) < Math.abs(steps[hoverIndex] - x)) hoverIndex = i;
        }

        let legendX = left;
        let legendY = 13;
        const parts = [];
        ctx.textAlign = 'left';
        for (const [key, label, stroke] of spec.lines) {
            const values = seriesOf(history, key);
            ctx.strokeStyle = stroke;
            ctx.lineWidth = 1.7;
            ctx.lineJoin = 'round';
            ctx.beginPath();
            for (let i = 0; i < values.length; i++) {
                const x = X(steps[i]);
                const y = Y(values[i]);
                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
            }
            ctx.stroke();
            const shown = hoverIndex >= 0 ? values[hoverIndex] : values.length ? values[values.length - 1] : 0;
            const text = `${label} ${(shown || 0).toFixed(spec.digits)}`;
            parts.push(text);
            const width = 24 + ctx.measureText(text).width;
            if (legendX + width > w - right && legendX > left) {
                legendX = left;
                legendY += 14;
            }
            ctx.fillStyle = stroke;
            ctx.fillRect(legendX, legendY - 5, 10, 3);
            ctx.fillStyle = '#d6e6eb';
            ctx.fillText(text, legendX + 14, legendY);
            legendX += width;
        }
        if (hoverIndex >= 0) {
            const x = Math.round(X(steps[hoverIndex])) + 0.5;
            ctx.strokeStyle = 'rgba(255,255,255,0.55)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(x, top - 4);
            ctx.lineTo(x, h - bottom);
            ctx.stroke();
            ctx.fillStyle = '#d6e6eb';
            ctx.textAlign = x > w / 2 ? 'right' : 'left';
            ctx.fillText(`step ${steps[hoverIndex]}`, x + (x > w / 2 ? -4 : 4), h - bottom - 4);
        }
        return `${spec.title}: ${parts.join(', ')}${steps.length ? ` at step ${steps[hoverIndex >= 0 ? hoverIndex : steps.length - 1]}` : ''}`;
    }

    // All recorded series as CSV text (one row per sample).
    function historyCsv(history) {
        const columns = ['step', 'population', 'food', 'energy', 'speed', 'generation', 'segments', 'age', 'diversity'];
        const names = [...columns, ...PREFERENCES.map((p) => `prefer_${p}`)];
        const rows = [names.join(',')];
        for (let i = 0; i < history.step.length; i++) {
            const row = columns.map((c) => (history[c] ? history[c][i] : ''));
            PREFERENCES.forEach((_, k) => row.push(history.preferences && history.preferences[k] ? history.preferences[k][i] : ''));
            rows.push(row.join(','));
        }
        return rows.join('\n') + '\n';
    }

    return { CHARTS, drawChart, historyCsv, niceCeiling };
});
