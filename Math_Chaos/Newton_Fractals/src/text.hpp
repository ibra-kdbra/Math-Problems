// Complex numbers and polynomials as text, both ways.
#pragma once

#include "newton.hpp"

#include <cstdio>
#include <cstdlib>
#include <optional>
#include <string>

namespace newton {

/// A real number without needless digits, and without a minus sign in front of a zero.
inline std::string text(double x, int digits = 6) {
    char out[40];
    std::snprintf(out, sizeof out, "%.*g", digits, std::fabs(x) < 1e-12 ? 0.0 : x);
    return out;
}
inline std::string text(Complex z, int digits = 6) {
    const double re = std::fabs(z.real()) < 1e-12 ? 0 : z.real(), im = std::fabs(z.imag()) < 1e-12 ? 0 : z.imag();
    if (im == 0) return text(re, digits);
    const std::string size = std::fabs(im) == 1 ? "" : text(std::fabs(im), digits);
    if (re == 0) return (im < 0 ? "-" : "") + size + "i";
    return text(re, digits) + (im < 0 ? "-" : "+") + size + "i";
}

/// Reads "2", "-0.5+0.866i", "3i", "-i" or "1e-3-i"; nothing when the text is something else.
inline std::optional<Complex> number(const std::string& s) {
    double part[2] = {0, 0};
    bool have[2] = {false, false};
    const char* at = s.c_str();
    const auto spaces = [&] {
        while (*at == ' ') ++at;
    };
    for (spaces(); *at != '\0'; spaces()) {
        const bool first = !have[0] && !have[1];
        double sign = 1;
        if (*at == '+' || *at == '-') sign = *at++ == '-' ? -1 : 1, spaces();
        else if (!first) return {};
        double size = 1;
        if (*at != 'i') {
            if (((*at < '0' || *at > '9') && *at != '.') || at[1] == 'x' || at[1] == 'X') return {};  // no hexadecimal
            char* end = nullptr;
            size = std::strtod(at, &end);
            if (end == at || !std::isfinite(size)) return {};
            at = end;
        }
        const int k = *at == 'i' ? 1 : 0;
        if (k == 1) ++at;
        if (have[k]) return {};
        have[k] = true, part[k] = sign * size;
    }
    if (!have[0] && !have[1]) return {};
    return Complex(part[0], part[1]);
}

/// A polynomial such as "z^3 - 2z + 2", from its coefficients with the constant term first.
inline std::string text(const Polynomial& p, int digits = 4) {
    double largest = 0;
    for (const Complex c : p) largest = std::max(largest, std::abs(c));
    std::string out;
    for (std::size_t k = p.size(); k-- > 0;) {
        const double tiny = 1e-9 * largest;
        const Complex c(std::fabs(p[k].real()) <= tiny ? 0 : p[k].real(), std::fabs(p[k].imag()) <= tiny ? 0 : p[k].imag());
        if (c == 0.0) continue;
        const std::string power = k == 0 ? "" : k == 1 ? "z" : "z^" + std::to_string(k);
        const bool both = c.real() != 0 && c.imag() != 0, minus = !both && (c.real() < 0 || c.imag() < 0);
        std::string size = both ? "(" + text(c, digits) + ")" : text(minus ? -c : c, digits);
        if (size == "1" && k > 0) size.clear();
        out += (out.empty() ? (minus ? "-" : "") : minus ? " - " : " + ") + size + power;
    }
    return out.empty() ? "0" : out;
}
inline std::string text(const Function& f, int digits = 4) {
    const std::string top = text(expand(f.roots), digits);
    return f.poles.empty() ? top : "(" + top + ") / (" + text(expand(f.poles), digits) + ")";
}

}  // namespace newton
