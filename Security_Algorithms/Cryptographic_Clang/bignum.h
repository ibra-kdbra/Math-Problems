#ifndef __BIGNUM_H__
#define __BIGNUM_H__

#include <string.h>
#include <limits.h>
#include <stdlib.h>
#include <stdio.h>
#include <stdint.h>

typedef struct
{
	int length;
	int capacity;
	uint32_t * data;   //data[0] is LSB, memory allocated at runtime
} bignum;

bignum * bignum_alloc(void);     // aborts if memory runs out
void bignum_free(bignum *b);     // wipes the limbs before freeing

void bignum_set_zero(bignum *b);
void bignum_fromint(bignum* b, uint32_t num);
int bignum_fromstring(bignum* b, const char* string);  // decimal digits only; 0 or -1 on invalid input
void bignum_from_bytes(bignum *b, const uint8_t *bytes, size_t len);  // big-endian (OS2IP, RFC 8017)
int bignum_to_bytes(bignum *b, uint8_t *bytes, size_t len);  // big-endian, exactly len bytes (I2OSP); -1 if too big
int bignum_bits(bignum *b);
char * bignum_tostring(bignum* b);
void bignum_copy(bignum* source, bignum* dest);

void bignum_random(int bytes, bignum *result);

//compare & testing
int bignum_iszero(bignum* b);
int bignum_isodd(bignum *b);
int bignum_isequal(bignum* b1, bignum* b2);
int bignum_isgreater(bignum* b1, bignum* b2);
int bignum_isless(bignum* b1, bignum* b2);
int bignum_isgeq(bignum* b1, bignum* b2);
int bignum_isleq(bignum* b1, bignum* b2);

//math operations
void bignum_iadd(bignum* source, bignum* add);
void bignum_iadd_2(bignum* source);
void bignum_add(bignum* result, bignum* b1, bignum* b2);
// subtraction is unsigned: if the result would be negative it is set to 0 and -1 is returned
int bignum_isubtract(bignum* source, bignum* sub);
int bignum_subtract(bignum* result, bignum* b1, bignum* b2);
void bignum_imultiply(bignum* source, bignum* add);
void bignum_multiply(bignum* result, bignum* b1, bignum* b2);
void bignum_idivide(bignum* source, bignum* div);
void bignum_idivide_2(bignum *source);
// void bignum_idivider(bignum* source, bignum* div, bignum* remainder);
void bignum_mod(bignum* source, bignum *div, bignum* remainder);
void bignum_imod(bignum* source, bignum* modulus);
void bignum_divide(bignum* quotient, bignum* remainder, bignum* b1, bignum* b2);

#endif
