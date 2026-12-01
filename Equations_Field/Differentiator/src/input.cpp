#include "input.hpp"

#include <cerrno>
#include <cstring>
#include <fstream>
#include <sstream>

namespace calc {

std::optional<std::string> read_file(const std::filesystem::path& path, std::string& error) {
    std::error_code code;
    if (std::filesystem::is_directory(path, code)) {
        error = "cannot read " + path.string() + ": it is a directory";
        return std::nullopt;
    }
    errno = 0;
    std::ifstream file(path, std::ios::binary);
    if (!file) {
        error = "cannot open " + path.string() + ": " + (errno ? std::strerror(errno) : "unknown error");
        return std::nullopt;
    }
    std::ostringstream content;
    content << file.rdbuf();
    if (file.bad()) {
        error = "cannot read " + path.string();
        return std::nullopt;
    }
    return content.str();
}

std::optional<std::string> first_expression(const std::string& content) {
    std::istringstream lines(content);
    std::string line;
    while (std::getline(lines, line)) {
        const auto first = line.find_first_not_of(" \t\r");
        if (first == std::string::npos || line[first] == '#') continue;
        const auto last = line.find_last_not_of(" \t\r");
        return line.substr(first, last - first + 1);
    }
    return std::nullopt;
}

}  // namespace calc
