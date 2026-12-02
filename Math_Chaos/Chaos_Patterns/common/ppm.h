// Binary PPM (P6) output shared by the image programs in this folder.

#ifndef CHAOS_PATTERNS_PPM_H
#define CHAOS_PATTERNS_PPM_H

#include <cstdio>
#include <fstream>
#include <string>
#include <vector>

namespace chaos {

// Writes width x height RGB pixels (3 bytes each, rows from top to bottom) as a binary PPM.
// Returns false, after printing a message, if the file cannot be written.
inline bool write_ppm(const std::string& path, int width, int height, const std::vector<unsigned char>& rgb) {
    std::ofstream file(path, std::ios::binary);
    file << "P6\n" << width << ' ' << height << "\n255\n";
    file.write(reinterpret_cast<const char*>(rgb.data()), static_cast<std::streamsize>(rgb.size()));
    file.close();
    if (!file) {
        std::fprintf(stderr, "error: cannot write %s\n", path.c_str());
        return false;
    }
    return true;
}

} // namespace chaos

#endif
