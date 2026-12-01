// Escape-time maths, colouring and multi-threaded rendering of the Mandelbrot set.
// Nothing here depends on SFML, so the unit tests can use it without a display.
#pragma once

#include <algorithm>
#include <cmath>
#include <complex>
#include <cstddef>
#include <cstdint>
#include <thread>
#include <vector>

namespace mandel {

using Real = long double;
using Complex = std::complex<Real>;

struct Rgb {
    std::uint8_t r = 0;
    std::uint8_t g = 0;
    std::uint8_t b = 0;
};

// Number of steps of z -> z^2 + c, starting from z = 0, before |z| exceeds 2, capped at `limit`.
// Once |z| > 2 the orbit is certain to run off to infinity, so a point whose count reaches the
// limit is treated as a member of the set. The test is |z|^2 > 4, which avoids a square root.
inline int escape_count(const Complex c, const int limit)
{
    const Real cr = c.real();
    const Real ci = c.imag();
    Real x = 0;
    Real y = 0;
    int steps = 0;
    while (steps < limit && x * x + y * y <= 4) {
        // (x + iy)^2 + c = (x^2 - y^2 + cr) + i(2xy + ci)
        const Real next_x = x * x - y * y + cr;
        y = 2 * x * y + ci;
        x = next_x;
        ++steps;
    }
    return steps;
}

inline std::uint8_t to_byte(const double unit)
{
    return static_cast<std::uint8_t>(std::lround(std::clamp(unit, 0.0, 1.0) * 255.0));
}

// HSV -> RGB with the closed form f(n) = V - V S max(0, min(k, 4 - k, 1)), k = (n + H/60) mod 6,
// where (R, G, B) = (f(5), f(3), f(1)). Hue in degrees (any real value), S and V in [0, 1].
inline Rgb hsv_to_rgb(double hue, const double saturation, const double value)
{
    hue = std::fmod(hue, 360.0);
    if (hue < 0)
        hue += 360.0;
    const auto channel = [&](const double n) {
        const double k = std::fmod(n + hue / 60.0, 6.0);
        return value - value * saturation * std::max(0.0, std::min({ k, 4.0 - k, 1.0 }));
    };
    return { to_byte(channel(5)), to_byte(channel(3)), to_byte(channel(1)) };
}

// Colour of a pixel from its escape count: members of the set are black, every other count is a
// hue on the colour wheel (one degree per step, so the bands repeat every 360 steps).
inline Rgb shade(const int count, const int limit)
{
    if (count >= limit)
        return {};
    return hsv_to_rgb(static_cast<double>(count % 360), 0.8, 1.0);
}

// A square window on the complex plane: its centre and the length of its sides.
struct View {
    Complex centre { -0.5L, 0.0L };
    Real span = 2.5L;
};

// The point under the window position (px, py) of a size x size image. Row 0 is the top edge, so
// the imaginary part grows upwards as in the usual picture of the plane.
inline Complex point_at(const View& view, const Real px, const Real py, const unsigned size)
{
    const Real step = view.span / static_cast<Real>(size);
    const Real half = static_cast<Real>(size) / 2;
    return view.centre + Complex((px - half) * step, (half - py) * step);
}

inline unsigned worker_count(const unsigned hardware_threads)
{
    return std::max(1U, hardware_threads);
}

// Rows handled by worker `worker` of `workers`: worker, worker + workers, worker + 2 workers, ...
// Interleaving the rows gives every worker a share of the slow rows that cross the set.
template <class Visit>
void for_rows_of(const unsigned worker, const unsigned workers, const unsigned height, Visit visit)
{
    for (unsigned row = worker; row < height; row += workers)
        visit(row);
}

// Fills `rgba` (size * size * 4 bytes, opaque) with the image of `view` using `workers` threads.
inline void render(const View& view, const int limit, const unsigned size, std::vector<std::uint8_t>& rgba,
                   const unsigned workers)
{
    rgba.resize(static_cast<std::size_t>(size) * size * 4);
    const auto draw_rows = [&](const unsigned worker) {
        for_rows_of(worker, workers, size, [&](const unsigned row) {
            std::uint8_t* out = rgba.data() + static_cast<std::size_t>(row) * size * 4;
            for (unsigned column = 0; column < size; ++column, out += 4) {
                // sample the centre of each pixel
                const Complex c = point_at(view, column + 0.5L, row + 0.5L, size);
                const Rgb colour = shade(escape_count(c, limit), limit);
                out[0] = colour.r;
                out[1] = colour.g;
                out[2] = colour.b;
                out[3] = 255;
            }
        });
    };
    std::vector<std::thread> threads;
    threads.reserve(workers);
    for (unsigned worker = 1; worker < workers; ++worker)
        threads.emplace_back(draw_rows, worker);
    draw_rows(0); // the calling thread takes a share too
    for (auto& thread : threads)
        thread.join();
}

} // namespace mandel
