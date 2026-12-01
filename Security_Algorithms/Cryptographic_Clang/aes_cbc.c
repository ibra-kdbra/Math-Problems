#include "aes.h"
#include "aes_cbc.h"
#include <string.h>
#include <stdlib.h>
#include <stdio.h>

#define block_copy(dest, src)  memcpy((dest), (src), AES_BLOCKSIZE)

static void block_xor(uint8_t *a, const uint8_t *b);

unsigned long AES_CBC_encrypt(const uint8_t *input, uint8_t *output, unsigned long length, const uint8_t *key, size_t keylen, const uint8_t *iv)
{
    aes_ctx_t *ctx;
    const uint8_t *previous_block_ciphertext = iv;
    unsigned long full_blocks = length / AES_BLOCKSIZE;
    unsigned long tail = length % AES_BLOCKSIZE;
    uint8_t pad = (uint8_t)(AES_BLOCKSIZE - tail);
    unsigned long i;

    ctx = AES_ctx_alloc(key, keylen);
    if (ctx == NULL)
        return 0;

    /* full blocks only: never read past the end of the input */
    for(i = 0; i < full_blocks; i++)
    {
        block_copy(output, input);
        block_xor(output, previous_block_ciphertext);
        AES_encrypt(ctx, output, output);
        previous_block_ciphertext = output;

        output += AES_BLOCKSIZE;
        input += AES_BLOCKSIZE;
    }

    /* PKCS#7: the last block holds the remaining bytes followed by `pad` bytes of value `pad` (1..16) */
    if (tail > 0)
        memcpy(output, input, tail);
    memset(output + tail, pad, pad);
    block_xor(output, previous_block_ciphertext);
    AES_encrypt(ctx, output, output);

    AES_ctx_free(ctx);

    return AES_CBC_CIPHERTEXT_LEN(length);
}

long AES_CBC_decrypt(const uint8_t *input, uint8_t *output, unsigned long length, const uint8_t *key, size_t keylen, const uint8_t *iv)
{
    aes_ctx_t *ctx;
    const uint8_t *previous_block_ciphertext = iv;
    unsigned long i;
    uint8_t pad;

    if (length == 0 || length % AES_BLOCKSIZE != 0)
        return -1;

    ctx = AES_ctx_alloc(key, keylen);
    if (ctx == NULL)
        return -1;

    for(i = 0; i < length; i += AES_BLOCKSIZE)
    {
        block_copy(output + i, input + i);
        AES_decrypt(ctx, output + i, output + i);
        block_xor(output + i, previous_block_ciphertext);
        previous_block_ciphertext = input + i;
    }

    AES_ctx_free(ctx);

    /* check and strip the PKCS#7 padding */
    pad = output[length - 1];
    if (pad == 0 || pad > AES_BLOCKSIZE)
        return -1;
    for (i = 0; i < pad; i++)
        if (output[length - 1 - i] != pad)
            return -1;

    return (long)(length - pad);
}

//a = a xor b
static void block_xor(uint8_t *a, const uint8_t *b)
{
    int i;
    for(i = 0; i < AES_BLOCKSIZE; i++)
        a[i] ^= b[i];
}
