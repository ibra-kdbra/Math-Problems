#include "signature.h"

#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include <oqs/oqs.h>

#include "../bench.h"

enum { OP_KEYGEN, OP_MESSAGES };   /* then sign/verify for each message */
#define SERIES_COUNT (OP_MESSAGES + 2 * BENCH_MESSAGE_COUNT)

#define FAIL(...) do { fprintf(stderr, "%s: ", name); fprintf(stderr, __VA_ARGS__); fputc('\n', stderr); \
                       failed = 1; goto done; } while (0)

static int run_algorithm(const char *name, const bench_options *options, FILE *csv, const char *library) {
    OQS_SIG *sig = OQS_SIG_new(name);
    if (sig == NULL) {
        fprintf(stderr, "%s: OQS_SIG_new failed\n", name);
        return 1;
    }

    size_t longest = 0;
    for (int m = 0; m < BENCH_MESSAGE_COUNT; m++)
        if (bench_messages[m].len > longest)
            longest = bench_messages[m].len;

    uint8_t *public_key = malloc(sig->length_public_key);
    uint8_t *secret_key = malloc(sig->length_secret_key);
    uint8_t *signature = malloc(sig->length_signature);
    uint8_t *altered = malloc(longest);
    int failed = 0;

    bench_series series[SERIES_COUNT];
    bench_series_init(&series[OP_KEYGEN], "keygen", 0, options->iterations);
    for (int m = 0; m < BENCH_MESSAGE_COUNT; m++) {
        bench_series_init(&series[OP_MESSAGES + 2 * m], "sign", bench_messages[m].len, options->iterations);
        bench_series_init(&series[OP_MESSAGES + 2 * m + 1], "verify", bench_messages[m].len, options->iterations);
    }

    if (!public_key || !secret_key || !signature || !altered)
        FAIL("out of memory");

    for (int rep = 0; rep < options->warmup + options->iterations; rep++) {
        const int measured = rep >= options->warmup;
        double t0, t1;

        t0 = bench_now();
        if (OQS_SIG_keypair(sig, public_key, secret_key) != OQS_SUCCESS)
            FAIL("key generation failed");
        t1 = bench_now();
        if (measured)
            series[OP_KEYGEN].samples[series[OP_KEYGEN].count++] = t1 - t0;

        for (int m = 0; m < BENCH_MESSAGE_COUNT; m++) {
            const bench_message *msg = &bench_messages[m];
            size_t signature_len = 0;

            t0 = bench_now();
            if (OQS_SIG_sign(sig, signature, &signature_len, msg->data, msg->len, secret_key) != OQS_SUCCESS)
                FAIL("signing the %s message failed", msg->name);
            t1 = bench_now();
            if (measured)
                series[OP_MESSAGES + 2 * m].samples[series[OP_MESSAGES + 2 * m].count++] = t1 - t0;

            if (options->inject_fault)
                signature[0] ^= 1;

            t0 = bench_now();
            const OQS_STATUS status = OQS_SIG_verify(sig, msg->data, msg->len, signature, signature_len, public_key);
            t1 = bench_now();
            if (status != OQS_SUCCESS)
                FAIL("the signature of the %s message (%zu bytes) does not verify", msg->name, msg->len);
            if (measured)
                series[OP_MESSAGES + 2 * m + 1].samples[series[OP_MESSAGES + 2 * m + 1].count++] = t1 - t0;

            /* a modified message (last byte) and a modified signature must both be rejected */
            memcpy(altered, msg->data, msg->len);
            altered[msg->len - 1] ^= 0x01;
            if (OQS_SIG_verify(sig, altered, msg->len, signature, signature_len, public_key) == OQS_SUCCESS)
                FAIL("the signature verifies for a modified %s message", msg->name);
            signature[signature_len / 2] ^= 0x01;
            if (OQS_SIG_verify(sig, msg->data, msg->len, signature, signature_len, public_key) == OQS_SUCCESS)
                FAIL("a modified signature of the %s message verifies", msg->name);
        }
    }

    {
        const bench_sizes sizes = {sig->length_public_key, sig->length_secret_key, sig->length_signature};
        bench_report(csv, "Signature", name, library, &sizes, series, SERIES_COUNT);
    }

done:
    for (int s = 0; s < SERIES_COUNT; s++)
        bench_series_free(&series[s]);
    if (secret_key)
        OQS_MEM_secure_free(secret_key, sig->length_secret_key);
    free(public_key);
    free(signature);
    free(altered);
    OQS_SIG_free(sig);
    return failed;
}

int signature_benchmark_main(int argc, char **argv, const char *default_output, const char *const *algorithms,
                             size_t algorithm_count) {
    bench_options options;
    const int parsed = bench_parse_args(argc, argv, default_output, &options);
    if (parsed != 0)
        return parsed > 0 ? 0 : 2;

    char library[64];
    snprintf(library, sizeof library, "liboqs %s", OQS_version());
    printf("%s; %d iterations after %d warm-up\n", library, options.iterations, options.warmup);

    OQS_init();
    FILE *csv = bench_csv_open(options.output);
    if (csv == NULL)
        return 2;

    int status = 0, ran = 0;
    for (size_t i = 0; i < algorithm_count; i++) {
        if (!OQS_SIG_alg_is_enabled(algorithms[i])) {
            printf("%s: not enabled in this liboqs build, skipped\n", algorithms[i]);
            continue;
        }
        ran++;
        if (run_algorithm(algorithms[i], &options, csv, library) != 0)
            status = 1;
    }
    if (ran == 0) {
        fprintf(stderr, "none of the algorithms is enabled in this liboqs build\n");
        status = 1;
    }

    if (bench_csv_close(csv, options.output) != 0 && status == 0)
        status = 2;
    OQS_destroy();
    return status;
}
