// SPDX-License-Identifier: MIT
#pragma once

#include <stdexcept>
#include <string>

namespace dns {

// The only exception type the library throws on purpose. It reports malformed wire data while
// decoding and values that cannot be represented on the wire while encoding (a label longer than
// 63 bytes, a message larger than the size limit, ...). Anything else escaping the library is a bug.
class Error : public std::runtime_error {
public:
    explicit Error(const std::string& what) : std::runtime_error(what) {}
};

// Thrown by encoders when the output would exceed the size limit; a UDP server catches it to send
// a truncated (TC) answer instead.
class SizeError : public Error {
public:
    explicit SizeError(const std::string& what) : Error(what) {}
};

}  // namespace dns
