// Random walks: the command line. Without an action it opens the window (viewer.cpp).
#include "averages.hpp"
#include "board.hpp"
#include "picture.hpp"
#include "viewer.hpp"
#include "walks.hpp"

#include <cstdio>
#include <exception>
#include <fstream>
#include <stdexcept>
#include <string>

using namespace walks;

namespace {

constexpr const char* kUsage = R"(usage: random-walks [--show NAME] [options] [action]

Without an action a window opens: walkers wander off, balls fall through a Galton board, and averages settle down.

  --show NAME        walkers (default), board or averages
  --seed N           another run of chance (default 1)

walkers
  --step NAME        square, any, forward (never straight back) or levy (now and then very long)
  --walkers N        1 to 100000 (default 3000)
  --steps N          for the report 1 to 100000 (default 1000), for an image up to 100 million

board
  --rows N           rows of pegs, 1 to 60 (default 12)
  --right P          chance to go right at a peg, 0 to 1 (default 0.5)
  --balls N          balls in the report (default 10000)

averages
  --source NAME      die, waiting, humps, lottery or cauchy
  --size N           numbers in every average, 1 to 1000 (default 30)
  --people N         people who average, 10 to 100000 (default 4000)

actions
  --report           print the numbers and what theory says about them
  --home             the chance of coming home on a line, in the plane and in space
  --image FILE       one long walk as a BMP picture, coloured by time
  --pixels WxH       size of the picture (default 1200x900)
  --frames N         close the window after N frames
  --screenshot FILE  with --frames, save the last one as PNG
  -h, --help         this text
      --version      the version
)";

struct UsageError : std::runtime_error {
    using std::runtime_error::runtime_error;
};

void report_walkers(Step step, int walkers, int steps, std::uint32_t seed) {
    const StepKind& kind = kSteps[static_cast<std::size_t>(step)];
    std::printf("steps        %s: %s\nwalkers      %d\n\n", kind.name, kind.note, walkers);
    const bool grid = step == Step::Square, levy = step == Step::Levy;
    std::printf("%8s %12s %12s %14s %14s%s\n", "steps", "distance", "expected", "half within", "expected", grid ? "   been back    expected" : "");
    const std::vector<double> home = grid ? chance_home(2, std::min(steps, 10000)) : std::vector<double>{};
    Crowd crowd(step, walkers, seed);
    for (int n = 1;; n = std::min(steps, n * 10)) {
        crowd.step(n - crowd.steps());
        std::vector<double> distances;
        for (int i = 0; i < walkers; ++i) distances.push_back(std::hypot(crowd.x(i), crowd.y(i)));
        std::printf("%8d %12.2f ", n, crowd.spread());
        if (levy) std::printf("%12s ", "no limit");
        else std::printf("%12.2f ", std::sqrt(mean_square(step, n)));
        std::printf("%14.2f %14.2f", quantile(distances, 0.5), half_radius(step, n));
        if (grid) std::printf(" %9.1f %%", 100 * crowd.been_back());
        if (grid && n <= 10000) std::printf(" %9.1f %%", 100 * home[static_cast<std::size_t>(n / 2)]);
        std::printf("\n");
        if (n == steps) break;
    }
    std::puts(levy ? "\ndistance: root mean square. It is ruled by the longest steps, so it jumps from run to run." : "\ndistance: root mean square. It grows like the square root of the number of steps.");
}

void report_home(std::uint32_t seed) {
    constexpr int kWalkers = 20000;
    std::puts("The chance of having been back at the start, on the points of a grid. In brackets: measured.\n");
    std::printf("%8s %18s %18s %18s\n", "steps", "on a line", "in the plane", "in space");
    std::array<std::vector<double>, 3> chance;
    for (int d = 1; d <= 3; ++d) chance[static_cast<std::size_t>(d - 1)] = chance_home(d, 10000);
    for (const int steps : {2, 10, 100, 1000, 10000}) {
        std::printf("%8d", steps);
        for (int d = 1; d <= 3; ++d) {
            const double exact = 100 * chance[static_cast<std::size_t>(d - 1)][static_cast<std::size_t>(steps / 2)];
            if (steps <= 1000) std::printf("   %5.1f %% (%5.1f)", exact, 100 * measure_home(d, steps, kWalkers, seed));
            else std::printf("   %5.1f %%        ", exact);
        }
        std::printf("\n");
    }
    std::printf("%8s   %5.1f %%           %5.1f %%           %5.2f %%\n", "for ever", 100.0, 100.0, 100 * kHomeInSpace);
}

void report_board(int rows, double right, int balls, std::uint32_t seed) {
    Board board(rows, right, seed);
    board.drop(balls);
    std::printf("board        %d rows, a ball goes right with chance %g\nballs        %d\n\n", rows, right, balls);
    std::printf("%5s %10s %10s %10s\n", "bin", "balls", "expected", "bell");
    const std::vector<double> chance = binomial(rows, right);
    const double mean = board.expected_mean(), deviation = board.expected_deviation();
    for (std::size_t k = 0; k < chance.size(); ++k) {
        const double curve = deviation > 0 ? bell(static_cast<double>(k), mean, deviation) : 0;
        std::printf("%5zu %10lld %10.1f %10.1f\n", k, board.bins()[k], balls * chance[k], balls * curve);
    }
    std::printf("\nmean         %.3f, expected %.3f\ndeviation    %.3f, expected %.3f\n", board.mean(), mean, board.deviation(), deviation);
}

/// Not "-0.000".
double tidy(double x) { return std::abs(x) < 0.0005 ? 0 : x; }

void report_averages(Source source, int size, int people, std::uint32_t seed) {
    const SourceKind& kind = kind_of(source);
    const bool cauchy = source == Source::Cauchy;
    std::printf("numbers      %s: %s\npeople       %d, each averages their own numbers\n\n", kind.name, kind.note, people);
    std::printf("%8s %12s %16s %12s %20s\n", "numbers", "middle", "95 % within", "expected", "inside that range");
    const Averages all(source, people, size, seed);
    for (int n = 1;; n = std::min(size, n * 10)) {
        const std::vector<double>& mine = all.at(all.checkpoint(n));
        std::vector<double> off;
        for (const double a : mine) off.push_back(std::abs(a - kind.mean));
        const int kept = all.sizes()[all.checkpoint(n)];
        const double reach = expected_reach(source, kept);
        std::printf("%8d %12.3f %7s %8.3f %12.3f %18.1f %%\n", kept, tidy(quantile(mine, 0.5)), "+-", quantile(off, 0.95), reach, 100 * share_within(mine, kind.mean, reach));
        if (n == size) break;
    }
    std::puts(cauchy ? "\nThe range does not shrink: these numbers have no mean, so an average is no better than a single one."
                     : "\nThe range shrinks like 1 / sqrt(n), and the averages follow a bell curve more and more closely.");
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
template <class List> auto pick(const List& list, const std::string& wanted, const std::string& option) {
    std::string names;
    for (const auto& entry : list) {
        if (wanted == entry.id) return entry;
        names += (names.empty() ? "" : ", ") + std::string(entry.id);
    }
    throw UsageError(option + " is one of " + names);
}

int run(int argc, char** argv) {
    ViewerOptions options;
    int steps = 1000, balls = 10000, people = 4000, width = 1200, height = 900;
    bool want_report = false, want_home = false;
    std::string image;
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
            std::puts("random-walks 1.0");
            return 0;
        } else if (arg == "--show") {
            const std::string show = next();
            if (show != "walkers" && show != "board" && show != "averages") throw UsageError("--show is walkers, board or averages");
            options.show = show == "walkers" ? Show::Walkers : show == "board" ? Show::Board : Show::Averages;
        } else if (arg == "--seed") {
            options.seed = static_cast<std::uint32_t>(whole(next(), arg, 0, 2000000000));
        } else if (arg == "--step") {
            options.step = pick(kSteps, next(), arg).step;
        } else if (arg == "--walkers") {
            options.walkers = whole(next(), arg, 1, 100000);
        } else if (arg == "--steps") {
            steps = whole(next(), arg, 1, 100000000), options.head_start = steps;
        } else if (arg == "--rows") {
            options.rows = whole(next(), arg, 1, kMostRows);
        } else if (arg == "--right") {
            options.right = real(next(), arg, 0, 1);
        } else if (arg == "--balls") {
            balls = whole(next(), arg, 1, 100000000), options.head_start = balls;
        } else if (arg == "--source") {
            options.source = pick(kSources, next(), arg).source;
        } else if (arg == "--size") {
            options.size = whole(next(), arg, 1, 1000);
        } else if (arg == "--people") {
            people = whole(next(), arg, 10, 100000);
        } else if (arg == "--report") {
            want_report = true;
        } else if (arg == "--home") {
            want_home = true;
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
    if (want_report && options.show == Show::Walkers && steps > 100000) throw UsageError("--report takes at most 100000 steps");
    if (want_home) report_home(options.seed);
    if (want_report && options.show == Show::Walkers) report_walkers(options.step, options.walkers, steps, options.seed);
    if (want_report && options.show == Show::Board) report_board(options.rows, options.right, balls, options.seed);
    if (want_report && options.show == Show::Averages) report_averages(options.source, options.size, people, options.seed);
    if (!image.empty()) {
        std::ofstream out(image, std::ios::binary);
        if (out) write_bmp(out, long_walk(options.step, steps, width, height, options.seed));
        out.close();
        if (!out) throw std::runtime_error("cannot write " + image);
        std::printf("wrote %s\n", image.c_str());
    }
    if (want_report || want_home || !image.empty()) return 0;
#ifdef WALKS_VIEWER
    return run_viewer(options);
#else
    throw UsageError("this build has no window: use --report, --home or --image");
#endif
}

}  // namespace

int main(int argc, char** argv) {
    try {
        return run(argc, argv);
    } catch (const UsageError& e) {
        std::fprintf(stderr, "random-walks: %s\n\n%s", e.what(), kUsage);
        return 2;
    } catch (const std::exception& e) {
        std::fprintf(stderr, "random-walks: %s\n", e.what());
        return 1;
    }
}
