/* SPDX-License-Identifier: MIT
 * sign() and verify(): RSASSA-PKCS1-v1_5 signatures with SHA-256 under short names, for callers that
 * only want to sign and check messages. They are rsa_sign_sha256 and rsa_verify_sha256 (rsa.h)
 * and produce and accept exactly the signatures of `openssl dgst -sha256 -sign` and `-verify`. */
#ifndef CC_SIGN_H
#define CC_SIGN_H

#include <stddef.h>
#include <stdint.h>

#include "rsa.h"

/* Signs msg (len bytes). Writes rsa_modulus_bytes(n) bytes to sig and returns that length, or -1
 * if sig_size is too small or the key is unusable. */
int sign(const rsa_private_key *key, const void *msg, size_t len, uint8_t *sig, size_t sig_size);

/* 1 if sig (sig_len bytes) is a valid signature of msg under the public key, else 0. */
int verify(const rsa_public_key *key, const void *msg, size_t len, const uint8_t *sig, size_t sig_len);

#endif
