// The built-in curves: some with a known Fourier series, some outlines drawn for this program.
#pragma once

#include "fourier.hpp"

#include <functional>

namespace epicycles {

/// A smooth closed curve through the given points (Catmull-Rom splines).
inline Curve smooth(const Curve& p, int per_edge = 12) {
    Curve out;
    const std::size_t n = p.size();
    for (std::size_t i = 0; i < n; ++i) {
        const Point a = p[(i + n - 1) % n], b = p[i], c = p[(i + 1) % n], d = p[(i + 2) % n];
        for (int k = 0; k < per_edge; ++k) {
            const double t = static_cast<double>(k) / per_edge;
            out.push_back(0.5 * (2.0 * b + (c - a) * t + (2.0 * a - 5.0 * b + 4.0 * c - d) * t * t + (3.0 * b - a - 3.0 * c + d) * t * t * t));
        }
    }
    return out;
}

inline Curve parametric(const std::function<Point(double)>& f, int points = 720) {
    Curve out;
    for (int i = 0; i < points; ++i) out.push_back(f(2 * kPi * i / points));
    return out;
}

struct Shape {
    const char* name;
    const char* note;
    Curve (*points)();
};

inline const std::vector<Shape>& shapes() {
    static const std::vector<Shape> list{
        {"square", "Only every fourth circle is needed; the radii fall off as 1 / k^2.",
         [] { return Curve{{1, -1}, {1, 1}, {-1, 1}, {-1, -1}}; }},
        {"star", "Five-fold symmetry: only the circles k = 1, -4, 6, -9, ... appear.",
         [] {
             Curve out;
             for (int i = 0; i < 10; ++i) out.push_back((i % 2 ? 0.45 : 1.0) * turn(0.25 + i / 10.0));
             return out;
         }},
        {"heart", "A smooth curve with one sharp dent and one tip.",
         [] {
             return parametric([](double t) {
                 return Point{16 * std::pow(std::sin(t), 3), 13 * std::cos(t) - 5 * std::cos(2 * t) - 2 * std::cos(3 * t) - std::cos(4 * t)};
             });
         }},
        {"flower", "Six petals from a circle whose radius swings in and out.",
         [] { return parametric([](double t) { return (1 + 0.45 * std::cos(6 * t)) * std::polar(1.0, t); }); }},
        {"infinity", "Bernoulli's lemniscate: half of the time it is drawn clockwise.",
         [] {
             return parametric([](double t) {
                 const double d = 1 + std::sin(t) * std::sin(t);
                 return Point{std::cos(t) / d, std::sin(t) * std::cos(t) / d};
             });
         }},
        {"pi", "The letter, with corners that need many small circles.",
         [] {
             return Curve{{-1.0, 0.62}, {-0.9, 0.86}, {-0.7, 0.95},   {1.0, 0.95},    {1.0, 0.68},   {0.55, 0.68}, {0.5, -0.45}, {0.56, -0.66},
                          {0.72, -0.7}, {0.9, -0.62}, {0.93, -0.82},  {0.72, -0.95},  {0.45, -0.94}, {0.27, -0.8}, {0.22, -0.5}, {0.27, 0.68},
                          {-0.25, 0.68}, {-0.33, -0.3}, {-0.48, -0.95}, {-0.76, -0.95}, {-0.6, -0.4}, {-0.52, 0.68}, {-0.72, 0.68}, {-0.88, 0.56}};
         }},
        {"bolt", "A lightning bolt: straight edges and six corners.",
         [] { return Curve{{0.15, 1}, {-0.55, -0.12}, {-0.08, -0.12}, {-0.25, -1}, {0.55, 0.25}, {0.08, 0.25}, {0.5, 1}}; }},
        {"cat", "A hand-drawn outline: ears, back and tail.",
         [] {
             return smooth({{-0.62, 0.95}, {-0.5, 0.72}, {-0.3, 0.72}, {-0.17, 0.95}, {-0.1, 0.6},  {-0.12, 0.35}, {0.05, 0.12},   {0.3, -0.1},  {0.42, -0.5},
                            {0.45, -0.78}, {0.75, -0.72}, {0.82, -0.4}, {0.72, -0.1}, {0.85, 0.02}, {0.98, -0.35}, {0.92, -0.8},   {0.6, -0.97}, {0.2, -0.95},
                            {-0.2, -0.95}, {-0.52, -0.95}, {-0.55, -0.82}, {-0.38, -0.75}, {-0.45, -0.3}, {-0.5, 0.1}, {-0.66, 0.32}, {-0.7, 0.6}});
         }},
    };
    return list;
}

}  // namespace epicycles
