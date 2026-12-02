// SPDX-License-Identifier: MIT
//
// Baseline JPEG encoding (T.81 Annex F.1), step by step:
//   1. RGB -> YCbCr (JFIF), padding the image to whole MCUs by repeating the
//      last column and row (padding with edge pixels rather than black keeps
//      the edge blocks smooth, so they cost few bits and show no dark seam);
//   2. chroma downsampling by averaging H x V pixel boxes;
//   3. per 8x8 block: level shift by -128, forward DCT, division by the
//      quantisation table with rounding to the nearest integer;
//   4. Huffman coding of the DC difference and of the zig-zag ordered AC
//      coefficients as (zero run, magnitude category) symbols plus extra bits.
#include "jpeg_encode.hpp"

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdlib>
#include <utility>
#include <vector>

#include "codec_error.hpp"
#include "dct.hpp"
#include "jpeg_tables.hpp"

namespace jpegcodec {
namespace {

struct LumaFactors {
    int h;
    int v;
};

LumaFactors luma_factors(ChromaSampling sampling) {
    switch (sampling) {
    case ChromaSampling::S444:
        return {1, 1};
    case ChromaSampling::S422:
        return {2, 1};
    case ChromaSampling::S420:
        return {2, 2};
    case ChromaSampling::S411:
        return {4, 1};
    case ChromaSampling::S440:
        return {1, 2};
    }
    throw CodecError("unknown chroma sampling");
}

// Code word and length for every symbol of a canonical Huffman table
// (the same assignment the decoder performs, T.81 Annex C).
struct HuffmanCodes {
    std::array<std::uint16_t, 256> code{};
    std::array<std::uint8_t, 256> length{};
};

HuffmanCodes make_codes(const HuffmanSpec& spec) {
    HuffmanCodes codes;
    unsigned code = 0;
    std::size_t k = 0;
    for (int length = 1; length <= 16; ++length) {
        for (int i = 0; i < spec.counts[static_cast<std::size_t>(length - 1)]; ++i) {
            const std::uint8_t symbol = spec.symbols[k++];
            codes.code[symbol] = static_cast<std::uint16_t>(code++);
            codes.length[symbol] = static_cast<std::uint8_t>(length);
        }
        code <<= 1;
    }
    return codes;
}

// Packs bits MSB-first into bytes, stuffing a 0x00 after every 0xFF so that
// the entropy-coded data can never imitate a marker.
class BitWriter {
public:
    explicit BitWriter(std::vector<std::uint8_t>& out) : out_(out) {}

    void put(std::uint32_t bits, int count) {  // count <= 16
        pending_ = (pending_ << count) | (bits & ((1u << count) - 1));
        pending_count_ += count;
        while (pending_count_ >= 8) {
            pending_count_ -= 8;
            const auto byte = static_cast<std::uint8_t>(pending_ >> pending_count_);
            out_.push_back(byte);
            if (byte == 0xFF) out_.push_back(0x00);
        }
        pending_ &= (1u << pending_count_) - 1;
    }

    // Completes the last byte with 1-bits (T.81 F.1.2.3).
    void flush() {
        if (pending_count_ > 0) put((1u << (8 - pending_count_)) - 1, 8 - pending_count_);
    }

private:
    std::vector<std::uint8_t>& out_;
    std::uint32_t pending_ = 0;
    int pending_count_ = 0;
};

// Number of bits needed for |value|: the "magnitude category" SSSS.
int magnitude_category(int value) {
    unsigned magnitude = static_cast<unsigned>(std::abs(value));
    int bits = 0;
    while (magnitude != 0) {
        ++bits;
        magnitude >>= 1;
    }
    return bits;
}

// The extra bits that follow a category: the value itself if positive,
// otherwise value + 2^category - 1 (its one's complement in `category` bits).
std::uint32_t magnitude_bits(int value, int category) {
    return static_cast<std::uint32_t>(value >= 0 ? value : value + (1 << category) - 1);
}

void put_u16(std::vector<std::uint8_t>& out, std::size_t value) {
    out.push_back(static_cast<std::uint8_t>((value >> 8) & 0xFF));
    out.push_back(static_cast<std::uint8_t>(value & 0xFF));
}

void put_segment(std::vector<std::uint8_t>& out, std::uint8_t marker, const std::vector<std::uint8_t>& payload) {
    out.push_back(0xFF);
    out.push_back(marker);
    put_u16(out, payload.size() + 2);  // the length counts itself
    out.insert(out.end(), payload.begin(), payload.end());
}

void append_huffman_table(std::vector<std::uint8_t>& payload, int table_class, int index, const HuffmanSpec& spec) {
    payload.push_back(static_cast<std::uint8_t>(table_class << 4 | index));
    payload.insert(payload.end(), spec.counts.begin(), spec.counts.end());
    payload.insert(payload.end(), spec.symbols.begin(), spec.symbols.end());
}

// A component plane: samples in float, already padded to whole blocks.
struct Plane {
    int width = 0;
    int height = 0;
    std::vector<float> samples;
    float at(int x, int y) const {
        return samples[static_cast<std::size_t>(y) * static_cast<std::size_t>(width) + static_cast<std::size_t>(x)];
    }
};

struct ComponentCoder {
    const Plane* plane;
    const std::array<std::uint16_t, 64>* quant;
    const HuffmanCodes* dc;
    const HuffmanCodes* ac;
    int previous_dc = 0;
};

void encode_block(ComponentCoder& coder, int x0, int y0, BitWriter& writer) {
    float samples[64];
    float coefficients[64];
    for (int y = 0; y < 8; ++y)
        for (int x = 0; x < 8; ++x) samples[y * 8 + x] = coder.plane->at(x0 + x, y0 + y) - 128.0f;
    forward_dct_8x8(samples, coefficients);

    int quantised[64];  // zig-zag order
    for (std::size_t k = 0; k < 64; ++k) {
        const std::size_t n = kZigzag[k];
        quantised[k] = static_cast<int>(std::lround(coefficients[n] / static_cast<float>((*coder.quant)[n])));
    }

    // DC: difference to the previous block's DC of this component.
    const int difference = quantised[0] - coder.previous_dc;
    coder.previous_dc = quantised[0];
    const int dc_category = magnitude_category(difference);
    writer.put(coder.dc->code[static_cast<std::size_t>(dc_category)], coder.dc->length[static_cast<std::size_t>(dc_category)]);
    if (dc_category > 0) writer.put(magnitude_bits(difference, dc_category), dc_category);

    // AC: (run of zeros, category) symbols. Runs longer than 15 are split
    // with ZRL (0xF0); trailing zeros are replaced by a single EOB (0x00).
    int run = 0;
    for (int k = 1; k < 64; ++k) {
        const int value = quantised[k];
        if (value == 0) {
            ++run;
            continue;
        }
        while (run > 15) {
            writer.put(coder.ac->code[0xF0], coder.ac->length[0xF0]);
            run -= 16;
        }
        const int category = magnitude_category(value);
        const auto symbol = static_cast<std::size_t>(run << 4 | category);
        writer.put(coder.ac->code[symbol], coder.ac->length[symbol]);
        writer.put(magnitude_bits(value, category), category);
        run = 0;
    }
    if (run > 0) writer.put(coder.ac->code[0x00], coder.ac->length[0x00]);
}

}  // namespace

bool parse_chroma_sampling(const std::string& text, ChromaSampling& sampling) {
    static const std::pair<const char*, ChromaSampling> names[] = {
        {"4:4:4", ChromaSampling::S444}, {"4:2:2", ChromaSampling::S422}, {"4:2:0", ChromaSampling::S420},
        {"4:1:1", ChromaSampling::S411}, {"4:4:0", ChromaSampling::S440},
    };
    for (const auto& entry : names) {
        if (text == entry.first) {
            sampling = entry.second;
            return true;
        }
    }
    return false;
}

std::string chroma_sampling_name(ChromaSampling sampling) {
    switch (sampling) {
    case ChromaSampling::S444:
        return "4:4:4";
    case ChromaSampling::S422:
        return "4:2:2";
    case ChromaSampling::S420:
        return "4:2:0";
    case ChromaSampling::S411:
        return "4:1:1";
    case ChromaSampling::S440:
        return "4:4:0";
    }
    return "?";
}

std::vector<std::uint8_t> encode_jpeg(const RgbImage& image, const EncodeOptions& options) {
    if (image.width < 1 || image.height < 1 || image.width > 65535 || image.height > 65535)
        throw CodecError("JPEG images must be between 1 and 65535 pixels wide and high");
    if (image.pixels.size() != static_cast<std::size_t>(image.width) * static_cast<std::size_t>(image.height) * 3)
        throw CodecError("image dimensions do not match its pixel buffer");
    if (options.quality < 1 || options.quality > 100) throw CodecError("quality must be between 1 and 100");

    const LumaFactors factors = luma_factors(options.sampling);
    const int mcu_width = 8 * factors.h;
    const int mcu_height = 8 * factors.v;
    const int mcus_across = (image.width + mcu_width - 1) / mcu_width;
    const int mcus_down = (image.height + mcu_height - 1) / mcu_height;
    const int padded_width = mcus_across * mcu_width;
    const int padded_height = mcus_down * mcu_height;

    // 1. Colour conversion (JFIF, BT.601 full range) with edge replication.
    Plane luma{padded_width, padded_height, {}};
    Plane cb_full = luma;
    Plane cr_full = luma;
    const std::size_t padded_count = static_cast<std::size_t>(padded_width) * static_cast<std::size_t>(padded_height);
    luma.samples.resize(padded_count);
    cb_full.samples.resize(padded_count);
    cr_full.samples.resize(padded_count);
    for (int y = 0; y < padded_height; ++y) {
        const int source_y = std::min(y, image.height - 1);
        for (int x = 0; x < padded_width; ++x) {
            const std::size_t source = image.index(std::min(x, image.width - 1), source_y);
            const float r = image.pixels[source];
            const float g = image.pixels[source + 1];
            const float b = image.pixels[source + 2];
            const std::size_t i = static_cast<std::size_t>(y) * static_cast<std::size_t>(padded_width) + static_cast<std::size_t>(x);
            luma.samples[i] = 0.299f * r + 0.587f * g + 0.114f * b;
            cb_full.samples[i] = -0.168736f * r - 0.331264f * g + 0.5f * b + 128.0f;
            cr_full.samples[i] = 0.5f * r - 0.418688f * g - 0.081312f * b + 128.0f;
        }
    }

    // 2. Chroma downsampling: each chroma sample is the mean of an H x V box,
    //    which puts it at the box centre as JFIF prescribes.
    const auto downsample = [&](const Plane& full) {
        Plane reduced{padded_width / factors.h, padded_height / factors.v, {}};
        reduced.samples.resize(static_cast<std::size_t>(reduced.width) * static_cast<std::size_t>(reduced.height));
        const float scale = 1.0f / static_cast<float>(factors.h * factors.v);
        for (int y = 0; y < reduced.height; ++y) {
            for (int x = 0; x < reduced.width; ++x) {
                float sum = 0.0f;
                for (int dy = 0; dy < factors.v; ++dy)
                    for (int dx = 0; dx < factors.h; ++dx) sum += full.at(x * factors.h + dx, y * factors.v + dy);
                reduced.samples[static_cast<std::size_t>(y) * static_cast<std::size_t>(reduced.width) +
                                static_cast<std::size_t>(x)] = sum * scale;
            }
        }
        return reduced;
    };
    const Plane cb = downsample(cb_full);
    const Plane cr = downsample(cr_full);

    const std::array<std::uint16_t, 64> luma_quant = scale_quant_table(kAnnexKLuminanceQuant, options.quality);
    const std::array<std::uint16_t, 64> chroma_quant = scale_quant_table(kAnnexKChrominanceQuant, options.quality);
    const HuffmanCodes dc_luma = make_codes(kAnnexKDcLuminance);
    const HuffmanCodes ac_luma = make_codes(kAnnexKAcLuminance);
    const HuffmanCodes dc_chroma = make_codes(kAnnexKDcChrominance);
    const HuffmanCodes ac_chroma = make_codes(kAnnexKAcChrominance);

    std::vector<std::uint8_t> out;
    out.reserve(static_cast<std::size_t>(image.width) * static_cast<std::size_t>(image.height) / 2 + 1024);
    out.push_back(0xFF);
    out.push_back(0xD8);  // SOI

    // APP0 "JFIF" 1.01, no density unit, 1:1 pixel aspect, no thumbnail.
    put_segment(out, 0xE0, {'J', 'F', 'I', 'F', 0, 1, 1, 0, 0, 1, 0, 1, 0, 0});

    // DQT: table 0 (luma) and table 1 (chroma), 8-bit entries in zig-zag order.
    std::vector<std::uint8_t> dqt;
    for (int index = 0; index < 2; ++index) {
        const auto& table = index == 0 ? luma_quant : chroma_quant;
        dqt.push_back(static_cast<std::uint8_t>(index));
        for (std::size_t k = 0; k < 64; ++k) dqt.push_back(static_cast<std::uint8_t>(table[kZigzag[k]]));
    }
    put_segment(out, 0xDB, dqt);

    // SOF0: 8-bit precision, size, three components (id, HV factors, table).
    put_segment(out, 0xC0,
                {8, static_cast<std::uint8_t>(image.height >> 8), static_cast<std::uint8_t>(image.height & 0xFF),
                 static_cast<std::uint8_t>(image.width >> 8), static_cast<std::uint8_t>(image.width & 0xFF), 3,  //
                 1, static_cast<std::uint8_t>(factors.h << 4 | factors.v), 0,                                  //
                 2, 0x11, 1,                                                                                    //
                 3, 0x11, 1});

    std::vector<std::uint8_t> dht;
    append_huffman_table(dht, 0, 0, kAnnexKDcLuminance);
    append_huffman_table(dht, 1, 0, kAnnexKAcLuminance);
    append_huffman_table(dht, 0, 1, kAnnexKDcChrominance);
    append_huffman_table(dht, 1, 1, kAnnexKAcChrominance);
    put_segment(out, 0xC4, dht);

    // SOS: all three components interleaved, Huffman tables 0 (luma) and 1
    // (chroma), spectral selection 0..63, no successive approximation.
    put_segment(out, 0xDA, {3, 1, 0x00, 2, 0x11, 3, 0x11, 0, 63, 0});

    ComponentCoder coders[3] = {
        {&luma, &luma_quant, &dc_luma, &ac_luma, 0},
        {&cb, &chroma_quant, &dc_chroma, &ac_chroma, 0},
        {&cr, &chroma_quant, &dc_chroma, &ac_chroma, 0},
    };
    BitWriter writer(out);
    for (int my = 0; my < mcus_down; ++my) {
        for (int mx = 0; mx < mcus_across; ++mx) {
            // An MCU holds H x V luma blocks (left to right, top to bottom)
            // followed by one Cb and one Cr block.
            for (int by = 0; by < factors.v; ++by)
                for (int bx = 0; bx < factors.h; ++bx)
                    encode_block(coders[0], mx * mcu_width + bx * 8, my * mcu_height + by * 8, writer);
            encode_block(coders[1], mx * 8, my * 8, writer);
            encode_block(coders[2], mx * 8, my * 8, writer);
        }
    }
    writer.flush();
    out.push_back(0xFF);
    out.push_back(0xD9);  // EOI
    return out;
}

}  // namespace jpegcodec
