#ifndef __SIGN_H__
#define __SIGN_H__

#include <stddef.h>
#include <stdint.h>

/* RSASSA-PKCS1-v1_5 signatures with SHA-256 (RFC 8017, section 8.2), interoperable with
   `openssl dgst -sha256 -sign/-verify` and other standard implementations.

   Keys are decimal strings (as written by rsa_generate_key_pair); signatures are big-endian byte
   strings exactly as long as the modulus (256 bytes for a 2048-bit key). */

#define RSA_MAX_SIGNATURE_LEN 512   /* bytes; enough for a 4096-bit modulus */

/* Signs `len` bytes of `message` with the private key (n, d). Writes the signature to `signature`
   (which has room for `capacity` bytes) and returns its length, or -1 if the key is invalid, the
   modulus is too small for a SHA-256 DigestInfo (under 62 bytes), or `capacity` is too small. */
int sign(const void *message, size_t len, const char *n, const char *d, uint8_t *signature, size_t capacity);

/* Returns 1 if `signature` is a valid signature of `message` under the public key (n, e), else 0. */
int verify(const void *message, size_t len, const char *n, const char *e, const uint8_t *signature, size_t sig_len);

#endif
