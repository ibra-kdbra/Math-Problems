#ifndef __RSA_H__
#define __RSA_H__

#include "bignum.h"

/* Generate an RSA key with two random `bytes`-byte primes (a modulus of 16 * bytes bits) and the
   public exponent 65537. n, d, e (and phi unless it is NULL) receive decimal strings; each buffer must
   hold the decimal form of the modulus (617 digits for 2048 bits) plus the terminating zero. */
void rsa_generate_key_pair(char *n, char *d, char *e, char *phi, int bytes);

/* Textbook (unpadded) RSA: result = input^exponent mod modulus, all decimal strings.
   For teaching only: unpadded RSA is deterministic and malleable (E(a) * E(b) = E(a * b)), so it is
   not a secure encryption or signature scheme; sign()/verify() in sign.h use PKCS#1 v1.5 padding.
   result must have room for the decimal form of the modulus. Returns 0, or -1 if an argument is not
   a decimal number, the modulus is 0, or input >= modulus. */
int rsa_encrypt(char *result, const char *input, const char *modulus, const char *exponent);
int rsa_decrypt(char *result, const char *ciphertext, const char *modulus, const char *exponent);

/* result = base^exponent mod modulus (Montgomery ladder over the bits of the modulus) */
void rsa_mod_exp(bignum *result, bignum *base, bignum *exponent, bignum *modulus);

#endif
