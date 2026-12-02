/* SPDX-License-Identifier: MIT */
#include "cbc.h"

#include <string.h>

#include "util.h"

int aes_cbc_encrypt(const uint8_t *key, size_t key_len, const uint8_t iv[AES_BLOCK_SIZE], const uint8_t *in,
                    size_t len, uint8_t *out)
{
    aes_key k;
    if (aes_set_key(&k, key, key_len) != 0)
        return -1;

    const size_t total = AES_CBC_OUTPUT_LEN(len);
    const uint8_t pad = (uint8_t)(total - len);
    uint8_t chain[AES_BLOCK_SIZE], block[AES_BLOCK_SIZE];
    memcpy(chain, iv, AES_BLOCK_SIZE);

    for (size_t done = 0; done < total; done += AES_BLOCK_SIZE) {
        /* the plaintext block, completed with padding bytes past the end of the message */
        for (size_t i = 0; i < AES_BLOCK_SIZE; i++)
            block[i] = done + i < len ? in[done + i] : pad;
        for (size_t i = 0; i < AES_BLOCK_SIZE; i++)
            block[i] ^= chain[i];
        aes_encrypt_block(&k, block, chain);
        memcpy(out + done, chain, AES_BLOCK_SIZE);
    }
    secure_wipe(block, sizeof block);
    aes_wipe_key(&k);
    return 0;
}

int aes_cbc_decrypt(const uint8_t *key, size_t key_len, const uint8_t iv[AES_BLOCK_SIZE], const uint8_t *in,
                    size_t len, uint8_t *out, size_t *out_len)
{
    if (len == 0 || len % AES_BLOCK_SIZE != 0)
        return -1;
    aes_key k;
    if (aes_set_key(&k, key, key_len) != 0)
        return -1;

    /* P_i = D(C_i) xor C_(i-1): the blocks are independent, so four are decrypted at once. The
     * ciphertext of a batch is copied first because out may overwrite in. */
    enum { BATCH = 4 };
    uint8_t previous[AES_BLOCK_SIZE], cipher[BATCH * AES_BLOCK_SIZE], plain[BATCH * AES_BLOCK_SIZE];
    uint8_t block[AES_BLOCK_SIZE];
    memcpy(previous, iv, AES_BLOCK_SIZE);
    for (size_t done = 0; done < len; done += sizeof cipher) {
        const size_t bytes = len - done < sizeof cipher ? len - done : sizeof cipher;
        memcpy(cipher, in + done, bytes);
        aes_decrypt_blocks(&k, cipher, plain, bytes / AES_BLOCK_SIZE);
        for (size_t i = 0; i < bytes; i++)
            plain[i] ^= i < AES_BLOCK_SIZE ? previous[i] : cipher[i - AES_BLOCK_SIZE];
        memcpy(previous, cipher + bytes - AES_BLOCK_SIZE, AES_BLOCK_SIZE);
        memcpy(out + done, plain, bytes);
    }
    memcpy(block, out + len - AES_BLOCK_SIZE, AES_BLOCK_SIZE); /* the last block holds the padding */
    secure_wipe(plain, sizeof plain);
    aes_wipe_key(&k);

    /* Valid padding: the last byte p is 1..16 and the last p bytes all equal p. Every byte of the
     * last block is examined and the verdict is accumulated in masks, without early exits. */
    const uint8_t pad = block[AES_BLOCK_SIZE - 1];
    unsigned bad = (unsigned)((pad - 1u) >> 8 & 1);                 /* pad == 0 */
    bad |= (unsigned)((AES_BLOCK_SIZE - (unsigned)pad) >> 8 & 1);   /* pad > 16 */
    for (unsigned i = 0; i < AES_BLOCK_SIZE; i++) {
        const unsigned inside = (unsigned)((AES_BLOCK_SIZE - 1 - i - (unsigned)pad) >> 8 & 1); /* i >= 16 - pad */
        const unsigned differs = (unsigned)(((unsigned)(block[i] ^ pad) + 0xFFu) >> 8 & 1);  /* block[i] != pad */
        bad |= inside & differs;
    }
    secure_wipe(block, sizeof block);
    if (bad) {
        secure_wipe(out, len);
        return -1;
    }
    *out_len = len - pad;
    return 0;
}
