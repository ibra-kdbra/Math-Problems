#include "input.hpp"

#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>

#include <cerrno>
#include <cstring>
#include <sstream>

namespace calc {

namespace {

// Reads `fd` to its end; false with `error` set when it fails or holds more than `max_bytes`.
bool read_all(int fd, const std::string& name, std::size_t max_bytes, std::string& content, std::string& error) {
    char buffer[65536];
    for (;;) {
        const ssize_t n = ::read(fd, buffer, sizeof buffer);
        if (n < 0) {
            if (errno == EINTR) continue;
            error = "cannot read " + name + ": " + std::strerror(errno);
            return false;
        }
        if (n == 0) return true;
        content.append(buffer, static_cast<std::size_t>(n));
        if (content.size() > max_bytes) {
            error = name + " is larger than " + std::to_string(max_bytes) + " bytes";
            return false;
        }
    }
}

}  // namespace

std::optional<std::string> read_file(const std::filesystem::path& path, std::string& error, std::size_t max_bytes) {
    std::string content;
    if (path == "-") {
        if (!read_all(STDIN_FILENO, "standard input", max_bytes, content, error)) return std::nullopt;
        return content;
    }
    const std::string name = path.string();
    // O_NONBLOCK: opening a named pipe must not wait for a writer; it is refused below anyway.
    const int fd = ::open(name.c_str(), O_RDONLY | O_CLOEXEC | O_NONBLOCK);
    if (fd < 0) {
        error = "cannot open " + name + ": " + std::strerror(errno);
        return std::nullopt;
    }
    struct stat info {};
    if (fstat(fd, &info) != 0) {
        error = "cannot read " + name + ": " + std::strerror(errno);
        close(fd);
        return std::nullopt;
    }
    if (S_ISDIR(info.st_mode)) {
        error = "cannot read " + name + ": it is a directory";
        close(fd);
        return std::nullopt;
    }
    if (!S_ISREG(info.st_mode)) {
        error = "cannot read " + name + ": it is not a regular file";
        close(fd);
        return std::nullopt;
    }
    const bool ok = read_all(fd, name, max_bytes, content, error);
    close(fd);
    if (!ok) return std::nullopt;
    return content;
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
