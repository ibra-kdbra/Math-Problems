// What the viewer's keys and mouse do to the view, kept apart from SFML so it can be tested.
#pragma once

#include "fractal.hpp"

#include <algorithm>

namespace mandel {

inline constexpr int start_limit = 250;
inline constexpr int limit_step = 25;
inline constexpr int min_limit = 25;
inline constexpr Real wheel_factor = 1.2L;  // one wheel notch
inline constexpr Real zoom_in_key = 1.5L;   // W
inline constexpr Real zoom_out_key = 1.2L;  // S
inline constexpr Real pan_fraction = 25.0L; // an arrow key moves the view by span / 25
inline constexpr Real max_span = 4 * View {}.span;
// Below this the pixels of a 600 x 600 image are close to the spacing of long double numbers
// around the set, and neighbouring pixels start to sample the same point.
inline constexpr Real min_span = 1e-15L;

struct Explorer {
    View view {};
    int limit = start_limit;

    // Magnification relative to the first view.
    [[nodiscard]] Real magnification() const { return View {}.span / view.span; }

    // Zoom in by `factor` (< 1 zooms out) keeping `anchor` at the same place on screen.
    void zoom(const Real factor, const Complex anchor)
    {
        const Real span = std::clamp(view.span / factor, min_span, max_span);
        const Real applied = view.span / span;
        view.centre = anchor + (view.centre - anchor) / applied;
        view.span = span;
    }

    void zoom(const Real factor) { zoom(factor, view.centre); }

    // Move the centre by (dx, dy) steps of span / 25; positive dy moves the view up.
    void pan(const int dx, const int dy) { view.centre += Complex(dx, dy) * (view.span / pan_fraction); }

    void go_to(const Complex point) { view.centre = point; }

    void change_limit(const int steps) { limit = std::max(min_limit, limit + steps * limit_step); }

    void reset() { *this = Explorer {}; }
};

} // namespace mandel
