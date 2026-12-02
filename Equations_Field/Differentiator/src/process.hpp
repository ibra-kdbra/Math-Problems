// Starting other programs (pdflatex, dot) without a shell: the program and its arguments are
// passed as an argument vector, so no file name is ever interpreted by a shell.

#pragma once

#include <chrono>
#include <string>
#include <vector>

namespace calc {

struct ProcessResult {
    bool started = false;      // false: the program is not installed or could not be started
    bool timed_out = false;    // it was killed after the time limit
    int status = -1;           // exit status; 128 + signal when it was killed by a signal
};

// True when an executable `program` is found in the directories of $PATH.
bool program_available(const std::string& program);

// Runs `program` (looked up in $PATH) with `arguments`, standard input, output and error
// connected to /dev/null, and waits for it, at most `timeout`.
ProcessResult run_program(const std::string& program, const std::vector<std::string>& arguments,
                          std::chrono::milliseconds timeout = std::chrono::seconds(120));

// A file name that cannot be taken for an option: "-x.tex" becomes "./-x.tex".
std::string as_operand(const std::string& path);

}  // namespace calc
