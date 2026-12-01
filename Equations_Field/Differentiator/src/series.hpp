// Taylor coefficients by arithmetic on truncated power series, and the tangent line.
//
// Every sub-expression is evaluated as a polynomial in t = x - a truncated after t^n: a constant
// c is (c, 0, ...), x is (a, 1, 0, ...), and each operation has a recurrence for the coefficients
// of its result (Cauchy product, quotient by long division, exp/ln/sin/cos/... from the
// differential equations they satisfy). The coefficients are f^(k)(a) / k! without building the
// k-th derivative symbolically, so high orders stay cheap.

#pragma once

#include <functional>
#include <vector>

#include "expression.hpp"

namespace calc {

inline constexpr int kMaxSeriesOrder = 20;

// Called with each sub-expression and the coefficients of its series, innermost first.
using SeriesObserver = std::function<void(const Expr&, const std::vector<double>&)>;

// Coefficients c_0 .. c_order of the Taylor polynomial of `f` at `a` (f(x) ~ sum c_k (x - a)^k).
// A coefficient is NaN or infinite when the function has no expansion of that order at `a`.
// Equal sub-expressions are expanded once.
std::vector<double> taylor_coefficients(const Expr& f, double a, int order, const Bindings& bindings = {},
                                        const SeriesObserver& observer = nullptr);

bool all_finite(const std::vector<double>& values);

enum class TangentCase {
    Line,              // y = f'(a) (x - a) + f(a)
    Vertical,          // f(a) finite, f'(a) infinite: the line x = a
    UndefinedValue,    // f(a) is not a finite number
    UndefinedSlope,    // f(a) finite, f'(a) NaN
};

TangentCase tangent_case(double value, double slope);

}  // namespace calc
