// The command line: options, their parsing and the help text.

#pragma once

#include <optional>
#include <string>
#include <vector>

#include "graphviz.hpp"

namespace calc {

struct Options {
    std::string file = "simple.math";
    bool have_file = false;
    std::string expression;
    bool have_expression = false;
    int derivatives = 2;                     // -D
    int series = 5;                          // -S
    double point = 0;                        // -P
    int log_threshold = 1;                   // -I
    bool owls = false;                       // -O, --owl
    std::string folder;                      // -o: where main.tex, program_log.html and log_assets go
    bool pdf = true;                         // --no-pdf
    bool print = false;                      // --print
    std::string dot;                         // --dot FILE
    bool write_log = true;                   // --no-log
    std::string log_file;                    // --log FILE
    PictureFormat trees = PictureFormat::Png;   // --trees
};

// The result of reading the command line: either options to run with, or a message to print and
// the exit status that goes with it (0 for --help, 2 for a mistake).
struct CommandLine {
    Options options;
    std::optional<int> exit_status;
    std::string output;                      // for standard output (help) or standard error (mistakes)
};

CommandLine parse_command_line(const std::vector<std::string>& arguments);

const char* usage_text();

// Ten owls in a row (-O).
std::string owls();

}  // namespace calc
