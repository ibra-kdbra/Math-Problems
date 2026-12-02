// noise_image.hpp - fractal-noise images (greyscale or coloured) and BMP / PNG writers.
// Shared by example.cpp (which writes the files) and test.cpp (which checks them).
//
// SPDX-License-Identifier: MIT

#pragma once

#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <fstream>
#include <string>
#include <vector>

#include "perlin_noise.hpp"

namespace noise_image {

// What the noise value of a pixel means.
enum class Mode {
    Fbm,        // 1/2 + 1/2 fbm: soft clouds (the default)
    Turbulence, // sum of |noise| octaves: creased, billowy
    Ridged,     // sum of (1 - |noise|)^2 octaves: sharp crests
    Marble,     // sin(stripes + turbulence): veined stone
    Terrain,    // fbm with the terrain palette: sea, beach, grass, rock and snow
};

enum class Palette { Grey, Fire, Ocean, Terrain, Sunset, Ice, Marble };

struct Settings {
    double frequency = 8.0;  // noise cells across the image
    int octaves = 8;
    std::uint32_t seed = 12345u;
    int size = 512;          // the image is size x size pixels
    Mode mode = Mode::Fbm;
    Palette palette = Palette::Grey;
    bool shade = false;      // multiply by a hill-shading term computed from the values
    bool tile = false;       // wrap the noise so the image repeats seamlessly (rounds the frequency)
    bool slice = false;      // sample 3D noise on the plane z = `z` instead of 2D noise
    double z = 0.0;
};

struct Rgb {
    std::uint8_t r, g, b;
};

// Grey level of a value in [0, 1], rounded to the nearest of 0..255.
inline std::uint8_t quantise(double v) {
    if (!(v > 0.0)) return 0;
    if (v >= 1.0) return 255;
    return static_cast<std::uint8_t>(v * 255.0 + 0.5);
}

// ---- colour maps -----------------------------------------------------------------------------

namespace detail {

struct Stop {
    double at;
    std::array<double, 3> rgb; // 0..1, sRGB
};

// Piecewise-linear colour ramps, interpolated in sRGB.
inline const std::vector<Stop>& ramp(Palette p) {
    static const std::vector<Stop> grey = {{0.0, {0, 0, 0}}, {1.0, {1, 1, 1}}};
    static const std::vector<Stop> fire = {{0.0, {0.02, 0.0, 0.03}}, {0.3, {0.45, 0.05, 0.08}}, {0.6, {0.95, 0.40, 0.05}},
                                           {0.85, {1.0, 0.85, 0.30}}, {1.0, {1.0, 1.0, 0.9}}};
    static const std::vector<Stop> ocean = {{0.0, {0.0, 0.02, 0.12}}, {0.4, {0.02, 0.25, 0.50}}, {0.7, {0.10, 0.60, 0.75}},
                                            {1.0, {0.90, 0.98, 1.0}}};
    static const std::vector<Stop> terrain = {
        {0.00, {0.04, 0.12, 0.38}}, {0.40, {0.10, 0.33, 0.62}}, {0.47, {0.35, 0.62, 0.78}}, {0.49, {0.85, 0.80, 0.55}},
        {0.55, {0.45, 0.65, 0.25}}, {0.70, {0.22, 0.45, 0.16}}, {0.80, {0.45, 0.38, 0.30}}, {0.90, {0.62, 0.58, 0.55}},
        {1.00, {1.0, 1.0, 1.0}}};
    static const std::vector<Stop> sunset = {{0.0, {0.08, 0.04, 0.25}}, {0.35, {0.50, 0.12, 0.45}}, {0.65, {0.95, 0.40, 0.25}},
                                             {1.0, {1.0, 0.88, 0.55}}};
    static const std::vector<Stop> ice = {{0.0, {0.02, 0.06, 0.18}}, {0.5, {0.25, 0.55, 0.80}}, {1.0, {0.95, 0.99, 1.0}}};
    static const std::vector<Stop> marble = {{0.0, {0.10, 0.12, 0.20}}, {0.5, {0.70, 0.74, 0.80}}, {1.0, {0.98, 0.97, 0.94}}};
    switch (p) {
    case Palette::Fire: return fire;
    case Palette::Ocean: return ocean;
    case Palette::Terrain: return terrain;
    case Palette::Sunset: return sunset;
    case Palette::Ice: return ice;
    case Palette::Marble: return marble;
    case Palette::Grey: break;
    }
    return grey;
}

} // namespace detail

// Colour of a value in [0, 1].
inline Rgb colour(Palette p, double v) {
    const auto& stops = detail::ramp(p);
    v = std::clamp(v, 0.0, 1.0);
    std::size_t k = 1;
    while (k + 1 < stops.size() && v > stops[k].at) ++k;
    const auto& lo = stops[k - 1];
    const auto& hi = stops[k];
    const double t = std::clamp((v - lo.at) / (hi.at - lo.at), 0.0, 1.0);
    return {quantise(lo.rgb[0] + t * (hi.rgb[0] - lo.rgb[0])), quantise(lo.rgb[1] + t * (hi.rgb[1] - lo.rgb[1])),
            quantise(lo.rgb[2] + t * (hi.rgb[2] - lo.rgb[2]))};
}

// Name tables for the command line.
inline const char* name(Mode m) {
    switch (m) {
    case Mode::Fbm: return "fbm";
    case Mode::Turbulence: return "turbulence";
    case Mode::Ridged: return "ridged";
    case Mode::Marble: return "marble";
    case Mode::Terrain: return "terrain";
    }
    return "fbm";
}
inline const char* name(Palette p) {
    switch (p) {
    case Palette::Grey: return "grey";
    case Palette::Fire: return "fire";
    case Palette::Ocean: return "ocean";
    case Palette::Terrain: return "terrain";
    case Palette::Sunset: return "sunset";
    case Palette::Ice: return "ice";
    case Palette::Marble: return "marble";
    }
    return "grey";
}
inline bool parse_mode(const std::string& text, Mode& out) {
    for (const Mode m : {Mode::Fbm, Mode::Turbulence, Mode::Ridged, Mode::Marble, Mode::Terrain}) {
        if (text == name(m)) { out = m; return true; }
    }
    return false;
}
inline bool parse_palette(const std::string& text, Palette& out) {
    for (const Palette p : {Palette::Grey, Palette::Fire, Palette::Ocean, Palette::Terrain, Palette::Sunset, Palette::Ice,
                            Palette::Marble}) {
        if (text == name(p)) { out = p; return true; }
    }
    return false;
}

// The palette a mode uses unless one is requested explicitly.
inline Palette default_palette(Mode m) {
    switch (m) {
    case Mode::Turbulence: return Palette::Fire;
    case Mode::Ridged: return Palette::Ice;
    case Mode::Marble: return Palette::Marble;
    case Mode::Terrain: return Palette::Terrain;
    case Mode::Fbm: break;
    }
    return Palette::Grey;
}

// ---- rendering ---------------------------------------------------------------------------------

// Row-major noise values in [0, 1], top row first. Pixel (px, py) samples the noise at the centre of
// the pixel, (px + 1/2, py + 1/2) * frequency / size.
inline std::vector<double> render_values(const Settings& s) {
    const gnoise::PerlinD perlin{s.seed};
    const gnoise::Octaves octaves{s.octaves};
    const double amplitude = gnoise::PerlinD::total_amplitude(octaves);
    // A tiling image needs a whole number of noise cells across it.
    const double frequency = s.tile ? std::max(1.0, std::round(s.frequency)) : s.frequency;
    const auto period = static_cast<std::uint32_t>(frequency);
    const double scale = frequency / s.size;
    const std::size_t n = static_cast<std::size_t>(s.size);
    std::vector<double> values(n * n);

    constexpr double kTwoPi = 6.283185307179586;
    for (int py = 0; py < s.size; ++py) {
        const double y = (py + 0.5) * scale;
        for (int px = 0; px < s.size; ++px) {
            const double x = (px + 0.5) * scale;
            double v = 0;
            switch (s.mode) {
            case Mode::Fbm:
            case Mode::Terrain: {
                const double f = s.tile ? perlin.fbm_tiled(x, y, period, period, octaves)
                                        : (s.slice ? perlin.fbm(x, y, s.z, octaves) : perlin.fbm(x, y, octaves));
                v = gnoise::PerlinD::to_unit(f);
                break;
            }
            case Mode::Turbulence: {
                const double t = s.tile ? perlin.turbulence_tiled(x, y, period, period, octaves)
                                        : (s.slice ? perlin.turbulence(x, y, s.z, octaves) : perlin.turbulence(x, y, octaves));
                v = std::min(1.0, 1.8 * t / amplitude);
                break;
            }
            case Mode::Ridged: {
                const double r = s.tile ? perlin.ridged_tiled(x, y, period, period, octaves)
                                        : (s.slice ? perlin.ridged(x, y, s.z, octaves) : perlin.ridged(x, y, octaves));
                v = std::min(1.0, r / amplitude);
                break;
            }
            case Mode::Marble: {
                // Stripes along x, bent by the turbulence; the stripe count divides the period when tiling.
                const double t = s.tile ? perlin.turbulence_tiled(x, y, period, period, octaves)
                                        : (s.slice ? perlin.turbulence(x, y, s.z, octaves) : perlin.turbulence(x, y, octaves));
                const double phase = 3.0 * (px + 0.5) / s.size;
                v = 0.5 + 0.5 * std::sin(kTwoPi * phase + 7.0 * t / amplitude);
                break;
            }
            }
            values[static_cast<std::size_t>(py) * n + static_cast<std::size_t>(px)] = v;
        }
    }
    return values;
}

// Hill shading: the values are read as a height field lit from the upper left. Returns a factor in
// about [0.55, 1.35] per pixel (1 on flat ground). With `wrap` the field is treated as periodic.
inline std::vector<double> shading(const std::vector<double>& values, int size, bool wrap) {
    const auto n = static_cast<std::size_t>(size);
    std::vector<double> light(values.size(), 1.0);
    constexpr double kRelief = 14.0; // slope exaggeration
    auto at = [&](int x, int y) {
        if (wrap) {
            x = (x + size) % size;
            y = (y + size) % size;
        } else {
            x = std::clamp(x, 0, size - 1);
            y = std::clamp(y, 0, size - 1);
        }
        return values[static_cast<std::size_t>(y) * n + static_cast<std::size_t>(x)];
    };
    for (int y = 0; y < size; ++y) {
        for (int x = 0; x < size; ++x) {
            const double gx = (at(x + 1, y) - at(x - 1, y)) * 0.5 * kRelief * size / 256.0;
            const double gy = (at(x, y + 1) - at(x, y - 1)) * 0.5 * kRelief * size / 256.0;
            // Light from the upper left: a surface that rises towards the lower right faces it.
            const double d = 0.7071 * gx + 0.7071 * gy;
            light[static_cast<std::size_t>(y) * n + static_cast<std::size_t>(x)] = std::clamp(1.0 + 0.35 * std::tanh(d), 0.55, 1.35);
        }
    }
    return light;
}

// Row-major RGB triples, top row first.
inline std::vector<std::uint8_t> render_rgb(const Settings& s) {
    const std::vector<double> values = render_values(s);
    const std::vector<double> light = s.shade ? shading(values, s.size, s.tile) : std::vector<double>{};
    std::vector<std::uint8_t> rgb;
    rgb.reserve(values.size() * 3);
    for (std::size_t i = 0; i < values.size(); ++i) {
        Rgb c = colour(s.palette, values[i]);
        if (s.shade) {
            c.r = quantise(c.r / 255.0 * light[i]);
            c.g = quantise(c.g / 255.0 * light[i]);
            c.b = quantise(c.b / 255.0 * light[i]);
        }
        rgb.push_back(c.r);
        rgb.push_back(c.g);
        rgb.push_back(c.b);
    }
    return rgb;
}

// Row-major grey levels, top row first: render_values() mapped to 0..255 (for the default settings
// this is the plain greyscale fBm image).
inline std::vector<std::uint8_t> render(const Settings& s) {
    const std::vector<double> values = render_values(s);
    std::vector<std::uint8_t> grey;
    grey.reserve(values.size());
    for (const double v : values) grey.push_back(quantise(v));
    return grey;
}

// ---- file formats ------------------------------------------------------------------------------

namespace detail {

inline bool write_file(const std::string& path, const std::vector<std::uint8_t>& bytes) {
    std::ofstream out{path, std::ios::binary};
    out.write(reinterpret_cast<const char*>(bytes.data()), static_cast<std::streamsize>(bytes.size()));
    out.close();
    return static_cast<bool>(out);
}

inline bool valid_dimensions(int width, int height, std::size_t samples, std::size_t channels) {
    return width > 0 && height > 0 && width <= 65535 && height <= 65535 &&
           samples == static_cast<std::size_t>(width) * static_cast<std::size_t>(height) * channels;
}

// CRC-32 (the PNG polynomial 0xEDB88320), table driven.
inline std::uint32_t crc32(const std::uint8_t* data, std::size_t n, std::uint32_t crc = 0) {
    static const std::array<std::uint32_t, 256> table = [] {
        std::array<std::uint32_t, 256> t{};
        for (std::uint32_t i = 0; i < 256; ++i) {
            std::uint32_t c = i;
            for (int k = 0; k < 8; ++k) c = (c & 1u) ? 0xEDB88320u ^ (c >> 1) : c >> 1;
            t[i] = c;
        }
        return t;
    }();
    crc = ~crc;
    for (std::size_t i = 0; i < n; ++i) crc = table[(crc ^ data[i]) & 0xFFu] ^ (crc >> 8);
    return ~crc;
}

inline std::uint32_t adler32(const std::vector<std::uint8_t>& data) {
    std::uint32_t a = 1, b = 0;
    for (const std::uint8_t byte : data) {
        a = (a + byte) % 65521u;
        b = (b + a) % 65521u;
    }
    return (b << 16) | a;
}

} // namespace detail

// Writes an uncompressed 24-bit BMP (BITMAPINFOHEADER, rows stored bottom-up, each padded to a
// multiple of four bytes) from row-major RGB triples, top row first. Returns false if the data do
// not match the size or the file cannot be written completely.
inline bool write_bmp_rgb(const std::string& path, int width, int height, const std::vector<std::uint8_t>& rgb) {
    if (!detail::valid_dimensions(width, height, rgb.size(), 3) || width > 20000 || height > 20000) {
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
        const std::size_t start = static_cast<std::size_t>(y) * static_cast<std::size_t>(width) * 3u;
        for (int x = 0; x < width; ++x) {
            const std::size_t p = start + static_cast<std::size_t>(x) * 3u;
            file.push_back(rgb[p + 2]); // blue
            file.push_back(rgb[p + 1]); // green
            file.push_back(rgb[p]);     // red
        }
        for (std::uint32_t pad = static_cast<std::uint32_t>(width) * 3u; pad < row_bytes; ++pad) {
            file.push_back(0);
        }
    }
    return detail::write_file(path, file);
}

// Greyscale BMP (the three channels of every pixel are equal).
inline bool write_bmp(const std::string& path, int width, int height, const std::vector<std::uint8_t>& grey) {
    if (!detail::valid_dimensions(width, height, grey.size(), 1)) return false;
    std::vector<std::uint8_t> rgb;
    rgb.reserve(grey.size() * 3);
    for (const std::uint8_t g : grey) {
        rgb.push_back(g);
        rgb.push_back(g);
        rgb.push_back(g);
    }
    return write_bmp_rgb(path, width, height, rgb);
}

// Writes an 8-bit RGB PNG from row-major RGB triples, top row first. The image data are stored
// without compression (deflate "stored" blocks), which keeps the writer to a few lines; use any
// optimiser to shrink the file.
inline bool write_png_rgb(const std::string& path, int width, int height, const std::vector<std::uint8_t>& rgb) {
    if (!detail::valid_dimensions(width, height, rgb.size(), 3) || width > 16384 || height > 16384) {
        return false;
    }
    std::vector<std::uint8_t> raw; // filter byte 0 (none) in front of every row
    const std::size_t row = static_cast<std::size_t>(width) * 3u;
    raw.reserve((row + 1) * static_cast<std::size_t>(height));
    for (int y = 0; y < height; ++y) {
        raw.push_back(0);
        raw.insert(raw.end(), rgb.begin() + static_cast<std::ptrdiff_t>(row * static_cast<std::size_t>(y)),
                   rgb.begin() + static_cast<std::ptrdiff_t>(row * static_cast<std::size_t>(y + 1)));
    }
    std::vector<std::uint8_t> z = {0x78, 0x01}; // zlib header: deflate, 32 KiB window, no compression
    for (std::size_t pos = 0; pos < raw.size();) {
        const std::size_t n = std::min<std::size_t>(65535, raw.size() - pos);
        z.push_back(pos + n == raw.size() ? 1 : 0); // BFINAL, BTYPE = 00 (stored)
        z.push_back(static_cast<std::uint8_t>(n & 0xFF));
        z.push_back(static_cast<std::uint8_t>(n >> 8));
        z.push_back(static_cast<std::uint8_t>(~n & 0xFF));
        z.push_back(static_cast<std::uint8_t>((~n >> 8) & 0xFF));
        z.insert(z.end(), raw.begin() + static_cast<std::ptrdiff_t>(pos), raw.begin() + static_cast<std::ptrdiff_t>(pos + n));
        pos += n;
    }
    const std::uint32_t adler = detail::adler32(raw);
    for (int shift = 24; shift >= 0; shift -= 8) z.push_back(static_cast<std::uint8_t>((adler >> shift) & 0xFF));

    std::vector<std::uint8_t> file = {0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A};
    auto chunk = [&](const char* type, const std::vector<std::uint8_t>& body) {
        auto put32 = [&](std::uint32_t v) {
            for (int shift = 24; shift >= 0; shift -= 8) file.push_back(static_cast<std::uint8_t>((v >> shift) & 0xFF));
        };
        put32(static_cast<std::uint32_t>(body.size()));
        std::vector<std::uint8_t> tagged(type, type + 4);
        tagged.insert(tagged.end(), body.begin(), body.end());
        file.insert(file.end(), tagged.begin(), tagged.end());
        put32(detail::crc32(tagged.data(), tagged.size()));
    };
    std::vector<std::uint8_t> header;
    for (const int v : {width, height}) {
        for (int shift = 24; shift >= 0; shift -= 8) header.push_back(static_cast<std::uint8_t>((static_cast<std::uint32_t>(v) >> shift) & 0xFF));
    }
    header.insert(header.end(), {8, 2, 0, 0, 0}); // 8 bits, colour type 2 (RGB), deflate, no filter scheme, no interlace
    chunk("IHDR", header);
    chunk("IDAT", z);
    chunk("IEND", {});
    return detail::write_file(path, file);
}

} // namespace noise_image
