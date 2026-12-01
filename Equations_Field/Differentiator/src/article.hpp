// The analysis of one function (derivatives, Taylor expansion, tangent line) and the LaTeX article
// that presents it.

#pragma once

#include <filesystem>
#include <string>
#include <vector>

#include "expression.hpp"
#include "analysis.hpp"

namespace calc {

// The whole LaTeX document (article class, amsmath and pgfplots).
std::string article_tex(const Analysis& analysis, int derivative_order);

// Writes `text` to folder/main.tex, creating the folder when needed. Returns the path written,
// or an empty path with `error` set.
std::filesystem::path write_article(const std::filesystem::path& folder, const std::string& text, std::string& error);

}  // namespace calc
