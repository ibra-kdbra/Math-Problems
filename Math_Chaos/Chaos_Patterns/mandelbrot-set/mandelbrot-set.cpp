// Mandelbrot set on the square [-2, 2] x [-2, 2], coloured by escape time, written as a binary PPM.
//   mandelbrot-set [--size SIDE] [--iterations N] [--out FILE]
// The original render is --size 2048 --iterations 2048.

#include <cstdio>
#include <string>
#include <vector>

#include "../common/options.h"
#include "../common/ppm.h"
#include "mandelbrot.h"

static const char USAGE[] =
    "usage: mandelbrot-set [--size SIDE] [--iterations N] [--out FILE]\n"
    "  --size        width and height of the square image in pixels (default 1024)\n"
    "  --iterations  iterations before a point counts as inside the set (default 2048)\n"
    "  --out         output file (default mandelbrot.ppm)\n";

int main(int argc, char** argv) {
    const chaos::Options options(argc, argv, {"size", "iterations", "out"}, USAGE);
    const int side = static_cast<int>(options.integer("size", 1024, 1, 100000));
    const unsigned max_iterations = static_cast<unsigned>(options.integer("iterations", 2048, 1, 100000000));
    const std::string out = options.text("out", "mandelbrot.ppm");

    // Row i, column j shows c = (-2 + 4j/side) + (-2 + 4i/side) i (the set is symmetric about the real axis)
    const double step = 4.0 / side;
    std::vector<unsigned char> rgb(static_cast<std::size_t>(side) * static_cast<std::size_t>(side) * 3, 0);
    for (int i = 0; i < side; ++i) {
        const float ci = static_cast<float>(-2.0 + i * step);
        for (int j = 0; j < side; ++j) {
            const float cr = static_cast<float>(-2.0 + j * step);
            const unsigned n = mandelbrot::iterations(cr, ci, max_iterations);
            unsigned char* pixel = &rgb[(static_cast<std::size_t>(i) * side + j) * 3];
            if (n == max_iterations) continue;  // inside the set: black
            // Outside: the green channel cycles with the escape time
            pixel[0] = 0;
            pixel[1] = static_cast<unsigned char>((n * 15 + 42) % 256);
            pixel[2] = 75;
        }
    }
    if (!chaos::write_ppm(out, side, side, rgb)) return 1;
    std::printf("wrote %s (%d x %d)\n", out.c_str(), side, side);
    return 0;
}
