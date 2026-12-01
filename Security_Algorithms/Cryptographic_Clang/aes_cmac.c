#include "aes.h"
#include "aes_cmac.h"
#include "secure_zero.h"
#include <string.h>
#include <stdlib.h>
#include <stdio.h>

// #define DEBUG

#ifdef DEBUG
static void print_block(uint8_t *ptr);
#endif
static void left_shift(uint8_t *dest, const uint8_t *src);
static void gen_subkey(aes_ctx_t *aes_ctx, uint8_t *subkey_1, uint8_t *subkey_2);
static void block_xor_triple(const uint8_t *a, const uint8_t *b, uint8_t *c);
static void add_padding(uint8_t *block, int len);

// AES-CMAC (RFC 4493, NIST SP 800-38B) with a 128-bit key.
void aes_cmac(const uint8_t *input, unsigned long length, const uint8_t *key, uint8_t *mac_value)
{
    uint8_t subkey_1[AES_BLOCKSIZE];
    uint8_t subkey_2[AES_BLOCKSIZE];
    uint8_t x[AES_BLOCKSIZE] = {0};   // CBC chaining value
    uint8_t last[AES_BLOCKSIZE];
    unsigned long blocks = (length + AES_BLOCKSIZE - 1) / AES_BLOCKSIZE;
    unsigned long i;
    aes_ctx_t *aes_ctx;

    aes_ctx = AES_ctx_alloc(key, 16);
    if (aes_ctx == NULL)
    {
        fprintf(stderr, "aes_cmac: out of memory\n");
        abort();
    }
    gen_subkey(aes_ctx, subkey_1, subkey_2);

    // An empty message is treated as one incomplete block.
    const int last_is_complete = blocks > 0 && length % AES_BLOCKSIZE == 0;
    if (blocks == 0)
        blocks = 1;

    // Every block but the last: x = E(K, x XOR M_i). Never reads past the input.
    for(i = 0; i + 1 < blocks; i++)
    {
        block_xor_triple(input + i * AES_BLOCKSIZE, x, x);
        AES_encrypt(aes_ctx, x, x);
    }

    // The last block is XORed with K1 if complete, otherwise padded with 10...0 and XORed with K2.
    const unsigned long tail = length - (blocks - 1) * AES_BLOCKSIZE;
    if(last_is_complete)
    {
        block_xor_triple(input + (blocks - 1) * AES_BLOCKSIZE, subkey_1, last);
    }
    else
    {
        memset(last, 0, AES_BLOCKSIZE);
        if (tail > 0)
            memcpy(last, input + (blocks - 1) * AES_BLOCKSIZE, tail);
        add_padding(last, (int)tail);
        block_xor_triple(last, subkey_2, last);
    }
    block_xor_triple(last, x, x);
    AES_encrypt(aes_ctx, x, x);

    AES_ctx_free(aes_ctx);
    memcpy(mac_value, x, AES_BLOCKSIZE);

    // the subkeys are derived from the key; x and last are intermediate chaining values
    secure_zero(subkey_1, sizeof subkey_1);
    secure_zero(subkey_2, sizeof subkey_2);
    secure_zero(x, sizeof x);
    secure_zero(last, sizeof last);
}

//put 0x80, 0x00, 0x00 after the first len bytes of block
static void add_padding(uint8_t *block, int len)
{
    int i;
    for(i = len; i < AES_BLOCKSIZE; i++)
        block[i] = 0;
    block[len] = 0x80;
}

static void block_xor_triple(const uint8_t *a, const uint8_t *b, uint8_t *c)
{
    int i;
    for(i = 0; i < AES_BLOCKSIZE; i++)
        c[i] = a[i] ^ b[i];
}

static void gen_subkey(aes_ctx_t *aes_ctx, uint8_t *subkey_1, uint8_t *subkey_2)
{
    uint8_t zeros[16] = {0};
    uint8_t L[16];

    AES_encrypt(aes_ctx, zeros, L);

    // doubling in GF(2^128); the conditional XOR with 0x87 uses a mask instead of a branch on key bits
    left_shift(subkey_1, L);
    subkey_1[15] ^= 0x87 & (uint8_t)(0u - (L[0] >> 7));

    left_shift(subkey_2, subkey_1);
    subkey_2[15] ^= 0x87 & (uint8_t)(0u - (subkey_1[0] >> 7));
    secure_zero(L, sizeof L);

#ifdef DEBUG
    puts("K1:");
    print_block(subkey_1);
    puts("K2:");
    print_block(subkey_2);
#endif
}

static void left_shift(uint8_t *dest, const uint8_t *src)
{
    int i;
    uint8_t overflow = 0;

    // print_block(src);
    for(i = 15; i >= 0; i--)
    {
        dest[i] = src[i] << 1;
        dest[i] |= overflow;
        overflow = (src[i] >> 7) & 1;
    }
    // print_block(dest);
}

#ifdef DEBUG
static void print_block(uint8_t *ptr)
{
    int i;
    for(i = 0; i < 16; i++)
        printf("%2.2x ", ptr[i]);
    printf("\n");
}
#endif
