#pragma once

#include "linear_map.hpp"

#include <string>

struct ViewerOptions {
    linmap::Mat2 matrix{1, 1, 0, 1};
    int frames = 0;           ///< close after this many frames (0: stay open)
    std::string screenshot;   ///< with frames: PNG of the last frame
};

/// Opens the window and returns the process exit status.
int run_viewer(const ViewerOptions& options);
