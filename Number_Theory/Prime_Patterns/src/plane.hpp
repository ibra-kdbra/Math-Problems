// Primes in the plane: whole numbers a + b u, where u is i (Gauss) or a third root of 1 (Eisenstein). They factor into
// primes in just one way, as whole numbers do, but some primes of the line fall apart: 5 = (2 + i)(2 - i).
#pragma once

#include "primes.hpp"

#include <array>
#include <cstdlib>
#include <string>

namespace primes {

enum class Lattice { Gauss, Eisenstein };

/// a + b u
struct Whole {
    i64 a = 0, b = 0;
    bool operator==(const Whole& o) const { return a == o.a && b == o.b; }
    bool operator!=(const Whole& o) const { return !(*this == o); }
};

/// Both kinds at once: u * u = t u - 1 with t = 0 for i, and t = -1 for the third root of 1.
class Numbers {
public:
    explicit Numbers(Lattice kind) : kind_(kind), t_(kind == Lattice::Gauss ? 0 : -1) {}
    Lattice kind() const { return kind_; }

    Whole times(const Whole& p, const Whole& q) const { return {p.a * q.a - p.b * q.b, p.a * q.b + p.b * q.a + t_ * p.b * q.b}; }
    Whole mirrored(const Whole& p) const { return {p.a + t_ * p.b, -p.b}; }
    /// The square of the distance from 0. The norm of a product is the product of the norms.
    i64 norm(const Whole& p) const { return p.a * p.a + t_ * p.a * p.b + p.b * p.b; }
    double x(const Whole& p) const { return static_cast<double>(p.a) + 0.5 * static_cast<double>(t_ * p.b); }
    double y(const Whole& p) const { return (t_ == 0 ? 1.0 : std::sqrt(0.75)) * static_cast<double>(p.b); }
    /// The number closest to a place in the plane.
    Whole nearest(double px, double py) const {
        const double b = py / (t_ == 0 ? 1.0 : std::sqrt(0.75)), a = px - 0.5 * static_cast<double>(t_) * b;
        Whole best{};
        double least = 1e300;
        for (int i = 0; i < 2; ++i)
            for (int j = 0; j < 2; ++j) {
                const Whole w{static_cast<i64>(std::floor(a)) + i, static_cast<i64>(std::floor(b)) + j};
                const double d = (x(w) - px) * (x(w) - px) + (y(w) - py) * (y(w) - py);
                if (d < least) least = d, best = w;
            }
        return best;
    }

    /// Whether a prime of the line stays prime in the plane: 3, 7, 11 ... for Gauss, 2, 5, 11 ... for Eisenstein.
    bool stays(u64 p) const { return t_ == 0 ? p % 4 == 3 : p % 3 == 2; }
    /// Prime are the numbers whose norm is a prime, and the primes of the line that stay.
    bool prime(const Whole& w) const {
        const u64 n = static_cast<u64>(norm(w)), r = root(n);
        return r * r == n ? stays(r) && is_prime(r) : is_prime(n);
    }
    /// p / q if that is a whole number of this kind; otherwise q does not divide p, and the result is 0.
    Whole over(const Whole& p, const Whole& q) const {
        const Whole top = times(p, mirrored(q));
        const i64 n = norm(q);
        return top.a % n == 0 && top.b % n == 0 ? Whole{top.a / n, top.b / n} : Whole{};
    }
    /// Turns a number by a sixth or a quarter, until it lies between the directions 0 and 60 or 90 degrees.
    Whole turned_first(Whole w) const {
        const Whole turn = t_ == 0 ? Whole{0, 1} : Whole{1, 1};
        for (int i = 0; i < 6 && !(t_ == 0 ? w.a > 0 && w.b >= 0 : w.b >= 0 && w.a > w.b); ++i) w = times(w, turn);
        return w;
    }

    struct Factor {
        Whole prime;
        int power = 1;
    };
    struct Factors {
        Whole unit{1, 0};  ///< 1, -1, i ...
        std::vector<Factor> primes;
    };
    /// The prime factors of a number other than 0, the smallest first.
    Factors factors(Whole w) const {
        Factors all;
        u64 n = static_cast<u64>(norm(w));
        const auto split = [&](const Whole& q) {
            int power = 0;
            for (Whole next = over(w, q); next != Whole{}; next = over(w, q)) w = next, ++power;
            if (power > 0) all.primes.push_back({q, power});
        };
        const auto take = [&](u64 p) {
            while (n % p == 0) n /= p;
            if (stays(p)) return split({static_cast<i64>(p), 0});
            const Whole q = over_line(p);
            split(q);
            if (turned_first(mirrored(q)) != q) split(mirrored(q));  // 2 + i and 2 - i are two primes, 1 + i and 1 - i only one
        };
        for (u64 p = 2; p * p <= n; p += p == 2 ? 1 : 2)
            if (n % p == 0) take(p);
        if (n > 1) take(n);
        all.unit = w;
        return all;
    }

    std::string text(const Whole& w) const {
        const std::string u = t_ == 0 ? "i" : "w";
        if (w.b == 0) return std::to_string(w.a);
        const std::string part = (std::abs(w.b) == 1 ? "" : std::to_string(std::abs(w.b))) + u;
        if (w.a == 0) return (w.b < 0 ? "-" : "") + part;
        return std::to_string(w.a) + (w.b < 0 ? " - " : " + ") + part;
    }
    std::string text(const Factors& f) const {
        std::string s;
        const auto add = [&](const Whole& w, int power) {
            if (!s.empty()) s += " * ";
            s += w.a != 0 && w.b != 0 ? "(" + text(w) + ")" : text(w);
            if (power > 1) s += "^" + std::to_string(power);
        };
        if (f.unit != Whole{1, 0} || f.primes.empty()) add(f.unit, 1);
        for (const Factor& q : f.primes) add(q.prime, q.power);
        return s;
    }

private:
    /// A number with the norm p, for a prime p that does not stay prime.
    Whole over_line(u64 p) const {
        // a^2 - |t| a b + b^2 = p with a >= b >= 0: try every b.
        for (i64 b = 1;; ++b) {
            const i64 square = 4 * static_cast<i64>(p) - (4 - t_ * t_) * b * b, r = static_cast<i64>(root(static_cast<u64>(square)));
            if (r * r == square && (r - t_ * b) % 2 == 0) return turned_first({(r - t_ * b) / 2, b});
        }
    }

    Lattice kind_;
    i64 t_;
};

/// All primes within a distance of 0, and a walk on them.
class Plane {
public:
    Plane(Lattice kind, int reach) : numbers_(kind), reach_(reach), side_(2 * span() + 1), steps_(static_cast<std::size_t>(side_) * static_cast<std::size_t>(side_), kNothing) {
        const u64 most = static_cast<u64>(reach) * static_cast<u64>(reach);
        std::vector<bool> on_line(most + 1);
        for (const std::uint32_t p : primes_up_to(static_cast<std::uint32_t>(most))) on_line[p] = true;
        for (i64 p = 2; p <= reach; ++p)
            if (on_line[static_cast<std::size_t>(p)] && numbers_.stays(static_cast<u64>(p))) on_line[static_cast<std::size_t>(p * p)] = true;
        for (i64 b = -span(); b <= span(); ++b)
            for (i64 a = -span(); a <= span(); ++a) {
                const u64 n = static_cast<u64>(numbers_.norm({a, b}));
                if (n <= most && on_line[n]) steps_[place({a, b})] = kPrime, ++count_;
            }
    }
    const Numbers& numbers() const { return numbers_; }
    int reach() const { return reach_; }
    std::size_t count() const { return count_; }
    bool holds(const Whole& w) const { return numbers_.norm(w) <= static_cast<i64>(reach_) * reach_; }
    bool prime(const Whole& w) const { return holds(w) && steps_[place(w)] != kNothing; }
    /// Steps from the start of the walk, or -1 if it does not come here.
    int steps_to(const Whole& w) const { return holds(w) ? std::max(-1, int{steps_[place(w)]}) : -1; }

    struct Walk {
        std::size_t reached = 0;
        Whole farthest;
        int steps = 0;        ///< to the last prime
        bool ended = true;    ///< it came to its end; otherwise it left the plane as far as it is known
    };
    /// From the primes around 0 over all others that can be reached with jumps whose squared length is at most `jump`.
    Walk walk(int jump) {
        for (std::int16_t& s : steps_)
            if (s != kNothing) s = kPrime;
        std::vector<Whole> jumps, queue;
        const i64 far = 2 * static_cast<i64>(root(static_cast<u64>(jump))) + 1;
        for (i64 b = -far; b <= far; ++b)
            for (i64 a = -far; a <= far; ++a)
                if (const i64 n = numbers_.norm({a, b}); n > 0 && n <= jump) jumps.push_back({a, b});
        for (i64 b = -2; b <= 2; ++b)
            for (i64 a = -2; a <= 2; ++a)
                if (numbers_.norm({a, b}) == (numbers_.kind() == Lattice::Gauss ? 2 : 3)) queue.push_back({a, b}), steps_[place({a, b})] = 0;
        Walk walk;
        const double edge = reach_ - std::sqrt(jump);
        for (std::size_t i = 0; i < queue.size(); ++i) {
            const Whole here = queue[i];
            const i64 n = numbers_.norm(here), farthest = numbers_.norm(walk.farthest);
            const Whole first = numbers_.turned_first(here);
            if (n > farthest || (n == farthest && first.b < walk.farthest.b)) walk.farthest = first;
            if (std::sqrt(static_cast<double>(n)) > edge) walk.ended = false;
            walk.steps = steps_[place(here)];
            for (const Whole& j : jumps) {
                const Whole next{here.a + j.a, here.b + j.b};
                if (holds(next) && steps_[place(next)] == kPrime) steps_[place(next)] = static_cast<std::int16_t>(walk.steps + 1), queue.push_back(next);
            }
        }
        walk.reached = queue.size();
        return walk;
    }

private:
    static constexpr std::int16_t kNothing = -2, kPrime = -1;
    i64 span() const { return numbers_.kind() == Lattice::Gauss ? reach_ : static_cast<i64>(std::ceil(reach_ / std::sqrt(0.75))); }
    std::size_t place(const Whole& w) const { return static_cast<std::size_t>((w.b + span()) * side_ + w.a + span()); }

    Numbers numbers_;
    int reach_;
    i64 side_;
    std::vector<std::int16_t> steps_;
    std::size_t count_ = 0;
};

}  // namespace primes
