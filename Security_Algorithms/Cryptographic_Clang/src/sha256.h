/* SPDX-License-Identifier: MIT
 * SHA-256 (FIPS 180-4, section 6.2). */
#ifndef CC_SHA256_H
#define CC_SHA256_H

#include <stddef.h>
#include <stdint.h>

#define SHA256_DIGEST_SIZE 32
#define SHA256_BLOCK_SIZE 64

typedef struct {
    uint32_t state[8];                 /* H_0 .. H_7 */
    uint8_t buffer[SHA256_BLOCK_SIZE]; /* bytes not yet forming a full block */
    size_t buffered;
    uint64_t length;                   /* message length in bytes so far */
} sha256_ctx;

void sha256_init(sha256_ctx *ctx);
void sha256_update(sha256_ctx *ctx, const void *data, size_t len);
/* Writes the digest and wipes the context. */
void sha256_final(sha256_ctx *ctx, uint8_t digest[SHA256_DIGEST_SIZE]);

void sha256(const void *data, size_t len, uint8_t digest[SHA256_DIGEST_SIZE]);

#endif
