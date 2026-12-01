// Names and decoded values of the genes, for the genome viewer and editor. The decoding repeats the
// mappings of develop() in genome.js (a gene byte g maps linearly onto a range), written as text.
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
        GENOME_LENGTH, GLOBAL_GENES, SEGMENT_GENES, MAX_GENE_SEGMENTS, GENE, SEG, DIET_GENE, PREFERENCES, lerp,
    } = load('./genome.js');

    const deg = (rad) => `${(rad * 180 / Math.PI).toFixed(0)}°`;

    // Global genes: [index, name, decode(g) -> text, help]
    const GLOBAL = [
        [GENE.SEGMENTS, 'segments', (g) => `${2 + Math.floor(g * (MAX_GENE_SEGMENTS - 1) / 256)} segment blocks`, 'How many of the ten segment blocks build the body.'],
        [GENE.PERIOD, 'stroke period', (g) => `${lerp(16, 80, g).toFixed(0)} steps`, 'Time of one stroke of every joint.'],
        [GENE.SKEW, 'stroke skew', (g) => lerp(-0.8, 0.8, g).toFixed(2), 'Positive: quick stroke, slow recovery.'],
        [GENE.HUE_A, 'hue A', (g) => `${(360 * g / 256).toFixed(0)}°`, 'First body colour.'],
        [GENE.HUE_B, 'hue B', (g) => `${(360 * g / 256).toFixed(0)}°`, 'Second body colour.'],
        [GENE.THICKNESS, 'thickness', (g) => `×${lerp(0.6, 1.5, g).toFixed(2)}`, 'Width factor of all segments.'],
        [GENE.PREFERENCE, 'mate preference', (g) => PREFERENCES[Math.floor(g * PREFERENCES.length / 256)], 'The trait this creature looks for in a mate.'],
        [GENE.CHOOSINESS, 'choosiness', (g) => lerp(0, 0.7, g).toFixed(2), 'Lowest rating of a mate that is accepted.'],
        [GENE.PREFERRED_HUE, 'preferred hue', (g) => `${(360 * g / 256).toFixed(0)}°`, 'The colour sought by creatures that prefer a colour.'],
        [GENE.STEER_GAIN, 'steering gain', (g) => lerp(-2, 2, g).toFixed(2), 'How a heading error turns into a turning command (negative suits tail-first swimmers).'],
        [GENE.LIBIDO, 'libido', (g) => `${(100 * lerp(0.3, 0.9, g)).toFixed(0)} % full`, 'Energy level above which a creature looks for a mate instead of food.'],
        [GENE.LIGHTNESS, 'lightness', (g) => `${lerp(38, 72, g).toFixed(0)} %`, 'Colour lightness.'],
    ];

    // Segment genes by position in a block: [name, decode(g, i), help]
    const SEGMENT = [];
    SEGMENT[SEG.ATTACH] = ['attach', (g, i) => (i === 0 ? `diet ${(g / 255).toFixed(2)}` : g < 128 ? 'continues the chain' : `branch ${g - 128}`),
        'Below 128: hangs from the end of the previous segment; from 128: starts a branch at the root, the head or an earlier segment end. In block 0 this gene is the diet.'];
    SEGMENT[SEG.LENGTH] = ['length', (g) => lerp(6, 28, g).toFixed(1), 'Rod length.'];
    SEGMENT[SEG.WIDTH] = ['width', (g) => lerp(2, 7, g).toFixed(1), 'Rod width before the thickness factor.'];
    SEGMENT[SEG.REST] = ['rest angle', (g, i) => (i === 0 ? 'unused' : deg(lerp(-0.75 * Math.PI, 0.75 * Math.PI, g))), 'Joint angle about which the segment swings.'];
    SEGMENT[SEG.AMP] = ['amplitude', (g, i) => (i === 0 ? 'unused' : `${lerp(0, 1.1, g).toFixed(2)} rad`), 'Size of the swing.'];
    SEGMENT[SEG.PHASE] = ['phase', (g, i) => (i === 0 ? 'unused' : `${(360 * g / 256).toFixed(0)}°`), 'Where in the stroke the joint starts.'];
    SEGMENT[SEG.TURN] = ['turn', (g, i) => (i === 0 ? 'unused' : `${lerp(-0.6, 0.6, g).toFixed(2)} rad`), 'How much the joint bends when the creature turns.'];
    SEGMENT[SEG.FLAGS] = ['flags', (g) => `colour ${g & 1 ? 'B' : 'A'}${g >= 192 ? ', mirror twin' : ''}`, 'Bit 0: which of the two hues. 192 and above: add a mirror-image twin.'];

    // Rows describing every gene of a genome: { index, group, name, value, text, help, used }.
    function describeGenome(genes) {
        if (genes.length !== GENOME_LENGTH) throw new Error('not a genome');
        const blocks = 2 + Math.floor(genes[GENE.SEGMENTS] * (MAX_GENE_SEGMENTS - 1) / 256);
        const rows = [];
        for (const [index, name, decode, help] of GLOBAL) {
            rows.push({ index, group: 'Whole body', name, value: genes[index], text: decode(genes[index]), help, used: true });
        }
        for (let b = 0; b < MAX_GENE_SEGMENTS; b++) {
            for (let k = 0; k < SEGMENT_GENES; k++) {
                const index = GLOBAL_GENES + b * SEGMENT_GENES + k;
                const [name, decode, help] = SEGMENT[k];
                rows.push({
                    index, group: b === 0 ? 'Segment 0 (head)' : `Segment ${b}`, name: index === DIET_GENE ? 'diet' : name,
                    value: genes[index], text: decode(genes[index], b), help, used: b < blocks,
                });
            }
        }
        return rows;
    }

    return { describeGenome, GLOBAL_GENE_COUNT: GLOBAL.length };
});
