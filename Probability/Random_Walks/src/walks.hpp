// Walkers that take random steps: how far they get, and whether they come home.
#pragma once

#include "random.hpp"

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdlib>
#include <limits>
#include <vector>

namespace walks {

/// Of all steps of a Levy flight, a share of L^-kTail is longer than L.
inline constexpr double kTail = 1.5;

enum class Step {
    Square,   ///< to one of the four neighbours on a square grid
    Any,      ///< one unit in any direction
    Forward,  ///< on the grid, but never straight back
    Levy,     ///< any direction, mostly short steps and now and then a very long one
};

struct StepKind {
    Step step;
    const char *id, *name, *note;
};
inline constexpr std::array<StepKind, 4> kSteps{{
    {Step::Square, "square", "Square grid", "one step north, south, east or west"},
    {Step::Any, "any", "Any direction", "steps of length 1 in any direction"},
    {Step::Forward, "forward", "Never back", "on the grid, but never straight back"},
    {Step::Levy, "levy", "Levy flight", "one step in 1000 is longer than 100"},
}};

/// Many walkers that start together at the origin and know nothing of each other.
class Crowd {
public:
    Crowd(Step kind, int walkers, std::uint32_t seed) : kind_(kind), random_(seed), x_(count(walkers)), y_(count(walkers)), heading_(count(walkers), -1), back_(count(walkers)) {}

    void step() {
        for (std::size_t i = 0; i < x_.size(); ++i) {
            if (kind_ == Step::Square || kind_ == Step::Forward) {
                // Headings 0 to 3 are east, north, west and south; "never back" turns left, right or not at all.
                int& h = heading_[i];
                h = kind_ == Step::Square || h < 0 ? random_.below(4) : (h + random_.below(3) + 3) % 4;
                x_[i] += h == 0 ? 1 : h == 2 ? -1 : 0;
                y_[i] += h == 1 ? 1 : h == 3 ? -1 : 0;
                if (x_[i] == 0 && y_[i] == 0) back_[i] = 1;
            } else {
                const double angle = 2 * kPi * random_.unit(), length = kind_ == Step::Levy ? std::pow(random_.unit(), -1 / kTail) : 1;
                x_[i] += length * std::cos(angle);
                y_[i] += length * std::sin(angle);
            }
        }
        ++steps_;
    }
    void step(int n) {
        while (n-- > 0) step();
    }

    Step kind() const { return kind_; }
    int steps() const { return steps_; }
    int walkers() const { return static_cast<int>(x_.size()); }
    double x(int i) const { return x_[static_cast<std::size_t>(i)]; }
    double y(int i) const { return y_[static_cast<std::size_t>(i)]; }

    /// Root of the mean squared distance from the start.
    double spread() const {
        double sum = 0;
        for (std::size_t i = 0; i < x_.size(); ++i) sum += x_[i] * x_[i] + y_[i] * y_[i];
        return std::sqrt(sum / walkers());
    }
    /// Share of the walkers that are at most this far from the start.
    double within(double radius) const {
        int n = 0;
        for (std::size_t i = 0; i < x_.size(); ++i) n += std::hypot(x_[i], y_[i]) <= radius;
        return static_cast<double>(n) / walkers();
    }
    /// Share of the walkers that have been at the start again; only on a grid can that happen.
    double been_back() const { return static_cast<double>(std::count(back_.begin(), back_.end(), 1)) / walkers(); }

private:
    static std::size_t count(int n) { return static_cast<std::size_t>(n); }
    Step kind_;
    Random random_;
    std::vector<double> x_, y_;
    std::vector<int> heading_;
    std::vector<char> back_;
    int steps_ = 0;
};

/// The exact mean squared distance after n steps; infinite for a Levy flight.
inline double mean_square(Step kind, int n) {
    if (kind == Step::Levy) return n == 0 ? 0 : std::numeric_limits<double>::infinity();
    if (kind != Step::Forward) return n;
    // Two steps that are k apart agree by (1/3)^k on average. Summing that over all pairs gives:
    return 2.0 * n - 1.5 * (1 - std::pow(3.0, -n));
}

/// Radius of the circle around the start that holds half of the walkers after many steps.
inline double half_radius(Step kind, int n) {
    if (kind != Step::Levy) return std::sqrt(mean_square(kind, n) * std::log(2.0));
    // The sum of n steps comes ever closer to a stable law: its size grows like n^(1/kTail). kMedian is the radius that
    // holds half of the law with characteristic function exp(-|k|^kTail); the tests compute it again.
    constexpr double kMedian = 1.6602955124736777;
    const double scale = std::pow(2.0, -kTail) * std::tgamma(1 - kTail / 2) / std::tgamma(1 + kTail / 2);
    return kMedian * std::pow(scale * n, 1 / kTail);
}

/// On the grid points of a line, the plane or space (1, 2 or 3 dimensions): the chance of having been back at the start
/// after 0, 2, 4, ... steps. An odd number of steps never ends there.
inline std::vector<double> chance_home(int dimension, int steps) {
    const std::size_t n = static_cast<std::size_t>(steps / 2) + 1;
    // at[m]: the chance of being at the start after 2m steps. On a line it is C(2m, m) / 4^m; the plane is two lines at
    // once (turn the grid by 45 degrees). For space the second factor follows from a recurrence between three terms.
    std::vector<double> at(n, 1), first(n, 0), back(n, 0);
    double line = 1, space = 1, before = 0;
    for (std::size_t m = 1; m < n; ++m) {
        const double k = static_cast<double>(m);
        line *= (2 * k - 1) / (2 * k);
        const double next = ((10 * k * k - 10 * k + 3) * space - (k - 1) * (k - 1) * before) / (9 * k * k);
        before = space, space = next;
        at[m] = dimension == 1 ? line : dimension == 2 ? line * line : line * space;
        // Being there after 2m steps means a first return after 2j steps and then a loop of the other 2(m - j).
        double loops = 0;
        for (std::size_t j = 1; j < m; ++j) loops += first[j] * at[m - j];
        first[m] = at[m] - loops;
        back[m] = back[m - 1] + first[m];
    }
    return back;
}
/// The chance of ever coming home in space, however long the walk (Polya, 1921). On a line and in the plane it is 1.
inline constexpr double kHomeInSpace = 0.3405373295509991;

/// The same chance measured: the share of walkers on a line, in the plane or in space that come back within `steps`.
inline double measure_home(int dimension, int steps, int walkers, std::uint32_t seed) {
    Random random(seed);
    int back = 0;
    for (int w = 0; w < walkers; ++w) {
        std::array<int, 3> at{};
        for (int n = 0; n < steps; ++n) {
            const int way = random.below(2 * dimension);
            at[static_cast<std::size_t>(way / 2)] += way % 2 ? 1 : -1;
            if (n % 2 && at == std::array<int, 3>{}) {
                ++back;
                break;
            }
        }
    }
    return static_cast<double>(back) / walkers;
}

}  // namespace walks
