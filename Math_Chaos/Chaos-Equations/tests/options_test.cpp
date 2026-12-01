// The command line.

#include "check.hpp"
#include "options.hpp"

#include <string>
#include <vector>

using testing::check;

namespace {

chaos::Options parse(const std::vector<std::string>& args, const char* scale = nullptr)
{
    return chaos::parseOptions(args, scale);
}

void validLines()
{
    auto o = parse({});
    check(o.error.empty() && !o.start && !o.seed && !o.startTime && o.width == 1280 && o.height == 720 && o.scale == 1.0 && !o.fullscreen &&
              o.smoothDots && o.systemFont && !o.benchFrames && !o.help,
          "defaults");
    o = parse({"SJZOAH", "--seed", "42", "--time", "-0.5", "--size", "1600x900", "--scale", "2", "--fullscreen", "--no-smooth", "--no-system-font"});
    check(o.error.empty() && o.start && chaos::encode(*o.start) == "SJZOAH" && *o.seed == 42 && *o.startTime == -0.5 && o.width == 1600 &&
              o.height == 900 && o.scale == 2.0 && o.fullscreen && !o.smoothDots && !o.systemFont,
          "a full command line: " + o.error);
    check(parse({"sjzoah"}).start.has_value(), "codes are case-insensitive");
    check(parse({"-h"}).help && parse({"--help"}).help, "help");
    check(parse({"--bench"}).benchFrames == 120 && parse({"--bench", "30"}).benchFrames == 30, "--bench with and without a count");
    auto b = parse({"--bench", "SJZOAH"});
    check(b.error.empty() && b.benchFrames == 120 && b.start.has_value(), "--bench followed by a code does not take it as the count");
    check(parse({"--time", "-3"}).startTime == -3 && parse({"--time", "3"}).startTime == 3, "the ends of the sweep are valid");
    check(parse({}, "1.5").scale == 1.5 && parse({"--scale", "3"}, "1.5").scale == 3.0, "CHAOS_SCALE sets the default, --scale overrides it");
    check(parse({}, "").error.empty(), "an empty CHAOS_SCALE is ignored");
}

void invalidLines()
{
    const std::vector<std::vector<std::string>> bad = {
        {"--seed"}, {"--seed", "-1"}, {"--seed", "1.5"}, {"--seed", "4294967296"}, {"--seed", "abc"}, {"--seed", "nan"},
        {"--time"}, {"--time", "4"}, {"--time", "-3.5"}, {"--time", "x"}, {"--time", "inf"},
        {"--size"}, {"--size", "1280"}, {"--size", "100x100"}, {"--size", "9000x600"}, {"--size", "800x600x"}, {"--size", "axb"},
        {"--scale"}, {"--scale", "0"}, {"--scale", "5"}, {"--scale", "x"},
        {"--bench", "0"}, {"--bench", "1.5"}, {"--bench", "1000000"}, {"--bench", "x"},
        {"--nope"}, {"SJZOA"}, {"SJZOAHH"}, {"SJZ!AH"}, {"SJZOAH", "MMMMMM"},
    };
    for (const auto& args : bad) {
        std::string joined;
        for (const auto& a : args)
            joined += a + " ";
        check(!parse(args).error.empty(), "rejected: " + joined);
    }
    check(!parse({}, "9").error.empty() && !parse({}, "abc").error.empty(), "a bad CHAOS_SCALE is rejected");
    check(std::string(chaos::usageText()).find("--scale") != std::string::npos, "usage mentions the options");
}

}  // namespace

int main()
{
    validLines();
    invalidLines();
    return testing::report("options_test");
}
