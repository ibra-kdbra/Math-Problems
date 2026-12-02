#include "number.hpp"

#include <cctype>
#include <cmath>
#include <cstdlib>
#include <limits>

namespace calc {

namespace {

__extension__ typedef __int128 wide;   // 128-bit intermediates (GCC and Clang)

constexpr std::int64_t kMax = std::numeric_limits<std::int64_t>::max();

bool fits(wide v) { return v <= kMax && v >= -kMax; }

wide gcd(wide a, wide b) {
    if (a < 0) a = -a;
    if (b < 0) b = -b;
    while (b != 0) {
        const wide t = a % b;
        a = b;
        b = t;
    }
    return a;
}

// Reduced p/q as an exact Number, or nothing when it does not fit.
std::optional<Number> make(wide p, wide q) {
    if (q == 0) return std::nullopt;
    if (q < 0) {
        p = -p;
        q = -q;
    }
    const wide g = gcd(p, q);
    if (g > 1) {
        p /= g;
        q /= g;
    }
    if (!fits(p) || !fits(q)) return std::nullopt;
    return Number::rational(static_cast<std::int64_t>(p), static_cast<std::int64_t>(q));
}

}  // namespace

Number::Number(double value) : value_(value), exact_(false) {}

Number Number::integer(std::int64_t value) {
    Number n;
    n.numerator_ = value;
    n.denominator_ = 1;
    n.value_ = static_cast<double>(value);
    return n;
}

std::optional<Number> Number::rational(std::int64_t numerator, std::int64_t denominator) {
    if (denominator == 0 || numerator == std::numeric_limits<std::int64_t>::min() ||
        denominator == std::numeric_limits<std::int64_t>::min())
        return std::nullopt;
    if (denominator < 0) {
        numerator = -numerator;
        denominator = -denominator;
    }
    const auto g = static_cast<std::int64_t>(gcd(numerator, denominator));
    Number n;
    n.numerator_ = numerator / (g ? g : 1);
    n.denominator_ = denominator / (g ? g : 1);
    n.value_ = static_cast<double>(n.numerator_) / static_cast<double>(n.denominator_);
    return n;
}

Number Number::from_literal(const std::string& text, double parsed) {
    wide numerator = 0, denominator = 1;
    std::size_t i = 0;
    int digits = 0;
    bool seen_point = false;
    for (; i < text.size(); ++i) {
        const char c = text[i];
        if (c == '.') {
            if (seen_point) return Number(parsed);
            seen_point = true;
            continue;
        }
        if (!std::isdigit(static_cast<unsigned char>(c))) break;
        if (++digits > 18) return Number(parsed);
        numerator = numerator * 10 + (c - '0');
        if (seen_point) denominator *= 10;
    }
    if (i < text.size()) {                                 // exponent part: e[+-]digits
        if (text[i] != 'e' && text[i] != 'E') return Number(parsed);
        const long exponent = std::strtol(text.c_str() + i + 1, nullptr, 10);
        if (exponent > 18 || exponent < -18) return Number(parsed);
        for (long k = 0; k < (exponent < 0 ? -exponent : exponent); ++k) {
            if (exponent > 0) numerator *= 10;
            else denominator *= 10;
        }
    }
    const auto exact = make(numerator, denominator);
    return exact ? *exact : Number(parsed);
}

Number Number::approximate(double value, std::int64_t max_denominator) {
    if (!std::isfinite(value) || std::fabs(value) > 1e15) return Number(value);
    // Continued fraction convergents h/k of |value|.
    const double target = std::fabs(value);
    double rest = target;
    wide h_prev = 1, h = static_cast<wide>(std::floor(rest));
    wide k_prev = 0, k = 1;
    for (int step = 0; step < 40; ++step) {
        const double candidate = static_cast<double>(h) / static_cast<double>(k);
        if (std::fabs(candidate - target) <= 1e-12 * std::fmax(1.0, target)) {
            const auto exact = make(value < 0 ? -h : h, k);
            if (exact) return *exact;
            break;
        }
        const double fraction = rest - std::floor(rest);
        if (fraction < 1e-15) break;
        rest = 1.0 / fraction;
        const wide a = static_cast<wide>(std::floor(rest));
        const wide h_next = a * h + h_prev, k_next = a * k + k_prev;
        if (k_next > max_denominator) break;
        h_prev = h;
        h = h_next;
        k_prev = k;
        k = k_next;
    }
    return Number(value);
}

bool Number::is_integer() const { return exact_ && denominator_ == 1; }

bool Number::is(std::int64_t n) const { return exact_ ? denominator_ == 1 && numerator_ == n : value_ == static_cast<double>(n); }

bool Number::is_finite() const { return std::isfinite(value_); }

Number Number::operator-() const {
    if (exact_) return *make(-static_cast<wide>(numerator_), denominator_);
    return Number(-value_);
}

Number operator+(const Number& a, const Number& b) {
    if (a.exact_ && b.exact_) {
        const auto r = make(static_cast<wide>(a.numerator_) * b.denominator_ + static_cast<wide>(b.numerator_) * a.denominator_,
                            static_cast<wide>(a.denominator_) * b.denominator_);
        if (r) return *r;
    }
    return Number(a.value_ + b.value_);
}

Number operator-(const Number& a, const Number& b) { return a + (-b); }

Number operator*(const Number& a, const Number& b) {
    if (a.exact_ && b.exact_) {
        const auto r = make(static_cast<wide>(a.numerator_) * b.numerator_, static_cast<wide>(a.denominator_) * b.denominator_);
        if (r) return *r;
    }
    return Number(a.value_ * b.value_);
}

Number operator/(const Number& a, const Number& b) {
    if (a.exact_ && b.exact_ && b.numerator_ != 0) {
        const auto r = make(static_cast<wide>(a.numerator_) * b.denominator_, static_cast<wide>(a.denominator_) * b.numerator_);
        if (r) return *r;
    }
    return Number(a.value_ / b.value_);
}

Number Number::power(const Number& exponent) const {
    if (exact_ && exponent.is_integer() && exponent.numerator_ >= -64 && exponent.numerator_ <= 64 &&
        !(numerator_ == 0 && exponent.numerator_ < 0)) {
        Number result = Number::integer(1);
        Number base = *this;
        std::int64_t e = exponent.numerator_ < 0 ? -exponent.numerator_ : exponent.numerator_;
        while (e > 0) {
            if (e & 1) result = result * base;
            e >>= 1;
            if (e > 0) base = base * base;
            if (!result.exact_ || !base.exact_) return Number(std::pow(value_, exponent.value_));
        }
        return exponent.numerator_ < 0 ? Number::integer(1) / result : result;
    }
    return Number(std::pow(value_, exponent.value_));
}

bool operator==(const Number& a, const Number& b) {
    if (a.exact_ && b.exact_) return a.numerator_ == b.numerator_ && a.denominator_ == b.denominator_;
    return a.value_ == b.value_;
}

}  // namespace calc
