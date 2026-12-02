// SPDX-License-Identifier: MIT
// libFuzzer target: build with -DDNSLIB_FUZZER=ON (clang) and run on a copy of fuzz/corpus.
#include <cstdio>
#include <cstdlib>

#include "roundtrip.h"

extern "C" int LLVMFuzzerTestOneInput(const std::uint8_t* data, std::size_t size)
{
    const dnsfuzz::Verdict verdict = dnsfuzz::checkRoundTrip(data, size);
    if (!verdict.failure.empty()) {
        std::fprintf(stderr, "round-trip property violated: %s\n", verdict.failure.c_str());
        std::abort();
    }
    return 0;
}
