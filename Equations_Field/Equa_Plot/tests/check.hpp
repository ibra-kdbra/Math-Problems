// Equa Plot: a deliberately tiny unit-test harness, so the tests build offline
// with nothing but a C++17 compiler.
// SPDX-License-Identifier: MIT
#pragma once

#include <cmath>
#include <iostream>
#include <sstream>
#include <string>
#include <vector>

namespace check {

struct TestCase {
    const char* suite;
    const char* name;
    void (*body)();
};

inline std::vector<TestCase>& registry() {
    static std::vector<TestCase> cases;
    return cases;
}

struct Registrar {
    Registrar(const char* suite, const char* name, void (*body)()) { registry().push_back({suite, name, body}); }
};

// Failed checks in the test case that is currently running.
inline int failures_in_case = 0;

inline void fail(const char* file, int line, const std::string& what) {
    ++failures_in_case;
    std::cout << "    " << file << ":" << line << ": check failed: " << what << "\n";
}

}  // namespace check

#define CHECK_CONCAT_INNER(a, b) a##b
#define CHECK_CONCAT(a, b) CHECK_CONCAT_INNER(a, b)

// TEST_CASE(suite, name) { ...checks... }
#define TEST_CASE(suite, name)                                                                         \
    static void CHECK_CONCAT(test_, CHECK_CONCAT(suite, CHECK_CONCAT(_, name)))();                    \
    static const check::Registrar CHECK_CONCAT(registrar_, CHECK_CONCAT(suite, CHECK_CONCAT(_, name))) \
        (#suite, #name, &CHECK_CONCAT(test_, CHECK_CONCAT(suite, CHECK_CONCAT(_, name))));             \
    static void CHECK_CONCAT(test_, CHECK_CONCAT(suite, CHECK_CONCAT(_, name)))()

#define CHECK(condition)                                               \
    do {                                                               \
        if (!(condition)) check::fail(__FILE__, __LINE__, #condition); \
    } while (0)

// |actual - expected| <= tolerance; NaN never passes.
#define CHECK_NEAR(actual, expected, tolerance)                                                             \
    do {                                                                                                    \
        const double check_a_ = (actual), check_e_ = (expected), check_t_ = (tolerance);                    \
        if (!(std::fabs(check_a_ - check_e_) <= check_t_)) {                                                \
            std::ostringstream check_msg_;                                                                  \
            check_msg_.precision(17);                                                                       \
            check_msg_ << #actual << " = " << check_a_ << ", expected " << check_e_ << " +- " << check_t_; \
            check::fail(__FILE__, __LINE__, check_msg_.str());                                              \
        }                                                                                                   \
    } while (0)

// Prints `message` with the failure so loops can say which case broke.
#define CHECK_MSG(condition, message)                                                           \
    do {                                                                                        \
        if (!(condition)) {                                                                     \
            std::ostringstream check_msg_;                                                      \
            check_msg_ << #condition << " [" << message << "]";                                 \
            check::fail(__FILE__, __LINE__, check_msg_.str());                                  \
        }                                                                                       \
    } while (0)
