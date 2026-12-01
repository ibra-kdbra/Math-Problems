// A minimal test helper: count failed checks, print them, and turn the count into an exit status.
#pragma once

#include <cstdio>
#include <string>

namespace testing {

inline int failures = 0;
inline int checks = 0;

inline void check(bool ok, const std::string& what)
{
    ++checks;
    if (!ok) {
        ++failures;
        std::printf("FAILED: %s\n", what.c_str());
    }
}

inline int report(const char* name)
{
    std::printf("%s: %d of %d checks failed\n", name, failures, checks);
    return failures == 0 ? 0 : 1;
}

}  // namespace testing
