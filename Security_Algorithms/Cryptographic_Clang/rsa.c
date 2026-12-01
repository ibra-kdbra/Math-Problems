#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <limits.h>
#include <assert.h>

#include "rsa.h"
#include "bignum.h"
#include "secure_zero.h"

#define PRIMALITY_TEST_REPEAT 100
#define RSA_PUBLIC_EXPONENT 65537

static void gcd(bignum *b1, bignum *b2, bignum *result);
static int miller_rabin_test(bignum *n, int repeat);
static void random_prime(int bytes, bignum *result);
static void modular_inverse(bignum* a, bignum* mod, bignum* result);


// copy a decimal string made by bignum_tostring to dest, then wipe and free it
static void store_decimal(char *dest, char *decimal)
{
    strcpy(dest, decimal);
    secure_zero(decimal, strlen(decimal));
    free(decimal);
}

static void gcd(bignum *b1, bignum *b2, bignum *result)
{
    bignum *a = bignum_alloc(), *b = bignum_alloc();
    bignum *temp = bignum_alloc();
    bignum_copy(b1, a);
	bignum_copy(b2, b);
    while(!bignum_iszero(b))
    {
		bignum_copy(b, temp);
		bignum_imod(a, b);
		bignum_copy(a, b);
		bignum_copy(temp, a);
	}
    bignum_copy(a, result);
    bignum_free(a);
    bignum_free(b);
    bignum_free(temp);
}

/*
void xgcd(bignum* a, bignum* mod, bignum* result)
{
	bignum *remprev = bignum_alloc(), *rem = bignum_alloc();
	bignum *auxprev = bignum_alloc(), *aux = bignum_alloc();
	bignum *rcur = bignum_alloc(), *qcur = bignum_alloc(), *acur = bignum_alloc();
    bignum *one = bignum_alloc();
    bignum_fromint(one, 1);

	bignum_copy(mod, remprev);
	bignum_copy(a, rem);
	bignum_fromint(auxprev, 0);
	bignum_fromint(aux, 1);
	while(bignum_isgreater(rem, one))
    {
		bignum_divide(qcur, rcur, remprev, rem);
		bignum_subtract(acur, mod, qcur);
		bignum_imultiply(acur, aux);
		bignum_iadd(acur, auxprev);
		bignum_imod(acur, mod);

		bignum_copy(rem, remprev);
		bignum_copy(aux, auxprev);
		bignum_copy(rcur, rem);
		bignum_copy(acur, aux);
	}

	bignum_copy(acur, result);

	bignum_free(remprev); bignum_free(rem); bignum_free(auxprev);
	bignum_free(aux); bignum_free(rcur); bignum_free(qcur);
	bignum_free(acur); bignum_free(one);
}
*/

//modified extended Euclidean algorithm from Knuth [KNU298, Vol 2 Algorithm X p 342]
//avoiding negative integers.
static void modular_inverse(bignum* a, bignum* mod, bignum* result)
{
    bignum *u1 = bignum_alloc();
    bignum *u3 = bignum_alloc();
    bignum *v1 = bignum_alloc();
    bignum *v3 = bignum_alloc();
    bignum *t1 = bignum_alloc();
    bignum *t3 = bignum_alloc();
    bignum *q = bignum_alloc();

    int iter=1;
    bignum_fromint(u1, 1);
    bignum_copy(a, u3);
    bignum_copy(mod, v3);

    while (!bignum_iszero(v3))
    {
        bignum_divide(q, t3, u3, v3);
        bignum_imultiply(q, v1);
        bignum_add(t1, u1, q);

        bignum_copy(v1, u1);
        bignum_copy(t1, v1);
        bignum_copy(v3, u3);
        bignum_copy(t3, v3);

        iter = -iter;
    }
    if (iter < 0)
        bignum_subtract(result, mod, u1);
    else
        bignum_copy(u1, result);
    bignum_free(t1);
    bignum_free(u1);
    bignum_free(v1);
    bignum_free(v3);
    bignum_free(t3);
    bignum_free(u3);
    bignum_free(q);
}


// swap the bignum pointers *a and *b if bit is 1, without branching on bit
static void conditional_swap(bignum **a, bignum **b, uint32_t bit)
{
    const uintptr_t mask = (uintptr_t)0 - (uintptr_t)bit;
    const uintptr_t x = ((uintptr_t)*a ^ (uintptr_t)*b) & mask;
    *a = (bignum *)((uintptr_t)*a ^ x);
    *b = (bignum *)((uintptr_t)*b ^ x);
}

/* result = base^expo % mod with a Montgomery ladder: every exponent bit costs one multiplication and
   one squaring, whatever its value, and the loop always runs over as many bits as the modulus has,
   so the sequence of operations does not depend on the (private) exponent. The bignum arithmetic
   itself is not constant time (operand lengths vary), see README.md. */
void rsa_mod_exp(bignum* result, bignum* base, bignum* expo, bignum* mod)
{
	bignum *r0 = bignum_alloc(), *r1 = bignum_alloc(), *t = bignum_alloc();
	bignum *x0 = r0, *x1 = r1;
	const int mod_bits = bignum_bits(mod), expo_bits = bignum_bits(expo);
	const int bits = expo_bits > mod_bits ? expo_bits : mod_bits;
	const int limbs = (bits + 31) / 32 + 1;
	uint32_t *e = calloc((size_t)limbs, sizeof(uint32_t));
	int i;

	if(e == NULL)
	{
		fprintf(stderr, "rsa_mod_exp: out of memory\n");
		abort();
	}
	// zero-padded copy of the exponent, so that every bit is read the same way
	memcpy(e, expo->data, (size_t)(expo->length < limbs ? expo->length : limbs) * sizeof(uint32_t));

	bignum_fromint(x0, 1);
	bignum_copy(base, x1);
	bignum_imod(x1, mod);
	for(i = bits - 1; i >= 0; i--)
	{
		const uint32_t bit = (e[i / 32] >> (i % 32)) & 1;
		// bit 0: (x0, x1) = (x0^2, x0*x1); bit 1: (x0, x1) = (x0*x1, x1^2)
		conditional_swap(&x0, &x1, bit);
		bignum_multiply(t, x0, x1);
		bignum_imod(t, mod);
		bignum_copy(t, x1);
		bignum_multiply(t, x0, x0);
		bignum_imod(t, mod);
		bignum_copy(t, x0);
		conditional_swap(&x0, &x1, bit);
	}
	bignum_imod(x0, mod);   // only matters when the loop did not run (exponent 0, modulus 1)
	bignum_copy(x0, result);

	secure_zero(e, (size_t)limbs * sizeof(uint32_t));
	free(e);
	bignum_free(r0);
	bignum_free(r1);
	bignum_free(t);
}

static int miller_rabin_test(bignum *n, int repeat)
{
    bignum *n_1 = bignum_alloc();
    bignum *a = bignum_alloc();
    bignum *q = bignum_alloc();
    bignum *one = bignum_alloc();
    bignum *x = bignum_alloc();
    uint32_t k = 0;
    uint32_t i;
    int result = 1;

    one->length = 1;
    one->data[0] = 1;

    bignum_subtract(n_1, n, one);
    bignum_copy(n_1, q);
    //n-1 = 2^k x q
    while(!bignum_isodd(q))
    {
        bignum_idivide_2(q);
        k++;
    }

    while(repeat--)
    {
        bignum_random(10*n_1->length, a);
        bignum_imod(a, n_1);
        rsa_mod_exp(x, a, q, n);
        if (bignum_isequal(x, one))
            continue;   //a is not well chosen
        i = 0;
        while(!bignum_isequal(x, n_1))
        {
            // printf("i=%u\n", i);
            if(i == (k-1))
            {
                result = 0;
                goto test_done;
            }
            else
            {
                i++;
                bignum_imultiply(x, x);
                bignum_imod(x, n);
            }
        }
    }

test_done:
    bignum_free(a);
    bignum_free(q);
    bignum_free(n_1);
    bignum_free(x);
    bignum_free(one);
    return result;
}

static void random_prime(int bytes, bignum *result)
{
    bignum_random(bytes, result);
    // set the top two bits so that the product of two such primes has exactly 2 * 8 * bytes bits,
    // and the low bit so that the candidate is odd
    result->length = bytes / 4;
    result->data[result->length - 1] |= 0xC0000000u;
    result->data[0] |= 1u;
    while(1)
    {
        printf(".");
        fflush(stdout);
        if(miller_rabin_test(result, PRIMALITY_TEST_REPEAT))
            break;
        bignum_iadd_2(result);
    }
    printf("\n");
}

void rsa_generate_key_pair(char *ns, char *ds, char *es, char *phis, int bytes)
{
    bignum *p, *q;
    bignum *n, *d, *e, *phi;
    bignum *one;

    p = bignum_alloc();
    q = bignum_alloc();
    one = bignum_alloc();
    n = bignum_alloc();
    d = bignum_alloc();
    e = bignum_alloc();
    phi = bignum_alloc();

    bignum_fromint(one, 1);
    // conventional public exponent; regenerate the primes in the rare case gcd(e, phi) != 1
    bignum_fromint(e, RSA_PUBLIC_EXPONENT);
    while(1)
    {
        random_prime(bytes, p);
        do
        {
            random_prime(bytes, q);
        } while(bignum_isequal(p, q));

        bignum_multiply(n, p, q);
        bignum_isubtract(p, one);
        bignum_isubtract(q, one);
        bignum_multiply(phi, p, q);

        gcd(e, phi, d);
        if(d->length == 1 && d->data[0] == 1)
            break;
    }
    modular_inverse(e, phi, d);

    store_decimal(ns, bignum_tostring(n));
    store_decimal(ds, bignum_tostring(d));
    store_decimal(es, bignum_tostring(e));
    if(phis != NULL)
        store_decimal(phis, bignum_tostring(phi));
    bignum_free(p); bignum_free(n); bignum_free(d);
    bignum_free(q); bignum_free(e); bignum_free(phi);
    bignum_free(one);
}

int rsa_encrypt(char *result, const char *input, const char *modulus, const char *exponent)
{
    bignum *n, *e, *ct, *pt;
    int status = -1;

    n = bignum_alloc();
    e = bignum_alloc();
    ct = bignum_alloc();
    pt = bignum_alloc();

    //load n, e and the input from strings; the input must be a number below the modulus
    if(bignum_fromstring(n, modulus) == 0 && bignum_fromstring(e, exponent) == 0 &&
       bignum_fromstring(pt, input) == 0 && !bignum_iszero(n) && bignum_isless(pt, n))
    {
        rsa_mod_exp(ct, pt, e, n);
        store_decimal(result, bignum_tostring(ct));
        status = 0;
    }

    //clean up (bignum_free wipes the limbs)
    bignum_free(ct);
    bignum_free(pt);
    bignum_free(e);
    bignum_free(n);
    return status;
}

int rsa_decrypt(char *result, const char *ciphertext, const char *modulus, const char *exponent)
{
    return rsa_encrypt(result, ciphertext, modulus, exponent);
}
