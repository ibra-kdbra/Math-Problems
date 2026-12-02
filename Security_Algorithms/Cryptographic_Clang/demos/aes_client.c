/* SPDX-License-Identifier: MIT
 * aes_client: AES on single blocks, AES-128-CBC with PKCS#7 padding on a paragraph of text, and an
 * AES-CMAC tag over the ciphertext (encrypt-then-MAC).
 *
 * usage: aes_client [-m MESSAGE] [-i IVHEX] [-h]
 *   -m MESSAGE  the text to encrypt (default: a paragraph about AES)
 *   -i IVHEX    the CBC initialisation vector as 32 hex digits, for reproducible output; by default a
 *               fresh random IV is used. Never reuse an IV with the same key for real data.
 *   -h          show this text */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "../src/aes.h"
#include "../src/cbc.h"
#include "../src/cmac.h"
#include "../src/random.h"
#include "../src/util.h"

static const char *DEFAULT_MESSAGE =
    "The Advanced Encryption Standard is a substitution-permutation network: every round replaces each "
    "byte by its inverse in GF(2^8) followed by an affine map, shifts the rows, mixes each column as a "
    "polynomial and adds a round key.";

static void print_hex(const char *label, const uint8_t *data, size_t len)
{
    printf("  %-12s", label);
    for (size_t i = 0; i < len; i++) {
        if (i > 0 && i % 32 == 0)
            printf("\n  %-12s", "");
        printf("%02x", data[i]);
    }
    putchar('\n');
}

/* exactly 2 * len hexadecimal digits */
static int is_hex_string(const char *text, size_t len)
{
    if (strlen(text) != 2 * len)
        return 0;
    for (size_t i = 0; i < 2 * len; i++) {
        const char c = text[i];
        if (!((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F')))
            return 0;
    }
    return 1;
}

static int parse_hex(const char *hex, uint8_t *out, size_t len)
{
    for (size_t i = 0; i < len; i++) {
        unsigned value;
        if (sscanf(hex + 2 * i, "%2x", &value) != 1)
            return -1;
        out[i] = (uint8_t)value;
    }
    return 0;
}

/* FIPS-197 appendix C: the same plaintext under a 128-bit and a 256-bit key */
static int single_blocks(void)
{
    static const struct {
        const char *name, *key, *expected;
    } examples[] = {
        {"AES-128", "000102030405060708090a0b0c0d0e0f", "69c4e0d86a7b0430d8cdb78070b4c55a"},
        {"AES-256", "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
         "8ea2b7ca516745bfeafc49904b496089"},
    };
    uint8_t plain[16], key[32], cipher[16], expected[16], back[16];
    int ok = 1;
    parse_hex("00112233445566778899aabbccddeeff", plain, 16);
    puts("1. One block (FIPS-197, appendix C)");
    print_hex("plaintext", plain, 16);
    for (size_t i = 0; i < sizeof examples / sizeof examples[0]; i++) {
        const size_t key_len = strlen(examples[i].key) / 2;
        aes_key k;
        parse_hex(examples[i].key, key, key_len);
        parse_hex(examples[i].expected, expected, 16);
        aes_set_key(&k, key, key_len);
        aes_encrypt_block(&k, plain, cipher);
        aes_decrypt_block(&k, cipher, back);
        aes_wipe_key(&k);
        printf("  %s, %u rounds\n", examples[i].name, (unsigned)(key_len / 4 + 6));
        print_hex("key", key, key_len);
        print_hex("ciphertext", cipher, 16);
        const int good = memcmp(cipher, expected, 16) == 0 && memcmp(back, plain, 16) == 0;
        printf("  %-12s%s\n", "check", good ? "matches the standard, decrypts back" : "MISMATCH");
        ok &= good;
    }
    return ok;
}

int main(int argc, char **argv)
{
    const char *message = DEFAULT_MESSAGE;
    const char *iv_hex = NULL;
    for (int i = 1; i < argc; i++) {
        if (strcmp(argv[i], "-m") == 0 && i + 1 < argc) {
            message = argv[++i];
        } else if (strcmp(argv[i], "-i") == 0 && i + 1 < argc) {
            iv_hex = argv[++i];
            if (!is_hex_string(iv_hex, 16)) {
                fprintf(stderr, "aes_client: the IV must be 32 hexadecimal digits\n");
                return 2;
            }
        } else if (strcmp(argv[i], "-h") == 0 || strcmp(argv[i], "--help") == 0) {
            puts("usage: aes_client [-m MESSAGE] [-i IVHEX] [-h]\n"
                 "  -m MESSAGE  the text to encrypt (default: a paragraph about AES)\n"
                 "  -i IVHEX    the CBC initialisation vector as 32 hex digits (default: a fresh random one)\n"
                 "  -h          show this text");
            return 0;
        } else {
            fprintf(stderr, "usage: aes_client [-m MESSAGE] [-i IVHEX] [-h]\n");
            return 2;
        }
    }
    int ok = single_blocks();

    /* demonstration keys; real keys come from a random source or a key-derivation function */
    uint8_t enc_key[16], mac_key[16], iv[16];
    parse_hex("2b7e151628aed2a6abf7158809cf4f3c", enc_key, 16);
    parse_hex("000102030405060708090a0b0c0d0e0f", mac_key, 16);
    if (iv_hex != NULL) {
        parse_hex(iv_hex, iv, sizeof iv);
    } else if (random_bytes(iv, sizeof iv) != 0) {
        fprintf(stderr, "aes_client: cannot read the system random source\n");
        return 1;
    }

    const size_t len = strlen(message);
    const size_t cipher_len = AES_CBC_OUTPUT_LEN(len);
    uint8_t *cipher = malloc(cipher_len), *back = malloc(cipher_len);
    if (cipher == NULL || back == NULL)
        return 1;
    size_t back_len = 0;
    aes_cbc_encrypt(enc_key, 16, iv, (const uint8_t *)message, len, cipher);
    const int decrypted = aes_cbc_decrypt(enc_key, 16, iv, cipher, cipher_len, back, &back_len) == 0 &&
                          back_len == len && memcmp(back, message, len) == 0;

    printf("\n2. AES-128-CBC with PKCS#7 padding (%s IV)\n", iv_hex != NULL ? "given" : "fresh random");
    printf("  %-12s\"%s\" (%zu bytes)\n", "plaintext", message, len);
    print_hex("key", enc_key, 16);
    print_hex("IV", iv, 16);
    print_hex("ciphertext", cipher, cipher_len);
    printf("  %-12s%zu bytes = %zu blocks; the last %zu bytes of the last block are padding\n", "", cipher_len,
           cipher_len / 16, cipher_len - len);
    printf("  %-12s%s\n", "decrypted", decrypted ? "equal to the plaintext" : "MISMATCH");
    ok &= decrypted;

    /* encrypt-then-MAC: authenticate IV and ciphertext with a second, independent key */
    aes_cmac_ctx ctx;
    uint8_t tag[AES_CMAC_SIZE];
    aes_cmac_init(&ctx, mac_key, 16);
    aes_cmac_update(&ctx, iv, sizeof iv);
    aes_cmac_update(&ctx, cipher, cipher_len);
    aes_cmac_final(&ctx, tag);

    printf("\n3. AES-CMAC over IV and ciphertext (RFC 4493)\n");
    print_hex("MAC key", mac_key, 16);
    print_hex("tag", tag, sizeof tag);
    uint8_t *signed_data = malloc(16 + cipher_len);
    if (signed_data == NULL)
        return 1;
    memcpy(signed_data, iv, 16);
    memcpy(signed_data + 16, cipher, cipher_len);
    const int valid = aes_cmac_verify(mac_key, 16, signed_data, 16 + cipher_len, tag, sizeof tag);
    signed_data[16 + cipher_len / 2] ^= 0x01;
    const int forged = aes_cmac_verify(mac_key, 16, signed_data, 16 + cipher_len, tag, sizeof tag);
    printf("  %-12s%s\n", "verify", valid ? "valid" : "INVALID");
    printf("  %-12s%s\n", "tampered", forged ? "ACCEPTED" : "rejected (one ciphertext bit flipped)");
    ok &= valid && !forged;

    secure_wipe(back, cipher_len);
    free(signed_data);
    free(cipher);
    free(back);
    printf("\n%s\n", ok ? "all checks passed" : "SOME CHECKS FAILED");
    return ok ? 0 : 1;
}
