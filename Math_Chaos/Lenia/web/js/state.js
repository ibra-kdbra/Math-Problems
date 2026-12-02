// The shareable state of the page as a link fragment: which creature, the rule if it was edited,
// the world size, scale, orientation, view and colours, a soup seed, and (for patterns that are
// not in the catalogue) the pattern itself. Everything read back from a link is validated and
// anything invalid is dropped with a warning; a link can never set more than these fields.
(function (root, factory) {
    const isNode = typeof module === 'object' && module.exports;
    const api = factory(isNode ? require('./shapes.js') : root.LeniaShapes, isNode ? require('./pattern.js') : root.LeniaPattern);
    if (isNode) module.exports = api;
    else root.LeniaState = api;
})(typeof self !== 'undefined' ? self : this, function (Shapes, Pattern) {
    'use strict';

    const SIZES = [64, 128, 256, 512];
    const VIEWS = ['cells', 'potential', 'growth', 'kernel'];
    const SCALES = [1, 2, 3, 4];
    const MAX_FRAGMENT = 8192;
    const ID = /^[a-z0-9][a-z0-9_-]{0,47}$/;

    const DEFAULTS = { scale: 2, turns: 0, mirrored: false, size: 0, palette: 'ember', reverse: false, view: 'cells', smooth: true, follow: false };

    function num(text, low, high) {
        const v = Number(text);
        return text !== '' && text !== null && Number.isFinite(v) && v >= low && v <= high ? v : null;
    }

    // state: { creature, rule, scale, turns, mirrored, size, palette, reverse, view, smooth, follow,
    //          seed, pattern: {rows, cols, cells} } -> text for location.hash (without the '#')
    function encodeState(state, paletteNames = []) {
        const q = new URLSearchParams();
        if (state.creature) q.set('c', state.creature);
        if (state.rule) {
            const r = state.rule;
            q.set('R', String(r.radius));
            q.set('pk', r.peaks.join(','));
            q.set('mu', String(r.mu));
            q.set('sg', String(r.sigma));
            q.set('dt', String(r.dt));
            q.set('kn', r.kernel);
            q.set('gr', r.growth);
        }
        const s = Object.assign({}, DEFAULTS, state);
        if (s.scale !== DEFAULTS.scale) q.set('sc', String(s.scale));
        if (s.turns) q.set('tu', String(s.turns));
        if (s.mirrored) q.set('mi', '1');
        if (s.size) q.set('sz', String(s.size));
        if (s.palette !== DEFAULTS.palette && paletteNames.includes(s.palette)) q.set('pal', s.palette);
        if (s.reverse) q.set('rev', '1');
        if (s.view !== DEFAULTS.view) q.set('v', s.view);
        if (!s.smooth) q.set('sm', '0');
        if (s.follow) q.set('fo', '1');
        if (state.seed !== null && state.seed !== undefined) q.set('seed', String(state.seed));
        if (state.pattern && state.pattern.cells.length <= 3000) {
            q.set('pr', String(state.pattern.rows));
            q.set('pc', String(state.pattern.cols));
            q.set('pat', state.pattern.cells);
        }
        return q.toString();
    }

    // Parse and validate a fragment. Returns { state, warnings }.
    function decodeState(fragment, paletteNames = []) {
        const warnings = [];
        const state = {};
        let text = String(fragment || '').replace(/^#/, '');
        if (!text) return { state, warnings };
        if (text.length > MAX_FRAGMENT) return { state, warnings: ['the link is too long and was ignored'] };
        let q;
        try {
            q = new URLSearchParams(text);
        } catch (err) {
            return { state, warnings: ['the link could not be read'] };
        }
        const bad = (name) => warnings.push(`ignored an invalid ${name} in the link`);
        if (q.has('c')) {
            if (ID.test(q.get('c'))) state.creature = q.get('c'); else bad('creature');
        }
        if (q.has('R') || q.has('pk') || q.has('mu') || q.has('sg') || q.has('dt') || q.has('kn') || q.has('gr')) {
            try {
                state.rule = Shapes.makeRule({
                    radius: q.get('R') === null ? undefined : Number(q.get('R')),
                    peaks: q.get('pk') === null ? undefined : q.get('pk').split(',').map(Number),
                    mu: q.get('mu') === null ? undefined : Number(q.get('mu')),
                    sigma: q.get('sg') === null ? undefined : Number(q.get('sg')),
                    dt: q.get('dt') === null ? undefined : Number(q.get('dt')),
                    kernel: q.get('kn') === null ? undefined : q.get('kn'),
                    growth: q.get('gr') === null ? undefined : q.get('gr'),
                });
            } catch (err) {
                bad('rule');
            }
        }
        const pick = (key, name, ok, assign) => {
            if (!q.has(key)) return;
            const value = assign(q.get(key));
            if (value === null || !ok(value)) bad(name); else state[name] = value;
        };
        pick('sc', 'scale', (v) => SCALES.includes(v), (t) => num(t, 1, 4));
        pick('tu', 'turns', (v) => Number.isInteger(v), (t) => num(t, 0, 3));
        pick('sz', 'size', (v) => SIZES.includes(v), (t) => num(t, 1, 4096));
        pick('v', 'view', (v) => VIEWS.includes(v), (t) => t);
        pick('pal', 'palette', (v) => paletteNames.includes(v), (t) => t);
        pick('seed', 'seed', (v) => Number.isInteger(v), (t) => num(t, 0, 0xffffffff));
        for (const [key, name] of [['mi', 'mirrored'], ['rev', 'reverse'], ['fo', 'follow']]) {
            if (q.has(key)) state[name] = q.get(key) === '1';
        }
        if (q.has('sm')) state.smooth = q.get('sm') !== '0';
        if (q.has('pat')) {
            try {
                const entry = Pattern.validateEntry({
                    id: 'link', rows: Number(q.get('pr')), cols: Number(q.get('pc')), cells: q.get('pat'),
                    rule: state.rule || Shapes.DEFAULT_RULE,
                });
                state.pattern = { rows: entry.rows, cols: entry.cols, cells: entry.cells };
            } catch (err) {
                bad('pattern');
            }
        }
        return { state, warnings };
    }

    return { SIZES, VIEWS, SCALES, DEFAULTS, encodeState, decodeState };
});
