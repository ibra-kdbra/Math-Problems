// Reading the input file: missing files, large files, comments and blank lines.

#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>

#include <filesystem>
#include <fstream>
#include <string>

#include "check.hpp"
#include "input.hpp"

using namespace calc;

int main() {
    std::string error;
    CHECK(!read_file("definitely_missing_differentiator_input.math", error) &&
              error.find("No such file or directory") != std::string::npos,
          "a missing file is reported: %s", error.c_str());

    error.clear();
    CHECK(!read_file(std::filesystem::temp_directory_path(), error) && !error.empty(), "a directory is reported: %s",
          error.c_str());

    const auto path = std::filesystem::temp_directory_path() / ("differentiator_input_" + std::to_string(getpid()) + ".math");
    std::string content = "sin(x) + x^2\n";
    while (content.size() < 300000) content += "# padding line\n";
    {
        std::ofstream file(path, std::ios::binary);
        file << content;
    }
    const auto text = read_file(path, error);
    CHECK(text && *text == content, "a %zu byte file is read completely", content.size());

    CHECK(first_expression("# comment\n\n   \n  x^2 + 1  \r\nsin(x)\n") == "x^2 + 1",
          "comments, blank lines, surrounding spaces and CR are skipped");
    CHECK(!first_expression("# only a comment\n\n"), "a file without an expression gives nothing");
    CHECK(!first_expression(""), "an empty file gives nothing");
    CHECK(first_expression("x") == "x", "a last line without a newline is read");

    // Size limit, devices, pipes, standard input
    {
        std::ofstream file(path, std::ios::binary | std::ios::trunc);
        file << std::string(1000, 'x');
    }
    error.clear();
    CHECK(!read_file(path, error, 999) && error.find("larger than 999 bytes") != std::string::npos, "a file over the limit is refused: %s", error.c_str());
    CHECK(read_file(path, error, 1000).value_or("").size() == 1000, "a file of exactly the limit is read");
    error.clear();
    CHECK(!read_file("/dev/null", error) && error.find("not a regular file") != std::string::npos, "a device is refused: %s", error.c_str());
    CHECK(!read_file("/dev/zero", error), "/dev/zero is refused instead of read forever");
    const auto fifo = std::filesystem::temp_directory_path() / ("differentiator_fifo_" + std::to_string(getpid()));
    CHECK(mkfifo(fifo.c_str(), 0600) == 0 && !read_file(fifo, error) && error.find("not a regular file") != std::string::npos,
          "a named pipe is refused without waiting for a writer: %s", error.c_str());
    std::filesystem::remove(fifo);
    CHECK(limits::kMaxFileBytes == (1u << 20), "the default limit is 1 MiB");
    {
        const int saved = dup(STDIN_FILENO);
        const int input = open(path.c_str(), O_RDONLY);
        dup2(input, STDIN_FILENO);
        close(input);
        const auto from_stdin = read_file("-", error);
        CHECK(from_stdin && from_stdin->size() == 1000, "'-' reads standard input");
        lseek(STDIN_FILENO, 0, SEEK_SET);
        CHECK(!read_file("-", error, 10) && error.find("standard input is larger") != std::string::npos, "standard input is limited too: %s", error.c_str());
        dup2(saved, STDIN_FILENO);
        close(saved);
    }

    {
        std::ofstream file(path, std::ios::binary | std::ios::trunc);
    }
    const auto empty = read_file(path, error);
    CHECK(empty && empty->empty(), "an empty file is read as an empty string");
    std::filesystem::remove(path);

    return check::finish();
}
