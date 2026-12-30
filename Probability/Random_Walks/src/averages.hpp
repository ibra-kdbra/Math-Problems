// Averages of many random numbers: they settle down, and their errors follow the bell curve. Unless there is no average.
#pragma once

#include "board.hpp"
#include "random.hpp"

#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>
#include <limits>
#include <vector>

namespace walks {

enum class Source {
    Die,      ///< 1 to 6
    Waiting,  ///< waiting times with mean 1: mostly short, some long
    Humps,    ///< between 0 and 1 or between 4 and 5
    Lottery,  ///< 100 once in a hundred times, else 0
    Cauchy,   ///< where a lamp that spins at random lights up a straight wall: it has no mean
};

struct SourceKind {
    Source source;
    const char *id, *name, *note;
    double mean, deviation;  ///< of one number; the deviation is infinite for Cauchy, whose "mean" is only its middle
    double low, high;        ///< the range that a chart shows
    double grain;            ///< all numbers are multiples of this; 0 if they can be anything
};
inline const std::array<SourceKind, 5> kSources{{
    {Source::Die, "die", "Die", "a fair die, 1 to 6", 3.5, std::sqrt(35.0 / 12), 0.5, 6.5, 1},
    {Source::Waiting, "waiting", "Waiting time", "mostly short, sometimes long, 1 on average", 1, 1, 0, 4, 0},
    {Source::Humps, "humps", "Two humps", "from 0 to 1 or from 4 to 5, never between", 2.5, std::sqrt(4 + 1.0 / 12), -0.5, 5.5, 0},
    {Source::Lottery, "lottery", "Lottery", "one ticket in a hundred wins 100", 1, std::sqrt(99.0), -1, 11, 100},
    {Source::Cauchy, "cauchy", "No average", "a lamp spins at random: where does it light the wall?", 0, std::numeric_limits<double>::infinity(), -15, 15, 0},
}};
inline const SourceKind& kind_of(Source s) { return kSources[static_cast<std::size_t>(s)]; }

/// The number that belongs to a u between 0 and 1. Evenly spread u give numbers with the chances of the source.
inline double number(Source source, double u) {
    switch (source) {
        case Source::Die: return 1 + std::floor(6 * u);
        case Source::Waiting: return -std::log(u);
        case Source::Humps: return u < 0.5 ? 2 * u : 3 + 2 * u;
        case Source::Lottery: return u < 0.01 ? 100 : 0;
        case Source::Cauchy: return std::tan(kPi * (u - 0.5));
    }
    return 0;
}

/// Sizes at which the averages are kept: every size up to 20, then steps of about 5 %, with a stop at 100.
inline std::vector<int> checkpoints(int most) {
    std::vector<int> sizes;
    for (int n = 1; n < most;) {
        sizes.push_back(n);
        const int next = std::max(n + 1, static_cast<int>(std::lround(n * 1.05)));
        n = n < 100 ? std::min(next, 100) : next;
    }
    sizes.push_back(most);
    return sizes;
}

/// Many people who each average their own numbers, and write down the average at every checkpoint.
class Averages {
public:
    Averages(Source source, int people, int most, std::uint32_t seed) : source_(source), people_(people), sizes_(checkpoints(most)), at_(sizes_.size(), std::vector<double>(static_cast<std::size_t>(people))) {
        Random random(seed);
        for (std::size_t p = 0; p < static_cast<std::size_t>(people); ++p) {
            double sum = 0;
            std::size_t next = 0;
            for (int n = 1; n <= most; ++n) {
                sum += number(source, random.unit());
                if (n == sizes_[next]) at_[next++][p] = sum / n;
            }
        }
    }

    Source source() const { return source_; }
    int people() const { return people_; }
    const std::vector<int>& sizes() const { return sizes_; }
    /// Everybody's average at a checkpoint.
    const std::vector<double>& at(std::size_t checkpoint) const { return at_[checkpoint]; }
    /// The last checkpoint of at most n numbers.
    std::size_t checkpoint(int n) const { return static_cast<std::size_t>(std::max<std::ptrdiff_t>(1, std::upper_bound(sizes_.begin(), sizes_.end(), n) - sizes_.begin())) - 1; }

private:
    Source source_;
    int people_;
    std::vector<int> sizes_;
    std::vector<std::vector<double>> at_;
};

/// What to expect for the averages of n numbers: sigma / sqrt(n), or infinity if there is no deviation.
inline double expected_deviation(Source source, int n) { return kind_of(source).deviation / std::sqrt(static_cast<double>(n)); }

/// The curve that the averages of n numbers follow: a bell, or for Cauchy always the curve of a single number.
inline double expected_density(Source source, int n, double x) {
    if (source == Source::Cauchy) return 1 / (kPi * (1 + x * x));
    return bell(x, kind_of(source).mean, expected_deviation(source, n));
}

/// Half of the range around the mean that holds 95 % of the averages, by the same curve.
inline double expected_reach(Source source, int n) { return source == Source::Cauchy ? std::tan(0.475 * kPi) : 1.959963984540054 * expected_deviation(source, n); }

/// Share of the averages of n numbers that lie within `reach` of the mean.
inline double share_within(const std::vector<double>& averages, double mean, double reach) {
    return static_cast<double>(std::count_if(averages.begin(), averages.end(), [&](double a) { return std::abs(a - mean) <= reach; })) / static_cast<double>(averages.size());
}

/// Bars for the averages of n numbers between low and high.
struct Bars {
    double first = 0, width = 0;  ///< left edge of the first bar, width of each
    std::vector<double> density;  ///< the area of a bar is its share of all averages
};
inline Bars bars(const std::vector<double>& averages, Source source, int n, double low, double high, int most) {
    // Averages of n die rolls are multiples of 1/n. Every bar takes in the same number of them, or the bars would be uneven.
    const double grain = kind_of(source).grain / n, even = (high - low) / most;
    Bars out;
    out.width = grain > 0 ? grain * std::max(1.0, std::ceil(even / grain - 1e-9)) : even;
    const double shift = grain / 2, start = std::floor((low + shift) / out.width);
    out.first = start * out.width - shift;
    out.density.assign(static_cast<std::size_t>(std::ceil((high - out.first) / out.width - 1e-9)), 0);
    for (const double a : averages) {
        const double at = std::floor((a - out.first) / out.width);
        if (at >= 0 && at < static_cast<double>(out.density.size())) out.density[static_cast<std::size_t>(at)] += 1 / (out.width * static_cast<double>(averages.size()));
    }
    return out;
}

/// The value with a share q of the numbers below it.
inline double quantile(std::vector<double> v, double q) {
    const std::ptrdiff_t k = static_cast<std::ptrdiff_t>(std::floor(q * static_cast<double>(v.size() - 1)));
    std::nth_element(v.begin(), v.begin() + k, v.end());
    return v[static_cast<std::size_t>(k)];
}

}  // namespace walks
