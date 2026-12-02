// The simplifier: numbers folded exactly, sums reduced to terms c_i t_i with like terms merged,
// products to a coefficient and powers b_j^e_j above and below the fraction bar with equal bases
// combined. Every sub-expression is simplified once (results are cached by node).

#include <algorithm>
#include <cmath>
#include <string>
#include <unordered_map>
#include <vector>

#include "calculus.hpp"

namespace calc {

namespace {

Expr one() { return number(1); }

bool is_zero(const Number& n) { return n.value() == 0; }

bool integral(double v) { return std::isfinite(v) && v == std::round(v) && std::fabs(v) < 1e15; }

Expr fold(double v) { return number(Number::integer(static_cast<std::int64_t>(v))); }

// A compact prefix serialisation used to order factors canonically; cached per node.
const std::string& key(const Expr& e) {
    static thread_local std::unordered_map<Expr, std::string> cache;
    static thread_local std::uint64_t generation = 0;
    if (generation != pool_generation()) {
        cache.clear();
        generation = pool_generation();
    }
    const auto cached = cache.find(e);
    if (cached != cache.end()) return cached->second;
    std::string text;
    switch (e->kind) {
        case Kind::Number: text = "#" + std::to_string(e->number.value()); break;
        case Kind::Constant: text = e->constant == Constant::Pi ? "pi" : "e"; break;
        case Kind::Variable: text = std::string(1, e->name); break;
        case Kind::Function: text = std::string(function_name(e->function)) + "(" + key(e->left) + ")"; break;
        case Kind::Negate: text = "-(" + key(e->left) + ")"; break;
        default: {
            static const char* const ops = "+-*/^";
            const char op = ops[static_cast<int>(e->kind) - static_cast<int>(Kind::Add)];
            text = std::string(1, op) + "(" + key(e->left) + "," + key(e->right) + ")";
        }
    }
    return cache.emplace(e, std::move(text)).first->second;
}

int rank(const Expr& base) {
    switch (base->kind) {
        case Kind::Constant: return 0;
        case Kind::Variable: return 1;
        case Kind::Function: return 3;
        case Kind::Add:
        case Kind::Subtract: return 4;
        default: return 2;
    }
}

struct Term {
    Number coefficient;
    Expr rest;                // null for a constant term
};

struct Factor {
    Expr base;
    Expr exponent;            // a null exponent marks a factor that was cancelled away
};

class Simplifier {
public:
    Simplifier(std::unordered_map<Expr, Expr>& memo, Tracer* tracer) : memo_(memo), tracer_(tracer) {}

    Expr run(const Expr& e) {
        const auto cached = memo_.find(e);
        if (cached != memo_.end()) return cached->second;
        const Level level(depth_);
        const std::size_t mark = tags_.size();
        Expr before;
        const Expr result = compute(e, before);
        report(before, result, mark);
        memo_.emplace(e, result);
        return result;
    }

private:
    struct Level {
        explicit Level(int& depth) : depth_(depth) { ++depth_; }
        ~Level() { --depth_; }
        Level(const Level&) = delete;
        Level& operator=(const Level&) = delete;
        int& depth_;
    };

    void note(std::string_view rule) { tags_.push_back(rule); }

    // Hands the rewrite `before` -> `after` to the tracer and drops the tags collected since `mark`.
    void report(const Expr& before, const Expr& after, std::size_t mark) {
        if (tracer_ != nullptr && before && !(before == after)) {
            Rewrite step;
            step.phase = Phase::Simplify;
            step.before = before;
            step.after = after;
            step.depth = depth_ - 1;
            step.sequence = sequence_++;
            std::vector<std::string_view> rules;
            for (std::size_t i = mark; i < tags_.size(); ++i)
                if (std::find(rules.begin(), rules.end(), tags_[i]) == rules.end()) rules.push_back(tags_[i]);
            if (rules.empty()) rules.push_back("normalise");
            step.rule = rules.front();
            step.also.assign(rules.begin() + 1, rules.end());
            step.trivial = rules.size() == 1 && rules.front() == "normalise";
            tracer_->rewrite(step);
        }
        tags_.resize(mark);
    }

    // `before` becomes the node over the simplified operands.
    Expr compute(const Expr& e, Expr& before) {
        switch (e->kind) {
            case Kind::Number:
            case Kind::Constant:
            case Kind::Variable: return e;
            case Kind::Negate: {
                const Expr u = run(e->left);
                before = negate(u);
                return make_negate(u);
            }
            case Kind::Add:
            case Kind::Subtract: return simplify_sum(e, before);
            case Kind::Multiply:
            case Kind::Divide: return simplify_product(e, before);
            case Kind::Power: {
                const Expr base = run(e->left), exponent = run(e->right);
                before = power(base, exponent);
                return make_power(base, exponent);
            }
            case Kind::Function: {
                const Expr u = run(e->left);
                before = call(e->function, u);
                return make_call(e->function, u);
            }
        }
        return e;
    }

    Expr make_negate(const Expr& u) {
        if (u->kind == Kind::Number) return number(-u->number);      // only a change of notation: -(1) is -1
        if (u->kind == Kind::Negate) {
            note("double-negation");
            return u->left;
        }
        return negate(u);
    }

    // coefficient * rest, keeping a quotient's coefficient in its numerator
    Expr scale(const Number& c, const Expr& rest) {
        if (!rest) return number(c);
        if (c.is(1)) return rest;
        if (rest->kind == Kind::Divide) return divide(scale(c, rest->left), rest->right);
        if (is_number(rest, 1)) return number(c);
        return multiply(number(c), rest);
    }

    // ---- sums ----------------------------------------------------------------------------

    void add_terms(const Expr& s, const Number& sign, std::vector<Term>& terms) {
        switch (s->kind) {
            case Kind::Add:
                add_terms(s->left, sign, terms);
                add_terms(s->right, sign, terms);
                return;
            case Kind::Subtract:
                add_terms(s->left, sign, terms);
                add_terms(s->right, -sign, terms);
                return;
            case Kind::Negate: add_terms(s->left, -sign, terms); return;
            case Kind::Number: terms.push_back({sign * s->number, Expr()}); return;
            case Kind::Multiply:
                if (s->left->kind == Kind::Number) {
                    terms.push_back({sign * s->left->number, s->right});
                    return;
                }
                break;
            case Kind::Divide:
                if (s->left->kind == Kind::Number && !s->left->number.is(1)) {
                    terms.push_back({sign * s->left->number, divide(one(), s->right)});
                    return;
                }
                if (s->left->kind == Kind::Multiply && s->left->left->kind == Kind::Number) {
                    terms.push_back({sign * s->left->left->number, divide(s->left->right, s->right)});
                    return;
                }
                break;
            default: break;
        }
        terms.push_back({sign, s});
    }

    // A chain a +- b +- c ... (the parser builds one to the left) is flattened in one pass: simplifying
    // every prefix of the chain by itself would rebuild the whole sum at each step, quadratic in the
    // number of terms. Only the operands are simplified, and each of them once.
    Expr simplify_sum(const Expr& e, Expr& before) {
        std::vector<const Node*> chain;                               // top to bottom
        for (const Node* n = e.get(); n->kind == Kind::Add || n->kind == Kind::Subtract; n = n->left.get()) chain.push_back(n);
        std::vector<Term> terms;
        Expr rebuilt = run(chain.back()->left);
        add_terms(rebuilt, Number::integer(1), terms);
        for (std::size_t i = chain.size(); i-- > 0;) {
            const bool minus = chain[i]->kind == Kind::Subtract;
            const Expr operand = run(chain[i]->right);
            rebuilt = minus ? subtract(rebuilt, operand) : add(rebuilt, operand);
            add_terms(operand, Number::integer(minus ? -1 : 1), terms);
        }
        before = rebuilt;
        Number constant_term = Number::integer(0);
        std::size_t constants = 0;
        std::vector<Term> merged;
        std::unordered_map<Expr, std::size_t> index;
        for (const Term& t : terms) {
            if (!t.rest) {
                constant_term = constant_term + t.coefficient;
                if (is_zero(t.coefficient)) note("neutral");
                else if (++constants > 1) note("fold");
                continue;
            }
            const auto match = index.find(t.rest);
            if (match != index.end()) {
                Term& m = merged[match->second];
                m.coefficient = m.coefficient + t.coefficient;
                note("like-terms");
            } else {
                index.emplace(t.rest, merged.size());
                merged.push_back(t);
            }
        }
        if (std::any_of(merged.begin(), merged.end(), [](const Term& t) { return is_zero(t.coefficient); })) note("like-terms");
        std::erase_if(merged, [](const Term& t) { return is_zero(t.coefficient); });
        if (!is_zero(constant_term)) merged.push_back({constant_term, Expr()});
        if (merged.empty()) return number(0);
        // Start with a positive term when there is one: "7-x" rather than "-x+7".
        const auto positive = std::find_if(merged.begin(), merged.end(), [](const Term& t) { return !t.coefficient.is_negative(); });
        if (positive != merged.end()) std::rotate(merged.begin(), positive, positive + 1);
        Expr result;
        for (const Term& t : merged) {
            const bool negative = t.coefficient.is_negative();
            const Expr piece = scale(negative ? -t.coefficient : t.coefficient, t.rest);
            if (!result) result = negative ? negate_piece(piece) : piece;
            else result = negative ? subtract(result, piece) : add(result, piece);
        }
        return result;
    }

    // A negated first term of a sum; no rule is reported for it.
    static Expr negate_piece(const Expr& u) {
        if (u->kind == Kind::Number) return number(-u->number);
        if (u->kind == Kind::Negate) return u->left;
        return negate(u);
    }

    // ---- products ------------------------------------------------------------------------

    void add_factors(const Expr& s, bool inverse, Number& coefficient, std::vector<Factor>& top, std::vector<Factor>& bottom,
                     std::size_t& numbers) {
        switch (s->kind) {
            case Kind::Number:
                if (inverse && is_zero(s->number)) {
                    bottom.push_back({s, one()});      // keep a division by zero visible
                } else {
                    if (s->number.is(1)) note("neutral");
                    else if (is_zero(s->number)) note("zero");
                    else if (++numbers > 1) note("fold");
                    coefficient = inverse ? coefficient / s->number : coefficient * s->number;
                }
                return;
            case Kind::Negate:
                coefficient = -coefficient;
                add_factors(s->left, inverse, coefficient, top, bottom, numbers);
                return;
            case Kind::Multiply:
                add_factors(s->left, inverse, coefficient, top, bottom, numbers);
                add_factors(s->right, inverse, coefficient, top, bottom, numbers);
                return;
            case Kind::Divide:
                add_factors(s->left, inverse, coefficient, top, bottom, numbers);
                add_factors(s->right, !inverse, coefficient, top, bottom, numbers);
                return;
            case Kind::Power:
                if (s->right->kind == Kind::Number && s->right->number.is_integer() &&
                    (s->left->kind == Kind::Multiply || s->left->kind == Kind::Divide || s->left->kind == Kind::Negate)) {
                    // (a b / c)^n = a^n b^n / c^n for a whole number n
                    note("distribute-power");
                    Number inner = Number::integer(1);
                    std::vector<Factor> inner_top, inner_bottom;
                    std::size_t inner_numbers = 0;
                    add_factors(s->left, false, inner, inner_top, inner_bottom, inner_numbers);
                    const Number& n = s->right->number;
                    coefficient = inverse ? coefficient / inner.power(n) : coefficient * inner.power(n);
                    const bool flip = inverse != n.is_negative();
                    const Number size = n.is_negative() ? -n : n;
                    for (const Factor& f : inner_top)
                        (flip ? bottom : top).push_back({f.base, run(multiply(f.exponent, number(size)))});
                    for (const Factor& f : inner_bottom)
                        (flip ? top : bottom).push_back({f.base, run(multiply(f.exponent, number(size)))});
                    return;
                }
                if (s->right->kind == Kind::Number && s->right->number.is_negative()) {
                    (inverse ? top : bottom).push_back({s->left, number(-s->right->number)});
                    return;
                }
                (inverse ? bottom : top).push_back({s->left, s->right});
                return;
            default: (inverse ? bottom : top).push_back({s, one()}); return;
        }
    }

    // Merge equal bases (adding exponents).
    std::vector<Factor> combine(const std::vector<Factor>& factors) {
        std::vector<Factor> merged;
        std::unordered_map<Expr, std::size_t> index;
        for (const Factor& f : factors) {
            const auto match = index.find(f.base);
            if (match != index.end()) {
                Factor& m = merged[match->second];
                m.exponent = run(add(m.exponent, f.exponent));
                note("combine-powers");
            } else {
                index.emplace(f.base, merged.size());
                merged.push_back(f);
            }
        }
        return merged;
    }

    // u^a / u^b = u^(a-b): equal bases above and below the fraction bar cancel.
    void cancel(std::vector<Factor>& top, std::vector<Factor>& bottom) {
        std::unordered_map<Expr, std::size_t> above;
        for (std::size_t i = 0; i < top.size(); ++i) above.emplace(top[i].base, i);
        for (auto below = bottom.begin(); below != bottom.end();) {
            const auto found = above.find(below->base);
            if (found == above.end() || !top[found->second].exponent) {
                ++below;
                continue;
            }
            Factor& up = top[found->second];
            note("cancel");
            const Expr difference = run(subtract(up.exponent, below->exponent));
            if (difference->kind == Kind::Number && difference->number.is_negative()) {
                below->exponent = number(-difference->number);
                up.exponent = Expr();
                ++below;
            } else {
                up.exponent = difference;
                below = bottom.erase(below);
            }
        }
        std::erase_if(top, [](const Factor& f) { return !f.exponent; });
    }

    // Drop u^0 and put the factors in a canonical order.
    void tidy(std::vector<Factor>& factors) {
        if (std::any_of(factors.begin(), factors.end(), [](const Factor& f) { return is_number(f.exponent, 0); })) note("neutral");
        std::erase_if(factors, [](const Factor& f) { return is_number(f.exponent, 0); });
        std::stable_sort(factors.begin(), factors.end(), [](const Factor& a, const Factor& b) {
            const int ra = rank(a.base), rb = rank(b.base);
            return ra != rb ? ra < rb : key(a.base) < key(b.base);
        });
    }

    Expr product(const std::vector<Factor>& factors) {
        Expr result;
        for (const Factor& f : factors) {
            const Expr piece = is_number(f.exponent, 1) ? f.base : make_power(f.base, f.exponent);
            result = result ? multiply(result, piece) : piece;
        }
        return result;
    }

    Expr simplify_product(const Expr& e, Expr& before) {
        const Expr left = run(e->left), right = run(e->right);
        before = e->kind == Kind::Multiply ? multiply(left, right) : divide(left, right);
        Number coefficient = Number::integer(1);
        std::vector<Factor> top, bottom;
        std::size_t numbers = 0;
        add_factors(left, false, coefficient, top, bottom, numbers);
        add_factors(right, e->kind == Kind::Divide, coefficient, top, bottom, numbers);
        if (is_zero(coefficient)) return number(0);
        top = combine(top);
        bottom = combine(bottom);
        cancel(top, bottom);
        tidy(top);
        tidy(bottom);
        const bool negative = coefficient.is_negative();
        Number size = negative ? -coefficient : coefficient;
        const Expr numerator = product(top);
        Expr denominator = product(bottom);
        if (denominator && size.exact() && !size.is_integer()) {
            // (p/q) u / v is written p u / (q v)
            denominator = scale(Number::integer(size.denominator()), denominator);
            size = Number::integer(size.numerator());
        }
        Expr result = scale(size, numerator ? numerator : one());
        if (denominator) result = divide(result, denominator);
        return negative ? negate_piece(result) : result;
    }

    Expr make_power(const Expr& base, const Expr& exponent) {
        if (is_number(exponent, 0) || is_number(base, 1)) {
            note("neutral");
            return one();
        }
        if (is_number(exponent, 1)) {
            note("neutral");
            return base;
        }
        if (base->kind == Kind::Number && exponent->kind == Kind::Number) {
            if (is_number(base, 0) && !exponent->number.is_negative()) {
                note("zero");
                return number(0);
            }
            const Number value = base->number.power(exponent->number);
            if (value.exact()) {
                note("fold");
                return number(value);
            }
            if (integral(value.value())) {
                note("fold");
                return fold(value.value());
            }
        }
        if (base->kind == Kind::Power && exponent->kind == Kind::Number && exponent->number.is_integer()) {
            note("power-of-power");
            return make_power(base->left, run(multiply(base->right, exponent)));   // (u^a)^n = u^(an)
        }
        return power(base, exponent);
    }

    Expr make_call(Function f, const Expr& u) {
        if (u->kind == Kind::Number || u->kind == Kind::Constant) {
            const double value = evaluate(call(f, u), 0.0);
            if (integral(value)) {
                note("evaluate");
                return fold(value);
            }
        }
        if (f == Function::Ln && u->kind == Kind::Function && u->function == Function::Exp) {
            note("ln-exp");
            return u->left;
        }
        return call(f, u);
    }

    std::unordered_map<Expr, Expr>& memo_;
    Tracer* tracer_;
    std::vector<std::string_view> tags_;
    std::size_t sequence_ = 0;
    int depth_ = 0;
};

}  // namespace

Expr simplify(const Expr& e, Tracer* tracer) {
    if (tracer != nullptr) {
        std::unordered_map<Expr, Expr> fresh;
        return Simplifier(fresh, tracer).run(e);
    }
    static thread_local std::unordered_map<Expr, Expr> cache;
    static thread_local std::uint64_t generation = 0;
    if (generation != pool_generation()) {
        cache.clear();
        generation = pool_generation();
    }
    return Simplifier(cache, nullptr).run(e);
}

Expr nth_derivative(const Expr& e, int order, char variable) {
    Expr result = simplify(e);
    for (int k = 0; k < order; ++k) result = simplify(derivative(result, variable));
    return result;
}

}  // namespace calc
