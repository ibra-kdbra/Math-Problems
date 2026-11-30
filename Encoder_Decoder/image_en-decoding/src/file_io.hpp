// SPDX-License-Identifier: MIT
#pragma once

#include <cstdint>
#include <stdexcept>
#include <string>
#include <vector>

namespace jpegcodec {

// Raised when a file cannot be opened, read or written.
class IoError : public std::runtime_error {
public:
    explicit IoError(const std::string& message) : std::runtime_error(message) {}
};

std::vector<std::uint8_t> read_file(const std::string& path);
void write_file(const std::string& path, const std::vector<std::uint8_t>& bytes);

// "photo.jpg" -> "photo.bmp" for extension ".bmp". A path without an
// extension gets one appended, and a result equal to the input path (e.g.
// decoding "x.bmp") gets the new extension appended instead of replacing.
std::string replace_extension(const std::string& path, const std::string& extension);

}  // namespace jpegcodec
