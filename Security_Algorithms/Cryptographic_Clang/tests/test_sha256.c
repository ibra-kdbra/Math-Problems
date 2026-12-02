/* SPDX-License-Identifier: MIT
 * SHA-256: the FIPS 180-4 example messages, lengths around the padding boundary (values from
 * Python's hashlib), and streaming in uneven pieces. */
#include "../src/sha256.h"
#include "testing.h"

static void check_digest(const char *name, const void *msg, size_t len, const char *expected)
{
    uint8_t digest[SHA256_DIGEST_SIZE];
    sha256(msg, len, digest);
    check(equals_hex(digest, sizeof digest, expected), "%s", name);
}

int main(void)
{
    check_digest("SHA-256(\"\")", "", 0, "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    check_digest("SHA-256(\"abc\")", "abc", 3, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    const char *m448 = "abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq";
    check_digest("SHA-256 of the 448-bit message", m448, strlen(m448),
                 "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1");
    const char *m896 = "abcdefghbcdefghicdefghijdefghijkefghijklfghijklmghijklmnhijklmnoijklmnopjklmnopqklmnopqrlmnopqrs"
                       "mnopqrstnopqrstu";
    check_digest("SHA-256 of the 896-bit message", m896, strlen(m896),
                 "cf5b16a778af8380036ce59e7b0492370b249b11e8f07a51afac45037afee9d1");

    /* 55 bytes is the longest message whose padding fits into one block; 56 needs two */
    static const struct {
        size_t n;
        const char *digest;
    } boundary[] = {
        {55, "9f4390f8d30c2dd92ec9f095b65e2b9ae9b0a925a5258e241c9f1e910f734318"},
        {56, "b35439a4ac6f0948b6d6f9e3c6af0f5f590ce20f1bde7090ef7970686ec6738a"},
        {63, "7d3e74a05d7db15bce4ad9ec0658ea98e3f06eeecf16b4c6fff2da457ddc2f34"},
        {64, "ffe054fe7ae0cb6dc65c3af9b61d5209f439851db43d0ba5997337df154668eb"},
        {119, "31eba51c313a5c08226adf18d4a359cfdfd8d2e816b13f4af952f7ea6584dcfb"},
        {120, "2f3d335432c70b580af0e8e1b3674a7c020d683aa5f73aaaedfdc55af904c21c"},
    };
    char *million = malloc(1000000);
    memset(million, 'a', 1000000);
    for (size_t i = 0; i < sizeof boundary / sizeof boundary[0]; i++) {
        char name[48];
        snprintf(name, sizeof name, "SHA-256 of %zu times 'a'", boundary[i].n);
        check_digest(name, million, boundary[i].n, boundary[i].digest);
    }

    const char *million_digest = "cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0";
    check_digest("SHA-256 of one million 'a'", million, 1000000, million_digest);

    sha256_ctx ctx;
    uint8_t digest[SHA256_DIGEST_SIZE];
    size_t done = 0, piece = 1;
    sha256_init(&ctx);
    while (done < 1000000) {
        const size_t n = piece < 1000000 - done ? piece : 1000000 - done;
        sha256_update(&ctx, million + done, n);
        done += n;
        piece = piece * 7 % 1009 + 1; /* pieces of 1..1009 bytes in a scrambled order */
    }
    sha256_final(&ctx, digest);
    check(equals_hex(digest, sizeof digest, million_digest), "one million 'a' fed in uneven pieces");
    free(million);
    return finish("SHA-256");
}
