// Equa Plot: turning y = f(x) into polylines that look right on screen.
// SPDX-License-Identifier: MIT
//
// Algorithm
// ---------
// 1. Uniform grid. The visible range [x_min, x_max] is cut into one interval
//    per pixel column (times samples_per_pixel); x_i = x_min + i*(x_max-x_min)/N
//    is computed from the index, so there is no accumulated rounding drift.
//    Because N follows the pixel width, the spacing in plot units shrinks as
//    the user zooms in and grows as they zoom out.
//
// 2. Each grid interval [a, b] is then classified from f(a) and f(b):
//
//    * Both values non-finite (NaN or +-inf): nothing is drawn there.
//
//    * One value finite, one not: f leaves its domain (sqrt(x) at 0, log(x) at
//      0, asin(x) at +-1) or hits an exact pole (1/x at x = 0). Bisection on
//      "is f(m) finite?" converges to the domain edge, and the piece ends (or
//      starts) there, so sqrt(x) starts exactly at x = 0.
//
//    * Both finite but far apart vertically: maybe a jump. The interval is
//      bisected, always keeping the half in which f changes more. For a
//      continuous function the change shrinks roughly in proportion to the
//      width and soon drops below the tolerance. Across a jump (floor(x) at an
//      integer) the change never drops below the jump height, and across a
//      pole (tan(x) at pi/2) it grows, so the search narrows the jump down to
//      two neighbouring floating-point numbers and the piece is split there.
//      If both values of the bracket lie beyond the same edge of the view, the
//      segment between them can not be seen and the search stops early.
//
//    * Otherwise the function is treated as continuous on [a, b] and the
//      interval is refined: f is evaluated at the midpoint m, and if m lies
//      further than tolerance_px from the chord a-b (distance measured in
//      pixels), both halves are refined again, up to max_refinement_depth
//      levels. A NaN met at a midpoint is handled as in the second case.
//
// 3. Guard band. Finally each piece is clipped against y in
//    [y_min - h, y_max + h], h = y_max - y_min. Where a piece leaves the band it
//    ends exactly at the band edge (the intersection of the segment with the
//    edge), and where it comes back a new piece starts. The visible part of
//    every segment is unchanged, but a renderer never sees values like 1e16
//    next to a pole, which single-precision vertex maths would turn into
//    degenerate or missing lines.
//
// All recursion is bounded by a depth limit, and the total number of
// evaluations by budgets proportional to the grid size.
#include "sampling.hpp"

#include <algorithm>
#include <cmath>
#include <utility>

namespace equaplot {
namespace {

// Bisection steps for edge and jump searches. Halving a pixel-wide interval
// 64 times reaches neighbouring doubles for any x of moderate magnitude.
constexpr int kBisectionSteps = 64;
// Recursion limit for nested holes and jumps inside one grid interval.
constexpr int kMaxStructureDepth = 48;
// Evaluations per grid point allowed for jump and domain-edge searches on top
// of the smoothness budget.
constexpr double kAnalysisBudgetPerPoint = 128.0;
// Pixel coordinates are clamped to this magnitude before geometric tests so
// that values near a pole can not overflow the arithmetic.
constexpr double kPixelClamp = 1e7;

bool is_finite(double v) { return std::isfinite(v); }

double midpoint(double a, double b) { return a + (b - a) * 0.5; }

class Sampler {
public:
    Sampler(const RealFunction& f, const BatchFunction& batch, const Viewport& view, const SamplingOptions& options)
        : f_(f), batch_(batch), view_(view), options_(options) {
        px_per_x_ = view_.width_px / (view_.x_max - view_.x_min);
        px_per_y_ = view_.height_px / (view_.y_max - view_.y_min);
        y_tolerance_ = options_.tolerance_px / px_per_y_;
    }

    SampledCurve run() {
        SampledCurve result;
        const double columns = std::max(1.0, std::ceil(view_.width_px * options_.samples_per_pixel));
        const std::size_t n = static_cast<std::size_t>(columns) + 1;  // grid points
        result.grid_points = n;
        const double grid = static_cast<double>(n);
        refine_budget_ = static_cast<std::size_t>(grid * (1.0 + std::max(0.0, options_.refinement_budget_per_point)));
        analysis_budget_ = refine_budget_ + static_cast<std::size_t>(grid * kAnalysisBudgetPerPoint);

        std::vector<double> xs(n);
        std::vector<double> ys(n);
        const double span = view_.x_max - view_.x_min;
        for (std::size_t i = 0; i < n; ++i)
            xs[i] = i + 1 == n ? view_.x_max : view_.x_min + span * (static_cast<double>(i) / (grid - 1.0));
        if (batch_) {
            batch_(xs.data(), ys.data(), n);
            evaluations_ += n;
        } else {
            for (std::size_t i = 0; i < n; ++i) ys[i] = eval(xs[i]);
        }

        if (is_finite(ys[0])) start_piece(xs[0], ys[0]);
        for (std::size_t i = 0; i + 1 < n; ++i) trace_edge(xs[i], ys[i], xs[i + 1], ys[i + 1], 0);
        end_piece();

        const double h = view_.y_max - view_.y_min;
        result.pieces = clip_to_band(raw_, view_.y_min - h, view_.y_max + h);
        result.evaluations = evaluations_;
        return result;
    }

private:
    enum class Found { Nothing, Hole, Jump };

    // Outcome of a jump search on [a, b]. For a jump, [left, right] is a tiny
    // bracket around it; for a hole, `left` is a point where f is not finite.
    struct Search {
        Found found = Found::Nothing;
        double left = 0.0, f_left = 0.0;
        double right = 0.0, f_right = 0.0;
    };

    double eval(double x) {
        ++evaluations_;
        return f_(x);
    }

    bool refine_allowed() const { return evaluations_ < refine_budget_; }
    bool analysis_allowed() const { return evaluations_ < analysis_budget_; }

    double px_x(double x) const { return (x - view_.x_min) * px_per_x_; }
    double px_y(double y) const { return std::clamp((y - view_.y_min) * px_per_y_, -kPixelClamp, kPixelClamp); }

    // -1 below the visible range, +1 above it, 0 inside.
    int side(double y) const { return y < view_.y_min ? -1 : (y > view_.y_max ? 1 : 0); }
    bool hidden_together(double ya, double yb) const {
        const int s = side(ya);
        return s != 0 && s == side(yb);
    }

    // --- building pieces --------------------------------------------------

    void start_piece(double x, double y) {
        end_piece();
        raw_.emplace_back();
        raw_.back().x.push_back(x);
        raw_.back().y.push_back(y);
        open_ = true;
    }

    void add_point(double x, double y) {
        if (!open_) {
            start_piece(x, y);
            return;
        }
        Polyline& p = raw_.back();
        if (p.x.back() == x) return;  // already there (e.g. a jump right at a grid point)
        p.x.push_back(x);
        p.y.push_back(y);
    }

    void end_piece() { open_ = false; }

    // --- classification ---------------------------------------------------

    // Entry point for any interval. On entry, if f(a) is finite the open piece
    // ends at (a, f(a)); on exit, if f(b) is finite the open piece ends at
    // (b, f(b)), otherwise no piece is open.
    void trace_edge(double a, double fa, double b, double fb, int depth) {
        const bool finite_a = is_finite(fa);
        const bool finite_b = is_finite(fb);
        if (finite_a && finite_b) {
            trace_finite(a, fa, b, fb, depth);
            return;
        }
        if (!finite_a && !finite_b) return;
        if (depth >= kMaxStructureDepth || !analysis_allowed()) {
            // Out of depth or budget: stop at the last finite sample.
            if (finite_a) {
                end_piece();
            } else {
                start_piece(b, fb);
            }
            return;
        }
        if (finite_a) {
            const auto [e, fe] = domain_edge(a, fa, b);
            if (e > a) trace_finite(a, fa, e, fe, depth + 1);
            end_piece();
        } else {
            const auto [e, fe] = domain_edge(b, fb, a);
            start_piece(e, fe);
            if (e < b) trace_finite(e, fe, b, fb, depth + 1);
        }
    }

    // Both ends finite: split at a jump if there is one, then refine.
    void trace_finite(double a, double fa, double b, double fb, int depth) {
        if (depth < kMaxStructureDepth && analysis_allowed() && may_jump(fa, fb)) {
            const Search s = find_jump(a, fa, b, fb);
            if (s.found == Found::Hole) {
                trace_edge(a, fa, s.left, s.f_left, depth + 1);
                trace_edge(s.left, s.f_left, b, fb, depth + 1);
                return;
            }
            if (s.found == Found::Jump) {
                // The rest of the interval on either side may hold another
                // jump (sign(x) jumps twice at 0, to 0 and away again).
                trace_finite(a, fa, s.left, s.f_left, depth + 1);
                end_piece();
                start_piece(s.right, s.f_right);
                trace_finite(s.right, s.f_right, b, fb, depth + 1);
                return;
            }
        }
        trace_smooth(a, fa, b, fb, depth);
    }

    // Both ends finite and no jump found: add midpoints until the polyline is
    // within tolerance of the curve, then append (b, f(b)).
    void trace_smooth(double a, double fa, double b, double fb, int depth) {
        if (b > a && depth < options_.max_refinement_depth && refine_allowed()) {
            const double m = midpoint(a, b);
            if (m > a && m < b) {
                const double fm = eval(m);
                if (!is_finite(fm)) {
                    trace_edge(a, fa, m, fm, depth + 1);
                    trace_edge(m, fm, b, fb, depth + 1);
                    return;
                }
                if (chord_error_px(a, fa, m, fm, b, fb) > options_.tolerance_px) {
                    trace_finite(a, fa, m, fm, depth + 1);
                    trace_finite(m, fm, b, fb, depth + 1);
                    return;
                }
            }
        }
        add_point(b, fb);
    }

    // A vertical step of more than a couple of tolerances that is not entirely
    // off screen deserves a closer look.
    bool may_jump(double fa, double fb) const {
        return std::fabs(px_y(fb) - px_y(fa)) > 2.0 * options_.tolerance_px && !hidden_together(fa, fb);
    }

    // Bisection keeping the half with the larger change in f (see the comment
    // at the top of the file).
    Search find_jump(double a, double fa, double b, double fb) {
        const double lo = a, hi = b;
        bool coarse = false;  // stopped at jump_resolution rather than at neighbouring doubles
        for (int step = 0; step < kBisectionSteps; ++step) {
            if (std::fabs(fb - fa) <= y_tolerance_ || hidden_together(fa, fb)) return {};
            if (b - a <= options_.jump_resolution * std::max(1.0, std::fabs(a))) {
                coarse = true;
                break;
            }
            const double m = midpoint(a, b);
            if (!(m > a && m < b)) break;  // a and b are neighbouring doubles
            const double fm = eval(m);
            if (!is_finite(fm)) return {Found::Hole, m, fm, m, fm};
            if (std::fabs(fm - fa) >= std::fabs(fb - fm)) {
                b = m;
                fb = fm;
            } else {
                a = m;
                fa = fm;
            }
        }
        if (coarse) {
            // The bracket may have been cut from the middle of a ramp. Moving
            // each end out by one bracket width (within [lo, hi]) puts it on
            // the flat part, so the pieces do not end in a short vertical stub.
            const double w = b - a;
            widen_to(std::max(lo, a - w), a, fa);
            widen_to(std::min(hi, b + w), b, fb);
        }
        return {Found::Jump, a, fa, b, fb};
    }

    void widen_to(double target, double& end, double& f_end) {
        if (target == end) return;
        const double f_target = eval(target);
        if (is_finite(f_target)) {
            end = target;
            f_end = f_target;
        }
    }

    // f(inside) is finite and f(outside) is not. Returns the point closest to
    // the boundary between them where f is still finite, with its value.
    std::pair<double, double> domain_edge(double inside, double f_inside, double outside) {
        for (int step = 0; step < kBisectionSteps; ++step) {
            const double m = midpoint(inside, outside);
            if (m == inside || m == outside) break;
            const double fm = eval(m);
            if (is_finite(fm)) {
                inside = m;
                f_inside = fm;
            } else {
                outside = m;
            }
        }
        return {inside, f_inside};
    }

    // Distance in pixels from (m, fm) to the chord from (a, fa) to (b, fb).
    double chord_error_px(double a, double fa, double m, double fm, double b, double fb) const {
        if (hidden_together(fa, fb) && side(fm) == side(fa)) return 0.0;  // all off screen on one side
        const double ax = px_x(a), ay = px_y(fa);
        const double bx = px_x(b), by = px_y(fb);
        const double mx = px_x(m), my = px_y(fm);
        const double dx = bx - ax, dy = by - ay;
        const double length = std::hypot(dx, dy);
        if (length == 0.0) return std::hypot(mx - ax, my - ay);
        return std::fabs(dx * (my - ay) - dy * (mx - ax)) / length;
    }

    // --- guard band -------------------------------------------------------

    static std::vector<Polyline> clip_to_band(const std::vector<Polyline>& raw, double lo, double hi) {
        std::vector<Polyline> out;
        auto inside = [&](double y) { return y >= lo && y <= hi; };
        for (const Polyline& piece : raw) {
            Polyline current;
            auto flush = [&] {
                if (current.x.size() >= 2) out.push_back(std::move(current));
                current = Polyline{};
            };
            auto push = [&](double x, double y) {
                if (!current.x.empty() && current.x.back() == x && current.y.back() == y) return;
                current.x.push_back(x);
                current.y.push_back(y);
            };
            for (std::size_t i = 0; i + 1 < piece.x.size(); ++i) {
                const double x0 = piece.x[i], y0 = piece.y[i];
                const double x1 = piece.x[i + 1], y1 = piece.y[i + 1];
                const bool in0 = inside(y0), in1 = inside(y1);
                if (!in0 && !in1 && ((y0 < lo && y1 < lo) || (y0 > hi && y1 > hi))) {
                    flush();  // the whole segment is beyond one edge of the band
                    continue;
                }
                // Where the segment crosses y = edge, as a point on it.
                auto cross = [&](double edge) {
                    const double t = std::clamp((edge - y0) / (y1 - y0), 0.0, 1.0);
                    return x0 + t * (x1 - x0);
                };
                if (in0) {
                    if (current.x.empty()) push(x0, y0);
                } else {
                    flush();  // entering the band: start a new piece on its edge
                    const double edge = y0 < lo ? lo : hi;
                    push(cross(edge), edge);
                }
                if (in1) {
                    push(x1, y1);
                } else {
                    const double edge = y1 < lo ? lo : hi;
                    push(cross(edge), edge);
                    flush();  // leaving the band
                }
            }
            flush();
        }
        return out;
    }

    const RealFunction& f_;
    const BatchFunction& batch_;
    Viewport view_;
    SamplingOptions options_;
    double px_per_x_ = 1.0;
    double px_per_y_ = 1.0;
    double y_tolerance_ = 0.0;  // tolerance_px converted to plot units
    std::size_t evaluations_ = 0;
    std::size_t refine_budget_ = 0;
    std::size_t analysis_budget_ = 0;
    std::vector<Polyline> raw_;  // pieces before clipping
    bool open_ = false;
};

bool usable(const Viewport& v) {
    return std::isfinite(v.x_min) && std::isfinite(v.x_max) && std::isfinite(v.y_min) && std::isfinite(v.y_max) &&
           v.x_max > v.x_min && v.y_max > v.y_min && v.width_px > 0 && v.height_px > 0;
}

}  // namespace

SampledCurve sample_function(const RealFunction& f, const Viewport& view, const SamplingOptions& options,
                             const BatchFunction& batch) {
    if (!f || !usable(view) || !(options.samples_per_pixel > 0.0) || !(options.tolerance_px > 0.0)) return {};
    return Sampler(f, batch, view, options).run();
}

double central_difference(const RealFunction& f, double x) {
    const double h = kDifferenceStep * std::max(1.0, std::fabs(x));
    const double right = x + h;
    const double left = x - h;
    // Divide by the spacing that was actually represented, not by 2h.
    return (f(right) - f(left)) / (right - left);
}

}  // namespace equaplot
