// lorenz.hpp - the Lorenz system, explicit Runge-Kutta integrators and trajectory sampling.
//
// SPDX-License-Identifier: MIT

#pragma once

#include <array>
#include <cstddef>
#include <string_view>
#include <vector>

namespace lorenz {

// A point of the phase space (x, y, z), with the vector arithmetic the integrators need.
struct Vec3 {
    double x = 0, y = 0, z = 0;

    Vec3& operator+=(const Vec3& o) { x += o.x; y += o.y; z += o.z; return *this; }
    friend Vec3 operator+(Vec3 a, const Vec3& b) { return a += b; }
    friend Vec3 operator-(const Vec3& a, const Vec3& b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
    friend Vec3 operator*(double s, const Vec3& v) { return {s * v.x, s * v.y, s * v.z}; }
};

double norm(const Vec3& v);

// dx/dt = sigma (y - x),  dy/dt = x (rho - z) - y,  dz/dt = x y - beta z
struct Params {
    double sigma = 10.0;
    double rho = 28.0;
    double beta = 8.0 / 3.0;
};

Vec3 velocity(const Params& p, const Vec3& s);

// The equilibria: the origin, and for rho > 1 also C+- = (+-q, +-q, rho - 1) with q = sqrt(beta (rho - 1)).
std::vector<Vec3> equilibria(const Params& p);

// Integration methods, in the order the 'i' key cycles through them.
enum class Method { Euler, ModifiedEuler, RK2, RK3, RK4, RKF45 };
inline constexpr std::size_t kMethodCount = 6;
inline constexpr std::array<Method, kMethodCount> kMethods = {Method::Euler, Method::ModifiedEuler, Method::RK2,
                                                              Method::RK3,   Method::RK4,           Method::RKF45};

// Short names shown in the status line: Euler, EulerMod, RungeKutta2, RungeKutta3, RungeKutta4, RKF45.
std::string_view method_name(Method m);
// Order of the global error (RKF45: of the embedded solution it advances with).
int method_order(Method m);
Method next_method(Method m);
// Inverse of method_name (case-insensitive); returns false for an unknown name.
bool method_from_name(std::string_view name, Method& out);

// Advances a state by time steps of size h with one method. Fixed-step methods take exactly one
// step; RKF45 covers the interval h with as many adaptive substeps as its error control needs and
// remembers the last substep size for the next call.
class Stepper {
public:
    explicit Stepper(Method m = Method::RK3) : method_(m) {}

    Method method() const { return method_; }
    void set_method(Method m) { method_ = m; substep_ = 0; }

    // Error tolerance of RKF45: each substep keeps |y5 - y4| <= tol (1 + |y|) componentwise.
    static constexpr double kTolerance = 1e-9;

    Vec3 advance(const Params& p, const Vec3& y, double h);

    // Substeps taken by RKF45 so far (accepted and rejected), for diagnostics and tests.
    long substeps_accepted() const { return accepted_; }
    long substeps_rejected() const { return rejected_; }

private:
    Vec3 fehlberg(const Params& p, Vec3 y, double h);

    Method method_;
    double substep_ = 0; // last accepted RKF45 substep, 0 = not chosen yet
    long accepted_ = 0;
    long rejected_ = 0;
};

// What to integrate: `points` stored points, starting at `start`, with `skip + 1` integration
// steps of size dt between consecutive stored points.
struct Run {
    Params params;
    Vec3 start{1.0, -2.0, 1.0};
    double dt = 0.001;
    int skip = 1;
    int points = 50000;
    Method method = Method::RK3;

    double duration() const { return dt * (skip + 1) * (points > 0 ? points - 1 : 0); }
};

std::vector<Vec3> integrate(const Run& run);

} // namespace lorenz
