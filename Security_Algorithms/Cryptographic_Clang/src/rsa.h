/* SPDX-License-Identifier: MIT
 * RSA (RFC 8017): key generation, the raw RSA functions and RSASSA-PKCS1-v1_5 signatures with
 * SHA-256, plus export of keys in the PEM formats OpenSSL reads.
 *
 * A key is a modulus n = p q of two large primes, a public exponent e (always 65537 here) and a
 * private exponent d with e d = 1 (mod lambda(n)), lambda(n) = lcm(p - 1, q - 1). Then
 * (m^e)^d = m (mod n) for every m, by Euler's theorem applied modulo p and modulo q. */
#ifndef CC_RSA_H
#define CC_RSA_H

#include <stddef.h>
#include <stdint.h>

#include "bigint.h"

#define RSA_PUBLIC_EXPONENT 65537u
#define RSA_MIN_BITS 512
#define RSA_MAX_BITS 8192
#define RSA_MAX_BYTES (RSA_MAX_BITS / 8)

typedef struct {
    bigint n, e;
} rsa_public_key;

/* p, q, dp = d mod (p-1), dq = d mod (q-1) and qinv = q^-1 mod p are only needed to export the key
 * in PKCS#1 form; signing uses n and d. A key loaded from n, e and d alone leaves them zero. */
typedef struct {
    bigint n, e, d, p, q, dp, dq, qinv;
} rsa_private_key;

void rsa_public_init(rsa_public_key *key);
void rsa_public_free(rsa_public_key *key);
void rsa_private_init(rsa_private_key *key);
void rsa_private_free(rsa_private_key *key); /* wipes every component */
void rsa_public_from_private(rsa_public_key *pub, const rsa_private_key *key);

/* Generates a key with an exactly `bits`-bit modulus (even, RSA_MIN_BITS..RSA_MAX_BITS): two random
 * primes of bits/2 bits with their two top bits set, 40 Miller-Rabin rounds each, gcd(e, p-1) =
 * gcd(e, q-1) = 1, |p - q| > 2^(bits/2 - 100) and d > 2^(bits/2) (FIPS 186-5, appendix A.1.3).
 * Returns 0, or -1 for bad sizes or when the system random source fails. */
int rsa_generate(rsa_private_key *key, unsigned bits);

/* Length k of the modulus in bytes: the size of signatures. */
size_t rsa_modulus_bytes(const bigint *n);

/* The raw functions: RSAEP/RSAVP1 c = m^e mod n and RSADP/RSASP1 m = c^d mod n. The input must be
 * below n; returns 0 or -1. Raw RSA is deterministic and malleable (m1^e m2^e = (m1 m2)^e): it is a
 * building block, never an encryption scheme on its own.
 *
 * The private function is hardened as far as portable C allows. The input is multiplied by r^e for a
 * random r first and the result by r^-1 (blinding), so the secret exponentiation never sees a value
 * an attacker chose or can predict. With p, q, dp, dq and qinv present it uses the Chinese remainder
 * theorem (about three times faster than one exponentiation modulo n), and then checks the result
 * with the public exponent before releasing it, so that a fault during the computation cannot leak
 * a factor of n; a failed check returns -1. The exponentiations are bi_modexp_secret's. */
int rsa_public_raw(const rsa_public_key *key, bigint *out, const bigint *in);
int rsa_private_raw(const rsa_private_key *key, bigint *out, const bigint *in);

/* r = base^exp mod m for an odd modulus m > 1, computed by a fixed-window exponentiation whose
 * sequence of operations does not depend on the exponent: the function for exponents that are secret. (It is
 * bi_modexp_secret under its older name.) Returns 0, or -1 for an even or tiny modulus. */
int rsa_mod_exp(bigint *r, const bigint *base, const bigint *exp, const bigint *m);

/* RSASSA-PKCS1-v1_5 with SHA-256 (RFC 8017, 8.2): s = EM^d mod n with
 *   EM = 00 01 FF .. FF 00 || DER(DigestInfo(SHA-256, H(msg)))   (k bytes, at least 8 bytes FF)
 * rsa_sign_sha256 writes k bytes to sig and returns k, or -1 if sig_size < k or the key is unusable.
 * rsa_verify_sha256 returns 1 for a valid signature and 0 otherwise; it rebuilds EM and compares it
 * in full with s^e mod n instead of parsing the decrypted block. */
int rsa_sign_sha256(const rsa_private_key *key, const void *msg, size_t len, uint8_t *sig, size_t sig_size);
int rsa_verify_sha256(const rsa_public_key *key, const void *msg, size_t len, const uint8_t *sig, size_t sig_len);

/* ---------------------------------------------------------------------------------------------
 * Textbook RSA on decimal strings, for teaching.
 *
 * rsa_encrypt computes c = m^e mod n and rsa_decrypt m = c^d mod n, with every number a string of
 * decimal digits (leading zeros allowed, no sign or spaces). This is the bare arithmetic of the RSA
 * paper and NOT an encryption scheme: it is deterministic (equal messages give equal ciphertexts),
 * malleable ((m1 m2)^e = m1^e m2^e), and leaks small messages (m^e < n is an ordinary e-th root).
 * To protect data use rsa_oaep_encrypt / rsa_oaep_decrypt (oaep.h); to authenticate it use
 * rsa_sign_sha256 / rsa_verify_sha256.
 *
 * Inputs are validated: every string must be 1..RSA_TEXTBOOK_MAX_DIGITS digits, the modulus odd and
 * at least 3 (the Montgomery arithmetic needs an odd modulus; products of odd primes always are),
 * the exponent at least 1, and the message (or ciphertext) below the modulus. On success *result
 * receives a newly allocated string (release with free()) and 0 is returned; on failure *result is
 * NULL and the code says what was wrong (rsa_textbook_error gives a sentence). */
#define RSA_TEXTBOOK_MAX_DIGITS 2500 /* a little more than 8192 bits */

enum {
    RSA_TEXTBOOK_OK = 0,
    RSA_TEXTBOOK_NULL_ARGUMENT = -1,
    RSA_TEXTBOOK_BAD_NUMBER = -2,    /* not 1..RSA_TEXTBOOK_MAX_DIGITS decimal digits */
    RSA_TEXTBOOK_BAD_MODULUS = -3,   /* even, or below 3 */
    RSA_TEXTBOOK_BAD_EXPONENT = -4,  /* zero */
    RSA_TEXTBOOK_TOO_LARGE = -5      /* the message or ciphertext is not below the modulus */
};

int rsa_encrypt(const char *message, const char *n, const char *e, char **result);
int rsa_decrypt(const char *ciphertext, const char *n, const char *d, char **result);
const char *rsa_textbook_error(int code);

/* PEM text, to release with free(): "PUBLIC KEY" (SubjectPublicKeyInfo, RFC 5280, holding the PKCS#1
 * RSAPublicKey) and "RSA PRIVATE KEY" (PKCS#1 RSAPrivateKey; NULL when p and q are unknown).
 * `openssl pkey -in FILE -text -noout` prints them. */
char *rsa_public_key_pem(const rsa_public_key *key);
char *rsa_private_key_pem(const rsa_private_key *key);

#endif
