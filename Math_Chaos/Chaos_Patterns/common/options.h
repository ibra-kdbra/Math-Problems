// Command-line options of the form "--name value", shared by the programs in this folder.

#ifndef CHAOS_PATTERNS_OPTIONS_H
#define CHAOS_PATTERNS_OPTIONS_H

#include <cerrno>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <initializer_list>
#include <map>
#include <string>

namespace chaos {

class Options {
public:
    // Reads "--name value" pairs for the given names. Prints the usage text and exits on --help (status 0)
    // or on an unknown name or a missing value (status 2).
    Options(int argc, char** argv, std::initializer_list<const char*> names, const char* usage) : usage_(usage) {
        for (int i = 1; i < argc; ++i) {
            const std::string arg = argv[i];
            if (arg == "--help" || arg == "-h") {
                std::printf("%s", usage);
                std::exit(0);
            }
            bool known = false;
            for (const char* name : names) {
                if (arg == std::string("--") + name) {
                    known = true;
                    if (i + 1 >= argc) fail("missing value for " + arg);
                    values_[name] = argv[++i];
                }
            }
            if (!known) fail("unknown option '" + arg + "'");
        }
    }

    // Integer option in [min, max], or fallback when it was not given
    long long integer(const char* name, long long fallback, long long min, long long max) const {
        const auto it = values_.find(name);
        if (it == values_.end()) return fallback;
        char* end = nullptr;
        errno = 0;
        const long long value = std::strtoll(it->second.c_str(), &end, 10);
        if (errno != 0 || end == it->second.c_str() || *end != '\0' || value < min || value > max) {
            fail("--" + std::string(name) + " must be an integer from " + std::to_string(min) + " to " +
                 std::to_string(max));
        }
        return value;
    }

    std::string text(const char* name, const std::string& fallback) const {
        const auto it = values_.find(name);
        return it == values_.end() ? fallback : it->second;
    }

private:
    [[noreturn]] void fail(const std::string& message) const {
        std::fprintf(stderr, "error: %s\n\n%s", message.c_str(), usage_);
        std::exit(2);
    }

    const char* usage_;
    std::map<std::string, std::string> values_;
};

} // namespace chaos

#endif
