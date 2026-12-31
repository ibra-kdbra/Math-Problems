// Pictures of the spiral and of the plane, for the window and for files.
#pragma once

#include "plane.hpp"
#include "spiral.hpp"

#include <array>
#include <cstdint>
#include <ostream>
#include <vector>

namespace primes {

struct Rgb {
    std::uint8_t r = 0, g = 0, b = 0;
    bool operator==(const Rgb& c) const { return r == c.r && g == c.g && b == c.b; }
};
inline constexpr Rgb kPaper{15, 16, 19}, kPrimeColour{196, 214, 255}, kUnreached{74, 82, 104};

/// From blue over violet, red and orange to yellow, for 0 to 1.
inline Rgb ramp(double t) {
    static constexpr std::array<std::array<double, 3>, 5> stops{{{54, 105, 235}, {140, 84, 224}, {226, 70, 118}, {250, 140, 60}, {252, 222, 110}}};
    const double at = std::clamp(t, 0.0, 1.0) * (stops.size() - 1);
    const std::size_t k = std::min(static_cast<std::size_t>(at), stops.size() - 2);
    const double f = at - static_cast<double>(k);
    const auto mix = [&](std::size_t c) { return static_cast<std::uint8_t>(std::lround(stops[k][c] + f * (stops[k + 1][c] - stops[k][c]))); };
    return {mix(0), mix(1), mix(2)};
}
inline Rgb blend(const Rgb& a, const Rgb& b, double t) {
    const auto mix = [t](int p, int q) { return static_cast<std::uint8_t>(std::lround(p + t * (q - p))); };
    return {mix(a.r, b.r), mix(a.g, b.g), mix(a.b, b.b)};
}

struct Picture {
    int width = 0, height = 0;
    std::vector<Rgb> pixels;
    const Rgb& at(int x, int y) const { return pixels[static_cast<std::size_t>(y) * static_cast<std::size_t>(width) + static_cast<std::size_t>(x)]; }
};

/// The part of the plane that a picture shows: its middle, and how many units fit into its smaller side.
struct View {
    double x = 0, y = 0, across = 201;
    double unit(int width, int height) const { return std::min(width, height) / across; }  ///< in pixels
};

/// Asks for the colour at every place; `fine` places per pixel in each direction are averaged. When several numbers share a
/// pixel, most of them are not prime and the picture would be dim, so it is made brighter.
template <class Colour> Picture paint(const View& view, int width, int height, int fine, const Colour& colour) {
    Picture picture{width, height, {}};
    picture.pixels.reserve(static_cast<std::size_t>(width) * static_cast<std::size_t>(height));
    const double unit = view.unit(width, height), gain = std::clamp(2.1 / std::sqrt(unit), 1.0, 6.0);
    for (int py = 0; py < height; ++py)
        for (int px = 0; px < width; ++px) {
            int r = 0, g = 0, b = 0;
            for (int j = 0; j < fine; ++j)
                for (int i = 0; i < fine; ++i) {
                    const Rgb c = colour(view.x + (px + (i + 0.5) / fine - width / 2.0) / unit, view.y - (py + (j + 0.5) / fine - height / 2.0) / unit);
                    r += c.r, g += c.g, b += c.b;
                }
            const auto part = [&](int sum, int paper) { return static_cast<std::uint8_t>(std::lround(std::min(255.0, paper + gain * (static_cast<double>(sum) / (fine * fine) - paper)))); };
            picture.pixels.push_back({part(r, kPaper.r), part(g, kPaper.g), part(b, kPaper.b)});
        }
    return picture;
}

/// The spiral: the primes, with the marked arms coloured from first to last, or how many divisors each number has.
inline Picture picture_of(const Spiral& spiral, const View& view, int width, int height, bool divisors, const std::vector<Arm>& marked, int fine) {
    const double unit = view.unit(width, height), gap = unit >= 5 ? 0.06 : 0;
    std::vector<std::uint8_t> on(spiral.numbers(), 0);
    for (std::size_t i = marked.size(); i-- > 0;)
        for (int r = marked[i].first_ring(); r <= spiral.rings(); ++r) on[static_cast<std::size_t>(index_of(marked[i].at(r)))] = static_cast<std::uint8_t>(i + 1);
    return paint(view, width, height, fine, [&](double x, double y) {
        const Cell c{static_cast<int>(std::lround(x)), static_cast<int>(std::lround(y))};
        if (!spiral.holds(c) || std::abs(x - c.x) > 0.5 - gap || std::abs(y - c.y) > 0.5 - gap) return kPaper;
        if (divisors) return spiral.prime(c) ? kPrimeColour : ramp(std::log2(std::max(1, spiral.divisors(c)) / 2.0) / 6);
        const std::uint8_t arm = on[static_cast<std::size_t>(index_of(c))];
        const Rgb colour = arm ? ramp(1 - 0.7 * (arm - 1) / std::max<double>(static_cast<double>(marked.size()) - 1, 1)) : kPrimeColour;
        return spiral.prime(c) ? colour : arm ? blend(kPaper, colour, 0.28) : kPaper;
    });
}

/// The primes in the plane. Those that the walk has reached are coloured by the number of steps.
inline Picture picture_of(const Plane& plane, const Plane::Walk& walk, const View& view, int width, int height, int fine) {
    const Numbers& numbers = plane.numbers();
    const bool dots = view.unit(width, height) >= 5;
    return paint(view, width, height, fine, [&](double x, double y) {
        const Whole w = numbers.nearest(x, y);
        if (!plane.prime(w)) return kPaper;
        const double dx = x - numbers.x(w), dy = y - numbers.y(w);
        if (dots && dx * dx + dy * dy > 0.44 * 0.44) return kPaper;
        const int steps = plane.steps_to(w);
        return steps < 0 ? kUnreached : ramp(static_cast<double>(steps) / std::max(walk.steps, 1));
    });
}

/// Writes a 24-bit BMP image, which every system opens.
inline void write_bmp(std::ostream& out, const Picture& picture) {
    const std::uint32_t w = static_cast<std::uint32_t>(picture.width), h = static_cast<std::uint32_t>(picture.height), stride = (3 * w + 3) / 4 * 4;
    const auto number = [&](std::uint32_t v, int bytes) {
        for (int i = 0; i < bytes; ++i) out.put(static_cast<char>(v >> (8 * i) & 0xFF));
    };
    out.write("BM", 2);
    number(54 + stride * h, 4), number(0, 4), number(54, 4);
    number(40, 4), number(w, 4), number(h, 4), number(1, 2), number(24, 2), number(0, 4), number(stride * h, 4);
    number(2835, 4), number(2835, 4), number(0, 4), number(0, 4);
    for (int y = picture.height; y-- > 0;) {  // a BMP starts with the bottom row
        for (int x = 0; x < picture.width; ++x) {
            const Rgb& c = picture.at(x, y);
            out.put(static_cast<char>(c.b)).put(static_cast<char>(c.g)).put(static_cast<char>(c.r));
        }
        number(0, static_cast<int>(stride - 3 * w));
    }
}

}  // namespace primes
