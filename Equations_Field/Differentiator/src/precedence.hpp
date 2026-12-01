// How strongly an expression binds, shared by the printers: a child printed where a stronger
// binding is needed gets brackets.

#pragma once

#include <cmath>

#include "expression.hpp"

namespace calc::detail {

// 1 sum, 2 leading minus, 3 product, 4 power, 5 atom.
enum Level { kSum = 1, kSign = 2, kProduct = 3, kPower = 4, kAtom = 5 };

// Inexact numbers that print with an exponent ("1.5e-07") are written m\cdot10^{k} in TeX.
bool uses_exponent(double v);

inline int number_level(const Number& n, bool tex) {
    if (n.is_negative()) return kSign;
    if (tex && !n.exact() && std::isfinite(n.value()) && n.value() != std::round(n.value()) && uses_exponent(n.value()))
        return kProduct;
    return kAtom;
}

// `tex` is true for the typeset forms (TeX, MathML), where a quotient is a fraction and exp(u) a power.
inline int level(const Expr& e, bool tex) {
    switch (e->kind) {
        case Kind::Number: return number_level(e->number, tex);
        case Kind::Constant:
        case Kind::Variable: return kAtom;
        case Kind::Negate: return kSign;
        case Kind::Add:
        case Kind::Subtract: return kSum;
        case Kind::Multiply: return kProduct;
        case Kind::Divide: return tex ? kAtom : kProduct;
        case Kind::Power: return kPower;
        case Kind::Function: return tex && e->function == Function::Exp ? kPower : kAtom;
    }
    return kAtom;
}

inline bool starts_with_minus(const Expr& e) {
    switch (e->kind) {
        case Kind::Negate: return true;
        case Kind::Number: return e->number.is_negative();
        case Kind::Add:
        case Kind::Subtract: return starts_with_minus(e->left);
        default: return false;
    }
}

inline bool is_negative_number(const Expr& e) { return e->kind == Kind::Number && e->number.is_negative(); }

}  // namespace calc::detail
