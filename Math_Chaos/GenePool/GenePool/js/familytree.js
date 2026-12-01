// Draws the family tree of one creature on a canvas: its ancestors above it (parents, grandparents, ...) and its
// descendants below it, from the lineage records (lineage.js). Returns the clickable nodes.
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

    const UP = 4;            // generations of ancestors drawn
    const DOWN = 3;          // generations of descendants drawn
    const ROW = 34;          // pixels per generation
    const NODE = 7;          // node radius

    // The layout of the tree as plain data: nodes [{ id, x, y, record, kind }] with x, y in 0..1 (y in rows) and
    // links [[fromIndex, toIndex]]. Separate from drawing so that it can be tested.
    function layoutFamily(lineage, id) {
        const nodes = [];
        const links = [];
        const centre = lineage.get(id);
        if (!centre) return { nodes, links, rows: 0, up: 0 };

        const ancestors = lineage.ancestors(id, UP);
        const up = ancestors.length - 1;
        const indexAt = [];
        ancestors.forEach((row, d) => {
            indexAt[d] = [];
            row.forEach((record, j) => {
                if (!record) {
                    indexAt[d][j] = -1;
                    return;
                }
                indexAt[d][j] = nodes.length;
                nodes.push({ id: record.id, x: (j + 0.5) / row.length, y: up - d, record, kind: d === 0 ? 'self' : 'ancestor' });
                if (d > 0) {
                    const child = indexAt[d - 1][j >> 1];
                    if (child >= 0) links.push([child, nodes.length - 1]);
                }
            });
        });

        const descendants = lineage.descendants(id, DOWN);
        const position = new Map([[id, indexAt[0][0]]]);
        for (let d = 1; d < descendants.length; d++) {
            const row = descendants[d];
            row.forEach((record, j) => {
                position.set(record.id, nodes.length);
                nodes.push({ id: record.id, x: (j + 0.5) / row.length, y: up + d, record, kind: 'descendant' });
                const parent = record.parents.map((p) => position.get(p)).find((p) => p !== undefined);
                if (parent !== undefined) links.push([parent, nodes.length - 1]);
            });
        }
        return { nodes, links, rows: up + descendants.length, up };
    }

    // Draw the tree; returns [{ id, x, y }] in canvas CSS pixels for hit testing. `alive(id)` tells living creatures.
    function drawFamily(canvas, lineage, id, alive) {
        const dpr = Math.min(3, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
        const layout = layoutFamily(lineage, id);
        const w = Math.max(1, canvas.clientWidth);
        const height = Math.max(70, layout.rows * ROW + 24);
        canvas.style.height = `${height}px`;
        const h = height;
        if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
            canvas.width = Math.round(w * dpr);
            canvas.height = Math.round(h * dpr);
        }
        const ctx = canvas.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        const hits = [];
        if (!layout.nodes.length) {
            ctx.fillStyle = '#9db9c2';
            ctx.font = '12px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('No family record for this creature.', w / 2, h / 2);
            return hits;
        }
        const px = (n) => 14 + n.x * (w - 28);
        const py = (n) => 16 + n.y * ROW;
        ctx.strokeStyle = 'rgba(142, 170, 180, 0.55)';
        ctx.lineWidth = 1.2;
        for (const [a, b] of layout.links) {
            ctx.beginPath();
            ctx.moveTo(px(layout.nodes[a]), py(layout.nodes[a]));
            ctx.lineTo(px(layout.nodes[b]), py(layout.nodes[b]));
            ctx.stroke();
        }
        ctx.font = '10px system-ui, sans-serif';
        ctx.textAlign = 'center';
        for (const n of layout.nodes) {
            const x = px(n);
            const y = py(n);
            const r = n.record;
            ctx.fillStyle = `hsl(${r.hueA.toFixed(0)}, 62%, ${Math.max(35, Math.min(70, r.lightness)).toFixed(0)}%)`;
            ctx.beginPath();
            ctx.arc(x, y, n.kind === 'self' ? NODE + 2 : NODE, 0, 2 * Math.PI);
            ctx.fill();
            if (alive(n.id)) {
                ctx.strokeStyle = '#ffffff';
                ctx.lineWidth = n.kind === 'self' ? 2.5 : 1.5;
                ctx.stroke();
                hits.push({ id: n.id, x, y });
            } else {
                ctx.strokeStyle = '#04131c';
                ctx.lineWidth = 1.5;
                ctx.beginPath();
                ctx.moveTo(x - 3.5, y - 3.5);
                ctx.lineTo(x + 3.5, y + 3.5);
                ctx.moveTo(x + 3.5, y - 3.5);
                ctx.lineTo(x - 3.5, y + 3.5);
                ctx.stroke();
            }
            if (layout.nodes.length <= 24 || n.kind === 'self') {
                ctx.fillStyle = '#d6e6eb';
                ctx.fillText(`#${n.id}`, x, y + NODE + 10);
            }
        }
        return hits;
    }

    return { layoutFamily, drawFamily, UP, DOWN };
});
