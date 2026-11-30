// SPDX-License-Identifier: MIT
//
// JPEG decoder for the Huffman-coded DCT processes of ITU-T T.81 with 8-bit
// samples: baseline sequential (SOF0), extended sequential (SOF1) and
// progressive (SOF2), for greyscale and three-component (YCbCr, or RGB when an
// Adobe APP14 marker says so) images with any sampling factors 1..4.
#pragma once

#include <cstddef>
#include <cstdint>
#include <string>
#include <vector>

#include "rgb_image.hpp"

namespace jpegcodec {

struct DecodeOptions {
    // Images with more pixels than this are refused before any large buffer
    // is allocated (protects against hostile headers). 2^27 is ~134 megapixels.
    std::uint64_t max_pixels = std::uint64_t{1} << 27;
};

enum class CodingProcess { Baseline, ExtendedSequential, Progressive };
enum class ColourSpace { Greyscale, YCbCr, Rgb };

struct ComponentInfo {
    int id;
    int h_sampling;
    int v_sampling;
};

// Facts about the decoded stream, mainly for reporting.
struct JpegInfo {
    int width = 0;
    int height = 0;
    CodingProcess process = CodingProcess::Baseline;
    ColourSpace colour_space = ColourSpace::YCbCr;
    std::vector<ComponentInfo> components;
    int scans = 0;
    int restart_interval = 0;  // in MCUs; 0 = no restart markers

    // "4:2:0", "4:4:4", ... or the raw factors ("1x2,1x1,1x1") when unusual.
    std::string sampling_name() const;
    std::string process_name() const;
};

struct DecodedJpeg {
    RgbImage image;  // greyscale images are expanded to R = G = B
    JpegInfo info;
};

// Decodes a complete JPEG file held in memory. Throws CodecError for
// malformed, truncated or unsupported input (12-bit, lossless, hierarchical,
// arithmetic-coded, CMYK...).
DecodedJpeg decode_jpeg(const std::uint8_t* data, std::size_t size, const DecodeOptions& options = {});

inline DecodedJpeg decode_jpeg(const std::vector<std::uint8_t>& file, const DecodeOptions& options = {}) {
    return decode_jpeg(file.data(), file.size(), options);
}

}  // namespace jpegcodec
