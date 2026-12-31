// Prime patterns: the command line. Without an action it opens the window (viewer.cpp).
#include "picture.hpp"
#include "rebuilt.hpp"
#include "viewer.hpp"

#include <cstdio>
#include <exception>
#include <fstream>
#include <optional>
#include <stdexcept>
#include <string>

using namespace primes;

namespace {

constexpr const char* kUsage = R"(usage: prime-patterns [--show NAME] [options] [action]

Without an action a window opens: primes on a spiral, primes in the plane, and the staircase that counts them.

  --show NAME        spiral (default), plane or steps
  --across N         numbers across the picture, 9 to 9000

spiral
  --start N          the number in the middle, 0 to 1000000000000 (default 1)
  --rings N          how far the spiral goes, 1 to 2000 (default 500)
  --divisors         colour every number by how many divisors it has
  --plain            do not mark the best diagonals

plane
  --lattice NAME     gauss (default) or eisenstein
  --jump N           squared length of the longest jump, 1 to 16 (default 8)

steps
  --zeros N          waves to start with, 0 to 500 (default 0; 100 for the report)
  --up-to N          the staircase ends at 30, 100 (default), 300 or 1000

actions
  --report           the numbers behind the picture
  --count N          the primes up to N, at most 10000000000000, next to three estimates
  --factor A,B       the prime factors of A + B i, or of A + B w with --lattice eisenstein
  --image FILE       the spiral or the plane as a BMP picture
  --pixels WxH       size of the picture (default 1200x1200)
  --frames N         close the window after N frames
  --screenshot FILE  with --frames, save the last one as PNG
  -h, --help         this text
      --version      the version
)";

struct UsageError : std::runtime_error {
    using std::runtime_error::runtime_error;
};

void report_spiral(const Spiral& spiral) {
    const std::vector<std::uint32_t> small_primes = primes_up_to(1000000);
    std::printf("spiral       from %llu, %d rings\nnumbers      %zu, %zu of them prime\n\n", static_cast<unsigned long long>(spiral.start()), spiral.rings(), spiral.numbers(), spiral.count());
    std::printf("The half diagonals with the most primes, as predicted from the polynomial alone:\n\n%-26s %4s %9s %9s %10s %10s\n", "numbers", "j", "how many", "primes", "predicted", "elsewhere");
    int counted = 0;
    double predicted = 0;
    for (const Arm& arm : spiral.richest(10)) {
        const Quadratic f = polynomial_of(arm, static_cast<i64>(spiral.start()));
        const Spiral::Tally t = spiral.tally(arm, small_primes);
        std::printf("%-26s %4s %9d %9d %10.1f %10.1f\n", text_of(f).c_str(), f.odd ? "odd" : "even", t.numbers, t.primes, t.expected(), t.usual);
        counted += t.primes, predicted += t.expected();
    }
    std::printf("%-41s %9d %10.1f\n", "all ten", counted, predicted);
}

void report_plane(Lattice lattice, int jump) {
    Plane plane(lattice, jump > 10 && lattice == Lattice::Gauss ? 4400 : 1100);
    const Numbers& numbers = plane.numbers();
    std::printf("%s primes, %zu of them within %d of 0\n\n%10s %10s %18s %10s %8s\n", lattice == Lattice::Gauss ? "Gaussian" : "Eisenstein", plane.count(), plane.reach(), "jump", "reached", "farthest", "distance", "jumps");
    std::size_t before = 0;
    for (int j = 1; j <= jump; ++j) {
        const Plane::Walk walk = plane.walk(j);
        if (walk.reached == before) continue;  // no two primes are this far apart, or it does not help
        before = walk.reached;
        std::printf("%10s %10zu ", ("root " + std::to_string(j)).c_str(), walk.reached);
        if (walk.ended) std::printf("%18s %10.2f %8d\n", numbers.text(walk.farthest).c_str(), std::sqrt(static_cast<double>(numbers.norm(walk.farthest))), walk.steps);
        else std::printf("%18s\n", "goes on");
    }
    std::puts("\nWhether some length of jump leads arbitrarily far is not known.");
}

void report_steps(int end, int count) {
    const std::vector<double> heights = zeros(static_cast<std::size_t>(count));
    std::printf("zeros        %d", count);
    if (count) std::printf(", from 1/2 + %.6f i to 1/2 + %.6f i", heights.front(), heights.back());
    std::printf("\n\n%10s %10s %14s %12s\n", "x", "primes", "without waves", "rebuilt");
    for (int k = 1; k <= 10; ++k) {
        const double x = end * k / 10 + 0.5;  // between two whole numbers, where no step is
        const std::vector<Root> roots = roots_of(x);
        const double smooth = smooth_count(x);
        double sum = smooth;
        for (const double gamma : heights) sum += wave(gamma, roots);
        std::printf("%10.1f %10llu %14.3f %12.3f\n", x, static_cast<unsigned long long>(count_primes(static_cast<u64>(x))), smooth, sum);
    }
}

void report_count(u64 n) {
    const u64 count = count_primes(n);
    const double x = static_cast<double>(n), exact = static_cast<double>(count);
    std::printf("primes up to %llu: %llu\n", static_cast<unsigned long long>(n), static_cast<unsigned long long>(count));
    if (n < 3) return;
    std::printf("\n%-34s %20s %16s\n", "estimate", "", "off by");
    const auto line = [&](const char* name, double value) { std::printf("%-34s %20.0f %+16.0f\n", name, value, value - exact); };
    line("x / ln x", x / std::log(x));
    line("Gauss: integral of 1 / ln x", log_integral(x) - log_integral(2));
    line("Riemann: before the first wave", riemann_count(x));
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
        std::snprintf(message, sizeof message, "%s needs a number from %.15g to %.15g", option.c_str(), lo, hi);
        throw UsageError(message);
    }
    return x;
}
i64 whole(const std::string& s, const std::string& option, double lo, double hi) {
    const double x = real(s, option, lo, hi);
    if (x != std::floor(x)) throw UsageError(option + " needs a whole number");
    return static_cast<i64>(x);
}
/// "7,4" or "1200x900"
std::pair<i64, i64> pair(const std::string& s, char between, const std::string& option, double lo, double hi) {
    const std::size_t at = s.find(between);
    if (at == std::string::npos) throw UsageError(option + " needs two numbers with a " + between + " between them");
    return {whole(s.substr(0, at), option, lo, hi), whole(s.substr(at + 1), option, lo, hi)};
}

int run(int argc, char** argv) {
    ViewerOptions options;
    int width = 1200, height = 1200;
    bool want_report = false, zeros_given = false, acted = false;
    std::string image, factor;
    std::optional<u64> count;
    for (int i = 1; i < argc; ++i) {
        const std::string arg = argv[i];
        const auto next = [&]() -> std::string {
            if (i + 1 >= argc) throw UsageError(arg + " needs a value");
            return argv[++i];
        };
        const auto number = [&](double lo, double hi) { return static_cast<int>(whole(next(), arg, lo, hi)); };
        if (arg == "-h" || arg == "--help") {
            std::fputs(kUsage, stdout);
            return 0;
        } else if (arg == "--version") {
            std::puts("prime-patterns 1.0");
            return 0;
        } else if (arg == "--show") {
            const std::string show = next();
            if (show != "spiral" && show != "plane" && show != "steps") throw UsageError("--show is spiral, plane or steps");
            options.show = show == "spiral" ? Show::Spiral : show == "plane" ? Show::Plane : Show::Steps;
        } else if (arg == "--across") {
            options.across = real(next(), arg, 9, 9000);
        } else if (arg == "--start") {
            options.start = static_cast<u64>(whole(next(), arg, 0, static_cast<double>(kMostSieved)));
        } else if (arg == "--rings") {
            options.rings = number(1, 2000);
        } else if (arg == "--divisors") {
            options.divisors = true;
        } else if (arg == "--plain") {
            options.lines = false;
        } else if (arg == "--lattice") {
            const std::string lattice = next();
            if (lattice != "gauss" && lattice != "eisenstein") throw UsageError("--lattice is gauss or eisenstein");
            options.lattice = lattice == "gauss" ? Lattice::Gauss : Lattice::Eisenstein;
        } else if (arg == "--jump") {
            options.jump = number(1, 16);
        } else if (arg == "--zeros") {
            options.zeros = number(0, kMostZeros), zeros_given = true;
        } else if (arg == "--up-to") {
            options.up_to = number(30, 1000);
            if (std::find(kEnds.begin(), kEnds.end(), options.up_to) == kEnds.end()) throw UsageError("--up-to is 30, 100, 300 or 1000");
        } else if (arg == "--report") {
            want_report = true;
        } else if (arg == "--count") {
            count = static_cast<u64>(whole(next(), arg, 0, 1e13));
        } else if (arg == "--factor") {
            factor = next();
        } else if (arg == "--image") {
            image = next();
        } else if (arg == "--pixels") {
            const auto [w, h] = pair(next(), 'x', arg, 16, 8000);
            width = static_cast<int>(w), height = static_cast<int>(h);
        } else if (arg == "--frames") {
            options.frames = number(1, 1000000);
        } else if (arg == "--screenshot") {
            options.screenshot = next();
        } else {
            throw UsageError("unknown option " + arg);
        }
    }
    if (!image.empty() && options.show == Show::Steps) throw UsageError("--image shows the spiral or the plane; use --frames with --screenshot for the staircase");
    if (count) report_count(*count), acted = true;
    if (!factor.empty()) {
        const auto [a, b] = pair(factor, ',', "--factor", -1e6, 1e6);
        const Numbers numbers(options.lattice);
        const Whole w{a, b};
        if (w == Whole{}) throw UsageError("--factor needs a number other than 0");
        std::printf("%s = %s%s\n", numbers.text(w).c_str(), numbers.text(numbers.factors(w)).c_str(), numbers.prime(w) ? "  (a prime)" : "");
        acted = true;
    }
    if (want_report && options.show == Show::Spiral) report_spiral(Spiral(options.start, options.rings));
    if (want_report && options.show == Show::Plane) report_plane(options.lattice, options.jump);
    if (want_report && options.show == Show::Steps) report_steps(options.up_to, zeros_given ? options.zeros : 100);
    if (!image.empty()) {
        std::ofstream out(image, std::ios::binary);
        if (out && options.show == Show::Spiral) {
            const Spiral spiral(options.start, options.rings);
            write_bmp(out, picture_of(spiral, {0, 0, options.across > 0 ? options.across : 2.0 * options.rings + 1}, width, height, options.divisors, options.lines ? spiral.richest(10) : std::vector<Arm>{}, 3));
        } else if (out) {
            Plane plane(options.lattice, options.jump > 10 && options.lattice == Lattice::Gauss ? 4400 : 1100);
            const Plane::Walk walk = plane.walk(options.jump);
            write_bmp(out, picture_of(plane, walk, {0, 0, options.across > 0 ? options.across : std::max(14.0, 2.25 * std::sqrt(static_cast<double>(plane.numbers().norm(walk.farthest))))}, width, height, 3));
        }
        out.close();
        if (!out) throw std::runtime_error("cannot write " + image);
        std::printf("wrote %s\n", image.c_str());
    }
    if (acted || want_report || !image.empty()) return 0;
#ifdef PRIMES_VIEWER
    if (options.jump > 10) throw UsageError("the window shows jumps up to 10; use --report or --image for longer ones");
    return run_viewer(options);
#else
    throw UsageError("this build has no window: use --report, --count, --factor or --image");
#endif
}

}  // namespace

int main(int argc, char** argv) {
    try {
        return run(argc, argv);
    } catch (const UsageError& e) {
        std::fprintf(stderr, "prime-patterns: %s\n\n%s", e.what(), kUsage);
        return 2;
    } catch (const std::exception& e) {
        std::fprintf(stderr, "prime-patterns: %s\n", e.what());
        return 1;
    }
}
