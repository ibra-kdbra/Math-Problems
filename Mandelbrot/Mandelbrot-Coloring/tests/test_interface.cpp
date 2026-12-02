// Tests of the command line, the overlay text and the font lookup.

#include "check.hpp"
#include "font_lookup.hpp"
#include "options.hpp"
#include "overlay.hpp"
#include "pixel_font.hpp"

#include <cmath>
#include <cstdlib>
#include <string>
#include <utility>
#include <vector>

namespace {

using test::check;

void set_environment(const char* name, const std::string& value)
{
#ifdef _WIN32
    _putenv_s(name, value.c_str());
#else
    setenv(name, value.c_str(), 1);
#endif
}

mandel::Options parse(const std::vector<std::string>& args)
{
    return mandel::parse_options(args);
}

void test_options()
{
    auto o = parse({});
    check(o.error.empty() && o.width == 600 && o.height == 600 && o.threads == 0 && !o.help && !o.bench, "defaults");
    check(o.explorer.limit == 250 && o.explorer.colouring == mandel::Colouring::smooth && o.explorer.samples == 1,
          "default settings");

    o = parse({ "--size", "800x500", "--threads", "3", "--iterations", "1000", "--colours", "fire", "--samples", "2",
                "--view", "-0.7436,0.1318,0.002", "--fullscreen", "--no-system-font", "--render", "out.png",
                "--bench" });
    check(o.error.empty(), "a full command line is accepted: " + o.error);
    check(o.width == 800 && o.height == 500 && o.threads == 3 && o.explorer.limit == 1000 && o.explorer.samples == 2,
          "values are stored");
    check(o.explorer.colouring == mandel::Colouring::fire && o.fullscreen && o.no_system_font && o.bench &&
              o.render_path == "out.png",
          "flags and names are stored");
    check(std::fabs(o.explorer.view.centre.real() - (-0.7436L)) < 1e-18L && o.explorer.view.span == 0.002L,
          "the view is stored");
    check(parse({ "-h" }).help && parse({ "--help" }).help, "-h and --help");
    check(parse({ "--colors", "ice" }).explorer.colouring == mandel::Colouring::ice, "the American spelling works too");
    for (const auto colouring : mandel::all_colourings)
        check(parse({ "--colours", std::string(mandel::name_of(colouring)) }).explorer.colouring == colouring,
              "every colour name parses");

    const std::vector<std::vector<std::string>> bad = {
        { "--size" },
        { "--size", "800" },
        { "--size", "800x" },
        { "--size", "99x500" },
        { "--size", "9000x500" },
        { "--size", "ax5" },
        { "--size", "-5x500" },
        { "--threads", "0" },
        { "--threads", "257" },
        { "--threads", "x" },
        { "--threads" },
        { "--iterations", "10" },
        { "--iterations", "100001" },
        { "--iterations", "1e3" },
        { "--samples", "0" },
        { "--samples", "4" },
        { "--colours", "plaid" },
        { "--colours" },
        { "--view", "1,2" },
        { "--view", "a,b,c" },
        { "--view", "9,0,1" },
        { "--view", "0,0,0" },
        { "--view", "0,0,-1" },
        { "--view", "0,0,11" },
        { "--view", "0,0,nan" },
        { "--view", "0,0,inf" },
        { "--view", "0,0,1e-30" },
        { "--render" },
        { "--render", "" },
        { "--frobnicate" },
        { "positional" },
    };
    for (const auto& args : bad) {
        std::string joined;
        for (const auto& a : args)
            joined += a + " ";
        check(!parse(args).error.empty(), "rejected: " + joined);
    }
    check(mandel::usage().find("--render") != std::string::npos &&
              mandel::usage().find("MANDELBROT_FONT") != std::string::npos,
          "usage mentions the options");
}

void test_overlay_text()
{
    mandel::Status s;
    s.fps = 59.6;
    s.frame_ms = 1.234;
    s.limit = 275;
    s.magnification = 1234567.0;
    s.centre = { -0.7436L, 0.1318L };
    s.progress = 1;
    s.render_ms = 85.4;
    s.threads = 4;
    const auto lines = mandel::status_lines(s);
    check(lines.size() == 7, "seven status lines");
    check(lines[0] == "FPS 60  frame 1.2 ms" && lines[1] == "Iterations 275" && lines[2] == "Zoom 1.23e+06x",
          "frame rate, iterations, zoom: " + lines[2]);
    check(lines[3] == "Colours smooth, 1x1 samples", "colours");
    check(lines[4] == "Re -0.7436" && lines[5] == "Im 0.1318", "centre");
    check(lines[6] == "Drawn in 85 ms, 4 threads", "render time");
    s.progress = 0.42;
    check(mandel::status_lines(s)[6] == "Drawing 42%", "progress while drawing");
    // the pixel font can draw everything the overlay says
    s.colouring = mandel::Colouring::rainbow;
    for (const auto& line : mandel::status_lines(s))
        for (const char symbol : line)
            check(mandel::find_glyph(symbol) != nullptr, std::string("the pixel font has '") + symbol + "'");
    for (const auto colouring : mandel::all_colourings) {
        s.colouring = colouring;
        const auto colour_line = mandel::status_lines(s)[3];
        for (const char symbol : colour_line)
            check(mandel::find_glyph(symbol) != nullptr,
                  std::string("the pixel font has '") + symbol + "' (" + std::string(mandel::name_of(colouring)) + ")");
    }
    for (const auto& line : mandel::help_lines())
        for (const char symbol : line)
            check(mandel::find_glyph(symbol) != nullptr,
                  std::string("the pixel font has '") + symbol + "' for the help");
}

void test_font_lookup()
{
    const auto paths = mandel::monospace_font_paths();
    check(!paths.empty(), "a list of usual font locations");
    bool dejavu = false;
    for (const auto& p : paths)
        dejavu = dejavu || p.find("DejaVuSansMono") != std::string::npos;
    check(dejavu, "DejaVu Sans Mono is on the list");
    // the environment variable wins when it names a readable file, and is ignored when it does not
    const auto named = mandel::find_monospace_font(true);
    const auto any = mandel::find_monospace_font(false);
    check(!named || !named->empty(), "a found path is not empty");
    if (any) {
        set_environment("MANDELBROT_FONT", *any);
        check(mandel::find_monospace_font(true) == any, "MANDELBROT_FONT names the font");
        set_environment("MANDELBROT_FONT", "/no/such/font.ttf");
        check(mandel::find_monospace_font(true) == any, "an unreadable MANDELBROT_FONT is ignored");
    }
}

} // namespace

int main()
{
    test_options();
    test_overlay_text();
    test_font_lookup();
    return test::finish();
}
