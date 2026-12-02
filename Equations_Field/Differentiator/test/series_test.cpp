// Taylor coefficients from power-series arithmetic against known expansions and against the
// symbolic derivatives, points outside the domain, the tangent statement, and the article.

#include <unistd.h>

#include <cmath>
#include <filesystem>
#include <fstream>
#include <initializer_list>
#include <numbers>
#include <sstream>
#include <string>
#include <vector>

#include "article.hpp"
#include "calculus.hpp"
#include "check.hpp"
#include "parser.hpp"
#include "printer.hpp"
#include "series.hpp"

using namespace calc;

namespace {

Expr read(const char* text) { return parse(text).expression; }

void check_series(const char* text, double a, std::initializer_list<double> expected) {
    const auto c = taylor_coefficients(read(text), a, static_cast<int>(expected.size()) - 1);
    double worst = 0;
    std::size_t k = 0;
    for (double e : expected) worst = std::fmax(worst, std::fabs(c[k++] - e));
    CHECK(worst < 1e-12, "Taylor coefficients of %-26s at %g (max error %.1e)", text, a, worst);
}

// k! c_k must equal the k-th symbolic derivative at a.
void check_against_derivatives(const char* text, double a, int order) {
    const Expr f = read(text);
    const auto c = taylor_coefficients(f, a, order);
    Expr d = simplify(f);
    double factorial = 1, worst = 0;
    for (int k = 0; k <= order; ++k) {
        if (k > 0) {
            factorial *= k;
            d = simplify(derivative(d));
        }
        const double symbolic = evaluate(d, a);
        worst = std::fmax(worst, std::fabs(c[static_cast<std::size_t>(k)] * factorial - symbolic) / std::fmax(1.0, std::fabs(symbolic)));
    }
    CHECK(worst < 1e-9, "series and symbolic derivatives of %-30s agree at %g up to order %d (%.1e)", text, a, order, worst);
}

void check_tangent(const char* text, double a, TangentCase expected, const char* description) {
    const Analysis analysis = analyse(read(text), 1, 3, a);
    CHECK(analysis.tangent == expected, "%-10s at x = %g: %s", text, a, description);
}

}  // namespace

int main() {
    check_series("sin(x)", 0, {0, 1, 0, -1.0 / 6, 0, 1.0 / 120});
    check_series("cos(x)", 0, {1, 0, -0.5, 0, 1.0 / 24});
    check_series("ln(1+x)", 0, {0, 1, -0.5, 1.0 / 3, -0.25});
    check_series("(x - 3)^2 * (7 - x) + x^2", 0, {63, -51, 14, -1, 0, 0});   // assets/simple.math
    check_series("x^3", 2, {8, 12, 6, 1});                                   // (2 + t)^3
    check_series("1/(1-x)", 0, {1, 1, 1, 1, 1});
    check_series("exp(x)", 1, {std::numbers::e, std::numbers::e, std::numbers::e / 2, std::numbers::e / 6});
    check_series("atan(x)", 0, {0, 1, 0, -1.0 / 3, 0, 1.0 / 5});
    check_series("asin(x)", 0, {0, 1, 0, 1.0 / 6, 0, 3.0 / 40});
    check_series("tan(x)", 0, {0, 1, 0, 1.0 / 3, 0, 2.0 / 15});
    check_series("tanh(x)", 0, {0, 1, 0, -1.0 / 3, 0, 2.0 / 15});
    check_series("sqrt(1+x)", 0, {1, 0.5, -0.125, 1.0 / 16});
    check_series("(1+x)^(1/2)", 0, {1, 0.5, -0.125, 1.0 / 16});
    check_series("cosh(x) + sinh(x)", 0, {1, 1, 0.5, 1.0 / 6, 1.0 / 24});
    check_series("acos(x)", 0, {std::numbers::pi / 2, -1, 0, -1.0 / 6});
    check_series("x^x", 1, {1, 1, 1, 0.5});
    check_series("2^x", 0, {1, std::numbers::ln2, std::numbers::ln2 * std::numbers::ln2 / 2});

    for (const char* text : {"sin(x^2)*exp(x)", "x^x", "x/(x+1)", "tan(x)^2 - atan(2*x)", "sqrt(2+cos(x))", "ln(3+x)^3",
                             "(x+2)^(-3)", "asin(x/2)*acos(x/3)", "sinh(x)/cosh(x)", "exp(-x^2/2)"})
        check_against_derivatives(text, 0.7, 5);

    // Points outside the domain
    CHECK(!all_finite(taylor_coefficients(read("ln(x)"), 0, 3)), "ln(x) has no Taylor series at 0");
    CHECK(!all_finite(taylor_coefficients(read("1/x"), 0, 3)), "1/x has no Taylor series at 0");
    const auto root = taylor_coefficients(read("sqrt(x)"), 0, 2);
    CHECK(root[0] == 0 && std::isnan(root[1]), "sqrt(x) at 0: defined, but no coefficient of order 1");
    CHECK(all_finite(taylor_coefficients(read("sqrt(x)^2"), 4, 3)), "sqrt(x)^2 at 4 is fine");

    check_tangent("ln(x)", 0, TangentCase::UndefinedValue, "not defined, no tangent");
    check_tangent("1/x", 0, TangentCase::UndefinedValue, "not defined, no tangent");
    check_tangent("x^(1/3)", 0, TangentCase::Vertical, "vertical tangent x = 0");
    check_tangent("ln(x)", 1, TangentCase::Line, "tangent y = x - 1");
    check_tangent("x^2", 0, TangentCase::Line, "tangent y = 0");
    {
        const Analysis power = analyse(read("x^x"), 1, 3, 0);
        CHECK(power.tangent != TangentCase::Line, "x^x at 0: defined (0^0 = 1) but no finite slope");
    }

    const std::string line = to_text(tangent_line(0, 1, 1));
    CHECK(line == "x-1", "tangent of ln(x) at 1 is y = %s", line.c_str());
    const std::string flat = to_text(tangent_line(0, 0, 0));
    CHECK(flat == "0", "tangent of x^2 at 0 is y = %s", flat.c_str());
    const std::string sine = to_text(taylor_polynomial(taylor_coefficients(read("sin(x)"), 0, 5), 0));
    CHECK(sine == "x-(1/6)*x^3+(1/120)*x^5", "Taylor polynomial of sin(x): %s", sine.c_str());
    const std::string shifted = to_text(taylor_polynomial(taylor_coefficients(read("x^2"), -1, 2), -1));
    CHECK(shifted == "1-2*(x+1)+(x+1)^2", "x^2 around -1: %s", shifted.c_str());

    // The article: a complete LaTeX document, written into a folder that does not exist yet
    const auto base = std::filesystem::temp_directory_path() / ("differentiator_test_" + std::to_string(getpid()));
    const auto folder = base / "nested" / "article";
    std::string error;
    const Analysis analysis = analyse(read("sin(x) + cos(x^2) / 3"), 3, 4, 1);
    const auto path = write_article(folder, article_tex(analysis, 3), error);
    std::ifstream file(path);
    std::stringstream content;
    content << file.rdbuf();
    const std::string text = content.str();
    CHECK(!path.empty() && text.rfind("\\documentclass", 0) == 0 && text.find("\\end{document}") != std::string::npos &&
              text.find("f'''(x)") != std::string::npos && text.find("\\addplot") != std::string::npos,
          "article written to %s", path.string().c_str());
    std::filesystem::remove_all(base);

    const std::string undefined = article_tex(analyse(read("ln(x)"), 1, 3, 0), 1);
    CHECK(undefined.find("not defined at $x = 0$") != std::string::npos && undefined.find("nan") == std::string::npos,
          "ln(x) at 0: the article says it is not defined and prints no NaN");

    const auto bad = write_article("/proc/no/such/folder", "x", error);
    CHECK(bad.empty() && !error.empty(), "an unwritable folder is reported: %s", error.c_str());

    return check::finish();
}
