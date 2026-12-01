#include "article.hpp"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <sstream>

#include "analysis.hpp"
#include "calculus.hpp"
#include "trace.hpp"
#include "output.hpp"
#include "printer.hpp"

namespace calc {

namespace {

std::string shown(double v) { return number_tex(readable(v)); }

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
    out << "\\begin{figure}[!htbp]\n\\centering\n\\begin{tikzpicture}\n\\begin{axis}[width=0.85\\linewidth, height=0.55\\linewidth,\n"
        << "  axis lines=middle, xlabel={$x$}, ylabel={$y$}, legend pos=outer north east, legend cell align=left,\n"
        << "  grid=major, grid style={dotted, gray!50},\n"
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
    if (std::isfinite(a.value) && a.value >= low && a.value <= high)
        out << "\\addplot[only marks, mark=*, mark size=2pt, black] coordinates {" << coordinate(a.point, a.value)
            << "};\n\\addlegendentry{$(a, f(a))$}\n";
    const bool taylor = all_finite(a.taylor) && a.taylor.size() > 1;
    const bool tangent = a.tangent == TangentCase::Line || a.tangent == TangentCase::Vertical;
    out << "\\end{axis}\n\\end{tikzpicture}\n\\caption{The graph of $f$"
        << (taylor ? ", its Taylor polynomial of order " + std::to_string(a.taylor.size() - 1) : "")
        << (tangent ? (taylor ? " and its tangent" : " and its tangent") : "") << " at $x = " << shown(a.point) << "$.}\n\\end{figure}\n";
    return out.str();
}

// A number for a table cell: "---" when it is not finite.
std::string cell(double v) { return std::isfinite(v) ? "$" + shown(v) + "$" : "---"; }

// A value as a decimal with six significant digits.
std::string decimal_cell(double v) {
    if (!std::isfinite(v)) return "---";
    char buffer[32];
    std::snprintf(buffer, sizeof buffer, "%.6g", v);
    return "$" + number_tex(Number(std::strtod(buffer, nullptr))) + "$";
}

// An error with three significant digits.
std::string error_cell(double v) {
    if (!std::isfinite(v)) return "---";
    if (v == 0) return "$0$";
    char buffer[32];
    std::snprintf(buffer, sizeof buffer, "%.3g", v);
    return "$" + number_tex(Number(std::strtod(buffer, nullptr))) + "$";
}

// The rules of differentiation the function needs, with their general form.
void method(std::ostringstream& out, const Expr& f) {
    std::vector<const RuleInfo*> used;
    const std::vector<std::string_view> keys = rules_used(f);
    for (const RuleInfo& rule : derivative_rules())
        if (std::find(keys.begin(), keys.end(), rule.key) != keys.end() && rule.key != "constant" && rule.key != "variable") used.push_back(&rule);
    if (used.empty()) return;
    out << "\n\\section*{Method}\n"
           "The expression tree of $f$ is differentiated recursively; after each step constant parts are folded,\n"
           "neutral elements removed and like terms collected. Letters other than $x$ are constants. The rules that\n"
           "occur in this function are, for differentiable $u$ and $w$ and constant $c$:\n"
           "\\begin{itemize}\n";
    for (const RuleInfo* rule : used) out << "  \\item " << rule->title << ": $" << rule->tex << "$\n";
    out << "\\end{itemize}\n";
}

void coefficient_table(std::ostringstream& out, const Analysis& a) {
    out << "\\begin{center}\n\\begin{tabular}{rll}\n$k$ & $f^{(k)}(a)$ & $c_k = f^{(k)}(a)/k!$ \\\\ \\hline\n";
    double factorial = 1;
    for (std::size_t k = 0; k < a.taylor.size(); ++k) {
        if (k > 0) factorial *= static_cast<double>(k);
        out << k << " & " << cell(a.taylor[k] * factorial) << " & " << cell(a.taylor[k]) << " \\\\\n";
    }
    out << "\\end{tabular}\n\\end{center}\n";
}

// f, the Taylor polynomial and the tangent at a few points near a.
void accuracy_table(std::ostringstream& out, const Analysis& a) {
    std::ostringstream rows;
    int count = 0;
    for (const double offset : {-1.0, -0.5, -0.25, 0.25, 0.5, 1.0}) {
        const double x = a.point + offset;
        const double fx = evaluate(a.function, x);
        if (!std::isfinite(fx)) continue;
        const double taylor = polynomial_value(a.taylor, offset);
        rows << decimal_cell(x) << " & " << decimal_cell(fx) << " & " << decimal_cell(taylor) << " & " << error_cell(std::fabs(fx - taylor));
        if (a.tangent == TangentCase::Line) rows << " & " << error_cell(std::fabs(fx - (a.value + a.slope * offset)));
        rows << " \\\\\n";
        ++count;
    }
    if (count == 0) return;
    const bool line = a.tangent == TangentCase::Line;
    const std::size_t next = a.taylor.size();
    out << "\n\\section*{Accuracy near $x = " << shown(a.point) << "$}\n"
        << "By Taylor's theorem the error of the polynomial of order $" << next - 1 << "$ is $\\frac{f^{(" << next << ")}(\\xi)}{" << next
        << "!}(x - a)^{" << next << "}$ for some $\\xi$ between $a$ and $x$, so it shrinks like $|x - a|^{" << next
        << "}$ close to $a$. Some values:\n"
        << "\\begin{center}\n\\begin{tabular}{llll" << (line ? "l" : "") << "}\n"
        << "$x$ & $f(x)$ & Taylor polynomial & $|f - T|$" << (line ? " & $|f - \\text{tangent}|$" : "") << " \\\\ \\hline\n"
        << rows.str() << "\\end{tabular}\n\\end{center}\n";
}

}  // namespace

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

    out << "This article studies one function of $x$. It gives the derivatives up to order " << derivative_order
        << ", the Taylor polynomial of order " << static_cast<int>(a.taylor.size()) - 1 << " and the tangent line at $" << at
        << "$, how well they approximate the function, and a graph.\n\n";

    out << "\\section*{The function}\n\\fitformula{f(x) = " << to_tex(a.function) << "}\n";
    if (!same(a.simplified, a.function)) out << "which simplifies to\n\\fitformula{f(x) = " << to_tex(a.simplified) << "}\n";

    if (derivative_order > 0) {
        method(out, a.function);
        out << "\n\\section*{Derivatives}\n"
               "After simplification the derivatives are\n";
        const int shown_orders = std::min(derivative_order, static_cast<int>(a.derivatives.size()));
        bool too_long = false;
        for (int k = 0; k < shown_orders; ++k) {
            const Expr& d = a.derivatives[static_cast<std::size_t>(k)];
            if (node_count(d) > kMaxDerivativeNodes) {
                out << "The derivative of order " << k + 1 << " has " << node_count(d)
                    << " nodes in its expression tree, too many to print; higher orders are left out.\n";
                too_long = true;
                break;
            }
            out << "\\fitformula{" << derivative_tex(k + 1) << " = " << to_tex(d) << "}\n";
        }
        if (!too_long && shown_orders < derivative_order) out << "Higher derivatives are left out: " << a.omitted_reason << ".\n";
    }

    const int n = static_cast<int>(a.taylor.size()) - 1;
    out << "\n\\section*{Taylor expansion at $" << at << "$}\n";
    if (all_finite(a.taylor)) {
        const Expr shift = simplify(subtract(variable('x'), number(Number::approximate(a.point))));
        out << "The coefficients $f^{(k)}(a)/k!$ give, as $x \\to " << shown(a.point) << "$,\n"
            << "\\fitformula{f(x) = " << to_tex(taylor_polynomial(a.taylor, a.point)) << " + o\\left("
            << to_tex(simplify(power(shift, number(n)))) << "\\right)}\n";
        coefficient_table(out, a);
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

    if (all_finite(a.taylor)) accuracy_table(out, a);
    out << "\n" << plot(a) << "\n\\end{document}\n";
    return out.str();
}

std::filesystem::path write_article(const std::filesystem::path& folder, const std::string& text, std::string& error) {
    if (!make_folder(folder, error)) return {};
    const std::filesystem::path path = folder.empty() ? std::filesystem::path("main.tex") : folder / "main.tex";
    if (!write_file(path, text, error)) return {};
    return path;
}

}  // namespace calc
