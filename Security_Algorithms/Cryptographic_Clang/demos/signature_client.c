/* SPDX-License-Identifier: MIT
 * signature_client: SHA-256 and HMAC-SHA-256 of a message, then a fresh RSA key and an
 * RSASSA-PKCS1-v1_5 / SHA-256 signature that OpenSSL can verify.
 *
 * usage: signature_client [-b BITS] [-m MESSAGE] [-o DIRECTORY] */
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
#include "../src/rsa.h"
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

static void usage(void)
{
    fputs("usage: signature_client [-b BITS] [-m MESSAGE] [-o DIRECTORY]\n"
          "  -b BITS       RSA modulus size, even, 512..8192 (default 2048)\n"
          "  -m MESSAGE    the message to hash and sign\n"
          "  -o DIRECTORY  also write public.pem, private.pem, message.txt and message.sig there\n",
          stderr);
    exit(2);
}

int main(int argc, char **argv)
{
    unsigned bits = 2048;
    const char *message = "Signed with RSASSA-PKCS1-v1_5 and SHA-256.";
    const char *out_dir = NULL;
    for (int i = 1; i < argc; i++) {
        if (i + 1 >= argc)
            usage();
        if (strcmp(argv[i], "-b") == 0) {
            char *end;
            const unsigned long value = strtoul(argv[++i], &end, 10);
            if (*end != '\0' || value < RSA_MIN_BITS || value > RSA_MAX_BITS || value % 2 != 0)
                usage();
            bits = (unsigned)value;
        } else if (strcmp(argv[i], "-m") == 0) {
            message = argv[++i];
        } else if (strcmp(argv[i], "-o") == 0) {
            out_dir = argv[++i];
        } else {
            usage();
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
    const int sig_len = rsa_sign_sha256(&key, message, len, sig, sizeof sig);
    if (sig_len < 0) {
        fprintf(stderr, "signature_client: signing failed\n");
        return 1;
    }
    printf("  signed in %.3f s\n", seconds_since(&start));
    print_hex("signature", sig, (size_t)sig_len);
    const int valid = rsa_verify_sha256(&pub, message, len, sig, (size_t)sig_len);
    char *altered = strdup(message);
    altered[0] ^= 0x20; /* change the case of the first letter */
    const int forged = rsa_verify_sha256(&pub, altered, len, sig, (size_t)sig_len);
    printf("  %-14s%s\n", "verify", valid ? "valid" : "INVALID");
    printf("  %-14s%s (\"%s\")\n", "altered text", forged ? "ACCEPTED" : "rejected", altered);
    free(altered);

    int status = valid && !forged ? 0 : 1;
    if (out_dir != NULL) {
        printf("\n4. Files for OpenSSL\n");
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
