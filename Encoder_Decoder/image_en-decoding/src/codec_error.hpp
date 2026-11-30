// SPDX-License-Identifier: MIT
#pragma once

#include <stdexcept>
#include <string>

namespace jpegcodec {

// Raised for every problem with the *data* being decoded or encoded: malformed
// or truncated files and features this codec does not implement. The codec
// never aborts, and never reads or writes outside its buffers, on bad input;
// it reports the problem through this exception instead.
class CodecError : public std::runtime_error {
public:
    explicit CodecError(const std::string& message) : std::runtime_error(message) {}
};

}  // namespace jpegcodec
