/* Small bignum demo: parses two decimal numbers and checks their product, difference and quotient
   against values computed with Python's integers. Part of `make test`. */
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <string.h>
#include "bignum.h"

static const char *stra = "1221323213871983878";
static const char *strb = "9821231821382178271832173765453";

static int failures = 0;

/* prints b and compares it with the expected decimal string */
static void check(const char *name, bignum *b, const char *expected)
{
    char *text = bignum_tostring(b);
    const int ok = strcmp(text, expected) == 0;
    printf("%s %s = %s\n", ok ? "ok  " : "FAIL", name, text);
    if (!ok)
    {
        printf("     expected %s\n", expected);
        failures++;
    }
    free(text);
}

int main(void)
{
    bignum *a, *b, *c, *d, *e;
    a = bignum_alloc();
    b = bignum_alloc();
    c = bignum_alloc();
    d = bignum_alloc();
    e = bignum_alloc();

    bignum_fromstring(a, stra);
    bignum_fromstring(b, strb);
    check("a", a, stra);
    check("b", b, strb);

    bignum_multiply(c, a, b);
    check("a * b", c, "11994898412272279878238692989556923405658569366734");

    bignum_subtract(c, b, a);  // bignums are unsigned: subtract the smaller from the larger
    check("b - a", c, "9821231821380956948618301781575");

    bignum_divide(d, e, b, a);
    check("b / a", d, "8041468228746");
    check("b % a", e, "663940018445608465");

    bignum_divide(d, e, a, b);
    check("a / b", d, "0");
    check("a % b", e, stra);

    bignum_free(a);
    bignum_free(b);
    bignum_free(c);
    bignum_free(d);
    bignum_free(e);
    printf("%s (%d failure%s)\n", failures ? "FAILED" : "all bignum demo checks passed", failures, failures == 1 ? "" : "s");
    return failures ? 1 : 0;
}
