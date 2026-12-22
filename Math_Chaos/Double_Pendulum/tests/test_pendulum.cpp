// Properties of the double pendulum: its equations against the Lagrangian, conserved quantities, starts whose motion
// is known exactly, the order of the integrator, and the flip map with its image.
#include "flipmap.hpp"
#include "pendulum.hpp"

#include <cstdio>
#include <functional>
#include <random>
#include <sstream>
#include <string>

using namespace pendulum;

namespace {

int failures = 0;
int checks = 0;

void check(bool ok, const char* what, int line) {
    ++checks;
    if (!ok) {
        ++failures;
        std::printf("line %d: %s\n", line, what);
    }
}
#define CHECK(condition) check((condition), #condition, __LINE__)

bool near(double a, double b, double tolerance) { return std::fabs(a - b) <= tolerance; }

std::mt19937_64 random_bits(7);
double uniform(double lo, double hi) { return std::uniform_real_distribution<double>(lo, hi)(random_bits); }
System any_system() { return {uniform(0.2, 5), uniform(0.2, 5), uniform(0.3, 2), uniform(0.3, 2), uniform(1, 25)}; }
State any_state() { return {uniform(-kPi, kPi), uniform(-kPi, kPi), uniform(-6, 6), uniform(-6, 6)}; }

/// The accelerations have to satisfy the Euler-Lagrange equations d/dt dL/dw = dL/da, here with L = T - V and
/// numerical derivatives, so the test shares nothing with the formulas but the energy.
void equations() {
    const auto lagrangian = [](const System& s, const State& q) { return kinetic(s, q) - potential(s, q); };
    constexpr double e = 1e-4;
    double worst = 0;
    for (int i = 0; i < 2000; ++i) {
        const System s = any_system();
        const State q = any_state(), r = rates(s, q);
        CHECK(r.a1 == q.w1 && r.a2 == q.w2);
        const std::function<double(const State&, double State::*)> slope = [&](const State& p, double State::*c) {
            State up = p, down = p;
            up.*c += e, down.*c -= e;
            return (lagrangian(s, up) - lagrangian(s, down)) / (2 * e);
        };
        const State later = along(q, r, e), earlier = along(q, r, -e);
        const double scale = 1 + std::fabs(potential(s, {0, 0, 0, 0})) + kinetic(s, q);
        for (const auto& [speed, angle] : {std::pair{&State::w1, &State::a1}, std::pair{&State::w2, &State::a2}})
            worst = std::max(worst, std::fabs((slope(later, speed) - slope(earlier, speed)) / (2 * e) - slope(q, angle)) / scale);
    }
    CHECK(worst < 1e-5);
}

void conserved() {
    for (int i = 0; i < 20; ++i) {
        const System s = any_system();
        const State q{uniform(-kPi, kPi), uniform(-kPi, kPi), 0, 0};
        const State later = advance(s, q, 5, 0.0002);
        CHECK(near(energy(s, later), energy(s, q), 1e-6 * (1 + std::fabs(potential(s, {0, 0, 0, 0})))));
        // Turn every speed round and the pendulum goes back the way it came.
        const State back = advance(s, {later.a1, later.a2, -later.w1, -later.w2}, 5, 0.0002);
        CHECK(separation(s, back, q) < 1e-3);
        // The mirror image moves as the mirror image, to the last bit.
        const State mirror = advance(s, {-q.a1, -q.a2, 0, 0}, 5, 0.0002);
        CHECK(mirror.a1 == -later.a1 && mirror.a2 == -later.a2 && mirror.w1 == -later.w1 && mirror.w2 == -later.w2);
        // Without gravity the angular momentum about the pivot stays the same.
        System free = s;
        free.g = 0;
        const auto momentum = [&](const State& p) {
            const double c = std::cos(p.a1 - p.a2);
            return (s.m1 + s.m2) * s.l1 * s.l1 * p.w1 + s.m2 * s.l2 * s.l2 * p.w2 + s.m2 * s.l1 * s.l2 * c * (p.w1 + p.w2);
        };
        const State spinning{q.a1, q.a2, uniform(-3, 3), uniform(-3, 3)};
        CHECK(near(momentum(advance(free, spinning, 5)), momentum(spinning), 1e-7 * (1 + std::fabs(momentum(spinning)))));
    }
}

/// Seconds between two passes of the upper rod through the vertical in the same direction.
double period_of(const System& s, State q) {
    constexpr double h = 0.0005;
    double first = -1;
    for (long n = 0; n < 100000; ++n) {
        const State next = step(s, q, h);
        if (q.a1 < 0 && next.a1 >= 0) {
            const double t = (static_cast<double>(n) + q.a1 / (q.a1 - next.a1)) * h;
            if (first >= 0) return t - first;
            first = t;
        }
        q = next;
    }
    return -1;
}

void known_motion() {
    // Nothing to carry: with almost no lower mass the upper rod is a simple pendulum, whose period for any swing is
    // 2 pi sqrt(l / g) / M(1, cos(a / 2)) with the arithmetic-geometric mean M.
    for (const double start : {10.0, 60.0, 120.0, 170.0}) {
        const System s{1, 1e-9, 0.8, 0.5, 9.81};
        double a = 1, b = std::cos(radians(start) / 2);
        for (int i = 0; i < 8; ++i) {
            const double mean = (a + b) / 2;
            b = std::sqrt(a * b);
            a = mean;
        }
        CHECK(near(period_of(s, {radians(start), 0, 0, 0}), 2 * kPi * std::sqrt(s.l1 / s.g) / a, 1e-5));
    }
    // Equal rods and masses: squared frequencies (2 -+ sqrt 2) g / l, and angles in the ratio +- sqrt 2.
    const Modes equal = modes({});
    CHECK(near(equal.slow.period, 2 * kPi / std::sqrt((2 - std::sqrt(2.0)) * 9.81), 1e-12));
    CHECK(near(equal.fast.period, 2 * kPi / std::sqrt((2 + std::sqrt(2.0)) * 9.81), 1e-12));
    CHECK(near(equal.slow.ratio, std::sqrt(2.0), 1e-12) && near(equal.fast.ratio, -std::sqrt(2.0), 1e-12));
    // A tiny swing in either mode keeps its shape and has the mode's period.
    for (int i = 0; i < 10; ++i) {
        const System s = any_system();
        const Modes m = modes(s);
        CHECK(m.slow.period > m.fast.period && m.slow.ratio > 0 && m.fast.ratio < 0);
        for (const Mode& mode : {m.slow, m.fast}) {
            const double small = 1e-4 / std::max(1.0, std::fabs(mode.ratio));
            const State q{small, small * mode.ratio, 0, 0};
            CHECK(near(period_of(s, q), mode.period, 1e-5 * mode.period));
            CHECK(separation(s, advance(s, q, mode.period * 3, mode.period / 4000), q) < 1e-7);
        }
    }
    // Hanging still and standing still are both at rest.
    CHECK(separation({}, advance({}, {0, 0, 0, 0}, 3), {}) == 0);
    const State up = rates({}, {kPi, kPi, 0, 0});
    CHECK(near(up.w1, 0, 1e-14) && near(up.w2, 0, 1e-14));
    // Four times the gravity: the same motion, twice as fast.
    System strong;
    strong.g *= 4;
    const State q{radians(100), radians(-40), 0, 0}, slow = advance({}, q, 4, 0.0005), fast = advance(strong, q, 2, 0.00025);
    CHECK(near(slow.a1, fast.a1, 1e-7) && near(slow.a2, fast.a2, 1e-7) && near(2 * slow.w1, fast.w1, 1e-6));
}

void integrator() {
    // Halving the step divides the error by 2^4.
    const State q{radians(80), radians(-30), 0, 0}, exact = advance({}, q, 2, 1.0 / 16384);
    const double coarse = separation({}, advance({}, q, 2, 1.0 / 128), exact), fine = separation({}, advance({}, q, 2, 1.0 / 256), exact);
    CHECK(coarse / fine > 13 && coarse / fine < 19);
    CHECK(coarse < 1e-6);
}

void chaos() {
    const auto rate = [](double a1, double a2) { return lyapunov({}, {radians(a1), radians(a2), 0, 0}); };
    CHECK(rate(120, 120) > 1.2 && rate(120, 120) < 1.6);
    CHECK(std::fabs(rate(5, 7)) < 0.05);
    CHECK(coarse_step({}) == 0.01 && near(coarse_step({1, 5, 1, 1, 9.81}), 0.005921434, 1e-9));
    const std::vector<State> all = fan({1, 2, 0, 0}, 5, 0.4);
    CHECK(all.size() == 5 && all[0].a2 == 2 && near(all[1].a2, 2.1, 1e-15) && near(all[4].a2, 2.4, 1e-15) && all[4].a1 == 1);
    CHECK(fan({1, 2, 0, 0}, 1, 0.4).size() == 1);
}

void flips() {
    CHECK(flip_energy({}) == -9.81);
    // Equal rods and masses, at rest: a flip needs 2 cos a1 + cos a2 <= 1.
    int never = 0;
    for (int i = 0; i < 400; ++i) {
        const State q{uniform(-kPi, kPi), uniform(-kPi, kPi), 0, 0};
        const bool possible = 2 * std::cos(q.a1) + std::cos(q.a2) <= 1;
        CHECK(can_flip({}, q) == possible);
        if (possible) continue;
        ++never;
        // The energy says never: indeed the angles stay below the top.
        State p = q;
        bool over = false;
        for (int n = 0; n < 4000 && !over; ++n) {
            p = step({}, p, 0.005);
            over = std::fabs(p.a1) > kPi || std::fabs(p.a2) > kPi;
        }
        CHECK(!over);
        CHECK(first_flip({}, q, 1, 0.01) == kNeverFlips);
    }
    CHECK(never > 50);
    CHECK(near(first_flip({}, {radians(150), radians(30), 0, 0}, 20, 0.01), first_flip({}, {radians(150), radians(30), 0, 0}, 20, 0.0005), 0.011));
    CHECK(first_flip({}, {radians(90), radians(90), 0, 0}, 1, 0.01) == kNoFlip);

    FlipMap map({}, 39, 5);  // made even
    CHECK(map.size() == 40);
    map.compute_all(3);
    CHECK(near(map.angle(0), -kPi * 39 / 40, 1e-15) && map.angle(39) == -map.angle(0));
    bool mirrored = true, right = true;
    for (int y = 0; y < 40; ++y)
        for (int x = 0; x < 40; ++x) {
            mirrored = mirrored && map.at(x, y) == map.at(39 - x, 39 - y);
            right = right && map.at(x, y) == static_cast<double>(static_cast<float>(first_flip({}, {map.angle(x), map.angle(y), 0, 0}, 5, 0.01)));
        }
    CHECK(mirrored);
    CHECK(right);
    CHECK(map.at(20, 20) == kNeverFlips);

    std::ostringstream out;
    write_bmp(out, map);
    const std::string bmp = out.str();
    const auto number = [&](std::size_t at) {
        unsigned value = 0;
        for (std::size_t i = 0; i < 4; ++i) value |= static_cast<unsigned>(static_cast<unsigned char>(bmp[at + i])) << (8 * i);
        return value;
    };
    CHECK(bmp.size() == 54 + 40 * 120 && bmp.compare(0, 2, "BM") == 0 && number(2) == bmp.size() && number(18) == 40 && number(22) == 40);
    const Rgb centre = flip_colour(kNeverFlips, 5);
    const std::size_t pixel = 54 + 20 * 120 + 20 * 3;
    CHECK(static_cast<unsigned char>(bmp[pixel]) == centre.b && static_cast<unsigned char>(bmp[pixel + 2]) == centre.r);
    const Rgb soon = flip_colour(0.1, 20), late = flip_colour(20, 20);
    CHECK(soon.r == 255 && soon.g == 246 && late.r == 40 && late.b == 74);
}

}  // namespace

int main() {
    equations();
    conserved();
    known_motion();
    integrator();
    chaos();
    flips();
    std::printf("%d checks, %d failed\n", checks, failures);
    return failures == 0 ? 0 : 1;
}
