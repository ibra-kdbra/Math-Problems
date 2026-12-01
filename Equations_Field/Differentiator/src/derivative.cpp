// Differentiation rules, applied recursively on the expression graph.

#include <string>
#include <unordered_map>

#include "calculus.hpp"

namespace calc {

namespace {

Expr one() { return number(1); }

constexpr const char* kChainRules[] = {"chain:sin",  "chain:cos",  "chain:tan",  "chain:asin", "chain:acos", "chain:atan",
                                       "chain:sinh", "chain:cosh", "chain:tanh", "chain:exp",  "chain:ln",   "chain:sqrt"};

// g'(u) for the outer function g of g(u); the chain rule multiplies by u'.
Expr outer_derivative(Function f, const Expr& u) {
    switch (f) {
        case Function::Sin: return call(Function::Cos, u);
        case Function::Cos: return negate(call(Function::Sin, u));
        case Function::Tan: return divide(one(), power(call(Function::Cos, u), number(2)));
        case Function::Asin: return divide(one(), call(Function::Sqrt, subtract(one(), power(u, number(2)))));
        case Function::Acos: return negate(divide(one(), call(Function::Sqrt, subtract(one(), power(u, number(2))))));
        case Function::Atan: return divide(one(), add(one(), power(u, number(2))));
        case Function::Sinh: return call(Function::Cosh, u);
        case Function::Cosh: return call(Function::Sinh, u);
        case Function::Tanh: return divide(one(), power(call(Function::Cosh, u), number(2)));
        case Function::Exp: return call(Function::Exp, u);
        case Function::Ln: return divide(one(), u);
        case Function::Sqrt: return divide(one(), multiply(number(2), call(Function::Sqrt, u)));
    }
    return number(0);
}

class Differentiator {
public:
    Differentiator(char variable, Tracer* tracer) : v_(variable), tracer_(tracer) {}

    Expr run(const Expr& e) { return diff(e); }

private:
    using Parts = std::vector<std::pair<std::string_view, Expr>>;

    struct Level {
        explicit Level(int& depth) : depth_(depth) { ++depth_; }
        ~Level() { --depth_; }
        Level(const Level&) = delete;
        Level& operator=(const Level&) = delete;
        int& depth_;
    };

    Expr diff(const Expr& e) {
        const auto cached = memo_.find(e);
        if (cached != memo_.end()) return cached->second;
        const std::size_t sequence = counter_++;
        const Level level(depth_);
        std::string_view rule;
        Parts parts;
        const Expr result = apply(e, rule, parts);
        if (tracer_ != nullptr) {
            Rewrite step;
            step.phase = Phase::Derive;
            step.rule = rule;
            step.before = e;
            step.after = result;
            step.parts = std::move(parts);
            step.depth = depth_ - 1;
            step.sequence = sequence;
            step.trivial = rule == "constant" || rule == "variable";
            tracer_->rewrite(step);
        }
        memo_.emplace(e, result);
        return result;
    }

    // The derivative of `e`, with the rule's name and operands.
    Expr apply(const Expr& e, std::string_view& rule, Parts& parts) {
        if (!depends_on(e, v_)) {
            rule = "constant";
            return number(0);
        }
        switch (e->kind) {
            case Kind::Variable: rule = "variable"; return one();
            case Kind::Negate: {
                rule = "negation";
                const Expr du = diff(e->left);
                parts = {{"u", e->left}, {"u'", du}};
                return negate(du);
            }
            case Kind::Add:
            case Kind::Subtract: {
                rule = e->kind == Kind::Add ? "sum" : "difference";
                const Expr du = diff(e->left), dw = diff(e->right);
                parts = {{"u", e->left}, {"w", e->right}, {"u'", du}, {"w'", dw}};
                return e->kind == Kind::Add ? add(du, dw) : subtract(du, dw);
            }
            case Kind::Multiply: {                                   // (uw)' = u'w + uw'
                rule = "product";
                const Expr du = diff(e->left), dw = diff(e->right);
                parts = {{"u", e->left}, {"w", e->right}, {"u'", du}, {"w'", dw}};
                return add(multiply(du, e->right), multiply(e->left, dw));
            }
            case Kind::Divide: {                                     // (u/w)' = (u'w - uw') / w^2
                rule = "quotient";
                const Expr du = diff(e->left), dw = diff(e->right);
                parts = {{"u", e->left}, {"w", e->right}, {"u'", du}, {"w'", dw}};
                return divide(subtract(multiply(du, e->right), multiply(e->left, dw)), power(e->right, number(2)));
            }
            case Kind::Power: return power_rule(e, rule, parts);
            case Kind::Function: {
                rule = kChainRules[static_cast<std::size_t>(e->function)];
                const Expr du = diff(e->left);
                parts = {{"u", e->left}, {"u'", du}};
                if (e->function == Function::Ln) return divide(du, e->left);        // u'/u
                return multiply(outer_derivative(e->function, e->left), du);
            }
            default: rule = "constant"; return number(0);
        }
    }

    Expr power_rule(const Expr& e, std::string_view& rule, Parts& parts) {
        const Expr& u = e->left;
        const Expr& w = e->right;
        if (!depends_on(w, v_)) {                                    // (u^c)' = c u^(c-1) u'
            rule = "power-constant";
            const Expr du = diff(u);
            parts = {{"u", u}, {"c", w}, {"u'", du}};
            return multiply(multiply(w, power(u, subtract(w, one()))), du);
        }
        if (!depends_on(u, v_)) {                                    // (c^w)' = c^w ln(c) w'
            rule = "exponential";
            const Expr dw = diff(w);
            parts = {{"c", u}, {"w", w}, {"w'", dw}};
            return multiply(multiply(e, call(Function::Ln, u)), dw);
        }
        rule = "power-general";                                      // (u^w)' = u^(w-1) (w u' + u w' ln u)
        const Expr du = diff(u), dw = diff(w);
        parts = {{"u", u}, {"w", w}, {"u'", du}, {"w'", dw}};
        return multiply(power(u, subtract(w, one())), add(multiply(w, du), multiply(multiply(u, dw), call(Function::Ln, u))));
    }

    char v_;
    Tracer* tracer_;
    std::unordered_map<Expr, Expr> memo_;
    std::size_t counter_ = 0;
    int depth_ = 0;
};

}  // namespace

Expr derivative(const Expr& e, char variable, Tracer* tracer) { return Differentiator(variable, tracer).run(e); }

}  // namespace calc
