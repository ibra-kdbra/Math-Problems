// The analysis of one function: its derivatives, its Taylor expansion and its tangent line at a
// point. The calculus modules do the work; an Observer can watch every step (the HTML log does).

#pragma once

#include <string>
#include <string_view>
#include <vector>

#include "expression.hpp"
#include "limits.hpp"
#include "series.hpp"
#include "trace.hpp"

namespace calc {

// Derivatives grow quickly with the order (each product or quotient rule roughly doubles the size).
// Once one has more nodes than this, the higher ones are not computed or printed.
inline constexpr std::size_t kMaxDerivativeNodes = limits::kMaxPrintedNodes;

struct Analysis {
    Expr function;                       // as typed (not simplified)
    Expr simplified;
    std::vector<Expr> derivatives;       // f', f'', ... simplified; may stop before the order asked for
    std::string omitted_reason;          // why the list stops early (empty when it does not)
    double point = 0;
    std::vector<double> taylor;          // c_0 .. c_n at `point`
    double value = 0, slope = 0;         // f(point) and f'(point)
    TangentCase tangent = TangentCase::Line;
};

// Receives the steps of analyse() as they happen. All members do nothing by default.
class Observer {
public:
    virtual ~Observer() = default;

    // Whether rewrite() and series_expanded() are wanted; when not, the calculus runs untraced.
    virtual bool wants_rewrites() const { return false; }

    // A rule applied while differentiating or simplifying (see Rewrite). Rewrites arrive before
    // the stage event of the stage they belong to.
    virtual void rewrite(const Rewrite&) {}
    virtual void series_expanded(const Expr&, const std::vector<double>&) {}

    virtual void input_simplified(const Expr&, const Expr&, double /*milliseconds*/) {}
    // f^(order) = `simplified`, from `source` (the previous derivative) through `raw` (not simplified).
    virtual void derivative_done(int /*order*/, const Expr& /*source*/, const Expr& /*raw*/, const Expr& /*simplified*/,
                                 double /*milliseconds*/) {}
    virtual void derivatives_omitted(int /*first_order*/, const std::string& /*reason*/) {}
    virtual void taylor_done(const std::vector<double>&, double /*point*/, double /*milliseconds*/) {}
    virtual void tangent_done(const Analysis&) {}
};

// Derivatives up to `derivative_order` (at least 1 is computed for the tangent; see
// kMaxDerivativeNodes), the Taylor coefficients up to `series_order` and the tangent at `point`.
Analysis analyse(const Expr& f, int derivative_order, int series_order, double point, Observer* observer = nullptr);

// A number as it should read: a fraction with a small denominator when it is one, otherwise a
// decimal with six significant digits.
Number readable(double value);

// The Taylor polynomial sum c_k (x - a)^k as an expression (zero terms left out).
Expr taylor_polynomial(const std::vector<double>& coefficients, double point);

// The tangent y = f'(a)(x - a) + f(a) multiplied out, for TangentCase::Line.
Expr tangent_line(double value, double slope, double point);

}  // namespace calc
