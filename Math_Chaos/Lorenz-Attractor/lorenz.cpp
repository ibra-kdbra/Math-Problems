// lorenz.cpp - the Lorenz vector field and the Runge-Kutta family used to integrate it.
//
// SPDX-License-Identifier: MIT

#include "lorenz.hpp"

#include <algorithm>
#include <cctype>
#include <cmath>

namespace lorenz {

double norm(const Vec3& v) { return std::sqrt(v.x * v.x + v.y * v.y + v.z * v.z); }

Vec3 velocity(const Params& p, const Vec3& s) {
    return {p.sigma * (s.y - s.x), s.x * (p.rho - s.z) - s.y, s.x * s.y - p.beta * s.z};
}

std::vector<Vec3> equilibria(const Params& p) {
    std::vector<Vec3> e{{0.0, 0.0, 0.0}};
    if (p.rho > 1.0 && p.beta > 0.0) {
        const double q = std::sqrt(p.beta * (p.rho - 1.0));
        e.push_back({q, q, p.rho - 1.0});
        e.push_back({-q, -q, p.rho - 1.0});
    }
    return e;
}

std::string_view method_name(Method m) {
    switch (m) {
    case Method::Euler: return "Euler";
    case Method::ModifiedEuler: return "EulerMod";
    case Method::RK2: return "RungeKutta2";
    case Method::RK3: return "RungeKutta3";
    case Method::RK4: return "RungeKutta4";
    case Method::RKF45: return "RKF45";
    }
    return "?";
}

int method_order(Method m) {
    switch (m) {
    case Method::Euler: return 1;
    case Method::ModifiedEuler:
    case Method::RK2: return 2;
    case Method::RK3: return 3;
    case Method::RK4:
    case Method::RKF45: return 4;
    }
    return 0;
}

Method next_method(Method m) {
    const auto it = std::find(kMethods.begin(), kMethods.end(), m);
    const auto index = static_cast<std::size_t>(it - kMethods.begin());
    return kMethods[(index + 1) % kMethodCount];
}

bool method_from_name(std::string_view name, Method& out) {
    auto same = [](std::string_view a, std::string_view b) {
        return a.size() == b.size() && std::equal(a.begin(), a.end(), b.begin(), [](char c, char d) {
                   return std::tolower(static_cast<unsigned char>(c)) == std::tolower(static_cast<unsigned char>(d));
               });
    };
    for (const Method m : kMethods) {
        if (same(name, method_name(m))) {
            out = m;
            return true;
        }
    }
    return false;
}

Vec3 Stepper::advance(const Params& p, const Vec3& y, double h) {
    switch (method_) {
    case Method::Euler:
        // y' = y + h f(y)
        return y + h * velocity(p, y);

    case Method::ModifiedEuler: {
        // Heun's predictor-corrector: average the slopes at both ends of an Euler step.
        const Vec3 k1 = velocity(p, y);
        const Vec3 k2 = velocity(p, y + h * k1);
        return y + (0.5 * h) * (k1 + k2);
    }

    case Method::RK2: {
        // Explicit midpoint rule: the slope half a step ahead.
        const Vec3 k1 = velocity(p, y);
        const Vec3 k2 = velocity(p, y + (0.5 * h) * k1);
        return y + h * k2;
    }

    case Method::RK3: {
        // Kutta's third-order rule, weights 1/6, 4/6, 1/6 (Simpson's rule in time).
        const Vec3 k1 = velocity(p, y);
        const Vec3 k2 = velocity(p, y + (0.5 * h) * k1);
        const Vec3 k3 = velocity(p, y + (-h) * k1 + (2.0 * h) * k2);
        return y + (h / 6.0) * (k1 + 4.0 * k2 + k3);
    }

    case Method::RK4: {
        const Vec3 k1 = velocity(p, y);
        const Vec3 k2 = velocity(p, y + (0.5 * h) * k1);
        const Vec3 k3 = velocity(p, y + (0.5 * h) * k2);
        const Vec3 k4 = velocity(p, y + h * k3);
        return y + (h / 6.0) * (k1 + 2.0 * k2 + 2.0 * k3 + k4);
    }

    case Method::RKF45:
        return fehlberg(p, y, h);
    }
    return y;
}

// Runge-Kutta-Fehlberg 4(5): six slopes give a fourth- and a fifth-order solution; their
// difference estimates the local error of the fourth-order one, which is the one kept. After each
// attempt the substep is scaled by 0.9 (tolerance / error)^(1/5), limited to [0.2, 5]; a substep
// that is cut short to land exactly on t + h leaves the proposal for the next one unchanged.
Vec3 Stepper::fehlberg(const Params& p, Vec3 y, double h) {
    if (!(h > 0.0)) return y;
    double remaining = h;
    double sub = substep_ > 0.0 ? substep_ : h;
    while (remaining > 0.0) {
        const double s = std::min(sub, remaining);

        const Vec3 k1 = velocity(p, y);
        const Vec3 k2 = velocity(p, y + (s / 4.0) * k1);
        const Vec3 k3 = velocity(p, y + (s * 3.0 / 32.0) * k1 + (s * 9.0 / 32.0) * k2);
        const Vec3 k4 = velocity(p, y + (s * 1932.0 / 2197.0) * k1 + (s * -7200.0 / 2197.0) * k2 +
                                        (s * 7296.0 / 2197.0) * k3);
        const Vec3 k5 = velocity(p, y + (s * 439.0 / 216.0) * k1 + (s * -8.0) * k2 + (s * 3680.0 / 513.0) * k3 +
                                        (s * -845.0 / 4104.0) * k4);
        const Vec3 k6 = velocity(p, y + (s * -8.0 / 27.0) * k1 + (s * 2.0) * k2 + (s * -3544.0 / 2565.0) * k3 +
                                        (s * 1859.0 / 4104.0) * k4 + (s * -11.0 / 40.0) * k5);

        const Vec3 fourth = y + s * ((25.0 / 216.0) * k1 + (1408.0 / 2565.0) * k3 + (2197.0 / 4104.0) * k4 +
                                     (-1.0 / 5.0) * k5);
        const Vec3 fifth = y + s * ((16.0 / 135.0) * k1 + (6656.0 / 12825.0) * k3 + (28561.0 / 56430.0) * k4 +
                                    (-9.0 / 50.0) * k5 + (2.0 / 55.0) * k6);

        // Largest componentwise error relative to the mixed tolerance tol (1 + |y_i|).
        const Vec3 diff = fifth - fourth;
        const double ratio = std::max({std::fabs(diff.x) / (kTolerance * (1.0 + std::fabs(y.x))),
                                       std::fabs(diff.y) / (kTolerance * (1.0 + std::fabs(y.y))),
                                       std::fabs(diff.z) / (kTolerance * (1.0 + std::fabs(y.z)))});
        const double factor = ratio > 0.0 ? std::clamp(0.9 * std::pow(ratio, -0.2), 0.2, 5.0) : 5.0;

        if (ratio <= 1.0 || s <= 1e-12 * h) {
            y = fourth;
            remaining = (s == remaining) ? 0.0 : remaining - s;
            if (s == sub) sub = s * factor;
            ++accepted_;
        } else {
            sub = s * factor;
            ++rejected_;
        }
        if (!std::isfinite(y.x + y.y + y.z)) break; // diverged: stop instead of looping forever
    }
    substep_ = sub;
    return y;
}

std::vector<Vec3> integrate(const Run& run) {
    std::vector<Vec3> out;
    if (run.points <= 0) return out;
    out.reserve(static_cast<std::size_t>(run.points));
    Stepper stepper{run.method};
    Vec3 y = run.start;
    out.push_back(y);
    const int steps_between = std::max(0, run.skip) + 1;
    for (int i = 1; i < run.points; ++i) {
        for (int k = 0; k < steps_between; ++k) y = stepper.advance(run.params, y, run.dt);
        out.push_back(y);
    }
    return out;
}

} // namespace lorenz
