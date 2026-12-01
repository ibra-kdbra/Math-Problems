// Symbolic differentiation and simplification.

#pragma once

#include "expression.hpp"

namespace calc {

// d/d(variable) of `e`, not simplified. Letters other than `variable` are constants.
Expr derivative(const Expr& e, char variable = 'x');

// An equivalent, usually smaller expression: constants folded, neutral elements removed, like
// terms of sums and equal bases of products collected. Wherever the original expression has a
// finite value the simplified one has the same value (up to rounding); the converse need not hold
// (0 * ln(x) becomes 0 also at x = 0).
Expr simplify(const Expr& e);

// simplify(derivative(e)) applied `order` times.
Expr nth_derivative(const Expr& e, int order, char variable = 'x');

}  // namespace calc
