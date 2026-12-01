// MathML and HTML escaping: well-formed markup for every expression and every rule formula, and
// nothing that came from outside reaches the page unescaped.

#include <algorithm>
#include <string>
#include <vector>

#include "calculus.hpp"
#include "check.hpp"
#include "mathml.hpp"
#include "parser.hpp"
#include "printer.hpp"
#include "trace.hpp"

using namespace calc;

namespace {

Expr read(const char* text) { return parse(text).expression; }

// Every opening tag is closed in order and the elements known to be empty are self-contained.
bool balanced(const std::string& markup) {
    std::vector<std::string> open;
    for (std::size_t i = 0; i < markup.size();) {
        if (markup[i] != '<') {
            ++i;
            continue;
        }
        const std::size_t end = markup.find('>', i);
        if (end == std::string::npos) return false;
        std::string tag = markup.substr(i + 1, end - i - 1);
        i = end + 1;
        if (!tag.empty() && tag[0] == '/') {
            if (open.empty() || open.back() != tag.substr(1)) return false;
            open.pop_back();
        } else {
            tag.resize(std::min(tag.size(), tag.find_first_of(" /")));
            open.push_back(tag);
        }
    }
    return open.empty();
}

std::uint64_t state = 5;
unsigned random_below(unsigned bound) {
    state = state * 6364136223846793005ULL + 1442695040888963407ULL;
    return static_cast<unsigned>(state >> 33) % bound;
}

Expr random_tree(int depth) {
    if (depth == 0 || random_below(4) == 0) {
        switch (random_below(6)) {
            case 0: return number(static_cast<std::int64_t>(random_below(5)) - 2);
            case 1: return number(*Number::rational(static_cast<std::int64_t>(random_below(7)) - 3, 3));
            case 2: return constant(random_below(2) ? Constant::Pi : Constant::E);
            case 3: return real(random_below(2) ? 1.5e-9 : 12345.678);
            default: return variable('x');
        }
    }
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

bool contains(const std::string& text, const char* part) { return text.find(part) != std::string::npos; }

}  // namespace

int main() {
    CHECK(escape_html("<script>alert(\"x\" & 'y')</script>") == "&lt;script&gt;alert(&quot;x&quot; &amp; &#39;y&#39;)&lt;/script&gt;",
          "escape_html handles < > & \" and '");
    CHECK(escape_html("plain 1+2") == "plain 1+2" && escape_html("").empty(), "plain text is unchanged");

    const std::string quotient = to_mathml(read("x^2/(1+x)"));
    CHECK(contains(quotient, "<mfrac>") && contains(quotient, "<msup>") && quotient.rfind("<math alttext=\"x^2/(1+x)\">", 0) == 0,
          "x^2/(1+x): %s", quotient.c_str());
    CHECK(contains(to_mathml(read("sqrt(x)")), "<msqrt>") && contains(to_mathml(read("exp(x)")), "<msup><mrow><mi>e</mi></mrow>"),
          "sqrt and exp are typeset as a root and a power");
    CHECK(contains(to_mathml(read("sin(x)")), "<mi>sin</mi>") && contains(to_mathml(read("asin(x)")), "<mi>arcsin</mi>"),
          "function names are upright identifiers");
    CHECK(contains(to_mathml(read("pi")), "\xCF\x80") && contains(to_mathml(read("x-1")), "&#x2212;"), "pi and the minus sign are Unicode");
    CHECK(contains(to_mathml(number(*Number::rational(-1, 3))), "&#x2212;<mfrac>") || contains(to_mathml(number(*Number::rational(-1, 3))), "<mfrac>"),
          "a fraction is typeset as a fraction");
    CHECK(contains(to_mathml(multiply(number(2), number(3))), "\xC2\xB7"), "2*3 gets a dot, not juxtaposition");
    CHECK(!contains(to_mathml(multiply(number(2), variable('x'))), "\xC2\xB7"), "2*x is juxtaposed");
    CHECK(contains(to_mathml(real(1.5e-9)), "10") && balanced(to_mathml(real(1.5e-9))), "small decimals use a power of ten");

    int checked = 0, unbalanced = 0, raw_script = 0;
    for (int round = 0; round < 2000; ++round) {
        const Expr tree = random_tree(4);
        for (const Expr& e : {tree, simplify(derivative(tree))}) {
            const std::string m = to_mathml(e);
            ++checked;
            if (!balanced(m)) {
                if (++unbalanced <= 3) std::printf("      %s\n", to_text(e).c_str());
            }
            if (contains(m, "<script")) ++raw_script;
        }
    }
    CHECK(unbalanced == 0 && raw_script == 0, "MathML of %d random expressions is well formed (%d unbalanced)", checked, unbalanced);

    // The rule table: every formula converts, with no command left over
    int rules = 0, bad_rules = 0;
    for (const RuleInfo& rule : derivative_rules()) {
        const std::string m = tex_to_mathml(rule.tex);
        ++rules;
        if (!balanced(m) || contains(m, "mtext")) {
            ++bad_rules;
            std::printf("      %s -> %s\n", std::string(rule.tex).c_str(), m.c_str());
        }
    }
    for (const char* key : {"fold", "like-terms", "neutral", "zero", "combine-powers", "cancel", "distribute-power", "power-of-power",
                            "double-negation", "evaluate", "ln-exp", "normalise"}) {
        const std::string m = tex_to_mathml(rule_info(key).tex);
        ++rules;
        if (!balanced(m) || contains(m, "mtext")) ++bad_rules;
    }
    CHECK(bad_rules == 0, "the %d rule formulas convert to well-formed MathML (%d bad)", rules, bad_rules);
    CHECK(contains(tex_to_mathml("\\frac{u}{w}"), "<mfrac>") && contains(tex_to_mathml("u'"), "\xE2\x80\xB2") &&
              contains(tex_to_mathml("x^{2}"), "<msup>") && contains(tex_to_mathml("\\unknown"), "mtext"),
          "tex_to_mathml: fractions, primes, powers; an unknown command is shown as text");
    CHECK(balanced(tex_to_mathml("")) && balanced(tex_to_mathml("}{^_\\")) && balanced(tex_to_mathml("\\frac{")),
          "malformed TeX still gives balanced markup");
    CHECK(contains(tex_to_mathml("a<b&c"), "&lt;") && !contains(tex_to_mathml("a<b&c"), "<b"), "TeX text is escaped");

    return check::finish();
}
