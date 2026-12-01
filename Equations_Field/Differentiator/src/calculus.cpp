#include "calculus.hpp"

#include <algorithm>
#include <cmath>
#include <string>
#include <vector>

namespace calc {

// ---------------------------------------------------------------------------------------------
// Differentiation
// ---------------------------------------------------------------------------------------------

namespace {

Expr one() { return number(1); }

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

}  // namespace

Expr derivative(const Expr& e, char v) {
    if (!depends_on(e, v)) return number(0);
    switch (e->kind) {
        case Kind::Variable: return one();                 // e->name == v, otherwise handled above
        case Kind::Negate: return negate(derivative(e->left, v));
        case Kind::Add: return add(derivative(e->left, v), derivative(e->right, v));
        case Kind::Subtract: return subtract(derivative(e->left, v), derivative(e->right, v));
        case Kind::Multiply:                              // (uw)' = u'w + uw'
            return add(multiply(derivative(e->left, v), e->right), multiply(e->left, derivative(e->right, v)));
        case Kind::Divide:                                // (u/w)' = (u'w - uw') / w^2
            return divide(subtract(multiply(derivative(e->left, v), e->right), multiply(e->left, derivative(e->right, v))),
                          power(e->right, number(2)));
        case Kind::Power: {
            const Expr& u = e->left;
            const Expr& w = e->right;
            if (!depends_on(w, v))                        // (u^c)' = c u^(c-1) u'
                return multiply(multiply(w, power(u, subtract(w, one()))), derivative(u, v));
            if (!depends_on(u, v))                        // (c^w)' = c^w ln(c) w'
                return multiply(multiply(e, call(Function::Ln, u)), derivative(w, v));
            // (u^w)' = u^(w-1) (w u' + u w' ln u)
            return multiply(power(u, subtract(w, one())),
                            add(multiply(w, derivative(u, v)), multiply(multiply(u, derivative(w, v)), call(Function::Ln, u))));
        }
        case Kind::Function:
            if (e->function == Function::Ln) return divide(derivative(e->left, v), e->left);   // u'/u
            return multiply(outer_derivative(e->function, e->left), derivative(e->left, v));
        default: return number(0);
    }
}

// ---------------------------------------------------------------------------------------------
// Simplification
// ---------------------------------------------------------------------------------------------

namespace {

// A compact prefix serialisation used to order factors canonically.
std::string key(const Expr& e) {
    switch (e->kind) {
        case Kind::Number: return "#" + std::to_string(e->number.value());
        case Kind::Constant: return e->constant == Constant::Pi ? "pi" : "e";
        case Kind::Variable: return std::string(1, e->name);
        case Kind::Function: return std::string(function_name(e->function)) + "(" + key(e->left) + ")";
        case Kind::Negate: return "-(" + key(e->left) + ")";
        default: break;
    }
    static const char* const ops = "+-*/^";
    const char op = ops[static_cast<int>(e->kind) - static_cast<int>(Kind::Add)];
    return std::string(1, op) + "(" + key(e->left) + "," + key(e->right) + ")";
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

bool is_zero(const Number& n) { return n.value() == 0; }

bool integral(double v) { return std::isfinite(v) && v == std::round(v) && std::fabs(v) < 1e15; }

Expr fold(double v) { return number(Number::integer(static_cast<std::int64_t>(v))); }

Expr make_negate(const Expr& u) {
    if (u->kind == Kind::Number) return number(-u->number);
    if (u->kind == Kind::Negate) return u->left;
    return negate(u);
}

Expr make_power(const Expr& base, const Expr& exponent);

// coefficient * rest, keeping a quotient's coefficient in its numerator
Expr scale(const Number& c, const Expr& rest) {
    if (!rest) return number(c);
    if (c.is(1)) return rest;
    if (rest->kind == Kind::Divide) return divide(scale(c, rest->left), rest->right);
    if (is_number(rest, 1)) return number(c);
    return multiply(number(c), rest);
}

struct Term {
    Number coefficient;
    Expr rest;                // null for a constant term
};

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
        case Kind::Number: terms.push_back({sign * s->number, nullptr}); return;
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

Expr simplify_sum(const Expr& e) {
    std::vector<Term> terms;
    add_terms(simplify(e->left), Number::integer(1), terms);
    add_terms(simplify(e->right), Number::integer(e->kind == Kind::Subtract ? -1 : 1), terms);
    Number constant_term = Number::integer(0);
    std::vector<Term> merged;
    for (const Term& t : terms) {
        if (!t.rest) {
            constant_term = constant_term + t.coefficient;
            continue;
        }
        const auto match = std::find_if(merged.begin(), merged.end(), [&](const Term& m) { return same(m.rest, t.rest); });
        if (match != merged.end()) match->coefficient = match->coefficient + t.coefficient;
        else merged.push_back(t);
    }
    std::erase_if(merged, [](const Term& t) { return is_zero(t.coefficient); });
    if (!is_zero(constant_term)) merged.push_back({constant_term, nullptr});
    if (merged.empty()) return number(0);
    // Start with a positive term when there is one: "7-x" rather than "-x+7".
    const auto positive = std::find_if(merged.begin(), merged.end(), [](const Term& t) { return !t.coefficient.is_negative(); });
    if (positive != merged.end()) std::rotate(merged.begin(), positive, positive + 1);
    Expr result;
    for (const Term& t : merged) {
        const bool negative = t.coefficient.is_negative();
        const Expr piece = scale(negative ? -t.coefficient : t.coefficient, t.rest);
        if (!result) result = negative ? make_negate(piece) : piece;
        else result = negative ? subtract(result, piece) : add(result, piece);
    }
    return result;
}

struct Factor {
    Expr base;
    Expr exponent;
};

void add_factors(const Expr& s, bool inverse, Number& coefficient, std::vector<Factor>& top, std::vector<Factor>& bottom) {
    switch (s->kind) {
        case Kind::Number:
            if (inverse && is_zero(s->number)) {
                bottom.push_back({s, one()});      // keep a division by zero visible
            } else {
                coefficient = inverse ? coefficient / s->number : coefficient * s->number;
            }
            return;
        case Kind::Negate:
            coefficient = -coefficient;
            add_factors(s->left, inverse, coefficient, top, bottom);
            return;
        case Kind::Multiply:
            add_factors(s->left, inverse, coefficient, top, bottom);
            add_factors(s->right, inverse, coefficient, top, bottom);
            return;
        case Kind::Divide:
            add_factors(s->left, inverse, coefficient, top, bottom);
            add_factors(s->right, !inverse, coefficient, top, bottom);
            return;
        case Kind::Power:
            if (s->right->kind == Kind::Number && s->right->number.is_integer() &&
                (s->left->kind == Kind::Multiply || s->left->kind == Kind::Divide || s->left->kind == Kind::Negate)) {
                // (a b / c)^n = a^n b^n / c^n for a whole number n
                Number inner = Number::integer(1);
                std::vector<Factor> inner_top, inner_bottom;
                add_factors(s->left, false, inner, inner_top, inner_bottom);
                const Number& n = s->right->number;
                coefficient = inverse ? coefficient / inner.power(n) : coefficient * inner.power(n);
                const bool flip = inverse != n.is_negative();
                const Number size = n.is_negative() ? -n : n;
                for (const Factor& f : inner_top) (flip ? bottom : top).push_back({f.base, simplify(multiply(f.exponent, number(size)))});
                for (const Factor& f : inner_bottom) (flip ? top : bottom).push_back({f.base, simplify(multiply(f.exponent, number(size)))});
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
    for (const Factor& f : factors) {
        const auto match = std::find_if(merged.begin(), merged.end(), [&](const Factor& m) { return same(m.base, f.base); });
        if (match != merged.end()) match->exponent = simplify(add(match->exponent, f.exponent));
        else merged.push_back(f);
    }
    return merged;
}

// u^a / u^b = u^(a-b): equal bases above and below the fraction bar cancel.
void cancel(std::vector<Factor>& top, std::vector<Factor>& bottom) {
    for (auto below = bottom.begin(); below != bottom.end();) {
        const auto above = std::find_if(top.begin(), top.end(), [&](const Factor& f) { return same(f.base, below->base); });
        if (above == top.end()) {
            ++below;
            continue;
        }
        const Expr difference = simplify(subtract(above->exponent, below->exponent));
        if (difference->kind == Kind::Number && difference->number.is_negative()) {
            below->exponent = number(-difference->number);
            top.erase(above);
            ++below;
        } else {
            above->exponent = difference;
            below = bottom.erase(below);
        }
    }
}

// Drop u^0 and put the factors in a canonical order.
void tidy(std::vector<Factor>& factors) {
    std::erase_if(factors, [](const Factor& f) { return is_number(f.exponent, 0); });
    std::stable_sort(factors.begin(), factors.end(), [](const Factor& a, const Factor& b) {
        const int ra = rank(a.base), rb = rank(b.base);
        return ra != rb ? ra < rb : key(a.base) < key(b.base);
    });
}

Expr product(const std::vector<Factor>& factors) {
    Expr result;
    for (const Factor& f : factors) {
        const Expr piece = make_power(f.base, f.exponent);
        result = result ? multiply(result, piece) : piece;
    }
    return result;
}

Expr simplify_product(const Expr& e) {
    Number coefficient = Number::integer(1);
    std::vector<Factor> top, bottom;
    add_factors(simplify(e->left), false, coefficient, top, bottom);
    add_factors(simplify(e->right), e->kind == Kind::Divide, coefficient, top, bottom);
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
    return negative ? make_negate(result) : result;
}

Expr make_power(const Expr& base, const Expr& exponent) {
    if (is_number(exponent, 0)) return one();
    if (is_number(exponent, 1)) return base;
    if (is_number(base, 1)) return one();
    if (base->kind == Kind::Number && exponent->kind == Kind::Number) {
        if (is_number(base, 0) && !exponent->number.is_negative() && !is_number(exponent, 0)) return number(0);
        const Number value = base->number.power(exponent->number);
        if (value.exact()) return number(value);
        if (integral(value.value())) return fold(value.value());
    }
    if (base->kind == Kind::Power && exponent->kind == Kind::Number && exponent->number.is_integer())
        return make_power(base->left, simplify(multiply(base->right, exponent)));   // (u^a)^n = u^(an)
    return power(base, exponent);
}

Expr make_call(Function f, const Expr& u) {
    if (u->kind == Kind::Number || u->kind == Kind::Constant) {
        const double value = evaluate(call(f, u), 0.0);
        if (integral(value)) return fold(value);
    }
    if (f == Function::Ln && u->kind == Kind::Function && u->function == Function::Exp) return u->left;
    return call(f, u);
}

}  // namespace

Expr simplify(const Expr& e) {
    switch (e->kind) {
        case Kind::Number:
        case Kind::Constant:
        case Kind::Variable: return e;
        case Kind::Negate: return make_negate(simplify(e->left));
        case Kind::Add:
        case Kind::Subtract: return simplify_sum(e);
        case Kind::Multiply:
        case Kind::Divide: return simplify_product(e);
        case Kind::Power: return make_power(simplify(e->left), simplify(e->right));
        case Kind::Function: return make_call(e->function, simplify(e->left));
    }
    return e;
}

Expr nth_derivative(const Expr& e, int order, char variable) {
    Expr result = simplify(e);
    for (int k = 0; k < order; ++k) result = simplify(derivative(result, variable));
    return result;
}

}  // namespace calc
