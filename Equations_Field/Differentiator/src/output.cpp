#include "output.hpp"

#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>

#include <cerrno>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <system_error>

namespace calc {

namespace {

std::string reason(int code) { return std::strerror(code); }

}  // namespace

bool make_folder(const std::filesystem::path& folder, std::string& error) {
    if (folder.empty()) return true;
    std::error_code code;
    std::filesystem::create_directories(folder, code);
    if (code) {
        error = "cannot create " + folder.string() + ": " + code.message();
        return false;
    }
    if (!std::filesystem::is_directory(folder, code)) {
        error = "cannot create " + folder.string() + ": it is not a folder";
        return false;
    }
    return true;
}

bool write_file(const std::filesystem::path& path, std::string_view content, std::string& error) {
    const std::filesystem::path folder = path.has_parent_path() ? path.parent_path() : std::filesystem::path(".");
    std::string temporary = (folder / ".differentiator-XXXXXX").string();
    const int fd = mkstemp(temporary.data());       // a new file, mode 0600, never a link
    if (fd < 0) {
        error = "cannot write " + path.string() + ": " + reason(errno);
        return false;
    }
    int failure = 0;
    for (std::size_t written = 0; written < content.size() && failure == 0;) {
        const ssize_t n = ::write(fd, content.data() + written, content.size() - written);
        if (n >= 0) written += static_cast<std::size_t>(n);
        else if (errno != EINTR) failure = errno;
    }
    if (failure == 0 && fchmod(fd, 0644) != 0) failure = errno;
    if (failure == 0 && fsync(fd) != 0 && errno != EINVAL) failure = errno;   // EINVAL: cannot be synced
    if (close(fd) != 0 && failure == 0) failure = errno;
    if (failure == 0 && std::rename(temporary.c_str(), path.c_str()) != 0) failure = errno;
    if (failure != 0) {
        unlink(temporary.c_str());
        error = "cannot write " + path.string() + ": " + reason(failure);
        return false;
    }
    return true;
}

}  // namespace calc
