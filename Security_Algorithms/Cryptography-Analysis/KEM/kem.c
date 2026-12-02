#include "kem.h"

#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include <oqs/oqs.h>
#include <openssl/core_names.h>
#include <openssl/crypto.h>
#include <openssl/evp.h>
#include <openssl/kdf.h>
#include <openssl/params.h>
#include <openssl/rand.h>

#include "../bench.h"

#define DEM_KEY_LEN 32
#define DEM_NONCE_LEN 12
#define DEM_TAG_LEN 16
#define DEM_OVERHEAD (DEM_NONCE_LEN + DEM_TAG_LEN)

static const char DEM_INFO[] = "Cryptography-Analysis KEM-DEM AES-256-GCM";

/* HKDF-SHA256 (RFC 5869) from the KEM shared secret to the AES-256 key. */
static int derive_key(EVP_KDF *hkdf, const uint8_t *secret, size_t secret_len, uint8_t key[DEM_KEY_LEN]) {
    EVP_KDF_CTX *ctx = EVP_KDF_CTX_new(hkdf);
    OSSL_PARAM params[4];
    params[0] = OSSL_PARAM_construct_utf8_string(OSSL_KDF_PARAM_DIGEST, (char *) "SHA256", 0);
    params[1] = OSSL_PARAM_construct_octet_string(OSSL_KDF_PARAM_KEY, (void *) secret, secret_len);
    params[2] = OSSL_PARAM_construct_octet_string(OSSL_KDF_PARAM_INFO, (void *) DEM_INFO, sizeof DEM_INFO - 1);
    params[3] = OSSL_PARAM_construct_end();
    const int ok = ctx != NULL && EVP_KDF_derive(ctx, key, DEM_KEY_LEN, params) == 1;
    EVP_KDF_CTX_free(ctx);
    return ok;
}

/* out = nonce || AES-256-GCM ciphertext || tag; returns 1 on success. */
static int dem_encrypt(EVP_KDF *hkdf, const uint8_t *secret, size_t secret_len, const uint8_t *message,
                       size_t message_len, uint8_t *out, size_t *out_len) {
    uint8_t key[DEM_KEY_LEN];
    EVP_CIPHER_CTX *ctx = NULL;
    int len = 0, final_len = 0, ok = 0;

    if (derive_key(hkdf, secret, secret_len, key) && RAND_bytes(out, DEM_NONCE_LEN) == 1 &&
        (ctx = EVP_CIPHER_CTX_new()) != NULL &&
        EVP_EncryptInit_ex(ctx, EVP_aes_256_gcm(), NULL, key, out) == 1 &&
        EVP_EncryptUpdate(ctx, out + DEM_NONCE_LEN, &len, message, (int) message_len) == 1 &&
        EVP_EncryptFinal_ex(ctx, out + DEM_NONCE_LEN + len, &final_len) == 1 &&
        EVP_CIPHER_CTX_ctrl(ctx, EVP_CTRL_GCM_GET_TAG, DEM_TAG_LEN, out + DEM_NONCE_LEN + len + final_len) == 1) {
        *out_len = (size_t) (DEM_NONCE_LEN + len + final_len + DEM_TAG_LEN);
        ok = 1;
    }
    OPENSSL_cleanse(key, sizeof key);
    EVP_CIPHER_CTX_free(ctx);
    return ok;
}

/* Reverses dem_encrypt; returns 1 only if the tag is valid. */
static int dem_decrypt(EVP_KDF *hkdf, const uint8_t *secret, size_t secret_len, const uint8_t *in, size_t in_len,
                       uint8_t *message, size_t *message_len) {
    uint8_t key[DEM_KEY_LEN];
    EVP_CIPHER_CTX *ctx = NULL;
    int len = 0, final_len = 0, ok = 0;

    if (in_len < DEM_OVERHEAD)
        return 0;
    const int body_len = (int) (in_len - DEM_OVERHEAD);
    if (derive_key(hkdf, secret, secret_len, key) && (ctx = EVP_CIPHER_CTX_new()) != NULL &&
        EVP_DecryptInit_ex(ctx, EVP_aes_256_gcm(), NULL, key, in) == 1 &&
        EVP_DecryptUpdate(ctx, message, &len, in + DEM_NONCE_LEN, body_len) == 1 &&
        EVP_CIPHER_CTX_ctrl(ctx, EVP_CTRL_GCM_SET_TAG, DEM_TAG_LEN, (void *) (in + DEM_NONCE_LEN + body_len)) == 1 &&
        EVP_DecryptFinal_ex(ctx, message + len, &final_len) == 1) {
        *message_len = (size_t) (len + final_len);
        ok = 1;
    }
    OPENSSL_cleanse(key, sizeof key);
    EVP_CIPHER_CTX_free(ctx);
    return ok;
}

enum { OP_KEYGEN, OP_ENCAPS, OP_DECAPS, OP_DEM };   /* then encrypt/decrypt for each message */
#define SERIES_COUNT (OP_DEM + 2 * BENCH_MESSAGE_COUNT)

#define FAIL(...) do { fprintf(stderr, "%s: ", name); fprintf(stderr, __VA_ARGS__); fputc('\n', stderr); \
                       bench_print_openssl_errors(); failed = 1; goto done; } while (0)

static int run_algorithm(const char *name, const bench_options *options, EVP_KDF *hkdf, FILE *csv,
                         const char *library) {
    OQS_KEM *kem = OQS_KEM_new(name);
    if (kem == NULL) {
        fprintf(stderr, "%s: OQS_KEM_new failed\n", name);
        return 1;
    }

    size_t longest = 0;
    for (int m = 0; m < BENCH_MESSAGE_COUNT; m++)
        if (bench_messages[m].len > longest)
            longest = bench_messages[m].len;

    uint8_t *public_key = malloc(kem->length_public_key);
    uint8_t *secret_key = malloc(kem->length_secret_key);
    uint8_t *ciphertext = malloc(kem->length_ciphertext);
    uint8_t *secret_encaps = malloc(kem->length_shared_secret);
    uint8_t *secret_decaps = malloc(kem->length_shared_secret);
    uint8_t *sealed = malloc(longest + DEM_OVERHEAD);
    uint8_t *opened = malloc(longest + DEM_OVERHEAD);
    int failed = 0;

    bench_series series[SERIES_COUNT];
    bench_series_init(&series[OP_KEYGEN], "keygen", 0, options->iterations);
    bench_series_init(&series[OP_ENCAPS], "encaps", 0, options->iterations);
    bench_series_init(&series[OP_DECAPS], "decaps", 0, options->iterations);
    for (int m = 0; m < BENCH_MESSAGE_COUNT; m++) {
        bench_series_init(&series[OP_DEM + 2 * m], "dem_encrypt", bench_messages[m].len, options->iterations);
        bench_series_init(&series[OP_DEM + 2 * m + 1], "dem_decrypt", bench_messages[m].len, options->iterations);
    }

    if (!public_key || !secret_key || !ciphertext || !secret_encaps || !secret_decaps || !sealed || !opened)
        FAIL("out of memory");

    for (int rep = 0; rep < options->warmup + options->iterations; rep++) {
        const int measured = rep >= options->warmup;
        double t0, t1;

        t0 = bench_now();
        if (OQS_KEM_keypair(kem, public_key, secret_key) != OQS_SUCCESS)
            FAIL("key generation failed");
        t1 = bench_now();
        if (measured)
            series[OP_KEYGEN].samples[series[OP_KEYGEN].count++] = t1 - t0;

        t0 = bench_now();
        if (OQS_KEM_encaps(kem, ciphertext, secret_encaps, public_key) != OQS_SUCCESS)
            FAIL("encapsulation failed");
        t1 = bench_now();
        if (measured)
            series[OP_ENCAPS].samples[series[OP_ENCAPS].count++] = t1 - t0;

        t0 = bench_now();
        if (OQS_KEM_decaps(kem, secret_decaps, ciphertext, secret_key) != OQS_SUCCESS)
            FAIL("decapsulation failed");
        t1 = bench_now();
        if (measured)
            series[OP_DECAPS].samples[series[OP_DECAPS].count++] = t1 - t0;

        if (options->inject_fault)
            secret_decaps[0] ^= 1;
        if (memcmp(secret_encaps, secret_decaps, kem->length_shared_secret) != 0)
            FAIL("the encapsulated and decapsulated shared secrets differ");

        for (int m = 0; m < BENCH_MESSAGE_COUNT; m++) {
            const bench_message *msg = &bench_messages[m];
            size_t sealed_len = 0, opened_len = 0;

            t0 = bench_now();
            if (!dem_encrypt(hkdf, secret_encaps, kem->length_shared_secret, msg->data, msg->len, sealed, &sealed_len))
                FAIL("AES-256-GCM encryption of the %s message failed", msg->name);
            t1 = bench_now();
            if (measured)
                series[OP_DEM + 2 * m].samples[series[OP_DEM + 2 * m].count++] = t1 - t0;

            t0 = bench_now();
            if (!dem_decrypt(hkdf, secret_decaps, kem->length_shared_secret, sealed, sealed_len, opened, &opened_len))
                FAIL("AES-256-GCM decryption of the %s message failed", msg->name);
            t1 = bench_now();
            if (measured)
                series[OP_DEM + 2 * m + 1].samples[series[OP_DEM + 2 * m + 1].count++] = t1 - t0;

            if (opened_len != msg->len || memcmp(opened, msg->data, msg->len) != 0)
                FAIL("decryption did not return the %s message (%zu of %zu bytes)", msg->name, opened_len, msg->len);

            /* a ciphertext with one modified byte must be rejected */
            sealed[DEM_NONCE_LEN + msg->len / 2] ^= 0x01;
            if (dem_decrypt(hkdf, secret_decaps, kem->length_shared_secret, sealed, sealed_len, opened, &opened_len))
                FAIL("a modified ciphertext of the %s message was accepted", msg->name);
        }
    }

    {
        const bench_sizes sizes = {kem->length_public_key, kem->length_secret_key, kem->length_ciphertext};
        bench_report(csv, "KEM", name, library, &sizes, series, SERIES_COUNT);
    }

done:
    for (int s = 0; s < SERIES_COUNT; s++)
        bench_series_free(&series[s]);
    if (secret_key)
        OQS_MEM_secure_free(secret_key, kem->length_secret_key);
    if (secret_encaps)
        OQS_MEM_secure_free(secret_encaps, kem->length_shared_secret);
    if (secret_decaps)
        OQS_MEM_secure_free(secret_decaps, kem->length_shared_secret);
    free(public_key);
    free(ciphertext);
    free(sealed);
    free(opened);
    OQS_KEM_free(kem);
    return failed;
}

int kem_benchmark_main(int argc, char **argv, const char *default_output, const char *const *algorithms,
                       size_t algorithm_count) {
    bench_options options;
    const int parsed = bench_parse_args(argc, argv, default_output, &options);
    if (parsed != 0)
        return parsed > 0 ? 0 : 2;

    char library[64];
    snprintf(library, sizeof library, "liboqs %s", OQS_version());
    printf("%s, %s; %d iterations after %d warm-up\n", library, OpenSSL_version(OPENSSL_VERSION), options.iterations,
           options.warmup);

    OQS_init();
    EVP_KDF *hkdf = EVP_KDF_fetch(NULL, "HKDF", NULL);
    if (hkdf == NULL) {
        fprintf(stderr, "OpenSSL has no HKDF implementation\n");
        bench_print_openssl_errors();
        return 2;
    }
    FILE *csv = bench_csv_open(options.output);
    if (csv == NULL) {
        EVP_KDF_free(hkdf);
        return 2;
    }

    int status = 0, ran = 0;
    for (size_t i = 0; i < algorithm_count; i++) {
        if (!OQS_KEM_alg_is_enabled(algorithms[i])) {
            printf("%s: not enabled in this liboqs build, skipped\n", algorithms[i]);
            continue;
        }
        ran++;
        if (run_algorithm(algorithms[i], &options, hkdf, csv, library) != 0)
            status = 1;
    }
    if (ran == 0) {
        fprintf(stderr, "none of the algorithms is enabled in this liboqs build\n");
        status = 1;
    }

    EVP_KDF_free(hkdf);
    if (bench_csv_close(csv, options.output) != 0 && status == 0)
        status = 2;
    OQS_destroy();
    return status;
}
