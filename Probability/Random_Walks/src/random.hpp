// Random numbers that are the same on every computer, so that a seed always gives the same walk.
#pragma once

#include <array>
#include <cstdint>

namespace walks {

inline constexpr double kPi = 3.14159265358979323846;

/// xoshiro128++ by Blackman and Vigna: 32 bits at a time, period 2^128 - 1.
class Random {
public:
    explicit Random(std::uint32_t seed) {
        for (std::uint32_t& word : state_) {
            // A counter with well-mixed bits: neighbouring seeds give unrelated sequences.
            std::uint32_t z = seed += 0x9e3779b9U;
            z = (z ^ (z >> 16)) * 0x85ebca6bU;
            z = (z ^ (z >> 13)) * 0xc2b2ae35U;
            word = z ^ (z >> 16);
        }
    }

    std::uint32_t bits() {
        const std::uint32_t result = turn(state_[0] + state_[3], 7) + state_[0], t = state_[1] << 9;
        state_[2] ^= state_[0], state_[3] ^= state_[1], state_[1] ^= state_[2], state_[0] ^= state_[3];
        state_[2] ^= t, state_[3] = turn(state_[3], 11);
        return result;
    }

    /// Evenly spread between 0 and 1, never exactly 0 or 1.
    double unit() { return (bits() + 0.5) / 4294967296.0; }

    /// One of 0, 1, ..., n - 1, all equally likely (up to n / 2^32).
    int below(int n) { return static_cast<int>(unit() * n); }

private:
    static std::uint32_t turn(std::uint32_t x, int by) { return (x << by) | (x >> (32 - by)); }
    std::array<std::uint32_t, 4> state_{};
};

}  // namespace walks
