// A tiny check helper shared by the test programs.
#pragma once

#include <cstdlib>
#include <iostream>
#include <string>

namespace test {

inline int failures = 0;

inline void check(const bool ok, const std::string& what)
{
    if (!ok) {
        ++failures;
        std::cerr << "FAILED: " << what << '\n';
    }
}

inline int finish()
{
    if (failures != 0) {
        std::cerr << failures << " check(s) failed\n";
        return EXIT_FAILURE;
    }
    std::cout << "all checks passed\n";
    return EXIT_SUCCESS;
}

} // namespace test
