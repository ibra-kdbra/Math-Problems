// Differentiation tests: symbolic derivatives checked against central finite differences,
// simplification that keeps the value, derivatives of other variables, and rejection of unknown
// function names. Run with `make test`.

#include <cmath>
#include <cstdio>
#include <initializer_list>

#include "lib/bin_tree.h"
#include "lib/grammar.h"
#include "check.h"

static int& failures = test_failures;

static Equation* parse_text(const char* text) {
    LexStack stack = lexify(text);
    int caret = 0;
    Equation* eq = stack.error_at ? NULL : parse(stack, &caret);
    LexStack_dtor(&stack);
    return eq;
}

static double value_at(const Equation* eq, double x) {
    int err = 0;
    return Equation_calculate(eq, x, &err);
}

// d/dx of `text` must agree with a central difference at several points.
static void check_derivative(const char* text, std::initializer_list<double> points = {0.5, 1.0, 1.7, 2.0}) {
    Equation* f = parse_text(text);
    Equation* df = f ? Equation_diff(f, 'x') : NULL;
    if (df) Equation_simplify(df);
    double worst = f && df ? 0.0 : INFINITY;
    for (double x : points) {
        if (!f || !df) break;
        const double h = 1e-5;
        const double numeric = (value_at(f, x + h) - value_at(f, x - h)) / (2 * h);
        const double symbolic = value_at(df, x);
        const double err = std::fabs(numeric - symbolic) / std::fmax(1.0, std::fabs(numeric));
        worst = std::fmax(worst, err);
    }
    const bool ok = worst < 1e-6;
    std::printf("%s  d/dx %-26s max relative error %.2e\n", ok ? "ok  " : "FAIL", text, worst);
    failures += !ok;
    if (df) Equation_dtor(&df);
    if (f) Equation_dtor(&f);
}

int main() {
    check_derivative("3 - x^2");                    // -2x: the sign of 0 - f must survive simplification
    check_derivative("5 - sin(x)");                 // -cos(x)
    check_derivative("x^3 - 2*x + 1");
    check_derivative("sin(x^2)");                   // 2x cos(x^2)
    check_derivative("x*ln(x)");
    check_derivative("cos(x)/x");
    check_derivative("2^x");
    check_derivative("x^x");
    check_derivative("(x - 3)^2 * (7 - x) + x^2");  // assets/simple.math
    check_derivative("sin(x) + cos(x^2) / 3");      // assets/trig.math
    check_derivative("cos(3*x)");
    check_derivative("ln(x^2+1)", {-1.5, -0.3, 0.4, 2.0});
    check_derivative("x/(x+1)");
    check_derivative("sin(x)*cos(x)", {-2.0, -0.5, 0.5, 2.0});
    check_derivative("-x^2 + 2*-x", {-1.0, 0.5, 2.0});   // unary minus
    check_derivative("x^2^3", {0.5, 1.1, 1.3});          // x^(2^3) = x^8: 8x^7
    check_derivative("2^-x", {-1.0, 0.0, 1.5});
    check_derivative("x - (x + 1)*x", {-1.0, 0.5, 2.0});
    check_derivative("(x-1)/(x+1)^2", {0.0, 0.5, 3.0});

    // Second derivatives against a central second difference
    for (const char* text : {"sin(x^2)", "x^x", "x/(x+1)", "ln(x^2+1)"}) {
        Equation* f = parse_text(text);
        Equation* d1 = Equation_diff(f, 'x');
        Equation_simplify(d1);
        Equation* d2 = Equation_diff(d1, 'x');
        Equation_simplify(d2);
        double worst = 0;
        for (double x : {0.6, 1.2, 1.9}) {
            const double h = 1e-4;
            const double numeric = (value_at(f, x + h) - 2 * value_at(f, x) + value_at(f, x - h)) / (h * h);
            worst = std::fmax(worst, std::fabs(numeric - value_at(d2, x)) / std::fmax(1.0, std::fabs(numeric)));
        }
        CHECK(worst < 1e-5, "d2/dx2 %-23s max relative error %.2e", text, worst);
        Equation_dtor(&d2);
        Equation_dtor(&d1);
        Equation_dtor(&f);
    }

    // Simplification must not change the value of an expression
    for (const char* text : {"0*x + 1*x - 0", "x^1 + x^0 + 0^x", "(x - 0)/1 + 0/x", "0 - sin(x)", "2*3 + x*(4/2)",
                             "ln(1) + x^(2-1)", "(x+0)*(1*x)", "3 - x^2"}) {
        Equation* f = parse_text(text);
        Equation* g = Equation_copy(f);
        Equation_simplify(g);
        double worst = 0;
        for (double x : {0.3, 1.0, 2.5}) worst = std::fmax(worst, std::fabs(value_at(f, x) - value_at(g, x)));
        CHECK(worst < 1e-12, "simplify keeps the value of %-22s (max difference %.1e)", text, worst);
        Equation_dtor(&g);
        Equation_dtor(&f);
    }

    // Other variables are constants with respect to x: d/dx (y*x) = y and d/dx y = 0.
    Equation* yx = parse_text("y*x");
    Equation* d = Equation_diff(yx, 'x');
    Equation_simplify(d);
    const bool y_ok = d && d->type == TYPE_VAR && d->value.id == 'y';
    std::printf("%s  d/dx y*x is the variable y\n", y_ok ? "ok  " : "FAIL");
    failures += !y_ok;
    Equation_dtor(&d);
    Equation_dtor(&yx);

    Equation* y = parse_text("y");
    d = Equation_diff(y, 'x');
    Equation_simplify(d);
    const bool zero_ok = d && d->type == TYPE_CONST && std::fabs(d->value.dbl) < 1e-300;
    std::printf("%s  d/dx y is 0\n", zero_ok ? "ok  " : "FAIL");
    failures += !zero_ok;
    Equation_dtor(&d);
    Equation_dtor(&y);

    // Unknown function names are reported instead of being silently skipped.
    for (const char* text : {"tan(x)", "sin(x) + son(x)", "exp(x)"}) {
        LexStack s = lexify(text);
        const bool rejected = s.error_at != NULL;
        std::printf("%s  '%s' is rejected as an unknown function\n", rejected ? "ok  " : "FAIL", text);
        failures += !rejected;
        LexStack_dtor(&s);
    }
    LexStack s = lexify("sin(x) * cos(x) + ln(x)");
    std::printf("%s  'sin(x) * cos(x) + ln(x)' is accepted\n", s.error_at ? "FAIL" : "ok  ");
    failures += s.error_at != NULL;
    LexStack_dtor(&s);

    return TEST_RESULT();
}
