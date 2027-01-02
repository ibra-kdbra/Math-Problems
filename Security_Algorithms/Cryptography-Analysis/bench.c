#include "bench.h"

#include <fcntl.h>
#include <math.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

#include <openssl/err.h>

#define SHORT_MESSAGE "This is the message to be signed"
#define MEDIUM_MESSAGE "Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut " \
    "labore et dolore magna aliqua. Ut enim ad minim veniam quis nostrud exercitation ullamco laboris nisi ut " \
    "aliquip ex ea commodo consequat."
#define LONG_MESSAGE "Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut " \
    "labore et dolore magna aliqua. Ut enim ad minim veniam quis nostrud exercitation ullamco laboris nisi ut " \
    "aliquip ex ea commodo consequat. Duis aute irure dolor in reprehenderit in voluptate velit esse cillum " \
    "dolore eu fugiat nulla pariatur excepteur sint occaecat cupidatat non proident, sunt in culpa qui officia " \
    "deserunt mollit anim id est laborum. Lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod " \
    "tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam quis nostrud exercitation " \
    "ullamco laboris nisi ut aliquip ex ea commodo consequat. Duis aute irure dolor in reprehenderit in " \
    "voluptate velit esse cillum dolore eu fugiat nulla."

const bench_message bench_messages[BENCH_MESSAGE_COUNT] = {
    {"short", (const unsigned char *) SHORT_MESSAGE, sizeof(SHORT_MESSAGE) - 1},
    {"medium", (const unsigned char *) MEDIUM_MESSAGE, sizeof(MEDIUM_MESSAGE) - 1},
    {"long", (const unsigned char *) LONG_MESSAGE, sizeof(LONG_MESSAGE) - 1},
};

static void usage(const char *program, const char *default_output) {
    printf("usage: %s [-n iterations] [-w warmup] [-o file.csv] [--inject-fault]\n"
           "  -n N            measured repetitions per algorithm (default %d)\n"
           "  -w N            unmeasured warm-up repetitions before them (default %d)\n"
           "  -o FILE         CSV output file (default %s in the current directory)\n"
           "  --inject-fault  corrupt one checked value, so the run must fail (tests the checks)\n",
           program, BENCH_DEFAULT_ITERATIONS, BENCH_DEFAULT_WARMUP, default_output);
}

static int parse_count(const char *text, int minimum, int *value) {
    char *end = NULL;
    long parsed = strtol(text, &end, 10);
    if (end == text || *end != '\0' || parsed < minimum || parsed > 10000000)
        return -1;
    *value = (int) parsed;
    return 0;
}

int bench_parse_args(int argc, char **argv, const char *default_output, bench_options *options) {
    options->iterations = BENCH_DEFAULT_ITERATIONS;
    options->warmup = BENCH_DEFAULT_WARMUP;
    options->output = default_output;
    options->inject_fault = 0;

    for (int i = 1; i < argc; i++) {
        const char *arg = argv[i];
        if (strcmp(arg, "-h") == 0 || strcmp(arg, "--help") == 0) {
            usage(argv[0], default_output);
            return 1;
        } else if (strcmp(arg, "--inject-fault") == 0) {
            options->inject_fault = 1;
        } else if ((strcmp(arg, "-n") == 0 || strcmp(arg, "-w") == 0 || strcmp(arg, "-o") == 0) && i + 1 < argc) {
            const char *value = argv[++i];
            if (arg[1] == 'o') {
                options->output = value;
            } else if (parse_count(value, arg[1] == 'n' ? 1 : 0, arg[1] == 'n' ? &options->iterations : &options->warmup) != 0) {
                fprintf(stderr, "%s: invalid count '%s' for %s\n", argv[0], value, arg);
                return -1;
            }
        } else {
            fprintf(stderr, "%s: unknown or incomplete argument '%s'\n", argv[0], arg);
            usage(argv[0], default_output);
            return -1;
        }
    }
    return 0;
}

double bench_now(void) {
    struct timespec now;
    clock_gettime(CLOCK_MONOTONIC, &now);
    return (double) now.tv_sec + (double) now.tv_nsec * 1e-9;
}

void bench_series_init(bench_series *series, const char *operation, size_t message_len, int count) {
    series->operation = operation;
    series->message_len = message_len;
    series->count = 0;
    series->samples = calloc((size_t) (count > 0 ? count : 1), sizeof(double));
    if (series->samples == NULL) {
        fprintf(stderr, "out of memory\n");
        exit(2);
    }
}

void bench_series_free(bench_series *series) {
    free(series->samples);
    series->samples = NULL;
    series->count = 0;
}

static int compare_doubles(const void *a, const void *b) {
    const double x = *(const double *) a, y = *(const double *) b;
    return (x > y) - (x < y);
}

/* nearest-rank percentile of sorted samples */
static double percentile(const double *sorted, int count, double p) {
    int rank = (int) ceil(p / 100.0 * count);
    if (rank < 1)
        rank = 1;
    if (rank > count)
        rank = count;
    return sorted[rank - 1];
}

FILE *bench_csv_open(const char *path) {
    const int fd = open(path, O_WRONLY | O_CREAT | O_TRUNC, 0644);
    FILE *csv = fd < 0 ? NULL : fdopen(fd, "w");
    if (csv == NULL) {
        perror(path);
        if (fd >= 0)
            close(fd);
        return NULL;
    }
    fprintf(csv, "family,algorithm,operation,message_bytes,iterations,median_us,p95_us,mean_us,min_us,"
                 "public_key_bytes,secret_key_bytes,ciphertext_or_signature_bytes,library\n");
    return csv;
}

void bench_report(FILE *csv, const char *family, const char *algorithm, const char *library,
                  const bench_sizes *sizes, bench_series *series, int series_count) {
    for (int s = 0; s < series_count; s++) {
        bench_series *op = &series[s];
        if (op->count == 0)
            continue;
        double sum = 0;
        qsort(op->samples, (size_t) op->count, sizeof(double), compare_doubles);
        for (int i = 0; i < op->count; i++)
            sum += op->samples[i];
        const double median = percentile(op->samples, op->count, 50) * 1e6;
        const double p95 = percentile(op->samples, op->count, 95) * 1e6;
        const double mean = sum / op->count * 1e6;
        const double minimum = op->samples[0] * 1e6;

        fprintf(csv, "%s,%s,%s,%zu,%d,%.3f,%.3f,%.3f,%.3f,%zu,%zu,%zu,%s\n", family, algorithm, op->operation,
                op->message_len, op->count, median, p95, mean, minimum, sizes->public_key, sizes->secret_key,
                sizes->output, library);
        if (op->message_len > 0)
            printf("  %-18s %-12s %4zu B  median %12.3f us   p95 %12.3f us\n", algorithm, op->operation,
                   op->message_len, median, p95);
        else
            printf("  %-18s %-12s         median %12.3f us   p95 %12.3f us\n", algorithm, op->operation, median, p95);
    }
}

int bench_csv_close(FILE *csv, const char *path) {
    const int failed = ferror(csv);
    if (fclose(csv) != 0 || failed) {
        fprintf(stderr, "error writing %s\n", path);
        return -1;
    }
    printf("results written to %s\n", path);
    return 0;
}

void bench_print_openssl_errors(void) {
    ERR_print_errors_fp(stderr);
}
