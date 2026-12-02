// Equa Plot: a small PNG encoder (8-bit RGB), used for screenshots.
// SPDX-License-Identifier: MIT
#include "png.hpp"

#include <algorithm>
#include <array>
#include <cstdlib>

namespace equaplot {
namespace {

// Largest image the encoder accepts, in pixels per side.
constexpr int kMaxSide = 32768;

// Writes bits least significant first, as DEFLATE requires.
class BitWriter {
public:
    explicit BitWriter(std::vector<std::uint8_t>& out) : out_(out) {}

    void bits(std::uint32_t value, int count) {
        buffer_ |= static_cast<std::uint64_t>(value) << filled_;
        filled_ += count;
        while (filled_ >= 8) {
            out_.push_back(static_cast<std::uint8_t>(buffer_ & 0xFF));
            buffer_ >>= 8;
            filled_ -= 8;
        }
    }

    // Huffman codes are packed starting with their most significant bit.
    void code(std::uint32_t code, int length) {
        std::uint32_t reversed = 0;
        for (int i = 0; i < length; ++i) reversed |= ((code >> i) & 1u) << (length - 1 - i);
        bits(reversed, length);
    }

    void flush() {
        if (filled_ > 0) bits(0, 8 - filled_);
    }

private:
    std::vector<std::uint8_t>& out_;
    std::uint64_t buffer_ = 0;
    int filled_ = 0;
};

// The fixed literal/length code of RFC 1951, section 3.2.6.
void put_symbol(BitWriter& w, unsigned symbol) {
    if (symbol < 144) w.code(0x30 + symbol, 8);
    else if (symbol < 256) w.code(0x190 + (symbol - 144), 9);
    else if (symbol < 280) w.code(symbol - 256, 7);
    else w.code(0xC0 + (symbol - 280), 8);
}

constexpr std::array<unsigned, 29> kLengthBase = {3,  4,  5,  6,  7,  8,  9,  10, 11,  13,  15,  17,  19,  23, 27,
                                                  31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258};
constexpr std::array<int, 29> kLengthExtra = {0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2,
                                              2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0};
constexpr std::array<unsigned, 30> kDistanceBase = {1,   2,   3,   4,   5,   7,    9,    13,   17,   25,
                                                    33,  49,  65,  97,  129, 193,  257,  385,  513,  769,
                                                    1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577};
constexpr std::array<int, 30> kDistanceExtra = {0, 0, 0, 0, 1, 1, 2, 2,  3,  3,  4,  4,  5,  5,  6,
                                                6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13};

void put_match(BitWriter& w, unsigned length, unsigned distance) {
    std::size_t lc = kLengthBase.size() - 1;
    while (kLengthBase[lc] > length) --lc;
    put_symbol(w, 257 + static_cast<unsigned>(lc));
    if (kLengthExtra[lc] > 0) w.bits(length - kLengthBase[lc], kLengthExtra[lc]);
    std::size_t dc = kDistanceBase.size() - 1;
    while (kDistanceBase[dc] > distance) --dc;
    w.code(static_cast<std::uint32_t>(dc), 5);
    if (kDistanceExtra[dc] > 0) w.bits(distance - kDistanceBase[dc], kDistanceExtra[dc]);
}

// One DEFLATE block with the fixed code. Matches are found through a table
// that remembers the last position of every 3-byte hash.
std::vector<std::uint8_t> deflate_fixed(const std::vector<std::uint8_t>& data) {
    std::vector<std::uint8_t> out;
    BitWriter w(out);
    w.bits(1, 1);  // final block
    w.bits(1, 2);  // fixed Huffman codes

    constexpr std::size_t kHashSize = 1 << 15;
    constexpr unsigned kWindow = 32768;
    constexpr unsigned kMaxMatch = 258;
    std::vector<std::int64_t> head(kHashSize, -1);
    auto hash_at = [&](std::size_t i) {
        return ((static_cast<std::size_t>(data[i]) << 10) ^ (static_cast<std::size_t>(data[i + 1]) << 5) ^ data[i + 2]) & (kHashSize - 1);
    };

    std::size_t i = 0;
    const std::size_t n = data.size();
    while (i < n) {
        unsigned best_length = 0, best_distance = 0;
        if (i + 3 <= n) {
            const std::size_t h = hash_at(i);
            const std::int64_t candidate = head[h];
            head[h] = static_cast<std::int64_t>(i);
            if (candidate >= 0 && i - static_cast<std::size_t>(candidate) <= kWindow) {
                const std::size_t c = static_cast<std::size_t>(candidate);
                unsigned length = 0;
                while (length < kMaxMatch && i + length < n && data[c + length] == data[i + length]) ++length;
                if (length >= 4) {
                    best_length = length;
                    best_distance = static_cast<unsigned>(i - c);
                }
            }
        }
        if (best_length > 0) {
            put_match(w, best_length, best_distance);
            // Register the skipped positions so later runs can refer to them.
            for (std::size_t k = 1; k < best_length && i + k + 3 <= n; ++k) head[hash_at(i + k)] = static_cast<std::int64_t>(i + k);
            i += best_length;
        } else {
            put_symbol(w, data[i]);
            ++i;
        }
    }
    put_symbol(w, 256);  // end of block
    w.flush();
    return out;
}

void put_u32(std::vector<std::uint8_t>& out, std::uint32_t v) {
    for (int shift = 24; shift >= 0; shift -= 8) out.push_back(static_cast<std::uint8_t>((v >> shift) & 0xFF));
}

void put_chunk(std::vector<std::uint8_t>& out, const char (&type)[5], const std::vector<std::uint8_t>& body) {
    put_u32(out, static_cast<std::uint32_t>(body.size()));
    const std::size_t start = out.size();
    for (int i = 0; i < 4; ++i) out.push_back(static_cast<std::uint8_t>(type[i]));
    out.insert(out.end(), body.begin(), body.end());
    put_u32(out, crc32(out.data() + start, out.size() - start));
}

}  // namespace

std::uint32_t crc32(const std::uint8_t* data, std::size_t size, std::uint32_t crc) {
    static const std::array<std::uint32_t, 256> table = [] {
        std::array<std::uint32_t, 256> t{};
        for (std::uint32_t n = 0; n < 256; ++n) {
            std::uint32_t c = n;
            for (int k = 0; k < 8; ++k) c = (c & 1u) ? 0xEDB88320u ^ (c >> 1) : c >> 1;
            t[n] = c;
        }
        return t;
    }();
    std::uint32_t c = ~crc;
    for (std::size_t i = 0; i < size; ++i) c = table[(c ^ data[i]) & 0xFF] ^ (c >> 8);
    return ~c;
}

std::uint32_t adler32(const std::uint8_t* data, std::size_t size, std::uint32_t adler) {
    std::uint32_t a = adler & 0xFFFF, b = adler >> 16;
    for (std::size_t i = 0; i < size; ++i) {
        a = (a + data[i]) % 65521;
        b = (b + a) % 65521;
    }
    return (b << 16) | a;
}

std::vector<std::uint8_t> encode_png(const std::uint8_t* rgb, std::size_t rgb_size, int width, int height) {
    if (width <= 0 || height <= 0 || width > kMaxSide || height > kMaxSide) return {};
    const std::size_t stride = static_cast<std::size_t>(width) * 3;
    if (rgb == nullptr || rgb_size < stride * static_cast<std::size_t>(height)) return {};

    // Filtered scanlines: a filter byte, then the row.
    std::vector<std::uint8_t> raw;
    raw.reserve((stride + 1) * static_cast<std::size_t>(height));
    std::vector<std::uint8_t> sub(stride), up(stride);
    for (int y = 0; y < height; ++y) {
        const std::uint8_t* row = rgb + static_cast<std::size_t>(y) * stride;
        const std::uint8_t* above = y > 0 ? row - stride : nullptr;
        long cost_none = 0, cost_sub = 0, cost_up = 0;
        for (std::size_t i = 0; i < stride; ++i) {
            sub[i] = static_cast<std::uint8_t>(row[i] - (i >= 3 ? row[i - 3] : 0));
            up[i] = static_cast<std::uint8_t>(row[i] - (above != nullptr ? above[i] : 0));
            cost_none += std::abs(static_cast<std::int8_t>(row[i]));
            cost_sub += std::abs(static_cast<std::int8_t>(sub[i]));
            cost_up += std::abs(static_cast<std::int8_t>(up[i]));
        }
        if (cost_sub <= cost_none && cost_sub <= cost_up) {
            raw.push_back(1);
            raw.insert(raw.end(), sub.begin(), sub.end());
        } else if (cost_up < cost_none) {
            raw.push_back(2);
            raw.insert(raw.end(), up.begin(), up.end());
        } else {
            raw.push_back(0);
            raw.insert(raw.end(), row, row + stride);
        }
    }

    std::vector<std::uint8_t> zlib = {0x78, 0x01};
    const std::vector<std::uint8_t> deflated = deflate_fixed(raw);
    zlib.insert(zlib.end(), deflated.begin(), deflated.end());
    put_u32(zlib, adler32(raw.data(), raw.size()));

    std::vector<std::uint8_t> png = {0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A};
    std::vector<std::uint8_t> header;
    put_u32(header, static_cast<std::uint32_t>(width));
    put_u32(header, static_cast<std::uint32_t>(height));
    header.insert(header.end(), {8, 2, 0, 0, 0});  // 8 bits, RGB, deflate, adaptive filtering, no interlace
    put_chunk(png, "IHDR", header);
    put_chunk(png, "IDAT", zlib);
    put_chunk(png, "IEND", {});
    return png;
}

}  // namespace equaplot
