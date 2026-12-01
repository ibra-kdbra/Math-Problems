// Hand-made genomes: a builder that writes genes from physical values, and a gallery of named swimbots.
//
// The builder does the inverse of development (genome.js): it takes lengths, angles and phases and finds the
// gene bytes that decode to them, so a body can be described instead of searched for.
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
    const {
        GENOME_LENGTH, GLOBAL_GENES, SEGMENT_GENES, MAX_GENE_SEGMENTS, GENE, SEG, DIET_GENE, PREFERENCES,
    } = load('./genome.js');

    // The byte that decodes to `value` in [lo, hi].
    function byteFor(value, lo, hi) {
        return Math.max(0, Math.min(255, Math.round(255 * (value - lo) / (hi - lo))));
    }

    // The byte of the ATTACH gene that selects `target`: 'chain' (continue the previous segment), 'root', 'head'
    // or a gene segment number k >= 1 (the free end of that segment). `index` is the segment's own position.
    function attachByte(target, index) {
        if (target === 'chain') return 0;
        const count = index + 1;                       // candidates: root, head, ends of segments 1 .. index - 1
        const slot = target === 'root' ? 0 : target === 'head' ? 1 : 1 + target;
        if (slot >= count) throw new Error(`segment ${index} cannot attach to ${target}`);
        return 128 + Math.ceil(slot * 128 / count);
    }

    // spec: {
    //   period (steps), skew, hues: [a, b] in degrees, lightness (%), thickness (0.6..1.5), steerGain (-2..2),
    //   libido (0.3..0.9), preference, choosiness (0..0.7), preferredHue (degrees), diet (0..1),
    //   segments: [{ attach, length (6..28), width (2..7), rest (rad), amp (rad), phase (fraction of a cycle),
    //                turn (rad), mirror (bool), colour (0 or 1) }]   // the first one is the head
    // }
    function buildGenome(spec) {
        const g = new Uint8Array(GENOME_LENGTH).fill(128);
        const segs = spec.segments;
        if (segs.length < 2 || segs.length > MAX_GENE_SEGMENTS) throw new Error('a body has 2 to 10 gene segments');
        g[GENE.SEGMENTS] = Math.ceil((segs.length - 2) * 256 / (MAX_GENE_SEGMENTS - 1)) + 1;
        g[GENE.PERIOD] = byteFor(spec.period ?? 48, 16, 80);
        g[GENE.SKEW] = byteFor(spec.skew ?? 0, -0.8, 0.8);
        g[GENE.HUE_A] = Math.round(((spec.hues?.[0] ?? 120) % 360) * 256 / 360);
        g[GENE.HUE_B] = Math.round(((spec.hues?.[1] ?? 60) % 360) * 256 / 360);
        g[GENE.LIGHTNESS] = byteFor(spec.lightness ?? 55, 38, 72);
        g[GENE.THICKNESS] = byteFor(spec.thickness ?? 1, 0.6, 1.5);
        g[GENE.PREFERENCE] = Math.floor((PREFERENCES.indexOf(spec.preference ?? 'anyone') + 0.5) * 256 / PREFERENCES.length);
        g[GENE.CHOOSINESS] = byteFor(spec.choosiness ?? 0, 0, 0.7);
        g[GENE.PREFERRED_HUE] = Math.round(((spec.preferredHue ?? 0) % 360) * 256 / 360);
        g[GENE.STEER_GAIN] = byteFor(spec.steerGain ?? 0.6, -2, 2);
        g[GENE.LIBIDO] = byteFor(spec.libido ?? 0.5, 0.3, 0.9);
        g[DIET_GENE] = Math.round(255 * (spec.diet ?? 0.5));
        segs.forEach((s, i) => {
            const base = GLOBAL_GENES + i * SEGMENT_GENES;
            g[base + SEG.LENGTH] = byteFor(s.length, 6, 28);
            g[base + SEG.WIDTH] = byteFor(s.width, 2, 7);
            if (i > 0) {
                g[base + SEG.ATTACH] = attachByte(s.attach ?? 'chain', i);
                g[base + SEG.REST] = byteFor(s.rest ?? 0, -0.75 * Math.PI, 0.75 * Math.PI);
                g[base + SEG.AMP] = byteFor(s.amp ?? 0, 0, 1.1);
                g[base + SEG.PHASE] = Math.round((((s.phase ?? 0) % 1) + 1) % 1 * 256) % 256;
                g[base + SEG.TURN] = byteFor(s.turn ?? 0, -0.6, 0.6);
            }
            g[base + SEG.FLAGS] = (s.mirror ? 192 : 0) + (s.colour ? 1 : 0);
        });
        return g;
    }

    const SWIMBOTS = {};
    function define(name, about, spec) {
        SWIMBOTS[name] = { name, about, spec };
    }

    // Segment shorthands (angles in radians, phase as a fraction of the stroke period).
    const head = (length, width, colour = 0) => ({ length, width, colour });
    const seg = (s) => s;

    define('Darwin', 'A frog: a head, a trunk and a mirrored pair of two-part legs that kick head first.', {
        period: 60, skew: 0.5, hues: [100, 70], lightness: 56, thickness: 1.05, steerGain: 0.5, libido: 0.5,
        segments: [
            head(16.4, 5.1),
            seg({ attach: 'chain', length: 22.4, width: 5.5, rest: 0.05, amp: 0.1, phase: 0, turn: 0.2 }),
            seg({ attach: 'chain', length: 18.8, width: 4.2, rest: 0.45, amp: 0.95, phase: 0, turn: 0.15, mirror: true }),
            seg({ attach: 'chain', length: 18.8, width: 3.5, rest: 0, amp: 0.95, phase: 0.75, turn: 0, mirror: true, colour: 1 }),
        ],
    });
    define('Wallace', 'An eel: a chain of equal segments carrying a travelling wave from head to tail.', {
        period: 40, skew: 0, hues: [195, 215], lightness: 52, thickness: 0.9, steerGain: 0.7, libido: 0.45,
        segments: [
            head(14, 4.5, 1),
            ...[0, 1, 2, 3, 4, 5].map((k) => seg({ attach: k === 0 ? 'root' : 'chain', length: 16, width: 3.4, rest: 0, amp: 0.55, phase: -0.14 * k, turn: 0.08, colour: k % 2 })),
        ],
    });
    define('Mendel', 'A butterfly swimmer: two mirrored two-part fins flap from the head, the outer joint lagging the inner.', {
        period: 44, skew: 0, hues: [30, 50], lightness: 58, thickness: 1.1, steerGain: 0.4, libido: 0.5,
        segments: [
            head(20, 6, 0),
            seg({ attach: 'root', length: 14, width: 5, rest: 0, amp: 0.1, phase: 0 }),
            seg({ attach: 'head', length: 20, width: 3.2, rest: 0.6, amp: 0.85, phase: 0, turn: 0.2, mirror: true, colour: 1 }),
            seg({ attach: 'chain', length: 18, width: 2.6, rest: 0, amp: 0.9, phase: 0.3, mirror: true, colour: 1 }),
        ],
    });
    define('Turing', 'A striped snake: nine thin segments whose colours alternate, a slow gentle wave runs down the body.', {
        period: 56, skew: 0, hues: [280, 60], lightness: 50, thickness: 0.8, steerGain: 0.8, libido: 0.5,
        segments: [
            head(12, 4, 1),
            ...[0, 1, 2, 3, 4, 5, 6, 7].map((k) => seg({ attach: k === 0 ? 'root' : 'chain', length: 14, width: 3, rest: 0, amp: 0.42, phase: -0.1 * k, turn: 0.07, colour: k % 2 })),
        ],
    });
    define('Margulis', 'A flagellate: a round head with two mirrored three-part tails beating with a phase lag.', {
        period: 36, skew: 0.1, hues: [165, 190], lightness: 55, thickness: 1.2, steerGain: 0.6, libido: 0.5,
        segments: [
            head(10, 7, 1),
            seg({ attach: 'root', length: 18, width: 2.6, rest: 0.4, amp: 0.55, phase: 0, turn: 0.25, mirror: true }),
            seg({ attach: 'chain', length: 18, width: 2.4, rest: 0, amp: 0.55, phase: -0.16, mirror: true }),
            seg({ attach: 'chain', length: 18, width: 2.2, rest: 0, amp: 0.55, phase: -0.32, mirror: true }),
        ],
    });
    define('Wilson', 'An insect: a three-part trunk with a mirrored pair of two-part paddling legs on each part, beating in a wave.', {
        period: 52, skew: 0.5, hues: [20, 5], lightness: 45, thickness: 1.15, steerGain: 0.5, libido: 0.55,
        segments: [
            head(12, 5.5, 1),
            seg({ attach: 'root', length: 14, width: 5.5, rest: 0, amp: 0.06, phase: 0 }),
            seg({ attach: 'chain', length: 14, width: 5.2, rest: 0, amp: 0.06, phase: 0 }),
            seg({ attach: 'chain', length: 14, width: 4.8, rest: 0, amp: 0.06, phase: 0 }),
            ...[1, 2, 3].flatMap((trunk, k) => [
                seg({ attach: trunk, length: 16, width: 3.2, rest: 0.4, amp: 1, phase: 0.2 * k, turn: 0.15, mirror: true }),
                seg({ attach: 'chain', length: 16, width: 2.6, rest: 0, amp: 1, phase: 0.2 * k - 0.25, mirror: true, colour: 1 }),
            ]),
        ],
    });
    define('Dawkins', 'A tadpole: a big head and a tail of four segments whose beat grows towards the tip.', {
        period: 34, skew: 0, hues: [210, 240], lightness: 50, thickness: 1.1, steerGain: 0.7, libido: 0.5,
        segments: [
            head(18, 7, 0),
            seg({ attach: 'root', length: 16, width: 3.6, rest: 0, amp: 0.3, phase: 0, turn: 0.1, colour: 1 }),
            seg({ attach: 'chain', length: 16, width: 3, rest: 0, amp: 0.5, phase: -0.15, turn: 0.1, colour: 1 }),
            seg({ attach: 'chain', length: 16, width: 2.6, rest: 0, amp: 0.7, phase: -0.3, turn: 0.1, colour: 1 }),
            seg({ attach: 'chain', length: 16, width: 2.2, rest: 0, amp: 0.9, phase: -0.45, turn: 0.1, colour: 1 }),
        ],
    });
    define('Dennett', 'A jelly: a bell of two mirrored fins that close with a quick stroke and open slowly.', {
        period: 64, skew: 0.5, hues: [320, 300], lightness: 62, thickness: 1.2, steerGain: 0.4, libido: 0.5,
        segments: [
            head(14, 6, 1),
            seg({ attach: 'root', length: 22, width: 3.4, rest: 0.4, amp: 0.8, phase: 0, mirror: true, turn: 0.2 }),
            seg({ attach: 'chain', length: 20, width: 2.8, rest: 0, amp: 0.8, phase: -0.3, mirror: true }),
        ],
    });

    const NAMES = Object.freeze(Object.keys(SWIMBOTS));

    // The genome of a named swimbot.
    function swimbotGenome(name) {
        const entry = SWIMBOTS[name];
        if (!entry) throw new Error(`unknown swimbot "${name}" (one of: ${NAMES.join(', ')})`);
        return buildGenome(entry.spec);
    }

    return { buildGenome, swimbotGenome, SWIMBOTS, SWIMBOT_NAMES: NAMES };
});
