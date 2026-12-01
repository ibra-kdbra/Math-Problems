// differentiator: reads a formula in x, differentiates it symbolically, expands it in a Taylor
// series, finds the tangent at a point and writes the results as a LaTeX article.

#include <fcntl.h>
#include <spawn.h>
#include <sys/wait.h>
#include <unistd.h>

#include <cerrno>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <iostream>
#include <string>
#include <string_view>
#include <vector>

#include "article.hpp"
#include "calculus.hpp"
#include "input.hpp"
#include "parser.hpp"
#include "printer.hpp"

extern char** environ;

namespace {

constexpr const char* kUsage =
    "usage: differentiator [options] [FILE]\n"
    "\n"
    "Reads the expression on the first line of FILE (default simple.math) that is neither blank nor\n"
    "a # comment, differentiates it with respect to x and writes main.tex.\n"
    "\n"
    "  -D<n>       highest order of the derivatives in the article (default 2)\n"
    "  -S<n>       order of the Taylor expansion, 0 to 20 (default 5)\n"
    "  -P<x>       point of the Taylor expansion and of the tangent (default 0)\n"
    "  -e EXPR     use EXPR instead of reading a file\n"
    "  -o DIR      write main.tex (and main.pdf) into DIR (default: the current folder)\n"
    "  --no-pdf    do not run pdflatex on the article\n"
    "  --print     print the results as text instead of writing the article\n"
    "  --dot FILE  also write the expression tree as a Graphviz graph\n"
    "  -h, --help  show this help\n"
    "\n"
    "A value may follow its flag directly (-D3) or as the next argument (-D 3).\n";

struct Options {
    std::string file = "simple.math";
    std::string expression;
    bool have_expression = false;
    int derivatives = 2;
    int series = 5;
    double point = 0;
    std::string folder;
    bool pdf = true;
    bool print = false;
    std::string dot;
};

[[noreturn]] void usage_error(const std::string& message) {
    std::cerr << "differentiator: " << message << "\n\n" << kUsage;
    std::exit(2);
}

long parse_integer(const std::string& text, const char* flag, long low, long high) {
    char* end = nullptr;
    errno = 0;
    const long value = std::strtol(text.c_str(), &end, 10);
    if (text.empty() || *end != '\0' || errno != 0 || value < low || value > high)
        usage_error(std::string(flag) + " needs a whole number from " + std::to_string(low) + " to " + std::to_string(high) +
                    ", not '" + text + "'");
    return value;
}

double parse_real(const std::string& text, const char* flag) {
    char* end = nullptr;
    const double value = std::strtod(text.c_str(), &end);
    if (text.empty() || *end != '\0' || !std::isfinite(value)) usage_error(std::string(flag) + " needs a number, not '" + text + "'");
    return value;
}

Options parse_options(int argc, char** argv) {
    Options options;
    std::vector<std::string> args(argv + 1, argv + argc);
    bool have_file = false;
    for (std::size_t i = 0; i < args.size(); ++i) {
        const std::string& arg = args[i];
        // value of a short flag: glued ("-D3") or the next argument ("-D 3")
        auto value = [&](const char* flag) -> std::string {
            if (arg.size() > 2) return arg.substr(2);
            if (i + 1 >= args.size()) usage_error(std::string(flag) + " needs a value");
            return args[++i];
        };
        if (arg == "-h" || arg == "--help") {
            std::cout << kUsage;
            std::exit(0);
        } else if (arg == "--no-pdf") {
            options.pdf = false;
        } else if (arg == "--print") {
            options.print = true;
        } else if (arg == "--dot") {
            if (i + 1 >= args.size()) usage_error("--dot needs a file name");
            options.dot = args[++i];
        } else if (arg.rfind("-D", 0) == 0) {
            options.derivatives = static_cast<int>(parse_integer(value("-D"), "-D", 0, 20));
        } else if (arg.rfind("-S", 0) == 0) {
            options.series = static_cast<int>(parse_integer(value("-S"), "-S", 0, calc::kMaxSeriesOrder));
        } else if (arg.rfind("-P", 0) == 0) {
            options.point = parse_real(value("-P"), "-P");
        } else if (arg.rfind("-e", 0) == 0) {
            options.expression = value("-e");
            options.have_expression = true;
        } else if (arg.rfind("-o", 0) == 0) {
            options.folder = value("-o");
        } else if (arg.size() > 1 && arg[0] == '-') {
            usage_error("unknown option '" + arg + "'");
        } else {
            if (have_file) usage_error("only one input file, please");
            options.file = arg;
            have_file = true;
        }
    }
    if (have_file && options.have_expression) usage_error("give either -e or a file, not both");
    return options;
}

// Runs pdflatex on the article without a shell. Returns its exit status, or -1 when it could not
// be started (not installed).
int run_pdflatex(const std::filesystem::path& tex) {
    const std::string folder = tex.parent_path().empty() ? "." : tex.parent_path().string();
    const std::string output = "-output-directory=" + folder;
    const std::string file = tex.string();
    std::vector<char*> argv = {const_cast<char*>("pdflatex"), const_cast<char*>("-interaction=nonstopmode"),
                               const_cast<char*>("-halt-on-error"), const_cast<char*>(output.c_str()),
                               const_cast<char*>(file.c_str()), nullptr};
    posix_spawn_file_actions_t actions;
    posix_spawn_file_actions_init(&actions);
    posix_spawn_file_actions_addopen(&actions, STDIN_FILENO, "/dev/null", O_RDONLY, 0);
    posix_spawn_file_actions_addopen(&actions, STDOUT_FILENO, "/dev/null", O_WRONLY, 0);
    posix_spawn_file_actions_addopen(&actions, STDERR_FILENO, "/dev/null", O_WRONLY, 0);
    pid_t pid = 0;
    const int spawned = posix_spawnp(&pid, "pdflatex", &actions, nullptr, argv.data(), environ);
    posix_spawn_file_actions_destroy(&actions);
    if (spawned != 0) return -1;
    int status = 0;
    while (waitpid(pid, &status, 0) < 0) {
        if (errno != EINTR) return -1;
    }
    return WIFEXITED(status) ? WEXITSTATUS(status) : 128;
}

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

void print_results(const calc::Analysis& a, int derivatives) {
    std::printf("f = %s\n", calc::to_text(a.function).c_str());
    std::printf("simplified = %s\n", calc::to_text(a.simplified).c_str());
    for (int k = 0; k < derivatives && k < static_cast<int>(a.derivatives.size()); ++k)
        std::printf("d%d = %s\n", k + 1, calc::to_text(a.derivatives[static_cast<std::size_t>(k)]).c_str());
    std::printf("taylor =");
    for (double c : a.taylor) std::printf(" %s", exact_text(c).c_str());
    std::printf("\nvalue = %s\nslope = %s\ntangent = %s\n", exact_text(a.value).c_str(), exact_text(a.slope).c_str(),
                tangent_word(a.tangent));
}

void print_summary(const calc::Analysis& a, int derivatives) {
    std::printf("f(x) = %s\n", calc::to_text(a.simplified).c_str());
    for (int k = 0; k < derivatives && k < static_cast<int>(a.derivatives.size()); ++k) {
        const calc::Expr& d = a.derivatives[static_cast<std::size_t>(k)];
        if (calc::node_count(d) > calc::kMaxDerivativeNodes) {
            std::printf("f^(%d)(x) has %zu nodes: too long to print, higher orders left out\n", k + 1, calc::node_count(d));
            break;
        }
        std::printf("f^(%d)(x) = %s\n", k + 1, calc::to_text(d).c_str());
    }
    if (static_cast<int>(a.derivatives.size()) < derivatives)
        std::printf("Derivatives of order %zu and higher left out: they grow too large\n", a.derivatives.size() + 1);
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

}  // namespace

int main(int argc, char** argv) {
    const Options options = parse_options(argc, argv);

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

    const calc::ParseResult parsed = calc::parse(text);
    if (!parsed.ok()) {
        std::fputs(calc::describe(*parsed.error, text).c_str(), stderr);
        return 1;
    }

    if (!options.dot.empty()) {
        std::ofstream dot(options.dot);
        dot << calc::to_dot(parsed.expression);
        if (!dot) {
            std::fprintf(stderr, "Error: cannot write %s\n", options.dot.c_str());
            return 1;
        }
    }

    const calc::Analysis analysis = calc::analyse(parsed.expression, options.derivatives, options.series, options.point);
    if (options.print) {
        print_results(analysis, options.derivatives);
        return 0;
    }
    print_summary(analysis, options.derivatives);

    std::string error;
    const auto path = calc::write_article(options.folder, calc::article_tex(analysis, options.derivatives), error);
    if (path.empty()) {
        std::fprintf(stderr, "Error: %s\n", error.c_str());
        return 1;
    }
    std::printf("Wrote %s\n", path.string().c_str());
    if (!options.pdf) return 0;
    const int status = run_pdflatex(path);
    if (status < 0) {
        std::printf("pdflatex was not found: compile the article with 'pdflatex %s'\n", path.string().c_str());
        return 0;
    }
    std::filesystem::path pdf = path;
    pdf.replace_extension(".pdf");
    if (status != 0) {
        std::fprintf(stderr, "Error: pdflatex failed (exit status %d); see %s\n", status,
                     std::filesystem::path(path).replace_extension(".log").string().c_str());
        return 1;
    }
    std::printf("Wrote %s\n", pdf.string().c_str());
    return 0;
}
