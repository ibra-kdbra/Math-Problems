/* SPDX-License-Identifier: MIT
 * AES in cipher block chaining mode (NIST SP 800-38A, 6.2) with PKCS#7 padding (RFC 5652, 6.3).
 *
 *   C_0 = IV,   C_i = AES_K(P_i XOR C_{i-1}),   P_i = AES_K^-1(C_i) XOR C_{i-1}
 *
 * Padding always adds 1..16 bytes, each equal to the number of bytes added, so the ciphertext of an
 * n-byte message is AES_CBC_OUTPUT_LEN(n) bytes. CBC only hides data: anyone can flip plaintext bits
 * by flipping ciphertext bits. Authenticate the ciphertext (CMAC or HMAC over IV and ciphertext,
 * "encrypt-then-MAC") and use a fresh random IV for every message. */
#ifndef CC_CBC_H
#define CC_CBC_H

#include <stddef.h>
#include <stdint.h>

#include "aes.h"

#define AES_CBC_OUTPUT_LEN(n) (((n) / AES_BLOCK_SIZE + 1) * AES_BLOCK_SIZE)

/* Encrypts len bytes from in into AES_CBC_OUTPUT_LEN(len) bytes at out (out may equal in if the
 * buffer is large enough). Returns 0, or -1 for a key length other than 16, 24 or 32. */
int aes_cbc_encrypt(const uint8_t *key, size_t key_len, const uint8_t iv[AES_BLOCK_SIZE], const uint8_t *in,
                    size_t len, uint8_t *out);

/* Decrypts len bytes (a positive multiple of 16) and removes the padding. out needs room for len
 * bytes (out may equal in); *out_len receives the plaintext length. Returns 0, or -1 for a bad key
 * length, a bad ciphertext length or invalid padding. The padding is checked without branching on
 * its bytes, but the result itself tells an attacker whether the padding was valid: never reveal it
 * for ciphertext that has not been authenticated first (padding-oracle attacks). */
int aes_cbc_decrypt(const uint8_t *key, size_t key_len, const uint8_t iv[AES_BLOCK_SIZE], const uint8_t *in,
                    size_t len, uint8_t *out, size_t *out_len);

#endif
