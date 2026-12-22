#pragma once

#include "picture.hpp"

#include <string>

struct ViewerOptions {
    newton::Scene scene;
    newton::View view;
    std::string name;        ///< shown in the panel
    bool limit_given = false;  ///< keep the most steps when the map of all cubics opens
    int frames = 0;          ///< close after this many frames (0: stay open)
    std::string screenshot;  ///< with frames: PNG of the last frame
};

/// Opens the window and returns the process exit status.
int run_viewer(const ViewerOptions& options);
