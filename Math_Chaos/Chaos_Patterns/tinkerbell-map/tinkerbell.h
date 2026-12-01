// The Tinkerbell map, its orbit and the 2D view that shows the whole orbit.

#ifndef TINKERBELL_MAP_H
#define TINKERBELL_MAP_H

#include <algorithm>
#include <vector>

namespace tinkerbell {

struct Params {
    float a = 0.9f;
    float b = -0.6013f;
    float c = 2.0f;
    float d = 0.5f;
};

struct Point {
    float x;
    float y;
};

// x' = x^2 - y^2 + a x + b y,  y' = 2 x y + c x + d y
inline Point step(const Point& p, const Params& k = Params()) {
    return {p.x * p.x - p.y * p.y + k.a * p.x + k.b * p.y, 2 * p.x * p.y + k.c * p.x + k.d * p.y};
}

// The first `count` points of the orbit of `start`
inline std::vector<Point> orbit(Point start, int count, const Params& k = Params()) {
    std::vector<Point> points;
    if (count <= 0) return points;
    points.reserve(static_cast<std::size_t>(count));
    points.push_back(start);
    for (int i = 1; i < count; ++i) points.push_back(step(points.back(), k));
    return points;
}

struct Box {
    float min_x, max_x, min_y, max_y;
};

inline Box bounds(const std::vector<Point>& points) {
    Box box = {0, 0, 0, 0};
    if (points.empty()) return box;
    box = {points[0].x, points[0].x, points[0].y, points[0].y};
    for (const Point& p : points) {
        box.min_x = std::min(box.min_x, p.x);
        box.max_x = std::max(box.max_x, p.x);
        box.min_y = std::min(box.min_y, p.y);
        box.max_y = std::max(box.max_y, p.y);
    }
    return box;
}

// Orthographic projection (as for glOrtho) of a window with the given width / height
struct View {
    double left, right, bottom, top;
};

// The smallest view with the window's aspect ratio that contains the box plus a margin (a fraction of its
// size) on every side, centred on the box and zoomed by `zoom` (> 1 shows less) after a shift of
// (pan_x, pan_y) in view units.
inline View fit(const Box& box, double aspect, double margin = 0.05, double zoom = 1.0, double pan_x = 0.0,
                double pan_y = 0.0) {
    const double width = std::max(1e-9, static_cast<double>(box.max_x) - box.min_x) * (1 + 2 * margin);
    const double height = std::max(1e-9, static_cast<double>(box.max_y) - box.min_y) * (1 + 2 * margin);
    double half_w = width / 2;
    double half_h = height / 2;
    if (half_w / half_h < aspect) half_w = half_h * aspect;  // window is wider than the box
    else half_h = half_w / aspect;                           // window is taller than the box
    half_w /= zoom;
    half_h /= zoom;
    const double cx = (static_cast<double>(box.min_x) + box.max_x) / 2 + pan_x;
    const double cy = (static_cast<double>(box.min_y) + box.max_y) / 2 + pan_y;
    return {cx - half_w, cx + half_w, cy - half_h, cy + half_h};
}

} // namespace tinkerbell

#endif
