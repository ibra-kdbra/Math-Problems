// Colours of the iterates: iterate i of every orbit gets the same colour, so each colour traces the
// path of one iterate as t changes.
#pragma once

#include <cstddef>
#include <cstdint>
#include <vector>

namespace chaos {

struct Rgb {
    std::uint8_t r;
    std::uint8_t g;
    std::uint8_t b;

    bool operator==(const Rgb& o) const { return r == o.r && g == o.g && b == o.b; }
};

// hue in turns (any real number; only its fractional part matters), saturation and value in [0, 1]
Rgb hsvToRgb(double hue, double saturation, double value);

// `count` colours whose hues advance by the golden ratio conjugate 0.618... turns from `offset`:
// consecutive iterates get clearly different hues and no two hues ever coincide.
std::vector<Rgb> iteratePalette(std::size_t count, double offset);

}  // namespace chaos
