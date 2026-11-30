// SPDX-License-Identifier: MIT
//
// Command-line front end: 24-bit BMP -> baseline JPEG.
#include <cstdio>
#include <exception>
#include <new>
#include <string>
#include <vector>

#include "bmp.hpp"
#include "codec_error.hpp"
#include "file_io.hpp"
#include "jpeg_encode.hpp"

namespace {

constexpr int kExitOk = 0;
constexpr int kExitFailure = 1;
constexpr int kExitUsage = 2;

const char* const kUsage =
    "usage: encoder <input.bmp> [output.jpg] [--quality N] [--444] [--sampling S]\n"
    "\n"
    "Encodes an uncompressed 24-bit BMP (bottom-up or top-down) as a baseline\n"
    "JFIF JPEG. Without an output name the input's extension is replaced by .jpg.\n"
    "\n"
    "  -q, --quality N   1..100, scales the Annex K quantisation tables (default 90)\n"
    "  --444             keep full chroma resolution (same as --sampling 4:4:4)\n"
    "  --sampling S      chroma subsampling: 4:2:0 (default), 4:2:2, 4:4:4,\n"
    "                    4:1:1 or 4:4:0\n"
    "\n"
    "Exit status: 0 success, 1 unreadable/unsupported input or write failure\n"
    "(a message is printed), 2 bad command line.\n";

int usage_error(const std::string& message) {
    std::fprintf(stderr, "encoder: %s\n\n%s", message.c_str(), kUsage);
    return kExitUsage;
}

bool parse_quality(const std::string& text, int& quality) {
    if (text.empty() || text.size() > 3) return false;
    int value = 0;
    for (char ch : text) {
        if (ch < '0' || ch > '9') return false;
        value = value * 10 + (ch - '0');
    }
    if (value < 1 || value > 100) return false;
    quality = value;
    return true;
}

}  // namespace

int main(int argc, char** argv) {
    jpegcodec::EncodeOptions options;
    std::vector<std::string> paths;
    for (int i = 1; i < argc; ++i) {
        const std::string arg = argv[i];
        // Options take their value either as the next argument or after '='.
        const auto value_of = [&](const std::string& name, std::string& value) {
            if (arg == name) {
                if (i + 1 >= argc) return false;
                value = argv[++i];
                return true;
            }
            value = arg.substr(name.size() + 1);
            return true;
        };
        std::string value;
        if (arg == "-h" || arg == "--help") {
            std::fputs(kUsage, stdout);
            return kExitOk;
        } else if (arg == "-q" || arg == "--quality" || arg.rfind("--quality=", 0) == 0) {
            if (!value_of(arg == "-q" ? "-q" : "--quality", value) || !parse_quality(value, options.quality))
                return usage_error("--quality needs an integer from 1 to 100");
        } else if (arg == "--444") {
            options.sampling = jpegcodec::ChromaSampling::S444;
        } else if (arg == "--sampling" || arg.rfind("--sampling=", 0) == 0) {
            if (!value_of("--sampling", value) || !jpegcodec::parse_chroma_sampling(value, options.sampling))
                return usage_error("--sampling must be one of 4:4:4, 4:2:2, 4:2:0, 4:1:1, 4:4:0");
        } else if (arg.size() > 1 && arg[0] == '-') {
            return usage_error("unknown option '" + arg + "'");
        } else {
            paths.push_back(arg);
        }
    }
    if (paths.empty() || paths.size() > 2) return usage_error("expected an input file and an optional output file");
    const std::string input = paths[0];
    const std::string output = paths.size() == 2 ? paths[1] : jpegcodec::replace_extension(input, ".jpg");

    try {
        const jpegcodec::RgbImage image = jpegcodec::read_bmp(jpegcodec::read_file(input));
        const std::vector<std::uint8_t> jpeg = jpegcodec::encode_jpeg(image, options);
        jpegcodec::write_file(output, jpeg);
        std::printf("%s: %dx%d -> %s (quality %d, %s, %zu bytes)\n", input.c_str(), image.width, image.height,
                    output.c_str(), options.quality, jpegcodec::chroma_sampling_name(options.sampling).c_str(),
                    jpeg.size());
        return kExitOk;
    } catch (const std::bad_alloc&) {
        std::fprintf(stderr, "encoder: %s: out of memory\n", input.c_str());
    } catch (const std::exception& error) {
        std::fprintf(stderr, "encoder: %s: %s\n", input.c_str(), error.what());
    }
    return kExitFailure;
}
