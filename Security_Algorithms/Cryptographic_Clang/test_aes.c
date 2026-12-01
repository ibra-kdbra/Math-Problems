/* AES block cipher known-answer tests: FIPS-197 Appendix C.1-C.3 (AES-128/192/256 example vectors)
   and NIST SP 800-38A F.1.1-F.1.6 (ECB mode, four blocks per key size), encryption and decryption.
   Build and run with `make test`. */
#include <stdio.h>
#include <stdint.h>
#include <string.h>
#include "aes.h"

static int failures = 0;

static size_t hex(const char *s, uint8_t *out)
{
    size_t i;
    for (i = 0; s[2 * i]; i++)
        sscanf(s + 2 * i, "%2hhx", &out[i]);
    return i;
}

/* encrypts and decrypts `plain` block by block (ECB) and compares with `cipher` */
static void check_ecb(const char *name, const char *key_hex, const char *plain_hex, const char *cipher_hex)
{
    uint8_t key[32] = {0}, plain[64] = {0}, cipher[64] = {0}, out[64] = {0}, back[64] = {0};
    const size_t keylen = hex(key_hex, key), len = hex(plain_hex, plain);
    size_t i;
    hex(cipher_hex, cipher);

    aes_ctx_t *ctx = AES_ctx_alloc(key, keylen);
    if (ctx == NULL)
    {
        printf("FAIL %s: key not accepted\n", name);
        failures++;
        return;
    }
    for (i = 0; i < len; i += AES_BLOCKSIZE)
    {
        AES_encrypt(ctx, plain + i, out + i);
        AES_decrypt(ctx, out + i, back + i);
    }
    AES_ctx_free(ctx);

    const int ok = memcmp(out, cipher, len) == 0 && memcmp(back, plain, len) == 0;
    printf("%s %s\n", ok ? "ok  " : "FAIL", name);
    failures += !ok;
}

int main(void)
{
    const char *fips_plain = "00112233445566778899aabbccddeeff";
    check_ecb("FIPS-197 C.1 AES-128", "000102030405060708090a0b0c0d0e0f", fips_plain,
              "69c4e0d86a7b0430d8cdb78070b4c55a");
    check_ecb("FIPS-197 C.2 AES-192", "000102030405060708090a0b0c0d0e0f1011121314151617", fips_plain,
              "dda97ca4864cdfe06eaf70a0ec0d7191");
    check_ecb("FIPS-197 C.3 AES-256", "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f", fips_plain,
              "8ea2b7ca516745bfeafc49904b496089");

    const char *sp_plain = "6bc1bee22e409f96e93d7e117393172aae2d8a571e03ac9c9eb76fac45af8e51"
                           "30c81c46a35ce411e5fbc1191a0a52eff69f2445df4f9b17ad2b417be66c3710";
    check_ecb("SP 800-38A F.1.1/F.1.2 ECB-AES128", "2b7e151628aed2a6abf7158809cf4f3c", sp_plain,
              "3ad77bb40d7a3660a89ecaf32466ef97f5d3d58503b9699de785895a96fdbaaf"
              "43b1cd7f598ece23881b00e3ed0306887b0c785e27e8ad3f8223207104725dd4");
    check_ecb("SP 800-38A F.1.3/F.1.4 ECB-AES192", "8e73b0f7da0e6452c810f32b809079e562f8ead2522c6b7b", sp_plain,
              "bd334f1d6e45f25ff712a214571fa5cc974104846d0ad3ad7734ecb3ecee4eef"
              "ef7afd2270e2e60adce0ba2face6444e9a4b41ba738d6c72fb16691603c18e0e");
    check_ecb("SP 800-38A F.1.5/F.1.6 ECB-AES256", "603deb1015ca71be2b73aef0857d77811f352c073b6108d72d9810a30914dff4",
              sp_plain,
              "f3eed1bdb5d2a03c064b5a7e3db181f8591ccb10d410ed26dc5ba74a31362870"
              "b6ed21b99ca6f4f9f153e7b1beafed1d23304b7a39f9f3ff067d8d8f9e24ecc7");

    /* only 128-, 192- and 256-bit keys exist */
    uint8_t key[33] = {0};
    const int bad = AES_ctx_alloc(key, 0) != NULL || AES_ctx_alloc(key, 15) != NULL || AES_ctx_alloc(key, 33) != NULL;
    printf("%s AES_ctx_alloc rejects key lengths other than 16, 24 and 32\n", bad ? "FAIL" : "ok  ");
    failures += bad;

    printf("%s (%d failure%s)\n", failures ? "FAILED" : "all AES tests passed", failures, failures == 1 ? "" : "s");
    return failures ? 1 : 0;
}
