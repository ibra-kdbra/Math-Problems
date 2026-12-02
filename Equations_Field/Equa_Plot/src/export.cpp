// Equa Plot: writing results to files (CSV of the plotted points, safe file output).
// SPDX-License-Identifier: MIT
#include "export.hpp"

#include <cstdio>
#include <filesystem>
#include <fstream>
#include <system_error>

namespace equaplot {
namespace {

std::string csv_field(std::string_view text) {
    std::string value(text);
    if (!value.empty() && (value[0] == '=' || value[0] == '+' || value[0] == '-' || value[0] == '@' || value[0] == '\t' || value[0] == '\r'))
        value.insert(value.begin(), '\'');
    if (value.find_first_of(",\"\n\r") == std::string::npos) return value;
    std::string quoted = "\"";
    for (char c : value) {
        if (c == '"') quoted += '"';
        quoted += c;
    }
    quoted += '"';
    return quoted;
}

std::string number(double v) {
    char buffer[40];
    std::snprintf(buffer, sizeof buffer, "%.17g", v);
    return buffer;
}

}  // namespace

std::string curves_to_csv(const std::vector<ExportCurve>& curves) {
    std::string out = "series,piece,x,y\n";
    for (const ExportCurve& curve : curves) {
        const std::string label = csv_field(curve.label);
        for (std::size_t k = 0; k < curve.pieces.size(); ++k) {
            const Polyline& piece = curve.pieces[k];
            for (std::size_t i = 0; i < piece.x.size(); ++i) {
                out += label;
                out += ',';
                out += std::to_string(k);
                out += ',';
                out += number(piece.x[i]);
                out += ',';
                out += number(piece.y[i]);
                out += '\n';
            }
        }
    }
    return out;
}

bool write_file_atomic(const std::string& path, const void* data, std::size_t size, std::string* error) {
    namespace fs = std::filesystem;
    auto fail = [&](const std::string& what) {
        if (error != nullptr) *error = what;
        return false;
    };
    if (path.empty()) return fail("no file name given");
    const fs::path target(path);
    if (fs::is_directory(target)) return fail(path + " is a directory");
    fs::path temporary = target;
    temporary += ".part";
    {
        std::ofstream file(temporary, std::ios::binary | std::ios::trunc);
        if (!file) return fail("cannot create " + temporary.string());
        file.write(static_cast<const char*>(data), static_cast<std::streamsize>(size));
        file.flush();
        if (!file) {
            std::error_code ignored;
            fs::remove(temporary, ignored);
            return fail("cannot write " + temporary.string());
        }
    }
    std::error_code ec;
    fs::rename(temporary, target, ec);
    if (ec) {
        std::error_code ignored;
        fs::remove(temporary, ignored);
        return fail("cannot replace " + path + ": " + ec.message());
    }
    return true;
}

std::string unused_file_name(std::string_view stem, std::string_view extension, const std::string& directory) {
    namespace fs = std::filesystem;
    for (int n = 1; n < 100000; ++n) {
        char suffix[16];
        std::snprintf(suffix, sizeof suffix, "-%03d", n);
        const std::string name = std::string(stem) + suffix + "." + std::string(extension);
        const fs::path candidate = directory.empty() ? fs::path(name) : fs::path(directory) / name;
        std::error_code ec;
        if (!fs::exists(candidate, ec)) return candidate.string();
    }
    return std::string(stem) + "." + std::string(extension);
}

}  // namespace equaplot
