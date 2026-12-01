// example.cpp - writes images of 2D (or 3D slice) fractal Perlin noise as BMP or PNG files.
//
//   ./example FREQUENCY OCTAVES SEED [OUTPUT] [options]
//   ./example                       (asks for the three numbers on standard input)
//
// SPDX-License-Identifier: MIT

#include <cerrno>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <iostream>
#include <string>
#include <vector>

#include "noise_image.hpp"

namespace {

constexpr double kMinFrequency = 0.1;
constexpr double kMaxFrequency = 64.0;
constexpr long kMinOctaves = 1;
constexpr long kMaxOctaves = 16;
constexpr long kMaxFrames = 10000;

void usage(std::ostream& out) {
    out << "usage: example FREQUENCY OCTAVES SEED [OUTPUT] [options]\n"
           "  FREQUENCY  noise cells across the image, " << kMinFrequency << " to " << kMaxFrequency << "\n"
           "  OCTAVES    number of fBm layers, " << kMinOctaves << " to " << kMaxOctaves << "\n"
           "  SEED       0 to 4294967295\n"
           "  OUTPUT     file name; default f<FREQUENCY>o<OCTAVES>_<SEED>.<format> (a .png or .bmp extension\n"
           "             selects the format)\n"
           "options:\n"
           "  --mode M       fbm (default), turbulence, ridged, marble or terrain\n"
           "  --palette P    grey, fire, ocean, terrain, sunset, ice or marble (default: grey for fbm,\n"
           "                 otherwise the one that goes with the mode)\n"
           "  --size N       image side in pixels, 16 to 4096 (default 512)\n"
           "  --format F     bmp (default) or png\n"
           "  --shade        add hill shading computed from the noise values\n"
           "  --tile         make the image repeat seamlessly (the frequency is rounded to a whole number)\n"
           "  --z Z          sample a slice of the 3D noise at depth Z (in noise cells)\n"
           "  --frames N     write N images, the depth advancing by --z-step each (names get a _NNNN suffix)\n"
           "  --z-step S     depth increment between frames (default 0.05)\n"
           "  --help         this text\n"
           "Without arguments the three numbers are read from standard input.\n";
}

// Whole-string conversions: trailing junk, empty strings and overflow are errors.
bool parse_double(const std::string& text, double& out) {
    if (text.empty()) return false;
    char* end = nullptr;
    errno = 0;
    out = std::strtod(text.c_str(), &end);
    return errno == 0 && *end == '\0' && out == out && out - out == 0; // rejects NaN and infinity
}

bool parse_long(const std::string& text, long long& out) {
    if (text.empty()) return false;
    char* end = nullptr;
    errno = 0;
    out = std::strtoll(text.c_str(), &end, 10);
    return errno == 0 && *end == '\0';
}

bool ends_with(const std::string& text, const std::string& suffix) {
    return text.size() >= suffix.size() && text.compare(text.size() - suffix.size(), suffix.size(), suffix) == 0;
}

std::string default_stem(double frequency, int octaves, std::uint32_t seed) {
    char buffer[96];
    std::snprintf(buffer, sizeof buffer, "f%go%d_%lu", frequency, octaves, static_cast<unsigned long>(seed));
    return buffer;
}

bool fail(const std::string& message) {
    std::cerr << "example: " << message << '\n';
    return false;
}

} // namespace

int main(int argc, char* argv[]) {
    std::vector<std::string> positional;
    noise_image::Settings settings;
    bool palette_given = false;
    bool png = false;
    bool format_given = false;
    long long frames = 0;
    double z_step = 0.05;

    // Options and positional arguments may be mixed; `--name value` and `--name=value` both work.
    for (int a = 1; a < argc; ++a) {
        std::string arg = argv[a];
        if (arg == "-h") arg = "--help";
        if (arg.rfind("--", 0) != 0) {
            positional.push_back(arg);
            continue;
        }
        std::string value;
        bool has_value = false;
        const std::size_t eq = arg.find('=');
        if (eq != std::string::npos) {
            value = arg.substr(eq + 1);
            arg = arg.substr(0, eq);
            has_value = true;
        }
        auto need_value = [&]() -> bool {
            if (has_value) return true;
            if (a + 1 >= argc) return fail(arg + " needs a value");
            value = argv[++a];
            return true;
        };
        if (arg == "--help" || arg == "-h") {
            usage(std::cout);
            return 0;
        } else if (arg == "--shade") {
            settings.shade = true;
        } else if (arg == "--tile") {
            settings.tile = true;
        } else if (arg == "--mode") {
            if (!need_value()) return 1;
            if (!noise_image::parse_mode(value, settings.mode)) { fail("unknown mode '" + value + "'"); return 1; }
        } else if (arg == "--palette") {
            if (!need_value()) return 1;
            if (!noise_image::parse_palette(value, settings.palette)) { fail("unknown palette '" + value + "'"); return 1; }
            palette_given = true;
        } else if (arg == "--format") {
            if (!need_value()) return 1;
            if (value != "png" && value != "bmp") { fail("format must be bmp or png"); return 1; }
            png = value == "png";
            format_given = true;
        } else if (arg == "--size") {
            if (!need_value()) return 1;
            long long n = 0;
            if (!parse_long(value, n) || n < 16 || n > 4096) { fail("--size must be an integer in [16, 4096]"); return 1; }
            settings.size = static_cast<int>(n);
        } else if (arg == "--z") {
            if (!need_value()) return 1;
            if (!parse_double(value, settings.z) || settings.z < -1e6 || settings.z > 1e6) {
                fail("--z must be a number in [-1e6, 1e6]");
                return 1;
            }
            settings.slice = true;
        } else if (arg == "--z-step") {
            if (!need_value()) return 1;
            if (!parse_double(value, z_step) || z_step < -1e3 || z_step > 1e3) {
                fail("--z-step must be a number in [-1000, 1000]");
                return 1;
            }
        } else if (arg == "--frames") {
            if (!need_value()) return 1;
            if (!parse_long(value, frames) || frames < 1 || frames > kMaxFrames) {
                fail("--frames must be an integer in [1, " + std::to_string(kMaxFrames) + "]");
                return 1;
            }
            settings.slice = true;
        } else {
            fail("unknown option '" + arg + "'");
            usage(std::cerr);
            return 1;
        }
    }

    std::string freq_text, octave_text, seed_text, output;
    if (positional.empty() && argc == 1) {
        std::cout << "frequency (" << kMinFrequency << " to " << kMaxFrequency << "): " << std::flush;
        std::cin >> freq_text;
        std::cout << "octaves (" << kMinOctaves << " to " << kMaxOctaves << "): " << std::flush;
        std::cin >> octave_text;
        std::cout << "seed (0 to 4294967295): " << std::flush;
        std::cin >> seed_text;
    } else if (positional.size() == 3 || positional.size() == 4) {
        freq_text = positional[0];
        octave_text = positional[1];
        seed_text = positional[2];
        if (positional.size() == 4) output = positional[3];
    } else {
        usage(std::cerr);
        return 1;
    }

    double frequency = 0;
    long long octaves = 0;
    long long seed = 0;
    if (!parse_double(freq_text, frequency) || !parse_long(octave_text, octaves) || !parse_long(seed_text, seed)) {
        std::cerr << "example: FREQUENCY must be a number and OCTAVES and SEED integers\n";
        usage(std::cerr);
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
    settings.frequency = frequency;
    settings.octaves = static_cast<int>(octaves);
    settings.seed = static_cast<std::uint32_t>(seed);
    if (!palette_given) settings.palette = noise_image::default_palette(settings.mode);
    if (settings.tile) settings.frequency = std::max(1.0, std::round(settings.frequency));

    // The output format follows an explicit extension, then --format, then BMP.
    if (!output.empty() && !format_given) {
        if (ends_with(output, ".png")) png = true;
        else if (ends_with(output, ".bmp")) png = false;
    }
    const std::string extension = png ? ".png" : ".bmp";
    std::string stem;
    if (output.empty()) {
        stem = default_stem(settings.frequency, settings.octaves, settings.seed);
    } else if (ends_with(output, ".png") || ends_with(output, ".bmp")) {
        stem = output.substr(0, output.size() - 4);
    } else {
        stem = output;
    }

    std::cout << "frequency = " << settings.frequency << ", octaves = " << settings.octaves << ", seed = " << settings.seed;
    if (settings.mode != noise_image::Mode::Fbm) std::cout << ", mode = " << noise_image::name(settings.mode);
    if (settings.palette != noise_image::Palette::Grey) std::cout << ", palette = " << noise_image::name(settings.palette);
    std::cout << '\n';

    const long long count = frames > 0 ? frames : 1;
    for (long long frame = 0; frame < count; ++frame) {
        if (frames > 0) settings.z = settings.z + (frame == 0 ? 0.0 : z_step);
        std::string path = stem;
        if (frames > 0) {
            char suffix[32];
            std::snprintf(suffix, sizeof suffix, "_%04lld", frame);
            path += suffix;
        }
        path += extension;
        const bool plain_grey = settings.palette == noise_image::Palette::Grey && !settings.shade;
        const std::vector<std::uint8_t> pixels = plain_grey ? noise_image::render(settings) : noise_image::render_rgb(settings);
        bool ok = false;
        if (plain_grey) {
            std::vector<std::uint8_t> rgb;
            rgb.reserve(pixels.size() * 3);
            for (const std::uint8_t g : pixels) rgb.insert(rgb.end(), {g, g, g});
            ok = png ? noise_image::write_png_rgb(path, settings.size, settings.size, rgb)
                     : noise_image::write_bmp(path, settings.size, settings.size, pixels);
        } else {
            ok = png ? noise_image::write_png_rgb(path, settings.size, settings.size, pixels)
                     : noise_image::write_bmp_rgb(path, settings.size, settings.size, pixels);
        }
        if (!ok) {
            std::cerr << "example: could not write " << path << '\n';
            return 1;
        }
        std::cout << "wrote " << path << " (" << settings.size << " x " << settings.size << ")\n";
    }
    return 0;
}
