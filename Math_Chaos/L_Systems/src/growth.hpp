// How fast a system grows, exactly and without rewriting anything: letters are counted with a matrix.
#pragma once

#include "turtle.hpp"

#include <algorithm>
#include <cmath>
#include <optional>
#include <vector>

namespace lsys {

using Row = std::vector<double>;
using Matrix = std::vector<Row>;

inline Matrix times(const Matrix& a, const Matrix& b) {
    const std::size_t n = a.size();
    Matrix c(n, Row(n));
    for (std::size_t i = 0; i < n; ++i)
        for (std::size_t k = 0; k < n; ++k)
            if (a[i][k] != 0)
                for (std::size_t j = 0; j < n; ++j) c[i][j] += a[i][k] * b[k][j];
    return c;
}
inline Row times(const Matrix& a, const Row& v) {
    Row w(a.size());
    for (std::size_t i = 0; i < a.size(); ++i)
        for (std::size_t j = 0; j < v.size(); ++j) w[i] += a[i][j] * v[j];
    return w;
}
/// Divides by the largest entry and returns its logarithm; a matrix of zeros gives nothing.
inline std::optional<double> normalise(Matrix& m) {
    double largest = 0;
    for (const Row& row : m)
        for (const double x : row) largest = std::max(largest, std::abs(x));
    if (largest == 0) return std::nullopt;
    for (Row& row : m)
        for (double& x : row) x /= largest;
    return std::log(largest);
}

/// The largest size of an eigenvalue. By Gelfand's formula it is the limit of |M^n|^(1/n); squaring 60 times reaches
/// n = 2^60, where that is exact to the last digits.
inline double spectral_radius(Matrix m) {
    double log_size = 0;
    for (int i = 0; i < 60; ++i) {
        const std::optional<double> size = normalise(m);
        if (!size) return 0;
        log_size += std::ldexp(*size, -i);
        m = times(m, m);
    }
    return std::exp(log_size);
}
/// By how much M stretches v in the long run. This can be less than the spectral radius, when v has no part in the largest
/// eigenvalue: so M is looked at only in the space that v, Mv, MMv ... span (Arnoldi's method).
inline double long_run_stretch(const Matrix& m, Row v) {
    const auto dot_of = [](const Row& a, const Row& b) {
        double sum = 0;
        for (std::size_t i = 0; i < a.size(); ++i) sum += a[i] * b[i];
        return sum;
    };
    const double start = std::sqrt(dot_of(v, v));
    if (start == 0) return 0;
    for (double& x : v) x /= start;
    std::vector<Row> space{v};
    Matrix small(m.size(), Row(m.size()));
    for (std::size_t j = 0; j < m.size(); ++j) {
        Row w = times(m, space[j]);
        const double before = std::sqrt(dot_of(w, w));
        for (int round = 0; round < 2; ++round)  // twice, because rounding leaves a rest
            for (std::size_t i = 0; i <= j; ++i) {
                const double part = dot_of(space[i], w);
                small[i][j] += part;
                for (std::size_t k = 0; k < w.size(); ++k) w[k] -= part * space[i][k];
            }
        const double rest = std::sqrt(dot_of(w, w));
        if (rest <= 1e-9 * before || j + 1 == m.size()) break;
        small[j + 1][j] = rest;
        for (double& x : w) x /= rest;
        space.push_back(w);
    }
    return spectral_radius(small);
}

/// Counts every symbol after any number of steps. With chance in the rules these are averages over all plants.
class Growth {
public:
    explicit Growth(const System& system) : system_(system) {
        std::array<bool, 128> used{};
        system.each_word([&](const Word& word) {
            for (const Symbol& s : word) used[static_cast<std::size_t>(s.letter)] = true;
        });
        index_.fill(-1);
        for (std::size_t c = 0; c < 128; ++c)
            if (used[c]) index_[c] = static_cast<int>(letters_.size()), letters_.push_back(static_cast<char>(c));
        step_ = matrix(system.rules), end_ = matrix(system.ends);
    }

    /// Average number of each symbol in the word after `steps` steps, in the order of letters().
    std::vector<double> counts(int steps) const {
        std::vector<double> now(letters_.size());
        for (const Symbol& s : system_.axiom) ++now[at(s.letter)];
        for (int i = 0; i < steps; ++i) now = apply(now, step_);
        return apply(now, end_);
    }
    const std::vector<char>& letters() const { return letters_; }
    double length(int steps) const {
        double sum = 0;
        for (const double n : counts(steps)) sum += n;
        return sum;
    }
    double count(int steps, std::string_view which) const {
        const std::vector<double> all = counts(steps);
        double sum = 0;
        for (std::size_t i = 0; i < all.size(); ++i)
            if (which.find(letters_[i]) != std::string_view::npos) sum += all[i];
        return sum;
    }
    double lines(int steps) const { return count(steps, "FG"); }

    /// In the long run, every step multiplies the number of lines by this.
    double rate() const {
        // Only letters that come up, and that lead to a line, count.
        const std::size_t n = letters_.size();
        const std::vector<char> comes = coming();
        std::vector<char> leads(n);
        for (std::size_t i = 0; i < n; ++i) leads[i] = draws_line(letters_[i]);
        for (std::size_t round = 0; round < n; ++round)
            for (std::size_t i = 0; i < n; ++i)
                for (std::size_t j = 0; j < n; ++j)
                    if (leads[j] && step_[i][j] + end_[i][j] > 0) leads[i] = 1;
        Matrix m = step_;
        for (std::size_t i = 0; i < n; ++i)
            for (std::size_t j = 0; j < n; ++j)
                if (!comes[i] || !comes[j] || !leads[i] || !leads[j]) m[i][j] = 0;
        return spectral_radius(m);
    }

    /// With a rate of 1, the lines grow like a power of the number of steps; this is the power, 0 if they stay the same.
    std::optional<int> degree() const {
        if (std::abs(rate() - 1) > 1e-6) return std::nullopt;
        constexpr int kMany = 4096;
        return static_cast<int>(std::lround(std::log2(lines(2 * kMany) / lines(kMany))));
    }

    /// In the long run, every step multiplies the way that the letters carry the turtle by this. Branches in [ ] bring it
    /// nowhere. Not known with chance in the rules or with * (steps of other lengths).
    std::optional<double> scale() const {
        if (system_.random() || system_.uses("*")) return std::nullopt;
        const std::size_t n = letters_.size();
        const std::vector<char> comes = coming();
        // Per letter: how it turns the turtle, and how far it carries it, seen from the turtle.
        std::vector<Frame> turns(n);
        Row ways(3 * n);
        for (std::size_t i = 0; i < n; ++i) ways[3 * i] = draws_line(letters_[i]) || letters_[i] == 'f';
        // The sum of all lengths on the way. A way that is tiny against it leads back to where it began.
        Row path(n);
        for (std::size_t i = 0; i < n; ++i) path[i] = ways[3 * i];
        Matrix lengths;
        const auto go = [&](const Matrix& move) {
            ways = times(move, ways), path = times(lengths, path);
            for (std::size_t i = 0; i < 3 * n; ++i)
                if (std::abs(ways[i]) < kRounding * path[i / 3]) ways[i] = 0;
        };
        go(carry(system_.ends, turns, lengths));
        std::vector<std::vector<Frame>> seen{turns};
        std::vector<Row> before{ways};
        std::vector<Matrix> moves;
        for (int step = 0; step < 720; ++step) {
            moves.push_back(carry(system_.rules, turns, lengths));
            // Once the turns repeat, so do the matrices: the product over one period tells the rest.
            for (std::size_t k = 0; k < seen.size(); ++k) {
                bool same = true;
                for (std::size_t i = 0; i < n && same; ++i) same = size(seen[k][i].ahead - turns[i].ahead) + size(seen[k][i].left - turns[i].left) < 1e-7;
                if (!same) continue;
                Matrix all = moves[k];
                double log_size = 0;
                for (std::size_t j = k;;) {
                    const std::optional<double> part = normalise(all);
                    if (!part) return std::nullopt;
                    log_size += *part;
                    if (++j == moves.size()) break;
                    all = times(moves[j], all);
                }
                Row way = before[k];
                for (std::size_t i = 0; i < 3 * n; ++i)
                    if (!comes[i / 3]) way[i] = 0, all[i].assign(3 * n, 0);
                const double stretch = long_run_stretch(all, way);
                if (stretch == 0) return std::nullopt;
                return std::exp((std::log(stretch) + log_size) / static_cast<double>(moves.size() - k));
            }
            go(moves.back());
            seen.push_back(turns), before.push_back(ways);
        }
        return std::nullopt;
    }

    /// Similarity dimension: a drawing that is `scale` times as large holds `rate` times as many lines.
    std::optional<double> dimension() const {
        const std::optional<double> s = scale();
        const double r = rate();
        if (!s || *s < 1 + 1e-6 || r < 1 - 1e-9) return std::nullopt;
        return std::log(r) / std::log(*s);
    }

private:
    static constexpr double kRounding = 1e-12;
    /// Where a turtle looks after some turns, seen from where it looked before.
    struct Frame {
        Vec ahead{1, 0, 0}, left{0, 1, 0}, up{0, 0, 1};
        Vec seen(const Vec& v) const { return v.x * ahead + v.y * left + v.z * up; }
    };
    std::vector<char> coming() const {
        const std::size_t n = letters_.size();
        std::vector<char> comes(n);
        for (const Symbol& s : system_.axiom) comes[at(s.letter)] = 1;
        for (std::size_t round = 0; round < n; ++round)
            for (std::size_t i = 0; i < n; ++i)
                for (std::size_t j = 0; j < n; ++j)
                    if (comes[i] && step_[i][j] > 0) comes[j] = 1;
        return comes;
    }
    /// The way of a letter is the sum of the ways of the letters it becomes, each turned by what comes before it. Returns
    /// this sum as a matrix with 3 x 3 numbers per pair of letters, and brings `turns` up to date. `lengths` holds the sums
    /// without the turns.
    Matrix carry(const Rules& rules, std::vector<Frame>& turns, Matrix& lengths) const {
        const std::size_t n = letters_.size();
        Matrix move(3 * n, Row(3 * n));
        lengths.assign(n, Row(n));
        std::vector<Frame> after(n);
        for (std::size_t i = 0; i < n; ++i) {
            const std::vector<Choice>& choices = rules_of(rules, letters_[i]);
            Frame now;
            const auto add = [&](std::size_t letter, double length) {
                const std::array<Vec, 3> axes{now.ahead, now.left, now.up};
                lengths[i][letter] += std::abs(length);
                for (std::size_t k = 0; k < 3; ++k) {
                    move[3 * i][3 * letter + k] += length * axes[k].x;
                    move[3 * i + 1][3 * letter + k] += length * axes[k].y;
                    move[3 * i + 2][3 * letter + k] += length * axes[k].z;
                }
                now = {now.seen(turns[letter].ahead), now.seen(turns[letter].left), now.seen(turns[letter].up)};
            };
            if (choices.empty()) {
                if (is_letter(letters_[i])) add(i, 1);
            } else {
                int branch = 0;
                for (const Symbol& s : choices[0].word) {
                    branch += (s.letter == '[') - (s.letter == ']');
                    if (branch > 0 || s.letter == ']') continue;
                    const bool stays = rules_of(system_.rules, s.letter).empty() && rules_of(system_.ends, s.letter).empty();
                    if (is_letter(s.letter)) add(at(s.letter), stays ? s.value_or(1) : 1);
                    else turn_by(s, system_.angle, now.ahead, now.left, now.up);
                }
            }
            after[i] = now;
        }
        for (std::size_t i = 0; i < 3 * n; ++i)
            for (std::size_t j = 0; j < 3 * n; ++j)
                if (std::abs(move[i][j]) < kRounding * lengths[i / 3][j / 3]) move[i][j] = 0;
        turns = after;
        return move;
    }
    std::size_t at(char c) const { return static_cast<std::size_t>(index_[static_cast<std::size_t>(c)]); }
    Matrix matrix(const Rules& rules) const {
        const std::size_t n = letters_.size();
        Matrix m(n, Row(n));
        for (std::size_t i = 0; i < n; ++i) {
            const std::vector<Choice>& choices = rules_of(rules, letters_[i]);
            double total = 0;
            for (const Choice& choice : choices) total += choice.weight;
            if (choices.empty()) m[i][i] = 1;
            for (const Choice& choice : choices)
                for (const Symbol& s : choice.word) m[i][at(s.letter)] += choice.weight / total;
        }
        return m;
    }
    static std::vector<double> apply(const std::vector<double>& now, const Matrix& m) {
        std::vector<double> next(now.size());
        for (std::size_t i = 0; i < now.size(); ++i)
            for (std::size_t j = 0; j < now.size(); ++j) next[j] += now[i] * m[i][j];
        return next;
    }

    System system_;
    std::vector<char> letters_;
    std::array<int, 128> index_{};
    Matrix step_, end_;
};

}  // namespace lsys
