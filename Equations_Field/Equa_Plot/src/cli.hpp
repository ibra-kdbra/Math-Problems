// Equa Plot: command line, formula files and the --eval mode.
// SPDX-License-Identifier: MIT
//
// Nothing here needs OpenGL, so it is covered by the unit tests.
#pragma once

#include <array>
#include <iosfwd>
#include <optional>
#include <string>
#include <vector>

#include "expression.hpp"

namespace equaplot {

inline constexpr std::size_t kMaxFunctions = 8;
inline constexpr std::size_t kMaxParameters = 8;

struct Options {
    std::vector<std::string> formulas;
    std::vector<Parameter> parameters;
    std::optional<std::array<double, 4>> view;  // x_min, x_max, y_min, y_max
    std::optional<std::string> screenshot;      // render one image to this PNG file and exit
    int width = 1280;                           // window size in logical pixels
    int height = 800;
    std::optional<std::string> eval_formula;    // print values instead of opening a window
    std::vector<double> eval_points;
    bool derivative = false;                    // start with the derivative overlays on
    bool light_theme = false;
    bool open_help = false;                     // start with the help window open
    bool help = false;
    bool version = false;
};

struct ParseResult {
    Options options;
    std::string error;  // empty on success
};

// Parses the arguments after the program name. Reads a --file argument and
// adds its formulas. Never throws and never exits.
ParseResult parse_arguments(const std::vector<std::string>& args);

std::string usage();
const char* version_string();

// Reads formulas from a text file: one formula per line; blank lines and lines
// starting with '#' are skipped. At most 64 KiB, at most kMaxFunctions
// formulas, each at most kMaxFormulaLength bytes, no NUL bytes.
std::optional<std::vector<std::string>> load_formula_file(const std::string& path, std::string* error);

// Parses "name=value" (value in any form the formula language accepts for a
// number, e.g. 2, -0.5, 1e3).
std::optional<Parameter> parse_parameter(const std::string& text, std::string* error);

// The --eval mode: compiles options.eval_formula (with the parameters) and
// prints "f(x) = value" for each point in options.eval_points. Returns the
// exit status: 0, or 2 after printing a compile error (with a caret under the
// offending column) to `err`.
int run_eval(const Options& options, std::ostream& out, std::ostream& err);

// "line L, column C" of a byte offset in a formula, and the text of that line.
struct SourcePosition {
    std::size_t line = 1;
    std::size_t column = 1;
    std::string line_text;
};
SourcePosition locate(const std::string& text, std::size_t offset);

}  // namespace equaplot
