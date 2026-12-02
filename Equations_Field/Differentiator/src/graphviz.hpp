// Pictures of expression trees, drawn by Graphviz's `dot` when it is installed.

#pragma once

#include <cstddef>
#include <filesystem>
#include <optional>
#include <string>

#include "expression.hpp"

namespace calc {

enum class PictureFormat { None, Png, Svg };

// "png", "svg" or "none"; nothing for anything else.
std::optional<PictureFormat> picture_format_by_name(const std::string& name);

struct Picture {
    std::string file;       // path relative to the folder of the log, e.g. "log_assets/tree_001.png"
    std::string data_uri;   // the picture as a data: URI, for embedding in the HTML
};

class TreePictures {
public:
    // Pictures (and the Graphviz sources they come from) go to `folder` as tree_001.png, tree_001.dot,
    // ...; `relative` is the folder's name as the log refers to it.
    TreePictures(std::filesystem::path folder, std::string relative, PictureFormat format);

    // Whether pictures are wanted and `dot` was found. Looks for `dot` once.
    bool available();

    // Draws `e`; nothing when pictures are off, `dot` is missing or failed, the tree has more than
    // max_nodes() nodes, or kMaxPictures pictures exist already.
    std::optional<Picture> draw(const Expr& e);

    // The largest tree that is drawn: PNG pictures of big trees take seconds and megabytes.
    std::size_t max_nodes() const { return format_ == PictureFormat::Svg ? kMaxSvgNodes : kMaxPngNodes; }

    // The last problem met (empty when there was none).
    const std::string& problem() const { return problem_; }

    static constexpr std::size_t kMaxPngNodes = 80;
    static constexpr std::size_t kMaxSvgNodes = 300;
    static constexpr int kMaxPictures = 40;

private:
    std::filesystem::path folder_;
    std::string relative_;
    PictureFormat format_;
    bool checked_ = false;
    bool usable_ = false;
    int drawn_ = 0;
    int failures_ = 0;
    std::string problem_;
};

std::string base64(const std::string& bytes);

}  // namespace calc
