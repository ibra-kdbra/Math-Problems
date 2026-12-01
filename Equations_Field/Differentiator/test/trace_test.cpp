// The trace of the calculus: which rules are reported for which expressions, and that every
// reported step is a correct rewrite.

#include <algorithm>
#include <cmath>
#include <string>
#include <string_view>
#include <vector>

#include "calculus.hpp"
#include "check.hpp"
#include "parser.hpp"
#include "printer.hpp"
#include "trace.hpp"

using namespace calc;

namespace {

Expr read(const char* text) { return parse(text).expression; }

struct Recorder : Tracer {
    std::vector<Rewrite> steps;
    void rewrite(const Rewrite& step) override { steps.push_back(step); }

    bool has(std::string_view rule) const {
        return std::any_of(steps.begin(), steps.end(), [&](const Rewrite& s) {
            return s.rule == rule || std::find(s.also.begin(), s.also.end(), rule) != s.also.end();
        });
    }
};

std::uint64_t state = 99;

unsigned random_below(unsigned bound) {
    state = state * 6364136223846793005ULL + 1442695040888963407ULL;
    return static_cast<unsigned>(state >> 33) % bound;
}

Expr random_tree(int depth) {
    if (depth == 0 || random_below(4) == 0) return random_below(3) == 0 ? number(static_cast<std::int64_t>(random_below(4))) : variable('x');
    switch (random_below(8)) {
        case 0: return add(random_tree(depth - 1), random_tree(depth - 1));
        case 1: return subtract(random_tree(depth - 1), random_tree(depth - 1));
        case 2: return multiply(random_tree(depth - 1), random_tree(depth - 1));
        case 3: return divide(random_tree(depth - 1), random_tree(depth - 1));
        case 4: return power(random_tree(depth - 1), random_tree(depth - 1));
        case 5: return negate(random_tree(depth - 1));
        default: return call(kAllFunctions[random_below(static_cast<unsigned>(kAllFunctions.size()))], random_tree(depth - 1));
    }
}

}  // namespace

int main() {
    // Each differentiation rule is reported for the expression that needs it
    struct Case {
        const char* text;
        const char* rule;
    };
    const Case cases[] = {
        {"x + x^2", "sum"},          {"x - 1", "difference"},       {"x * sin(x)", "product"},   {"1/x", "quotient"},
        {"-x", "negation"},          {"x^3", "power-constant"},     {"2^x", "exponential"},      {"x^x", "power-general"},
        {"sin(x)", "chain:sin"},     {"cos(x)", "chain:cos"},       {"tan(x)", "chain:tan"},     {"asin(x)", "chain:asin"},
        {"acos(x)", "chain:acos"},   {"atan(x)", "chain:atan"},     {"sinh(x)", "chain:sinh"},   {"cosh(x)", "chain:cosh"},
        {"tanh(x)", "chain:tanh"},   {"exp(x)", "chain:exp"},       {"ln(x)", "chain:ln"},       {"sqrt(x)", "chain:sqrt"},
        {"x + 3", "constant"},       {"x", "variable"},
    };
    for (const Case& c : cases) {
        Recorder recorder;
        const Expr e = read(c.text);
        derivative(e, 'x', &recorder);
        CHECK(recorder.has(c.rule), "d/dx %-10s reports the %s rule (%zu steps)", c.text, c.rule, recorder.steps.size());
    }

    // The traced derivative is the untraced one, parts are named, depth and sequence describe the nesting
    {
        Recorder recorder;
        const Expr e = read("(x - 3)^2 * (7 - x)");
        const Expr traced = derivative(e, 'x', &recorder);
        CHECK(traced == derivative(e), "tracing does not change the derivative");
        const auto top = std::find_if(recorder.steps.begin(), recorder.steps.end(), [&](const Rewrite& s) { return s.before == e; });
        CHECK(top != recorder.steps.end() && top->rule == "product" && top->depth == 0 && top->after == traced &&
                  top->parts.size() == 4 && top->parts[0].first == "u" && top->parts[3].first == "w'",
              "the product rule at the root: depth 0, operands u, w, u', w'");
        CHECK(top != recorder.steps.end() && top->sequence == 0, "the root is entered first (sequence %zu)", top == recorder.steps.end() ? 0 : top->sequence);
        bool deeper = false;
        for (const Rewrite& s : recorder.steps) deeper = deeper || s.depth > 0;
        CHECK(deeper, "sub-expressions are reported with a larger depth");
        const bool trivial_flags = std::all_of(recorder.steps.begin(), recorder.steps.end(), [](const Rewrite& s) {
            return s.trivial == (s.rule == "constant" || s.rule == "variable");
        });
        CHECK(trivial_flags, "only constants and the variable are trivial");
    }

    // A shared sub-expression is differentiated (and reported) once
    {
        Recorder recorder;
        derivative(read("sin(x)*sin(x)"), 'x', &recorder);
        const auto sines = std::count_if(recorder.steps.begin(), recorder.steps.end(), [](const Rewrite& s) { return s.rule == "chain:sin"; });
        CHECK(sines == 1, "sin(x) appears twice and is differentiated once (%ld)", static_cast<long>(sines));
    }

    // Simplification steps
    struct Simple {
        const char* text;
        const char* rule;
    };
    const Simple simple[] = {
        {"x + x", "like-terms"},        {"2 + 3 + x", "fold"},        {"x + 0", "neutral"},          {"x * 1", "neutral"},
        {"0 * x", "zero"},              {"x * x^2", "combine-powers"}, {"x^3 / x", "cancel"},        {"x*(2*x)^3", "distribute-power"},
        {"(x^2)^3", "power-of-power"},  {"--x", "double-negation"},   {"cos(0)", "evaluate"},         {"ln(exp(x))", "ln-exp"},
        {"x^0", "neutral"},
    };
    for (const Simple& c : simple) {
        Recorder recorder;
        const Expr e = read(c.text);
        const Expr result = simplify(e, &recorder);
        CHECK(recorder.has(c.rule), "simplify(%-10s) = %-8s reports '%s'", c.text, to_text(result).c_str(), c.rule);
    }
    {
        Recorder recorder;
        const Expr e = read("sin(x) + 2*x");
        simplify(e, &recorder);
        simplify(e, &recorder);
        Recorder again;
        const Expr result = simplify(simplify(e), &again);
        CHECK(again.steps.empty(), "an already simplified expression reports no step (%s)", to_text(result).c_str());
    }

    // Every reported step is correct: derivative(before) == after, and simplification steps keep the value
    int derive_steps = 0, simplify_steps = 0, bad_derive = 0, bad_simplify = 0;
    for (int round = 0; round < 600; ++round) {
        const Expr tree = random_tree(4);
        Recorder derive, simplify_recorder;
        const Expr raw = derivative(tree, 'x', &derive);
        simplify(raw, &simplify_recorder);
        for (const Rewrite& s : derive.steps) {
            ++derive_steps;
            if (s.phase != Phase::Derive || !(derivative(s.before) == s.after)) ++bad_derive;
        }
        for (const Rewrite& s : simplify_recorder.steps) {
            ++simplify_steps;
            bool ok = s.phase == Phase::Simplify && !(s.before == s.after);
            for (double x : {0.37, 1.3}) {
                const double a = evaluate(s.before, x), b = evaluate(s.after, x);
                if (std::isfinite(a) && std::isfinite(b) && std::fabs(a) < 1e8 && !check::close(a, b, 1e-8)) ok = false;
            }
            if (!ok) ++bad_simplify;
        }
    }
    CHECK(derive_steps > 2000 && bad_derive == 0, "%d derivative steps of 600 random trees, %d wrong", derive_steps, bad_derive);
    CHECK(simplify_steps > 1000 && bad_simplify == 0, "%d simplification steps of 600 random trees, %d wrong", simplify_steps, bad_simplify);

    // Rules named for the article
    const auto used = rules_used(read("x^2 * sin(x) / (1 + x)"));
    const auto has_rule = [&](std::string_view key) { return std::find(used.begin(), used.end(), key) != used.end(); };
    CHECK(has_rule("product") && has_rule("quotient") && has_rule("sum") && has_rule("power-constant") && has_rule("chain:sin") &&
              !has_rule("exponential"),
          "rules_used(x^2 sin(x)/(1+x)) lists %zu rules", used.size());
    CHECK(rule_info("product").title == "Product rule" && rule_info("no-such-rule").title == "no-such-rule", "rule_info titles");
    CHECK(derivative_rules().size() == 22, "the article knows %zu differentiation rules", derivative_rules().size());

    return check::finish();
}
