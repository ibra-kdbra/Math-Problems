// Tiny test harness shared by the test programs: CHECK prints one line per check and counts the
// failures; finish() turns the count into the exit status.

#pragma once

#include <cmath>
#include <cstdio>

namespace check {

inline int failures = 0;

// Lines reach the log even when a check crashes the program.
inline const int line_buffered = std::setvbuf(stdout, nullptr, _IOLBF, 0);

inline int finish() {
    std::printf("%d failure(s)\n", failures);
    return failures == 0 ? 0 : 1;
}

// |a - b| <= tolerance * max(1, |a|, |b|); NaN only matches NaN and infinities match exactly.
inline bool close(double a, double b, double tolerance) {
    if (std::isnan(a) || std::isnan(b)) return std::isnan(a) && std::isnan(b);
    if (std::isinf(a) || std::isinf(b)) return a == b;
    return std::fabs(a - b) <= tolerance * std::fmax(1.0, std::fmax(std::fabs(a), std::fabs(b)));
}

}  // namespace check

// CHECK(condition, "printf format", arguments...)
#define CHECK(condition, ...)                                   \
    do {                                                        \
        const bool check_ok_ = static_cast<bool>(condition);    \
        std::printf("%s  ", check_ok_ ? "ok  " : "FAIL");       \
        std::printf(__VA_ARGS__);                               \
        std::printf("\n");                                      \
        if (!check_ok_) ++::check::failures;                    \
    } while (0)
