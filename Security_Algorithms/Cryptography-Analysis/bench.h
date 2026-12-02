#ifndef CRYPTOGRAPHY_ANALYSIS_BENCH_H
#define CRYPTOGRAPHY_ANALYSIS_BENCH_H

#include <stddef.h>
#include <stdio.h>

/*
 * Shared benchmark harness. Every benchmark program uses the same protocol:
 *   - `warmup` unmeasured repetitions, then `iterations` measured repetitions of the whole sequence
 *     of operations (for example key generation, encapsulation, decapsulation, encryption, decryption);
 *   - each operation is timed on its own with the monotonic wall clock (clock_gettime(CLOCK_MONOTONIC));
 *   - the CSV reports the median, 95th percentile, mean and minimum per operation, in microseconds;
 *   - every repetition checks the results (shared secrets agree, decryption returns the message,
 *     signatures verify, and modified ciphertexts or messages are rejected); any failed check makes
 *     the program exit with status 1.
 */

#define BENCH_DEFAULT_ITERATIONS 100
#define BENCH_DEFAULT_WARMUP 5

typedef struct {
    int iterations;        /* measured repetitions (-n) */
    int warmup;            /* unmeasured repetitions before them (-w) */
    const char *output;    /* CSV file (-o) */
    int inject_fault;      /* --inject-fault: corrupt one checked value to prove the checks work */
} bench_options;

/* Parses -n, -w, -o, --inject-fault and -h. Returns 0 to go on, 1 if the program should exit
   successfully (help was printed) and -1 on a usage error (a message was printed). */
int bench_parse_args(int argc, char **argv, const char *default_output, bench_options *options);

/* Current monotonic time in seconds. */
double bench_now(void);

/* Samples of one operation of one algorithm. */
typedef struct {
    const char *operation;   /* e.g. "keygen", "sign" */
    size_t message_len;      /* bytes processed, 0 when the operation takes no message */
    double *samples;         /* seconds, one per measured repetition */
    int count;
} bench_series;

/* Sizes reported with every row of an algorithm (0 when not applicable). */
typedef struct {
    size_t public_key;
    size_t secret_key;
    size_t output;           /* KEM ciphertext, RSA ciphertext or (maximum) signature length */
} bench_sizes;

/* Allocates `count` sample slots; aborts if memory runs out. */
void bench_series_init(bench_series *series, const char *operation, size_t message_len, int count);
void bench_series_free(bench_series *series);

/* Opens the CSV file and writes its header; prints an error and returns NULL on failure. */
FILE *bench_csv_open(const char *path);

/* Writes one CSV row per series and prints a one-line summary of each to stdout. `library` names the
   implementation and its version, e.g. "liboqs 0.16.0". */
void bench_report(FILE *csv, const char *family, const char *algorithm, const char *library,
                  const bench_sizes *sizes, bench_series *series, int series_count);

/* Closes the CSV file; returns 0, or -1 (with a message) if writing failed. */
int bench_csv_close(FILE *csv, const char *path);

/* The messages that are encrypted or signed: 32, 230 and 766 bytes. */
typedef struct {
    const char *name;
    const unsigned char *data;
    size_t len;
} bench_message;

extern const bench_message bench_messages[3];
#define BENCH_MESSAGE_COUNT 3

/* Prints the pending OpenSSL error queue to stderr. */
void bench_print_openssl_errors(void);

#endif
