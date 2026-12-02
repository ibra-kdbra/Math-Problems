// A deterministic fuzzer for `make test`: mutations of valid formulas, token soup and raw bytes go
// through the whole pipeline under AddressSanitizer and UBSan. `make fuzz` runs libFuzzer on the
// same pipeline for as long as you like.

#include <cstdint>
#include <string>
#include <vector>

#include "check.hpp"
#include "expression.hpp"
#include "fuzz_common.hpp"

namespace {

std::uint64_t state = 0x2026'1201;

unsigned random_below(unsigned bound) {
    state = state * 6364136223846793005ULL + 1442695040888963407ULL;
    return static_cast<unsigned>(state >> 33) % bound;
}

const std::vector<std::string> kSeeds = {
    "(x - 3)^2 * (7 - x) + x^2", "sin(x) + cos(x^2) / 3", "x^x", "atan(x) / (1 + x^2) - tanh(2*x) + sqrt(1 + x^2)", "-x^2 + 2*-x",
    "exp(-x^2/2)", "ln(ln(x+3))", "x^2^3", "1/(1-x/3)", "0.5*x^3 - 1.25*x", "a*x^2 + b*x + c", "2^-x", "sin(cos(tan(x)))", "1e-3*x",
};

const std::vector<std::string> kTokens = {"x", "y", "e", "pi", "2", "0.5", "1e5", "1e", ".", "+", "-", "*", "/", "^", "(", ")", "sin(", "cos(", "tan(",
                                          "asin(", "acos(", "atan(", "sinh(", "cosh(", "tanh(", "exp(", "ln(", "sqrt(", " ", "\t", "@", "#", "0", "ln",
                                          "sin", "sqrt", ",", "x^x", "(x+1)", "1/", "--", "^-"};

std::string mutate(std::string text) {
    for (unsigned rounds = 1 + random_below(4); rounds-- > 0;) {
        const std::size_t at = text.empty() ? 0 : random_below(static_cast<unsigned>(text.size()) + 1);
        switch (random_below(6)) {
            case 0: text.insert(at, kTokens[random_below(static_cast<unsigned>(kTokens.size()))]); break;
            case 1: if (at < text.size()) text.erase(at, 1 + random_below(3)); break;
            case 2: if (!text.empty()) text[at % text.size()] = static_cast<char>(random_below(256)); break;
            case 3: if (!text.empty()) text.insert(at, text.substr(random_below(static_cast<unsigned>(text.size())), random_below(12))); break;
            case 4: text.insert(at, std::string(1 + random_below(40), random_below(2) ? '(' : '-')); break;
            default: if (text.size() > 2) std::swap(text[at % text.size()], text[random_below(static_cast<unsigned>(text.size()))]); break;
        }
    }
    return text;
}

std::string soup() {
    std::string text;
    for (unsigned i = 0, n = random_below(24); i < n; ++i) text += kTokens[random_below(static_cast<unsigned>(kTokens.size()))];
    return text;
}

// A valid formula of random shape.
std::string formula(int depth) {
    if (depth == 0 || random_below(5) == 0) {
        static const char* const leaves[] = {"x", "x", "x", "y", "2", "3", "0.5", "1e-3", "pi", "e", "17", "x^2"};
        return leaves[random_below(12)];
    }
    const std::string a = formula(depth - 1);
    switch (random_below(9)) {
        case 0: return a + "+" + formula(depth - 1);
        case 1: return a + "-" + formula(depth - 1);
        case 2: return a + "*" + formula(depth - 1);
        case 3: return a + "/" + formula(depth - 1);
        case 4: return "(" + a + ")^" + (random_below(2) ? std::to_string(random_below(5)) : "(" + formula(depth - 1) + ")");
        case 5: return "-" + a;
        case 6: return "(" + a + ")";
        default: {
            static const char* const names[] = {"sin", "cos", "tan", "asin", "acos", "atan", "sinh", "cosh", "tanh", "exp", "ln", "sqrt"};
            return std::string(names[random_below(12)]) + "(" + a + ")";
        }
    }
}

std::string garbage() {
    std::string text(random_below(60), '\0');
    for (char& c : text) c = static_cast<char>(random_below(256));
    return text;
}

}  // namespace

int main() {
    constexpr int kInputs = 3000;
    int parsed = 0;
    for (int i = 0; i < kInputs; ++i) {
        std::string text;
        switch (i % 5) {
            case 0: text = mutate(kSeeds[random_below(static_cast<unsigned>(kSeeds.size()))]); break;
            case 1: text = soup(); break;
            case 2: text = garbage(); break;
            case 3: text = formula(2 + static_cast<int>(random_below(4))); break;
            default: text = mutate(formula(3)); break;
        }
        parsed += calc::parse(text).ok();
        fuzz::exercise(text);
        if (i % 200 == 199) calc::release_all_nodes();
    }
    CHECK(parsed > 600, "%d inputs went through parsing, printing, differentiation, the log and the article (%d were expressions)", kInputs, parsed);

    // the extremes
    fuzz::exercise("");
    fuzz::exercise(std::string(100000, '('));
    fuzz::exercise(std::string(2000, '-') + "x");
    std::string chain = "x";
    for (int i = 0; i < 900; ++i) chain += "+sin(x)";
    fuzz::exercise(chain);
    CHECK(true, "empty input, 100000 brackets, 2000 minus signs and a 900-term sum");
    return check::finish();
}
