// TeX printer tests: brackets that change the value must be printed, and a factor that starts with a
// digit needs \cdot. The round trip test reads the printed TeX back with a small evaluator and compares
// it with the tree's own value for many random trees. Run with `make test`.

#include <cctype>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <cstdlib>
#include <initializer_list>

#include "lib/bin_tree.h"
#include "lib/grammar.h"
#include "check.h"

static Equation* parse_text(const char* text) {
    LexStack stack = lexify(text);
    int caret = 0;
    Equation* eq = stack.error_at ? NULL : parse(stack, &caret);
    LexStack_dtor(&stack);
    return eq;
}

static char tex_buffer[1 << 16] = "";

static const char* to_tex(const Equation* equation) {
    caret_t caret = tex_buffer;
    Equation_write_as_tex(equation, &caret);
    *caret = '\0';
    return tex_buffer;
}

// ---------------------------------------------------------------------------------------------------
// Evaluator for the TeX subset the printer produces:
//   expr   = ['-'] term (('+' | '-') term)*
//   term   = factor (['\cdot'] factor)*          juxtaposition is multiplication
//   factor = base ('^' '{' expr '}')?
//   base   = number | letter | '(' expr ')' | '\frac' '{' expr '}' '{' expr '}' | ('\sin'|'\cos'|'\ln') '(' expr ')'
// Variables other than x are 0, as in Equation_calculate.
// ---------------------------------------------------------------------------------------------------
struct TexReader {
    const char* at;
    double x;
    bool ok;
};

static double tex_expr(TexReader* reader);

static bool tex_accept(TexReader* reader, const char* token) {
    const size_t length = strlen(token);
    if (strncmp(reader->at, token, length) != 0) return false;
    reader->at += length;
    return true;
}

static void tex_expect(TexReader* reader, const char* token) {
    if (!tex_accept(reader, token)) reader->ok = false;
}

static double tex_base(TexReader* reader) {
    if (!reader->ok) return NAN;
    if (isdigit((unsigned char)*reader->at)) {
        char* end = NULL;
        const double value = strtod(reader->at, &end);
        reader->at = end;
        return value;
    }
    if (tex_accept(reader, "(")) {
        const double value = tex_expr(reader);
        tex_expect(reader, ")");
        return value;
    }
    if (tex_accept(reader, "\\frac{")) {
        const double top = tex_expr(reader);
        tex_expect(reader, "}{");
        const double bottom = tex_expr(reader);
        tex_expect(reader, "}");
        return top / bottom;
    }
    for (const char* name : {"\\sin(", "\\cos(", "\\ln("}) {
        if (!tex_accept(reader, name)) continue;
        const double argument = tex_expr(reader);
        tex_expect(reader, ")");
        if (name[1] == 's') return sin(argument);
        if (name[1] == 'c') return cos(argument);
        return log(argument);
    }
    if (isalpha((unsigned char)*reader->at)) {
        return *reader->at++ == 'x' ? reader->x : 0.0;
    }
    reader->ok = false;
    return NAN;
}

static double tex_factor(TexReader* reader) {
    const double base = tex_base(reader);
    if (tex_accept(reader, "^{")) {
        const double exponent = tex_expr(reader);
        tex_expect(reader, "}");
        return pow(base, exponent);
    }
    return base;
}

static bool tex_starts_factor(const TexReader* reader) {
    const char c = *reader->at;
    return isalnum((unsigned char)c) || c == '(' ||
           (c == '\\' && strncmp(reader->at, "\\cdot", 5) != 0);
}

static double tex_term(TexReader* reader) {
    double value = tex_factor(reader);
    while (reader->ok) {
        if (tex_accept(reader, "\\cdot")) value *= tex_factor(reader);
        else if (tex_starts_factor(reader)) value *= tex_factor(reader);
        else break;
    }
    return value;
}

static double tex_expr(TexReader* reader) {
    const bool negative = tex_accept(reader, "-");
    double value = tex_term(reader);
    if (negative) value = -value;
    while (reader->ok) {
        if (tex_accept(reader, "+")) value += tex_term(reader);
        else if (tex_accept(reader, "-")) value -= tex_term(reader);
        else break;
    }
    return value;
}

static double evaluate_tex(const char* text, double x, bool* ok) {
    TexReader reader = {text, x, true};
    const double value = tex_expr(&reader);
    *ok = reader.ok && *reader.at == '\0';
    return value;
}

// ---------------------------------------------------------------------------------------------------
// Random expression trees
// ---------------------------------------------------------------------------------------------------
static unsigned long long random_state = 2024;

static unsigned int random_below(unsigned int bound) {
    random_state = random_state * 6364136223846793005ULL + 1442695040888963407ULL;
    return (unsigned int)(random_state >> 33) % bound;
}

static Equation* random_tree(int depth) {
    static const double CONSTANTS[] = {0.5, 1, 2, 3, 2.5, -1, -2};
    if (depth == 0 || random_below(4) == 0) {
        if (random_below(2) == 0) return Equation_new(TYPE_VAR, { .id = 'x' }, NULL, NULL);
        return Equation_new(TYPE_CONST, { .dbl = CONSTANTS[random_below(7)] }, NULL, NULL);
    }
    static const Operator OPS[] = {OP_ADD, OP_SUB, OP_MUL, OP_DIV, OP_POW, OP_SIN, OP_COS, OP_LN};
    const Operator op = OPS[random_below(8)];
    if (op == OP_SIN || op == OP_COS || op == OP_LN) {
        return Equation_new(TYPE_OP, { .op = op }, Equation_new(TYPE_CONST, { .dbl = 0 }, NULL, NULL),
                            random_tree(depth - 1));
    }
    if (op == OP_POW) {
        // keep exponents small so that the values stay finite
        Equation* exponent = random_below(2) == 0 ?
            Equation_new(TYPE_CONST, { .dbl = CONSTANTS[random_below(5)] }, NULL, NULL) :
            Equation_new(TYPE_VAR, { .id = 'x' }, NULL, NULL);
        return Equation_new(TYPE_OP, { .op = op }, random_tree(depth - 1), exponent);
    }
    return Equation_new(TYPE_OP, { .op = op }, random_tree(depth - 1), random_tree(depth - 1));
}

static bool close_enough(double a, double b) {
    return std::fabs(a - b) <= 1e-9 * std::fmax(1.0, std::fmax(std::fabs(a), std::fabs(b)));
}

int main() {
    struct Expected {
        const char* expression;
        const char* tex;
    };
    static const Expected PRINTED[] = {
        {"x - (x + 1)", "x-(x+1)"},           // the brackets change the value
        {"x - (x - 1)", "x-(x-1)"},
        {"x + (x - 1)", "x+x-1"},             // these do not
        {"(x - 1) - x", "x-1-x"},
        {"3*2^x", "3\\cdot2^{x}"},            // not 32^{x}
        {"x*2^x", "x\\cdot2^{x}"},
        {"2*x", "2x"},
        {"x*2", "x\\cdot2"},
        {"2*(3*x)", "2\\cdot3x"},
        {"2^3^2", "2^{3^{2}}"},
        {"(2^3)^2", "(2^{3})^{2}"},
        {"x/(x+1)", "\\frac{x}{x+1}"},
        {"(x+1)*(x-1)", "(x+1)(x-1)"},
    };
    for (const Expected& e : PRINTED) {
        Equation* f = parse_text(e.expression);
        const char* tex = f ? to_tex(f) : "(parse error)";
        CHECK(strcmp(tex, e.tex) == 0, "%-14s is printed as %-16s (expected %s)", e.expression, tex, e.tex);
        if (f) Equation_dtor(&f);
    }

    // Round trip: printing must not change the value, for raw trees and for simplified derivatives
    int compared = 0, mismatches = 0, unreadable = 0;
    for (int round = 0; round < 3000; ++round) {
        Equation* tree = random_tree(4);
        if (round % 2 == 1) {
            Equation* derivative = Equation_diff(tree, 'x');
            Equation_simplify(derivative);
            Equation_dtor(&tree);
            tree = derivative;
        }
        const char* tex = to_tex(tree);
        for (const double x : {0.3, 0.7, 1.3}) {
            int err = 0;
            const double expected = Equation_calculate(tree, x, &err);
            if (!std::isfinite(expected)) continue;
            bool ok = false;
            const double actual = evaluate_tex(tex, x, &ok);
            if (!ok) {
                if (unreadable++ < 3) std::printf("      unreadable TeX: %s\n", tex);
                continue;
            }
            ++compared;
            if (!close_enough(expected, actual)) {
                if (mismatches++ < 3) std::printf("      %s at x = %g: tree %.17g, TeX %.17g\n", tex, x, expected, actual);
            }
        }
        Equation_dtor(&tree);
    }
    CHECK(compared > 3000 && mismatches == 0 && unreadable == 0,
          "TeX round trip of 3000 random trees: %d values compared, %d mismatches, %d unreadable",
          compared, mismatches, unreadable);

    return TEST_RESULT();
}
