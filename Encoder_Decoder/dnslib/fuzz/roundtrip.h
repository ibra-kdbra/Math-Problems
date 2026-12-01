// SPDX-License-Identifier: MIT
// The property checked by the fuzz target and by the corpus replay test.
#pragma once

#include <cstddef>
#include <cstdint>
#include <string>

namespace dnsfuzz {

struct Verdict {
    bool accepted = false;  // the input decoded as a message
    std::string reason;     // why it was rejected (dns::Error message)
    std::string failure;    // non-empty when the library broke a promise: that is a bug
};

// Decodes the input; a rejection is fine as long as it is a dns::Error. An accepted message must
// print, encode, decode again and re-encode to exactly the same bytes, and the two decoded messages
// must agree up to letter case in names (compression matches names case-insensitively).
// Exceptions other than dns::Error are not caught: they are bugs and must crash the fuzzer.
Verdict checkRoundTrip(const std::uint8_t* data, std::size_t size);

}  // namespace dnsfuzz
