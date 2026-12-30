// L-systems: the command line. Without an action it opens the window (viewer.cpp).
#include "gallery.hpp"
#include "growth.hpp"
#include "picture.hpp"
#include "viewer.hpp"

#include <cstdio>
#include <exception>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <iterator>
#include <stdexcept>
#include <string>

using namespace lsys;

std::string read_file(const std::string& file) {
    std::ifstream in(file, std::ios::binary);
    if (!in) throw std::runtime_error("cannot read " + file);
    return {std::istreambuf_iterator<char>(in), std::istreambuf_iterator<char>()};
}

namespace {

constexpr const char* kUsage = R"(usage: l-systems [--system NAME | --file FILE] [options] [action]

Without an action a window opens and shows plants and curves that grow from a few rewriting rules.

  --system NAME      one of the gallery, see --list (default snowflake)
  --file FILE        your own system; - reads it from the standard input
  --steps N          how often the rules are applied, 0 to 40
  --angle A          degrees of a turn
  --seed N           another plant, for systems with chance (default 1)
  --turn A, --tilt A look at a plant in space from another side (degrees)

actions
  --list             the gallery
  --report           count symbols and lines, and say how fast they grow
  --word             print the word (at most 100000 symbols)
  --rules            print the system in the format that --file reads
  --image FILE       write a picture: .svg, or .bmp
  --pixels WxH       size of the picture (default 1200x900)
  --frames N         close the window after N frames
  --screenshot FILE  with --frames, save the last one as PNG
  -h, --help         this text
      --version      the version

A system is a text file:
  axiom = X              the word to start with
  X = F[+X][-X]FX        a rule: in every step, each X becomes this word
  F = FF                 with two rules for a letter, F:2 = ... and F:1 = ..., chance picks one
  end X = @              a rule for after the last step
  angle = 25             also: steps, heading, width, look = plant

The turtle understands
  F G   a line           + -   turn left, right       [ ]   start and end a branch
  f     a step           & ^   turn down, up          !     thinner lines
  @     a leaf           \ /   roll left, right       *     shorter steps
  %     a blossom        |     turn round             F(2), +(30)   with a number
)";

struct UsageError : std::runtime_error {
    using std::runtime_error::runtime_error;
};

void report(const Item& item, int steps, std::uint32_t seed) {
    const Growth growth(item.system);
    const bool random = item.system.random();
    std::printf("%s: %s\n\n%s\n", item.name.c_str(), item.note.c_str(), system_text(item.system).c_str());
    std::printf("%5s %16s %16s %10s %10s%s\n", "steps", random ? "symbols (mean)" : "symbols", random ? "lines (mean)" : "lines", "times", "size", random ? "  lines of this plant" : "");
    double before = 0;
    for (int n = 0; n <= steps; ++n) {
        const double lines = growth.lines(n);
        std::printf("%5d %16.10g %16.10g ", n, growth.length(n), lines);
        if (before > 0) std::printf("%10.4f ", lines / before);
        else std::printf("%10s ", "");
        if (growth.length(n) <= 5e6) {
            const Drawing drawing = draw(item.system, n, seed);
            std::printf("%10.4g", drawing.extent());
            if (random) std::printf(" %12zu", drawing.lines);
        } else {
            std::printf("%10s", "-");
        }
        std::printf("\n");
        before = lines;
    }
    std::puts("\nin the long run");
    if (const std::optional<int> degree = growth.degree()) std::printf(*degree ? "  lines      grow like the number of steps to the power of %d\n" : "  lines      stay the same\n", *degree);
    else std::printf("  lines      %.6f times as many with every step\n", growth.rate());
    if (const std::optional<double> scale = growth.scale(); scale && *scale > 1 + 1e-6) std::printf("  size       %.6f times as large with every step\n", *scale);
    if (const std::optional<double> dimension = growth.dimension()) std::printf("  dimension  %.6f%s\n", *dimension, *dimension > (item.system.planar() ? 2 : 3) + 1e-9 ? ", more than there is room for: the lines cover each other" : "");
}

double real(const std::string& s, const std::string& option, double lo, double hi) {
    double x = 0;
    std::size_t used = 0;
    try {
        x = std::stod(s, &used);
    } catch (const std::exception&) {
        used = 0;
    }
    if (used == 0 || used != s.size() || !(x >= lo && x <= hi)) {
        char message[160];
        std::snprintf(message, sizeof message, "%s needs a number from %.10g to %.10g", option.c_str(), lo, hi);
        throw UsageError(message);
    }
    return x;
}
int whole(const std::string& s, const std::string& option, int lo, int hi) {
    const double x = real(s, option, lo, hi);
    if (x != std::floor(x)) throw UsageError(option + " needs a whole number");
    return static_cast<int>(x);
}
bool ends_with(const std::string& s, const std::string& end) { return s.size() >= end.size() && s.compare(s.size() - end.size(), end.size(), end) == 0; }

void write_image(const std::string& file, const System& system, int steps, const ViewerOptions& options, int width, int height) {
    const bool svg = ends_with(file, ".svg");
    if (!svg && !ends_with(file, ".bmp")) throw UsageError("--image writes .svg and .bmp files");
    const Drawing drawing = draw(system, steps, options.seed);
    if (drawing.cut) throw UsageError(std::to_string(steps) + " steps are too many for a picture of this system");
    const std::vector<Shape> all = shapes(system, drawing, options.view, width, height);
    std::ofstream out(file, std::ios::binary);
    if (out && svg) write_svg(out, all, width, height);
    if (out && !svg) write_bmp(out, picture_of(all, width, height));
    out.close();
    if (!out) throw std::runtime_error("cannot write " + file);
    std::printf("wrote %s with %zu lines\n", file.c_str(), drawing.lines);
}

int run(int argc, char** argv) {
    ViewerOptions options;
    for (const Entry& e : kGallery) options.items.push_back({e.id, e.name, e.note, parse_system(e.text)});
    int width = 1200, height = 900;
    bool want_list = false, want_report = false, want_word = false, want_rules = false;
    std::string image;
    std::optional<double> angle;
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
            std::puts("l-systems 1.0");
            return 0;
        } else if (arg == "--system") {
            const std::string wanted = next();
            std::string names;
            bool found = false;
            for (std::size_t k = 0; k < options.items.size(); ++k) {
                if (options.items[k].id == wanted) options.item = k, found = true;
                names += (k ? ", " : "") + options.items[k].id;
            }
            if (!found) throw UsageError("--system is one of " + names);
        } else if (arg == "--file") {
            const std::string file = next();
            const std::string text = file == "-" ? std::string(std::istreambuf_iterator<char>(std::cin), std::istreambuf_iterator<char>()) : read_file(file);
            if (options.items.size() > kGallery.size()) options.items.erase(options.items.begin());
            options.items.insert(options.items.begin(), {"file", file == "-" ? "Your system" : std::filesystem::path(file).filename().string(), "your own rules", parse_system(text)});
            options.item = 0, options.file = file == "-" ? "" : file;
        } else if (arg == "--steps") {
            options.steps = whole(next(), arg, 0, kMostSteps);
        } else if (arg == "--angle") {
            angle = real(next(), arg, -360, 360);
        } else if (arg == "--seed") {
            options.seed = static_cast<std::uint32_t>(whole(next(), arg, 0, 2000000000));
        } else if (arg == "--turn") {
            options.view.yaw = real(next(), arg, -360, 360) * kPi / 180;
        } else if (arg == "--tilt") {
            options.view.pitch = real(next(), arg, -90, 90) * kPi / 180;
        } else if (arg == "--list") {
            want_list = true;
        } else if (arg == "--report") {
            want_report = true;
        } else if (arg == "--word") {
            want_word = true;
        } else if (arg == "--rules") {
            want_rules = true;
        } else if (arg == "--image") {
            image = next();
        } else if (arg == "--pixels") {
            const std::string size = next();
            const std::size_t x = size.find('x');
            if (x == std::string::npos) throw UsageError("--pixels needs a width and a height, such as 1200x900");
            width = whole(size.substr(0, x), arg, 16, 8000), height = whole(size.substr(x + 1), arg, 16, 8000);
        } else if (arg == "--frames") {
            options.frames = whole(next(), arg, 1, 1000000);
        } else if (arg == "--screenshot") {
            options.screenshot = next();
        } else {
            throw UsageError("unknown option " + arg);
        }
    }
    Item& item = options.items[options.item];
    if (angle) item.system.angle = *angle;
    const int steps = options.steps.value_or(item.system.steps);
    if (want_list)
        for (const Entry& e : kGallery) std::printf("%-10s %s: %s\n", e.id, e.name, e.note);
    if (want_rules) std::fputs(system_text(item.system).c_str(), stdout);
    if (want_report) report(item, steps, options.seed);
    if (want_word) {
        constexpr std::size_t kMost = 100000;
        const Word word = word_after(item.system, steps, options.seed, kMost + 1);
        const bool more = word.size() > kMost;
        std::printf("%s%s\n", word_text(more ? Word(word.begin(), word.end() - 1) : word).c_str(), more ? " ..." : "");
    }
    if (!image.empty()) write_image(image, item.system, steps, options, width, height);
    if (want_list || want_rules || want_report || want_word || !image.empty()) return 0;
#ifdef LSYSTEMS_VIEWER
    return run_viewer(options);
#else
    throw UsageError("this build has no window: use --list, --report, --word, --rules or --image");
#endif
}

}  // namespace

int main(int argc, char** argv) {
    try {
        return run(argc, argv);
    } catch (const UsageError& e) {
        std::fprintf(stderr, "l-systems: %s\n\n%s", e.what(), kUsage);
        return 2;
    } catch (const std::exception& e) {
        std::fprintf(stderr, "l-systems: %s\n", e.what());
        return 1;
    }
}
