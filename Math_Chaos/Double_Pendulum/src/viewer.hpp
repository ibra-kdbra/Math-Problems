#pragma once

#include "pendulum.hpp"

#include <string>

struct ViewerOptions {
    pendulum::System system;
    pendulum::State start;
    std::string name;       ///< shown in the panel
    int pendulums = 2;
    double difference = 0.001;  ///< degrees between the first and the last
    bool map = false;       ///< open on the flip map
    int frames = 0;         ///< close after this many frames (0: stay open)
    std::string screenshot; ///< with frames: PNG of the last frame
};

/// Opens the window and returns the process exit status.
int run_viewer(const ViewerOptions& options);
