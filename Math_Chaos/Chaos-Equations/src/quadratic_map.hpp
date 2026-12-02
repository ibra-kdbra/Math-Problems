// Two-dimensional quadratic maps with a time parameter, and their six-letter codes.
//
// A map sends (x, y) to (x', y') where each new coordinate is a combination of the nine monomials
//
//     x², y², t², xy, xt, yt, x, y, t
//
// with coefficients in {-1, 0, 1}: 18 coefficients, 3^18 = 387,420,489 maps.
//
// Code: the 18 coefficients, x' first, are read in groups of three (c0, c1, c2). Each group is the
// base-3 number 9(c0+1) + 3(c1+1) + (c2+1), between 0 and 26, written as one character of
// "_ABCDEFGHIJKLMNOPQRSTUVWXYZ". The all-zero map is "MMMMMM". Codes are case-insensitive.
#pragma once

#include <array>
#include <cstdint>
#include <optional>
#include <random>
#include <string>
#include <string_view>

namespace chaos {

inline constexpr int kMonomials = 9;
inline constexpr int kCoefficients = 2 * kMonomials;
inline constexpr std::size_t kCodeLength = kCoefficients / 3;
inline constexpr std::string_view kCodeAlphabet = "_ABCDEFGHIJKLMNOPQRSTUVWXYZ";

struct Point {
    double x;
    double y;
};

// For a fixed t the map is an ordinary quadratic map of the plane:
//     x' = a[0] x² + a[1] y² + a[2] xy + a[3] x + a[4] y + a[5]   (and y' with b)
// The t-dependent terms are folded into the linear and constant coefficients once per value of t,
// which is what the inner loop of the viewer evaluates hundreds of thousands of times per frame.
struct PlaneMap {
    std::array<double, 6> a;
    std::array<double, 6> b;

    Point operator()(Point p) const
    {
        const double xx = p.x * p.x;
        const double yy = p.y * p.y;
        const double xy = p.x * p.y;
        return {a[0] * xx + a[1] * yy + a[2] * xy + a[3] * p.x + a[4] * p.y + a[5],
                b[0] * xx + b[1] * yy + b[2] * xy + b[3] * p.x + b[4] * p.y + b[5]};
    }
};

struct QuadraticMap {
    // coefficients[0..8] give x', coefficients[9..17] give y', monomials in the order listed above
    std::array<std::int8_t, kCoefficients> coefficients{};

    Point apply(Point p, double t) const;
    PlaneMap at(double t) const;

    bool operator==(const QuadraticMap& other) const { return coefficients == other.coefficients; }
    bool operator!=(const QuadraticMap& other) const { return !(*this == other); }
};

std::string encode(const QuadraticMap& map);
// nullopt unless `code` has exactly six characters from the alphabet (either case)
std::optional<QuadraticMap> decode(std::string_view code);

// The right-hand side of x' (component 0) or y' (component 1), e.g. "x² - y² - xt + x + y + t"
// (UTF-8; "0" when every coefficient is zero).
std::string formatComponent(const QuadraticMap& map, int component);

// Every coefficient drawn uniformly from {-1, 0, 1}.
QuadraticMap randomMap(std::mt19937& rng);

}  // namespace chaos
