// Equa Plot: a small PNG encoder (8-bit RGB), used for screenshots.
// SPDX-License-Identifier: MIT
//
// The image data is filtered per row (None, Sub or Up, whichever has the
// smallest sum of absolute values) and compressed with LZ77 and the fixed
// Huffman code of DEFLATE (RFC 1951) in a zlib container (RFC 1950). Flat
// areas, which most plots consist of, shrink to a few bytes.
#pragma once

#include <cstdint>
#include <string>
#include <vector>

namespace equaplot {

// Encodes width*height pixels of 3 bytes each (R, G, B), rows from the top.
// Returns an empty vector if the dimensions are not positive or too large for
// the buffer (`rgb_size` is the number of bytes at `rgb`).
std::vector<std::uint8_t> encode_png(const std::uint8_t* rgb, std::size_t rgb_size, int width, int height);

// CRC-32 (ISO 3309, as used by PNG) and Adler-32 (RFC 1950) of a byte range.
std::uint32_t crc32(const std::uint8_t* data, std::size_t size, std::uint32_t crc = 0);
std::uint32_t adler32(const std::uint8_t* data, std::size_t size, std::uint32_t adler = 1);

}  // namespace equaplot
