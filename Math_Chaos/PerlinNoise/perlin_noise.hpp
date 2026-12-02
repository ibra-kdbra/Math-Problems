// perlin_noise.hpp - header-only gradient ("Perlin") noise in one, two and three dimensions.
//
// SPDX-License-Identifier: MIT
// Part of the Math-Problems repository (Math_Chaos/PerlinNoise).
//
// Quick start:
//
//     #include "perlin_noise.hpp"
//     gnoise::Perlin<double> perlin{42u};                 // seeded permutation
//     double n = perlin.noise(0.3, 1.7);                  // smooth value in [-1, 1]
//     double h = perlin.fbm(0.3, 1.7, {6});               // 6 octaves of fractal noise
//     double g = gnoise::Perlin<double>::to_unit(h);      // remapped and clamped to [0, 1]
//
// The same generator is also available under the names of the classic single-header noise API
// (include "PerlinNoise.hpp"): gnoise::PerlinNoise with noise1D/2D/3D, octave2D_01, reseed,
// serialize, deserialize and so on. See the "classic API" section of the class.
//
// Requires C++17. No dependencies beyond the standard library. Every noise function is constexpr,
// so tables of noise can be computed at compile time.

#pragma once

#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <optional>
#include <random>
#include <string>
#include <string_view>
#include <type_traits>

namespace gnoise {

// The whole state of a noise generator: a permutation of 0..255 used as a hash table.
using Permutation = std::array<std::uint8_t, 256>;

// Parameters of fractal (fBm) noise.
struct Octaves {
    int count = 4;            // number of noise layers summed
    double persistence = 0.5; // amplitude factor from one octave to the next
    double lacunarity = 2.0;  // frequency factor from one octave to the next
};

namespace detail {

// The permutation published with Ken Perlin's "Improved Noise" (SIGGRAPH 2002).
// A default-constructed generator uses it, so its values match the published reference
// (for example noise(3.14, 42, 7) = 0.136919958784).
inline constexpr Permutation kReferencePermutation = {
    151, 160, 137, 91,  90,  15,  131, 13,  201, 95,  96,  53,  194, 233, 7,   225, 140, 36,  103, 30,  69,  142,
    8,   99,  37,  240, 21,  10,  23,  190, 6,   148, 247, 120, 234, 75,  0,   26,  197, 62,  94,  252, 219, 203,
    117, 35,  11,  32,  57,  177, 33,  88,  237, 149, 56,  87,  174, 20,  125, 136, 171, 168, 68,  175, 74,  165,
    71,  134, 139, 48,  27,  166, 77,  146, 158, 231, 83,  111, 229, 122, 60,  211, 133, 230, 220, 105, 92,  41,
    55,  46,  245, 40,  244, 102, 143, 54,  65,  25,  63,  161, 1,   216, 80,  73,  209, 76,  132, 187, 208, 89,
    18,  169, 200, 196, 135, 130, 116, 188, 159, 86,  164, 100, 109, 198, 173, 186, 3,   64,  52,  217, 226, 250,
    124, 123, 5,   202, 38,  147, 118, 126, 255, 82,  85,  212, 207, 206, 59,  227, 47,  16,  58,  17,  182, 189,
    28,  42,  223, 183, 170, 213, 119, 248, 152, 2,   44,  154, 163, 70,  221, 153, 101, 155, 167, 43,  172, 9,
    129, 22,  39,  253, 19,  98,  108, 110, 79,  113, 224, 232, 178, 185, 112, 104, 218, 246, 97,  228, 251, 34,
    242, 193, 238, 210, 144, 12,  191, 179, 162, 241, 81,  51,  145, 235, 249, 14,  239, 107, 49,  192, 214, 31,
    181, 199, 106, 157, 184, 84,  204, 176, 115, 121, 50,  45,  127, 4,   150, 254, 138, 236, 205, 93,  222, 114,
    67,  29,  24,  72,  243, 141, 128, 195, 78,  66,  215, 61,  156, 180};

// Gradient directions of the 3D noise: the 12 vectors from the centre of a cube to the midpoints
// of its edges, padded to 16 entries with (1,1,0), (0,-1,1), (-1,1,0) and (0,-1,-1) repeated, so
// that a hash can pick one with h & 15. Order and padding follow the 2002 reference, which keeps
// its published values reproducible.
inline constexpr std::array<std::array<signed char, 3>, 16> kEdgeGradients = {{
    {{1, 1, 0}},  {{-1, 1, 0}},  {{1, -1, 0}}, {{-1, -1, 0}}, //
    {{1, 0, 1}},  {{-1, 0, 1}},  {{1, 0, -1}}, {{-1, 0, -1}}, //
    {{0, 1, 1}},  {{0, -1, 1}},  {{0, 1, -1}}, {{0, -1, -1}}, //
    {{1, 1, 0}},  {{0, -1, 1}},  {{-1, 1, 0}}, {{0, -1, -1}},
}};

// Gradient directions of the 2D noise: eight directions 45 degrees apart, all of length sqrt(2),
// so that the blended noise reaches exactly +-1 (at cell centres) and no more.
inline constexpr std::array<std::array<double, 2>, 8> kPlanarGradients = {{
    {{1.0, 1.0}},  {{-1.0, 1.0}},  {{1.0, -1.0}}, {{-1.0, -1.0}}, //
    {{1.4142135623730950488, 0.0}}, {{-1.4142135623730950488, 0.0}},
    {{0.0, 1.4142135623730950488}}, {{0.0, -1.4142135623730950488}},
}};

// floor() usable in constant expressions (std::floor is not constexpr before C++23). Values of
// magnitude 2^52 and above are integers already; NaN compares false and is returned unchanged.
template <class Real>
constexpr Real floor_c(Real x) noexcept {
    if (!(x > Real(-4503599627370496.0) && x < Real(4503599627370496.0))) {
        return x;
    }
    const auto truncated = static_cast<std::int64_t>(x);
    const Real t = static_cast<Real>(truncated);
    return t > x ? t - Real(1) : t;
}

// Quintic fade s(t) = 6t^5 - 15t^4 + 10t^3: s(0) = 0, s(1) = 1, and s' and s'' vanish at both
// ends, so the blended noise is twice continuously differentiable across cell faces.
template <class Real>
constexpr Real fade(Real t) noexcept {
    return t * t * t * (t * (t * Real(6) - Real(15)) + Real(10));
}

template <class Real>
constexpr Real lerp(Real a, Real b, Real t) noexcept {
    return a + t * (b - a);
}

// A coordinate split into its lattice cell (only floor(x) mod 256 matters, because the hash
// repeats every 256 cells) and the offset inside the cell, in [0, 1).
template <class Real>
struct LatticeCoord {
    std::uint8_t cell;
    Real offset;
};

template <class Real>
constexpr LatticeCoord<Real> locate(Real x) noexcept {
    // Fast path for ordinary coordinates: truncate to a 32-bit integer, correct towards -infinity
    // for negative values, and take the cell number modulo 256 from the two's complement bits.
    if (x > Real(-2147483648.0) && x < Real(2147483647.0)) {
        auto n = static_cast<std::int32_t>(x);
        if (static_cast<Real>(n) > x) {
            --n;
        }
        return {static_cast<std::uint8_t>(static_cast<std::uint32_t>(n) & 255u), x - static_cast<Real>(n)};
    }
    const Real base = floor_c(x);
    // base mod 256 computed in floating point, so that huge or non-finite inputs never reach an
    // out-of-range integer conversion.
    Real wrapped = base - Real(256) * floor_c(base / Real(256));
    if (!(wrapped >= Real(0) && wrapped < Real(256))) {
        wrapped = Real(0);
    }
    return {static_cast<std::uint8_t>(static_cast<int>(wrapped)), x - base};
}

// Like locate(), but the cell index is taken modulo `period` (a positive integer) before it is
// hashed, so the noise repeats exactly every `period` cells. `next` is the cell that follows.
template <class Real>
struct PeriodicCoord {
    std::uint32_t cell;
    std::uint32_t next;
    Real offset;
};

template <class Real>
constexpr PeriodicCoord<Real> locate_periodic(Real x, std::uint32_t period) noexcept {
    const Real base = floor_c(x);
    const Real p = static_cast<Real>(period);
    Real wrapped = base - p * floor_c(base / p);
    if (!(wrapped >= Real(0) && wrapped < p)) {
        wrapped = Real(0);
    }
    const auto cell = static_cast<std::uint32_t>(wrapped);
    return {cell, cell + 1 >= period ? 0u : cell + 1, x - base};
}

// Uniform 32-bit word from a generator whose output range is [0, 2^k - 1] with k >= 32.
template <class URBG>
std::uint32_t random_word(URBG& engine) {
    using result = typename std::decay_t<URBG>::result_type;
    constexpr auto lo = std::decay_t<URBG>::min();
    constexpr auto hi = std::decay_t<URBG>::max();
    static_assert(lo == 0, "the engine must produce values starting at 0");
    static_assert(hi >= result(0xFFFFFFFFu) && (hi & (hi + 1)) == 0,
                  "the engine must produce at least 32 uniformly distributed bits");
    return static_cast<std::uint32_t>(engine() & result(0xFFFFFFFFu));
}

// Uniform integer in [0, n) without modulo bias: words below 2^32 mod n are rejected, so the
// accepted range holds a whole number of copies of every residue.
template <class URBG>
std::uint32_t random_below(URBG& engine, std::uint32_t n) {
    const auto reject_below = static_cast<std::uint32_t>((std::uint64_t(1) << 32) % n);
    for (;;) {
        const std::uint32_t word = random_word(engine);
        if (word >= reject_below) {
            return word % n;
        }
    }
}

} // namespace detail

template <class Real>
class Perlin {
    static_assert(std::is_floating_point_v<Real>, "Perlin<Real> needs a floating-point type");

public:
    using real_type = Real;

    // Uses the published reference permutation.
    constexpr Perlin() noexcept : table_(detail::kReferencePermutation) {}

    // A permutation shuffled by std::mt19937 seeded with `seed`. Both the engine and the
    // shuffle are fully specified, so a seed gives the same noise on every platform.
    explicit Perlin(std::uint32_t seed) { set_seed(seed); }

    // A permutation shuffled by any uniform random bit generator with at least 32 bits of output
    // starting at 0 (std::mt19937, std::mt19937_64, std::random_device, ...).
    template <class URBG, class = std::enable_if_t<!std::is_arithmetic_v<std::decay_t<URBG>> &&
                                                   !std::is_same_v<std::decay_t<URBG>, Perlin>>>
    explicit Perlin(URBG&& engine) {
        shuffle(engine);
    }

    void set_seed(std::uint32_t seed) {
        std::mt19937 engine{seed};
        shuffle(engine);
    }

    // Fisher-Yates shuffle of the identity permutation.
    template <class URBG>
    void shuffle(URBG&& engine) {
        for (std::size_t i = 0; i < table_.size(); ++i) {
            table_[i] = static_cast<std::uint8_t>(i);
        }
        for (std::uint32_t i = 255; i > 0; --i) {
            const std::uint32_t j = detail::random_below(engine, i + 1);
            std::swap(table_[i], table_[j]);
        }
    }

    // ---- state ---------------------------------------------------------------------------

    constexpr const Permutation& permutation() const noexcept { return table_; }

    static constexpr bool is_permutation(const Permutation& p) noexcept {
        std::array<bool, 256> seen{};
        for (const std::uint8_t v : p) {
            if (seen[v]) {
                return false;
            }
            seen[v] = true;
        }
        return true;
    }

    // Replaces the state; returns false and keeps the old state if `p` is not a permutation.
    bool set_permutation(const Permutation& p) noexcept {
        if (!is_permutation(p)) {
            return false;
        }
        table_ = p;
        return true;
    }

    // The state as 512 lowercase hexadecimal digits (two per table entry).
    std::string to_hex() const {
        static constexpr char digits[] = "0123456789abcdef";
        std::string text;
        text.reserve(512);
        for (const std::uint8_t v : table_) {
            text.push_back(digits[v >> 4]);
            text.push_back(digits[v & 15]);
        }
        return text;
    }

    // Inverse of to_hex(); empty if the text is not 512 hex digits encoding a permutation.
    static std::optional<Perlin> from_hex(std::string_view text) {
        if (text.size() != 512) {
            return std::nullopt;
        }
        auto nibble = [](char c) -> int {
            if (c >= '0' && c <= '9') return c - '0';
            if (c >= 'a' && c <= 'f') return c - 'a' + 10;
            if (c >= 'A' && c <= 'F') return c - 'A' + 10;
            return -1;
        };
        Permutation p{};
        for (std::size_t i = 0; i < p.size(); ++i) {
            const int hi = nibble(text[2 * i]);
            const int lo = nibble(text[2 * i + 1]);
            if (hi < 0 || lo < 0) {
                return std::nullopt;
            }
            p[i] = static_cast<std::uint8_t>(hi * 16 + lo);
        }
        Perlin result;
        if (!result.set_permutation(p)) {
            return std::nullopt;
        }
        return result;
    }

    friend bool operator==(const Perlin& a, const Perlin& b) noexcept { return a.table_ == b.table_; }
    friend bool operator!=(const Perlin& a, const Perlin& b) noexcept { return !(a == b); }

    // ---- single-octave noise ---------------------------------------------------------------
    //
    // Every variant is 0 at integer lattice points and varies smoothly in between. All of them are
    // constexpr and noexcept.
    // Ranges: 1D and 2D lie in [-1, 1] exactly; 3D in [-1.0364, 1.0364] (the worst case over all
    // permutations; values beyond +-1 occupy a tiny fraction of space).

    constexpr Real noise(Real x) const noexcept {
        const auto [i, fx] = detail::locate(x);
        return noise1_cell(i, next(i), fx);
    }

    constexpr Real noise(Real x, Real y) const noexcept {
        const auto [i, fx] = detail::locate(x);
        const auto [j, fy] = detail::locate(y);
        return noise2_cell(i, next(i), j, next(j), fx, fy);
    }

    constexpr Real noise(Real x, Real y, Real z) const noexcept {
        const auto [i, fx] = detail::locate(x);
        const auto [j, fy] = detail::locate(y);
        const auto [k, fz] = detail::locate(z);
        return noise3_cell(i, next(i), j, next(j), k, next(k), fx, fy, fz);
    }

    // ---- tileable noise --------------------------------------------------------------------
    //
    // The lattice is wrapped after `period` cells (1 <= period; 0 is treated as 1), so that
    // noise_tiled(x + period, ...) == noise_tiled(x, ...) exactly: textures that repeat without a
    // seam. A period of 256 or more reproduces the plain noise only up to that wrap.

    constexpr Real noise_tiled(Real x, std::uint32_t period_x) const noexcept {
        const auto a = detail::locate_periodic(x, positive(period_x));
        return noise1_cell(wrap(a.cell), wrap(a.next), a.offset);
    }

    constexpr Real noise_tiled(Real x, Real y, std::uint32_t period_x, std::uint32_t period_y) const noexcept {
        const auto a = detail::locate_periodic(x, positive(period_x));
        const auto b = detail::locate_periodic(y, positive(period_y));
        return noise2_cell(wrap(a.cell), wrap(a.next), wrap(b.cell), wrap(b.next), a.offset, b.offset);
    }

    constexpr Real noise_tiled(Real x, Real y, Real z, std::uint32_t period_x, std::uint32_t period_y,
                               std::uint32_t period_z) const noexcept {
        const auto a = detail::locate_periodic(x, positive(period_x));
        const auto b = detail::locate_periodic(y, positive(period_y));
        const auto c = detail::locate_periodic(z, positive(period_z));
        return noise3_cell(wrap(a.cell), wrap(a.next), wrap(b.cell), wrap(b.next), wrap(c.cell), wrap(c.next),
                           a.offset, b.offset, c.offset);
    }

    // ---- fractal noise ---------------------------------------------------------------------
    //
    // fbm:            sum_{k < count} persistence^k * noise(lacunarity^k * p)
    // fbm_normalized: the same sum divided by sum_k persistence^k, so it stays in [-1, 1]
    //                 (1D, 2D) or [-1.0364, 1.0364] (3D)
    // turbulence:     sum_{k < count} persistence^k * |noise(lacunarity^k * p)|, always >= 0
    // ridged:         sum_{k < count} persistence^k * (1 - |noise(lacunarity^k * p)|)^2: sharp
    //                 crests along the zero set of the noise, in [0, about total_amplitude]
    // fbm_tiled, turbulence_tiled, ridged_tiled (2D; 1D: fbm_tiled only): the same sums of a
    //                 seamlessly repeating noise; the period of octave k is period * L^k cells, where L = max(1, round(lacunarity)) (an integer
    //                 frequency factor is what keeps every octave periodic)

    constexpr Real fbm(Real x, const Octaves& o = {}) const noexcept {
        return layered(o, [&](Real f) { return noise(x * f); });
    }
    constexpr Real fbm(Real x, Real y, const Octaves& o = {}) const noexcept {
        return layered(o, [&](Real f) { return noise(x * f, y * f); });
    }
    constexpr Real fbm(Real x, Real y, Real z, const Octaves& o = {}) const noexcept {
        return layered(o, [&](Real f) { return noise(x * f, y * f, z * f); });
    }

    constexpr Real fbm_normalized(Real x, const Octaves& o = {}) const noexcept { return fbm(x, o) / total_amplitude(o); }
    constexpr Real fbm_normalized(Real x, Real y, const Octaves& o = {}) const noexcept {
        return fbm(x, y, o) / total_amplitude(o);
    }
    constexpr Real fbm_normalized(Real x, Real y, Real z, const Octaves& o = {}) const noexcept {
        return fbm(x, y, z, o) / total_amplitude(o);
    }

    constexpr Real turbulence(Real x, const Octaves& o = {}) const noexcept {
        return layered(o, [&](Real f) { return abs_c(noise(x * f)); });
    }
    constexpr Real turbulence(Real x, Real y, const Octaves& o = {}) const noexcept {
        return layered(o, [&](Real f) { return abs_c(noise(x * f, y * f)); });
    }
    constexpr Real turbulence(Real x, Real y, Real z, const Octaves& o = {}) const noexcept {
        return layered(o, [&](Real f) { return abs_c(noise(x * f, y * f, z * f)); });
    }

    constexpr Real ridged(Real x, const Octaves& o = {}) const noexcept {
        return layered(o, [&](Real f) { return crest(noise(x * f)); });
    }
    constexpr Real ridged(Real x, Real y, const Octaves& o = {}) const noexcept {
        return layered(o, [&](Real f) { return crest(noise(x * f, y * f)); });
    }
    constexpr Real ridged(Real x, Real y, Real z, const Octaves& o = {}) const noexcept {
        return layered(o, [&](Real f) { return crest(noise(x * f, y * f, z * f)); });
    }

    Real turbulence_tiled(Real x, Real y, std::uint32_t period_x, std::uint32_t period_y,
                          const Octaves& o = {}) const noexcept {
        return layered_tiled(o, period_x, period_y, [&](Real f, std::uint32_t px, std::uint32_t py) {
            return abs_c(noise_tiled(x * f, y * f, px, py));
        });
    }
    Real ridged_tiled(Real x, Real y, std::uint32_t period_x, std::uint32_t period_y,
                      const Octaves& o = {}) const noexcept {
        return layered_tiled(o, period_x, period_y, [&](Real f, std::uint32_t px, std::uint32_t py) {
            return crest(noise_tiled(x * f, y * f, px, py));
        });
    }
    Real fbm_tiled(Real x, std::uint32_t period_x, const Octaves& o = {}) const noexcept {
        return layered_tiled(o, period_x, 1, [&](Real f, std::uint32_t px, std::uint32_t) {
            return noise_tiled(x * f, px);
        });
    }
    Real fbm_tiled(Real x, Real y, std::uint32_t period_x, std::uint32_t period_y, const Octaves& o = {}) const noexcept {
        return layered_tiled(o, period_x, period_y, [&](Real f, std::uint32_t px, std::uint32_t py) {
            return noise_tiled(x * f, y * f, px, py);
        });
    }

    // ---- batches ---------------------------------------------------------------------------
    //
    // fbm_grid fills out[row * width + col] with fbm(x0 + col * dx, y0 + row * dy, o), bit for bit
    // what the scalar call returns, but faster: octaves are the outer loop, so the row-dependent
    // part of the lattice work (cell, fade weight) is computed once per row and octave and the
    // inner loop over columns is a flat, branch-free loop the compiler can unroll. Does nothing
    // for a non-positive width or height.
    void fbm_grid(Real* out, int width, int height, Real x0, Real y0, Real dx, Real dy,
                  const Octaves& o = {}) const noexcept {
        if (width <= 0 || height <= 0 || out == nullptr) {
            return;
        }
        constexpr std::size_t kTile = 256;
        const auto w = static_cast<std::size_t>(width);
        // Per-tile scratch: the lattice cells, offsets and the four corner hashes of every column.
        std::array<std::uint8_t, kTile> cell_a{}, hash00{}, hash10{}, hash01{}, hash11{};
        std::array<Real, kTile> frac{};
        for (int row = 0; row < height; ++row) {
            Real* line = out + static_cast<std::size_t>(row) * w;
            const Real y = y0 + static_cast<Real>(row) * dy;
            std::fill(line, line + w, Real(0));
            Real amplitude = 1;
            Real frequency = 1;
            for (int k = 0; k < o.count; ++k) {
                const auto [j, fy] = detail::locate(y * frequency);
                const std::uint8_t j1 = next(j);
                const Real v = detail::fade(fy);
                const Real gy = fy - Real(1);
                for (std::size_t first = 0; first < w; first += kTile) {
                    const std::size_t n = std::min(kTile, w - first);
                    // Pass 1: cells and offsets (flat arithmetic loop).
                    for (std::size_t c = 0; c < n; ++c) {
                        const auto [i, fx] = detail::locate((x0 + static_cast<Real>(first + c) * dx) * frequency);
                        cell_a[c] = i;
                        frac[c] = fx;
                    }
                    // Pass 2: the table look-ups (gathers).
                    for (std::size_t c = 0; c < n; ++c) {
                        const unsigned a = table_[cell_a[c]];
                        const unsigned b = table_[next(cell_a[c])];
                        hash00[c] = table_[static_cast<std::uint8_t>(a + j)];
                        hash10[c] = table_[static_cast<std::uint8_t>(b + j)];
                        hash01[c] = table_[static_cast<std::uint8_t>(a + j1)];
                        hash11[c] = table_[static_cast<std::uint8_t>(b + j1)];
                    }
                    // Pass 3: gradients, fade and blending.
                    for (std::size_t c = 0; c < n; ++c) {
                        const Real fx = frac[c];
                        const Real gx = fx - Real(1);
                        const Real u = detail::fade(fx);
                        const Real bottom = detail::lerp(planar(hash00[c], fx, fy), planar(hash10[c], gx, fy), u);
                        const Real top = detail::lerp(planar(hash01[c], fx, gy), planar(hash11[c], gx, gy), u);
                        line[first + c] += amplitude * detail::lerp(bottom, top, v);
                    }
                }
                amplitude *= static_cast<Real>(o.persistence);
                frequency *= static_cast<Real>(o.lacunarity);
            }
        }
    }

    // sum_{k < count} persistence^k: the largest possible |fbm| for unit-range noise
    // (1 when count <= 0, so that dividing by it is always safe).
    static constexpr Real total_amplitude(const Octaves& o) noexcept {
        Real sum = 0;
        Real amplitude = 1;
        for (int k = 0; k < o.count; ++k) {
            sum += amplitude;
            amplitude *= static_cast<Real>(o.persistence);
        }
        return sum > Real(0) ? sum : Real(1);
    }

    // Maps [-1, 1] to [0, 1] and clamps anything outside.
    static constexpr Real to_unit(Real v) noexcept {
        return clamp(Real(0.5) * (v + Real(1)), Real(0), Real(1));
    }

    // ---- classic API -----------------------------------------------------------------------
    //
    // The same generator under the names of the widely used single-header Perlin noise API, so
    // code written against it compiles unchanged with `using PerlinNoise = gnoise::PerlinNoise`.
    //
    //   noiseND(...)                 [-1, 1] (the 3D value is clamped: it can exceed 1 by 3.6 %)
    //   noiseND_01(...)              the same remapped to [0, 1]
    //   octaveND(..., n, a = 0.5)    sum_{k < n} a^k noise(2^k p); may leave [-1, 1]
    //   octaveND_11(...)             clamped to [-1, 1]
    //   octaveND_01(...)             clamped, then remapped to [0, 1]
    //   normalizedOctaveND(...)      octaveND divided by sum_{k < n} a^k: in [-1, 1]
    //   normalizedOctaveND_01(...)   normalized, then remapped to [0, 1]
    //
    // (N = 1, 2, 3; n is the number of octaves.) `reseed`, `serialize` and `deserialize` are
    // set_seed / shuffle, permutation() and set_permutation().

    using value_type = Real;
    using state_type = Permutation;
    using default_random_engine = std::mt19937;
    using seed_type = typename default_random_engine::result_type;

    template <class URBG>
    void reseed(URBG&& engine) {
        shuffle(engine);
    }
    void reseed(seed_type seed) { set_seed(static_cast<std::uint32_t>(seed)); } // mt19937 uses the seed modulo 2^32

    constexpr const state_type& serialize() const noexcept { return table_; }
    // Returns false (and keeps the old state) if `state` is not a permutation of 0..255.
    bool deserialize(const state_type& state) noexcept { return set_permutation(state); }

    constexpr Real noise1D(Real x) const noexcept { return noise(x); }
    constexpr Real noise2D(Real x, Real y) const noexcept { return noise(x, y); }
    constexpr Real noise3D(Real x, Real y, Real z) const noexcept { return clamp(noise(x, y, z), Real(-1), Real(1)); }

    constexpr Real noise1D_01(Real x) const noexcept { return remap(noise1D(x)); }
    constexpr Real noise2D_01(Real x, Real y) const noexcept { return remap(noise2D(x, y)); }
    constexpr Real noise3D_01(Real x, Real y, Real z) const noexcept { return remap(noise3D(x, y, z)); }

    constexpr Real octave1D(Real x, std::int32_t octaves, Real persistence = Real(0.5)) const noexcept {
        return fbm(x, classic(octaves, persistence));
    }
    constexpr Real octave2D(Real x, Real y, std::int32_t octaves, Real persistence = Real(0.5)) const noexcept {
        return fbm(x, y, classic(octaves, persistence));
    }
    constexpr Real octave3D(Real x, Real y, Real z, std::int32_t octaves, Real persistence = Real(0.5)) const noexcept {
        return fbm(x, y, z, classic(octaves, persistence));
    }

    constexpr Real octave1D_11(Real x, std::int32_t octaves, Real persistence = Real(0.5)) const noexcept {
        return clamp(octave1D(x, octaves, persistence), Real(-1), Real(1));
    }
    constexpr Real octave2D_11(Real x, Real y, std::int32_t octaves, Real persistence = Real(0.5)) const noexcept {
        return clamp(octave2D(x, y, octaves, persistence), Real(-1), Real(1));
    }
    constexpr Real octave3D_11(Real x, Real y, Real z, std::int32_t octaves, Real persistence = Real(0.5)) const noexcept {
        return clamp(octave3D(x, y, z, octaves, persistence), Real(-1), Real(1));
    }

    constexpr Real octave1D_01(Real x, std::int32_t octaves, Real persistence = Real(0.5)) const noexcept {
        return remap(octave1D_11(x, octaves, persistence));
    }
    constexpr Real octave2D_01(Real x, Real y, std::int32_t octaves, Real persistence = Real(0.5)) const noexcept {
        return remap(octave2D_11(x, y, octaves, persistence));
    }
    constexpr Real octave3D_01(Real x, Real y, Real z, std::int32_t octaves, Real persistence = Real(0.5)) const noexcept {
        return remap(octave3D_11(x, y, z, octaves, persistence));
    }

    constexpr Real normalizedOctave1D(Real x, std::int32_t octaves, Real persistence = Real(0.5)) const noexcept {
        return fbm_normalized(x, classic(octaves, persistence));
    }
    constexpr Real normalizedOctave2D(Real x, Real y, std::int32_t octaves, Real persistence = Real(0.5)) const noexcept {
        return fbm_normalized(x, y, classic(octaves, persistence));
    }
    constexpr Real normalizedOctave3D(Real x, Real y, Real z, std::int32_t octaves,
                                      Real persistence = Real(0.5)) const noexcept {
        return clamp(fbm_normalized(x, y, z, classic(octaves, persistence)), Real(-1), Real(1));
    }

    constexpr Real normalizedOctave1D_01(Real x, std::int32_t octaves, Real persistence = Real(0.5)) const noexcept {
        return remap(normalizedOctave1D(x, octaves, persistence));
    }
    constexpr Real normalizedOctave2D_01(Real x, Real y, std::int32_t octaves, Real persistence = Real(0.5)) const noexcept {
        return remap(normalizedOctave2D(x, y, octaves, persistence));
    }
    constexpr Real normalizedOctave3D_01(Real x, Real y, Real z, std::int32_t octaves,
                                         Real persistence = Real(0.5)) const noexcept {
        return remap(normalizedOctave3D(x, y, z, octaves, persistence));
    }

private:
    Permutation table_{};

    static constexpr Real clamp(Real v, Real lo, Real hi) noexcept { return v < lo ? lo : (v > hi ? hi : v); }
    static constexpr Real remap(Real v) noexcept { return Real(0.5) * (v + Real(1)); }
    static constexpr Octaves classic(std::int32_t count, Real persistence) noexcept {
        return Octaves{count, static_cast<double>(persistence), 2.0};
    }

    static constexpr std::uint8_t next(std::uint8_t c) noexcept { return static_cast<std::uint8_t>(c + 1); }
    static constexpr std::uint32_t positive(std::uint32_t period) noexcept { return period == 0 ? 1u : period; }
    static constexpr std::uint8_t wrap(std::uint32_t cell) noexcept { return static_cast<std::uint8_t>(cell & 255u); }

    // Hash of a lattice point: nested look-ups, with 8-bit wrap-around addition between them.
    constexpr std::uint8_t at(unsigned index) const noexcept { return table_[static_cast<std::uint8_t>(index)]; }

    // The three cores take the two lattice cells along each axis (i, i + 1, ...) and the offsets
    // of the point inside the cell. They share the table look-ups of the corners that have the
    // same prefix: 1 + 2 + 4 hashes in 2D (instead of 4 x 2) and 2 + 4 + 8 in 3D (instead of 8 x 3).
    //
    // 1D gradients: 16 slopes evenly spaced in [-2, 2] (never 0). With |slope| <= 2 the blend
    // of two ramps is at most 1 in magnitude (reached at the cell centre).
    constexpr Real noise1_cell(std::uint8_t i, std::uint8_t i1, Real fx) const noexcept {
        const Real left = slope(table_[i]) * fx;
        const Real right = slope(table_[i1]) * (fx - Real(1));
        return detail::lerp(left, right, detail::fade(fx));
    }

    constexpr Real noise2_cell(std::uint8_t i, std::uint8_t i1, std::uint8_t j, std::uint8_t j1, Real fx,
                               Real fy) const noexcept {
        const Real u = detail::fade(fx);
        const Real v = detail::fade(fy);
        const Real gx = fx - Real(1);
        const Real gy = fy - Real(1);
        const unsigned a = table_[i];
        const unsigned b = table_[i1];
        const Real bottom = detail::lerp(planar(at(a + j), fx, fy), planar(at(b + j), gx, fy), u);
        const Real top = detail::lerp(planar(at(a + j1), fx, gy), planar(at(b + j1), gx, gy), u);
        return detail::lerp(bottom, top, v);
    }

    constexpr Real noise3_cell(std::uint8_t i, std::uint8_t i1, std::uint8_t j, std::uint8_t j1, std::uint8_t k,
                               std::uint8_t k1, Real fx, Real fy, Real fz) const noexcept {
        const Real u = detail::fade(fx);
        const Real v = detail::fade(fy);
        const Real w = detail::fade(fz);
        const Real gx = fx - Real(1);
        const Real gy = fy - Real(1);
        const Real gz = fz - Real(1);
        const unsigned a = table_[i];
        const unsigned b = table_[i1];
        const unsigned a0 = at(a + j), a1 = at(a + j1), b0 = at(b + j), b1 = at(b + j1);

        // Blend the eight corner contributions along x, then y, then z.
        const Real near_bottom = detail::lerp(spatial(at(a0 + k), fx, fy, fz), spatial(at(b0 + k), gx, fy, fz), u);
        const Real near_top = detail::lerp(spatial(at(a1 + k), fx, gy, fz), spatial(at(b1 + k), gx, gy, fz), u);
        const Real far_bottom = detail::lerp(spatial(at(a0 + k1), fx, fy, gz), spatial(at(b0 + k1), gx, fy, gz), u);
        const Real far_top = detail::lerp(spatial(at(a1 + k1), fx, gy, gz), spatial(at(b1 + k1), gx, gy, gz), u);
        return detail::lerp(detail::lerp(near_bottom, near_top, v), detail::lerp(far_bottom, far_top, v), w);
    }

    static constexpr Real slope(std::uint8_t h) noexcept {
        return static_cast<Real>(2 * (h & 15) - 15) / Real(7.5);
    }

    // 2D gradient of hash h dotted with the offset (dx, dy) from the lattice point.
    static constexpr Real planar(unsigned h, Real dx, Real dy) noexcept {
        const auto& g = detail::kPlanarGradients[h & 7];
        return static_cast<Real>(g[0]) * dx + static_cast<Real>(g[1]) * dy;
    }

    // 3D gradients: the cube-edge directions of the 2002 reference.
    static constexpr Real spatial(unsigned h, Real dx, Real dy, Real dz) noexcept {
        const auto& g = detail::kEdgeGradients[h & 15];
        return Real(g[0]) * dx + Real(g[1]) * dy + Real(g[2]) * dz;
    }

    static constexpr Real abs_c(Real v) noexcept { return v < Real(0) ? -v : v; }

    static constexpr Real crest(Real n) noexcept {
        const Real r = Real(1) - abs_c(n);
        return r * r;
    }

    template <class Sample>
    static constexpr Real layered(const Octaves& o, Sample&& sample) noexcept {
        Real sum = 0;
        Real amplitude = 1;
        Real frequency = 1;
        for (int k = 0; k < o.count; ++k) {
            sum += amplitude * sample(frequency);
            amplitude *= static_cast<Real>(o.persistence);
            frequency *= static_cast<Real>(o.lacunarity);
        }
        return sum;
    }

    // Octave sum with integer frequency factor L = max(1, round(lacunarity)): octave k samples at
    // L^k * p with periods (period_x * L^k, period_y * L^k), capped at 2^24 cells.
    template <class Sample>
    static Real layered_tiled(const Octaves& o, std::uint32_t period_x, std::uint32_t period_y,
                              Sample&& sample) noexcept {
        constexpr std::uint64_t cap = std::uint64_t(1) << 24;
        const double rounded = std::floor(o.lacunarity + 0.5);
        const std::uint64_t factor = rounded >= 2.0 ? (rounded > 1024.0 ? 1024u : static_cast<std::uint64_t>(rounded)) : 1u;
        Real sum = 0;
        Real amplitude = 1;
        std::uint64_t scale = 1;
        for (int k = 0; k < o.count; ++k) {
            const std::uint64_t px = std::min<std::uint64_t>(std::uint64_t(positive(period_x)) * scale, cap);
            const std::uint64_t py = std::min<std::uint64_t>(std::uint64_t(positive(period_y)) * scale, cap);
            sum += amplitude * sample(static_cast<Real>(scale), static_cast<std::uint32_t>(px),
                                      static_cast<std::uint32_t>(py));
            amplitude *= static_cast<Real>(o.persistence);
            scale = std::min<std::uint64_t>(scale * factor, cap);
        }
        return sum;
    }
};

using PerlinD = Perlin<double>;
using PerlinF = Perlin<float>;

// Names of the classic single-header API (see also PerlinNoise.hpp).
template <class Real>
using BasicPerlinNoise = Perlin<Real>;
using PerlinNoise = Perlin<double>;

} // namespace gnoise
