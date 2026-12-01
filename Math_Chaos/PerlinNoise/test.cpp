// test.cpp - property and regression tests for perlin_noise.hpp, PerlinNoise.hpp and the example images.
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
#include <type_traits>
#include <vector>

#include "PerlinNoise.hpp"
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
// Classic-API values for seed 123456.
constexpr double kGoldenClassic2D01 = 0.523168; // also computed by an independent Python model of the algorithm
constexpr double kGoldenClassicOctave = 0.5199401093657064;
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


// ---------------------------------------------------------------------------------------------
// Compile-time evaluation: the noise functions are constexpr, so these are checked by the compiler.
constexpr double kReferenceValue = gnoise::PerlinNoise{}.noise(3.14, 42.0, 7.0);
static_assert(kReferenceValue > 0.1369199 && kReferenceValue < 0.1369200, "Improved Noise reference value");
static_assert(gnoise::PerlinNoise{}.noise(0.5, 0.5, 0.5) == -0.25, "centre of the reference cell");
static_assert(gnoise::PerlinNoise{}.noise(3.0, 4.0) == 0.0 && gnoise::PerlinNoise{}.noise(-2.0) == 0.0, "lattice zeros");
static_assert(gnoise::PerlinNoise{}.octave2D_01(0.3, 0.4, 4) >= 0.0 && gnoise::PerlinNoise{}.octave2D_01(0.3, 0.4, 4) <= 1.0,
              "classic API in a constant expression");
static_assert(gnoise::detail::floor_c(-2.5) == -3.0 && gnoise::detail::floor_c(2.5) == 2.0 && gnoise::detail::floor_c(-2.0) == -2.0, "floor_c");
// The classic type names.
static_assert(std::is_same_v<gnoise::PerlinNoise::value_type, double>, "value_type");
static_assert(std::is_same_v<gnoise::PerlinNoise::state_type, std::array<std::uint8_t, 256>>, "state_type");
static_assert(std::is_same_v<gnoise::PerlinNoise::seed_type, std::mt19937::result_type>, "seed_type");
static_assert(std::is_same_v<gnoise::PerlinNoise::default_random_engine, std::mt19937>, "default_random_engine");
static_assert(std::is_same_v<gnoise::BasicPerlinNoise<float>, gnoise::PerlinF>, "BasicPerlinNoise<Float>");

void test_classic_api() {
    using gnoise::PerlinNoise;
    const PerlinNoise reference;
    CHECK(near(reference.noise3D(3.14, 42.0, 7.0), 0.136919958784, 1e-12));
    CHECK(near(reference.noise3D_01(3.14, 42.0, 7.0), 0.5 + 0.5 * 0.136919958784, 1e-12));

    const PerlinNoise::seed_type seed = 123456u;
    const PerlinNoise perlin{seed};
    CHECK(perlin == gnoise::PerlinD{seed});

    std::mt19937 rng{42u};
    std::uniform_real_distribution<double> coord{-50.0, 50.0};
    std::uniform_real_distribution<double> persistence{0.1, 0.9};
    bool ranges = true, mapping = true, octaves_match = true, normalized_ok = true;
    for (int k = 0; k < 20000; ++k) {
        const double x = coord(rng), y = coord(rng), z = coord(rng), a = persistence(rng);
        const int n = 1 + k % 8;
        // The plain noise variants.
        const double n1 = perlin.noise1D(x), n2 = perlin.noise2D(x, y), n3 = perlin.noise3D(x, y, z);
        ranges = ranges && std::fabs(n1) <= 1 && std::fabs(n2) <= 1 && std::fabs(n3) <= 1;
        const double u1 = perlin.noise1D_01(x), u2 = perlin.noise2D_01(x, y), u3 = perlin.noise3D_01(x, y, z);
        ranges = ranges && u1 >= 0 && u1 <= 1 && u2 >= 0 && u2 <= 1 && u3 >= 0 && u3 <= 1;
        mapping = mapping && near(u1, 0.5 * (n1 + 1), 1e-15) && near(u2, 0.5 * (n2 + 1), 1e-15) && near(u3, 0.5 * (n3 + 1), 1e-15);
        mapping = mapping && n1 == perlin.noise(x) && n2 == perlin.noise(x, y);
        // Octave sums: the same as fbm with lacunarity 2.
        const Octaves o{n, a, 2.0};
        octaves_match = octaves_match && perlin.octave1D(x, n, a) == perlin.fbm(x, o) &&
                        perlin.octave2D(x, y, n, a) == perlin.fbm(x, y, o) &&
                        perlin.octave3D(x, y, z, n, a) == perlin.fbm(x, y, z, o);
        // _11 clamps, _01 clamps and remaps.
        const double c1 = perlin.octave1D_11(x, n, a), c2 = perlin.octave2D_11(x, y, n, a), c3 = perlin.octave3D_11(x, y, z, n, a);
        ranges = ranges && std::fabs(c1) <= 1 && std::fabs(c2) <= 1 && std::fabs(c3) <= 1;
        mapping = mapping && c1 == std::clamp(perlin.octave1D(x, n, a), -1.0, 1.0) &&
                  c2 == std::clamp(perlin.octave2D(x, y, n, a), -1.0, 1.0) &&
                  c3 == std::clamp(perlin.octave3D(x, y, z, n, a), -1.0, 1.0);
        const double d1 = perlin.octave1D_01(x, n, a), d2 = perlin.octave2D_01(x, y, n, a), d3 = perlin.octave3D_01(x, y, z, n, a);
        ranges = ranges && d1 >= 0 && d1 <= 1 && d2 >= 0 && d2 <= 1 && d3 >= 0 && d3 <= 1;
        mapping = mapping && near(d1, 0.5 * (c1 + 1), 1e-15) && near(d2, 0.5 * (c2 + 1), 1e-15) && near(d3, 0.5 * (c3 + 1), 1e-15);
        // Normalised octaves: divided by sum a^k, so within [-1, 1] (3D: [-1.0364, 1.0364] clamped), and _01 remaps.
        const double amp = PerlinD::total_amplitude(o);
        const double m1 = perlin.normalizedOctave1D(x, n, a), m2 = perlin.normalizedOctave2D(x, y, n, a), m3 = perlin.normalizedOctave3D(x, y, z, n, a);
        normalized_ok = normalized_ok && near(m1, perlin.octave1D(x, n, a) / amp, 1e-13) &&
                        near(m2, perlin.octave2D(x, y, n, a) / amp, 1e-13) && std::fabs(m1) <= 1 && std::fabs(m2) <= 1 && std::fabs(m3) <= 1;
        normalized_ok = normalized_ok && near(perlin.normalizedOctave1D_01(x, n, a), 0.5 * (m1 + 1), 1e-15) &&
                        near(perlin.normalizedOctave2D_01(x, y, n, a), 0.5 * (m2 + 1), 1e-15) &&
                        near(perlin.normalizedOctave3D_01(x, y, z, n, a), 0.5 * (m3 + 1), 1e-15);
    }
    CHECK(ranges);
    CHECK(mapping);
    CHECK(octaves_match);
    CHECK(normalized_ok);
    // The default persistence is 1/2.
    CHECK(perlin.octave2D(0.37, 1.19, 5) == perlin.octave2D(0.37, 1.19, 5, 0.5));
    CHECK(perlin.octave3D_01(0.37, 1.19, 2.3, 5) == perlin.octave3D_01(0.37, 1.19, 2.3, 5, 0.5));
    // Known values for seed 123456 (the seed used in the documentation's example).
    std::printf("seed 123456: octave2D_01(0.01, 0.02, 4) = %.17g  noise2D_01(0.5, 0.8) = %.17g\n",
                perlin.octave2D_01(0.01, 0.02, 4), perlin.noise2D_01(0.5, 0.8));
    CHECK(near(perlin.noise2D_01(0.5, 0.8), kGoldenClassic2D01, 1e-12));
    CHECK(near(perlin.octave2D_01(0.01, 0.02, 4), kGoldenClassicOctave, 1e-12));
    // Non-positive octave counts give a flat zero (and /2 + 1/2 gives 1/2).
    CHECK(perlin.octave2D(0.3, 0.4, 0) == 0.0 && perlin.octave2D(0.3, 0.4, -3) == 0.0);
    CHECK(perlin.normalizedOctave2D(0.3, 0.4, 0) == 0.0 && perlin.octave2D_01(0.3, 0.4, 0) == 0.5);

    // Determinism per seed, difference between seeds.
    const PerlinNoise again{seed};
    const PerlinNoise other{seed + 1};
    CHECK(again.octave2D_01(0.3, 0.9, 6) == perlin.octave2D_01(0.3, 0.9, 6));
    CHECK(other.octave2D_01(0.3, 0.9, 6) != perlin.octave2D_01(0.3, 0.9, 6));

    // reseed(seed), reseed(urbg), serialize / deserialize.
    PerlinNoise p;
    p.reseed(seed);
    CHECK(p == perlin);
    p.reseed(std::mt19937{777u});
    CHECK(p == PerlinNoise{std::mt19937{777u}} && p != perlin);
    CHECK(PerlinNoise::is_permutation(p.serialize()));
    const PerlinNoise::state_type state = p.serialize();
    PerlinNoise q;
    CHECK(q.deserialize(state) && q == p);
    CHECK(q.octave3D_01(1.1, 2.2, 3.3, 4) == p.octave3D_01(1.1, 2.2, 3.3, 4));
    PerlinNoise::state_type broken = state;
    broken[10] = broken[11];
    PerlinNoise r{9u};
    const PerlinNoise r_before = r;
    CHECK(!r.deserialize(broken) && r == r_before); // not a permutation: rejected, state unchanged
    CHECK(PerlinNoise{}.serialize()[0] == 151);     // the default state is the published permutation

    // Float instantiation of the classic names.
    const gnoise::BasicPerlinNoise<float> pf{seed};
    CHECK(std::fabs(double(pf.octave2D_01(0.31f, 0.77f, 4)) - perlin.octave2D_01(0.31, 0.77, 4)) < 1e-5);
    CHECK(pf.noise3D_01(1.5f, 2.5f, 3.5f) >= 0.0f && pf.noise3D_01(1.5f, 2.5f, 3.5f) <= 1.0f);
}

void test_tiled_noise() {
    const PerlinD perlin{2025u};
    std::mt19937 rng{3u};
    std::uniform_real_distribution<double> coord{-20.0, 20.0};
    double worst = 0;
    bool seam_free = true;
    for (int k = 0; k < 4000; ++k) {
        const double x = coord(rng), y = coord(rng), z = coord(rng);
        const std::uint32_t px = 1 + std::uint32_t(k % 7), py = 2 + std::uint32_t(k % 5), pz = 3 + std::uint32_t(k % 4);
        worst = std::max(worst, std::fabs(perlin.noise_tiled(x, px) - perlin.noise_tiled(x + px, px)));
        worst = std::max(worst, std::fabs(perlin.noise_tiled(x, y, px, py) - perlin.noise_tiled(x + 3.0 * px, y - 2.0 * py, px, py)));
        worst = std::max(worst, std::fabs(perlin.noise_tiled(x, y, z, px, py, pz) - perlin.noise_tiled(x - px, y + py, z + 2.0 * pz, px, py, pz)));
        const Octaves o{5, 0.5, 2.0};
        worst = std::max(worst, std::fabs(perlin.fbm_tiled(x, y, px, py, o) - perlin.fbm_tiled(x + px, y + 2.0 * py, px, py, o)));
        worst = std::max(worst, std::fabs(perlin.turbulence_tiled(x, y, px, py, o) - perlin.turbulence_tiled(x - px, y + py, px, py, o)));
        worst = std::max(worst, std::fabs(perlin.ridged_tiled(x, y, px, py, o) - perlin.ridged_tiled(x + px, y, px, py, o)));
        worst = std::max(worst, std::fabs(perlin.fbm_tiled(x, px, o) - perlin.fbm_tiled(x + 2.0 * px, px, o)));
        seam_free = seam_free && std::fabs(perlin.noise_tiled(x, y, px, py)) <= 1.0;
    }
    std::printf("largest tiling error: %.3g\n", worst);
    CHECK(worst < 1e-12);
    CHECK(seam_free);
    // Zero on lattice points still, and a wide period reproduces the plain noise inside one period.
    CHECK(perlin.noise_tiled(3.0, 4.0, 5, 6) == 0.0);
    bool same_as_plain = true;
    for (int k = 0; k < 500; ++k) {
        const double x = 0.01 * k, y = 0.02 * k, z = 0.03 * k;
        same_as_plain = same_as_plain && perlin.noise_tiled(x, y, 256, 256) == perlin.noise(x, y) &&
                        perlin.noise_tiled(x, y, z, 256, 256, 256) == perlin.noise(x, y, z) &&
                        perlin.noise_tiled(x, 256) == perlin.noise(x);
    }
    CHECK(same_as_plain);
    // Period 0 behaves as period 1 (no division by zero); huge periods are fine.
    CHECK(perlin.noise_tiled(0.3, 0.7, 0, 0) == perlin.noise_tiled(0.3, 0.7, 1, 1));
    CHECK(std::isfinite(perlin.noise_tiled(1e12, -3e15, 4000000000u, 7u)));
}

void test_ridged_and_turbulence() {
    const PerlinD perlin{404u};
    const Octaves six{6};
    const double amplitude = PerlinD::total_amplitude(six);
    std::mt19937 rng{8u};
    std::uniform_real_distribution<double> coord{-60.0, 60.0};
    double lo = 1e9, hi = -1e9;
    for (int k = 0; k < 50000; ++k) {
        const double r = perlin.ridged(coord(rng), coord(rng), six);
        lo = std::min(lo, r);
        hi = std::max(hi, r);
    }
    CHECK(lo >= 0.0 && hi <= 1.01 * amplitude && hi > 0.3 * amplitude);
    // One octave: ridged = (1 - |noise|)^2 exactly.
    CHECK(near(perlin.ridged(0.37, 0.91, Octaves{1}), std::pow(1.0 - std::fabs(perlin.noise(0.37, 0.91)), 2), 1e-15));
    CHECK(perlin.ridged(2.0, 3.0, Octaves{3}) == PerlinD::total_amplitude(Octaves{3})); // noise is 0 on the lattice, so every crest is 1
    CHECK(near(perlin.turbulence(0.4, 0.8, Octaves{1}), std::fabs(perlin.noise(0.4, 0.8)), 1e-15));
}

void test_fbm_grid() {
    const PerlinD perlin{77u};
    const Octaves o{6, 0.55, 2.1};
    // 300 columns span two scratch tiles; the odd sizes exercise the partial tile.
    const int w = 300, h = 41;
    std::vector<double> grid(static_cast<std::size_t>(w) * h, -1.0);
    perlin.fbm_grid(grid.data(), w, h, -3.7, 12.25, 0.031, 0.047, o);
    bool identical = true;
    for (int r = 0; r < h; ++r) {
        for (int c = 0; c < w; ++c) {
            identical = identical && grid[static_cast<std::size_t>(r) * w + c] == perlin.fbm(-3.7 + c * 0.031, 12.25 + r * 0.047, o);
        }
    }
    CHECK(identical); // bit for bit the scalar result
    // Degenerate calls do nothing.
    std::vector<double> untouched(16, 5.0);
    perlin.fbm_grid(untouched.data(), 0, 4, 0, 0, 1, 1, o);
    perlin.fbm_grid(untouched.data(), 4, -1, 0, 0, 1, 1, o);
    perlin.fbm_grid(nullptr, 4, 4, 0, 0, 1, 1, o);
    CHECK(untouched == std::vector<double>(16, 5.0));
    // Zero octaves: the grid is zero.
    perlin.fbm_grid(untouched.data(), 4, 4, 0, 0, 1, 1, Octaves{0});
    CHECK(untouched == std::vector<double>(16, 0.0));
    // Float grids match the float scalar calls.
    const gnoise::PerlinF pf{77u};
    std::vector<float> fgrid(64 * 5);
    pf.fbm_grid(fgrid.data(), 64, 5, 0.5f, 0.25f, 0.07f, 0.11f, Octaves{4});
    bool fidentical = true;
    for (int r = 0; r < 5; ++r) {
        for (int c = 0; c < 64; ++c) {
            fidentical = fidentical && fgrid[static_cast<std::size_t>(r) * 64 + c] == pf.fbm(0.5f + float(c) * 0.07f, 0.25f + float(r) * 0.11f, Octaves{4});
        }
    }
    CHECK(fidentical);
}

// ---------------------------------------------------------------------------------------------
// Images: palettes, modes, tiling and the PNG / BMP writers.

bool png_pixels(const std::string& path, int expected_w, int expected_h, std::vector<std::uint8_t>& rgb) {
    std::ifstream in{path, std::ios::binary};
    const std::vector<unsigned char> d{std::istreambuf_iterator<char>(in), std::istreambuf_iterator<char>()};
    static const unsigned char sig[8] = {0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A};
    if (d.size() < 8 + 12 || !std::equal(sig, sig + 8, d.begin())) return false;
    auto be32 = [&](std::size_t o) { return (std::uint32_t(d[o]) << 24) | (std::uint32_t(d[o + 1]) << 16) | (std::uint32_t(d[o + 2]) << 8) | d[o + 3]; };
    std::size_t pos = 8;
    std::vector<std::uint8_t> idat;
    int w = 0, h = 0;
    bool end = false;
    while (pos + 12 <= d.size() && !end) {
        const std::uint32_t len = be32(pos);
        if (pos + 12 + len > d.size()) return false;
        const std::string type(d.begin() + pos + 4, d.begin() + pos + 8);
        const std::uint32_t crc = be32(pos + 8 + len);
        if (crc != noise_image::detail::crc32(&d[pos + 4], 4 + len)) return false; // chunk checksum
        if (type == "IHDR") {
            w = int(be32(pos + 8));
            h = int(be32(pos + 12));
            if (len != 13 || d[pos + 16] != 8 || d[pos + 17] != 2) return false;
        } else if (type == "IDAT") {
            idat.insert(idat.end(), d.begin() + pos + 8, d.begin() + pos + 8 + len);
        } else if (type == "IEND") {
            end = true;
        }
        pos += 12 + len;
    }
    if (!end || pos != d.size() || w != expected_w || h != expected_h || idat.size() < 6) return false;
    // zlib stream of stored blocks.
    if (((idat[0] << 8) | idat[1]) % 31 != 0 || (idat[0] & 15) != 8) return false;
    std::vector<std::uint8_t> raw;
    std::size_t p = 2;
    for (bool last = false; !last;) {
        if (p + 5 > idat.size()) return false;
        last = (idat[p] & 1) != 0;
        if ((idat[p] >> 1) != 0) return false; // only stored blocks
        const std::size_t n = idat[p + 1] | (idat[p + 2] << 8);
        if (std::size_t(idat[p + 3] | (idat[p + 4] << 8)) != (~n & 0xFFFF)) return false;
        p += 5;
        if (p + n > idat.size()) return false;
        raw.insert(raw.end(), idat.begin() + p, idat.begin() + p + n);
        p += n;
    }
    if (p + 4 != idat.size()) return false;
    const std::uint32_t adler = (std::uint32_t(idat[p]) << 24) | (std::uint32_t(idat[p + 1]) << 16) | (std::uint32_t(idat[p + 2]) << 8) | idat[p + 3];
    if (adler != noise_image::detail::adler32(raw)) return false;
    const std::size_t row = std::size_t(w) * 3;
    if (raw.size() != (row + 1) * std::size_t(h)) return false;
    rgb.clear();
    for (int y = 0; y < h; ++y) {
        if (raw[std::size_t(y) * (row + 1)] != 0) return false; // filter type "none"
        rgb.insert(rgb.end(), raw.begin() + std::size_t(y) * (row + 1) + 1, raw.begin() + std::size_t(y + 1) * (row + 1));
    }
    return true;
}

void test_images() {
    using namespace noise_image;
    // Published check values of the two checksums.
    const std::string nine = "123456789";
    CHECK(detail::crc32(reinterpret_cast<const std::uint8_t*>(nine.data()), nine.size()) == 0xCBF43926u);
    const std::string wiki = "Wikipedia";
    CHECK(detail::adler32(std::vector<std::uint8_t>(wiki.begin(), wiki.end())) == 0x11E60398u);

    // Palettes: grey is the identity, every palette is defined on the whole of [0, 1] and clamps outside.
    for (int v = 0; v <= 255; v += 5) {
        const Rgb c = colour(Palette::Grey, v / 255.0);
        CHECK(c.r == v && c.g == v && c.b == v);
    }
    for (const Palette p : {Palette::Fire, Palette::Ocean, Palette::Terrain, Palette::Sunset, Palette::Ice, Palette::Marble}) {
        const Rgb lo = colour(p, -5.0), lo2 = colour(p, 0.0), hi = colour(p, 1.0), hi2 = colour(p, 9.0);
        CHECK(lo.r == lo2.r && lo.g == lo2.g && lo.b == lo2.b && hi.r == hi2.r && hi.g == hi2.g && hi.b == hi2.b);
        Palette back{};
        CHECK(parse_palette(name(p), back) && back == p);
    }
    CHECK(colour(Palette::Terrain, 0.0).b > colour(Palette::Terrain, 0.0).r); // deep water is blue
    CHECK(colour(Palette::Terrain, 1.0).r == 255 && colour(Palette::Terrain, 1.0).b == 255); // snow
    Mode m{};
    Palette pal{};
    CHECK(parse_mode("marble", m) && m == Mode::Marble && !parse_mode("nope", m) && !parse_palette("nope", pal));

    // The default image is the greyscale fBm of the original example; a coloured render of the grey palette agrees.
    Settings s;
    s.size = 64;
    const std::vector<std::uint8_t> grey = render(s);
    const std::vector<std::uint8_t> rgb = render_rgb(s);
    bool same = grey.size() == 64 * 64 && rgb.size() == grey.size() * 3;
    for (std::size_t i = 0; same && i < grey.size(); ++i) same = rgb[3 * i] == grey[i] && rgb[3 * i + 1] == grey[i] && rgb[3 * i + 2] == grey[i];
    CHECK(same);

    // Every mode gives values in [0, 1]; the images use their range and depend on the seed.
    for (const Mode mode : {Mode::Fbm, Mode::Turbulence, Mode::Ridged, Mode::Marble, Mode::Terrain}) {
        Settings t;
        t.size = 96;
        t.mode = mode;
        const std::vector<double> v = render_values(t);
        const auto [mn, mx] = std::minmax_element(v.begin(), v.end());
        CHECK(*mn >= 0.0 && *mx <= 1.0 && *mx - *mn > 0.3);
        Settings t2 = t;
        t2.seed = 4242u;
        CHECK(render_values(t2) != v);
        CHECK(render_values(t) == v); // deterministic
    }

    // 3D slices: z = 0 differs from z = 5, and the same z reproduces the same image.
    Settings a;
    a.size = 48;
    a.slice = true;
    a.z = 0.0;
    Settings b = a;
    b.z = 5.5;
    CHECK(render_values(a) != render_values(b) && render_values(a) == render_values(a));

    // Tiling: the step across the wrap-around edge is as small as steps inside the image.
    for (const Mode mode : {Mode::Fbm, Mode::Turbulence, Mode::Ridged}) {
        Settings t;
        t.size = 128;
        t.frequency = 4.0;
        t.octaves = 5;
        t.tile = true;
        t.mode = mode;
        const std::vector<double> v = render_values(t);
        const std::size_t n = 128;
        double inside = 0, seam = 0;
        for (std::size_t y = 0; y < n; ++y) {
            for (std::size_t x = 0; x + 1 < n; ++x) inside += std::fabs(v[y * n + x + 1] - v[y * n + x]);
            seam += std::fabs(v[y * n] - v[y * n + n - 1]);
        }
        inside /= double(n * (n - 1));
        seam /= double(n);
        for (std::size_t x = 0; x < n; ++x) seam += std::fabs(v[x] - v[(n - 1) * n + x]) / double(n);
        seam /= 2.0;
        CHECK(seam < 2.0 * inside);
    }

    // Hill shading: flat ground is left alone, slopes facing the light are lighter than the ones facing away.
    const std::vector<double> flat(32 * 32, 0.5);
    for (const double f : shading(flat, 32, false)) CHECK(f == 1.0);
    std::vector<double> ramp(32 * 32);
    for (int y = 0; y < 32; ++y) for (int x = 0; x < 32; ++x) ramp[std::size_t(y) * 32 + x] = 0.3 + 0.01 * x; // rising to the right
    const double lit = shading(ramp, 32, false)[16 * 32 + 16];
    for (int y = 0; y < 32; ++y) for (int x = 0; x < 32; ++x) ramp[std::size_t(y) * 32 + x] = 0.6 - 0.01 * x; // falling to the right
    const double dark = shading(ramp, 32, false)[16 * 32 + 16];
    CHECK(lit > 1.0 && dark < 1.0);

    // PNG and BMP writers.
    std::vector<std::uint8_t> pixels(37 * 29 * 3);
    for (std::size_t i = 0; i < pixels.size(); ++i) pixels[i] = static_cast<std::uint8_t>((i * 7 + i / 5) & 255);
    const std::string png_path = "perlin_test_tmp.png";
    CHECK(write_png_rgb(png_path, 37, 29, pixels));
    std::vector<std::uint8_t> decoded;
    CHECK(png_pixels(png_path, 37, 29, decoded) && decoded == pixels);
    // A larger image needs several stored blocks (more than 65535 bytes of data).
    std::vector<std::uint8_t> bigpix(300 * 200 * 3);
    for (std::size_t i = 0; i < bigpix.size(); ++i) bigpix[i] = static_cast<std::uint8_t>((i * 31) >> 3);
    CHECK(write_png_rgb(png_path, 300, 200, bigpix));
    CHECK(png_pixels(png_path, 300, 200, decoded) && decoded == bigpix);
    std::remove(png_path.c_str());
    // Wrong sizes are refused instead of writing a corrupt file.
    CHECK(!write_png_rgb(png_path, 10, 10, std::vector<std::uint8_t>(299)));
    CHECK(!write_png_rgb(png_path, 0, 10, {}));
    CHECK(!write_bmp_rgb(png_path, 10, 10, std::vector<std::uint8_t>(301)));
    CHECK(!write_bmp("perlin_test_tmp.bmp", 5, 5, std::vector<std::uint8_t>(24)));
    CHECK(!write_png_rgb("/nonexistent-dir/x.png", 1, 1, std::vector<std::uint8_t>(3)));
    const std::string bmp_path = "perlin_test_tmp.bmp";
    CHECK(write_bmp_rgb(bmp_path, 37, 29, pixels));
    {
        std::ifstream in{bmp_path, std::ios::binary};
        const std::vector<unsigned char> d{std::istreambuf_iterator<char>(in), std::istreambuf_iterator<char>()};
        const std::size_t row = (37 * 3 + 3) & ~std::size_t(3);
        CHECK(d.size() == 54 + row * 29 && d[0] == 'B' && d[1] == 'M');
        // Top image row is stored last, as BGR.
        CHECK(d[54 + row * 28] == pixels[2] && d[54 + row * 28 + 1] == pixels[1] && d[54 + row * 28 + 2] == pixels[0]);
    }
    std::remove(bmp_path.c_str());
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
    test_classic_api();
    test_tiled_noise();
    test_ridged_and_turbulence();
    test_fbm_grid();
    test_images();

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
