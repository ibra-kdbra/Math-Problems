// Differentiation and simplification: symbolic derivatives against central differences, exact
// forms of simple derivatives, simplification that keeps the value (also on random trees), and
// letters other than x.

#include <cmath>
#include <initializer_list>
#include <string>

#include "calculus.hpp"
#include "check.hpp"
#include "parser.hpp"
#include "printer.hpp"

using namespace calc;

namespace {

Expr read(const char* text) { return parse(text).expression; }

// f' from the simplified symbolic derivative against (f(x+h) - f(x-h)) / 2h.
void check_first(const char* text, std::initializer_list<double> points = {0.5, 1.0, 1.7, 2.0}) {
    const Expr f = read(text);
    const Expr df = simplify(derivative(f));
    double worst = 0;
    for (double x : points) {
        const double h = 1e-5;
        const double numeric = (evaluate(f, x + h) - evaluate(f, x - h)) / (2 * h);
        worst = std::fmax(worst, std::fabs(numeric - evaluate(df, x)) / std::fmax(1.0, std::fabs(numeric)));
    }
    CHECK(worst < 1e-6, "d/dx %-34s max relative error %.1e   (%s)", text, worst, to_text(df).c_str());
}

void check_second(const char* text, std::initializer_list<double> points = {0.6, 1.2, 1.9}) {
    const Expr f = read(text);
    const Expr d2 = nth_derivative(f, 2);
    double worst = 0;
    for (double x : points) {
        const double h = 1e-4;
        const double numeric = (evaluate(f, x + h) - 2 * evaluate(f, x) + evaluate(f, x - h)) / (h * h);
        worst = std::fmax(worst, std::fabs(numeric - evaluate(d2, x)) / std::fmax(1.0, std::fabs(numeric)));
    }
    CHECK(worst < 1e-5, "d2/dx2 %-32s max relative error %.1e", text, worst);
}

void check_form(const char* text, const char* expected) {
    const std::string got = to_text(simplify(derivative(read(text))));
    CHECK(got == expected, "d/dx %-14s = %-22s (expected %s)", text, got.c_str(), expected);
}

void check_simplified(const char* text, const char* expected) {
    const std::string got = to_text(simplify(read(text)));
    CHECK(got == expected, "%-24s simplifies to %-12s (expected %s)", text, got.c_str(), expected);
}

std::uint64_t random_state = 2026;

unsigned random_below(unsigned bound) {
    random_state = random_state * 6364136223846793005ULL + 1442695040888963407ULL;
    return static_cast<unsigned>(random_state >> 33) % bound;
}

Expr random_tree(int depth) {
    if (depth == 0 || random_below(4) == 0) {
        switch (random_below(5)) {
            case 0: return number(static_cast<std::int64_t>(random_below(5)));
            case 1: return number(*Number::rational(static_cast<std::int64_t>(random_below(7)) - 3, 2));
            case 2: return constant(Constant::Pi);
            default: return variable('x');
        }
    }
    switch (random_below(8)) {
        case 0: return add(random_tree(depth - 1), random_tree(depth - 1));
        case 1: return subtract(random_tree(depth - 1), random_tree(depth - 1));
        case 2: return multiply(random_tree(depth - 1), random_tree(depth - 1));
        case 3: return divide(random_tree(depth - 1), random_tree(depth - 1));
        case 4: return power(random_tree(depth - 1), number(static_cast<std::int64_t>(random_below(4))));
        case 5: return negate(random_tree(depth - 1));
        default: return call(kAllFunctions[random_below(static_cast<unsigned>(kAllFunctions.size()))], random_tree(depth - 1));
    }
}

}  // namespace

int main() {
    check_first("3 - x^2");                     // -2x: the sign of 0 - f survives
    check_first("5 - sin(x)");
    check_first("x^3 - 2*x + 1");
    check_first("sin(x^2)");
    check_first("x*ln(x)");
    check_first("cos(x)/x");
    check_first("2^x");
    check_first("x^x");
    check_first("(x - 3)^2 * (7 - x) + x^2");   // assets/simple.math
    check_first("sin(x) + cos(x^2) / 3");       // assets/trig.math
    check_first("cos(3*x)");
    check_first("ln(x^2+1)", {-1.5, -0.3, 0.4, 2.0});
    check_first("x/(x+1)");
    check_first("sin(x)*cos(x)", {-2.0, -0.5, 0.5, 2.0});
    check_first("-x^2 + 2*-x", {-1.0, 0.5, 2.0});
    check_first("x^2^3", {0.5, 1.1, 1.3});
    check_first("2^-x", {-1.0, 0.0, 1.5});
    check_first("x - (x + 1)*x", {-1.0, 0.5, 2.0});
    check_first("(x-1)/(x+1)^2", {0.0, 0.5, 3.0});
    check_first("tan(x)", {-1.0, 0.3, 1.2});
    check_first("asin(x/3) + acos(x/4)", {-1.0, 0.3, 1.5});
    check_first("atan(x^2)", {-1.0, 0.3, 1.5});
    check_first("sinh(x) * cosh(2*x) - tanh(x)", {-1.0, 0.3, 1.5});
    check_first("exp(-x^2/2)", {-1.0, 0.3, 1.5});
    check_first("sqrt(1 + x^2)", {-1.0, 0.3, 1.5});
    check_first("x^(1/3)", {0.5, 1.0, 8.0});
    check_first("e^(2*x) * pi", {-1.0, 0.3, 1.5});
    check_first("x^sin(x)");
    check_first("ln(ln(x+3))");

    for (const char* text : {"sin(x^2)", "x^x", "x/(x+1)", "ln(x^2+1)", "tan(x)", "sqrt(x)*exp(-x)", "atan(x)"})
        check_second(text);

    check_form("x^3", "3*x^2");
    check_form("sin(x)", "cos(x)");
    check_form("ln(x)", "1/x");
    check_form("exp(x)", "exp(x)");
    check_form("sqrt(x)", "1/(2*sqrt(x))");
    check_form("x^(1/3)", "1/(3*x^(2/3))");
    check_form("7", "0");
    check_form("y*x", "y");                    // other letters are constants
    check_form("y", "0");
    check_form("a*x^2 + b*x + c", "2*a*x+b");

    // (x - 3)^2 has a derivative at 0 although ln(x - 3) is undefined there: the power rule for a
    // constant exponent is used, not the general one
    const double slope = evaluate(simplify(derivative(read("(x - 3)^2"))), 0.0);
    CHECK(slope == -6, "d/dx (x-3)^2 at 0 = %g (expected -6)", slope);

    check_simplified("0*x + 1*x - 0", "x");
    check_simplified("x^1 + x^0", "x+1");
    check_simplified("2*3 + x*(4/2)", "2*x+6");
    check_simplified("x*x*x", "x^3");
    check_simplified("x + x + 2*x", "4*x");
    check_simplified("x - x", "0");
    check_simplified("x^3 / x", "x^2");
    check_simplified("(x+1)/(x+1)^3", "1/(x+1)^2");
    check_simplified("y*x - x*y", "0");
    check_simplified("--x", "x");
    check_simplified("ln(1) + x^(2-1)", "x");
    check_simplified("ln(exp(x))", "x");
    check_simplified("sqrt(4) + cos(0)", "3");
    check_simplified("sqrt(2)", "sqrt(2)");
    check_simplified("0.5 * x", "(1/2)*x");

    // Wherever a random tree has a finite value, its simplified form has the same value.
    int compared = 0, mismatches = 0;
    for (int round = 0; round < 3000; ++round) {
        const Expr tree = random_tree(4);
        const Expr simple = simplify(tree);
        for (double x : {-1.3, 0.4, 0.9, 2.2}) {
            const double expected = evaluate(tree, x);
            if (!std::isfinite(expected) || std::fabs(expected) > 1e6) continue;   // near a pole the rounding dominates
            // skip ill-conditioned points (cos of a huge argument): a 1e-12 change of x moves the value
            if (!check::close(evaluate(tree, x * (1 + 1e-12)), expected, 1e-7)) continue;
            ++compared;
            if (!check::close(evaluate(simple, x), expected, 1e-9)) {
                if (++mismatches <= 3) std::printf("      %s -> %s at %g\n", to_text(tree).c_str(), to_text(simple).c_str(), x);
            }
        }
    }
    CHECK(mismatches == 0 && compared > 4000, "simplify keeps the value of 3000 random trees (%d values, %d mismatches)",
          compared, mismatches);

    // Derivatives of random trees against central differences where the tree is smooth enough
    int derivative_checks = 0, derivative_failures = 0;
    for (int round = 0; round < 2000; ++round) {
        const Expr tree = random_tree(3);
        const Expr d = simplify(derivative(tree));
        for (double x : {-0.8, 0.35, 1.45}) {
            const double h = 1e-6;
            const double left = evaluate(tree, x - h), mid = evaluate(tree, x), right = evaluate(tree, x + h);
            const double symbolic = evaluate(d, x);
            if (!std::isfinite(left) || !std::isfinite(mid) || !std::isfinite(right) || !std::isfinite(symbolic)) continue;
            if (std::fabs(symbolic) > 1e4 || std::fabs(mid) > 1e4) continue;           // too steep for a difference
            const double numeric = (right - left) / (2 * h);
            // a second difference estimate tells how far the first one can be trusted
            const double curvature = std::fabs(right - 2 * mid + left) / (h * h);
            if (curvature > 1e4) continue;
            ++derivative_checks;
            if (!check::close(numeric, symbolic, 1e-4)) {
                if (++derivative_failures <= 3)
                    std::printf("      d/dx %s = %s at %g: %.10g vs %.10g\n", to_text(tree).c_str(), to_text(d).c_str(), x,
                                symbolic, numeric);
            }
        }
    }
    CHECK(derivative_failures == 0 && derivative_checks > 2000,
          "derivatives of 2000 random trees agree with central differences (%d points, %d failures)", derivative_checks,
          derivative_failures);

    return check::finish();
}
