// Escape-time maths of the Mandelbrot set and the mapping between window pixels and the plane.
// Nothing here depends on SFML, so the unit tests can use it without a display.
#pragma once

#include <algorithm>
#include <cmath>
#include <complex>
#include <cstdint>
#include <thread>

namespace mandel {

using Real = long double;
using Complex = std::complex<Real>;

// Result of iterating z -> z^2 + c from z = 0 for one point.
struct Sample {
    int count = 0;       // first n with |z_n| > 2, or `limit` when there is none (the point is taken to be inside)
    double smooth = 0.0; // continuous version of `count`, see escape_sample(); equal to `limit` inside
};

namespace detail {

// Points of the main cardioid and of the period-2 disc |c + 1| <= 1/4 never escape.
inline bool in_main_bulbs(const Real x, const Real y)
{
    const Real shifted = x - 0.25L;
    const Real q = shifted * shifted + y * y;
    if (q * (q + shifted) <= 0.25L * y * y)
        return true;
    return (x + 1) * (x + 1) + y * y <= 0.0625L;
}

// Distance below which an orbit that comes back to an earlier point is taken to be periodic.
inline constexpr Real cycle_epsilon = 1e-17L;
inline constexpr Real smooth_bailout2 = 65536.0L; // |z| > 256
// The cycle test runs every 8th step (a cycle of any period is still found, a few periods later).
inline constexpr int cycle_check_mask = 7;

} // namespace detail

// Iterates z -> z^2 + c from z = 0 for at most `limit` steps.
//
// `count` is the number of steps until |z| exceeds 2 (tested as |z|^2 > 4, which needs no square
// root); once |z| > 2 the orbit is certain to run off to infinity, so a point whose count reaches
// the limit is treated as a member of the set. With `smooth` the iteration goes on to |z| > 256 and
// `smooth` holds n - log2(ln|z_n|), a continuous number that agrees with the count to within a
// few steps and has no jumps between neighbouring counts.
//
// Members of the main cardioid and the period-2 disc are recognised without iterating, and other
// members by Brent's cycle test: an orbit that returns to within 1e-17 of the point it had at the
// last power-of-two step (checked every 8th step) has settled on an attracting cycle. Neither shortcut changes a
// result.
inline Sample escape_sample(const Complex c, const int limit, const bool smooth)
{
    const Real cr = c.real();
    const Real ci = c.imag();
    if (detail::in_main_bulbs(cr, ci))
        return { limit, static_cast<double>(limit) };
    if (!smooth) { // the plain count: the shortest loop
        Real x = 0;
        Real y = 0;
        Real saved_x = 0;
        Real saved_y = 0;
        int next_save = 4;
        for (int steps = 1; steps <= limit; ++steps) {
            const Real next_x = x * x - y * y + cr;
            y = 2 * x * y + ci;
            x = next_x;
            if (x * x + y * y > 4)
                return { steps, static_cast<double>(steps) };
            if ((steps & detail::cycle_check_mask) == 0 && std::fabs(x - saved_x) < detail::cycle_epsilon &&
                std::fabs(y - saved_y) < detail::cycle_epsilon)
                break;
            if (steps == next_save) {
                saved_x = x;
                saved_y = y;
                next_save *= 2;
            }
        }
        return { limit, static_cast<double>(limit) };
    }
    Real x = 0;
    Real y = 0;
    Real saved_x = 0;
    Real saved_y = 0;
    int next_save = 4;
    int count = 0;
    bool escaped = false;
    Real r2 = 0;
    for (int steps = 1; steps <= limit; ++steps) {
        // (x + iy)^2 + c = (x^2 - y^2 + cr) + i(2xy + ci)
        const Real next_x = x * x - y * y + cr;
        y = 2 * x * y + ci;
        x = next_x;
        r2 = x * x + y * y;
        if (!escaped && r2 > 4) {
            escaped = true;
            count = steps;
            if (!smooth)
                return { count, static_cast<double>(count) };
        }
        if (escaped && r2 > detail::smooth_bailout2) {
            const double nu = steps - std::log2(0.5 * static_cast<double>(std::log(r2)));
            return { count, std::clamp(nu, 0.0, static_cast<double>(limit) - 1) };
        }
        if ((steps & detail::cycle_check_mask) == 0 && std::fabs(x - saved_x) < detail::cycle_epsilon &&
            std::fabs(y - saved_y) < detail::cycle_epsilon)
            return { limit, static_cast<double>(limit) };
        if (steps == next_save) {
            saved_x = x;
            saved_y = y;
            next_save *= 2;
        }
    }
    if (escaped && count < limit) { // escaped, but the limit came before the smooth bailout
        const double nu = limit - std::log2(0.5 * static_cast<double>(std::log(r2)));
        return { count, std::clamp(nu, 0.0, static_cast<double>(limit) - 1) };
    }
    return { limit, static_cast<double>(limit) };
}

// The count alone.
inline int escape_count(const Complex c, const int limit)
{
    return escape_sample(c, limit, false).count;
}

// A window on the complex plane: its centre and the length of the shorter side of the window.
struct View {
    Complex centre{ -0.5L, 0.0L };
    Real span = 2.5L;
};

// Plane units per window pixel of a width x height window.
inline Real pixel_step(const View& view, const unsigned width, const unsigned height)
{
    return view.span / static_cast<Real>(std::max(1U, std::min(width, height)));
}

// The point under the window position (px, py) of a width x height window. Row 0 is the top edge,
// so the imaginary part grows upwards as in the usual picture of the plane.
inline Complex point_at(const View& view, const Real px, const Real py, const unsigned width, const unsigned height)
{
    const Real step = pixel_step(view, width, height);
    return view.centre +
           Complex((px - static_cast<Real>(width) / 2) * step, (static_cast<Real>(height) / 2 - py) * step);
}

// The window position of a point of the plane (the inverse of point_at()).
inline void pixel_of(const View& view, const Complex point, const unsigned width, const unsigned height, Real& px,
                     Real& py)
{
    const Real step = pixel_step(view, width, height);
    const Complex offset = (point - view.centre) / step;
    px = static_cast<Real>(width) / 2 + offset.real();
    py = static_cast<Real>(height) / 2 - offset.imag();
}

inline unsigned worker_count(const unsigned hardware_threads)
{
    return std::max(1U, hardware_threads);
}

} // namespace mandel
