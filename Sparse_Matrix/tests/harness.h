// A minimal test harness: TEST_CASE / TEST_CASE_FLOATS register functions, CHECK_* record failures
// and keep going, REQUIRE_* return from the test on failure. Each test program runs all its cases
// and exits with 1 if any check failed.
#pragma once

#include "sparse_matrix_math.h"

#include <cmath>
#include <cstdio>
#include <exception>
#include <functional>
#include <sstream>
#include <string>
#include <type_traits>
#include <utility>
#include <vector>

namespace harness {

struct Case {
	std::string name;
	std::function<void()> body;
};

inline std::vector<Case>& cases() {
	static std::vector<Case> registered;
	return registered;
}

inline int& failureCount() {
	static int count = 0;
	return count;
}

struct Registrar {
	Registrar(std::string name, std::function<void()> body) { cases().push_back({std::move(name), std::move(body)}); }
};

/// Extra text printed with every failure, e.g. the solver being tested (see CONTEXT).
inline std::string& context() {
	static std::string text;
	return text;
}

struct ContextScope {
	explicit ContextScope(const std::string& text) : saved(context()) { context() = saved.empty() ? text : saved + ", " + text; }
	~ContextScope() { context() = saved; }
	ContextScope(const ContextScope&) = delete;
	ContextScope& operator=(const ContextScope&) = delete;
	std::string saved;
};

inline void fail(const char* file, int line, const std::string& message) {
	++failureCount();
	if (context().empty()) {
		std::printf("    %s:%d: %s\n", file, line, message.c_str());
	} else {
		std::printf("    %s:%d: %s  [%s]\n", file, line, message.c_str(), context().c_str());
	}
}

template<typename V>
std::string show(const V& value) {
	if constexpr (std::is_enum_v<V>) {
		return SMM::toString(value);
	} else {
		std::ostringstream text;
		text.precision(17);
		text << value;
		return text.str();
	}
}

inline int runAll() {
	int failedCases = 0;
	for (const Case& test : cases()) {
		const int before = failureCount();
		try {
			test.body();
		} catch (const std::exception& error) {
			fail(__FILE__, __LINE__, std::string("unexpected exception: ") + error.what());
		}
		const bool passed = failureCount() == before;
		std::printf("[%s] %s\n", passed ? "pass" : "FAIL", test.name.c_str());
		failedCases += passed ? 0 : 1;
	}
	std::printf("%zu cases, %d failed\n", cases().size(), failedCases);
	return failedCases == 0 ? 0 : 1;
}

} // namespace harness

#define HARNESS_JOIN2(a, b) a##b
#define HARNESS_JOIN(a, b) HARNESS_JOIN2(a, b)

#define TEST_CASE(name)                                                                     \
	static void name();                                                                     \
	static const harness::Registrar HARNESS_JOIN(name, _registrar)(#name, name);            \
	static void name()

/// A test templated on the scalar type, run for float and for double.
#define TEST_CASE_FLOATS(name)                                                              \
	template<typename T>                                                                    \
	static void name();                                                                     \
	static const harness::Registrar HARNESS_JOIN(name, _float)(#name " <float>", name<float>); \
	static const harness::Registrar HARNESS_JOIN(name, _double)(#name " <double>", name<double>); \
	template<typename T>                                                                    \
	static void name()

#define CONTEXT(text) const harness::ContextScope HARNESS_JOIN(context_, __LINE__)(text)

#define CHECK(condition)                                                                    \
	do {                                                                                    \
		if (!(condition)) {                                                                 \
			harness::fail(__FILE__, __LINE__, "CHECK(" #condition ") failed");              \
		}                                                                                   \
	} while (0)

#define REQUIRE(condition)                                                                  \
	do {                                                                                    \
		if (!(condition)) {                                                                 \
			harness::fail(__FILE__, __LINE__, "REQUIRE(" #condition ") failed");            \
			return;                                                                         \
		}                                                                                   \
	} while (0)

#define HARNESS_COMPARE(a, b, op, onFailure)                                                \
	do {                                                                                    \
		const auto& harness_a = (a);                                                        \
		const auto& harness_b = (b);                                                        \
		if (!(harness_a op harness_b)) {                                                    \
			harness::fail(__FILE__, __LINE__,                                               \
				std::string(#a " " #op " " #b ": ") + harness::show(harness_a) + " vs " +   \
					harness::show(harness_b));                                              \
			onFailure;                                                                      \
		}                                                                                   \
	} while (0)

#define CHECK_EQ(a, b) HARNESS_COMPARE(a, b, ==, (void)0)
#define CHECK_NE(a, b) HARNESS_COMPARE(a, b, !=, (void)0)
#define CHECK_LE(a, b) HARNESS_COMPARE(a, b, <=, (void)0)
#define CHECK_LT(a, b) HARNESS_COMPARE(a, b, <, (void)0)
#define CHECK_GT(a, b) HARNESS_COMPARE(a, b, >, (void)0)
#define REQUIRE_EQ(a, b) HARNESS_COMPARE(a, b, ==, return)

/// |a - b| <= tolerance
#define CHECK_NEAR(a, b, tolerance)                                                         \
	do {                                                                                    \
		const double harness_a = static_cast<double>(a);                                    \
		const double harness_b = static_cast<double>(b);                                    \
		if (!(std::abs(harness_a - harness_b) <= static_cast<double>(tolerance))) {         \
			harness::fail(__FILE__, __LINE__,                                               \
				std::string("CHECK_NEAR(" #a ", " #b "): ") + harness::show(harness_a) + " vs " + \
					harness::show(harness_b) + ", tolerance " + harness::show(static_cast<double>(tolerance))); \
		}                                                                                   \
	} while (0)

#define CHECK_THROWS(statement)                                                             \
	do {                                                                                    \
		bool harness_threw = false;                                                         \
		try {                                                                               \
			statement;                                                                      \
		} catch (const std::exception&) {                                                   \
			harness_threw = true;                                                           \
		}                                                                                   \
		if (!harness_threw) {                                                               \
			harness::fail(__FILE__, __LINE__, "expected an exception from " #statement);    \
		}                                                                                   \
	} while (0)

#define RUN_ALL_TESTS() \
	int main() { return harness::runAll(); }
