// What the viewer's keys and mouse do to the view and the settings, kept apart from SFML so it
// can be tested.
#pragma once

#include "colour.hpp"
#include "fractal.hpp"
#include "renderer.hpp"

#include <algorithm>
#include <limits>

namespace mandel {

inline constexpr int start_limit = 250;
inline constexpr int limit_step = 25;
inline constexpr int min_limit = 25;
inline constexpr int max_limit = 100000;
inline constexpr Real wheel_factor = 1.2L;  // one wheel notch
inline constexpr Real zoom_in_key = 1.5L;   // W
inline constexpr Real zoom_out_key = 1.2L;  // S
inline constexpr Real pan_fraction = 25.0L; // an arrow key moves the view by span / 25
inline constexpr Real max_span = 4 * View{}.span;
// Below this the pixels of a 600 x 600 image are close to the spacing of `Real` numbers around the
// set, and neighbouring pixels start to sample the same point: about 1e-15 for 80-bit long double
// (Linux and macOS on x86), 2e-12 where long double is a plain double (MSVC, ARM).
inline constexpr Real min_span = 9000 * std::numeric_limits<Real>::epsilon();

struct Explorer {
    View view{};
    int limit = start_limit;
    Colouring colouring = Colouring::smooth;
    int samples = 1; // supersampling, 1 to 3 samples per pixel side

    // Magnification relative to the first view.
    [[nodiscard]] Real magnification() const { return View{}.span / view.span; }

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

    // Drag the picture by (dx, dy) window pixels: the point that was under the pointer follows it.
    void drag(const double dx, const double dy, const unsigned width, const unsigned height)
    {
        const Real step = pixel_step(view, width, height);
        view.centre -= Complex(static_cast<Real>(dx), -static_cast<Real>(dy)) * step;
    }

    void go_to(const Complex point) { view.centre = point; }

    void change_limit(const int steps) { limit = std::clamp(limit + steps * limit_step, min_limit, max_limit); }

    void cycle_colouring(const int direction = 1) { colouring = next_colouring(colouring, direction); }

    void cycle_samples() { samples = samples % 3 + 1; }

    // R: the first view and iteration limit (the colour scheme and supersampling stay).
    void reset()
    {
        view = View{};
        limit = start_limit;
    }

    [[nodiscard]] RenderSettings settings(const unsigned width, const unsigned height) const
    {
        return { view, limit, width, height, colouring, samples };
    }
};

} // namespace mandel
