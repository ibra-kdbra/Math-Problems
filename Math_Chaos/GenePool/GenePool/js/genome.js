// The genome of a GenePool creature and its development into a body plan.
//
// A genome is GENOME_LENGTH bytes (genes with values 0..255). The first GLOBAL_GENES describe the whole
// creature (number of limbs, stroke period, colours, mate preference...); then come MAX_GENE_SEGMENTS blocks
// of SEGMENT_GENES genes, one block per limb segment. Unused blocks (beyond the segment count) are carried
// along silently and can be switched on by a later mutation of the segment-count gene.
//
// Development turns the genes into a tree of rigid rods ("segments") joined at nodes:
//   segment 0 runs from the root node 0 to the head node 1 (the mouth) and fixes the body's frame;
//   every further segment hangs from an existing node, and its joint angle relative to the segment it hangs
//   from oscillates in time:
//       theta_i(t) = side_i * (rest_i + amp_i * w(omega t + phase_i)) + turn_i * steer
//   with the skewed waveform w(psi) = sin(psi + a sin psi), |a| < 1, whose rise and fall take different times
//   (a power stroke and a slower recovery). steer in [-1, 1] is the creature's turning command.
//   A segment whose mirror flag is set gets a twin on the mirror-image node with side = -1, so bodies can be
//   bilaterally symmetric (a pair of kicking legs, for example).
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

    const GLOBAL_GENES = 12;
    const SEGMENT_GENES = 8;
    const MAX_GENE_SEGMENTS = 10;      // segment blocks in the genome
    const MAX_SEGMENTS = 16;           // segments after adding mirrored twins
    const GENOME_LENGTH = GLOBAL_GENES + MAX_GENE_SEGMENTS * SEGMENT_GENES;

    // Global gene positions.
    const GENE = Object.freeze({
        SEGMENTS: 0,       // number of segment blocks used: 2 .. MAX_GENE_SEGMENTS
        PERIOD: 1,         // stroke period in steps
        SKEW: 2,           // waveform skew a
        HUE_A: 3,          // first body colour
        HUE_B: 4,          // second body colour
        THICKNESS: 5,      // overall width factor
        PREFERENCE: 6,     // which trait this creature looks for in a mate
        CHOOSINESS: 7,     // how attractive a mate must be to be accepted
        PREFERRED_HUE: 8,  // the colour sought by colour-preferring creatures
        STEER_GAIN: 9,     // how strongly (and which way) a heading error becomes a turning command
        LIBIDO: 10,        // energy level (fraction of "full") above which the creature seeks mates, not food
        LIGHTNESS: 11,     // colour lightness
    });

    // Positions inside a segment block.
    const SEG = Object.freeze({ ATTACH: 0, LENGTH: 1, WIDTH: 2, REST: 3, AMP: 4, PHASE: 5, TURN: 6, FLAGS: 7 });

    // Segment 0 (the head) has no joint, so its ATTACH, REST, AMP, PHASE and TURN genes do not shape the body.
    // The first of them holds the diet: the kind of food the creature digests best.
    const DIET_GENE = GLOBAL_GENES + SEG.ATTACH;

    // What a creature may look for in a mate (gene PREFERENCE selects one).
    const PREFERENCES = Object.freeze(['anyone', 'colour', 'long', 'short', 'lively', 'alike', 'fast']);

    const DENSITY = 1;   // mass per unit area of a rod (length x width)

    // Map a gene byte to [lo, hi].
    function lerp(lo, hi, gene) {
        return lo + (hi - lo) * (gene / 255);
    }

    function randomGenome(rng) {
        const genes = new Uint8Array(GENOME_LENGTH);
        for (let i = 0; i < GENOME_LENGTH; i++) genes[i] = rng.int(256);
        return genes;
    }

    // Crossover: the child reads the genome from one parent and switches to the other parent with
    // probability switchRate before each gene, so it inherits runs (mean length 1 / switchRate) from each.
    function crossover(a, b, rng, switchRate = 1 / 12) {
        if (a.length !== b.length) throw new Error('parents have genomes of different lengths');
        const child = new Uint8Array(a.length);
        let source = rng.chance(0.5) ? a : b;
        for (let i = 0; i < a.length; i++) {
            if (i > 0 && rng.chance(switchRate)) source = source === a ? b : a;
            child[i] = source[i];
        }
        return child;
    }

    // Mutation in place: each gene changes with probability rate, half the time by a small step
    // (1..16 up or down, clamped to 0..255) and otherwise to a fresh random byte. Returns the number changed.
    function mutate(genes, rate, rng) {
        let changed = 0;
        for (let i = 0; i < genes.length; i++) {
            if (!rng.chance(rate)) continue;
            let value;
            if (rng.chance(0.5)) {
                const step = 1 + rng.int(16);
                value = genes[i] + (rng.chance(0.5) ? step : -step);
                value = Math.min(255, Math.max(0, value));
            } else {
                value = rng.int(256);
            }
            if (value !== genes[i]) changed++;
            genes[i] = value;
        }
        return changed;
    }

    // Mean absolute gene difference scaled to [0, 1]: a metric on genomes.
    function distance(a, b) {
        let sum = 0;
        for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
        return sum / (255 * a.length);
    }

    function toHex(genes) {
        let text = '';
        for (const g of genes) text += g.toString(16).padStart(2, '0');
        return text;
    }

    function fromHex(text) {
        if (typeof text !== 'string' || text.length !== 2 * GENOME_LENGTH || !/^[0-9a-fA-F]*$/.test(text)) {
            throw new Error(`a genome is ${2 * GENOME_LENGTH} hexadecimal digits`);
        }
        const genes = new Uint8Array(GENOME_LENGTH);
        for (let i = 0; i < GENOME_LENGTH; i++) genes[i] = parseInt(text.substr(2 * i, 2), 16);
        return genes;
    }

    // Development: genes -> body plan (the phenotype used by the physics, behaviour and renderer).
    function develop(genes) {
        if (genes.length !== GENOME_LENGTH) throw new Error(`a genome has ${GENOME_LENGTH} genes`);
        const geneSegments = 2 + Math.floor(genes[GENE.SEGMENTS] * (MAX_GENE_SEGMENTS - 1) / 256);
        const thickness = lerp(0.6, 1.5, genes[GENE.THICKNESS]);

        const segs = [];                 // expanded segment list (twins included)
        const mirrorNode = [0, 1];       // mirror image of each node; nodes 0 and 1 lie on the body axis
        // Where the next segment of a chain grows: behind the root for segment 0 (so the head stays at the
        // front), at the free end for the others. Twins are not listed: branches grow on the original side.
        const growPoint = [];
        const block = (i, k) => genes[GLOBAL_GENES + i * SEGMENT_GENES + k];

        for (let i = 0; i < geneSegments && segs.length < MAX_SEGMENTS; i++) {
            const seg = {
                from: 0,
                ref: -1,                                   // segment whose direction the joint angle is measured from
                length: lerp(6, 28, block(i, SEG.LENGTH)),
                width: lerp(2, 7, block(i, SEG.WIDTH)) * thickness,
                rest: 0, amp: 0, phase: 0, turn: 0, side: 1,
                colour: block(i, SEG.FLAGS) & 1,
                gene: i,
            };
            if (i > 0) {
                // Low ATTACH values continue the chain from the previous gene segment; high values start a
                // branch at the root, the head or the end of any earlier gene segment.
                const attach = block(i, SEG.ATTACH);
                const candidates = [0, 1, ...growPoint.slice(1)];
                seg.from = attach < 128 ? growPoint[i - 1]
                    : candidates[Math.floor((attach - 128) * candidates.length / 128)];
                seg.ref = seg.from === 0 ? -1 : seg.from - 1;    // node k (k >= 1) is the end of segment k - 1
                seg.rest = lerp(-0.75 * Math.PI, 0.75 * Math.PI, block(i, SEG.REST));
                seg.amp = lerp(0, 1.1, block(i, SEG.AMP));
                seg.phase = 2 * Math.PI * block(i, SEG.PHASE) / 256;
                seg.turn = lerp(-0.6, 0.6, block(i, SEG.TURN));
            }
            segs.push(seg);
            const end = segs.length;             // the node this segment ends at
            growPoint.push(i === 0 ? 0 : end);
            mirrorNode[end] = end;
            const wantsTwin = i > 0 && block(i, SEG.FLAGS) >= 192;
            if (wantsTwin && segs.length < MAX_SEGMENTS) {
                const from = mirrorNode[seg.from];
                const twin = { ...seg, from, ref: from === 0 ? -1 : from - 1, side: -1 };
                segs.push(twin);
                const twinEnd = segs.length;
                mirrorNode[end] = twinEnd;
                mirrorNode[twinEnd] = end;
            }
        }

        const n = segs.length;
        const plan = {
            segments: n,
            from: new Int16Array(n), ref: new Int16Array(n),
            length: new Float64Array(n), width: new Float64Array(n),
            mass: new Float64Array(n), rodInertia: new Float64Array(n),
            rest: new Float64Array(n), amp: new Float64Array(n), phase: new Float64Array(n),
            turn: new Float64Array(n), side: new Float64Array(n), colour: new Uint8Array(n),
            geneOf: new Uint8Array(n),                       // the gene segment each rod comes from (twins share it)
            geneSegments,                                    // gene segment blocks in use
            totalMass: 0,
            size: 0,                                         // total length of all segments
            period: lerp(16, 80, genes[GENE.PERIOD]),
            omega: 0,
            skew: lerp(-0.8, 0.8, genes[GENE.SKEW]),
            hueA: 360 * genes[GENE.HUE_A] / 256,
            hueB: 360 * genes[GENE.HUE_B] / 256,
            lightness: lerp(38, 72, genes[GENE.LIGHTNESS]),
            preference: PREFERENCES[Math.floor(genes[GENE.PREFERENCE] * PREFERENCES.length / 256)],
            choosiness: lerp(0, 0.7, genes[GENE.CHOOSINESS]),
            preferredHue: 360 * genes[GENE.PREFERRED_HUE] / 256,
            steerGain: lerp(-2, 2, genes[GENE.STEER_GAIN]),   // negative suits creatures that swim tail first
            libido: lerp(0.3, 0.9, genes[GENE.LIBIDO]),
            liveliness: 0,                                   // mean joint amplitude x stroke frequency
            diet: genes[DIET_GENE] / 255,                    // taste in [0, 1]: which food kind is digested best
            nodeRadius: new Float64Array(n + 1),             // collision radius of each node (half the widest rod there)
        };
        plan.omega = 2 * Math.PI / plan.period;
        let ampSum = 0;
        segs.forEach((s, i) => {
            plan.from[i] = s.from;
            plan.ref[i] = s.ref;
            plan.length[i] = s.length;
            plan.width[i] = s.width;
            plan.mass[i] = DENSITY * s.length * s.width;
            plan.rodInertia[i] = plan.mass[i] * s.length * s.length / 12;   // a thin rod about its middle
            plan.rest[i] = s.rest;
            plan.amp[i] = s.amp;
            plan.phase[i] = s.phase;
            plan.turn[i] = s.turn;
            plan.side[i] = s.side;
            plan.colour[i] = s.colour;
            plan.geneOf[i] = s.gene;
            plan.nodeRadius[s.from] = Math.max(plan.nodeRadius[s.from], 0.5 * s.width);
            plan.nodeRadius[i + 1] = Math.max(plan.nodeRadius[i + 1], 0.5 * s.width);
            plan.totalMass += plan.mass[i];
            plan.size += s.length;
            ampSum += s.amp;
        });
        plan.liveliness = (ampSum / Math.max(1, n - 1)) * plan.omega;
        return plan;
    }

    return {
        GENOME_LENGTH, GLOBAL_GENES, SEGMENT_GENES, MAX_GENE_SEGMENTS, MAX_SEGMENTS, GENE, SEG, DIET_GENE, PREFERENCES, DENSITY, lerp,
        randomGenome, crossover, mutate, distance, toHex, fromHex, develop,
    };
});
