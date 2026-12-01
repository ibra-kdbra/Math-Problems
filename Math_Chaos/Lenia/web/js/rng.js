// Seeded pseudo-random numbers, so a random soup can be reproduced from its seed.
//
// The generator is xoshiro128**: a 128-bit state of four 32-bit words advanced by shifts, xors and
// a rotation, with the output scrambled by a multiply-rotate-multiply. Its period is 2^128 - 1.
// The state is filled from the seed by a splitmix-style hash so that nearby seeds give unrelated
// sequences and the state is never all zero.
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.LeniaRandom = api;
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    function rotl(x, k) {
        return (x << k) | (x >>> (32 - k));
    }

    // A 32-bit avalanche hash of a counter (each output bit depends on every input bit).
    function mix32(z) {
        z = (z + 0x9e3779b9) | 0;
        z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
        z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
        return (z ^ (z >>> 16)) >>> 0;
    }

    class Random {
        constructor(seed = 1) {
            this.seed = seed >>> 0;
            let z = this.seed;
            this.s = new Uint32Array(4);
            for (let i = 0; i < 4; i++) {
                z = (z + 0x6d2b79f5) >>> 0;
                this.s[i] = mix32(z);
            }
            if ((this.s[0] | this.s[1] | this.s[2] | this.s[3]) === 0) this.s[0] = 1;
        }

        // Next 32-bit unsigned integer.
        nextUint32() {
            const s = this.s;
            const out = Math.imul(rotl(Math.imul(s[1], 5), 7), 9) >>> 0;
            const t = s[1] << 9;
            s[2] ^= s[0];
            s[3] ^= s[1];
            s[1] ^= s[2];
            s[0] ^= s[3];
            s[2] ^= t;
            s[3] = rotl(s[3], 11);
            return out;
        }

        // Uniform double in [0, 1) with 32 random bits.
        next() {
            return this.nextUint32() / 4294967296;
        }

        // Uniform integer in [0, n).
        below(n) {
            return Math.floor(this.next() * n);
        }
    }

    return { Random, mix32 };
});
