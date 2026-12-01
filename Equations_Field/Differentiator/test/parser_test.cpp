// Parser: precedence and associativity of every operator, unary minus, functions and constants,
// syntax errors with their column, the text printer's round trip, and random input.

#include <cmath>
#include <numbers>
#include <string>

#include "check.hpp"
#include "limits.hpp"
#include "stack.hpp"
#include "parser.hpp"
#include "printer.hpp"

using namespace calc;

namespace {

struct Case {
    const char* text;
    double x;
    double expected;
};

const Case kValues[] = {
    {"x + 2", 5, 7},
    {"x - 2", 5, 3},
    {"x * 3", 4, 12},
    {"x / 4", 8, 2},
    {"x ^ 2", 3, 9},
    {"x + 2 - 3", 5, 4},
    {"x - 1 - 1", 5, 3},               // '-' is left associative
    {"x * 3 / 2", 4, 6},
    {"x / 2 / 2", 8, 2},               // '/' is left associative
    {"2 * 3 + 4 * 5", 0, 26},
    {"1 + 2 * 3", 0, 7},
    {"(1 + 2) * 3", 0, 9},
    {"((x))", 4, 4},
    {"(x - 3)^2 * (7 - x) + x^2", 2, 9},   // assets/simple.math
    {"2^3^2", 0, 512},                 // '^' is right associative: 2^(3^2)
    {"x^2^3", 2, 256},
    {"(2^3)^2", 0, 64},
    {"2*x^2", 3, 18},                  // '^' binds tighter than '*'
    {"-x", 3, -3},
    {"-x^2", 3, -9},                   // -(x^2)
    {"(-x)^2", 3, 9},
    {"-(x+1)^2", 2, -9},
    {"2*-x", 3, -6},
    {"x - -1", 3, 4},
    {"--x", 3, 3},
    {"2^-1", 0, 0.5},
    {"2^-x^2", 1, 0.5},                // 2^(-(x^2))
    {".5 + x", 1, 1.5},
    {"1e-3 * x", 2, 0.002},
    {"2.5E2", 0, 250},
    {"sin(0) + cos(0) + ln(1)", 0, 1},
    {"exp(0) + sqrt(4) + tan(0)", 0, 3},
    {"sinh(0) + cosh(0) + tanh(0)", 0, 1},
    {"asin(1) - acos(0) + atan(0)", 0, 0},
    {"2 * pi", 0, 2 * std::numbers::pi},
    {"ln(e)", 0, 1},
    {"e^x", 1, std::numbers::e},
    {"a * x + b", 2, 0},               // other letters are 0 unless bound
};

struct Error {
    const char* text;
    std::size_t column;
};

const Error kErrors[] = {
    {"", 1},                           // empty input
    {"-", 2},
    {"(", 2},
    {"x +", 4},
    {"(x", 3},
    {"sin(x", 6},
    {"x)", 2},
    {"sin x", 5},                      // '(' expected after the function name
    {"x x", 3},                        // no implicit multiplication
    {"2 ^", 4},
    {"*x", 1},
    {"foo(x)", 1},                     // unknown name
    {"sin(x) + son(x)", 10},
    {"X", 1},                          // variables are lower-case letters
    {"x @ 2", 3},                      // unknown character
    {"2e", 2},                         // the number 2, then Euler's number: missing operator
    {"1.2.3", 4},
};

bool same_value(double a, double b) { return check::close(a, b, 1e-12); }

std::uint64_t random_state = 12345;

unsigned random_below(unsigned bound) {
    random_state = random_state * 6364136223846793005ULL + 1442695040888963407ULL;
    return static_cast<unsigned>(random_state >> 33) % bound;
}

}  // namespace

int main() {
    for (const Case& c : kValues) {
        const ParseResult r = parse(c.text);
        const double value = r.ok() ? evaluate(r.expression, c.x) : std::nan("");
        CHECK(r.ok() && same_value(value, c.expected), "%-30s at x = %-3g -> %.12g (expected %.12g)", c.text, c.x, value,
              c.expected);
    }

    for (const Error& e : kErrors) {
        const ParseResult r = parse(e.text);
        const std::size_t column = r.error ? r.error->column : 0;
        CHECK(!r.ok() && column == e.column, "'%s' is rejected at column %zu (expected %zu): %s", e.text, column, e.column,
              r.error ? r.error->message.c_str() : "(accepted)");
    }

    const std::string message = describe(*parse("sin(x").error, "sin(x");
    CHECK(message == "Error: expected ')' at column 6.\n  sin(x\n       ^\n", "error message with a caret:\n%s", message.c_str());

    std::string deep(5000, '(');
    deep += "x" + std::string(5000, ')');
    CHECK(!parse(deep).ok(), "5000 nested brackets are refused instead of exhausting the stack");
    CHECK(parse("((((((((((x))))))))))").ok(), "ten nested brackets are fine");

    // Limits on what comes from outside
    {
        const std::string longest(limits::kMaxInputChars, ' ');
        const ParseResult spaces = parse(longest + "x");
        CHECK(!spaces.ok() && spaces.error->column == limits::kMaxInputChars + 1 && spaces.error->message.find("longer than 100000") != std::string::npos,
              "an expression over %zu characters is refused: %s", limits::kMaxInputChars, spaces.error ? spaces.error->message.c_str() : "(accepted)");
        CHECK(parse(std::string(limits::kMaxInputChars - 1, ' ') + "x").ok(), "an expression of exactly the limit is accepted");
        std::string chain = "x";
        for (int i = 0; i < 2 * limits::kMaxTreeDepth; ++i) chain += "+x";
        const ParseResult too_deep = parse(chain);
        CHECK(!too_deep.ok() && too_deep.error->message == "expression nested too deeply", "a chain of %d terms is refused: %s", 2 * limits::kMaxTreeDepth + 1,
              too_deep.error ? too_deep.error->message.c_str() : "(accepted)");
        std::string powers = "x";
        for (int i = 0; i < limits::kMaxTreeDepth; ++i) powers += "^x";
        CHECK(!parse(powers).ok(), "a tower of %d powers is refused", limits::kMaxTreeDepth);
        std::string products = "x";
        for (int i = 0; i < limits::kMaxTreeDepth; ++i) products += "*x/x";
        CHECK(!parse(products).ok(), "a long product chain is refused");
        CHECK(!parse("1e999").ok() && parse("1e999").error->message.find("too large") != std::string::npos && !parse("x*9e9999999999").ok(),
              "numbers that overflow a double are refused");
        CHECK(parse("1e308").ok() && parse("2.5e-320").ok(), "the largest and the denormal numbers are accepted");
        std::string accepted = "x";
        for (int i = 0; i < limits::kMaxTreeDepth - 10; ++i) accepted += "+x";
        CHECK(parse(accepted).ok(), "a chain just inside the depth limit is accepted");
        // errors inside long inputs point at the right column
        const std::string late = std::string(5000, ' ') + "x + @";
        const ParseResult bad = parse(late);
        CHECK(!bad.ok() && bad.error->column == 5005, "an error after 5000 spaces is reported at column %zu", bad.error ? bad.error->column : 0);
    }

    // Exact numbers: decimal literals become fractions
    const ParseResult quarter = parse("0.25");
    CHECK(quarter.ok() && quarter.expression->number.exact() && quarter.expression->number.denominator() == 4,
          "0.25 is the exact fraction 1/4");

    // to_text gives the same value back for every case above
    int round_trips = 0, round_trip_failures = 0;
    for (const Case& c : kValues) {
        const ParseResult r = parse(c.text);
        const ParseResult again = parse(to_text(r.expression));
        ++round_trips;
        if (!again.ok() || !same_value(evaluate(again.expression, c.x), evaluate(r.expression, c.x))) {
            ++round_trip_failures;
            std::printf("      %s -> %s\n", c.text, to_text(r.expression).c_str());
        }
    }
    CHECK(round_trip_failures == 0, "parse(to_text(e)) keeps the value: %d of %d", round_trips - round_trip_failures, round_trips);

    // Random input never crashes (ASan/UBSan watch): a tree, or an error with a position in range
    static const char* const kPieces[] = {"x", "y", "2", "0.5", "+", "-", "*", "/", "^", "(", ")", "sin", "cos", "ln",
                                          "exp", "sqrt", "pi", "e", " ", "@", "1e", ".", "atan"};
    constexpr unsigned kPieceCount = sizeof kPieces / sizeof kPieces[0];
    int parsed = 0, rejected = 0, inconsistent = 0;
    for (int round = 0; round < 20000; ++round) {
        std::string text;
        const unsigned length = random_below(14);
        for (unsigned i = 0; i < length; ++i) text += kPieces[random_below(kPieceCount)];
        const ParseResult r = parse(text);
        if (r.ok()) {
            ++parsed;
            const ParseResult again = parse(to_text(r.expression));
            if (!again.ok() || !same_value(evaluate(again.expression, 0.7), evaluate(r.expression, 0.7))) ++inconsistent;
        } else {
            ++rejected;
            if (!r.error || r.error->column < 1 || r.error->column > text.size() + 1) ++inconsistent;
        }
    }
    CHECK(inconsistent == 0 && parsed > 300, "20000 random inputs: %d parsed and printed back, %d rejected, %d inconsistent",
          parsed, rejected, inconsistent);

    return check::finish();
}
