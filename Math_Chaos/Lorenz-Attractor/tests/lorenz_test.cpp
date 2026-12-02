// lorenz_test.cpp - numerical tests of the Lorenz vector field and the integrators.
// Build and run with `make test` (no display needed).
//
// SPDX-License-Identifier: MIT

#include <cmath>
#include <cstdio>
#include <string>

#include "../lorenz.hpp"

using namespace lorenz;

namespace {

int failures = 0;

#define CHECK(cond, ...)                                                                                              \
    do {                                                                                                              \
        if (!(cond)) {                                                                                                \
            ++failures;                                                                                               \
            std::printf("FAIL (line %d): ", __LINE__);                                                                \
            std::printf(__VA_ARGS__);                                                                                 \
            std::printf("\n");                                                                                        \
        }                                                                                                             \
    } while (0)

const Params classic{};

// Integrates from `start` to time T with constant step h.
Vec3 solve(Method m, Vec3 start, double h, double T, const Params& p = classic) {
    Stepper stepper{m};
    const long n = std::lround(T / h);
    for (long i = 0; i < n; ++i) start = stepper.advance(p, start, h);
    return start;
}

void test_vector_field() {
    for (const Vec3& e : equilibria(classic)) {
        CHECK(norm(velocity(classic, e)) < 1e-12, "|f| = %g at an equilibrium", norm(velocity(classic, e)));
    }
    CHECK(equilibria(classic).size() == 3, "classic parameters have three equilibria");
    CHECK(equilibria(Params{10, 0.5, 8.0 / 3}).size() == 1, "for rho < 1 the origin is the only equilibrium");

    const Vec3 v = velocity(classic, {1, 1, 1});
    CHECK(v.x == 0 && v.y == 26 && std::fabs(v.z - (1 - 8.0 / 3)) < 1e-15, "f(1, 1, 1) = (%g, %g, %g)", v.x, v.y, v.z);

    // The flow contracts phase-space volume uniformly: div f = -(sigma + 1 + beta) everywhere.
    const double eps = 1e-6;
    for (const Vec3& s : {Vec3{1, 2, 3}, Vec3{-7.5, 4, 30}, Vec3{12, -3, 0.5}}) {
        const double div = (velocity(classic, s + Vec3{eps, 0, 0}).x - velocity(classic, s - Vec3{eps, 0, 0}).x +
                            velocity(classic, s + Vec3{0, eps, 0}).y - velocity(classic, s - Vec3{0, eps, 0}).y +
                            velocity(classic, s + Vec3{0, 0, eps}).z - velocity(classic, s - Vec3{0, 0, eps}).z) /
                           (2 * eps);
        CHECK(std::fabs(div + (10 + 1 + 8.0 / 3)) < 1e-6, "divergence %g, expected %g", div, -(10 + 1 + 8.0 / 3));
    }
}

// On the z axis the system reduces to z' = -beta z. One step of an explicit s-stage Runge-Kutta
// method of order s <= 4 multiplies z by the Taylor polynomial of exp(-beta h) of degree s.
void test_linear_decay_factors() {
    const double beta = classic.beta;
    const double h = 0.05;
    const double q = -beta * h;
    const struct {
        Method m;
        double factor;
    } cases[] = {
        {Method::Euler, 1 + q},
        {Method::ModifiedEuler, 1 + q + q * q / 2},
        {Method::RK2, 1 + q + q * q / 2},
        {Method::RK3, 1 + q + q * q / 2 + q * q * q / 6},
        {Method::RK4, 1 + q + q * q / 2 + q * q * q / 6 + q * q * q * q / 24},
    };
    for (const auto& c : cases) {
        Stepper stepper{c.m};
        const Vec3 y = stepper.advance(classic, {0, 0, 2.0}, h);
        CHECK(y.x == 0 && y.y == 0 && std::fabs(y.z / 2.0 - c.factor) < 1e-15, "%s: factor %.17g, expected %.17g",
              std::string(method_name(c.m)).c_str(), y.z / 2.0, c.factor);
    }
    // RKF45 follows the exact solution z0 exp(-beta t) closely.
    Stepper rkf{Method::RKF45};
    Vec3 y{0, 0, 2.0};
    for (int i = 0; i < 100; ++i) y = rkf.advance(classic, y, 0.01);
    const double exact = 2.0 * std::exp(-beta * 1.0);
    CHECK(std::fabs(y.z - exact) < 1e-8, "RKF45 on z' = -beta z: %.12g vs exact %.12g", y.z, exact);
}

// Observed order of accuracy at T = 0.5 from (1, 1, 1), against a fine RK4 reference.
void test_orders() {
    const double T = 0.5;
    const Vec3 start{1, 1, 1};
    const Vec3 reference = solve(Method::RK4, start, 1e-4, T);
    const struct {
        Method m;
        double h;
    } cases[] = {{Method::Euler, 2e-3},
                 {Method::ModifiedEuler, 4e-3},
                 {Method::RK2, 4e-3},
                 {Method::RK3, 1e-2},
                 {Method::RK4, 2e-2}};
    for (const auto& c : cases) {
        const double e1 = norm(solve(c.m, start, c.h, T) - reference);
        const double e2 = norm(solve(c.m, start, c.h / 2, T) - reference);
        const double order = std::log2(e1 / e2);
        std::printf("%-12s h=%-6g error %.3e, h/2 error %.3e: observed order %.2f (expected %d)\n",
                    std::string(method_name(c.m)).c_str(), c.h, e1, e2, order, method_order(c.m));
        CHECK(std::fabs(order - method_order(c.m)) < 0.35, "%s: observed order %.2f",
              std::string(method_name(c.m)).c_str(), order);
    }

    Stepper rkf{Method::RKF45};
    Vec3 y = start;
    for (int i = 0; i < 50; ++i) y = rkf.advance(classic, y, 0.01);
    const double error = norm(y - reference);
    std::printf("RKF45        h=0.01   error %.3e (%ld substeps accepted, %ld rejected)\n", error,
                rkf.substeps_accepted(), rkf.substeps_rejected());
    CHECK(error < 1e-6, "RKF45 error %.3e at T = %g", error, T);
    CHECK(rkf.substeps_accepted() > 50, "RKF45 should split 0.01 steps at tolerance 1e-9");
}

// (x, y, z) -> (-x, -y, z) maps solutions to solutions, and negation is exact in floating point,
// so the mirrored start must give the exactly mirrored trajectory.
void test_symmetry() {
    for (const Method m : kMethods) {
        Run run;
        run.method = m;
        run.points = 2000;
        run.start = {3, -4, 20};
        const auto a = integrate(run);
        run.start = {-3, 4, 20};
        const auto b = integrate(run);
        bool mirrored = a.size() == b.size();
        for (std::size_t i = 0; mirrored && i < a.size(); ++i) {
            mirrored = a[i].x == -b[i].x && a[i].y == -b[i].y && a[i].z == b[i].z;
        }
        CHECK(mirrored, "%s: mirrored start does not give the mirrored trajectory",
              std::string(method_name(m)).c_str());
    }
}

void test_trajectory_sampling() {
    Run run;
    run.points = 1000;
    run.skip = 3;
    run.dt = 0.002;
    const auto path = integrate(run);
    CHECK(path.size() == 1000, "%zu points", path.size());
    CHECK(path.front().x == run.start.x && path.front().y == run.start.y && path.front().z == run.start.z,
          "the first point is the start");
    // Consecutive stored points are skip + 1 = 4 steps apart.
    Stepper stepper{run.method};
    Vec3 y = run.start;
    for (int k = 0; k < 4 * 10; ++k) y = stepper.advance(run.params, y, run.dt);
    CHECK(norm(y - path[10]) == 0, "point 10 should be 40 steps from the start");
    CHECK(std::fabs(run.duration() - 0.002 * 4 * 999) < 1e-12, "duration %g", run.duration());

    // A long run stays on the bounded attractor.
    run.points = 100000;
    run.skip = 1;
    run.dt = 0.005;
    double largest = 0;
    for (const Vec3& p : integrate(run)) largest = std::fmax(largest, norm(p));
    CHECK(largest > 20 && largest < 60, "largest |state| on the attractor %g", largest);
    CHECK(integrate(Run{Params{}, {1, 1, 1}, 0.01, 0, 0, Method::RK4}).empty(), "zero points");
}

// Sensitive dependence on initial conditions: the largest Lyapunov exponent of the classic
// system is about 0.906. Estimate it by following a nearby trajectory and renormalising the
// separation every time unit (Benettin's method).
void test_lyapunov_exponent() {
    Stepper a{Method::RK4}, b{Method::RK4};
    Vec3 u{1, 1, 1};
    const double h = 0.01;
    for (int i = 0; i < 2000; ++i) u = a.advance(classic, u, h); // settle on the attractor
    const double d0 = 1e-8;
    Vec3 v = u + Vec3{d0, 0, 0};
    double log_sum = 0;
    const int intervals = 1000;
    for (int k = 0; k < intervals; ++k) {
        for (int i = 0; i < 100; ++i) {
            u = a.advance(classic, u, h);
            v = b.advance(classic, v, h);
        }
        const double d = norm(v - u);
        log_sum += std::log(d / d0);
        v = u + (d0 / d) * (v - u);
    }
    const double lambda = log_sum / (intervals * 1.0);
    std::printf("largest Lyapunov exponent estimate: %.3f (literature: about 0.906)\n", lambda);
    CHECK(lambda > 0.83 && lambda < 0.98, "Lyapunov exponent estimate %g", lambda);
}

void test_names() {
    const char* expected[kMethodCount] = {"Euler", "EulerMod", "RungeKutta2", "RungeKutta3", "RungeKutta4", "RKF45"};
    Method m = Method::Euler;
    for (std::size_t k = 0; k < kMethodCount; ++k) {
        CHECK(method_name(m) == expected[k], "method %zu is called %s", k, std::string(method_name(m)).c_str());
        Method parsed = Method::RK4;
        CHECK(method_from_name(expected[k], parsed) && parsed == m, "parsing %s", expected[k]);
        m = next_method(m);
    }
    CHECK(m == Method::Euler, "cycling through all methods returns to Euler");
    Method parsed = Method::Euler;
    CHECK(method_from_name("rungekutta4", parsed) && parsed == Method::RK4, "names are case-insensitive");
    CHECK(!method_from_name("Verlet", parsed), "unknown names are rejected");
}

} // namespace

int main() {
    test_vector_field();
    test_linear_decay_factors();
    test_orders();
    test_symmetry();
    test_trajectory_sampling();
    test_lyapunov_exponent();
    test_names();
    std::printf("%s (%d failure%s)\n", failures ? "FAILED" : "all Lorenz tests passed", failures,
                failures == 1 ? "" : "s");
    return failures ? 1 : 0;
}
