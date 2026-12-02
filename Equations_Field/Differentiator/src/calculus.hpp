// Symbolic differentiation and simplification.

#pragma once

#include "expression.hpp"
#include "trace.hpp"

namespace calc {

// d/d(variable) of `e`, not simplified. Letters other than `variable` are constants. Shared
// sub-trees are differentiated once. Every rule applied is reported to `tracer` when there is one.
Expr derivative(const Expr& e, char variable = 'x', Tracer* tracer = nullptr);

// An equivalent, usually smaller expression: constants folded, neutral elements removed, like
// terms of sums and equal bases of products collected. Wherever the original expression has a
// finite value the simplified one has the same value (up to rounding); the converse need not hold
// (0 * ln(x) becomes 0 also at x = 0).
//
// Results are cached by node, so simplifying shared sub-trees or an already simplified expression
// costs little. With a `tracer` the cache is bypassed for this call, and every rewrite that changes
// something is reported, innermost first.
Expr simplify(const Expr& e, Tracer* tracer = nullptr);

// simplify(derivative(e)) applied `order` times.
Expr nth_derivative(const Expr& e, int order, char variable = 'x');

}  // namespace calc
