// Minimal test helpers shared by the test programs in this folder.

#ifndef DIFFERENTIATOR_TEST_CHECK_H
#define DIFFERENTIATOR_TEST_CHECK_H

#include <cstdio>

static int test_failures = 0;

//* Print "ok" or "FAIL" with a description and count the failures.
#define CHECK(condition, ...) do {                      \
    const bool check_ok_ = (condition);                 \
    std::printf("%s  ", check_ok_ ? "ok  " : "FAIL");   \
    std::printf(__VA_ARGS__);                           \
    std::printf("\n");                                  \
    if (!check_ok_) ++test_failures;                    \
} while (0)

//* Exit status of a test program.
#define TEST_RESULT() (std::printf("%d failure(s)\n", test_failures), test_failures == 0 ? 0 : 1)

#endif
