// HSV to RGB conversion and the iterate colours.

#include "check.hpp"
#include "palette.hpp"

#include <cmath>
#include <set>
#include <string>
#include <tuple>

using chaos::Rgb;
using testing::check;

namespace {

std::string show(Rgb c)
{
    return "(" + std::to_string(c.r) + ", " + std::to_string(c.g) + ", " + std::to_string(c.b) + ")";
}

void primaries()
{
    const std::tuple<double, Rgb, const char*> cases[] = {
        {0.0, {255, 0, 0}, "red"},          {1.0 / 6, {255, 255, 0}, "yellow"}, {1.0 / 3, {0, 255, 0}, "green"},
        {0.5, {0, 255, 255}, "cyan"},       {2.0 / 3, {0, 0, 255}, "blue"},     {5.0 / 6, {255, 0, 255}, "magenta"},
        {1.0, {255, 0, 0}, "red again"},    {-0.5, {0, 255, 255}, "cyan from a negative hue"},
        {1.0 / 12, {255, 128, 0}, "orange"},
    };
    for (const auto& [hue, expected, name] : cases) {
        const Rgb got = chaos::hsvToRgb(hue, 1.0, 1.0);
        check(got == expected, std::string(name) + ": got " + show(got));
    }
    check(chaos::hsvToRgb(0.37, 0.0, 0.5) == Rgb{128, 128, 128}, "zero saturation gives grey");
    check(chaos::hsvToRgb(0.37, 0.8, 0.0) == Rgb{0, 0, 0}, "zero value gives black");
}

void palette()
{
    const auto colours = chaos::iteratePalette(800, 0.25);
    check(colours.size() == 800, "one colour per iterate");
    check(chaos::iteratePalette(800, 0.25) == colours, "the palette depends only on its offset");
    check(colours[0] == chaos::hsvToRgb(0.25, 0.75, 1.0), "the first colour has the offset hue");

    // Hues i * 0.618... (mod 1) never coincide; in 8-bit colours almost all of them stay distinct.
    std::set<std::tuple<int, int, int>> distinct;
    for (const Rgb& c : colours)
        distinct.insert({c.r, c.g, c.b});
    check(distinct.size() > 700, "at least 700 different colours among 800 iterates (" + std::to_string(distinct.size()) + ")");

    // Neighbouring iterates differ in hue by 0.382 turns: always clearly different colours.
    bool contrast = true;
    for (std::size_t i = 1; i < colours.size(); ++i) {
        const int d = std::abs(colours[i].r - colours[i - 1].r) + std::abs(colours[i].g - colours[i - 1].g) +
                      std::abs(colours[i].b - colours[i - 1].b);
        contrast = contrast && d > 150;
    }
    check(contrast, "consecutive iterates have clearly different colours");
}

}  // namespace

int main()
{
    primaries();
    palette();
    return testing::report("palette_test");
}
