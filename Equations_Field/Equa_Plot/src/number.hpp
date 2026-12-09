// Equa Plot: reading a decimal number without depending on the C locale.
// SPDX-License-Identifier: MIT
#pragma once

#include <charconv>
#include <ios>
#include <limits>
#include <locale>
#include <sstream>
#include <string>
#include <system_error>

namespace equaplot {

/// std::from_chars for a double. Apple's libc++ has no floating-point from_chars yet; there the stream
/// parser of the classic locale stands in, which gives the same values for the decimal numbers the lexer
/// and the command line accept.
inline std::from_chars_result parse_double(const char* first, const char* last, double& value) {
#if defined(__cpp_lib_to_chars) && __cpp_lib_to_chars >= 201611L
    return std::from_chars(first, last, value);
#else
    std::istringstream in(std::string(first, last));
    in.imbue(std::locale::classic());
    double parsed = 0.0;
    in >> std::noskipws >> parsed;
    if (in.fail()) {
        // On overflow the stream stores the largest finite value and fails.
        if (parsed == std::numeric_limits<double>::max() || parsed == -std::numeric_limits<double>::max())
            return {last, std::errc::result_out_of_range};
        return {first, std::errc::invalid_argument};
    }
    value = parsed;
    const auto used = in.eof() ? static_cast<std::streamoff>(last - first) : static_cast<std::streamoff>(in.tellg());
    return {first + used, std::errc()};
#endif
}

}  // namespace equaplot
