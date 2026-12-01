// Numbers of the expression tree: exact rationals while they fit in 64-bit integers, doubles
// otherwise. Keeping 1/3 exact lets the derivative of x^(1/3) print as (1/3) x^(-2/3) instead of
// 0.3333 x^(-0.6667).

#pragma once

#include <cstdint>
#include <optional>
#include <string>

namespace calc {

class Number {
public:
    Number() = default;
    explicit Number(double value);                 // inexact
    static Number integer(std::int64_t value);
    static std::optional<Number> rational(std::int64_t numerator, std::int64_t denominator);
    // Exact value of a decimal literal such as "0.25" or "1e-3" when it fits, else the double.
    static Number from_literal(const std::string& text, double parsed);
    // Rational p/q with q <= max_denominator within a relative 1e-12 of `value`, if there is one.
    static Number approximate(double value, std::int64_t max_denominator = 10000);

    double value() const { return value_; }
    bool exact() const { return exact_; }
    std::int64_t numerator() const { return numerator_; }
    std::int64_t denominator() const { return denominator_; }

    bool is_integer() const;                       // exact with denominator 1
    bool is(std::int64_t n) const;                 // exactly equal to the integer n
    bool is_negative() const { return value_ < 0; }
    bool is_finite() const;

    Number operator-() const;
    friend Number operator+(const Number& a, const Number& b);
    friend Number operator-(const Number& a, const Number& b);
    friend Number operator*(const Number& a, const Number& b);
    friend Number operator/(const Number& a, const Number& b);
    Number power(const Number& exponent) const;

    // Same value; exact numbers compare exactly, inexact ones by their double.
    friend bool operator==(const Number& a, const Number& b);

private:
    double value_ = 0;
    std::int64_t numerator_ = 0, denominator_ = 1;
    bool exact_ = true;
};

}  // namespace calc
