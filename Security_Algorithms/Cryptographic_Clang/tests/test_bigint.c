/* SPDX-License-Identifier: MIT
 * Big integers: known values (computed with Python's integers), identities on 20000 random operands
 * whose limbs are biased towards 0, 1, 0x80000000 and 0xFFFFFFFF (where carries, borrows and quotient
 * estimates go wrong), Montgomery exponentiation against a plain square-and-multiply, inverses,
 * primality and conversions. tests/crosscheck.py adds a differential test against Python. */
#include "../src/bigint.h"
#include "testing.h"

static uint64_t rng_state = 0x2545F4914F6CDD1DULL;

static uint32_t next_u32(void) /* xorshift64*: reproducible test data */
{
    rng_state ^= rng_state >> 12;
    rng_state ^= rng_state << 25;
    rng_state ^= rng_state >> 27;
    return (uint32_t)((rng_state * 2685821657736338717ULL) >> 32);
}

static void random_number(bigint *a, int limbs)
{
    uint8_t bytes[4 * 64];
    for (int i = 0; i < limbs; i++) {
        const uint32_t pick = next_u32() % 8;
        const uint32_t limb = pick == 0 ? 0xFFFFFFFFu : pick == 1 ? 0 : pick == 2 ? 1 : pick == 3 ? 0x80000000u : next_u32();
        bytes[4 * i] = (uint8_t)(limb >> 24);
        bytes[4 * i + 1] = (uint8_t)(limb >> 16);
        bytes[4 * i + 2] = (uint8_t)(limb >> 8);
        bytes[4 * i + 3] = (uint8_t)limb;
    }
    if (limbs > 0 && bytes[0] == 0)
        bytes[0] = 1; /* keep the requested length */
    bi_from_bytes(a, bytes, (size_t)limbs * 4);
}

static int equals_dec(const bigint *a, const char *expected)
{
    char *text = bi_to_dec(a);
    const int ok = strcmp(text, expected) == 0;
    if (!ok)
        printf("     got %s\n     expected %s\n", text, expected);
    free(text);
    return ok;
}

static void set_dec(bigint *a, const char *text)
{
    if (bi_from_dec(a, text) != 0)
        abort();
}

/* reference: right-to-left square-and-multiply with ordinary multiplication and division */
static void plain_modexp(bigint *r, const bigint *base, const bigint *exp, const bigint *m)
{
    bigint acc, b;
    bi_init(&acc);
    bi_init(&b);
    bi_set_u32(&acc, 1);
    bi_mod(&acc, &acc, m);
    bi_mod(&b, base, m);
    for (size_t i = 0; i < bi_bits(exp); i++) {
        if (bi_bit(exp, i))
            bi_mulmod(&acc, &acc, &b, m);
        bi_mulmod(&b, &b, &b, m);
    }
    bi_copy(r, &acc);
    bi_free(&acc);
    bi_free(&b);
}

static void known_values(void)
{
    bigint a, b, q, r;
    bi_init(&a);
    bi_init(&b);
    bi_init(&q);
    bi_init(&r);

    set_dec(&a, "18446744073709551615"); /* 2^64 - 1 */
    bi_set_u32(&b, 1);
    bi_add(&r, &a, &b);
    check(equals_dec(&r, "18446744073709551616"), "(2^64 - 1) + 1: the carry ripples through two limbs");

    set_dec(&a, "340282366920938463463374607431768211455"); /* 2^128 - 1 */
    set_dec(&b, "18446744073709551615");
    bi_divmod(&q, &r, &a, &b);
    check(equals_dec(&q, "18446744073709551617") && bi_is_zero(&r), "(2^128 - 1) / (2^64 - 1) = 2^64 + 1, remainder 0");

    set_dec(&a, "10000000000000000000000000000000000000000");
    bi_set_u32(&b, 7);
    bi_divmod(&q, &r, &a, &b);
    check(equals_dec(&q, "1428571428571428571428571428571428571428") && equals_dec(&r, "4"),
          "10^40 = 7 * 1428571428571428571428571428571428571428 + 4");

    set_dec(&a, "170141183460469231731687303715884105727"); /* 2^127 - 1 */
    set_dec(&b, "1000000000000000000000000000057");        /* 10^30 + 57 */
    bi_mul(&r, &a, &b);
    check(equals_dec(&r, "170141183460469231731687303725582153184246746208706176311805394026439"), "(2^127 - 1)(10^30 + 57)");
    bi_divmod(&q, &r, &a, &b);
    check(equals_dec(&q, "170141183") && equals_dec(&r, "460469231731687303706186058296"),
          "(2^127 - 1) divided by (10^30 + 57)");
    bi_mul(&r, &b, &b);
    bi_sub(&r, &r, &a);
    check(equals_dec(&r, "999999999999999999999829858930539530768268312696284115897522"), "(10^30 + 57)^2 - (2^127 - 1)");

    check(bi_sub(&r, &a, &b) == 0 && bi_sub(&r, &b, &a) == -1 && bi_is_zero(&r),
          "subtracting a larger number returns -1 and leaves 0");
    bigint zero;
    bi_init(&zero);
    check(bi_divmod(&q, &r, &a, &zero) == -1 && bi_mod(&r, &a, &zero) == -1, "division by zero is refused");

    set_dec(&a, "1427247692705959879820345925552428843056234500"); /* (2^61 - 2)(2^89 - 2) */
    bi_set_u32(&b, 65537);
    check(bi_modinv(&r, &b, &a) == 0 && equals_dec(&r, "740443132154395775117746638826656402702473"),
          "65537^-1 mod (2^61 - 2)(2^89 - 2)");
    bi_set_u32(&b, 6);
    check(bi_modinv(&r, &b, &a) == -1, "6 has no inverse modulo an even number");

    set_dec(&b, "170141183460469231731687303715884105727");
    bi_from_hex(&q, "deadbeefcafebabe1234567890");
    bigint e;
    bi_init(&e);
    bi_set_u32(&e, 65537);
    check(bi_modexp(&r, &q, &e, &b) == 0 && equals_dec(&r, "72793530130567510867467520046118781094"),
          "0xdeadbeefcafebabe1234567890^65537 mod (2^127 - 1)");
    check(bi_modexp_secret(&r, &q, &e, &b) == 0 && equals_dec(&r, "72793530130567510867467520046118781094"),
          "the same with the fixed-window exponentiation");
    bi_set_u32(&b, 100);
    check(bi_modexp(&r, &q, &e, &b) == -1 && bi_modexp_secret(&r, &q, &e, &b) == -1,
          "even moduli are refused by the Montgomery code");
    bi_free(&e);

    bi_free(&a);
    bi_free(&b);
    bi_free(&q);
    bi_free(&r);
}

static void conversions(void)
{
    bigint a;
    bi_init(&a);
    const char *bad[] = {"12a", "", "-5", " 1", "1 ", "+3"};
    int rejected = 1;
    for (size_t i = 0; i < sizeof bad / sizeof bad[0]; i++)
        rejected &= bi_from_dec(&a, bad[i]) == -1 && bi_is_zero(&a);
    check(rejected, "bi_from_dec rejects \"12a\", \"\", \"-5\", \" 1\", \"1 \" and \"+3\"");
    check(bi_from_dec(&a, "0123") == 0 && equals_dec(&a, "123"), "leading zeros are allowed: \"0123\" = 123");
    check(bi_from_hex(&a, "xyz") == -1 && bi_from_hex(&a, "") == -1, "bi_from_hex rejects non-hex text");
    bi_from_hex(&a, "00000000000000000000000000FfFf");
    char *hex = bi_to_hex(&a);
    check(strcmp(hex, "ffff") == 0, "hex parsing ignores leading zeros and case: %s", hex);
    free(hex);
    bi_set_u32(&a, 0);
    hex = bi_to_hex(&a);
    char *dec = bi_to_dec(&a);
    check(strcmp(hex, "0") == 0 && strcmp(dec, "0") == 0, "zero prints as \"0\"");
    free(hex);
    free(dec);

    const uint8_t in[5] = {0x00, 0x01, 0x02, 0x03, 0x04};
    uint8_t out[8];
    bi_from_bytes(&a, in, sizeof in);
    check(equals_dec(&a, "16909060") && bi_bits(&a) == 25, "OS2IP(00 01 02 03 04) = 0x01020304, 25 bits");
    memset(out, 0xEE, sizeof out);
    check(bi_to_bytes(&a, out, 6) == 0 && memcmp(out, "\x00\x00\x01\x02\x03\x04", 6) == 0 && out[6] == 0xEE,
          "I2OSP pads with zeros and writes exactly the requested length");
    check(bi_to_bytes(&a, out, 3) == -1, "I2OSP fails when the number needs more bytes");
    bi_from_bytes(&a, in, 0);
    check(bi_is_zero(&a), "OS2IP of no bytes is 0");

    /* random numbers survive decimal, hex and byte round trips */
    int round_trips = 1;
    bigint b;
    bi_init(&b);
    for (int i = 0; i < 500; i++) {
        random_number(&a, 1 + i % 40);
        char *d = bi_to_dec(&a), *h = bi_to_hex(&a);
        bi_from_dec(&b, d);
        round_trips &= bi_cmp(&a, &b) == 0;
        bi_from_hex(&b, h);
        round_trips &= bi_cmp(&a, &b) == 0;
        uint8_t bytes[200];
        const size_t len = (bi_bits(&a) + 7) / 8 + (size_t)(i % 3);
        round_trips &= bi_to_bytes(&a, bytes, len) == 0;
        bi_from_bytes(&b, bytes, len);
        round_trips &= bi_cmp(&a, &b) == 0;
        free(d);
        free(h);
    }
    check(round_trips, "500 random numbers: decimal, hex and byte round trips");
    bi_free(&a);
    bi_free(&b);
}

static void identities(void)
{
    bigint a, b, q, r, t, u;
    bi_init(&a);
    bi_init(&b);
    bi_init(&q);
    bi_init(&r);
    bi_init(&t);
    bi_init(&u);
    int bad_add = 0, bad_div = 0, bad_shift = 0, bad_alias = 0;
    for (int k = 0; k < 20000; k++) {
        random_number(&a, 1 + (int)(next_u32() % 12));
        random_number(&b, 1 + (int)(next_u32() % 8));

        bi_add(&t, &a, &b); /* (a + b) - b = a */
        bad_add += bi_sub(&u, &t, &b) != 0 || bi_cmp(&u, &a) != 0;

        bi_divmod(&q, &r, &a, &b); /* q b + r = a with r < b */
        bi_mul(&t, &q, &b);
        bi_add(&u, &t, &r);
        bad_div += bi_cmp(&u, &a) != 0 || bi_cmp(&r, &b) >= 0;

        const size_t s = next_u32() % 100; /* (a << s) >> s = a, and a << s = a * 2^s */
        bi_shl(&t, &a, s);
        bi_shr(&u, &t, s);
        bad_shift += bi_cmp(&u, &a) != 0 || bi_bits(&t) != bi_bits(&a) + s;

        bi_copy(&u, &a); /* results may overwrite an operand */
        bi_mul(&u, &u, &u);
        bi_mul(&t, &a, &a);
        bad_alias += bi_cmp(&u, &t) != 0;
    }
    check(bad_add == 0, "20000 random operands: (a + b) - b = a (%d wrong)", bad_add);
    check(bad_div == 0, "20000 random operands: q b + r = a and r < b (%d wrong)", bad_div);
    check(bad_shift == 0, "20000 random operands: (a << s) >> s = a (%d wrong)", bad_shift);
    check(bad_alias == 0, "20000 random operands: a * a in place (%d wrong)", bad_alias);
    bi_free(&a);
    bi_free(&b);
    bi_free(&q);
    bi_free(&r);
    bi_free(&t);
    bi_free(&u);
}

static void exponentiation(void)
{
    bigint base, exp, m, x, y, g, inv, one;
    bi_init(&base);
    bi_init(&exp);
    bi_init(&m);
    bi_init(&x);
    bi_init(&y);
    bi_init(&g);
    bi_init(&inv);
    bi_init(&one);
    bi_set_u32(&one, 1);
    int bad_exp = 0, bad_secret = 0, bad_inverse = 0;
    for (int k = 0; k < 300; k++) {
        random_number(&m, 1 + k % 17);
        if (!bi_is_odd(&m))
            bi_add(&m, &m, &one);
        if (bi_cmp_u32(&m, 1) == 0)
            continue;
        random_number(&base, 1 + (int)(next_u32() % 20)); /* not reduced: the functions reduce it */
        random_number(&exp, 1 + (int)(next_u32() % 6));
        plain_modexp(&x, &base, &exp, &m);
        bi_modexp(&y, &base, &exp, &m);
        bad_exp += bi_cmp(&x, &y) != 0;
        bi_modexp_secret(&y, &base, &exp, &m);
        bad_secret += bi_cmp(&x, &y) != 0;

        bi_gcd(&g, &base, &m); /* a a^-1 = 1 (mod m) whenever gcd(a, m) = 1 */
        if (bi_cmp_u32(&g, 1) == 0) {
            bi_modinv(&inv, &base, &m);
            bi_mulmod(&x, &inv, &base, &m);
            bad_inverse += bi_cmp_u32(&x, 1) != 0 || bi_cmp(&inv, &m) >= 0;
        } else {
            bad_inverse += bi_modinv(&inv, &base, &m) != -1;
        }
    }
    check(bad_exp == 0, "300 random odd moduli: Montgomery square-and-multiply = plain square-and-multiply (%d wrong)", bad_exp);
    check(bad_secret == 0, "300 random odd moduli: fixed-window = plain square-and-multiply (%d wrong)", bad_secret);
    check(bad_inverse == 0, "300 random odd moduli: a * a^-1 = 1, or no inverse when gcd > 1 (%d wrong)", bad_inverse);

    /* Fermat's little theorem for the Mersenne prime 2^521 - 1: 3^(p - 1) = 1 */
    bi_set_u32(&m, 1);
    bi_shl(&m, &m, 521);
    bi_sub(&m, &m, &one);
    bi_sub(&exp, &m, &one);
    bi_set_u32(&base, 3);
    check(bi_modexp(&x, &base, &exp, &m) == 0 && bi_cmp_u32(&x, 1) == 0 &&
              bi_modexp_secret(&y, &base, &exp, &m) == 0 && bi_cmp_u32(&y, 1) == 0,
          "3^(p-1) = 1 mod p for p = 2^521 - 1");
    bi_set_u32(&exp, 0);
    check(bi_modexp_secret(&x, &base, &exp, &m) == 0 && bi_cmp_u32(&x, 1) == 0, "a^0 = 1");

    bi_free(&base);
    bi_free(&exp);
    bi_free(&m);
    bi_free(&x);
    bi_free(&y);
    bi_free(&g);
    bi_free(&inv);
    bi_free(&one);
}

static void primality(void)
{
    static const char *primes[] = {
        "2", "3", "1999", "2003", "65537", "2305843009213693951", /* 2^61 - 1 */
        "170141183460469231731687303715884105727",                /* 2^127 - 1 */
        "57896044618658097711785492504343953926634992332820282019728792003956564819949", /* 2^255 - 19 */
    };
    static const char *composites[] = {
        "0", "1", "4", "561", "41041", "825265", /* Carmichael numbers */
        "3215031751",                           /* strong pseudoprime to the bases 2, 3, 5 and 7 */
        "18446744073709551617",                 /* 2^64 + 1 = 274177 * 67280421310721 */
        "4294967297",                           /* 2^32 + 1 = 641 * 6700417 */
        "392318858461667547569595655490009919272404068553904357377", /* (2^61 - 1)(2^127 - 1) */
    };
    bigint n;
    bi_init(&n);
    int ok = 1;
    for (size_t i = 0; i < sizeof primes / sizeof primes[0]; i++) {
        set_dec(&n, primes[i]);
        ok &= bi_is_probable_prime(&n, 20) == 1;
    }
    check(ok, "known primes are accepted (up to 2^255 - 19)");
    ok = 1;
    for (size_t i = 0; i < sizeof composites / sizeof composites[0]; i++) {
        set_dec(&n, composites[i]);
        ok &= bi_is_probable_prime(&n, 20) == 0;
    }
    check(ok, "composites are rejected, including Carmichael numbers and strong pseudoprimes");
    bi_free(&n);
}

int main(void)
{
    known_values();
    conversions();
    identities();
    exponentiation();
    primality();
    return finish("bigint");
}
