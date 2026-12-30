// Checks the mathematics against full enumeration, closed formulas and the laws of chance. All seeds are fixed, so a run
// always gives the same result; the bounds allow about four standard errors.
#include "averages.hpp"
#include "board.hpp"
#include "picture.hpp"
#include "walks.hpp"

#include <cstdio>
#include <functional>
#include <numeric>
#include <sstream>
#include <string>

using namespace walks;

namespace {

int checks = 0, failures = 0;

void check(bool ok, const std::string& what) {
    ++checks;
    if (ok) return;
    ++failures;
    std::printf("FAILED: %s\n", what.c_str());
}
void near(double value, double expected, double tolerance, const std::string& what) {
    check(std::abs(value - expected) <= tolerance, what + ": " + std::to_string(value) + ", expected " + std::to_string(expected));
}

void random_numbers() {
    Random a(1), b(1), c(2);
    // The browser explorer checks the same numbers.
    for (const std::uint32_t expected : {3187778163U, 3899520863U, 270678034U, 2950105546U, 3415064141U}) check(a.bits() == expected, "the numbers of seed 1");
    a = Random(1);
    std::array<int, 16> bins{};
    double both = 0, next = 0, before = 0.5;
    bool same = true;
    const int n = 160000;
    for (int i = 0; i < n; ++i) {
        const double u = a.unit(), v = c.unit();
        same = same && u == b.unit() && u > 0 && u < 1;
        ++bins[static_cast<std::size_t>(16 * u)];
        both += (u - 0.5) * (v - 0.5), next += (u - 0.5) * (before - 0.5), before = u;
    }
    check(same, "a seed repeats, and stays between 0 and 1");
    double chi = 0;
    for (const int k : bins) chi += (k - n / 16.0) * (k - n / 16.0) / (n / 16.0);
    check(chi < 38, "evenly spread");  // 15 degrees of freedom: 1 in 1000 is above 37.7
    near(both / n * 12, 0, 4 / std::sqrt(n), "neighbouring seeds are unrelated");
    near(next / n * 12, 0, 4 / std::sqrt(n), "neighbouring numbers are unrelated");
    std::array<int, 3> of{};
    for (int i = 0; i < 30000; ++i) ++of[static_cast<std::size_t>(a.below(3))];
    for (const int k : of) near(k, 10000, 330, "one of three");
}

/// Bessel function J_n(x): the average of cos(n t - x sin t) over half a turn. (Not every standard library has std::cyl_bessel_j.)
double bessel(int n, double x) {
    const int parts = 24 + static_cast<int>(x);  // far more than the digits of a double need
    double sum = 0;
    for (int i = 0; i < parts; ++i) {
        const double t = kPi * (i + 0.5) / parts;
        sum += std::cos(n * t - x * std::sin(t));
    }
    return sum / parts;
}

/// Goes through every walk of n steps on the grid; returns the mean squared distance.
double every_walk(int n, bool forward) {
    double sum = 0, walks_done = 0;
    const std::function<void(int, int, int, int)> go = [&](int left, int x, int y, int heading) {
        if (left == 0) {
            sum += x * x + y * y, ++walks_done;
            return;
        }
        for (int h = 0; h < 4; ++h)
            if (!forward || heading < 0 || h != (heading + 2) % 4) go(left - 1, x + (h == 0) - (h == 2), y + (h == 1) - (h == 3), h);
    };
    go(n, 0, 0, -1);
    return sum / walks_done;
}

void distances() {
    for (int n = 0; n <= 8; ++n) {
        near(mean_square(Step::Square, n), every_walk(n, false), 1e-9, "square grid, every walk of " + std::to_string(n));
        near(mean_square(Step::Forward, n), every_walk(n, true), 1e-9, "never back, every walk of " + std::to_string(n));
    }
    check(mean_square(Step::Levy, 0) == 0 && std::isinf(mean_square(Step::Levy, 1)), "a Levy flight has no mean square");

    near(bessel(0, 2.404825557695773), 0, 1e-14, "first zero of J0");
    near(bessel(1, 3.8317059702075125), 0, 1e-14, "first zero of J1");
    near(bessel(0, 86), -0.07957194751921752, 1e-13, "J0 far out");
    // The radius that holds half of the stable law, from its characteristic function: P(R < r) = r * integral of
    // J1(k r) exp(-k^1.5) over k.
    const auto below = [](double r) {
        double sum = 0;
        const int n = 20000;
        const double width = 14.0 / n;
        for (int i = 0; i < n; ++i) {
            const double k = (i + 0.5) * width;
            sum += bessel(1, k * r) * std::exp(-std::pow(k, kTail)) * width;
        }
        return r * sum;
    };
    const double scale = std::pow(2.0, -kTail) * std::tgamma(1 - kTail / 2) / std::tgamma(1 + kTail / 2);
    near(below(half_radius(Step::Levy, 1) / std::pow(scale, 1 / kTail)), 0.5, 1e-6, "half of the stable law");
    // The scale, from the chance of the lengths: for small k, 1 - E[J0(k L)] is scale * k^1.5 - 0.75 k^2.
    const double k = 0.01;
    double mean = 0;
    const int parts = 400000;
    for (int i = 0; i < parts; ++i) mean += bessel(0, k * std::pow((i + 0.5) / parts, -1 / kTail)) / parts;
    near((1 - mean + 0.75 * k * k) / std::pow(k, kTail), scale, 0.002, "scale of the Levy flight");
}

void crowds() {
    const int n = 20000;
    for (const StepKind& kind : kSteps) {
        const std::string name = kind.id;
        Crowd crowd(kind.step, n, 7);
        check(crowd.within(0) == 1 && crowd.spread() == 0 && crowd.steps() == 0, name + " starts at the origin");
        std::vector<double> x(n), y(n), dx(n), dy(n);
        int longer = 0, back = 0;
        bool unit = true;
        for (int s = 1; s <= 6; ++s) {
            crowd.step();
            for (int i = 0; i < n; ++i) {
                const std::size_t at = static_cast<std::size_t>(i);
                const double ex = crowd.x(i) - x[at], ey = crowd.y(i) - y[at], length = std::hypot(ex, ey);
                unit = unit && (kind.step == Step::Levy ? length >= 1 - 1e-9 : std::abs(length - 1) < 1e-9);
                longer += length > 10, back += ex == -dx[at] && ey == -dy[at];
                x[at] = crowd.x(i), y[at] = crowd.y(i), dx[at] = ex, dy[at] = ey;
            }
        }
        check(unit, name + ": lengths of the steps");
        if (kind.step == Step::Levy) near(longer / (6.0 * n), std::pow(10, -kTail), 0.0021, "Levy steps longer than 10");
        if (kind.step == Step::Square) near(back / (5.0 * n), 0.25, 0.006, "one step in four goes back");
        if (kind.step == Step::Forward) check(back == 0, "never straight back");
        crowd.step(394);
        check(crowd.steps() == 400, name + ": counts its steps");
        // The squared distance has a standard deviation as large as its mean.
        if (kind.step != Step::Levy) near(crowd.spread() * crowd.spread() / mean_square(kind.step, 400), 1, 4 / std::sqrt(n), name + ": mean square after 400 steps");
        near(crowd.within(half_radius(kind.step, 400)), 0.5, 0.02, name + ": half are inside the circle");
        double sx = 0, sy = 0;
        for (int i = 0; i < n; ++i) sx += crowd.x(i) > 0 ? 1 : crowd.x(i) < 0 ? -1 : 0, sy += crowd.y(i) > 0 ? 1 : crowd.y(i) < 0 ? -1 : 0;
        near(sx / n, 0, 4 / std::sqrt(n), name + ": no direction is special (x)");
        near(sy / n, 0, 4 / std::sqrt(n), name + ": no direction is special (y)");
        if (kind.step == Step::Square) near(crowd.been_back(), chance_home(2, 400).back(), 0.014, "back at the start in the plane");
        if (kind.step == Step::Any || kind.step == Step::Levy) check(crowd.been_back() == 0, name + " never hits the start exactly");
    }
}

void way_home() {
    // Every walk of up to 8 steps in the plane and 6 in space, and 14 on the line.
    for (const auto& [dimension, most] : {std::pair{1, 14}, std::pair{2, 8}, std::pair{3, 6}}) {
        const std::vector<double> chance = chance_home(dimension, most);
        check(chance.size() == static_cast<std::size_t>(most / 2) + 1 && chance[0] == 0, "one chance for every other step");
        for (int steps = 2; steps <= most; steps += 2) {
            double came = 0, all = 0;
            const std::function<void(int, std::array<int, 3>, bool)> go = [&, d = dimension](int left, std::array<int, 3> at, bool back) {
                if (left == 0) {
                    ++all, came += back;
                    return;
                }
                for (std::size_t axis = 0; axis < static_cast<std::size_t>(d); ++axis)
                    for (const int by : {-1, 1}) {
                        std::array<int, 3> next = at;
                        next[axis] += by;
                        go(left - 1, next, back || next == std::array<int, 3>{});
                    }
            };
            go(steps, {}, false);
            near(chance[static_cast<std::size_t>(steps / 2)], came / all, 1e-12, std::to_string(steps) + " steps in " + std::to_string(dimension) + " dimensions");
        }
    }
    const std::vector<double> line = chance_home(1, 2000), plane = chance_home(2, 2000), space = chance_home(3, 8000);
    double never = 1;
    for (std::size_t m = 1; m < line.size(); ++m) {
        never *= (2.0 * static_cast<double>(m) - 1) / (2.0 * static_cast<double>(m));
        near(line[m], 1 - never, 1e-11, "on a line the chance of no return is C(2m, m) / 4^m");
    }
    check(std::is_sorted(plane.begin(), plane.end()) && std::is_sorted(space.begin(), space.end()), "the chance only grows");
    check(line.back() > 0.98 && plane.back() > 0.66 && plane.back() < 0.7, "the plane is much slower than the line");
    // What is missing in space after n steps shrinks like 1 / sqrt(n), so two values give the limit.
    const double a = space[2000], b = space[4000];  // 4000 and 8000 steps
    near(b + (b - a) / (std::sqrt(2.0) - 1), kHomeInSpace, 2e-6, "Polya's constant");
    for (int d = 1; d <= 3; ++d) near(measure_home(d, 200, 20000, 5), chance_home(d, 200).back(), 0.0142, "measured in " + std::to_string(d) + " dimensions");
}

void boards() {
    std::vector<double> pascal{1};
    for (int n = 0; n <= kMostRows; ++n) {
        const std::vector<double> half = binomial(n, 0.5), some = binomial(n, 0.3);
        double total = 0, mean = 0, square = 0;
        for (std::size_t k = 0; k <= static_cast<std::size_t>(n); ++k) {
            near(half[k], pascal[k] / std::pow(2.0, n), 1e-12, "Pascal's triangle");
            total += some[k], mean += static_cast<double>(k) * some[k], square += static_cast<double>(k * k) * some[k];
        }
        near(total, 1, 1e-12, "chances add up to one");
        near(mean, 0.3 * n, 1e-10, "mean n p");
        near(square - mean * mean, 0.21 * n, 1e-9, "variance n p (1 - p)");
        pascal.push_back(0);
        for (std::size_t k = pascal.size() - 1; k > 0; --k) pascal[k] += pascal[k - 1];
    }
    check(binomial(5, 0)[0] == 1 && binomial(5, 1)[5] == 1 && binomial(5, 1)[4] == 0, "pegs that always send balls one way");
    for (const double p : {0.5, 0.2}) {
        Board board(12, p, 3);
        const std::vector<char> way = board.path();
        check(way.size() == 12 && board.balls() == 0, "a falling ball is not counted yet");
        board.land(way);
        const std::size_t bin = static_cast<std::size_t>(std::count(way.begin(), way.end(), 1));
        check(board.balls() == 1 && board.bins()[bin] == 1, "it lands where its turns say");
        board.drop(99999);
        check(std::accumulate(board.bins().begin(), board.bins().end(), 0LL) == 100000, "no ball is lost");
        const std::vector<double> chance = binomial(12, p);
        double chi = 0;
        for (std::size_t k = 0; k < chance.size(); ++k)
            if (const double e = chance[k] * 100000; e > 5) chi += std::pow(static_cast<double>(board.bins()[k]) - e, 2) / e;
        check(chi < 34, "bins follow the binomial distribution");  // 12 degrees of freedom: 1 in 1000 is above 32.9
        near(board.mean(), board.expected_mean(), 0.02, "mean of the balls");
        near(board.deviation(), board.expected_deviation(), 0.013, "deviation of the balls");
    }
    // The bell curve comes closer as the board grows.
    double last = 1;
    for (const int n : {4, 16, 60}) {
        const std::vector<double> chance = binomial(n, 0.5);
        double worst = 0;
        for (int k = 0; k <= n; ++k) worst = std::max(worst, std::abs(chance[static_cast<std::size_t>(k)] - bell(k, n / 2.0, std::sqrt(n) / 2)));
        check(worst < last / 3, "the bell curve fits better with more rows");
        last = worst;
    }
}

void averages() {
    for (const SourceKind& kind : kSources) {
        const std::string name = kind.id;
        check(&kind_of(kind.source) == &kind, "the list is in the order of the sources");
        const int n = 1200000;
        if (kind.source == Source::Cauchy) {
            near(number(Source::Cauchy, 0.75), 1, 1e-12, "a quarter of the light falls beyond 1");
            near(number(Source::Cauchy, 0.25), -1, 1e-12, "and a quarter beyond -1");
        } else {
            double sum = 0, square = 0;
            for (int i = 0; i < n; ++i) {
                const double x = number(kind.source, (i + 0.5) / n);
                sum += x, square += x * x;
            }
            near(sum / n, kind.mean, 1e-5, name + ": mean");
            near(std::sqrt(square / n - sum / n * (sum / n)), kind.deviation, 1e-4, name + ": deviation");
        }

        const int people = 4000;
        const Averages all(kind.source, people, 1000, 11);
        for (const int size : {1, 10, 100, 1000}) {
            const std::vector<double>& mine = all.at(all.checkpoint(size));
            check(all.sizes()[all.checkpoint(size)] <= size && mine.size() == static_cast<std::size_t>(people), name + ": a checkpoint");
            double sum = 0, square = 0;
            for (const double a : mine) sum += a, square += a * a;
            const double mean = sum / people, deviation = std::sqrt(square / people - mean * mean), expected = expected_deviation(kind.source, all.sizes()[all.checkpoint(size)]);
            if (kind.source != Source::Cauchy) {
                near(mean, kind.mean, 4 * expected / std::sqrt(people), name + ": middle of the averages of " + std::to_string(size));
                near(deviation / expected, 1, 0.2, name + ": averages of " + std::to_string(size) + " spread like 1 / sqrt(n)");
            } else {
                near(quantile(mine, 0.75), 1, 0.13, "Cauchy averages of " + std::to_string(size) + " are no better than one number");
            }
            if (size == 1000 || kind.source == Source::Cauchy) near(share_within(mine, kind.mean, expected_reach(kind.source, size)), 0.95, 0.016, name + ": 95 % within reach at " + std::to_string(size));
        }
        for (const int size : {1, 30}) {
            double area = 0;
            const double width = kind.source == Source::Cauchy ? 400 : 8 * expected_deviation(kind.source, size), dx = 2 * width / 200000;
            for (int i = 0; i < 200000; ++i) area += expected_density(kind.source, size, kind.mean - width + (i + 0.5) * dx) * dx;
            near(area, 1, kind.source == Source::Cauchy ? 0.002 : 1e-9, name + ": area under the curve");
        }
    }
    // Every number of dots of two dice, and the triangle of their chances.
    const Averages dice(Source::Die, 40000, 100, 4);
    const Bars two = bars(dice.at(1), Source::Die, 2, 0.5, 6.5, 40);
    near(two.width, 0.5, 0, "two dice average to halves");
    for (int dots = 2; dots <= 12; ++dots) {
        const std::size_t bar = static_cast<std::size_t>(std::floor((dots / 2.0 - two.first) / two.width));
        near(two.density[bar] * two.width, (6 - std::abs(dots - 7)) / 36.0, 0.0075, "two dice show " + std::to_string(dots));
    }
    for (const SourceKind& kind : kSources) {
        const Averages some(kind.source, 3000, 100, 4);
        for (const int size : {1, 3, 7, 100}) {
            const std::vector<double>& mine = some.at(some.checkpoint(size));
            const Bars b = bars(mine, kind.source, size, kind.low, kind.high, 60);
            const double end = b.first + b.width * static_cast<double>(b.density.size());
            check(b.density.size() <= 62 && b.first <= kind.low + 1e-9 && end >= kind.high - 1e-9, std::string(kind.id) + ": the bars cover the chart");
            const double inside = static_cast<double>(std::count_if(mine.begin(), mine.end(), [&](double a) { return a >= b.first && a < end; })) / 3000;
            near(std::accumulate(b.density.begin(), b.density.end(), 0.0) * b.width, inside, 1e-9, std::string(kind.id) + ": area of the bars");
        }
        // Without uneven bars, no bar near the middle is empty while its neighbours are full.
        if (kind.source == Source::Die) {
            const Bars b = bars(some.at(some.checkpoint(100)), kind.source, 100, 3, 4, 40);
            const std::size_t middle = static_cast<std::size_t>((3.5 - b.first) / b.width);
            for (std::size_t k = middle - 4; k <= middle + 4; ++k) near(b.density[k], expected_density(Source::Die, 100, b.first + (static_cast<double>(k) + 0.5) * b.width), 0.55, "bars of 100 dice");
        }
    }

    const std::vector<int> sizes = checkpoints(1000);
    check(sizes.front() == 1 && sizes.back() == 1000 && sizes[19] == 20 && sizes.size() < 110, "checkpoints from 1 to the last");
    check(std::find(sizes.begin(), sizes.end(), 100) != sizes.end() && sizes[dice.checkpoint(100)] == 100, "with a stop at 100");
    check(std::adjacent_find(sizes.begin(), sizes.end(), std::greater_equal<>()) == sizes.end(), "checkpoints increase");
    near(quantile({3, 1, 2}, 0.5), 2, 0, "median of three");
    near(quantile({5, 1, 4, 2, 3}, 0), 1, 0, "smallest");
}

void pictures() {
    for (const StepKind& kind : kSteps) {
        const Picture picture = long_walk(kind.step, 20000, 160, 90, 2);
        check(picture.width == 160 && picture.height == 90 && picture.pixels.size() == 160U * 90U, "size of the picture");
        int drawn = 0, left = 160, right = -1, top = 90, bottom = -1;
        for (int y = 0; y < 90; ++y)
            for (int x = 0; x < 160; ++x)
                if (!(picture.at(x, y) == kPaper)) ++drawn, left = std::min(left, x), right = std::max(right, x), top = std::min(top, y), bottom = std::max(bottom, y);
        check(drawn > 200, std::string(kind.id) + ": something is drawn");
        // The walk fits, and fills one of the two directions up to the margin.
        check(left >= 3 && top >= 3 && right <= 156 && bottom <= 86 && (right - left > 140 || bottom - top > 75), std::string(kind.id) + ": the walk fills the picture");
    }
    std::ostringstream out;
    write_bmp(out, long_walk(Step::Square, 100, 17, 16, 1));
    const std::string file = out.str();
    check(file.size() == 54 + 52 * 16 && file.substr(0, 2) == "BM" && file[18] == 17 && file[22] == 16 && file[28] == 24, "a BMP file");
}

}  // namespace

int main() {
    random_numbers();
    distances();
    crowds();
    way_home();
    boards();
    averages();
    pictures();
    std::printf("%d checks, %d failures\n", checks, failures);
    return failures ? 1 : 0;
}
