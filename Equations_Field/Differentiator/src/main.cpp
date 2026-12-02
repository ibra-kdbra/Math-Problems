// differentiator: reads a formula in x, differentiates it symbolically, expands it in a Taylor
// series, finds the tangent at a point and writes the results as a LaTeX article, with an HTML log
// of every rule applied.

#include <cmath>
#include <cstdio>
#include <iostream>
#include <memory>
#include <string>
#include <vector>

#include "analysis.hpp"
#include "article.hpp"
#include "calculus.hpp"
#include "cli.hpp"
#include "input.hpp"
#include "output.hpp"
#include "parser.hpp"
#include "printer.hpp"
#include "process.hpp"
#include "runlog.hpp"
#include "stack.hpp"

namespace {

using calc::Analysis;
using calc::Expr;
using calc::Options;

const char* tangent_word(calc::TangentCase kind) {
    switch (kind) {
        case calc::TangentCase::Line: return "line";
        case calc::TangentCase::Vertical: return "vertical";
        case calc::TangentCase::UndefinedValue: return "undefined-value";
        case calc::TangentCase::UndefinedSlope: return "undefined-slope";
    }
    return "?";
}

// %.17g of a value, with -0 shown as 0 and every NaN as "nan".
std::string exact_text(double v) {
    if (std::isnan(v)) return "nan";
    char buffer[40];
    std::snprintf(buffer, sizeof buffer, "%.17g", v + 0.0);
    return buffer;
}

void print_results(const Analysis& a, int derivatives) {
    std::printf("f = %s\n", calc::to_text(a.function).c_str());
    std::printf("simplified = %s\n", calc::to_text(a.simplified).c_str());
    for (int k = 0; k < derivatives && k < static_cast<int>(a.derivatives.size()); ++k)
        std::printf("d%d = %s\n", k + 1, calc::to_text(a.derivatives[static_cast<std::size_t>(k)]).c_str());
    std::printf("taylor =");
    for (double c : a.taylor) std::printf(" %s", exact_text(c).c_str());
    std::printf("\nvalue = %s\nslope = %s\ntangent = %s\n", exact_text(a.value).c_str(), exact_text(a.slope).c_str(),
                tangent_word(a.tangent));
}

void print_summary(const Analysis& a, int derivatives) {
    std::printf("f(x) = %s\n", calc::to_text(a.simplified).c_str());
    for (int k = 0; k < derivatives && k < static_cast<int>(a.derivatives.size()); ++k) {
        const Expr& d = a.derivatives[static_cast<std::size_t>(k)];
        if (calc::node_count(d) > calc::kMaxDerivativeNodes) {
            std::printf("f^(%d)(x) has %zu nodes: too long to print, higher orders left out\n", k + 1, calc::node_count(d));
            break;
        }
        std::printf("f^(%d)(x) = %s\n", k + 1, calc::to_text(d).c_str());
    }
    if (static_cast<int>(a.derivatives.size()) < derivatives)
        std::printf("Derivatives of order %zu and higher left out: %s\n", a.derivatives.size() + 1, a.omitted_reason.c_str());
    const std::string point = calc::number_text(calc::Number::approximate(a.point));
    if (calc::all_finite(a.taylor))
        std::printf("Taylor polynomial at %s: %s\n", point.c_str(), calc::to_text(calc::taylor_polynomial(a.taylor, a.point)).c_str());
    else
        std::printf("No Taylor expansion of order %zu at %s\n", a.taylor.size() - 1, point.c_str());
    switch (a.tangent) {
        case calc::TangentCase::Line:
            std::printf("Tangent at %s: y = %s\n", point.c_str(), calc::to_text(calc::tangent_line(a.value, a.slope, a.point)).c_str());
            break;
        case calc::TangentCase::Vertical: std::printf("Tangent at %s: the vertical line x = %s\n", point.c_str(), point.c_str()); break;
        case calc::TangentCase::UndefinedValue: std::printf("f is not defined at %s: no tangent\n", point.c_str()); break;
        case calc::TangentCase::UndefinedSlope: std::printf("f'(%s) is not defined: no tangent\n", point.c_str()); break;
    }
}

// Where the log goes, or empty when there is none.
std::filesystem::path log_path(const Options& options) {
    if (!options.log_file.empty()) return options.log_file;
    if (!options.write_log || options.print) return {};
    return std::filesystem::path(options.folder) / "program_log.html";
}

void write_log(const calc::RunLog& log, const std::filesystem::path& path) {
    std::string error;
    if (!calc::make_folder(path.parent_path(), error) || !calc::write_file(path, log.html(), error)) {
        std::fprintf(stderr, "Error: %s\n", error.c_str());
        return;
    }
    std::printf("Wrote %s\n", path.string().c_str());
}

// Runs pdflatex on the article. Returns false when it ran and failed.
bool compile(const std::filesystem::path& tex, calc::RunLog* log) {
    const std::string folder = tex.parent_path().empty() ? "." : tex.parent_path().string();
    const calc::ProcessResult result = calc::run_program(
        "pdflatex", {"-interaction=nonstopmode", "-halt-on-error", "-no-shell-escape", "-output-directory=" + folder, calc::as_operand(tex.string())});
    if (!result.started) {
        std::printf("pdflatex was not found: compile the article with 'pdflatex %s'\n", tex.string().c_str());
        if (log != nullptr) log->note(calc::LogLevel::Warning, "pdflatex was not found, so the article was not compiled.");
        return true;
    }
    std::filesystem::path pdf = tex;
    pdf.replace_extension(".pdf");
    if (result.status != 0) {
        const std::string why = result.timed_out ? "pdflatex took too long" : "pdflatex failed (exit status " + std::to_string(result.status) + ")";
        std::filesystem::path logfile = tex;
        logfile.replace_extension(".log");
        std::fprintf(stderr, "Error: %s; see %s\n", why.c_str(), logfile.string().c_str());
        if (log != nullptr) log->note(calc::LogLevel::Error, why + ".");
        return false;
    }
    std::printf("Wrote %s\n", pdf.string().c_str());
    return true;
}

}  // namespace

namespace {

int run(const Options& options) {
    if (options.owls) {
        std::fputs(calc::owls().c_str(), stdout);
        if (!options.have_file && !options.have_expression) return 0;      // nothing else to do
    }

    std::string text = options.expression;
    if (!options.have_expression) {
        std::string error;
        const auto content = calc::read_file(options.file, error);
        if (!content) {
            std::fprintf(stderr, "Error: %s\n", error.c_str());
            return 1;
        }
        const auto line = calc::first_expression(*content);
        if (!line) {
            std::fprintf(stderr, "Error: %s contains no expression\n", options.file.c_str());
            return 1;
        }
        text = *line;
    }

    const std::filesystem::path log_file = log_path(options);
    std::unique_ptr<calc::TreePictures> pictures;
    std::unique_ptr<calc::RunLog> log;
    if (!log_file.empty()) {
        const std::filesystem::path base = log_file.has_parent_path() ? log_file.parent_path() : std::filesystem::path(".");
        pictures = std::make_unique<calc::TreePictures>(base / "log_assets", "log_assets", options.trees);
        log = std::make_unique<calc::RunLog>(options.log_threshold, pictures.get());
    }

    const calc::ParseResult parsed = calc::parse(text);
    if (!parsed.ok()) {
        std::fputs(calc::describe(*parsed.error, text).c_str(), stderr);
        if (log) {
            log->parse_failed(text, *parsed.error);
            write_log(*log, log_file);
        }
        return 1;
    }

    if (!options.dot.empty()) {
        std::string error;
        if (!calc::write_file(options.dot, calc::to_dot(parsed.expression), error)) {
            std::fprintf(stderr, "Error: %s\n", error.c_str());
            return 1;
        }
    }

    if (log) log->start(text, parsed.expression, {options.derivatives, options.series, options.point});
    const Analysis analysis = calc::analyse(parsed.expression, options.derivatives, options.series, options.point, log.get());
    if (options.print) {
        print_results(analysis, options.derivatives);
        if (log) write_log(*log, log_file);
        return 0;
    }
    print_summary(analysis, options.derivatives);

    if (pictures && options.trees != calc::PictureFormat::None && options.log_threshold <= static_cast<int>(calc::LogLevel::Rule) &&
        !pictures->available())
        std::printf("Note: %s\n", pictures->problem().c_str());

    int status = 0;
    std::string error;
    const auto path = calc::write_article(options.folder, calc::article_tex(analysis, options.derivatives), error);
    if (path.empty()) {
        std::fprintf(stderr, "Error: %s\n", error.c_str());
        if (log) log->note(calc::LogLevel::Error, error);
        status = 1;
    } else {
        std::printf("Wrote %s\n", path.string().c_str());
        if (options.pdf && !compile(path, log.get())) status = 1;
    }
    if (log) write_log(*log, log_file);
    return status;
}

}  // namespace

int main(int argc, char** argv) {
    const calc::CommandLine command = calc::parse_command_line(std::vector<std::string>(argv + 1, argv + argc));
    if (command.exit_status) {
        (*command.exit_status == 0 ? std::cout : std::cerr) << command.output;
        return *command.exit_status;
    }
    int status = 0;
    calc::run_with_large_stack([&] { status = run(command.options); });
    return status;
}
