/* SHA-256 known-answer tests (FIPS 180-4 examples: "", "abc", the 448- and 896-bit messages and one
   million 'a'), plus a check that feeding a message in pieces gives the same digest.
   Build and run with `make test`. */
#include <stdio.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include "sha256.h"

static int failures = 0;

static void expect(const char *name, const uint8_t *digest, const char *expected_hex)
{
    char got[2 * SHA256_HASH_LEN + 1];
    int i;
    for (i = 0; i < SHA256_HASH_LEN; i++)
        snprintf(got + 2 * i, 3, "%02x", digest[i]);
    const int ok = strcmp(got, expected_hex) == 0;
    printf("%s %s\n", ok ? "ok  " : "FAIL", name);
    failures += !ok;
}

static void digest_of(const void *message, size_t len, uint8_t *digest)
{
    sha256_ctx_t ctx;
    sha256_init(&ctx);
    sha256_update(&ctx, message, len);
    sha256_finish(&ctx, digest);
}

int main(void)
{
    uint8_t digest[SHA256_HASH_LEN];
    const char *m448 = "abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq";
    const char *m896 = "abcdefghbcdefghicdefghijdefghijkefghijklfghijklmghijklmnhijklmnoijklmnopjklmnopqklmnopqrlmnopqrsmnopqrstnopqrstu";

    digest_of("", 0, digest);
    expect("SHA-256 of the empty message", digest, "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    digest_of("abc", 3, digest);
    expect("SHA-256 of \"abc\"", digest, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    digest_of(m448, strlen(m448), digest);
    expect("SHA-256 of the 448-bit message", digest, "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1");
    digest_of(m896, strlen(m896), digest);
    expect("SHA-256 of the 896-bit message", digest, "cf5b16a778af8380036ce59e7b0492370b249b11e8f07a51afac45037afee9d1");

    char *million = malloc(1000000);
    memset(million, 'a', 1000000);
    digest_of(million, 1000000, digest);
    expect("SHA-256 of one million 'a'", digest, "cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0");

    /* the same million bytes in uneven pieces */
    sha256_ctx_t ctx;
    size_t done = 0, piece = 1;
    sha256_init(&ctx);
    while (done < 1000000)
    {
        const size_t n = piece < 1000000 - done ? piece : 1000000 - done;
        sha256_update(&ctx, million + done, n);
        done += n;
        piece = piece * 3 % 997 + 1;
    }
    sha256_finish(&ctx, digest);
    expect("SHA-256 of one million 'a' fed in pieces", digest, "cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0");
    free(million);

    printf("%s (%d failure%s)\n", failures ? "FAILED" : "all SHA-256 tests passed", failures, failures == 1 ? "" : "s");
    return failures ? 1 : 0;
}
