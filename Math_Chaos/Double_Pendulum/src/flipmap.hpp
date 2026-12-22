// The flip map: for every pair of starting angles, at rest, the time until an arm first passes over the top.
#pragma once

#include "pendulum.hpp"

#include <array>
#include <atomic>
#include <cstdint>
#include <ostream>
#include <thread>
#include <vector>

namespace pendulum {

struct Rgb {
    std::uint8_t r, g, b;
};

class FlipMap {
public:
    /// The upper angle runs from -180 to 180 degrees to the right, the lower angle upwards. `size` is made even.
    FlipMap(const System& system, int size, double limit)
        : system_(system), size_(std::max(2, size + size % 2)), limit_(limit), h_(coarse_step(system)), seconds_(static_cast<std::size_t>(size_) * static_cast<std::size_t>(size_)) {}

    int size() const { return size_; }
    double limit() const { return limit_; }
    /// Starting angle in radians of a column (upper rod) or a row counted from the bottom (lower rod).
    double angle(int i) const { return kPi * (2.0 * i + 1 - size_) / size_; }
    double at(int column, int row) const { return seconds_[index(column, row)]; }

    /// Fills row `row` of the lower half, and the row of the upper half that mirrors it: a pendulum and its mirror
    /// image flip at the same moment.
    void compute(int row) {
        for (int x = 0; x < size_; ++x) {
            const float t = static_cast<float>(first_flip(system_, {angle(x), angle(row), 0, 0}, limit_, h_));
            seconds_[index(x, row)] = t;
            seconds_[index(size_ - 1 - x, size_ - 1 - row)] = t;
        }
    }
    /// The whole map on every core.
    void compute_all(unsigned threads = std::max(1U, std::thread::hardware_concurrency())) {
        std::atomic<int> next{0};
        std::vector<std::thread> pool;
        for (unsigned i = 0; i < threads; ++i)
            pool.emplace_back([&] {
                for (int row = next++; row < size_ / 2; row = next++) compute(row);
            });
        for (std::thread& t : pool) t.join();
    }

private:
    std::size_t index(int column, int row) const { return static_cast<std::size_t>(row) * static_cast<std::size_t>(size_) + static_cast<std::size_t>(column); }
    System system_;
    int size_;
    double limit_, h_;
    std::vector<float> seconds_;
};

/// Bright: flips at once. Dark violet: takes long. Black: not within the limit. Grey: too little energy to flip, ever.
inline Rgb flip_colour(double seconds, double limit) {
    if (seconds == kNeverFlips) return {74, 78, 88};
    if (seconds < 0) return {10, 8, 18};
    static constexpr std::array<std::array<double, 3>, 6> stops{{{255, 246, 196}, {254, 196, 94}, {240, 112, 74}, {186, 48, 110}, {104, 28, 122}, {40, 16, 74}}};
    constexpr double kQuickest = 0.4;
    const double u = std::clamp(std::log(std::max(seconds, kQuickest) / kQuickest) / std::log(std::max(limit, 1.0) / kQuickest), 0.0, 1.0) * (stops.size() - 1);
    const std::size_t i = std::min(static_cast<std::size_t>(u), stops.size() - 2);
    const double f = u - static_cast<double>(i);
    const auto mix = [&](std::size_t c) { return static_cast<std::uint8_t>(std::lround(stops[i][c] + f * (stops[i + 1][c] - stops[i][c]))); };
    return {mix(0), mix(1), mix(2)};
}

/// Writes the map as a 24-bit BMP image, which every system opens.
inline void write_bmp(std::ostream& out, const FlipMap& map) {
    const std::uint32_t n = static_cast<std::uint32_t>(map.size()), stride = (3 * n + 3) / 4 * 4;
    const auto number = [&](std::uint32_t value, int bytes) {
        for (int i = 0; i < bytes; ++i) out.put(static_cast<char>(value >> (8 * i) & 0xFF));
    };
    out.write("BM", 2);
    number(54 + stride * n, 4), number(0, 4), number(54, 4);
    number(40, 4), number(n, 4), number(n, 4), number(1, 2), number(24, 2), number(0, 4), number(stride * n, 4);
    number(2835, 4), number(2835, 4), number(0, 4), number(0, 4);
    for (int row = 0; row < map.size(); ++row) {  // a BMP starts with the bottom row, as the map does
        for (int x = 0; x < map.size(); ++x) {
            const Rgb c = flip_colour(map.at(x, row), map.limit());
            out.put(static_cast<char>(c.b)).put(static_cast<char>(c.g)).put(static_cast<char>(c.r));
        }
        number(0, static_cast<int>(stride - 3 * n));
    }
}

}  // namespace pendulum
