#pragma once

#include "grammar.hpp"
#include "picture.hpp"

#include <cstdint>
#include <optional>
#include <string>
#include <vector>

struct Item {
    std::string id, name, note;
    lsys::System system;
};

struct ViewerOptions {
    std::vector<Item> items;      ///< what Left and Right go through
    std::size_t item = 0;         ///< the one to start with
    std::string file;             ///< the source of the first item, read again whenever it changes
    std::optional<int> steps;
    std::uint32_t seed = 1;
    lsys::View view;
    int frames = 0;               ///< close after this many frames (0: stay open)
    std::string screenshot;       ///< with frames: PNG of the last frame
};

/// Reads a whole text file.
std::string read_file(const std::string& file);

/// Opens the window and returns the process exit status.
int run_viewer(const ViewerOptions& options);
