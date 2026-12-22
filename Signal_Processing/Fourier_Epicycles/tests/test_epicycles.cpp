// Properties of the epicycle library: the fast transform against the plain sum, curves whose Fourier series is
// known, Parseval's theorem, and the readers and writers.
#include "fourier.hpp"
#include "picture.hpp"
#include "shapes.hpp"

#include <cstdio>
#include <map>
#include <random>
#include <sstream>

using namespace epicycles;

namespace {

int failures = 0;
int checks = 0;

void check(bool ok, const char* what, int line) {
    ++checks;
    if (!ok) {
        ++failures;
        std::printf("line %d: %s\n", line, what);
    }
}
#define CHECK(condition) check((condition), #condition, __LINE__)

bool near(double a, double b, double tolerance = 1e-10) { return std::fabs(a - b) <= tolerance; }

Curve shape(const std::string& name) {
    for (const Shape& s : shapes())
        if (name == s.name) return resample(normalise(s.points()));
    std::printf("no shape %s\n", name.c_str());
    std::exit(1);
}

double radius_of(const Series& s, int turns) {
    for (const Term& t : s.terms)
        if (t.turns == turns) return t.radius();
    return -1;
}

void transform() {
    std::mt19937_64 random(11);
    std::normal_distribution<double> value;
    for (const std::size_t n : {1U, 2U, 8U, 64U, 256U}) {
        Curve a(n);
        for (Point& p : a) p = {value(random), value(random)};
        Curve fast = a;
        fft(fast);
        double worst = 0;
        for (std::size_t k = 0; k < n; ++k) {
            Point sum = 0;
            for (std::size_t i = 0; i < n; ++i) sum += a[i] * turn(-static_cast<double>(i * k % n) / static_cast<double>(n));
            worst = std::max(worst, std::abs(sum - fast[k]));
        }
        CHECK(worst < 1e-11);
        fft(fast, true);
        worst = 0;
        for (std::size_t i = 0; i < n; ++i) worst = std::max(worst, std::abs(fast[i] / static_cast<double>(n) - a[i]));
        CHECK(worst < 1e-13);
    }
    bool refused = false;
    Curve odd(12);
    try {
        fft(odd);
    } catch (const std::invalid_argument&) {
        refused = true;
    }
    CHECK(refused);
}

void resampling() {
    const Curve square{{1, -1}, {1, 1}, {-1, 1}, {-1, -1}};
    const Curve even = resample(square, 64);
    CHECK(even.size() == 64 && even[0] == square[0]);
    CHECK(std::abs(even[16] - square[1]) < 1e-12 && std::abs(even[48] - square[3]) < 1e-12);
    for (std::size_t i = 0; i < 64; ++i) CHECK(near(std::abs(even[(i + 1) % 64] - even[i]), 8.0 / 64));
    // Repeated points and very uneven spacing change nothing.
    const Curve uneven{{1, -1}, {1, -1}, {1, -0.999}, {1, 1}, {1, 1}, {1, 1}, {0.2, 1}, {-1, 1}, {-1, -1}, {-1, -1}, {1, -1}};
    const Curve again = resample(uneven, 64);
    double worst = 0;
    for (std::size_t i = 0; i < 64; ++i) worst = std::max(worst, std::abs(again[i] - even[i]));
    CHECK(worst < 1e-12);
    const auto refuses = [](const Curve& c) {
        try {
            resample(c);
        } catch (const std::invalid_argument&) {
            return true;
        }
        return false;
    };
    CHECK(refuses({}) && refuses({{1, 1}}) && refuses({{1, 1}, {1, 1}, {1, 1}}));
    const Curve moved = normalise({{10, 10}, {14, 10}, {14, 12}, {10, 12}});
    CHECK(moved[0] == Point(-1, -0.5) && moved[2] == Point(1, 0.5));
}

void known_series() {
    // A circle traversed once is one circle, of its own radius.
    const Series circle = analyse(resample(parametric([](double t) { return Point{3, 1} + 2.0 * std::polar(1.0, t); }, 4096)));
    CHECK(circle.terms[0].turns == 1 && near(circle.terms[0].radius(), 2, 1e-5) && near(rms_error(circle, 1), 0, 1e-5));
    CHECK(near(circle.centre.real(), 3, 1e-9) && near(circle.centre.imag(), 1, 1e-9));
    // An ellipse sampled in its own parameter is exactly two circles, (a + b) / 2 and (a - b) / 2.
    Curve ellipse;
    for (int i = 0; i < 1024; ++i) ellipse.push_back({3 * std::cos(2 * kPi * i / 1024), std::sin(2 * kPi * i / 1024)});
    const Series two = analyse(ellipse);
    CHECK(two.terms[0].turns == 1 && near(two.terms[0].radius(), 2, 1e-12));
    CHECK(two.terms[1].turns == -1 && near(two.terms[1].radius(), 1, 1e-12) && rms_error(two, 2) < 1e-12);
    // A square drawn at steady speed: only k = 1 mod 4, with radius 8 sqrt(2) / (pi k)^2.
    const Series square = analyse(shape("square"));
    for (const int k : {1, -3, 5, -7, 9, -11, 13}) CHECK(near(radius_of(square, k), 8 * std::sqrt(2.0) / (kPi * kPi * k * k), 2e-5));
    for (const int k : {2, 3, 4, 6, -1, -2, -4}) CHECK(radius_of(square, k) < 1e-12);
    // A shape with five-fold symmetry has only k = 1 mod 5; the flower has six-fold symmetry.
    for (const Term& t : analyse(shape("star")).terms)
        if (((t.turns % 5) + 5) % 5 != 1) CHECK(t.radius() < 1e-3);
    for (const Term& t : analyse(shape("flower")).terms)
        if (((t.turns % 6) + 6) % 6 != 1) CHECK(t.radius() < 1e-3);
}

void errors() {
    for (const Shape& each : shapes()) {
        const Curve samples = shape(each.name);
        const Series s = analyse(samples);
        CHECK(s.terms.size() == kSamples - 1);
        for (std::size_t i = 1; i < s.terms.size(); ++i) CHECK(s.terms[i].radius() <= s.terms[i - 1].radius() + 1e-12);
        double before = INFINITY;
        for (const std::size_t circles : {1U, 2U, 5U, 20U, 100U, 1023U}) {
            const Curve drawn = synthesise(s, circles);
            double sum = 0, apart = 0;
            for (std::size_t i = 0; i < kSamples; ++i) {
                sum += std::norm(samples[i] - drawn[i]);
                if (i % 64 == 0) apart = std::max(apart, std::abs(drawn[i] - evaluate(s, circles, static_cast<double>(i) / kSamples)));
            }
            const double rms = std::sqrt(sum / kSamples);
            CHECK(near(rms, rms_error(s, circles), 1e-12));  // Parseval
            CHECK(apart < 1e-11);                            // the transform and the plain sum agree
            CHECK(rms <= before);
            before = rms;
        }
        CHECK(before < 1e-13);  // every circle: the curve itself
        const std::size_t enough = circles_for(s, 0.01);
        CHECK(rms_error(s, enough) <= 0.01 && enough > 0 && rms_error(s, enough - 1) > 0.01);
        // every shape fits the window
        for (const Point& p : samples) CHECK(std::fabs(p.real()) <= 1 + 1e-12 && std::fabs(p.imag()) <= 1 + 1e-12);
    }
}

void reading() {
    std::istringstream good("# triangle\n0 0\n1, 0\r\n\n0.5;1 # top\n");
    const Curve c = read_points(good);
    CHECK(c.size() == 3 && c[2] == Point(0.5, 1));
    const auto fails = [](const char* text, const char* part) {
        std::istringstream in(text);
        try {
            read_points(in);
        } catch (const std::runtime_error& e) {
            return std::string(e.what()).find(part) != std::string::npos;
        }
        return false;
    };
    CHECK(fails("0 0\n1\n", "line 2") && fails("0 0\n1 2 3\n", "line 2") && fails("a b\n", "line 1"));
    CHECK(fails("0 0\n1 1\n", "at least three"));
}

void pictures() {
    const Curve samples = shape("square");
    const std::string text = svg(analyse(samples), 3, samples);
    const auto count = [&](const std::string& part) {
        std::size_t n = 0;
        for (std::size_t at = text.find(part); at != std::string::npos; at = text.find(part, at + 1)) ++n;
        return n;
    };
    CHECK(text.rfind("<svg", 0) == 0 && text.find("nan") == std::string::npos);
    CHECK(count("<animateTransform") == 3 && count("<g") == count("</g>"));
    // The square's circles turn 1, -3 and 5 times, so each turns 1, -4 and 8 times relative to the one before.
    double from = 0, to = 0;
    std::vector<int> turns;
    for (std::size_t at = text.find("from="); at != std::string::npos; at = text.find("from=", at + 1)) {
        CHECK(std::sscanf(text.c_str() + at, "from=\"%lf\" to=\"%lf\"", &from, &to) == 2);
        turns.push_back(static_cast<int>(std::lround((to - from) / 360)));
    }
    CHECK((turns == std::vector<int>{1, -4, 8}));
}

}  // namespace

int main() {
    transform();
    resampling();
    known_series();
    errors();
    reading();
    pictures();
    std::printf("%d checks, %d failed\n", checks, failures);
    return failures ? 1 : 0;
}
