// Colour schemes: from an escape sample to RGB, and the supersampling average.
#pragma once

#include "fractal.hpp"

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <initializer_list>
#include <string_view>

namespace mandel {

struct Rgb {
    std::uint8_t r = 0;
    std::uint8_t g = 0;
    std::uint8_t b = 0;

    friend bool operator==(const Rgb& a, const Rgb& b) { return a.r == b.r && a.g == b.g && a.b == b.b; }
};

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

enum class Colouring : std::uint8_t {
    bands,   // hue = escape count mod 360 degrees: one degree per step, visible bands
    smooth,  // the same with the continuous count: no bands
    rainbow, // continuous count, hue turning 8 degrees per step
    fire,
    ice,
    grey,
};

inline constexpr std::array<Colouring, 6> all_colourings{ Colouring::bands, Colouring::smooth, Colouring::rainbow,
                                                          Colouring::fire,  Colouring::ice,    Colouring::grey };

inline std::string_view name_of(const Colouring colouring)
{
    switch (colouring) {
    case Colouring::bands:
        return "bands";
    case Colouring::smooth:
        return "smooth";
    case Colouring::rainbow:
        return "rainbow";
    case Colouring::fire:
        return "fire";
    case Colouring::ice:
        return "ice";
    case Colouring::grey:
        return "grey";
    }
    return "?";
}

inline bool uses_smooth_count(const Colouring colouring)
{
    return colouring != Colouring::bands;
}

inline Colouring next_colouring(const Colouring current, const int direction = 1)
{
    const auto count = static_cast<int>(all_colourings.size());
    return all_colourings[static_cast<std::size_t>((static_cast<int>(current) + direction + count) % count)];
}

namespace detail {

struct Stop {
    double r, g, b;
};

// Linear interpolation through the stops at t in [0, 1].
inline Rgb gradient(const std::initializer_list<Stop> stops, const double t)
{
    const std::size_t last = stops.size() - 1;
    const double scaled = std::clamp(t, 0.0, 1.0) * static_cast<double>(last);
    const std::size_t i = std::min(last - 1, static_cast<std::size_t>(scaled));
    const double f = scaled - static_cast<double>(i);
    const Stop a = *(stops.begin() + static_cast<std::ptrdiff_t>(i));
    const Stop b = *(stops.begin() + static_cast<std::ptrdiff_t>(i + 1));
    const auto mix = [&](const double p, const double q) { return (p + (q - p) * f) / 255.0; };
    return { to_byte(mix(a.r, b.r)), to_byte(mix(a.g, b.g)), to_byte(mix(a.b, b.b)) };
}

// Position within one turn of a cyclic palette, in [0, 1).
inline double turn(const double value, const double period)
{
    const double t = std::fmod(value / period, 1.0);
    return t < 0 ? t + 1 : t;
}

} // namespace detail

// Colour of a sample. Members of the set (count reaches the limit) are black in every scheme.
inline Rgb shade(const Colouring colouring, const Sample& sample, const int limit)
{
    if (sample.count >= limit)
        return {};
    const double nu = std::max(0.0, sample.smooth);
    switch (colouring) {
    case Colouring::bands:
        return hsv_to_rgb(static_cast<double>(sample.count % 360), 0.8, 1.0);
    case Colouring::smooth:
        return hsv_to_rgb(std::fmod(nu, 360.0), 0.8, 1.0);
    case Colouring::rainbow:
        return hsv_to_rgb(nu * 8.0, 0.85, 1.0);
    case Colouring::fire:
        return detail::gradient({ { 0, 0, 0 },
                                  { 128, 0, 0 },
                                  { 255, 80, 0 },
                                  { 255, 220, 40 },
                                  { 255, 255, 255 },
                                  { 255, 160, 40 },
                                  { 150, 20, 0 },
                                  { 0, 0, 0 } },
                                detail::turn(nu, 64));
    case Colouring::ice:
        return detail::gradient({ { 2, 6, 40 },
                                  { 10, 60, 160 },
                                  { 60, 170, 230 },
                                  { 230, 250, 255 },
                                  { 60, 170, 230 },
                                  { 10, 60, 160 },
                                  { 2, 6, 40 } },
                                detail::turn(nu, 64));
    case Colouring::grey:
        return detail::gradient({ { 0, 0, 0 }, { 255, 255, 255 }, { 0, 0, 0 } }, detail::turn(nu, 32));
    }
    return {};
}

} // namespace mandel
