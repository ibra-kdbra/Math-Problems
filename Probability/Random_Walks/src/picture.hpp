// A picture of one long walk, coloured by time.
#pragma once

#include "walks.hpp"

#include <array>
#include <cstdint>
#include <ostream>
#include <vector>

namespace walks {

struct Rgb {
    std::uint8_t r = 0, g = 0, b = 0;
    bool operator==(const Rgb& c) const { return r == c.r && g == c.g && b == c.b; }
};
inline constexpr Rgb kPaper{15, 16, 19};

/// Colour of a moment between 0 (the start) and 1 (the end): blue, violet, red, orange, yellow.
inline Rgb moment_colour(double t) {
    static constexpr std::array<std::array<double, 3>, 5> stops{{{54, 105, 235}, {140, 84, 224}, {226, 70, 118}, {250, 140, 60}, {252, 222, 110}}};
    const double at = std::clamp(t, 0.0, 1.0) * (stops.size() - 1);
    const std::size_t k = std::min(static_cast<std::size_t>(at), stops.size() - 2);
    const double f = at - static_cast<double>(k);
    const auto mix = [&](std::size_t c) { return static_cast<std::uint8_t>(std::lround(stops[k][c] + f * (stops[k + 1][c] - stops[k][c]))); };
    return {mix(0), mix(1), mix(2)};
}

struct Picture {
    int width = 0, height = 0;
    std::vector<Rgb> pixels;
    const Rgb& at(int x, int y) const { return pixels[static_cast<std::size_t>(y) * static_cast<std::size_t>(width) + static_cast<std::size_t>(x)]; }
};

/// One walker's whole way, scaled to fill the picture. Later parts lie on top of earlier ones.
inline Picture long_walk(Step kind, int steps, int width, int height, std::uint32_t seed) {
    constexpr int kFine = 3, kPen = 2;  // points per pixel in each direction, and points that the pen is wide
    const int w = kFine * width, h = kFine * height;
    double left = 0, right = 0, bottom = 0, top = 0;
    for (Crowd walker(kind, 1, seed); walker.steps() < steps;) {
        walker.step();
        left = std::min(left, walker.x(0)), right = std::max(right, walker.x(0));
        bottom = std::min(bottom, walker.y(0)), top = std::max(top, walker.y(0));
    }
    const double scale = 0.9 * std::min(w / std::max(right - left, 1.0), h / std::max(top - bottom, 1.0));
    const auto to_x = [&](double x) { return w / 2.0 + scale * (x - (left + right) / 2); };
    const auto to_y = [&](double y) { return h / 2.0 - scale * (y - (bottom + top) / 2); };
    std::vector<Rgb> points(static_cast<std::size_t>(w) * static_cast<std::size_t>(h), kPaper);
    double px = to_x(0), py = to_y(0);
    for (Crowd walker(kind, 1, seed); walker.steps() < steps;) {
        walker.step();
        const double x = to_x(walker.x(0)), y = to_y(walker.y(0));
        const Rgb colour = moment_colour(static_cast<double>(walker.steps()) / steps);
        const int parts = std::max(1, static_cast<int>(std::ceil(std::max(std::abs(x - px), std::abs(y - py)))));
        for (int i = 1; i <= parts; ++i) {
            const int cx = static_cast<int>(px + (x - px) * i / parts), cy = static_cast<int>(py + (y - py) * i / parts);
            for (int j = 0; j < kPen; ++j)
                for (int k = 0; k < kPen; ++k) points[static_cast<std::size_t>(cy + j) * static_cast<std::size_t>(w) + static_cast<std::size_t>(cx + k)] = colour;
        }
        px = x, py = y;
    }
    Picture picture{width, height, {}};
    for (int y = 0; y < height; ++y)
        for (int x = 0; x < width; ++x) {
            int r = 0, g = 0, b = 0;
            for (int j = 0; j < kFine; ++j)
                for (int i = 0; i < kFine; ++i) {
                    const Rgb& c = points[static_cast<std::size_t>(kFine * y + j) * static_cast<std::size_t>(w) + static_cast<std::size_t>(kFine * x + i)];
                    r += c.r, g += c.g, b += c.b;
                }
            const auto part = [](int sum) { return static_cast<std::uint8_t>(sum / (kFine * kFine)); };
            picture.pixels.push_back({part(r), part(g), part(b)});
        }
    return picture;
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

}  // namespace walks
