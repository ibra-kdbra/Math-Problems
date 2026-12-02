// SPDX-License-Identifier: MIT
//
// Baseline (SOF0) JFIF encoder: YCbCr colour, Annex K quantisation tables
// scaled by a quality factor, the Annex K "typical" Huffman tables.
#pragma once

#include <cstdint>
#include <string>
#include <vector>

#include "rgb_image.hpp"

namespace jpegcodec {

// Chroma subsampling, named in the usual J:a:b notation. The luma sampling
// factors (H x V) are 1x1, 2x1, 2x2, 4x1 and 1x2 respectively; both chroma
// components are always 1x1, so one chroma sample covers H x V pixels.
enum class ChromaSampling { S444, S422, S420, S411, S440 };

struct EncodeOptions {
    int quality = 90;  // 1 (smallest file) .. 100 (best quality)
    ChromaSampling sampling = ChromaSampling::S420;
};

// Parses "4:4:4", "4:2:2", "4:2:0", "4:1:1" or "4:4:0"; returns false otherwise.
bool parse_chroma_sampling(const std::string& text, ChromaSampling& sampling);
std::string chroma_sampling_name(ChromaSampling sampling);

// Encodes an RGB image as a complete baseline JFIF file. Throws CodecError for
// an empty or oversized (> 65535 pixels per side) image or a bad quality.
std::vector<std::uint8_t> encode_jpeg(const RgbImage& image, const EncodeOptions& options = {});

}  // namespace jpegcodec
