#include "quadratic_map.hpp"

namespace chaos {

namespace {

// Monomial names in coefficient order ("²" is the superscript two).
constexpr std::array<const char*, kMonomials> kNames = {"x²", "y²", "t²", "xy", "xt", "yt", "x", "y", "t"};

std::array<double, 6> foldTime(const std::int8_t* c, double t)
{
    // c: x², y², t², xy, xt, yt, x, y, t  ->  x², y², xy, x, y, 1
    return {double(c[0]), double(c[1]), double(c[3]), c[4] * t + c[6], c[5] * t + c[7], c[2] * t * t + c[8] * t};
}

}  // namespace

Point QuadraticMap::apply(Point p, double t) const
{
    const std::array<double, kMonomials> m = {p.x * p.x, p.y * p.y, t * t, p.x * p.y, p.x * t, p.y * t, p.x, p.y, t};
    Point out{0.0, 0.0};
    for (int k = 0; k < kMonomials; ++k) {
        out.x += coefficients[k] * m[k];
        out.y += coefficients[kMonomials + k] * m[k];
    }
    return out;
}

PlaneMap QuadraticMap::at(double t) const
{
    return {foldTime(coefficients.data(), t), foldTime(coefficients.data() + kMonomials, t)};
}

std::string encode(const QuadraticMap& map)
{
    std::string code;
    for (std::size_t group = 0; group < kCodeLength; ++group) {
        int digit = 0;
        for (std::size_t k = 0; k < 3; ++k)
            digit = 3 * digit + (map.coefficients[3 * group + k] + 1);
        code += kCodeAlphabet[static_cast<std::size_t>(digit)];
    }
    return code;
}

std::optional<QuadraticMap> decode(std::string_view code)
{
    if (code.size() != kCodeLength)
        return std::nullopt;
    QuadraticMap map;
    for (std::size_t group = 0; group < kCodeLength; ++group) {
        char letter = code[group];
        if (letter >= 'a' && letter <= 'z')
            letter = static_cast<char>(letter - 'a' + 'A');
        const std::size_t digit = kCodeAlphabet.find(letter);
        if (digit == std::string_view::npos)
            return std::nullopt;
        // base-3 digits, most significant first, each shifted from {0, 1, 2} to {-1, 0, 1}
        map.coefficients[3 * group + 0] = static_cast<std::int8_t>(digit / 9 - 1);
        map.coefficients[3 * group + 1] = static_cast<std::int8_t>(digit / 3 % 3 - 1);
        map.coefficients[3 * group + 2] = static_cast<std::int8_t>(digit % 3 - 1);
    }
    return map;
}

std::string formatComponent(const QuadraticMap& map, int component)
{
    std::string text;
    for (int k = 0; k < kMonomials; ++k) {
        const int c = map.coefficients[component * kMonomials + k];
        if (c == 0)
            continue;
        if (text.empty())
            text = c < 0 ? "-" : "";
        else
            text += c < 0 ? " - " : " + ";
        text += kNames[k];
    }
    return text.empty() ? "0" : text;
}

QuadraticMap randomMap(std::mt19937& rng)
{
    std::uniform_int_distribution<int> coefficient(-1, 1);
    QuadraticMap map;
    for (auto& c : map.coefficients)
        c = static_cast<std::int8_t>(coefficient(rng));
    return map;
}

}  // namespace chaos
