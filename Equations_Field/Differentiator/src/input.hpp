// Reading the input file.

#pragma once

#include <cstddef>
#include <filesystem>
#include <optional>
#include <string>

#include "limits.hpp"

namespace calc {

// The whole file as a string, or nothing with `error` set ("cannot open ...: <reason>"). Only
// regular files are read (not folders, devices or pipes), at most `max_bytes` of them; the name "-"
// reads standard input instead, also limited.
std::optional<std::string> read_file(const std::filesystem::path& path, std::string& error,
                                     std::size_t max_bytes = limits::kMaxFileBytes);

// The expression of an input file: its first line that is neither blank nor a "#" comment,
// without surrounding white space and line ending. Nothing when there is none.
std::optional<std::string> first_expression(const std::string& content);

}  // namespace calc
