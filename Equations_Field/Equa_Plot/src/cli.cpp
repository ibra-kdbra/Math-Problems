// Equa Plot: command line, formula files and the --eval mode.
// SPDX-License-Identifier: MIT
#include "cli.hpp"
#include "number.hpp"

#include <algorithm>
#include <charconv>
#include <cmath>
#include <cstdio>
#include <fstream>
#include <iostream>
#include <sstream>

namespace equaplot {
namespace {

constexpr std::size_t kMaxFileBytes = 64 * 1024;
constexpr double kMaxCoordinate = 1e15;

std::optional<double> parse_number(const std::string& text) {
    double value = 0.0;
    const char* first = text.data();
    const char* last = first + text.size();
    if (first != last && *first == '+') ++first;
    const auto [end, ec] = parse_double(first, last, value);
    if (ec != std::errc() || end != last || !std::isfinite(value)) return std::nullopt;
    return value;
}

bool parse_size(const std::string& text, int* width, int* height) {
    const std::size_t x = text.find_first_of("xX");
    if (x == std::string::npos) return false;
    const auto w = parse_number(text.substr(0, x));
    const auto h = parse_number(text.substr(x + 1));
    if (!w || !h || *w != std::floor(*w) || *h != std::floor(*h)) return false;
    if (*w < 160 || *w > 8192 || *h < 120 || *h > 8192) return false;
    *width = static_cast<int>(*w);
    *height = static_cast<int>(*h);
    return true;
}

}  // namespace

const char* version_string() { return "Equa Plot 2.1.0"; }

std::string usage() {
    return "Usage: equa_plot [options] [formula ...]\n"
           "\n"
           "Plots functions of x. Without formulas it starts with sin(x)/x and tan(x).\n"
           "\n"
           "Options:\n"
           "  -h, --help                 show this help and exit\n"
           "      --version              show the version and exit\n"
           "      --file FILE            read formulas from FILE (one per line, '#' starts a comment)\n"
           "  -p, --param NAME=VALUE     define a parameter that formulas can use (up to 8; slider in the window)\n"
           "      --view X0 X1 Y0 Y1     visible range at start (default -10 10 -4 4)\n"
           "      --derivative           start with the derivative overlays on\n"
           "      --light                light colour theme\n"
           "      --show-help            open the help window at start\n"
           "      --size WxH             window size (default 1280x800)\n"
           "      --screenshot FILE.png  draw one image, save it as FILE.png and exit\n"
           "      --eval FORMULA [X ...] print the value of FORMULA at each X and exit (no window)\n"
           "      --                     the rest are formulas, even if they start with '-'\n"
           "\n"
           "Up to 8 formulas. Examples:\n"
           "  equa_plot \"sin(x)/x\" \"tan(x)\"\n"
           "  equa_plot -p a=2 -p b=0.5 \"a*sin(b*x)\"\n"
           "  equa_plot \"x < 0 ? -x : x^2\" --view -3 3 -1 5\n"
           "  equa_plot \"s := 0; for (k := 1; k <= 9; k += 2) s += sin(k*x)/k; s\"\n"
           "  equa_plot --eval \"sum(1, 2, x)\" 0 0.5 10\n"
           "\n"
           "Keys in the window: F1 help, Ctrl+S save a PNG, Ctrl+E export the points as CSV,\n"
           "F fit the view to the curves, R reset the view, Ctrl+N new function.\n";
}

std::optional<Parameter> parse_parameter(const std::string& text, std::string* error) {
    auto fail = [&](const std::string& what) -> std::optional<Parameter> {
        if (error != nullptr) *error = what;
        return std::nullopt;
    };
    const std::size_t eq = text.find('=');
    if (eq == std::string::npos) return fail("a parameter is written NAME=VALUE, not '" + text + "'");
    const std::string name = text.substr(0, eq);
    if (const std::string problem = parameter_name_problem(name); !problem.empty())
        return fail("bad parameter name '" + name + "': " + problem);
    const auto value = parse_number(text.substr(eq + 1));
    if (!value) return fail("the value of parameter " + name + " must be a finite number, not '" + text.substr(eq + 1) + "'");
    return Parameter{name, *value};
}

std::optional<std::vector<std::string>> load_formula_file(const std::string& path, std::string* error) {
    auto fail = [&](const std::string& what) -> std::optional<std::vector<std::string>> {
        if (error != nullptr) *error = what;
        return std::nullopt;
    };
    std::ifstream file(path, std::ios::binary);
    if (!file) return fail("cannot open " + path);
    std::string content(kMaxFileBytes + 1, '\0');
    file.read(content.data(), static_cast<std::streamsize>(content.size()));
    content.resize(static_cast<std::size_t>(file.gcount()));
    if (content.size() > kMaxFileBytes) return fail(path + " is larger than 64 KiB");
    if (content.find('\0') != std::string::npos) return fail(path + " is not a text file");

    std::vector<std::string> formulas;
    std::istringstream lines(content);
    std::string line;
    while (std::getline(lines, line)) {
        if (!line.empty() && line.back() == '\r') line.pop_back();
        const std::size_t first = line.find_first_not_of(" \t");
        if (first == std::string::npos || line[first] == '#') continue;
        line.erase(line.find_last_not_of(" \t") + 1);
        if (line.size() > kMaxFormulaLength) return fail("a formula in " + path + " is longer than the limit");
        if (formulas.size() >= kMaxFunctions) return fail(path + " has more than " + std::to_string(kMaxFunctions) + " formulas");
        formulas.push_back(line.substr(first));
    }
    return formulas;
}

ParseResult parse_arguments(const std::vector<std::string>& args) {
    ParseResult result;
    Options& o = result.options;
    auto fail = [&](const std::string& what) {
        result.error = what;
        return result;
    };
    auto add_formula = [&](const std::string& text) {
        if (o.formulas.size() >= kMaxFunctions) return false;
        o.formulas.push_back(text);
        return true;
    };
    const std::string too_many = "at most " + std::to_string(kMaxFunctions) + " formulas are allowed";

    for (std::size_t i = 0; i < args.size(); ++i) {
        const std::string& a = args[i];
        auto need = [&](std::size_t count) { return i + count < args.size(); };
        if (a == "-h" || a == "--help") {
            o.help = true;
        } else if (a == "--version") {
            o.version = true;
        } else if (a == "--derivative") {
            o.derivative = true;
        } else if (a == "--light") {
            o.light_theme = true;
        } else if (a == "--show-help") {
            o.open_help = true;
        } else if (a == "--file") {
            if (!need(1)) return fail("--file needs a file name");
            std::string error;
            const auto formulas = load_formula_file(args[++i], &error);
            if (!formulas) return fail(error);
            for (const std::string& f : *formulas)
                if (!add_formula(f)) return fail(too_many);
        } else if (a == "-p" || a == "--param") {
            if (!need(1)) return fail(a + " needs NAME=VALUE");
            std::string error;
            const auto p = parse_parameter(args[++i], &error);
            if (!p) return fail(error);
            if (o.parameters.size() >= kMaxParameters) return fail("at most " + std::to_string(kMaxParameters) + " parameters are allowed");
            for (const Parameter& q : o.parameters)
                if (q.name == p->name) return fail("parameter " + p->name + " is given twice");
            o.parameters.push_back(*p);
        } else if (a == "--view") {
            if (!need(4)) return fail("--view needs four numbers: X0 X1 Y0 Y1");
            std::array<double, 4> v{};
            for (std::size_t k = 0; k < 4; ++k) {
                const auto n = parse_number(args[i + 1 + k]);
                if (!n) return fail("--view: '" + args[i + 1 + k] + "' is not a number");
                if (std::fabs(*n) > kMaxCoordinate) return fail("--view: " + args[i + 1 + k] + " is out of range (limit 1e15)");
                v[k] = *n;
            }
            i += 4;
            if (!(v[0] < v[1]) || !(v[2] < v[3])) return fail("--view needs X0 < X1 and Y0 < Y1");
            o.view = v;
        } else if (a == "--size") {
            if (!need(1)) return fail("--size needs WIDTHxHEIGHT");
            if (!parse_size(args[++i], &o.width, &o.height)) return fail("--size must look like 1280x800 (160 to 8192 wide, 120 to 8192 high)");
        } else if (a == "--screenshot") {
            if (!need(1)) return fail("--screenshot needs a file name");
            o.screenshot = args[++i];
            if (o.screenshot->empty()) return fail("--screenshot needs a file name");
        } else if (a == "--eval") {
            if (!need(1)) return fail("--eval needs a formula");
            o.eval_formula = args[++i];
            while (i + 1 < args.size()) {
                const auto n = parse_number(args[i + 1]);
                if (!n) break;
                o.eval_points.push_back(*n);
                ++i;
            }
            if (o.eval_points.empty()) o.eval_points.push_back(0.0);
            if (o.eval_points.size() > 100000) return fail("--eval accepts at most 100000 values");
        } else if (a == "--") {
            for (++i; i < args.size(); ++i)
                if (!add_formula(args[i])) return fail(too_many);
        } else if (a.rfind("--", 0) == 0) {
            return fail("unknown option " + a + " (try --help)");
        } else if (!add_formula(a)) {
            return fail(too_many);
        }
    }
    return result;
}

SourcePosition locate(const std::string& text, std::size_t offset) {
    SourcePosition p;
    offset = std::min(offset, text.size());
    std::size_t line_start = 0;
    for (std::size_t i = 0; i < offset; ++i) {
        if (text[i] == '\n') {
            ++p.line;
            line_start = i + 1;
        }
    }
    p.column = offset - line_start + 1;
    const std::size_t line_end = text.find('\n', line_start);
    p.line_text = text.substr(line_start, line_end == std::string::npos ? std::string::npos : line_end - line_start);
    return p;
}

int run_eval(const Options& options, std::ostream& out, std::ostream& err) {
    CompileOptions compile_options;
    compile_options.parameters = options.parameters;
    ParseError error;
    const auto expression = compile(options.eval_formula.value_or(""), &error, compile_options);
    if (!expression) {
        const SourcePosition where = locate(options.eval_formula.value_or(""), error.position);
        err << "error: " << error.message << " (line " << where.line << ", column " << where.column << ")\n";
        err << "  " << where.line_text << "\n";
        err << "  " << std::string(where.column - 1, ' ') << "^\n";
        return 2;
    }
    for (double x : options.eval_points) {
        char buffer[80];
        std::snprintf(buffer, sizeof buffer, "f(%.10g) = %.17g\n", x, (*expression)(x));
        out << buffer;
    }
    return 0;
}

}  // namespace equaplot
