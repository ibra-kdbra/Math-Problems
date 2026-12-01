// Patterns (small grids of cell values) and creature catalogue entries: encoding, transformations,
// cropping, and strict validation of entries that come from outside (files, pasted text, links).
(function (root, factory) {
    const isNode = typeof module === 'object' && module.exports;
    const api = factory(isNode ? require('./shapes.js') : root.LeniaShapes, isNode ? require('./stats.js') : root.LeniaStats);
    if (isNode) module.exports = api;
    else root.LeniaPattern = api;
})(typeof self !== 'undefined' ? self : this, function (Shapes, Stats) {
    'use strict';

    const FORMAT = 'lenia-creatures/1';
    const KINDS = ['glider', 'orbiter', 'rotator', 'oscillator', 'stationary', 'unknown'];
    const MAX_SIDE = 512; // largest pattern, in cells per side
    const MAX_CREATURES = 2000;
    const MAX_FILE_BYTES = 16 * 1024 * 1024;
    const ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,47}$/;
    const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

    function base64ToBytes(text) {
        const bin = atob(text);
        const out = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return out;
    }

    function bytesToBase64(bytes) {
        let bin = '';
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        return btoa(bin);
    }

    // Cells of a catalogue entry as a Float64Array of rows x cols values in [0, 1].
    function decodeCells(entry) {
        const bytes = base64ToBytes(entry.cells);
        if (bytes.length !== entry.rows * entry.cols) throw new RangeError(`${entry.id}: wrong number of cells`);
        const out = new Float64Array(bytes.length);
        for (let i = 0; i < bytes.length; i++) out[i] = bytes[i] / 255;
        return out;
    }

    function encodeCells(values) {
        const bytes = new Uint8Array(values.length);
        for (let i = 0; i < values.length; i++) bytes[i] = Math.round(Math.min(1, Math.max(0, values[i])) * 255);
        return bytesToBase64(bytes);
    }

    // --- validation ----------------------------------------------------------------------------

    function isNumber(v, low, high) {
        return typeof v === 'number' && Number.isFinite(v) && v >= low && v <= high;
    }

    function isInteger(v, low, high) {
        return isNumber(v, low, high) && Number.isInteger(v);
    }

    // Check one catalogue entry from an untrusted source and return a clean copy (only known
    // fields, bounded sizes). Throws RangeError with a message that says what is wrong.
    function validateEntry(entry) {
        if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) throw new RangeError('a creature must be an object');
        if (typeof entry.id !== 'string' || !ID_PATTERN.test(entry.id)) throw new RangeError("id must be 1-48 characters of a-z, 0-9, '-' and '_'");
        const text = (key, limit, fallback) => {
            if (entry[key] === undefined) return fallback;
            if (typeof entry[key] !== 'string' || entry[key].length > limit) throw new RangeError(`${key} must be text of at most ${limit} characters`);
            return entry[key];
        };
        const kind = text('kind', 20, 'unknown');
        if (!KINDS.includes(kind)) throw new RangeError(`kind must be one of ${KINDS.join(', ')}`);
        if (!isInteger(entry.rows, 1, MAX_SIDE) || !isInteger(entry.cols, 1, MAX_SIDE)) throw new RangeError(`rows and cols must be integers from 1 to ${MAX_SIDE}`);
        if (typeof entry.cells !== 'string' || entry.cells.length > Math.ceil((4 * entry.rows * entry.cols) / 3) + 8
            || !BASE64.test(entry.cells)) {
            throw new RangeError('cells must be a base64 string of rows x cols bytes');
        }
        if (entry.speed !== undefined && !isNumber(entry.speed, 0, 1000)) throw new RangeError('speed must be a number from 0 to 1000');
        const rule = entry.rule;
        if (rule === null || typeof rule !== 'object' || Array.isArray(rule)) throw new RangeError('rule must be an object');
        if (rule.peaks !== undefined && (!Array.isArray(rule.peaks) || rule.peaks.length < 1 || rule.peaks.length > 8
            || rule.peaks.some((p) => !isNumber(p, 0, 1)))) {
            throw new RangeError('rule.peaks must be 1 to 8 numbers from 0 to 1');
        }
        if (rule.radius !== undefined && !isInteger(rule.radius, 1, Shapes.LIMITS.radius[1])) throw new RangeError('rule.radius must be an integer from 1 to 128');
        for (const [key, low, high] of [['mu', 0, 1], ['sigma', 1e-6, 1], ['dt', 1e-6, 1]]) {
            if (rule[key] !== undefined && !isNumber(rule[key], low, high)) throw new RangeError(`rule.${key} must be a number from ${low} to ${high}`);
        }
        const clean = {
            id: entry.id, name: text('name', 80, entry.id), kind, family: text('family', 40, ''),
            rule: Shapes.makeRule(rule), rows: entry.rows, cols: entry.cols, cells: entry.cells,
            speed: entry.speed === undefined ? 0 : entry.speed, notes: text('notes', 600, ''),
        };
        if (decodeCells(clean).length !== entry.rows * entry.cols) throw new RangeError('cells do not match rows x cols');
        return clean;
    }

    // Creatures of a catalogue file's text (all entries validated; throws RangeError).
    function parseCatalogue(text) {
        if (typeof text !== 'string' || text.length > MAX_FILE_BYTES) throw new RangeError('the file is too large');
        let data;
        try {
            data = JSON.parse(text);
        } catch (err) {
            throw new RangeError('not valid JSON');
        }
        if (data === null || typeof data !== 'object') throw new RangeError('not a creature file');
        // A single entry (as exported by the page) is accepted as well as a catalogue.
        const entries = data.format === FORMAT ? data.creatures : data.creatures === undefined && data.cells !== undefined ? [data] : null;
        if (!Array.isArray(entries) || entries.length > MAX_CREATURES) throw new RangeError(`expected a ${FORMAT} file or one creature`);
        const seen = new Set();
        return entries.map((entry, i) => {
            let clean;
            try {
                clean = validateEntry(entry);
            } catch (err) {
                throw new RangeError(`creature ${i + 1}: ${err.message}`);
            }
            if (seen.has(clean.id)) throw new RangeError(`duplicate id ${clean.id}`);
            seen.add(clean.id);
            return clean;
        });
    }

    // --- transformations -----------------------------------------------------------------------

    // Integer up-scaling: each cell becomes a factor x factor block (the radius scales with it).
    function scalePattern(values, h, w, factor) {
        const out = new Float64Array(h * factor * w * factor);
        const W = w * factor;
        for (let i = 0; i < h * factor; i++) {
            for (let j = 0; j < W; j++) out[i * W + j] = values[Math.floor(i / factor) * w + Math.floor(j / factor)];
        }
        return { values: out, rows: h * factor, cols: W };
    }

    // Quarter turns (counter-clockwise) and mirror images of a pattern.
    function rotatePattern(values, h, w) {
        const out = new Float64Array(h * w);
        for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) out[(w - 1 - j) * h + i] = values[i * w + j];
        return { values: out, rows: w, cols: h };
    }

    function mirrorPattern(values, h, w) {
        const out = new Float64Array(h * w);
        for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) out[i * w + (w - 1 - j)] = values[i * w + j];
        return { values: out, rows: h, cols: w };
    }

    function flipPattern(values, h, w) {
        const out = new Float64Array(h * w);
        for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) out[(h - 1 - i) * w + j] = values[i * w + j];
        return { values: out, rows: h, cols: w };
    }

    // Rotation by any angle (degrees, counter-clockwise on screen) about the pattern's middle, with
    // bilinear interpolation, onto a box large enough to hold the turned pattern.
    function turnPattern(values, h, w, degrees) {
        const a = (degrees * Math.PI) / 180;
        const c = Math.cos(a);
        const s = Math.sin(a);
        const H = Math.ceil(Math.abs(h * c) + Math.abs(w * s));
        const W = Math.ceil(Math.abs(w * c) + Math.abs(h * s));
        const out = new Float64Array(H * W);
        const sample = (y, x) => (y < 0 || x < 0 || y >= h || x >= w ? 0 : values[y * w + x]);
        for (let i = 0; i < H; i++) {
            for (let j = 0; j < W; j++) {
                const dy = i - (H - 1) / 2;
                const dx = j - (W - 1) / 2;
                const sy = (h - 1) / 2 + dx * s + dy * c; // inverse map: rotate the sample point back
                const sx = (w - 1) / 2 + dx * c - dy * s;
                const y0 = Math.floor(sy);
                const x0 = Math.floor(sx);
                const fy = sy - y0;
                const fx = sx - x0;
                out[i * W + j] = (1 - fy) * ((1 - fx) * sample(y0, x0) + fx * sample(y0, x0 + 1))
                    + fy * ((1 - fx) * sample(y0 + 1, x0) + fx * sample(y0 + 1, x0 + 1));
            }
        }
        return { values: out, rows: H, cols: W };
    }

    // The smallest box around cells above threshold, taken around the centre of mass.
    function cropAround(cells, rows, cols, threshold = 1e-3, margin = 1) {
        const m = Stats.measure(cells, rows, cols);
        const wrapDelta = Stats.wrapDelta;
        const cy = Math.round(m.row);
        const cx = Math.round(m.col);
        let top = rows, bottom = -1, left = cols, right = -1;
        const half = { r: rows >> 1, c: cols >> 1 };
        for (let y = 0; y < rows; y++) {
            for (let x = 0; x < cols; x++) {
                if (cells[y * cols + x] <= threshold) continue;
                const i = wrapDelta(y - cy, rows) + half.r;
                const j = wrapDelta(x - cx, cols) + half.c;
                top = Math.min(top, i); bottom = Math.max(bottom, i);
                left = Math.min(left, j); right = Math.max(right, j);
            }
        }
        if (bottom < 0) return { values: new Float64Array(1), rows: 1, cols: 1 };
        top = Math.max(0, top - margin); left = Math.max(0, left - margin);
        bottom = Math.min(rows - 1, bottom + margin); right = Math.min(cols - 1, right + margin);
        const h = bottom - top + 1;
        const w = right - left + 1;
        const out = new Float64Array(h * w);
        for (let i = 0; i < h; i++) {
            const y = (((cy - half.r + top + i) % rows) + rows) % rows;
            for (let j = 0; j < w; j++) {
                const x = (((cx - half.c + left + j) % cols) + cols) % cols;
                out[i * w + j] = cells[y * cols + x];
            }
        }
        return { values: out, rows: h, cols: w };
    }

    return {
        FORMAT, KINDS, MAX_SIDE, MAX_FILE_BYTES, base64ToBytes, bytesToBase64, decodeCells, encodeCells,
        validateEntry, parseCatalogue, scalePattern, rotatePattern, mirrorPattern, flipPattern, turnPattern, cropAround,
    };
});
