// Linear maps of the plane: a 2 x 2 matrix, its eigenvalues, singular values, polar parts and a plain-words
// description. Header-only, no dependencies.
//
//   [ a  b ]   sends the basis vector i = (1, 0) to the first column (a, c)
//   [ c  d ]   and                    j = (0, 1) to the second column (b, d).
#pragma once

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdio>
#include <optional>
#include <string>
#include <vector>

namespace linmap {

constexpr double kPi = 3.14159265358979323846;

struct Vec2 {
    double x = 0;
    double y = 0;
};

inline Vec2 operator+(Vec2 a, Vec2 b) { return {a.x + b.x, a.y + b.y}; }
inline Vec2 operator-(Vec2 a, Vec2 b) { return {a.x - b.x, a.y - b.y}; }
inline Vec2 operator*(double s, Vec2 v) { return {s * v.x, s * v.y}; }
inline double dot(Vec2 a, Vec2 b) { return a.x * b.x + a.y * b.y; }
inline double norm(Vec2 v) { return std::hypot(v.x, v.y); }
inline Vec2 normalised(Vec2 v) {
    const double n = norm(v);
    return n > 0 ? Vec2{v.x / n, v.y / n} : Vec2{0, 0};
}

struct Mat2 {
    double a = 1, b = 0;
    double c = 0, d = 1;
};

inline Vec2 operator*(const Mat2& m, Vec2 v) { return {m.a * v.x + m.b * v.y, m.c * v.x + m.d * v.y}; }
inline Mat2 operator*(const Mat2& p, const Mat2& q) {
    return {p.a * q.a + p.b * q.c, p.a * q.b + p.b * q.d, p.c * q.a + p.d * q.c, p.c * q.b + p.d * q.d};
}
inline Mat2 operator*(double s, const Mat2& m) { return {s * m.a, s * m.b, s * m.c, s * m.d}; }
inline Mat2 operator+(const Mat2& p, const Mat2& q) { return {p.a + q.a, p.b + q.b, p.c + q.c, p.d + q.d}; }
inline Mat2 transpose(const Mat2& m) { return {m.a, m.c, m.b, m.d}; }
inline Mat2 rotation(double angle) { return {std::cos(angle), -std::sin(angle), std::sin(angle), std::cos(angle)}; }
inline double trace(const Mat2& m) { return m.a + m.d; }
inline double largest_entry(const Mat2& m) {
    return std::max({std::fabs(m.a), std::fabs(m.b), std::fabs(m.c), std::fabs(m.d)});
}

/// ad - bc without the cancellation of the plain formula (Kahan's difference of products).
inline double determinant(const Mat2& m) {
    const double bc = m.b * m.c;
    const double error = std::fma(-m.b, m.c, bc);
    return std::fma(m.a, m.d, -bc) + error;
}

/// The inverse, or nothing when the map flattens the plane.
inline std::optional<Mat2> inverse(const Mat2& m) {
    const double det = determinant(m);
    const double scale = largest_entry(m);
    if (std::fabs(det) <= 1e-14 * scale * scale) return std::nullopt;
    return Mat2{m.d / det, -m.b / det, -m.c / det, m.a / det};
}

// ---- Eigenvalues ---------------------------------------------------------------------------------------

enum class EigenKind {
    RealDistinct,  ///< two eigenvalues, two eigenvector directions
    Scalar,        ///< a multiple of the identity: every direction is an eigenvector
    Defective,     ///< one double eigenvalue with a single eigenvector direction (a shear, for example)
    Complex,       ///< a conjugate pair re +- i im: no real direction is kept
};

struct Eigen {
    EigenKind kind = EigenKind::Scalar;
    /// Real eigenvalues, the larger in magnitude first (for Complex both hold the real part).
    std::array<double, 2> value{1, 1};
    double imaginary = 0;  ///< im > 0 for Complex, else 0
    /// Unit eigenvectors; `vectors` says how many directions are meaningful (0, 1 or 2).
    std::array<Vec2, 2> vector{Vec2{1, 0}, Vec2{0, 1}};
    int vectors = 2;
};

/// A unit vector in the null space of m - lambda I (the row with the larger entries decides).
inline Vec2 eigenvector(const Mat2& m, double lambda) {
    const Vec2 p{m.b, lambda - m.a};
    const Vec2 q{lambda - m.d, m.c};
    Vec2 v = normalised(norm(p) >= norm(q) ? p : q);
    if (v.x < 0 || (v.x == 0 && v.y < 0)) v = {-v.x, -v.y};
    return v;
}

inline Eigen eigen(const Mat2& m) {
    Eigen e;
    const double scale = largest_entry(m);
    const double tolerance = 1e-12 * scale * scale;
    const double half_trace = (m.a + m.d) / 2;
    const double half_gap = (m.a - m.d) / 2;
    const double discriminant = half_gap * half_gap + m.b * m.c;
    if (discriminant < -tolerance) {
        e.kind = EigenKind::Complex;
        e.value = {half_trace, half_trace};
        e.imaginary = std::sqrt(-discriminant);
        e.vectors = 0;
        return e;
    }
    if (discriminant <= tolerance) {
        e.value = {half_trace, half_trace};
        const double off = std::max({std::fabs(m.b), std::fabs(m.c), std::fabs(half_gap)});
        if (off <= 1e-12 * scale) return e;  // Scalar
        e.kind = EigenKind::Defective;
        e.vector[0] = e.vector[1] = eigenvector(m, half_trace);
        e.vectors = 1;
        return e;
    }
    e.kind = EigenKind::RealDistinct;
    const double root = std::sqrt(discriminant);
    // The larger root adds two numbers of the same sign; the other follows from the product, so neither
    // loses digits to cancellation.
    const double first = half_trace >= 0 ? half_trace + root : half_trace - root;
    e.value = {first, determinant(m) / first};
    e.vector = {eigenvector(m, e.value[0]), eigenvector(m, e.value[1])};
    return e;
}

// ---- Singular values and polar parts -------------------------------------------------------------------

struct Svd {
    /// m = U diag(s) V^T: the unit circle becomes an ellipse with half-axes s[0] >= s[1] along the u's.
    std::array<double, 2> s{1, 1};
    std::array<Vec2, 2> u{Vec2{1, 0}, Vec2{0, 1}};
    std::array<Vec2, 2> v{Vec2{1, 0}, Vec2{0, 1}};
};

/// Closed form: m is split into a rotation-with-scaling and a reflection-with-scaling, whose sizes are the
/// half sum and half difference of the singular values.
inline Svd svd(const Mat2& m) {
    const double e = (m.a + m.d) / 2, f = (m.a - m.d) / 2, g = (m.c + m.b) / 2, h = (m.c - m.b) / 2;
    const double q = std::hypot(e, h), r = std::hypot(f, g);
    const double a1 = std::atan2(g, f), a2 = std::atan2(h, e);
    const double theta = (a2 - a1) / 2, phi = (a2 + a1) / 2;
    Svd out;
    out.s = {q + r, std::fabs(q - r)};
    const double sign = q >= r ? 1.0 : -1.0;
    out.u = {Vec2{std::cos(phi), std::sin(phi)}, Vec2{-sign * std::sin(phi), sign * std::cos(phi)}};
    out.v = {Vec2{std::cos(theta), -std::sin(theta)}, Vec2{std::sin(theta), std::cos(theta)}};
    return out;
}

/// Largest over smallest singular value: how unevenly the map stretches (infinite when it flattens).
inline double condition(const Mat2& m) {
    const Svd d = svd(m);
    return d.s[1] > 0 ? d.s[0] / d.s[1] : INFINITY;
}

struct Polar {
    double angle = 0;  ///< rotation, in (-pi, pi]
    Mat2 stretch;      ///< symmetric positive semidefinite
};

/// m = R(angle) stretch, for a map that keeps orientation (determinant >= 0).
inline std::optional<Polar> polar(const Mat2& m) {
    if (determinant(m) < 0) return std::nullopt;
    const double angle = std::atan2(m.c - m.b, m.a + m.d);
    return Polar{angle, rotation(-angle) * m};
}

/// The map on its way from the identity (t = 0) to m (t = 1). With determinant >= 0 it turns and stretches
/// at a steady rate and never flattens before it must; a map that flips the plane has to pass through
/// determinant 0, and takes the straight line between the matrices.
inline Mat2 between(const Mat2& m, double t) {
    if (t <= 0) return Mat2{};
    if (t >= 1) return m;
    if (const auto p = polar(m)) return rotation(t * p->angle) * ((1 - t) * Mat2{} + t * p->stretch);
    return (1 - t) * Mat2{} + t * m;
}

// ---- Power iteration -----------------------------------------------------------------------------------

struct PowerStep {
    Vec2 v;            ///< unit vector after k steps
    double rayleigh;   ///< v . (m v), the current estimate of the dominant eigenvalue
};

/// v <- m v / |m v|, `steps` times: the direction tends to the eigenvector of the larger |eigenvalue|, with
/// the error shrinking by |lambda2 / lambda1| each time. Stops early if m v vanishes.
inline std::vector<PowerStep> power_iteration(const Mat2& m, Vec2 start, int steps) {
    std::vector<PowerStep> out;
    Vec2 v = normalised(start);
    if (norm(v) == 0) return out;
    out.push_back({v, dot(v, m * v)});
    for (int k = 0; k < steps; ++k) {
        const Vec2 next = m * v;
        if (norm(next) <= 1e-300) break;
        v = normalised(next);
        out.push_back({v, dot(v, m * v)});
    }
    return out;
}

// ---- In words -----------------------------------------------------------------------------------------

inline std::string number(double value, int digits = 4) {
    char text[48];
    std::snprintf(text, sizeof text, "%.*g", digits, std::fabs(value) < 5e-13 ? 0.0 : value);
    return text;
}

inline double degrees(double radians) { return radians * 180 / kPi; }

/// One sentence that says what the map does.
inline std::string describe(const Mat2& m) {
    const double scale = largest_entry(m);
    if (scale == 0) return "Sends every point to the origin.";
    const double tol = 1e-9 * std::max(1.0, scale);
    const auto near = [&](double x, double y) { return std::fabs(x - y) <= tol; };
    const double det = determinant(m);

    if (near(m.b, 0) && near(m.c, 0) && near(m.a, m.d)) {
        if (near(m.a, 1)) return "The identity: nothing moves.";
        if (near(m.a, -1)) return "A half turn about the origin.";
        return "Scales every direction by " + number(m.a) + ".";
    }
    if (near(m.a, m.d) && near(m.b, -m.c)) {
        const double r = std::hypot(m.a, m.c);
        const std::string turn = "A rotation by " + number(degrees(std::atan2(m.c, m.a))) + " degrees";
        return near(r, 1) ? turn + "." : turn + ", scaled by " + number(r) + ".";
    }
    const Mat2 square = m * m;
    const bool symmetric = near(m.b, m.c);
    if (std::fabs(det) <= tol * scale) {
        if (near(square.a, m.a) && near(square.b, m.b) && near(square.c, m.c) && near(square.d, m.d))
            return symmetric ? "An orthogonal projection onto a line." : "A slanted projection onto a line.";
        return "Flattens the plane onto a line: it has no inverse.";
    }
    if (symmetric && near(m.a, -m.d) && near(std::hypot(m.a, m.b), 1))
        return "A reflection in the line at " + number(degrees(std::atan2(m.b, m.a)) / 2) + " degrees.";
    const Eigen e = eigen(m);
    if (e.kind == EigenKind::Defective)
        return near(e.value[0], 1) ? "A shear: one line stays put and the rest slides along it."
                                   : "A shear combined with scaling by " + number(e.value[0]) + ".";
    if (e.kind == EigenKind::Complex) return "Turns every direction: no line through the origin is kept.";
    if (symmetric)
        return "Stretches by " + number(e.value[0]) + " and " + number(e.value[1]) + " along two perpendicular lines.";
    return "Stretches by " + number(e.value[0]) + " and " + number(e.value[1]) + " along two slanted lines.";
}

struct Preset {
    const char* name;
    Mat2 matrix;
    const char* note;
};

inline const std::vector<Preset>& presets() {
    static const std::vector<Preset> list{
        {"shear", {1, 1, 0, 1}, "One eigenvector direction only: the horizontal."},
        {"rotation", {0, -1, 1, 0}, "A quarter turn: no real eigenvector."},
        {"symmetric", {2, 1, 1, 2}, "Perpendicular eigenvectors, eigenvalues 3 and 1."},
        {"reflection", {0, 1, 1, 0}, "Swaps x and y: eigenvalues 1 and -1."},
        {"projection", {0.5, 0.5, 0.5, 0.5}, "Onto the line y = x: determinant 0."},
        {"fibonacci", {1, 1, 1, 0}, "Its powers hold the Fibonacci numbers; the dominant eigenvalue is the golden ratio."},
        {"spiral", {0.72, -0.54, 0.54, 0.72}, "Turns by 36.87 degrees (the 3-4-5 triangle) and shrinks to 0.9."},
        {"saddle", {2, 0, 0, 0.5}, "Stretches one axis and squeezes the other; areas are kept."},
    };
    return list;
}

}  // namespace linmap
