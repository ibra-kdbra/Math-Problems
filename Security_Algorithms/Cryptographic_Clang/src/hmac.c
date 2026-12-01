/* SPDX-License-Identifier: MIT */
#include "hmac.h"

#include <string.h>

#include "util.h"

void hmac_sha256_init(hmac_sha256_ctx *ctx, const void *key, size_t key_len)
{
    uint8_t block[SHA256_BLOCK_SIZE] = {0};
    if (key_len > SHA256_BLOCK_SIZE)
        sha256(key, key_len, block); /* K' = H(K), then zero padding */
    else if (key_len > 0)
        memcpy(block, key, key_len);

    for (int i = 0; i < SHA256_BLOCK_SIZE; i++)
        block[i] ^= 0x36;
    sha256_init(&ctx->inner);
    sha256_update(&ctx->inner, block, sizeof block);

    for (int i = 0; i < SHA256_BLOCK_SIZE; i++)
        block[i] ^= 0x36 ^ 0x5c; /* turn K' XOR ipad into K' XOR opad */
    sha256_init(&ctx->outer);
    sha256_update(&ctx->outer, block, sizeof block);
    secure_wipe(block, sizeof block);
}

void hmac_sha256_update(hmac_sha256_ctx *ctx, const void *data, size_t len)
{
    sha256_update(&ctx->inner, data, len);
}

void hmac_sha256_final(hmac_sha256_ctx *ctx, uint8_t tag[HMAC_SHA256_SIZE])
{
    uint8_t inner_hash[SHA256_DIGEST_SIZE];
    sha256_final(&ctx->inner, inner_hash);
    sha256_update(&ctx->outer, inner_hash, sizeof inner_hash);
    sha256_final(&ctx->outer, tag);
    secure_wipe(inner_hash, sizeof inner_hash);
    secure_wipe(ctx, sizeof *ctx);
}

void hmac_sha256(const void *key, size_t key_len, const void *msg, size_t len, uint8_t tag[HMAC_SHA256_SIZE])
{
    hmac_sha256_ctx ctx;
    hmac_sha256_init(&ctx, key, key_len);
    hmac_sha256_update(&ctx, msg, len);
    hmac_sha256_final(&ctx, tag);
}

int hmac_sha256_verify(const void *key, size_t key_len, const void *msg, size_t len, const uint8_t *tag,
                       size_t tag_len)
{
    if (tag_len < 16 || tag_len > HMAC_SHA256_SIZE)
        return 0;
    uint8_t expected[HMAC_SHA256_SIZE];
    hmac_sha256(key, key_len, msg, len, expected);
    const int ok = ct_equal(expected, tag, tag_len);
    secure_wipe(expected, sizeof expected);
    return ok;
}
