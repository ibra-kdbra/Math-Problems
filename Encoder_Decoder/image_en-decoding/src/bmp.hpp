// SPDX-License-Identifier: MIT
//
// Minimal reader and writer for uncompressed 24-bit Windows bitmaps.
#pragma once

#include <cstdint>
#include <vector>

#include "rgb_image.hpp"

namespace jpegcodec {

// Parses a complete BMP file held in memory. Accepted: 24 bits per pixel,
// BI_RGB (uncompressed), with any of the common DIB headers -- the 12-byte
// OS/2 BITMAPCOREHEADER, the 40-byte BITMAPINFOHEADER and its V2/V3/V4/V5
// extensions (52, 56, 108, 124 bytes) and the 64-byte OS/2 2.x header.
// Bottom-up (positive height) and top-down (negative height) row orders are
// both handled. Anything else throws CodecError with an explanation.
RgbImage read_bmp(const std::vector<std::uint8_t>& file);

// Serialises an image as a bottom-up, 24-bit BMP with a BITMAPINFOHEADER,
// the variant every image tool understands.
std::vector<std::uint8_t> write_bmp(const RgbImage& image);

}  // namespace jpegcodec
