// Ulam's spiral: the whole numbers in a square spiral. Its diagonals are quadratic polynomials, and a formula of Hardy and
// Littlewood predicts how many primes each of them holds.
#pragma once

#include "primes.hpp"

#include <array>
#include <cstdlib>
#include <string>

namespace primes {

struct Cell {
    int x = 0, y = 0;
    bool operator==(const Cell& c) const { return x == c.x && y == c.y; }
    int ring() const { return std::max(std::abs(x), std::abs(y)); }
};

/// The place of a cell on the way out: 0 in the middle, then to the right, up, left and down.
inline i64 index_of(const Cell& c) {
    const i64 r = c.ring(), last = 4 * r * (r + 1);  // in the lower right corner of the ring
    if (c.y == -r) return last - (r - c.x);
    if (c.x == -r) return last - 2 * r - (r + c.y);
    if (c.y == r) return last - 4 * r - (r + c.x);
    return last - 6 * r - (r - c.y);
}
inline Cell cell_of(i64 index) {
    i64 r = static_cast<i64>(root(static_cast<u64>(index)) + 1) / 2;
    const i64 back = 4 * r * (r + 1) - index, side = r == 0 ? 0 : back / (2 * r), rest = back - 2 * r * side;
    const auto at = [](i64 x, i64 y) { return Cell{static_cast<int>(x), static_cast<int>(y)}; };
    switch (side) {
        case 0: return at(r - rest, -r);
        case 1: return at(-r, rest - r);
        case 2: return at(rest - r, r);
        default: return at(r, r - rest);
    }
}

/// One half of a diagonal, from the middle outwards. Its numbers are j^2 + j + c or j^2 + c, where j grows by 2.
struct Arm {
    bool rising = true;  ///< the diagonal goes up to the right: y = x + shift; otherwise y = shift - x
    bool right = true;   ///< its right half
    int shift = 0;
    bool operator==(const Arm& o) const { return rising == o.rising && right == o.right && shift == o.shift; }
    Cell at(int ring) const {
        // The far end of the diagonal in this ring lies on the side that the diagonal meets first.
        const bool on_side = rising ? (shift > 0) != right : (shift > 0) == right;
        const int x = right ? ring : -ring;
        if (shift == 0 || on_side) return {x, rising ? x + shift : shift - x};
        const int y = right == rising ? ring : -ring;
        return {rising ? y - shift : shift - y, y};
    }
    /// The ring where it begins. A corner at the lower right, where a ring closes, belongs to the left half.
    int first_ring() const { return std::max(1, rising && right && shift < 0 ? 1 - shift / 2 : (std::abs(shift) + 1) / 2); }
};
inline Arm arm_through(const Cell& c, bool rising) {
    const int shift = rising ? c.y - c.x : c.y + c.x;
    // Which end: the one that has this cell in its ring.
    for (const bool right : {true, false})
        if (const Arm arm{rising, right, shift}; arm.first_ring() <= c.ring() && arm.at(c.ring()) == c) return arm;
    return {rising, c.x >= 0, shift};
}

/// j^2 + j + c or j^2 + c for every second j.
struct Quadratic {
    bool plus_j = true, odd = true;  ///< odd: j is odd
    i64 c = 0;
    i64 at(i64 j) const { return j * j + (plus_j ? j : 0) + c; }
    bool even() const { return ((plus_j ? 0 : odd) + c) % 2 == 0; }  ///< all its values are even
    i64 discriminant() const { return plus_j ? 1 - 4 * c : -c; }     ///< without the factor 4 that every j^2 + c has
};
inline Quadratic polynomial_of(const Arm& arm, i64 start) {
    if (arm.rising) return {true, arm.right, start + (arm.right ? arm.shift : -arm.shift)};
    return {false, arm.right, arm.right ? start + arm.shift - 1 : start - arm.shift};
}

/// 1 if n is a square modulo the odd prime p, -1 if not, 0 if p divides it.
inline int legendre(i64 n, std::uint32_t p) {
    const i64 m = static_cast<i64>(p), rest = ((n % m) + m) % m;
    if (rest == 0) return 0;
    return power_mod(static_cast<u64>(rest), (p - 1) / 2, p) == 1 ? 1 : -1;
}

/// How often a value of the polynomial is prime, compared with any number of its size. Every small prime p has a say: it
/// divides 1 number in p in general, but here as many in p as the polynomial has roots modulo p.
inline double luck_of(const Quadratic& f, const std::vector<std::uint32_t>& small_primes) {
    const i64 d = f.discriminant();
    if (f.even() || is_square(d)) return 0;  // or the polynomial is a product
    double luck = 2;
    for (const std::uint32_t p : small_primes)
        if (p > 2) luck *= 1 - legendre(d, p) / (p - 1.0);
    return luck;
}

/// The spiral from `start` on, up to a ring.
class Spiral {
public:
    Spiral(u64 start, int rings) : start_(start), rings_(rings), divisors_(divisors_in(start, static_cast<std::size_t>(2 * rings + 1) * static_cast<std::size_t>(2 * rings + 1))) {}
    u64 start() const { return start_; }
    int rings() const { return rings_; }
    u64 number(const Cell& c) const { return start_ + static_cast<u64>(index_of(c)); }
    int divisors(const Cell& c) const { return divisors_[static_cast<std::size_t>(index_of(c))]; }
    bool prime(const Cell& c) const { return divisors(c) == 2; }
    bool holds(const Cell& c) const { return c.ring() <= rings_; }
    std::size_t count() const { return static_cast<std::size_t>(std::count(divisors_.begin(), divisors_.end(), 2)); }
    std::size_t numbers() const { return divisors_.size(); }

    struct Tally {
        int numbers = 0, primes = 0;
        double usual = 0;     ///< primes among as many numbers of the same size
        double luck = 0;      ///< how many times as many are expected here
        double expected() const { return luck * usual; }
    };
    /// Counts the primes on an arm and compares them with the prediction.
    Tally tally(const Arm& arm, const std::vector<std::uint32_t>& small_primes) const {
        Tally t;
        for (int r = arm.first_ring(); r <= rings_; ++r) {
            const Cell c = arm.at(r);
            const double n = static_cast<double>(number(c));
            ++t.numbers, t.primes += prime(c), t.usual += n < 3 ? 0.5 : 1 / std::log(n);
        }
        t.luck = luck_of(polynomial_of(arm, static_cast<i64>(start_)), small_primes);
        return t;
    }
    /// The arms on which most primes are expected, best first. The primes themselves have no say in it.
    std::vector<Arm> richest(std::size_t count) const {
        static const std::vector<std::uint32_t> few = primes_up_to(400);
        std::vector<std::pair<double, Arm>> all;
        for (int shift = -rings_; shift <= rings_; ++shift)
            for (const bool rising : {true, false})
                for (const bool right : {true, false}) {
                    const Arm arm{rising, right, shift};
                    const double length = rings_ - arm.first_ring() + 1;
                    all.push_back({length * luck_of(polynomial_of(arm, static_cast<i64>(start_)), few), arm});
                }
        count = std::min(count, all.size());
        std::partial_sort(all.begin(), all.begin() + static_cast<std::ptrdiff_t>(count), all.end(), [](const auto& a, const auto& b) { return a.first > b.first; });
        std::vector<Arm> best;
        for (std::size_t i = 0; i < count; ++i) best.push_back(all[i].second);
        return best;
    }

private:
    u64 start_;
    int rings_;
    std::vector<std::uint16_t> divisors_;
};

/// "j² + j + 41" in plain letters: "j^2 + j + 41".
inline std::string text_of(const Quadratic& f) {
    std::string s = f.plus_j ? "j^2 + j" : "j^2";
    if (f.c != 0) s += (f.c > 0 ? " + " : " - ") + std::to_string(std::abs(f.c));
    return s;
}

}  // namespace primes
