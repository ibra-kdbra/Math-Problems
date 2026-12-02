// Radix-2 fast Fourier transform for power-of-two lengths, in one and two dimensions, and a
// circular convolver for real fields built on it.
//
// A transform of length n = 2^k splits the sum X_f = sum_t x_t w^(f t), w = exp(-2 pi i / n), into
// its even and odd terms, each a transform of length n/2. It is done in place: the input is first
// put in bit-reversed order, then log2(n) passes combine pairs of half-length results
// ("butterflies"). The first two passes need no multiplications and are fused into one; later
// passes read their twiddle factors w^k from one contiguous table per pass, so the inner loop
// walks memory in order.
//
// The inverse transform needs no second code path: swapping the real and imaginary parts of the
// input and of the output turns the forward transform into the unscaled inverse.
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
            // Entries [h, 2h) hold the factors w_{2h}^k, k < h, of the pass that merges blocks of length h.
            this.cos = new Float64Array(Math.max(n, 2));
            this.sin = new Float64Array(Math.max(n, 2));
            for (let h = 1; h < n; h <<= 1) {
                for (let k = 0; k < h; k++) {
                    this.cos[h + k] = Math.cos((Math.PI * k) / h);
                    this.sin[h + k] = -Math.sin((Math.PI * k) / h);
                }
            }
        }

        // Forward transform of the n values starting at offset (unscaled; see the note above for the inverse).
        run(re, im, offset = 0) {
            const n = this.n;
            if (n === 1) return;
            const swap = this.swap;
            for (let i = 0; i < n; i++) {
                const j = swap[i];
                if (j > i) {
                    const a = offset + i;
                    const b = offset + j;
                    let t = re[a]; re[a] = re[b]; re[b] = t;
                    t = im[a]; im[a] = im[b]; im[b] = t;
                }
            }
            if (n === 2) {
                const a = offset;
                const xr = re[a + 1];
                const xi = im[a + 1];
                re[a + 1] = re[a] - xr; im[a + 1] = im[a] - xi;
                re[a] += xr; im[a] += xi;
                return;
            }
            // Passes 1 and 2 together: blocks of four, twiddle factors 1 and -i.
            for (let a = offset, end = offset + n; a < end; a += 4) {
                const r0 = re[a] + re[a + 1];
                const i0 = im[a] + im[a + 1];
                const r1 = re[a] - re[a + 1];
                const i1 = im[a] - im[a + 1];
                const r2 = re[a + 2] + re[a + 3];
                const i2 = im[a + 2] + im[a + 3];
                const r3 = re[a + 2] - re[a + 3];
                const i3 = im[a + 2] - im[a + 3];
                re[a] = r0 + r2; im[a] = i0 + i2;
                re[a + 2] = r0 - r2; im[a + 2] = i0 - i2;
                re[a + 1] = r1 + i3; im[a + 1] = i1 - r3;
                re[a + 3] = r1 - i3; im[a + 3] = i1 + r3;
            }
            const cos = this.cos;
            const sin = this.sin;
            for (let half = 4; half < n; half <<= 1) {
                const size = half << 1;
                for (let start = offset, end = offset + n; start < end; start += size) {
                    for (let k = 0; k < half; k++) {
                        const wr = cos[half + k];
                        const wi = sin[half + k];
                        const a = start + k;
                        const b = a + half;
                        const xr = re[b] * wr - im[b] * wi;
                        const xi = re[b] * wi + im[b] * wr;
                        re[b] = re[a] - xr;
                        im[b] = im[a] - xi;
                        re[a] += xr;
                        im[a] += xi;
                    }
                }
            }
        }
    }

    const plans = new Map();
    function plan(n) {
        if (!plans.has(n)) plans.set(n, new Plan(n));
        return plans.get(n);
    }

    // One-dimensional transform of whole arrays (the inverse divides by n).
    function fft(re, im, inverse = false) {
        const p = plan(re.length);
        if (!inverse) {
            p.run(re, im);
            return;
        }
        p.run(im, re);
        const scale = 1 / re.length;
        for (let i = 0; i < re.length; i++) {
            re[i] *= scale;
            im[i] *= scale;
        }
    }

    // Two-dimensional transform of a rows x cols array stored row by row: rows first, then columns.
    function fft2(re, im, rows, cols, inverse = false) {
        const pr = plan(cols);
        const pc = plan(rows);
        const [a, b] = inverse ? [im, re] : [re, im];
        for (let y = 0; y < rows; y++) pr.run(a, b, y * cols);
        const cr = new Float64Array(rows);
        const ci = new Float64Array(rows);
        const [ca, cb] = inverse ? [ci, cr] : [cr, ci];
        for (let x = 0; x < cols; x++) {
            for (let y = 0; y < rows; y++) { cr[y] = re[y * cols + x]; ci[y] = im[y * cols + x]; }
            pc.run(ca, cb);
            for (let y = 0; y < rows; y++) { re[y * cols + x] = cr[y]; im[y * cols + x] = ci[y]; }
        }
        if (inverse) {
            const scale = 1 / (rows * cols);
            for (let i = 0; i < re.length; i++) { re[i] *= scale; im[i] *= scale; }
        }
    }

    // Transpose a rows x cols array into cols x rows, in tiles so both sides stay in cache.
    function transpose(src, dst, rows, cols) {
        const B = 16;
        for (let y0 = 0; y0 < rows; y0 += B) {
            const y1 = Math.min(rows, y0 + B);
            for (let x0 = 0; x0 < cols; x0 += B) {
                const x1 = Math.min(cols, x0 + B);
                for (let y = y0; y < y1; y++) {
                    for (let x = x0; x < x1; x++) dst[x * rows + y] = src[y * cols + x];
                }
            }
        }
    }

    // Circular convolution of real rows x cols fields with a fixed kernel, organised for speed:
    //  * the input is real, so its transform is Hermitian, X(-k) = conj X(k): only the columns
    //    kx = 0 .. cols/2 are kept, which halves the work of the column pass;
    //  * two real rows travel through one complex transform (a + i b) and are separated afterwards
    //    from that symmetry; the inverse row pass does the same in reverse;
    //  * between the row and the column passes the data is transposed, so every transform reads
    //    contiguous memory, and the spectrum stays in that transposed layout.
    class Convolver {
        constructor(rows, cols) {
            if (!isPowerOfTwo(rows) || !isPowerOfTwo(cols) || rows < 2 || cols < 2) {
                throw new RangeError('sides must be powers of two, at least 2');
            }
            this.rows = rows;
            this.cols = cols;
            this.half = cols / 2 + 1;
            const n = rows * this.half;
            this.re = new Float64Array(n); // rows x half
            this.im = new Float64Array(n);
            this.tre = new Float64Array(n); // transposed: half x rows
            this.tim = new Float64Array(n);
            this.zr = new Float64Array(cols);
            this.zi = new Float64Array(cols);
        }

        // Spectrum of a real field, in transposed layout: frequency (ky, kx), kx <= cols/2, sits at
        // kx * rows + ky. The returned arrays are reused by the next call.
        forward(field) {
            const { rows, cols, half, re, im, zr, zi } = this;
            const p = plan(cols);
            for (let a = 0; a < rows; a += 2) {
                const oa = a * cols;
                const ob = oa + cols;
                for (let x = 0; x < cols; x++) {
                    zr[x] = field[oa + x];
                    zi[x] = field[ob + x];
                }
                p.run(zr, zi);
                const da = a * half;
                const db = da + half;
                for (let k = 0; k < half; k++) {
                    const m = (cols - k) & (cols - 1);
                    re[da + k] = 0.5 * (zr[k] + zr[m]);
                    im[da + k] = 0.5 * (zi[k] - zi[m]);
                    re[db + k] = 0.5 * (zi[k] + zi[m]);
                    im[db + k] = -0.5 * (zr[k] - zr[m]);
                }
            }
            transpose(re, this.tre, rows, half);
            transpose(im, this.tim, rows, half);
            const q = plan(rows);
            for (let x = 0; x < half; x++) q.run(this.tre, this.tim, x * rows);
            return { re: this.tre, im: this.tim };
        }

        // out = field convolved with the kernel whose (real) spectrum, from forward(), is given.
        convolve(field, spectrum, out) {
            const { rows, cols, half, re, im, tre, tim, zr, zi } = this;
            this.forward(field);
            for (let k = 0; k < tre.length; k++) {
                const s = spectrum[k];
                tre[k] *= s;
                tim[k] *= s;
            }
            const q = plan(rows);
            for (let x = 0; x < half; x++) q.run(tim, tre, x * rows); // inverse, unscaled
            transpose(tre, re, half, rows);
            transpose(tim, im, half, rows);
            const p = plan(cols);
            const scale = 1 / (rows * cols);
            for (let a = 0; a < rows; a += 2) {
                const da = a * half;
                const db = da + half;
                for (let k = 0; k < half; k++) {
                    zr[k] = re[da + k] - im[db + k];
                    zi[k] = im[da + k] + re[db + k];
                }
                for (let k = half; k < cols; k++) {
                    const j = cols - k;
                    zr[k] = re[da + j] + im[db + j];
                    zi[k] = re[db + j] - im[da + j];
                }
                p.run(zi, zr); // inverse, unscaled
                const oa = a * cols;
                const ob = oa + cols;
                for (let x = 0; x < cols; x++) {
                    out[oa + x] = zr[x] * scale;
                    out[ob + x] = zi[x] * scale;
                }
            }
            return out;
        }
    }

    return { isPowerOfTwo, fft, fft2, transpose, Convolver };
});
