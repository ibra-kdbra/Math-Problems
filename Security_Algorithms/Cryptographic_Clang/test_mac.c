/* Known-answer tests for AES-CMAC (RFC 4493, section 4) and HMAC-SHA256 (RFC 4231).
   Build and run with `make test` (AddressSanitizer catches out-of-bounds reads). */
#include <stdio.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include "aes.h"
#include "aes_cmac.h"
#include "hmac.h"

static int failures = 0;

static void hex(const char *s, uint8_t *out)
{
    size_t i;
    for (i = 0; s[2 * i]; i++)
        sscanf(s + 2 * i, "%2hhx", &out[i]);
}

static void expect(const char *name, const uint8_t *got, const char *expected_hex, size_t n)
{
    uint8_t expected[64];
    hex(expected_hex, expected);
    int ok = memcmp(got, expected, n) == 0;
    printf("%s %s\n", ok ? "ok  " : "FAIL", name);
    failures += !ok;
}

static void test_cmac(void)
{
    uint8_t key[16], msg[64], mac[16];
    hex("2b7e151628aed2a6abf7158809cf4f3c", key);
    hex("6bc1bee22e409f96e93d7e117393172aae2d8a571e03ac9c9eb76fac45af8e51"
        "30c81c46a35ce411e5fbc1191a0a52eff69f2445df4f9b17ad2b417be66c3710", msg);
    const struct { unsigned long len; const char *mac; } cases[] = {
        {0, "bb1d6929e95937287fa37d129b756746"},
        {16, "070a16b46b4d4144f79bdd9dd04a287c"},
        {40, "dfa66747de9ae63030ca32611497c827"},
        {64, "51f0bebf7e3b9d92fc49741779363cfe"},
    };
    size_t i;
    for (i = 0; i < sizeof cases / sizeof cases[0]; i++) {
        /* copy into an exactly sized heap buffer so that ASan reports any over-read */
        uint8_t *m = malloc(cases[i].len ? cases[i].len : 1);
        memcpy(m, msg, cases[i].len);
        aes_cmac(m, cases[i].len, key, mac);
        char name[64];
        snprintf(name, sizeof name, "AES-CMAC RFC 4493, %lu-byte message", cases[i].len);
        expect(name, mac, cases[i].mac, 16);
        free(m);
    }
}

static void test_hmac(void)
{
    uint8_t mac[32], long_key[131];
    memset(long_key, 0xaa, sizeof long_key);
    uint8_t key1[20];
    memset(key1, 0x0b, sizeof key1);

    hmac_sha256("Hi There", 8, key1, sizeof key1, mac);
    expect("HMAC-SHA256 RFC 4231 test case 1", mac, "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7", 32);

    const char *d2 = "what do ya want for nothing?";
    hmac_sha256(d2, strlen(d2), "Jefe", 4, mac);
    expect("HMAC-SHA256 RFC 4231 test case 2", mac, "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843", 32);

    uint8_t key3[20], data3[50];
    memset(key3, 0xaa, sizeof key3);
    memset(data3, 0xdd, sizeof data3);
    hmac_sha256(data3, sizeof data3, key3, sizeof key3, mac);
    expect("HMAC-SHA256 RFC 4231 test case 3", mac, "773ea91e36800e46854db8ebd09181a72959098b3ef8c122d9635514ced565fe", 32);

    uint8_t key4[25], data4[50];
    for (size_t i = 0; i < sizeof key4; i++)
        key4[i] = (uint8_t)(i + 1);
    memset(data4, 0xcd, sizeof data4);
    hmac_sha256(data4, sizeof data4, key4, sizeof key4, mac);
    expect("HMAC-SHA256 RFC 4231 test case 4", mac, "82558a389a443c0ea4cc819899f2083a85f0faa3e578f8077a2e3ff46729665b", 32);

    uint8_t key5[20];
    memset(key5, 0x0c, sizeof key5);
    hmac_sha256("Test With Truncation", 20, key5, sizeof key5, mac);
    expect("HMAC-SHA256 RFC 4231 test case 5 (truncated to 128 bits)", mac, "a3b6167473100ee06e0c796c2955552b", 16);

    const char *d6 = "Test Using Larger Than Block-Size Key - Hash Key First";
    hmac_sha256(d6, strlen(d6), long_key, sizeof long_key, mac);
    expect("HMAC-SHA256 RFC 4231 test case 6 (131-byte key)", mac,
           "60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54", 32);

    const char *d7 = "This is a test using a larger than block-size key and a larger than block-size data. "
                     "The key needs to be hashed before being used by the HMAC algorithm.";
    hmac_sha256(d7, strlen(d7), long_key, sizeof long_key, mac);
    expect("HMAC-SHA256 RFC 4231 test case 7 (131-byte key)", mac,
           "9b09ffa71b942fcb27635fbcd5b0e944bfdc63644f0713938a7f51535c3a35e2", 32);
}

int main(void)
{
    test_cmac();
    test_hmac();
    printf("%s (%d failure%s)\n", failures ? "FAILED" : "all MAC tests passed", failures, failures == 1 ? "" : "s");
    return failures ? 1 : 0;
}
