// noise_image.hpp - greyscale fractal-noise images and a minimal BMP writer.
// Shared by example.cpp (which writes the files) and test.cpp (which checks them).
//
// SPDX-License-Identifier: MIT

#pragma once

#include <cstdint>
#include <fstream>
#include <string>
#include <vector>

#include "perlin_noise.hpp"

namespace noise_image {

struct Settings {
    double frequency = 8.0;  // noise cells across the image
    int octaves = 8;
    std::uint32_t seed = 12345u;
    int size = 512;          // the image is size x size pixels
};

// Grey level of a value in [0, 1], rounded to the nearest of 0..255.
inline std::uint8_t quantise(double v) {
    if (!(v > 0.0)) return 0;
    if (v >= 1.0) return 255;
    return static_cast<std::uint8_t>(v * 255.0 + 0.5);
}

// Row-major grey levels, top row first. Pixel (px, py) samples the fractal noise at the
// centre of the pixel, (px + 1/2, py + 1/2) * frequency / size, and maps [-1, 1] to [0, 255].
inline std::vector<std::uint8_t> render(const Settings& s) {
    const gnoise::PerlinD perlin{s.seed};
    const gnoise::Octaves octaves{s.octaves};
    const double scale = s.frequency / s.size;
    std::vector<std::uint8_t> grey;
    grey.reserve(static_cast<std::size_t>(s.size) * static_cast<std::size_t>(s.size));
    for (int py = 0; py < s.size; ++py) {
        for (int px = 0; px < s.size; ++px) {
            const double v = perlin.fbm((px + 0.5) * scale, (py + 0.5) * scale, octaves);
            grey.push_back(quantise(gnoise::PerlinD::to_unit(v)));
        }
    }
    return grey;
}

// Writes an uncompressed 24-bit BMP (BITMAPINFOHEADER, rows stored bottom-up, each padded to a
// multiple of four bytes). Returns false if the file cannot be written completely.
inline bool write_bmp(const std::string& path, int width, int height, const std::vector<std::uint8_t>& grey) {
    if (width <= 0 || height <= 0 || grey.size() != static_cast<std::size_t>(width) * static_cast<std::size_t>(height)) {
        return false;
    }
    const std::uint32_t row_bytes = (static_cast<std::uint32_t>(width) * 3u + 3u) & ~3u;
    const std::uint32_t pixel_bytes = row_bytes * static_cast<std::uint32_t>(height);
    const std::uint32_t header_bytes = 14u + 40u;

    std::vector<std::uint8_t> file;
    file.reserve(header_bytes + pixel_bytes);
    auto put16 = [&](std::uint32_t v) {
        file.push_back(static_cast<std::uint8_t>(v & 0xFF));
        file.push_back(static_cast<std::uint8_t>((v >> 8) & 0xFF));
    };
    auto put32 = [&](std::uint32_t v) {
        put16(v & 0xFFFF);
        put16(v >> 16);
    };

    // File header.
    file.push_back('B');
    file.push_back('M');
    put32(header_bytes + pixel_bytes); // file size
    put32(0);                          // reserved
    put32(header_bytes);               // offset of the pixel array
    // Info header.
    put32(40);                                   // header size
    put32(static_cast<std::uint32_t>(width));
    put32(static_cast<std::uint32_t>(height));   // positive: bottom-up
    put16(1);                                    // colour planes
    put16(24);                                   // bits per pixel
    put32(0);                                    // BI_RGB, no compression
    put32(pixel_bytes);
    put32(2835);                                 // 72 dpi, in pixels per metre
    put32(2835);
    put32(0);                                    // palette size
    put32(0);                                    // important colours

    for (int y = height - 1; y >= 0; --y) {
        const std::size_t start = static_cast<std::size_t>(y) * static_cast<std::size_t>(width);
        for (int x = 0; x < width; ++x) {
            const std::uint8_t g = grey[start + static_cast<std::size_t>(x)];
            file.push_back(g); // blue
            file.push_back(g); // green
            file.push_back(g); // red
        }
        for (std::uint32_t pad = static_cast<std::uint32_t>(width) * 3u; pad < row_bytes; ++pad) {
            file.push_back(0);
        }
    }

    std::ofstream out{path, std::ios::binary};
    out.write(reinterpret_cast<const char*>(file.data()), static_cast<std::streamsize>(file.size()));
    out.close();
    return static_cast<bool>(out);
}

} // namespace noise_image
