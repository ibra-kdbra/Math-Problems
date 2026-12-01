// The command line, checked in one place (no graphics).
#pragma once

#include "quadratic_map.hpp"
#include "time_sweep.hpp"

#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <cstdio>
#include <optional>
#include <string>
#include <vector>

namespace chaos {

struct Options {
    std::optional<QuadraticMap> start;  // shown in repeat mode; random maps in automatic mode otherwise
    std::optional<double> startTime;    // initial t (default: the start of the sweep)
    std::optional<std::uint32_t> seed;  // for the random maps and colours (default: random)
    unsigned width = 1280;
    unsigned height = 720;
    double scale = 1.0;                 // size of dots and text, for high-resolution screens
    bool fullscreen = false;
    bool smoothDots = true;             // round, anti-aliased dots
    bool systemFont = true;             // false: always use the built-in pixel font
    std::optional<int> benchFrames;     // --bench: time this many frames without a window and exit
    bool help = false;
    std::string error;                  // non-empty: the arguments are invalid
};

inline const char* usageText()
{
    return "usage: ChaosEquations [CODE] [options]\n"
           "\n"
           "  CODE               six characters from _ and A-Z (e.g. SJZOAH): start with this equation in repeat mode\n"
           "  --seed N           seed for the random equations and colours, 0 to 4294967295 (default: random)\n"
           "  --time T           start the sweep at t = T, between -3 and 3 (default -3)\n"
           "  --size WxH         window size in pixels, 200x150 to 8192x8192 (default 1280x720)\n"
           "  --scale F          size of dots and text, 0.5 to 4: use 2 on a high-resolution screen (default 1,\n"
           "                     or the CHAOS_SCALE environment variable)\n"
           "  --fullscreen       start in full screen\n"
           "  --no-smooth        square dots instead of round, anti-aliased ones\n"
           "  --no-system-font   always draw text with the built-in pixel font\n"
           "  --bench [FRAMES]   time FRAMES frames (default 120) of the simulation without a window and exit\n"
           "  -h, --help         this text and the controls\n"
           "\n"
           "Text uses the font named by CHAOS_FONT, else a system font, else the built-in pixel font.\n";
}

namespace detail {

inline std::optional<double> parseDouble(const std::string& text)
{
    if (text.empty() || text.size() > 32)
        return std::nullopt;
    char* end = nullptr;
    const double value = std::strtod(text.c_str(), &end);
    if (*end != '\0' || !std::isfinite(value))
        return std::nullopt;
    return value;
}

}  // namespace detail

// Parses the arguments after the program name. `environmentScale` is the value of CHAOS_SCALE (or null).
inline Options parseOptions(const std::vector<std::string>& args, const char* environmentScale = nullptr)
{
    Options o;
    const auto fail = [&o](const std::string& message) {
        o.error = message;
        return o;
    };
    if (environmentScale != nullptr && *environmentScale != '\0') {
        const auto scale = detail::parseDouble(environmentScale);
        if (!scale || *scale < 0.5 || *scale > 4.0)
            return fail("CHAOS_SCALE must be a number from 0.5 to 4");
        o.scale = *scale;
    }
    for (std::size_t i = 0; i < args.size(); ++i) {
        const std::string& arg = args[i];
        const auto value = [&]() -> std::optional<std::string> {
            if (i + 1 >= args.size())
                return std::nullopt;
            return args[++i];
        };
        if (arg == "-h" || arg == "--help") {
            o.help = true;
        } else if (arg == "--fullscreen") {
            o.fullscreen = true;
        } else if (arg == "--no-smooth") {
            o.smoothDots = false;
        } else if (arg == "--no-system-font") {
            o.systemFont = false;
        } else if (arg == "--bench") {
            int frames = 120;
            if (i + 1 < args.size() && !args[i + 1].empty() && args[i + 1][0] != '-' && !decode(args[i + 1])) {
                const auto n = detail::parseDouble(args[++i]);
                if (!n || *n < 1 || *n > 100000 || *n != std::floor(*n))
                    return fail("--bench needs a whole number of frames from 1 to 100000");
                frames = static_cast<int>(*n);
            }
            o.benchFrames = frames;
        } else if (arg == "--seed") {
            const auto text = value();
            const auto seed = text ? detail::parseDouble(*text) : std::nullopt;
            if (!seed || *seed < 0 || *seed > 4294967295.0 || *seed != std::floor(*seed))
                return fail("--seed must be an integer from 0 to 4294967295");
            o.seed = static_cast<std::uint32_t>(*seed);
        } else if (arg == "--time") {
            const auto text = value();
            const auto t = text ? detail::parseDouble(*text) : std::nullopt;
            if (!t || !(*t >= TimeSweep::kStart && *t <= TimeSweep::kEnd))
                return fail("--time must be a number between -3 and 3");
            o.startTime = *t;
        } else if (arg == "--scale") {
            const auto text = value();
            const auto scale = text ? detail::parseDouble(*text) : std::nullopt;
            if (!scale || *scale < 0.5 || *scale > 4.0)
                return fail("--scale must be a number from 0.5 to 4");
            o.scale = *scale;
        } else if (arg == "--size") {
            const auto text = value();
            unsigned w = 0;
            unsigned h = 0;
            char tail = 0;
            if (!text || std::sscanf(text->c_str(), "%ux%u%c", &w, &h, &tail) != 2 || w < 200 || h < 150 || w > 8192 ||
                h > 8192)
                return fail("--size must look like 1280x720 (200x150 to 8192x8192)");
            o.width = w;
            o.height = h;
        } else if (!arg.empty() && arg[0] == '-') {
            return fail("unknown option " + arg);
        } else if (o.start) {
            return fail("only one code can be given");
        } else if (const auto map = decode(arg)) {
            o.start = map;
        } else {
            return fail("'" + arg + "' is not a code: six characters from _ and A-Z");
        }
    }
    return o;
}

}  // namespace chaos
