// Command-line options, checked in one place. No SFML.
#pragma once

#include "colour.hpp"
#include "controls.hpp"
#include "fractal.hpp"

#include <charconv>
#include <cmath>
#include <cstdlib>
#include <optional>
#include <string>
#include <string_view>
#include <system_error>
#include <vector>

namespace mandel {

inline constexpr unsigned min_window = 100;
inline constexpr unsigned max_window = 8192;

struct Options {
    unsigned width = 600;
    unsigned height = 600;
    unsigned threads = 0; // 0: one per hardware thread
    Explorer explorer{};
    bool fullscreen = false;
    bool help = false;
    bool bench = false;
    bool no_system_font = false;
    std::string render_path; // --render FILE: draw one picture without a window and save it
    std::string error;       // non-empty: the arguments are invalid
};

inline std::string usage()
{
    return "Usage: mandelbrot [options]\n"
           "\n"
           "An interactive Mandelbrot set viewer (press H in the window for the keys).\n"
           "\n"
           "Options:\n"
           "  -h, --help             show this text and exit\n"
           "      --size WxH         window size in pixels, 100 to 8192 each (default 600x600)\n"
           "      --view RE,IM,SPAN  start view: centre and length of the shorter side (default -0.5,0,2.5)\n"
           "      --iterations N     iteration limit, 25 to 100000 (default 250)\n"
           "      --colours NAME     bands, smooth, rainbow, fire, ice or grey (default smooth)\n"
           "      --samples N        supersampling, 1 to 3 samples per pixel side (default 1)\n"
           "      --threads N        worker threads, 1 to 256 (default: one per hardware thread)\n"
           "      --fullscreen       start fullscreen\n"
           "      --no-system-font   draw the overlay with the built-in pixel font\n"
           "      --render FILE.png  draw one picture with these settings, save it and exit (no window)\n"
           "      --bench            time the renderer on three views and exit (no window)\n"
           "\n"
           "The overlay font is a system monospace font; set MANDELBROT_FONT to a .ttf file to choose one.\n"
           "Examples:\n"
           "  mandelbrot --view -0.7436,0.1318,0.002 --iterations 1000 --colours fire\n"
           "  mandelbrot --render seahorse.png --size 1600x1600 --samples 3 --view -0.7436,0.1318,0.002\n";
}

namespace detail {

template <class T>
std::optional<T> parse_number(const std::string_view text)
{
    T value{};
    const auto* end = text.data() + text.size();
    const auto [pointer, code] = std::from_chars(text.data(), end, value);
    if (code != std::errc{} || pointer != end)
        return std::nullopt;
    return value;
}

// strtold, because from_chars for long double is not available everywhere; only finite numbers.
inline std::optional<Real> parse_real(const std::string& text)
{
    if (text.empty() || text.size() > 64)
        return std::nullopt;
    char* end = nullptr;
    const Real value = std::strtold(text.c_str(), &end);
    if (end != text.c_str() + text.size() || !std::isfinite(value))
        return std::nullopt;
    return value;
}

inline std::vector<std::string> split(const std::string& text, const char separator)
{
    std::vector<std::string> parts;
    std::size_t start = 0;
    for (;;) {
        const auto at = text.find(separator, start);
        parts.push_back(text.substr(start, at == std::string::npos ? at : at - start));
        if (at == std::string::npos)
            return parts;
        start = at + 1;
    }
}

} // namespace detail

// Parses the arguments after the program name. On a problem `error` says what is wrong.
inline Options parse_options(const std::vector<std::string>& args)
{
    Options o;
    const auto fail = [&o](const std::string& message) {
        o.error = message;
        return o;
    };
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
        } else if (arg == "--bench") {
            o.bench = true;
        } else if (arg == "--no-system-font") {
            o.no_system_font = true;
        } else if (arg == "--size") {
            const auto text = value();
            if (!text)
                return fail("--size needs a value like 800x600");
            const auto parts = detail::split(*text, 'x');
            const auto w = parts.size() == 2 ? detail::parse_number<unsigned>(parts[0]) : std::nullopt;
            const auto h = parts.size() == 2 ? detail::parse_number<unsigned>(parts[1]) : std::nullopt;
            if (!w || !h || *w < min_window || *h < min_window || *w > max_window || *h > max_window)
                return fail("--size must be WxH with both sides from 100 to 8192, not '" + *text + "'");
            o.width = *w;
            o.height = *h;
        } else if (arg == "--view") {
            const auto text = value();
            if (!text)
                return fail("--view needs RE,IM,SPAN");
            const auto parts = detail::split(*text, ',');
            const auto re = parts.size() == 3 ? detail::parse_real(parts[0]) : std::nullopt;
            const auto im = parts.size() == 3 ? detail::parse_real(parts[1]) : std::nullopt;
            const auto span = parts.size() == 3 ? detail::parse_real(parts[2]) : std::nullopt;
            if (!re || !im || !span)
                return fail("--view must be RE,IM,SPAN (three numbers), not '" + *text + "'");
            if (std::fabs(*re) > 4 || std::fabs(*im) > 4)
                return fail("--view: the centre must be within 4 of the origin");
            if (*span < min_span || *span > max_span)
                return fail("--view: SPAN must be from " + std::to_string(static_cast<double>(min_span)) + " to 10");
            o.explorer.view = { Complex(*re, *im), *span };
        } else if (arg == "--iterations") {
            const auto text = value();
            const auto n = text ? detail::parse_number<int>(*text) : std::nullopt;
            if (!n || *n < min_limit || *n > max_limit)
                return fail("--iterations must be a whole number from 25 to 100000");
            o.explorer.limit = *n;
        } else if (arg == "--colours" || arg == "--colors") {
            const auto text = value();
            bool found = false;
            for (const auto colouring : all_colourings)
                if (text && *text == name_of(colouring)) {
                    o.explorer.colouring = colouring;
                    found = true;
                }
            if (!found)
                return fail("--colours must be one of bands, smooth, rainbow, fire, ice, grey");
        } else if (arg == "--samples") {
            const auto text = value();
            const auto n = text ? detail::parse_number<int>(*text) : std::nullopt;
            if (!n || *n < 1 || *n > 3)
                return fail("--samples must be 1, 2 or 3");
            o.explorer.samples = *n;
        } else if (arg == "--threads") {
            const auto text = value();
            const auto n = text ? detail::parse_number<unsigned>(*text) : std::nullopt;
            if (!n || *n < 1 || *n > 256)
                return fail("--threads must be a whole number from 1 to 256");
            o.threads = *n;
        } else if (arg == "--render") {
            const auto text = value();
            if (!text || text->empty())
                return fail("--render needs a file name");
            o.render_path = *text;
        } else {
            return fail("unknown option '" + arg + "' (try --help)");
        }
    }
    return o;
}

} // namespace mandel
