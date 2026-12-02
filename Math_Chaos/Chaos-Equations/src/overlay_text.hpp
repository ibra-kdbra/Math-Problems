// The text of the overlay and the help panel (no graphics).
#pragma once

#include "quadratic_map.hpp"

#include <cstdio>
#include <string>
#include <vector>

namespace chaos {

struct StatusInfo {
    std::string code;
    double t = 0;
    bool automatic = true;
    bool paused = false;
    bool reverse = false;
    int speed = 0;  // -1 slower (x0.1), +1 faster (x10), 0 normal
    std::string xEquation;
    std::string yEquation;
    double fps = 0;
    double simulateMs = 0;
    double drawMs = 0;
    std::size_t dots = 0;
    bool enteringCode = false;
    std::string entry;
    std::string message;  // shown while non-empty
    bool showHelp = false;
};

// Formats numbers with a printf pattern; the arguments are passed through exactly as given, so each
// pattern receives the number of values it asks for.
template <typename... Numbers>
inline std::string formatNumber(const char* pattern, Numbers... values)
{
    char text[160];
    std::snprintf(text, sizeof text, pattern, static_cast<double>(values)...);
    return text;
}

inline std::vector<std::string> statusLines(const StatusInfo& s)
{
    std::string first = s.code + formatNumber("    t = %+.6f    ", s.t) + (s.automatic ? "automatic" : "repeat");
    if (s.paused)
        first += "    paused";
    if (s.reverse)
        first += "    reverse";
    if (s.speed != 0)
        first += s.speed < 0 ? "    x0.1" : "    x10";
    std::vector<std::string> lines = {
        first, "x' = " + s.xEquation, "y' = " + s.yEquation,
        formatNumber("%.0f fps   simulate %.1f ms   draw %.1f ms   %.0f dots", s.fps, s.simulateMs, s.drawMs,
                     static_cast<double>(s.dots))};
    if (s.enteringCode) {
        const std::string dots(s.entry.size() < kCodeLength ? kCodeLength - s.entry.size() : 0, '.');
        lines.push_back("Load code: " + s.entry + dots + "   (Enter loads, Esc cancels)");
    }
    if (!s.message.empty())
        lines.push_back(s.message);
    if (!s.showHelp)
        lines.push_back("H: help");
    return lines;
}

inline std::vector<std::string> helpLines()
{
    return {
        "",
        "A  automatic mode        R  repeat mode          N  new equation",
        "C  center and zoom       D  dot size (1, 3, 10)  I  hide the first 100 iterates",
        "T  trails (short, long, permanent, none)         P  pause",
        "O  round or square dots  B  glow (overlapping dots add up)",
        "S  save the code to saved.txt                    L  type a code, Enter loads",
        "X  save a picture (PNG)  F  full screen          H  this help        Esc  quit",
        "hold Space: backwards    hold LShift: slower (x0.1)    hold RShift: faster (x10)",
        "mouse: drag to move, wheel to zoom",
    };
}

}  // namespace chaos
