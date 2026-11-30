// Differentiation tests: symbolic derivatives checked against central finite differences,
// derivatives of other variables, and rejection of unknown function names. Run with `make test`.

#include <cmath>
#include <cstdio>
#include <initializer_list>

#include "lib/bin_tree.h"
#include "lib/grammar.h"

static int failures = 0;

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
static void check_derivative(const char* text) {
    Equation* f = parse_text(text);
    Equation* df = f ? Equation_diff(f, 'x') : NULL;
    if (df) Equation_simplify(df);
    double worst = f && df ? 0.0 : INFINITY;
    for (double x : {0.5, 1.0, 1.7, 2.0}) {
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

    std::printf("%d failure(s)\n", failures);
    return failures ? 1 : 0;
}
