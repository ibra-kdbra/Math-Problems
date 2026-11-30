// SPDX-License-Identifier: MIT
#include "bmp.hpp"

#include <cstddef>
#include <cstdint>
#include <limits>
#include <string>

#include "codec_error.hpp"

namespace jpegcodec {
namespace {

constexpr std::size_t kFileHeaderSize = 14;
constexpr std::size_t kInfoHeaderSize = 40;

std::uint32_t read_le16(const std::vector<std::uint8_t>& b, std::size_t at) {
    return static_cast<std::uint32_t>(b[at]) | static_cast<std::uint32_t>(b[at + 1]) << 8;
}

std::uint32_t read_le32(const std::vector<std::uint8_t>& b, std::size_t at) {
    return read_le16(b, at) | read_le16(b, at + 2) << 16;
}

std::int64_t read_le32_signed(const std::vector<std::uint8_t>& b, std::size_t at) {
    const std::uint32_t u = read_le32(b, at);
    return u >= 0x80000000u ? static_cast<std::int64_t>(u) - (std::int64_t{1} << 32) : static_cast<std::int64_t>(u);
}

void put_le16(std::vector<std::uint8_t>& b, std::uint32_t v) {
    b.push_back(static_cast<std::uint8_t>(v & 0xFF));
    b.push_back(static_cast<std::uint8_t>((v >> 8) & 0xFF));
}

void put_le32(std::vector<std::uint8_t>& b, std::uint32_t v) {
    put_le16(b, v & 0xFFFF);
    put_le16(b, v >> 16);
}

// Each BMP row is padded to a multiple of four bytes.
std::uint64_t row_stride_bytes(std::uint64_t width) { return (width * 3 + 3) / 4 * 4; }

}  // namespace

RgbImage read_bmp(const std::vector<std::uint8_t>& file) {
    if (file.size() < kFileHeaderSize + 4 || file[0] != 'B' || file[1] != 'M')
        throw CodecError("not a BMP file (missing 'BM' signature)");

    const std::uint32_t pixel_offset = read_le32(file, 10);
    const std::uint32_t dib_size = read_le32(file, 14);

    std::int64_t width = 0;
    std::int64_t height = 0;
    std::uint32_t planes = 0;
    std::uint32_t bits_per_pixel = 0;
    std::uint32_t compression = 0;

    if (dib_size == 12) {  // OS/2 1.x BITMAPCOREHEADER: 16-bit unsigned sizes
        if (file.size() < kFileHeaderSize + dib_size) throw CodecError("truncated BMP: incomplete header");
        width = read_le16(file, 18);
        height = read_le16(file, 20);
        planes = read_le16(file, 22);
        bits_per_pixel = read_le16(file, 24);
    } else if (dib_size == 40 || dib_size == 52 || dib_size == 56 || dib_size == 64 || dib_size == 108 ||
               dib_size == 124) {
        // BITMAPINFOHEADER and the headers that extend it share these fields.
        if (file.size() < kFileHeaderSize + dib_size) throw CodecError("truncated BMP: incomplete header");
        width = read_le32_signed(file, 18);
        height = read_le32_signed(file, 22);
        planes = read_le16(file, 26);
        bits_per_pixel = read_le16(file, 28);
        compression = read_le32(file, 30);
    } else {
        throw CodecError("unsupported BMP: unknown DIB header size " + std::to_string(dib_size));
    }

    if (planes != 1) throw CodecError("corrupt BMP: colour plane count must be 1");
    if (bits_per_pixel != 24)
        throw CodecError("unsupported BMP: " + std::to_string(bits_per_pixel) +
                         " bits per pixel (only 24-bit uncompressed BMPs are supported)");
    if (compression != 0)
        throw CodecError("unsupported BMP: compression method " + std::to_string(compression) +
                         " (only uncompressed BI_RGB data is supported)");

    // A negative height marks a top-down bitmap (first stored row is the top one).
    const bool top_down = height < 0;
    if (top_down) height = -height;
    if (width <= 0 || height <= 0) throw CodecError("corrupt BMP: image has zero or negative width/height");
    if (width > 65535 || height > 65535)
        throw CodecError("unsupported BMP: " + std::to_string(width) + "x" + std::to_string(height) +
                         " exceeds the JPEG limit of 65535 pixels per side");

    const std::uint64_t stride = row_stride_bytes(static_cast<std::uint64_t>(width));
    const std::uint64_t data_size = stride * static_cast<std::uint64_t>(height);
    if (pixel_offset < kFileHeaderSize + dib_size) throw CodecError("corrupt BMP: pixel data offset overlaps the header");
    if (pixel_offset > file.size() || file.size() - pixel_offset < data_size)
        throw CodecError("truncated BMP: pixel data is shorter than width x height requires");

    RgbImage image;
    image.width = static_cast<int>(width);
    image.height = static_cast<int>(height);
    image.pixels.resize(static_cast<std::size_t>(width) * static_cast<std::size_t>(height) * 3);
    for (int y = 0; y < image.height; ++y) {
        const int stored_row = top_down ? y : image.height - 1 - y;
        const std::size_t row_start = pixel_offset + static_cast<std::size_t>(stored_row) * stride;
        for (int x = 0; x < image.width; ++x) {
            const std::size_t src = row_start + static_cast<std::size_t>(x) * 3;  // stored as B, G, R
            const std::size_t dst = image.index(x, y);
            image.pixels[dst + 0] = file[src + 2];
            image.pixels[dst + 1] = file[src + 1];
            image.pixels[dst + 2] = file[src + 0];
        }
    }
    return image;
}

std::vector<std::uint8_t> write_bmp(const RgbImage& image) {
    if (image.width <= 0 || image.height <= 0 ||
        image.pixels.size() != static_cast<std::size_t>(image.width) * static_cast<std::size_t>(image.height) * 3)
        throw CodecError("write_bmp: image dimensions do not match its pixel buffer");

    const std::uint64_t stride = row_stride_bytes(static_cast<std::uint64_t>(image.width));
    const std::uint64_t data_size = stride * static_cast<std::uint64_t>(image.height);
    const std::uint64_t file_size = kFileHeaderSize + kInfoHeaderSize + data_size;
    if (file_size > std::numeric_limits<std::uint32_t>::max())
        throw CodecError("write_bmp: image is too large for the BMP format (4 GiB limit)");

    std::vector<std::uint8_t> out;
    out.reserve(static_cast<std::size_t>(file_size));
    // BITMAPFILEHEADER
    out.push_back('B');
    out.push_back('M');
    put_le32(out, static_cast<std::uint32_t>(file_size));
    put_le32(out, 0);  // reserved
    put_le32(out, static_cast<std::uint32_t>(kFileHeaderSize + kInfoHeaderSize));
    // BITMAPINFOHEADER
    put_le32(out, static_cast<std::uint32_t>(kInfoHeaderSize));
    put_le32(out, static_cast<std::uint32_t>(image.width));
    put_le32(out, static_cast<std::uint32_t>(image.height));  // positive: bottom-up
    put_le16(out, 1);                                         // planes
    put_le16(out, 24);                                        // bits per pixel
    put_le32(out, 0);                                         // BI_RGB
    put_le32(out, static_cast<std::uint32_t>(data_size));
    put_le32(out, 2835);  // 72 dpi expressed in pixels per metre
    put_le32(out, 2835);
    put_le32(out, 0);  // palette size
    put_le32(out, 0);  // important colours

    const std::size_t padding = static_cast<std::size_t>(stride) - static_cast<std::size_t>(image.width) * 3;
    for (int y = image.height - 1; y >= 0; --y) {
        for (int x = 0; x < image.width; ++x) {
            const std::size_t i = image.index(x, y);
            out.push_back(image.pixels[i + 2]);
            out.push_back(image.pixels[i + 1]);
            out.push_back(image.pixels[i + 0]);
        }
        out.insert(out.end(), padding, 0);
    }
    return out;
}

}  // namespace jpegcodec
