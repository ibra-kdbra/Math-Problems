// Burning Ship fractal on the square [-2, 2] x [-2, 2] with smooth escape-time colouring, written as a
// binary PPM. Points that do not escape (the inside of the fractal) are black.
//   burning-ship [--size SIDE] [--iterations N] [--out FILE]

#include <array>
#include <cstdio>
#include <string>
#include <vector>

#include "../common/options.h"
#include "../common/ppm.h"
#include "burning_ship.h"

static const char USAGE[] =
    "usage: burning-ship [--size SIDE] [--iterations N] [--out FILE]\n"
    "  --size        width and height of the square image in pixels (default 800)\n"
    "  --iterations  iterations before a point counts as inside (default 1000)\n"
    "  --out         output file (default burning-ship.ppm)\n";

// Colour palette indexed by the escape time
static const std::array<std::array<unsigned char, 3>, 16> PALETTE = {{
    {66, 30, 15}, {25, 7, 26}, {9, 1, 47}, {4, 4, 73},
    {0, 7, 100}, {12, 44, 138}, {24, 82, 177}, {57, 125, 209},
    {134, 181, 229}, {211, 236, 248}, {241, 233, 191}, {248, 201, 95},
    {255, 170, 0}, {204, 128, 0}, {153, 87, 0}, {106, 52, 3},
}};

int main(int argc, char** argv) {
    const chaos::Options options(argc, argv, {"size", "iterations", "out"}, USAGE);
    const int side = static_cast<int>(options.integer("size", 800, 1, 100000));
    const int max_iterations = static_cast<int>(options.integer("iterations", 1000, 1, 100000000));
    const std::string out = options.text("out", "burning-ship.ppm");

    // Row y shows Im c = -2 + 4y/side, so the imaginary axis points down and the ship stands upright
    std::vector<unsigned char> rgb(static_cast<std::size_t>(side) * static_cast<std::size_t>(side) * 3, 0);
    for (int y = 0; y < side; ++y) {
        for (int x = 0; x < side; ++x) {
            const double real = static_cast<double>(x) / side * 4.0 - 2.0;
            const double imag = static_cast<double>(y) / side * 4.0 - 2.0;
            const double value = burning_ship::smooth_escape_time(real, imag, max_iterations);
            if (value >= max_iterations) continue;  // inside: black
            // Interpolate between two neighbouring palette colours with the fractional part
            const int whole = static_cast<int>(value);
            const double t = value - whole;
            const auto& from = PALETTE[static_cast<std::size_t>(whole) % PALETTE.size()];
            const auto& to = PALETTE[static_cast<std::size_t>(whole + 1) % PALETTE.size()];
            unsigned char* pixel = &rgb[(static_cast<std::size_t>(y) * side + x) * 3];
            for (int k = 0; k < 3; ++k) pixel[k] = static_cast<unsigned char>(from[k] * (1 - t) + to[k] * t);
        }
    }
    if (!chaos::write_ppm(out, side, side, rgb)) return 1;
    std::printf("wrote %s (%d x %d)\n", out.c_str(), side, side);
    return 0;
}
