/*
 * ECDSA benchmark with the OpenSSL 3 EVP API: keygen (EVP_PKEY_Q_keygen) on the NIST curves, then sign and
 * verify each of the three messages with the hash that matches the curve's strength (SHA-224 for P-224,
 * SHA-256 for P-256, SHA-384 for P-384, SHA-512 for P-521). Each repetition checks that the signature
 * verifies and that a modified message and a modified signature are both rejected.
 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include <openssl/crypto.h>
#include <openssl/err.h>
#include <openssl/evp.h>
#include <openssl/x509.h>

#include "../bench.h"

typedef struct {
    const char *curve;    /* OpenSSL group name */
    const char *digest;
} ecdsa_variant;

static const ecdsa_variant variants[] = {
    {"P-224", "SHA224"},
    {"P-256", "SHA256"},
    {"P-384", "SHA384"},
    {"P-521", "SHA512"},
};

enum { OP_KEYGEN, OP_MESSAGES };   /* then sign/verify for each message */
#define SERIES_COUNT (OP_MESSAGES + 2 * BENCH_MESSAGE_COUNT)

#define FAIL(...) do { fprintf(stderr, "%s: ", name); fprintf(stderr, __VA_ARGS__); fputc('\n', stderr); \
                       bench_print_openssl_errors(); failed = 1; goto done; } while (0)

/* DigestSign or DigestVerify in one call; returns 1 on success (for verify: valid signature). */
static int ecdsa_sign(EVP_PKEY *key, const char *digest, const unsigned char *message, size_t len,
                      unsigned char *signature, size_t *signature_len) {
    EVP_MD_CTX *ctx = EVP_MD_CTX_new();
    const int ok = ctx != NULL && EVP_DigestSignInit_ex(ctx, NULL, digest, NULL, NULL, key, NULL) == 1 &&
                   EVP_DigestSign(ctx, signature, signature_len, message, len) == 1;
    EVP_MD_CTX_free(ctx);
    return ok;
}

static int ecdsa_verify(EVP_PKEY *key, const char *digest, const unsigned char *message, size_t len,
                        const unsigned char *signature, size_t signature_len) {
    EVP_MD_CTX *ctx = EVP_MD_CTX_new();
    const int ok = ctx != NULL && EVP_DigestVerifyInit_ex(ctx, NULL, digest, NULL, NULL, key, NULL) == 1 &&
                   EVP_DigestVerify(ctx, signature, signature_len, message, len) == 1;
    EVP_MD_CTX_free(ctx);
    ERR_clear_error();   /* a rejected signature leaves an error on the queue */
    return ok;
}

static int run_variant(const ecdsa_variant *variant, const bench_options *options, FILE *csv, const char *library) {
    char name[48];
    snprintf(name, sizeof name, "ECDSA-%s-%s", variant->curve, variant->digest);

    unsigned char altered[1024];
    unsigned char *signature = NULL;
    size_t max_signature = 0, public_der = 0, private_der = 0;
    EVP_PKEY *key = NULL;
    int failed = 0;

    bench_series series[SERIES_COUNT];
    bench_series_init(&series[OP_KEYGEN], "keygen", 0, options->iterations);
    for (int m = 0; m < BENCH_MESSAGE_COUNT; m++) {
        bench_series_init(&series[OP_MESSAGES + 2 * m], "sign", bench_messages[m].len, options->iterations);
        bench_series_init(&series[OP_MESSAGES + 2 * m + 1], "verify", bench_messages[m].len, options->iterations);
    }

    for (int rep = 0; rep < options->warmup + options->iterations; rep++) {
        const int measured = rep >= options->warmup;
        double t0, t1;

        EVP_PKEY_free(key);
        t0 = bench_now();
        key = EVP_PKEY_Q_keygen(NULL, NULL, "EC", variant->curve);
        t1 = bench_now();
        if (key == NULL)
            FAIL("key generation failed");
        if (measured)
            series[OP_KEYGEN].samples[series[OP_KEYGEN].count++] = t1 - t0;

        if (signature == NULL) {
            max_signature = (size_t) EVP_PKEY_get_size(key);
            public_der = (size_t) i2d_PUBKEY(key, NULL);
            private_der = (size_t) i2d_PrivateKey(key, NULL);
            if ((signature = malloc(max_signature)) == NULL)
                FAIL("out of memory");
        }

        for (int m = 0; m < BENCH_MESSAGE_COUNT; m++) {
            const bench_message *msg = &bench_messages[m];
            size_t signature_len = max_signature;

            t0 = bench_now();
            const int signed_ok = ecdsa_sign(key, variant->digest, msg->data, msg->len, signature, &signature_len);
            t1 = bench_now();
            if (!signed_ok)
                FAIL("signing the %s message failed", msg->name);
            if (measured)
                series[OP_MESSAGES + 2 * m].samples[series[OP_MESSAGES + 2 * m].count++] = t1 - t0;

            if (options->inject_fault)
                signature[signature_len - 1] ^= 1;

            t0 = bench_now();
            const int valid = ecdsa_verify(key, variant->digest, msg->data, msg->len, signature, signature_len);
            t1 = bench_now();
            if (!valid)
                FAIL("the signature of the %s message does not verify", msg->name);
            if (measured)
                series[OP_MESSAGES + 2 * m + 1].samples[series[OP_MESSAGES + 2 * m + 1].count++] = t1 - t0;

            /* a modified message and a modified signature must both be rejected */
            memcpy(altered, msg->data, msg->len);
            altered[msg->len - 1] ^= 0x01;
            if (ecdsa_verify(key, variant->digest, altered, msg->len, signature, signature_len))
                FAIL("the signature verifies for a modified %s message", msg->name);
            signature[signature_len - 2] ^= 0x01;
            if (ecdsa_verify(key, variant->digest, msg->data, msg->len, signature, signature_len))
                FAIL("a modified signature of the %s message verifies", msg->name);
        }
    }

    {
        const bench_sizes sizes = {public_der, private_der, max_signature};
        bench_report(csv, "ECDSA", name, library, &sizes, series, SERIES_COUNT);
    }

done:
    for (int s = 0; s < SERIES_COUNT; s++)
        bench_series_free(&series[s]);
    EVP_PKEY_free(key);
    free(signature);
    return failed;
}

int main(int argc, char **argv) {
    bench_options options;
    const int parsed = bench_parse_args(argc, argv, "ECC.csv", &options);
    if (parsed != 0)
        return parsed > 0 ? 0 : 2;

    const char *library = OpenSSL_version(OPENSSL_VERSION);
    printf("%s; %d iterations after %d warm-up\n", library, options.iterations, options.warmup);

    FILE *csv = bench_csv_open(options.output);
    if (csv == NULL)
        return 2;
    int status = 0;
    for (size_t i = 0; i < sizeof variants / sizeof variants[0]; i++)
        if (run_variant(&variants[i], &options, csv, library) != 0)
            status = 1;
    if (bench_csv_close(csv, options.output) != 0 && status == 0)
        status = 2;
    return status;
}
