// fourier-epicycles: draw a shape and watch rotating circles rebuild it, or analyse one from the command line.
#include "fourier.hpp"
#include "picture.hpp"
#include "shapes.hpp"
#ifdef EPICYCLES_VIEWER
#include "viewer.hpp"
#endif

#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <stdexcept>
#include <string>

using namespace epicycles;

namespace {

const char* const kUsage =
    "usage: fourier-epicycles [--shape NAME | --points FILE] [--circles N] [action]\n"
    "\n"
    "Without an action a window opens: draw with the mouse, and circles rebuild the drawing.\n"
    "\n"
    "  --shape NAME     a built-in curve (--list shows them; default heart)\n"
    "  --points FILE    a closed curve, one point \"x y\" per line\n"
    "  --circles N      how many circles to use, 1 to 1023 (default 30)\n"
    "  --report         print the largest circles and the error that is left\n"
    "  --svg FILE       write an animated SVG that any browser plays\n"
    "  --frames N       close the window after N frames (--screenshot FILE saves the last one)\n"
    "  --list, --version, --help\n";

struct UsageError : std::runtime_error {
    using std::runtime_error::runtime_error;
};

void report(const std::string& name, const Curve& samples, const Series& s, std::size_t circles) {
    const Curve drawn = synthesise(s, circles);
    double worst = 0;
    for (std::size_t i = 0; i < samples.size(); ++i) worst = std::max(worst, std::abs(samples[i] - drawn[i]));
    std::printf("curve          %s, %zu points at equal distances; its larger side runs from -1 to 1\n", name.c_str(), samples.size());
    std::printf("circles        %zu\n", circles);
    std::printf("typical error  %.6f (root mean square)\nworst error    %.6f\n", rms_error(s, circles), worst);
    for (const double percent : {5.0, 1.0, 0.1}) std::printf("circles for %4.1f %% typical error: %zu\n", percent, circles_for(s, percent / 100));
    std::printf("\n%5s %7s %12s %10s %12s\n", "rank", "turns", "radius", "start", "error left");
    for (std::size_t i = 0; i < std::min<std::size_t>(circles, 20); ++i)
        std::printf("%5zu %7d %12.8f %9.2f\xC2\xB0 %12.8f\n", i + 1, s.terms[i].turns, s.terms[i].radius(), std::arg(s.terms[i].c) * 180 / kPi, rms_error(s, i + 1));
    if (circles > 20) std::printf("... and %zu more\n", circles - 20);
}

int run(int argc, char** argv) {
    std::string name = "heart", points_file, svg_file, screenshot;
    std::size_t circles = 30;
    int frames = 0;
    bool want_report = false;
    const auto count = [](const std::string& text, const std::string& option, int most) {
        char* end = nullptr;
        const long value = std::strtol(text.c_str(), &end, 10);
        if (text.empty() || *end != '\0' || value < 1 || value > most) throw UsageError(option + " needs a whole number from 1 to " + std::to_string(most));
        return static_cast<int>(value);
    };
    for (int i = 1; i < argc; ++i) {
        const std::string arg = argv[i];
        const auto value = [&]() -> std::string {
            if (i + 1 >= argc) throw UsageError(arg + " needs a value");
            return argv[++i];
        };
        if (arg == "-h" || arg == "--help") {
            std::fputs(kUsage, stdout);
            return 0;
        } else if (arg == "--version") {
            std::puts("fourier-epicycles 1.0");
            return 0;
        } else if (arg == "--list") {
            for (const Shape& s : shapes()) std::printf("%-9s %s\n", s.name, s.note);
            return 0;
        } else if (arg == "--shape") {
            name = value();
            points_file.clear();
        } else if (arg == "--points") {
            points_file = value();
        } else if (arg == "--circles") {
            circles = static_cast<std::size_t>(count(value(), arg, static_cast<int>(kSamples) - 1));
        } else if (arg == "--report") {
            want_report = true;
        } else if (arg == "--svg") {
            svg_file = value();
        } else if (arg == "--frames") {
            frames = count(value(), arg, 1000000);
        } else if (arg == "--screenshot") {
            screenshot = value();
        } else {
            throw UsageError("unknown option " + arg);
        }
    }
    Curve points;
    if (points_file.empty()) {
        const auto& list = shapes();
        const auto found = std::find_if(list.begin(), list.end(), [&](const Shape& s) { return name == s.name; });
        if (found == list.end()) throw UsageError("no shape '" + name + "' (see --list)");
        points = found->points();
    } else {
        std::ifstream in(points_file);
        if (!in) throw std::runtime_error("cannot open " + points_file);
        points = read_points(in);
        name = points_file;
    }
    if (want_report || !svg_file.empty()) {
        const Curve samples = resample(normalise(points));
        const Series s = analyse(samples);
        if (want_report) report(name, samples, s, circles);
        if (!svg_file.empty()) {
            std::ofstream out(svg_file, std::ios::binary);
            out << svg(s, circles, samples);
            out.close();
            if (!out) throw std::runtime_error("cannot write " + svg_file);
            std::printf("wrote %s\n", svg_file.c_str());
        }
        return 0;
    }
#ifdef EPICYCLES_VIEWER
    return run_viewer({points, name, circles, frames, screenshot});
#else
    (void)frames;
    throw UsageError("this build has no window: use --report or --svg");
#endif
}

}  // namespace

int main(int argc, char** argv) {
    try {
        return run(argc, argv);
    } catch (const UsageError& e) {
        std::fprintf(stderr, "fourier-epicycles: %s\n\n%s", e.what(), kUsage);
        return 2;
    } catch (const std::exception& e) {
        std::fprintf(stderr, "fourier-epicycles: %s\n", e.what());
        return 1;
    }
}
