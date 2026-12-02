/* SPDX-License-Identifier: MIT
 * Arbitrary-precision unsigned integers for RSA.
 *
 * A number is an array of 32-bit limbs, least significant first: a = sum limb[i] * 2^(32 i).
 * Products of two limbs fit into 64 bits, which keeps every inner loop in portable C.
 *
 * Every function accepts its result in the same variable as an operand (bi_add(&a, &a, &b) is fine).
 * Running out of memory aborts the program. bi_free() overwrites the limbs before freeing them, and
 * growing a number copies it to a new buffer and wipes the old one, so secrets do not linger in freed
 * memory. Only bi_modexp_secret() is written to run in time independent of its (secret) exponent;
 * the other operations take time that depends on the sizes and values of their operands. */
#ifndef CC_BIGINT_H
#define CC_BIGINT_H

#include <stddef.h>
#include <stdint.h>

typedef struct {
    uint32_t *limb; /* least significant limb first */
    size_t len;     /* limbs in use; limb[len - 1] != 0, and len == 0 for the number 0 */
    size_t cap;     /* limbs allocated */
} bigint;

void bi_init(bigint *a);                 /* a = 0 without allocating */
void bi_free(bigint *a);                 /* wipe, free, and leave a = 0 */
void bi_set_u32(bigint *a, uint32_t value);
void bi_copy(bigint *dst, const bigint *src);
void bi_swap(bigint *a, bigint *b);

int bi_is_zero(const bigint *a);
int bi_is_odd(const bigint *a);
int bi_cmp(const bigint *a, const bigint *b); /* -1, 0 or 1 */
int bi_cmp_u32(const bigint *a, uint32_t b);
size_t bi_bits(const bigint *a);              /* bit length; 0 for 0 */
int bi_bit(const bigint *a, size_t i);        /* bit i (0 = least significant) */

void bi_add(bigint *r, const bigint *a, const bigint *b);
/* r = a - b. Returns 0, or -1 when a < b (the numbers are unsigned; r is then set to 0). */
int bi_sub(bigint *r, const bigint *a, const bigint *b);
void bi_mul(bigint *r, const bigint *a, const bigint *b);
void bi_shl(bigint *r, const bigint *a, size_t bits);
void bi_shr(bigint *r, const bigint *a, size_t bits);

/* q = floor(a / b), rem = a mod b (Knuth, TAOCP vol. 2, 4.3.1, Algorithm D); q or rem may be NULL.
 * Returns 0, or -1 when b == 0. */
int bi_divmod(bigint *q, bigint *rem, const bigint *a, const bigint *b);
int bi_mod(bigint *r, const bigint *a, const bigint *m);
uint32_t bi_mod_u32(const bigint *a, uint32_t m); /* m > 0 */
int bi_mulmod(bigint *r, const bigint *a, const bigint *b, const bigint *m);

void bi_gcd(bigint *r, const bigint *a, const bigint *b);
/* r = a^-1 mod m by the extended Euclidean algorithm. Returns 0, or -1 if gcd(a, m) != 1 or m < 2. */
int bi_modinv(bigint *r, const bigint *a, const bigint *m);

/* r = base^exp mod m for an odd modulus m > 1 (Montgomery arithmetic); returns -1 otherwise.
 * bi_modexp scans the exponent bit by bit and multiplies only for 1 bits: use it for public
 * exponents. bi_modexp_secret processes the exponent in fixed 4-bit windows from a table of the
 * first 16 powers of the base: for every window it performs four squarings and one multiplication,
 * for as many windows as the modulus (or exp, if longer) has bits, and fetches the table entry by
 * reading all 16 of them under masks. Its sequence of operations and memory accesses therefore does
 * not depend on the exponent's value. */
int bi_modexp(bigint *r, const bigint *base, const bigint *exp, const bigint *m);
int bi_modexp_secret(bigint *r, const bigint *base, const bigint *exp, const bigint *m);

/* Conversions. bi_from_bytes/bi_to_bytes use big-endian byte strings (OS2IP and I2OSP of RFC 8017);
 * bi_to_bytes writes exactly len bytes with leading zeros and fails (-1) if the number needs more.
 * The text forms are plain digits without sign, prefix or spaces; parsing returns -1 (and sets a = 0)
 * for anything else. bi_to_dec and bi_to_hex return strings to release with free(). */
void bi_from_bytes(bigint *a, const uint8_t *bytes, size_t len);
int bi_to_bytes(const bigint *a, uint8_t *out, size_t len);
int bi_from_dec(bigint *a, const char *text);
int bi_from_hex(bigint *a, const char *text);
char *bi_to_dec(const bigint *a);
char *bi_to_hex(const bigint *a);

/* Uniformly random number below 2^bits from the system source. Returns 0, or -1 on failure. */
int bi_random_bits(bigint *a, size_t bits);

/* Miller-Rabin with `rounds` random bases after trial division by small odd numbers: returns 1 if n
 * is probably prime (a composite passes one round with probability at most 1/4), 0 if composite. */
int bi_is_probable_prime(const bigint *n, int rounds);

#endif
