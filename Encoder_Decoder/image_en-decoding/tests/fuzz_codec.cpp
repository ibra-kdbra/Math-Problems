// SPDX-License-Identifier: MIT
//
// Deterministic mutation fuzzer, meant to be built with AddressSanitizer and
// UndefinedBehaviorSanitizer (`make sanitize` -> bin/asan/fuzz_codec).
//
//   fuzz_codec [--iterations N] [--seed S] [--save-case PATH] seed-file...
//
// First, every proper prefix of every JPEG seed is decoded and must be
// rejected: a file cut anywhere, even just before its final EOI marker, is
// truncated and has to be reported as such.
//
// Seed files that start with "BM" exercise read_bmp -> encode_jpeg ->
// decode_jpeg (the round trip of any BMP that parses must decode again);
// all other seeds exercise decode_jpeg. Each iteration applies 1-4 random
// mutations (bit flips, byte overwrites, truncation, deletion, duplication,
// 16-bit header field overwrites, inserted markers) to one seed. Every case
// must either succeed or throw CodecError: any other exception exits with
// status 1, and a sanitizer report aborts the process. The mutation
// sequence depends only on --seed, so a failing run can be replayed exactly.
#include <algorithm>
#include <chrono>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <exception>
#include <stdexcept>
#include <string>
#include <vector>

#include "bmp.hpp"
#include "codec_error.hpp"
#include "file_io.hpp"
#include "jpeg_decode.hpp"
#include "jpeg_encode.hpp"

namespace {

// SplitMix64: tiny, fast and identical on every platform (unlike the
// distributions of <random>, whose output is implementation-defined).
class Rng {
public:
    explicit Rng(std::uint64_t seed) : state_(seed) {}
    std::uint64_t next() {
        std::uint64_t z = (state_ += 0x9E3779B97F4A7C15ull);
        z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9ull;
        z = (z ^ (z >> 27)) * 0x94D049BB133111EBull;
        return z ^ (z >> 31);
    }
    std::size_t below(std::size_t n) { return n == 0 ? 0 : static_cast<std::size_t>(next() % n); }

private:
    std::uint64_t state_;
};

// Header fields live near the start of the file; aim half the point
// mutations there so that table and frame parsing get exercised hard.
std::size_t pick_position(const std::vector<std::uint8_t>& data, Rng& rng) {
    const std::size_t header_span = std::min<std::size_t>(data.size(), 700);
    return (rng.below(2) == 0) ? rng.below(header_span) : rng.below(data.size());
}

void mutate(std::vector<std::uint8_t>& data, Rng& rng) {
    static const std::uint8_t interesting_bytes[] = {0x00, 0x01, 0x02, 0x0F, 0x10, 0x11, 0x22, 0x3F,
                                                     0x40, 0x7F, 0x80, 0xC0, 0xFE, 0xFF};
    static const std::uint16_t interesting_words[] = {0, 1, 2, 3, 8, 16, 63, 64, 255, 256, 0x7FFF, 0x8000, 0xFFFE, 0xFFFF};
    static const std::uint8_t markers[] = {0xC0, 0xC1, 0xC2, 0xC4, 0xD0, 0xD1, 0xD7, 0xD8, 0xD9,
                                           0xDA, 0xDB, 0xDC, 0xDD, 0xE0, 0xEE, 0xFE, 0x00, 0xFF};
    const std::size_t count = 1 + rng.below(4);
    for (std::size_t m = 0; m < count && !data.empty(); ++m) {
        switch (rng.below(8)) {
        case 0:  // flip one bit
            data[pick_position(data, rng)] ^= static_cast<std::uint8_t>(1u << rng.below(8));
            break;
        case 1:  // random byte
            data[pick_position(data, rng)] = static_cast<std::uint8_t>(rng.next());
            break;
        case 2:  // boundary-value byte
            data[pick_position(data, rng)] = interesting_bytes[rng.below(sizeof interesting_bytes)];
            break;
        case 3:  // truncate
            data.resize(rng.below(data.size()));
            break;
        case 4: {  // delete a short range
            const std::size_t at = rng.below(data.size());
            const std::size_t length = std::min<std::size_t>(1 + rng.below(16), data.size() - at);
            data.erase(data.begin() + static_cast<std::ptrdiff_t>(at), data.begin() + static_cast<std::ptrdiff_t>(at + length));
            break;
        }
        case 5: {  // duplicate a range somewhere else
            const std::size_t from = rng.below(data.size());
            const std::size_t length = std::min<std::size_t>(1 + rng.below(64), data.size() - from);
            const std::vector<std::uint8_t> chunk(data.begin() + static_cast<std::ptrdiff_t>(from),
                                                  data.begin() + static_cast<std::ptrdiff_t>(from + length));
            const std::size_t to = rng.below(data.size() + 1);
            data.insert(data.begin() + static_cast<std::ptrdiff_t>(to), chunk.begin(), chunk.end());
            break;
        }
        case 6: {  // big-endian 16-bit boundary value (lengths, sizes)
            if (data.size() < 2) break;
            const std::size_t at = std::min(pick_position(data, rng), data.size() - 2);
            const std::uint16_t word = rng.below(4) == 0 ? static_cast<std::uint16_t>(rng.next())
                                                          : interesting_words[rng.below(sizeof interesting_words / 2)];
            data[at] = static_cast<std::uint8_t>(word >> 8);
            data[at + 1] = static_cast<std::uint8_t>(word & 0xFF);
            break;
        }
        default: {  // insert a marker
            const std::size_t at = rng.below(data.size() + 1);
            const std::uint8_t code = rng.below(4) == 0 ? static_cast<std::uint8_t>(rng.next()) : markers[rng.below(sizeof markers)];
            const std::uint8_t marker[2] = {0xFF, code};
            data.insert(data.begin() + static_cast<std::ptrdiff_t>(at), marker, marker + 2);
            break;
        }
        }
    }
}

jpegcodec::DecodeOptions fuzz_decode_options() {
    jpegcodec::DecodeOptions options;
    options.max_pixels = std::uint64_t{1} << 20;  // keep every case fast
    return options;
}

bool is_bmp(const std::vector<std::uint8_t>& data) { return data.size() >= 2 && data[0] == 'B' && data[1] == 'M'; }

// Runs one case. Returns true if the input was accepted. Errors other than
// CodecError propagate to main and fail the run.
bool run_case(const std::vector<std::uint8_t>& input, bool bmp_seed, Rng& rng) {
    if (!bmp_seed) {
        try {
            jpegcodec::decode_jpeg(input, fuzz_decode_options());
            return true;
        } catch (const jpegcodec::CodecError&) {
            return false;
        }
    }
    jpegcodec::RgbImage image;
    try {
        image = jpegcodec::read_bmp(input);
    } catch (const jpegcodec::CodecError&) {
        return false;
    }
    if (static_cast<std::uint64_t>(image.width) * static_cast<std::uint64_t>(image.height) > (1u << 20)) return true;
    jpegcodec::EncodeOptions options;
    options.quality = 1 + static_cast<int>(rng.below(100));
    options.sampling = static_cast<jpegcodec::ChromaSampling>(rng.below(5));
    const std::vector<std::uint8_t> jpeg = jpegcodec::encode_jpeg(image, options);
    // Anything the encoder writes must decode again (CodecError here is a bug).
    const jpegcodec::DecodedJpeg decoded = jpegcodec::decode_jpeg(jpeg, fuzz_decode_options());
    if (decoded.image.width != image.width || decoded.image.height != image.height)
        throw std::runtime_error("round trip changed the image size");
    return true;
}

}  // namespace

int main(int argc, char** argv) {
    long iterations = 20000;
    std::uint64_t seed = 1;
    std::string save_case;
    std::vector<std::string> seed_paths;
    for (int i = 1; i < argc; ++i) {
        const std::string arg = argv[i];
        if (arg == "--iterations" && i + 1 < argc) {
            iterations = std::strtol(argv[++i], nullptr, 10);
        } else if (arg == "--seed" && i + 1 < argc) {
            seed = std::strtoull(argv[++i], nullptr, 10);
        } else if (arg == "--save-case" && i + 1 < argc) {
            save_case = argv[++i];
        } else if (!arg.empty() && arg[0] == '-') {
            std::fprintf(stderr, "usage: fuzz_codec [--iterations N] [--seed S] [--save-case PATH] seed-file...\n");
            return 2;
        } else {
            seed_paths.push_back(arg);
        }
    }
    if (seed_paths.empty()) {
        std::fprintf(stderr, "fuzz_codec: no seed files given\n");
        return 2;
    }

    std::vector<std::vector<std::uint8_t>> seeds;
    Rng rng(seed);
    try {
        for (const std::string& path : seed_paths) {
            seeds.push_back(jpegcodec::read_file(path));
            // The unmodified seeds must be valid.
            if (!run_case(seeds.back(), is_bmp(seeds.back()), rng)) {
                std::fprintf(stderr, "fuzz_codec: seed %s is not accepted by the codec\n", path.c_str());
                return 1;
            }
        }
    } catch (const std::exception& error) {
        std::fprintf(stderr, "fuzz_codec: seed check failed: %s\n", error.what());
        return 1;
    }

    long prefixes = 0;
    for (std::size_t s = 0; s < seeds.size(); ++s) {
        if (is_bmp(seeds[s])) continue;
        for (std::size_t length = 0; length < seeds[s].size(); ++length, ++prefixes) {
            const std::vector<std::uint8_t> prefix(seeds[s].begin(), seeds[s].begin() + static_cast<std::ptrdiff_t>(length));
            bool accepted_prefix = false;
            try {
                accepted_prefix = run_case(prefix, false, rng);
            } catch (const std::exception& error) {
                std::fprintf(stderr, "fuzz_codec: %s cut to %zu bytes: unexpected exception: %s\n", seed_paths[s].c_str(),
                             length, error.what());
                return 1;
            }
            if (accepted_prefix) {
                std::fprintf(stderr, "fuzz_codec: %s cut to %zu bytes was accepted\n", seed_paths[s].c_str(), length);
                return 1;
            }
        }
    }

    long accepted = 0;
    double slowest_ms = 0.0;
    long slowest_case = -1;
    const auto start = std::chrono::steady_clock::now();
    for (long i = 0; i < iterations; ++i) {
        const std::size_t which = static_cast<std::size_t>(i) % seeds.size();
        std::vector<std::uint8_t> data = seeds[which];
        mutate(data, rng);
        if (!save_case.empty()) jpegcodec::write_file(save_case, data);
        const auto case_start = std::chrono::steady_clock::now();
        try {
            if (run_case(data, is_bmp(seeds[which]), rng)) ++accepted;
        } catch (const std::exception& error) {
            std::fprintf(stderr, "fuzz_codec: case %ld (seed file %s, --seed %llu): unexpected exception: %s\n", i,
                         seed_paths[which].c_str(), static_cast<unsigned long long>(seed), error.what());
            return 1;
        }
        const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - case_start).count();
        if (ms > slowest_ms) {
            slowest_ms = ms;
            slowest_case = i;
        }
    }
    const double seconds = std::chrono::duration<double>(std::chrono::steady_clock::now() - start).count();
    std::printf("fuzz_codec: all %ld truncated prefixes rejected; %ld mutated cases from %zu seeds in %.1f s: "
                "%ld accepted, %ld rejected cleanly; slowest case %ld took %.1f ms\n",
                prefixes, iterations, seeds.size(), seconds, accepted, iterations - accepted, slowest_case, slowest_ms);
    return 0;
}
