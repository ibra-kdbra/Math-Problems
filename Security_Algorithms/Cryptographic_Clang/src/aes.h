/* SPDX-License-Identifier: MIT
 * The AES block cipher (FIPS-197) with 128-, 192- and 256-bit keys.
 *
 * SubBytes is computed from its definition (inverse in GF(2^8), then an affine map) with
 * branch-free arithmetic instead of a lookup table, so no memory address depends on key or data. */
#ifndef CC_AES_H
#define CC_AES_H

#include <stddef.h>
#include <stdint.h>

#define AES_BLOCK_SIZE 16

typedef struct {
    uint8_t round_keys[16 * 15]; /* (rounds + 1) round keys of 16 bytes */
    unsigned rounds;             /* 10, 12 or 14 */
} aes_key;

/* Expands a 16-, 24- or 32-byte key. Returns 0, or -1 (and leaves k unusable) for other lengths. */
int aes_set_key(aes_key *k, const uint8_t *key, size_t key_len);

/* One block; in and out may be the same buffer. */
void aes_encrypt_block(const aes_key *k, const uint8_t in[AES_BLOCK_SIZE], uint8_t out[AES_BLOCK_SIZE]);
void aes_decrypt_block(const aes_key *k, const uint8_t in[AES_BLOCK_SIZE], uint8_t out[AES_BLOCK_SIZE]);

/* Erases the expanded key. */
void aes_wipe_key(aes_key *k);

#endif
