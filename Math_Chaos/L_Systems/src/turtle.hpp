// The turtle: it walks along a word and leaves lines, leaves and blossoms behind, in the plane or in space.
#pragma once

#include "grammar.hpp"

#include <algorithm>
#include <cmath>
#include <vector>

namespace lsys {

inline constexpr double kPi = 3.14159265358979323846;

struct Vec {
    double x = 0, y = 0, z = 0;
};
inline Vec operator+(const Vec& a, const Vec& b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
inline Vec operator-(const Vec& a, const Vec& b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
inline Vec operator*(double s, const Vec& a) { return {s * a.x, s * a.y, s * a.z}; }
inline double dot(const Vec& a, const Vec& b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
inline double size(const Vec& a) { return std::sqrt(dot(a, a)); }

enum class Kind : unsigned char { Line, Leaf, Petal, Heart };

/// Something the turtle has drawn. A leaf or petal goes from its foot to its tip and is widest halfway, `side` to each side.
struct Part {
    Kind kind = Kind::Line;
    Vec from, to, side;
    double width = 1;  ///< of a line, as a part of the first one; of a heart (the middle of a blossom), its radius
    int order = 0;     ///< branches in branches
};

struct Drawing {
    std::vector<Part> parts;
    Vec low, high;           ///< the corners of the box around it
    double reach = 0;        ///< largest distance from the vertical line through the middle of the box
    std::size_t lines = 0;
    int most_order = 0;
    double thinnest = 1;     ///< smallest width of a line
    bool planar = true;
    bool cut = false;        ///< not everything is there, because it was too much
    double extent() const { return size(high - low); }
};

/// Turns two directions of the turtle by an angle towards each other.
inline void turn(Vec& a, Vec& b, double degrees) {
    const double c = std::cos(degrees * kPi / 180), s = std::sin(degrees * kPi / 180);
    const Vec old = a;
    a = c * a + s * b;
    b = c * b - s * old;
}

/// Does what a turning sign says; false for every other symbol.
inline bool turn_by(const Symbol& s, double angle, Vec& ahead, Vec& left, Vec& up) {
    const double degrees = s.value_or(angle);
    switch (s.letter) {
        case '+': turn(ahead, left, degrees); return true;
        case '-': turn(ahead, left, -degrees); return true;
        case '&': turn(ahead, up, -degrees); return true;
        case '^': turn(ahead, up, degrees); return true;
        case '\\': turn(left, up, -degrees); return true;  // the left side goes down
        case '/': turn(left, up, degrees); return true;
        case '|': turn(ahead, left, 180); return true;
        default: return false;
    }
}

inline constexpr std::size_t kMostParts = 2000000;
inline constexpr double kThinner = 0.7, kShorter = 0.8;

inline Drawing draw(const System& system, int steps, std::uint32_t seed = 1, std::size_t most = kMostParts) {
    struct Turtle {
        Vec at, ahead{0, 1, 0}, left{-1, 0, 0}, up{0, 0, 1};
        double step = 1, width = 1;
        int order = 0;
    };
    Drawing drawing;
    drawing.planar = system.planar();
    Turtle turtle;
    turn(turtle.ahead, turtle.left, system.heading - 90);
    std::vector<Turtle> stack;
    Vec low, high;
    const auto reach = [&](const Vec& p) {
        low = {std::min(low.x, p.x), std::min(low.y, p.y), std::min(low.z, p.z)};
        high = {std::max(high.x, p.x), std::max(high.y, p.y), std::max(high.z, p.z)};
    };
    const auto put = [&](Part part) {
        part.order = turtle.order;
        drawing.most_order = std::max(drawing.most_order, part.order);
        reach(part.from), reach(part.to);
        drawing.parts.push_back(part);
    };
    drawing.cut = !expand(system, steps, seed, [&](const Symbol& s) {
        if (drawing.parts.size() >= most) return false;
        if (turn_by(s, system.angle, turtle.ahead, turtle.left, turtle.up)) return true;
        const double length = turtle.step * s.value_or(1);
        switch (s.letter) {
            case 'F':
            case 'G': {
                const Vec to = turtle.at + length * turtle.ahead;
                put({Kind::Line, turtle.at, to, {}, turtle.width, 0});
                ++drawing.lines, drawing.thinnest = std::min(drawing.thinnest, turtle.width);
                turtle.at = to;
                break;
            }
            case 'f': turtle.at = turtle.at + length * turtle.ahead; break;
            case '[': stack.push_back(turtle), ++turtle.order; break;
            case ']': turtle = stack.back(), stack.pop_back(); break;
            case '!': turtle.width *= s.value_or(kThinner); break;
            case '*': turtle.step *= s.value_or(kShorter); break;
            case '@': put({Kind::Leaf, turtle.at, turtle.at + length * turtle.ahead, 0.22 * length * turtle.left, 1, 0}); break;
            case '%': {
                // Five petals around the way ahead, and the heart of the blossom.
                Vec out = turtle.left, around = turtle.up;
                if (drawing.planar) out = turtle.ahead, around = turtle.left;
                for (int i = 0; i < 5; ++i) {
                    const Vec towards = drawing.planar ? out : 0.8 * out + 0.6 * turtle.ahead;
                    put({Kind::Petal, turtle.at, turtle.at + 0.6 * length * towards, 0.2 * length * around, 1, 0});
                    turn(out, around, 72);
                }
                put({Kind::Heart, turtle.at, turtle.at, {}, 0.13 * length, 0});
                break;
            }
            default: break;  // other letters only grow
        }
        return true;
    });
    drawing.low = low, drawing.high = high;
    const Vec middle = 0.5 * (low + high);
    for (const Part& part : drawing.parts)
        for (const Vec& p : {part.from, part.to}) drawing.reach = std::max(drawing.reach, std::hypot(p.x - middle.x, p.z - middle.z));
    return drawing;
}

}  // namespace lsys
