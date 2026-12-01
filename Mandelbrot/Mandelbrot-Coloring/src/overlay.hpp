// The text of the overlay: a status block and the help list. No SFML.
#pragma once

#include "colour.hpp"
#include "fractal.hpp"

#include <array>
#include <cstdio>
#include <string>
#include <string_view>
#include <vector>

namespace mandel {

struct Status {
    double fps = 0;
    double frame_ms = 0; // CPU time of one pass of the event loop
    int limit = 250;
    double magnification = 1;
    Colouring colouring = Colouring::smooth;
    int samples = 1;
    unsigned threads = 1;
    double progress = 1;  // fraction of the tiles of the current picture that are done
    double render_ms = 0; // time the last finished picture took
    Complex centre;
};

inline std::string format(const char* pattern, const double a = 0, const double b = 0)
{
    std::array<char, 96> text{};
    std::snprintf(text.data(), text.size(), pattern, a, b);
    return text.data();
}

// Plain ASCII only, so that the built-in pixel font can draw every line too.
inline std::vector<std::string> status_lines(const Status& s)
{
    std::vector<std::string> lines;
    lines.push_back(format("FPS %.0f  frame %.1f ms", s.fps, s.frame_ms));
    lines.push_back("Iterations " + std::to_string(s.limit));
    lines.push_back(format("Zoom %.3gx", s.magnification));
    lines.push_back("Colours " + std::string(name_of(s.colouring)) + ", " + std::to_string(s.samples) + "x" +
                    std::to_string(s.samples) + " samples");
    lines.push_back(format("Re %.12g", static_cast<double>(s.centre.real())));
    lines.push_back(format("Im %.12g", static_cast<double>(s.centre.imag())));
    if (s.progress < 1)
        lines.push_back(format("Drawing %.0f%%", 100 * s.progress));
    else
        lines.push_back(format("Drawn in %.0f ms", s.render_ms) + ", " + std::to_string(s.threads) + " threads");
    return lines;
}

inline std::vector<std::string> help_lines()
{
    return {
        "Click        centre on the point",
        "Drag         move the view",
        "Wheel        zoom at the cursor",
        "W / S        zoom in / out",
        "Arrows       move the view",
        "[ / ]        fewer / more iterations",
        "C            next colours (Shift: back)",
        "A            supersampling 1x, 2x, 3x",
        "P            save the picture as PNG",
        "F            fullscreen",
        "O            hide the overlay",
        "R            reset view and iterations",
        "H            this list",
        "Esc          quit",
    };
}

} // namespace mandel
