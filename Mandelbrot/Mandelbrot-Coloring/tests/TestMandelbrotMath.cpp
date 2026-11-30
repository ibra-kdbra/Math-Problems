// Unit tests of src/MandelbrotMath.hpp; run with `ctest --test-dir build`. Needs no display.

#include "MandelbrotMath.hpp"

#include <algorithm>
#include <cmath>
#include <cstdlib>
#include <iostream>
#include <string>
#include <vector>

namespace {
auto failures() -> int&
{
    static auto count = 0;
    return count;
}

void check(const bool condition, const std::string& what)
{
    if (!condition) {
        ++failures();
        std::cerr << "FAILED: " << what << '\n';
    }
}

using mandelbrot::Complex;

void test_escape_times()
{
    constexpr auto n = 1000;
    check(mandelbrot::calculate(Complex(0, 0), n) == n, "c = 0 is inside");
    check(mandelbrot::calculate(Complex(-1, 0), n) == n, "c = -1 is inside");
    check(mandelbrot::calculate(Complex(-2, 0), n) == n, "c = -2 is inside (|z| stays 2)");
    check(mandelbrot::calculate(Complex(0.25, 0), n) == n, "c = 1/4 (cusp) is inside");
    check(mandelbrot::calculate(Complex(0.26, 0), n) < n, "c = 0.26 escapes");
    check(mandelbrot::calculate(Complex(0, 1), n) == n, "c = i is inside");
    // z: 0 -> 1 -> 2 -> 5, and |5|^2 > 4 stops the loop after 3 iterations
    check(mandelbrot::calculate(Complex(1, 0), n) == 3, "c = 1 escapes after 3 iterations");
    check(mandelbrot::calculate(Complex(3, 0), n) == 1, "c = 3 escapes after 1 iteration");
    check(mandelbrot::calculate(Complex(0, 0), 7) == 7, "the count is capped at max_iterations");
}

// HSV -> RGB by the textbook chroma formula, as a reference independent of color().
auto reference_rgb(const int hue) -> std::vector<double>
{
    const auto value = 1.0;
    const auto chroma = value * 0.8;
    const auto x = chroma * (1 - std::fabs(std::fmod(hue / 60.0, 2.0) - 1));
    const auto m = value - chroma;
    auto rgb = std::vector<double> { 0, 0, 0 };
    switch (hue / 60) {
    case 0:
        rgb = { chroma, x, 0 };
        break;
    case 1:
        rgb = { x, chroma, 0 };
        break;
    case 2:
        rgb = { 0, chroma, x };
        break;
    case 3:
        rgb = { 0, x, chroma };
        break;
    case 4:
        rgb = { x, 0, chroma };
        break;
    default:
        rgb = { chroma, 0, x };
        break;
    }
    for (auto& channel : rgb)
        channel = (channel + m) * 255;
    return rgb;
}

void test_colors()
{
    constexpr auto max_iterations = 5000;
    for (auto hue = 0; hue < 360; ++hue) {
        const auto rgb = mandelbrot::color(hue, max_iterations);
        const auto expected = reference_rgb(hue);
        const auto got = std::vector<double> { double(rgb.r), double(rgb.g), double(rgb.b) };
        for (auto channel = 0U; channel < 3; ++channel)
            check(std::fabs(got[channel] - std::round(expected[channel])) <= 1.0,
                  "hue " + std::to_string(hue) + " channel " + std::to_string(channel) + ": got "
                      + std::to_string(got[channel]) + ", expected " + std::to_string(expected[channel]));
        // the palette repeats every 360 iterations
        const auto again = mandelbrot::color(hue + 360, max_iterations);
        check(again.r == rgb.r && again.g == rgb.g && again.b == rgb.b, "color repeats every 360 iterations");
    }
    const auto magenta = mandelbrot::color(300, max_iterations);
    check(magenta.r == 255 && magenta.g == 51 && magenta.b == 255, "hue 300 is (255, 51, 255)");

    // continuous: neighbouring hues (including 359 -> 0) differ by at most 5 per channel
    for (auto hue = 0; hue < 360; ++hue) {
        const auto a = mandelbrot::color(hue, max_iterations);
        const auto b = mandelbrot::color((hue + 1) % 360, max_iterations);
        check(std::abs(a.r - b.r) <= 5 && std::abs(a.g - b.g) <= 5 && std::abs(a.b - b.b) <= 5,
              "palette jumps between hue " + std::to_string(hue) + " and the next");
    }

    for (const auto max_iterations_inside : { 25, 250, 360, 1000 }) {
        const auto inside = mandelbrot::color(max_iterations_inside, max_iterations_inside);
        check(inside.r == 0 && inside.g == 0 && inside.b == 0, "points that reach the cap are black");
    }
}

void test_pixel_mapping()
{
    constexpr auto length = 600U;
    const auto origin = Complex(-0.5, 0.25);
    const auto centre = mandelbrot::pixel_to_complex(length / 2, length / 2, length, 2.5L, origin);
    check(std::abs(centre - origin) < 1e-15L, "the centre pixel is the origin");
    const auto top_left = mandelbrot::pixel_to_complex(0, 0, length, 2.5L, origin);
    check(std::abs(top_left - (origin + Complex(-1.25, 1.25))) < 1e-15L, "row 0 is the top (largest imaginary part)");
}

void test_row_split()
{
    constexpr auto length = 600U;
    check(mandelbrot::thread_count(0) == 1, "hardware_concurrency() == 0 still gives one thread");
    check(mandelbrot::thread_count(16) == 16, "one thread per hardware thread");
    for (auto count = 1U; count <= 128; ++count) {
        auto drawn = std::vector<int>(length, 0);
        for (auto index = 0U; index < count; ++index)
            mandelbrot::for_each_row(index, count, length, [&drawn](const unsigned row) { ++drawn[row]; });
        check(std::all_of(drawn.begin(), drawn.end(), [](const int times) { return times == 1; }),
              "every row is drawn exactly once with " + std::to_string(count) + " threads");
    }
}
}

int main()
{
    test_escape_times();
    test_colors();
    test_pixel_mapping();
    test_row_split();
    if (failures() != 0) {
        std::cerr << failures() << " check(s) failed\n";
        return EXIT_FAILURE;
    }
    std::cout << "all checks passed\n";
    return EXIT_SUCCESS;
}
