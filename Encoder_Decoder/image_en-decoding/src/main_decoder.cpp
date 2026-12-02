// SPDX-License-Identifier: MIT
//
// Command-line front end: JPEG -> 24-bit BMP.
#include <cstdio>
#include <exception>
#include <new>
#include <string>
#include <vector>

#include "bmp.hpp"
#include "codec_error.hpp"
#include "file_io.hpp"
#include "jpeg_decode.hpp"

namespace {

constexpr int kExitOk = 0;
constexpr int kExitFailure = 1;
constexpr int kExitUsage = 2;

const char* const kUsage =
    "usage: decoder <input.jpg> [output.bmp]\n"
    "\n"
    "Decodes a Huffman-coded JPEG -- baseline (SOF0), extended sequential (SOF1)\n"
    "or progressive (SOF2), 8-bit, greyscale or colour, any chroma subsampling --\n"
    "and writes it as an uncompressed 24-bit BMP. Without an output name the\n"
    "input's extension is replaced by .bmp.\n"
    "\n"
    "Exit status: 0 success, 1 unreadable/malformed/unsupported input or write\n"
    "failure (a message is printed), 2 bad command line.\n";

}  // namespace

int main(int argc, char** argv) {
    std::vector<std::string> paths;
    for (int i = 1; i < argc; ++i) {
        const std::string arg = argv[i];
        if (arg == "-h" || arg == "--help") {
            std::fputs(kUsage, stdout);
            return kExitOk;
        }
        if (arg.size() > 1 && arg[0] == '-') {
            std::fprintf(stderr, "decoder: unknown option '%s'\n\n%s", arg.c_str(), kUsage);
            return kExitUsage;
        }
        paths.push_back(arg);
    }
    if (paths.empty() || paths.size() > 2) {
        std::fputs(kUsage, stderr);
        return kExitUsage;
    }
    const std::string input = paths[0];
    const std::string output = paths.size() == 2 ? paths[1] : jpegcodec::replace_extension(input, ".bmp");

    try {
        const std::vector<std::uint8_t> file = jpegcodec::read_file(input);
        const jpegcodec::DecodedJpeg decoded = jpegcodec::decode_jpeg(file);
        jpegcodec::write_file(output, jpegcodec::write_bmp(decoded.image));
        const jpegcodec::JpegInfo& info = decoded.info;
        const std::string restarts =
            info.restart_interval > 0 ? ", restart interval " + std::to_string(info.restart_interval) : "";
        std::printf("%s: %dx%d %s %s, %d scan%s%s -> %s\n", input.c_str(), info.width, info.height,
                    info.process_name().c_str(), info.sampling_name().c_str(), info.scans, info.scans == 1 ? "" : "s",
                    restarts.c_str(), output.c_str());
        return kExitOk;
    } catch (const std::bad_alloc&) {
        std::fprintf(stderr, "decoder: %s: out of memory\n", input.c_str());
    } catch (const std::exception& error) {
        std::fprintf(stderr, "decoder: %s: %s\n", input.c_str(), error.what());
    }
    return kExitFailure;
}
