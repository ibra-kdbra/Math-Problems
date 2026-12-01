#include "analysis.hpp"

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstdlib>

#include "calculus.hpp"
#include "limits.hpp"

namespace calc {

namespace {

using Clock = std::chrono::steady_clock;

double milliseconds_since(Clock::time_point start) {
    return std::chrono::duration<double, std::milli>(Clock::now() - start).count();
}

// Passes the rewrites on to the observer.
class Forwarder : public Tracer {
public:
    explicit Forwarder(Observer& observer) : observer_(observer) {}
    void rewrite(const Rewrite& step) override { observer_.rewrite(step); }

private:
    Observer& observer_;
};

}  // namespace

Number readable(double v) {
    const Number exact = Number::approximate(v);
    if (exact.exact() || !std::isfinite(v)) return exact;
    char buffer[32];
    std::snprintf(buffer, sizeof buffer, "%.6g", v);
    return Number(std::strtod(buffer, nullptr));
}

Analysis analyse(const Expr& f, int derivative_order, int series_order, double point, Observer* observer) {
    Observer silent;
    Observer& watch = observer != nullptr ? *observer : silent;
    Forwarder forwarder(watch);
    Tracer* const tracer = watch.wants_rewrites() ? &forwarder : nullptr;

    Analysis a;
    a.function = f;
    a.point = point;

    Clock::time_point start = Clock::now();
    try {
        const Budget budget(limits::kMaxNodesPerStage);
        a.simplified = simplify(f, tracer);
    } catch (const LimitExceeded&) {
        a.simplified = f;                                   // too large to simplify: differentiate as typed
    }
    watch.input_simplified(f, a.simplified, milliseconds_since(start));

    Expr current = a.simplified;
    for (int order = 1; order <= std::max(derivative_order, 1); ++order) {
        if (order > 1 && node_count(current) > kMaxDerivativeNodes) {
            a.omitted_reason = "the derivative of order " + std::to_string(order - 1) + " has " + std::to_string(node_count(current)) +
                               " nodes";
            break;
        }
        start = Clock::now();
        try {
            const Budget budget(limits::kMaxNodesPerStage);
            const Expr raw = derivative(current, 'x', tracer);
            const Expr next = simplify(raw, tracer);
            a.derivatives.push_back(next);
            watch.derivative_done(order, current, raw, next, milliseconds_since(start));
            current = next;
        } catch (const LimitExceeded&) {
            a.omitted_reason = "the derivative of order " + std::to_string(order) + " is too large to compute";
            break;
        }
    }
    if (a.derivatives.size() < static_cast<std::size_t>(std::max(derivative_order, 1)) && !a.omitted_reason.empty())
        watch.derivatives_omitted(static_cast<int>(a.derivatives.size()) + 1, a.omitted_reason);

    start = Clock::now();
    SeriesObserver series_observer;
    if (tracer != nullptr) series_observer = [&watch](const Expr& e, const std::vector<double>& c) { watch.series_expanded(e, c); };
    a.taylor = taylor_coefficients(f, point, series_order, {}, series_observer);
    watch.taylor_done(a.taylor, point, milliseconds_since(start));

    a.value = evaluate(f, point);
    a.slope = !a.derivatives.empty() ? evaluate(a.derivatives.front(), point)
                                     : (a.taylor.size() > 1 ? a.taylor[1] : taylor_coefficients(f, point, 1)[1]);
    a.tangent = tangent_case(a.value, a.slope);
    watch.tangent_done(a);
    return a;
}

Expr taylor_polynomial(const std::vector<double>& coefficients, double point) {
    const Expr shift = simplify(subtract(variable('x'), number(readable(point))));
    Expr result;
    for (std::size_t k = 0; k < coefficients.size(); ++k) {
        if (coefficients[k] == 0) continue;
        const Expr term = simplify(multiply(number(readable(coefficients[k])), power(shift, number(static_cast<std::int64_t>(k)))));
        result = result ? add(result, term) : term;
    }
    return result ? result : number(0);
}

Expr tangent_line(double value, double slope, double point) {
    const Expr linear = simplify(multiply(number(readable(slope)), variable('x')));
    const Number intercept = readable(value - slope * point);
    if (is_number(linear, 0)) return number(intercept);
    if (intercept.value() == 0) return linear;
    return add(linear, number(intercept));
}

}  // namespace calc
