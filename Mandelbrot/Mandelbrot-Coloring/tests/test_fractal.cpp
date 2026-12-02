// Unit tests of the maths, colouring, pixel mapping, navigation and the pixel font (no display
// needed). Run with `ctest --test-dir build`.

#include "check.hpp"
#include "colour.hpp"
#include "controls.hpp"
#include "fractal.hpp"
#include "pixel_font.hpp"

#include <cmath>
#include <cstdint>
#include <string>
#include <vector>

namespace {

using mandel::Complex;
using test::check;

// first n with |z_n| > 2, by explicit complex arithmetic and without any shortcut
int plain_count(const Complex c, const int limit)
{
    Complex z = 0;
    int n = 0;
    while (n < limit && std::abs(z) <= 2) {
        z = z * z + c;
        ++n;
    }
    return n;
}

// deterministic pseudo-random numbers in [0, 1)
struct Sequence {
    std::uint32_t state;
    double next()
    {
        state = state * 1664525U + 1013904223U;
        return state / 4294967296.0;
    }
};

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
    for (int k = 0; k < 200; ++k) {
        const Complex c(-2.2L + 0.017L * k, 0.9L - 0.009L * k);
        check(mandel::escape_count(c, limit) == plain_count(c, limit), "escape count of sample " + std::to_string(k));
    }
}

// The cardioid test and the cycle test must never change an answer.
void test_shortcuts_change_nothing()
{
    Sequence random{ 7 };
    int inside = 0;
    for (int k = 0; k < 6000; ++k) {
        const Complex c(-2.1L + 2.9L * random.next(), -1.2L + 2.4L * random.next());
        const int limit = k % 3 == 0 ? 100 : (k % 3 == 1 ? 250 : 700);
        const int n = mandel::escape_count(c, limit);
        check(n == plain_count(c, limit), "random point " + std::to_string(k));
        inside += n == limit;
    }
    check(inside > 500, "the random points include interior points");
    // boundary regions: seahorse valley, the needle and the cusp
    for (int k = 0; k < 1000; ++k) {
        const Complex centres[] = { { -0.7436L, 0.1318L }, { -1.7685L, 0 }, { 0.25L, 0 } };
        const long double sizes[] = { 0.002L, 0.001L, 0.0005L };
        for (int j = 0; j < 3; ++j) {
            const Complex c = centres[j] + Complex(sizes[j] * random.next(), sizes[j] * random.next());
            check(mandel::escape_count(c, 1500) == plain_count(c, 1500), "boundary point " + std::to_string(k));
        }
    }
}

void test_smooth_counts()
{
    constexpr int limit = 400;
    Sequence random{ 11 };
    double sum = 0;
    int escaping = 0;
    for (int k = 0; k < 3000; ++k) {
        const Complex c(-2.1L + 2.9L * random.next(), -1.2L + 2.4L * random.next());
        const auto sample = mandel::escape_sample(c, limit, true);
        check(sample.count == mandel::escape_count(c, limit), "smooth mode gives the same count");
        if (sample.count == limit) {
            check(sample.smooth == limit, "inside points keep smooth == limit");
        } else {
            check(sample.smooth >= 0 && sample.smooth <= limit - 1, "smooth value in range");
            check(sample.smooth - sample.count > -1.5 && sample.smooth - sample.count < 5.5,
                  "smooth is near the count");
            sum += sample.smooth - sample.count;
            ++escaping;
        }
    }
    check(std::fabs(sum / escaping) < 0.6, "on average the smooth value is the count");
    // along the real axis outside the set the value has no jumps: neighbours 1e-9 apart differ by little
    double largest = 0;
    for (int k = 0; k < 1270; ++k) {
        const long double x = 0.2501L + 0.00137L * k;
        const auto a = mandel::escape_sample(Complex(x, 0.0003L), 5000, true);
        const auto b = mandel::escape_sample(Complex(x + 1e-9L, 0.0003L), 5000, true);
        if (a.count < 5000 && b.count < 5000)
            largest = std::max(largest, std::fabs(a.smooth - b.smooth));
    }
    check(largest < 1e-3, "smooth values are continuous (largest jump " + std::to_string(largest) + ")");
}

// HSV -> RGB by the chroma formula found in textbooks, independent of the closed form in hsv_to_rgb().
std::vector<double> chroma_rgb(const double hue, const double s, const double v)
{
    const double chroma = v * s;
    const double x = chroma * (1 - std::fabs(std::fmod(hue / 60.0, 2.0) - 1));
    const double m = v - chroma;
    std::vector<double> rgb;
    switch (static_cast<int>(hue / 60)) {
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
        channel = std::round((channel + m) * 255);
    return rgb;
}

mandel::Rgb banded(const int count, const int limit)
{
    return mandel::shade(mandel::Colouring::bands, { count, static_cast<double>(count) }, limit);
}

void test_colours()
{
    constexpr int limit = 5000;
    for (int count = 0; count < 720; ++count) {
        const auto got = banded(count, limit);
        const auto want = chroma_rgb(count % 360, 0.8, 1.0);
        check(std::fabs(got.r - want[0]) <= 1 && std::fabs(got.g - want[1]) <= 1 && std::fabs(got.b - want[2]) <= 1,
              "colour of count " + std::to_string(count));
        const auto next = banded(count + 1, limit);
        check(std::abs(got.r - next.r) <= 5 && std::abs(got.g - next.g) <= 5 && std::abs(got.b - next.b) <= 5,
              "no jump between counts " + std::to_string(count) + " and " + std::to_string(count + 1));
    }
    const auto magenta = banded(300, limit);
    check(magenta.r == 255 && magenta.g == 51 && magenta.b == 255, "count 300 is (255, 51, 255)");
    const auto red = banded(0, limit);
    check(red.r == 255 && red.g == 51 && red.b == 51, "count 0 is (255, 51, 51)");
    for (const int cap : { 25, 250, 360, 1000 })
        check(banded(cap, cap) == mandel::Rgb{}, "points that reach the limit are black");
    const auto wrapped = mandel::hsv_to_rgb(-60, 1, 1);
    check(wrapped.r == 255 && wrapped.g == 0 && wrapped.b == 255, "hue -60 is hue 300");
    const auto grey = mandel::hsv_to_rgb(123, 0, 0.5);
    check(grey.r == 128 && grey.g == 128 && grey.b == 128, "zero saturation gives grey");
}

void test_colour_schemes()
{
    constexpr int limit = 1000;
    for (const auto colouring : mandel::all_colourings) {
        const std::string name(mandel::name_of(colouring));
        check(mandel::shade(colouring, { limit, static_cast<double>(limit) }, limit) == mandel::Rgb{},
              name + ": inside is black");
        // neighbouring smooth values have close colours: no jumps while the value grows by 0.1
        int worst = 0;
        mandel::Rgb previous = mandel::shade(colouring, { 5, 5.0 }, limit);
        for (int k = 1; k <= 3000; ++k) {
            const double nu = 5 + 0.1 * k;
            const auto c = mandel::shade(colouring, { static_cast<int>(nu), nu }, limit);
            if (colouring != mandel::Colouring::bands && colouring != mandel::Colouring::grey)
                worst = std::max(
                    { worst, std::abs(c.r - previous.r), std::abs(c.g - previous.g), std::abs(c.b - previous.b) });
            previous = c;
        }
        check(worst <= 40, name + ": no jump between neighbouring values (worst " + std::to_string(worst) + ")");
    }
    // cyclic schemes repeat: fire and ice every 64, grey every 32, smooth every 360
    for (const double nu : { 7.5, 20.0, 33.3 }) {
        check(mandel::shade(mandel::Colouring::fire, { 1, nu }, limit) ==
                  mandel::shade(mandel::Colouring::fire, { 1, nu + 64 }, limit),
              "fire repeats every 64");
        check(mandel::shade(mandel::Colouring::ice, { 1, nu }, limit) ==
                  mandel::shade(mandel::Colouring::ice, { 1, nu + 64 }, limit),
              "ice repeats every 64");
        check(mandel::shade(mandel::Colouring::grey, { 1, nu }, limit) ==
                  mandel::shade(mandel::Colouring::grey, { 1, nu + 32 }, limit),
              "grey repeats every 32");
        check(mandel::shade(mandel::Colouring::smooth, { 1, nu }, limit) ==
                  mandel::shade(mandel::Colouring::smooth, { 1, nu + 360 }, limit),
              "smooth repeats every 360");
    }
    const auto g = mandel::shade(mandel::Colouring::grey, { 1, 16.0 }, limit);
    check(g.r == 255 && g.g == 255 && g.b == 255, "grey is white half-way through its turn");
    // smooth with an integer value is the banded colour
    check(mandel::shade(mandel::Colouring::smooth, { 77, 77.0 }, limit) == banded(77, limit),
          "smooth colouring at integer values is the banded colour");
    // stepping through the schemes visits all of them and comes back
    auto c = mandel::Colouring::bands;
    for (std::size_t i = 0; i < mandel::all_colourings.size(); ++i)
        c = mandel::next_colouring(c);
    check(c == mandel::Colouring::bands, "next_colouring cycles through all schemes");
    check(mandel::next_colouring(mandel::Colouring::bands, -1) == mandel::Colouring::grey, "and backwards");
    check(!mandel::uses_smooth_count(mandel::Colouring::bands) && mandel::uses_smooth_count(mandel::Colouring::fire),
          "only bands use the plain count");
}

void test_pixel_mapping()
{
    constexpr unsigned size = 600;
    const mandel::View view{ Complex(-0.5L, 0.25L), 2.5L };
    check(std::abs(mandel::point_at(view, 300, 300, size, size) - view.centre) < 1e-15L,
          "the middle of the window is the centre");
    check(std::abs(mandel::point_at(view, 0, 0, size, size) - (view.centre + Complex(-1.25L, 1.25L))) < 1e-15L,
          "the top left corner has the largest imaginary part");
    check(std::abs(mandel::point_at(view, 600, 600, size, size) - (view.centre + Complex(1.25L, -1.25L))) < 1e-15L,
          "the bottom right corner");
    // a wide window shows the span along its shorter side and more along the longer one
    check(std::abs(mandel::point_at(view, 0, 0, 1200, 600) - (view.centre + Complex(-2.5L, 1.25L))) < 1e-15L,
          "a window twice as wide");
    check(std::abs(mandel::point_at(view, 0, 0, 600, 1200) - (view.centre + Complex(-1.25L, 2.5L))) < 1e-15L,
          "a window twice as high");
    // pixel_of is the inverse of point_at
    for (const auto& [w, h] : { std::pair{ 600U, 600U }, std::pair{ 801U, 333U }, std::pair{ 200U, 900U } }) {
        mandel::Real px = 0;
        mandel::Real py = 0;
        const Complex p = mandel::point_at(view, 123.25L, 77.75L, w, h);
        mandel::pixel_of(view, p, w, h, px, py);
        check(std::fabs(px - 123.25L) < 1e-12L && std::fabs(py - 77.75L) < 1e-12L, "pixel_of inverts point_at");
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
    e.change_limit(100000);
    check(e.limit == mandel::max_limit, "and stays at the maximum");

    e.reset();
    const Complex anchor(0.1L, -0.3L);
    const mandel::View before = e.view;
    e.zoom(1.2L, anchor);
    check(std::fabs(e.magnification() - 1.2L) < 1e-15L, "one wheel notch magnifies 1.2 times");
    const auto offset = [](const mandel::View& v, const Complex p) { return (p - v.centre) / v.span; };
    check(std::abs(offset(e.view, anchor) - offset(before, anchor)) < 1e-15L, "zooming keeps the anchor in place");

    e.reset();
    for (int i = 0; i < 50; ++i)
        e.zoom(1 / mandel::zoom_out_key);
    check(std::fabs(e.view.span - 10) < 1e-15L, "zooming out stops at four times the first view");
    for (int i = 0; i < 400; ++i)
        e.zoom(mandel::zoom_in_key);
    check(e.view.span >= mandel::min_span, "zooming in stops before the pixels collapse");

    e.reset();
    e.pan(1, 1);
    check(std::abs(e.view.centre - Complex(-0.4L, 0.1L)) < 1e-15L, "an arrow key moves the view by 1/25 of its side");
    e.go_to(Complex(0.3L, 0.4L));
    check(e.view.centre == Complex(0.3L, 0.4L), "a click centres the view on the point");

    // dragging: the point under the pointer follows the pointer
    e.reset();
    const Complex grabbed = mandel::point_at(e.view, 200, 300, 600, 600);
    e.drag(50, -20, 600, 600);
    check(std::abs(mandel::point_at(e.view, 250, 280, 600, 600) - grabbed) < 1e-15L,
          "dragging moves the picture with the pointer");

    e.reset();
    e.colouring = mandel::Colouring::fire;
    e.samples = 3;
    e.limit = 777;
    e.reset();
    check(e.view.centre == Complex(-0.5L, 0) && e.limit == 250, "R restores the first view and limit");
    check(e.colouring == mandel::Colouring::fire && e.samples == 3, "but keeps colours and supersampling");
    e.cycle_samples();
    check(e.samples == 1, "supersampling cycles 1, 2, 3, 1");
    e.cycle_samples();
    check(e.samples == 2, "supersampling steps to 2");
    const auto s = e.settings(640, 480);
    check(s.width == 640 && s.height == 480 && s.samples == 2 && s.colouring == mandel::Colouring::fire &&
              s.limit == 250,
          "settings() collects what the renderer needs");
}

void test_font()
{
    for (const auto& glyph : mandel::glyphs)
        for (const auto row : glyph.rows)
            check(row.size() == mandel::glyph_width && row.find_first_not_of("#.") == std::string_view::npos,
                  std::string("glyph '") + glyph.symbol + "' has 5 cells of '#' or '.' per row");
    for (std::size_t i = 0; i < mandel::glyphs.size(); ++i)
        for (std::size_t j = i + 1; j < mandel::glyphs.size(); ++j)
            check(mandel::glyphs[i].symbol != mandel::glyphs[j].symbol ||
                      mandel::glyphs[i].rows != mandel::glyphs[j].rows,
                  "no glyph is defined twice");
    check(mandel::find_glyph('x') == mandel::find_glyph('X'), "lower-case letters use the capitals");
    check(mandel::find_glyph('~') == nullptr, "unknown symbols have no glyph");
}

} // namespace

int main()
{
    test_escape_counts();
    test_shortcuts_change_nothing();
    test_smooth_counts();
    test_colours();
    test_colour_schemes();
    test_pixel_mapping();
    test_navigation();
    test_font();
    return test::finish();
}
