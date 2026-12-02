// The six-letter code, the equation text and the evaluation of the maps.

#include "check.hpp"
#include "quadratic_map.hpp"

#include <algorithm>
#include <cmath>
#include <random>
#include <set>
#include <string>

using chaos::QuadraticMap;
using testing::check;

namespace {

QuadraticMap allCoefficients(int value)
{
    QuadraticMap map;
    map.coefficients.fill(static_cast<std::int8_t>(value));
    return map;
}

void knownCodes()
{
    check(chaos::encode(allCoefficients(0)) == "MMMMMM", "the zero map is MMMMMM");
    check(chaos::encode(allCoefficients(-1)) == "______", "all -1 is ______");
    check(chaos::encode(allCoefficients(1)) == "ZZZZZZ", "all +1 is ZZZZZZ");

    // A = 1 = 9*0 + 3*0 + 1, digits (0, 0, 1) - 1 = (-1, -1, 0)
    const auto a = chaos::decode("AMMMMM");
    check(a && a->coefficients[0] == -1 && a->coefficients[1] == -1 && a->coefficients[2] == 0 && a->coefficients[3] == 0,
          "A decodes to (-1, -1, 0)");

    // The example in the README and on the docs page.
    const auto example = chaos::decode("SJZOAH");
    check(example.has_value(), "SJZOAH is a code");
    if (example) {
        check(chaos::formatComponent(*example, 0) == "x² - y² - xt + x + y + t", "x' of SJZOAH");
        check(chaos::formatComponent(*example, 1) == "y² - t² - xy - xt - x + y + t", "y' of SJZOAH");
    }

    // x' = y and y' = x swap the coordinates: groups (x²,y²,t²)=M, (xy,xt,yt)=M, (x,y,t)=(0,1,0)=P / (1,0,0)=V
    const auto swap = chaos::decode("MMPMMV");
    check(swap.has_value(), "MMPMMV is a code");
    if (swap) {
        const chaos::Point p = swap->apply({2.0, 5.0}, 0.7);
        check(p.x == 5.0 && p.y == 2.0, "MMPMMV swaps x and y");
    }
}

void roundTrips()
{
    // Every coefficient pattern of x' (3^9 of them, y' zero) encodes to a distinct code and back.
    std::set<std::string> codes;
    bool roundTrip = true;
    for (int n = 0; n < 19683; ++n) {
        QuadraticMap map;
        int rest = n;
        for (int k = 0; k < 9; ++k, rest /= 3)
            map.coefficients[static_cast<std::size_t>(k)] = static_cast<std::int8_t>(rest % 3 - 1);
        const std::string code = chaos::encode(map);
        codes.insert(code);
        const auto back = chaos::decode(code);
        roundTrip = roundTrip && back && *back == map && code.substr(3) == "MMM";
    }
    check(codes.size() == 19683, "3^9 patterns give 3^9 different codes");
    check(roundTrip, "decode(encode(map)) == map for every x' pattern");

    // Random maps, and every code made of a single repeated character.
    std::mt19937 rng(2024u);
    bool randomOk = true;
    for (int n = 0; n < 20000; ++n) {
        const QuadraticMap map = chaos::randomMap(rng);
        const std::string code = chaos::encode(map);
        randomOk = randomOk && code.size() == 6 && code.find_first_not_of(chaos::kCodeAlphabet) == std::string::npos &&
                   chaos::decode(code) == map;
    }
    check(randomOk, "20000 random maps round-trip through their codes");
    bool lettersOk = true;
    for (char c : chaos::kCodeAlphabet) {
        const std::string code(6, c);
        const auto map = chaos::decode(code);
        lettersOk = lettersOk && map && chaos::encode(*map) == code;
    }
    check(lettersOk, "each of the 27 characters round-trips");
}

void decodingRules()
{
    check(chaos::decode("sjzoah") == chaos::decode("SJZOAH") && chaos::decode("SjZoAh") == chaos::decode("SJZOAH"),
          "codes are case-insensitive");
    for (const char* bad : {"", "ABC", "ABCDEFG", "AB1DEF", "AB DEF", "ABCDE-", "ABCDE\xc3"})
        check(!chaos::decode(bad), std::string("'") + bad + "' must be rejected");
}

void equationText()
{
    QuadraticMap map;
    map.coefficients[0] = 1;
    check(chaos::formatComponent(map, 0) == "x²", "a single x² term");
    check(chaos::formatComponent(map, 1) == "0", "an all-zero component reads 0");
    map.coefficients[0] = -1;
    map.coefficients[5] = 1;
    map.coefficients[7] = -1;
    map.coefficients[8] = 1;
    check(chaos::formatComponent(map, 0) == "-x² + yt - y + t", "signs between and before the terms");
    check(chaos::formatComponent(allCoefficients(1), 1) == "x² + y² + t² + xy + xt + yt + x + y + t",
          "all nine monomials in order");
}

void evaluation()
{
    // SJZOAH written out by hand.
    const QuadraticMap map = *chaos::decode("SJZOAH");
    const double x = 0.3, y = -1.1, t = 0.45;
    const chaos::Point p = map.apply({x, y}, t);
    const double ex = x * x - y * y - x * t + x + y + t;
    const double ey = y * y - t * t - x * y - x * t - x + y + t;
    check(std::fabs(p.x - ex) < 1e-15 && std::fabs(p.y - ey) < 1e-15, "SJZOAH evaluated at one point");

    check(allCoefficients(0).apply({3.0, -2.0}, 1.5).x == 0.0, "the zero map sends everything to the origin");

    // Folding t into the coefficients (PlaneMap) gives the same values as the full map.
    std::mt19937 rng(77u);
    std::uniform_real_distribution<double> coordinate(-3.0, 3.0);
    double worst = 0.0;
    for (int n = 0; n < 5000; ++n) {
        const QuadraticMap m = chaos::randomMap(rng);
        const double tt = coordinate(rng);
        const chaos::Point q{coordinate(rng), coordinate(rng)};
        const chaos::Point full = m.apply(q, tt);
        const chaos::Point folded = m.at(tt)(q);
        worst = std::max({worst, std::fabs(full.x - folded.x), std::fabs(full.y - folded.y)});
    }
    check(worst < 1e-12, "PlaneMap agrees with the full map (largest difference " + std::to_string(worst) + ")");
}

void randomMaps()
{
    std::mt19937 a(5u), b(5u);
    check(chaos::randomMap(a) == chaos::randomMap(b), "the same seed gives the same map");
    std::mt19937 rng(6u);
    int counts[3] = {0, 0, 0};
    for (int n = 0; n < 3000; ++n)
        for (auto c : chaos::randomMap(rng).coefficients)
            ++counts[c + 1];
    const int total = 3000 * chaos::kCoefficients;
    bool uniform = true;
    for (int c : counts)
        uniform = uniform && std::abs(c - total / 3) < total / 100;
    check(uniform, "coefficients -1, 0 and 1 are equally likely");
}

}  // namespace

int main()
{
    knownCodes();
    roundTrips();
    decodingRules();
    equationText();
    evaluation();
    randomMaps();
    return testing::report("code_test");
}
