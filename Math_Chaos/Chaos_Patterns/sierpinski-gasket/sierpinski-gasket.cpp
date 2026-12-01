// Sierpinski triangle drawn with the chaos game (random jumps halfway towards a corner), written as a
// binary PPM.
//   sierpinski-gasket [--size SIDE] [--iterations N] [--seed S] [--out FILE]
// The original full-size render is --size 10000 --iterations 500000000 (300 MB).

#include <cstdint>
#include <cstdio>
#include <random>
#include <string>
#include <vector>

#include "../common/options.h"
#include "../common/ppm.h"
#include "sierpinski.h"

static const char USAGE[] =
    "usage: sierpinski-gasket [--size SIDE] [--iterations N] [--seed S] [--out FILE]\n"
    "  --size        width and height of the square image in pixels (default 1000)\n"
    "  --iterations  number of chaos-game steps (default 2000000)\n"
    "  --seed        seed of the random number generator (default 1)\n"
    "  --out         output file (default gasket.ppm)\n";

int main(int argc, char** argv) {
    const chaos::Options options(argc, argv, {"size", "iterations", "seed", "out"}, USAGE);
    const int side = static_cast<int>(options.integer("size", 1000, 3, 100000));
    const long long iterations = options.integer("iterations", 2000000, 0, 1000000000000LL);
    const long long seed = options.integer("seed", 1, 0, 0x7fffffffffffffffLL);
    const std::string out = options.text("out", "gasket.ppm");

    std::vector<unsigned char> hit(static_cast<std::size_t>(side) * static_cast<std::size_t>(side), 0);
    // Row 0 is the top of the image; points outside the canvas are ignored
    auto plot = [&](const sierpinski::Point& p) {
        const long long row = side - 1 - p.y;
        if (row < 0 || row >= side || p.x < 0 || p.x >= side) return;
        hit[static_cast<std::size_t>(row) * side + static_cast<std::size_t>(p.x)] = 1;
    };

    const std::array<sierpinski::Point, 3> corners = sierpinski::corners(side);
    std::mt19937_64 generator(static_cast<std::uint64_t>(seed));
    std::uniform_int_distribution<int> pick(0, 2);
    for (const sierpinski::Point& corner : corners) plot(corner);
    sierpinski::Point point = corners[static_cast<std::size_t>(pick(generator))];
    for (long long i = 0; i < iterations; ++i) {
        point = sierpinski::step(point, corners[static_cast<std::size_t>(pick(generator))]);
        plot(point);
    }

    // Colour gradient across the image; 64-bit arithmetic avoids overflowing column * row * 255
    std::vector<unsigned char> rgb(hit.size() * 3, 0);
    for (long long i = 0; i < side; ++i) {
        for (long long j = 0; j < side; ++j) {
            const std::size_t index = static_cast<std::size_t>(i * side + j);
            if (!hit[index]) continue;
            rgb[3 * index] = static_cast<unsigned char>(j * 255 / side);
            rgb[3 * index + 1] = static_cast<unsigned char>(i * 255 / side);
            rgb[3 * index + 2] = static_cast<unsigned char>(j * i * 255 / (static_cast<long long>(side) * side));
        }
    }
    if (!chaos::write_ppm(out, side, side, rgb)) return 1;
    std::printf("wrote %s (%d x %d)\n", out.c_str(), side, side);
    return 0;
}
