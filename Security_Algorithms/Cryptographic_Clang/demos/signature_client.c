/* SPDX-License-Identifier: MIT
 * signature_client: SHA-256 and HMAC-SHA-256 of a message, then a fresh RSA key, an
 * RSASSA-PKCS1-v1_5 / SHA-256 signature that OpenSSL can verify, RSA-OAEP encryption of the message,
 * and textbook RSA on decimal numbers with a tiny key.
 *
 * usage: signature_client [-b BITS] [-m MESSAGE] [-o DIRECTORY] [-p] [-h] */
#define _POSIX_C_SOURCE 200809L
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>

#include "../src/hmac.h"
#include "../src/oaep.h"
#include "../src/rsa.h"
#include "../src/sign.h"
#include "../src/sha256.h"
#include "../src/util.h"

static void print_hex(const char *label, const uint8_t *data, size_t len)
{
    printf("  %-14s", label);
    for (size_t i = 0; i < len; i++) {
        if (i > 0 && i % 32 == 0)
            printf("\n  %-14s", "");
        printf("%02x", data[i]);
    }
    putchar('\n');
}

static double seconds_since(const struct timespec *start)
{
    struct timespec now;
    clock_gettime(CLOCK_MONOTONIC, &now);
    return (double)(now.tv_sec - start->tv_sec) + (double)(now.tv_nsec - start->tv_nsec) / 1e9;
}

/* writes a file readable only by its owner when `private_file` is set */
static int write_file(const char *dir, const char *name, const void *data, size_t len, int private_file)
{
    char path[4096];
    snprintf(path, sizeof path, "%s/%s", dir, name);
    const int fd = open(path, O_WRONLY | O_CREAT | O_TRUNC, private_file ? 0600 : 0644);
    if (fd < 0) {
        fprintf(stderr, "signature_client: cannot write %s: %s\n", path, strerror(errno));
        return -1;
    }
    const ssize_t written = write(fd, data, len);
    close(fd);
    if (written < 0 || (size_t)written != len)
        return -1;
    printf("  wrote %s\n", path);
    return 0;
}

static void usage(int status)
{
    fputs("usage: signature_client [-b BITS] [-m MESSAGE] [-o DIRECTORY] [-p] [-h]\n"
          "  -b BITS       RSA modulus size, even, 512..8192 (default 2048)\n"
          "  -m MESSAGE    the message to hash, sign and encrypt\n"
          "  -o DIRECTORY  also write public.pem, private.pem, message.txt and message.sig there\n"
          "  -p            print the private key (n, d, p, q and the PEM): for the demonstration only\n"
          "  -h            show this text\n",
          status == 0 ? stdout : stderr);
    exit(status);
}

/* Textbook RSA with the classic small key p = 61, q = 53, and with numbers too big for a machine word. */
static int textbook_demo(void)
{
    printf("\n5. Textbook RSA on decimal strings (teaching only: no padding, deterministic, malleable)\n");
    printf("  p = 61, q = 53, n = 3233, e = 17, d = 2753\n");
    char *cipher = NULL, *plain = NULL;
    int status = rsa_encrypt("65", "3233", "17", &cipher);
    if (status == 0)
        status = rsa_decrypt(cipher, "3233", "2753", &plain);
    if (status != 0) {
        printf("  failed: %s\n", rsa_textbook_error(status));
        return 0;
    }
    printf("  encrypt 65 -> %s, decrypt -> %s\n", cipher, plain);
    int ok = strcmp(cipher, "2790") == 0 && strcmp(plain, "65") == 0;
    free(cipher);
    free(plain);
    /* the same number twice gives the same ciphertext, and the product of two ciphertexts is the
     * ciphertext of the product: both are reasons never to use it for data */
    char *c2 = NULL, *c3 = NULL, *c6 = NULL;
    rsa_encrypt("2", "3233", "17", &c2);
    rsa_encrypt("3", "3233", "17", &c3);
    rsa_encrypt("6", "3233", "17", &c6);
    printf("  malleable: E(2) * E(3) mod n = %s * %s mod 3233 = %lu = E(6)\n", c2, c3,
           strtoul(c2, NULL, 10) * strtoul(c3, NULL, 10) % 3233);
    ok &= strtoul(c2, NULL, 10) * strtoul(c3, NULL, 10) % 3233 == strtoul(c6, NULL, 10);
    free(c2);
    free(c3);
    free(c6);
    char *refused = NULL;
    printf("  validation: message 5000 with n = 3233 -> %s\n", rsa_textbook_error(rsa_encrypt("5000", "3233", "17", &refused)));
    return ok;
}

int main(int argc, char **argv)
{
    unsigned bits = 2048;
    const char *message = "Signed with RSASSA-PKCS1-v1_5 and SHA-256.";
    const char *out_dir = NULL;
    int show_private = 0;
    for (int i = 1; i < argc; i++) {
        if (strcmp(argv[i], "-h") == 0 || strcmp(argv[i], "--help") == 0) {
            usage(0);
        } else if (strcmp(argv[i], "-p") == 0) {
            show_private = 1;
        } else if (i + 1 >= argc) {
            usage(2);
        } else if (strcmp(argv[i], "-b") == 0) {
            char *end;
            const unsigned long value = strtoul(argv[++i], &end, 10);
            if (*end != '\0' || value < RSA_MIN_BITS || value > RSA_MAX_BITS || value % 2 != 0)
                usage(2);
            bits = (unsigned)value;
        } else if (strcmp(argv[i], "-m") == 0) {
            message = argv[++i];
        } else if (strcmp(argv[i], "-o") == 0) {
            out_dir = argv[++i];
        } else {
            usage(2);
        }
    }
    const size_t len = strlen(message);

    uint8_t digest[SHA256_DIGEST_SIZE], tag[HMAC_SHA256_SIZE];
    const char *hmac_key = "demonstration key";
    sha256(message, len, digest);
    hmac_sha256(hmac_key, strlen(hmac_key), message, len, tag);
    printf("1. Hashing\n  %-14s\"%s\"\n", "message", message);
    print_hex("SHA-256", digest, sizeof digest);
    printf("  %-14s\"%s\"\n", "HMAC key", hmac_key);
    print_hex("HMAC-SHA-256", tag, sizeof tag);

    printf("\n2. RSA key generation (%u bits, e = %u)\n", bits, RSA_PUBLIC_EXPONENT);
    fflush(stdout);
    struct timespec start;
    clock_gettime(CLOCK_MONOTONIC, &start);
    rsa_private_key key;
    rsa_public_key pub;
    rsa_private_init(&key);
    rsa_public_init(&pub);
    if (rsa_generate(&key, bits) != 0) {
        fprintf(stderr, "signature_client: key generation failed (cannot read /dev/urandom?)\n");
        return 1;
    }
    rsa_public_from_private(&pub, &key);
    printf("  found two %u-bit primes in %.2f s\n", bits / 2, seconds_since(&start));
    char *n_hex = bi_to_hex(&key.n);
    printf("  %-14s%s\n", "n (hex)", n_hex);
    free(n_hex);
    char *public_pem = rsa_public_key_pem(&pub);
    printf("%s", public_pem);

    printf("\n3. Signature (RSASSA-PKCS1-v1_5, SHA-256)\n");
    uint8_t sig[RSA_MAX_BYTES];
    clock_gettime(CLOCK_MONOTONIC, &start);
    const int sig_len = sign(&key, message, len, sig, sizeof sig);
    if (sig_len < 0) {
        fprintf(stderr, "signature_client: signing failed\n");
        return 1;
    }
    printf("  signed in %.3f s\n", seconds_since(&start));
    print_hex("signature", sig, (size_t)sig_len);
    const int valid = verify(&pub, message, len, sig, (size_t)sig_len);
    char *altered = strdup(message);
    altered[0] ^= 0x20; /* change the case of the first letter */
    const int forged = verify(&pub, altered, len, sig, (size_t)sig_len);
    printf("  %-14s%s\n", "verify", valid ? "valid" : "INVALID");
    printf("  %-14s%s (\"%s\")\n", "altered text", forged ? "ACCEPTED" : "rejected", altered);
    free(altered);

    int status = valid && !forged ? 0 : 1;

    printf("\n4. Encryption (RSAES-OAEP, SHA-256, MGF1-SHA-256)\n");
    const size_t max_message = rsa_oaep_max_message(&pub);
    if (len > max_message) {
        printf("  the message has %zu bytes, a %u-bit key encrypts at most %zu: skipped\n", len, bits, max_message);
    } else {
        uint8_t cipher[RSA_MAX_BYTES], first[RSA_MAX_BYTES], back[RSA_MAX_BYTES];
        const int cipher_len = rsa_oaep_encrypt(&pub, (const uint8_t *)message, len, NULL, 0, cipher, sizeof cipher);
        const int again = rsa_oaep_encrypt(&pub, (const uint8_t *)message, len, NULL, 0, first, sizeof first);
        const int back_len = cipher_len > 0 ? rsa_oaep_decrypt(&key, cipher, (size_t)cipher_len, NULL, 0, back, sizeof back) : -1;
        print_hex("ciphertext", cipher, cipher_len > 0 ? (size_t)cipher_len : 0);
        const int round_trip = back_len == (int)len && memcmp(back, message, len) == 0;
        printf("  %-14s%s\n", "decrypted", round_trip ? "equal to the message" : "MISMATCH");
        printf("  %-14s%s\n", "second run", again > 0 && cipher_len == again && memcmp(cipher, first, (size_t)cipher_len) != 0
                                              ? "a different ciphertext: the padding is random"
                                              : "SAME CIPHERTEXT");
        if (cipher_len > 0)
            cipher[cipher_len / 2] ^= 0x01;
        printf("  %-14s%s\n", "tampered", cipher_len > 0 && rsa_oaep_decrypt(&key, cipher, (size_t)cipher_len, NULL, 0, back, sizeof back) < 0
                                             ? "rejected (one ciphertext bit flipped)"
                                             : "ACCEPTED");
        status |= !round_trip;
    }
    status |= !textbook_demo();

    if (show_private) {
        printf("\n6. The private key (shown because -p was given; keep real keys secret)\n");
        const struct {
            const char *name;
            const bigint *value;
        } parts[] = {{"n", &key.n}, {"e", &key.e}, {"d", &key.d}, {"p", &key.p}, {"q", &key.q}};
        for (size_t i = 0; i < sizeof parts / sizeof parts[0]; i++) {
            char *hex = bi_to_hex(parts[i].value);
            printf("  %s = %s\n", parts[i].name, hex);
            secure_wipe(hex, strlen(hex));
            free(hex);
        }
        char *private_text = rsa_private_key_pem(&key);
        if (private_text != NULL) {
            printf("%s", private_text);
            secure_wipe(private_text, strlen(private_text));
            free(private_text);
        }
    }

    if (out_dir != NULL) {
        printf("\n7. Files for OpenSSL\n");
        char *private_pem = rsa_private_key_pem(&key);
        if (mkdir(out_dir, 0700) != 0 && errno != EEXIST) {
            fprintf(stderr, "signature_client: cannot create %s: %s\n", out_dir, strerror(errno));
            status = 1;
        } else if (write_file(out_dir, "public.pem", public_pem, strlen(public_pem), 0) != 0 ||
                   write_file(out_dir, "private.pem", private_pem, strlen(private_pem), 1) != 0 ||
                   write_file(out_dir, "message.txt", message, len, 0) != 0 ||
                   write_file(out_dir, "message.sig", sig, (size_t)sig_len, 0) != 0) {
            status = 1;
        } else {
            printf("  check: openssl dgst -sha256 -verify %s/public.pem -signature %s/message.sig %s/message.txt\n",
                   out_dir, out_dir, out_dir);
        }
        if (private_pem != NULL) {
            secure_wipe(private_pem, strlen(private_pem));
            free(private_pem);
        }
    }
    free(public_pem);
    rsa_private_free(&key);
    rsa_public_free(&pub);
    return status;
}
