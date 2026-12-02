// SPDX-License-Identifier: MIT
//
// Constant tables shared by the encoder and the decoder (ITU-T T.81).
#pragma once

#include <array>
#include <cstdint>
#include <vector>

namespace jpegcodec {

namespace detail {

// Builds the zig-zag sequence of T.81 Figure A.6 by walking the 15
// anti-diagonals (row + column = d) of the 8x8 block, alternating direction.
constexpr std::array<std::uint8_t, 64> make_zigzag() {
    std::array<std::uint8_t, 64> order{};
    int k = 0;
    for (int d = 0; d < 15; ++d) {
        const int first_row = d < 8 ? 0 : d - 7;
        const int last_row = d < 8 ? d : 7;
        for (int i = 0; i <= last_row - first_row; ++i) {
            // Odd diagonals are traversed downwards (row increasing), even ones upwards.
            const int row = (d % 2 == 1) ? first_row + i : last_row - i;
            order[static_cast<std::size_t>(k++)] = static_cast<std::uint8_t>(row * 8 + (d - row));
        }
    }
    return order;
}

}  // namespace detail

// kZigzag[k] is the row-major index (8 * row + column) of the k-th coefficient
// of a block in zig-zag order. Row = vertical frequency, column = horizontal.
inline constexpr std::array<std::uint8_t, 64> kZigzag = detail::make_zigzag();

// The example quantisation tables of T.81 Annex K.1 (Tables K.1 and K.2),
// row-major. They were derived from visibility thresholds and are what nearly
// every JPEG encoder scales to implement a "quality" setting.
extern const std::array<std::uint16_t, 64> kAnnexKLuminanceQuant;
extern const std::array<std::uint16_t, 64> kAnnexKChrominanceQuant;

// Scales an Annex K table to a quality in 1..100 with the convention of the
// Independent JPEG Group software (and therefore of libjpeg, Pillow, GIMP...):
//   s = 5000 / q for q < 50, s = 200 - 2 q otherwise;  Q' = (Q s + 50) / 100,
// clamped to 1..255 so the result is a baseline (8-bit) table. Quality 50
// reproduces Annex K exactly and quality 100 gives an all-ones table.
std::array<std::uint16_t, 64> scale_quant_table(const std::array<std::uint16_t, 64>& base, int quality);

// A Huffman table in the form a DHT segment carries it: counts[i] codes of
// length i + 1 bits, and the symbols listed in order of increasing code.
struct HuffmanSpec {
    std::array<std::uint8_t, 16> counts;
    std::vector<std::uint8_t> symbols;
};

// The "typical" Huffman tables of T.81 Annex K.3 (Tables K.3 to K.6).
extern const HuffmanSpec kAnnexKDcLuminance;
extern const HuffmanSpec kAnnexKDcChrominance;
extern const HuffmanSpec kAnnexKAcLuminance;
extern const HuffmanSpec kAnnexKAcChrominance;

}  // namespace jpegcodec
