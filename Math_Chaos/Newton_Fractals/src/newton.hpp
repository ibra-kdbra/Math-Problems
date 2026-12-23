// Newton's method on the complex plane: functions given by their roots and poles, the iteration, and what can trap it.
#pragma once

#include <algorithm>
#include <cmath>
#include <complex>
#include <cstddef>
#include <vector>

namespace newton {

using Complex = std::complex<double>;

constexpr double kPi = 3.14159265358979323846;
constexpr std::size_t kMostPoints = 8;  ///< roots and poles together
constexpr double kNear = 1e-3;          ///< a point this close to a root has arrived

/// f(z) = (z - root) (z - root) ... / ((z - pole) ...). The same root twice is a double root.
struct Function {
    std::vector<Complex> roots, poles;
};

enum class Rule { Newton, Halley };
struct Method {
    Rule rule = Rule::Newton;
    double factor = 1;  ///< of the step: below 1 is careful, above 1 is hasty
};

inline Complex value(const Function& f, Complex z) {
    Complex top = 1, bottom = 1;
    for (const Complex r : f.roots) top *= z - r;
    for (const Complex p : f.poles) bottom *= z - p;
    return top / bottom;
}

/// f'/f is the sum of 1/(z - root) minus that of 1/(z - pole). With the squares of the same terms, f''/f is
/// first^2 - second. No coefficients are needed, and nothing is lost to rounding close to a root.
struct Sums {
    Complex first, second;
};
inline Sums sums(const Function& f, Complex z) {
    double a = 0, b = 0, c = 0, d = 0;
    const auto add = [&](Complex point, double sign) {
        const double x = z.real() - point.real(), y = z.imag() - point.imag(), inverse = 1 / (x * x + y * y);
        const double re = x * inverse, im = -y * inverse;
        a += sign * re, b += sign * im;
        c += sign * (re * re - im * im), d += sign * 2 * re * im;
    };
    for (const Complex r : f.roots) add(r, 1);
    for (const Complex p : f.poles) add(p, -1);
    return {{a, b}, {c, d}};
}

/// One step. Newton: z - f/f'. Halley: z - 2 f f' / (2 f'^2 - f f'').
inline Complex step(const Function& f, const Method& m, Complex z) {
    const Sums s = sums(f, z);
    return z - m.factor * (m.rule == Rule::Newton ? 1.0 / s.first : 2.0 * s.first / (s.first * s.first + s.second));
}

struct Journey {
    int root = -1;         ///< the root nearest to the end; -1 when there is none or the point ran off to infinity
    bool arrived = false;  ///< within kNear of that root
    double steps = 0;      ///< steps taken; with a fraction for an arrival, so that it varies smoothly with the start
    Complex end;
};

/// Steps from `z` until a root is reached, but at most `limit`.
inline Journey follow(const Function& f, const Method& m, Complex z, int limit) {
    Complex before = z;
    for (int n = 0;; ++n) {
        if (!(std::norm(z) < 1e30)) return {-1, false, static_cast<double>(n), z};
        int nearest = -1;
        double least = 1e300;
        for (std::size_t k = 0; k < f.roots.size(); ++k)
            if (const double d = std::norm(z - f.roots[k]); d < least) least = d, nearest = static_cast<int>(k);
        if (least < kNear * kNear) {
            if (n == 0) return {nearest, true, 0, z};
            // The number of correct digits doubles with every step, so the logarithm of the distance is interpolated
            // on a logarithmic scale again.
            const double from = -std::log(std::min(0.9, std::abs(before - f.roots[static_cast<std::size_t>(nearest)])));
            const double to = -0.5 * std::log(std::max(least, 1e-30));
            return {nearest, true, n - 1 + std::log(-std::log(kNear) / from) / std::log(to / from), z};
        }
        if (n >= limit) return {nearest, false, static_cast<double>(n), z};
        before = z;
        z = step(f, m, z);
    }
}

// ---- polynomials: coefficients from the constant term upwards ------------------------------------------------------

using Polynomial = std::vector<Complex>;

inline Polynomial multiply(const Polynomial& a, const Polynomial& b) {
    if (a.empty() || b.empty()) return {};
    Polynomial out(a.size() + b.size() - 1);
    for (std::size_t i = 0; i < a.size(); ++i)
        for (std::size_t j = 0; j < b.size(); ++j) out[i + j] += a[i] * b[j];
    return out;
}
inline Polynomial add(Polynomial a, const Polynomial& b, double times = 1) {
    a.resize(std::max(a.size(), b.size()));
    for (std::size_t i = 0; i < b.size(); ++i) a[i] += times * b[i];
    return a;
}
inline Polynomial derivative(const Polynomial& p) {
    Polynomial out;
    for (std::size_t i = 1; i < p.size(); ++i) out.push_back(static_cast<double>(i) * p[i]);
    return out;
}
inline Complex evaluate(const Polynomial& p, Complex z) {
    Complex v = 0;
    for (std::size_t k = p.size(); k-- > 0;) v = v * z + p[k];
    return v;
}
inline Polynomial expand(const std::vector<Complex>& roots) {
    Polynomial out{1};
    for (const Complex r : roots) out = multiply(out, {-r, 1});
    return out;
}

/// All roots at once with the Aberth-Ehrlich method. Roots closer together than kNear are taken for one multiple root.
inline std::vector<Complex> solve(Polynomial p) {
    double largest = 0;
    for (const Complex c : p) largest = std::max(largest, std::abs(c));
    while (!p.empty() && std::abs(p.back()) <= 1e-12 * largest) p.pop_back();
    if (p.size() < 2) return {};
    const std::size_t n = p.size() - 1;
    const Polynomial slopes = derivative(p);
    double bound = 0;
    for (std::size_t i = 0; i < n; ++i) bound = std::max(bound, std::pow(std::abs(p[i] / p[n]), 1.0 / static_cast<double>(n - i)));
    std::vector<Complex> z(n);
    for (std::size_t i = 0; i < n; ++i) z[i] = std::polar(std::max(bound, 1e-9), 2 * kPi * static_cast<double>(i) / static_cast<double>(n) + 0.4);
    for (int round = 0; round < 500; ++round) {
        double moved = 0;
        for (std::size_t i = 0; i < n; ++i) {
            const Complex v = evaluate(p, z[i]), slope = evaluate(slopes, z[i]);
            if (v == 0.0) continue;
            Complex push = 0;
            for (std::size_t j = 0; j < n; ++j)
                if (j != i && z[j] != z[i]) push += 1.0 / (z[i] - z[j]);
            const Complex by = 1.0 / (slope / v - push);
            if (!std::isfinite(by.real()) || !std::isfinite(by.imag())) continue;
            z[i] -= by;
            moved = std::max(moved, std::abs(by));
        }
        if (moved < 1e-15 * std::max(1.0, bound)) break;
    }
    // A multiple root comes out as a small cluster around the exact place, which is a simple root of a derivative.
    std::vector<bool> placed(n);
    for (std::size_t i = 0; i < n; ++i) {
        if (placed[i]) continue;
        std::vector<std::size_t> cluster;
        for (std::size_t j = i; j < n; ++j)
            if (!placed[j] && std::abs(z[j] - z[i]) < kNear) cluster.push_back(j);
        Complex sum = 0;
        for (const std::size_t j : cluster) sum += z[j];
        Complex place = sum / static_cast<double>(cluster.size());
        if (cluster.size() > 1) {
            Polynomial d = p;
            for (std::size_t k = 1; k < cluster.size(); ++k) d = derivative(d);
            for (int round = 0; round < 4; ++round) place -= evaluate(d, place) / evaluate(derivative(d), place);
        }
        for (const std::size_t j : cluster) z[j] = place, placed[j] = true;
    }
    return z;
}

// ---- where Newton's method gets stuck ------------------------------------------------------------------------------

/// The zeros of f'' that are not roots. If whole regions of starts never reach a root because a cycle attracts them,
/// one of these points is among them (a theorem of Fatou), so following them finds every such cycle.
inline std::vector<Complex> free_points(const Function& f) {
    const Polynomial p = expand(f.roots), q = expand(f.poles), p1 = derivative(p), q1 = derivative(q);
    // The numerator of (p/q)'' = (p'' q^2 - 2 p' q' q - p q'' q + 2 p q'^2) / q^3.
    Polynomial top = multiply(derivative(p1), multiply(q, q));
    top = add(top, multiply(multiply(p1, q1), q), -2);
    top = add(top, multiply(multiply(p, derivative(q1)), q), -1);
    top = add(top, multiply(p, multiply(q1, q1)), 2);
    std::vector<Complex> out;
    for (const Complex z : solve(top)) {
        const auto at = [&](Complex point) { return std::abs(z - point) < kNear; };
        if (std::none_of(f.roots.begin(), f.roots.end(), at) && std::none_of(f.poles.begin(), f.poles.end(), at) && std::none_of(out.begin(), out.end(), at)) out.push_back(z);
    }
    return out;
}

/// Far away f is like a power z^d, with d the number of roots minus that of poles, and a step multiplies z by 1 - 1/d.
/// That leads inwards when d is positive, and outwards otherwise.
inline bool infinity_attracts(const Function& f) { return f.poles.size() >= f.roots.size(); }

struct Cycle {
    std::vector<Complex> points;
    double pull = 0;  ///< a small distance to the cycle shrinks to this part of it in one round
};

/// Every attracting cycle of Newton's method with whole steps.
inline std::vector<Cycle> cycles(const Function& f) {
    constexpr int settle = 5000, longest = 200;
    std::vector<Cycle> out;
    for (const Complex start : free_points(f)) {
        const Journey j = follow(f, {}, start, settle);
        if (j.arrived || j.root < 0) continue;
        Cycle cycle;
        Complex z = j.end, slope = 1;
        do {
            cycle.points.push_back(z);
            const Sums s = sums(f, z);
            slope *= 1.0 - s.second / (s.first * s.first);  // N' = f f'' / f'^2
            z = step(f, {}, z);
        } while (std::abs(z - j.end) > 1e-7 && cycle.points.size() < longest);
        cycle.pull = std::abs(slope);
        const auto known = [&](const Cycle& c) { return std::any_of(c.points.begin(), c.points.end(), [&](Complex p) { return std::abs(p - j.end) < 1e-5; }); };
        if (std::abs(z - j.end) <= 1e-7 && cycle.pull < 1 && std::none_of(out.begin(), out.end(), known)) out.push_back(cycle);
    }
    return out;
}

/// All cubics at once: two roots stay at -1 and 1, the third one is c. Any three different points are such a triple
/// after moving, turning and scaling the plane, which does not change Newton's method. The only free point is the
/// middle of the three roots.
inline Function cubic(Complex c) { return {{-1, 1, c}, {}}; }
inline Complex middle(Complex c) { return c / 3.0; }

// ---- built-in functions --------------------------------------------------------------------------------------------

struct Preset {
    const char* name;
    Function function;
    const char* note;
};
inline std::vector<Complex> circle(int n, double radius = 1, double turn = 0) {
    std::vector<Complex> out;
    for (int k = 0; k < n; ++k) out.push_back(std::polar(radius, 2 * kPi * k / n + turn));
    return out;
}
inline const std::vector<Preset>& presets() {
    static const std::vector<Preset> list = [] {
        std::vector<Complex> ring = circle(4);
        for (const Complex z : circle(4, 2, kPi / 4)) ring.push_back(z);
        std::vector<Complex> twice = circle(3);
        twice.push_back(1);
        return std::vector<Preset>{
            {"cubic", {circle(3), {}}, "z^3 - 1: three roots, and wherever two basins meet, the third is there too"},
            {"quintic", {circle(5), {}}, "z^5 - 1: five roots"},
            {"ring", {ring, {}}, "z^8 + 15z^4 - 16: four roots inside, four outside"},
            {"row", {{-2, -1, 0, 1, 2}, {}}, "five roots on a line"},
            {"stuck", {solve({2, -2, 0, 1}), {}}, "z^3 - 2z + 2: many starts jump between 0 and 1 for ever"},
            {"rabbit", cubic({0.069720922461, 4.525417342918}), "a cubic with a cycle of six points: black rabbits"},
            {"double", {twice, {}}, "(z - 1)(z^3 - 1): a double root is reached slowly"},
            {"pole", {circle(3), {0}}, "(z^3 - 1) / z: a pole at 0, and the basins of Halley's method for z^3 - 1"},
        };
    }();
    return list;
}

}  // namespace newton
