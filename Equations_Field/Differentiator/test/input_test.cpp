// Reading the input file: missing files, large files, comments and blank lines.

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

    {
        std::ofstream file(path, std::ios::binary | std::ios::trunc);
    }
    const auto empty = read_file(path, error);
    CHECK(empty && empty->empty(), "an empty file is read as an empty string");
    std::filesystem::remove(path);

    return check::finish();
}
