/* SPDX-License-Identifier: MIT */
#include "bigint.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "random.h"
#include "util.h"

#define LIMB_BITS 32
#define LIMB_BASE ((uint64_t)1 << LIMB_BITS)

/* ---------------------------------------------------------------------------------------------
 * Storage */

static uint32_t *alloc_limbs(size_t count)
{
    uint32_t *p = calloc(count ? count : 1, sizeof *p);
    if (p == NULL) {
        fputs("bigint: out of memory\n", stderr);
        abort();
    }
    return p;
}

static void free_limbs(uint32_t *p, size_t count)
{
    if (p != NULL) {
        secure_wipe(p, count * sizeof *p);
        free(p);
    }
}

/* Room for at least n limbs; the limbs in use are kept, the new ones are zero. */
static void reserve(bigint *a, size_t n)
{
    if (n <= a->cap)
        return;
    uint32_t *fresh = alloc_limbs(n);
    if (a->len > 0)
        memcpy(fresh, a->limb, a->len * sizeof *fresh);
    free_limbs(a->limb, a->cap);
    a->limb = fresh;
    a->cap = n;
}

/* Drops leading zero limbs so that len is exact. */
static void trim(bigint *a)
{
    while (a->len > 0 && a->limb[a->len - 1] == 0)
        a->len--;
}

/* Moves t into r (r's old storage is wiped and freed). */
static void take(bigint *r, bigint *t)
{
    bi_swap(r, t);
    bi_free(t);
}

void bi_init(bigint *a)
{
    a->limb = NULL;
    a->len = 0;
    a->cap = 0;
}

void bi_free(bigint *a)
{
    free_limbs(a->limb, a->cap);
    bi_init(a);
}

void bi_set_u32(bigint *a, uint32_t value)
{
    reserve(a, 1);
    a->limb[0] = value;
    a->len = value != 0;
}

void bi_copy(bigint *dst, const bigint *src)
{
    if (dst == src)
        return;
    reserve(dst, src->len);
    if (src->len > 0)
        memcpy(dst->limb, src->limb, src->len * sizeof *dst->limb);
    dst->len = src->len;
}

void bi_swap(bigint *a, bigint *b)
{
    const bigint t = *a;
    *a = *b;
    *b = t;
}

/* ---------------------------------------------------------------------------------------------
 * Comparison and bits */

int bi_is_zero(const bigint *a)
{
    return a->len == 0;
}

int bi_is_odd(const bigint *a)
{
    return a->len > 0 && (a->limb[0] & 1);
}

int bi_cmp(const bigint *a, const bigint *b)
{
    if (a->len != b->len)
        return a->len < b->len ? -1 : 1;
    for (size_t i = a->len; i-- > 0;) {
        if (a->limb[i] != b->limb[i])
            return a->limb[i] < b->limb[i] ? -1 : 1;
    }
    return 0;
}

int bi_cmp_u32(const bigint *a, uint32_t b)
{
    if (a->len > 1)
        return 1;
    const uint32_t value = a->len ? a->limb[0] : 0;
    return value < b ? -1 : value > b;
}

size_t bi_bits(const bigint *a)
{
    if (a->len == 0)
        return 0;
    size_t bits = (a->len - 1) * LIMB_BITS;
    for (uint32_t top = a->limb[a->len - 1]; top != 0; top >>= 1)
        bits++;
    return bits;
}

int bi_bit(const bigint *a, size_t i)
{
    const size_t index = i / LIMB_BITS;
    return index < a->len ? (int)(a->limb[index] >> (i % LIMB_BITS) & 1) : 0;
}

/* ---------------------------------------------------------------------------------------------
 * Addition, subtraction, multiplication, shifts */

void bi_add(bigint *r, const bigint *a, const bigint *b)
{
    const bigint *longer = a->len >= b->len ? a : b;
    const bigint *shorter = longer == a ? b : a;
    bigint t;
    bi_init(&t);
    reserve(&t, longer->len + 1);
    uint64_t carry = 0;
    for (size_t i = 0; i < longer->len; i++) {
        const uint64_t sum = (uint64_t)longer->limb[i] + (i < shorter->len ? shorter->limb[i] : 0) + carry;
        t.limb[i] = (uint32_t)sum;
        carry = sum >> LIMB_BITS;
    }
    t.limb[longer->len] = (uint32_t)carry;
    t.len = longer->len + 1;
    trim(&t);
    take(r, &t);
}

int bi_sub(bigint *r, const bigint *a, const bigint *b)
{
    if (bi_cmp(a, b) < 0) {
        bi_set_u32(r, 0);
        return -1;
    }
    bigint t;
    bi_init(&t);
    reserve(&t, a->len);
    uint64_t borrow = 0;
    for (size_t i = 0; i < a->len; i++) {
        /* a negative difference wraps around 2^64 and sets bit 63 */
        const uint64_t diff = (uint64_t)a->limb[i] - (i < b->len ? b->limb[i] : 0) - borrow;
        t.limb[i] = (uint32_t)diff;
        borrow = diff >> 63;
    }
    t.len = a->len;
    trim(&t);
    take(r, &t);
    return 0;
}

void bi_mul(bigint *r, const bigint *a, const bigint *b)
{
    bigint t;
    bi_init(&t);
    if (a->len == 0 || b->len == 0) {
        take(r, &t);
        return;
    }
    reserve(&t, a->len + b->len); /* zero-filled */
    for (size_t i = 0; i < a->len; i++) {
        uint64_t carry = 0;
        for (size_t j = 0; j < b->len; j++) {
            /* at most (2^32 - 1)^2 + 2 (2^32 - 1) = 2^64 - 1: no overflow */
            const uint64_t cur = (uint64_t)a->limb[i] * b->limb[j] + t.limb[i + j] + carry;
            t.limb[i + j] = (uint32_t)cur;
            carry = cur >> LIMB_BITS;
        }
        t.limb[i + b->len] = (uint32_t)carry;
    }
    t.len = a->len + b->len;
    trim(&t);
    take(r, &t);
}

void bi_shl(bigint *r, const bigint *a, size_t bits)
{
    bigint t;
    bi_init(&t);
    if (a->len > 0) {
        const size_t limbs = bits / LIMB_BITS;
        const unsigned shift = (unsigned)(bits % LIMB_BITS);
        reserve(&t, a->len + limbs + 1);
        for (size_t i = 0; i < a->len; i++) {
            t.limb[i + limbs] |= a->limb[i] << shift;
            if (shift != 0)
                t.limb[i + limbs + 1] = a->limb[i] >> (LIMB_BITS - shift);
        }
        t.len = a->len + limbs + 1;
        trim(&t);
    }
    take(r, &t);
}

void bi_shr(bigint *r, const bigint *a, size_t bits)
{
    bigint t;
    bi_init(&t);
    const size_t limbs = bits / LIMB_BITS;
    const unsigned shift = (unsigned)(bits % LIMB_BITS);
    if (limbs < a->len) {
        reserve(&t, a->len - limbs);
        t.len = a->len - limbs;
        for (size_t i = 0; i < t.len; i++) {
            uint32_t value = a->limb[i + limbs] >> shift;
            if (shift != 0 && i + limbs + 1 < a->len)
                value |= a->limb[i + limbs + 1] << (LIMB_BITS - shift);
            t.limb[i] = value;
        }
        trim(&t);
    }
    take(r, &t);
}

/* ---------------------------------------------------------------------------------------------
 * Division */

/* a = a * mul + add, in place */
static void mul_add_u32(bigint *a, uint32_t mul, uint32_t add)
{
    uint64_t carry = add;
    for (size_t i = 0; i < a->len; i++) {
        const uint64_t cur = (uint64_t)a->limb[i] * mul + carry;
        a->limb[i] = (uint32_t)cur;
        carry = cur >> LIMB_BITS;
    }
    if (carry != 0) {
        reserve(a, a->len + 1);
        a->limb[a->len++] = (uint32_t)carry;
    }
}

/* a = floor(a / d) in place, returning a mod d */
static uint32_t div_u32_in_place(bigint *a, uint32_t d)
{
    uint64_t rem = 0;
    for (size_t i = a->len; i-- > 0;) {
        const uint64_t cur = rem << LIMB_BITS | a->limb[i];
        a->limb[i] = (uint32_t)(cur / d);
        rem = cur % d;
    }
    trim(a);
    return (uint32_t)rem;
}

uint32_t bi_mod_u32(const bigint *a, uint32_t m)
{
    uint64_t rem = 0;
    for (size_t i = a->len; i-- > 0;)
        rem = (rem << LIMB_BITS | a->limb[i]) % m;
    return (uint32_t)rem;
}

int bi_divmod(bigint *q, bigint *rem, const bigint *a, const bigint *b)
{
    if (b->len == 0)
        return -1;
    bigint quotient, remainder;
    bi_init(&quotient);
    bi_init(&remainder);

    if (bi_cmp(a, b) < 0) {
        bi_copy(&remainder, a);
    } else if (b->len == 1) {
        bi_copy(&quotient, a);
        bi_set_u32(&remainder, div_u32_in_place(&quotient, b->limb[0]));
    } else {
        /* Algorithm D. Normalise so that the divisor's top limb has its top bit set; then the
         * quotient digit estimated from the top two limbs of the remainder and the top limb of the
         * divisor is at most 2 too large, and the test against the second limb removes most errors. */
        const size_t n = b->len, m = a->len - b->len;
        unsigned shift = 0;
        for (uint32_t top = b->limb[n - 1]; !(top & 0x80000000u); top <<= 1)
            shift++;

        uint32_t *v = alloc_limbs(n), *u = alloc_limbs(m + n + 1);
        for (size_t i = n; i-- > 0;)
            v[i] = b->limb[i] << shift | (shift && i > 0 ? b->limb[i - 1] >> (LIMB_BITS - shift) : 0);
        u[m + n] = shift ? a->limb[m + n - 1] >> (LIMB_BITS - shift) : 0;
        for (size_t i = m + n; i-- > 0;)
            u[i] = a->limb[i] << shift | (shift && i > 0 ? a->limb[i - 1] >> (LIMB_BITS - shift) : 0);

        reserve(&quotient, m + 1);
        for (size_t j = m + 1; j-- > 0;) {
            const uint64_t numerator = (uint64_t)u[j + n] << LIMB_BITS | u[j + n - 1];
            uint64_t qhat = numerator / v[n - 1];
            uint64_t rhat = numerator % v[n - 1];
            while (qhat >= LIMB_BASE || qhat * v[n - 2] > (rhat << LIMB_BITS | u[j + n - 2])) {
                qhat--;
                rhat += v[n - 1];
                if (rhat >= LIMB_BASE)
                    break;
            }

            /* u[j .. j+n] -= qhat * v */
            uint64_t carry = 0, borrow = 0;
            for (size_t i = 0; i < n; i++) {
                const uint64_t product = qhat * v[i] + carry;
                carry = product >> LIMB_BITS;
                const uint64_t diff = (uint64_t)u[i + j] - (uint32_t)product - borrow;
                u[i + j] = (uint32_t)diff;
                borrow = diff >> 63;
            }
            const uint64_t top = (uint64_t)u[j + n] - carry - borrow;
            u[j + n] = (uint32_t)top;

            if (top >> 63) {
                /* qhat was one too large: add v back */
                qhat--;
                uint64_t c = 0;
                for (size_t i = 0; i < n; i++) {
                    const uint64_t sum = (uint64_t)u[i + j] + v[i] + c;
                    u[i + j] = (uint32_t)sum;
                    c = sum >> LIMB_BITS;
                }
                u[j + n] += (uint32_t)c;
            }
            quotient.limb[j] = (uint32_t)qhat;
        }
        quotient.len = m + 1;
        trim(&quotient);

        reserve(&remainder, n);
        for (size_t i = 0; i < n; i++)
            remainder.limb[i] = u[i] >> shift | (shift && i + 1 < n ? u[i + 1] << (LIMB_BITS - shift) : 0);
        remainder.len = n;
        trim(&remainder);
        free_limbs(u, m + n + 1);
        free_limbs(v, n);
    }

    if (q != NULL)
        take(q, &quotient);
    if (rem != NULL)
        take(rem, &remainder);
    bi_free(&quotient);
    bi_free(&remainder);
    return 0;
}

int bi_mod(bigint *r, const bigint *a, const bigint *m)
{
    return bi_divmod(NULL, r, a, m);
}

int bi_mulmod(bigint *r, const bigint *a, const bigint *b, const bigint *m)
{
    if (m->len == 0)
        return -1;
    bigint t;
    bi_init(&t);
    bi_mul(&t, a, b);
    bi_mod(r, &t, m);
    bi_free(&t);
    return 0;
}

/* ---------------------------------------------------------------------------------------------
 * Greatest common divisor and inverse */

void bi_gcd(bigint *r, const bigint *a, const bigint *b)
{
    bigint x, y, t;
    bi_init(&x);
    bi_init(&y);
    bi_init(&t);
    bi_copy(&x, a);
    bi_copy(&y, b);
    while (!bi_is_zero(&y)) { /* gcd(x, y) = gcd(y, x mod y) */
        bi_mod(&t, &x, &y);
        bi_swap(&x, &y);
        bi_swap(&y, &t);
    }
    take(r, &x);
    bi_free(&y);
    bi_free(&t);
}

/* Extended Euclid keeping only the coefficient of a, reduced modulo m so that it stays unsigned:
 * the invariant r_i = t_i * a (mod m) holds for both rows, and the last nonzero r_i is gcd(a, m). */
int bi_modinv(bigint *r, const bigint *a, const bigint *m)
{
    if (bi_cmp_u32(m, 2) < 0)
        return -1;
    bigint r0, r1, t0, t1, q, rem, product;
    bi_init(&r0);
    bi_init(&r1);
    bi_init(&t0);
    bi_init(&t1);
    bi_init(&q);
    bi_init(&rem);
    bi_init(&product);
    bi_copy(&r0, m);
    bi_mod(&r1, a, m);
    bi_set_u32(&t1, 1);

    while (!bi_is_zero(&r1)) {
        bi_divmod(&q, &rem, &r0, &r1);
        bi_swap(&r0, &r1);
        bi_swap(&r1, &rem); /* (r0, r1) = (r1, r0 - q r1) */

        bi_mulmod(&product, &q, &t1, m); /* t_new = t0 - q t1 (mod m) */
        if (bi_cmp(&t0, &product) < 0)
            bi_add(&t0, &t0, m);
        bi_sub(&t0, &t0, &product);
        bi_swap(&t0, &t1);
    }

    const int invertible = bi_cmp_u32(&r0, 1) == 0;
    if (invertible)
        bi_copy(r, &t0);
    bi_free(&r0);
    bi_free(&r1);
    bi_free(&t0);
    bi_free(&t1);
    bi_free(&q);
    bi_free(&rem);
    bi_free(&product);
    return invertible ? 0 : -1;
}


/* ---------------------------------------------------------------------------------------------
 * Montgomery arithmetic
 *
 * For an odd modulus m of n limbs let R = 2^(32 n). Numbers are kept as aR mod m; the Montgomery
 * product of aR and bR is (aR)(bR) R^-1 = abR (mod m), computed without division: each step adds the
 * multiple of m that makes the lowest limb zero, then drops that limb (a division by 2^32). */

typedef struct {
    size_t n;
    const uint32_t *m;
    uint32_t m_inv; /* -m^-1 mod 2^32 */
    uint32_t *r2;   /* R^2 mod m: a Montgomery product with it converts into Montgomery form */
    uint32_t *one;  /* R mod m: the number 1 in Montgomery form */
    uint32_t *work; /* 2n + 2 limbs of scratch space */
} montgomery;

/* out = a b R^-1 mod m for a, b < m (n limbs each); out may alias a or b. The loops run the same
 * number of times for all inputs and the final subtraction is selected with a mask. */
static void mont_mul(const montgomery *ctx, uint32_t *out, const uint32_t *a, const uint32_t *b)
{
    const size_t n = ctx->n;
    const uint32_t *m = ctx->m;
    uint32_t *t = ctx->work;          /* n + 2 limbs: the running sum */
    uint32_t *d = ctx->work + n + 2;  /* n limbs: t - m */
    memset(t, 0, (n + 2) * sizeof *t);

    for (size_t i = 0; i < n; i++) {
        /* t += a[i] * b */
        uint64_t carry = 0;
        for (size_t j = 0; j < n; j++) {
            const uint64_t cur = (uint64_t)a[i] * b[j] + t[j] + carry;
            t[j] = (uint32_t)cur;
            carry = cur >> LIMB_BITS;
        }
        uint64_t cur = (uint64_t)t[n] + carry;
        t[n] = (uint32_t)cur;
        t[n + 1] = (uint32_t)(cur >> LIMB_BITS);

        /* t = (t + f m) / 2^32 with f chosen so that the lowest limb of t + f m is zero */
        const uint32_t f = t[0] * ctx->m_inv;
        cur = (uint64_t)f * m[0] + t[0];
        carry = cur >> LIMB_BITS;
        for (size_t j = 1; j < n; j++) {
            cur = (uint64_t)f * m[j] + t[j] + carry;
            t[j - 1] = (uint32_t)cur;
            carry = cur >> LIMB_BITS;
        }
        cur = (uint64_t)t[n] + carry;
        t[n - 1] = (uint32_t)cur;
        t[n] = t[n + 1] + (uint32_t)(cur >> LIMB_BITS);
    }

    /* now t < 2m; subtract m when t >= m, choosing the result with a mask instead of a branch */
    uint64_t borrow = 0;
    for (size_t j = 0; j < n; j++) {
        const uint64_t diff = (uint64_t)t[j] - m[j] - borrow;
        d[j] = (uint32_t)diff;
        borrow = diff >> 63;
    }
    const uint32_t use_difference = (t[n] | (uint32_t)(borrow ^ 1)) & 1; /* t >= m */
    const uint32_t mask = 0u - use_difference;
    for (size_t j = 0; j < n; j++)
        out[j] = (d[j] & mask) | (t[j] & ~mask);
}

static void mont_free(montgomery *ctx)
{
    free_limbs(ctx->r2, ctx->n);
    free_limbs(ctx->one, ctx->n);
    free_limbs(ctx->work, 2 * ctx->n + 2);
}

static int mont_setup(montgomery *ctx, const bigint *m)
{
    if (!bi_is_odd(m) || bi_cmp_u32(m, 1) <= 0)
        return -1;
    const size_t n = m->len;
    ctx->n = n;
    ctx->m = m->limb;

    /* Newton's iteration x <- x (2 - m0 x) doubles the number of correct low bits of m0^-1; x = m0
     * is already right modulo 8 for odd m0, so four steps give 48 >= 32 bits. */
    const uint32_t m0 = m->limb[0];
    uint32_t x = m0;
    for (int i = 0; i < 4; i++)
        x *= 2u - m0 * x;
    ctx->m_inv = 0u - x;

    bigint r2;
    bi_init(&r2);
    bi_set_u32(&r2, 1);
    bi_shl(&r2, &r2, 2 * LIMB_BITS * n);
    bi_mod(&r2, &r2, m);
    ctx->r2 = alloc_limbs(n);
    memcpy(ctx->r2, r2.limb, r2.len * sizeof *ctx->r2);
    bi_free(&r2);

    ctx->work = alloc_limbs(2 * n + 2);
    ctx->one = alloc_limbs(n);
    uint32_t *unit = alloc_limbs(n);
    unit[0] = 1;
    mont_mul(ctx, ctx->one, ctx->r2, unit); /* R^2 * 1 * R^-1 = R */
    free_limbs(unit, n);
    return 0;
}

/* base mod m, converted to Montgomery form, into n limbs */
static void mont_enter(const montgomery *ctx, const bigint *m, const bigint *base, uint32_t *out)
{
    bigint reduced;
    bi_init(&reduced);
    bi_mod(&reduced, base, m);
    memset(out, 0, ctx->n * sizeof *out);
    if (reduced.len > 0)
        memcpy(out, reduced.limb, reduced.len * sizeof *out);
    bi_free(&reduced);
    mont_mul(ctx, out, out, ctx->r2);
}

/* converts x out of Montgomery form into r */
static void mont_leave(const montgomery *ctx, bigint *r, uint32_t *x)
{
    uint32_t *unit = alloc_limbs(ctx->n);
    unit[0] = 1;
    mont_mul(ctx, x, x, unit);
    free_limbs(unit, ctx->n);
    reserve(r, ctx->n);
    memcpy(r->limb, x, ctx->n * sizeof *x);
    r->len = ctx->n;
    trim(r);
}

int bi_modexp(bigint *r, const bigint *base, const bigint *exp, const bigint *m)
{
    montgomery ctx;
    if (mont_setup(&ctx, m) != 0)
        return -1;
    const size_t n = ctx.n;
    uint32_t *b = alloc_limbs(n), *acc = alloc_limbs(n);
    mont_enter(&ctx, m, base, b);
    memcpy(acc, ctx.one, n * sizeof *acc);

    /* left to right: acc = acc^2, times b when the exponent bit is 1 */
    for (size_t i = bi_bits(exp); i-- > 0;) {
        mont_mul(&ctx, acc, acc, acc);
        if (bi_bit(exp, i))
            mont_mul(&ctx, acc, acc, b);
    }
    bigint result;
    bi_init(&result);
    mont_leave(&ctx, &result, acc);
    take(r, &result);
    free_limbs(b, n);
    free_limbs(acc, n);
    mont_free(&ctx);
    return 0;
}

/* Copies table[index] (of `count` entries of n limbs) into out, reading every entry: each entry is
 * ANDed with a mask that is all ones only for the wanted index, so the memory accesses do not depend
 * on the index. */
static void table_select(uint32_t *out, const uint32_t *table, size_t count, size_t n, uint32_t index)
{
    memset(out, 0, n * sizeof *out);
    for (size_t entry = 0; entry < count; entry++) {
        const uint32_t mask = ct_mask_eq((uint32_t)entry, index);
        for (size_t i = 0; i < n; i++)
            out[i] |= table[entry * n + i] & mask;
    }
}

#define WINDOW_BITS 4
#define WINDOW_SIZE (1u << WINDOW_BITS)

int bi_modexp_secret(bigint *r, const bigint *base, const bigint *exp, const bigint *m)
{
    montgomery ctx;
    if (mont_setup(&ctx, m) != 0)
        return -1;
    const size_t n = ctx.n;
    /* the exponent in a zero-padded array whose size depends only on the sizes of m and exp */
    const size_t e_limbs = exp->len > n ? exp->len : n;
    uint32_t *e = alloc_limbs(e_limbs);
    if (exp->len > 0)
        memcpy(e, exp->limb, exp->len * sizeof *e);

    /* Fixed 4-bit windows, most significant first: acc = acc^16, then acc = acc * base^window.
     * base^0 .. base^15 are precomputed, and the factor for each window is picked by scanning the
     * whole table, so that neither the sequence of operations nor the memory accessed depends on the
     * exponent: a window of zeros multiplies by 1 like any other multiplies by its power. */
    uint32_t *table = alloc_limbs(WINDOW_SIZE * n), *acc = alloc_limbs(n), *factor = alloc_limbs(n);
    memcpy(table, ctx.one, n * sizeof *table);
    mont_enter(&ctx, m, base, table + n);
    for (size_t i = 2; i < WINDOW_SIZE; i++)
        mont_mul(&ctx, table + i * n, table + (i - 1) * n, table + n);

    memcpy(acc, ctx.one, n * sizeof *acc);
    for (size_t w = e_limbs * (LIMB_BITS / WINDOW_BITS); w-- > 0;) {
        for (int k = 0; k < WINDOW_BITS; k++)
            mont_mul(&ctx, acc, acc, acc);
        const size_t shift = (w % (LIMB_BITS / WINDOW_BITS)) * WINDOW_BITS;
        const uint32_t window = e[w / (LIMB_BITS / WINDOW_BITS)] >> shift & (WINDOW_SIZE - 1);
        table_select(factor, table, WINDOW_SIZE, n, window);
        mont_mul(&ctx, acc, acc, factor);
    }
    bigint result;
    bi_init(&result);
    mont_leave(&ctx, &result, acc);
    take(r, &result);
    free_limbs(e, e_limbs); /* free_limbs wipes what it frees */
    free_limbs(table, WINDOW_SIZE * n);
    free_limbs(acc, n);
    free_limbs(factor, n);
    mont_free(&ctx);
    return 0;
}

/* ---------------------------------------------------------------------------------------------
 * Conversions */

void bi_from_bytes(bigint *a, const uint8_t *bytes, size_t len)
{
    bigint t;
    bi_init(&t);
    reserve(&t, (len + 3) / 4);
    for (size_t k = 0; k < len; k++) /* byte k from the end is bits 8k .. 8k+7 */
        t.limb[k / 4] |= (uint32_t)bytes[len - 1 - k] << (8 * (k % 4));
    t.len = (len + 3) / 4;
    trim(&t);
    take(a, &t);
}

int bi_to_bytes(const bigint *a, uint8_t *out, size_t len)
{
    if ((bi_bits(a) + 7) / 8 > len)
        return -1;
    for (size_t k = 0; k < len; k++)
        out[len - 1 - k] = (uint8_t)(k / 4 < a->len ? a->limb[k / 4] >> (8 * (k % 4)) : 0);
    return 0;
}

int bi_from_dec(bigint *a, const char *text)
{
    bi_set_u32(a, 0);
    if (text[0] == '\0')
        return -1;
    for (const char *p = text; *p; p++) {
        if (*p < '0' || *p > '9')
            return -1;
    }
    /* nine digits at a time: a = a * 10^k + chunk */
    for (const char *p = text; *p;) {
        uint32_t chunk = 0, scale = 1;
        for (int k = 0; k < 9 && *p; k++, p++) {
            chunk = chunk * 10 + (uint32_t)(*p - '0');
            scale *= 10;
        }
        mul_add_u32(a, scale, chunk);
    }
    return 0;
}

static int hex_digit(char c)
{
    if (c >= '0' && c <= '9')
        return c - '0';
    if (c >= 'a' && c <= 'f')
        return c - 'a' + 10;
    if (c >= 'A' && c <= 'F')
        return c - 'A' + 10;
    return -1;
}

int bi_from_hex(bigint *a, const char *text)
{
    const size_t digits = strlen(text);
    bi_set_u32(a, 0);
    if (digits == 0)
        return -1;
    bigint t;
    bi_init(&t);
    reserve(&t, (digits + 7) / 8);
    for (size_t k = 0; k < digits; k++) { /* digit k from the end is bits 4k .. 4k+3 */
        const int value = hex_digit(text[digits - 1 - k]);
        if (value < 0) {
            bi_free(&t);
            return -1;
        }
        t.limb[k / 8] |= (uint32_t)value << (4 * (k % 8));
    }
    t.len = (digits + 7) / 8;
    trim(&t);
    take(a, &t);
    return 0;
}

char *bi_to_dec(const bigint *a)
{
    /* base 10^9 digits, least significant first */
    bigint t;
    bi_init(&t);
    bi_copy(&t, a);
    const size_t max_chunks = a->len * 32 / 29 + 2; /* 10^9 > 2^29 */
    uint32_t *chunks = alloc_limbs(max_chunks);
    size_t count = 0;
    do
        chunks[count++] = div_u32_in_place(&t, 1000000000u);
    while (!bi_is_zero(&t));

    char *text = malloc(count * 9 + 1);
    if (text == NULL) {
        fputs("bigint: out of memory\n", stderr);
        abort();
    }
    char *p = text + sprintf(text, "%u", (unsigned)chunks[count - 1]);
    for (size_t i = count - 1; i-- > 0;)
        p += sprintf(p, "%09u", (unsigned)chunks[i]);
    free_limbs(chunks, max_chunks);
    bi_free(&t);
    return text;
}

char *bi_to_hex(const bigint *a)
{
    static const char digits[] = "0123456789abcdef";
    const size_t nibbles = a->len ? (bi_bits(a) + 3) / 4 : 1;
    char *text = malloc(nibbles + 1);
    if (text == NULL) {
        fputs("bigint: out of memory\n", stderr);
        abort();
    }
    for (size_t k = 0; k < nibbles; k++) {
        const size_t i = nibbles - 1 - k; /* nibble index from the least significant end */
        const uint32_t limb = i / 8 < a->len ? a->limb[i / 8] : 0;
        text[k] = digits[limb >> (4 * (i % 8)) & 15];
    }
    text[nibbles] = '\0';
    return text;
}

/* ---------------------------------------------------------------------------------------------
 * Random numbers and primality */

int bi_random_bits(bigint *a, size_t bits)
{
    const size_t len = (bits + 7) / 8;
    if (len == 0) {
        bi_set_u32(a, 0);
        return 0;
    }
    uint8_t *buf = malloc(len);
    if (buf == NULL || random_bytes(buf, len) != 0) {
        free(buf);
        return -1;
    }
    buf[0] &= (uint8_t)(0xFF >> (8 * len - bits)); /* keep exactly `bits` bits */
    bi_from_bytes(a, buf, len);
    secure_wipe(buf, len);
    free(buf);
    return 0;
}

int bi_is_probable_prime(const bigint *n, int rounds)
{
    if (bi_cmp_u32(n, 4) < 0)
        return bi_cmp_u32(n, 2) >= 0; /* 2 and 3 */
    if (!bi_is_odd(n))
        return 0;
    /* trial division by odd numbers (composite ones are redundant but harmless) */
    for (uint32_t d = 3; d < 2000; d += 2) {
        if (bi_cmp_u32(n, d) == 0)
            return 1;
        if (bi_mod_u32(n, d) == 0)
            return 0;
        if (n->len == 1 && (uint64_t)d * d > n->limb[0])
            return 1; /* no divisor up to sqrt(n) */
    }

    /* n - 1 = 2^s d with d odd */
    bigint n1, d, a, x, upper;
    bi_init(&n1);
    bi_init(&d);
    bi_init(&a);
    bi_init(&x);
    bi_init(&upper);
    bigint one;
    bi_init(&one);
    bi_set_u32(&one, 1);
    bi_sub(&n1, n, &one);
    size_t s = 0;
    while (!bi_bit(&n1, s))
        s++;
    bi_shr(&d, &n1, s);
    bi_sub(&upper, &n1, &one); /* bases a in [2, n - 2] */

    int probably_prime = 1;
    for (int round = 0; round < rounds && probably_prime; round++) {
        do {
            if (bi_random_bits(&a, bi_bits(n)) != 0) {
                probably_prime = -1;
                break;
            }
        } while (bi_cmp_u32(&a, 2) < 0 || bi_cmp(&a, &upper) > 0);
        if (probably_prime < 0)
            break;

        /* n passes for base a if a^d = 1 or a^(2^r d) = -1 for some r < s */
        bi_modexp_secret(&x, &a, &d, n);
        if (bi_cmp_u32(&x, 1) == 0 || bi_cmp(&x, &n1) == 0)
            continue;
        probably_prime = 0;
        for (size_t r = 1; r < s; r++) {
            bi_mulmod(&x, &x, &x, n);
            if (bi_cmp(&x, &n1) == 0) {
                probably_prime = 1;
                break;
            }
        }
    }
    bi_free(&n1);
    bi_free(&d);
    bi_free(&a);
    bi_free(&x);
    bi_free(&upper);
    bi_free(&one);
    return probably_prime;
}
