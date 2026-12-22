// A closed curve as a sum of rotating circles: resampling, the fast Fourier transform, and the error that is
// left when only the largest circles are kept. Header-only, no dependencies.
//
//   z(t) = c_0 + sum over k of c_k e^(2 pi i k t),   0 <= t < 1
//
// Each term is a circle of radius |c_k| that turns k times while t runs once from 0 to 1.
#pragma once

#include <algorithm>
#include <cmath>
#include <complex>
#include <cstddef>
#include <istream>
#include <sstream>
#include <stdexcept>
#include <string>
#include <vector>

namespace epicycles {

using Point = std::complex<double>;
using Curve = std::vector<Point>;

constexpr double kPi = 3.14159265358979323846;
/// Every curve is resampled to this many points before the transform.
constexpr std::size_t kSamples = 1024;

inline Point turn(double turns) { return std::polar(1.0, 2 * kPi * turns); }

/// In-place radix-2 fast Fourier transform, a[k] <- sum of a[n] e^(-+2 pi i k n / N); no scaling.
inline void fft(Curve& a, bool inverse = false) {
    const std::size_t n = a.size();
    if (n == 0 || (n & (n - 1)) != 0) throw std::invalid_argument("the length must be a power of two");
    for (std::size_t i = 1, j = 0; i < n; ++i) {  // bit-reversed order
        std::size_t bit = n >> 1;
        for (; j & bit; bit >>= 1) j ^= bit;
        j ^= bit;
        if (i < j) std::swap(a[i], a[j]);
    }
    for (std::size_t length = 2; length <= n; length <<= 1) {
        const std::size_t half = length / 2;
        Curve twiddle(half);
        for (std::size_t k = 0; k < half; ++k)
            twiddle[k] = turn((inverse ? 1.0 : -1.0) * static_cast<double>(k) / static_cast<double>(length));
        for (std::size_t start = 0; start < n; start += length)
            for (std::size_t k = 0; k < half; ++k) {
                const Point u = a[start + k], v = a[start + k + half] * twiddle[k];
                a[start + k] = u + v;
                a[start + k + half] = u - v;
            }
    }
}

/// Length of the closed polygon through the points.
inline double perimeter(const Curve& points) {
    double sum = 0;
    for (std::size_t i = 0; i < points.size(); ++i) sum += std::abs(points[(i + 1) % points.size()] - points[i]);
    return sum;
}

/// `count` points at equal distances along the closed polygon, starting at its first point. A pen that follows
/// them moves at a steady speed, however unevenly the points were drawn.
inline Curve resample(const Curve& points, std::size_t count = kSamples) {
    const double total = perimeter(points);
    if (points.size() < 2 || !(total > 0) || !std::isfinite(total)) throw std::invalid_argument("the curve needs at least two different points");
    Curve out;
    out.reserve(count);
    std::size_t edge = 0;
    double before = 0;
    double length = std::abs(points[1 % points.size()] - points[0]);
    for (std::size_t i = 0; i < count; ++i) {
        const double at = total * static_cast<double>(i) / static_cast<double>(count);
        while (before + length < at && edge + 1 < points.size()) {
            before += length;
            ++edge;
            length = std::abs(points[(edge + 1) % points.size()] - points[edge]);
        }
        const double part = length > 0 ? std::clamp((at - before) / length, 0.0, 1.0) : 0.0;
        out.push_back(points[edge] + part * (points[(edge + 1) % points.size()] - points[edge]));
    }
    return out;
}

/// Moves and scales the curve so that it is centred on 0 and its larger side runs from -1 to 1.
inline Curve normalise(Curve points) {
    if (points.empty()) return points;
    double x0 = points[0].real(), x1 = x0, y0 = points[0].imag(), y1 = y0;
    for (const Point& p : points) {
        x0 = std::min(x0, p.real()), x1 = std::max(x1, p.real());
        y0 = std::min(y0, p.imag()), y1 = std::max(y1, p.imag());
    }
    const Point middle{(x0 + x1) / 2, (y0 + y1) / 2};
    const double half = std::max(x1 - x0, y1 - y0) / 2;
    for (Point& p : points) p = (p - middle) / (half > 0 ? half : 1.0);
    return points;
}

struct Term {
    int turns = 0;  ///< k: turns while the curve is drawn once; negative means clockwise
    Point c;        ///< radius |c| and starting angle arg c
    double radius() const { return std::abs(c); }
};

struct Series {
    Point centre;             ///< c_0
    std::vector<Term> terms;  ///< the circles, largest first
};

/// The circles of a curve with 2^m points at equal steps of t.
inline Series analyse(Curve samples) {
    const std::size_t n = samples.size();
    fft(samples);
    Series out;
    out.centre = samples[0] / static_cast<double>(n);
    out.terms.reserve(n - 1);
    for (std::size_t k = 1; k < n; ++k) {
        const int turns = k <= n / 2 ? static_cast<int>(k) : static_cast<int>(k) - static_cast<int>(n);
        out.terms.push_back({turns, samples[k] / static_cast<double>(n)});
    }
    // Largest first; equal radii in the order 1, -1, 2, -2, ...
    std::sort(out.terms.begin(), out.terms.end(), [](const Term& a, const Term& b) {
        const double ra = a.radius(), rb = b.radius();
        if (std::fabs(ra - rb) > 1e-12 * std::max(ra, rb) && std::max(ra, rb) > 1e-14) return ra > rb;
        return std::abs(a.turns) != std::abs(b.turns) ? std::abs(a.turns) < std::abs(b.turns) : a.turns > b.turns;
    });
    return out;
}

/// The point drawn by the `circles` largest circles at time t.
inline Point evaluate(const Series& s, std::size_t circles, double t) {
    Point z = s.centre;
    for (std::size_t i = 0; i < std::min(circles, s.terms.size()); ++i) z += s.terms[i].c * turn(s.terms[i].turns * t);
    return z;
}

/// The whole curve of the `circles` largest circles, at n equal steps of t (n a power of two), by the inverse transform.
inline Curve synthesise(const Series& s, std::size_t circles, std::size_t n = kSamples) {
    Curve a(n);
    a[0] = s.centre;
    const int size = static_cast<int>(n);
    for (std::size_t i = 0; i < std::min(circles, s.terms.size()); ++i) a[static_cast<std::size_t>(((s.terms[i].turns % size) + size) % size)] += s.terms[i].c;
    fft(a, true);
    return a;
}

/// Root mean square distance between the samples and the curve of the `circles` largest circles. By Parseval's
/// theorem it needs only the radii that were left out.
inline double rms_error(const Series& s, std::size_t circles) {
    double sum = 0;
    for (std::size_t i = s.terms.size(); i > circles; --i) sum += std::norm(s.terms[i - 1].c);
    return std::sqrt(sum);
}

/// The smallest number of circles whose root mean square error is at most `tolerance`.
inline std::size_t circles_for(const Series& s, double tolerance) {
    double sum = 0;
    std::size_t circles = s.terms.size();
    while (circles > 0) {
        sum += std::norm(s.terms[circles - 1].c);
        if (std::sqrt(sum) > tolerance) break;
        --circles;
    }
    return circles;
}

/// Reads one point per line, "x y" or "x,y"; empty lines and text after '#' are skipped.
inline Curve read_points(std::istream& in) {
    Curve out;
    std::string line;
    for (int n = 1; std::getline(in, line); ++n) {
        line.resize(std::min(line.find('#'), line.size()));
        std::replace_if(line.begin(), line.end(), [](char c) { return c == ',' || c == ';' || c == '\r'; }, ' ');
        std::istringstream words(line);
        std::string word;
        if (!(words >> word)) continue;
        std::istringstream numbers(line);
        double x = 0, y = 0;
        if (!(numbers >> x >> y) || (numbers >> word) || !std::isfinite(x) || !std::isfinite(y))
            throw std::runtime_error("line " + std::to_string(n) + ": expected two numbers, x and y");
        out.emplace_back(x, y);
    }
    if (out.size() < 3) throw std::runtime_error("the file needs at least three points");
    return out;
}

}  // namespace epicycles
