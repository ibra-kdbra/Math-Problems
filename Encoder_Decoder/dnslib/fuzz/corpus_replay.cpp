// SPDX-License-Identifier: MIT
// Runs the fuzz property over every file of a corpus, without libFuzzer, so that the seeds and the
// regression inputs are checked by every ordinary (and sanitizer) build.
#include <algorithm>
#include <cstdio>
#include <exception>
#include <filesystem>
#include <fstream>
#include <iterator>
#include <string>
#include <vector>

#include "roundtrip.h"

namespace fs = std::filesystem;

int main(int argc, char** argv)
{
    if (argc < 2) {
        std::fprintf(stderr, "usage: corpus_replay DIRECTORY_OR_FILE...\n");
        return 2;
    }
    std::vector<fs::path> inputs;
    for (int i = 1; i < argc; ++i) {
        const fs::path path = argv[i];
        if (fs::is_directory(path)) {
            for (const auto& entry : fs::directory_iterator(path)) {
                if (entry.is_regular_file())
                    inputs.push_back(entry.path());
            }
        } else {
            inputs.push_back(path);
        }
    }
    std::sort(inputs.begin(), inputs.end());
    if (inputs.empty()) {
        std::fprintf(stderr, "corpus_replay: no input files\n");
        return 1;
    }

    int failures = 0;
    for (const fs::path& path : inputs) {
        std::ifstream file(path, std::ios::binary);
        const std::vector<std::uint8_t> data((std::istreambuf_iterator<char>(file)), std::istreambuf_iterator<char>());
        const std::string name = path.filename().string();
        try {
            const dnsfuzz::Verdict verdict = dnsfuzz::checkRoundTrip(data.data(), data.size());
            if (!verdict.failure.empty()) {
                std::printf("FAIL     %s: %s\n", name.c_str(), verdict.failure.c_str());
                ++failures;
            } else if (verdict.accepted) {
                std::printf("ok       %s (%zu bytes, round trip stable)\n", name.c_str(), data.size());
            } else {
                std::printf("rejected %s (%zu bytes): %s\n", name.c_str(), data.size(), verdict.reason.c_str());
            }
        } catch (const std::exception& e) {
            std::printf("FAIL     %s: unexpected exception: %s\n", name.c_str(), e.what());
            ++failures;
        }
    }
    std::printf("%zu inputs, %d failure%s\n", inputs.size(), failures, failures == 1 ? "" : "s");
    return failures == 0 ? 0 : 1;
}
