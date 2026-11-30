// SPDX-License-Identifier: MIT
//
// JPEG decoding, following ITU-T T.81 (ISO/IEC 10918-1) and JFIF 1.02.
//
// The file is a sequence of marker segments. Table segments (DQT, DHT, DRI)
// and the frame header (SOF) are parsed into state; each scan header (SOS) is
// followed by entropy-coded data that we Huffman-decode straight into a
// per-component array of quantised DCT coefficients. Sequential files fill
// each coefficient in one go; progressive files send them in several scans,
// split by frequency band (spectral selection) and by bit plane (successive
// approximation). Only when EOI is reached are the coefficients dequantised,
// inverse transformed, upsampled to full resolution and colour converted.
//
// Robustness: every read is bounds-checked, every table index and count from
// the file is validated before use, all shifts have in-range exponents and
// non-negative operands, and arithmetic on coefficients that a hostile file
// could drive out of range is done in int32 and clamped. Anything wrong
// raises CodecError.
#include "jpeg_decode.hpp"

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>

#include "codec_error.hpp"
#include "dct.hpp"
#include "jpeg_tables.hpp"

namespace jpegcodec {
namespace {

constexpr int kMaxScans = 1000;

[[noreturn]] void fail(const std::string& message) { throw CodecError(message); }

std::string hex_marker(int code) {
    char text[8];
    std::snprintf(text, sizeof text, "0xFF%02X", code & 0xFF);
    return text;
}

int ceil_div(int numerator, int denominator) { return (numerator + denominator - 1) / denominator; }

std::int16_t clamp_to_int16(std::int32_t value) {
    return static_cast<std::int16_t>(std::clamp<std::int32_t>(value, -32768, 32767));
}

std::uint8_t round_to_byte(float value) {
    if (!(value > 0.0f)) return 0;
    if (value >= 255.0f) return 255;
    return static_cast<std::uint8_t>(value + 0.5f);
}

// ---------------------------------------------------------------------------
// Bounds-checked reader over the payload of one marker segment.
class SegmentReader {
public:
    SegmentReader(const std::uint8_t* data, std::size_t size, const char* name)
        : data_(data), size_(size), name_(name) {}

    int u8() {
        require(1);
        return data_[pos_++];
    }
    int u16() {
        require(2);
        const int value = data_[pos_] << 8 | data_[pos_ + 1];
        pos_ += 2;
        return value;
    }
    const std::uint8_t* bytes(std::size_t count) {
        require(count);
        const std::uint8_t* start = data_ + pos_;
        pos_ += count;
        return start;
    }
    std::size_t remaining() const { return size_ - pos_; }

private:
    void require(std::size_t count) const {
        if (count > size_ - pos_) fail(std::string("corrupt JPEG: ") + name_ + " segment is too short");
    }

    const std::uint8_t* data_;
    std::size_t size_;
    std::size_t pos_ = 0;
    const char* name_;
};

// ---------------------------------------------------------------------------
// Reads the entropy-coded data of a scan, most significant bit first.
//
// Inside entropy-coded data a 0xFF byte is always followed by a stuffed 0x00
// (removed here); 0xFF followed by anything else is a marker and ends the
// segment. Once the real data ends the reader supplies zero bits so that the
// Huffman decoder can always peek 16 bits, but it counts them: consuming even
// one of those padding bits means the data was truncated or corrupt.
class BitReader {
public:
    BitReader(const std::uint8_t* data, std::size_t size, std::size_t pos) : data_(data), size_(size), pos_(pos) {}

    // The next 16 bits, without consuming them.
    std::uint32_t peek16() {
        if (count_ < 16) refill();
        return static_cast<std::uint32_t>(buffer_ >> 48);
    }

    void skip(int n) {
        buffer_ <<= n;
        count_ -= n;
        if (count_ < padding_) fail("truncated or corrupt JPEG: entropy-coded data ends too early");
    }

    // Reads an n-bit unsigned value, 0 <= n <= 16.
    int bits(int n) {
        if (n == 0) return 0;
        if (count_ < n) refill();
        const int value = static_cast<int>(buffer_ >> (64 - n));
        skip(n);
        return value;
    }

    int bit() { return bits(1); }

    // At the end of a restart interval the encoder pads to a byte boundary
    // with 1-bits and emits RSTm, m = 0..7 cycling. Drop the padding (and
    // anything prefetched) and require the expected marker.
    void restart(int expected) {
        buffer_ = 0;
        count_ = 0;
        padding_ = 0;
        at_marker_ = false;
        if (pos_ >= size_ || data_[pos_] != 0xFF)
            fail("corrupt JPEG: restart marker RST" + std::to_string(expected) + " is missing");
        while (pos_ < size_ && data_[pos_] == 0xFF) ++pos_;  // optional fill bytes
        if (pos_ >= size_) fail("truncated JPEG: file ends inside a restart marker");
        if (data_[pos_] != 0xD0 + expected)
            fail("corrupt JPEG: expected restart marker RST" + std::to_string(expected) + ", found " +
                 hex_marker(data_[pos_]));
        ++pos_;
    }

    // First byte not yet taken into the bit buffer.
    std::size_t position() const { return pos_; }

private:
    void refill() {
        while (count_ <= 56) {
            std::uint64_t byte = 0;
            if (!at_marker_) {
                if (pos_ >= size_) {
                    at_marker_ = true;
                } else if (data_[pos_] != 0xFF) {
                    byte = data_[pos_++];
                } else if (pos_ + 1 < size_ && data_[pos_ + 1] == 0x00) {
                    byte = 0xFF;  // stuffed byte
                    pos_ += 2;
                } else {
                    at_marker_ = true;  // leave pos_ on the marker
                }
            }
            if (at_marker_) padding_ += 8;
            buffer_ |= byte << (56 - count_);
            count_ += 8;
        }
    }

    const std::uint8_t* data_;
    std::size_t size_;
    std::size_t pos_;
    std::uint64_t buffer_ = 0;  // unread bits, left-aligned
    int count_ = 0;             // number of valid bits in buffer_
    int padding_ = 0;           // how many of those (the last ones) are padding
    bool at_marker_ = false;
};

// ---------------------------------------------------------------------------
// Canonical Huffman decoding (T.81 Annex C and section F.2.2.3).
//
// A DHT segment lists how many codes have each length 1..16 and the symbols in
// code order. Codes are assigned canonically: start at 0, give consecutive
// values to the codes of one length, then append a 0 bit (double) before
// moving to the next length. Decoding a code of length L then only needs the
// largest code of each length and where that length's symbols start.
class HuffmanDecoder {
public:
    static constexpr int kFastBits = 9;

    void build(const std::array<std::uint8_t, 16>& counts, const std::uint8_t* symbols, int symbol_count) {
        fast_.fill(0);
        max_code_.fill(-1);
        offset_.fill(0);
        std::copy(symbols, symbols + symbol_count, symbols_.begin());
        int code = 0;
        int index = 0;
        for (int length = 1; length <= 16; ++length) {
            const int count = counts[static_cast<std::size_t>(length - 1)];
            // All codes of this length must fit in `length` bits, and the
            // all-ones code is reserved (T.81 Annex C), hence the -1.
            if (code + count > (1 << length) - 1) fail("corrupt JPEG: Huffman table has too many codes");
            offset_[static_cast<std::size_t>(length)] = index - code;
            for (int i = 0; i < count; ++i, ++code, ++index) {
                if (length > kFastBits) continue;
                // Every kFastBits-bit string starting with this code decodes to it.
                const int shift = kFastBits - length;
                const auto entry = static_cast<std::uint16_t>(length << 8 | symbols[index]);
                for (int f = code << shift; f < (code + 1) << shift; ++f) fast_[static_cast<std::size_t>(f)] = entry;
            }
            if (count > 0) max_code_[static_cast<std::size_t>(length)] = code - 1;
            code <<= 1;
        }
        defined_ = true;
    }

    bool defined() const { return defined_; }

    int decode(BitReader& reader) const {
        const std::uint32_t peek = reader.peek16();
        const std::uint16_t entry = fast_[peek >> (16 - kFastBits)];
        if (entry != 0) {
            reader.skip(entry >> 8);
            return entry & 0xFF;
        }
        for (int length = kFastBits + 1; length <= 16; ++length) {
            const auto code = static_cast<std::int32_t>(peek >> (16 - length));
            if (code <= max_code_[static_cast<std::size_t>(length)]) {
                reader.skip(length);
                return symbols_[static_cast<std::size_t>(code + offset_[static_cast<std::size_t>(length)])];
            }
        }
        fail("corrupt JPEG: invalid Huffman code in entropy-coded data");
    }

private:
    bool defined_ = false;
    std::array<std::uint16_t, 1 << kFastBits> fast_{};  // (length << 8) | symbol; 0 = longer code
    std::array<std::int32_t, 17> max_code_{};            // per length; -1 if no code has that length
    std::array<std::int32_t, 17> offset_{};              // symbol index = code + offset_[length]
    std::array<std::uint8_t, 256> symbols_{};
};

// T.81 F.2.2.1: a value of magnitude category s is sent as s extra bits. A
// leading 1 bit means the bits are the value itself; a leading 0 means the
// value is negative and equal to bits - (2^s - 1).
int receive_extend(BitReader& reader, int category) {
    if (category == 0) return 0;
    const int raw = reader.bits(category);
    return raw < (1 << (category - 1)) ? raw - (1 << category) + 1 : raw;
}

struct QuantTable {
    bool defined = false;
    std::array<std::uint16_t, 64> values{};  // row-major
};

struct Component {
    int id = 0;
    int h = 1;  // horizontal and vertical sampling factors
    int v = 1;
    int quant_index = 0;
    int width = 0;  // samples in this component: ceil(image width * h / h_max)
    int height = 0;
    int blocks_across = 0;  // coefficient grid, a whole number of MCUs
    int blocks_down = 0;
    std::vector<std::int16_t> coefficients;  // 64 per block, row-major frequency order
    std::array<std::uint16_t, 64> quant{};   // latched at the component's first scan
    bool coded = false;

    // State while a scan is being decoded.
    int dc_table = 0;
    int ac_table = 0;
    int dc_predictor = 0;

    std::int16_t* block(int bx, int by) {
        return coefficients.data() +
               (static_cast<std::size_t>(by) * static_cast<std::size_t>(blocks_across) + static_cast<std::size_t>(bx)) *
                   64;
    }
    const std::int16_t* block(int bx, int by) const { return const_cast<Component*>(this)->block(bx, by); }
};

// Spectral selection (Ss..Se) and successive approximation (Ah, Al) of a scan.
struct ScanParams {
    int ss = 0;
    int se = 63;
    int ah = 0;
    int al = 0;
};

// Positions of the two nearest input samples, and the weight of the second,
// for each output sample of a 1-D linear upsampler.
struct Tap {
    int first;
    int second;
    float weight;
};

// JFIF places a subsampled chroma sample at the centre of the luma samples it
// covers. Output sample i (centre i + 0.5) therefore sits at input coordinate
// (i + 0.5) * in_factor / out_factor - 0.5. With `interpolate` we blend the
// two neighbouring input samples linearly (replicating at the edges); for 2:1
// this is the familiar 3/4, 1/4 "triangle" filter. Without it, each output
// sample simply copies the input sample whose area contains it.
std::vector<Tap> make_taps(int out_length, int in_length, int in_factor, int out_factor, bool interpolate) {
    std::vector<Tap> taps(static_cast<std::size_t>(out_length));
    for (int i = 0; i < out_length; ++i) {
        Tap& tap = taps[static_cast<std::size_t>(i)];
        if (!interpolate) {
            const int nearest = std::min(i * in_factor / out_factor, in_length - 1);
            tap = {nearest, nearest, 0.0f};
            continue;
        }
        const double position = (i + 0.5) * in_factor / out_factor - 0.5;
        const double base = std::floor(position);
        const int left = static_cast<int>(base);
        tap = {std::clamp(left, 0, in_length - 1), std::clamp(left + 1, 0, in_length - 1),
               static_cast<float>(position - base)};
    }
    return taps;
}

// ---------------------------------------------------------------------------
class Decoder {
public:
    Decoder(const std::uint8_t* data, std::size_t size, const DecodeOptions& options)
        : data_(data), size_(size), options_(options) {}

    DecodedJpeg run() {
        if (data_ == nullptr || size_ < 2 || data_[0] != 0xFF || data_[1] != 0xD8)
            fail("not a JPEG file (missing SOI marker)");
        pos_ = 2;
        for (;;) {
            const int marker = next_marker();
            switch (marker) {
            case 0xD8:
                fail("corrupt JPEG: unexpected second SOI marker");
            case 0xD9:
                return finish();
            case 0xC0:
            case 0xC1:
            case 0xC2: {
                SegmentReader segment = next_segment("SOF");
                read_frame_header(segment, marker);
                break;
            }
            case 0xC4: {
                SegmentReader segment = next_segment("DHT");
                read_huffman_tables(segment);
                break;
            }
            case 0xDB: {
                SegmentReader segment = next_segment("DQT");
                read_quant_tables(segment);
                break;
            }
            case 0xDD: {
                SegmentReader segment = next_segment("DRI");
                if (segment.remaining() != 2) fail("corrupt JPEG: DRI segment must hold exactly 2 bytes");
                restart_interval_ = segment.u16();
                break;
            }
            case 0xDA: {
                SegmentReader segment = next_segment("SOS");
                read_scan(segment);
                break;
            }
            case 0xE0: {
                SegmentReader segment = next_segment("APP0");
                if (segment.remaining() >= 5 && std::memcmp(segment.bytes(5), "JFIF\0", 5) == 0) jfif_seen_ = true;
                break;
            }
            case 0xEE: {
                SegmentReader segment = next_segment("APP14");
                // Adobe's marker: "Adobe", version, flags0, flags1, transform.
                if (segment.remaining() >= 12) {
                    const std::uint8_t* adobe = segment.bytes(12);
                    if (std::memcmp(adobe, "Adobe", 5) == 0) {
                        adobe_seen_ = true;
                        adobe_transform_ = adobe[11];
                    }
                }
                break;
            }
            case 0xC3:
                fail("unsupported JPEG: lossless coding (SOF3) is not supported");
            case 0xC5:
            case 0xC6:
            case 0xC7:
            case 0xDE:
            case 0xDF:
                fail("unsupported JPEG: hierarchical (differential) coding is not supported");
            case 0xC9:
            case 0xCA:
            case 0xCB:
            case 0xCD:
            case 0xCE:
            case 0xCF:
                fail("unsupported JPEG: arithmetic coding is not supported (only Huffman coding is)");
            case 0xDC:
                fail("unsupported JPEG: DNL marker (image height given after the first scan)");
            case 0xF7:
                fail("unsupported JPEG: JPEG-LS is not supported");
            default:
                if (marker >= 0xD0 && marker <= 0xD7) break;  // stray RSTn: no payload, ignore
                if (marker == 0x01) break;                     // TEM: no payload
                if ((marker >= 0xE1 && marker <= 0xEF) || marker == 0xFE || marker == 0xCC ||
                    (marker >= 0xF0 && marker <= 0xFD)) {
                    next_segment("APPn/COM");  // application data, comments, DAC, JPGn: skipped
                    break;
                }
                fail("corrupt JPEG: invalid marker " + hex_marker(marker));
            }
        }
    }

private:
    // --- marker level --------------------------------------------------------

    int next_marker() {
        if (pos_ >= size_) fail("truncated JPEG: file ends before the EOI marker");
        if (data_[pos_] != 0xFF)
            fail("corrupt JPEG: expected a marker at byte offset " + std::to_string(pos_));
        while (pos_ < size_ && data_[pos_] == 0xFF) ++pos_;  // fill bytes
        if (pos_ >= size_) fail("truncated JPEG: file ends before the EOI marker");
        const int code = data_[pos_++];
        if (code == 0x00) fail("corrupt JPEG: stuffed 0xFF00 found outside entropy-coded data");
        return code;
    }

    // Marker segments start with a 2-byte length that counts itself.
    SegmentReader next_segment(const char* name) {
        if (size_ - pos_ < 2) fail(std::string("truncated JPEG: ") + name + " segment cut off");
        const std::size_t length = static_cast<std::size_t>(data_[pos_] << 8 | data_[pos_ + 1]);
        if (length < 2) fail(std::string("corrupt JPEG: ") + name + " segment length is less than 2");
        if (length > size_ - pos_) fail(std::string("truncated JPEG: ") + name + " segment runs past the end of file");
        SegmentReader segment(data_ + pos_ + 2, length - 2, name);
        pos_ += length;
        return segment;
    }

    void read_quant_tables(SegmentReader& s) {
        while (s.remaining() > 0) {
            const int header = s.u8();
            const int precision = header >> 4;  // 0: 8-bit entries, 1: 16-bit entries
            const int index = header & 15;
            if (precision > 1) fail("corrupt JPEG: quantization table precision must be 0 or 1");
            if (index > 3) fail("corrupt JPEG: quantization table index above 3");
            QuantTable& table = quant_[static_cast<std::size_t>(index)];
            for (std::size_t k = 0; k < 64; ++k)  // stored in zig-zag order
                table.values[kZigzag[k]] = static_cast<std::uint16_t>(precision == 1 ? s.u16() : s.u8());
            table.defined = true;
        }
    }

    void read_huffman_tables(SegmentReader& s) {
        while (s.remaining() > 0) {
            const int header = s.u8();
            const int table_class = header >> 4;  // 0: DC, 1: AC
            const int index = header & 15;
            if (table_class > 1 || index > 3) fail("corrupt JPEG: invalid Huffman table class or index");
            std::array<std::uint8_t, 16> counts{};
            int total = 0;
            for (auto& count : counts) {
                count = static_cast<std::uint8_t>(s.u8());
                total += count;
            }
            if (total > 256) fail("corrupt JPEG: Huffman table lists more than 256 symbols");
            const std::uint8_t* symbols = s.bytes(static_cast<std::size_t>(total));
            auto& tables = table_class == 0 ? dc_tables_ : ac_tables_;
            tables[static_cast<std::size_t>(index)].build(counts, symbols, total);
        }
    }

    void read_frame_header(SegmentReader& s, int marker) {
        if (frame_seen_) fail("corrupt JPEG: more than one frame header (SOF)");
        frame_seen_ = true;
        process_ = marker == 0xC0   ? CodingProcess::Baseline
                   : marker == 0xC1 ? CodingProcess::ExtendedSequential
                                    : CodingProcess::Progressive;
        const int precision = s.u8();
        if (precision != 8)
            fail("unsupported JPEG: " + std::to_string(precision) + "-bit samples (only 8-bit precision is supported)");
        height_ = s.u16();
        width_ = s.u16();
        if (height_ == 0) fail("unsupported JPEG: image height deferred to a DNL marker");
        if (width_ == 0) fail("corrupt JPEG: image width is zero");
        if (static_cast<std::uint64_t>(width_) * static_cast<std::uint64_t>(height_) > options_.max_pixels)
            fail("image too large: " + std::to_string(width_) + "x" + std::to_string(height_) + " exceeds the limit of " +
                 std::to_string(options_.max_pixels) + " pixels");
        const int count = s.u8();
        if (count == 4) fail("unsupported JPEG: four-component (CMYK/YCCK) images are not supported");
        if (count != 1 && count != 3)
            fail("unsupported JPEG: " + std::to_string(count) + " colour components (only 1 or 3 are supported)");
        if (s.remaining() != static_cast<std::size_t>(3 * count))
            fail("corrupt JPEG: frame header length does not match its component count");

        components_.resize(static_cast<std::size_t>(count));
        for (std::size_t i = 0; i < components_.size(); ++i) {
            Component& c = components_[i];
            c.id = s.u8();
            const int sampling = s.u8();
            c.h = sampling >> 4;
            c.v = sampling & 15;
            c.quant_index = s.u8();
            if (c.h < 1 || c.h > 4 || c.v < 1 || c.v > 4) fail("corrupt JPEG: sampling factor outside 1..4");
            if (c.quant_index > 3) fail("corrupt JPEG: quantization table index above 3");
            for (std::size_t j = 0; j < i; ++j)
                if (components_[j].id == c.id) fail("corrupt JPEG: two components share the identifier " + std::to_string(c.id));
            h_max_ = std::max(h_max_, c.h);
            v_max_ = std::max(v_max_, c.v);
        }

        // An MCU of an interleaved scan holds h x v blocks of each component
        // and covers 8 h_max x 8 v_max pixels. Allocate whole MCUs so that the
        // padding blocks at the right and bottom edges have somewhere to go.
        mcus_across_ = ceil_div(width_, 8 * h_max_);
        mcus_down_ = ceil_div(height_, 8 * v_max_);
        for (Component& c : components_) {
            c.width = ceil_div(width_ * c.h, h_max_);
            c.height = ceil_div(height_ * c.v, v_max_);
            c.blocks_across = mcus_across_ * c.h;
            c.blocks_down = mcus_down_ * c.v;
            c.coefficients.assign(static_cast<std::size_t>(c.blocks_across) * static_cast<std::size_t>(c.blocks_down) * 64, 0);
        }
    }

    void read_scan(SegmentReader& s) {
        if (!frame_seen_) fail("corrupt JPEG: scan (SOS) before the frame header (SOF)");
        if (++scan_count_ > kMaxScans) fail("corrupt JPEG: more than " + std::to_string(kMaxScans) + " scans");
        const int count = s.u8();
        if (count < 1 || count > 4 || s.remaining() != static_cast<std::size_t>(2 * count + 3))
            fail("corrupt JPEG: malformed scan header");

        std::vector<Component*> scan_components;
        for (int i = 0; i < count; ++i) {
            const int id = s.u8();
            const int tables = s.u8();
            Component* component = nullptr;
            for (Component& c : components_)
                if (c.id == id) component = &c;
            if (component == nullptr) fail("corrupt JPEG: scan refers to unknown component " + std::to_string(id));
            if (std::find(scan_components.begin(), scan_components.end(), component) != scan_components.end())
                fail("corrupt JPEG: component " + std::to_string(id) + " appears twice in one scan");
            component->dc_table = tables >> 4;
            component->ac_table = tables & 15;
            if (component->dc_table > 3 || component->ac_table > 3) fail("corrupt JPEG: Huffman table index above 3");
            scan_components.push_back(component);
        }

        ScanParams p;
        p.ss = s.u8();
        p.se = s.u8();
        const int approximation = s.u8();
        p.ah = approximation >> 4;
        p.al = approximation & 15;
        if (process_ == CodingProcess::Progressive) {
            // T.81 G.1.1.1: DC and AC coefficients travel in separate scans,
            // AC scans carry one component, and a refinement scan (Ah != 0)
            // adds exactly one bit plane below the previous one.
            if (p.ss > p.se || p.se > 63) fail("corrupt JPEG: invalid spectral selection in progressive scan");
            if (p.ss == 0 && p.se != 0) fail("corrupt JPEG: progressive scan mixes DC and AC coefficients");
            if (p.ss > 0 && count != 1) fail("corrupt JPEG: progressive AC scan with more than one component");
            if (p.al > 13 || (p.ah != 0 && p.ah != p.al + 1))
                fail("corrupt JPEG: invalid successive approximation parameters");
        } else if (p.ss != 0 || p.se != 63 || p.ah != 0 || p.al != 0) {
            fail("corrupt JPEG: sequential scan must code coefficients 0..63 without successive approximation");
        }
        if (count > 1) {
            int blocks = 0;
            for (const Component* c : scan_components) blocks += c->h * c->v;
            if (blocks > 10) fail("corrupt JPEG: more than 10 blocks per MCU");
        }

        for (Component* c : scan_components) {
            const bool uses_dc_table = p.ss == 0 && p.ah == 0;
            const bool uses_ac_table = p.se > 0;
            if (uses_dc_table && !dc_tables_[static_cast<std::size_t>(c->dc_table)].defined())
                fail("corrupt JPEG: scan uses undefined DC Huffman table " + std::to_string(c->dc_table));
            if (uses_ac_table && !ac_tables_[static_cast<std::size_t>(c->ac_table)].defined())
                fail("corrupt JPEG: scan uses undefined AC Huffman table " + std::to_string(c->ac_table));
            if (!c->coded) {
                const QuantTable& table = quant_[static_cast<std::size_t>(c->quant_index)];
                if (!table.defined)
                    fail("corrupt JPEG: quantization table " + std::to_string(c->quant_index) + " is not defined");
                c->quant = table.values;
                c->coded = true;
            }
        }
        decode_entropy_data(scan_components, p);
    }

    // --- entropy-coded data --------------------------------------------------

    void decode_entropy_data(const std::vector<Component*>& scan_components, const ScanParams& p) {
        BitReader reader(data_, size_, pos_);
        for (Component* c : scan_components) c->dc_predictor = 0;
        eob_run_ = 0;

        // A scan with one component is non-interleaved: its MCU is a single
        // block and it covers only the blocks that contain image samples.
        const bool interleaved = scan_components.size() > 1;
        const int mcu_columns = interleaved ? mcus_across_ : ceil_div(scan_components[0]->width, 8);
        const int mcu_rows = interleaved ? mcus_down_ : ceil_div(scan_components[0]->height, 8);
        const std::int64_t mcu_count = static_cast<std::int64_t>(mcu_columns) * mcu_rows;

        int expected_restart = 0;
        for (std::int64_t mcu = 0; mcu < mcu_count; ++mcu) {
            if (restart_interval_ > 0 && mcu > 0 && mcu % restart_interval_ == 0) {
                reader.restart(expected_restart);
                expected_restart = (expected_restart + 1) % 8;
                for (Component* c : scan_components) c->dc_predictor = 0;
                eob_run_ = 0;
            }
            const int mx = static_cast<int>(mcu % mcu_columns);
            const int my = static_cast<int>(mcu / mcu_columns);
            if (!interleaved) {
                decode_block(*scan_components[0], scan_components[0]->block(mx, my), p, reader);
                continue;
            }
            for (Component* c : scan_components)
                for (int by = 0; by < c->v; ++by)
                    for (int bx = 0; bx < c->h; ++bx)
                        decode_block(*c, c->block(mx * c->h + bx, my * c->v + by), p, reader);
        }

        // Resume marker parsing after the entropy-coded data. Anything between
        // the last MCU and the next marker is junk and is skipped.
        pos_ = reader.position();
        while (pos_ + 1 < size_ && !(data_[pos_] == 0xFF && data_[pos_ + 1] != 0x00 && data_[pos_ + 1] != 0xFF)) ++pos_;
        if (pos_ + 1 >= size_) pos_ = size_;
    }

    void decode_block(Component& c, std::int16_t* block, const ScanParams& p, BitReader& reader) {
        if (process_ != CodingProcess::Progressive)
            decode_sequential(c, block, reader);
        else if (p.ss == 0)
            p.ah == 0 ? decode_dc_first(c, block, p, reader) : decode_dc_refine(block, p, reader);
        else
            p.ah == 0 ? decode_ac_first(c, block, p, reader) : decode_ac_refine(c, block, p, reader);
    }

    int decode_dc_difference(Component& c, BitReader& reader) {
        const int category = dc_tables_[static_cast<std::size_t>(c.dc_table)].decode(reader);
        if (category > 11) fail("corrupt JPEG: DC difference category above 11");
        // DC coefficients are coded as differences from the previous block of
        // the same component. A valid stream keeps the sum within +-2048;
        // clamping only matters for hostile input and avoids int overflow.
        c.dc_predictor = std::clamp(c.dc_predictor + receive_extend(reader, category), -32768, 32767);
        return c.dc_predictor;
    }

    // Baseline / extended sequential: the whole block in zig-zag order.
    void decode_sequential(Component& c, std::int16_t* block, BitReader& reader) {
        block[0] = static_cast<std::int16_t>(decode_dc_difference(c, reader));
        const HuffmanDecoder& ac = ac_tables_[static_cast<std::size_t>(c.ac_table)];
        for (int k = 1; k < 64;) {
            const int symbol = ac.decode(reader);
            const int run = symbol >> 4;
            const int size = symbol & 15;
            if (size == 0) {
                if (run != 15) break;  // EOB: the rest of the block is zero
                k += 16;               // ZRL: sixteen zeros
                continue;
            }
            if (size > 10) fail("corrupt JPEG: AC coefficient category above 10");
            k += run;
            if (k > 63) fail("corrupt JPEG: AC coefficient run goes past the end of the block");
            block[kZigzag[static_cast<std::size_t>(k)]] = static_cast<std::int16_t>(receive_extend(reader, size));
            ++k;
        }
    }

    // Progressive, first DC scan: the DC value shifted right by Al bits.
    void decode_dc_first(Component& c, std::int16_t* block, const ScanParams& p, BitReader& reader) {
        block[0] = clamp_to_int16(decode_dc_difference(c, reader) * (1 << p.al));
    }

    // Progressive DC refinement: one more bit of the two's complement value.
    void decode_dc_refine(std::int16_t* block, const ScanParams& p, BitReader& reader) {
        if (reader.bit()) block[0] = clamp_to_int16(block[0] | (1 << p.al));
    }

    // Progressive, first scan of a band Ss..Se: like sequential AC coding,
    // except that coefficients are pre-shifted by Al and an EOBn symbol ends
    // this block and the next (2^n - 1 + n extra bits) blocks of the band.
    void decode_ac_first(Component& c, std::int16_t* block, const ScanParams& p, BitReader& reader) {
        if (eob_run_ > 0) {
            --eob_run_;
            return;
        }
        const HuffmanDecoder& ac = ac_tables_[static_cast<std::size_t>(c.ac_table)];
        for (int k = p.ss; k <= p.se;) {
            const int symbol = ac.decode(reader);
            const int run = symbol >> 4;
            const int size = symbol & 15;
            if (size == 0) {
                if (run == 15) {
                    k += 16;
                    continue;
                }
                eob_run_ = (1 << run) - 1 + reader.bits(run);
                break;
            }
            if (size > 10) fail("corrupt JPEG: AC coefficient category above 10");
            k += run;
            if (k > p.se) fail("corrupt JPEG: AC coefficient run goes past the end of the spectral band");
            block[kZigzag[static_cast<std::size_t>(k)]] = clamp_to_int16(receive_extend(reader, size) * (1 << p.al));
            ++k;
        }
    }

    // Progressive AC refinement (T.81 G.1.2.3). Coefficients that are already
    // non-zero receive one correction bit each, which adds 2^Al to their
    // magnitude. Symbols describe the coefficients that become non-zero in
    // this bit plane: a run R of still-zero coefficients to skip (the
    // non-zero ones passed on the way are corrected, not counted), then a
    // new coefficient of magnitude 2^Al whose sign is the next bit.
    void decode_ac_refine(Component& c, std::int16_t* block, const ScanParams& p, BitReader& reader) {
        const int plus = 1 << p.al;
        const int minus = -plus;
        const HuffmanDecoder& ac = ac_tables_[static_cast<std::size_t>(c.ac_table)];
        int k = p.ss;
        if (eob_run_ == 0) {
            for (; k <= p.se; ++k) {
                const int symbol = ac.decode(reader);
                int run = symbol >> 4;
                const int size = symbol & 15;
                int value = 0;
                if (size != 0) {
                    if (size != 1) fail("corrupt JPEG: refinement scan coefficient category must be 1");
                    value = reader.bit() ? plus : minus;
                } else if (run != 15) {
                    eob_run_ = (1 << run) + reader.bits(run);  // includes this block
                    break;
                }
                // Skip `run` zero-history coefficients, correcting non-zero ones.
                for (; k <= p.se; ++k) {
                    std::int16_t& coef = block[kZigzag[static_cast<std::size_t>(k)]];
                    if (coef != 0) {
                        refine(coef, plus, reader);
                    } else {
                        if (run == 0) break;
                        --run;
                    }
                }
                if (value != 0) {
                    if (k > p.se) fail("corrupt JPEG: refinement goes past the end of the spectral band");
                    block[kZigzag[static_cast<std::size_t>(k)]] = static_cast<std::int16_t>(value);
                }
            }
        }
        if (eob_run_ > 0) {
            // Inside an end-of-band run only the correction bits remain.
            for (; k <= p.se; ++k) {
                std::int16_t& coef = block[kZigzag[static_cast<std::size_t>(k)]];
                if (coef != 0) refine(coef, plus, reader);
            }
            --eob_run_;
        }
    }

    static void refine(std::int16_t& coef, int plus, BitReader& reader) {
        if (reader.bit() && (std::abs(static_cast<int>(coef)) & plus) == 0)
            coef = clamp_to_int16(coef >= 0 ? coef + plus : coef - plus);
    }

    // --- reconstruction ------------------------------------------------------

    DecodedJpeg finish() {
        if (!frame_seen_) fail("corrupt JPEG: no frame header (SOF) before EOI");
        if (scan_count_ == 0) fail("corrupt JPEG: no scan (SOS) before EOI");
        for (const Component& c : components_)
            if (!c.coded) fail("corrupt JPEG: component " + std::to_string(c.id) + " is never coded");

        DecodedJpeg result;
        result.info.width = width_;
        result.info.height = height_;
        result.info.process = process_;
        result.info.colour_space = colour_space();
        result.info.scans = scan_count_;
        result.info.restart_interval = restart_interval_;
        for (const Component& c : components_) result.info.components.push_back({c.id, c.h, c.v});
        result.image = render(result.info.colour_space);
        return result;
    }

    ColourSpace colour_space() const {
        if (components_.size() == 1) return ColourSpace::Greyscale;
        // Adobe's APP14 transform flag: 0 = no transform (RGB), 1 = YCbCr.
        if (adobe_seen_) return adobe_transform_ == 0 ? ColourSpace::Rgb : ColourSpace::YCbCr;
        if (jfif_seen_) return ColourSpace::YCbCr;
        if (components_[0].id == 'R' && components_[1].id == 'G' && components_[2].id == 'B') return ColourSpace::Rgb;
        return ColourSpace::YCbCr;
    }

    // Dequantises and inverse transforms every block of a component that
    // holds image samples, giving the component's sample plane.
    static std::vector<std::uint8_t> reconstruct_plane(const Component& c, int& stride) {
        const int blocks_across = ceil_div(c.width, 8);
        const int blocks_down = ceil_div(c.height, 8);
        stride = blocks_across * 8;
        std::vector<std::uint8_t> plane(static_cast<std::size_t>(stride) * static_cast<std::size_t>(blocks_down) * 8);
        float coefficients[64];
        float samples[64];
        for (int by = 0; by < blocks_down; ++by) {
            for (int bx = 0; bx < blocks_across; ++bx) {
                const std::int16_t* block = c.block(bx, by);
                bool dc_only = true;
                for (int i = 1; i < 64 && dc_only; ++i) dc_only = block[i] == 0;
                if (dc_only) {
                    // The IDCT of a lone DC coefficient is the constant F(0,0) / 8.
                    const float level = static_cast<float>(block[0]) * static_cast<float>(c.quant[0]) / 8.0f;
                    std::fill(samples, samples + 64, level);
                } else {
                    for (std::size_t i = 0; i < 64; ++i)
                        coefficients[i] = static_cast<float>(block[i]) * static_cast<float>(c.quant[i]);
                    inverse_dct_8x8(coefficients, samples);
                }
                // Undo the level shift of T.81 A.3.1 (samples were centred on 0).
                for (int y = 0; y < 8; ++y) {
                    std::uint8_t* row = plane.data() + static_cast<std::size_t>(by * 8 + y) * static_cast<std::size_t>(stride) +
                                        static_cast<std::size_t>(bx * 8);
                    for (int x = 0; x < 8; ++x) row[x] = round_to_byte(samples[y * 8 + x] + 128.0f);
                }
            }
        }
        return plane;
    }

    // Brings a component plane to the full image resolution.
    std::vector<std::uint8_t> upsample(const Component& c, const std::vector<std::uint8_t>& plane, int stride) const {
        const auto width = static_cast<std::size_t>(width_);
        std::vector<std::uint8_t> full(width * static_cast<std::size_t>(height_));
        if (c.h == h_max_ && c.v == v_max_) {
            for (int y = 0; y < height_; ++y)
                std::copy_n(plane.data() + static_cast<std::size_t>(y) * static_cast<std::size_t>(stride), width,
                            full.data() + static_cast<std::size_t>(y) * width);
            return full;
        }
        // Like libjpeg (whose output is the de-facto reference), interpolate
        // when each ratio is 1 or 2 -- 4:2:0, 4:2:2, 4:4:0 -- and replicate
        // samples for larger integer ratios such as 4:1:1, and also for a 2:1
        // horizontal ratio when the component is at most 2 samples wide.
        // Fractional ratios (e.g. 3:2), which libjpeg refuses, are interpolated.
        const bool integral = h_max_ % c.h == 0 && v_max_ % c.v == 0;
        const int h_ratio = h_max_ / c.h;
        const bool interpolate =
            !integral || (h_ratio <= 2 && v_max_ / c.v <= 2 && !(h_ratio == 2 && c.width <= 2));
        // Separable resampling: vertical pass into a float row, then the
        // horizontal pass, rounding only once at the end.
        const std::vector<Tap> rows = make_taps(height_, c.height, c.v, v_max_, interpolate);
        const std::vector<Tap> columns = make_taps(width_, c.width, c.h, h_max_, interpolate);
        std::vector<float> line(static_cast<std::size_t>(c.width));
        for (int y = 0; y < height_; ++y) {
            const Tap& t = rows[static_cast<std::size_t>(y)];
            const std::uint8_t* a = plane.data() + static_cast<std::size_t>(t.first) * static_cast<std::size_t>(stride);
            const std::uint8_t* b = plane.data() + static_cast<std::size_t>(t.second) * static_cast<std::size_t>(stride);
            for (std::size_t x = 0; x < line.size(); ++x) line[x] = a[x] + t.weight * static_cast<float>(b[x] - a[x]);
            std::uint8_t* out = full.data() + static_cast<std::size_t>(y) * width;
            for (std::size_t x = 0; x < width; ++x) {
                const Tap& u = columns[x];
                const float left = line[static_cast<std::size_t>(u.first)];
                const float right = line[static_cast<std::size_t>(u.second)];
                out[x] = round_to_byte(left + u.weight * (right - left));
            }
        }
        return full;
    }

    RgbImage render(ColourSpace space) const {
        std::vector<std::vector<std::uint8_t>> planes;
        for (const Component& c : components_) {
            int stride = 0;
            const std::vector<std::uint8_t> plane = reconstruct_plane(c, stride);
            planes.push_back(upsample(c, plane, stride));
        }

        RgbImage image;
        image.width = width_;
        image.height = height_;
        const std::size_t count = static_cast<std::size_t>(width_) * static_cast<std::size_t>(height_);
        image.pixels.resize(count * 3);
        std::uint8_t* out = image.pixels.data();
        for (std::size_t i = 0; i < count; ++i, out += 3) {
            if (space == ColourSpace::Greyscale) {
                out[0] = out[1] = out[2] = planes[0][i];
            } else if (space == ColourSpace::Rgb) {
                out[0] = planes[0][i];
                out[1] = planes[1][i];
                out[2] = planes[2][i];
            } else {
                // JFIF YCbCr -> RGB (ITU-R BT.601 coefficients, full 0..255 range).
                const float y = planes[0][i];
                const float cb = static_cast<float>(planes[1][i]) - 128.0f;
                const float cr = static_cast<float>(planes[2][i]) - 128.0f;
                out[0] = round_to_byte(y + 1.402f * cr);
                out[1] = round_to_byte(y - 0.344136f * cb - 0.714136f * cr);
                out[2] = round_to_byte(y + 1.772f * cb);
            }
        }
        return image;
    }

    const std::uint8_t* data_;
    std::size_t size_;
    std::size_t pos_ = 0;
    DecodeOptions options_;

    std::array<QuantTable, 4> quant_{};
    std::array<HuffmanDecoder, 4> dc_tables_{};
    std::array<HuffmanDecoder, 4> ac_tables_{};
    int restart_interval_ = 0;
    bool jfif_seen_ = false;
    bool adobe_seen_ = false;
    int adobe_transform_ = -1;

    bool frame_seen_ = false;
    CodingProcess process_ = CodingProcess::Baseline;
    int width_ = 0;
    int height_ = 0;
    int h_max_ = 1;
    int v_max_ = 1;
    int mcus_across_ = 0;
    int mcus_down_ = 0;
    std::vector<Component> components_;
    int scan_count_ = 0;
    int eob_run_ = 0;  // progressive AC: blocks left in the current end-of-band run
};

}  // namespace

std::string JpegInfo::process_name() const {
    switch (process) {
    case CodingProcess::Baseline:
        return "baseline";
    case CodingProcess::ExtendedSequential:
        return "extended sequential";
    case CodingProcess::Progressive:
        return "progressive";
    }
    return "unknown";
}

std::string JpegInfo::sampling_name() const {
    if (components.size() == 1) return "greyscale";
    if (components.size() == 3 && components[1].h_sampling == 1 && components[1].v_sampling == 1 &&
        components[2].h_sampling == 1 && components[2].v_sampling == 1) {
        const int h = components[0].h_sampling;
        const int v = components[0].v_sampling;
        if (h == 1 && v == 1) return "4:4:4";
        if (h == 2 && v == 1) return "4:2:2";
        if (h == 2 && v == 2) return "4:2:0";
        if (h == 4 && v == 1) return "4:1:1";
        if (h == 1 && v == 2) return "4:4:0";
    }
    std::string name;
    for (const ComponentInfo& c : components) {
        if (!name.empty()) name += ',';
        name += std::to_string(c.h_sampling) + "x" + std::to_string(c.v_sampling);
    }
    return name;
}

DecodedJpeg decode_jpeg(const std::uint8_t* data, std::size_t size, const DecodeOptions& options) {
    return Decoder(data, size, options).run();
}

}  // namespace jpegcodec
