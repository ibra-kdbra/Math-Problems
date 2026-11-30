// Equa Plot: test runner. Usage: equaplot_tests [suite]
// Runs every registered test case (or only those of one suite) and exits with
// a non-zero status if any check failed.
// SPDX-License-Identifier: MIT
#include <cstring>
#include <iostream>

#include "check.hpp"

int main(int argc, char** argv) {
    const char* only = argc > 1 ? argv[1] : nullptr;
    int run = 0;
    int failed = 0;
    for (const check::TestCase& tc : check::registry()) {
        if (only != nullptr && std::strcmp(only, tc.suite) != 0) continue;
        check::failures_in_case = 0;
        tc.body();
        ++run;
        const bool ok = check::failures_in_case == 0;
        if (!ok) ++failed;
        std::cout << (ok ? "[  OK  ] " : "[ FAIL ] ") << tc.suite << "." << tc.name << "\n";
    }
    if (run == 0) {
        std::cout << "no test cases matched '" << (only ? only : "") << "'\n";
        return 2;
    }
    std::cout << run - failed << " of " << run << " test cases passed\n";
    return failed == 0 ? 0 : 1;
}
