// Safe file writes and starting programs without a shell.

#include <unistd.h>

#include <chrono>
#include <filesystem>
#include <fstream>
#include <sstream>
#include <string>

#include "check.hpp"
#include "output.hpp"
#include "process.hpp"

using namespace calc;
namespace fs = std::filesystem;

namespace {

std::string slurp(const fs::path& path) {
    std::ifstream file(path, std::ios::binary);
    std::stringstream content;
    content << file.rdbuf();
    return content.str();
}

std::size_t entries(const fs::path& folder) {
    std::size_t n = 0;
    for (const auto& entry : fs::directory_iterator(folder)) {
        (void)entry;
        ++n;
    }
    return n;
}

}  // namespace

int main() {
    const fs::path base = fs::temp_directory_path() / ("differentiator_output_" + std::to_string(getpid()));
    std::string error;
    CHECK(make_folder(base / "a" / "b", error) && fs::is_directory(base / "a" / "b") && make_folder(base / "a" / "b", error) && make_folder("", error),
          "make_folder creates nested folders, accepts existing ones and the empty path");
    CHECK(!make_folder("/proc/no/such/folder", error), "make_folder reports a failure: %s", error.c_str());

    // write_file
    const fs::path target = base / "a" / "out.tex";
    CHECK(write_file(target, "first", error) && slurp(target) == "first", "a new file is written");
    CHECK(write_file(target, "second, longer", error) && slurp(target) == "second, longer", "an existing file is replaced");
    CHECK(entries(base / "a") == 2, "no temporary file is left behind (%zu entries)", entries(base / "a"));
    CHECK((fs::status(target).permissions() & fs::perms::others_read) != fs::perms::none, "the file is readable by others (mode 0644)");
    const std::string big(3 << 20, 'x');
    CHECK(write_file(target, big, error) && slurp(target).size() == big.size(), "a 3 MB file is written completely");
    CHECK(write_file(target, "", error) && slurp(target).empty(), "an empty file is written");

    // A symbolic link at the target is replaced, the file it pointed to stays untouched
    const fs::path victim = base / "victim.txt";
    { std::ofstream(victim) << "precious"; }
    const fs::path link = base / "a" / "link.tex";
    fs::create_symlink(victim, link);
    CHECK(write_file(link, "new", error) && slurp(victim) == "precious" && slurp(link) == "new" && !fs::is_symlink(link),
          "a symbolic link at the target is replaced, not followed");

    CHECK(!write_file(base / "missing" / "out.tex", "x", error) && error.find("cannot write") == 0 && error.find("No such file") != std::string::npos,
          "a missing folder is reported: %s", error.c_str());
    CHECK(!write_file(base / "a", "x", error) && !error.empty(), "a folder as the target is reported: %s", error.c_str());
    CHECK(entries(base / "a") == 3, "failed writes leave nothing behind");
    fs::remove_all(base);

    // Programs
    CHECK(program_available("sh") && !program_available("definitely-not-installed-program") && !program_available("") && !program_available("/bin/sh"),
          "program_available looks in PATH");
    CHECK(run_program("true", {}).status == 0 && run_program("false", {}).status == 1 && run_program("sh", {"-c", "exit 7"}).status == 7,
          "exit statuses are returned");
    const ProcessResult missing = run_program("definitely-not-installed-program", {});
    CHECK(!missing.started, "a missing program is reported as not started");
    const auto started = std::chrono::steady_clock::now();
    const ProcessResult slow = run_program("sleep", {"20"}, std::chrono::milliseconds(200));
    const auto waited = std::chrono::steady_clock::now() - started;
    CHECK(slow.started && slow.timed_out && waited < std::chrono::seconds(5), "a program that runs too long is killed after the timeout");
    CHECK(run_program("sh", {"-c", "kill -9 $$"}).status == 137, "a program killed by a signal gives 128 + signal");
    // arguments are passed as they are: no shell sees them
    const fs::path marker = fs::temp_directory_path() / ("differentiator_marker_" + std::to_string(getpid()));
    run_program("true", {"; touch " + marker.string()});
    CHECK(!fs::exists(marker), "arguments are never interpreted by a shell");
    CHECK(as_operand("-x.tex") == "./-x.tex" && as_operand("out/main.tex") == "out/main.tex" && as_operand("") == "", "as_operand protects names starting with '-'");

    return check::finish();
}
