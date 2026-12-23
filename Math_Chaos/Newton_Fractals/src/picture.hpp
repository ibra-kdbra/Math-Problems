// Pictures of the complex plane: basins of attraction, the function itself, and the map of all cubics.
#pragma once

#include "newton.hpp"

#include <array>
#include <atomic>
#include <cstdint>
#include <ostream>
#include <thread>
#include <vector>

namespace newton {

struct Rgb {
    std::uint8_t r, g, b;
};

enum class Show { Basins, Function, Cubics };

struct Scene {
    Function function;
    Method method;
    Show show = Show::Basins;
    int limit = 60;  ///< most steps
    int after = -1;  ///< the picture after this many steps; -1: all of them
};

/// The part of the plane in the picture: its centre, and half the length of its shorter side.
struct View {
    Complex centre = 0;
    double radius = 6;
};
/// A view with room around all roots and poles.
inline View fit(const Function& f) {
    std::vector<Complex> all = f.roots;
    all.insert(all.end(), f.poles.begin(), f.poles.end());
    if (all.empty()) return {0, 2};
    View v{0, 0};
    for (const Complex p : all) v.centre += p / static_cast<double>(all.size());
    for (const Complex p : all) v.radius = std::max(v.radius, 1.6 * std::abs(p - v.centre));
    return {v.centre, std::max(v.radius, 0.5)};
}

inline constexpr std::array<Rgb, kMostPoints> kRootColours{{{255, 138, 76}, {64, 156, 255}, {52, 199, 150}, {250, 205, 80}, {180, 130, 250}, {240, 95, 130}, {120, 215, 235}, {170, 205, 90}}};
inline constexpr Rgb kNowhere{8, 8, 12};

/// Steps after which half of the light is left. A step factor other than 1 only shrinks the distance to a root by a
/// fixed part in every step, which takes that many more steps everywhere.
inline double half_light(const Method& m, int limit) { return limit / 4.5 + (m.factor == 1 ? 0 : std::log(kNear) / std::log(std::fabs(1 - m.factor))); }

/// The colour of the root, darker the more steps it took; black when no root was reached in the end.
inline Rgb basin_colour(const Journey& j, int limit, double half) {
    if (j.root < 0 || (!j.arrived && j.steps >= limit)) return kNowhere;
    const Rgb c = kRootColours[static_cast<std::size_t>(j.root) % kRootColours.size()];
    const double t = j.steps / half, light = 1 / (1 + t * t);
    const auto mix = [&](std::uint8_t to, std::uint8_t from) { return static_cast<std::uint8_t>(std::lround(from + light * (to - from))); };
    return {mix(c.r, kNowhere.r), mix(c.g, kNowhere.g), mix(c.b, kNowhere.b)};
}

/// A colour of the OKLCH space, where equal lightness looks equally light for every hue. The hue is in radians.
inline Rgb oklch(double lightness, double chroma, double hue) {
    const double a = chroma * std::cos(hue), b = chroma * std::sin(hue);
    const auto cube = [](double x) { return x * x * x; };
    const double l = cube(lightness + 0.3963377774 * a + 0.2158037573 * b), m = cube(lightness - 0.1055613458 * a - 0.0638541728 * b), s = cube(lightness - 0.0894841775 * a - 1.2914855480 * b);
    const auto channel = [](double x) {
        x = std::clamp(x, 0.0, 1.0);
        return static_cast<std::uint8_t>(std::lround(255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * std::pow(x, 1 / 2.4) - 0.055)));
    };
    return {channel(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s), channel(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s), channel(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s)};
}

/// Domain colouring: the hue is the angle of f(z), and every ring from dark to light doubles its size, so roots are
/// dark and poles are light. `pixel` is the width of a pixel; rings thinner than a few pixels are left out.
inline Rgb function_colour(const Function& f, Complex z, double pixel) {
    const Complex v = value(f, z);
    const double size = std::norm(v);
    if (size == 0) return {0, 0, 0};
    if (!std::isfinite(size)) return {255, 255, 255};
    const double turns = 0.5 * std::log2(size), ring = turns - std::floor(turns);
    const double rings_per_pixel = std::abs(sums(f, z).first) * pixel / std::log(2.0), strength = std::clamp(1.5 - 6 * rings_per_pixel, 0.0, 1.0);
    return oklch(0.72 + 0.16 * turns / (6 + std::fabs(turns)) + 0.16 * strength * (ring - 0.5), 0.125, std::arg(v) + 0.5);
}

inline Rgb colour(const Scene& s, Complex z, double pixel) {
    const int steps = s.after < 0 ? s.limit : std::min(s.after, s.limit);
    switch (s.show) {
        case Show::Function: return function_colour(s.function, z, pixel);
        case Show::Cubics: return basin_colour(follow(cubic(z), {}, middle(z), steps), s.limit, half_light({}, s.limit));
        case Show::Basins: break;
    }
    return basin_colour(follow(s.function, s.method, z, steps), s.limit, half_light(s.method, s.limit));
}

class Picture {
public:
    Picture(Scene scene, View view, int width, int height)
        : scene_(std::move(scene)), view_(view), width_(width), height_(height), pixel_(2 * view.radius / std::min(width, height)), pixels_(static_cast<std::size_t>(width) * static_cast<std::size_t>(height)) {}

    int width() const { return width_; }
    int height() const { return height_; }
    const Rgb* row(int y) const { return &pixels_[static_cast<std::size_t>(y) * static_cast<std::size_t>(width_)]; }
    /// The point at a place in the picture, in pixels from its top left corner.
    Complex point(double x, double y) const { return view_.centre + pixel_ * Complex(x - 0.5 * width_, 0.5 * height_ - y); }

    /// One row from the top, with fine x fine points averaged in every pixel.
    void compute(int y, int fine) {
        for (int x = 0; x < width_; ++x) {
            int r = 0, g = 0, b = 0;
            for (int i = 0; i < fine; ++i)
                for (int j = 0; j < fine; ++j) {
                    const Rgb c = colour(scene_, point(x + (i + 0.5) / fine, y + (j + 0.5) / fine), pixel_);
                    r += c.r, g += c.g, b += c.b;
                }
            const int n = fine * fine;
            const auto mean = [n](int sum) { return static_cast<std::uint8_t>((sum + n / 2) / n); };
            pixels_[static_cast<std::size_t>(y) * static_cast<std::size_t>(width_) + static_cast<std::size_t>(x)] = {mean(r), mean(g), mean(b)};
        }
    }
    /// The whole picture on every core.
    void compute_all(int fine, unsigned threads = std::max(1U, std::thread::hardware_concurrency())) {
        std::atomic<int> next{0};
        std::vector<std::thread> pool;
        for (unsigned i = 0; i < threads; ++i)
            pool.emplace_back([&] {
                for (int y = next++; y < height_; y = next++) compute(y, fine);
            });
        for (std::thread& t : pool) t.join();
    }

private:
    Scene scene_;
    View view_;
    int width_, height_;
    double pixel_;
    std::vector<Rgb> pixels_;
};

/// Writes a 24-bit BMP image, which every system opens.
inline void write_bmp(std::ostream& out, const Picture& picture) {
    const std::uint32_t w = static_cast<std::uint32_t>(picture.width()), h = static_cast<std::uint32_t>(picture.height()), stride = (3 * w + 3) / 4 * 4;
    const auto number = [&](std::uint32_t v, int bytes) {
        for (int i = 0; i < bytes; ++i) out.put(static_cast<char>(v >> (8 * i) & 0xFF));
    };
    out.write("BM", 2);
    number(54 + stride * h, 4), number(0, 4), number(54, 4);
    number(40, 4), number(w, 4), number(h, 4), number(1, 2), number(24, 2), number(0, 4), number(stride * h, 4);
    number(2835, 4), number(2835, 4), number(0, 4), number(0, 4);
    for (int y = picture.height(); y-- > 0;) {  // a BMP starts with the bottom row
        for (const Rgb* c = picture.row(y); c != picture.row(y) + w; ++c) out.put(static_cast<char>(c->b)).put(static_cast<char>(c->g)).put(static_cast<char>(c->r));
        number(0, static_cast<int>(stride - 3 * w));
    }
}

/// How the starts in a square share out: for every root the part that reaches it and the average number of steps.
struct Share {
    double part = 0, steps = 0;
};
inline std::vector<Share> shares(const Function& f, const Method& m, View view, int limit, int side = 400) {
    std::vector<Share> out(f.roots.size());
    for (int y = 0; y < side; ++y)
        for (int x = 0; x < side; ++x) {
            const Journey j = follow(f, m, view.centre + view.radius * Complex((2.0 * x + 1) / side - 1, (2.0 * y + 1) / side - 1), limit);
            if (j.arrived) out[static_cast<std::size_t>(j.root)].part += 1, out[static_cast<std::size_t>(j.root)].steps += j.steps;
        }
    for (Share& s : out) {
        if (s.part > 0) s.steps /= s.part;
        s.part /= static_cast<double>(side) * side;
    }
    return out;
}

}  // namespace newton
