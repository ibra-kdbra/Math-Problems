// Parser regression test: every binary operator, chained and mixed, evaluated at known points.
// Build and run with `make test`.

#include <cmath>
#include <cstdio>

#include "lib/bin_tree.h"
#include "lib/grammar.h"

struct Case {
    const char* expression;
    double x;
    double expected;
};

static const Case CASES[] = {
    {"x + 2", 5, 7},
    {"x - 2", 5, 3},
    {"x * 3", 4, 12},
    {"x / 4", 8, 2},
    {"x ^ 2", 3, 9},
    {"x + 2 - 3", 5, 4},         // chained additive operators
    {"x - 1 - 1", 5, 3},         // left associativity of '-'
    {"x * 3 / 2", 4, 6},         // chained multiplicative operators
    {"x / 2 / 2", 8, 2},         // left associativity of '/'
    {"2 * 3 + 4 * 5", 0, 26},    // precedence of '*' over '+'
    {"(x - 3)^2 * (7 - x) + x^2", 2, 9},  // assets/simple.math
};

int main() {
    int failures = 0;
    for (const Case& c : CASES) {
        LexStack stack = lexify(c.expression);
        int caret = 0;
        Equation* equation = parse(stack, &caret);
        int err = 0;
        double value = equation ? Equation_calculate(equation, c.x, &err) : NAN;
        bool ok = equation != NULL && err == 0 && std::fabs(value - c.expected) < 1e-9;
        std::printf("%s  %-28s at x = %-3g -> %g (expected %g)\n", ok ? "ok  " : "FAIL", c.expression, c.x,
                    value, c.expected);
        failures += !ok;
        if (equation) Equation_dtor(&equation);
        LexStack_dtor(&stack);
    }
    std::printf("%d of %zu cases failed\n", failures, sizeof(CASES) / sizeof(CASES[0]));
    return failures == 0 ? 0 : 1;
}
