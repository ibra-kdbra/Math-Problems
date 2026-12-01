// Chaos Equations: random quadratic maps of the plane, iterated while a time parameter sweeps.
//
// usage: ChaosEquations [CODE] [--seed N] [--time T] [--size WxH]

#include "quadratic_map.hpp"
#include "time_sweep.hpp"
#include "viewer.hpp"

#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <iostream>
#include <random>
#include <string>

namespace {

const char* const kUsage =
    "usage: ChaosEquations [CODE] [--seed N] [--time T] [--size WxH]\n"
    "\n"
    "  CODE        six characters from _ and A-Z (e.g. SJZOAH): start with this equation in repeat mode\n"
    "  --seed N    seed for the random equations and colours (default: random)\n"
    "  --time T    start the sweep at t = T, between -3 and 3 (default -3)\n"
    "  --size WxH  window size in pixels (default 1280x720)\n";

const char* const kControls =
    "Controls:\n"
    "  A  automatic mode (new random equation after each sweep)    R  repeat mode\n"
    "  N  new random equation    C  center and zoom on the points    D  dot size (1, 3, 10)\n"
    "  I  hide the first 100 iterates    T  trails (short, long, permanent, none)    P  pause\n"
    "  S  append the code to saved.txt    L  type a code, Enter to load    H  help on screen\n"
    "  hold Space: play t backwards    hold LShift: slower (x0.1)    hold RShift: faster (x10)\n"
    "  Esc  quit\n";

[[noreturn]] void usageError(const std::string& message)
{
    std::cerr << "ChaosEquations: " << message << "\n\n" << kUsage;
    std::exit(2);
}

double parseNumber(const std::string& text, const char* option)
{
    char* end = nullptr;
    const double value = std::strtod(text.c_str(), &end);
    if (text.empty() || *end != '\0')
        usageError(std::string(option) + " needs a number, not '" + text + "'");
    return value;
}

}  // namespace

int main(int argc, char* argv[])
{
    chaos::ViewerOptions options;
    options.seed = std::random_device{}();

    for (int i = 1; i < argc; ++i) {
        const std::string arg = argv[i];
        const auto value = [&]() -> std::string {
            if (i + 1 >= argc)
                usageError(arg + " needs a value");
            return argv[++i];
        };
        if (arg == "-h" || arg == "--help") {
            std::cout << kUsage << '\n' << kControls;
            return 0;
        } else if (arg == "--seed") {
            const double seed = parseNumber(value(), "--seed");
            if (seed < 0 || seed > 4294967295.0 || seed != std::floor(seed))
                usageError("--seed must be an integer from 0 to 4294967295");
            options.seed = static_cast<std::uint32_t>(seed);
        } else if (arg == "--time") {
            const double t = parseNumber(value(), "--time");
            if (!(t >= chaos::TimeSweep::kStart && t <= chaos::TimeSweep::kEnd))
                usageError("--time must be between -3 and 3");
            options.startTime = t;
        } else if (arg == "--size") {
            unsigned w = 0, h = 0;
            char tail = 0;
            if (std::sscanf(value().c_str(), "%ux%u%c", &w, &h, &tail) != 2 || w < 200 || h < 150 || w > 8192 || h > 8192)
                usageError("--size must look like 1280x720 (200x150 to 8192x8192)");
            options.width = w;
            options.height = h;
        } else if (!arg.empty() && arg[0] == '-') {
            usageError("unknown option " + arg);
        } else if (options.start) {
            usageError("only one code can be given");
        } else if (const auto map = chaos::decode(arg)) {
            options.start = map;
        } else {
            usageError("'" + arg + "' is not a code: six characters from _ and A-Z");
        }
    }

    std::cout << kControls << std::endl;
    chaos::Viewer viewer(options);
    viewer.run();
    return 0;
}
