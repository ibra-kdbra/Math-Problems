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
// Requires C++17. No dependencies beyond the standard library.

#pragma once

#include <algorithm>
#include <array>
#include <cmath>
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
LatticeCoord<Real> locate(Real x) noexcept {
    const Real base = std::floor(x);
    // base mod 256 computed in floating point, so that huge or non-finite inputs never reach an
    // out-of-range integer conversion.
    Real wrapped = base - Real(256) * std::floor(base / Real(256));
    if (!(wrapped >= Real(0) && wrapped < Real(256))) {
        wrapped = Real(0);
    }
    return {static_cast<std::uint8_t>(static_cast<int>(wrapped)), x - base};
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
    // Every variant is 0 at integer lattice points and varies smoothly in between.
    // Ranges: 1D and 2D lie in [-1, 1] exactly; 3D in [-1.0364, 1.0364] (the worst case over all
    // permutations; values beyond +-1 occupy a tiny fraction of space).

    Real noise(Real x) const noexcept {
        const auto [i, fx] = detail::locate(x);
        // Each lattice point carries a random slope; the two linear ramps are blended by s(fx).
        const Real left = slope(hash(i)) * fx;
        const Real right = slope(hash(next(i))) * (fx - Real(1));
        return detail::lerp(left, right, detail::fade(fx));
    }

    Real noise(Real x, Real y) const noexcept {
        const auto [i, fx] = detail::locate(x);
        const auto [j, fy] = detail::locate(y);
        const Real u = detail::fade(fx);
        const Real v = detail::fade(fy);
        const Real bottom = detail::lerp(planar(hash(i, j), fx, fy),                        //
                                         planar(hash(next(i), j), fx - Real(1), fy), u);
        const Real top = detail::lerp(planar(hash(i, next(j)), fx, fy - Real(1)),             //
                                      planar(hash(next(i), next(j)), fx - Real(1), fy - Real(1)), u);
        return detail::lerp(bottom, top, v);
    }

    Real noise(Real x, Real y, Real z) const noexcept {
        const auto [i, fx] = detail::locate(x);
        const auto [j, fy] = detail::locate(y);
        const auto [k, fz] = detail::locate(z);
        const Real u = detail::fade(fx);
        const Real v = detail::fade(fy);
        const Real w = detail::fade(fz);
        const Real gx = fx - Real(1);
        const Real gy = fy - Real(1);
        const Real gz = fz - Real(1);
        const std::uint8_t i1 = next(i), j1 = next(j), k1 = next(k);

        // Blend the eight corner contributions along x, then y, then z.
        const Real near_bottom = detail::lerp(spatial(hash(i, j, k), fx, fy, fz), spatial(hash(i1, j, k), gx, fy, fz), u);
        const Real near_top = detail::lerp(spatial(hash(i, j1, k), fx, gy, fz), spatial(hash(i1, j1, k), gx, gy, fz), u);
        const Real far_bottom = detail::lerp(spatial(hash(i, j, k1), fx, fy, gz), spatial(hash(i1, j, k1), gx, fy, gz), u);
        const Real far_top = detail::lerp(spatial(hash(i, j1, k1), fx, gy, gz), spatial(hash(i1, j1, k1), gx, gy, gz), u);
        return detail::lerp(detail::lerp(near_bottom, near_top, v), detail::lerp(far_bottom, far_top, v), w);
    }

    // ---- fractal noise ---------------------------------------------------------------------
    //
    // fbm:            sum_{k < count} persistence^k * noise(lacunarity^k * p)
    // fbm_normalized: the same sum divided by sum_k persistence^k, so it stays in [-1, 1]
    //                 (1D, 2D) or [-1.0364, 1.0364] (3D)
    // turbulence:     sum_{k < count} persistence^k * |noise(lacunarity^k * p)|, always >= 0

    Real fbm(Real x, const Octaves& o = {}) const noexcept {
        return layered(o, [&](Real f) { return noise(x * f); });
    }
    Real fbm(Real x, Real y, const Octaves& o = {}) const noexcept {
        return layered(o, [&](Real f) { return noise(x * f, y * f); });
    }
    Real fbm(Real x, Real y, Real z, const Octaves& o = {}) const noexcept {
        return layered(o, [&](Real f) { return noise(x * f, y * f, z * f); });
    }

    Real fbm_normalized(Real x, const Octaves& o = {}) const noexcept { return fbm(x, o) / total_amplitude(o); }
    Real fbm_normalized(Real x, Real y, const Octaves& o = {}) const noexcept {
        return fbm(x, y, o) / total_amplitude(o);
    }
    Real fbm_normalized(Real x, Real y, Real z, const Octaves& o = {}) const noexcept {
        return fbm(x, y, z, o) / total_amplitude(o);
    }

    Real turbulence(Real x, const Octaves& o = {}) const noexcept {
        return layered(o, [&](Real f) { return std::abs(noise(x * f)); });
    }
    Real turbulence(Real x, Real y, const Octaves& o = {}) const noexcept {
        return layered(o, [&](Real f) { return std::abs(noise(x * f, y * f)); });
    }
    Real turbulence(Real x, Real y, Real z, const Octaves& o = {}) const noexcept {
        return layered(o, [&](Real f) { return std::abs(noise(x * f, y * f, z * f)); });
    }

    // sum_{k < count} persistence^k: the largest possible |fbm| for unit-range noise
    // (1 when count <= 0, so that dividing by it is always safe).
    static Real total_amplitude(const Octaves& o) noexcept {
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
        return std::clamp(Real(0.5) * (v + Real(1)), Real(0), Real(1));
    }

private:
    Permutation table_{};

    static constexpr std::uint8_t next(std::uint8_t c) noexcept { return static_cast<std::uint8_t>(c + 1); }

    // Hash of a lattice point: nested look-ups, with 8-bit wrap-around addition between them.
    std::uint8_t hash(std::uint8_t i) const noexcept { return table_[i]; }
    std::uint8_t hash(std::uint8_t i, std::uint8_t j) const noexcept {
        return table_[static_cast<std::uint8_t>(table_[i] + j)];
    }
    std::uint8_t hash(std::uint8_t i, std::uint8_t j, std::uint8_t k) const noexcept {
        return table_[static_cast<std::uint8_t>(hash(i, j) + k)];
    }

    // 1D gradients: 16 slopes evenly spaced in [-2, 2] (never 0). With |slope| <= 2 the blend
    // of two ramps is at most 1 in magnitude (reached at the cell centre).
    static constexpr Real slope(std::uint8_t h) noexcept {
        return static_cast<Real>(2 * (h & 15) - 15) / Real(7.5);
    }

    // 2D gradients: eight directions 45 degrees apart, all of length sqrt(2), dotted with the
    // offset (dx, dy) from the lattice point. The maximum of the blended noise is then 1.
    static Real planar(std::uint8_t h, Real dx, Real dy) noexcept {
        constexpr Real r = Real(1.4142135623730950488);
        switch (h & 7) {
        case 0: return dx + dy;
        case 1: return -dx + dy;
        case 2: return dx - dy;
        case 3: return -dx - dy;
        case 4: return r * dx;
        case 5: return -r * dx;
        case 6: return r * dy;
        default: return -r * dy;
        }
    }

    // 3D gradients: the cube-edge directions of the 2002 reference.
    static Real spatial(std::uint8_t h, Real dx, Real dy, Real dz) noexcept {
        const auto& g = detail::kEdgeGradients[h & 15];
        return Real(g[0]) * dx + Real(g[1]) * dy + Real(g[2]) * dz;
    }

    template <class Sample>
    static Real layered(const Octaves& o, Sample&& sample) noexcept {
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
};

using PerlinD = Perlin<double>;
using PerlinF = Perlin<float>;

} // namespace gnoise
