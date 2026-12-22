// Properties of Newton's method: against polynomials written out, functions whose basins are known exactly, the speed of
// convergence, the cycles that trap it, and the pictures.
#include "picture.hpp"
#include "text.hpp"

#include <cstdio>
#include <random>
#include <sstream>
#include <string>

using namespace newton;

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

bool near(Complex a, Complex b, double tolerance) { return std::abs(a - b) <= tolerance; }

std::mt19937_64 random_bits(11);
double uniform(double lo, double hi) { return std::uniform_real_distribution<double>(lo, hi)(random_bits); }
Complex anywhere(double size = 2) { return {uniform(-size, size), uniform(-size, size)}; }
Function any_function(int roots, int poles) {
    Function f;
    for (int i = 0; i < roots; ++i) f.roots.push_back(anywhere());
    for (int i = 0; i < poles; ++i) f.poles.push_back(anywhere());
    return f;
}
Complex at(const Polynomial& p, Complex z) {
    Complex v = 0;
    for (std::size_t k = 0; k < p.size(); ++k) v += p[k] * std::pow(z, static_cast<double>(k));
    return v;
}
const Function& preset(const char* name) {
    for (const Preset& p : presets())
        if (std::string(p.name) == name) return p.function;
    std::printf("no preset %s\n", name);
    ++failures;
    return presets()[0].function;
}

/// One step has to be the textbook formula, with f, f' and f'' from the coefficients of p and q.
void steps() {
    for (int i = 0; i < 500; ++i) {
        const Function f = any_function(1 + i % 6, i % 3);
        const Complex z = anywhere(3);
        const Polynomial p = expand(f.roots), q = expand(f.poles), p1 = derivative(p), q1 = derivative(q), p2 = derivative(p1), q2 = derivative(q1);
        const Complex P = at(p, z), Q = at(q, z), P1 = at(p1, z), Q1 = at(q1, z), P2 = at(p2, z), Q2 = at(q2, z);
        const Complex v = P / Q, slope = (P1 * Q - P * Q1) / (Q * Q), bend = (P2 * Q * Q - 2.0 * P1 * Q1 * Q - P * Q2 * Q + 2.0 * P * Q1 * Q1) / (Q * Q * Q);
        CHECK(near(value(f, z), v, 1e-9 * (1 + std::abs(v))));
        const Complex plain = z - v / slope, halley = z - 2.0 * v * slope / (2.0 * slope * slope - v * bend);
        CHECK(near(step(f, {}, z), plain, 1e-6 * (1 + std::abs(plain))));
        CHECK(near(step(f, {Rule::Halley, 1}, z), halley, 1e-6 * (1 + std::abs(halley))));
        CHECK(near(step(f, {Rule::Newton, 0.3}, z), z + 0.3 * (plain - z), 1e-6 * (1 + std::abs(plain))));
    }
}

/// Cayley, 1879: with w = (z - 1) / (z + 1), Newton's method for z^2 - 1 is w -> w^2, and Halley's is w -> w^3. Every
/// start goes to the root on its side of the imaginary axis.
void square() {
    const Function f{{1, -1}, {}};
    const auto w = [](Complex z) { return (z - 1.0) / (z + 1.0); };
    for (int i = 0; i < 500; ++i) {
        const Complex z = anywhere(3);
        CHECK(near(w(step(f, {}, z)), w(z) * w(z), 1e-9 * (1 + std::norm(w(z)))));
        CHECK(near(w(step(f, {Rule::Halley, 1}, z)), w(z) * w(z) * w(z), 1e-9 * (1 + std::pow(std::abs(w(z)), 3))));
        if (std::fabs(z.real()) < 1e-3) continue;
        for (const Rule rule : {Rule::Newton, Rule::Halley}) {
            const Journey j = follow(f, {rule, 1}, z, 200);
            CHECK(j.arrived && j.root == (z.real() > 0 ? 0 : 1));
        }
    }
    CHECK(!follow(f, {}, {0, 0.7}, 1000).arrived);
}

/// Newton doubles the number of correct digits, Halley triples it. At a double root only half of the distance goes,
/// and a step factor leaves the part 1 - a; twice the step makes a double root quick again.
void speed() {
    const auto order = [](const Function& f, const Method& m, double from) {
        const auto left = [&](double distance) { return std::abs(step(f, m, f.roots[0] + std::polar(distance, 0.7)) - f.roots[0]); };
        return std::log10(left(from) / left(from / 10));
    };
    const Function f{{Complex(0.3, 0.2), 2, Complex(-1, 1)}, {}}, twice{{0.5, 0.5, Complex(-1, 1)}, {}};
    CHECK(std::fabs(order(f, {}, 1e-4) - 2) < 0.01);
    CHECK(std::fabs(order(f, {Rule::Halley, 1}, 1e-3) - 3) < 0.01);
    CHECK(std::fabs(order(twice, {Rule::Newton, 2}, 1e-4) - 2) < 0.01);
    const auto left = [](const Function& g, const Method& m) { return std::abs(step(g, m, g.roots[0] + 1e-6) - g.roots[0]) / 1e-6; };
    CHECK(std::fabs(left(twice, {}) - 0.5) < 1e-4);
    for (const double a : {0.2, 0.7, 1.4, 1.8}) CHECK(std::fabs(left(f, {Rule::Newton, a}) - std::fabs(1 - a)) < 1e-4);
    // Away from a pole the distance doubles; far out a step multiplies by 1 - 1/d.
    const Function g = preset("pole");
    CHECK(near(step(g, {}, 1e-6), 2e-6, 1e-9));
    CHECK(std::fabs(std::abs(step(g, {}, 1e6)) / 1e6 - 0.5) < 1e-5);
    CHECK(infinity_attracts({{1}, {0}}) && infinity_attracts({{1}, {0, 2}}) && !infinity_attracts(g));
    CHECK(follow({{1}, {0, 2}}, {}, {50, 50}, 500).root == -1);
}

/// Halley's method is Newton's method for f / sqrt(f'), which for z^3 - 1 is a multiple of the built-in "pole".
void halley_is_newton() {
    for (int i = 0; i < 200; ++i) {
        const Complex z = anywhere();
        CHECK(near(step(preset("cubic"), {Rule::Halley, 1}, z), step(preset("pole"), {}, z), 1e-9 * (1 + std::abs(step(preset("pole"), {}, z)))));
    }
}

/// Moving, turning and scaling the plane changes nothing, so cubic() really stands for every cubic.
void same_shape() {
    for (int i = 0; i < 200; ++i) {
        const Function f = any_function(3, 0);
        const Complex turn = anywhere() + 0.1, move = anywhere(), z = anywhere();
        Function g = f;
        for (Complex& r : g.roots) r = turn * r + move;
        CHECK(near(step(g, {}, turn * z + move), turn * step(f, {}, z) + move, 1e-7 * (1 + std::abs(step(f, {}, z))) * (1 + std::abs(turn))));
        const Complex c = (2.0 * f.roots[2] - f.roots[0] - f.roots[1]) / (f.roots[1] - f.roots[0]);
        const Complex moved = (2.0 * step(f, {}, z) - f.roots[0] - f.roots[1]) / (f.roots[1] - f.roots[0]);
        CHECK(near(step(cubic(c), {}, (2.0 * z - f.roots[0] - f.roots[1]) / (f.roots[1] - f.roots[0])), moved, 1e-6 * (1 + std::abs(moved))));
    }
    // Swapping -1 and 1 mirrors the map of all cubics.
    for (int i = 0; i < 300; ++i) {
        const Complex c = anywhere(5);
        const Journey a = follow(cubic(c), {}, middle(c), 200), b = follow(cubic(-c), {}, middle(-c), 200);
        CHECK(a.arrived == b.arrived && (!a.arrived || (a.root == 2 ? b.root == 2 : a.root + b.root == 1)));
    }
}

/// The number of steps with a fraction: it rounds up to the true number and has no jumps between neighbours.
void smooth_steps() {
    const Function& f = preset("cubic");
    for (int i = 0; i < 500; ++i) {
        const Complex start = anywhere();
        const Journey j = follow(f, {}, start, 200);
        if (!j.arrived || j.steps == 0) continue;
        Complex z = start;
        int n = 0;
        for (; std::abs(z - f.roots[static_cast<std::size_t>(j.root)]) >= kNear; ++n) z = step(f, {}, z);
        CHECK(n - 1 - 1e-9 <= j.steps && j.steps <= n + 1e-9);
        CHECK(near(z, j.end, 0));
    }
    double jump = 0, before = follow(f, {}, 1.002, 200).steps;
    for (double x = 1.002; x < 4; x += 1e-4) {
        const double now = follow(f, {}, x, 200).steps;
        jump = std::max(jump, std::fabs(now - before)), before = now;
    }
    CHECK(jump < 0.02);
    CHECK(before > 4);
}

void polynomials() {
    CHECK(expand({}) == Polynomial{1});
    CHECK(expand({1, 2}) == (Polynomial{2, -3, 1}));
    const auto matches = [](std::vector<Complex> found, const std::vector<Complex>& wanted, double tolerance) {
        if (found.size() != wanted.size()) return false;
        for (const Complex w : wanted) {
            const auto best = std::min_element(found.begin(), found.end(), [&](Complex a, Complex b) { return std::abs(a - w) < std::abs(b - w); });
            if (std::abs(*best - w) > tolerance) return false;
            found.erase(best);
        }
        return true;
    };
    for (int i = 0; i < 200; ++i) {
        const std::vector<Complex> roots = any_function(1 + i % 8, 0).roots;
        Polynomial p = expand(roots);
        const Complex scale = anywhere() + 3.0;
        for (Complex& c : p) c *= scale;
        CHECK(matches(solve(p), roots, 1e-5));
    }
    const std::vector<Complex> twice = solve(expand({1, 1, Complex(0, 2), Complex(0, 2), -3}));
    CHECK(matches(twice, {1, 1, Complex(0, 2), Complex(0, 2), -3}, 1e-9));
    CHECK(std::count(twice.begin(), twice.end(), twice[0]) + std::count(twice.begin(), twice.end(), twice[1]) >= 3);
    CHECK(matches(solve({2, 1, 0, 0}), {-2}, 1e-12));
    CHECK(solve({5}).empty() && solve({}).empty() && matches(solve({0, 0, 1}), {0, 0}, 1e-9));
}

/// Fatou: a cycle that attracts whole regions also attracts a zero of f''.
void traps() {
    const std::vector<Cycle> stuck = cycles(preset("stuck"));
    CHECK(stuck.size() == 1 && stuck[0].points.size() == 2 && stuck[0].pull < 1e-6);
    CHECK(std::min(std::abs(stuck[0].points[0]), std::abs(stuck[0].points[1])) < 1e-9);
    CHECK(std::max(std::abs(stuck[0].points[0]), std::abs(stuck[0].points[1])) > 1 - 1e-9);
    const std::vector<Cycle> rabbit = cycles(preset("rabbit"));
    CHECK(rabbit.size() == 1 && rabbit[0].points.size() == 6);
    for (const char* name : {"cubic", "quintic", "ring", "row", "double", "pole"}) CHECK(cycles(preset(name)).empty());
    // The pull of a cycle against its definition: a start next to it, after one round.
    for (const Complex c : {Complex(0.005, 2.965), Complex(0.815, 0.845), Complex(0.01, 4.6)}) {
        const std::vector<Cycle> found = cycles(cubic(c));
        CHECK(found.size() == 1);
        if (found.empty()) continue;
        Complex z = found[0].points[0] + 1e-6;
        for (std::size_t k = 0; k < found[0].points.size(); ++k) z = step(cubic(c), {}, z);
        CHECK(std::fabs(std::abs(z - found[0].points[0]) / 1e-6 - found[0].pull) < 1e-2);
    }
    for (int i = 0; i < 100; ++i) {
        const Function f = any_function(2 + i % 4, i % 3);
        for (const Complex z : free_points(f)) {
            const Sums s = sums(f, z);
            CHECK(std::abs(s.first * s.first - s.second) < 1e-4 * (1 + std::abs(s.second)));  // f'' = 0
        }
        const Complex c = anywhere(4);
        const std::vector<Complex> free = free_points(cubic(c));
        CHECK(free.size() == 1 && near(free[0], middle(c), 1e-9));
    }
}

/// The colours turn once around a root and once backwards around a pole.
void winding() {
    const auto turns = [](const Function& f, Complex centre, double radius) {
        double sum = 0;
        Complex before = value(f, centre + radius);
        for (int k = 1; k <= 720; ++k) {
            const Complex now = value(f, centre + std::polar(radius, 2 * kPi * k / 720));
            sum += std::arg(now / before), before = now;
        }
        return sum / (2 * kPi);
    };
    const Function f{{1, 1, -1}, {Complex(0, 1)}};
    CHECK(std::fabs(turns(f, 1, 0.3) - 2) < 1e-9);
    CHECK(std::fabs(turns(f, -1, 0.3) - 1) < 1e-9);
    CHECK(std::fabs(turns(f, {0, 1}, 0.3) + 1) < 1e-9);
    CHECK(std::fabs(turns(f, 0, 9) - 2) < 1e-9);
}

void pictures() {
    const auto same = [](Rgb a, Rgb b) { return a.r == b.r && a.g == b.g && a.b == b.b; };
    CHECK(same(oklch(1, 0, 0), {255, 255, 255}) && same(oklch(0, 0, 0), {0, 0, 0}));
    CHECK(same(oklch(0.627955, 0.257683, 29.2339 * kPi / 180), {255, 0, 0}));
    CHECK(same(oklch(0.452014, 0.313214, 264.052 * kPi / 180), {0, 0, 255}));
    CHECK(same(basin_colour({1, true, 0, 0}, 60, 10), kRootColours[1]));
    CHECK(same(basin_colour({1, false, 60, 0}, 60, 10), kNowhere) && same(basin_colour({-1, false, 3, 0}, 60, 10), kNowhere));
    CHECK(basin_colour({0, true, 10, 0}, 60, 10).r == (255 + 8 + 1) / 2);
    CHECK(half_light({}, 90) == 20 && std::fabs(half_light({Rule::Newton, 0.5}, 90) - 20 - std::log2(1000)) < 1e-9);

    // A picture: i is above -i, and the number of threads does not change anything.
    const Function f{{Complex(0, 1), Complex(0, -1)}, {}};
    Picture one({f, {}, Show::Basins, 60, -1}, {0, 2}, 30, 20), many = one;
    one.compute_all(2, 1), many.compute_all(2, 4);
    bool equal = true;
    for (int y = 0; y < 20; ++y)
        for (int x = 0; x < 30; ++x) equal = equal && same(one.row(y)[x], many.row(y)[x]);
    CHECK(equal);
    CHECK(one.row(3)[15].r > one.row(3)[15].b && one.row(16)[15].b > one.row(16)[15].r);
    CHECK(near(one.point(15, 10), 0, 1e-12) && near(one.point(30, 0), {3, 2}, 1e-12));
    std::ostringstream out;
    write_bmp(out, one);
    const std::string bmp = out.str();
    CHECK(bmp.size() == 54 + 20 * 92 && bmp.substr(0, 2) == "BM" && bmp[18] == 30 && bmp[22] == 20);
    CHECK(static_cast<std::uint8_t>(bmp[54]) == one.row(19)[0].b && static_cast<std::uint8_t>(bmp[56]) == one.row(19)[0].r);

    // After no step at all every point has the colour of its nearest root.
    for (int i = 0; i < 100; ++i) {
        const Complex z = anywhere();
        const Function& g = preset("quintic");
        std::size_t nearest = 0;
        for (std::size_t k = 1; k < 5; ++k)
            if (std::abs(z - g.roots[k]) < std::abs(z - g.roots[nearest])) nearest = k;
        CHECK(same(colour({g, {}, Show::Basins, 60, 0}, z, 0.01), kRootColours[nearest]));
    }

    const std::vector<Share> parts = shares({circle(4), {}}, {}, {0, 2}, 100, 100);
    for (const Share& s : parts) CHECK(std::fabs(s.part - 0.25) < 0.005 && s.steps > 3);
    CHECK(near(fit({circle(4), {}}).centre, 0, 1e-12) && std::fabs(fit({circle(4), {}}).radius - 1.6) < 1e-12);
}

void words() {
    const auto reads = [](const char* s, Complex z) {
        const std::optional<Complex> got = number(s);
        return got && near(*got, z, 1e-15);
    };
    CHECK(reads("2", 2) && reads("-0.5+0.866i", {-0.5, 0.866}) && reads("i", {0, 1}) && reads("-i", {0, -1}) && reads("1e-3-2e-3i", {1e-3, -2e-3}) && reads(" 3i - 1 ", {-1, 3}) && reads("+.5", 0.5));
    for (const char* bad : {"", " ", "+", "2j", "1+", "1 2", "i2", "1+2", "2i+i", "nan", "inf", "--1", "1e999", "0x10"}) CHECK(!number(bad));
    for (int i = 0; i < 200; ++i) {
        const Complex z = i % 4 ? anywhere() : Complex(i % 8 ? uniform(-2, 2) : 0, i % 8 ? 0 : uniform(-2, 2));
        CHECK(number(text(z, 17)) && near(*number(text(z, 17)), z, 1e-15));
    }
    CHECK(text(Function{circle(3), {}}) == "z^3 - 1" && text(Function{circle(3), {0}}) == "(z^3 - 1) / (z)");
    CHECK(text(expand({1, 1})) == "z^2 - 2z + 1" && text(expand({Complex(0, 1)})) == "z - i" && text(expand({Complex(1, 2)})) == "z + (-1-2i)");
    CHECK(text(preset("stuck")) == "z^3 - 2z + 2" && text(preset("ring")) == "z^8 + 15z^4 - 16" && text(preset("double")) == "z^4 - z^3 - z + 1" && text(Polynomial{}) == "0");
    CHECK(text(Complex(-0.0, -0.0)) == "0" && text(Complex(0, -1)) == "-i" && text(Complex(1.5, 1)) == "1.5+i");
}

}  // namespace

int main() {
    steps();
    square();
    speed();
    halley_is_newton();
    same_shape();
    smooth_steps();
    polynomials();
    traps();
    winding();
    pictures();
    words();
    std::printf("%d checks, %d failures\n", checks, failures);
    return failures ? 1 : 0;
}
