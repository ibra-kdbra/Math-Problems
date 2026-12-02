// The chaos game for the Sierpinski triangle (gasket) on an integer pixel grid.

#ifndef SIERPINSKI_GASKET_H
#define SIERPINSKI_GASKET_H

#include <array>
#include <cmath>

namespace sierpinski {

// Pixel coordinates: x to the right, y upwards
struct Point {
    long long x = 0;
    long long y = 0;
};

// Corners of a nearly equilateral triangle on a side x side canvas (650 and 9310 for side 10000)
inline std::array<Point, 3> corners(long long side) {
    const long long base = side * 65 / 1000;
    const long long apex = side * 931 / 1000;
    return {{{0, base}, {side - 1, base}, {side / 2, apex}}};
}

// One step of the chaos game: jump halfway towards a corner (integer division rounds down)
inline Point step(const Point& p, const Point& corner) { return {(p.x + corner.x) / 2, (p.y + corner.y) / 2}; }

// Signed area test: true if p is inside the triangle or at most `tolerance` pixels outside one of its edges
inline bool inside(const Point& p, const std::array<Point, 3>& t, double tolerance = 0.0) {
    for (int i = 0; i < 3; ++i) {
        const Point& a = t[i];
        const Point& b = t[(i + 1) % 3];
        const Point& c = t[(i + 2) % 3];
        const double edge = static_cast<double>((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x));
        const double third = static_cast<double>((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
        const double length = std::hypot(static_cast<double>(b.x - a.x), static_cast<double>(b.y - a.y));
        // p must be on the same side of edge ab as the third corner, up to the tolerance
        if ((third > 0 ? edge : -edge) < -tolerance * length) return false;
    }
    return true;
}

} // namespace sierpinski

#endif
