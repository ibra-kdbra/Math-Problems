// Unit tests of the maths, colouring, rendering, navigation and overlay font (no display needed).
// Run with `ctest --test-dir build`.

#include "controls.hpp"
#include "fractal.hpp"
#include "pixel_font.hpp"

#include <cmath>
#include <cstdlib>
#include <iostream>
#include <string>
#include <vector>

namespace {

int failures = 0;

void check(const bool ok, const std::string& what)
{
    if (!ok) {
        ++failures;
        std::cerr << "FAILED: " << what << '\n';
    }
}

using mandel::Complex;

void test_escape_counts()
{
    constexpr int limit = 1000;
    // members of the set never escape
    for (const Complex c : { Complex(0, 0), Complex(-1, 0), Complex(-2, 0), Complex(0.25L, 0), Complex(0, 1),
                             Complex(-0.1L, 0.1L), Complex(-1.75L, 0) })
        check(mandel::escape_count(c, limit) == limit,
              "c = " + std::to_string(double(c.real())) + " + " + std::to_string(double(c.imag())) + "i is inside");
    // z: 0 -> 1 -> 2 -> 5, and |5| > 2 is the third step
    check(mandel::escape_count(Complex(1, 0), limit) == 3, "c = 1 escapes after 3 steps");
    check(mandel::escape_count(Complex(3, 0), limit) == 1, "c = 3 escapes after 1 step");
    check(mandel::escape_count(Complex(0, 3), limit) == 1, "c = 3i escapes after 1 step");
    // z: 0 -> 2 -> 6
    check(mandel::escape_count(Complex(2, 0), limit) == 2, "c = 2 escapes after 2 steps");
    check(mandel::escape_count(Complex(0.26L, 0), limit) < limit, "c = 0.26, just right of the cusp, escapes");
    check(mandel::escape_count(Complex(0, 0), 7) == 7, "the count is capped at the limit");
    // the count is the first n with |z_n| > 2: compare with a direct loop over std::complex
    for (int k = 0; k < 200; ++k) {
        const Complex c(-2.2L + 0.017L * k, 0.9L - 0.009L * k);
        Complex z = 0;
        int n = 0;
        while (n < limit && std::abs(z) <= 2) {
            z = z * z + c;
            ++n;
        }
        check(mandel::escape_count(c, limit) == n, "escape count of sample " + std::to_string(k));
    }
}

// HSV -> RGB by the chroma formula found in textbooks, independent of the closed form in hsv_to_rgb().
std::vector<double> chroma_rgb(const double hue, const double s, const double v)
{
    const double chroma = v * s;
    const double x = chroma * (1 - std::fabs(std::fmod(hue / 60.0, 2.0) - 1));
    const double m = v - chroma;
    std::vector<double> rgb;
    switch (static_cast<int>(hue / 60)) {
    case 0: rgb = { chroma, x, 0 }; break;
    case 1: rgb = { x, chroma, 0 }; break;
    case 2: rgb = { 0, chroma, x }; break;
    case 3: rgb = { 0, x, chroma }; break;
    case 4: rgb = { x, 0, chroma }; break;
    default: rgb = { chroma, 0, x }; break;
    }
    for (auto& channel : rgb)
        channel = std::round((channel + m) * 255);
    return rgb;
}

void test_colours()
{
    constexpr int limit = 5000;
    for (int count = 0; count < 720; ++count) {
        const auto got = mandel::shade(count, limit);
        const auto want = chroma_rgb(count % 360, 0.8, 1.0);
        check(std::fabs(got.r - want[0]) <= 1 && std::fabs(got.g - want[1]) <= 1 && std::fabs(got.b - want[2]) <= 1,
              "colour of count " + std::to_string(count));
        const auto next = mandel::shade(count + 1, limit);
        check(std::abs(got.r - next.r) <= 5 && std::abs(got.g - next.g) <= 5 && std::abs(got.b - next.b) <= 5,
              "no jump between counts " + std::to_string(count) + " and " + std::to_string(count + 1));
    }
    const auto magenta = mandel::shade(300, limit);
    check(magenta.r == 255 && magenta.g == 51 && magenta.b == 255, "count 300 is (255, 51, 255)");
    const auto red = mandel::shade(0, limit);
    check(red.r == 255 && red.g == 51 && red.b == 51, "count 0 is (255, 51, 51)");
    for (const int cap : { 25, 250, 360, 1000 }) {
        const auto inside = mandel::shade(cap, cap);
        check(inside.r == 0 && inside.g == 0 && inside.b == 0, "points that reach the limit are black");
    }
    const auto wrapped = mandel::hsv_to_rgb(-60, 1, 1);
    check(wrapped.r == 255 && wrapped.g == 0 && wrapped.b == 255, "hue -60 is hue 300");
    const auto grey = mandel::hsv_to_rgb(123, 0, 0.5);
    check(grey.r == 128 && grey.g == 128 && grey.b == 128, "zero saturation gives grey");
}

void test_pixel_mapping()
{
    constexpr unsigned size = 600;
    const mandel::View view { Complex(-0.5L, 0.25L), 2.5L };
    check(std::abs(mandel::point_at(view, 300, 300, size) - view.centre) < 1e-15L, "the middle of the window is the centre");
    check(std::abs(mandel::point_at(view, 0, 0, size) - (view.centre + Complex(-1.25L, 1.25L))) < 1e-15L,
          "the top left corner has the largest imaginary part");
    check(std::abs(mandel::point_at(view, 600, 600, size) - (view.centre + Complex(1.25L, -1.25L))) < 1e-15L,
          "the bottom right corner");
}

void test_rows_and_threads()
{
    check(mandel::worker_count(0) == 1, "at least one worker when the hardware count is unknown");
    check(mandel::worker_count(16) == 16, "one worker per hardware thread");
    constexpr unsigned height = 600;
    for (unsigned workers = 1; workers <= 128; ++workers) {
        std::vector<int> drawn(height, 0);
        for (unsigned worker = 0; worker < workers; ++worker)
            mandel::for_rows_of(worker, workers, height, [&](const unsigned row) { ++drawn[row]; });
        bool once = true;
        for (const int times : drawn)
            once = once && times == 1;
        check(once, "every row is drawn exactly once by " + std::to_string(workers) + " workers");
    }

    // the threaded renderer gives the same picture as a pixel-by-pixel loop, for any thread count
    constexpr unsigned size = 48;
    constexpr int limit = 300;
    const mandel::View view { Complex(-0.7436L, 0.1318L), 0.05L };
    std::vector<std::uint8_t> expected;
    for (unsigned row = 0; row < size; ++row)
        for (unsigned column = 0; column < size; ++column) {
            const auto c = mandel::point_at(view, column + 0.5L, row + 0.5L, size);
            const auto colour = mandel::shade(mandel::escape_count(c, limit), limit);
            expected.insert(expected.end(), { colour.r, colour.g, colour.b, 255 });
        }
    for (const unsigned workers : { 1U, 3U, 8U, 64U }) {
        std::vector<std::uint8_t> image;
        mandel::render(view, limit, size, image, workers);
        check(image == expected, "render() with " + std::to_string(workers) + " threads matches the reference");
    }
}

void test_navigation()
{
    mandel::Explorer e;
    check(e.limit == 250 && e.view.span == 2.5L && e.view.centre == Complex(-0.5L, 0), "first view");
    e.change_limit(-100);
    check(e.limit == 25, "the iteration limit stays at 25 or more");
    e.change_limit(3);
    check(e.limit == 100, "] adds 25 iterations");

    const Complex anchor(0.1L, -0.3L);
    const mandel::View before = e.view;
    e.zoom(1.2L, anchor);
    check(std::fabs(e.magnification() - 1.2L) < 1e-15L, "one wheel notch magnifies 1.2 times");
    // the anchor stays at the same place in the window
    const auto offset = [](const mandel::View& v, const Complex p) { return (p - v.centre) / v.span; };
    check(std::abs(offset(e.view, anchor) - offset(before, anchor)) < 1e-15L, "zooming keeps the anchor in place");

    e.reset();
    for (int i = 0; i < 50; ++i)
        e.zoom(1 / mandel::zoom_out_key);
    check(std::fabs(e.view.span - 10) < 1e-15L, "zooming out stops at four times the first view");
    for (int i = 0; i < 200; ++i)
        e.zoom(mandel::zoom_in_key);
    check(e.view.span >= mandel::min_span, "zooming in stops before the pixels collapse");

    e.reset();
    e.pan(1, 1);
    check(std::abs(e.view.centre - Complex(-0.4L, 0.1L)) < 1e-15L, "an arrow key moves the view by 1/25 of its side");
    e.go_to(Complex(0.3L, 0.4L));
    check(e.view.centre == Complex(0.3L, 0.4L), "a click centres the view on the point");
    e.reset();
    check(e.view.centre == Complex(-0.5L, 0) && e.limit == 250, "R restores the first view and limit");
}

void test_font()
{
    for (const auto& glyph : mandel::glyphs)
        for (const auto row : glyph.rows)
            check(row.size() == mandel::glyph_width && row.find_first_not_of("#.") == std::string_view::npos,
                  std::string("glyph '") + glyph.symbol + "' has 5 cells of '#' or '.' per row");
    for (const auto& line : mandel::overlay_lines(59.6, 275, 1234567.0))
        for (const char symbol : line)
            check(mandel::find_glyph(symbol) != nullptr, std::string("the font has '") + symbol + "'");
    const auto lines = mandel::overlay_lines(60, 250, 1.44);
    check(lines.size() == 3 && lines[0] == "FPS 60" && lines[1] == "ITERATIONS 250" && lines[2] == "ZOOM 1.44X",
          "overlay text");
    check(mandel::overlay_lines(60, 250, 2.5e7)[2] == "ZOOM 2.5E+07X", "large magnifications in scientific notation");
    check(mandel::find_glyph('x') == mandel::find_glyph('X'), "lower-case letters use the capitals");
    check(mandel::find_glyph('~') == nullptr, "unknown symbols have no glyph");
}

} // namespace

int main()
{
    test_escape_counts();
    test_colours();
    test_pixel_mapping();
    test_rows_and_threads();
    test_navigation();
    test_font();
    if (failures != 0) {
        std::cerr << failures << " check(s) failed\n";
        return EXIT_FAILURE;
    }
    std::cout << "all checks passed\n";
    return EXIT_SUCCESS;
}
