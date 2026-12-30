// The staircase of the primes, and the curve that follows it more and more closely as waves are added.
#pragma once

#include "zeta.hpp"

namespace primes {

inline constexpr int kMostZeros = 500;
/// Where each choice of the staircase ends.
inline constexpr std::array<int, 4> kEnds{30, 100, 300, 1000};

class Rebuilt {
public:
    /// Looks at `places` evenly spaced x from 2 to `end`.
    Rebuilt(int end, int places) : end_(end), sum_(static_cast<std::size_t>(places)), last_(sum_.size()), smooth_(sum_.size()) {
        for (int i = 0; i < places; ++i) roots_.push_back(roots_of(x(i))), smooth_[static_cast<std::size_t>(i)] = smooth_count(x(i));
        for (int n = 0, count = 0; n <= end; ++n) count += is_prime(static_cast<u64>(n)), count_.push_back(count);
        sum_ = smooth_;
    }
    int end() const { return end_; }
    int places() const { return static_cast<int>(sum_.size()); }
    double x(int place) const { return 2 + (end_ - 2.0) * place / std::max(1.0, static_cast<double>(sum_.size()) - 1); }
    int zeros() const { return zeros_; }
    /// Adds the wave of the next zero, which lies at the height gamma.
    void add(double gamma) {
        for (std::size_t i = 0; i < sum_.size(); ++i) last_[i] = wave(gamma, roots_[i]), sum_[i] += last_[i];
        ++zeros_;
    }
    void clear() { sum_ = smooth_, zeros_ = 0, std::fill(last_.begin(), last_.end(), 0.0); }
    double value(int place) const { return sum_[static_cast<std::size_t>(place)]; }
    double smooth(int place) const { return smooth_[static_cast<std::size_t>(place)]; }
    double last_wave(int place) const { return last_[static_cast<std::size_t>(place)]; }
    /// The primes up to x.
    int count(double at) const { return count_[static_cast<std::size_t>(std::clamp(static_cast<int>(at), 0, end_))]; }
    /// How far the curve is off, on average over all places.
    double miss() const {
        double sum = 0;
        for (int i = 0; i < places(); ++i) sum += std::abs(value(i) - count(x(i)));
        return sum / places();
    }

private:
    int end_, zeros_ = 0;
    std::vector<double> sum_, last_, smooth_;
    std::vector<std::vector<Root>> roots_;
    std::vector<int> count_;
};

}  // namespace primes
