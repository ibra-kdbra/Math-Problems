// double-pendulum: watch pendulums that start almost alike drift apart, or study one from the command line.
#include "flipmap.hpp"
#include "pendulum.hpp"
#ifdef PENDULUM_VIEWER
#include "viewer.hpp"
#endif

#include <algorithm>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <stdexcept>
#include <string>
#include <tuple>
#include <utility>

using namespace pendulum;

namespace {

const char* const kUsage =
    "usage: double-pendulum [--start NAME | --angles A,B] [options] [action]\n"
    "\n"
    "Without an action a window opens: drag the masses, and watch pendulums that start almost alike drift apart.\n"
    "\n"
    "  --start NAME       a start with its masses and rods (--list shows them; default classic)\n"
    "  --angles A,B       starting angles of the upper and lower rod, in degrees from hanging straight down\n"
    "  --masses M1,M2     upper and lower mass, 0.01 to 100 kg\n"
    "  --lengths L1,L2    upper and lower rod, 0.01 to 100 m\n"
    "  --gravity G        0.01 to 100 m/s^2 (default 9.81)\n"
    "  --pendulums N      how many, 1 to 500 (default 2)\n"
    "  --difference D     degrees between the starts of the first and the last lower rod (default 0.001)\n"
    "  --report           print the energy, the small swings, the first flip and how fast two starts part\n"
    "  --csv FILE         write the motion, 100 rows per second\n"
    "  --seconds T        length of the report's table and of the CSV file, 1 to 600 (default 20)\n"
    "  --map FILE         write the flip map of these masses and rods as a BMP image\n"
    "  --size N           width and height of the map, 16 to 4000 pixels (default 800)\n"
    "  --flip-map         open the window on the flip map\n"
    "  --frames N         close the window after N frames (--screenshot FILE saves the last one)\n"
    "  --list, --version, --help\n";

struct UsageError : std::runtime_error {
    using std::runtime_error::runtime_error;
};

struct Setup {
    std::string name;
    System system;
    State start;
};

void report(const Setup& u, double difference, double seconds) {
    const System& s = u.system;
    const double e = energy(s, u.start), top = flip_energy(s);
    std::printf("start          %s: upper rod %g\xC2\xB0, lower rod %g\xC2\xB0, at rest\n", u.name.c_str(), degrees(u.start.a1), degrees(u.start.a2));
    std::printf("pendulum       masses %g and %g kg, rods %g and %g m, gravity %g m/s^2\n", s.m1, s.m2, s.l1, s.l2, s.g);
    std::printf("energy         %.4f J; a flip needs %.4f J: %s\n", e, top, can_flip(s, u.start) ? "possible" : "impossible");
    const double flip = first_flip(s, u.start, 60, kStep);
    if (flip > 0) std::printf("first flip     after %.3f s\n", flip);
    else std::printf("first flip     %s\n", flip == kNeverFlips ? "never" : "not within 60 s");
    const Modes m = modes(s);
    std::printf("small swings   together %.4f s (lower angle %.3f x the upper), opposed %.4f s (%.3f x)\n", m.slow.period, m.slow.ratio, m.fast.period, m.fast.ratio);
    const double rate = lyapunov(s, u.start);
    if (rate > 0.1) std::printf("chaos          a small difference grows tenfold every %.1f s, on average\n", std::log(10.0) / rate);
    else std::printf("chaos          none seen: a small difference does not grow exponentially (rate %.2f per second)\n", std::fabs(rate) < 0.005 ? 0.0 : rate);
    std::printf("\nA second pendulum starts with the lower rod %g\xC2\xB0 further:\n\n%6s %14s %14s %14s %14s\n", difference, "time", "upper angle", "lower angle", "distance (m)", "energy error");
    State a = u.start, b = fan(a, 2, radians(difference))[1];
    for (int t = 0; t <= static_cast<int>(seconds); ++t) {
        std::printf("%6d %14.6f %14.6f %14.3e %14.1e\n", t, degrees(a.a1), degrees(a.a2), distance(tip(s, a), tip(s, b)), energy(s, a) - e);
        a = advance(s, a, 1), b = advance(s, b, 1);
    }
}

void write_csv(std::ostream& out, const Setup& u, double seconds) {
    out << "time,upper_angle,lower_angle,upper_speed,lower_speed,upper_x,upper_y,lower_x,lower_y,energy\n";
    State q = u.start;
    const long rows = std::lround(seconds * 100);
    for (long i = 0; i <= rows; ++i) {
        const Point e = elbow(u.system, q), t = tip(u.system, q);
        char line[256];
        std::snprintf(line, sizeof line, "%.2f,%.9g,%.9g,%.9g,%.9g,%.9g,%.9g,%.9g,%.9g,%.9g\n", static_cast<double>(i) / 100, q.a1, q.a2, q.w1, q.w2, e.x, e.y, t.x, t.y, energy(u.system, q));
        out << line;
        q = advance(u.system, q, 0.01);
    }
}

double number(const std::string& text, const std::string& option, double lo, double hi) {
    char* end = nullptr;
    const double value = std::strtod(text.c_str(), &end);
    if (text.empty() || *end != '\0' || !(value >= lo && value <= hi)) {
        char message[160];
        std::snprintf(message, sizeof message, "%s needs a number from %g to %g", option.c_str(), lo, hi);
        throw UsageError(message);
    }
    return value;
}
int whole(const std::string& text, const std::string& option, int lo, int hi) {
    const double value = number(text, option, lo, hi);
    if (value != std::floor(value)) throw UsageError(option + " needs a whole number");
    return static_cast<int>(value);
}
std::pair<double, double> two(const std::string& text, const std::string& option, double lo, double hi) {
    const std::size_t comma = text.find(',');
    if (comma == std::string::npos) throw UsageError(option + " needs two numbers with a comma between them");
    return {number(text.substr(0, comma), option, lo, hi), number(text.substr(comma + 1), option, lo, hi)};
}

template <class Write>
void save(const std::string& file, Write write) {
    std::ofstream out(file, std::ios::binary);
    if (out) write(out);
    out.close();
    if (!out) throw std::runtime_error("cannot write " + file);
    std::printf("wrote %s\n", file.c_str());
}

int run(int argc, char** argv) {
    const auto& list = presets();
    Setup u{list[0].name, list[0].system, {radians(list[0].a1), radians(list[0].a2), 0, 0}};
    std::string csv, map, screenshot;
    double difference = 0.001, seconds = 20;
    int pendulums = 2, size = 800, frames = 0;
    bool want_report = false, flip_map = false;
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
            std::puts("double-pendulum 1.0");
            return 0;
        } else if (arg == "--list") {
            for (const Preset& p : list) std::printf("%-9s %4g, %-6g %s\n", p.name, p.a1, p.a2, p.note);
            return 0;
        } else if (arg == "--start") {
            const std::string name = value();
            const auto found = std::find_if(list.begin(), list.end(), [&](const Preset& p) { return name == p.name; });
            if (found == list.end()) throw UsageError("no start '" + name + "' (see --list)");
            u = {name, found->system, {radians(found->a1), radians(found->a2), 0, 0}};
        } else if (arg == "--angles") {
            const auto [a, b] = two(value(), arg, -180, 180);
            u.start = {radians(a), radians(b), 0, 0};
            u.name = "your angles";
        } else if (arg == "--masses") {
            std::tie(u.system.m1, u.system.m2) = two(value(), arg, 0.01, 100);
        } else if (arg == "--lengths") {
            std::tie(u.system.l1, u.system.l2) = two(value(), arg, 0.01, 100);
        } else if (arg == "--gravity") {
            u.system.g = number(value(), arg, 0.01, 100);
        } else if (arg == "--pendulums") {
            pendulums = whole(value(), arg, 1, 500);
        } else if (arg == "--difference") {
            difference = number(value(), arg, 1e-12, 180);
        } else if (arg == "--report") {
            want_report = true;
        } else if (arg == "--csv") {
            csv = value();
        } else if (arg == "--seconds") {
            seconds = number(value(), arg, 1, 600);
        } else if (arg == "--map") {
            map = value();
        } else if (arg == "--size") {
            size = whole(value(), arg, 16, 4000);
        } else if (arg == "--flip-map") {
            flip_map = true;
        } else if (arg == "--frames") {
            frames = whole(value(), arg, 1, 1000000);
        } else if (arg == "--screenshot") {
            screenshot = value();
        } else {
            throw UsageError("unknown option " + arg);
        }
    }
    if (want_report || !csv.empty() || !map.empty()) {
        if (want_report) report(u, difference, seconds);
        if (!csv.empty()) save(csv, [&](std::ostream& out) { write_csv(out, u, seconds); });
        if (!map.empty()) {
            FlipMap picture(u.system, size, 20);
            picture.compute_all();
            save(map, [&](std::ostream& out) { write_bmp(out, picture); });
        }
        return 0;
    }
#ifdef PENDULUM_VIEWER
    return run_viewer({u.system, u.start, u.name, pendulums, difference, flip_map, frames, screenshot});
#else
    (void)pendulums, (void)flip_map, (void)frames;
    throw UsageError("this build has no window: use --report, --csv or --map");
#endif
}

}  // namespace

int main(int argc, char** argv) {
    try {
        return run(argc, argv);
    } catch (const UsageError& e) {
        std::fprintf(stderr, "double-pendulum: %s\n\n%s", e.what(), kUsage);
        return 2;
    } catch (const std::exception& e) {
        std::fprintf(stderr, "double-pendulum: %s\n", e.what());
        return 1;
    }
}
