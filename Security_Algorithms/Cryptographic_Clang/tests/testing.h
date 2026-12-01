/* SPDX-License-Identifier: MIT
 * A few helpers shared by the test programs: every check prints "ok" or "FAIL" with its name, and
 * finish() returns the exit status (non-zero if anything failed). */
#ifndef CC_TESTING_H
#define CC_TESTING_H

#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#if defined(__GNUC__)
#define PRINTF_LIKE __attribute__((format(printf, 2, 3)))
#else
#define PRINTF_LIKE
#endif

static int test_failures = 0;
static int test_checks = 0;

PRINTF_LIKE static inline void check(int ok, const char *format, ...)
{
    va_list args;
    va_start(args, format);
    test_checks++;
    test_failures += !ok;
    fputs(ok ? "ok   " : "FAIL ", stdout);
    vprintf(format, args);
    putchar('\n');
    va_end(args);
}

/* Silent variant for checks inside loops: counts a failure and prints only failures. */
PRINTF_LIKE static inline void check_quiet(int ok, const char *format, ...)
{
    va_list args;
    test_checks++;
    if (ok)
        return;
    test_failures++;
    va_start(args, format);
    fputs("FAIL ", stdout);
    vprintf(format, args);
    putchar('\n');
    va_end(args);
}

/* Decodes a hex string (spaces allowed) into out; returns the number of bytes. Aborts on bad input,
 * which is a mistake in the test itself. */
static inline size_t unhex(const char *hex, uint8_t *out, size_t capacity)
{
    size_t n = 0;
    int high = -1;
    for (const char *p = hex; *p; p++) {
        int v;
        if (*p == ' ')
            continue;
        if (*p >= '0' && *p <= '9')
            v = *p - '0';
        else if (*p >= 'a' && *p <= 'f')
            v = *p - 'a' + 10;
        else if (*p >= 'A' && *p <= 'F')
            v = *p - 'A' + 10;
        else
            abort();
        if (high < 0) {
            high = v;
        } else {
            if (n == capacity)
                abort();
            out[n++] = (uint8_t)(high << 4 | v);
            high = -1;
        }
    }
    if (high >= 0)
        abort();
    return n;
}

/* 1 if the n bytes at got equal the hex string */
static inline int equals_hex(const uint8_t *got, size_t n, const char *hex)
{
    uint8_t expected[1024];
    return unhex(hex, expected, sizeof expected) == n && memcmp(got, expected, n) == 0;
}

static inline int finish(const char *suite)
{
    printf("%s: %d checks, %d failed\n", suite, test_checks, test_failures);
    return test_failures ? 1 : 0;
}

#endif
