/* SPDX-License-Identifier: MIT
 * AES-CMAC: RFC 4493 section 4 (AES-128, messages of 0, 16, 40 and 64 bytes), the AES-192 and AES-256
 * examples of NIST SP 800-38B appendix D, streaming in every split, and verification. */
#include "../src/cmac.h"
#include "testing.h"

static const char *MESSAGE = "6bc1bee22e409f96e93d7e117393172a ae2d8a571e03ac9c9eb76fac45af8e51"
                             "30c81c46a35ce411e5fbc1191a0a52ef f69f2445df4f9b17ad2b417be66c3710";

static void check_vectors(const char *name, const char *key_hex, const char *const tags[4])
{
    static const size_t lengths[4] = {0, 16, 40, 64};
    uint8_t key[32], msg[64], tag[16];
    const size_t key_len = unhex(key_hex, key, sizeof key);
    unhex(MESSAGE, msg, sizeof msg);
    for (int i = 0; i < 4; i++) {
        /* an exactly sized heap copy lets AddressSanitizer catch reads past the message */
        uint8_t *m = malloc(lengths[i] ? lengths[i] : 1);
        memcpy(m, msg, lengths[i]);
        check(aes_cmac(key, key_len, m, lengths[i], tag) == 0 && equals_hex(tag, 16, tags[i]),
              "%s, %zu-byte message", name, lengths[i]);
        free(m);
    }
}

int main(void)
{
    const char *const rfc4493[4] = {"bb1d6929e95937287fa37d129b756746", "070a16b46b4d4144f79bdd9dd04a287c",
                                    "dfa66747de9ae63030ca32611497c827", "51f0bebf7e3b9d92fc49741779363cfe"};
    const char *const aes192[4] = {"d17ddf46adaacde531cac483de7a9367", "9e99a7bf31e710900662f65e617c5184",
                                   "8a1de5be2eb31aad089a82e6ee908b0e", "a1d5df0eed790f794d77589659f39a11"};
    const char *const aes256[4] = {"028962f61b7bf89efc6b551f4667d983", "28a7023f452e8f82bd4bf28d8c37c35c",
                                   "aaf3d8f1de5640c232f5b169b9c911e6", "e1992190549f6ed5696a2c056c315410"};
    check_vectors("RFC 4493 AES-CMAC", "2b7e151628aed2a6abf7158809cf4f3c", rfc4493);
    check_vectors("SP 800-38B AES-192", "8e73b0f7da0e6452c810f32b809079e562f8ead2522c6b7b", aes192);
    check_vectors("SP 800-38B AES-256", "603deb1015ca71be2b73aef0857d77811f352c073b6108d72d9810a30914dff4", aes256);

    /* the 64-byte message fed in two pieces, split at every position, and in single bytes */
    uint8_t key[16], msg[64], whole[16], tag[16];
    unhex("2b7e151628aed2a6abf7158809cf4f3c", key, sizeof key);
    unhex(MESSAGE, msg, sizeof msg);
    aes_cmac(key, 16, msg, 64, whole);
    int split_ok = 1;
    for (size_t cut = 0; cut <= 64; cut++) {
        aes_cmac_ctx ctx;
        aes_cmac_init(&ctx, key, 16);
        aes_cmac_update(&ctx, msg, cut);
        aes_cmac_update(&ctx, msg + cut, 64 - cut);
        aes_cmac_final(&ctx, tag);
        split_ok &= memcmp(tag, whole, 16) == 0;
    }
    aes_cmac_ctx ctx;
    aes_cmac_init(&ctx, key, 16);
    for (size_t i = 0; i < 64; i++)
        aes_cmac_update(&ctx, msg + i, 1);
    aes_cmac_final(&ctx, tag);
    split_ok &= memcmp(tag, whole, 16) == 0;
    check(split_ok, "streaming: every split of the message gives the same tag");

    check(aes_cmac_verify(key, 16, msg, 64, whole, 16) == 1, "verify accepts the right tag");
    check(aes_cmac_verify(key, 16, msg, 64, whole, 8) == 1, "verify accepts a tag truncated to 8 bytes");
    check(aes_cmac_verify(key, 16, msg, 64, whole, 7) == 0, "verify rejects tags shorter than 8 bytes");
    whole[5] ^= 0x01;
    check(aes_cmac_verify(key, 16, msg, 64, whole, 16) == 0, "verify rejects a tag with one flipped bit");
    whole[5] ^= 0x01;
    check(aes_cmac_verify(key, 16, msg, 63, whole, 16) == 0, "verify rejects a shortened message");
    check(aes_cmac(key, 17, msg, 64, tag) == -1, "a 17-byte key is rejected");
    return finish("AES-CMAC");
}
