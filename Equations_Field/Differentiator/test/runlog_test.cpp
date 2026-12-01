// The HTML log: levels, escaping, self-containment, tree pictures with and without Graphviz.

#include <stdlib.h>
#include <unistd.h>

#include <filesystem>
#include <fstream>
#include <sstream>
#include <string>

#include "analysis.hpp"
#include "check.hpp"
#include "parser.hpp"
#include "process.hpp"
#include "runlog.hpp"

using namespace calc;

namespace {

bool contains(const std::string& text, const std::string& part) { return text.find(part) != std::string::npos; }

std::size_t count(const std::string& text, const std::string& part) {
    std::size_t n = 0;
    for (std::size_t at = text.find(part); at != std::string::npos; at = text.find(part, at + part.size())) ++n;
    return n;
}

// The page of a run on `text` at `threshold`, without pictures unless `pictures` is given.
std::string log_of(const char* text, int threshold, TreePictures* pictures = nullptr, int derivatives = 2, int series = 4, double point = 0) {
    const ParseResult parsed = parse(text);
    RunLog log(threshold, pictures);
    log.start(text, parsed.expression, {derivatives, series, point});
    analyse(parsed.expression, derivatives, series, point, &log);
    return log.html();
}

// Opening and closing tags of the structural elements match.
bool structure_ok(const std::string& html) {
    for (const char* tag : {"section", "details", "div", "table", "ul", "ol", "figure", "p", "li", "tr"}) {
        if (count(html, std::string("<") + tag + ">") + count(html, std::string("<") + tag + " ") != count(html, std::string("</") + tag + ">"))
            return false;
    }
    return true;
}

std::string slurp(const std::filesystem::path& path) {
    std::ifstream file(path, std::ios::binary);
    std::stringstream content;
    content << file.rdbuf();
    return content.str();
}

}  // namespace

int main() {
    const char* const formula = "(x - 3)^2 * (7 - x) + x^2";

    // Levels: 5 shows only errors, 3 the results, 2 the stages, 1 the rules, 0 everything
    const std::string level5 = log_of(formula, 5), level3 = log_of(formula, 3), level2 = log_of(formula, 2), level1 = log_of(formula, 1),
                      level0 = log_of(formula, 0);
    CHECK(!contains(level5, "<section") && contains(level5, "Nothing to show"), "level 5: no sections");
    CHECK(contains(level3, "Derivative of order 2") && contains(level3, "<math") && !contains(level3, "Product rule") &&
              !contains(level3, "before simplification"),
          "level 3: the results, no rules and no stage details");
    CHECK(contains(level2, "before simplification") && contains(level2, "ms)") && !contains(level2, "Product rule"),
          "level 2: sizes and times, no rules");
    CHECK(contains(level1, "Product rule") && contains(level1, "Power rule (constant exponent)") && contains(level1, "Differentiation: ") &&
              contains(level1, "Simplification: ") && !contains(level1, "Constant rule"),
          "level 1: the derivative and simplification rules, not the trivial ones");
    CHECK(contains(level0, "Constant rule") && contains(level0, "Variable rule") && contains(level0, "class=\"parts\"") &&
              contains(level0, "Power series of every sub-expression"),
          "level 0: trivial rules, operands and the series of every sub-expression");
    CHECK(level0.size() > level1.size() && level1.size() > level2.size() && level2.size() > level3.size() && level3.size() > level5.size(),
          "a lower threshold gives a longer log (%zu > %zu > %zu > %zu > %zu)", level0.size(), level1.size(), level2.size(), level3.size(),
          level5.size());
    CHECK(structure_ok(level0) && structure_ok(level1) && structure_ok(level2) && structure_ok(level3) && structure_ok(level5),
          "opening and closing tags match at every level");

    // What the page contains
    CHECK(contains(level1, "<!DOCTYPE html>") && contains(level1, "<title>Differentiator log</title>") &&
              contains(level1, "name=\"viewport\"") && contains(level1, "prefers-color-scheme:dark"),
          "a complete page with viewport and dark mode");
    CHECK(!contains(level0, "<script") && !contains(level0, "<link") && !contains(level0, "@import") && !contains(level0, "url(") &&
              !contains(level0, "src=\"http") && !contains(level0, "href=\"http") && contains(level0, "default-src 'none'"),
          "self-contained: no scripts, no external resources, a restrictive content security policy");
    CHECK(contains(level1, "Taylor expansion") && contains(level2, "<table>") &&
              contains(level1, "Tangent") && contains(level1, "tangent is"),
          "Taylor coefficients and the tangent are in the log");
    CHECK(contains(level1, "&#x2212;") && contains(level1, "<mfrac>"), "formulas are MathML");

    // Points outside the domain give notes
    const std::string undefined = log_of("ln(x)", 4);
    CHECK(contains(undefined, "class=\"notes\"") && contains(undefined, "no Taylor expansion") && contains(undefined, "no tangent"),
          "ln(x) at 0: warnings about the series and the tangent");
    CHECK(!contains(log_of("x^2", 4), "class=\"notes\""), "x^2 at 0: no warnings (pictures are off)");

    // Escaping: input that looks like markup never reaches the page as markup
    {
        const std::string hostile = "<img src=x onerror=alert(1)>&\"'";
        RunLog log(0, nullptr);
        const ParseResult parsed = parse(hostile);
        log.parse_failed(hostile, *parsed.error);
        const std::string page = log.html();
        CHECK(!parsed.ok() && !contains(page, "<img") && contains(page, "&lt;img src=x onerror=alert(1)&gt;&amp;&quot;&#39;") &&
                  contains(page, "unexpected character") && contains(page, "class=\"error\""),
              "a hostile input is escaped in the error log");
    }
    {
        const std::string page = log_of("x + y", 0);                       // letters other than x are constants
        CHECK(contains(page, "<code>x + y</code>"), "the input is shown escaped in <code>");
    }

    // Tree pictures
    const auto folder = std::filesystem::temp_directory_path() / ("differentiator_log_" + std::to_string(getpid()));
    {
        TreePictures none(folder / "none", "log_assets", PictureFormat::None);
        const std::string page = log_of(formula, 1, &none);
        CHECK(contains(page, "<ul class=\"tree\">") && !contains(page, "<img") && !std::filesystem::exists(folder / "none"),
              "without pictures the trees are drawn as nested lists");
    }
    {
        const std::string saved = getenv("PATH") ? getenv("PATH") : "";
        setenv("PATH", "/nonexistent", 1);                                   // as if graphviz were not installed
        TreePictures missing(folder / "missing", "log_assets", PictureFormat::Png);
        const std::string page = log_of(formula, 1, &missing);
        setenv("PATH", saved.c_str(), 1);
        CHECK(contains(page, "<ul class=\"tree\">") && contains(page, "was not found") && contains(page, "class=\"notes\"") &&
                  !missing.available(),
              "without dot: text trees and one warning");
    }
    if (program_available("dot")) {
        TreePictures png(folder / "png", "log_assets", PictureFormat::Png);
        const std::string page = log_of(formula, 1, &png);
        const std::string file = slurp(folder / "png" / "tree_001.png");
        CHECK(contains(page, "<img src=\"data:image/png;base64,iVBORw0KGgo") && contains(page, "log_assets/tree_001.png") &&
                  file.rfind("\x89PNG", 0) == 0 && std::filesystem::exists(folder / "png" / "tree_001.dot"),
              "PNG pictures: embedded in the page, written to log_assets with their .dot source (%zu bytes)", file.size());
        const std::size_t pictures = count(page, "<img src=");
        CHECK(pictures >= 3 && !contains(page, "<ul class=\"tree\">"), "%zu pictures: the input, the simplified function and each derivative", pictures);

        TreePictures svg(folder / "svg", "log_assets", PictureFormat::Svg);
        const std::string svg_page = log_of(formula, 1, &svg);
        CHECK(contains(svg_page, "<img src=\"data:image/svg+xml;base64,") && slurp(folder / "svg" / "tree_001.svg").find("<svg") != std::string::npos,
              "SVG pictures");

        // an earlier run's pictures are replaced, not left behind
        { std::ofstream stale(folder / "png" / "tree_099.png"); stale << "old"; }
        TreePictures again(folder / "png", "log_assets", PictureFormat::Png);
        log_of("x^2", 1, &again);
        CHECK(!std::filesystem::exists(folder / "png" / "tree_099.png"), "pictures of an earlier run are removed");

        // a large tree is not drawn
        TreePictures small(folder / "limit", "log_assets", PictureFormat::Png);
        std::string big = "x";
        for (int i = 0; i < 100; ++i) big += "+x*" + std::to_string(i + 2);
        const std::string big_page = log_of(big.c_str(), 1, &small, 1, 2);
        CHECK(!contains(big_page, "tree_001") || count(big_page, "<img src=") < 3, "trees beyond the size limit are not drawn");
    } else {
        std::printf("      graphviz is not installed: picture checks skipped\n");
    }
    std::filesystem::remove_all(folder);

    // The size limits keep a huge stage readable
    {
        std::string poly = "x";
        for (int i = 2; i <= 300; ++i) poly += "+" + std::to_string(i) + "*x^" + std::to_string(i);
        const std::string page = log_of(poly.c_str(), 0, nullptr, 2, 3);
        CHECK(page.size() < (24u << 20) && structure_ok(page), "the log of a 300-term polynomial at level 0 stays below 24 MB (%zu bytes)", page.size());
    }

    return check::finish();
}
