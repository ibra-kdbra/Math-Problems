/* SPDX-License-Identifier: MIT
 * HMAC-SHA-256: the seven test cases of RFC 4231, streaming, and verification. */
#include "../src/hmac.h"
#include "testing.h"

static void check_case(const char *name, const void *key, size_t key_len, const void *data, size_t len,
                       const char *expected, size_t tag_len)
{
    uint8_t tag[HMAC_SHA256_SIZE];
    hmac_sha256(key, key_len, data, len, tag);
    check(equals_hex(tag, tag_len, expected), "%s", name);
}

int main(void)
{
    uint8_t key[131], data[50];

    memset(key, 0x0b, 20);
    check_case("RFC 4231 test case 1", key, 20, "Hi There", 8,
               "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7", 32);
    check_case("RFC 4231 test case 2 (key shorter than the output)", "Jefe", 4, "what do ya want for nothing?", 28,
               "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843", 32);
    memset(key, 0xaa, 20);
    memset(data, 0xdd, 50);
    check_case("RFC 4231 test case 3", key, 20, data, 50,
               "773ea91e36800e46854db8ebd09181a72959098b3ef8c122d9635514ced565fe", 32);
    for (int i = 0; i < 25; i++)
        key[i] = (uint8_t)(i + 1);
    memset(data, 0xcd, 50);
    check_case("RFC 4231 test case 4", key, 25, data, 50,
               "82558a389a443c0ea4cc819899f2083a85f0faa3e578f8077a2e3ff46729665b", 32);
    memset(key, 0x0c, 20);
    check_case("RFC 4231 test case 5 (truncated to 128 bits)", key, 20, "Test With Truncation", 20,
               "a3b6167473100ee06e0c796c2955552b", 16);
    memset(key, 0xaa, 131);
    const char *d6 = "Test Using Larger Than Block-Size Key - Hash Key First";
    check_case("RFC 4231 test case 6 (131-byte key)", key, 131, d6, strlen(d6),
               "60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54", 32);
    const char *d7 = "This is a test using a larger than block-size key and a larger than block-size data. "
                     "The key needs to be hashed before being used by the HMAC algorithm.";
    check_case("RFC 4231 test case 7 (131-byte key, long data)", key, 131, d7, strlen(d7),
               "9b09ffa71b942fcb27635fbcd5b0e944bfdc63644f0713938a7f51535c3a35e2", 32);

    /* test case 7 again, one byte at a time */
    hmac_sha256_ctx ctx;
    uint8_t tag[HMAC_SHA256_SIZE], whole[HMAC_SHA256_SIZE];
    hmac_sha256_init(&ctx, key, 131);
    for (size_t i = 0; i < strlen(d7); i++)
        hmac_sha256_update(&ctx, d7 + i, 1);
    hmac_sha256_final(&ctx, tag);
    hmac_sha256(key, 131, d7, strlen(d7), whole);
    check(memcmp(tag, whole, sizeof tag) == 0, "streaming one byte at a time gives the same tag");

    check(hmac_sha256_verify(key, 131, d7, strlen(d7), whole, 32) == 1, "verify accepts the right tag");
    check(hmac_sha256_verify(key, 131, d7, strlen(d7), whole, 16) == 1, "verify accepts a 128-bit truncation");
    check(hmac_sha256_verify(key, 131, d7, strlen(d7), whole, 15) == 0, "verify rejects tags under 16 bytes");
    whole[31] ^= 0x80;
    check(hmac_sha256_verify(key, 131, d7, strlen(d7), whole, 32) == 0, "verify rejects a flipped bit");
    check(hmac_sha256_verify(key, 130, d7, strlen(d7), tag, 32) == 0, "verify rejects a different key");
    return finish("HMAC-SHA-256");
}
