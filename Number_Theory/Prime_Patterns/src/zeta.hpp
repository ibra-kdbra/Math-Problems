// The zeros of Riemann's zeta function, and the count of the primes that they rebuild wave by wave.
#pragma once

#include "primes.hpp"

#include <array>
#include <complex>

namespace primes {

using Complex = std::complex<double>;
inline constexpr double kPi = 3.14159265358979323846, kEuler = 0.57721566490153286061;

/// zeta(s) for a real s from 2 on.
inline double zeta_real(double s) {
    double sum = 0;
    const int n = 40;
    for (int k = n - 1; k >= 1; --k) sum += std::pow(k, -s);
    const double last = std::pow(n, -s);  // the rest, by the formula of Euler and Maclaurin
    return sum + last * (n / (s - 1) + 0.5 + s / (12.0 * n) - s * (s + 1) * (s + 2) / (720.0 * n * n * n) + s * (s + 1) * (s + 2) * (s + 3) * (s + 4) / (30240.0 * std::pow(n, 5)));
}

/// zeta(1/2 + i t), summed directly up to N and with the formula of Euler and Maclaurin for the rest.
inline Complex zeta_on_line(double t) {
    const Complex s(0.5, t);
    const int n = 10 + static_cast<int>(std::abs(t) / 2);
    Complex sum = 0;
    for (int k = 1; k < n; ++k) sum += std::polar(1 / std::sqrt(k), -t * std::log(k));
    const Complex last = std::polar(1 / std::sqrt(n), -t * std::log(n));
    sum += last * (static_cast<double>(n) / (s - 1.0) + 0.5);
    static const std::array<double, 16> coefficients = [] {  // B_2k / (2k)! = 2 (-1)^(k+1) zeta(2k) / (2 pi)^2k
        std::array<double, 16> c{};
        double power = 2;
        for (std::size_t k = 0; k < c.size(); ++k) power /= 4 * kPi * kPi, c[k] = (k % 2 ? -power : power) * zeta_real(2.0 * static_cast<double>(k) + 2);
        return c;
    }();
    Complex term = last * s / static_cast<double>(n);
    double m = 2;
    for (const double c : coefficients) {
        sum += c * term;
        term *= (s + m - 1.0) * (s + m) / static_cast<double>(n) / static_cast<double>(n);
        m += 2;
    }
    return sum;
}
/// The angle that makes zeta real on the line 1/2 + i t.
inline double theta(double t) {
    const double r = 1 / t;
    return t / 2 * std::log(t / (2 * kPi)) - t / 2 - kPi / 8 + r / 48 + 7 * r * r * r / 5760 + 31 * std::pow(r, 5) / 80640 + 127 * std::pow(r, 7) / 430080;
}
/// Real, as large as zeta, and with the same zeros.
inline double hardy(double t) { return (std::polar(1.0, theta(t)) * zeta_on_line(t)).real(); }

/// The heights of the first zeros: every change of sign, narrowed down.
inline std::vector<double> zeros(std::size_t count) {
    std::vector<double> found;
    double before = 10, value = hardy(before);
    while (found.size() < count) {
        const double now = before + 0.6 / std::log(before / 2), next = hardy(now);
        if (value * next < 0) {
            double a = before, b = now, fa = value, fb = next;
            for (int i = 0; i < 60 && b - a > 1e-13 * b; ++i) {
                // False position, with the weight of an end that stays put halved (Illinois).
                double m = (a * fb - b * fa) / (fb - fa);
                if (!(m > a && m < b)) m = (a + b) / 2;
                const double fm = hardy(m);
                if (fm == 0) a = b = m;
                else if (fm * fb < 0) a = b, fa = fb, b = m, fb = fm;
                else fa /= 2, b = m, fb = fm;
                if (a > b) std::swap(a, b), std::swap(fa, fb);
            }
            found.push_back((a + b) / 2);
        }
        before = now, value = next;
    }
    return found;
}

/// The logarithmic integral: the primes up to x if a number n were prime with chance 1 / ln n (Gauss).
inline double log_integral(double x) {
    const double l = std::log(x);
    double sum = kEuler + std::log(std::abs(l)), term = 1;
    for (int k = 1; k < 1000; ++k) {
        term *= l / k;
        sum += term / k;
        if (std::abs(term) < 1e-17 * std::abs(sum)) break;
    }
    return sum;
}
/// The exponential integral Ei(z) for z away from the real axis, without its constant i pi.
inline Complex exponential_integral(Complex z) {
    if (std::abs(z) > 40) {
        Complex sum = 1, term = 1;
        for (int k = 1; k < 40; ++k) {
            term *= static_cast<double>(k) / z;
            sum += term;
            if (std::norm(term) < 1e-24) break;
        }
        return std::exp(z) / z * sum;
    }
    // -E1(-z) as a continued fraction, from the end to the start.
    const Complex w = -z;
    Complex below = 0;
    for (int k = 120; k >= 1; --k) below = static_cast<double>(k) / (1.0 + static_cast<double>(k) / (w + below));
    return -std::exp(z) / (w + below);
}

/// The integral of e^-t / t from z on, for z > 0.
inline double exponential_rest(double z) {
    if (z < 1) {
        double sum = -kEuler - std::log(z), term = 1;
        for (int k = 1; k < 20; ++k) term *= -z / k, sum -= term / k;
        return sum;
    }
    double below = 0;
    for (int k = 80; k >= 1; --k) below = k / (1 + k / (z + below));
    return std::exp(-z) / (z + below);
}

/// Moebius' function: 0 if a square divides n, otherwise 1 or -1 for an even or odd number of prime factors.
inline int moebius(int n) {
    int sign = 1;
    for (int p = 2; p <= n; ++p) {
        if (n % p) continue;
        n /= p, sign = -sign;
        if (n % p == 0) return 0;
    }
    return sign;
}

/// The primes up to x rebuilt: pi(x) is the sum of mu(n) / n * J(x^(1/n)), where J(y) counts the primes up to y and with them
/// a half for the square of a prime, a third for a cube and so on. J(y) is 0 below 2, so the sum ends; it fades out between
/// 1.9 and 1.5, which leaves no edge in the curve.
struct Root {
    double log = 0;     ///< of y = x^(1/n)
    double weight = 0;  ///< mu(n) / n, times the fading
};
inline std::vector<Root> roots_of(double x) {
    std::vector<Root> roots;
    for (int n = 1; std::log(x) / n > std::log(1.5); ++n) {
        const double l = std::log(x) / n, part = std::clamp((std::exp(l) - 1.5) / 0.4, 0.0, 1.0), fade = part * part * (3 - 2 * part);
        if (const int mu = moebius(n); mu != 0 && fade > 0) roots.push_back({l, mu * fade / n});
    }
    return roots;
}
/// What is there before the first zero: a smooth curve through the middle of the steps.
inline double smooth_count(double x) {
    double sum = 0;
    for (const Root& r : roots_of(x)) {
        double rest = 0;  // the integral of dt / (t (t^2 - 1) ln t) from y on
        for (double z = 2 * r.log; z < 40; z += 2 * r.log) rest += exponential_rest(z);
        sum += r.weight * (log_integral(std::exp(r.log)) - std::log(2.0) + rest);
    }
    return sum;
}
/// What the zero at height gamma, together with its mirror image below the axis, adds at x: a wave in ln x.
inline double wave(double gamma, const std::vector<Root>& roots) {
    double sum = 0;
    for (const Root& r : roots) sum -= 2 * r.weight * exponential_integral(Complex(0.5, gamma) * r.log).real();
    return sum;
}

/// Riemann's smooth count R(x), by the series of Gram.
inline double riemann_count(double x) {
    const double l = std::log(x);
    double sum = 1, term = 1;
    for (int k = 1; k < 1000; ++k) {
        term *= l / k;
        const double part = term / (k * zeta_real(k + 1));
        sum += part;
        if (part < 1e-16 * sum) break;
    }
    return sum;
}

}  // namespace primes
