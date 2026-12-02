// Equa Plot: tests for the formula parser and evaluator.
// SPDX-License-Identifier: MIT
#include <algorithm>
#include <cmath>
#include <limits>
#include <string>

#include "check.hpp"
#include "expression.hpp"

using equaplot::compile;
using equaplot::ParseError;

namespace {

constexpr double kPi = 3.14159265358979323846;

// Value of a constant formula (or of the formula at x).
double value_of(const char* formula, double x = 0.0) {
    ParseError error;
    const auto e = compile(formula, &error);
    if (!e) {
        std::cout << "    unexpected parse error in '" << formula << "': " << error.message << "\n";
        return std::numeric_limits<double>::quiet_NaN();
    }
    return (*e)(x);
}

// The error a formula produces; position is SIZE_MAX if it compiled.
ParseError error_of(const char* formula) {
    ParseError error;
    error.position = static_cast<std::size_t>(-1);
    if (compile(formula, &error)) error.message.clear();
    return error;
}

bool contains(const std::string& text, const char* part) { return text.find(part) != std::string::npos; }

}  // namespace

TEST_CASE(expression, precedence_and_associativity) {
    CHECK_NEAR(value_of("1 + 2*3"), 7.0, 0.0);
    CHECK_NEAR(value_of("(1 + 2)*3"), 9.0, 0.0);
    CHECK_NEAR(value_of("10 - 4 - 3"), 3.0, 0.0);       // left associative
    CHECK_NEAR(value_of("64 / 4 / 2"), 8.0, 0.0);       // left associative
    CHECK_NEAR(value_of("2^3^2"), 512.0, 0.0);          // right associative: 2^(3^2)
    CHECK_NEAR(value_of("2**3"), 8.0, 0.0);             // ** is an alias of ^
    CHECK_NEAR(value_of("-2^2"), -4.0, 0.0);            // -(2^2), as in mathematics
    CHECK_NEAR(value_of("2^-1"), 0.5, 0.0);             // a sign is allowed in an exponent
    CHECK_NEAR(value_of("-(-3)"), 3.0, 0.0);
    CHECK_NEAR(value_of("+4 - -2"), 6.0, 0.0);
    CHECK_NEAR(value_of("2*-3"), -6.0, 0.0);
    CHECK_NEAR(value_of("7 % 3"), 1.0, 0.0);
    CHECK_NEAR(value_of("-7 % 3"), 2.0, 0.0);           // floored modulo
    CHECK_NEAR(value_of("mod(-7, 3)"), 2.0, 0.0);
}

TEST_CASE(expression, numbers) {
    CHECK_NEAR(value_of("0.5 + .5"), 1.0, 0.0);
    CHECK_NEAR(value_of("1e3"), 1000.0, 0.0);
    CHECK_NEAR(value_of("2.5E-2"), 0.025, 1e-18);
    CHECK_NEAR(value_of("  3\t+\n4 "), 7.0, 0.0);       // whitespace is ignored
}

TEST_CASE(expression, variable_and_constants) {
    CHECK_NEAR(value_of("x*x", 3.0), 9.0, 0.0);
    CHECK_NEAR(value_of("pi"), kPi, 0.0);
    CHECK_NEAR(value_of("e"), std::exp(1.0), 1e-15);
    CHECK_NEAR(value_of("x^2 - 2*x + 1", 1.0), 0.0, 0.0);
}

TEST_CASE(expression, builtin_functions) {
    CHECK_NEAR(value_of("sin(pi/2)"), 1.0, 1e-15);
    CHECK_NEAR(value_of("cos(0)"), 1.0, 0.0);
    CHECK_NEAR(value_of("tan(pi/4)"), 1.0, 1e-15);
    CHECK_NEAR(value_of("cot(pi/4)"), 1.0, 1e-15);
    CHECK_NEAR(value_of("sec(0)"), 1.0, 0.0);
    CHECK_NEAR(value_of("csc(pi/2)"), 1.0, 1e-15);
    CHECK_NEAR(value_of("asin(1)"), kPi / 2, 1e-15);
    CHECK_NEAR(value_of("acos(-1)"), kPi, 1e-15);
    CHECK_NEAR(value_of("atan(1)*4"), kPi, 1e-15);
    CHECK_NEAR(value_of("atan2(1, -1)"), 3 * kPi / 4, 1e-15);
    CHECK_NEAR(value_of("cosh(0) + sinh(0) + tanh(0)"), 1.0, 0.0);
    CHECK_NEAR(value_of("asinh(sinh(0.7))"), 0.7, 1e-15);
    CHECK_NEAR(value_of("acosh(cosh(2))"), 2.0, 1e-14);
    CHECK_NEAR(value_of("atanh(tanh(0.3))"), 0.3, 1e-15);
    CHECK_NEAR(value_of("exp(1)"), std::exp(1.0), 0.0);
    CHECK_NEAR(value_of("log(e)"), 1.0, 1e-15);
    CHECK_NEAR(value_of("ln(e^2)"), 2.0, 1e-15);
    CHECK_NEAR(value_of("log10(1000)"), 3.0, 1e-15);
    CHECK_NEAR(value_of("log2(1024)"), 10.0, 0.0);
    CHECK_NEAR(value_of("sqrt(16)"), 4.0, 0.0);
    CHECK_NEAR(value_of("cbrt(-27)"), -3.0, 1e-15);
    CHECK_NEAR(value_of("abs(-2.5)"), 2.5, 0.0);
    CHECK_NEAR(value_of("sign(-3) + sign(0) + sign(8)"), 0.0, 0.0);
    CHECK_NEAR(value_of("floor(-1.5) + ceil(-1.5)"), -3.0, 0.0);
    CHECK_NEAR(value_of("round(2.5) + trunc(-2.7)"), 1.0, 0.0);
    CHECK_NEAR(value_of("erf(0)"), 0.0, 0.0);
    CHECK_NEAR(value_of("gamma(5)"), 24.0, 1e-12);       // 4!
    CHECK_NEAR(value_of("pow(2, 10)"), 1024.0, 0.0);
    CHECK_NEAR(value_of("min(3, -1) + max(3, -1)"), 2.0, 0.0);
    CHECK_NEAR(value_of("max(1)"), 1.0, 0.0);               // the variadic functions accept one argument
    CHECK_NEAR(value_of("hypot(3, 4)"), 5.0, 0.0);
}

TEST_CASE(expression, clamp_accepts_both_argument_orders) {
    CHECK_NEAR(value_of("clamp(-1, 5, 1)"), 1.0, 0.0);   // clamp(lo, v, hi)
    CHECK_NEAR(value_of("clamp(5, -1, 1)"), 1.0, 0.0);   // C++ order: clamp(v, lo, hi)
    CHECK_NEAR(value_of("clamp(-1, -7, 1)"), -1.0, 0.0);
    CHECK_NEAR(value_of("clamp(-1, 0.25, 1)"), 0.25, 0.0);
    CHECK(std::isnan(value_of("clamp(-1, sqrt(-1), 1)"))); // a domain error is not hidden
}

TEST_CASE(expression, default_formula_stays_in_range) {
    // The initial formula of the plotter, with the clamp(lo, v, hi) argument order.
    const auto e = compile("clamp(-1.0, sin(2*pi*x) + cos(x/2*pi), +1.0)");
    CHECK(e.has_value());
    if (!e) return;
    for (int i = 0; i <= 4000; ++i) {
        const double x = -20.0 + 0.01 * i;
        const double expected = std::clamp(std::sin(2 * kPi * x) + std::cos(x / 2 * kPi), -1.0, 1.0);
        const double y = (*e)(x);
        CHECK_MSG(y >= -1.0 && y <= 1.0, "x = " << x);
        CHECK_MSG(std::fabs(y - expected) < 1e-12, "x = " << x);
    }
}

TEST_CASE(expression, matches_cmath_on_a_grid) {
    const auto e = compile("sin(x)/x + exp(-x^2/2)*cos(3*x)");
    CHECK(e.has_value());
    if (!e) return;
    for (int i = -500; i <= 500; ++i) {
        if (i == 0) continue;
        const double x = i * 0.013;
        const double expected = std::sin(x) / x + std::exp(-x * x / 2) * std::cos(3 * x);
        CHECK_MSG(std::fabs((*e)(x) - expected) < 1e-14, "x = " << x);
    }
}

TEST_CASE(expression, domain_errors_follow_ieee754) {
    CHECK(std::isnan(value_of("sqrt(-1)")));
    CHECK(std::isnan(value_of("asin(2)")));
    CHECK(std::isnan(value_of("0/0")));
    CHECK(std::isnan(value_of("(-8)^(1/3)")));           // use cbrt for odd roots of negatives
    CHECK(value_of("log(0)") == -std::numeric_limits<double>::infinity());
    CHECK(value_of("1/x", 0.0) == std::numeric_limits<double>::infinity());
    CHECK(std::isnan(value_of("sin(x)/x", 0.0)));        // removable singularity: not defined at 0
}

TEST_CASE(expression, copies_are_independent) {
    auto a = compile("x^2 + 1");
    CHECK(a.has_value());
    if (!a) return;
    const equaplot::Expression copy = *a;
    a = compile("x");
    CHECK_NEAR(copy(3.0), 10.0, 0.0);
    CHECK(copy.source() == "x^2 + 1");
    CHECK_NEAR((*a)(3.0), 3.0, 0.0);
}

TEST_CASE(expression, error_unterminated_call) {
    // Issue #165: typing "sin(" must produce a message, not an empty plot.
    const ParseError e = error_of("sin(");
    CHECK(!e.message.empty());
    CHECK(e.position == 4);
    CHECK(contains(e.message, "ends too early"));

    const ParseError f = error_of("sin(x");
    CHECK(f.position == 5);
    CHECK(contains(f.message, "missing ')'"));
    CHECK(contains(f.message, "column 4"));
}

TEST_CASE(expression, error_messages_point_at_the_problem) {
    struct Case {
        const char* formula;
        std::size_t position;
        const char* fragment;
    };
    const Case cases[] = {
        {"", 0, "empty"},
        {"   ", 0, "empty"},
        {"1 +", 3, "ends too early"},
        {"foo(x)", 0, "unknown function 'foo'"},
        {"y + 1", 0, "unknown name 'y'"},
        {"2x", 1, "missing operator before 'x'"},
        {"2 x", 2, "missing operator before 'x'"},
        {"x(1)", 1, "missing operator before '('"},
        {"(x+1)(x-1)", 5, "missing operator"},
        {"x)", 1, "unmatched ')'"},
        {"1, 2", 1, "','"},
        {"sin x", 3, "write sin(...)"},
        {"sin()", 4, "expects 1 argument"},
        {"atan2(1)", 0, "expects 2 arguments, got 1"},
        {"hypot(1, 2, 3)", 0, "expects 2 arguments, got 3"},
        {"clamp(1, 2)", 0, "expects 3 arguments, got 2"},
        {"atan2(1, 2, 3)", 0, "got 3"},
        {"x # 2", 2, "unexpected character '#'"},
        {"*x", 0, "expected a value before '*'"},
        {"x + * 2", 4, "expected a value before '*'"},
        {"()", 1, "expected a value before ')'"},
        {"1e999", 0, "too large"},
    };
    for (const Case& c : cases) {
        const ParseError e = error_of(c.formula);
        CHECK_MSG(!e.message.empty(), "'" << c.formula << "' compiled");
        CHECK_MSG(e.position == c.position, "'" << c.formula << "' position " << e.position << ": " << e.message);
        CHECK_MSG(contains(e.message, c.fragment), "'" << c.formula << "' message: " << e.message);
    }
}

TEST_CASE(expression, deep_nesting_is_an_error_not_a_crash) {
    std::string deep(2000, '(');
    deep += "x";
    deep += std::string(2000, ')');
    const ParseError e = error_of(deep.c_str());
    CHECK(contains(e.message, "nested too deeply"));

    std::string tower = "x";
    for (int i = 0; i < 400; ++i) tower += "^x";
    CHECK(!error_of(tower.c_str()).message.empty());

    // Moderate nesting is fine.
    CHECK_NEAR(value_of("((((((((((x))))))))))", 2.0), 2.0, 0.0);
}

TEST_CASE(expression, builtin_list_is_complete) {
    const auto& list = equaplot::builtin_functions();
    CHECK(list.size() >= 30);
    for (const auto& b : list) {
        std::string call = std::string(b.name) + "(";
        const int arguments = b.arity < 0 ? 2 : b.arity;  // the variadic functions take two here
        for (int i = 0; i < arguments; ++i) call += i == 0 ? "0.5" : ", 0.5";
        call += ")";
        CHECK_MSG(compile(call).has_value(), call);
    }
}
