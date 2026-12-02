// Observing the calculus: every rule the differentiator and the simplifier apply can be reported
// to a Tracer, which is how the HTML log shows the work step by step.

#pragma once

#include <cstddef>
#include <string_view>
#include <utility>
#include <vector>

#include "expression.hpp"

namespace calc {

enum class Phase { Derive, Simplify };

// One application of a rule: `before` is rewritten to `after`.
//
// Derive: `before` is the sub-expression being differentiated, `after` its derivative as the rule
// builds it (the derivatives of the operands already substituted, not yet simplified) and `parts`
// names the operands the rule uses ("u", "w", "u'", "w'").
// Simplify: `before` is a node whose operands are already simplified, `after` what it becomes.
struct Rewrite {
    Phase phase = Phase::Derive;
    std::string_view rule;                                  // key of rule_info(); for Simplify the main rule
    std::vector<std::string_view> also;                     // Simplify: further rules the same rewrite used
    Expr before, after;
    std::vector<std::pair<std::string_view, Expr>> parts;
    int depth = 0;                                          // nesting of the sub-expression
    std::size_t sequence = 0;                               // Derive: order of entering the node (pre-order)
    bool trivial = false;                                   // nothing a reader needs to see (a constant has derivative 0)
};

class Tracer {
public:
    virtual ~Tracer() = default;
    virtual void rewrite(const Rewrite& step) = 0;
};

// Description of a rule for display: a title and its general form in TeX.
struct RuleInfo {
    std::string_view key;
    std::string_view title;
    std::string_view tex;
};

// The rule with this key; an unknown key gives a rule titled with the key itself (so `key` must
// outlive the result).
RuleInfo rule_info(std::string_view key);

// The differentiation rules in the order they are taught (for the article's method section).
const std::vector<RuleInfo>& derivative_rules();

// The keys of the differentiation rules that differentiating `e` applies.
std::vector<std::string_view> rules_used(const Expr& e);

}  // namespace calc
