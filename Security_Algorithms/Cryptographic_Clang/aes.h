#ifndef __AES_H__
#define __AES_H__

#include <stdint.h>
#include <stdlib.h>

#define AES_BLOCKSIZE 16

typedef struct {
    uint8_t state[4][4];
    int rounds;
    int keylen;
    uint8_t roundkey[];    //allocate memory at runtime according to keysize
} aes_ctx_t;

/* Encrypt or decrypt one 16-byte block (FIPS-197); in and out may be the same buffer. */
void AES_encrypt(aes_ctx_t *ctx, const uint8_t *in, uint8_t *out);

void AES_decrypt(aes_ctx_t *ctx, const uint8_t *in, uint8_t *out);

/* Expand a 16-, 24- or 32-byte key; returns NULL for other lengths or if memory runs out.
   Release the context with AES_ctx_free, which wipes the round keys. */
aes_ctx_t * AES_ctx_alloc(const uint8_t *key, size_t keylen);
void AES_ctx_free(aes_ctx_t *ctx);
#endif
