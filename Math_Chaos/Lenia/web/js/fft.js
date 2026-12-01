// Radix-2 fast Fourier transform for power-of-two lengths, in one and two dimensions.
//
// A transform of length n = 2^k splits the sum X_f = sum_t x_t w^(f t), w = exp(-2 pi i / n), into
// its even and odd terms, each a transform of length n/2. Done in place: the input is first put in
// bit-reversed order, then log2(n) passes combine pairs of half-length results ("butterflies").
// The inverse transform uses w^-1 and divides by n.
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.LeniaFFT = api;
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    function isPowerOfTwo(n) {
        return Number.isInteger(n) && n >= 1 && (n & (n - 1)) === 0;
    }

    // Precomputed tables for one length: the bit-reversal permutation and the twiddle factors.
    class Plan {
        constructor(n) {
            if (!isPowerOfTwo(n)) throw new RangeError(`FFT length must be a power of two, got ${n}`);
            this.n = n;
            this.swap = new Uint32Array(n);
            let bits = 0;
            while ((1 << bits) < n) bits++;
            for (let i = 0; i < n; i++) {
                let r = 0;
                for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
                this.swap[i] = r;
            }
            this.cos = new Float64Array(n / 2 || 1);
            this.sin = new Float64Array(n / 2 || 1);
            for (let i = 0; i < n / 2; i++) {
                this.cos[i] = Math.cos((2 * Math.PI * i) / n);
                this.sin[i] = -Math.sin((2 * Math.PI * i) / n);
            }
        }

        // Transform re/im in place, reading and writing n values starting at offset with the given stride.
        run(re, im, inverse, offset = 0, stride = 1) {
            const n = this.n;
            const swap = this.swap;
            for (let i = 0; i < n; i++) {
                const j = swap[i];
                if (j > i) {
                    const a = offset + i * stride;
                    const b = offset + j * stride;
                    let t = re[a]; re[a] = re[b]; re[b] = t;
                    t = im[a]; im[a] = im[b]; im[b] = t;
                }
            }
            const cos = this.cos;
            const sin = this.sin;
            const sign = inverse ? -1 : 1;
            for (let half = 1; half < n; half <<= 1) {
                const step = n / (2 * half); // twiddle index stride for this pass
                const span = half * stride;
                for (let k = 0; k < half; k++) {
                    const wr = cos[k * step];
                    const wi = sign * sin[k * step];
                    for (let a = offset + k * stride, end = offset + n * stride; a < end; a += 2 * span) {
                        const b = a + span;
                        const xr = re[b] * wr - im[b] * wi;
                        const xi = re[b] * wi + im[b] * wr;
                        re[b] = re[a] - xr;
                        im[b] = im[a] - xi;
                        re[a] += xr;
                        im[a] += xi;
                    }
                }
            }
            if (inverse) {
                const scale = 1 / n;
                for (let i = 0, a = offset; i < n; i++, a += stride) {
                    re[a] *= scale;
                    im[a] *= scale;
                }
            }
        }
    }

    const plans = new Map();
    function plan(n) {
        if (!plans.has(n)) plans.set(n, new Plan(n));
        return plans.get(n);
    }

    // One-dimensional transform of whole arrays.
    function fft(re, im, inverse = false) {
        plan(re.length).run(re, im, inverse);
    }

    // Two-dimensional transform of a rows x cols array stored row by row: rows first, then columns.
    function fft2(re, im, rows, cols, inverse = false) {
        const pr = plan(cols);
        for (let y = 0; y < rows; y++) pr.run(re, im, inverse, y * cols, 1);
        const pc = plan(rows);
        for (let x = 0; x < cols; x++) pc.run(re, im, inverse, x, cols);
    }

    // Circular convolution of real rows x cols fields with a kernel, organised for speed:
    //  * the input is real, so two rows travel through one complex transform (a + i b) and are
    //    separated afterwards using the symmetry X(n - k) = conj X(k) of real-input transforms;
    //  * between the row and the column passes the data is transposed, so every transform reads
    //    contiguous memory; the spectrum stays in transposed layout and is never transposed back
    //    until the inverse transform;
    //  * the inverse row pass produces real output, so again two rows share one transform.
    class Convolver {
        constructor(rows, cols) {
            if (!isPowerOfTwo(rows) || !isPowerOfTwo(cols) || rows < 2 || cols < 2) {
                throw new RangeError('sides must be powers of two, at least 2');
            }
            this.rows = rows;
            this.cols = cols;
            const n = rows * cols;
            this.re = new Float64Array(n);
            this.im = new Float64Array(n);
            this.tre = new Float64Array(n); // transposed: cols x rows
            this.tim = new Float64Array(n);
            this.zr = new Float64Array(cols);
            this.zi = new Float64Array(cols);
        }

        // Spectrum of a real field, in transposed layout (frequency (ky, kx) at kx * rows + ky).
        forward(field) {
            const { rows, cols, re, im, zr, zi } = this;
            const p = plan(cols);
            for (let a = 0; a < rows; a += 2) {
                const oa = a * cols;
                const ob = oa + cols;
                for (let x = 0; x < cols; x++) {
                    zr[x] = field[oa + x];
                    zi[x] = field[ob + x];
                }
                p.run(zr, zi, false);
                for (let k = 0; k < cols; k++) {
                    const m = (cols - k) & (cols - 1);
                    re[oa + k] = 0.5 * (zr[k] + zr[m]);
                    im[oa + k] = 0.5 * (zi[k] - zi[m]);
                    re[ob + k] = 0.5 * (zi[k] + zi[m]);
                    im[ob + k] = -0.5 * (zr[k] - zr[m]);
                }
            }
            transpose(re, this.tre, rows, cols);
            transpose(im, this.tim, rows, cols);
            const q = plan(rows);
            for (let x = 0; x < cols; x++) q.run(this.tre, this.tim, false, x * rows, 1);
            return { re: this.tre, im: this.tim };
        }

        // out = field convolved with the kernel whose (real) spectrum, from forward(), is given.
        convolve(field, spectrum, out) {
            const { rows, cols, re, im, tre, tim, zr, zi } = this;
            this.forward(field);
            for (let k = 0; k < tre.length; k++) {
                tre[k] *= spectrum[k];
                tim[k] *= spectrum[k];
            }
            const q = plan(rows);
            for (let x = 0; x < cols; x++) q.run(tre, tim, true, x * rows, 1);
            transpose(tre, re, cols, rows);
            transpose(tim, im, cols, rows);
            const p = plan(cols);
            for (let a = 0; a < rows; a += 2) {
                const oa = a * cols;
                const ob = oa + cols;
                for (let k = 0; k < cols; k++) {
                    zr[k] = re[oa + k] - im[ob + k];
                    zi[k] = im[oa + k] + re[ob + k];
                }
                p.run(zr, zi, true);
                for (let x = 0; x < cols; x++) {
                    out[oa + x] = zr[x];
                    out[ob + x] = zi[x];
                }
            }
            return out;
        }
    }

    function transpose(src, dst, rows, cols) {
        const B = 16; // in tiles, to stay within the cache
        for (let y0 = 0; y0 < rows; y0 += B) {
            for (let x0 = 0; x0 < cols; x0 += B) {
                const y1 = Math.min(rows, y0 + B);
                const x1 = Math.min(cols, x0 + B);
                for (let y = y0; y < y1; y++) {
                    for (let x = x0; x < x1; x++) dst[x * rows + y] = src[y * cols + x];
                }
            }
        }
    }

    return { isPowerOfTwo, fft, fft2, Convolver };
});
