// The epicycles as an animated SVG file: circles inside circles that a browser turns by itself, without scripts.
#pragma once

#include "fourier.hpp"

#include <cstdio>
#include <string>

namespace epicycles {

/// Every circle is a group inside the circle before it, so each one only turns relative to its parent.
inline std::string svg(const Series& s, std::size_t circles, const Curve& original, double seconds = 12, int size = 720) {
    circles = std::min(circles, s.terms.size());
    const double unit = size / 3.2;
    std::string out;
    char text[512];
    const auto path = [&](const Curve& points) {
        std::string d;
        for (std::size_t i = 0; i < points.size(); ++i) {
            std::snprintf(text, sizeof text, "%c%.2f %.2f", i ? 'L' : 'M', unit * points[i].real(), unit * points[i].imag());
            d += text;
        }
        return d + "Z";
    };
    std::snprintf(text, sizeof text,
                  "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"%d %d %d %d\" role=\"img\" aria-label=\"A curve drawn by %zu rotating circles\">\n"
                  "<rect x=\"%d\" y=\"%d\" width=\"%d\" height=\"%d\" fill=\"#0f1013\"/>\n<g transform=\"scale(1 -1)\" fill=\"none\">\n",
                  -size / 2, -size / 2, size, size, circles, -size / 2, -size / 2, size, size);
    out += text;
    out += "<path d=\"" + path(original) + "\" stroke=\"#4a4d56\" stroke-width=\"2\"/>\n";

    // The trace is uncovered at the pace of the pen, which is not steady when there are few circles.
    const Curve drawn = synthesise(s, circles);
    const double length = perimeter(drawn);
    std::string offsets;
    double so_far = 0;
    const std::size_t stride = drawn.size() / 128;
    for (std::size_t i = 0; i <= drawn.size(); ++i) {
        if (i % stride == 0) {
            std::snprintf(text, sizeof text, "%s%.4f", i ? ";" : "", 1 - (length > 0 ? so_far / length : 0));
            offsets += text;
        }
        if (i < drawn.size()) so_far += std::abs(drawn[(i + 1) % drawn.size()] - drawn[i]);
    }
    std::snprintf(text, sizeof text, "%g", seconds);
    const std::string duration = text;
    out += "<path d=\"" + path(drawn) + "\" stroke=\"#ff8c42\" stroke-width=\"4\" stroke-linejoin=\"round\" pathLength=\"1\" stroke-dasharray=\"1\">" +
           "<animate attributeName=\"stroke-dashoffset\" dur=\"" + duration + "s\" repeatCount=\"indefinite\" values=\"" + offsets + "\"/></path>\n";

    std::snprintf(text, sizeof text, "<g transform=\"translate(%.3f %.3f)\">", unit * s.centre.real(), unit * s.centre.imag());
    out += text;
    double angle_before = 0;
    int turns_before = 0;
    for (std::size_t i = 0; i < circles; ++i) {
        const Term& term = s.terms[i];
        const double r = unit * term.radius(), angle = std::arg(term.c) * 180 / kPi;
        const double from = angle - angle_before;
        std::snprintf(text, sizeof text,
                      "<g><animateTransform attributeName=\"transform\" type=\"rotate\" from=\"%.4f\" to=\"%.4f\" dur=\"%ss\" repeatCount=\"indefinite\"/>"
                      "<circle r=\"%.3f\" stroke=\"#6aa6ff\" stroke-opacity=\"0.45\"/><path d=\"M0 0H%.3f\" stroke=\"#e6e8ec\"/><g transform=\"translate(%.3f 0)\">\n",
                      from, from + 360.0 * (term.turns - turns_before), duration.c_str(), r, r, r);
        out += text;
        angle_before = angle;
        turns_before = term.turns;
    }
    out += "<circle r=\"5\" fill=\"#ff8c42\"/>";
    for (std::size_t i = 0; i < circles; ++i) out += "</g></g>";
    return out + "</g>\n</g>\n</svg>\n";
}

}  // namespace epicycles
