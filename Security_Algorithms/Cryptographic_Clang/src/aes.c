/* SPDX-License-Identifier: MIT
 *
 * Bitsliced AES. Bytes are elements of GF(2^8) = GF(2)[x] / (x^8 + x^4 + x^3 + x + 1); addition is XOR.
 *
 * Up to four blocks are processed together. The 64 bytes are numbered by "lane": lane 16 b + i is
 * byte i of block b, where byte i = r + 4 c is row r of column c as in FIPS-197. The state is eight
 * 64-bit words p[0..7]; bit `lane` of p[k] is bit k of the byte in that lane. Then
 *   - AddRoundKey is eight XORs,
 *   - SubBytes is the field inversion and the affine map written with AND and XOR on the eight words,
 *   - ShiftRows moves bits between lanes with masks and shifts, and
 *   - MixColumns combines each plane with copies of itself whose lanes are rotated within a column.
 * Nothing depends on the value of a bit, so the running time and the memory accessed are the same
 * for every key and every input.
 */
#include "aes.h"

#include <string.h>

#include "util.h"

typedef uint64_t word;

#define LANES_PER_BLOCK 16
#define BLOCKS_PER_BATCH 4
#define REPEAT 0x0001000100010001ull /* a 16-bit pattern times this fills all four blocks */

/* ---------------------------------------------------------------------------------------------
 * Bytes <-> bit planes */

/* Transposes an 8x8 bit matrix held in a word (bit 8 row + column <-> bit 8 column + row). */
static word transpose8(word x)
{
    word t = (x ^ (x >> 7)) & 0x00AA00AA00AA00AAull;
    x = x ^ t ^ (t << 7);
    t = (x ^ (x >> 14)) & 0x0000CCCC0000CCCCull;
    x = x ^ t ^ (t << 14);
    t = (x ^ (x >> 28)) & 0x00000000F0F0F0F0ull;
    return x ^ t ^ (t << 28);
}

/* Bytes 0..63 into planes: p[k] bit i = bit k of bytes[i]. */
static void pack(word p[8], const uint8_t bytes[64])
{
    for (int k = 0; k < 8; k++)
        p[k] = 0;
    for (unsigned g = 0; g < 8; g++) {
        word x = 0;
        for (unsigned j = 0; j < 8; j++)
            x |= (word)bytes[8 * g + j] << (8 * j);
        x = transpose8(x); /* byte k now holds bit k of the eight bytes */
        for (unsigned k = 0; k < 8; k++)
            p[k] |= ((x >> (8 * k)) & 0xFF) << (8 * g);
    }
}

static void unpack(uint8_t bytes[64], const word p[8])
{
    for (unsigned g = 0; g < 8; g++) {
        word x = 0;
        for (unsigned k = 0; k < 8; k++)
            x |= ((p[k] >> (8 * g)) & 0xFF) << (8 * k);
        x = transpose8(x);
        for (unsigned j = 0; j < 8; j++)
            bytes[8 * g + j] = (uint8_t)(x >> (8 * j));
    }
}

/* ---------------------------------------------------------------------------------------------
 * SubBytes on planes
 *
 * S(b) = A b^-1 + 0x63. The inverse is computed in an isomorphic copy of the field built from two
 * levels of 4-bit arithmetic (tests/gen_sbox_tower.py derives and checks everything below):
 *
 *   GF(2^4) = GF(2)[z] / (z^4 + z + 1),   GF(2^8) = GF(2^4)[Y] / (Y^2 + Y + 8),   h Y + l with h, l in GF(2^4)
 *   (h Y + l)^-1 = (h / N) Y + ((h + l) / N)   with   N = 8 h^2 + h l + l^2,   1/N = N^14
 *
 * so one inversion costs five multiplications of four-bit numbers (sixteen ANDs each) instead of
 * a chain of full byte multiplications. M maps AES coordinates to the tower field, the affine map A
 * and the change back are merged into one matrix. A four-bit number is four planes. */

/* r = a * b in GF(2^4): the seven product coefficients, reduced with z^4 = z + 1 */
static void gf16_mul(word r[4], const word a[4], const word b[4])
{
    word c[7] = {0};
    for (int i = 0; i < 4; i++)
        for (int j = 0; j < 4; j++)
            c[i + j] ^= a[i] & b[j];
    c[2] ^= c[6];
    c[3] ^= c[6];
    c[1] ^= c[5];
    c[2] ^= c[5];
    c[0] ^= c[4];
    c[1] ^= c[4];
    r[0] = c[0];
    r[1] = c[1];
    r[2] = c[2];
    r[3] = c[3];
}

/* r = a^2: a0 + a1 z^2 + a2 (z + 1) + a3 (z^3 + z^2) */
static void gf16_square(word r[4], const word a[4])
{
    r[0] = a[0] ^ a[2];
    r[1] = a[2];
    r[2] = a[1] ^ a[3];
    r[3] = a[3];
}

/* The inverse of every lane's byte in the tower field (0 maps to 0). q[0..3] is l, q[4..7] is h. */
static void tower_inverse(word r[8], const word q[8])
{
    const word *l = q, *h = q + 4;
    word h2[4], l2[4], hl[4], n[4], n2[4], n4[4], n8[4], n6[4], ninv[4], hpl[4];
    gf16_square(h2, h);
    gf16_square(l2, l);
    gf16_mul(hl, h, l);
    /* 8 h^2: multiplication by z^3 maps (c0, c1, c2, c3) to (c1, c1 + c2, c2 + c3, c0 + c3) */
    n[0] = h2[1] ^ hl[0] ^ l2[0];
    n[1] = h2[1] ^ h2[2] ^ hl[1] ^ l2[1];
    n[2] = h2[2] ^ h2[3] ^ hl[2] ^ l2[2];
    n[3] = h2[0] ^ h2[3] ^ hl[3] ^ l2[3];
    gf16_square(n2, n);
    gf16_square(n4, n2);
    gf16_square(n8, n4);
    gf16_mul(n6, n2, n4);
    gf16_mul(ninv, n6, n8); /* n^14 = n^-1 */
    for (int i = 0; i < 4; i++)
        hpl[i] = h[i] ^ l[i];
    gf16_mul(r + 4, h, ninv);
    gf16_mul(r, hpl, ninv);
}

/* M: AES coordinates -> tower coordinates */
static void to_tower_fwd(word r[8], const word p[8])
{
    r[0] = p[0] ^ p[5] ^ p[7];
    r[1] = p[2];
    r[2] = p[2] ^ p[3] ^ p[4] ^ p[5] ^ p[6] ^ p[7];
    r[3] = p[3] ^ p[4];
    r[4] = p[4] ^ p[5] ^ p[6];
    r[5] = p[1] ^ p[4] ^ p[6] ^ p[7];
    r[6] = p[2] ^ p[3] ^ p[5] ^ p[7];
    r[7] = p[5] ^ p[7];
}

/* A M^-1: tower coordinates -> S-box output before the constant 0x63 */
static void from_tower_fwd(word r[8], const word p[8])
{
    r[0] = p[0] ^ p[2] ^ p[6];
    r[1] = p[0] ^ p[1] ^ p[2] ^ p[3] ^ p[4] ^ p[5];
    r[2] = p[0] ^ p[3] ^ p[5] ^ p[6];
    r[3] = p[0] ^ p[2] ^ p[5];
    r[4] = p[0] ^ p[1] ^ p[3] ^ p[4] ^ p[5];
    r[5] = p[1] ^ p[2] ^ p[3] ^ p[5] ^ p[6] ^ p[7];
    r[6] = p[4] ^ p[6] ^ p[7];
    r[7] = p[1] ^ p[2];
}

/* M A^-1: S-box output -> tower coordinates, before the constant */
static void to_tower_inv(word r[8], const word p[8])
{
    r[0] = p[1] ^ p[5] ^ p[6];
    r[1] = p[1] ^ p[4] ^ p[7];
    r[2] = p[1] ^ p[4];
    r[3] = p[0] ^ p[1] ^ p[2] ^ p[3] ^ p[5] ^ p[6];
    r[4] = p[0] ^ p[1] ^ p[2] ^ p[4] ^ p[5] ^ p[6] ^ p[7];
    r[5] = p[3] ^ p[4] ^ p[5] ^ p[6];
    r[6] = p[0] ^ p[4] ^ p[5] ^ p[6];
    r[7] = p[1] ^ p[2] ^ p[6] ^ p[7];
}

/* M^-1: tower coordinates -> AES coordinates */
static void from_tower_inv(word r[8], const word p[8])
{
    r[0] = p[0] ^ p[7];
    r[1] = p[4] ^ p[5] ^ p[7];
    r[2] = p[1];
    r[3] = p[1] ^ p[6] ^ p[7];
    r[4] = p[1] ^ p[3] ^ p[6] ^ p[7];
    r[5] = p[2] ^ p[4] ^ p[6];
    r[6] = p[1] ^ p[2] ^ p[3] ^ p[7];
    r[7] = p[2] ^ p[4] ^ p[6] ^ p[7];
}

/* the constant of the inverse S-box in tower coordinates: M A^-1 0x63 = 0x47 */

/* S(b): into the tower field, invert, back with the affine map; then add 0x63 = 01100011 */
static void sub_bytes(word p[8])
{
    word q[8], v[8];
    to_tower_fwd(q, p);
    tower_inverse(v, q);
    from_tower_fwd(p, v);
    p[0] = ~p[0];
    p[1] = ~p[1];
    p[5] = ~p[5];
    p[6] = ~p[6];
}

/* S^-1(s) = M^-1 inv(M A^-1 s + c) with c = M A^-1 0x63 = 0x47 in tower coordinates */
static void inv_sub_bytes(word p[8])
{
    word q[8], v[8];
    to_tower_inv(q, p);
    q[0] = ~q[0];
    q[1] = ~q[1];
    q[2] = ~q[2];
    q[6] = ~q[6];
    tower_inverse(v, q);
    from_tower_inv(p, v);
}

/* ---------------------------------------------------------------------------------------------
 * ShiftRows, MixColumns, AddRoundKey on planes */

/* Row r is rotated left by r columns: byte (r, c) comes from (r, (c + r) mod 4). In a 16-lane block
 * the lane of (r, c) is r + 4c, so row 1 moves its lanes 5, 9, 13 down by 4 and lane 1 up by 12, and
 * so on; the masks list the source lanes of each move. */
static word shift_rows_plane(word x)
{
    return (x & (0x1111 * REPEAT)) | ((x & (0x2220 * REPEAT)) >> 4) | ((x & (0x0002 * REPEAT)) << 12) |
           ((x & (0x4400 * REPEAT)) >> 8) | ((x & (0x0044 * REPEAT)) << 8) | ((x & (0x8000 * REPEAT)) >> 12) |
           ((x & (0x0888 * REPEAT)) << 4);
}

static word inv_shift_rows_plane(word x)
{
    return (x & (0x1111 * REPEAT)) | ((x & (0x0222 * REPEAT)) << 4) | ((x & (0x2000 * REPEAT)) >> 12) |
           ((x & (0x0044 * REPEAT)) << 8) | ((x & (0x4400 * REPEAT)) >> 8) | ((x & (0x0008 * REPEAT)) << 12) |
           ((x & (0x8880 * REPEAT)) >> 4);
}

/* The value of the next row in the same column: lane r gets lane r + 1, lane 3 gets lane 0. */
static word next_row(word x)
{
    return ((x >> 1) & (0x7777 * REPEAT)) | ((x << 3) & (0x8888 * REPEAT));
}

static word two_rows_down(word x)
{
    return next_row(next_row(x));
}

/* Multiplication by x in every lane: shift the planes up one, and add the top plane back at x^4, x^3, x, 1. */
static void xtime(word y[8], const word x[8])
{
    const word top = x[7];
    y[7] = x[6];
    y[6] = x[5];
    y[5] = x[4];
    y[4] = x[3] ^ top;
    y[3] = x[2] ^ top;
    y[2] = x[1];
    y[1] = x[0] ^ top;
    y[0] = top;
}

/* Each column times 3x^3 + x^2 + x + 2 modulo x^4 + 1: out_r = 2 a_r + 3 a_(r+1) + a_(r+2) + a_(r+3)
 *   = 2 (a_r + a_(r+1)) + (a_r + a_(r+1) + a_(r+2) + a_(r+3)) + a_r. */
static void mix_columns(word p[8])
{
    word s[8], u[8], two_s[8];
    for (int k = 0; k < 8; k++) {
        s[k] = p[k] ^ next_row(p[k]);
        u[k] = s[k] ^ two_rows_down(s[k]);
    }
    xtime(two_s, s);
    for (int k = 0; k < 8; k++)
        p[k] ^= two_s[k] ^ u[k];
}

/* The inverse matrix [0e 0b 0d 09] equals [02 03 01 01] times [05 00 04 00] (as circulants), so
 * InvMixColumns is a cheap pre-multiplication, a + 4 (a + two rows down), followed by MixColumns. */
static void inv_mix_columns(word p[8])
{
    word d[8], d2[8], d4[8];
    for (int k = 0; k < 8; k++)
        d[k] = p[k] ^ two_rows_down(p[k]);
    xtime(d2, d);
    xtime(d4, d2);
    for (int k = 0; k < 8; k++)
        p[k] ^= d4[k];
    mix_columns(p);
}

static void add_round_key(word p[8], const word rk[8])
{
    for (int k = 0; k < 8; k++)
        p[k] ^= rk[k];
}

/* ---------------------------------------------------------------------------------------------
 * Key schedule */

/* SubWord on four bytes, with the same bitsliced S-box as the cipher. */
static void sub_word(uint8_t w[4])
{
    uint8_t bytes[64] = {0};
    word p[8];
    memcpy(bytes, w, 4);
    pack(p, bytes);
    sub_bytes(p);
    unpack(bytes, p);
    memcpy(w, bytes, 4);
    secure_wipe(bytes, sizeof bytes);
}

static uint8_t xtime_byte(uint8_t b)
{
    return (uint8_t)((b << 1) ^ (0x1b & -(b >> 7)));
}

int aes_set_key(aes_key *k, const uint8_t *key, size_t key_len)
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
            t[0] = t[1];
            t[1] = t[2];
            t[2] = t[3];
            t[3] = first;
            sub_word(t);
            t[0] ^= rcon;
            rcon = xtime_byte(rcon);
        } else if (nk > 6 && i % nk == 4) {
            sub_word(t);
        }
        for (int j = 0; j < 4; j++)
            w[4 * i + (unsigned)j] = (uint8_t)(w[4 * (i - nk) + (unsigned)j] ^ t[j]);
    }

    /* the round keys as planes, the 16 bytes of each repeated in all four blocks */
    for (unsigned round = 0; round <= k->rounds; round++) {
        uint8_t bytes[64];
        for (unsigned b = 0; b < BLOCKS_PER_BATCH; b++)
            memcpy(bytes + LANES_PER_BLOCK * b, w + 16 * round, 16);
        pack(k->sliced[round], bytes);
    }
    return 0;
}

void aes_wipe_key(aes_key *k)
{
    secure_wipe(k, sizeof *k);
}

/* ---------------------------------------------------------------------------------------------
 * The cipher */

/* Encrypts or decrypts up to four blocks (n <= 4) in one pass. */
static void crypt_batch(const aes_key *k, const uint8_t *in, uint8_t *out, size_t n, int decrypt)
{
    uint8_t bytes[64] = {0};
    word p[8];
    memcpy(bytes, in, LANES_PER_BLOCK * n);
    pack(p, bytes);
    if (!decrypt) {
        add_round_key(p, k->sliced[0]);
        for (unsigned round = 1; round <= k->rounds; round++) {
            sub_bytes(p);
            for (int i = 0; i < 8; i++)
                p[i] = shift_rows_plane(p[i]);
            if (round != k->rounds) /* the last round has no MixColumns */
                mix_columns(p);
            add_round_key(p, k->sliced[round]);
        }
    } else {
        add_round_key(p, k->sliced[k->rounds]);
        for (unsigned round = k->rounds; round-- > 0;) {
            for (int i = 0; i < 8; i++)
                p[i] = inv_shift_rows_plane(p[i]);
            inv_sub_bytes(p);
            add_round_key(p, k->sliced[round]);
            if (round != 0)
                inv_mix_columns(p);
        }
    }
    unpack(bytes, p);
    memcpy(out, bytes, LANES_PER_BLOCK * n);
    secure_wipe(bytes, sizeof bytes);
    secure_wipe(p, sizeof p);
}

void aes_encrypt_blocks(const aes_key *k, const uint8_t *in, uint8_t *out, size_t blocks)
{
    for (size_t done = 0; done < blocks; done += BLOCKS_PER_BATCH) {
        const size_t n = blocks - done < BLOCKS_PER_BATCH ? blocks - done : BLOCKS_PER_BATCH;
        crypt_batch(k, in + LANES_PER_BLOCK * done, out + LANES_PER_BLOCK * done, n, 0);
    }
}

void aes_decrypt_blocks(const aes_key *k, const uint8_t *in, uint8_t *out, size_t blocks)
{
    for (size_t done = 0; done < blocks; done += BLOCKS_PER_BATCH) {
        const size_t n = blocks - done < BLOCKS_PER_BATCH ? blocks - done : BLOCKS_PER_BATCH;
        crypt_batch(k, in + LANES_PER_BLOCK * done, out + LANES_PER_BLOCK * done, n, 1);
    }
}

void aes_encrypt_block(const aes_key *k, const uint8_t in[AES_BLOCK_SIZE], uint8_t out[AES_BLOCK_SIZE])
{
    crypt_batch(k, in, out, 1, 0);
}

void aes_decrypt_block(const aes_key *k, const uint8_t in[AES_BLOCK_SIZE], uint8_t out[AES_BLOCK_SIZE])
{
    crypt_batch(k, in, out, 1, 1);
}
