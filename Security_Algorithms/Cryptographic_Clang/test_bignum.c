/* Tests for bignum addition and division: known values and identities on random operands.
   Build and run with `make test`. */
#include <stdio.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include "bignum.h"

static int failures = 0;
static uint64_t rng_state = 0x9E3779B97F4A7C15ULL;

static uint32_t next_u32(void)  /* xorshift64*: deterministic test data */
{
    rng_state ^= rng_state >> 12;
    rng_state ^= rng_state << 25;
    rng_state ^= rng_state >> 27;
    return (uint32_t)((rng_state * 2685821657736338717ULL) >> 32);
}

/* random operand of `limbs` limbs; limb values are biased towards 0, 1 and 0xFFFFFFFF, where
   carries and quotient estimates go wrong */
static void random_bignum(bignum *b, int limbs)
{
    int i;
    uint32_t *data = realloc(b->data, (size_t)limbs * sizeof(uint32_t));
    if (data == NULL)
        abort();
    b->data = data;
    b->capacity = limbs;
    for (i = 0; i < limbs; i++) {
        const uint32_t pick = next_u32() % 8;
        b->data[i] = pick == 0 ? 0xFFFFFFFFu : pick == 1 ? 0 : pick == 2 ? 1 : next_u32();
    }
    if (b->data[limbs - 1] == 0)
        b->data[limbs - 1] = 1 + next_u32() % 7;
    b->length = limbs;
}

static void check_string(const char *name, bignum *b, const char *expected)
{
    char *s = bignum_tostring(b);
    const int ok = strcmp(s, expected) == 0;
    printf("%s %s = %s\n", ok ? "ok  " : "FAIL", name, s);
    failures += !ok;
    free(s);
}

int main(void)
{
    bignum *a = bignum_alloc(), *b = bignum_alloc(), *q = bignum_alloc(), *r = bignum_alloc();
    bignum *t = bignum_alloc(), *u = bignum_alloc();
    int k;

    /* (2^64 - 1) + 1 = 2^64: the carry must ripple through two all-ones limbs */
    bignum_fromstring(a, "18446744073709551615");
    bignum_fromint(b, 1);
    bignum_add(t, a, b);
    check_string("(2^64 - 1) + 1", t, "18446744073709551616");

    /* (2^128 - 1) / (2^64 - 1) = 2^64 + 1 exactly: an all-ones divisor */
    bignum_fromstring(a, "340282366920938463463374607431768211455");
    bignum_fromstring(b, "18446744073709551615");
    bignum_divide(q, r, a, b);
    check_string("(2^128 - 1) / (2^64 - 1)", q, "18446744073709551617");
    check_string("(2^128 - 1) % (2^64 - 1)", r, "0");

    /* 10^40 / 7 has a single-limb divisor */
    bignum_fromstring(a, "10000000000000000000000000000000000000000");
    bignum_fromint(b, 7);
    bignum_divide(q, r, a, b);
    check_string("10^40 / 7", q, "1428571428571428571428571428571428571428");
    check_string("10^40 % 7", r, "4");

    /* invalid decimal input is rejected (it used to index a table with c - '0') */
    {
        const int bad_input = bignum_fromstring(a, "12a") != -1 || !bignum_iszero(a) ||
                              bignum_fromstring(a, "") != -1 || bignum_fromstring(a, "-5") != -1 ||
                              bignum_fromstring(a, " 1") != -1 || bignum_fromstring(a, "0123") != 0;
        printf("%s bignum_fromstring rejects \"12a\", \"\", \"-5\" and \" 1\"\n", bad_input ? "FAIL" : "ok  ");
        failures += bad_input;
        check_string("bignum_fromstring(\"0123\")", a, "123");
    }

    /* unsigned subtraction reports a negative result instead of wrapping */
    bignum_fromstring(a, "1221323213871983878");
    bignum_fromstring(b, "9821231821382178271832173765453");
    {
        const int status = bignum_subtract(t, a, b);
        printf("%s a - b with a < b returns -1 (got %d)\n", status == -1 ? "ok  " : "FAIL", status);
        failures += status != -1;
        check_string("a - b with a < b leaves", t, "0");
        const int ok_status = bignum_subtract(t, b, a);
        failures += ok_status != 0;
        check_string("b - a", t, "9821231821380956948618301781575");
    }

    /* identities on random operands */
    int bad_add = 0, bad_div = 0;
    for (k = 0; k < 20000; k++) {
        const int la = 1 + (int)(next_u32() % 12), lb = 1 + (int)(next_u32() % 8);
        random_bignum(a, la);
        random_bignum(b, lb);

        bignum_add(t, a, b);            /* (a + b) - b == a */
        bignum_subtract(u, t, b);
        bad_add += !bignum_isequal(u, a);

        bignum_divide(q, r, a, b);      /* q * b + r == a and r < b */
        bignum_multiply(t, q, b);
        bignum_add(u, t, r);
        bad_div += !bignum_isequal(u, a) || !bignum_isless(r, b);
    }
    printf("%s 20000 random additions: (a + b) - b == a (%d wrong)\n", bad_add ? "FAIL" : "ok  ", bad_add);
    printf("%s 20000 random divisions: q * b + r == a and r < b (%d wrong)\n", bad_div ? "FAIL" : "ok  ", bad_div);
    failures += bad_add != 0;
    failures += bad_div != 0;

    bignum_free(a); bignum_free(b); bignum_free(q); bignum_free(r); bignum_free(t); bignum_free(u);
    printf("%s (%d failure%s)\n", failures ? "FAILED" : "all bignum tests passed", failures, failures == 1 ? "" : "s");
    return failures ? 1 : 0;
}
