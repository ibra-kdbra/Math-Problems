/* SPDX-License-Identifier: MIT
 * HMAC-SHA-256 (RFC 2104, FIPS 198-1):
 *
 *   HMAC(K, m) = H((K' XOR opad) || H((K' XOR ipad) || m))
 *
 * where K' is the key padded with zeros to the 64-byte block size (keys longer than a block are
 * hashed first), ipad = 0x36 repeated and opad = 0x5c repeated. */
#ifndef CC_HMAC_H
#define CC_HMAC_H

#include <stddef.h>
#include <stdint.h>

#include "sha256.h"

#define HMAC_SHA256_SIZE SHA256_DIGEST_SIZE

typedef struct {
    sha256_ctx inner; /* already absorbed K' XOR ipad */
    sha256_ctx outer; /* already absorbed K' XOR opad */
} hmac_sha256_ctx;

void hmac_sha256_init(hmac_sha256_ctx *ctx, const void *key, size_t key_len);
void hmac_sha256_update(hmac_sha256_ctx *ctx, const void *data, size_t len);
/* Writes the 32-byte tag and wipes the context. */
void hmac_sha256_final(hmac_sha256_ctx *ctx, uint8_t tag[HMAC_SHA256_SIZE]);

void hmac_sha256(const void *key, size_t key_len, const void *msg, size_t len, uint8_t tag[HMAC_SHA256_SIZE]);

/* 1 if tag (tag_len bytes, 16..32; shorter tags are truncations) is valid for msg, else 0, compared
 * in constant time. */
int hmac_sha256_verify(const void *key, size_t key_len, const void *msg, size_t len, const uint8_t *tag,
                       size_t tag_len);

#endif
