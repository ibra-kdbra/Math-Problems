#include "rsa.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include <openssl/crypto.h>
#include <openssl/err.h>
#include <openssl/evp.h>
#include <openssl/rsa.h>
#include <openssl/x509.h>

#include "../bench.h"

#define OAEP_OVERHEAD (2 * 32 + 2)   /* 2 * SHA-256 output + 2 */

enum { OP_KEYGEN, OP_MESSAGES };      /* then encrypt/decrypt for each message */
#define SERIES_COUNT (OP_MESSAGES + 2 * BENCH_MESSAGE_COUNT)

#define FAIL(...) do { fprintf(stderr, "%s: ", name); fprintf(stderr, __VA_ARGS__); fputc('\n', stderr); \
                       bench_print_openssl_errors(); failed = 1; goto done; } while (0)

/* An encryption or decryption context for RSA-OAEP with SHA-256 and MGF1-SHA-256. */
static EVP_PKEY_CTX *oaep_context(EVP_PKEY *key, int encrypt) {
    EVP_PKEY_CTX *ctx = EVP_PKEY_CTX_new_from_pkey(NULL, key, NULL);
    if (ctx == NULL || (encrypt ? EVP_PKEY_encrypt_init(ctx) : EVP_PKEY_decrypt_init(ctx)) != 1 ||
        EVP_PKEY_CTX_set_rsa_padding(ctx, RSA_PKCS1_OAEP_PADDING) != 1 ||
        EVP_PKEY_CTX_set_rsa_oaep_md(ctx, EVP_sha256()) != 1 ||
        EVP_PKEY_CTX_set_rsa_mgf1_md(ctx, EVP_sha256()) != 1) {
        EVP_PKEY_CTX_free(ctx);
        return NULL;
    }
    return ctx;
}

static int run_key_size(unsigned int bits, const bench_options *options, FILE *csv, const char *library) {
    char name[32];
    snprintf(name, sizeof name, "RSA-%u", bits);

    const size_t modulus_len = (bits + 7) / 8;
    unsigned char *ciphertext = malloc(modulus_len);
    unsigned char *plaintext = malloc(modulus_len);
    EVP_PKEY *key = NULL;
    EVP_PKEY_CTX *enc = NULL, *dec = NULL;
    size_t public_der = 0, private_der = 0;
    int failed = 0;

    bench_series series[SERIES_COUNT];
    bench_series_init(&series[OP_KEYGEN], "keygen", 0, options->iterations);
    for (int m = 0; m < BENCH_MESSAGE_COUNT; m++) {
        bench_series_init(&series[OP_MESSAGES + 2 * m], "encrypt", bench_messages[m].len, options->iterations);
        bench_series_init(&series[OP_MESSAGES + 2 * m + 1], "decrypt", bench_messages[m].len, options->iterations);
    }
    if (ciphertext == NULL || plaintext == NULL)
        FAIL("out of memory");

    for (int m = 0; m < BENCH_MESSAGE_COUNT; m++)
        if (bench_messages[m].len + OAEP_OVERHEAD > modulus_len)
            printf("%s: the %s message (%zu bytes) is longer than RSA-OAEP allows (%zu bytes), skipped\n", name,
                   bench_messages[m].name, bench_messages[m].len, modulus_len - OAEP_OVERHEAD);

    for (int rep = 0; rep < options->warmup + options->iterations; rep++) {
        const int measured = rep >= options->warmup;
        double t0, t1;

        EVP_PKEY_CTX_free(enc);
        EVP_PKEY_CTX_free(dec);
        EVP_PKEY_free(key);
        enc = dec = NULL;

        t0 = bench_now();
        key = EVP_PKEY_Q_keygen(NULL, NULL, "RSA", (size_t) bits);
        t1 = bench_now();
        if (key == NULL)
            FAIL("key generation failed");
        if (measured)
            series[OP_KEYGEN].samples[series[OP_KEYGEN].count++] = t1 - t0;
        if ((enc = oaep_context(key, 1)) == NULL || (dec = oaep_context(key, 0)) == NULL)
            FAIL("cannot set up RSA-OAEP");
        public_der = (size_t) i2d_PUBKEY(key, NULL);
        private_der = (size_t) i2d_PrivateKey(key, NULL);

        for (int m = 0; m < BENCH_MESSAGE_COUNT; m++) {
            const bench_message *msg = &bench_messages[m];
            size_t ciphertext_len = modulus_len, plaintext_len = modulus_len;
            if (msg->len + OAEP_OVERHEAD > modulus_len)
                continue;

            t0 = bench_now();
            const int encrypted = EVP_PKEY_encrypt(enc, ciphertext, &ciphertext_len, msg->data, msg->len);
            t1 = bench_now();
            if (encrypted != 1)
                FAIL("encrypting the %s message failed", msg->name);
            if (measured)
                series[OP_MESSAGES + 2 * m].samples[series[OP_MESSAGES + 2 * m].count++] = t1 - t0;

            t0 = bench_now();
            const int decrypted = EVP_PKEY_decrypt(dec, plaintext, &plaintext_len, ciphertext, ciphertext_len);
            t1 = bench_now();
            if (decrypted != 1)
                FAIL("decrypting the %s message failed", msg->name);
            if (measured)
                series[OP_MESSAGES + 2 * m + 1].samples[series[OP_MESSAGES + 2 * m + 1].count++] = t1 - t0;

            if (options->inject_fault)
                plaintext[0] ^= 1;
            if (plaintext_len != msg->len || memcmp(plaintext, msg->data, msg->len) != 0)
                FAIL("decryption did not return the %s message", msg->name);

            /* a modified ciphertext must be rejected by the OAEP decoding */
            ciphertext[ciphertext_len / 2] ^= 0x01;
            plaintext_len = modulus_len;
            if (EVP_PKEY_decrypt(dec, plaintext, &plaintext_len, ciphertext, ciphertext_len) == 1)
                FAIL("a modified ciphertext of the %s message was accepted", msg->name);
            ERR_clear_error();
        }
    }

    {
        const bench_sizes sizes = {public_der, private_der, modulus_len};
        bench_report(csv, "RSA", name, library, &sizes, series, SERIES_COUNT);
    }

done:
    for (int s = 0; s < SERIES_COUNT; s++)
        bench_series_free(&series[s]);
    EVP_PKEY_CTX_free(enc);
    EVP_PKEY_CTX_free(dec);
    EVP_PKEY_free(key);
    if (plaintext != NULL)
        OPENSSL_clear_free(plaintext, modulus_len);
    free(ciphertext);
    return failed;
}

int rsa_benchmark_main(int argc, char **argv, const char *default_output, const unsigned int *key_bits,
                       size_t key_count) {
    bench_options options;
    const int parsed = bench_parse_args(argc, argv, default_output, &options);
    if (parsed != 0)
        return parsed > 0 ? 0 : 2;

    const char *library = OpenSSL_version(OPENSSL_VERSION);
    printf("%s; %d iterations after %d warm-up\n", library, options.iterations, options.warmup);

    FILE *csv = bench_csv_open(options.output);
    if (csv == NULL)
        return 2;
    int status = 0;
    for (size_t i = 0; i < key_count; i++)
        if (run_key_size(key_bits[i], &options, csv, library) != 0)
            status = 1;
    if (bench_csv_close(csv, options.output) != 0 && status == 0)
        status = 2;
    return status;
}
