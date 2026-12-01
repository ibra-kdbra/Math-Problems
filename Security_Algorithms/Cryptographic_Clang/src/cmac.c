/* SPDX-License-Identifier: MIT */
#include "cmac.h"

#include <string.h>

#include "util.h"

/* out = in * x in GF(2^128) with the polynomial x^128 + x^7 + x^2 + x + 1 (big-endian bit order). */
static void double_block(const uint8_t in[16], uint8_t out[16])
{
    const uint8_t carry = (uint8_t)(in[0] >> 7);
    for (int i = 0; i < 15; i++)
        out[i] = (uint8_t)(in[i] << 1 | in[i + 1] >> 7);
    out[15] = (uint8_t)((in[15] << 1) ^ (0x87 & -carry)); /* no branch on the secret bit */
}

int aes_cmac_init(aes_cmac_ctx *ctx, const uint8_t *key, size_t key_len)
{
    if (aes_set_key(&ctx->key, key, key_len) != 0)
        return -1;
    uint8_t l[16] = {0};
    aes_encrypt_block(&ctx->key, l, l);
    double_block(l, ctx->k1);
    double_block(ctx->k1, ctx->k2);
    secure_wipe(l, sizeof l);
    memset(ctx->chain, 0, sizeof ctx->chain);
    ctx->pending_len = 0;
    return 0;
}

static void absorb(aes_cmac_ctx *ctx, const uint8_t block[16])
{
    for (int i = 0; i < 16; i++)
        ctx->chain[i] ^= block[i];
    aes_encrypt_block(&ctx->key, ctx->chain, ctx->chain);
}

void aes_cmac_update(aes_cmac_ctx *ctx, const uint8_t *data, size_t len)
{
    while (len > 0) {
        /* a full pending block is processed only when more data follows it */
        if (ctx->pending_len == 16) {
            absorb(ctx, ctx->pending);
            ctx->pending_len = 0;
        }
        size_t take = 16 - ctx->pending_len;
        if (take > len)
            take = len;
        memcpy(ctx->pending + ctx->pending_len, data, take);
        ctx->pending_len += take;
        data += take;
        len -= take;
    }
}

void aes_cmac_final(aes_cmac_ctx *ctx, uint8_t tag[AES_CMAC_SIZE])
{
    uint8_t last[16];
    const uint8_t *subkey;
    if (ctx->pending_len == 16) {
        memcpy(last, ctx->pending, 16);
        subkey = ctx->k1;
    } else {
        memset(last, 0, sizeof last);
        memcpy(last, ctx->pending, ctx->pending_len);
        last[ctx->pending_len] = 0x80;
        subkey = ctx->k2;
    }
    for (int i = 0; i < 16; i++)
        last[i] ^= subkey[i];
    absorb(ctx, last);
    memcpy(tag, ctx->chain, AES_CMAC_SIZE);
    secure_wipe(last, sizeof last);
    secure_wipe(ctx, sizeof *ctx);
}

int aes_cmac(const uint8_t *key, size_t key_len, const uint8_t *msg, size_t len, uint8_t tag[AES_CMAC_SIZE])
{
    aes_cmac_ctx ctx;
    if (aes_cmac_init(&ctx, key, key_len) != 0)
        return -1;
    aes_cmac_update(&ctx, msg, len);
    aes_cmac_final(&ctx, tag);
    return 0;
}

int aes_cmac_verify(const uint8_t *key, size_t key_len, const uint8_t *msg, size_t len, const uint8_t *tag,
                    size_t tag_len)
{
    uint8_t expected[AES_CMAC_SIZE];
    if (tag_len < 8 || tag_len > AES_CMAC_SIZE || aes_cmac(key, key_len, msg, len, expected) != 0)
        return 0;
    const int ok = ct_equal(expected, tag, tag_len);
    secure_wipe(expected, sizeof expected);
    return ok;
}
