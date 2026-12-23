// newton-fractals: which root does Newton's method find? Explore the answer in a window or from the command line.
#include "picture.hpp"
#include "text.hpp"
#ifdef NEWTON_VIEWER
#include "viewer.hpp"
#endif

#include <algorithm>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <stdexcept>
#include <string>
#include <utility>

using namespace newton;

namespace {

const char* const kUsage =
    "usage: newton-fractals [--function NAME | --roots LIST | --coefficients LIST] [options] [action]\n"
    "\n"
    "Without an action a window opens: drag the roots, zoom in, and see where Newton's method ends up.\n"
    "\n"
    "  --function NAME       a built-in function (--list shows them; default cubic)\n"
    "  --roots LIST          roots with commas between them, such as 1,-0.5+0.9i,-i; twice the same is a double root\n"
    "  --coefficients LIST   or a polynomial, highest power first: 1,0,-2,2 is z^3 - 2z + 2\n"
    "  --poles LIST          places where the function is infinite; at most 8 roots and poles together\n"
    "  --method NAME         newton (default) or halley\n"
    "  --factor A            of every step, 0.2 to 1.8 (default 1)\n"
    "  --steps N             most steps, 1 to 5000 (default 60, for all cubics 200)\n"
    "  --show NAME           basins (default), function, or cubics: a map of all cubics\n"
    "  --centre Z            middle of the picture\n"
    "  --radius R            from the middle to the nearest edge, 1e-12 to 1000\n"
    "  --report              print the function, its basins, cycles that trap Newton's method, and one path\n"
    "  --from Z              start of the path in the report (default 0.3+0.4i)\n"
    "  --image FILE          write the picture as a BMP image\n"
    "  --size WxH            of the image, 16 to 8000 pixels (default 1200x900)\n"
    "  --after N             the picture after N steps, coloured by the nearest root\n"
    "  --frames N            close the window after N frames (--screenshot FILE saves the last one)\n"
    "  --list, --version, --help\n";

struct UsageError : std::runtime_error {
    using std::runtime_error::runtime_error;
};

void report(const std::string& name, const Scene& s, View view, Complex from) {
    const Function& f = s.function;
    std::printf("function     %s: %s\n", name.c_str(), text(f).c_str());
    std::printf("method       %s, step factor %g\n", s.method.rule == Rule::Newton ? "Newton" : "Halley", s.method.factor);
    std::printf("picture      middle %s, radius %.4g, at most %d steps\n\n", text(view.centre).c_str(), view.radius, s.limit);
    std::printf("%-24s %8s %14s\n", "root", "basin", "average steps");
    double left = 1;
    const std::vector<Share> parts = shares(f, s.method, view, s.limit);
    for (std::size_t k = 0; k < parts.size(); ++k) {
        const auto same = [&](Complex r) { return std::abs(r - f.roots[k]) < kNear; };
        if (std::any_of(f.roots.begin(), f.roots.begin() + static_cast<std::ptrdiff_t>(k), same)) continue;
        const long times = static_cast<long>(std::count_if(f.roots.begin(), f.roots.end(), same));
        std::printf("%-24s %6.1f %% %14.1f%s\n", text(f.roots[k]).c_str(), 100 * parts[k].part, parts[k].steps, times > 1 ? ("   (" + std::to_string(times) + " times)").c_str() : "");
        left -= parts[k].part;
    }
    std::printf("%-24s %6.1f %%\n\n", "none", 100 * std::max(0.0, left));
    const bool plain = s.method.rule == Rule::Newton && s.method.factor == 1;
    const std::vector<Cycle> traps = plain ? cycles(f) : std::vector<Cycle>{};
    if (!plain) std::puts("traps        only looked for with Newton's method and step factor 1");
    else if (infinity_attracts(f)) std::puts("traps        infinity: starts that are far away run off");
    else if (traps.empty()) std::puts("traps        none: Newton's method finds a root from almost every start");
    for (const Cycle& c : traps) {
        std::printf("traps        a cycle of %zu points:", c.points.size());
        for (std::size_t k = 0; k < std::min<std::size_t>(c.points.size(), 6); ++k) std::printf("%s %s", k ? "," : "", text(c.points[k], 4).c_str());
        std::puts(c.points.size() > 6 ? ", ..." : "");
    }
    std::printf("\n%5s %-30s %12s %12s\n", "step", "point", "|f|", "to the root");
    const Journey end = follow(f, s.method, from, s.limit);
    Complex z = from;
    for (int n = 0; n <= s.limit; ++n) {
        const double distance = end.root < 0 ? 0 : std::abs(z - f.roots[static_cast<std::size_t>(end.root)]);
        const double size = std::abs(value(f, z));
        std::printf("%5d %-30s %12.3e %12.3e\n", n, text(z, 10).c_str(), size, distance);
        if (end.root < 0 || !end.arrived ? n >= 20 : distance < 1e-14) break;
        const Complex next = step(f, s.method, z);
        if (next == z || !(std::norm(next) < 1e30)) break;
        z = next;
    }
    if (!end.arrived) std::puts("no root reached");
}

double real(const std::string& s, const std::string& option, double lo, double hi) {
    char* end = nullptr;
    const double x = std::strtod(s.c_str(), &end);
    if (s.empty() || *end != '\0' || !(x >= lo && x <= hi)) {
        char message[160];
        std::snprintf(message, sizeof message, "%s needs a number from %g to %g", option.c_str(), lo, hi);
        throw UsageError(message);
    }
    return x;
}
int whole(const std::string& s, const std::string& option, int lo, int hi) {
    const double x = real(s, option, lo, hi);
    if (x != std::floor(x)) throw UsageError(option + " needs a whole number");
    return static_cast<int>(x);
}
Complex complex(const std::string& s, const std::string& option) {
    const std::optional<Complex> z = number(s);
    if (!z || std::abs(*z) > 1000) throw UsageError(option + ": '" + s + "' is not a complex number such as -0.5+0.9i, at most 1000 in size");
    return *z;
}
std::vector<Complex> several(const std::string& s, const std::string& option) {
    std::vector<Complex> out;
    for (std::size_t from = 0; from <= s.size();) {
        const std::size_t comma = std::min(s.find(',', from), s.size());
        out.push_back(complex(s.substr(from, comma - from), option));
        from = comma + 1;
    }
    return out;
}

int run(int argc, char** argv) {
    const auto& list = presets();
    std::string name = list[0].name, image, screenshot;
    Scene scene;
    scene.function = list[0].function;
    std::optional<Complex> centre;
    double radius = 0;
    int width = 1200, height = 900, limit = 0, frames = 0;
    Complex from(0.3, 0.4);
    bool want_report = false;
    for (int i = 1; i < argc; ++i) {
        const std::string arg = argv[i];
        const auto next = [&]() -> std::string {
            if (i + 1 >= argc) throw UsageError(arg + " needs a value");
            return argv[++i];
        };
        if (arg == "-h" || arg == "--help") {
            std::fputs(kUsage, stdout);
            return 0;
        } else if (arg == "--version") {
            std::puts("newton-fractals 1.0");
            return 0;
        } else if (arg == "--list") {
            for (const Preset& p : list) std::printf("%-8s %s\n", p.name, p.note);
            return 0;
        } else if (arg == "--function") {
            const std::string wanted = next();
            const auto found = std::find_if(list.begin(), list.end(), [&](const Preset& p) { return wanted == p.name; });
            if (found == list.end()) throw UsageError("no function '" + wanted + "' (see --list)");
            name = wanted, scene.function = found->function;
        } else if (arg == "--roots") {
            scene.function.roots = several(next(), arg), name = "your function";
        } else if (arg == "--coefficients") {
            std::vector<Complex> p = several(next(), arg);
            if (p.size() < 2 || p.size() > kMostPoints + 1 || p[0] == 0.0) throw UsageError(arg + " needs 2 to " + std::to_string(kMostPoints + 1) + " numbers, the first one not 0");
            std::reverse(p.begin(), p.end());
            scene.function.roots = solve(p), name = "your function";
        } else if (arg == "--poles") {
            scene.function.poles = several(next(), arg), name = "your function";
        } else if (arg == "--method") {
            const std::string rule = next();
            if (rule != "newton" && rule != "halley") throw UsageError("--method is newton or halley");
            scene.method.rule = rule == "halley" ? Rule::Halley : Rule::Newton;
        } else if (arg == "--factor") {
            scene.method.factor = real(next(), arg, 0.2, 1.8);
        } else if (arg == "--steps") {
            limit = whole(next(), arg, 1, 5000);
        } else if (arg == "--show") {
            const std::string show = next();
            if (show != "basins" && show != "function" && show != "cubics") throw UsageError("--show is basins, function or cubics");
            scene.show = show == "basins" ? Show::Basins : show == "function" ? Show::Function : Show::Cubics;
        } else if (arg == "--centre") {
            centre = complex(next(), arg);
        } else if (arg == "--radius") {
            radius = real(next(), arg, 1e-12, 1000);
        } else if (arg == "--report") {
            want_report = true;
        } else if (arg == "--from") {
            from = complex(next(), arg);
        } else if (arg == "--image") {
            image = next();
        } else if (arg == "--size") {
            const std::string size = next();
            const std::size_t x = size.find('x');
            if (x == std::string::npos) throw UsageError("--size needs a width and a height, such as 1200x900");
            width = whole(size.substr(0, x), arg, 16, 8000), height = whole(size.substr(x + 1), arg, 16, 8000);
        } else if (arg == "--after") {
            scene.after = whole(next(), arg, 0, 5000);
        } else if (arg == "--frames") {
            frames = whole(next(), arg, 1, 1000000);
        } else if (arg == "--screenshot") {
            screenshot = next();
        } else {
            throw UsageError("unknown option " + arg);
        }
    }
    if (scene.function.roots.size() + scene.function.poles.size() > kMostPoints) throw UsageError("at most " + std::to_string(kMostPoints) + " roots and poles together");
    scene.limit = limit ? limit : scene.show == Show::Cubics ? 200 : 60;
    View view = scene.show == Show::Cubics ? View{} : fit(scene.function);
    if (centre) view.centre = *centre;
    if (radius > 0) view.radius = radius;
    if (want_report || !image.empty()) {
        if (want_report) report(name, scene, view, from);
        if (!image.empty()) {
            Picture picture(scene, view, width, height);
            picture.compute_all(3);
            std::ofstream out(image, std::ios::binary);
            if (out) write_bmp(out, picture);
            out.close();
            if (!out) throw std::runtime_error("cannot write " + image);
            std::printf("wrote %s\n", image.c_str());
        }
        return 0;
    }
#ifdef NEWTON_VIEWER
    return run_viewer({scene, view, name, limit != 0, frames, screenshot});
#else
    (void)frames;
    throw UsageError("this build has no window: use --report or --image");
#endif
}

}  // namespace

int main(int argc, char** argv) {
    try {
        return run(argc, argv);
    } catch (const UsageError& e) {
        std::fprintf(stderr, "newton-fractals: %s\n\n%s", e.what(), kUsage);
        return 2;
    } catch (const std::exception& e) {
        std::fprintf(stderr, "newton-fractals: %s\n", e.what());
        return 1;
    }
}
