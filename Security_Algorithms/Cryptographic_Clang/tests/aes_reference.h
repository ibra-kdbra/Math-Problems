/* SPDX-License-Identifier: MIT
 * A byte-at-a-time AES used as the reference for the fast bitsliced implementation in src/aes.c.
 * It follows FIPS-197 literally: the S-box is the inverse in GF(2^8) (a^254 by a fixed chain of field
 * multiplications) followed by the affine map, and MixColumns multiplies each column bytewise.
 * It is slow (about 5 microseconds per block) and exists only so that the tests can compare both
 * implementations on random keys and blocks. */
#ifndef CC_AES_REFERENCE_H
#define CC_AES_REFERENCE_H

#include <string.h>

#include "../src/aes.h"
#include "../src/util.h"

/* Multiplication by x: shift left and reduce by 0x1b when the top bit falls out. The mask
 * -(b >> 7) is 0xff or 0x00, so there is no branch on the value. */
static inline uint8_t xtime(uint8_t b)
{
    return (uint8_t)((b << 1) ^ (0x1b & -(b >> 7)));
}

/* Product in GF(2^8): add a * x^i for every bit i of b, always looping eight times. */
static inline uint8_t gf_mul(uint8_t a, uint8_t b)
{
    uint8_t product = 0;
    for (int i = 0; i < 8; i++) {
        product ^= (uint8_t)(a & -(b & 1));
        a = xtime(a);
        b >>= 1;
    }
    return product;
}

/* Multiplicative inverse as a^254 = a^(-1) (the group of nonzero elements has order 255); maps 0
 * to 0 as FIPS-197 requires. Addition chain: 2, 3, 6, 12, 15, 30, 60, 120, 240, 252, 254. */
static inline uint8_t gf_inverse(uint8_t a)
{
    uint8_t a2 = gf_mul(a, a);
    uint8_t a3 = gf_mul(a2, a);
    uint8_t a6 = gf_mul(a3, a3);
    uint8_t a12 = gf_mul(a6, a6);
    uint8_t a15 = gf_mul(a12, a3);
    uint8_t a30 = gf_mul(a15, a15);
    uint8_t a60 = gf_mul(a30, a30);
    uint8_t a120 = gf_mul(a60, a60);
    uint8_t a240 = gf_mul(a120, a120);
    uint8_t a252 = gf_mul(a240, a12);
    return gf_mul(a252, a2);
}

static inline uint8_t rotl8(uint8_t b, unsigned n)
{
    return (uint8_t)(b << n | b >> (8 - n));
}

/* S-box: inverse, then the affine map b + (b <<< 1) + (b <<< 2) + (b <<< 3) + (b <<< 4) + 0x63 */
static inline uint8_t sub_byte(uint8_t b)
{
    uint8_t v = gf_inverse(b);
    return (uint8_t)(v ^ rotl8(v, 1) ^ rotl8(v, 2) ^ rotl8(v, 3) ^ rotl8(v, 4) ^ 0x63);
}

/* Inverse S-box: undo the affine map ((s <<< 1) + (s <<< 3) + (s <<< 6) + 0x05), then invert. */
static inline uint8_t inv_sub_byte(uint8_t s)
{
    return gf_inverse((uint8_t)(rotl8(s, 1) ^ rotl8(s, 3) ^ rotl8(s, 6) ^ 0x05));
}

static inline int ref_aes_set_key(aes_key *k, const uint8_t *key, size_t key_len)
{
    if (key_len != 16 && key_len != 24 && key_len != 32)
        return -1;
    const unsigned nk = (unsigned)key_len / 4; /* key length in 32-bit words */
    k->rounds = nk + 6;
    const unsigned total = 4 * (k->rounds + 1); /* words of round key */
    uint8_t *w = k->round_keys;                 /* word i is w[4i .. 4i+3] */
    uint8_t rcon = 1;

    memcpy(w, key, key_len);
    for (unsigned i = nk; i < total; i++) {
        uint8_t t[4];
        memcpy(t, w + 4 * (i - 1), 4);
        if (i % nk == 0) {
            /* RotWord, SubWord, then add the round constant x^(i/nk - 1) */
            const uint8_t first = t[0];
            t[0] = (uint8_t)(sub_byte(t[1]) ^ rcon);
            t[1] = sub_byte(t[2]);
            t[2] = sub_byte(t[3]);
            t[3] = sub_byte(first);
            rcon = xtime(rcon);
        } else if (nk > 6 && i % nk == 4) {
            for (int j = 0; j < 4; j++)
                t[j] = sub_byte(t[j]);
        }
        for (int j = 0; j < 4; j++)
            w[4 * i + (unsigned)j] = (uint8_t)(w[4 * (i - nk) + (unsigned)j] ^ t[j]);
    }
    return 0;
}

static inline void ref_aes_wipe_key(aes_key *k)
{
    secure_wipe(k, sizeof *k);
}

static inline void add_round_key(uint8_t s[16], const uint8_t *rk)
{
    for (int i = 0; i < 16; i++)
        s[i] ^= rk[i];
}

/* Row r is rotated left by r positions: s[r + 4c] <- s[r + 4((c + r) mod 4)] */
static inline void shift_rows(uint8_t s[16], int inverse)
{
    uint8_t t[16];
    for (int r = 0; r < 4; r++)
        for (int c = 0; c < 4; c++) {
            const int from = inverse ? (c + 4 - r) % 4 : (c + r) % 4;
            t[r + 4 * c] = s[r + 4 * from];
        }
    memcpy(s, t, 16);
    secure_wipe(t, sizeof t);
}

/* Each column is multiplied by 3x^3 + x^2 + x + 2 modulo x^4 + 1 (FIPS-197 5.1.3):
 *   b0 = 2a0 + 3a1 + a2 + a3   and the same with the indices rotated. */
static inline void mix_columns(uint8_t s[16])
{
    for (int c = 0; c < 4; c++) {
        uint8_t *a = s + 4 * c;
        const uint8_t a0 = a[0], a1 = a[1], a2 = a[2], a3 = a[3];
        a[0] = (uint8_t)(xtime(a0) ^ xtime(a1) ^ a1 ^ a2 ^ a3);
        a[1] = (uint8_t)(a0 ^ xtime(a1) ^ xtime(a2) ^ a2 ^ a3);
        a[2] = (uint8_t)(a0 ^ a1 ^ xtime(a2) ^ xtime(a3) ^ a3);
        a[3] = (uint8_t)(xtime(a0) ^ a0 ^ a1 ^ a2 ^ xtime(a3));
    }
}

/* The inverse polynomial is 0b x^3 + 0d x^2 + 09 x + 0e. */
static inline void inv_mix_columns(uint8_t s[16])
{
    for (int c = 0; c < 4; c++) {
        uint8_t *a = s + 4 * c;
        const uint8_t a0 = a[0], a1 = a[1], a2 = a[2], a3 = a[3];
        a[0] = (uint8_t)(gf_mul(a0, 0x0e) ^ gf_mul(a1, 0x0b) ^ gf_mul(a2, 0x0d) ^ gf_mul(a3, 0x09));
        a[1] = (uint8_t)(gf_mul(a0, 0x09) ^ gf_mul(a1, 0x0e) ^ gf_mul(a2, 0x0b) ^ gf_mul(a3, 0x0d));
        a[2] = (uint8_t)(gf_mul(a0, 0x0d) ^ gf_mul(a1, 0x09) ^ gf_mul(a2, 0x0e) ^ gf_mul(a3, 0x0b));
        a[3] = (uint8_t)(gf_mul(a0, 0x0b) ^ gf_mul(a1, 0x0d) ^ gf_mul(a2, 0x09) ^ gf_mul(a3, 0x0e));
    }
}

static inline void ref_aes_encrypt_block(const aes_key *k, const uint8_t in[AES_BLOCK_SIZE], uint8_t out[AES_BLOCK_SIZE])
{
    uint8_t s[16];
    memcpy(s, in, 16);
    add_round_key(s, k->round_keys);
    for (unsigned round = 1; round <= k->rounds; round++) {
        for (int i = 0; i < 16; i++)
            s[i] = sub_byte(s[i]);
        shift_rows(s, 0);
        if (round != k->rounds) /* the last round has no MixColumns */
            mix_columns(s);
        add_round_key(s, k->round_keys + 16 * round);
    }
    memcpy(out, s, 16);
    secure_wipe(s, sizeof s);
}

static inline void ref_aes_decrypt_block(const aes_key *k, const uint8_t in[AES_BLOCK_SIZE], uint8_t out[AES_BLOCK_SIZE])
{
    uint8_t s[16];
    memcpy(s, in, 16);
    add_round_key(s, k->round_keys + 16 * k->rounds);
    for (unsigned round = k->rounds; round-- > 0;) {
        shift_rows(s, 1);
        for (int i = 0; i < 16; i++)
            s[i] = inv_sub_byte(s[i]);
        add_round_key(s, k->round_keys + 16 * round);
        if (round != 0)
            inv_mix_columns(s);
    }
    memcpy(out, s, 16);
    secure_wipe(s, sizeof s);
}

#endif
