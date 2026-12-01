// A small line chart of the pool's statistics over time (world.history).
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

    const CHARTS = {
        population: { title: 'Creatures and food bits', lines: [['population', 'creatures', '#5cc8ff'], ['food', 'food', '#b7e35a']], digits: 0 },
        speed: { title: 'Mean swimming speed (units per step)', lines: [['speed', 'speed', '#ffb35c']], digits: 3 },
        energy: { title: 'Mean energy', lines: [['energy', 'energy', '#ff8fb1']], digits: 0 },
        generation: { title: 'Mean generation', lines: [['generation', 'generation', '#c9a7ff']], digits: 1 },
        segments: { title: 'Mean number of segments', lines: [['segments', 'segments', '#7fe0c2']], digits: 1 },
    };

    // A round number at or above x (1, 2 or 5 times a power of ten).
    function niceCeiling(x) {
        if (!(x > 0)) return 1;
        const p = Math.pow(10, Math.floor(Math.log10(x)));
        for (const m of [1, 2, 5, 10]) if (m * p >= x) return m * p;
        return 10 * p;
    }

    function drawChart(canvas, history, kind) {
        const spec = CHARTS[kind] || CHARTS.population;
        const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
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
        const top = 22;
        const bottom = 18;
        const steps = history.step;
        let highest = 0;
        for (const [key] of spec.lines) for (const v of history[key]) highest = Math.max(highest, v);
        const yMax = niceCeiling(highest * 1.05);
        const xMin = steps.length ? steps[0] : 0;
        const xMax = steps.length > 1 ? steps[steps.length - 1] : xMin + 1;
        const X = (s) => left + (w - left - right) * (s - xMin) / (xMax - xMin);
        const Y = (v) => top + (h - top - bottom) * (1 - v / yMax);

        ctx.font = '11px system-ui, sans-serif';
        ctx.strokeStyle = 'rgba(160, 190, 200, 0.25)';
        ctx.fillStyle = '#9fb7c0';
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

        let legendX = left;
        ctx.textAlign = 'left';
        for (const [key, label, stroke] of spec.lines) {
            const values = history[key];
            ctx.strokeStyle = stroke;
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            for (let i = 0; i < values.length; i++) {
                const x = X(steps[i]);
                const y = Y(values[i]);
                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
            }
            ctx.stroke();
            const last = values.length ? values[values.length - 1] : 0;
            const text = `${label} ${last.toFixed(spec.digits)}`;
            ctx.fillStyle = stroke;
            ctx.fillRect(legendX, 8, 10, 3);
            ctx.fillStyle = '#d6e6eb';
            ctx.fillText(text, legendX + 14, 13);
            legendX += 22 + ctx.measureText(text).width;
        }
    }

    return { CHARTS, drawChart };
});
