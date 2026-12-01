/* SPDX-License-Identifier: MIT
 * bench: how long the building blocks take. Run it with `make bench`; it is not part of `make test`.
 *
 * usage: bench [-t SECONDS]   minimum time spent on each measurement (default 0.5) */
#define _POSIX_C_SOURCE 200809L
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

#include "../src/aes.h"
#include "../src/bigint.h"
#include "../src/cbc.h"
#include "../src/cmac.h"
#include "../src/hmac.h"
#include "../src/rsa.h"
#include "../src/sha256.h"

static double min_seconds = 0.5;

/* CPU time of this process rather than wall-clock time, so that other programs on the machine
 * disturb the numbers less. */
static double now(void)
{
    struct timespec t;
    clock_gettime(CLOCK_PROCESS_CPUTIME_ID, &t);
    return (double)t.tv_sec + (double)t.tv_nsec / 1e9;
}

/* Runs fn repeatedly for at least min_seconds and returns the mean time of one call in seconds. */
static double measure(void (*fn)(void *), void *arg)
{
    unsigned long calls = 0;
    const double start = now();
    double elapsed;
    do {
        fn(arg);
        calls++;
        elapsed = now() - start;
    } while (elapsed < min_seconds);
    return elapsed / (double)calls;
}

static void report_time(const char *what, double seconds)
{
    if (seconds >= 1e-3)
        printf("%-44s %10.2f ms\n", what, seconds * 1e3);
    else
        printf("%-44s %10.1f us\n", what, seconds * 1e6);
}

static void report_rate(const char *what, double seconds, size_t bytes)
{
    printf("%-44s %10.1f MB/s\n", what, (double)bytes / seconds / 1e6);
}

/* --- symmetric primitives ------------------------------------------------------------------- */

#define BUFFER_SIZE (64 * 1024)
static uint8_t buffer[BUFFER_SIZE], buffer_out[BUFFER_SIZE + 16];
static const uint8_t key16[16] = {1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16};

static void run_sha256(void *arg)
{
    uint8_t digest[SHA256_DIGEST_SIZE];
    (void)arg;
    sha256(buffer, BUFFER_SIZE, digest);
}

static void run_hmac(void *arg)
{
    uint8_t tag[HMAC_SHA256_SIZE];
    (void)arg;
    hmac_sha256(key16, sizeof key16, buffer, BUFFER_SIZE, tag);
}

static const uint8_t key32[32] = {1,  2,  3,  4,  5,  6,  7,  8,  9,  10, 11, 12, 13, 14, 15, 16,
                                  17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32};

static void run_cmac(void *arg)
{
    uint8_t tag[AES_CMAC_SIZE];
    aes_cmac(key16, sizeof key16, buffer, BUFFER_SIZE, tag);
    (void)arg;
}

static void run_cmac256(void *arg)
{
    uint8_t tag[AES_CMAC_SIZE];
    aes_cmac(key32, sizeof key32, buffer, BUFFER_SIZE, tag);
    (void)arg;
}

static void run_cbc(void *arg)
{
    uint8_t iv[16] = {0};
    (void)arg;
    aes_cbc_encrypt(key16, sizeof key16, iv, buffer, BUFFER_SIZE, buffer_out);
}

static void run_cbc256(void *arg)
{
    uint8_t iv[16] = {0};
    (void)arg;
    aes_cbc_encrypt(key32, sizeof key32, iv, buffer, BUFFER_SIZE, buffer_out);
}

/* CBC decryption of the ciphertext of the last CBC encryption (BUFFER_SIZE + 16 bytes) */
static uint8_t cbc_cipher[BUFFER_SIZE + 16];

static void run_cbc_decrypt(void *arg)
{
    uint8_t iv[16] = {0};
    size_t len;
    (void)arg;
    aes_cbc_decrypt(key16, sizeof key16, iv, cbc_cipher, sizeof cbc_cipher, buffer_out, &len);
}

static void run_cbc256_decrypt(void *arg)
{
    uint8_t iv[16] = {0};
    size_t len;
    (void)arg;
    aes_cbc_decrypt(key32, sizeof key32, iv, cbc_cipher, sizeof cbc_cipher, buffer_out, &len);
}

/* the block cipher alone, one block per call and in batches */
static aes_key aes128, aes256;

static void run_block_encrypt(void *arg)
{
    const aes_key *k = arg;
    for (size_t i = 0; i < BUFFER_SIZE; i += 16)
        aes_encrypt_block(k, buffer + i, buffer_out + i);
}

static void run_block_decrypt(void *arg)
{
    const aes_key *k = arg;
    for (size_t i = 0; i < BUFFER_SIZE; i += 16)
        aes_decrypt_block(k, buffer + i, buffer_out + i);
}

static void run_blocks_encrypt(void *arg)
{
    const aes_key *k = arg;
    aes_encrypt_blocks(k, buffer, buffer_out, BUFFER_SIZE / 16);
}

static void run_blocks_decrypt(void *arg)
{
    const aes_key *k = arg;
    aes_decrypt_blocks(k, buffer, buffer_out, BUFFER_SIZE / 16);
}

/* --- big integers and RSA ------------------------------------------------------------------- */

typedef struct {
    bigint base, exp, mod, out;
} modexp_args;

static void run_modexp(void *arg)
{
    modexp_args *a = arg;
    bi_modexp(&a->out, &a->base, &a->exp, &a->mod);
}

static void run_modexp_secret(void *arg)
{
    modexp_args *a = arg;
    bi_modexp_secret(&a->out, &a->base, &a->exp, &a->mod);
}

/* an odd modulus of exactly `bits` bits and operands below it, from the system random source */
static void random_operands(modexp_args *a, unsigned bits)
{
    bi_init(&a->base);
    bi_init(&a->exp);
    bi_init(&a->mod);
    bi_init(&a->out);
    if (bi_random_bits(&a->mod, bits) != 0 || bi_random_bits(&a->base, bits - 1) != 0 ||
        bi_random_bits(&a->exp, bits) != 0) {
        fputs("bench: cannot read the system random source\n", stderr);
        exit(1);
    }
    bigint one, top;
    bi_init(&one);
    bi_init(&top);
    bi_set_u32(&one, 1);
    bi_shl(&top, &one, bits - 1);
    if (bi_bits(&a->mod) < bits)
        bi_add(&a->mod, &a->mod, &top);
    if (!bi_is_odd(&a->mod))
        bi_add(&a->mod, &a->mod, &one);
    if (bi_bits(&a->exp) < bits)
        bi_add(&a->exp, &a->exp, &top);
    bi_free(&one);
    bi_free(&top);
}

typedef struct {
    rsa_private_key key;
    rsa_public_key pub;
    uint8_t sig[RSA_MAX_BYTES];
    int sig_len;
} rsa_args;

static void run_sign(void *arg)
{
    rsa_args *a = arg;
    a->sig_len = rsa_sign_sha256(&a->key, "benchmark", 9, a->sig, sizeof a->sig);
}

static void run_verify(void *arg)
{
    rsa_args *a = arg;
    if (!rsa_verify_sha256(&a->pub, "benchmark", 9, a->sig, (size_t)a->sig_len))
        fputs("bench: verification failed\n", stderr);
}

static void run_keygen(void *arg)
{
    rsa_args *a = arg;
    rsa_private_free(&a->key);
    rsa_private_init(&a->key);
    if (rsa_generate(&a->key, 1024) != 0)
        fputs("bench: key generation failed\n", stderr);
}

int main(int argc, char **argv)
{
    if (argc == 3 && strcmp(argv[1], "-t") == 0) {
        min_seconds = atof(argv[2]);
    } else if (argc != 1) {
        fputs("usage: bench [-t SECONDS]\n", stderr);
        return 2;
    }
    memset(buffer, 0x5a, sizeof buffer);

    puts("Hashes and MACs (64 KiB messages)");
    report_rate("SHA-256", measure(run_sha256, NULL), BUFFER_SIZE);
    report_rate("HMAC-SHA-256", measure(run_hmac, NULL), BUFFER_SIZE);
    report_rate("AES-128-CMAC", measure(run_cmac, NULL), BUFFER_SIZE);
    report_rate("AES-256-CMAC", measure(run_cmac256, NULL), BUFFER_SIZE);

    puts("\nAES block cipher (64 KiB, key set up once)");
    aes_set_key(&aes128, key16, sizeof key16);
    aes_set_key(&aes256, key32, sizeof key32);
    report_rate("AES-128 encryption, one block per call", measure(run_block_encrypt, &aes128), BUFFER_SIZE);
    report_rate("AES-128 decryption, one block per call", measure(run_block_decrypt, &aes128), BUFFER_SIZE);
    report_rate("AES-256 encryption, one block per call", measure(run_block_encrypt, &aes256), BUFFER_SIZE);
    report_rate("AES-256 decryption, one block per call", measure(run_block_decrypt, &aes256), BUFFER_SIZE);
    report_rate("AES-128 encryption, four blocks at a time", measure(run_blocks_encrypt, &aes128), BUFFER_SIZE);
    report_rate("AES-128 decryption, four blocks at a time", measure(run_blocks_decrypt, &aes128), BUFFER_SIZE);
    report_rate("AES-256 encryption, four blocks at a time", measure(run_blocks_encrypt, &aes256), BUFFER_SIZE);
    report_rate("AES-256 decryption, four blocks at a time", measure(run_blocks_decrypt, &aes256), BUFFER_SIZE);

    puts("\nAES-CBC (64 KiB)");
    report_rate("AES-128-CBC encryption", measure(run_cbc, NULL), BUFFER_SIZE);
    memcpy(cbc_cipher, buffer_out, sizeof cbc_cipher);
    report_rate("AES-128-CBC decryption", measure(run_cbc_decrypt, NULL), BUFFER_SIZE);
    report_rate("AES-256-CBC encryption", measure(run_cbc256, NULL), BUFFER_SIZE);
    memcpy(cbc_cipher, buffer_out, sizeof cbc_cipher);
    report_rate("AES-256-CBC decryption", measure(run_cbc256_decrypt, NULL), BUFFER_SIZE);

    puts("\nModular exponentiation, full-size exponent");
    for (unsigned bits = 1024; bits <= 3072; bits += 1024) {
        modexp_args a;
        char name[64];
        random_operands(&a, bits);
        snprintf(name, sizeof name, "bi_modexp, %u bits", bits);
        report_time(name, measure(run_modexp, &a));
        snprintf(name, sizeof name, "bi_modexp_secret, %u bits", bits);
        report_time(name, measure(run_modexp_secret, &a));
        bi_free(&a.base);
        bi_free(&a.exp);
        bi_free(&a.mod);
        bi_free(&a.out);
    }

    puts("\nRSA (2048-bit key)");
    rsa_args r;
    rsa_private_init(&r.key);
    rsa_public_init(&r.pub);
    if (rsa_generate(&r.key, 2048) != 0) {
        fputs("bench: key generation failed\n", stderr);
        return 1;
    }
    rsa_public_from_private(&r.pub, &r.key);
    report_time("rsa_sign_sha256", measure(run_sign, &r));
    report_time("rsa_verify_sha256", measure(run_verify, &r));
    report_time("rsa_generate, 1024 bits", measure(run_keygen, &r));
    rsa_private_free(&r.key);
    rsa_public_free(&r.pub);
    return 0;
}
