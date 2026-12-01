// The analysis of one function (derivatives, Taylor expansion, tangent line) and the LaTeX article
// that presents it.

#pragma once

#include <filesystem>
#include <string>
#include <vector>

#include "expression.hpp"
#include "series.hpp"

namespace calc {

// Derivatives grow quickly with the order (each product or quotient rule roughly doubles the size).
// Once one has more nodes than this, the higher ones are not computed or printed.
inline constexpr std::size_t kMaxDerivativeNodes = 4000;

struct Analysis {
    Expr function;                       // as typed (not simplified)
    Expr simplified;
    std::vector<Expr> derivatives;       // f', f'', ... simplified; may stop before the order asked for
    double point = 0;
    std::vector<double> taylor;          // c_0 .. c_n at `point`
    double value = 0, slope = 0;         // f(point) and f'(point)
    TangentCase tangent = TangentCase::Line;
};

// Derivatives up to `derivative_order` (at least 1 is computed for the tangent; see
// kMaxDerivativeNodes), the Taylor coefficients up to `series_order` and the tangent at `point`.
Analysis analyse(const Expr& f, int derivative_order, int series_order, double point);

// The Taylor polynomial sum c_k (x - a)^k as an expression (zero terms left out).
Expr taylor_polynomial(const std::vector<double>& coefficients, double point);

// The tangent y = f'(a)(x - a) + f(a) multiplied out, for TangentCase::Line.
Expr tangent_line(double value, double slope, double point);

// The whole LaTeX document (article class, amsmath and pgfplots).
std::string article_tex(const Analysis& analysis, int derivative_order);

// Writes `text` to folder/main.tex, creating the folder when needed. Returns the path written,
// or an empty path with `error` set.
std::filesystem::path write_article(const std::filesystem::path& folder, const std::string& text, std::string& error);

}  // namespace calc
