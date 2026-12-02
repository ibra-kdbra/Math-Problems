// Minimal writer for uncompressed 24-bit BMP images.
#pragma once

#include <cstdint>
#include <fstream>
#include <string>
#include <vector>

class BmpImage
{
public:
    BmpImage(int width, int height)
        : width_(width), height_(height), pixels_(static_cast<size_t>(width) * height * 3, 0) {}

    // (x, y) with (0, 0) at the top-left corner.
    void set_pixel(int x, int y, uint8_t red, uint8_t green, uint8_t blue)
    {
        if (x < 0 || y < 0 || x >= width_ || y >= height_)
            return;
        uint8_t* p = &pixels_[(static_cast<size_t>(y) * width_ + x) * 3];
        p[0] = blue;   // BMP stores BGR
        p[1] = green;
        p[2] = red;
    }

    // Returns false if the file cannot be written.
    bool save(const std::string& path) const
    {
        const uint32_t row_size = (static_cast<uint32_t>(width_) * 3 + 3) & ~3u;  // rows padded to 4 bytes
        const uint32_t data_size = row_size * static_cast<uint32_t>(height_);
        const uint32_t header_size = 14 + 40;

        std::ofstream out(path, std::ios::binary);
        if (!out)
            return false;

        // BITMAPFILEHEADER
        put16(out, 0x4D42);  // "BM"
        put32(out, header_size + data_size);
        put32(out, 0);
        put32(out, header_size);
        // BITMAPINFOHEADER; a positive height stores rows bottom-up
        put32(out, 40);
        put32(out, static_cast<uint32_t>(width_));
        put32(out, static_cast<uint32_t>(height_));
        put16(out, 1);   // planes
        put16(out, 24);  // bits per pixel
        put32(out, 0);   // no compression
        put32(out, data_size);
        put32(out, 2835);  // 72 dpi
        put32(out, 2835);
        put32(out, 0);
        put32(out, 0);

        const std::vector<char> padding(row_size - static_cast<uint32_t>(width_) * 3, 0);
        for (int y = height_ - 1; y >= 0; --y)
        {
            out.write(reinterpret_cast<const char*>(&pixels_[static_cast<size_t>(y) * width_ * 3]), width_ * 3);
            out.write(padding.data(), static_cast<std::streamsize>(padding.size()));
        }
        out.close();  // flushes; a failed flush (e.g. a full disk) sets failbit
        return !out.fail();
    }

private:
    static void put16(std::ofstream& out, uint16_t v)
    {
        const char b[2] = {static_cast<char>(v & 0xFF), static_cast<char>(v >> 8)};
        out.write(b, 2);
    }
    static void put32(std::ofstream& out, uint32_t v)
    {
        const char b[4] = {static_cast<char>(v & 0xFF), static_cast<char>((v >> 8) & 0xFF),
                           static_cast<char>((v >> 16) & 0xFF), static_cast<char>(v >> 24)};
        out.write(b, 4);
    }

    int width_;
    int height_;
    std::vector<uint8_t> pixels_;
};
