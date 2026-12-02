// Equa Plot: tests for the sampler (splitting at discontinuities, domain edges,
// zoom-dependent density, accuracy) and the numerical derivative.
// SPDX-License-Identifier: MIT
#include <algorithm>
#include <cmath>
#include <limits>
#include <string>
#include <vector>

#include "check.hpp"
#include "expression.hpp"
#include "sampling.hpp"

using equaplot::central_difference;
using equaplot::Polyline;
using equaplot::RealFunction;
using equaplot::SampledCurve;
using equaplot::sample_function;
using equaplot::SamplingOptions;
using equaplot::Viewport;

namespace {

constexpr double kPi = 3.14159265358979323846;

RealFunction formula(const char* text) {
    const auto e = equaplot::compile(text);
    if (!e) return {};
    return *e;
}

Viewport view(double x0, double x1, double y0, double y1, int width = 800, int height = 600) {
    Viewport v;
    v.x_min = x0;
    v.x_max = x1;
    v.y_min = y0;
    v.y_max = y1;
    v.width_px = width;
    v.height_px = height;
    return v;
}

std::size_t total_points(const SampledCurve& c) {
    std::size_t n = 0;
    for (const Polyline& p : c.pieces) n += p.x.size();
    return n;
}

// Invariants every result must satisfy: pieces have at least two points, x
// never decreases, no point is repeated, everything is finite, x stays in the
// view and y in the guard band. (Equal x inside a piece is allowed: where the
// curve leaves the band almost vertically it is clipped by a vertical segment.)
void check_well_formed(const SampledCurve& c, const Viewport& v, const std::string& label) {
    const double h = v.y_max - v.y_min;
    double previous_x = -INFINITY;
    double previous_y = 0.0;
    for (std::size_t k = 0; k < c.pieces.size(); ++k) {
        const Polyline& p = c.pieces[k];
        CHECK_MSG(p.x.size() == p.y.size(), label);
        CHECK_MSG(p.x.size() >= 2, label << " piece " << k << " has " << p.x.size() << " point(s)");
        for (std::size_t i = 0; i < p.x.size(); ++i) {
            const double x = p.x[i], y = p.y[i];
            CHECK_MSG(std::isfinite(x) && std::isfinite(y), label << " non-finite point");
            CHECK_MSG(x >= v.x_min && x <= v.x_max, label << " x = " << x << " outside the view");
            CHECK_MSG(y >= v.y_min - h && y <= v.y_max + h, label << " y = " << y << " outside the guard band");
            CHECK_MSG(x >= previous_x, label << " x decreases at x = " << x);
            if (i > 0) CHECK_MSG(x > previous_x || y != previous_y, label << " repeated point at x = " << x);
            previous_x = x;
            previous_y = y;
        }
    }
}

// Largest distance, in pixels, between the true curve and the polyline,
// measured perpendicular to the polyline at `probes` evenly spaced x values.
double max_error_px(const RealFunction& f, const SampledCurve& c, const Viewport& v, int probes) {
    const double sx = v.width_px / (v.x_max - v.x_min);
    const double sy = v.height_px / (v.y_max - v.y_min);
    double worst = 0.0;
    for (const Polyline& p : c.pieces) {
        for (int k = 0; k <= probes; ++k) {
            const double x = p.x.front() + (p.x.back() - p.x.front()) * k / probes;
            const double y = f(x);
            if (!std::isfinite(y) || y < v.y_min || y > v.y_max) continue;  // only the visible part matters
            const auto it = std::upper_bound(p.x.begin(), p.x.end(), x);
            const std::size_t j = std::clamp<std::size_t>(static_cast<std::size_t>(it - p.x.begin()), 1, p.x.size() - 1);
            const double ax = p.x[j - 1] * sx, ay = p.y[j - 1] * sy;
            const double bx = p.x[j] * sx, by = p.y[j] * sy;
            const double px = x * sx, py = y * sy;
            const double len = std::hypot(bx - ax, by - ay);
            const double d = len > 0 ? std::fabs((bx - ax) * (py - ay) - (by - ay) * (px - ax)) / len
                                     : std::hypot(px - ax, py - ay);
            worst = std::max(worst, d);
        }
    }
    return worst;
}

}  // namespace

TEST_CASE(sampling, sin_is_one_smooth_piece) {
    const RealFunction f = formula("sin(x)");
    const Viewport v = view(-10, 10, -2, 2);
    const SampledCurve c = sample_function(f, v);
    check_well_formed(c, v, "sin");
    CHECK(c.pieces.size() == 1);
    if (c.pieces.size() != 1) return;
    const Polyline& p = c.pieces[0];
    CHECK(p.x.front() == -10.0);
    CHECK(p.x.back() == 10.0);
    for (std::size_t i = 0; i < p.x.size(); ++i) CHECK_NEAR(p.y[i], std::sin(p.x[i]), 1e-15);
    CHECK(max_error_px(f, c, v, 20000) <= 1.0);
}

TEST_CASE(sampling, tan_splits_exactly_at_its_poles) {
    const RealFunction f = formula("tan(x)");
    const Viewport v = view(-5, 5, -10, 10);
    const SampledCurve c = sample_function(f, v);
    check_well_formed(c, v, "tan");
    // Branches: (-5, -3pi/2), (-3pi/2, -pi/2), (-pi/2, pi/2), (pi/2, 3pi/2), (3pi/2, 5).
    CHECK(c.pieces.size() == 5);
    if (c.pieces.size() != 5) return;
    const double poles[] = {-1.5 * kPi, -0.5 * kPi, 0.5 * kPi, 1.5 * kPi};
    for (std::size_t k = 0; k + 1 < c.pieces.size(); ++k) {
        const double gap_left = c.pieces[k].x.back();
        const double gap_right = c.pieces[k + 1].x.front();
        int poles_inside = 0;
        for (double pole : poles) poles_inside += (gap_left < pole && pole < gap_right) ? 1 : 0;
        CHECK_MSG(poles_inside == 1, "gap (" << gap_left << ", " << gap_right << ")");
        CHECK_MSG(std::fabs(0.5 * (gap_left + gap_right) - poles[k]) < 1e-3, "gap centre near pole " << poles[k]);
        CHECK_MSG(gap_right - gap_left < 0.1, "gap width " << gap_right - gap_left);
        // Each branch runs off the top of the band before the pole and comes
        // back from the bottom after it.
        CHECK_NEAR(c.pieces[k].y.back(), 30.0, 0.0);
        CHECK_NEAR(c.pieces[k + 1].y.front(), -30.0, 0.0);
    }
    // tan is increasing on every branch: a segment bridging a pole would show
    // up as a decrease.
    for (const Polyline& p : c.pieces)
        for (std::size_t i = 1; i < p.y.size(); ++i) CHECK_MSG(p.y[i] > p.y[i - 1], "x = " << p.x[i]);
    CHECK(max_error_px(f, c, v, 20000) <= 1.0);
}

TEST_CASE(sampling, reciprocal_splits_at_zero) {
    const RealFunction f = formula("1/x");
    // 800 px puts a grid point exactly on x = 0 (f = inf); 799 px straddles it.
    for (int width : {800, 799}) {
        const Viewport v = view(-1, 1, -10, 10, width);
        const SampledCurve c = sample_function(f, v);
        const std::string label = "1/x width " + std::to_string(width);
        check_well_formed(c, v, label);
        CHECK_MSG(c.pieces.size() == 2, label);
        if (c.pieces.size() != 2) continue;
        const Polyline& left = c.pieces[0];
        const Polyline& right = c.pieces[1];
        CHECK_MSG(left.x.back() < 0.0 && left.x.back() > -0.04, label);
        CHECK_MSG(right.x.front() > 0.0 && right.x.front() < 0.04, label);
        CHECK_NEAR(left.y.back(), -30.0, 0.0);
        CHECK_NEAR(right.y.front(), 30.0, 0.0);
        CHECK_MSG(max_error_px(f, c, v, 20000) <= 1.0, label);
    }
}

TEST_CASE(sampling, sqrt_starts_at_the_domain_edge) {
    const RealFunction f = formula("sqrt(x)");
    for (int width : {800, 799}) {
        const Viewport v = view(-1, 1, -0.5, 1.5, width);
        const SampledCurve c = sample_function(f, v);
        const std::string label = "sqrt width " + std::to_string(width);
        check_well_formed(c, v, label);
        CHECK_MSG(c.pieces.size() == 1, label);
        if (c.pieces.size() != 1) continue;
        const Polyline& p = c.pieces[0];
        CHECK_MSG(std::fabs(p.x.front()) <= 1e-12, label << " starts at x = " << p.x.front());
        CHECK_MSG(p.y.front() >= 0.0 && p.y.front() <= 1e-6, label << " starts at y = " << p.y.front());
        CHECK(p.x.back() == 1.0);
        CHECK_NEAR(p.y.back(), 1.0, 0.0);
        CHECK_MSG(max_error_px(f, c, v, 20000) <= 1.0, label);
    }
}

TEST_CASE(sampling, circle_arc_ends_at_both_domain_edges) {
    const RealFunction f = formula("sqrt(1 - x^2)");
    const Viewport v = view(-2, 2, -0.5, 1.5);
    const SampledCurve c = sample_function(f, v);
    check_well_formed(c, v, "arc");
    CHECK(c.pieces.size() == 1);
    if (c.pieces.size() != 1) return;
    CHECK_NEAR(c.pieces[0].x.front(), -1.0, 1e-12);
    CHECK_NEAR(c.pieces[0].x.back(), 1.0, 1e-12);
}

TEST_CASE(sampling, log_runs_off_the_bottom_near_zero) {
    const RealFunction f = formula("log(x)");
    const Viewport v = view(-1, 2, -5, 5);
    const SampledCurve c = sample_function(f, v);
    check_well_formed(c, v, "log");
    CHECK(c.pieces.size() == 1);
    if (c.pieces.size() != 1) return;
    const Polyline& p = c.pieces[0];
    CHECK(p.x.front() > 0.0 && p.x.front() < 0.003);
    CHECK_NEAR(p.y.front(), -15.0, 0.0);  // bottom edge of the guard band
    for (std::size_t i = 1; i < p.x.size(); ++i) CHECK_NEAR(p.y[i], std::log(p.x[i]), 1e-12);
}

TEST_CASE(sampling, floor_splits_at_every_step) {
    const RealFunction f = formula("floor(x)");
    const Viewport v = view(-3.5, 3.5, -5, 5);
    const SampledCurve c = sample_function(f, v);
    check_well_formed(c, v, "floor");
    CHECK(c.pieces.size() == 8);  // [-3.5,-3) [-3,-2) ... [2,3) [3,3.5]
    if (c.pieces.size() != 8) return;
    for (std::size_t k = 0; k < c.pieces.size(); ++k) {
        const Polyline& p = c.pieces[k];
        for (std::size_t i = 0; i < p.x.size(); ++i) CHECK_MSG(p.y[i] == std::floor(p.x[i]), "x = " << p.x[i]);
        if (k == 0) continue;
        const double step = std::round(p.x.front());
        CHECK_MSG(p.x.front() == step, "piece " << k << " starts at " << p.x.front());
        CHECK_MSG(step - c.pieces[k - 1].x.back() < 1e-12, "piece " << k - 1 << " ends at " << c.pieces[k - 1].x.back());
    }
}

TEST_CASE(sampling, continuous_but_steep_functions_are_not_split) {
    struct Case {
        const char* text;
        double y0, y1;
    };
    const Case cases[] = {
        {"cbrt(x)", -1.5, 1.5},          // vertical tangent at 0
        {"atan(1000*x)", -2, 2},         // very steep
        {"tanh(1000000*x)", -2, 2},      // almost a step, but continuous
        {"100*x", -1, 1},                // leaves the band at both ends
        {"sin(x)/x", -0.5, 1.5},         // NaN only at the single point x = 0
    };
    for (const Case& t : cases) {
        const Viewport v = view(-1, 1, t.y0, t.y1);
        const SampledCurve c = sample_function(formula(t.text), v);
        check_well_formed(c, v, t.text);
        CHECK_MSG(c.pieces.size() == 1 || (std::string(t.text) == "sin(x)/x" && c.pieces.size() == 2),
                  t.text << ": " << c.pieces.size() << " pieces");
    }
    // sin(x)/x: if the grid hits x = 0 the curve has a hole there, but it is
    // narrower than any pixel.
    const Viewport v = view(-1, 1, -0.5, 1.5);
    const SampledCurve c = sample_function(formula("sin(x)/x"), v);
    if (c.pieces.size() == 2) CHECK(c.pieces[1].x.front() - c.pieces[0].x.back() < 1e-12);
}

TEST_CASE(sampling, sign_has_a_jump_at_zero) {
    for (int width : {800, 799}) {
        const Viewport v = view(-1, 1, -2, 2, width);
        const SampledCurve c = sample_function(formula("sign(x)"), v);
        check_well_formed(c, v, "sign");
        CHECK_MSG(c.pieces.size() == 2, "width " << width);
        if (c.pieces.size() != 2) continue;
        CHECK(c.pieces[0].y.back() == -1.0);
        CHECK(c.pieces[1].y.front() == 1.0);
        CHECK(c.pieces[1].x.front() - c.pieces[0].x.back() < 1e-12);
    }
}

TEST_CASE(sampling, grid_spacing_follows_the_visible_range) {
    // Issue #164: resolution is tied to pixels, not to plot units. A straight
    // line needs no refinement, so it shows the bare grid.
    const RealFunction line = formula("x");
    const double ranges[][2] = {{-1, 1}, {-1000, 1000}, {0, 0.01}, {1e6, 1e6 + 1e-3}};
    for (const auto& r : ranges) {
        const Viewport v = view(r[0], r[1], r[0], r[1], 500, 500);
        const SampledCurve c = sample_function(line, v);
        check_well_formed(c, v, "line");
        CHECK(c.grid_points == 501);
        CHECK(c.pieces.size() == 1);
        if (c.pieces.size() != 1) continue;
        const Polyline& p = c.pieces[0];
        CHECK_MSG(p.x.size() == 501, "range [" << r[0] << ", " << r[1] << "]: " << p.x.size() << " points");
        const double expected_step = (r[1] - r[0]) / 500.0;
        // Grid points are rounded to doubles: allow a few units in the last place.
        const double ulp = std::nextafter(r[1], INFINITY) - r[1];
        double widest = 0.0;
        for (std::size_t i = 1; i < p.x.size(); ++i) widest = std::max(widest, p.x[i] - p.x[i - 1]);
        CHECK_MSG(std::fabs(widest - expected_step) <= 1e-12 * expected_step + 4 * ulp,
                  "range [" << r[0] << ", " << r[1] << "]: widest step " << widest);
    }

    // Twice the density on request.
    SamplingOptions dense;
    dense.samples_per_pixel = 2.0;
    const SampledCurve c = sample_function(line, view(-1, 1, -1, 1, 500, 500), dense);
    CHECK(c.grid_points == 1001);
    CHECK(total_points(c) == 1001);
}

TEST_CASE(sampling, stays_smooth_in_a_tiny_window) {
    // Issue #164 acceptance: zoomed into a 0.01-wide window the curve is still
    // made of hundreds of points and follows the function to within a pixel.
    const RealFunction f = formula("sin(x)");
    const double c0 = std::sin(1.0);
    const Viewport v = view(1.0, 1.01, c0 - 0.004, c0 + 0.010);
    const SampledCurve c = sample_function(f, v);
    check_well_formed(c, v, "zoomed sin");
    CHECK(c.pieces.size() == 1);
    CHECK(total_points(c) >= 801);
    CHECK(max_error_px(f, c, v, 20000) <= 1.0);
}

TEST_CASE(sampling, accuracy_on_curved_functions) {
    struct Case {
        const char* text;
        double x0, x1, y0, y1;
    };
    const Case cases[] = {
        {"x^2", -3, 3, -1, 9},
        {"exp(x)", -4, 3, -1, 20},
        {"sqrt(abs(x))", -1, 1, -0.5, 1.5},
        {"sin(5*x)*exp(-x^2/4)", -6, 6, -1.2, 1.2},
        {"gamma(x)", -4.5, 5, -10, 10},
    };
    for (const Case& t : cases) {
        const RealFunction f = formula(t.text);
        const Viewport v = view(t.x0, t.x1, t.y0, t.y1);
        const SampledCurve c = sample_function(f, v);
        check_well_formed(c, v, t.text);
        const double error = max_error_px(f, c, v, 20000);
        CHECK_MSG(error <= 1.0, t.text << ": " << error << " px");
    }
}

TEST_CASE(sampling, gamma_splits_at_its_poles) {
    // Poles of the gamma function at 0, -1, -2, -3, -4 in [-4.5, 5].
    const Viewport v = view(-4.5, 5, -10, 10);
    const SampledCurve c = sample_function(formula("gamma(x)"), v);
    check_well_formed(c, v, "gamma");
    CHECK(c.pieces.size() == 6);
    for (std::size_t k = 0; k + 1 < c.pieces.size(); ++k) {
        const double pole = -4.0 + static_cast<double>(k);
        CHECK_MSG(c.pieces[k].x.back() < pole && pole < c.pieces[k + 1].x.front(), "pole " << pole);
    }
}

TEST_CASE(sampling, nothing_to_draw) {
    const Viewport v = view(-5, 5, -1, 1);
    CHECK(sample_function(formula("sqrt(-1 - x^2)"), v).pieces.empty());  // never defined
    CHECK(sample_function(formula("x^2 + 100"), v).pieces.empty());       // entirely above the view
    CHECK(sample_function(RealFunction{}, v).pieces.empty());              // no function
    CHECK(sample_function(formula("x"), view(1, 1, -1, 1)).pieces.empty()); // empty x range
    CHECK(sample_function(formula("x"), view(-1, 1, -1, 1, 0, 600)).pieces.empty());
}

TEST_CASE(sampling, pathological_input_is_bounded) {
    // Infinitely many oscillations and holes near 0: the budgets must stop the
    // refinement long before it becomes slow.
    for (const char* text : {"sin(1/x)", "sqrt(sin(1/x))", "floor(1000*x)"}) {
        const Viewport v = view(-1, 1, -1.5, 1.5);
        const SampledCurve c = sample_function(formula(text), v);
        check_well_formed(c, v, text);
        const SamplingOptions defaults;
        const double limit = static_cast<double>(c.grid_points) * (1.0 + defaults.refinement_budget_per_point + 128.0);
        CHECK_MSG(static_cast<double>(c.evaluations) <= limit + 10000.0, text << ": " << c.evaluations << " evaluations");
    }
}

TEST_CASE(sampling, central_difference_matches_known_derivatives) {
    const RealFunction sin_f = [](double x) { return std::sin(x); };
    const RealFunction exp_f = [](double x) { return std::exp(x); };
    const RealFunction cube = [](double x) { return x * x * x; };
    for (int i = -100; i <= 100; ++i) {
        const double x = 0.07 * i;
        CHECK_NEAR(central_difference(sin_f, x), std::cos(x), 1e-9);
        CHECK_NEAR(central_difference(cube, x), 3 * x * x, 1e-8 * std::max(1.0, 3 * x * x));
    }
    CHECK_NEAR(central_difference(exp_f, 10.0) / std::exp(10.0), 1.0, 1e-9);
    CHECK_NEAR(central_difference(exp_f, -10.0) / std::exp(-10.0), 1.0, 1e-8);
}

TEST_CASE(sampling, difference_step_is_cbrt_epsilon) {
    CHECK_NEAR(equaplot::kDifferenceStep, std::cbrt(std::numeric_limits<double>::epsilon()), 1e-21);
}

TEST_CASE(sampling, derivative_of_abs_jumps_at_zero) {
    const RealFunction f = formula("abs(x)");
    const RealFunction derivative = [&f](double x) { return central_difference(f, x); };
    const Viewport v = view(-1, 1, -2, 2);

    // Plain sampling sees the central difference for what it is: a continuous
    // ramp from -1 to 1 about 1e-5 wide, drawn as a vertical connector.
    CHECK(sample_function(derivative, v).pieces.size() == 1);

    // With the derivative resolution the ramp counts as a jump, and both
    // pieces end on the flat parts (no stub).
    SamplingOptions options;
    options.jump_resolution = equaplot::kDerivativeJumpResolution;
    for (int width : {800, 799}) {
        const SampledCurve c = sample_function(derivative, view(-1, 1, -2, 2, width), options);
        check_well_formed(c, v, "abs'");
        CHECK_MSG(c.pieces.size() == 2, "width " << width);
        if (c.pieces.size() != 2) continue;
        for (double y : c.pieces[0].y) CHECK_NEAR(y, -1.0, 1e-9);
        for (double y : c.pieces[1].y) CHECK_NEAR(y, 1.0, 1e-9);
        CHECK(c.pieces[0].x.back() < 0.0 && c.pieces[1].x.front() > 0.0);
        CHECK(c.pieces[1].x.front() - c.pieces[0].x.back() < 1e-3);
    }

    // Smooth derivatives are unaffected: d/dx sin(x) is one piece close to cos(x).
    const RealFunction g = formula("sin(x)");
    const RealFunction dg = [&g](double x) { return central_difference(g, x); };
    const SampledCurve c = sample_function(dg, view(-10, 10, -2, 2), options);
    CHECK(c.pieces.size() == 1);
    for (const Polyline& p : c.pieces)
        for (std::size_t i = 0; i < p.x.size(); ++i) CHECK_NEAR(p.y[i], std::cos(p.x[i]), 1e-9);
}

TEST_CASE(sampling, blockwise_grid_evaluation_gives_identical_curves) {
    // The application evaluates the initial grid with Expression::evaluate_many.
    // The curves must not depend on how the grid values were computed.
    const char* formulas[] = {"sin(x)/x", "tan(x)", "1/x", "floor(x)", "sqrt(1 - x^2)", "x < 0 ? -x : x^2",
                              "abs(x)^0.5 * sin(30*x)"};
    for (const char* text : formulas) {
        const auto e = equaplot::compile(text);
        CHECK_MSG(e.has_value(), text);
        if (!e) continue;
        const RealFunction f = *e;
        const equaplot::BatchFunction batch = [&e](const double* xs, double* ys, std::size_t n) { e->evaluate_many(xs, ys, n); };
        for (const Viewport& v : {view(-5, 5, -4, 4), view(-0.3, 0.2, -2, 2, 640, 480), view(10, 3000, -50, 50, 333)}) {
            const SampledCurve plain = sample_function(f, v);
            const SampledCurve fast = sample_function(f, v, {}, batch);
            CHECK_MSG(plain.pieces.size() == fast.pieces.size(), text);
            CHECK_MSG(plain.evaluations == fast.evaluations, text);
            CHECK_MSG(plain.grid_points == fast.grid_points, text);
            for (std::size_t k = 0; k < std::min(plain.pieces.size(), fast.pieces.size()); ++k) {
                CHECK_MSG(plain.pieces[k].x == fast.pieces[k].x, text);
                CHECK_MSG(plain.pieces[k].y == fast.pieces[k].y, text);
            }
        }
    }
}
