#include "article.hpp"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <sstream>

#include "calculus.hpp"
#include "printer.hpp"

namespace calc {

namespace {

// A number as it should read: a fraction with a small denominator when it is one, otherwise a
// decimal with six significant digits.
Number readable(double v) {
    const Number exact = Number::approximate(v);
    if (exact.exact() || !std::isfinite(v)) return exact;
    char buffer[32];
    std::snprintf(buffer, sizeof buffer, "%.6g", v);
    return Number(std::strtod(buffer, nullptr));
}

std::string shown(double v) { return number_tex(readable(v)); }

std::string order_name(int k) {
    if (k == 1) return "f'(x)";
    if (k == 2) return "f''(x)";
    if (k == 3) return "f'''(x)";
    return "f^{(" + std::to_string(k) + ")}(x)";
}

std::string coordinate(double x, double y) {
    char buffer[96];
    std::snprintf(buffer, sizeof buffer, "(%.6g,%.6g)", x, y);
    return buffer;
}

double polynomial_value(const std::vector<double>& c, double t) {
    double sum = 0;
    for (std::size_t k = c.size(); k-- > 0;) sum = sum * t + c[k];
    return sum;
}

std::string plot(const Analysis& a) {
    const double from = a.point - 3, to = a.point + 3;
    constexpr int kSamples = 241;
    std::vector<double> xs, ys;
    for (int i = 0; i < kSamples; ++i) {
        const double x = from + (to - from) * i / (kSamples - 1);
        xs.push_back(x);
        ys.push_back(evaluate(a.function, x));
    }
    std::vector<double> finite;
    for (double y : ys)
        if (std::isfinite(y)) finite.push_back(y);
    if (finite.size() < 2) return "The function has too few finite values near this point to draw a graph.\n";
    std::sort(finite.begin(), finite.end());
    double low = finite[finite.size() / 20], high = finite[finite.size() - 1 - finite.size() / 20];
    if (std::isfinite(a.value)) {
        low = std::min(low, a.value);
        high = std::max(high, a.value);
    }
    if (high - low < 1e-9) {
        low -= 1;
        high += 1;
    }
    const double pad = 0.15 * (high - low);
    low -= pad;
    high += pad;

    std::ostringstream out;
    out << "\\begin{center}\n\\begin{tikzpicture}\n\\begin{axis}[width=0.85\\linewidth, height=0.55\\linewidth,\n"
        << "  axis lines=middle, xlabel={$x$}, ylabel={$y$}, legend pos=outer north east,\n"
        << "  xmin=" << from << ", xmax=" << to << ", ymin=" << low << ", ymax=" << high << ",\n"
        << "  restrict y to domain=" << low - 50 * (high - low) << ":" << high + 50 * (high - low)
        << ", unbounded coords=jump]\n";
    // One \addplot per run of finite values, so the curve breaks where f is undefined.
    auto curve = [&](const char* style, const std::vector<double>& values, const char* legend) {
        bool first = true;
        for (std::size_t i = 0; i < values.size();) {
            if (!std::isfinite(values[i])) {
                ++i;
                continue;
            }
            std::size_t end = i;
            while (end < values.size() && std::isfinite(values[end])) ++end;
            out << "\\addplot[" << style << (first ? "" : ", forget plot") << "] coordinates {";
            for (std::size_t j = i; j < end; ++j) out << ((j - i) % 6 == 0 ? "\n  " : " ") << coordinate(xs[j], values[j]);
            out << "\n};\n";
            if (first) out << "\\addlegendentry{" << legend << "}\n";
            first = false;
            i = end;
        }
    };
    curve("blue, thick", ys, "$f$");
    if (all_finite(a.taylor) && a.taylor.size() > 1) {
        std::vector<double> poly;
        for (double x : xs) poly.push_back(polynomial_value(a.taylor, x - a.point));
        curve("red, dashed, thick", poly, "Taylor polynomial");
    }
    if (a.tangent == TangentCase::Line) {
        std::vector<double> line;
        for (double x : xs) line.push_back(a.value + a.slope * (x - a.point));
        curve("black!60!green", line, "tangent");
    } else if (a.tangent == TangentCase::Vertical) {
        out << "\\addplot[black!60!green] coordinates {" << coordinate(a.point, low) << " " << coordinate(a.point, high)
            << "};\n\\addlegendentry{tangent}\n";
    }
    out << "\\end{axis}\n\\end{tikzpicture}\n\\end{center}\n";
    return out.str();
}

}  // namespace

Analysis analyse(const Expr& f, int derivative_order, int series_order, double point) {
    Analysis a;
    a.function = f;
    a.simplified = simplify(f);
    a.point = point;
    Expr current = a.simplified;
    for (int k = 0; k < std::max(derivative_order, 1); ++k) {
        if (k > 0 && node_count(current) > kMaxDerivativeNodes) break;
        current = simplify(derivative(current));
        a.derivatives.push_back(current);
    }
    a.taylor = taylor_coefficients(f, point, series_order);
    a.value = evaluate(f, point);
    a.slope = evaluate(a.derivatives.front(), point);
    a.tangent = tangent_case(a.value, a.slope);
    return a;
}

Expr taylor_polynomial(const std::vector<double>& coefficients, double point) {
    const Expr shift = simplify(subtract(variable('x'), number(readable(point))));
    Expr result;
    for (std::size_t k = 0; k < coefficients.size(); ++k) {
        if (coefficients[k] == 0) continue;
        const Expr term = simplify(multiply(number(readable(coefficients[k])),
                                            power(shift, number(static_cast<std::int64_t>(k)))));
        result = result ? add(result, term) : term;
    }
    return result ? result : number(0);
}

Expr tangent_line(double value, double slope, double point) {
    const Expr linear = simplify(multiply(number(readable(slope)), variable('x')));
    const Number intercept = readable(value - slope * point);
    if (is_number(linear, 0)) return number(intercept);
    if (intercept.value() == 0) return linear;
    return add(linear, number(intercept));
}

std::string article_tex(const Analysis& a, int derivative_order) {
    std::ostringstream out;
    const std::string at = "x = " + shown(a.point);
    out << "\\documentclass[11pt]{article}\n"
           "\\usepackage[margin=2.5cm]{geometry}\n"
           "\\usepackage{amsmath}\n"
           "\\usepackage{graphicx}\n"
           "\\usepackage{pgfplots}\n"
           "\\pgfplotsset{compat=1.18}\n"
           "% A formula wider than the text is scaled down to fit the line.\n"
           "\\newsavebox{\\formulabox}\n"
           "\\newcommand{\\fitformula}[1]{\\begin{center}\\sbox{\\formulabox}{$\\displaystyle #1$}%\n"
           "  \\ifdim\\wd\\formulabox>\\linewidth\\resizebox{\\linewidth}{!}{\\usebox{\\formulabox}}%\n"
           "  \\else\\usebox{\\formulabox}\\fi\\end{center}}\n"
           "\\title{A function, its derivatives and its Taylor expansion}\n"
           "\\date{}\n"
           "\\begin{document}\n"
           "\\maketitle\n\n";

    out << "\\section*{The function}\n\\fitformula{f(x) = " << to_tex(a.function) << "}\n";
    if (!same(a.simplified, a.function)) out << "which simplifies to\n\\fitformula{f(x) = " << to_tex(a.simplified) << "}\n";

    if (derivative_order > 0) {
        out << "\n\\section*{Derivatives}\n"
               "The sum, product and quotient rules, the chain rule and the general power rule\n"
               "$(u^w)' = u^{w-1}\\,(w\\,u' + u\\,w'\\ln u)$ give, after simplification,\n";
        const int shown_orders = std::min(derivative_order, static_cast<int>(a.derivatives.size()));
        for (int k = 0; k < shown_orders; ++k) {
            const Expr& d = a.derivatives[static_cast<std::size_t>(k)];
            if (node_count(d) > kMaxDerivativeNodes) {
                out << "The derivative of order " << k + 1 << " has " << node_count(d)
                    << " nodes in its expression tree, too many to print; higher orders are left out.\n";
                break;
            }
            out << "\\fitformula{" << order_name(k + 1) << " = " << to_tex(d) << "}\n";
        }
        if (shown_orders < derivative_order && node_count(a.derivatives.back()) <= kMaxDerivativeNodes)
            out << "Higher derivatives are left out: they grow too large to print.\n";
    }

    const int n = static_cast<int>(a.taylor.size()) - 1;
    out << "\n\\section*{Taylor expansion at $" << at << "$}\n";
    if (all_finite(a.taylor)) {
        const Expr shift = simplify(subtract(variable('x'), number(Number::approximate(a.point))));
        out << "The coefficients $f^{(k)}(a)/k!$ give, as $x \\to " << shown(a.point) << "$,\n"
            << "\\fitformula{f(x) = " << to_tex(taylor_polynomial(a.taylor, a.point)) << " + o\\left("
            << to_tex(simplify(power(shift, number(n)))) << "\\right)}\n";
    } else if (!std::isfinite(a.value)) {
        out << "$f$ is not defined at $" << at << "$, so it has no Taylor expansion there.\n";
    } else {
        std::size_t k = 0;
        while (k < a.taylor.size() && std::isfinite(a.taylor[k])) ++k;
        out << "$f$ has no Taylor expansion of order " << n << " at $" << at << "$: the coefficient of $"
            << to_tex(simplify(power(subtract(variable('x'), number(Number::approximate(a.point))), number(static_cast<std::int64_t>(k)))))
            << "$ is not a finite number (the derivative of order " << k << " does not exist there).\n";
    }

    out << "\n\\section*{Tangent at $" << at << "$}\n";
    switch (a.tangent) {
        case TangentCase::Line:
            out << "Here $f(a) = " << shown(a.value) << "$ and $f'(a) = " << shown(a.slope)
                << "$, so the tangent $y = f'(a)\\,(x - a) + f(a)$ is\n\\fitformula{y = "
                << to_tex(tangent_line(a.value, a.slope, a.point)) << "}\n";
            break;
        case TangentCase::Vertical:
            out << "Here $f(a) = " << shown(a.value) << "$ and the derivative is infinite, so the tangent is the vertical line $"
                << at << "$.\n";
            break;
        case TangentCase::UndefinedValue:
            out << "$f$ is not defined at $" << at << "$, so there is no tangent at this point.\n";
            break;
        case TangentCase::UndefinedSlope:
            out << "Here $f(a) = " << shown(a.value) << "$, but $f'(a)$ is not defined, so there is no tangent at this point.\n";
            break;
    }

    out << "\n\\section*{Graph}\n" << plot(a) << "\n\\end{document}\n";
    return out.str();
}

std::filesystem::path write_article(const std::filesystem::path& folder, const std::string& text, std::string& error) {
    std::error_code code;
    if (!folder.empty()) {
        std::filesystem::create_directories(folder, code);
        if (code) {
            error = "cannot create " + folder.string() + ": " + code.message();
            return {};
        }
    }
    const std::filesystem::path path = folder.empty() ? std::filesystem::path("main.tex") : folder / "main.tex";
    std::ofstream file(path, std::ios::binary);
    file << text;
    file.close();
    if (!file) {
        error = "cannot write " + path.string();
        return {};
    }
    return path;
}

}  // namespace calc
