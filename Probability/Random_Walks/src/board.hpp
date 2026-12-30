// A Galton board: balls fall through rows of pegs, and at every peg chance sends them left or right.
#pragma once

#include "random.hpp"

#include <cmath>
#include <vector>

namespace walks {

inline constexpr int kMostRows = 60;

/// The chances of 0, 1, ..., n successes in n tries (the binomial distribution).
inline std::vector<double> binomial(int n, double p) {
    std::vector<double> chance;
    for (int k = 0; k <= n; ++k) {
        const double log_ways = std::lgamma(n + 1.0) - std::lgamma(k + 1.0) - std::lgamma(n - k + 1.0);
        chance.push_back(p <= 0 ? k == 0 : p >= 1 ? k == n : std::exp(log_ways + k * std::log(p) + (n - k) * std::log1p(-p)));
    }
    return chance;
}

/// Height of the bell curve with this mean and standard deviation.
inline double bell(double x, double mean, double deviation) {
    const double z = (x - mean) / deviation;
    return std::exp(-z * z / 2) / (deviation * std::sqrt(2 * kPi));
}

class Board {
public:
    Board(int rows, double right, std::uint32_t seed) : rows_(rows), right_(right), random_(seed), bins_(static_cast<std::size_t>(rows) + 1) {}

    /// The way of one ball: for every row, whether it goes right. The ball is not counted yet.
    std::vector<char> path() {
        std::vector<char> way(static_cast<std::size_t>(rows_));
        for (char& turn : way) turn = random_.unit() < right_;
        return way;
    }
    /// The ball lands in the bin that counts its turns to the right.
    void land(const std::vector<char>& way) {
        std::size_t bin = 0;
        for (const char turn : way) bin += static_cast<std::size_t>(turn);
        ++bins_[bin], ++balls_;
    }
    void drop(int balls) {
        while (balls-- > 0) land(path());
    }

    int rows() const { return rows_; }
    double right() const { return right_; }
    long long balls() const { return balls_; }
    const std::vector<long long>& bins() const { return bins_; }
    double mean() const { return moment([](double k) { return k; }); }
    double deviation() const {
        const double m = mean();
        return std::sqrt(moment([m](double k) { return (k - m) * (k - m); }));
    }
    double expected_mean() const { return rows_ * right_; }
    double expected_deviation() const { return std::sqrt(rows_ * right_ * (1 - right_)); }

private:
    template <class F> double moment(F f) const {
        double sum = 0;
        for (std::size_t k = 0; k < bins_.size(); ++k) sum += f(static_cast<double>(k)) * static_cast<double>(bins_[k]);
        return balls_ ? sum / static_cast<double>(balls_) : 0;
    }
    int rows_;
    double right_;
    Random random_;
    std::vector<long long> bins_;
    long long balls_ = 0;
};

}  // namespace walks
