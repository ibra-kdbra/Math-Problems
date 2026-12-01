/* SPDX-License-Identifier: MIT
 * AES-CMAC (RFC 4493, NIST SP 800-38B): a message authentication code built from CBC.
 *
 * Subkeys: L = AES_K(0^128), K1 = L * x, K2 = L * x^2 in GF(2^128) (shift left, XOR 0x87 into the
 * last byte when a bit falls out). The message is cut into 16-byte blocks; the last block is XORed
 * with K1 if it is complete, or padded with 0x80 00 .. 00 and XORed with K2 otherwise (also for the
 * empty message). The tag is the last CBC-MAC block, T = C_n. */
#ifndef CC_CMAC_H
#define CC_CMAC_H

#include <stddef.h>
#include <stdint.h>

#include "aes.h"

#define AES_CMAC_SIZE 16

typedef struct {
    aes_key key;
    uint8_t k1[16], k2[16];
    uint8_t chain[16];   /* CBC-MAC state */
    uint8_t pending[16]; /* the last block is held back until we know it is the last one */
    size_t pending_len;
} aes_cmac_ctx;

/* Returns 0, or -1 for a key length other than 16, 24 or 32 bytes (RFC 4493 itself uses 16). */
int aes_cmac_init(aes_cmac_ctx *ctx, const uint8_t *key, size_t key_len);
void aes_cmac_update(aes_cmac_ctx *ctx, const uint8_t *data, size_t len);
/* Writes the 16-byte tag and wipes the context. */
void aes_cmac_final(aes_cmac_ctx *ctx, uint8_t tag[AES_CMAC_SIZE]);

/* One call: init, update, final. */
int aes_cmac(const uint8_t *key, size_t key_len, const uint8_t *msg, size_t len, uint8_t tag[AES_CMAC_SIZE]);

/* 1 if tag (tag_len bytes, 8..16; shorter tags are truncations) is valid for msg, else 0. The
 * comparison takes the same time wherever the tags differ. */
int aes_cmac_verify(const uint8_t *key, size_t key_len, const uint8_t *msg, size_t len, const uint8_t *tag,
                    size_t tag_len);

#endif
