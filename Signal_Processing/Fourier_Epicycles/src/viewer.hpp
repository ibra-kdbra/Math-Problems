#pragma once

#include "fourier.hpp"

#include <string>

struct ViewerOptions {
    epicycles::Curve points;     ///< the curve to start with, any number of points
    std::string name;            ///< shown in the panel
    std::size_t circles = 30;
    int frames = 0;              ///< close after this many frames (0: stay open)
    std::string screenshot;      ///< with frames: PNG of the last frame
};

/// Opens the window and returns the process exit status.
int run_viewer(const ViewerOptions& options);
