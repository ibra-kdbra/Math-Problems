// The command line: every option, its aliases, the ranges and the messages for mistakes.

#include <string>
#include <vector>

#include "check.hpp"
#include "cli.hpp"

using namespace calc;

namespace {

CommandLine parse(std::vector<std::string> args) { return parse_command_line(args); }

bool contains(const std::string& text, const std::string& part) { return text.find(part) != std::string::npos; }

void mistake(const char* label, std::vector<std::string> args, const char* fragment) {
    const CommandLine c = parse(std::move(args));
    CHECK(c.exit_status == 2 && contains(c.output, fragment) && contains(c.output, "usage: differentiator"), "%s -> exit 2, '%s'", label,
          fragment);
}

}  // namespace

int main() {
    // Defaults
    {
        const CommandLine c = parse({});
        const Options& o = c.options;
        CHECK(!c.exit_status && o.file == "simple.math" && !o.have_file && !o.have_expression && o.derivatives == 2 && o.series == 5 &&
                  o.point == 0 && o.log_threshold == 1 && !o.owls && o.folder.empty() && o.pdf && !o.print && o.dot.empty() &&
                  o.write_log && o.log_file.empty() && o.trees == PictureFormat::Png,
              "defaults: simple.math, -D2 -S5 -P0 -I1, log and PNG trees on");
    }

    // Values glued to the flag or in the next argument
    CHECK(parse({"-D3"}).options.derivatives == 3 && parse({"-D", "3"}).options.derivatives == 3 && parse({"-D0"}).options.derivatives == 0 &&
              parse({"-D20"}).options.derivatives == 20,
          "-D<n> and -D <n>, 0 to 20");
    CHECK(parse({"-S7"}).options.series == 7 && parse({"-S", "20"}).options.series == 20, "-S<n>");
    CHECK(parse({"-P-1.5"}).options.point == -1.5 && parse({"-P", "2e-3"}).options.point == 0.002 && parse({"-P0.25"}).options.point == 0.25,
          "-P<x> with a sign and an exponent");
    for (int level = 0; level <= 5; ++level)
        CHECK(parse({"-I" + std::to_string(level)}).options.log_threshold == level && parse({"-I", std::to_string(level)}).options.log_threshold == level,
              "-I%d sets the log threshold", level);
    CHECK(parse({"-O"}).options.owls && parse({"--owl"}).options.owls && !parse({"-D2"}).options.owls, "-O and --owl");
    CHECK(parse({"-e", "x^2"}).options.expression == "x^2" && parse({"-e", "x^2"}).options.have_expression && parse({"-ex^3"}).options.expression == "x^3",
          "-e EXPR");
    CHECK(parse({"-o", "out"}).options.folder == "out" && parse({"-oout"}).options.folder == "out", "-o DIR");
    CHECK(!parse({"--no-pdf"}).options.pdf && parse({"--print"}).options.print && !parse({"--no-log"}).options.write_log, "--no-pdf, --print, --no-log");
    CHECK(parse({"--dot", "t.dot"}).options.dot == "t.dot" && parse({"--dot=t.dot"}).options.dot == "t.dot" &&
              parse({"--log", "a.html"}).options.log_file == "a.html" && parse({"--log=a.html"}).options.log_file == "a.html",
          "--dot and --log take their value after a space or an equals sign");
    CHECK(parse({"--trees", "svg"}).options.trees == PictureFormat::Svg && parse({"--trees=none"}).options.trees == PictureFormat::None &&
              parse({"--trees", "png"}).options.trees == PictureFormat::Png,
          "--trees png|svg|none");
    CHECK(parse({"trig.math"}).options.file == "trig.math" && parse({"trig.math"}).options.have_file && parse({"-"}).options.file == "-" &&
              parse({"-D1", "f.math", "-S2"}).options.file == "f.math",
          "an input file anywhere among the options, and - for standard input");

    // Several together
    {
        const Options o = parse({"trig.math", "-D3", "-S4", "-P1", "-I0", "-O", "-o", "out", "--no-pdf", "--trees=svg"}).options;
        CHECK(o.file == "trig.math" && o.derivatives == 3 && o.series == 4 && o.point == 1 && o.log_threshold == 0 && o.owls && o.folder == "out" &&
                  !o.pdf && o.trees == PictureFormat::Svg,
              "the example of the README");
    }

    // Help
    for (const char* flag : {"-h", "--help"}) {
        const CommandLine c = parse({flag});
        CHECK(c.exit_status == 0 && contains(c.output, "usage: differentiator") && contains(c.output, "-I<n>") && contains(c.output, "-O, --owl") &&
                  contains(c.output, "--trees") && contains(c.output, "Examples:") && contains(c.output, "Exit status"),
              "%s lists the options, examples and exit status", flag);
    }
    CHECK(parse({"-D3", "--help", "-Dx"}).exit_status == 0, "--help wins over a later mistake");

    // Mistakes
    mistake("-D21", {"-D21"}, "-D needs a whole number from 0 to 20, not '21'");
    mistake("-D-1", {"-D-1"}, "-D needs a whole number");
    mistake("-Dx", {"-Dx"}, "not 'x'");
    mistake("-D with no value", {"-D"}, "-D needs a value");
    mistake("-S21", {"-S", "21"}, "-S needs a whole number from 0 to 20");
    mistake("-I6", {"-I6"}, "-I needs a whole number from 0 to 5, not '6'");
    mistake("-I-1", {"-I", "-1"}, "-I needs a whole number");
    mistake("-Pabc", {"-Pabc"}, "-P needs a number, not 'abc'");
    mistake("-Pnan", {"-Pnan"}, "-P needs a number");
    mistake("-Pinf", {"-P", "inf"}, "-P needs a number");
    mistake("-e with no value", {"-e"}, "-e needs a value");
    mistake("--trees jpg", {"--trees", "jpg"}, "--trees needs png, svg or none, not 'jpg'");
    mistake("--dot with no value", {"--dot"}, "--dot needs a value");
    mistake("unknown option", {"--frobnicate"}, "unknown option '--frobnicate'");
    mistake("unknown short option", {"-x"}, "unknown option '-x'");
    mistake("two files", {"a.math", "b.math"}, "only one input file");
    mistake("file and -e", {"a.math", "-e", "x"}, "either -e or a file");

    // Owls
    {
        const std::string owls_text = owls();
        std::size_t eyes = 0, lines = 0;
        for (std::size_t at = owls_text.find("(O,O)"); at != std::string::npos; at = owls_text.find("(O,O)", at + 1)) ++eyes;
        for (char c : owls_text) lines += c == '\n';
        CHECK(eyes == 10 && lines == 4, "ten owls in four rows (%zu owls, %zu rows)", eyes, lines);
    }

    return check::finish();
}
