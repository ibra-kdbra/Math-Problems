// SPDX-License-Identifier: MIT
#include "file_io.hpp"

#include <fstream>
#include <iterator>

namespace jpegcodec {

std::vector<std::uint8_t> read_file(const std::string& path) {
    std::ifstream in(path, std::ios::binary);
    if (!in) throw IoError("cannot open '" + path + "' for reading");
    std::vector<std::uint8_t> bytes((std::istreambuf_iterator<char>(in)), std::istreambuf_iterator<char>());
    if (in.bad()) throw IoError("error while reading '" + path + "'");
    return bytes;
}

void write_file(const std::string& path, const std::vector<std::uint8_t>& bytes) {
    std::ofstream out(path, std::ios::binary | std::ios::trunc);
    if (!out) throw IoError("cannot open '" + path + "' for writing");
    out.write(reinterpret_cast<const char*>(bytes.data()), static_cast<std::streamsize>(bytes.size()));
    out.close();
    if (!out) throw IoError("error while writing '" + path + "'");
}

std::string replace_extension(const std::string& path, const std::string& extension) {
    const std::size_t slash = path.find_last_of("/\\");
    const std::size_t name_start = slash == std::string::npos ? 0 : slash + 1;
    const std::size_t dot = path.find_last_of('.');
    // A leading dot (".profile") starts a hidden file name, not an extension.
    const bool has_extension = dot != std::string::npos && dot > name_start;
    std::string result = (has_extension ? path.substr(0, dot) : path) + extension;
    if (result == path) result = path + extension;
    return result;
}

}  // namespace jpegcodec
