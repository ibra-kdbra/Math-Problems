// Checks everything against slower and simpler ways to the same answer, and against published tables.
#include "picture.hpp"
#include "rebuilt.hpp"

#include <cstdio>
#include <set>
#include <sstream>
#include <string>

using namespace primes;

namespace {

int checks = 0, failures = 0;

void check(bool ok, const std::string& what) {
    ++checks;
    if (ok) return;
    ++failures;
    std::printf("FAILED: %s\n", what.c_str());
}
void near(double value, double expected, double tolerance, const std::string& what) {
    char text[200];
    std::snprintf(text, sizeof text, "%s: %.12g, expected %.12g", what.c_str(), value, expected);
    check(std::abs(value - expected) <= tolerance, text);
}
int divisors_of(u64 n) {
    int count = 0;
    for (u64 d = 1; d * d <= n; ++d) count += n % d != 0 ? 0 : d * d == n ? 1 : 2;
    return count;
}

void whole_numbers() {
    const std::vector<std::uint32_t> list = primes_up_to(5000);
    std::vector<std::uint32_t> slow;
    bool same = true, counts = true;
    for (std::uint32_t n = 0; n <= 5000; ++n) {
        const bool prime = divisors_of(n) == 2;
        if (prime) slow.push_back(n);
        same = same && is_prime(n) == prime;
        counts = counts && count_primes(n) == slow.size();
    }
    check(same && list == slow, "the primes up to 5000");
    check(counts, "how many there are up to every number to 5000");
    check(primes_up_to(1).empty() && primes_up_to(2).size() == 1 && primes_up_to(9).size() == 4 && primes_up_to(25).size() == 9, "up to 1, 2, 9 and 25");
    // Large primes, and composites that fool the test for many bases.
    for (const u64 p : {2147483647ULL, 999999999989ULL, 2305843009213693951ULL, 18446744073709551557ULL}) check(is_prime(p), std::to_string(p) + " is prime");
    for (const u64 n : {3215031751ULL, 341550071728321ULL, 3825123056546413051ULL, 18446744073709551615ULL, 2147483647ULL * 2147483629ULL}) check(!is_prime(n), std::to_string(n) + " is not");
    for (const auto& [n, count] : {std::pair<u64, u64>{100, 25}, {1000000, 78498}, {1000000000, 50847534}, {10000000000ULL, 455052511}})
        check(count_primes(n) == count, "primes up to " + std::to_string(n));
    for (const u64 low : {u64{0}, u64{9999800000}, kMostSieved - 100}) {
        const auto found = divisors_in(low, 200);
        bool ok = found.size() == 200;
        for (std::size_t i = low == 0 ? 1 : 0; ok && i < found.size(); ++i) ok = static_cast<int>(found[i]) == divisors_of(low + i);
        check(ok, "divisors from " + std::to_string(low));
    }
    for (const u64 r : {1ULL, 3037000499ULL, 4294967295ULL}) check(root(r * r) == r && root(r * r - 1) == r - 1, "the root of " + std::to_string(r * r));
    check(is_square(0) && is_square(1000000) && !is_square(999999) && !is_square(-4), "squares");
}

void on_the_spiral() {
    // Wind it up step by step: right 1, up 1, left 2, down 2, right 3 and so on.
    Cell at;
    i64 index = 0;
    bool same = cell_of(0) == at && index_of(at) == 0;
    for (int length = 1, turn = 0; length < 120; ++turn, length += turn % 2 == 0)
        for (int i = 0; i < length; ++i) {
            at.x += std::array<int, 4>{1, 0, -1, 0}[static_cast<std::size_t>(turn % 4)], at.y += std::array<int, 4>{0, 1, 0, -1}[static_cast<std::size_t>(turn % 4)];
            ++index;
            same = same && cell_of(index) == at && index_of(at) == index;
        }
    check(same && index > 13000, "cells and numbers of the spiral");

    // Along each half diagonal the numbers are the values of its polynomial.
    const int rings = 25;
    for (const u64 start : {u64{0}, u64{1}, u64{41}, u64{1000}}) {
        const Spiral s(start, rings);
        int wrong = 0, lost = 0;
        for (int y = -rings; y <= rings; ++y)
            for (int x = -rings; x <= rings; ++x)
                for (const bool rising : {true, false}) {
                    const Cell c{x, y};
                    if (c.ring() == 0) continue;
                    const Arm arm = arm_through(c, rising);
                    if (!(arm.at(c.ring()) == c) || arm.first_ring() > c.ring()) ++lost;
                    const Quadratic f = polynomial_of(arm, static_cast<i64>(start));
                    bool hit = false;
                    for (i64 j = f.odd; j <= 2 * rings + 1; j += 2) hit = hit || j * j + (f.plus_j ? j : 0) + f.c == static_cast<i64>(s.number(c));
                    if (!hit) ++wrong;
                }
        check(lost == 0, "every cell lies on its half diagonals, from " + std::to_string(start));
        check(wrong == 0, "the polynomials of the half diagonals, from " + std::to_string(start));
        std::size_t count = 0;
        for (std::size_t i = 0; i < s.numbers(); ++i) count += divisors_of(start + i) == 2;
        check(s.count() == count, "primes on the spiral from " + std::to_string(start));
        for (int ring : {1, 7, rings}) {
            const Cell c{ring, -ring};
            check(s.number(c) == start + static_cast<u64>(index_of(c)) && s.prime(c) == is_prime(s.number(c)), "a corner");
        }
    }
    const Arm euler = arm_through({5, 5}, true);
    check(euler.at(5) == Cell{5, 5} && euler.first_ring() == 1 && polynomial_of(euler, 41).c == 41, "the diagonal of Euler's polynomial");
    check(text_of(polynomial_of(euler, 41)) == "j^2 + j + 41", "its name");
    check(text_of({false, true, -2}) == "j^2 - 2" && text_of({true, false, 0}) == "j^2 + j", "other names");
}

void chances() {
    // Legendre's symbol against all squares.
    for (const std::uint32_t p : {3U, 7U, 13U, 101U}) {
        std::set<i64> squares;
        for (i64 x = 1; x < p; ++x) squares.insert(x * x % p);
        bool same = true;
        for (i64 n = -200; n <= 200; ++n) {
            const i64 r = (n % p + p) % p;
            same = same && legendre(n, p) == (r == 0 ? 0 : squares.count(r) ? 1 : -1);
        }
        check(same, "squares modulo " + std::to_string(p));
    }
    const std::vector<std::uint32_t> many = primes_up_to(2000000);
    near(luck_of({true, false, 41}, many), 6.6395, 0.004, "j^2 + j + 41 (published: 6.6395)");
    near(luck_of({false, false, 1}, many), 2 * 1.37281, 0.002, "j^2 + 1 for even j (published: 1.37281 for all j)");
    check(luck_of({false, true, 1}, many) == 0 && luck_of({true, true, 2}, many) == 0, "only even numbers");
    check(luck_of({false, true, -4}, many) == 0 && luck_of({true, true, -6}, many) == 0, "polynomials with factors");

    const std::vector<std::uint32_t> small_primes = primes_up_to(20000);
    const Spiral s(1, 300);
    const auto best = s.richest(10);
    int counted = 0, slow = 0;
    double expected = 0, usual = 0;
    for (const Arm& arm : best) {
        const Spiral::Tally t = s.tally(arm, small_primes);
        counted += t.primes, expected += t.expected(), usual += t.usual;
        for (int r = arm.first_ring(); r <= 300; ++r) slow += is_prime(s.number(arm.at(r)));
    }
    check(best.size() == 10 && counted == slow, "primes on the richest half diagonals");
    near(counted, expected, 4 * std::sqrt(expected), "and how many were predicted");
    check(counted > 4 * usual, "far more than elsewhere");
    // Together all half diagonals through one ring predict what the whole spiral has.
    double sum = 0, there = 0;
    for (int x = -299; x <= 299; ++x)
        if (const Arm arm = arm_through({x, 300}, true); arm.at(300) == Cell{x, 300}) {
            const Spiral::Tally t = s.tally(arm, small_primes);
            sum += t.expected(), there += t.primes;
        }
    near(there, sum, 4 * std::sqrt(sum), "all half diagonals that end at the top");
}

void in_the_plane() {
    for (const Lattice kind : {Lattice::Gauss, Lattice::Eisenstein}) {
        const Numbers n(kind);
        const std::string name = kind == Lattice::Gauss ? " (Gauss)" : " (Eisenstein)";
        // A number is prime if no number of smaller norm, apart from the units, divides it.
        std::vector<Whole> all;
        for (i64 b = -14; b <= 14; ++b)
            for (i64 a = -14; a <= 14; ++a) all.push_back({a, b});
        const auto composite = [&](const Whole& w) {
            for (const Whole& q : all)
                if (const i64 size = n.norm(q); size > 1 && size * size <= n.norm(w) && !(n.over(w, q) == Whole{})) return true;
            return n.norm(w) <= 1;
        };
        Plane p(kind, 40);
        int wrong = 0, bad = 0, off = 0;
        for (const Whole& w : all) {
            if (n.prime(w) == composite(w) || p.prime(w) != n.prime(w)) ++wrong;
            for (const double way : {0.4, 1.9, 3.5, 5.1})
                if (!(n.nearest(n.x(w) + 0.45 * std::cos(way), n.y(w) + 0.45 * std::sin(way)) == w)) ++off;
            near(std::hypot(n.x(w), n.y(w)), std::sqrt(static_cast<double>(n.norm(w))), 1e-9, "norm");
            if (n.norm(w) == 0) continue;
            const auto f = n.factors(w);
            Whole product = f.unit;
            for (const auto& q : f.primes) {
                if (!n.prime(q.prime)) ++bad;
                for (int i = 0; i < q.power; ++i) product = n.times(product, q.prime);
            }
            if (!(product == w) || n.norm(f.unit) != 1) ++bad;
        }
        check(wrong == 0, "primes in the plane" + name), check(bad == 0, "factors" + name), check(off == 0, "the nearest number" + name);
        // The whole plane looks the same after a turn, and so does the walk.
        const Plane::Walk walk = p.walk(kind == Lattice::Gauss ? 2 : 3);
        const Whole turn = kind == Lattice::Gauss ? Whole{0, 1} : Whole{1, 1};
        bool same = true;
        std::size_t count = 0;
        for (i64 b = -60; b <= 60; ++b)
            for (i64 a = -60; a <= 60; ++a) {
                const Whole w{a, b};
                if (p.prime(w)) ++count;
                same = same && p.steps_to(w) == p.steps_to(n.times(w, turn));
            }
        check(same && walk.reached > 0, "the walk looks the same after a turn" + name);
        check(count == p.count(), "the count of the primes" + name);
    }
    const Numbers gauss(Lattice::Gauss), eisenstein(Lattice::Eisenstein);
    check(gauss.text(gauss.factors({7, 4})) == "i * (2 - i) * (3 - 2i)" && gauss.text(gauss.factors({-60, 0})) == "(1 + i)^4 * 3 * (2 + i) * (2 - i)", "factors in words");
    check(gauss.text(gauss.factors({0, 1})) == "i" && gauss.text(gauss.factors({1, 0})) == "1" && eisenstein.text(eisenstein.factors({3, 0})) == "-w * (2 + w)^2", "units in words");
    check(gauss.text(Whole{}) == "0" && gauss.text(Whole{-3, -1}) == "-3 - i" && eisenstein.text(Whole{0, 5}) == "5w", "numbers in words");

    // How far a walk leads: the values in "A Stroll Through the Gaussian Primes" (Gethner, Wagon, Wick 1998).
    Plane p(Lattice::Gauss, 1100);
    struct Known {
        int jump;
        std::size_t reached;
        Whole farthest;
        int steps;
    };
    for (const Known& k : {Known{1, 12, {2, 1}, 1}, Known{2, 100, {11, 4}, 10}, Known{4, 720, {42, 17}, 33}, Known{8, 2996, {84, 41}, 55}, Known{10, 249508, {976, 311}, 535}}) {
        const Plane::Walk walk = p.walk(k.jump);
        check(walk.ended && walk.reached == k.reached && walk.farthest == k.farthest && walk.steps == k.steps, "the walk with jumps of root " + std::to_string(k.jump));
    }
    check(!Plane(Lattice::Gauss, 100).walk(10).ended, "a walk that leaves the picture");
}

void zeta() {
    near(zeta_real(2), kPi * kPi / 6, 1e-14, "zeta(2)"), near(zeta_real(3), 1.2020569031595942854, 1e-14, "zeta(3)"), near(zeta_real(20), 1.0000009539620339, 1e-15, "zeta(20)");
    near(zeta_on_line(0).real(), -1.4603545088095868, 1e-12, "zeta(1/2)");
    for (const auto& [t, turns] : {std::pair<double, int>{9.6669080561, -1}, {17.8455995405, 0}, {23.1702827012, 1}, {27.6701822178, 2}}) near(theta(t), turns * kPi, 1e-7, "the points of Gram");
    const std::vector<double> heights = zeros(1000);
    // Published by A. Odlyzko.
    for (const auto& [n, height] : {std::pair<std::size_t, double>{1, 14.134725141734693790}, {2, 21.022039638771554993}, {3, 25.010857580145688763}, {10, 49.773832477672302182}, {100, 236.524229665816205802}, {1000, 1419.422480945995686}})
        near(heights[n - 1], height, 1e-10, "zero " + std::to_string(n));
    // None is missing: 1 + theta / pi zeros are expected below a height, and on average that is exact.
    double off = 0;
    for (std::size_t i = 0; i < heights.size(); ++i) {
        const double gap = static_cast<double>(i) + 0.5 - 1 - theta(heights[i]) / kPi;
        off += gap;
        if (std::abs(gap) > 1.1) check(false, "a zero is missing or counted twice near " + std::to_string(heights[i]));
    }
    near(off / 1000, 0, 0.01, "the number of zeros");
}

void estimates() {
    near(log_integral(2), 1.0451637801174927848, 1e-13, "li(2)"), near(log_integral(1e12), 37607950280.804933, 1e-3, "li(10^12)");
    near(riemann_count(100), 25.6616332669, 1e-8, "R(100)"), near(riemann_count(1e6), 78527.3994291, 1e-5, "R(10^6)");
    const std::string signs = "+--0-+-00+-0-++0-0-0++-00+00---0+++0-++0---00+-000+0-";
    bool same = true;
    for (int n = 1; n <= 53; ++n) {
        const char c = moebius(n) == 0 ? '0' : moebius(n) > 0 ? '+' : '-';
        same = same && c == signs[static_cast<std::size_t>(n) - 1];
    }
    check(same, "Moebius' function to 53");
    // The exponential integral against its own series, and across the change of method.
    for (const Complex z : {Complex(0.35, 9.8), Complex(1, 5), Complex(0.4, -7)}) {
        Complex sum = kEuler + std::log(z) - Complex(0, z.imag() > 0 ? kPi : -kPi), term = 1;
        for (int k = 1; k < 120; ++k) term *= z / static_cast<double>(k), sum += term / static_cast<double>(k);
        near(std::abs(exponential_integral(z) - sum), 0, 1e-11, "Ei near " + std::to_string(z.imag()));
    }
    for (const double size : {12.0, 30.0}) {  // its derivative e^z / z, across the places where the number of terms changes
        const Complex z(0.5, size), step(0, 1e-3);
        near(std::abs((exponential_integral(z + step) - exponential_integral(z - step)) / (2.0 * step) - std::exp(z) / z), 0, 1e-7, "Ei near " + std::to_string(size));
    }
    for (const double z : {0.1, 0.999, 1.001, 5.0}) {
        double sum = 0;  // the integral of e^-t / t from z on, with t = z e^s
        const double h = 0.001;
        for (int i = 0; i < 9000; ++i) sum += std::exp(-z * std::exp((i + 0.5) * h)) * h;
        near(exponential_rest(z), sum, 1e-7, "the rest from " + std::to_string(z));
    }
}

void staircase() {
    const std::vector<double> heights = zeros(kMostZeros);
    for (const int end : {30, 100}) {
        Rebuilt curve(end, 700);
        double before = curve.miss();
        check(before > 0.29, "without waves it is far off");
        for (const int stage : {20, 100, 500}) {
            while (curve.zeros() < stage) curve.add(heights[static_cast<std::size_t>(curve.zeros())]);
            const double now = curve.miss();
            check(now < 0.75 * before, "closer with " + std::to_string(stage) + " zeros, up to " + std::to_string(end));
            before = now;
        }
        check(before < 0.05, "500 zeros up to " + std::to_string(end));
        bool flat = true;  // between two steps, away from them
        for (int i = 0; i < curve.places(); ++i) {
            const double x = curve.x(i);
            const int count = curve.count(x);
            if (curve.count(std::max(0.0, x - 0.9)) == count && curve.count(x + 0.9) == count && x + 1 < end) flat = flat && std::abs(curve.value(i) - count) < 0.12;
        }
        check(flat, "level between the steps, up to " + std::to_string(end));
        curve.clear();
        check(curve.zeros() == 0 && curve.value(300) == curve.smooth(300), "back to the start");
    }
    const Rebuilt curve(1000, 50);
    check(curve.count(1000) == 168 && curve.count(1.9) == 0 && curve.count(2) == 1 && curve.x(0) == 2 && curve.x(49) == 1000, "the staircase itself");
    // Before the first wave the curve runs through the middle, and close to Riemann's R(x).
    for (const double x : {50.0, 400.0, 1000.0}) near(smooth_count(x), riemann_count(x), 0.06, "smooth count");
    // No jump where another root starts to count: x = 1.5^n.
    for (int n = 2; n < 15; ++n) near(smooth_count(std::pow(1.5, n) * 1.0000001), smooth_count(std::pow(1.5, n) * 0.9999999), 1e-5, "no edge in the curve");
}

void pictures() {
    check(ramp(0) == Rgb{54, 105, 235} && ramp(1) == Rgb{252, 222, 110} && ramp(-3) == ramp(0) && ramp(0.5) == Rgb{226, 70, 118}, "colours from first to last");
    const Spiral s(1, 5);
    const View view{0, 0, 11};
    const Picture plain = picture_of(s, view, 110, 110, false, {}, 1);
    const auto pixel = [](const Picture& p, int x, int y) { return p.at(55 + 10 * x, 55 - 10 * y); };
    check(pixel(plain, 1, 0) == kPrimeColour && pixel(plain, 1, 1) == kPrimeColour && pixel(plain, 0, 0) == kPaper && pixel(plain, 0, 1) == kPaper && pixel(plain, -1, 1) == kPrimeColour, "2, 3 and 5 are bright, 1 and 4 are not");
    const Picture marked = picture_of(s, view, 110, 110, false, {arm_through({3, 3}, true)}, 1);
    check(pixel(marked, 1, 1) == ramp(1) && pixel(marked, 3, 3) == ramp(1) && !(pixel(marked, 2, 2) == kPaper) && pixel(marked, 1, 0) == kPrimeColour, "a marked half diagonal");
    const Picture divisors = picture_of(s, view, 110, 110, true, {}, 1);
    check(pixel(divisors, 0, 1) == ramp(std::log2(1.5) / 6) && pixel(divisors, 1, 0) == kPrimeColour, "4 has three divisors");
    Plane plane(Lattice::Gauss, 12);
    const Plane::Walk walk = plane.walk(1);
    const Picture seen = picture_of(plane, walk, view, 110, 110, 1);
    check(pixel(seen, 1, 1) == ramp(0) && pixel(seen, 2, 1) == ramp(1) && pixel(seen, 3, 0) == kUnreached && pixel(seen, 2, 0) == kPaper, "the walk with jumps of 1");
    const Picture far = picture_of(plane, walk, {0, 0, 100}, 100, 100, 1);
    bool inside = false, outside = false;
    for (int y = 0; y < 100; ++y)
        for (int x = 0; x < 100; ++x) (std::hypot(x - 49.5, y - 49.5) < 13 ? inside : outside) |= !(far.at(x, y) == kPaper);
    check(inside && !outside, "nothing outside the plane");
    std::ostringstream out;
    write_bmp(out, picture_of(s, view, 17, 16, false, {}, 1));
    const std::string file = out.str();
    check(file.size() == 54 + 52 * 16 && file.substr(0, 2) == "BM" && file[18] == 17 && file[22] == 16 && file[28] == 24, "a BMP file");
    const Picture two{1, 2, {{1, 2, 3}, {4, 5, 6}}};
    std::ostringstream small;
    write_bmp(small, two);
    check(small.str().substr(54) == std::string("\6\5\4\0\3\2\1\0", 8), "the bottom row comes first, blue before red");
}

}  // namespace

int main() {
    whole_numbers();
    on_the_spiral();
    chances();
    in_the_plane();
    zeta();
    estimates();
    staircase();
    pictures();
    std::printf("%d checks, %d failures\n", checks, failures);
    return failures ? 1 : 0;
}
