// Line charts drawn directly on a canvas: axes with rounded tick values, grid lines, several
// series, optional vertical and horizontal reference lines, and a legend.
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.LeniaPlots = api;
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    // Tick positions at 1, 2 or 5 times a power of ten, about `count` of them across [lo, hi].
    function niceTicks(lo, hi, count = 5) {
        if (!(hi > lo)) return [lo];
        const raw = (hi - lo) / count;
        const power = 10 ** Math.floor(Math.log10(raw));
        const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= raw);
        const ticks = [];
        for (let k = Math.ceil(lo / step - 1e-9); k * step <= hi + step * 1e-9; k++) ticks.push(k === 0 ? 0 : Number((k * step).toPrecision(12)));
        return ticks;
    }

    function format(v) {
        const a = Math.abs(v);
        if (a === 0) return '0';
        if (a >= 1e4 || a < 1e-3) return v.toExponential(1);
        return String(Number(v.toPrecision(4)));
    }

    function cssColour(el, name, fallback) {
        const v = getComputedStyle(el).getPropertyValue(name).trim();
        return v || fallback;
    }

    // Size the canvas backing store to its displayed size (sharp lines on high-density screens).
    function prepare(canvas) {
        const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
        const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
        const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
        if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
        }
        const ctx = canvas.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        return { ctx, width: canvas.clientWidth, height: canvas.clientHeight };
    }

    /**
     * series: [{ x: number[], y: number[], colour, label }]
     * options: { xLabel, yLabel, xRange: [a, b], yRange: [a, b], vlines: [{x, colour}], hlines: [{y, colour}] }
     */
    function lineChart(canvas, series, options = {}) {
        const { ctx, width, height } = prepare(canvas);
        const text = cssColour(canvas, '--plot-text', '#888');
        const grid = cssColour(canvas, '--plot-grid', 'rgba(128,128,128,0.25)');
        ctx.clearRect(0, 0, width, height);
        ctx.font = '11px system-ui, sans-serif';

        let [x0, x1] = options.xRange || [Infinity, -Infinity];
        let [y0, y1] = options.yRange || [Infinity, -Infinity];
        if (!options.xRange || !options.yRange) {
            for (const s of series) {
                for (let i = 0; i < s.x.length; i++) {
                    if (!options.xRange) { x0 = Math.min(x0, s.x[i]); x1 = Math.max(x1, s.x[i]); }
                    if (!options.yRange && Number.isFinite(s.y[i])) { y0 = Math.min(y0, s.y[i]); y1 = Math.max(y1, s.y[i]); }
                }
            }
        }
        if (!Number.isFinite(x0)) { x0 = 0; x1 = 1; }
        if (!Number.isFinite(y0)) { y0 = 0; y1 = 1; }
        if (x1 === x0) x1 = x0 + 1;
        if (y1 === y0) { y0 -= 0.5; y1 += 0.5; }
        if (!options.yRange) {
            const pad = 0.06 * (y1 - y0);
            y0 -= pad;
            y1 += pad;
        }

        const left = 46;
        const right = 10;
        const top = 10;
        const bottom = options.xLabel ? 32 : 20;
        const pw = Math.max(10, width - left - right);
        const ph = Math.max(10, height - top - bottom);
        const px = (x) => left + ((x - x0) / (x1 - x0)) * pw;
        const py = (y) => top + (1 - (y - y0) / (y1 - y0)) * ph;

        // Grid and tick labels.
        ctx.strokeStyle = grid;
        ctx.fillStyle = text;
        ctx.lineWidth = 1;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        for (const t of niceTicks(y0, y1, Math.max(2, Math.floor(ph / 28)))) {
            const y = Math.round(py(t)) + 0.5;
            ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(left + pw, y); ctx.stroke();
            ctx.fillText(format(t), left - 5, y);
        }
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        for (const t of niceTicks(x0, x1, Math.max(2, Math.floor(pw / 60)))) {
            const x = Math.round(px(t)) + 0.5;
            ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, top + ph); ctx.stroke();
            ctx.fillText(format(t), x, top + ph + 4);
        }
        if (options.xLabel) ctx.fillText(options.xLabel, left + pw / 2, top + ph + 17);
        if (options.yLabel) {
            ctx.save();
            ctx.translate(10, top + ph / 2);
            ctx.rotate(-Math.PI / 2);
            ctx.textBaseline = 'middle';
            ctx.fillText(options.yLabel, 0, 0);
            ctx.restore();
        }

        // Reference lines.
        ctx.save();
        ctx.setLineDash([4, 3]);
        for (const v of options.vlines || []) {
            if (v.x < x0 || v.x > x1) continue;
            ctx.strokeStyle = v.colour || text;
            ctx.beginPath(); ctx.moveTo(px(v.x), top); ctx.lineTo(px(v.x), top + ph); ctx.stroke();
        }
        for (const h of options.hlines || []) {
            if (h.y < y0 || h.y > y1) continue;
            ctx.strokeStyle = h.colour || text;
            ctx.beginPath(); ctx.moveTo(left, py(h.y)); ctx.lineTo(left + pw, py(h.y)); ctx.stroke();
        }
        ctx.restore();

        // Series, clipped to the plot area.
        ctx.save();
        ctx.beginPath();
        ctx.rect(left, top, pw, ph);
        ctx.clip();
        ctx.lineWidth = 2;
        ctx.lineJoin = 'round';
        for (const s of series) {
            ctx.strokeStyle = s.colour;
            ctx.beginPath();
            let pen = false;
            for (let i = 0; i < s.x.length; i++) {
                if (!Number.isFinite(s.y[i])) { pen = false; continue; }
                const X = px(s.x[i]);
                const Y = py(s.y[i]);
                if (pen) ctx.lineTo(X, Y); else ctx.moveTo(X, Y);
                pen = true;
            }
            ctx.stroke();
        }
        ctx.restore();

        // Legend, top right.
        const labelled = series.filter((s) => s.label);
        if (labelled.length > 1) {
            ctx.textAlign = 'right';
            ctx.textBaseline = 'middle';
            labelled.forEach((s, i) => {
                const y = top + 9 + i * 14;
                ctx.fillStyle = text;
                ctx.fillText(s.label, left + pw - 18, y);
                ctx.fillStyle = s.colour;
                ctx.fillRect(left + pw - 14, y - 1.5, 10, 3);
            });
        }
        return { px, py };
    }

    return { niceTicks, lineChart, prepare, cssColour, format };
});
