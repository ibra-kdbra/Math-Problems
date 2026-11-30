#pragma once

// Escape-time maths, colouring and work split of the viewer, kept free of SFML so that it can be
// unit tested without a display.

#include <algorithm>
#include <cmath>
#include <complex>
#include <cstdint>

namespace mandelbrot {

using Complex = std::complex<long double>;

// Number of steps of z -> z^2 + c, starting from z = 0, before |z| > 2, capped at max_iterations
// (a point that reaches the cap is treated as inside the set).
inline auto calculate(const Complex& c, const int max_iterations) noexcept -> int
{
    auto iterations = 0;
    for (auto z = Complex(); std::norm(z) <= 4 && iterations < max_iterations; ++iterations)
        z = z * z + c;
    return iterations;
}

struct Rgb {
    std::uint8_t r;
    std::uint8_t g;
    std::uint8_t b;
};

// Colour of an iteration count: hue = iterations mod 360 degrees, saturation 0.8, value 1
// (black for points inside the set), converted from HSV to RGB: in sector h = hue / 60 the
// channels are a permutation of (V, p, q) or (V, p, t) with p = V(1 - S), q = V(1 - S f),
// t = V(1 - S (1 - f)).
inline auto color(const int iterations, const int max_iterations) noexcept -> Rgb
{
    const auto hue = iterations % 360;
    const auto sat = 0.8F;
    const auto val = (max_iterations == iterations) ? 0.F : 1.F;

    const auto h = hue / 60;
    const auto f = static_cast<float>(hue % 60) / 60; // position inside the 60 degree sector
    const auto p = val * (1 - sat);
    const auto q = val * (1 - sat * f);
    const auto t = val * (1 - sat * (1 - f));

    // rounded, so that e.g. 0.2 maps to 51 and 1 to 255 however the products are evaluated
    const auto byte = [](const float channel) { return static_cast<std::uint8_t>(std::lround(channel * 255)); };
    switch (h) {
    case 1:
        return { byte(q), byte(val), byte(p) };
    case 2:
        return { byte(p), byte(val), byte(t) };
    case 3:
        return { byte(p), byte(q), byte(val) };
    case 4:
        return { byte(t), byte(p), byte(val) };
    case 5:
        return { byte(val), byte(p), byte(q) };
    default:
        return { byte(val), byte(t), byte(p) };
    }
}

// Point of the complex plane under pixel (column, row) of a length x length image showing a square
// of side `extent` centred on `origin`; row 0 is the top, so the imaginary part grows upwards.
inline auto pixel_to_complex(const unsigned column,
                             const unsigned row,
                             const unsigned length,
                             const long double extent,
                             const Complex& origin) noexcept -> Complex
{
    const auto size = static_cast<double>(length);
    return extent * Complex(static_cast<double>(column) / size - 0.5, -static_cast<double>(row) / size + 0.5) + origin;
}

// Number of render threads: std::thread::hardware_concurrency() may return 0 ("not computable").
inline auto thread_count(const unsigned hardware_concurrency) noexcept -> unsigned
{
    return std::max(1U, hardware_concurrency);
}

// Rows drawn by thread `index` of `count`: index, index + count, index + 2 count, ... below length.
// Interleaving spreads the slow rows through the set evenly over the threads.
template <typename Function>
void for_each_row(const unsigned index, const unsigned count, const unsigned length, const Function& function)
{
    for (auto row = index; row < length; row += count)
        function(row);
}

} // namespace mandelbrot
