#include "cli.hpp"

#include <cerrno>
#include <cmath>
#include <cstdlib>

#include "limits.hpp"
#include "runlog.hpp"
#include "series.hpp"

namespace calc {

namespace {

constexpr const char* kUsage =
    "usage: differentiator [options] [FILE]\n"
    "\n"
    "Differentiates the expression in FILE with respect to x, expands it in a Taylor series, finds the\n"
    "tangent at a point and writes a LaTeX article (main.tex, compiled to main.pdf when pdflatex is\n"
    "installed) and an HTML log of every rule applied (program_log.html).\n"
    "\n"
    "FILE holds the expression on its first line that is neither blank nor a # comment (default\n"
    "simple.math); FILE can be - for standard input.\n"
    "\n"
    "  -D<n>          highest order of the derivatives in the article, 0 to 20 (default 2)\n"
    "  -S<n>          order of the Taylor expansion, 0 to 20 (default 5)\n"
    "  -P<x>          point of the Taylor expansion and of the tangent (default 0)\n"
    "  -I<n>          log threshold: 0 logs everything, 5 only errors (default 1)\n"
    "                   0 trace   every rule at every node, trees of the intermediate results\n"
    "                   1 rules   each derivative and simplification rule, tree pictures\n"
    "                   2 stages  sizes, times and results of each stage\n"
    "                   3 info    the input, the settings and the final results\n"
    "                   4 warnings, 5 errors\n"
    "  -O, --owl      print ten owls\n"
    "  -e EXPR        use EXPR instead of reading a file\n"
    "  -o DIR         write all files into DIR (created if needed; default: the current folder)\n"
    "  --no-pdf       do not run pdflatex on the article\n"
    "  --print        print f, its derivatives, the Taylor coefficients and the tangent as text\n"
    "                 instead of writing the article and the log\n"
    "  --dot FILE     also write the expression tree as a Graphviz graph\n"
    "  --log FILE     write the HTML log to FILE (default DIR/program_log.html)\n"
    "  --no-log       do not write the log\n"
    "  --trees FMT    tree pictures in the log, drawn by Graphviz: png (default), svg or none\n"
    "  -h, --help     show this help\n"
    "\n"
    "A value may follow its flag directly (-D3) or as the next argument (-D 3).\n"
    "\n"
    "Input: numbers (2, 0.5, 1e-3), x, other letters as constants, pi, e, + - * / ^ and the\n"
    "functions sin cos tan asin acos atan sinh cosh tanh exp ln sqrt written as sin(...). ^ is right\n"
    "associative and -x^2 means -(x^2); there is no implicit multiplication (write 2*x).\n"
    "\n"
    "Examples:\n"
    "  differentiator simple.math                  article and log for the formula in simple.math\n"
    "  differentiator -e 'sin(x)/x' -P1 -S7        Taylor polynomial of order 7 around x = 1\n"
    "  differentiator -e 'x^x' -D3 -I0 -o out      a log with every rule, in the folder out\n"
    "  differentiator -e 'atan(x)' --print         the results as plain text\n"
    "  echo 'exp(-x^2)' | differentiator -        read the formula from standard input\n"
    "\n"
    "Exit status: 0 on success, 1 for an unreadable file, a syntax error or a failed pdflatex run,\n"
    "2 for a wrong option.\n";

std::string mistake(const std::string& message) { return "differentiator: " + message + "\n\n" + kUsage; }

struct Reader {
    const std::vector<std::string>& args;
    std::size_t i = 0;
    CommandLine& result;

    void fail(const std::string& message) {
        result.exit_status = 2;
        result.output = mistake(message);
    }

    // The value of a short flag: glued ("-D3") or the next argument ("-D 3").
    std::optional<std::string> value(const std::string& flag) {
        const std::string& arg = args[i];
        if (arg.size() > 2) return arg.substr(2);
        if (i + 1 >= args.size()) {
            fail(flag + " needs a value");
            return std::nullopt;
        }
        return args[++i];
    }

    std::optional<int> integer(const std::string& flag, int low, int high) {
        const auto text = value(flag);
        if (!text) return std::nullopt;
        char* end = nullptr;
        errno = 0;
        const long number = std::strtol(text->c_str(), &end, 10);
        if (text->empty() || *end != '\0' || errno != 0 || number < low || number > high) {
            fail(flag + " needs a whole number from " + std::to_string(low) + " to " + std::to_string(high) + ", not '" + *text + "'");
            return std::nullopt;
        }
        return static_cast<int>(number);
    }

    // The argument of a long flag: "--dot=FILE" or the next argument.
    std::optional<std::string> long_value(const std::string& flag, const std::string& inline_value, bool has_inline) {
        if (has_inline) return inline_value;
        if (i + 1 >= args.size()) {
            fail(flag + " needs a value");
            return std::nullopt;
        }
        return args[++i];
    }
};

}  // namespace

const char* usage_text() { return kUsage; }

std::string owls() {
    static const char* const rows[] = {" ,_, ", "(O,O)", "/(_)\\", " \" \" "};
    std::string out;
    for (const char* row : rows) {
        for (int i = 0; i < 10; ++i) out += std::string(i == 0 ? "" : "  ") + row;
        out += '\n';
    }
    return out;
}

CommandLine parse_command_line(const std::vector<std::string>& args) {
    CommandLine result;
    Options& options = result.options;
    Reader reader{args, 0, result};
    for (; reader.i < args.size() && !result.exit_status; ++reader.i) {
        const std::string& arg = args[reader.i];
        std::string name = arg, inline_value;
        bool has_inline = false;
        if (arg.rfind("--", 0) == 0) {
            const auto equals = arg.find('=');
            if (equals != std::string::npos) {
                name = arg.substr(0, equals);
                inline_value = arg.substr(equals + 1);
                has_inline = true;
            }
        }
        if (name == "-h" || name == "--help") {
            result.exit_status = 0;
            result.output = kUsage;
        } else if (name == "-O" || name == "--owl") {
            options.owls = true;
        } else if (name == "--no-pdf") {
            options.pdf = false;
        } else if (name == "--print") {
            options.print = true;
        } else if (name == "--no-log") {
            options.write_log = false;
        } else if (name == "--dot") {
            if (const auto v = reader.long_value(name, inline_value, has_inline)) options.dot = *v;
        } else if (name == "--log") {
            if (const auto v = reader.long_value(name, inline_value, has_inline)) options.log_file = *v;
        } else if (name == "--trees") {
            if (const auto v = reader.long_value(name, inline_value, has_inline)) {
                if (const auto format = picture_format_by_name(*v)) options.trees = *format;
                else reader.fail("--trees needs png, svg or none, not '" + *v + "'");
            }
        } else if (arg.rfind("-D", 0) == 0) {
            if (const auto v = reader.integer("-D", 0, kMaxSeriesOrder)) options.derivatives = *v;
        } else if (arg.rfind("-S", 0) == 0) {
            if (const auto v = reader.integer("-S", 0, kMaxSeriesOrder)) options.series = *v;
        } else if (arg.rfind("-I", 0) == 0) {
            if (const auto v = reader.integer("-I", 0, kMaxLogThreshold)) options.log_threshold = *v;
        } else if (arg.rfind("-P", 0) == 0) {
            if (const auto text = reader.value("-P")) {
                char* end = nullptr;
                const double v = std::strtod(text->c_str(), &end);
                if (text->empty() || *end != '\0' || !std::isfinite(v)) reader.fail("-P needs a number, not '" + *text + "'");
                else options.point = v;
            }
        } else if (arg.rfind("-e", 0) == 0) {
            if (const auto v = reader.value("-e")) {
                options.expression = *v;
                options.have_expression = true;
            }
        } else if (arg.rfind("-o", 0) == 0) {
            if (const auto v = reader.value("-o")) options.folder = *v;
        } else if (arg.size() > 1 && arg[0] == '-') {
            reader.fail("unknown option '" + arg + "'");
        } else if (options.have_file) {
            reader.fail("only one input file, please");
        } else {
            options.file = arg;
            options.have_file = true;
        }
    }
    if (!result.exit_status && options.have_file && options.have_expression) result.output = mistake("give either -e or a file, not both"), result.exit_status = 2;
    return result;
}

}  // namespace calc
