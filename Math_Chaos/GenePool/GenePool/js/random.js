// Seedable pseudo-random numbers for the GenePool simulation.
//
// Every random decision of the simulation (genomes, food placement, mutations, crossover points, wandering)
// is drawn from one Random object owned by the world, so a seed fixes the whole run.
//
// Generator: xoshiro128** (Blackman and Vigna), 128 bits of state, period 2^128 - 1, which passes the usual
// statistical test batteries and needs only 32-bit integer arithmetic (Math.imul, >>>).
// Seeding: the seed text is hashed with 32-bit FNV-1a and the hash is expanded to four state words with the
// splitmix32 finaliser, so similar seeds ("1", "2") give unrelated streams.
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

    const TWO_POW_32 = 4294967296;

    function rotl(x, k) {
        return (x << k) | (x >>> (32 - k));
    }

    // FNV-1a over the UTF-16 code units of the seed text.
    function fnv1a(text) {
        let h = 0x811c9dc5;
        for (let i = 0; i < text.length; i++) {
            h ^= text.charCodeAt(i);
            h = Math.imul(h, 0x01000193);
        }
        return h >>> 0;
    }

    // Expand a 32-bit hash into four well-mixed state words (splitmix32).
    function seedWords(seed) {
        let x = fnv1a(String(seed));
        const words = new Uint32Array(4);
        for (let i = 0; i < 4; i++) {
            x = (x + 0x9e3779b9) >>> 0;
            let z = x;
            z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
            z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
            words[i] = (z ^ (z >>> 16)) >>> 0;
        }
        if ((words[0] | words[1] | words[2] | words[3]) === 0) words[0] = 1;  // the all-zero state is a fixed point
        return words;
    }

    class Random {
        constructor(seed) {
            this.seed = String(seed);
            this.state = seedWords(this.seed);
        }

        // Next 32-bit unsigned integer.
        nextUint32() {
            const s = this.state;
            const result = Math.imul(rotl(Math.imul(s[1], 5), 7), 9) >>> 0;
            const t = s[1] << 9;
            s[2] ^= s[0];
            s[3] ^= s[1];
            s[1] ^= s[2];
            s[0] ^= s[3];
            s[2] ^= t;
            s[3] = rotl(s[3], 11);
            return result;
        }

        // Uniform on [0, 1) with 53 random bits.
        next() {
            const hi = this.nextUint32() >>> 5;   // 27 bits
            const lo = this.nextUint32() >>> 6;   // 26 bits
            return (hi * 67108864 + lo) / 9007199254740992;
        }

        // Uniform on [lo, hi).
        range(lo, hi) {
            return lo + (hi - lo) * this.next();
        }

        // Uniform integer in 0 .. n - 1.
        int(n) {
            return Math.floor(this.next() * n);
        }

        // true with probability p.
        chance(p) {
            return this.next() < p;
        }

        // Standard normal deviate (Box-Muller; one of the pair is discarded to keep the state simple).
        normal() {
            const u = 1 - this.next();   // (0, 1]
            const v = this.next();
            return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
        }

        // Uniform angle in [-pi, pi).
        angle() {
            return this.range(-Math.PI, Math.PI);
        }

        // The state as four plain numbers, for saving a pool; setState restores it exactly.
        getState() {
            return Array.from(this.state);
        }

        setState(words) {
            if (!Array.isArray(words) || words.length !== 4) throw new Error('random state must be four 32-bit words');
            for (let i = 0; i < 4; i++) this.state[i] = words[i] >>> 0;
            if ((this.state[0] | this.state[1] | this.state[2] | this.state[3]) === 0) this.state[0] = 1;
        }
    }

    // A short random seed text for runs started without ?seed=, so that they can still be repeated.
    function freshSeed() {
        const words = new Uint32Array(1);
        if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(words);
        else words[0] = Math.floor(Math.random() * TWO_POW_32);
        return words[0].toString(36);
    }

    return { Random, freshSeed };
});
