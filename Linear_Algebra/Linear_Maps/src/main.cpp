// linear-maps: see what a 2 x 2 matrix does to the plane, or analyse a matrix from a file.
#include "dense.hpp"
#include "linear_map.hpp"
#include "picture.hpp"
#ifdef LINEAR_MAPS_VIEWER
#include "viewer.hpp"
#endif

#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <iostream>
#include <stdexcept>
#include <string>
#include <vector>

using namespace linmap;

namespace {

const char* const kUsage =
    "usage: linear-maps [--matrix a,b,c,d | --preset NAME] [action]\n"
    "\n"
    "The matrix is [a b; c d]: i goes to (a, c) and j to (b, d). Without an action a window opens.\n"
    "\n"
    "  --matrix a,b,c,d    four numbers, row by row\n"
    "  --preset NAME       a named map (--list shows them)\n"
    "  --report            print what the map does: determinant, eigenvalues, singular values, polar parts\n"
    "  --power N           print N steps of power iteration (--start x,y; default 1,0.3)\n"
    "  --svg FILE          write the picture of the map\n"
    "  --file FILE         singular values, rank and condition of any m x n matrix, one row per line;\n"
    "                      also the eigenvalues when it is symmetric\n"
    "  --frames N          close the window after N frames (--screenshot FILE saves the last one)\n"
    "  --list, --version, --help\n";

struct UsageError : std::runtime_error {
    using std::runtime_error::runtime_error;
};

std::vector<double> numbers(const std::string& text, std::size_t count, const std::string& option) {
    std::vector<double> out;
    std::size_t at = 0;
    while (at <= text.size()) {
        const std::size_t comma = std::min(text.find(',', at), text.size());
        const std::string part = text.substr(at, comma - at);
        char* end = nullptr;
        const double value = std::strtod(part.c_str(), &end);
        if (part.empty() || end != part.c_str() + part.size() || !std::isfinite(value) || std::fabs(value) > 1e100)
            throw UsageError(option + ": '" + part + "' is not a number");
        out.push_back(value);
        at = comma + 1;
    }
    if (out.size() != count) throw UsageError(option + " needs " + std::to_string(count) + " numbers separated by commas");
    return out;
}

std::string pair(Vec2 v) { return "(" + number(v.x) + ", " + number(v.y) + ")"; }

void report(const Mat2& m) {
    const Eigen e = eigen(m);
    const Svd d = svd(m);
    std::printf("matrix        [%s %s; %s %s]\n", number(m.a, 6).c_str(), number(m.b, 6).c_str(), number(m.c, 6).c_str(), number(m.d, 6).c_str());
    std::printf("in words      %s\n", describe(m).c_str());
    std::printf("determinant   %s\ntrace         %s\n", number(determinant(m), 10).c_str(), number(trace(m), 10).c_str());
    switch (e.kind) {
        case EigenKind::Complex:
            std::printf("eigenvalues   %s +- %s i (no real eigenvector)\n", number(e.value[0], 10).c_str(), number(e.imaginary, 10).c_str());
            break;
        case EigenKind::Scalar:
            std::printf("eigenvalues   %s twice; every direction is an eigenvector\n", number(e.value[0], 10).c_str());
            break;
        case EigenKind::Defective:
            std::printf("eigenvalues   %s twice, with one direction only: %s\n", number(e.value[0], 10).c_str(), pair(e.vector[0]).c_str());
            break;
        case EigenKind::RealDistinct:
            for (int k = 0; k < 2; ++k)
                std::printf("eigenvalue %d  %s along %s\n", k + 1, number(e.value[k], 10).c_str(), pair(e.vector[k]).c_str());
            break;
    }
    for (int k = 0; k < 2; ++k)
        std::printf("singular %d    %s: %s goes to %s\n", k + 1, number(d.s[k], 10).c_str(), pair(d.v[k]).c_str(), pair(d.s[k] * d.u[k]).c_str());
    std::printf("condition     %s\n", d.s[1] > 1e-15 * d.s[0] ? number(condition(m), 6).c_str() : "infinite");
    if (const auto p = polar(m))
        std::printf("polar parts   turn by %s degrees after stretching by [%s %s; %s %s]\n", number(degrees(p->angle), 6).c_str(),
                    number(p->stretch.a).c_str(), number(p->stretch.b).c_str(), number(p->stretch.c).c_str(), number(p->stretch.d).c_str());
    else
        std::printf("polar parts   the map flips the plane (negative determinant)\n");
}

void report_power(const Mat2& m, Vec2 start, int steps) {
    const Eigen e = eigen(m);
    if (e.kind == EigenKind::RealDistinct)
        std::printf("dominant eigenvalue %s; the error should shrink by about %s per step\n", number(e.value[0], 10).c_str(),
                    number(std::fabs(e.value[1] / e.value[0]), 6).c_str());
    else if (e.kind == EigenKind::Complex)
        std::printf("the eigenvalues are complex: the direction keeps turning and does not settle\n");
    std::printf("%5s %14s %14s %18s\n", "step", "x", "y", "Rayleigh quotient");
    int k = 0;
    for (const PowerStep& s : power_iteration(m, start, steps)) std::printf("%5d %14.10f %14.10f %18.12g\n", k++, s.v.x, s.v.y, s.rayleigh);
}

void report_file(const std::string& path) {
    std::ifstream in(path);
    if (!in) throw std::runtime_error("cannot open " + path);
    const Dense a = read_matrix(in);
    const DenseSvd d = svd(a);
    const std::size_t r = rank(a, d);
    std::printf("size          %zu x %zu\nrank          %zu\n", a.rows(), a.cols(), r);
    std::printf("condition     %s\n", r == d.s.size() ? number(d.s.front() / d.s.back(), 8).c_str() : "infinite");
    for (std::size_t k = 0; k < d.s.size(); ++k) std::printf("singular %-4zu %.12g\n", k + 1, d.s[k]);
    if (is_symmetric(a)) {
        const SymmetricEigen e = symmetric_eigen(a);
        for (std::size_t k = 0; k < e.value.size(); ++k) std::printf("eigenvalue %-2zu %.12g\n", k + 1, e.value[k]);
    }
}

int run(int argc, char** argv) {
    Mat2 matrix{1, 1, 0, 1};
    Vec2 start{1, 0.3};
    bool want_report = false;
    int power = -1, frames = 0;
    std::string svg_file, matrix_file, screenshot;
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
            std::puts("linear-maps 1.0");
            return 0;
        } else if (arg == "--list") {
            for (const Preset& p : presets()) std::printf("%-11s %s\n", p.name, p.note);
            return 0;
        } else if (arg == "--matrix") {
            const auto v = numbers(value(), 4, arg);
            matrix = {v[0], v[1], v[2], v[3]};
        } else if (arg == "--preset") {
            const std::string name = value();
            const auto& list = presets();
            const auto found = std::find_if(list.begin(), list.end(), [&](const Preset& p) { return name == p.name; });
            if (found == list.end()) throw UsageError("no preset '" + name + "' (see --list)");
            matrix = found->matrix;
        } else if (arg == "--start") {
            const auto v = numbers(value(), 2, arg);
            start = {v[0], v[1]};
            if (norm(start) == 0) throw UsageError("--start needs a vector that is not zero");
        } else if (arg == "--report") {
            want_report = true;
        } else if (arg == "--power") {
            power = count(value(), arg, 10000);
        } else if (arg == "--svg") {
            svg_file = value();
        } else if (arg == "--file") {
            matrix_file = value();
        } else if (arg == "--frames") {
            frames = count(value(), arg, 1000000);
        } else if (arg == "--screenshot") {
            screenshot = value();
        } else {
            throw UsageError("unknown option " + arg);
        }
    }
    if (want_report) report(matrix);
    if (power > 0) report_power(matrix, start, power);
    if (!matrix_file.empty()) report_file(matrix_file);
    if (!svg_file.empty()) {
        std::ofstream out(svg_file, std::ios::binary);
        out << svg(matrix);
        out.close();
        if (!out) throw std::runtime_error("cannot write " + svg_file);
        std::printf("wrote %s\n", svg_file.c_str());
    }
    if (want_report || power > 0 || !matrix_file.empty() || !svg_file.empty()) return 0;
#ifdef LINEAR_MAPS_VIEWER
    return run_viewer({matrix, frames, screenshot});
#else
    (void)frames;
    throw UsageError("this build has no window: use --report, --power, --svg or --file");
#endif
}

}  // namespace

int main(int argc, char** argv) {
    try {
        return run(argc, argv);
    } catch (const UsageError& e) {
        std::fprintf(stderr, "linear-maps: %s\n\n%s", e.what(), kUsage);
        return 2;
    } catch (const std::exception& e) {
        std::fprintf(stderr, "linear-maps: %s\n", e.what());
        return 1;
    }
}
