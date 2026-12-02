// bench.cpp - nanoseconds per sample of the noise functions (best of several runs).
//
//   make bench && ./bench
//
// SPDX-License-Identifier: MIT

#include <algorithm>
#include <ctime>
#include <cstdio>
#include <vector>

#include "perlin_noise.hpp"

namespace {

constexpr int kSamples = 1 << 20;
constexpr int kRuns = 9;

// Runs `body` (which returns a value that depends on every sample, so that the loop cannot be
// optimised away) several times and returns the fastest time per sample in nanoseconds.
template <class Body>
double ns_per_sample(Body&& body) {
    double best = 1e300;
    volatile double sink = 0;
    for (int run = 0; run < kRuns; ++run) {
        // Process CPU time: less sensitive to other programs sharing the machine than wall time.
        const std::clock_t start = std::clock();
        sink = body();
        const double elapsed = 1e9 * static_cast<double>(std::clock() - start) / CLOCKS_PER_SEC;
        best = std::min(best, elapsed);
    }
    (void)sink;
    return best / kSamples;
}

template <class Real>
void run(const char* label) {
    const gnoise::Perlin<Real> perlin{12345u};
    const gnoise::Octaves eight{8};
    const Real step = Real(0.0137);
    auto px = [&](int i) { return static_cast<Real>(i & 1023) * step; };
    auto py = [&](int i) { return static_cast<Real>(i >> 10) * step; };

    const double n1 = ns_per_sample([&] { Real s = 0; for (int i = 0; i < kSamples; ++i) s += perlin.noise(Real(i) * step); return double(s); });
    const double n2 = ns_per_sample([&] { Real s = 0; for (int i = 0; i < kSamples; ++i) s += perlin.noise(px(i), py(i)); return double(s); });
    const double n3 = ns_per_sample([&] { Real s = 0; for (int i = 0; i < kSamples; ++i) s += perlin.noise(px(i), py(i), Real(0.3)); return double(s); });
    const double f2 = ns_per_sample([&] { Real s = 0; for (int i = 0; i < kSamples; ++i) s += perlin.fbm(px(i), py(i), eight); return double(s); });
    std::vector<Real> grid(kSamples);
    const double g2 = ns_per_sample([&] {
        perlin.fbm_grid(grid.data(), 1024, 1024, Real(0), Real(0), step, step, eight);
        Real s = 0;
        for (const Real v : grid) s += v;
        return double(s);
    });
    std::printf("%-7s noise1D %6.2f  noise2D %6.2f  noise3D %6.2f  fbm2D(8 octaves) %7.2f  fbm_grid(8 octaves) %7.2f  ns/sample\n",
                label, n1, n2, n3, f2, g2);
}

} // namespace

int main() {
    run<double>("double");
    run<float>("float");
    return 0;
}
