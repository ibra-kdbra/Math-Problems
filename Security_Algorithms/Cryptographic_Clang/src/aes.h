/* SPDX-License-Identifier: MIT
 * The AES block cipher (FIPS-197) with 128-, 192- and 256-bit keys.
 *
 * The cipher is bitsliced: up to four blocks (64 bytes) are held as eight 64-bit words, word k holding
 * bit k of every byte, and every step of a round is a sequence of AND, XOR and shift instructions on
 * those words. SubBytes is computed from its definition (inverse in GF(2^8), then an affine map)
 * with no lookup table, so no memory address or branch depends on the key or the data; and because
 * one instruction handles a bit of all 64 bytes at once, four blocks cost little more than one. */
#ifndef CC_AES_H
#define CC_AES_H

#include <stddef.h>
#include <stdint.h>

#define AES_BLOCK_SIZE 16

typedef struct {
    uint8_t round_keys[16 * 15]; /* (rounds + 1) round keys of 16 bytes */
    unsigned rounds;             /* 10, 12 or 14 */
    uint64_t sliced[15][8];      /* the same round keys as bit planes, repeated for four blocks */
} aes_key;

/* Expands a 16-, 24- or 32-byte key. Returns 0, or -1 (and leaves k unusable) for other lengths. */
int aes_set_key(aes_key *k, const uint8_t *key, size_t key_len);

/* One block; in and out may be the same buffer. */
void aes_encrypt_block(const aes_key *k, const uint8_t in[AES_BLOCK_SIZE], uint8_t out[AES_BLOCK_SIZE]);
void aes_decrypt_block(const aes_key *k, const uint8_t in[AES_BLOCK_SIZE], uint8_t out[AES_BLOCK_SIZE]);

/* Any number of independent blocks (ECB), four at a time; in and out may be the same buffer. This is
 * the fast path for modes that process many blocks at once: CBC decryption, CTR keystream, ... */
void aes_encrypt_blocks(const aes_key *k, const uint8_t *in, uint8_t *out, size_t blocks);
void aes_decrypt_blocks(const aes_key *k, const uint8_t *in, uint8_t *out, size_t blocks);

/* Erases the expanded key. */
void aes_wipe_key(aes_key *k);

#endif
