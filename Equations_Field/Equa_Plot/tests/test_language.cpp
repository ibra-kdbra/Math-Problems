// Equa Plot: tests for the formula language beyond plain arithmetic:
// comparisons, logic, conditionals, statements, variables, loops, the
// variadic functions, parameters, the simplifier and the blockwise evaluator.
// SPDX-License-Identifier: MIT
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <limits>
#include <string>
#include <vector>

#include "check.hpp"
#include "expression.hpp"

using equaplot::compile;
using equaplot::CompileOptions;
using equaplot::ParseError;

namespace {

constexpr double kNaN = std::numeric_limits<double>::quiet_NaN();
constexpr double kInf = std::numeric_limits<double>::infinity();

double value_of(const std::string& formula, double x = 0.0) {
    ParseError error;
    const auto e = compile(formula, &error);
    if (!e) {
        std::cout << "    unexpected parse error in '" << formula << "' at column " << error.position + 1 << ": "
                  << error.message << "\n";
        return kNaN;
    }
    return (*e)(x);
}

ParseError error_of(const std::string& formula) {
    ParseError error;
    error.position = static_cast<std::size_t>(-1);
    if (compile(formula, &error)) error.message.clear();
    return error;
}

bool contains(const std::string& text, const char* part) { return text.find(part) != std::string::npos; }

// Equal values, treating all NaNs as equal.
bool same(double a, double b, double relative = 0.0) {
    if (std::isnan(a) || std::isnan(b)) return std::isnan(a) && std::isnan(b);
    if (a == b) return true;
    return std::fabs(a - b) <= relative * std::max(std::fabs(a), std::fabs(b));
}

}  // namespace

// --- comparisons -----------------------------------------------------------

TEST_CASE(language, comparisons_give_one_or_zero) {
    CHECK(value_of("1 < 2") == 1.0);
    CHECK(value_of("2 < 2") == 0.0);
    CHECK(value_of("2 <= 2") == 1.0);
    CHECK(value_of("3 > 2") == 1.0);
    CHECK(value_of("2 > 2") == 0.0);
    CHECK(value_of("2 >= 2") == 1.0);
    CHECK(value_of("2 == 2") == 1.0);
    CHECK(value_of("2 = 2") == 1.0);       // '=' is an alias of '=='
    CHECK(value_of("2 == 3") == 0.0);
    CHECK(value_of("2 != 3") == 1.0);
    CHECK(value_of("2 <> 3") == 1.0);      // '<>' is an alias of '!='
    CHECK(value_of("2 <> 2") == 0.0);
    CHECK(value_of("x > 0", 5.0) == 1.0);
    CHECK(value_of("x > 0", -5.0) == 0.0);
}

TEST_CASE(language, comparisons_bind_looser_than_arithmetic) {
    CHECK(value_of("1 + 2 < 4") == 1.0);
    CHECK(value_of("2 * 3 == 6") == 1.0);
    CHECK(value_of("-1 < 0") == 1.0);
    CHECK(value_of("2^3 > 7") == 1.0);
    CHECK(value_of("x % 2 == 1", 7.0) == 1.0);
}

TEST_CASE(language, comparisons_with_nan_are_false_except_not_equal) {
    CHECK(value_of("sqrt(-1) > 0") == 0.0);
    CHECK(value_of("sqrt(-1) < 0") == 0.0);
    CHECK(value_of("sqrt(-1) == sqrt(-1)") == 0.0);
    CHECK(value_of("sqrt(-1) != sqrt(-1)") == 1.0);
    CHECK(value_of("1/0 > 1e300") == 1.0);
}

TEST_CASE(language, chained_comparison_is_an_error_with_a_hint) {
    const ParseError e = error_of("1 < x < 2");
    CHECK(e.position == 6);
    CHECK(contains(e.message, "cannot be chained"));
    CHECK(contains(e.message, "and"));
    CHECK(value_of("1 < x and x < 2", 1.5) == 1.0);
}

// --- logic -----------------------------------------------------------------

TEST_CASE(language, logic_truth_tables) {
    for (int a = 0; a <= 1; ++a) {
        for (int b = 0; b <= 1; ++b) {
            const std::string A = std::to_string(a), B = std::to_string(b);
            CHECK_MSG(value_of(A + " and " + B) == (a && b), A << " and " << B);
            CHECK_MSG(value_of(A + " or " + B) == (a || b), A << " or " << B);
            CHECK_MSG(value_of(A + " xor " + B) == (a != b), A << " xor " << B);
            CHECK_MSG(value_of(A + " xnor " + B) == (a == b), A << " xnor " << B);
            CHECK_MSG(value_of(A + " nand " + B) == !(a && b), A << " nand " << B);
            CHECK_MSG(value_of(A + " nor " + B) == !(a || b), A << " nor " << B);
            CHECK_MSG(value_of(A + " & " + B) == (a && b), A << " & " << B);
            CHECK_MSG(value_of(A + " && " + B) == (a && b), A << " && " << B);
            CHECK_MSG(value_of(A + " | " + B) == (a || b), A << " | " << B);
            CHECK_MSG(value_of(A + " || " + B) == (a || b), A << " || " << B);
        }
        CHECK(value_of("not " + std::to_string(a)) == !a);
        CHECK(value_of("!" + std::to_string(a)) == !a);
    }
}

TEST_CASE(language, logic_precedence) {
    CHECK(value_of("1 or 0 and 0") == 1.0);          // and binds tighter than or
    CHECK(value_of("(1 or 0) and 0") == 0.0);
    CHECK(value_of("not 0 and 0") == 0.0);           // (not 0) and 0
    CHECK(value_of("not 1 == 0") == 1.0);            // not (1 == 0)
    CHECK(value_of("!(1 == 1)") == 0.0);
    CHECK(value_of("x > 0 and x < 10", 5.0) == 1.0);
    CHECK(value_of("x < 0 or x > 10", 5.0) == 0.0);
    CHECK(value_of("1 + (2 < 3)") == 2.0);           // comparison values are numbers
}

TEST_CASE(language, truth_of_special_values) {
    CHECK(value_of("sqrt(-1) and 1") == 0.0);        // NaN is false
    CHECK(value_of("not sqrt(-1)") == 1.0);
    CHECK(value_of("1/0 and 1") == 1.0);             // infinity is true
    CHECK(value_of("0.5 and 1") == 1.0);             // any non-zero value is true
    CHECK(value_of("-1 or 0") == 1.0);
    CHECK(value_of("5 and 7") == 1.0);               // the result is 0 or 1, not 7
}

TEST_CASE(language, and_or_short_circuit) {
    // The assignment on the right must not run when the left side decides.
    CHECK(value_of("a := 1; 0 and (a := 5); a") == 1.0);
    CHECK(value_of("a := 1; 1 or (a := 5); a") == 1.0);
    CHECK(value_of("a := 1; 1 and (a := 5); a") == 5.0);
    CHECK(value_of("a := 1; 0 or (a := 5); a") == 5.0);
    CHECK(value_of("x != 0 and 1/x > 2", 0.0) == 0.0);
}

// --- conditionals ----------------------------------------------------------

TEST_CASE(language, ternary_operator) {
    CHECK(value_of("x > 0 ? 1 : -1", 3.0) == 1.0);
    CHECK(value_of("x > 0 ? 1 : -1", -3.0) == -1.0);
    CHECK(value_of("x > 0 ? x : -x", -7.0) == 7.0);
    CHECK(value_of("1 + (x > 0 ? 10 : 20)", 1.0) == 11.0);
    // Right associative: a ? b : c ? d : e = a ? b : (c ? d : e)
    CHECK(value_of("x < 0 ? -1 : x == 0 ? 0 : 1", -2.0) == -1.0);
    CHECK(value_of("x < 0 ? -1 : x == 0 ? 0 : 1", 0.0) == 0.0);
    CHECK(value_of("x < 0 ? -1 : x == 0 ? 0 : 1", 2.0) == 1.0);
    // Only the chosen branch is evaluated.
    CHECK(value_of("x != 0 ? 1/x : 0", 0.0) == 0.0);
    CHECK(value_of("a := 1; x > 0 ? (a := 2) : (a := 3); a", 1.0) == 2.0);
    CHECK(value_of("a := 1; x > 0 ? (a := 2) : (a := 3); a", -1.0) == 3.0);
}

TEST_CASE(language, if_function_form) {
    CHECK(value_of("if(x > 0, 1, 2)", 1.0) == 1.0);
    CHECK(value_of("if(x > 0, 1, 2)", -1.0) == 2.0);
    CHECK(std::isnan(value_of("if(x > 0, 1)", -1.0)));  // no else value: a gap in the plot
    CHECK(value_of("if(x > 0, 1)", 1.0) == 1.0);
    CHECK(value_of("if(1, 2, 3) + if(0, 2, 3)") == 5.0);
}

TEST_CASE(language, if_statement_form) {
    CHECK(value_of("if (x < 0) -x; else x;", -4.0) == 4.0);
    CHECK(value_of("if (x < 0) -x; else x;", 4.0) == 4.0);
    CHECK(value_of("if (x < 0) -x else x", -4.0) == 4.0);   // ';' before else is optional
    CHECK(value_of("if (x > 0) { y := x * 2; y + 1 } else { 0 }", 3.0) == 7.0);
    CHECK(value_of("if (x > 0) { y := x * 2; y + 1 } else { 0 }", -3.0) == 0.0);
    CHECK(std::isnan(value_of("if (x > 0) x;", -1.0)));     // no else: NaN
    CHECK(value_of("if (x > 0) x;", 2.0) == 2.0);
    // else if chains
    const std::string chain = "if (x < 0) -1; else if (x == 0) 0; else 1;";
    CHECK(value_of(chain, -9.0) == -1.0);
    CHECK(value_of(chain, 0.0) == 0.0);
    CHECK(value_of(chain, 9.0) == 1.0);
    // A statement-form conditional is an expression and can be assigned or combined.
    CHECK(value_of("y := if (x > 0) 10; else 20; y + 1", 1.0) == 11.0);
    CHECK(value_of("1 + if (x > 0) 10; else 20;", -1.0) == 21.0);
    // Assignments inside the branches.
    CHECK(value_of("if (x > 0) r := 1; else r := 2; r", 5.0) == 1.0);
    CHECK(value_of("if (x > 0) r := 1; else r := 2; r", -5.0) == 2.0);
    // Statements continue after a conditional without a ';'.
    CHECK(value_of("if (x > 0) { 1 } x + 10", 5.0) == 15.0);
}

TEST_CASE(language, switch_statement) {
    const std::string f = "switch { case x < 0: -1; case x == 0: 0; default: 1; }";
    CHECK(value_of(f, -3.0) == -1.0);
    CHECK(value_of(f, 0.0) == 0.0);
    CHECK(value_of(f, 3.0) == 1.0);
    CHECK(std::isnan(value_of("switch { case x < 0: 5; }", 1.0)));  // no default: NaN
    CHECK(value_of("switch { case x < 5: 1; case x < 10: 2; default: 3 }", 7.0) == 2.0);  // first match wins
}

TEST_CASE(language, piecewise_function_values) {
    const std::string f = "x < 0 ? 0 : x < 1 ? x^2 : 2 - x";
    CHECK(value_of(f, -1.0) == 0.0);
    CHECK_NEAR(value_of(f, 0.5), 0.25, 1e-15);
    CHECK_NEAR(value_of(f, 1.5), 0.5, 1e-15);
}

// --- statements and variables --------------------------------------------------

TEST_CASE(language, statements_and_variables) {
    CHECK(value_of("a := 3; b := a * 2; a + b") == 9.0);
    CHECK(value_of("var a := 3; var b := a * 2; a + b") == 9.0);
    CHECK(value_of("var a; a") == 0.0);                       // declared without a value: 0
    CHECK(value_of("a := b := 4; a + b") == 8.0);             // assignment is an expression
    CHECK(value_of("a := 5") == 5.0);                         // an assignment has its value
    CHECK(value_of("t := x * x; t + t", 3.0) == 18.0);
    CHECK(value_of("1; 2; 3") == 3.0);                        // the last statement is the value
    CHECK(value_of(";;x;;", 2.0) == 2.0);                     // empty statements are ignored
    CHECK(value_of("a := 2; a := a * 10; a") == 20.0);
    CHECK(value_of("(a := 3) + (a := 4)") == 7.0);
    CHECK(value_of("a := 1; a + (a := 5)") == 6.0);          // left operand is read before the assignment
    CHECK(value_of("a := 1; (a := 5) + a") == 10.0);
}

TEST_CASE(language, compound_assignment) {
    CHECK(value_of("a := 10; a += 5; a") == 15.0);
    CHECK(value_of("a := 10; a -= 4; a") == 6.0);
    CHECK(value_of("a := 10; a *= 3; a") == 30.0);
    CHECK(value_of("a := 10; a /= 4; a") == 2.5);
    CHECK(value_of("a := 10; a %= 4; a") == 2.0);
    CHECK(value_of("a := 1; a += a += 2; a") == 6.0);       // a += (a += 2): 3, then 3 + 3
}

TEST_CASE(language, variable_scopes) {
    CHECK(value_of("{ var t := 2; t * 3 }") == 6.0);
    CHECK(value_of("a := 1; { a := 5 }; a") == 5.0);          // an outer variable is assigned, not shadowed
    CHECK(value_of("a := 1; { var a := 5; a := 9 }; a") == 1.0);  // var declares a new one
    CHECK(value_of("{ 1 } + { 2 }") == 3.0);
    const ParseError e = error_of("{ var t := 1 }; t");
    CHECK(e.position == 16);
    CHECK(contains(e.message, "unknown name 't'"));
}

TEST_CASE(language, variable_errors) {
    struct Case {
        const char* formula;
        std::size_t position;
        const char* fragment;
    };
    const Case cases[] = {
        {"x := 3", 0, "plotted variable"},
        {"var x := 3", 4, "plotted variable"},
        {"pi := 3", 0, "constant"},
        {"sin := 3", 0, "function"},
        {"if := 3", 0, "keyword"},
        {"a += 1", 0, "unknown variable 'a'"},
        {"var a := 1; var a := 2", 16, "already declared"},
        {"1 := 2", 2, "left side of ':=' must be a variable"},
        {"(x) := 2", 4, "left side"},
        {"x + 1 := 2", 6, "left side"},
        {"var 3", 4, "expected a variable name"},
        {"1 + var a", 4, "'var' can only start a statement"},
        {"a := ", 5, "ends too early"},
    };
    for (const Case& c : cases) {
        const ParseError e = error_of(c.formula);
        CHECK_MSG(!e.message.empty(), "'" << c.formula << "' compiled");
        CHECK_MSG(e.position == c.position, "'" << c.formula << "' position " << e.position << ": " << e.message);
        CHECK_MSG(contains(e.message, c.fragment), "'" << c.formula << "' message: " << e.message);
    }
    // Too many variables.
    std::string many;
    for (int i = 0; i < 40; ++i) many += "var v" + std::to_string(i) + " := " + std::to_string(i) + "; ";
    many += "0";
    CHECK(contains(error_of(many).message, "too many variables"));
}

TEST_CASE(language, blocks_and_empty_programs) {
    CHECK(std::isnan(value_of("{}")));                        // an empty block has no value
    CHECK(contains(error_of(";").message, "empty"));
    CHECK(contains(error_of(" ; ; ").message, "empty"));
    CHECK(contains(error_of("{ 1").message, "missing '}'"));
    CHECK(contains(error_of("1 }").message, "unmatched '}'"));
    CHECK(error_of("{ 1").position == 3);
}

// --- loops --------------------------------------------------------------------------

TEST_CASE(language, for_loop) {
    CHECK(value_of("s := 0; for (var i := 1; i <= 10; i += 1) s += i; s") == 55.0);
    CHECK(value_of("s := 0; for (i := 1; i <= 10; i += 1) { s += i * i }; s") == 385.0);
    // The value of a loop is the last value of its body.
    CHECK(value_of("for (var i := 0; i < 3; i += 1) i * 10") == 20.0);
    // A for loop with a runtime bound: partial sum of the Basel series.
    const auto e = compile("s := 0; for (var k := 1; k <= x; k += 1) s += 1/k^2; s");
    CHECK(e.has_value());
    if (e) CHECK_NEAR((*e)(1000.0), 1.6439345666815615, 1e-15 * 10);
}

TEST_CASE(language, while_loop) {
    CHECK(value_of("n := 5; f := 1; while (n > 1) { f *= n; n -= 1 }; f") == 120.0);
    CHECK(std::isnan(value_of("while (0) 1")));               // never runs: NaN
    // Newton iteration for sqrt(x), written as a loop.
    CHECK_NEAR(value_of("g := x; k := 0; while (k < 30) { g := (g + x/g)/2; k += 1 }; g", 2.0), std::sqrt(2.0), 1e-15);
}

TEST_CASE(language, loops_are_bounded) {
    // An endless loop ends with NaN after kMaxLoopIterations passes.
    CHECK(std::isnan(value_of("while (1) 1")));
    CHECK(std::isnan(value_of("for (;;) 1")));
    const unsigned limit = equaplot::Expression::kMaxLoopIterations;
    const std::string at_limit = "s := 0; for (var i := 0; i < " + std::to_string(limit) + "; i += 1) s += 1; s";
    const std::string over_limit = "s := 0; for (var i := 0; i < " + std::to_string(limit + 1) + "; i += 1) s += 1; s";
    CHECK(value_of(at_limit) == static_cast<double>(limit));
    CHECK(std::isnan(value_of(over_limit)));
    // The budget is per evaluation, not per program: evaluating again works.
    const auto e = compile(at_limit);
    CHECK(e.has_value());
    if (e) {
        CHECK((*e)(0.0) == static_cast<double>(limit));
        CHECK((*e)(0.0) == static_cast<double>(limit));
    }
}

TEST_CASE(language, loop_syntax_errors) {
    CHECK(contains(error_of("while 1").message, "expected '(' after 'while'"));
    CHECK(contains(error_of("for (;)").message, "';' after the condition"));
    CHECK(contains(error_of("for x").message, "expected '(' after 'for'"));
    CHECK(contains(error_of("if x").message, "expected '(' after 'if'"));
    CHECK(error_of("while (1").position == 8);
}

// --- variadic and additional functions ---------------------------------------------------

TEST_CASE(language, variadic_functions) {
    CHECK(value_of("sum(1, 2, 3, 4)") == 10.0);
    CHECK(value_of("sum(5)") == 5.0);
    CHECK(value_of("avg(1, 2, 3, 6)") == 3.0);
    CHECK(value_of("min(4, 2, 8, 3)") == 2.0);
    CHECK(value_of("max(4, 2, 8, 3)") == 8.0);
    CHECK(value_of("mul(2, 3, 4)") == 24.0);
    CHECK(value_of("prod(2, 3, 4)") == 24.0);
    CHECK(value_of("sumsq(1, 2, 3)") == 14.0);
    CHECK(value_of("median(5, 1, 3)") == 3.0);
    CHECK(value_of("median(4, 1, 3, 2)") == 2.5);
    CHECK(value_of("mand(1, 2, 3)") == 1.0);
    CHECK(value_of("mand(1, 0, 3)") == 0.0);
    CHECK(value_of("mor(0, 0, 3)") == 1.0);
    CHECK(value_of("mor(0, 0, 0)") == 0.0);
    CHECK(value_of("sum(x, x^2, x^3)", 2.0) == 14.0);
    CHECK(value_of("max(x, 2*x, -x)", 3.0) == 6.0);
    CHECK(value_of("sum(a := 1, a := a + 1, a := a + 1)") == 6.0);   // arguments run left to right
    // NaN is not hidden by min and max.
    CHECK(std::isnan(value_of("min(1, sqrt(-1), 3)")));
    CHECK(std::isnan(value_of("max(1, sqrt(-1))")));
    CHECK(std::isnan(value_of("median(1, sqrt(-1), 3)")));
    CHECK(std::isnan(value_of("sum(1, sqrt(-1))")));
}

TEST_CASE(language, variadic_argument_limits) {
    std::string args = "sum(1";
    for (int i = 1; i < 32; ++i) args += ", x";
    CHECK(compile(args + ")").has_value());                   // 32 arguments are fine
    CHECK(contains(error_of(args + ", x)").message, "at most 32"));
    CHECK(contains(error_of("sum()").message, "at least 1 argument"));
}

TEST_CASE(language, additional_functions) {
    constexpr double kPi = 3.14159265358979323846;
    CHECK_NEAR(value_of("deg2rad(180)"), kPi, 1e-15);
    CHECK_NEAR(value_of("rad2deg(pi)"), 180.0, 1e-13);
    CHECK_NEAR(value_of("deg2grad(90)"), 100.0, 1e-13);
    CHECK_NEAR(value_of("grad2deg(100)"), 90.0, 1e-13);
    CHECK_NEAR(value_of("frac(-2.75)"), -0.75, 1e-15);
    CHECK_NEAR(value_of("frac(2.75)"), 0.75, 1e-15);
    CHECK(value_of("sgn(-4)") == -1.0);
    CHECK_NEAR(value_of("expm1(1e-10)"), 1.00000000005e-10, 1e-24);
    CHECK_NEAR(value_of("log1p(1e-10)"), 9.9999999995e-11, 1e-24);
    CHECK_NEAR(value_of("erfc(0.5)"), 1.0 - std::erf(0.5), 1e-15);
    CHECK_NEAR(value_of("ncdf(0)"), 0.5, 1e-15);
    CHECK_NEAR(value_of("ncdf(1.959963984540054)"), 0.975, 1e-12);
    CHECK_NEAR(value_of("lgamma(5)"), std::log(24.0), 1e-13);
    CHECK_NEAR(value_of("sinc(0)"), 1.0, 0.0);
    CHECK_NEAR(value_of("sinc(pi)"), 0.0, 1e-16);
    CHECK_NEAR(value_of("logn(8, 2)"), 3.0, 1e-15);
    CHECK_NEAR(value_of("root(27, 3)"), 3.0, 1e-14);
    CHECK_NEAR(value_of("nroot(16, 4)"), 2.0, 1e-14);
    CHECK_NEAR(value_of("root(-8, 3)"), -2.0, 1e-14);         // odd roots of negatives
    CHECK(std::isnan(value_of("root(-8, 2)")));
    CHECK_NEAR(value_of("roundn(3.14159, 2)"), 3.14, 1e-15);
    CHECK_NEAR(value_of("roundn(1234.5, -2)"), 1200.0, 1e-12);
    CHECK(value_of("equal(0.1 + 0.2, 0.3)") == 1.0);
    CHECK(value_of("0.1 + 0.2 == 0.3") == 0.0);               // == is exact
    CHECK(value_of("not_equal(1, 2)") == 1.0);
    CHECK(value_of("inrange(1, 2, 3)") == 1.0);
    CHECK(value_of("inrange(1, 4, 3)") == 0.0);
    CHECK(value_of("iclamp(1, 4, 9)") == 1.0);                // inside: moved to the nearer end
    CHECK(value_of("iclamp(1, 7, 9)") == 9.0);
    CHECK(value_of("iclamp(1, 12, 9)") == 12.0);              // outside: unchanged
    CHECK(value_of("iclamp(1, -3, 9)") == -3.0);
}

TEST_CASE(language, named_constants) {
    CHECK(value_of("inf") == kInf);
    CHECK(value_of("-inf") == -kInf);
    CHECK(std::isnan(value_of("nan")));
    CHECK(value_of("true") == 1.0);
    CHECK(value_of("false") == 0.0);
    CHECK(value_of("true and not false") == 1.0);
    CHECK(value_of("x < inf", 1e300) == 1.0);
}

// --- parameters -----------------------------------------------------------------------

TEST_CASE(language, parameters_are_constants_of_the_formula) {
    CompileOptions options;
    options.parameters = {{"a", 2.0}, {"b", -1.0}, {"freq", 3.0}};
    ParseError error;
    const auto e = compile("a*x + b + sin(freq*x)", &error, options);
    CHECK(e.has_value());
    if (e) CHECK_NEAR((*e)(0.5), 2.0 * 0.5 - 1.0 + std::sin(1.5), 1e-15);
    // Without the parameters the names are unknown.
    CHECK(!compile("a*x").has_value());
    // A parameter cannot be assigned or redeclared.
    CHECK(!compile("a := 3", &error, options).has_value());
    CHECK(contains(error.message, "parameter"));
    CHECK(error.position == 0);
    CHECK(!compile("var b := 3", &error, options).has_value());
    CHECK(error.position == 4);
    // A parameter is folded in: "a*x + b" with a, b constants is x*2 - 1, two instructions plus the return.
    const auto simple = compile("a*x + b", nullptr, options);
    CHECK(simple.has_value());
    if (simple) CHECK(simple->instruction_count() == 3);
}

// --- simplifier ------------------------------------------------------------------------

TEST_CASE(language, simplifier_folds_constants) {
    CHECK(compile("2*3 + 4*5")->instruction_count() == 1);     // just the return of the constant 26
    CHECK(compile("sin(pi/2) + sqrt(16)")->instruction_count() == 1);
    CHECK(compile("sum(1, 2, 3)")->instruction_count() == 1);
    CHECK(compile("1 < 2 ? 5 : 6")->instruction_count() == 1);
    CHECK(compile("x*1 + 0")->instruction_count() == 1);       // x
    CHECK(compile("x^1")->instruction_count() == 1);
    CHECK(compile("--x")->instruction_count() == 1);
    CHECK(compile("0 and x")->instruction_count() == 1);       // constant 0
    CHECK(compile("1 or x")->instruction_count() == 1);
    CHECK(compile("x^2")->instruction_count() == 2);           // square, return
    CHECK(compile("x^2")->disassemble().find("square") != std::string::npos);
    CHECK(compile("x^3")->disassemble().find("cube") != std::string::npos);
    CHECK(!compile("2*3")->uses_x());
    CHECK(compile("x + 1")->uses_x());
    const CompileOptions plain{{}, false};
    CHECK(compile("2*3 + 4*5", nullptr, plain)->instruction_count() == 4);
    CHECK(value_of("2*3 + 4*5") == 26.0);
}

TEST_CASE(language, simplifier_keeps_what_it_must) {
    // x*0 is NaN for infinite x and 0/0 for a pole, so it is not folded away.
    CHECK(std::isnan(value_of("x*0", kInf)));
    CHECK(value_of("x^0 - 1", 0.0) == 0.0);
    CHECK(value_of("x^0", kNaN) == 1.0);                       // pow(NaN, 0) = 1
    // 0/0 stays NaN, folded or not.
    CHECK(std::isnan(value_of("0/0")));
    // A dead branch that assigns does not leak into the other.
    CHECK(value_of("a := 1; 0 ? (a := 9) : 2; a") == 1.0);
    // Effects in a constant-condition branch that is taken still happen.
    CHECK(value_of("a := 1; 1 ? (a := 9) : 2; a") == 9.0);
}

// --- reference comparison with plain C++ ---------------------------------------------

TEST_CASE(language, programs_match_reference_code) {
    struct Case {
        const char* formula;
        double (*reference)(double);
    };
    const Case cases[] = {
        {"x < 0 ? -x : x", [](double x) { return x < 0 ? -x : x; }},
        {"if (x > 1) x^2; else if (x > 0) x; else 0;", [](double x) { return x > 1 ? x * x : (x > 0 ? x : 0.0); }},
        {"a := x*x; b := a*a; b - 2*a + 1", [](double x) { const double a = x * x; return a * a - 2 * a + 1; }},
        {"(x > -1 and x < 1) * (1 - x^2)", [](double x) { return (x > -1 && x < 1) ? 1 - x * x : 0.0; }},
        {"s := 0; for (var k := 1; k <= 20; k += 1) s += sin(k*x)/k; s",
         [](double x) {
             double s = 0;
             for (int k = 1; k <= 20; ++k) s += std::sin(k * x) / k;
             return s;
         }},
        {"max(x, x^2, x^3) - min(x, x^2, x^3)",
         [](double x) { return std::max({x, x * x, x * x * x}) - std::min({x, x * x, x * x * x}); }},
        {"t := floor(x); x - t - 0.5", [](double x) { return x - std::floor(x) - 0.5; }},
    };
    for (const Case& c : cases) {
        const auto e = compile(c.formula);
        CHECK_MSG(e.has_value(), c.formula);
        if (!e) continue;
        for (int i = -300; i <= 300; ++i) {
            const double x = i * 0.0137;
            CHECK_MSG(same((*e)(x), c.reference(x), 1e-13), c.formula << " at x = " << x << ": " << (*e)(x) << " vs " << c.reference(x));
        }
    }
}

// --- differential test: simplified and plain programs agree --------------------------------

namespace {

// A small deterministic generator of random formulas.
struct Random {
    std::uint64_t state = 0x9E3779B97F4A7C15ull;
    std::uint32_t next() {
        state = state * 6364136223846793005ull + 1442695040888963407ull;
        return static_cast<std::uint32_t>(state >> 33);
    }
    int below(int n) { return static_cast<int>(next() % static_cast<std::uint32_t>(n)); }
};

std::string random_formula(Random& rng, int depth) {
    static const char* const leaves[] = {"x", "x", "1", "2", "0.5", "3", "pi", "0", "-1"};
    if (depth <= 0 || rng.below(5) == 0) return leaves[rng.below(9)];
    auto sub = [&] { return random_formula(rng, depth - 1); };
    switch (rng.below(16)) {
    case 0: return "(" + sub() + " + " + sub() + ")";
    case 1: return "(" + sub() + " - " + sub() + ")";
    case 2: return "(" + sub() + " * " + sub() + ")";
    case 3: return "(" + sub() + " / " + sub() + ")";
    case 4: return "(" + sub() + ")^2";
    case 5: return "(" + sub() + ")^3";
    case 6: return "sin(" + sub() + ")";
    case 7: return "abs(" + sub() + ")";
    case 8: return "(" + sub() + " < " + sub() + " ? " + sub() + " : " + sub() + ")";
    case 9: return "(" + sub() + " > " + sub() + " and " + sub() + " <= " + sub() + ")";
    case 10: return "max(" + sub() + ", " + sub() + ", " + sub() + ")";
    case 11: return "(-" + sub() + ")";
    case 12: return "(not " + sub() + ")";
    case 13: return "floor(" + sub() + ")";
    case 14: return "{ t := " + sub() + "; t * t - t }";
    default: return "(" + sub() + " or " + sub() + ")";
    }
}

}  // namespace

TEST_CASE(language, simplified_and_plain_programs_agree) {
    Random rng;
    const CompileOptions plain{{}, false};
    int compiled = 0;
    for (int n = 0; n < 1500; ++n) {
        const std::string text = random_formula(rng, 5);
        const auto fast = compile(text);
        const auto slow = compile(text, nullptr, plain);
        CHECK_MSG(fast.has_value() == slow.has_value(), text);
        if (!fast || !slow) continue;
        ++compiled;
        CHECK_MSG(fast->instruction_count() <= slow->instruction_count(), text);
        for (int i = -12; i <= 12; ++i) {
            const double x = i * 0.37;
            CHECK_MSG(same((*fast)(x), (*slow)(x), 1e-12), text << " at x = " << x << ": " << (*fast)(x) << " vs " << (*slow)(x));
        }
    }
    CHECK(compiled > 1400);
}

TEST_CASE(language, blockwise_evaluation_matches_pointwise) {
    Random rng;
    rng.state ^= 12345;
    for (int n = 0; n < 400; ++n) {
        const std::string text = random_formula(rng, 5);
        const auto e = compile(text);
        CHECK_MSG(e.has_value(), text);
        if (!e) continue;
        // Counts around the block size, including 0 and a partial last block.
        for (std::size_t count : {std::size_t{0}, std::size_t{1}, std::size_t{15}, std::size_t{16}, std::size_t{17}, std::size_t{100}}) {
            std::vector<double> xs(count), ys(count, -777.0);
            for (std::size_t i = 0; i < count; ++i) xs[i] = -3.0 + 0.071 * static_cast<double>(i);
            e->evaluate_many(xs.data(), ys.data(), count);
            for (std::size_t i = 0; i < count; ++i)
                CHECK_MSG(same(ys[i], (*e)(xs[i])), text << " at x = " << xs[i] << " (count " << count << ")");
        }
    }
}

TEST_CASE(language, blockwise_evaluation_with_control_flow) {
    // Programs with loops are not straight-line and fall back to pointwise evaluation.
    const auto loop = compile("s := 0; for (var k := 1; k <= 5; k += 1) s += k*x; s");
    CHECK(loop.has_value());
    if (!loop) return;
    CHECK(!loop->is_straight_line());
    std::vector<double> xs = {0.0, 1.0, 2.0, 3.0}, ys(4);
    loop->evaluate_many(xs.data(), ys.data(), 4);
    for (std::size_t i = 0; i < 4; ++i) CHECK(ys[i] == 15.0 * xs[i]);
    const auto plain = compile("sin(x)*x + 1");
    CHECK(plain.has_value());
    if (plain) CHECK(plain->is_straight_line());
    const auto branchy = compile("x > 0 ? x : -x");
    CHECK(branchy.has_value());
    if (branchy) CHECK(!branchy->is_straight_line());
}

// --- robustness ---------------------------------------------------------------------------

TEST_CASE(language, random_text_never_crashes) {
    Random rng;
    static const char alphabet[] = "xyz019.e+-*/%^()[]{},;:?<>=!&| \tabdfilnorstw_\"#";
    for (int n = 0; n < 20000; ++n) {
        const int length = rng.below(40);
        std::string text;
        for (int i = 0; i < length; ++i) text += alphabet[rng.below(static_cast<int>(sizeof alphabet) - 1)];
        ParseError error;
        const auto e = compile(text, &error);
        if (e) {
            (void)(*e)(0.7);
        } else {
            CHECK_MSG(error.position <= text.size() && !error.message.empty(), "'" << text << "'");
        }
    }
}

TEST_CASE(language, random_token_soup_never_crashes) {
    Random rng;
    static const char* const words[] = {"if", "else", "while", "for", "var", "switch", "case", "default", "and", "or",
                                        "not", "x", "a", "sin", "sum", "(", ")", "{", "}", ";", ":", "?", ",", ":=",
                                        "+=", "<", "==", "1", "2.5", "+", "-", "*", "/", "^", "!", "&", "|"};
    const int count = static_cast<int>(sizeof words / sizeof words[0]);
    for (int n = 0; n < 20000; ++n) {
        const int length = 1 + rng.below(14);
        std::string text;
        for (int i = 0; i < length; ++i) text += std::string(words[rng.below(count)]) + " ";
        ParseError error;
        const auto e = compile(text, &error);
        if (e) {
            (void)(*e)(1.5);
        } else {
            CHECK_MSG(error.position <= text.size() && !error.message.empty(), "'" << text << "'");
        }
    }
}

TEST_CASE(language, size_limits) {
    // A formula longer than the limit is rejected before parsing.
    const std::string long_formula(equaplot::kMaxFormulaLength + 1, '1');
    const ParseError e = error_of(long_formula);
    CHECK(contains(e.message, "too long"));
    // A long chain right at the limit still compiles and runs.
    std::string chain = "x";
    while (chain.size() + 4 <= equaplot::kMaxFormulaLength) chain += "+x*1";
    CHECK(compile(chain).has_value());
    // Nested braces, conditionals and blocks hit the nesting limit, not the stack.
    CHECK(contains(error_of(std::string(3000, '{')).message, "nested too deeply"));
    std::string elses;
    for (int i = 0; i < 250; ++i) elses += "if (x) 1; else ";
    CHECK(contains(error_of(elses + "2").message, "nested too deeply"));
    CHECK(contains(error_of(std::string(3000, '!') + "x").message, "nested too deeply"));
    std::string ternary;
    for (int i = 0; i < 450; ++i) ternary += "x ? 1 : ";
    CHECK(contains(error_of(ternary + "2").message, "nested too deeply"));
    // Many distinct numbers exhaust the constant pool with a clear error.
    std::string numbers = "0";
    for (int i = 1; i < 400; ++i) numbers += "+x*" + std::to_string(i) + ".5";
    CHECK(contains(error_of(numbers).message, "too complex"));
    // Deeply parenthesised but within the limit is fine.
    CHECK(compile("((((((((((((((((((((x))))))))))))))))))))").has_value());
}

TEST_CASE(language, errors_carry_the_column_of_the_problem) {
    struct Case {
        const char* formula;
        std::size_t position;
        const char* fragment;
    };
    const Case cases[] = {
        {"x ? 1", 5, "expected ':'"},
        {"x ? 1 2", 6, "expected ':'"},
        {"x ? 1 : ", 8, "ends too early"},
        {"1 +* 2", 3, "expected a value before '*'"},
        {"x and", 5, "ends too early"},
        {"x and and x", 6, "unexpected keyword 'and'"},
        {"else", 0, "unexpected keyword 'else'"},
        {"if (x) 1; else", 14, "ends too early"},
        {"if (x, 1, 2, 3)", 11, "','"},
        {"switch { x }", 9, "expected 'case' or 'default'"},
        {"switch { }", 0, "no cases"},
        {"switch { default: 1; default: 2 }", 21, "only one default"},
        {"a := 1 b := 2", 7, "missing operator before 'b'"},
        {"1 : 2", 2, "':'"},
        {"foo := bar(1)", 7, "unknown function 'bar'"},
        {"x ? y : 1", 4, "unknown name 'y'"},
        {"sum(1, 2", 8, "missing ')'"},
        {"sum(1,", 6, "ends too early"},
        {"1 <", 3, "ends too early"},
        {"! ", 2, "ends too early"},
    };
    for (const Case& c : cases) {
        const ParseError e = error_of(c.formula);
        CHECK_MSG(!e.message.empty(), "'" << c.formula << "' compiled");
        CHECK_MSG(e.position == c.position, "'" << c.formula << "' position " << e.position << ": " << e.message);
        CHECK_MSG(contains(e.message, c.fragment), "'" << c.formula << "' message: " << e.message);
    }
}

TEST_CASE(language, arithmetic_core_is_unchanged) {
    // Behaviour of the arithmetic core is unchanged by the larger language.
    CHECK(value_of("2^3^2") == 512.0);
    CHECK(value_of("-2^2") == -4.0);
    CHECK(value_of("2^-1") == 0.5);
    CHECK(value_of("-7 % 3") == 2.0);
    CHECK(value_of("clamp(-1.0, sin(2*pi*x) + cos(x/2*pi), +1.0)", 0.3) <= 1.0);
}
