// Barnsley fern drawn with the chaos game, written as a binary PPM.
//   barnsley-fern [--size HEIGHT] [--iterations N] [--seed S] [--out FILE]
// The original full-size render is --size 10000 --iterations 500000000 (a 4839 x 10000 image, 145 MB).

#include <cmath>
#include <cstdint>
#include <cstdio>
#include <random>
#include <string>
#include <vector>

#include "../common/options.h"
#include "../common/ppm.h"
#include "fern.h"

static const char USAGE[] =
    "usage: barnsley-fern [--size HEIGHT] [--iterations N] [--seed S] [--out FILE]\n"
    "  --size        image height in pixels; the width follows the fern's proportions (default 1000)\n"
    "  --iterations  number of chaos-game steps (default 2000000)\n"
    "  --seed        seed of the random number generator (default 1)\n"
    "  --out         output file (default fern.ppm)\n";

int main(int argc, char** argv) {
    const chaos::Options options(argc, argv, {"size", "iterations", "seed", "out"}, USAGE);
    const int height = static_cast<int>(options.integer("size", 1000, 2, 100000));
    const long long iterations = options.integer("iterations", 2000000, 0, 1000000000000LL);
    const long long seed = options.integer("seed", 1, 0, 0x7fffffffffffffffLL);
    const std::string out = options.text("out", "fern.ppm");

    // One scale for both axes keeps the fern's proportions (width / height ~ 0.48)
    const double scale = (height - 1) / (fern::MAX_Y - fern::MIN_Y);  // pixels per unit
    const int width = static_cast<int>(std::ceil((fern::MAX_X - fern::MIN_X) * scale)) + 1;
    std::vector<unsigned char> hit(static_cast<std::size_t>(width) * static_cast<std::size_t>(height), 0);

    auto plot = [&](const fern::Point& p) {
        const long x = std::lround((p.x - fern::MIN_X) * scale);                   // left edge -> column 0
        const long y = height - 1 - std::lround((p.y - fern::MIN_Y) * scale);      // row 0 is the top
        if (x >= 0 && x < width && y >= 0 && y < height) hit[static_cast<std::size_t>(y) * width + x] = 1;
    };

    std::mt19937_64 generator(static_cast<std::uint64_t>(seed));
    std::uniform_int_distribution<int> percent(0, 99);
    fern::Point point;
    plot(point);
    for (long long i = 0; i < iterations; ++i) {
        point = fern::step(point, percent(generator));
        plot(point);
    }

    // Dark green fern on black
    std::vector<unsigned char> rgb(hit.size() * 3, 0);
    for (std::size_t i = 0; i < hit.size(); ++i) {
        if (hit[i]) {
            rgb[3 * i + 1] = 153;
            rgb[3 * i + 2] = 76;
        }
    }
    if (!chaos::write_ppm(out, width, height, rgb)) return 1;
    std::printf("wrote %s (%d x %d)\n", out.c_str(), width, height);
    return 0;
}
