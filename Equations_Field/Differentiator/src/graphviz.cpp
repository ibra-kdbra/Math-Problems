#include "graphviz.hpp"

#include <cctype>
#include <cstdio>
#include <system_error>

#include "input.hpp"
#include "output.hpp"
#include "printer.hpp"
#include "process.hpp"

namespace calc {

std::optional<PictureFormat> picture_format_by_name(const std::string& name) {
    if (name == "png") return PictureFormat::Png;
    if (name == "svg") return PictureFormat::Svg;
    if (name == "none") return PictureFormat::None;
    return std::nullopt;
}

std::string base64(const std::string& bytes) {
    static const char* const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    std::string out;
    out.reserve((bytes.size() + 2) / 3 * 4);
    for (std::size_t i = 0; i < bytes.size(); i += 3) {
        const std::size_t left = bytes.size() - i;
        const unsigned b0 = static_cast<unsigned char>(bytes[i]);
        const unsigned b1 = left > 1 ? static_cast<unsigned char>(bytes[i + 1]) : 0;
        const unsigned b2 = left > 2 ? static_cast<unsigned char>(bytes[i + 2]) : 0;
        const unsigned triple = (b0 << 16) | (b1 << 8) | b2;
        out += alphabet[(triple >> 18) & 63];
        out += alphabet[(triple >> 12) & 63];
        out += left > 1 ? alphabet[(triple >> 6) & 63] : '=';
        out += left > 2 ? alphabet[triple & 63] : '=';
    }
    return out;
}

namespace {

// Removes tree_NNN.dot/.png/.svg of an earlier run, so that the folder holds this run's pictures only.
void remove_old_pictures(const std::filesystem::path& folder) {
    std::error_code code;
    if (!std::filesystem::is_directory(folder, code)) return;
    for (const auto& entry : std::filesystem::directory_iterator(folder, code)) {
        const std::string name = entry.path().filename().string();
        const bool ours = name.size() == 12 && name.rfind("tree_", 0) == 0 && std::isdigit(static_cast<unsigned char>(name[5])) &&
                          std::isdigit(static_cast<unsigned char>(name[6])) && std::isdigit(static_cast<unsigned char>(name[7])) &&
                          (name.substr(8) == ".dot" || name.substr(8) == ".png" || name.substr(8) == ".svg");
        if (ours && entry.is_regular_file(code) && !entry.is_symlink(code)) std::filesystem::remove(entry.path(), code);
    }
}

}  // namespace

TreePictures::TreePictures(std::filesystem::path folder, std::string relative, PictureFormat format)
    : folder_(std::move(folder)), relative_(std::move(relative)), format_(format) {}

bool TreePictures::available() {
    if (format_ == PictureFormat::None) return false;
    if (!checked_) {
        checked_ = true;
        usable_ = program_available("dot");
        if (!usable_) problem_ = "Graphviz 'dot' was not found, so there are no tree pictures (install the graphviz package)";
        else remove_old_pictures(folder_);
    }
    return usable_;
}

std::optional<Picture> TreePictures::draw(const Expr& e) {
    if (!available() || drawn_ >= kMaxPictures || node_count(e) > max_nodes()) return std::nullopt;
    char stem[32];
    std::snprintf(stem, sizeof stem, "tree_%03d", drawn_ + 1);
    const bool png = format_ == PictureFormat::Png;
    const std::filesystem::path source = folder_ / (std::string(stem) + ".dot");
    const std::filesystem::path picture = folder_ / (std::string(stem) + (png ? ".png" : ".svg"));
    std::string error;
    if (!make_folder(folder_, error) || !write_file(source, to_dot(e), error)) {
        problem_ = error;
        usable_ = false;
        return std::nullopt;
    }
    const ProcessResult result = run_program(
        "dot", {png ? "-Tpng" : "-Tsvg", "-Gdpi=96", "-Gbgcolor=transparent", "-o", as_operand(picture.string()), as_operand(source.string())},
        std::chrono::seconds(30));
    auto bytes = result.started && result.status == 0 ? read_file(picture, error, std::size_t{16} << 20) : std::nullopt;
    if (!bytes) {
        problem_ = "dot failed to draw a tree";
        if (++failures_ >= 3) usable_ = false;
        return std::nullopt;
    }
    ++drawn_;
    return Picture{relative_ + "/" + stem + (png ? ".png" : ".svg"),
                   std::string("data:") + (png ? "image/png" : "image/svg+xml") + ";base64," + base64(*bytes)};
}

}  // namespace calc
