// Reading the input file.

#pragma once

#include <filesystem>
#include <optional>
#include <string>

namespace calc {

// The whole file as a string, or nothing with `error` set ("cannot open ...: <reason>").
std::optional<std::string> read_file(const std::filesystem::path& path, std::string& error);

// The expression of an input file: its first line that is neither blank nor a "#" comment,
// without surrounding white space and line ending. Nothing (with `error` set) when there is none.
std::optional<std::string> first_expression(const std::string& content);

}  // namespace calc
