// test.cpp - property and regression tests for perlin_noise.hpp and the example image.
//
//   ./perlin_test              library tests
//   ./perlin_test FILE.bmp     also checks that FILE.bmp is the image written by
//                              `./example 8 8 12345` (what `make test` does)
//
// SPDX-License-Identifier: MIT

#include <algorithm>
#include <cctype>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <fstream>
#include <iterator>
#include <random>
#include <string>
#include <vector>

#include "noise_image.hpp"
#include "perlin_noise.hpp"

namespace {

int g_checks = 0;
int g_failures = 0;

void check(bool ok, const char* what, int line) {
    ++g_checks;
    if (!ok) {
        ++g_failures;
        std::fprintf(stderr, "test.cpp:%d: FAILED: %s\n", line, what);
    }
}
#define CHECK(cond) check((cond), #cond, __LINE__)

bool near(double a, double b, double tol) { return std::fabs(a - b) <= tol; }

using gnoise::Octaves;
using gnoise::Permutation;
using gnoise::PerlinD;

// ---------------------------------------------------------------------------------------------
// An independent, deliberately plain transcription of the 2002 Improved Noise algorithm: a
// doubled 512-entry table, the bit-trick gradient selection and explicit trilinear blending.
// The library's 3D noise must agree with it for any permutation.
struct ReferenceNoise3 {
    int p[512];

    explicit ReferenceNoise3(const Permutation& perm) {
        for (int i = 0; i < 512; ++i) p[i] = perm[static_cast<std::size_t>(i & 255)];
    }
    static double fade(double t) { return t * t * t * (t * (t * 6 - 15) + 10); }
    static double lerp(double t, double a, double b) { return a + t * (b - a); }
    static double grad(int hash, double x, double y, double z) {
        const int h = hash & 15;
        const double u = h < 8 ? x : y;
        const double v = h < 4 ? y : (h == 12 || h == 14 ? x : z);
        return ((h & 1) == 0 ? u : -u) + ((h & 2) == 0 ? v : -v);
    }
    double operator()(double x, double y, double z) const {
        const int X = static_cast<int>(std::floor(x)) & 255;
        const int Y = static_cast<int>(std::floor(y)) & 255;
        const int Z = static_cast<int>(std::floor(z)) & 255;
        x -= std::floor(x);
        y -= std::floor(y);
        z -= std::floor(z);
        const double u = fade(x), v = fade(y), w = fade(z);
        const int A = p[X] + Y, AA = p[A] + Z, AB = p[A + 1] + Z;
        const int B = p[X + 1] + Y, BA = p[B] + Z, BB = p[B + 1] + Z;
        return lerp(w,
                    lerp(v, lerp(u, grad(p[AA], x, y, z), grad(p[BA], x - 1, y, z)),
                         lerp(u, grad(p[AB], x, y - 1, z), grad(p[BB], x - 1, y - 1, z))),
                    lerp(v, lerp(u, grad(p[AA + 1], x, y, z - 1), grad(p[BA + 1], x - 1, y, z - 1)),
                         lerp(u, grad(p[AB + 1], x, y - 1, z - 1), grad(p[BB + 1], x - 1, y - 1, z - 1))));
    }
};

void test_reference_values() {
    const PerlinD reference; // default: the published permutation
    CHECK(near(reference.noise(3.14, 42.0, 7.0), 0.136919958784, 1e-12));
    CHECK(near(reference.noise(0.5, 0.5, 0.5), -0.25, 1e-15));
    CHECK(reference.permutation()[0] == 151 && reference.permutation()[255] == 180);
}

void test_against_reference_algorithm() {
    std::mt19937 rng{2002u};
    std::uniform_real_distribution<double> coord{-300.0, 300.0};
    double worst = 0;
    for (int trial = 0; trial < 20; ++trial) {
        const PerlinD perlin{rng};
        const ReferenceNoise3 ref{perlin.permutation()};
        for (int k = 0; k < 5000; ++k) {
            const double x = coord(rng), y = coord(rng), z = coord(rng);
            worst = std::max(worst, std::fabs(perlin.noise(x, y, z) - ref(x, y, z)));
        }
    }
    std::printf("largest difference from the reference algorithm: %.3g\n", worst);
    CHECK(worst < 1e-12);
}

void test_lattice_zeros() {
    const PerlinD perlin{12345u};
    bool all_zero = true;
    for (int i = -4; i <= 4; ++i) {
        for (int j = -3; j <= 3; ++j) {
            all_zero = all_zero && perlin.noise(double(i)) == 0.0;
            all_zero = all_zero && perlin.noise(double(i), double(j)) == 0.0;
            all_zero = all_zero && perlin.noise(double(i), double(j), double(7 - i)) == 0.0;
            // With lacunarity 2 every octave's lattice contains the integers, so fBm vanishes too.
            all_zero = all_zero && perlin.fbm(double(i), double(j), Octaves{6}) == 0.0;
        }
    }
    CHECK(all_zero);
    CHECK(perlin.noise(255.0, 256.0, 1000.0) == 0.0);
    CHECK(perlin.noise(-1e6, 3e6) == 0.0);
    CHECK(perlin.noise(0.5, 0.25, 0.75) != 0.0);
    CHECK(perlin.noise(0.5, 0.25) != 0.0);
    CHECK(perlin.noise(0.5) != 0.0);
}

void test_ranges() {
    const PerlinD perlin{2024u};
    std::mt19937 rng{7u};
    std::uniform_real_distribution<double> coord{-100.0, 100.0};
    const Octaves six{6};
    const double amplitude = PerlinD::total_amplitude(six); // 1 + 1/2 + ... + 1/32
    double max1 = 0, max2 = 0, max3 = 0, max_norm = 0, max_turb = 0, min_turb = 1e9;
    bool unit_ok = true;
    for (int k = 0; k < 100000; ++k) {
        const double x = coord(rng), y = coord(rng), z = coord(rng);
        max1 = std::max(max1, std::fabs(perlin.noise(x)));
        max2 = std::max(max2, std::fabs(perlin.noise(x, y)));
        max3 = std::max(max3, std::fabs(perlin.noise(x, y, z)));
        max_norm = std::max(max_norm, std::fabs(perlin.fbm_normalized(x, y, six)));
        const double t = perlin.turbulence(x, y, z, six);
        max_turb = std::max(max_turb, t);
        min_turb = std::min(min_turb, t);
        for (const double v : {PerlinD::to_unit(perlin.noise(x, y, z)), PerlinD::to_unit(perlin.fbm(x, y, z, six))}) {
            unit_ok = unit_ok && 0.0 <= v && v <= 1.0;
        }
    }
    std::printf("largest |noise| seen: 1D %.4f, 2D %.4f, 3D %.4f\n", max1, max2, max3);
    CHECK(max1 <= 1.0 && max2 <= 1.0 && max3 <= 1.0364);
    CHECK(max1 > 0.5 && max2 > 0.5 && max3 > 0.5); // the noise actually uses its range
    CHECK(max_norm <= 1.0);
    CHECK(min_turb >= 0.0 && max_turb <= 1.0364 * amplitude);
    CHECK(unit_ok);
    CHECK(near(amplitude, 1.96875, 1e-15));
    CHECK(PerlinD::total_amplitude(Octaves{0}) == 1.0);
    CHECK(perlin.fbm(0.3, 0.7, Octaves{0}) == 0.0);
    CHECK(PerlinD::to_unit(-3.0) == 0.0 && PerlinD::to_unit(0.0) == 0.5 && PerlinD::to_unit(2.0) == 1.0);
}

// The documented bounds are attained: with a slope of +2 at 0 and -2 at 1 the 1D noise is
// exactly 1 at x = 1/2.
void test_extreme_value() {
    Permutation p{};
    for (int i = 0; i < 256; ++i) p[static_cast<std::size_t>(i)] = static_cast<std::uint8_t>(i);
    std::swap(p[0], p[15]); // hash(0) = 15: slope (2 * 15 - 15) / 7.5 = +2
    std::swap(p[1], p[16]); // hash(1) = 16: 16 & 15 = 0, slope -15 / 7.5 = -2
    PerlinD perlin;
    CHECK(perlin.set_permutation(p));
    CHECK(near(perlin.noise(0.5), 1.0, 1e-15));
}

// Smoothness: in 1D the derivative at a lattice point equals that point's slope (the fade curve
// has s(0) = s'(0) = 0), and the one-sided difference quotients agree on both sides of every
// cell boundary in every dimension.
void test_smoothness() {
    const PerlinD perlin{99u};
    const auto& table = perlin.permutation();
    const double h = 1e-6;
    bool slopes_ok = true;
    for (int i = 0; i < 256; ++i) {
        const double expected = (2.0 * (table[static_cast<std::size_t>(i)] & 15) - 15.0) / 7.5;
        const double measured = (perlin.noise(i + h) - perlin.noise(i - h)) / (2 * h);
        slopes_ok = slopes_ok && near(measured, expected, 1e-6);
    }
    CHECK(slopes_ok);

    std::mt19937 rng{5u};
    std::uniform_real_distribution<double> frac{0.0, 1.0};
    double worst = 0;
    for (int k = 0; k < 2000; ++k) {
        const double x = std::floor(frac(rng) * 50.0), y = frac(rng) * 50.0, z = frac(rng) * 50.0;
        const double right = (perlin.noise(x + h, y, z) - perlin.noise(x, y, z)) / h;
        const double left = (perlin.noise(x, y, z) - perlin.noise(x - h, y, z)) / h;
        const double right2 = (perlin.noise(x + h, y) - perlin.noise(x, y)) / h;
        const double left2 = (perlin.noise(x, y) - perlin.noise(x - h, y)) / h;
        worst = std::max({worst, std::fabs(right - left), std::fabs(right2 - left2)});
    }
    CHECK(worst < 1e-4);
}

// The lattice repeats every 256 cells along each axis.
void test_period() {
    const PerlinD perlin{31337u};
    std::mt19937 rng{11u};
    std::uniform_real_distribution<double> coord{0.0, 64.0};
    double worst = 0;
    for (int k = 0; k < 1000; ++k) {
        const double x = coord(rng), y = coord(rng), z = coord(rng);
        worst = std::max(worst, std::fabs(perlin.noise(x) - perlin.noise(x + 256.0)));
        worst = std::max(worst, std::fabs(perlin.noise(x, y) - perlin.noise(x - 256.0, y + 512.0)));
        worst = std::max(worst, std::fabs(perlin.noise(x, y, z) - perlin.noise(x, y, z + 256.0)));
    }
    CHECK(worst < 1e-10);
    // Huge and non-finite inputs are handled without undefined behaviour.
    CHECK(std::isfinite(perlin.noise(1e300, -1e300, 3.5e18)));
    CHECK(std::isnan(perlin.noise(std::nan(""), 0.5)));
}

void test_seeding_and_state() {
    PerlinD a{std::mt19937{67890u}};
    PerlinD b;
    CHECK(PerlinD::is_permutation(a.permutation()));
    CHECK(a != b);
    CHECK(b.set_permutation(a.permutation()));
    CHECK(a == b);
    CHECK(a.fbm(0.1, 0.2, 0.3, Octaves{4}) == b.fbm(0.1, 0.2, 0.3, Octaves{4}));

    // set_seed(s) is a shuffle driven by std::mt19937 seeded with s.
    a.set_seed(12345u);
    b.shuffle(std::mt19937{12345u});
    CHECK(a == b && a == PerlinD{12345u});
    CHECK(PerlinD{12345u} != PerlinD{12346u});
    CHECK(PerlinD{12345u}.noise(0.1, 0.2, 0.3) != PerlinD{12346u}.noise(0.1, 0.2, 0.3));

    // Hex round trip and validation.
    const std::string hex = a.to_hex();
    CHECK(hex.size() == 512);
    const auto restored = PerlinD::from_hex(hex);
    CHECK(restored.has_value() && *restored == a);
    std::string upper = hex;
    std::transform(upper.begin(), upper.end(), upper.begin(), [](char c) { return static_cast<char>(std::toupper(c)); });
    CHECK(PerlinD::from_hex(upper).has_value());
    CHECK(!PerlinD::from_hex(hex.substr(2)).has_value());
    std::string duplicate = hex;
    duplicate[0] = hex[2];
    duplicate[1] = hex[3]; // two equal entries: not a permutation
    CHECK(!PerlinD::from_hex(duplicate).has_value());
    std::string junk = hex;
    junk[100] = 'g';
    CHECK(!PerlinD::from_hex(junk).has_value());

    Permutation bad{}; // all zeros
    PerlinD c{7u};
    const PerlinD before = c;
    CHECK(!c.set_permutation(bad) && c == before);

    // The shuffle is unbiased: over many seeds the first entry is uniform on 0..255
    // (chi-square with 255 degrees of freedom; mean 255, standard deviation about 22.6).
    std::vector<int> counts(256, 0);
    const int seeds = 256 * 100;
    for (int s = 0; s < seeds; ++s) ++counts[PerlinD{static_cast<std::uint32_t>(s)}.permutation()[0]];
    double chi2 = 0;
    for (const int n : counts) chi2 += (n - 100.0) * (n - 100.0) / 100.0;
    std::printf("chi-square of the first table entry over %d seeds: %.1f\n", seeds, chi2);
    CHECK(chi2 < 380.0);
}

void test_float_instantiation() {
    const gnoise::PerlinF f{123u};
    const PerlinD d{123u};
    CHECK(f.permutation() == d.permutation());
    CHECK(std::fabs(double(f.noise(1.3f, 2.6f, -0.4f)) - d.noise(1.3, 2.6, -0.4)) < 1e-5);
    CHECK(std::fabs(double(f.fbm(1.3f, 2.6f)) - d.fbm(1.3, 2.6)) < 1e-5);
}

// Regression values: a seed must give these numbers on every platform and compiler (std::mt19937
// and the shuffle are fully specified). Changing the shuffle, the hash or a gradient set breaks them.
constexpr int kGoldenTable[4] = {42, 72, 213, 226}; // entries 0, 1, 2 and 255 for seed 12345
constexpr double kGoldenNoise3a = -0.29948838235176956;
constexpr double kGoldenNoise3b = 0.029897212982177734;
constexpr double kGoldenNoise2 = -0.29716943962465658;
constexpr double kGoldenNoise1 = -0.49826360017760002;
constexpr double kGoldenFbm = -0.26393781862891541;
// FNV-1a hash of the grey levels of `./example 8 8 12345`.
constexpr std::uint64_t kGoldenImageHash = 0xee9ad6c1e50b03c3ull;

void test_golden_values() {
    const PerlinD seeded{12345u};
    const auto& p = seeded.permutation();
    std::printf("seed 12345: table starts %d %d %d, ends %d\n", p[0], p[1], p[2], p[255]);
    std::printf("  noise(0.1,0.2,0.3)=%.17g noise(1.5,2.25,-3.75)=%.17g noise(10.3,-4.7)=%.17g noise(2.71)=%.17g "
                "fbm(1.23,4.56,{8})=%.17g\n",
                seeded.noise(0.1, 0.2, 0.3), seeded.noise(1.5, 2.25, -3.75), seeded.noise(10.3, -4.7),
                seeded.noise(2.71), seeded.fbm(1.23, 4.56, Octaves{8}));
    CHECK(p[0] == kGoldenTable[0] && p[1] == kGoldenTable[1] && p[2] == kGoldenTable[2] && p[255] == kGoldenTable[3]);
    CHECK(near(seeded.noise(0.1, 0.2, 0.3), kGoldenNoise3a, 1e-12));
    CHECK(near(seeded.noise(1.5, 2.25, -3.75), kGoldenNoise3b, 1e-12));
    CHECK(near(seeded.noise(10.3, -4.7), kGoldenNoise2, 1e-12));
    CHECK(near(seeded.noise(2.71), kGoldenNoise1, 1e-12));
    CHECK(near(seeded.fbm(1.23, 4.56, Octaves{8}), kGoldenFbm, 1e-12));
}

// FNV-1a over a byte sequence.
std::uint64_t fnv1a(const std::vector<std::uint8_t>& bytes) {
    std::uint64_t h = 14695981039346656037ull;
    for (const std::uint8_t b : bytes) {
        h ^= b;
        h *= 1099511628211ull;
    }
    return h;
}

// Grey levels (top row first) of a 24-bit BMP written by example.cpp; empty on any mismatch.
std::vector<std::uint8_t> read_grey_bmp(const std::string& path, int expected_size) {
    std::ifstream in{path, std::ios::binary};
    const std::vector<unsigned char> data{std::istreambuf_iterator<char>(in), std::istreambuf_iterator<char>()};
    if (data.size() < 54 || data[0] != 'B' || data[1] != 'M') return {};
    auto u16 = [&](std::size_t o) { return static_cast<std::uint32_t>(data[o] | (data[o + 1] << 8)); };
    auto u32 = [&](std::size_t o) { return u16(o) | (u16(o + 2) << 16); };
    const std::uint32_t offset = u32(10), width = u32(18), height = u32(22), bits = u16(28), compression = u32(30);
    const std::uint32_t row = (width * 3 + 3) & ~3u;
    if (width != std::uint32_t(expected_size) || height != std::uint32_t(expected_size) || bits != 24 ||
        compression != 0 || data.size() != std::size_t(offset) + std::size_t(row) * height || u32(2) != data.size()) {
        return {};
    }
    std::vector<std::uint8_t> grey;
    for (std::uint32_t y = 0; y < height; ++y) {
        const std::size_t base = offset + std::size_t(height - 1 - y) * row; // rows are stored bottom-up
        for (std::uint32_t x = 0; x < width; ++x) {
            const unsigned char b = data[base + 3 * x], g = data[base + 3 * x + 1], r = data[base + 3 * x + 2];
            if (b != g || g != r) return {};
            grey.push_back(b);
        }
    }
    return grey;
}

} // namespace

int main(int argc, char* argv[]) {
    test_reference_values();
    test_against_reference_algorithm();
    test_lattice_zeros();
    test_ranges();
    test_extreme_value();
    test_smoothness();
    test_period();
    test_seeding_and_state();
    test_float_instantiation();
    test_golden_values();

    // The image of `./example 8 8 12345` (images/f8o8_12345.png converted to 8-bit grey has the
    // same hash: `convert images/f8o8_12345.png -depth 8 gray:- | <fnv1a>`).
    const std::vector<std::uint8_t> image = noise_image::render(noise_image::Settings{});
    const std::uint64_t hash = fnv1a(image);
    std::printf("reference image hash: 0x%016llx\n", static_cast<unsigned long long>(hash));
    CHECK(hash == kGoldenImageHash);

    if (argc > 1) {
        const std::vector<std::uint8_t> grey = read_grey_bmp(argv[1], 512);
        CHECK(!grey.empty());
        CHECK(grey == image);
    }

    if (g_failures != 0) {
        std::fprintf(stderr, "%d of %d checks failed\n", g_failures, g_checks);
        return 1;
    }
    std::printf("all %d checks passed\n", g_checks);
    return 0;
}
