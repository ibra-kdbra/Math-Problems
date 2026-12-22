// The double pendulum: two point masses on rigid rods without weight, hung from a fixed pivot, without friction.
// Angles are in radians from hanging straight down, positive to the right; lengths in metres, masses in kilograms.
#pragma once

#include <algorithm>
#include <cmath>
#include <cstddef>
#include <vector>

namespace pendulum {

inline constexpr double kPi = 3.14159265358979323846;
/// Time step of the simulation in seconds. Everything runs a whole number of steps, so a run repeats exactly.
inline constexpr double kStep = 0.001;

struct System {
    double m1 = 1, m2 = 1;  ///< upper and lower mass
    double l1 = 1, l2 = 1;  ///< upper and lower rod
    double g = 9.81;
};

struct State {
    double a1 = 0, a2 = 0;  ///< angles of the upper and lower rod
    double w1 = 0, w2 = 0;  ///< their angular speeds
};

struct Point {
    double x = 0, y = 0;  ///< y points up, the pivot is the origin
};

inline double radians(double degrees) { return degrees * kPi / 180; }
inline double degrees(double radians) { return radians * 180 / kPi; }

/// The equations of motion: the time derivative of the state.
inline State rates(const System& s, const State& q) {
    const double d = q.a1 - q.a2, sine = std::sin(d), cosine = std::cos(d);
    const double m = s.m1 + s.m2, spread = s.m1 + s.m2 * sine * sine;
    const double s1 = std::sin(q.a1), s2 = std::sin(q.a2);
    const double pull1 = s.l1 * q.w1 * q.w1, pull2 = s.l2 * q.w2 * q.w2;
    return {q.w1, q.w2,
            (s.m2 * s.g * s2 * cosine - m * s.g * s1 - s.m2 * sine * (pull2 + pull1 * cosine)) / (s.l1 * spread),
            (m * s.g * (s1 * cosine - s2) + sine * (m * pull1 + s.m2 * pull2 * cosine)) / (s.l2 * spread)};
}

inline State along(const State& q, const State& r, double h) {
    return {q.a1 + h * r.a1, q.a2 + h * r.a2, q.w1 + h * r.w1, q.w2 + h * r.w2};
}

/// One step of the classical fourth-order Runge-Kutta method.
inline State step(const System& s, const State& q, double h) {
    const State k1 = rates(s, q);
    const State k2 = rates(s, along(q, k1, h / 2));
    const State k3 = rates(s, along(q, k2, h / 2));
    const State k4 = rates(s, along(q, k3, h));
    const auto mean = [h](double a, double b, double c, double d) { return h / 6 * (a + 2 * b + 2 * c + d); };
    return {q.a1 + mean(k1.a1, k2.a1, k3.a1, k4.a1), q.a2 + mean(k1.a2, k2.a2, k3.a2, k4.a2),
            q.w1 + mean(k1.w1, k2.w1, k3.w1, k4.w1), q.w2 + mean(k1.w2, k2.w2, k3.w2, k4.w2)};
}

/// The state after `seconds`, rounded to whole steps.
inline State advance(const System& s, State q, double seconds, double h = kStep) {
    for (long n = std::lround(seconds / h); n > 0; --n) q = step(s, q, h);
    return q;
}

inline Point elbow(const System& s, const State& q) { return {s.l1 * std::sin(q.a1), -s.l1 * std::cos(q.a1)}; }
/// The lower mass.
inline Point tip(const System& s, const State& q) {
    const Point e = elbow(s, q);
    return {e.x + s.l2 * std::sin(q.a2), e.y - s.l2 * std::cos(q.a2)};
}
inline double distance(Point a, Point b) { return std::hypot(a.x - b.x, a.y - b.y); }

/// Potential energy in joules, zero at the height of the pivot.
inline double potential(const System& s, const State& q) { return -s.g * ((s.m1 + s.m2) * s.l1 * std::cos(q.a1) + s.m2 * s.l2 * std::cos(q.a2)); }
inline double kinetic(const System& s, const State& q) {
    const double u = s.l1 * q.w1, v = s.l2 * q.w2;
    return 0.5 * (s.m1 + s.m2) * u * u + 0.5 * s.m2 * v * v + s.m2 * u * v * std::cos(q.a1 - q.a2);
}
inline double energy(const System& s, const State& q) { return kinetic(s, q) + potential(s, q); }

/// The least energy with which a rod can stand straight up: one rod up and the other hanging down, whichever is lower.
/// With less, no arm can ever pass over the top.
inline double flip_energy(const System& s) { return -s.g * std::fabs((s.m1 + s.m2) * s.l1 - s.m2 * s.l2); }
inline bool can_flip(const System& s, const State& q) { return energy(s, q) >= flip_energy(s); }

inline constexpr double kNoFlip = -1;     ///< no flip within the time allowed
inline constexpr double kNeverFlips = -2;  ///< too little energy: no flip, ever

/// Seconds until an arm first passes over the top, or kNoFlip or kNeverFlips.
inline double first_flip(const System& s, State q, double limit, double h) {
    if (!can_flip(s, q)) return kNeverFlips;
    const long steps = std::lround(limit / h);
    for (long n = 1; n <= steps; ++n) {
        q = step(s, q, h);
        if (std::fabs(q.a1) > kPi || std::fabs(q.a2) > kPi) return static_cast<double>(n) * h;
    }
    return kNoFlip;
}

/// The two ways of swinging together when the angles are small: both rods to the same side (slow) or to opposite
/// sides (fast). `ratio` is a2 / a1.
struct Mode {
    double period = 0;
    double ratio = 0;
};
struct Modes {
    Mode slow, fast;
};
inline Modes modes(const System& s) {
    // Squared frequencies: m1 l1 l2 x^2 - (m1 + m2)(l1 + l2) g x + (m1 + m2) g^2 = 0.
    const double m = s.m1 + s.m2, sum = m * (s.l1 + s.l2), root = std::sqrt(sum * sum - 4 * s.m1 * m * s.l1 * s.l2);
    const double high = s.g * (sum + root) / (2 * s.m1 * s.l1 * s.l2);
    const double low = 2 * m * s.g / (sum + root);  // the product of the roots, so nothing cancels
    const auto mode = [&](double x) { return Mode{2 * kPi / std::sqrt(x), x * s.l1 / (s.g - x * s.l2)}; };
    return {mode(low), mode(high)};
}

/// A step in seconds that is good enough for maps and averages: a hundredth of the fastest small swing, at most 0.01.
inline double coarse_step(const System& s) { return std::min(0.01, modes(s).fast.period / 100); }

/// How far apart two states are: angles in radians, speeds measured in the pendulum's own time sqrt(l1 / g).
inline double separation(const System& s, const State& a, const State& b) {
    const double t = s.l1 / s.g, d1 = a.a1 - b.a1, d2 = a.a2 - b.a2, e1 = a.w1 - b.w1, e2 = a.w2 - b.w2;
    return std::sqrt(d1 * d1 + d2 * d2 + t * (e1 * e1 + e2 * e2));
}

/// The largest Lyapunov exponent per second, averaged over `seconds`: the rate at which a tiny difference grows. A
/// second pendulum starts `kNear` away and is pulled back to that distance every tenth of a second. The average settles
/// slowly: after 400 seconds it is still uncertain by a few percent.
inline double lyapunov(const System& s, State q, double seconds = 400) {
    constexpr double kNear = 1e-8;
    const double h = 0.4 * coarse_step(s);
    State other = q;
    other.a2 += kNear;
    const long inner = std::max(1L, std::lround(0.1 / h)), rounds = std::max(1L, std::lround(seconds / (static_cast<double>(inner) * h)));
    double sum = 0;
    for (long k = 0; k < rounds; ++k) {
        for (long i = 0; i < inner; ++i) q = step(s, q, h), other = step(s, other, h);
        const double d = separation(s, q, other), f = kNear / d;
        sum += std::log(d / kNear);
        other = {q.a1 + f * (other.a1 - q.a1), q.a2 + f * (other.a2 - q.a2), q.w1 + f * (other.w1 - q.w1), q.w2 + f * (other.w2 - q.w2)};
    }
    return sum / (static_cast<double>(rounds * inner) * h);
}

/// `count` pendulums whose lower rods start evenly spread over `spread` radians; the first starts at `q`.
inline std::vector<State> fan(const State& q, std::size_t count, double spread) {
    std::vector<State> all(count, q);
    for (std::size_t i = 1; i < count; ++i) all[i].a2 += spread * static_cast<double>(i) / static_cast<double>(count - 1);
    return all;
}

/// A start worth looking at.
struct Preset {
    const char* name;
    const char* note;
    System system;
    double a1, a2;  ///< degrees
};
inline const std::vector<Preset>& presets() {
    static const std::vector<Preset> list = {
        {"classic", "enough energy to flip: chaos", {}, 120, 120},
        {"together", "the slow mode: both rods to the same side", {}, 10, 14.1},
        {"opposed", "the fast mode: the rods swing against each other", {}, 10, -14.1},
        {"level", "both rods level, let go", {}, 90, 90},
        {"folded", "the lower rod points straight up", {}, 90, 180},
        {"upright", "almost balanced on top", {}, 178, 179},
        {"heavy", "a heavy lower mass drags the light one along", {1, 5, 1, 1, 9.81}, 110, 60},
        {"whip", "a short, light lower rod spins fast", {4, 1, 1.3, 0.6, 9.81}, 100, 170},
    };
    return list;
}

}  // namespace pendulum
