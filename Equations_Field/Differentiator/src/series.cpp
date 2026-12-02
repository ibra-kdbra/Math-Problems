#include "series.hpp"

#include <cmath>
#include <limits>
#include <numbers>
#include <unordered_map>

namespace calc {

namespace {

using Series = std::vector<double>;

constexpr double kNaN = std::numeric_limits<double>::quiet_NaN();
constexpr double kInfinity = std::numeric_limits<double>::infinity();

Series constant_series(double c, std::size_t size) {
    Series s(size, 0.0);
    s[0] = c;
    return s;
}

Series undefined(std::size_t size) { return Series(size, kNaN); }

// Terms with a zero factor are skipped, so that an infinite constant (an overflow) times the
// zero higher coefficients of a constant stays 0 instead of becoming NaN.
double times(double a, double b) { return a == 0 || b == 0 ? 0.0 : a * b; }

Series product(const Series& u, const Series& v) {
    Series w(u.size(), 0.0);
    for (std::size_t k = 0; k < w.size(); ++k)
        for (std::size_t j = 0; j <= k; ++j) w[k] += times(u[j], v[k - j]);
    return w;
}

// q = u / v by long division: q_k = (u_k - sum_{j>=1} v_j q_{k-j}) / v_0
Series quotient(const Series& u, const Series& v) {
    if (v[0] == 0) {
        Series q = undefined(u.size());
        q[0] = u[0] / v[0];
        return q;
    }
    Series q(u.size(), 0.0);
    for (std::size_t k = 0; k < q.size(); ++k) {
        double sum = u[k];
        for (std::size_t j = 1; j <= k; ++j) sum -= v[j] * q[k - j];
        q[k] = sum / v[0];
    }
    return q;
}

// w with w' = u' g for a known series g: w_k = (1/k) sum_{j=1}^{k} j u_j g_{k-j}
double integrate_step(const Series& u, const Series& g, std::size_t k) {
    double sum = 0;
    for (std::size_t j = 1; j <= k; ++j) sum += static_cast<double>(j) * times(u[j], g[k - j]);
    return sum / static_cast<double>(k);
}

Series exp_series(const Series& u) {
    Series w(u.size(), 0.0);
    w[0] = std::exp(u[0]);
    for (std::size_t k = 1; k < w.size(); ++k) w[k] = integrate_step(u, w, k);   // w' = u' w
    return w;
}

Series ln_series(const Series& u) {
    if (!(u[0] > 0)) {
        Series w = undefined(u.size());
        w[0] = u[0] == 0 ? -kInfinity : kNaN;
        return w;
    }
    Series w(u.size(), 0.0);
    w[0] = std::log(u[0]);
    for (std::size_t k = 1; k < w.size(); ++k) {        // u w' = u'
        double sum = 0;
        for (std::size_t j = 1; j < k; ++j) sum += static_cast<double>(j) * w[j] * u[k - j];
        w[k] = (u[k] - sum / static_cast<double>(k)) / u[0];
    }
    return w;
}

// sin and cos (sign = -1) or sinh and cosh (sign = +1) together: s' = u' c, c' = sign u' s
void trig_pair(const Series& u, double sign, Series& s, Series& c) {
    s.assign(u.size(), 0.0);
    c.assign(u.size(), 0.0);
    s[0] = sign < 0 ? std::sin(u[0]) : std::sinh(u[0]);
    c[0] = sign < 0 ? std::cos(u[0]) : std::cosh(u[0]);
    for (std::size_t k = 1; k < u.size(); ++k) {
        s[k] = integrate_step(u, c, k);
        c[k] = sign * integrate_step(u, s, k);
    }
}

// tan (sign = +1) or tanh (sign = -1): t' = u' (1 + sign t^2)
Series tan_series(const Series& u, double sign) {
    Series t(u.size(), 0.0), w(u.size(), 0.0);
    t[0] = sign > 0 ? std::tan(u[0]) : std::tanh(u[0]);
    w[0] = 1 + sign * t[0] * t[0];
    for (std::size_t k = 1; k < u.size(); ++k) {
        t[k] = integrate_step(u, w, k);
        double square = 0;
        for (std::size_t i = 0; i <= k; ++i) square += t[i] * t[k - i];
        w[k] = sign * square;
    }
    return t;
}

Series sqrt_series(const Series& u) {
    bool zero = true;
    for (double c : u) zero = zero && c == 0;
    if (zero) return Series(u.size(), 0.0);
    if (!(u[0] > 0)) {
        Series w = undefined(u.size());
        if (u[0] == 0) w[0] = 0;                        // defined, but not differentiable
        return w;
    }
    Series w(u.size(), 0.0);
    w[0] = std::sqrt(u[0]);
    for (std::size_t k = 1; k < w.size(); ++k) {        // w^2 = u
        double sum = u[k];
        for (std::size_t j = 1; j < k; ++j) sum -= w[j] * w[k - j];
        w[k] = sum / (2 * w[0]);
    }
    return w;
}

// u^r for a constant r
Series power_constant(const Series& u, double r) {
    const std::size_t size = u.size();
    bool constant_base = true;
    for (std::size_t k = 1; k < size; ++k) constant_base = constant_base && u[k] == 0;
    if (constant_base) return constant_series(std::pow(u[0], r), size);
    if (r == std::round(r) && std::fabs(r) <= 64) {
        Series result = constant_series(1.0, size), base = u;
        long e = std::lround(std::fabs(r));
        while (e > 0) {
            if (e & 1) result = product(result, base);
            e >>= 1;
            if (e > 0) base = product(base, base);
        }
        return r < 0 ? quotient(constant_series(1.0, size), result) : result;
    }
    if (u[0] == 0) {
        Series w = undefined(size);
        w[0] = std::pow(u[0], r);
        return w;
    }
    Series w(size, 0.0);
    w[0] = std::pow(u[0], r);                           // NaN for u_0 < 0
    for (std::size_t k = 1; k < size; ++k) {            // u w' = r u' w
        double sum = 0;
        for (std::size_t j = 1; j <= k; ++j)
            sum += ((r + 1) * static_cast<double>(j) - static_cast<double>(k)) * u[j] * w[k - j];
        w[k] = sum / (static_cast<double>(k) * u[0]);
    }
    return w;
}

// The series of 1 / sqrt(1 - u^2) or 1 / (1 + u^2), used by asin, acos and atan.
Series arc_factor(const Series& u, bool tangent) {
    const std::size_t size = u.size();
    const Series square = product(u, u);
    Series inner(size, 0.0);
    for (std::size_t k = 0; k < size; ++k) inner[k] = (tangent ? 1.0 : -1.0) * square[k];
    inner[0] += 1.0;
    return tangent ? quotient(constant_series(1.0, size), inner) : power_constant(inner, -0.5);
}

struct Context {
    double a;
    std::size_t size;
    const Bindings& bindings;
    const SeriesObserver& observer;
    std::unordered_map<Expr, Series> memo;
};

Series expand(const Expr& e, Context& c);

Series expand_node(const Expr& e, Context& context) {
    const double a = context.a;
    const std::size_t size = context.size;
    const Bindings& bindings = context.bindings;
    switch (e->kind) {
        case Kind::Number: return constant_series(e->number.value(), size);
        case Kind::Constant: return constant_series(e->constant == Constant::Pi ? std::numbers::pi : std::numbers::e, size);
        case Kind::Variable: {
            if (e->name != 'x') return constant_series(bindings.get(e->name), size);
            Series s = constant_series(a, size);
            if (size > 1) s[1] = 1;
            return s;
        }
        case Kind::Negate: {
            Series s = expand(e->left, context);
            for (double& c : s) c = -c;
            return s;
        }
        case Kind::Function: break;
        default: {
            const Series u = expand(e->left, context);
            const Series v = expand(e->right, context);
            switch (e->kind) {
                case Kind::Add:
                case Kind::Subtract: {
                    Series w(size);
                    for (std::size_t k = 0; k < size; ++k) w[k] = e->kind == Kind::Add ? u[k] + v[k] : u[k] - v[k];
                    return w;
                }
                case Kind::Multiply: return product(u, v);
                case Kind::Divide: return quotient(u, v);
                case Kind::Power:
                    if (!depends_on(e->right, 'x')) return power_constant(u, v[0]);
                    return exp_series(product(v, ln_series(u)));      // u^v = exp(v ln u)
                default: return undefined(size);
            }
        }
    }
    const Series u = expand(e->left, context);
    Series s, c;
    switch (e->function) {
        case Function::Sin: trig_pair(u, -1, s, c); return s;
        case Function::Cos: trig_pair(u, -1, s, c); return c;
        case Function::Sinh: trig_pair(u, 1, s, c); return s;
        case Function::Cosh: trig_pair(u, 1, s, c); return c;
        case Function::Tan: return tan_series(u, 1);
        case Function::Tanh: return tan_series(u, -1);
        case Function::Exp: return exp_series(u);
        case Function::Ln: return ln_series(u);
        case Function::Sqrt: return sqrt_series(u);
        case Function::Asin:
        case Function::Acos:
        case Function::Atan: {
            const Series g = arc_factor(u, e->function == Function::Atan);
            Series w(size, 0.0);
            w[0] = e->function == Function::Asin ? std::asin(u[0]) : e->function == Function::Acos ? std::acos(u[0]) : std::atan(u[0]);
            const double sign = e->function == Function::Acos ? -1.0 : 1.0;
            for (std::size_t k = 1; k < size; ++k) w[k] = sign * integrate_step(u, g, k);
            return w;
        }
    }
    return undefined(size);
}

Series expand(const Expr& e, Context& c) {
    const auto cached = c.memo.find(e);
    if (cached != c.memo.end()) return cached->second;
    Series s = expand_node(e, c);
    if (c.observer) c.observer(e, s);
    c.memo.emplace(e, s);
    return s;
}

}  // namespace

std::vector<double> taylor_coefficients(const Expr& f, double a, int order, const Bindings& bindings,
                                        const SeriesObserver& observer) {
    if (order < 0) order = 0;
    Context context{a, static_cast<std::size_t>(order) + 1, bindings, observer, {}};
    return expand(f, context);
}

bool all_finite(const std::vector<double>& values) {
    for (double v : values)
        if (!std::isfinite(v)) return false;
    return true;
}

TangentCase tangent_case(double value, double slope) {
    if (!std::isfinite(value)) return TangentCase::UndefinedValue;
    if (std::isnan(slope)) return TangentCase::UndefinedSlope;
    if (std::isinf(slope)) return TangentCase::Vertical;
    return TangentCase::Line;
}

}  // namespace calc
