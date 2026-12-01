#include <algorithm>
#include <string>
#include <unordered_set>

#include "trace.hpp"

namespace calc {

namespace {

const std::vector<RuleInfo>& all_rules() {
    static const std::vector<RuleInfo> rules = {
        // differentiation
        {"constant", "Constant rule", "c' = 0"},
        {"variable", "Variable rule", "x' = 1"},
        {"negation", "Negation rule", "(-u)' = -u'"},
        {"sum", "Sum rule", "(u+w)' = u' + w'"},
        {"difference", "Difference rule", "(u-w)' = u' - w'"},
        {"product", "Product rule", "(u\\,w)' = u'\\,w + u\\,w'"},
        {"quotient", "Quotient rule", "\\left(\\frac{u}{w}\\right)' = \\frac{u'\\,w - u\\,w'}{w^{2}}"},
        {"power-constant", "Power rule (constant exponent)", "(u^{c})' = c\\,u^{c-1}\\,u'"},
        {"exponential", "Exponential rule (constant base)", "(c^{w})' = c^{w}\\,\\ln c\\;w'"},
        {"power-general", "General power rule", "(u^{w})' = u^{w-1}\\left(w\\,u' + u\\,w'\\ln u\\right)"},
        {"chain:sin", "Chain rule for sin", "\\sin(u)' = \\cos(u)\\,u'"},
        {"chain:cos", "Chain rule for cos", "\\cos(u)' = -\\sin(u)\\,u'"},
        {"chain:tan", "Chain rule for tan", "\\tan(u)' = \\frac{u'}{\\cos^{2}(u)}"},
        {"chain:asin", "Chain rule for asin", "\\arcsin(u)' = \\frac{u'}{\\sqrt{1-u^{2}}}"},
        {"chain:acos", "Chain rule for acos", "\\arccos(u)' = -\\frac{u'}{\\sqrt{1-u^{2}}}"},
        {"chain:atan", "Chain rule for atan", "\\arctan(u)' = \\frac{u'}{1+u^{2}}"},
        {"chain:sinh", "Chain rule for sinh", "\\sinh(u)' = \\cosh(u)\\,u'"},
        {"chain:cosh", "Chain rule for cosh", "\\cosh(u)' = \\sinh(u)\\,u'"},
        {"chain:tanh", "Chain rule for tanh", "\\tanh(u)' = \\frac{u'}{\\cosh^{2}(u)}"},
        {"chain:exp", "Chain rule for exp", "(e^{u})' = e^{u}\\,u'"},
        {"chain:ln", "Chain rule for ln", "\\ln(u)' = \\frac{u'}{u}"},
        {"chain:sqrt", "Chain rule for sqrt", "\\sqrt{u}' = \\frac{u'}{2\\sqrt{u}}"},
        // simplification
        {"fold", "Numbers combined", "3 + 4 = 7,\\quad \\frac{1}{2}\\cdot\\frac{2}{3} = \\frac{1}{3}"},
        {"like-terms", "Like terms collected", "a\\,t + b\\,t = (a+b)\\,t"},
        {"neutral", "Neutral elements removed", "u + 0 = u,\\quad 1\\cdot u = u,\\quad u^{1} = u,\\quad u^{0} = 1"},
        {"zero", "Zero factor", "0\\cdot u = 0"},
        {"combine-powers", "Equal bases combined", "u^{a}\\,u^{b} = u^{a+b}"},
        {"cancel", "Common factors cancelled", "\\frac{u^{a}}{u^{b}} = u^{a-b}"},
        {"distribute-power", "Power of a product", "(u\\,w)^{n} = u^{n}\\,w^{n}"},
        {"power-of-power", "Power of a power", "(u^{a})^{n} = u^{a\\,n}"},
        {"double-negation", "Double negation", "-(-u) = u"},
        {"evaluate", "Function of a number evaluated", "\\cos 0 = 1,\\quad \\sqrt{4} = 2"},
        {"ln-exp", "Logarithm of an exponential", "\\ln(e^{u}) = u"},
        {"normalise", "Written in the canonical order", "u\\,w = w\\,u"},
    };
    return rules;
}

}  // namespace

RuleInfo rule_info(std::string_view key) {
    for (const RuleInfo& rule : all_rules())
        if (rule.key == key) return rule;
    return RuleInfo{key, key, ""};
}

const std::vector<RuleInfo>& derivative_rules() {
    static const std::vector<RuleInfo> rules = [] {
        std::vector<RuleInfo> out;
        for (const RuleInfo& rule : all_rules()) {
            if (rule.key == "fold") break;
            out.push_back(rule);
        }
        return out;
    }();
    return rules;
}

std::vector<std::string_view> rules_used(const Expr& e) {
    std::unordered_set<const Node*> seen;
    std::unordered_set<std::string_view> keys;
    std::vector<const Node*> pending{e.get()};
    auto note = [&](std::string_view key) { keys.insert(key); };
    while (!pending.empty()) {
        const Node* n = pending.back();
        pending.pop_back();
        if (!n || !seen.insert(n).second) continue;
        if (!depends_on(Expr(n))) {
            note("constant");
            continue;
        }
        switch (n->kind) {
            case Kind::Variable: note("variable"); break;
            case Kind::Negate: note("negation"); break;
            case Kind::Add: note("sum"); break;
            case Kind::Subtract: note("difference"); break;
            case Kind::Multiply: note("product"); break;
            case Kind::Divide: note("quotient"); break;
            case Kind::Power:
                note(!depends_on(n->right) ? "power-constant" : !depends_on(n->left) ? "exponential" : "power-general");
                break;
            case Kind::Function: {
                static const char* const names[] = {"chain:sin",  "chain:cos",  "chain:tan",  "chain:asin",
                                                    "chain:acos", "chain:atan", "chain:sinh", "chain:cosh",
                                                    "chain:tanh", "chain:exp",  "chain:ln",   "chain:sqrt"};
                note(names[static_cast<std::size_t>(n->function)]);
                break;
            }
            default: break;
        }
        pending.push_back(n->left.get());
        pending.push_back(n->right.get());
    }
    std::vector<std::string_view> ordered;
    for (const RuleInfo& rule : derivative_rules())
        if (keys.contains(rule.key)) ordered.push_back(rule.key);
    return ordered;
}

}  // namespace calc
