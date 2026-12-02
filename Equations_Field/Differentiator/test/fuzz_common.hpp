// The pipeline both fuzzers drive: parse the text and, when it is an expression, print it every way,
// differentiate it, expand it and write the log and the article. Checks the invariants that must
// hold for any input; sanitizers watch everything else.

#pragma once

#include <cmath>
#include <cstddef>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <string_view>

#include "analysis.hpp"
#include "article.hpp"
#include "mathml.hpp"
#include "parser.hpp"
#include "printer.hpp"
#include "runlog.hpp"
#include "stack.hpp"

namespace fuzz {

inline void fail(const char* what, std::string_view text) {
    std::fprintf(stderr, "fuzz check failed: %s\ninput (%zu bytes): %.*s\n", what, text.size(), static_cast<int>(text.size()), text.data());
    std::abort();
}

inline void exercise_expression(const calc::Expr& e, std::string_view text) {
    const std::string printed = calc::to_text(e);
    const calc::ParseResult again = calc::parse(printed);
    if (!again.ok()) fail("the text form of a parsed expression does not parse", text);
    // The text form means the same: equal values wherever both are ordinary numbers.
    for (const double x : {0.7, -1.3}) {
        const double u = calc::evaluate(e, x), v = calc::evaluate(again.expression, x);
        if (std::isfinite(u) && std::isfinite(v) && std::fabs(u) < 1e100 && std::fabs(u - v) > 1e-6 * std::fmax(1.0, std::fabs(u)) &&
            std::fabs(u - v) > 1e-6 * std::fmax(1.0, std::fabs(v)))
            fail("the text form has another value", text);
    }
    (void)calc::to_tex(e);
    (void)calc::to_dot(e);
    (void)calc::to_mathml(e);

    calc::RunLog log(0, nullptr);
    log.start(std::string(text), e, {2, 5, 0.5});
    const calc::Analysis analysis = calc::analyse(e, 2, 5, 0.5, &log);
    const std::string page = log.html();
    if (page.find("<script") != std::string::npos) fail("a script element in the log", text);
    const std::string article = calc::article_tex(analysis, 2);
    if (article.rfind("\\documentclass", 0) != 0 || article.find("\\end{document}") == std::string::npos) fail("incomplete article", text);
}

// One input. Deep trees run on a large stack, as in the program.
inline void exercise(std::string_view text) {
    const calc::ParseResult parsed = calc::parse(text);
    if (!parsed.ok()) {
        if (!parsed.error || parsed.error->column < 1 || parsed.error->column > text.size() + 1) fail("error column out of range", text);
        (void)calc::describe(*parsed.error, text);
        calc::RunLog log(1, nullptr);
        log.parse_failed(std::string(text), *parsed.error);
        (void)log.html();
        return;
    }
    if (parsed.expression->depth > 100)
        calc::run_with_large_stack([&] { exercise_expression(parsed.expression, text); });
    else
        exercise_expression(parsed.expression, text);
}

}  // namespace fuzz
