// Parser regression test: every binary operator, chained and mixed, evaluated at known points,
// unary minus, right associative '^', and syntax errors with their column.
// Build and run with `make test`.

#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>

#include "lib/bin_tree.h"
#include "lib/grammar.h"
#include "check.h"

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
    {"1 + 2 * 3", 0, 7},
    {"(1 + 2) * 3", 0, 9},       // brackets
    {"((x))", 4, 4},
    {"(x - 3)^2 * (7 - x) + x^2", 2, 9},  // assets/simple.math
    {"2^3^2", 0, 512},           // right associativity of '^': 2^(3^2)
    {"x^2^3", 2, 256},           // x^(2^3)
    {"(2^3)^2", 0, 64},
    {"2*x^2", 3, 18},            // '^' binds tighter than '*'
    {"-x", 3, -3},               // unary minus
    {"-x^2", 3, -9},             // -(x^2), not (-x)^2
    {"(-x)^2", 3, 9},
    {"-(x+1)^2", 2, -9},
    {"2*-x", 3, -6},
    {"x - -1", 3, 4},
    {"--x", 3, 3},
    {"2^-1", 0, 0.5},            // signed exponent
    {"2^-x^2", 1, 0.5},          // 2^(-(x^2))
    {".5 + x", 1, 1.5},
    {"sin(0) + cos(0) + ln(1)", 0, 1},
};

struct ErrorCase {
    const char* expression;
    long column;                 // 1-based column reported for the error
};

static const ErrorCase ERRORS[] = {
    {"", 1},                     // empty input
    {"-", 2},
    {"(", 2},
    {"x +", 4},
    {"(x", 3},
    {"sin(x", 6},
    {"x)", 2},
    {"sin x", 5},                // '(' expected after the function name
    {"x x", 3},
    {"2 ^", 4},
    {"*x", 1},
    {"tan(x)", 1},               // unknown function: reported by lexify
    {"x @ 2", 3},                // unknown character: reported by lexify
};

static Equation* parse_text(const char* text, LexStack* stack) {
    *stack = lexify(text);
    if (stack->error_at) return NULL;
    int caret = 0;
    return parse(*stack, &caret);
}

int main() {
    for (const Case& c : CASES) {
        LexStack stack = {};
        Equation* equation = parse_text(c.expression, &stack);
        int err = 0;
        const double value = equation ? Equation_calculate(equation, c.x, &err) : NAN;
        CHECK(equation != NULL && err == 0 && std::fabs(value - c.expected) < 1e-9,
              "%-28s at x = %-3g -> %g (expected %g)", c.expression, c.x, value, c.expected);
        if (equation) Equation_dtor(&equation);
        LexStack_dtor(&stack);
    }

    for (const ErrorCase& c : ERRORS) {
        LexStack stack = {};
        Equation* equation = parse_text(c.expression, &stack);
        const long column = LexStack_error_column(&stack);
        const char* message = stack.error_at ? "unknown name or character" : stack.parse_error;
        CHECK(equation == NULL && column == c.column && message != NULL,
              "'%s' is rejected at column %ld (expected %ld): %s", c.expression, column, c.column,
              message ? message : "(no message)");
        if (equation) Equation_dtor(&equation);
        LexStack_dtor(&stack);
    }

    // Random input must never crash the lexer or the parser (run under ASan/UBSan by `make test`):
    // either a tree comes back, or NULL together with an error position.
    static const char* const PIECES[] = {"x", "y", "2", "0.5", "+", "-", "*", "/", "^", "(", ")",
                                         "sin", "cos", "ln", " ", "@", "e"};
    const size_t piece_count = sizeof(PIECES) / sizeof(PIECES[0]);
    unsigned long long state = 12345;
    int parsed = 0, rejected = 0, inconsistent = 0;
    for (int round = 0; round < 5000; ++round) {
        std::string text;
        state = state * 6364136223846793005ULL + 1442695040888963407ULL;
        const size_t length = (size_t)(state >> 33) % 12;
        for (size_t index = 0; index < length; ++index) {
            state = state * 6364136223846793005ULL + 1442695040888963407ULL;
            text += PIECES[(state >> 33) % piece_count];
        }
        LexStack stack = {};
        Equation* equation = parse_text(text.c_str(), &stack);
        if (equation) {
            ++parsed;
            if (Equation_get_error(equation)) ++inconsistent;
            Equation_dtor(&equation);
        } else {
            ++rejected;
            if (LexStack_error_column(&stack) <= 0) ++inconsistent;
        }
        LexStack_dtor(&stack);
    }
    CHECK(inconsistent == 0, "5000 random inputs: %d parsed, %d rejected with a position, %d inconsistent",
          parsed, rejected, inconsistent);

    return TEST_RESULT();
}
