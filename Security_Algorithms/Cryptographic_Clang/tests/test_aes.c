/* SPDX-License-Identifier: MIT
 * AES block cipher: FIPS-197 appendix C (one block per key size), appendix A (key expansion) and the
 * ECB vectors of NIST SP 800-38A F.1, encryption and decryption. The bitsliced implementation is
 * also compared with the byte-at-a-time reference of aes_reference.h on random keys and blocks. */
#include "../src/aes.h"
#include "aes_reference.h"
#include "testing.h"

static const char *SP800_PLAIN = "6bc1bee22e409f96e93d7e117393172a ae2d8a571e03ac9c9eb76fac45af8e51"
                                 "30c81c46a35ce411e5fbc1191a0a52ef f69f2445df4f9b17ad2b417be66c3710";

static void check_ecb(const char *name, const char *key_hex, const char *plain_hex, const char *cipher_hex)
{
    uint8_t key[32] = {0}, plain[64] = {0}, out[64] = {0}, back[64] = {0};
    const size_t key_len = unhex(key_hex, key, sizeof key);
    const size_t len = unhex(plain_hex, plain, sizeof plain);
    aes_key k;
    if (aes_set_key(&k, key, key_len) != 0) {
        check(0, "%s: key rejected", name);
        return;
    }
    for (size_t i = 0; i < len; i += AES_BLOCK_SIZE) {
        aes_encrypt_block(&k, plain + i, out + i);
        aes_decrypt_block(&k, out + i, back + i);
    }
    aes_wipe_key(&k);
    check(equals_hex(out, len, cipher_hex), "%s: encryption", name);
    check(memcmp(back, plain, len) == 0, "%s: decryption", name);
}

/* the last four words of the expanded key (FIPS-197 appendix A) */
static void check_last_round_key(const char *name, const char *key_hex, const char *last_hex)
{
    uint8_t key[32];
    const size_t key_len = unhex(key_hex, key, sizeof key);
    aes_key k;
    aes_set_key(&k, key, key_len);
    check(equals_hex(k.round_keys + 16 * k.rounds, 16, last_hex), "%s: last round key, %u rounds", name,
          k.rounds);
}

/* xorshift64*: a repeatable stream of "random" bytes */
static uint64_t rng_state = 0x9E3779B97F4A7C15ull;

static void random_fill(uint8_t *p, size_t n)
{
    for (size_t i = 0; i < n; i++) {
        rng_state ^= rng_state >> 12;
        rng_state ^= rng_state << 25;
        rng_state ^= rng_state >> 27;
        p[i] = (uint8_t)((rng_state * 0x2545F4914F6CDD1Dull) >> 56);
    }
}

static void against_reference(void)
{
    int keys_ok = 1, single_ok = 1, batch_ok = 1, inplace_ok = 1;
    static const size_t key_lengths[] = {16, 24, 32};
    for (size_t kl = 0; kl < 3; kl++) {
        for (int trial = 0; trial < 150; trial++) {
            uint8_t key[32], in[16 * 9], expected[16 * 9], got[16 * 9], copy[16 * 9];
            aes_key fast, slow;
            random_fill(key, sizeof key);
            if (trial == 0)
                memset(key, 0, sizeof key);
            else if (trial == 1)
                memset(key, 0xFF, sizeof key);
            aes_set_key(&fast, key, key_lengths[kl]);
            ref_aes_set_key(&slow, key, key_lengths[kl]);
            keys_ok &= fast.rounds == slow.rounds && memcmp(fast.round_keys, slow.round_keys, 16 * (fast.rounds + 1)) == 0;

            random_fill(in, sizeof in);
            if (trial == 2)
                memset(in, 0, sizeof in);
            for (size_t b = 0; b < 9; b++) {
                ref_aes_encrypt_block(&slow, in + 16 * b, expected + 16 * b);
                aes_encrypt_block(&fast, in + 16 * b, got + 16 * b);
            }
            single_ok &= memcmp(expected, got, sizeof got) == 0;
            for (size_t b = 0; b < 9; b++) {
                ref_aes_decrypt_block(&slow, in + 16 * b, expected + 16 * b);
                aes_decrypt_block(&fast, in + 16 * b, got + 16 * b);
            }
            single_ok &= memcmp(expected, got, sizeof got) == 0;

            /* batches of every size, the blocks independent of each other and of their position */
            for (size_t n = 0; n <= 9; n++) {
                for (size_t b = 0; b < n; b++)
                    ref_aes_encrypt_block(&slow, in + 16 * b, expected + 16 * b);
                memset(got, 0xA5, sizeof got);
                aes_encrypt_blocks(&fast, in, got, n);
                batch_ok &= memcmp(expected, got, 16 * n) == 0 && (n == 9 || got[16 * n] == 0xA5);
                for (size_t b = 0; b < n; b++)
                    ref_aes_decrypt_block(&slow, in + 16 * b, expected + 16 * b);
                aes_decrypt_blocks(&fast, in, got, n);
                batch_ok &= memcmp(expected, got, 16 * n) == 0;
                /* in place */
                memcpy(copy, in, sizeof copy);
                aes_encrypt_blocks(&fast, copy, copy, n);
                aes_decrypt_blocks(&fast, copy, copy, n);
                inplace_ok &= memcmp(copy, in, sizeof copy) == 0;
            }
            aes_wipe_key(&fast);
            ref_aes_wipe_key(&slow);
        }
    }
    check(keys_ok, "450 random keys (128, 192, 256 bits): the key schedule equals the reference");
    check(single_ok, "450 keys x 9 random blocks: encryption and decryption equal the reference");
    check(batch_ok, "batches of 0 to 9 blocks equal the reference block by block and write nothing beyond them");
    check(inplace_ok, "batch encryption and decryption in place restore the input");

    /* every byte value through SubBytes: the first round of an all-equal block depends only on S(b) */
    int sbox_ok = 1;
    const uint8_t key[16] = {0};
    uint8_t block[16], a[16], b[16];
    aes_key fast, slow;
    aes_set_key(&fast, key, 16);
    ref_aes_set_key(&slow, key, 16);
    for (unsigned v = 0; v < 256; v++) {
        memset(block, (int)v, sizeof block);
        aes_encrypt_block(&fast, block, a);
        ref_aes_encrypt_block(&slow, block, b);
        sbox_ok &= memcmp(a, b, 16) == 0;
        aes_decrypt_block(&fast, block, a);
        ref_aes_decrypt_block(&slow, block, b);
        sbox_ok &= memcmp(a, b, 16) == 0;
    }
    check(sbox_ok, "all 256 byte values in every position: equal to the reference in both directions");
    aes_wipe_key(&fast);
}

int main(void)
{
    const char *fips_plain = "00112233445566778899aabbccddeeff";
    check_ecb("FIPS-197 C.1 AES-128", "000102030405060708090a0b0c0d0e0f", fips_plain,
              "69c4e0d86a7b0430d8cdb78070b4c55a");
    check_ecb("FIPS-197 C.2 AES-192", "000102030405060708090a0b0c0d0e0f1011121314151617", fips_plain,
              "dda97ca4864cdfe06eaf70a0ec0d7191");
    check_ecb("FIPS-197 C.3 AES-256", "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
              fips_plain, "8ea2b7ca516745bfeafc49904b496089");

    check_ecb("SP 800-38A F.1.1 ECB-AES128", "2b7e151628aed2a6abf7158809cf4f3c", SP800_PLAIN,
              "3ad77bb40d7a3660a89ecaf32466ef97 f5d3d58503b9699de785895a96fdbaaf"
              "43b1cd7f598ece23881b00e3ed030688 7b0c785e27e8ad3f8223207104725dd4");
    check_ecb("SP 800-38A F.1.3 ECB-AES192", "8e73b0f7da0e6452c810f32b809079e562f8ead2522c6b7b", SP800_PLAIN,
              "bd334f1d6e45f25ff712a214571fa5cc 974104846d0ad3ad7734ecb3ecee4eef"
              "ef7afd2270e2e60adce0ba2face6444e 9a4b41ba738d6c72fb16691603c18e0e");
    check_ecb("SP 800-38A F.1.5 ECB-AES256", "603deb1015ca71be2b73aef0857d77811f352c073b6108d72d9810a30914dff4",
              SP800_PLAIN,
              "f3eed1bdb5d2a03c064b5a7e3db181f8 591ccb10d410ed26dc5ba74a31362870"
              "b6ed21b99ca6f4f9f153e7b1beafed1d 23304b7a39f9f3ff067d8d8f9e24ecc7");

    check_last_round_key("FIPS-197 A.1", "2b7e151628aed2a6abf7158809cf4f3c", "d014f9a8c9ee2589e13f0cc8b6630ca6");
    check_last_round_key("FIPS-197 A.3", "603deb1015ca71be2b73aef0857d77811f352c073b6108d72d9810a30914dff4",
                         "fe4890d1e6188d0b046df344706c631e");

    /* encryption in place, and decryption undoes encryption for many blocks */
    uint8_t key[32], block[16], copy[16];
    aes_key k;
    int round_trips_ok = 1;
    for (int i = 0; i < 32; i++)
        key[i] = (uint8_t)(17 * i + 3);
    for (size_t key_len = 16; key_len <= 32; key_len += 8) {
        aes_set_key(&k, key, key_len);
        for (int n = 0; n < 200; n++) {
            for (int i = 0; i < 16; i++)
                block[i] = (uint8_t)(n * 31 + i * 7 + (int)key_len);
            memcpy(copy, block, 16);
            aes_encrypt_block(&k, block, block);
            round_trips_ok &= memcmp(copy, block, 16) != 0;
            aes_decrypt_block(&k, block, block);
            round_trips_ok &= memcmp(copy, block, 16) == 0;
        }
    }
    aes_wipe_key(&k);
    check(round_trips_ok, "600 blocks: in-place encryption changes the block, decryption restores it");

    /* the wiped key really is zero */
    int zero = 1;
    for (size_t i = 0; i < sizeof k; i++)
        zero &= ((const uint8_t *)&k)[i] == 0;
    check(zero, "aes_wipe_key clears the expanded key");

    check(aes_set_key(&k, key, 0) == -1 && aes_set_key(&k, key, 15) == -1 && aes_set_key(&k, key, 20) == -1 &&
              aes_set_key(&k, key, 33) == -1,
          "key lengths other than 16, 24 and 32 bytes are rejected");
    against_reference();
    return finish("AES");
}
