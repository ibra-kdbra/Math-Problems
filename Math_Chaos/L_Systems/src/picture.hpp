// From the turtle's drawing to flat, coloured shapes, and to a BMP or SVG file.
#pragma once

#include "turtle.hpp"

#include <array>
#include <cstdint>
#include <cstdio>
#include <ostream>
#include <vector>

namespace lsys {

struct Rgb {
    std::uint8_t r = 0, g = 0, b = 0;
    bool operator==(const Rgb& c) const { return r == c.r && g == c.g && b == c.b; }
    bool operator!=(const Rgb& c) const { return !(*this == c); }
};
inline constexpr Rgb kPaper{15, 16, 19};

inline Rgb mix(const Rgb& a, const Rgb& b, double t) {
    const auto part = [t](int x, int y) { return static_cast<std::uint8_t>(std::lround(x + t * (y - x))); };
    return {part(a.r, b.r), part(a.g, b.g), part(a.b, b.b)};
}
/// Colour of a moment between 0 (the start) and 1 (the end): blue, violet, red, orange, yellow.
inline Rgb moment_colour(double t) {
    static constexpr std::array<Rgb, 5> stops{{{54, 105, 235}, {140, 84, 224}, {226, 70, 118}, {250, 140, 60}, {252, 222, 110}}};
    const double at = std::clamp(t, 0.0, 1.0) * (stops.size() - 1);
    const std::size_t k = std::min(static_cast<std::size_t>(at), stops.size() - 2);
    return mix(stops[k], stops[k + 1], at - static_cast<double>(k));
}

/// Where the drawing is seen from. In the plane, the two angles do not matter.
struct View {
    double yaw = 0.5, pitch = 0.18;  ///< radians: around the vertical, and from above
    double zoom = 1, x = 0, y = 0;   ///< x and y shift the middle, in parts of the height of the picture
};

/// A shape on the picture, in pixels: a line of some width (two corners) or a filled outline.
struct Shape {
    std::array<double, 12> at{};  ///< x and y of the corners
    int corners = 2;
    double width = 0;  ///< of a line
    double depth = 0;  ///< larger is nearer
    Rgb colour;
};

inline constexpr double kGap = 0.3;  ///< a curve is at most this wide, in steps, so that its lines stay apart

/// The first `share` of the drawing as shapes, those at the back first.
inline std::vector<Shape> shapes(const System& system, const Drawing& drawing, const View& view, double width, double height, double share = 1) {
    const bool flat = drawing.planar;
    const Vec middle = 0.5 * (drawing.low + drawing.high), box = drawing.high - drawing.low;
    const double cy = std::cos(view.yaw), sy = std::sin(view.yaw), cp = std::cos(view.pitch), sp = std::sin(view.pitch);
    const double far = 3 * std::max(drawing.extent(), 1e-9);  // the eye, away from the middle
    // Room for the drawing, whatever side it shows.
    const double wide = flat ? box.x : 2 * drawing.reach, high = flat ? box.y : box.y * cp + 2 * drawing.reach * std::abs(sp);
    const double scale = (flat ? 0.9 : 0.84) * view.zoom * std::min(width / std::max(wide, 1e-9), height / std::max(high, 1e-9));
    struct Spot {
        double x, y, depth, size;
    };
    const auto spot = [&](const Vec& p) -> Spot {
        Vec q = p - middle;
        double size = scale;
        if (!flat) {
            const Vec turned{cy * q.x + sy * q.z, q.y, cy * q.z - sy * q.x};
            q = {turned.x, cp * turned.y - sp * turned.z, cp * turned.z + sp * turned.y};
            size *= far / (far - q.z);
        }
        return {width / 2 + view.x * height + size * q.x, height / 2 + view.y * height - size * q.y, q.z, size};
    };
    const double first = system.width / 100 * drawing.extent(), trunk = system.look == Look::Line ? std::min(first, kGap) : first;
    const double back = drawing.extent() / 2;
    const std::size_t total = drawing.parts.size(), count = static_cast<std::size_t>(std::ceil(std::clamp(share, 0.0, 1.0) * static_cast<double>(total)));
    std::vector<Shape> all;
    all.reserve(count);
    for (std::size_t i = 0; i < count; ++i) {
        const Part& part = drawing.parts[i];
        const Spot a = spot(part.from), b = spot(part.to);
        Shape shape;
        shape.depth = (a.depth + b.depth) / 2;
        const auto corner = [&](int k, double x, double y) { shape.at[static_cast<std::size_t>(2 * k)] = x, shape.at[static_cast<std::size_t>(2 * k + 1)] = y; };
        const double age = drawing.most_order ? static_cast<double>(part.order) / drawing.most_order : 0;
        const double shade = 0.5 + 0.5 * std::sin(static_cast<double>(i) * 2.4);  // neighbours differ a little
        switch (part.kind) {
            case Kind::Line:
                corner(0, a.x, a.y), corner(1, b.x, b.y);
                shape.width = std::max(1.1, part.width * trunk * a.size);
                shape.colour = system.look == Look::Plant ? mix({134, 96, 62}, {112, 158, 74}, age) : moment_colour(total > 1 ? static_cast<double>(i) / static_cast<double>(total - 1) : 0);
                break;
            case Kind::Heart:
                shape.width = 2 * part.width * a.size, shape.depth += 0.02 * part.width, shape.colour = {246, 200, 80};
                corner(0, a.x, a.y), corner(1, a.x, a.y);
                break;
            default: {
                shape.corners = 6;
                corner(0, a.x, a.y), corner(3, b.x, b.y);
                for (const int hand : {1, -1}) {
                    const Vec low = part.from + 0.35 * (part.to - part.from) + static_cast<double>(hand) * part.side;
                    const Vec high_up = part.from + 0.72 * (part.to - part.from) + 0.75 * hand * part.side;
                    const Spot p = spot(low), q = spot(high_up);
                    corner(hand > 0 ? 1 : 5, p.x, p.y), corner(hand > 0 ? 2 : 4, q.x, q.y);
                }
                shape.colour = part.kind == Kind::Leaf ? mix({64, 138, 66}, {132, 190, 88}, shade) : mix({168, 96, 214}, {226, 160, 240}, shade);
            }
        }
        if (!flat) shape.colour = mix(kPaper, shape.colour, 0.62 + 0.38 * std::clamp((shape.depth / std::max(back, 1e-9) + 1) / 2, 0.0, 1.0));
        all.push_back(shape);
    }
    if (!flat) std::stable_sort(all.begin(), all.end(), [](const Shape& p, const Shape& q) { return p.depth < q.depth; });
    return all;
}

struct Picture {
    int width = 0, height = 0;
    std::vector<Rgb> pixels;
    const Rgb& at(int x, int y) const { return pixels[static_cast<std::size_t>(y) * static_cast<std::size_t>(width) + static_cast<std::size_t>(x)]; }
};

/// Draws the shapes with 3x3 points per pixel.
inline Picture picture_of(const std::vector<Shape>& all, int width, int height) {
    constexpr int kFine = 3;
    const int w = kFine * width, h = kFine * height;
    std::vector<Rgb> points(static_cast<std::size_t>(w) * static_cast<std::size_t>(h), kPaper);
    for (const Shape& shape : all) {
        double left = 1e30, right = -1e30, top = 1e30, bottom = -1e30;
        for (int k = 0; k < shape.corners; ++k) {
            const double x = shape.at[static_cast<std::size_t>(2 * k)], y = shape.at[static_cast<std::size_t>(2 * k + 1)];
            left = std::min(left, x), right = std::max(right, x), top = std::min(top, y), bottom = std::max(bottom, y);
        }
        const double r = shape.corners == 2 ? shape.width / 2 : 0;
        const auto fine = [](double x, int most) { return static_cast<int>(std::clamp(x * kFine, 0.0, static_cast<double>(most))); };
        const int x0 = fine(left - r, w), x1 = fine(right + r + 1, w), y0 = fine(top - r, h), y1 = fine(bottom + r + 1, h);
        const double ax = shape.at[0], ay = shape.at[1], dx = shape.at[2] - ax, dy = shape.at[3] - ay, length = dx * dx + dy * dy;
        for (int y = y0; y < y1; ++y)
            for (int x = x0; x < x1; ++x) {
                const double px = (x + 0.5) / kFine, py = (y + 0.5) / kFine;
                bool inside;
                if (shape.corners == 2) {
                    const double t = length > 0 ? std::clamp(((px - ax) * dx + (py - ay) * dy) / length, 0.0, 1.0) : 0;
                    const double ex = px - ax - t * dx, ey = py - ay - t * dy;
                    inside = ex * ex + ey * ey <= r * r;
                } else {
                    bool some_left = false, some_right = false;
                    for (int k = 0; k < shape.corners; ++k) {
                        const std::size_t p = static_cast<std::size_t>(2 * k), q = static_cast<std::size_t>(2 * ((k + 1) % shape.corners));
                        const double side = (shape.at[q] - shape.at[p]) * (py - shape.at[p + 1]) - (shape.at[q + 1] - shape.at[p + 1]) * (px - shape.at[p]);
                        (side > 0 ? some_left : some_right) = true;
                    }
                    inside = some_left != some_right;
                }
                if (inside) points[static_cast<std::size_t>(y) * static_cast<std::size_t>(w) + static_cast<std::size_t>(x)] = shape.colour;
            }
    }
    Picture picture{width, height, {}};
    picture.pixels.reserve(static_cast<std::size_t>(width) * static_cast<std::size_t>(height));
    for (int y = 0; y < height; ++y)
        for (int x = 0; x < width; ++x) {
            int r = 0, g = 0, b = 0;
            for (int j = 0; j < kFine; ++j)
                for (int i = 0; i < kFine; ++i) {
                    const Rgb& c = points[static_cast<std::size_t>(kFine * y + j) * static_cast<std::size_t>(w) + static_cast<std::size_t>(kFine * x + i)];
                    r += c.r, g += c.g, b += c.b;
                }
            const auto part = [](int sum) { return static_cast<std::uint8_t>(sum / (kFine * kFine)); };
            picture.pixels.push_back({part(r), part(g), part(b)});
        }
    return picture;
}

/// Writes a 24-bit BMP image, which every system opens.
inline void write_bmp(std::ostream& out, const Picture& picture) {
    const std::uint32_t w = static_cast<std::uint32_t>(picture.width), h = static_cast<std::uint32_t>(picture.height), stride = (3 * w + 3) / 4 * 4;
    const auto number = [&](std::uint32_t v, int bytes) {
        for (int i = 0; i < bytes; ++i) out.put(static_cast<char>(v >> (8 * i) & 0xFF));
    };
    out.write("BM", 2);
    number(54 + stride * h, 4), number(0, 4), number(54, 4);
    number(40, 4), number(w, 4), number(h, 4), number(1, 2), number(24, 2), number(0, 4), number(stride * h, 4);
    number(2835, 4), number(2835, 4), number(0, 4), number(0, 4);
    for (int y = picture.height; y-- > 0;) {  // a BMP starts with the bottom row
        for (int x = 0; x < picture.width; ++x) {
            const Rgb& c = picture.at(x, y);
            out.put(static_cast<char>(c.b)).put(static_cast<char>(c.g)).put(static_cast<char>(c.r));
        }
        number(0, static_cast<int>(stride - 3 * w));
    }
}

/// Writes the shapes as an SVG file, sharp at any size and ready for a plotter or a drawing program. Lines that follow
/// each other in the same colour and width become one path.
inline void write_svg(std::ostream& out, const std::vector<Shape>& all, int width, int height) {
    const auto text = [](double x) {
        char number[32];
        std::snprintf(number, sizeof number, "%.2f", x);
        return std::string(number);
    };
    const auto name = [](const Rgb& c) {
        char number[8];
        std::snprintf(number, sizeof number, "#%02x%02x%02x", c.r, c.g, c.b);
        return std::string(number);
    };
    out << "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 " << width << ' ' << height << "\" stroke-linecap=\"round\" stroke-linejoin=\"round\">\n"
        << "<rect width=\"100%\" height=\"100%\" fill=\"" << name(kPaper) << "\"/>\n";
    std::string end, style;  // of the path that is open
    const auto close = [&] {
        if (!style.empty()) out << "\"/>\n";
        style.clear();
    };
    for (const Shape& shape : all) {
        const std::string from = text(shape.at[0]) + ' ' + text(shape.at[1]);
        if (shape.corners == 2) {
            const std::string to = text(shape.at[2]) + ' ' + text(shape.at[3]), mine = "stroke=\"" + name(shape.colour) + "\" stroke-width=\"" + text(shape.width) + "\"";
            if (mine != style) {
                close();
                out << "<path fill=\"none\" " << mine << " d=\"";
                style = mine, end.clear();
            }
            if (from != end) out << 'M' << from;
            out << 'L' << to;
            end = to;
        } else {
            close();
            out << "<path fill=\"" << name(shape.colour) << "\" d=\"M" << from;
            for (int k = 1; k < shape.corners; ++k) out << 'L' << text(shape.at[static_cast<std::size_t>(2 * k)]) << ' ' << text(shape.at[static_cast<std::size_t>(2 * k + 1)]);
            out << "Z\"/>\n";
        }
    }
    close();
    out << "</svg>\n";
}

}  // namespace lsys
