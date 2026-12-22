// Properties of the linear map library: known matrices, invariants on random ones, and agreement between the
// closed forms for 2 x 2 matrices and the iterative algorithms for any size.
#include "dense.hpp"
#include "linear_map.hpp"
#include "picture.hpp"

#include <cstdio>
#include <random>
#include <sstream>

using namespace linmap;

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

bool near(double a, double b, double tolerance = 1e-10) { return std::fabs(a - b) <= tolerance * std::max({1.0, std::fabs(a), std::fabs(b)}); }
bool near(Vec2 a, Vec2 b, double tolerance = 1e-10) { return norm(a - b) <= tolerance * std::max(1.0, norm(a)); }
bool near(const Mat2& p, const Mat2& q, double tolerance = 1e-10) {
    return near(p.a, q.a, tolerance) && near(p.b, q.b, tolerance) && near(p.c, q.c, tolerance) && near(p.d, q.d, tolerance);
}

const Mat2& preset(const std::string& name) {
    for (const Preset& p : presets())
        if (name == p.name) return p.matrix;
    std::printf("no preset %s\n", name.c_str());
    std::exit(1);
}

void known_matrices() {
    const Eigen symmetric = eigen(preset("symmetric"));
    CHECK(symmetric.kind == EigenKind::RealDistinct);
    CHECK(near(symmetric.value[0], 3) && near(symmetric.value[1], 1));
    CHECK(near(symmetric.vector[0], normalised({1, 1})) && near(std::fabs(dot(symmetric.vector[0], symmetric.vector[1])), 0));

    const Eigen shear = eigen(preset("shear"));
    CHECK(shear.kind == EigenKind::Defective && shear.vectors == 1);
    CHECK(near(shear.value[0], 1) && near(shear.vector[0], Vec2{1, 0}));
    // The singular values of the unit shear are the golden ratio and its inverse.
    const double phi = (1 + std::sqrt(5.0)) / 2;
    CHECK(near(svd(preset("shear")).s[0], phi) && near(svd(preset("shear")).s[1], 1 / phi));

    const Eigen turn = eigen(preset("rotation"));
    CHECK(turn.kind == EigenKind::Complex && near(turn.value[0], 0) && near(turn.imaginary, 1));

    const Eigen fibonacci = eigen(preset("fibonacci"));
    CHECK(near(fibonacci.value[0], phi) && near(fibonacci.value[1], -1 / phi));
    Mat2 power;
    for (int k = 0; k < 30; ++k) power = power * preset("fibonacci");
    CHECK(power.b == 832040);  // F(30)

    CHECK(eigen(Mat2{}).kind == EigenKind::Scalar && eigen(Mat2{0, 0, 0, 0}).kind == EigenKind::Scalar);
    CHECK(determinant(preset("projection")) == 0 && !inverse(preset("projection")));
    CHECK(near(preset("projection") * preset("projection"), preset("projection")));
    CHECK(near(determinant(preset("reflection")), -1) && !polar(preset("reflection")));
    CHECK(near(determinant(preset("saddle")), 1));
    // ad - bc is exactly -1 here; the plain formula rounds both products and gets 0.
    CHECK(determinant({94906267, 94906266, 94906266, 94906265}) == -1);
}

void words() {
    CHECK(describe(Mat2{}) == "The identity: nothing moves.");
    CHECK(describe({0, 0, 0, 0}) == "Sends every point to the origin.");
    CHECK(describe({-1, 0, 0, -1}) == "A half turn about the origin.");
    CHECK(describe({3, 0, 0, 3}) == "Scales every direction by 3.");
    CHECK(describe(preset("rotation")) == "A rotation by 90 degrees.");
    CHECK(describe(2 * rotation(kPi / 6)) == "A rotation by 30 degrees, scaled by 2.");
    CHECK(describe(preset("reflection")) == "A reflection in the line at 45 degrees.");
    CHECK(describe(preset("projection")) == "An orthogonal projection onto a line.");
    CHECK(describe({1, 1, 0, 0}) == "A slanted projection onto a line.");
    CHECK(describe({1, 2, 2, 4}) == "Flattens the plane onto a line: it has no inverse.");
    CHECK(describe(preset("shear")) == "A shear: one line stays put and the rest slides along it.");
    CHECK(describe({2, 1, 0, 2}) == "A shear combined with scaling by 2.");
    CHECK(describe(preset("symmetric")) == "Stretches by 3 and 1 along two perpendicular lines.");
    CHECK(describe({3, 1, 0, 2}) == "Stretches by 3 and 2 along two slanted lines.");
    CHECK(describe({1, -2, 1, 0}) == "Turns every direction: no line through the origin is kept.");
}

void random_maps() {
    std::mt19937_64 random(20261222);
    std::uniform_real_distribution<double> entry(-3, 3);
    int complex = 0, flips = 0;
    for (int n = 0; n < 20000; ++n) {
        const Mat2 m{entry(random), entry(random), entry(random), entry(random)};
        const Eigen e = eigen(m);
        if (e.kind == EigenKind::Complex) {
            ++complex;
            CHECK(near(2 * e.value[0], trace(m)));
            CHECK(near(e.value[0] * e.value[0] + e.imaginary * e.imaginary, determinant(m), 1e-9));
        } else {
            CHECK(near(e.value[0] + e.value[1], trace(m), 1e-9) && near(e.value[0] * e.value[1], determinant(m), 1e-9));
            CHECK(std::fabs(e.value[0]) >= std::fabs(e.value[1]) * (1 - 1e-12));
            for (int k = 0; k < e.vectors; ++k) CHECK(near(m * e.vector[k], e.value[k] * e.vector[k], 1e-7));
        }
        // m = U diag(s) V^T with orthonormal U and V
        const Svd d = svd(m);
        CHECK(d.s[0] >= d.s[1] && d.s[1] >= 0 && near(d.s[0] * d.s[1], std::fabs(determinant(m)), 1e-9));
        for (int k = 0; k < 2; ++k) CHECK(near(m * d.v[k], d.s[k] * d.u[k], 1e-9) && near(norm(d.u[k]), 1) && near(norm(d.v[k]), 1));
        CHECK(near(dot(d.u[0], d.u[1]), 0) && near(dot(d.v[0], d.v[1]), 0));
        // the one-sided Jacobi algorithm finds the same singular values
        Dense a(2, 2);
        a(0, 0) = m.a, a(0, 1) = m.b, a(1, 0) = m.c, a(1, 1) = m.d;
        const DenseSvd j = svd(a);
        CHECK(near(j.s[0], d.s[0], 1e-12) && near(j.s[1], d.s[1], 1e-12));
        if (const auto inv = inverse(m)) CHECK(near(*inv * m, Mat2{}, 1e-8));
        // polar parts, and a way from the identity that does not flatten
        if (const auto p = polar(m)) {
            CHECK(near(rotation(p->angle) * p->stretch, m, 1e-9) && near(p->stretch.b, p->stretch.c, 1e-9));
            CHECK(p->stretch.a >= -1e-12 && p->stretch.d >= -1e-12);
            for (int k = 1; k < 8; ++k) CHECK(determinant(between(m, k / 8.0)) > 0);
        } else {
            ++flips;
        }
        CHECK(near(between(m, 0), Mat2{}) && near(between(m, 1), m));
        CHECK(near(between(m, 1 - 1e-9), m, 1e-6));  // no jump at the end
    }
    CHECK(complex > 2000 && flips > 8000);
}

void power_method() {
    const Mat2 m = preset("symmetric");
    const auto steps = power_iteration(m, {1, 0.3}, 40);
    CHECK(steps.size() == 41);
    CHECK(near(steps.back().rayleigh, 3) && near(steps.back().v, normalised({1, 1}), 1e-9));
    // the angle to the eigenvector shrinks by |lambda2 / lambda1| = 1/3 each step
    const auto tangent = [&](int k) {
        const Vec2 v = steps[k].v;
        return std::fabs((v.x - v.y) / (v.x + v.y));
    };
    for (int k = 0; k < 12; ++k) CHECK(near(tangent(k + 1) / tangent(k), 1.0 / 3, 1e-6));
    CHECK(power_iteration({0, 1, 0, 0}, {1, 0}, 5).size() == 1);  // the first step already vanishes
    CHECK(power_iteration(m, {0, 0}, 5).empty());
}

void dense_matrices() {
    std::mt19937_64 random(7);
    std::normal_distribution<double> entry;
    for (const auto& [rows, cols] : {std::pair<std::size_t, std::size_t>{5, 5}, {12, 4}, {4, 12}, {30, 30}, {1, 6}, {40, 7}}) {
        Dense a(rows, cols);
        double frobenius = 0;
        for (std::size_t r = 0; r < rows; ++r)
            for (std::size_t c = 0; c < cols; ++c) a(r, c) = entry(random), frobenius += a(r, c) * a(r, c);
        const DenseSvd d = svd(a);
        CHECK(d.s.size() == std::min(rows, cols) && d.sweeps < 20);
        double sum = 0;
        for (std::size_t k = 0; k < d.s.size(); ++k) {
            sum += d.s[k] * d.s[k];
            if (k) CHECK(d.s[k] <= d.s[k - 1]);
        }
        CHECK(near(sum, frobenius, 1e-12));
        double worst = 0;
        for (std::size_t r = 0; r < rows; ++r)
            for (std::size_t c = 0; c < cols; ++c) {
                double value = 0;
                for (std::size_t k = 0; k < d.s.size(); ++k) value += d.u(r, k) * d.s[k] * d.v(c, k);
                worst = std::max(worst, std::fabs(value - a(r, c)));
            }
        CHECK(worst < 1e-12);
        // A^T A is symmetric with the squared singular values as eigenvalues
        const SymmetricEigen e = symmetric_eigen(cols <= rows ? transpose(a) * a : a * transpose(a));
        for (std::size_t k = 0; k < d.s.size(); ++k) CHECK(near(e.value[k], d.s[k] * d.s[k], 1e-10));
    }
    // The second difference matrix of size n has eigenvalues 2 - 2 cos(k pi / (n + 1)).
    const std::size_t n = 20;
    Dense t(n, n);
    for (std::size_t i = 0; i < n; ++i) {
        t(i, i) = 2;
        if (i) t(i, i - 1) = t(i - 1, i) = -1;
    }
    const SymmetricEigen e = symmetric_eigen(t);
    for (std::size_t k = 0; k < n; ++k) CHECK(near(e.value[k], 2 - 2 * std::cos(kPi * static_cast<double>(n - k) / static_cast<double>(n + 1)), 1e-12));
    // A Hilbert matrix: nearly singular, and the small singular value is still found.
    Dense h(6, 6);
    for (std::size_t r = 0; r < 6; ++r)
        for (std::size_t c = 0; c < 6; ++c) h(r, c) = 1.0 / static_cast<double>(r + c + 1);
    CHECK(near(svd(h).s[0], 1.6188998589243, 1e-11) && std::fabs(svd(h).s[5] - 1.0827994845e-7) < 1e-16);
    CHECK(rank(h, svd(h)) == 6);
    Dense flat(3, 3);
    for (std::size_t r = 0; r < 3; ++r)
        for (std::size_t c = 0; c < 3; ++c) flat(r, c) = static_cast<double>(3 * r + c + 1);
    CHECK(rank(flat, svd(flat)) == 2);
}

void reading() {
    std::istringstream good("# a comment\n1, 2; 3\n\n4 5 6  # tail\r\n");
    const Dense a = read_matrix(good);
    CHECK(a.rows() == 2 && a.cols() == 3 && a(1, 2) == 6);
    const auto fails = [](const char* text, const char* part) {
        std::istringstream in(text);
        try {
            read_matrix(in);
        } catch (const std::runtime_error& e) {
            return std::string(e.what()).find(part) != std::string::npos;
        }
        return false;
    };
    CHECK(fails("1 2\n3\n", "line 2"));
    CHECK(fails("1 two\n", "'two' is not a number"));
    CHECK(fails("1 nan\n", "not a number"));
    CHECK(fails("# nothing\n", "no numbers"));
}

void pictures() {
    const std::string text = svg(preset("symmetric"));
    CHECK(text.rfind("<svg", 0) == 0 && text.find("</svg>") != std::string::npos);
    CHECK(text.find("nan") == std::string::npos && text.find("inf") == std::string::npos);
    CHECK(text.find("stroke-dasharray") != std::string::npos);                          // eigenvector lines
    CHECK(svg(preset("rotation")).find("stroke-dasharray") == std::string::npos);       // none for a rotation
    CHECK(svg({0, 0, 0, 0}).find("nan") == std::string::npos);
}

}  // namespace

int main() {
    known_matrices();
    words();
    random_maps();
    power_method();
    dense_matrices();
    reading();
    pictures();
    std::printf("%d checks, %d failed\n", checks, failures);
    return failures ? 1 : 0;
}
