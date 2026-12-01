/* AES-CBC tests: NIST SP 800-38A F.2.1 known answer, PKCS#7 round trips and input validation.
   Build and run with `make test` (uses AddressSanitizer to catch out-of-bounds access). */
#include <stdio.h>
#include <stdint.h>
#include <string.h>
#include <stdlib.h>
#include "aes.h"
#include "aes_cbc.h"

static int failures = 0;
#define CHECK(cond, ...) do { if (!(cond)) { failures++; printf("FAIL: " __VA_ARGS__); printf("\n"); } } while (0)

static void hex(const char *s, uint8_t *out)
{
    size_t i;
    for (i = 0; s[2 * i]; i++)
        sscanf(s + 2 * i, "%2hhx", &out[i]);
}

/* NIST SP 800-38A, F.2.1-F.2.6: CBC-AES128/192/256 encrypt and decrypt */
static void test_sp800_38a(const char *name, const char *key_hex, size_t keylen, const char *expected_hex)
{
    uint8_t key[32], iv[16], plain[64], expected[64], cipher[80], decrypted[80];
    hex(key_hex, key);
    hex("000102030405060708090a0b0c0d0e0f", iv);
    hex("6bc1bee22e409f96e93d7e117393172aae2d8a571e03ac9c9eb76fac45af8e51"
        "30c81c46a35ce411e5fbc1191a0a52eff69f2445df4f9b17ad2b417be66c3710", plain);
    hex(expected_hex, expected);

    unsigned long n = AES_CBC_encrypt(plain, cipher, 64, key, keylen, iv);
    CHECK(n == 80, "%s: ciphertext length %lu, expected 80 (64 bytes + one PKCS#7 block)", name, n);
    CHECK(memcmp(cipher, expected, 64) == 0, "%s: ciphertext differs from the published vector", name);

    long m = AES_CBC_decrypt(cipher, decrypted, n, key, keylen, iv);
    CHECK(m == 64 && memcmp(decrypted, plain, 64) == 0, "%s: decryption does not return the plaintext", name);
}

/* every length 0..100, with exactly sized heap buffers so that ASan sees any overrun */
static void test_round_trips(void)
{
    uint8_t key[32], iv[16];
    unsigned long len, i;
    size_t keylen;
    for (i = 0; i < sizeof key; i++) key[i] = (uint8_t)(3 * i + 1);
    for (i = 0; i < sizeof iv; i++) iv[i] = (uint8_t)(7 * i);

    for (keylen = 16; keylen <= 32; keylen += 8)
        for (len = 0; len <= 100; len++)
        {
            uint8_t *plain = malloc(len ? len : 1);
            uint8_t *cipher = malloc(AES_CBC_CIPHERTEXT_LEN(len));
            uint8_t *decrypted = malloc(AES_CBC_CIPHERTEXT_LEN(len));
            for (i = 0; i < len; i++) plain[i] = (uint8_t)(i * 31 + len);

            unsigned long n = AES_CBC_encrypt(plain, cipher, len, key, keylen, iv);
            long m = AES_CBC_decrypt(cipher, decrypted, n, key, keylen, iv);
            CHECK(n == AES_CBC_CIPHERTEXT_LEN(len), "key %zu, length %lu: ciphertext length %lu", keylen, len, n);
            CHECK(m == (long)len && memcmp(decrypted, plain, len) == 0, "key %zu, length %lu: round trip failed", keylen, len);
            free(plain); free(cipher); free(decrypted);
        }
}

static void test_invalid_input(void)
{
    uint8_t key[16] = {0}, iv[16] = {0}, buf[32] = {0}, out[32];
    CHECK(AES_CBC_decrypt(buf, out, 0, key, 16, iv) == -1, "empty ciphertext accepted");
    CHECK(AES_CBC_decrypt(buf, out, 15, key, 16, iv) == -1, "ciphertext of 15 bytes accepted");
    CHECK(AES_CBC_decrypt(buf, out, 17, key, 16, iv) == -1, "ciphertext of 17 bytes accepted");
    CHECK(AES_CBC_encrypt(buf, out, 16, key, 20, iv) == 0, "20-byte key accepted for encryption");
    CHECK(AES_CBC_decrypt(buf, out, 16, key, 20, iv) == -1, "20-byte key accepted for decryption");
}

int main(void)
{
    test_sp800_38a("SP 800-38A F.2.1/F.2.2 CBC-AES128", "2b7e151628aed2a6abf7158809cf4f3c", 16,
                   "7649abac8119b246cee98e9b12e9197d5086cb9b507219ee95db113a917678b2"
                   "73bed6b8e3c1743b7116e69e222295163ff1caa1681fac09120eca307586e1a7");
    test_sp800_38a("SP 800-38A F.2.3/F.2.4 CBC-AES192", "8e73b0f7da0e6452c810f32b809079e562f8ead2522c6b7b", 24,
                   "4f021db243bc633d7178183a9fa071e8b4d9ada9ad7dedf4e5e738763f69145a"
                   "571b242012fb7ae07fa9baac3df102e008b0e27988598881d920a9e64f5615cd");
    test_sp800_38a("SP 800-38A F.2.5/F.2.6 CBC-AES256", "603deb1015ca71be2b73aef0857d77811f352c073b6108d72d9810a30914dff4", 32,
                   "f58c4c04d6e5f1ba779eabfb5f7bfbd69cfc4e967edb808d679f777bc6702c7d"
                   "39f23369a9d9bacfa530e26304231461b2eb05e2c39be9fcda6c19078c6a9d1b");
    test_round_trips();
    test_invalid_input();
    printf("%s (%d failure%s)\n", failures ? "FAILED" : "all AES-CBC tests passed", failures, failures == 1 ? "" : "s");
    return failures ? 1 : 0;
}
