/* SPDX-License-Identifier: MIT
 * AES-CBC with PKCS#7 padding: NIST SP 800-38A F.2 known answers, round trips for every length from
 * 0 to 100 with exactly sized heap buffers (so AddressSanitizer catches any overrun), in-place use,
 * and rejection of bad lengths and bad padding. */
#include "../src/cbc.h"
#include "aes_reference.h"
#include "testing.h"

static const char *SP800_PLAIN = "6bc1bee22e409f96e93d7e117393172a ae2d8a571e03ac9c9eb76fac45af8e51"
                                 "30c81c46a35ce411e5fbc1191a0a52ef f69f2445df4f9b17ad2b417be66c3710";
static const char *SP800_IV = "000102030405060708090a0b0c0d0e0f";

static void check_sp800(const char *name, const char *key_hex, const char *cipher_hex)
{
    uint8_t key[32], iv[16], plain[64], cipher[80], back[80];
    const size_t key_len = unhex(key_hex, key, sizeof key);
    unhex(SP800_IV, iv, sizeof iv);
    unhex(SP800_PLAIN, plain, sizeof plain);
    size_t back_len = 0;
    /* the published vectors have no padding; ours appends one block of sixteen 0x10 bytes */
    check(aes_cbc_encrypt(key, key_len, iv, plain, 64, cipher) == 0 && equals_hex(cipher, 64, cipher_hex),
          "%s: the first 64 bytes equal the published ciphertext", name);
    check(aes_cbc_decrypt(key, key_len, iv, cipher, 80, back, &back_len) == 0 && back_len == 64 &&
              memcmp(back, plain, 64) == 0,
          "%s: decryption returns the plaintext", name);
}

static void check_round_trips(void)
{
    uint8_t key[32], iv[16];
    for (int i = 0; i < 32; i++)
        key[i] = (uint8_t)(3 * i + 1);
    for (int i = 0; i < 16; i++)
        iv[i] = (uint8_t)(7 * i);
    int failures = 0;
    for (size_t key_len = 16; key_len <= 32; key_len += 8) {
        for (size_t len = 0; len <= 100; len++) {
            uint8_t *plain = malloc(len ? len : 1);
            uint8_t *cipher = malloc(AES_CBC_OUTPUT_LEN(len));
            uint8_t *back = malloc(AES_CBC_OUTPUT_LEN(len));
            for (size_t i = 0; i < len; i++)
                plain[i] = (uint8_t)(i * 31 + len);
            size_t back_len = 0;
            const int ok = aes_cbc_encrypt(key, key_len, iv, plain, len, cipher) == 0 &&
                           aes_cbc_decrypt(key, key_len, iv, cipher, AES_CBC_OUTPUT_LEN(len), back, &back_len) == 0 &&
                           back_len == len && memcmp(back, plain, len) == 0;
            check_quiet(ok, "round trip, key %zu bytes, message %zu bytes", key_len, len);
            failures += !ok;
            free(plain);
            free(cipher);
            free(back);
        }
    }
    check(failures == 0, "303 round trips (3 key sizes, lengths 0..100)");
}

static void check_in_place(void)
{
    const uint8_t key[16] = {1, 2, 3}, iv[16] = {9};
    uint8_t buf[48];
    const char *text = "thirty-three bytes of plain text!";
    memcpy(buf, text, 33);
    size_t len = 0;
    const int ok = aes_cbc_encrypt(key, 16, iv, buf, 33, buf) == 0 && memcmp(buf, text, 33) != 0 &&
                   aes_cbc_decrypt(key, 16, iv, buf, 48, buf, &len) == 0 && len == 33 &&
                   memcmp(buf, text, 33) == 0;
    check(ok, "encryption and decryption in place");
}

/* encrypts one raw last block (no padding added) so that the decryptor sees exactly `last` */
static int decrypts(const uint8_t last[16])
{
    const uint8_t key[16] = {0x42}, iv[16] = {0};
    uint8_t block[16], out[16];
    aes_key k;
    aes_set_key(&k, key, 16);
    aes_encrypt_block(&k, last, block); /* IV zero: C = AES(P) */
    aes_wipe_key(&k);
    size_t len = 99;
    return aes_cbc_decrypt(key, 16, iv, block, 16, out, &len) == 0 ? (int)len : -1;
}

static void check_padding(void)
{
    uint8_t last[16];
    memset(last, 0x10, 16);
    check(decrypts(last) == 0, "a block of sixteen 0x10 bytes is valid padding of an empty message");
    memset(last, 'x', 16);
    last[15] = 0x01;
    check(decrypts(last) == 15, "a final 0x01 is valid padding");
    last[13] = 0x03, last[14] = 0x03, last[15] = 0x03;
    check(decrypts(last) == 13, "03 03 03 is valid padding");
    last[14] = 0x02;
    check(decrypts(last) == -1, "03 02 03 is rejected");
    last[15] = 0x00;
    check(decrypts(last) == -1, "a final 0x00 is rejected");
    last[15] = 0x11;
    check(decrypts(last) == -1, "a final 0x11 (more than a block) is rejected");
    memset(last, 0x10, 16);
    last[0] = 0x0f;
    check(decrypts(last) == -1, "sixteen 0x10 with the first byte changed is rejected");
}

static void check_bad_input(void)
{
    const uint8_t key[16] = {0}, iv[16] = {0}, buf[32] = {0};
    uint8_t out[32];
    size_t len;
    check(aes_cbc_decrypt(key, 16, iv, buf, 0, out, &len) == -1, "an empty ciphertext is rejected");
    check(aes_cbc_decrypt(key, 16, iv, buf, 15, out, &len) == -1 &&
              aes_cbc_decrypt(key, 16, iv, buf, 17, out, &len) == -1,
          "ciphertexts of 15 and 17 bytes are rejected");
    check(aes_cbc_encrypt(key, 20, iv, buf, 16, out) == -1 && aes_cbc_decrypt(key, 20, iv, buf, 16, out, &len) == -1,
          "a 20-byte key is rejected");
}

/* Messages of 1 to 21 blocks plus padding, against CBC built from the reference block cipher: the
 * four-block batches of the decryption must give the same plaintext as one block at a time, with the
 * chaining across batch boundaries, also when decrypting in place. */
static void against_reference(void)
{
    int enc_ok = 1, dec_ok = 1, inplace_ok = 1;
    for (size_t len = 0; len <= 21 * 16; len += 7) {
        uint8_t key[32], iv[16], msg[21 * 16 + 16], expected[21 * 16 + 16], got[21 * 16 + 16], back[21 * 16 + 16];
        for (size_t i = 0; i < sizeof msg; i++)
            msg[i] = (uint8_t)(i * 31 + len);
        for (size_t i = 0; i < sizeof key; i++)
            key[i] = (uint8_t)(i * 17 + len);
        for (size_t i = 0; i < sizeof iv; i++)
            iv[i] = (uint8_t)(i * 5 + 3);
        const size_t key_len = len % 3 == 0 ? 16 : (len % 3 == 1 ? 24 : 32);
        const size_t total = AES_CBC_OUTPUT_LEN(len);

        aes_key slow;
        ref_aes_set_key(&slow, key, key_len);
        uint8_t chain[16], block[16];
        memcpy(chain, iv, 16);
        for (size_t done = 0; done < total; done += 16) {
            for (size_t i = 0; i < 16; i++)
                block[i] = (uint8_t)((done + i < len ? msg[done + i] : total - len) ^ chain[i]);
            ref_aes_encrypt_block(&slow, block, chain);
            memcpy(expected + done, chain, 16);
        }
        ref_aes_wipe_key(&slow);

        enc_ok &= aes_cbc_encrypt(key, key_len, iv, msg, len, got) == 0 && memcmp(got, expected, total) == 0;
        size_t out_len = 0;
        dec_ok &= aes_cbc_decrypt(key, key_len, iv, expected, total, back, &out_len) == 0 && out_len == len &&
                  memcmp(back, msg, len) == 0;
        memcpy(back, expected, total);
        inplace_ok &= aes_cbc_decrypt(key, key_len, iv, back, total, back, &out_len) == 0 && out_len == len &&
                      memcmp(back, msg, len) == 0;
    }
    check(enc_ok, "CBC encryption of 0 to 336 bytes equals CBC over the reference block cipher");
    check(dec_ok, "CBC decryption (four blocks at a time) equals the plaintext, across batch boundaries");
    check(inplace_ok, "the same decrypting in place");
}

int main(void)
{
    check_sp800("SP 800-38A F.2.1 CBC-AES128", "2b7e151628aed2a6abf7158809cf4f3c",
                "7649abac8119b246cee98e9b12e9197d 5086cb9b507219ee95db113a917678b2"
                "73bed6b8e3c1743b7116e69e22229516 3ff1caa1681fac09120eca307586e1a7");
    check_sp800("SP 800-38A F.2.3 CBC-AES192", "8e73b0f7da0e6452c810f32b809079e562f8ead2522c6b7b",
                "4f021db243bc633d7178183a9fa071e8 b4d9ada9ad7dedf4e5e738763f69145a"
                "571b242012fb7ae07fa9baac3df102e0 08b0e27988598881d920a9e64f5615cd");
    check_sp800("SP 800-38A F.2.5 CBC-AES256", "603deb1015ca71be2b73aef0857d77811f352c073b6108d72d9810a30914dff4",
                "f58c4c04d6e5f1ba779eabfb5f7bfbd6 9cfc4e967edb808d679f777bc6702c7d"
                "39f23369a9d9bacfa530e26304231461 b2eb05e2c39be9fcda6c19078c6a9d1b");
    check_round_trips();
    check_in_place();
    against_reference();
    check_padding();
    check_bad_input();
    return finish("AES-CBC");
}
