// Numerical tests for the Lorenz right-hand side and the integrators in solver.cpp.
// Build and run with `make test`.

#include <cmath>
#include <cstdio>
#include <cstring>

#include "../vector.hpp"
#include "../solver.h"

extern int solver;
extern double sigma, b, r;
Vector f(double t, Vector previousPoint);

static int failures = 0;
#define CHECK(cond, ...)                      \
    do {                                      \
        if (!(cond)) {                        \
            ++failures;                       \
            std::printf("FAIL: " __VA_ARGS__); \
            std::printf("\n");                \
        }                                     \
    } while (0)

// Integrate from (1, 1, 1) to time T with the given solver and output step h.
static Vector integrate(int which, double h, double T) {
    solver = which;
    Vector y(0.0, 1.0, 1.0, 1.0);
    double t = 0.0, step_h = h;
    const int n = static_cast<int>(std::lround(T / h));
    for (int i = 0; i < n; ++i)
        step(t, y, step_h);
    CHECK(step_h == h, "solver %d changed the caller's step from %g to %g", which, h, step_h);
    CHECK(std::fabs(t - T) < 1e-9, "solver %d ended at t = %.12f instead of %g", which, t, T);
    return y;
}

int main() {
    sigma = 10, r = 28, b = 8.0 / 3.0;

    // The Lorenz right-hand side vanishes at the origin and at C± = (±√(b(r-1)), ±√(b(r-1)), r-1).
    const double c = std::sqrt(b * (r - 1));
    const Vector fixed_points[] = {Vector(0.0, 0.0, 0.0, 0.0), Vector(0.0, c, c, r - 1), Vector(0.0, -c, -c, r - 1)};
    for (const Vector& p : fixed_points) {
        const double norm = f(0.0, p).abs();
        CHECK(norm < 1e-12, "|f| = %g at a fixed point", norm);
    }
    // ...and is not zero elsewhere, e.g. at (1, 1, 1): f = (0, 26, 1 - 8/3).
    Vector v = f(0.0, Vector(0.0, 1.0, 1.0, 1.0));
    CHECK(std::fabs(v[1]) < 1e-12 && std::fabs(v[2] - 26) < 1e-12 && std::fabs(v[3] - (1 - 8.0 / 3)) < 1e-12,
          "f(1, 1, 1) = (%g, %g, %g), expected (0, 26, -1.6667)", v[1], v[2], v[3]);

    // Observed order of accuracy at T = 0.5 against a fine RK4 reference.
    const double T = 0.5;
    const Vector reference = integrate(4, 1e-5, T);
    struct Case { int solver; const char* name; double h; double expected_order; };
    const Case cases[] = {{0, "Euler", 2e-3, 1}, {1, "EulerMod", 4e-3, 2}, {2, "RungeKutta2", 4e-3, 2},
                          {3, "RungeKutta3", 1e-2, 3}, {4, "RungeKutta4", 2e-2, 4}};
    for (const Case& k : cases) {
        const double e1 = (integrate(k.solver, k.h, T) - reference).abs();
        const double e2 = (integrate(k.solver, k.h / 2, T) - reference).abs();
        const double order = std::log2(e1 / e2);
        std::printf("%-12s h=%-6g error %.3e -> h/2 error %.3e, observed order %.2f (expected %.0f)\n", k.name, k.h,
                    e1, e2, order, k.expected_order);
        CHECK(std::fabs(order - k.expected_order) < 0.35, "%s: observed order %.2f, expected %.0f", k.name, order,
              k.expected_order);
    }

    // Adaptive Runge-Kutta-Fehlberg with 0.01 output steps.
    const double rkf_error = (integrate(5, 0.01, T) - reference).abs();
    std::printf("RKF45        h=0.01   error %.3e\n", rkf_error);
    CHECK(rkf_error < 1e-4, "RKF45 error %.3e at T = %g exceeds 1e-4", rkf_error, T);

    // The status line prints solverNames[solver]; every index reachable with 'i' needs a name.
    const char* expected_names[NUM_SOLVERS] = {"Euler", "EulerMod", "RungeKutta2", "RungeKutta3", "RungeKutta4", "RKF45"};
    for (int k = 0; k < NUM_SOLVERS; ++k)
        CHECK(solverNames[k] != nullptr && std::strcmp(solverNames[k], expected_names[k]) == 0,
              "solverNames[%d] is \"%s\", expected \"%s\"", k, solverNames[k] ? solverNames[k] : "(null)", expected_names[k]);

    std::printf("%s (%d failure%s)\n", failures ? "FAILED" : "all solver tests passed", failures,
                failures == 1 ? "" : "s");
    return failures ? 1 : 0;
}
