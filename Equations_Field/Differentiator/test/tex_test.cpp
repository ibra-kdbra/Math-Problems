// TeX printer: brackets only where the value needs them, \cdot before a digit, and a round trip
// that reads the printed TeX back with a small evaluator and compares it with the tree's value
// for thousands of random trees and their derivatives.

#include <cctype>
#include <cmath>
#include <cstdlib>
#include <cstring>
#include <numbers>
#include <string>

#include "calculus.hpp"
#include "check.hpp"
#include "parser.hpp"
#include "printer.hpp"

using namespace calc;

namespace {

// -------------------------------------------------------------------------------------------
// Evaluator for the TeX the printer produces:
//   expr   = ['-'] term (('+' | '-') term)*
//   term   = factor ([\cdot] factor)*                      juxtaposition multiplies
//   factor = base ['^' '{' expr '}']
//   base   = number | letter | \pi | '(' expr ')' | \frac{expr}{expr} | \sqrt{expr} | \fn '(' expr ')'
// Letters other than x and e are 0, as in evaluate(). Spaces are skipped.
// -------------------------------------------------------------------------------------------
struct Reader {
    const char* at;
    double x;
    bool ok = true;
};

double read_expr(Reader& r);

void skip_spaces(Reader& r) {
    while (*r.at == ' ') ++r.at;
}

bool accept(Reader& r, const char* token) {
    skip_spaces(r);
    const std::size_t length = std::strlen(token);
    if (std::strncmp(r.at, token, length) != 0) return false;
    r.at += length;
    return true;
}

void expect(Reader& r, const char* token) {
    if (!accept(r, token)) r.ok = false;
}

struct NamedFunction {
    const char* name;
    double (*apply)(double);
};

const NamedFunction kFunctions[] = {
    {"\\arcsin(", [](double u) { return std::asin(u); }}, {"\\arccos(", [](double u) { return std::acos(u); }},
    {"\\arctan(", [](double u) { return std::atan(u); }}, {"\\sinh(", [](double u) { return std::sinh(u); }},
    {"\\cosh(", [](double u) { return std::cosh(u); }},   {"\\tanh(", [](double u) { return std::tanh(u); }},
    {"\\sin(", [](double u) { return std::sin(u); }},     {"\\cos(", [](double u) { return std::cos(u); }},
    {"\\tan(", [](double u) { return std::tan(u); }},     {"\\ln(", [](double u) { return u < 0 ? std::nan("") : std::log(u); }},
};

double read_base(Reader& r) {
    skip_spaces(r);
    if (!r.ok) return std::nan("");
    if (std::isdigit(static_cast<unsigned char>(*r.at))) {
        char* end = nullptr;
        const double value = std::strtod(r.at, &end);
        r.at = end;
        return value;
    }
    if (accept(r, "(")) {
        const double value = read_expr(r);
        expect(r, ")");
        return value;
    }
    if (accept(r, "\\frac{")) {
        const double top = read_expr(r);
        expect(r, "}{");
        const double bottom = read_expr(r);
        expect(r, "}");
        return top / bottom;
    }
    if (accept(r, "\\sqrt{")) {
        const double value = read_expr(r);
        expect(r, "}");
        return value < 0 ? std::nan("") : std::sqrt(value);
    }
    if (accept(r, "\\pi")) return std::numbers::pi;
    for (const NamedFunction& f : kFunctions) {
        if (!accept(r, f.name)) continue;
        const double argument = read_expr(r);
        expect(r, ")");
        return f.apply(argument);
    }
    if (std::isalpha(static_cast<unsigned char>(*r.at))) {
        const char letter = *r.at++;
        return letter == 'x' ? r.x : letter == 'e' ? std::numbers::e : 0.0;
    }
    r.ok = false;
    return std::nan("");
}

double read_factor(Reader& r) {
    const double base = read_base(r);
    if (accept(r, "^{")) {
        const double exponent = read_expr(r);
        expect(r, "}");
        return std::pow(base, exponent);
    }
    return base;
}

bool starts_factor(Reader& r) {
    skip_spaces(r);
    const char c = *r.at;
    return std::isalnum(static_cast<unsigned char>(c)) || c == '(' || (c == '\\' && std::strncmp(r.at, "\\cdot", 5) != 0);
}

double read_term(Reader& r) {
    double value = read_factor(r);
    while (r.ok) {
        if (accept(r, "\\cdot")) value *= read_factor(r);
        else if (starts_factor(r)) value *= read_factor(r);
        else break;
    }
    return value;
}

double read_expr(Reader& r) {
    const bool negative = accept(r, "-");
    double value = read_term(r);
    if (negative) value = -value;
    while (r.ok) {
        if (accept(r, "+")) value += read_term(r);
        else if (accept(r, "-")) value -= read_term(r);
        else break;
    }
    return value;
}

double evaluate_tex(const std::string& text, double x, bool& ok) {
    Reader r{text.c_str(), x};
    const double value = read_expr(r);
    skip_spaces(r);
    ok = r.ok && *r.at == '\0';
    return value;
}

// -------------------------------------------------------------------------------------------

std::uint64_t random_state = 7;

unsigned random_below(unsigned bound) {
    random_state = random_state * 6364136223846793005ULL + 1442695040888963407ULL;
    return static_cast<unsigned>(random_state >> 33) % bound;
}

Expr random_leaf() {
    switch (random_below(7)) {
        case 0: return number(static_cast<std::int64_t>(random_below(4)));
        case 1: return number(*Number::rational(static_cast<std::int64_t>(random_below(9)) - 4, 3));
        case 2: return real(2.5);
        case 3: return constant(random_below(2) ? Constant::Pi : Constant::E);
        case 4: return number(static_cast<std::int64_t>(random_below(5)) - 4);
        default: return variable('x');
    }
}

Expr random_tree(int depth) {
    if (depth == 0 || random_below(4) == 0) return random_leaf();
    switch (random_below(9)) {
        case 0: return add(random_tree(depth - 1), random_tree(depth - 1));
        case 1: return subtract(random_tree(depth - 1), random_tree(depth - 1));
        case 2: return multiply(random_tree(depth - 1), random_tree(depth - 1));
        case 3: return divide(random_tree(depth - 1), random_tree(depth - 1));
        case 4: return power(random_tree(depth - 1), random_below(2) ? random_leaf() : variable('x'));
        case 5: return negate(random_tree(depth - 1));
        default: return call(kAllFunctions[random_below(static_cast<unsigned>(kAllFunctions.size()))], random_tree(depth - 1));
    }
}

}  // namespace

int main() {
    struct Printed {
        const char* text;
        const char* tex;
    };
    static const Printed kPrinted[] = {
        {"x - (x + 1)", "x-(x+1)"},          // the brackets change the value
        {"x - (x - 1)", "x-(x-1)"},
        {"x + (x - 1)", "x+x-1"},            // these do not
        {"(x - 1) - x", "x-1-x"},
        {"3*2^x", "3\\cdot2^{x}"},           // not 32^{x}
        {"x*2^x", "x\\cdot2^{x}"},
        {"2*x", "2x"},
        {"x*2", "x\\cdot2"},
        {"2*(3*x)", "2\\cdot3x"},
        {"2*e", "2\\cdot e"},                // not the number 2e
        {"pi*x", "\\pi x"},
        {"2^3^2", "2^{3^{2}}"},
        {"(2^3)^2", "(2^{3})^{2}"},
        {"x/(x+1)", "\\frac{x}{x+1}"},
        {"(x+1)*(x-1)", "(x+1)(x-1)"},
        {"2*-x", "2(-x)"},
        {"-x^2", "-x^{2}"},
        {"(-x)^2", "(-x)^{2}"},
        {"x + -1", "x-1"},
        {"x - -1", "x-(-1)"},
        {"exp(x)", "e^{x}"},
        {"sqrt(x+1)", "\\sqrt{x+1}"},
        {"sin(x)^2", "(\\sin(x))^{2}"},
        {"x^(1/3)", "x^{\\frac{1}{3}}"},
        {"atan(x)", "\\arctan(x)"},
    };
    for (const Printed& p : kPrinted) {
        const ParseResult r = parse(p.text);
        const std::string tex = r.ok() ? to_tex(r.expression) : "(parse error)";
        CHECK(tex == p.tex, "%-14s is printed as %-18s (expected %s)", p.text, tex.c_str(), p.tex);
    }
    const std::string tiny = to_tex(multiply(real(1.5e-7), variable('x')));
    CHECK(tiny == "1.5\\cdot10^{-7}x", "an inexact 1.5e-7 times x is printed as %s", tiny.c_str());
    const std::string third = to_tex(number(*Number::rational(-1, 3)));
    CHECK(third == "-\\frac{1}{3}", "-1/3 is printed as %s", third.c_str());

    // Round trip: printing must not change the value, for raw random trees and their simplified
    // derivatives
    int compared = 0, mismatches = 0, unreadable = 0;
    for (int round = 0; round < 4000; ++round) {
        Expr tree = random_tree(4);
        if (round % 2 == 1) tree = simplify(derivative(tree));
        const std::string tex = to_tex(tree);
        for (const double x : {0.3, 0.7, 1.3}) {
            const double expected = evaluate(tree, x);
            if (!std::isfinite(expected)) continue;
            bool ok = false;
            const double actual = evaluate_tex(tex, x, ok);
            if (!ok) {
                if (unreadable++ < 3) std::printf("      unreadable TeX: %s\n", tex.c_str());
                continue;
            }
            ++compared;
            if (!check::close(expected, actual, 1e-9) && mismatches++ < 3)
                std::printf("      %s at x = %g: tree %.17g, TeX %.17g\n", tex.c_str(), x, expected, actual);
        }
    }
    CHECK(compared > 4000 && mismatches == 0 && unreadable == 0,
          "TeX round trip of 4000 random trees: %d values compared, %d mismatches, %d unreadable", compared, mismatches,
          unreadable);

    return check::finish();
}
