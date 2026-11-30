#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include "bignum.h"

char *stra = "1221323213871983878";
char *strb = "9821231821382178271832173765453";

int main()
{
    bignum *a, *b, *c, *d, *e;
    char *resulta, *resultb, *text;
    a = bignum_alloc();
    b = bignum_alloc();
    c = bignum_alloc();
    d = bignum_alloc();
    e = bignum_alloc();

    bignum_fromstring(a, stra);
    bignum_fromstring(b, strb);
    resulta = bignum_tostring(a);
    resultb = bignum_tostring(b);
    puts(resultb);
    puts(resulta);
    free(resulta);
    free(resultb);

    bignum_multiply(c, a, b);
    puts(text = bignum_tostring(c));
    free(text);

    bignum_subtract(c, b, a);  // bignums are unsigned: subtract the smaller from the larger
    puts(text = bignum_tostring(c));
    free(text);

    bignum_divide(d, e, a, b);

    printf("quotient=%s\n", text = bignum_tostring(d));
    free(text);
    printf("remainder=%s\n", text = bignum_tostring(e));
    free(text);

    bignum_free(a);
    bignum_free(b);
    bignum_free(c);
    bignum_free(d);
    bignum_free(e);
    return 0;
}
