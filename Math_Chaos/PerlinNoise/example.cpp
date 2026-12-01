// example.cpp - writes a 512 x 512 greyscale image of 2D fractal Perlin noise as a BMP file.
//
//   ./example FREQUENCY OCTAVES SEED [OUTPUT.bmp]
//   ./example                       (asks for the three numbers on standard input)
//
// SPDX-License-Identifier: MIT

#include <cerrno>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <iostream>
#include <string>

#include "noise_image.hpp"

namespace {

constexpr double kMinFrequency = 0.1;
constexpr double kMaxFrequency = 64.0;
constexpr long kMinOctaves = 1;
constexpr long kMaxOctaves = 16;

void usage() {
    std::cerr << "usage: example FREQUENCY OCTAVES SEED [OUTPUT.bmp]\n"
                 "  FREQUENCY  noise cells across the image, " << kMinFrequency << " to " << kMaxFrequency << "\n"
                 "  OCTAVES    number of fBm layers, " << kMinOctaves << " to " << kMaxOctaves << "\n"
                 "  SEED       0 to 4294967295\n"
                 "  OUTPUT     default f<FREQUENCY>o<OCTAVES>_<SEED>.bmp\n"
                 "Without arguments the three numbers are read from standard input.\n";
}

// Whole-string conversions: trailing junk, empty strings and overflow are errors.
bool parse_double(const std::string& text, double& out) {
    if (text.empty()) return false;
    char* end = nullptr;
    errno = 0;
    out = std::strtod(text.c_str(), &end);
    return errno == 0 && *end == '\0' && out == out; // rejects NaN
}

bool parse_long(const std::string& text, long long& out) {
    if (text.empty()) return false;
    char* end = nullptr;
    errno = 0;
    out = std::strtoll(text.c_str(), &end, 10);
    return errno == 0 && *end == '\0';
}

std::string default_name(double frequency, int octaves, std::uint32_t seed) {
    char buffer[96];
    std::snprintf(buffer, sizeof buffer, "f%go%d_%lu.bmp", frequency, octaves, static_cast<unsigned long>(seed));
    return buffer;
}

} // namespace

int main(int argc, char* argv[]) {
    std::string freq_text, octave_text, seed_text, output;
    if (argc == 1) {
        std::cout << "frequency (" << kMinFrequency << " to " << kMaxFrequency << "): " << std::flush;
        std::cin >> freq_text;
        std::cout << "octaves (" << kMinOctaves << " to " << kMaxOctaves << "): " << std::flush;
        std::cin >> octave_text;
        std::cout << "seed (0 to 4294967295): " << std::flush;
        std::cin >> seed_text;
    } else if (argc == 4 || argc == 5) {
        freq_text = argv[1];
        octave_text = argv[2];
        seed_text = argv[3];
        if (argc == 5) output = argv[4];
    } else {
        usage();
        return 1;
    }

    double frequency = 0;
    long long octaves = 0;
    long long seed = 0;
    if (!parse_double(freq_text, frequency) || !parse_long(octave_text, octaves) || !parse_long(seed_text, seed)) {
        std::cerr << "example: FREQUENCY must be a number and OCTAVES and SEED integers\n";
        usage();
        return 1;
    }
    if (seed < 0 || seed > 4294967295LL) {
        std::cerr << "example: SEED must be in [0, 4294967295]\n";
        return 1;
    }
    // Out-of-range frequencies and octave counts are clamped rather than rejected.
    if (frequency < kMinFrequency || frequency > kMaxFrequency) {
        frequency = frequency < kMinFrequency ? kMinFrequency : kMaxFrequency;
        std::cerr << "example: frequency clamped to " << frequency << '\n';
    }
    if (octaves < kMinOctaves || octaves > kMaxOctaves) {
        octaves = octaves < kMinOctaves ? kMinOctaves : kMaxOctaves;
        std::cerr << "example: octaves clamped to " << octaves << '\n';
    }

    noise_image::Settings settings;
    settings.frequency = frequency;
    settings.octaves = static_cast<int>(octaves);
    settings.seed = static_cast<std::uint32_t>(seed);
    if (output.empty()) output = default_name(settings.frequency, settings.octaves, settings.seed);

    std::cout << "frequency = " << settings.frequency << ", octaves = " << settings.octaves
              << ", seed = " << settings.seed << '\n';
    const auto grey = noise_image::render(settings);
    if (!noise_image::write_bmp(output, settings.size, settings.size, grey)) {
        std::cerr << "example: could not write " << output << '\n';
        return 1;
    }
    std::cout << "wrote " << output << " (" << settings.size << " x " << settings.size << ")\n";
    return 0;
}
