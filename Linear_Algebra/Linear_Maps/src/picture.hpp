// The picture of a linear map as an SVG document: the grid before and after, the images of the basis vectors,
// the ellipse that the unit circle becomes and the directions the map keeps.
#pragma once

#include "linear_map.hpp"

#include <cstdio>
#include <string>

namespace linmap {

inline std::string svg(const Mat2& m, int size = 800, double half_width = 4.0) {
    const double unit = size / (2 * half_width), mid = size / 2.0;
    std::string out;
    char text[400];
    const auto x = [&](Vec2 p) { return mid + unit * p.x; };
    const auto y = [&](Vec2 p) { return mid - unit * p.y; };
    const auto line = [&](Vec2 p, Vec2 q, const char* colour, double width, const char* extra = "") {
        std::snprintf(text, sizeof text, "<line x1=\"%.2f\" y1=\"%.2f\" x2=\"%.2f\" y2=\"%.2f\" stroke=\"%s\" stroke-width=\"%.2f\" %s/>\n",
                      x(p), y(p), x(q), y(q), colour, width, extra);
        out += text;
    };
    const auto arrow = [&](Vec2 tip, const char* colour) {
        const double length = norm(tip) * unit;
        if (length < 1) return;
        const Vec2 along = normalised(tip), side{-along.y, along.x};
        const double head = std::min(14.0, length / 2) / unit;
        const Vec2 base = tip - head * along;
        line({0, 0}, base, colour, 4);
        const Vec2 p = base + 0.45 * head * side, q = base - 0.45 * head * side;
        std::snprintf(text, sizeof text, "<polygon points=\"%.2f,%.2f %.2f,%.2f %.2f,%.2f\" fill=\"%s\"/>\n", x(tip), y(tip), x(p), y(p), x(q), y(q), colour);
        out += text;
    };

    std::snprintf(text, sizeof text,
                  "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"%d\" height=\"%d\" viewBox=\"0 0 %d %d\" role=\"img\" "
                  "aria-label=\"The linear map [%s %s; %s %s]\">\n<rect width=\"100%%\" height=\"100%%\" fill=\"#ffffff\"/>\n",
                  size, size, size, size, number(m.a).c_str(), number(m.b).c_str(), number(m.c).c_str(), number(m.d).c_str());
    out += text;

    const int reach = static_cast<int>(half_width) + 1;
    for (int k = -reach; k <= reach; ++k) {
        const double at = k;
        line({at, -half_width}, {at, half_width}, "#d9dbe0", k == 0 ? 2 : 1);
        line({-half_width, at}, {half_width, at}, "#d9dbe0", k == 0 ? 2 : 1);
    }
    const int lines = 12;
    for (int k = -lines; k <= lines; ++k) {
        const double at = k, far = lines;
        line(m * Vec2{at, -far}, m * Vec2{at, far}, "#7aa7f0", k == 0 ? 2 : 1);
        line(m * Vec2{-far, at}, m * Vec2{far, at}, "#7aa7f0", k == 0 ? 2 : 1);
    }
    const Eigen e = eigen(m);
    if (e.kind != EigenKind::Scalar)
        for (int k = 0; k < e.vectors; ++k)
            line(-2 * half_width * e.vector[k], 2 * half_width * e.vector[k], "#b0309c", 2, "stroke-dasharray=\"9 6\" ");
    std::string ring;
    for (int k = 0; k < 120; ++k) {
        const Vec2 p = m * Vec2{std::cos(2 * kPi * k / 120), std::sin(2 * kPi * k / 120)};
        std::snprintf(text, sizeof text, "%.2f,%.2f ", x(p), y(p));
        ring += text;
    }
    out += "<polygon points=\"" + ring + "\" fill=\"#1a66d6\" fill-opacity=\"0.12\" stroke=\"#1a66d6\" stroke-width=\"3\"/>\n";
    arrow({m.a, m.c}, "#d95f02");
    arrow({m.b, m.d}, "#1b8a4b");
    return out + "</svg>\n";
}

}  // namespace linmap
