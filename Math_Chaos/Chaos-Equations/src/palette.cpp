#include "palette.hpp"

#include <cmath>

namespace chaos {

namespace {

std::uint8_t channel(double x)
{
    return static_cast<std::uint8_t>(std::lround(255.0 * x));
}

}  // namespace

Rgb hsvToRgb(double hue, double saturation, double value)
{
    const double turns = hue - std::floor(hue);
    const double h6 = turns * 6.0;
    const double sector = std::floor(h6);
    const double f = h6 - sector;  // position inside the sector
    const double p = value * (1.0 - saturation);
    const double q = value * (1.0 - saturation * f);
    const double r = value * (1.0 - saturation * (1.0 - f));
    switch (static_cast<int>(sector) % 6) {
    case 0: return {channel(value), channel(r), channel(p)};
    case 1: return {channel(q), channel(value), channel(p)};
    case 2: return {channel(p), channel(value), channel(r)};
    case 3: return {channel(p), channel(q), channel(value)};
    case 4: return {channel(r), channel(p), channel(value)};
    default: return {channel(value), channel(p), channel(q)};
    }
}

std::vector<Rgb> iteratePalette(std::size_t count, double offset)
{
    const double goldenConjugate = (std::sqrt(5.0) - 1.0) / 2.0;
    std::vector<Rgb> colours;
    colours.reserve(count);
    for (std::size_t i = 0; i < count; ++i)
        colours.push_back(hsvToRgb(offset + goldenConjugate * static_cast<double>(i), 0.75, 1.0));
    return colours;
}

}  // namespace chaos
